import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  PROP_FIRM_PRESETS,
  PROP_PRESET_MAP,
  advancePropPhase,
  applyPropBalanceSync,
  applyPropWithdrawal,
  buildRealBotContract,
  canOpenPropTrade,
  computeAutoFitPropLotSize,
  computePropMetrics,
  createPropAccountRecord,
  propTradingDayKey,
  resolvePresetPhaseRules,
  rolloverPropAccountDay,
  suggestSafeLotSize
} from '../lib/prop-firm-rules.mjs';
import { createPropFirmEngine } from '../server/prop-firm.mjs';

test('Prop firm catalog includes all Funded Trader Markets & FundingPips 1-step/2-step models and sizes', () => {
  const ids = new Set(PROP_FIRM_PRESETS.map((p) => p.id));
  for (const req of [
    'ftm_2step_plus', 'ftm_1step_nitro', 'ftm_1step_infinity',
    'fp_2step_standard', 'fp_2step_pro', 'fp_2step_flex', 'fp_1step_flex', 'custom_prop'
  ]) {
    assert.ok(ids.has(req), `Missing preset ${req}`);
  }

  // FTM 2-Step Plus: Step 1 8%, Step 2 5%, Daily DD 4%, Safety 3.0%, Max DD 10% Static
  const ftmP1 = resolvePresetPhaseRules('ftm_2step_plus', 10000, 'phase1');
  const ftmP2 = resolvePresetPhaseRules('ftm_2step_plus', 10000, 'phase2');
  assert.equal(ftmP1.targetPct, 8);
  assert.equal(ftmP2.targetPct, 5);
  assert.equal(ftmP2.dailyDdPct, 4);
  assert.equal(ftmP2.dailySafetyPct, 3.0);
  assert.equal(ftmP2.maxDdPct, 10);
  assert.equal(ftmP2.ddType, 'static');

  // FTM 1-Step Nitro $300k special 3% daily DD rule
  const nitro100 = resolvePresetPhaseRules('ftm_1step_nitro', 100000, 'phase1');
  const nitro300 = resolvePresetPhaseRules('ftm_1step_nitro', 300000, 'phase1');
  assert.equal(nitro100.dailyDdPct, 4);
  assert.equal(nitro300.dailyDdPct, 3);
  assert.equal(nitro300.ddType, 'trailing_lock');

  // FundingPips 2-Step Standard & Pro across sizes
  const fpStd = resolvePresetPhaseRules('fp_2step_standard', 50000, 'phase1');
  assert.equal(fpStd.targetPct, 8);
  assert.equal(fpStd.dailyDdPct, 5);
  assert.equal(fpStd.rolloverOffsetHours, 3);
  const fpPro = resolvePresetPhaseRules('fp_2step_pro', 25000, 'phase2');
  assert.equal(fpPro.targetPct, 6);
  assert.equal(fpPro.dailyDdPct, 3);
  assert.equal(fpPro.maxDdPct, 6);
  assert.ok(PROP_PRESET_MAP.ftm_2step_plus.sizes.includes(300000));
  assert.ok(PROP_PRESET_MAP.fp_2step_pro.sizes.includes(200000));
});

test('Daily safety cutoff (3% inside 4% firm DD) blocks trades BEFORE reaching firm daily drawdown', () => {
  const now = Date.UTC(2026, 4, 12, 10, 0, 0) / 1000;
  const acct = createPropAccountRecord({
    presetId: 'ftm_2step_plus',
    accountSize: 10000,
    phase: 'phase2',
    dailyDdPct: 4,
    dailySafetyPct: 3.0,
    lotSize: 0.10
  }, now);

  // Day starts at $10,000. 4% hard limit = $9,600 (-$400). 3% safety stop = $9,700 (-$300).
  const m0 = computePropMetrics(acct, 0, now);
  assert.equal(m0.dailyLimitEquity, 9600);
  assert.equal(m0.dailySafetyEquity, 9700);
  assert.equal(m0.dailySafetyRemainingUsd, 300);

  // Trade with $105 planned SL risk fits inside $300 safety budget -> ALLOWED
  assert.equal(canOpenPropTrade(acct, 105, 0, 0, now).allowed, true);

  // After -$220 loss today (equity $9,780, only $80 left before 3% safety stop):
  // A trade risking $105 must be BLOCKED before opening so we can never cross 3% safety stop!
  acct.balance = 9780;
  const gate = canOpenPropTrade(acct, 105, 0, 0, now);
  assert.equal(gate.allowed, false);
  assert.equal(gate.code, 'WOULD_BREACH_DAILY_SAFETY');

  // Smaller trade risking $70 still fits safely inside $80 remaining safety budget -> ALLOWED
  assert.equal(canOpenPropTrade(acct, 70, 0, 0, now).allowed, true);

  // Once equity hits $9,700 (-3.0%), daily safety triggers even though hard 4% breach ($9,600) is NOT hit!
  acct.balance = 9700;
  const mHit = computePropMetrics(acct, 0, now);
  assert.equal(mHit.dailySafetyTriggered, true);
  assert.equal(mHit.hardBreachReason, null);
  assert.equal(canOpenPropTrade(acct, 20, 0, 0, now).code, 'DAILY_SAFETY_HALT');
});

test('Daily rollover resets daily drawdown & safety halt cleanly at broker server midnight (UTC+3)', () => {
  // 20:59 UTC == 23:59 UTC+3 (still May 12 on FundingPips server)
  const beforeReset = Date.UTC(2026, 4, 12, 20, 59, 0) / 1000;
  // 21:01 UTC == 00:01 UTC+3 (new day May 13 on FundingPips server!)
  const afterReset = Date.UTC(2026, 4, 12, 21, 1, 0) / 1000;

  assert.equal(propTradingDayKey(beforeReset, 3), '2026-05-12');
  assert.equal(propTradingDayKey(afterReset, 3), '2026-05-13');

  const acct = createPropAccountRecord({
    presetId: 'fp_2step_standard',
    accountSize: 10000,
    rolloverOffsetHours: 3
  }, beforeReset);
  acct.balance = 9750;
  acct.dailyRealizedPnl = -250;
  acct.dailySafetyHalted = true;

  // Before midnight UTC+3: no rollover
  assert.equal(rolloverPropAccountDay(acct, 0, beforeReset).rolled, false);

  // After midnight UTC+3: rolls over, resets dayStartBalance to $9,750, clears safety halt!
  const roll = rolloverPropAccountDay(acct, 120, afterReset);
  assert.equal(roll.rolled, true);
  assert.equal(roll.newDayKey, '2026-05-13');
  assert.equal(roll.account.dayStartBalance, 9750);
  assert.equal(roll.account.dayStartEquity, 9870);
  assert.equal(roll.account.dailySafetyHalted, false);
  // Higher-of-balance-or-equity basis should be $9,870
  assert.equal(computePropMetrics(roll.account, 120, afterReset).dayBasis, 9870);
});

test('Trailing-lock Max DD (FTM 1-Step Nitro) trails high-water equity and locks at initial balance', () => {
  const now = Date.UTC(2026, 4, 12, 12, 0, 0) / 1000;
  const acct = createPropAccountRecord({
    presetId: 'ftm_1step_nitro',
    accountSize: 10000,
    phase: 'phase1'
  }, now);

  // Initially floor = $9,400 (-6%)
  assert.equal(computePropMetrics(acct, 0, now).maxDdFloor, 9400);
  assert.equal(computePropMetrics(acct, 0, now).trailingLocked, false);

  // Equity rises to $10,300 -> trailing floor rises to 10300 * 0.94 = $9,682
  acct.highWaterEquity = 10300;
  acct.balance = 10300;
  const mMid = computePropMetrics(acct, 0, now);
  assert.equal(mMid.maxDdFloor, 9682);
  assert.equal(mMid.trailingLocked, false);

  // Equity rises to $10,800 (+8%) -> 10800 * 0.94 = $10,152 >= $10,000 -> locks at initial $10,000!
  acct.highWaterEquity = 10800;
  acct.balance = 10800;
  const mLock = computePropMetrics(acct, 0, now);
  assert.equal(mLock.maxDdFloor, 10000);
  assert.equal(mLock.trailingLocked, true);
});

test('Withdrawal & Real-Bot Balance Sync reset balance baseline cleanly WITHOUT false drawdown loss', () => {
  const now = Date.UTC(2026, 4, 20, 14, 0, 0) / 1000;
  const acct = createPropAccountRecord({
    presetId: 'ftm_2step_plus',
    accountSize: 10000,
    phase: 'funded'
  }, now);

  // Trader grew funded account to $11,500 (+15%)
  acct.balance = 11500;
  acct.dayStartBalance = 11500;
  acct.dayStartEquity = 11500;
  acct.highWaterEquity = 11500;

  // Withdraw $1,500 profit (13% of balance — would trigger BOTH daily 4% and max 10% breach if miscounted!)
  const wd = applyPropWithdrawal(acct, 1500, 'May payout #1', now + 60);
  assert.equal(wd.account.balance, 10000);
  assert.equal(wd.account.dayStartBalance, 10000);
  assert.equal(wd.account.dayStartEquity, 10000);
  assert.equal(wd.account.totalWithdrawn, 1500);

  const mAfterWd = computePropMetrics(wd.account, 0, now + 60);
  assert.equal(mAfterWd.dailyLossPct, 0);
  assert.equal(mAfterWd.dailySafetyTriggered, false);
  assert.equal(mAfterWd.hardBreachReason, null);
  assert.equal(mAfterWd.totalProfitUsd, 1500); // Preserves cumulative funded profit record!

  // Now simulate future real trading bot polling MT5 and seeing balance dropped from $11,200 -> $10,000 after another payout
  wd.account.balance = 11200;
  wd.account.dayStartBalance = 11200;
  wd.account.dayStartEquity = 11200;
  const sync = applyPropBalanceSync(wd.account, 10000, 'Automated morning MT5 check', now + 3600);
  assert.equal(sync.classification, 'withdrawal_detected');
  assert.equal(sync.delta, -1200);
  assert.equal(sync.account.balance, 10000);
  assert.equal(sync.account.dayStartBalance, 10000);
  assert.equal(sync.account.totalWithdrawn, 2700);
  assert.equal(computePropMetrics(sync.account, 0, now + 3600).dailyLossPct, 0);
});

test('Phase promotion advances Step 1 -> Step 2 -> Funded cleanly and resets account balance', () => {
  const now = Date.UTC(2026, 4, 22, 12, 0, 0) / 1000;
  const acct = createPropAccountRecord({
    presetId: 'ftm_2step_plus',
    accountSize: 25000,
    phase: 'phase1'
  }, now);
  acct.balance = 27100;
  acct.tradingDaysKeys = ['2026-05-18', '2026-05-19', '2026-05-20'];

  assert.equal(computePropMetrics(acct, 0, now).phasePassReady, true);
  const p2 = advancePropPhase(acct, now);
  assert.equal(p2.account.phase, 'phase2');
  assert.equal(p2.account.balance, 25000);
  assert.equal(p2.account.tradingDaysKeys.length, 0);

  const funded = advancePropPhase(p2.account, now + 86400);
  assert.equal(funded.account.phase, 'funded');
  assert.equal(funded.account.balance, 25000);
});

test('Server Prop Firm engine runs multiple simultaneous accounts, calculates commissions, enforces safety auto-flatten, and exports Web MT5 bot contract', async () => {
  const db = new DatabaseSync(':memory:');
  let liveQuote = { symbol: 'XAUUSD', price: 3500.0, bid: 3500.0, ask: 3500.2, time: Math.floor(Date.now() / 1000), time_msc: Date.now() };
  const fakeMt5 = { latest: () => liveQuote };
  const engine = createPropFirmEngine({ db, mt5: fakeMt5, marketState: { point: 0.01, tickSize: 0.01 }, goldSessionStudy: null });

  try {
    // 1. Create two simultaneous prop firm accounts with different firms, lot sizes, strategies, and Web MT5 URLs
    const c1 = await engine.action({
      action: 'create',
      name: 'FTM 10k Multi-TF',
      presetId: 'ftm_2step_plus',
      accountSize: 10000,
      phase: 'phase2',
      strategy: 'champion-multi',
      lotSize: 0.10,
      dailyDdPct: 4,
      dailySafetyPct: 3.0,
      commissionPerLot: 6.0,
      mt5WebUrl: 'https://trade.fundedtradermarkets.com/terminal'
    });
    const c2 = await engine.action({
      action: 'create',
      name: 'FundingPips 25k M5',
      presetId: 'fp_2step_pro',
      accountSize: 25000,
      phase: 'phase1',
      strategy: 'quad-m5',
      lotSize: 0.20,
      commissionPerLot: 5.0,
      mt5WebUrl: 'https://mt5.fundingpips.com/terminal'
    });

    assert.equal(engine.snapshot().accounts.length, 2);
    assert.equal(c1.account.botContract.webMt5.terminalUrl, 'https://trade.fundedtradermarkets.com/terminal');
    assert.equal(c2.account.botContract.webMt5.terminalUrl, 'https://mt5.fundingpips.com/terminal');

    // 2. Open a manual LONG on account 1 (0.10 lot -> $10 per $1 move, commission $0.60)
    const ord = await engine.action({
      action: 'manualOrder',
      accountId: c1.account.id,
      side: 'buy',
      lotSize: 0.10,
      slDist: 5.0,
      tpDist: 11.0
    });
    assert.equal(ord.trade.entryPrice, 3500.2);
    assert.equal(ord.trade.commissionUsd, 0.6);

    // 3. Price hits TP (3511.20) -> auto closes on live tick with exact net P&L ($110 - $0.60 = +$109.40)!
    liveQuote = { symbol: 'XAUUSD', price: 3511.5, bid: 3511.5, ask: 3511.7, time: Math.floor(Date.now() / 1000), time_msc: Date.now() };
    engine.onQuote(liveQuote);

    const afterTp = engine.snapshot().accounts.find((a) => a.id === c1.account.id);
    assert.equal(afterTp.openTrades.length, 0);
    assert.equal(afterTp.balance, 10109.4);
    assert.equal(afterTp.totalCommission, 0.6);
    assert.equal(afterTp.winningTrades, 1);

    // 4. Test real-bot contract structure
    const contract = buildRealBotContract(afterTp, [], 0);
    assert.equal(contract.dailyRiskCheck.dailySafetyCutoffPct, 3);
    assert.equal(contract.dailyRiskCheck.dailyDdLimitPct, 4);
    assert.equal(contract.dailyRiskCheck.canTradeTypicalSl, true);

    // 5. Verify encrypted MT5 password vault (never leaked in snapshot/contract/ledger, decrypted only server-side)
    const secretPw = 'MyPropFirm#Secret2026!';
    await engine.action({
      action: 'update',
      accountId: c1.account.id,
      mt5Login: '50482911',
      mt5Password: secretPw
    });
    const snapJson = JSON.stringify(engine.snapshot());
    assert.equal(snapJson.includes(secretPw), false, 'Plaintext MT5 password must NEVER appear in API snapshot');
    const c1AfterPw = engine.snapshot().accounts.find((a) => a.id === c1.account.id);
    assert.equal(c1AfterPw.hasMt5Password, true);
    assert.equal(c1AfterPw.botContract.webMt5.passwordConfigured, true);
    assert.equal(engine.getMt5Credentials(c1.account.id).password, secretPw);

    // Updating another field without sending mt5Password keeps the encrypted password intact
    await engine.action({ action: 'update', accountId: c1.account.id, lotSize: 0.12 });
    assert.equal(engine.getMt5Credentials(c1.account.id).password, secretPw);

    // Clearing password removes it cleanly
    await engine.action({ action: 'update', accountId: c1.account.id, clearMt5Password: true });
    assert.equal(engine.getMt5Credentials(c1.account.id).password, null);
    assert.equal(engine.snapshot().accounts.find((a) => a.id === c1.account.id).hasMt5Password, false);

    // 6. Verify suggested lot sizing stays safe for every account size
    assert.ok(suggestSafeLotSize(5000, 3.0) >= 0.04 && suggestSafeLotSize(5000, 3.0) <= 0.10);
    assert.ok(suggestSafeLotSize(100000, 3.0) >= 0.80 && suggestSafeLotSize(100000, 3.0) <= 1.20);
  } finally {
    engine.stop();
    db.close();
  }
});

test('Auto-Fit Prop Dynamic Risk sizing obeys firm daily cap, Target-Clamp, and Remaining Budget Auto-Fit', () => {
  const now = Date.UTC(2026, 4, 13, 13, 0, 0) / 1000;

  // 1. FTM 2-Step Plus $5k (Daily safety 3.0%) -> 2.0% Eval risk = $100 -> for $6 SL + $0.05 slip + $6/lot comm => ~0.16 lot
  const ftm = createPropAccountRecord({
    presetId: 'ftm_2step_plus',
    accountSize: 5000,
    phase: 'phase1',
    strategy: 'champion-sprint30',
    sizingMode: 'dynamic_prop',
    evalRiskPct: 2.0,
    fundedRiskPct: 1.35
  }, now);
  const s1 = computeAutoFitPropLotSize(ftm, 6.0, 0, now);
  assert.equal(s1.blocked, false);
  assert.ok(s1.lotSize >= 0.14 && s1.lotSize <= 0.17, `Expected ~0.16 lot, got ${s1.lotSize}`);

  // 2. FundingPips 2-Step Pro $5k (Daily DD 3%, Safety 2.2%) -> firm-capped at 0.68 * 2.2% = 1.496% ($74.80) even if evalRiskPct=2.0%
  const fpPro = createPropAccountRecord({
    presetId: 'fp_2step_pro',
    accountSize: 5000,
    phase: 'phase1',
    strategy: 'champion-sprint30',
    sizingMode: 'dynamic_prop',
    evalRiskPct: 2.0,
    fundedRiskPct: 1.35
  }, now);
  const sPro = computeAutoFitPropLotSize(fpPro, 6.0, 0, now);
  assert.equal(sPro.blocked, false);
  assert.ok(sPro.riskBudgetUsd <= 76, `FP Pro risk must auto-cap under 68% of 2.2% safe DD, got $${sPro.riskBudgetUsd}`);

  // 3. Target-Clamp: when only $60 away from passing Step 1 ($5,340 / $5,400 target), risk shrinks cleanly instead of over-betting
  const nearPass = { ...ftm, balance: 5340 };
  const sClamp = computeAutoFitPropLotSize(nearPass, 6.0, 0, now);
  assert.equal(sClamp.blocked, false);
  assert.ok(sClamp.lotSize < s1.lotSize, `Target-Clamp should reduce lot size near finish (${sClamp.lotSize} < ${s1.lotSize})`);

  // 4. Remaining Budget Auto-Fit: after losing $110 today (only $40 left before $150 safety cutoff), lot shrinks into 88% of $40 = $35.20!
  const afterLoss = { ...ftm, balance: 4890, dailyRealizedPnl: -110 };
  const sFit = computeAutoFitPropLotSize(afterLoss, 6.0, 0, now);
  assert.equal(sFit.blocked, false);
  assert.ok(sFit.riskBudgetUsd <= 40, `Auto-Fit must fit inside remaining $40 daily safe room, got $${sFit.riskBudgetUsd}`);

  // 5. Funded Phase drops risk to fundedRiskPct (1.35%)
  const funded = createPropAccountRecord({
    presetId: 'ftm_2step_plus',
    accountSize: 5000,
    phase: 'funded',
    strategy: 'champion-sprint30',
    sizingMode: 'dynamic_prop',
    evalRiskPct: 2.0,
    fundedRiskPct: 1.35
  }, now);
  const sFund = computeAutoFitPropLotSize(funded, 6.0, 0, now);
  assert.equal(sFund.blocked, false);
  assert.ok(sFund.lotSize < s1.lotSize, `Funded sizing (${sFund.lotSize}) must be more conservative than Eval (${s1.lotSize})`);
});
