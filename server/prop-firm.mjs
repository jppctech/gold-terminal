import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GOLD_APEX6R_CONFIG,
  GOLD_CHAMPION_CONFIG,
  GOLD_FUSION_CONFIG,
  GOLD_SHIFTSCALP_CONFIG,
  GOLD_SPRINT30_CONFIG
} from '../lib/gold-champion-quad.mjs';
import { goldClockId, goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { isGoldUsd } from '../lib/gold-session-breakout.mjs';
import {
  PROP_FIRMS,
  PROP_FIRM_PRESETS,
  PROP_STRATEGIES,
  PROP_STRATEGY_MAP,
  XAU_OUNCES_PER_LOT,
  advancePropPhase,
  applyPropBalanceSync,
  applyPropWithdrawal,
  buildRealBotContract,
  canOpenPropTrade,
  clamp,
  computeAutoFitPropLotSize,
  computePropMetrics,
  createPropAccountRecord,
  propTradingDayKey,
  rolloverPropAccountDay,
  round2,
  roundTick,
  simulatePropChallenge
} from '../lib/prop-firm-rules.mjs';

const MINUTE = 60;
const DAY = 86400;

function sanitizeWebUrl(raw) {
  const s = String(raw || '').trim().slice(0, 300);
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {}
  return '';
}

function normalizeQuote(q, fallbackSpread = 0.20) {
  if (!q || !Number.isFinite(q.price)) return null;
  const bid = Number.isFinite(q.bid) && q.bid > 0 ? q.bid : q.price;
  const ask = Number.isFinite(q.ask) && q.ask > 0 ? q.ask : Number((bid + fallbackSpread).toFixed(3));
  return {
    symbol: q.symbol || 'XAUUSD',
    price: q.price,
    bid,
    ask: Math.max(bid, ask),
    spread: Number(Math.max(0, ask - bid).toFixed(3)),
    time: q.time || Math.floor(Date.now() / 1000),
    time_msc: q.time_msc || Date.now()
  };
}

function tradeFloatingPnl(trade, quote) {
  if (!quote) return 0;
  const mark = trade.side === 1 ? quote.bid : quote.ask;
  const gross = trade.side * (mark - trade.entryPrice) * trade.lotSize * XAU_OUNCES_PER_LOT;
  return round2(gross - (trade.commissionUsd || 0));
}

function loadVaultKey(vaultDir) {
  if (process.env.PROP_VAULT_KEY && /^[a-f\d]{64}$/i.test(process.env.PROP_VAULT_KEY.trim())) {
    return Buffer.from(process.env.PROP_VAULT_KEY.trim(), 'hex');
  }
  if (!vaultDir) return randomBytes(32);
  mkdirSync(vaultDir, { recursive: true });
  const keyPath = join(vaultDir, '.prop-vault.key');
  if (existsSync(keyPath)) {
    const raw = readFileSync(keyPath, 'utf8').trim();
    if (/^[a-f\d]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  }
  const key = randomBytes(32);
  writeFileSync(keyPath, key.toString('hex') + '\n', { mode: 0o600 });
  return key;
}

function encryptSecret(plain, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64')
  };
}

function decryptSecret(row, key) {
  if (!row?.iv || !row?.tag || !row?.ciphertext) return null;
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(row.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(row.tag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(row.ciphertext, 'base64')),
    decipher.final()
  ]);
  return plain.toString('utf8');
}

export function createPropFirmEngine({ db, mt5, marketState, goldSessionStudy, vaultDir = null }) {
  const vaultKey = loadVaultKey(vaultDir);
  db.exec(`
    CREATE TABLE IF NOT EXISTS prop_accounts (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS prop_credentials (
      account_id TEXT PRIMARY KEY,
      iv TEXT NOT NULL,
      tag TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS prop_trades (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      opened_at INTEGER NOT NULL,
      closed_at INTEGER,
      status TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS prop_trades_acct ON prop_trades(account_id, opened_at DESC);
    CREATE TABLE IF NOT EXISTS prop_ledger (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      type TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS prop_ledger_acct ON prop_ledger(account_id, created_at DESC);
  `);

  const stmtSaveAccount = db.prepare('INSERT OR REPLACE INTO prop_accounts(id, data, updated) VALUES(?, ?, ?)');
  const stmtDeleteAccount = db.prepare('DELETE FROM prop_accounts WHERE id = ?');
  const stmtDeleteAccountTrades = db.prepare('DELETE FROM prop_trades WHERE account_id = ?');
  const stmtDeleteAccountLedger = db.prepare('DELETE FROM prop_ledger WHERE account_id = ?');
  const stmtAllAccounts = db.prepare('SELECT id, data FROM prop_accounts ORDER BY updated DESC');

  const stmtSaveCred = db.prepare('INSERT OR REPLACE INTO prop_credentials(account_id, iv, tag, ciphertext, updated) VALUES(?, ?, ?, ?, ?)');
  const stmtGetCred = db.prepare('SELECT iv, tag, ciphertext, updated FROM prop_credentials WHERE account_id = ?');
  const stmtDeleteCred = db.prepare('DELETE FROM prop_credentials WHERE account_id = ?');

  const stmtSaveTrade = db.prepare(`
    INSERT OR REPLACE INTO prop_trades(id, account_id, opened_at, closed_at, status, data)
    VALUES(?, ?, ?, ?, ?, ?)
  `);
  const stmtOpenTrades = db.prepare("SELECT data FROM prop_trades WHERE status = 'open' ORDER BY opened_at ASC");
  const stmtRecentTrades = db.prepare('SELECT data FROM prop_trades WHERE account_id = ? ORDER BY opened_at DESC LIMIT ?');

  const stmtAddLedger = db.prepare('INSERT INTO prop_ledger(id, account_id, created_at, type, data) VALUES(?, ?, ?, ?, ?)');
  const stmtRecentLedger = db.prepare('SELECT id, created_at, type, data FROM prop_ledger WHERE account_id = ? ORDER BY created_at DESC LIMIT ?');

  const accounts = new Map();
  const openTradesByAccount = new Map();
  const lastPeakPersist = new Map();

  for (const row of stmtAllAccounts.all()) {
    try {
      const acct = JSON.parse(row.data);
      accounts.set(acct.id, acct);
      openTradesByAccount.set(acct.id, []);
    } catch {}
  }
  for (const row of stmtOpenTrades.all()) {
    try {
      const tr = JSON.parse(row.data);
      if (accounts.has(tr.accountId)) {
        openTradesByAccount.get(tr.accountId).push(tr);
      }
    } catch {}
  }

  let latestQuote = normalizeQuote(mt5?.latest?.());
  let pollBusy = false;

  function persistAccount(acct) {
    acct.updatedAt = Math.floor(Date.now() / 1000);
    accounts.set(acct.id, acct);
    stmtSaveAccount.run(acct.id, JSON.stringify(acct), acct.updatedAt);
  }

  function addLedger(accountId, type, payload, createdAt = Math.floor(Date.now() / 1000)) {
    const id = `led_${createdAt}_${randomUUID().slice(0, 8)}`;
    stmtAddLedger.run(id, accountId, createdAt, type, JSON.stringify(payload));
  }

  function getOpenTrades(accountId) {
    let list = openTradesByAccount.get(accountId);
    if (!list) {
      list = [];
      openTradesByAccount.set(accountId, list);
    }
    return list;
  }

  function totalFloating(accountId, quote = latestQuote) {
    const list = getOpenTrades(accountId);
    if (!list.length || !quote) return 0;
    let sum = 0;
    for (const tr of list) sum += tradeFloatingPnl(tr, quote);
    return round2(sum);
  }

  function closeTradeInternal(account, trade, exitPrice, exitReason, nowUtc = Math.floor(Date.now() / 1000)) {
    const list = getOpenTrades(account.id);
    const idx = list.findIndex((t) => t.id === trade.id);
    if (idx !== -1) list.splice(idx, 1);

    const tickSize = marketState?.tickSize || marketState?.point || 0.01;
    const fillExit = roundTick(exitPrice, tickSize);
    const grossPnl = round2(trade.side * (fillExit - trade.entryPrice) * trade.lotSize * XAU_OUNCES_PER_LOT);
    const commissionUsd = round2(trade.commissionUsd || 0);
    const netPnl = round2(grossPnl - commissionUsd);
    const slDist = Math.abs(trade.entryPrice - (trade.initialStop || trade.stopPrice || trade.entryPrice));
    const rMultiple = slDist > 1e-6 ? Number(((trade.side * (fillExit - trade.entryPrice)) / slDist).toFixed(2)) : 0;

    const closed = {
      ...trade,
      status: 'closed',
      exitPrice: fillExit,
      closedAt: nowUtc,
      exitReason,
      grossPnlUsd: grossPnl,
      netPnlUsd: netPnl,
      rMultiple
    };
    stmtSaveTrade.run(closed.id, account.id, closed.openedAt, nowUtc, 'closed', JSON.stringify(closed));

    const dayKey = propTradingDayKey(nowUtc, account.rolloverOffsetHours);
    if (!Array.isArray(account.tradingDaysKeys)) account.tradingDaysKeys = [];
    if (!account.tradingDaysKeys.includes(dayKey)) account.tradingDaysKeys.push(dayKey);

    account.balance = round2(account.balance + netPnl);
    account.dailyRealizedPnl = round2((account.dailyRealizedPnl || 0) + netPnl);
    account.dailyCommission = round2((account.dailyCommission || 0) + commissionUsd);
    account.dailyTradesCount = (account.dailyTradesCount || 0) + 1;
    account.totalRealizedPnl = round2((account.totalRealizedPnl || 0) + netPnl);
    account.totalCommission = round2((account.totalCommission || 0) + commissionUsd);
    account.totalTrades = (account.totalTrades || 0) + 1;
    if (netPnl > 0) account.winningTrades = (account.winningTrades || 0) + 1;
    account.bestDayPnlUsd = round2(Math.max(account.bestDayPnlUsd || 0, account.dailyRealizedPnl));

    const metrics = computePropMetrics(account, totalFloating(account.id), nowUtc);
    account.highWaterEquity = Math.max(account.highWaterEquity || account.initialBalance, metrics.highWaterEquity);

    persistAccount(account);
    addLedger(account.id, 'trade_close', {
      tradeId: closed.id,
      side: closed.side === 1 ? 'LONG' : 'SHORT',
      engine: closed.engine,
      strategy: closed.strategy,
      lotSize: closed.lotSize,
      entryPrice: closed.entryPrice,
      exitPrice: fillExit,
      exitReason,
      grossPnlUsd: grossPnl,
      commissionUsd,
      netPnlUsd: netPnl,
      rMultiple,
      balanceAfter: account.balance
    }, nowUtc);

    return closed;
  }

  function closeAllForAccount(account, exitReason, quote = latestQuote, nowUtc = Math.floor(Date.now() / 1000)) {
    const list = [...getOpenTrades(account.id)];
    const closed = [];
    for (const tr of list) {
      const exitPx = quote ? (tr.side === 1 ? quote.bid : quote.ask) : tr.entryPrice;
      closed.push(closeTradeInternal(account, tr, exitPx, exitReason, nowUtc));
    }
    return closed;
  }

  function openTradeInternal(account, params, quote = latestQuote, nowUtc = Math.floor(Date.now() / 1000)) {
    if (!quote) throw Object.assign(Error('Waiting for live XAUUSD quote from MT5.'), { status: 503 });
    const tickSize = marketState?.tickSize || marketState?.point || 0.01;
    const side = params.side === -1 || params.side === 'short' || params.side === 'sell' ? -1 : 1;
    const lotSize = clamp(Number(params.lotSize ?? account.lotSize), 0.01, 100);
    const entryPrice = roundTick(side === 1 ? quote.ask : quote.bid, tickSize);

    let stopPrice = Number.isFinite(Number(params.stopPrice)) && Number(params.stopPrice) > 0
      ? roundTick(Number(params.stopPrice), tickSize)
      : null;
    let targetPrice = Number.isFinite(Number(params.targetPrice)) && Number(params.targetPrice) > 0
      ? roundTick(Number(params.targetPrice), tickSize)
      : null;

    const slDistUsd = Number.isFinite(Number(params.slDist)) && Number(params.slDist) > 0
      ? Number(params.slDist)
      : stopPrice
        ? Math.abs(entryPrice - stopPrice)
        : 6.0;
    const tpDistUsd = Number.isFinite(Number(params.tpDist)) && Number(params.tpDist) > 0
      ? Number(params.tpDist)
      : targetPrice
        ? Math.abs(targetPrice - entryPrice)
        : roundTick(slDistUsd * GOLD_CHAMPION_CONFIG.rr, tickSize);

    if (!stopPrice) stopPrice = roundTick(entryPrice - side * slDistUsd, tickSize);
    if (!targetPrice) targetPrice = roundTick(entryPrice + side * tpDistUsd, tickSize);

    if (side === 1 && stopPrice >= entryPrice) throw Object.assign(Error('Long Stop Loss must be below entry price.'), { status: 400 });
    if (side === -1 && stopPrice <= entryPrice) throw Object.assign(Error('Short Stop Loss must be above entry price.'), { status: 400 });
    if (side === 1 && targetPrice <= entryPrice) throw Object.assign(Error('Long Take Profit must be above entry price.'), { status: 400 });
    if (side === -1 && targetPrice >= entryPrice) throw Object.assign(Error('Short Take Profit must be below entry price.'), { status: 400 });

    const actualSlDist = Math.abs(entryPrice - stopPrice);
    const commissionUsd = round2(account.commissionPerLot * lotSize);
    const plannedRiskUsd = round2((actualSlDist + GOLD_CHAMPION_CONFIG.slippageSideUsd) * lotSize * XAU_OUNCES_PER_LOT + commissionUsd);

    const openTrades = getOpenTrades(account.id);
    const floating = totalFloating(account.id, quote);
    const gate = canOpenPropTrade(account, plannedRiskUsd, openTrades.length, floating, nowUtc);
    if (!gate.allowed) {
      return { opened: false, gate };
    }

    const beTriggerPrice = params.beTriggerPrice !== undefined
      ? params.beTriggerPrice
      : (
          params.strategy && params.strategy !== 'manual'
            ? roundTick(entryPrice + side * GOLD_CHAMPION_CONFIG.beTriggerR * actualSlDist, tickSize)
            : null
        );
    const beLockStop = params.beLockStop !== undefined
      ? params.beLockStop
      : (
          params.strategy && params.strategy !== 'manual'
            ? roundTick(entryPrice + side * GOLD_CHAMPION_CONFIG.beLockR * actualSlDist, tickSize)
            : null
        );
    const ladderTriggerPrice = params.ladderTriggerPrice ?? (
      params.strategy === 'champion-sprint30' && account.phase === 'funded'
        ? roundTick(entryPrice + side * 1.3 * actualSlDist, tickSize)
        : null
    );
    const ladderLockStop = params.ladderLockStop ?? (
      params.strategy === 'champion-sprint30' && account.phase === 'funded'
        ? roundTick(entryPrice + side * 0.65 * actualSlDist, tickSize)
        : null
    );
    const rawLadderStages = Array.isArray(params.ladderStages) && params.ladderStages.length
      ? params.ladderStages
      : (params.strategy === 'champion-apex6r' ? GOLD_APEX6R_CONFIG.ladderStages : null);
    const ladderStages = rawLadderStages
      ? rawLadderStages.map((stg) => {
          const trigR = Array.isArray(stg) ? stg[0] : stg.trigR;
          const lockR = Array.isArray(stg) ? stg[1] : stg.lockR;
          return {
            trigR,
            lockR,
            triggerPrice: roundTick(entryPrice + side * trigR * actualSlDist, tickSize),
            lockStop: roundTick(entryPrice + side * lockR * actualSlDist, tickSize)
          };
        })
      : null;
    const maxHoldMinutes = Number.isFinite(Number(params.maxHoldMinutes)) && Number(params.maxHoldMinutes) > 0
      ? Number(params.maxHoldMinutes)
      : (params.strategy === 'champion-shift-scalp' ? GOLD_SHIFTSCALP_CONFIG.maxHoldMinutes : null);

    const trade = {
      id: `pt_${nowUtc}_${randomUUID().slice(0, 8)}`,
      accountId: account.id,
      phase: account.phase,
      symbol: 'XAUUSD',
      side,
      strategy: params.strategy || 'manual',
      engine: params.engine || 'Manual',
      lotSize: Number(lotSize.toFixed(2)),
      entryPrice,
      initialStop: stopPrice,
      stopPrice,
      targetPrice,
      beTriggerPrice,
      beLockStop,
      beLocked: false,
      ladderTriggerPrice,
      ladderLockStop,
      ladderStages,
      ladderStageHit: 0,
      ladderLocked: false,
      maxHoldMinutes,
      commissionUsd,
      plannedRiskUsd,
      openedAt: nowUtc,
      closedAt: null,
      status: 'open'
    };

    openTrades.push(trade);
    stmtSaveTrade.run(trade.id, account.id, nowUtc, null, 'open', JSON.stringify(trade));
    addLedger(account.id, 'trade_open', {
      tradeId: trade.id,
      side: side === 1 ? 'LONG' : 'SHORT',
      strategy: trade.strategy,
      engine: trade.engine,
      lotSize: trade.lotSize,
      entryPrice,
      stopPrice,
      targetPrice,
      commissionUsd,
      plannedRiskUsd
    }, nowUtc);

    return { opened: true, trade, gate };
  }

  function evaluateAccountOnQuote(account, quote, nowUtc) {
    if (!account || account.status === 'breached') return;

    // 1. Check daily rollover
    const roll = rolloverPropAccountDay(account, totalFloating(account.id, quote), nowUtc);
    if (roll.rolled) {
      Object.assign(account, roll.account);
      persistAccount(account);
      addLedger(account.id, 'daily_rollover', roll.ledgerEntry, nowUtc);
    }

    if (account.status !== 'active') return;

    // 2. Check open positions for SL / TP / BE Lock / EOD Flat
    const openTrades = [...getOpenTrades(account.id)];
    const modUtc = Math.floor((nowUtc % DAY) / MINUTE);
    for (const tr of openTrades) {
      const mark = tr.side === 1 ? quote.bid : quote.ask;
      if (tr.stopPrice && tr.side * (mark - tr.stopPrice) <= 0) {
        closeTradeInternal(account, tr, mark, tr.ladderLocked ? 'LADDER' : tr.beLocked ? 'BE' : 'SL', nowUtc);
        continue;
      }
      if (tr.targetPrice && tr.side * (mark - tr.targetPrice) >= 0) {
        closeTradeInternal(account, tr, tr.targetPrice, 'TP', nowUtc);
        continue;
      }
      if (tr.strategy !== 'manual' && modUtc >= GOLD_CHAMPION_CONFIG.eodFlatMinuteUtc) {
        closeTradeInternal(account, tr, mark, 'EOD', nowUtc);
        continue;
      }
      if (tr.maxHoldMinutes && nowUtc - (tr.openedAt || nowUtc) >= tr.maxHoldMinutes * MINUTE) {
        closeTradeInternal(account, tr, mark, 'TIME', nowUtc);
        continue;
      }
      if (Array.isArray(tr.ladderStages) && tr.ladderStages.length) {
        let updated = false;
        for (let stIdx = 0; stIdx < tr.ladderStages.length; stIdx++) {
          const stg = tr.ladderStages[stIdx];
          if (stIdx + 1 <= (tr.ladderStageHit || 0)) continue;
          if (tr.side * (mark - stg.triggerPrice) >= 0) {
            if (tr.side * (stg.lockStop - tr.stopPrice) > 0) tr.stopPrice = stg.lockStop;
            tr.beLocked = true;
            if (stIdx >= 1) tr.ladderLocked = true;
            tr.ladderStageHit = stIdx + 1;
            updated = true;
          }
        }
        if (updated) {
          stmtSaveTrade.run(tr.id, account.id, tr.openedAt, null, 'open', JSON.stringify(tr));
          addLedger(account.id, 'be_lock', {
            tradeId: tr.id,
            newStop: tr.stopPrice,
            note: `${tr.strategy === 'champion-shift-scalp' ? 'Shift-Scalper' : 'Apex 6R'} Ladder Stage ${tr.ladderStageHit} Locked`
          }, nowUtc);
        }
      } else if (!tr.ladderLocked && tr.ladderTriggerPrice && tr.ladderLockStop && tr.side * (mark - tr.ladderTriggerPrice) >= 0) {
        if (tr.side * (tr.ladderLockStop - tr.stopPrice) > 0) {
          tr.stopPrice = tr.ladderLockStop;
        }
        tr.beLocked = true;
        tr.ladderLocked = true;
        tr.ladderLockTime = nowUtc;
        stmtSaveTrade.run(tr.id, account.id, tr.openedAt, null, 'open', JSON.stringify(tr));
        addLedger(account.id, 'be_lock', {
          tradeId: tr.id,
          newStop: tr.stopPrice,
          triggerPrice: tr.ladderTriggerPrice,
          note: 'Funded Ladder Lock (+0.65R secured)'
        }, nowUtc);
      } else if (!tr.beLocked && tr.beTriggerPrice && tr.beLockStop && tr.side * (mark - tr.beTriggerPrice) >= 0) {
        tr.stopPrice = tr.beLockStop;
        tr.beLocked = true;
        tr.beLockTime = nowUtc;
        stmtSaveTrade.run(tr.id, account.id, tr.openedAt, null, 'open', JSON.stringify(tr));
        addLedger(account.id, 'be_lock', {
          tradeId: tr.id,
          newStop: tr.beLockStop,
          triggerPrice: tr.beTriggerPrice
        }, nowUtc);
      }
    }

    // 3. Recompute live drawdown / safety / hard breach
    const floating = totalFloating(account.id, quote);
    const metrics = computePropMetrics(account, floating, nowUtc);
    let dirtyPeaks = false;

    if (metrics.highWaterEquity > (account.highWaterEquity || account.initialBalance) + 0.01) {
      account.highWaterEquity = metrics.highWaterEquity;
      dirtyPeaks = true;
    }
    if (metrics.dailyLossPct > (account.peakDailyDdPct || 0) + 0.01) {
      account.peakDailyDdPct = metrics.dailyLossPct;
      dirtyPeaks = true;
    }
    if (metrics.maxDdUsedPct > (account.peakMaxDdPct || 0) + 0.01) {
      account.peakMaxDdPct = metrics.maxDdUsedPct;
      dirtyPeaks = true;
    }

    // Hard Daily / Max DD Breach
    if (metrics.hardBreachReason) {
      closeAllForAccount(account, 'BREACH_FLAT', quote, nowUtc);
      account.status = 'breached';
      account.breachReason = metrics.hardBreachReason;
      account.breachedAt = nowUtc;
      account.autoEnabled = false;
      persistAccount(account);
      addLedger(account.id, 'breach', {
        reason: metrics.hardBreachReason,
        equity: metrics.equity,
        balance: account.balance,
        dailyLossPct: metrics.dailyLossPct,
        maxDdUsedPct: metrics.maxDdUsedPct
      }, nowUtc);
      return;
    }

    // Daily Safety Cutoff Trigger (e.g. 3.0% inside 4.0% firm limit)
    if (metrics.dailySafetyTriggered && !account.dailySafetyHalted) {
      if (account.autoFlattenOnSafety && getOpenTrades(account.id).length) {
        closeAllForAccount(account, 'SAFETY_FLAT', quote, nowUtc);
      }
      account.dailySafetyHalted = true;
      account.dailySafetyReason = `Daily safety cutoff (${account.rules.dailySafetyPct}%) hit — trading halted until next server day rollover.`;
      persistAccount(account);
      addLedger(account.id, 'safety_halt', {
        reason: account.dailySafetyReason,
        dailyLossPct: metrics.dailyLossPct,
        dailySafetyPct: account.rules.dailySafetyPct,
        dailyDdPct: account.rules.dailyDdPct,
        equity: metrics.equity
      }, nowUtc);
      return;
    }

    if (dirtyPeaks) {
      const lastP = lastPeakPersist.get(account.id) || 0;
      if (nowUtc - lastP >= 10) {
        lastPeakPersist.set(account.id, nowUtc);
        persistAccount(account);
      }
    }
  }

  function onQuote(rawQuote) {
    if (!rawQuote) return;
    if (rawQuote.symbol && !isGoldUsd(rawQuote.symbol)) return;
    const quote = normalizeQuote(rawQuote);
    if (!quote) return;
    latestQuote = quote;
    const nowUtc = Math.floor(Date.now() / 1000);
    for (const acct of accounts.values()) {
      try {
        evaluateAccountOnQuote(acct, quote, nowUtc);
      } catch {}
    }
  }

  async function pollAutoStrategies() {
    if (pollBusy || !goldSessionStudy || !latestQuote) return;
    const activeAuto = [...accounts.values()].filter(
      (a) => a.status === 'active' && a.autoEnabled && a.strategy !== 'manual'
    );
    if (!activeAuto.length) return;

    const nowUtc = Math.floor(Date.now() / 1000);
    // Do not trade on stale quotes (> 45s old)
    if (nowUtc - (latestQuote.time || 0) > 45 && Date.now() - (latestQuote.time_msc || 0) > 45000) return;

    pollBusy = true;
    try {
      const needMulti = activeAuto.some((a) => a.strategy === 'champion-multi' || a.strategy === 'both');
      const needM5 = activeAuto.some((a) => a.strategy === 'quad-m5' || a.strategy === 'both');
      const needFusion = activeAuto.some((a) => a.strategy === 'champion-fusion');
      const needSprintEval = activeAuto.some((a) => a.strategy === 'champion-sprint30' && a.phase !== 'funded');
      const needSprintFunded = activeAuto.some((a) => a.strategy === 'champion-sprint30' && a.phase === 'funded');
      const needApex6r = activeAuto.some((a) => a.strategy === 'champion-apex6r');
      const needShiftScalp = activeAuto.some((a) => a.strategy === 'champion-shift-scalp');
      const studies = {};
      if (needMulti) {
        try {
          studies['champion-multi'] = await goldSessionStudy(new URLSearchParams({ study: 'champion-multi' }), nowUtc);
        } catch {}
      }
      if (needM5) {
        try {
          studies['quad-m5'] = await goldSessionStudy(new URLSearchParams({ study: 'quad-m5' }), nowUtc);
        } catch {}
      }
      if (needFusion) {
        try {
          studies['champion-fusion'] = await goldSessionStudy(new URLSearchParams({ study: 'champion-fusion' }), nowUtc);
        } catch {}
      }
      if (needSprintEval) {
        try {
          studies['champion-sprint30:eval'] = await goldSessionStudy(new URLSearchParams({ study: 'champion-sprint30', phase: 'eval' }), nowUtc);
        } catch {}
      }
      if (needSprintFunded) {
        try {
          studies['champion-sprint30:funded'] = await goldSessionStudy(new URLSearchParams({ study: 'champion-sprint30', phase: 'funded' }), nowUtc);
        } catch {}
      }
      if (needApex6r) {
        try {
          studies['champion-apex6r'] = await goldSessionStudy(new URLSearchParams({ study: 'champion-apex6r' }), nowUtc);
        } catch {}
      }
      if (needShiftScalp) {
        try {
          studies['champion-shift-scalp'] = await goldSessionStudy(new URLSearchParams({ study: 'champion-shift-scalp' }), nowUtc);
        } catch {}
      }

      for (const acct of activeAuto) {
        evaluateAccountOnQuote(acct, latestQuote, nowUtc);
        if (acct.status !== 'active') continue;

        const modes = acct.strategy === 'both' ? ['champion-multi', 'quad-m5'] : [acct.strategy];
        for (const mode of modes) {
          const studyKey = mode === 'champion-sprint30'
            ? `champion-sprint30:${acct.phase === 'funded' ? 'funded' : 'eval'}`
            : mode;
          const study = studies[studyKey];
          const sig = study?.active;
          if (!sig) continue;
          // Strategy #3 enforces max 3 trades/day on live paper prop accounts too
          if (mode === 'champion-fusion' && (acct.dailyTradesCount || 0) + getOpenTrades(acct.id).length >= GOLD_FUSION_CONFIG.maxTradesPerDay) {
            continue;
          }
          // Only take fresh setups (<= 6 minutes old) so enabling auto-trade never backfills old signals
          const sigTime = sig.entryTime || sig.signalTime || 0;
          if (!sigTime || nowUtc - sigTime > 360) continue;

          const sigKey = `${mode}:${sigTime}:${sig.engine}:${sig.side}`;
          if (!Array.isArray(acct.lastSignalKeys)) acct.lastSignalKeys = [];
          if (acct.lastSignalKeys.includes(sigKey)) continue;

          const openForAcct = getOpenTrades(acct.id);
          if (openForAcct.some((t) => t.strategy === mode)) continue;

          let orderLot = acct.lotSize;
          if (acct.sizingMode === 'dynamic_prop') {
            const sized = computeAutoFitPropLotSize(acct, sig.slDist, totalFloating(acct.id, latestQuote), nowUtc);
            if (sized.blocked || sized.lotSize <= 0) continue;
            orderLot = sized.lotSize;
          }

          const res = openTradeInternal(acct, {
            side: sig.side,
            strategy: mode,
            engine: sig.engine,
            lotSize: orderLot,
            slDist: sig.slDist,
            tpDist: sig.tpDist,
            beTriggerPrice: sig.beTriggerPrice ?? sig.beTrigger ?? null,
            beLockStop: sig.beLockStop ?? null,
            ladderStages: sig.ladderStages ?? null,
            maxHoldMinutes: sig.maxHoldMinutes ?? null
          }, latestQuote, nowUtc);

          if (res.opened) {
            acct.lastSignalKeys = [...acct.lastSignalKeys.slice(-39), sigKey];
            persistAccount(acct);
          } else {
            if (!Array.isArray(acct.lastBlockedSignalKeys)) acct.lastBlockedSignalKeys = [];
            if (!acct.lastBlockedSignalKeys.includes(sigKey)) {
              acct.lastBlockedSignalKeys = [...acct.lastBlockedSignalKeys.slice(-39), sigKey];
              persistAccount(acct);
              addLedger(acct.id, 'signal_blocked', {
                strategy: mode,
                engine: sig.engine,
                side: sig.side === 1 ? 'LONG' : 'SHORT',
                code: res.gate.code,
                reason: res.gate.reason,
                plannedRiskUsd: res.gate.plannedRiskUsd
              }, nowUtc);
            }
          }
        }
      }
    } finally {
      pollBusy = false;
    }
  }

  const pollTimer = setInterval(() => {
    pollAutoStrategies().catch(() => {});
  }, 5000);
  pollTimer.unref?.();

  function enrichAccount(acct, nowUtc = Math.floor(Date.now() / 1000)) {
    const openRaw = getOpenTrades(acct.id);
    const openTrades = openRaw.map((tr) => ({
      ...tr,
      currentPrice: latestQuote ? (tr.side === 1 ? latestQuote.bid : latestQuote.ask) : tr.entryPrice,
      floatingPnlUsd: tradeFloatingPnl(tr, latestQuote)
    }));
    const floatingPnl = round2(openTrades.reduce((s, t) => s + t.floatingPnlUsd, 0));
    const metrics = computePropMetrics(acct, floatingPnl, nowUtc);
    const recentTrades = stmtRecentTrades.all(acct.id, 60).map((r) => JSON.parse(r.data));
    const ledger = stmtRecentLedger.all(acct.id, 60).map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      type: r.type,
      ...JSON.parse(r.data)
    }));
    const credRow = stmtGetCred.get(acct.id);
    const hasMt5Password = Boolean(credRow);
    const mt5PasswordUpdatedAt = credRow?.updated ?? null;
    const enrichedBase = { ...acct, hasMt5Password, mt5PasswordUpdatedAt };
    const botContract = buildRealBotContract(enrichedBase, openTrades, floatingPnl, nowUtc);
    return {
      ...enrichedBase,
      metrics,
      openTrades,
      recentTrades,
      ledger,
      botContract
    };
  }

  function snapshot() {
    const nowUtc = Math.floor(Date.now() / 1000);
    if (!latestQuote) latestQuote = normalizeQuote(mt5?.latest?.());
    const list = [...accounts.values()]
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .map((acct) => enrichAccount(acct, nowUtc));
    return {
      quote: latestQuote,
      firms: PROP_FIRMS,
      presets: PROP_FIRM_PRESETS,
      strategies: PROP_STRATEGIES,
      accounts: list,
      serverTimeUtc: nowUtc
    };
  }

  function loadHistoryForSimulation() {
    if (!mt5) throw Object.assign(Error('MT5 local history store is required for challenge simulation.'), { status: 404 });
    const feed = mt5.identity?.() || '';
    const clockId = goldClockId(feed);
    const clock = goldHistoryClock(clockId);
    const conv = (bars) => (clockId ? bars.map((b) => ({ ...b, time: clock.toUtc(b.time) })) : bars);

    const minutes = conv(mt5.allCandles('1m', 200000));
    const m5 = conv(mt5.allCandles('5m', 60000));
    const h1 = conv(mt5.allCandles('1h', 12000));
    const h4 = conv(mt5.allCandles('4h', 4000));
    const d1 = conv(mt5.allCandles('1D', 1500));

    return {
      minutes,
      days: d1,
      frames: { '5m': m5, '1h': h1, '4h': h4, '1D': d1 },
      point: marketState?.point || 0.01,
      tickSize: marketState?.tickSize || marketState?.point || 0.01
    };
  }

  async function action(body) {
    const act = String(body?.action || '');
    const nowUtc = Math.floor(Date.now() / 1000);
    if (!latestQuote) latestQuote = normalizeQuote(mt5?.latest?.());

    if (act === 'create') {
      const cleaned = {
        ...body,
        mt5WebUrl: body.mt5WebUrl !== undefined ? sanitizeWebUrl(body.mt5WebUrl) : undefined
      };
      delete cleaned.mt5Password;
      const acct = createPropAccountRecord(cleaned, nowUtc);
      openTradesByAccount.set(acct.id, []);
      persistAccount(acct);
      if (typeof body.mt5Password === 'string' && body.mt5Password.length > 0) {
        const enc = encryptSecret(body.mt5Password.slice(0, 200), vaultKey);
        stmtSaveCred.run(acct.id, enc.iv, enc.tag, enc.ciphertext, nowUtc);
      }
      addLedger(acct.id, 'account_created', {
        presetId: acct.presetId,
        firmName: acct.firmName,
        accountSize: acct.accountSize,
        phase: acct.phase,
        strategy: acct.strategy,
        lotSize: acct.lotSize,
        dailyDdPct: acct.rules.dailyDdPct,
        dailySafetyPct: acct.rules.dailySafetyPct,
        maxDdPct: acct.rules.maxDdPct,
        ddType: acct.rules.ddType
      }, nowUtc);
      return { ok: true, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'simulate') {
      const existing = body.accountId ? accounts.get(body.accountId) : null;
      const cfg = existing
        ? {
            ...existing,
            strategy: PROP_STRATEGY_MAP[body.strategy] ? body.strategy : existing.strategy,
            sizingMode: body.sizingMode === 'dynamic_prop' || body.sizingMode === 'fixed' ? body.sizingMode : (existing.sizingMode || 'fixed'),
            evalRiskPct: body.evalRiskPct !== undefined ? clamp(Number(body.evalRiskPct) || 2.0, 0.25, 3.0) : (existing.evalRiskPct ?? 2.0),
            fundedRiskPct: body.fundedRiskPct !== undefined ? clamp(Number(body.fundedRiskPct) || 1.35, 0.25, 2.5) : (existing.fundedRiskPct ?? 1.35),
            lotSize: body.lotSize !== undefined ? clamp(Number(body.lotSize) || existing.lotSize, 0.01, 100) : existing.lotSize,
            dailySafetyPct: body.dailySafetyPct !== undefined ? Number(body.dailySafetyPct) : existing.rules.dailySafetyPct,
            commissionPerLot: body.commissionPerLot !== undefined ? Number(body.commissionPerLot) : existing.commissionPerLot,
            startPhase: body.startPhase || 'phase1'
          }
        : { ...body, startPhase: body.startPhase || 'phase1' };

      const history = loadHistoryForSimulation();
      const simulation = simulatePropChallenge(cfg, history, {
        point: history.point,
        tickSize: history.tickSize
      });
      return { ok: true, simulation };
    }

    const acct = accounts.get(String(body?.accountId || ''));
    if (!acct) throw Object.assign(Error('Prop firm account not found.'), { status: 404 });

    if (act === 'update') {
      if (body.name !== undefined) acct.name = String(body.name).trim().slice(0, 64) || acct.name;
      if (body.strategy !== undefined && PROP_STRATEGY_MAP[body.strategy]) {
        acct.strategy = body.strategy;
        if (acct.strategy === 'manual') acct.autoEnabled = false;
      }
      if (body.sizingMode === 'dynamic_prop' || body.sizingMode === 'fixed') {
        acct.sizingMode = body.sizingMode;
      }
      if (body.evalRiskPct !== undefined) {
        acct.evalRiskPct = round2(clamp(Number(body.evalRiskPct) || 2.0, 0.25, 3.0));
      }
      if (body.fundedRiskPct !== undefined) {
        acct.fundedRiskPct = round2(clamp(Number(body.fundedRiskPct) || 1.35, 0.25, 2.5));
      }
      if (body.lotSize !== undefined) {
        const ls = Number(body.lotSize);
        if (!Number.isFinite(ls) || ls < 0.01 || ls > 100) throw Object.assign(Error('Lot size must be between 0.01 and 100.'), { status: 400 });
        acct.lotSize = Number(ls.toFixed(2));
      }
      if (body.autoEnabled !== undefined) acct.autoEnabled = Boolean(body.autoEnabled) && acct.strategy !== 'manual' && acct.status === 'active';
      if (body.autoFlattenOnSafety !== undefined) acct.autoFlattenOnSafety = Boolean(body.autoFlattenOnSafety);
      if (body.maxConcurrentTrades !== undefined) acct.maxConcurrentTrades = clamp(Math.round(Number(body.maxConcurrentTrades) || 1), 1, 6);
      if (body.commissionPerLot !== undefined) acct.commissionPerLot = round2(clamp(Number(body.commissionPerLot) || 0, 0, 100));
      if (body.rolloverOffsetHours !== undefined) acct.rolloverOffsetHours = clamp(Number(body.rolloverOffsetHours) || 0, -12, 14);
      if (body.dailyDdPct !== undefined) acct.rules.dailyDdPct = round2(clamp(Number(body.dailyDdPct), 0.5, 50));
      if (body.dailySafetyPct !== undefined) {
        acct.rules.dailySafetyPct = round2(clamp(Number(body.dailySafetyPct), 0.25, Math.max(0.25, acct.rules.dailyDdPct - 0.1)));
      }
      if (body.maxDdPct !== undefined) acct.rules.maxDdPct = round2(clamp(Number(body.maxDdPct), 1, 80));
      if (body.maxDdSafetyPct !== undefined) {
        acct.rules.maxDdSafetyPct = round2(clamp(Number(body.maxDdSafetyPct), 0.5, Math.max(0.5, acct.rules.maxDdPct - 0.1)));
      }
      if (body.phase1TargetPct !== undefined) acct.rules.phase1TargetPct = round2(clamp(Number(body.phase1TargetPct), 0, 100));
      if (body.phase2TargetPct !== undefined) acct.rules.phase2TargetPct = round2(clamp(Number(body.phase2TargetPct), 0, 100));
      if (body.minTradingDays !== undefined) acct.rules.minTradingDays = clamp(Math.round(Number(body.minTradingDays)), 0, 60);
      if (body.executionMode !== undefined) acct.executionMode = body.executionMode === 'web_mt5_ready' ? 'web_mt5_ready' : 'paper';
      if (body.mt5WebUrl !== undefined) acct.mt5WebUrl = sanitizeWebUrl(body.mt5WebUrl);
      if (body.mt5Server !== undefined) acct.mt5Server = String(body.mt5Server || '').trim().slice(0, 80);
      if (body.mt5Login !== undefined) acct.mt5Login = String(body.mt5Login || '').trim().slice(0, 40);
      let passwordChanged = false;
      if (body.clearMt5Password === true) {
        stmtDeleteCred.run(acct.id);
        passwordChanged = true;
      } else if (typeof body.mt5Password === 'string' && body.mt5Password.length > 0) {
        const enc = encryptSecret(body.mt5Password.slice(0, 200), vaultKey);
        stmtSaveCred.run(acct.id, enc.iv, enc.tag, enc.ciphertext, nowUtc);
        passwordChanged = true;
      }

      persistAccount(acct);
      addLedger(acct.id, 'settings_updated', {
        strategy: acct.strategy,
        lotSize: acct.lotSize,
        dailySafetyPct: acct.rules.dailySafetyPct,
        dailyDdPct: acct.rules.dailyDdPct,
        commissionPerLot: acct.commissionPerLot,
        executionMode: acct.executionMode,
        ...(passwordChanged ? { note: body.clearMt5Password ? 'Cleared encrypted MT5 password' : 'Updated encrypted MT5 password (AES-256-GCM)' } : {})
      }, nowUtc);
      return { ok: true, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'toggleAuto') {
      if (acct.strategy === 'manual') {
        throw Object.assign(Error('Switch strategy from Manual to Champion #1 or Quad M5 to arm auto-trading.'), { status: 400 });
      }
      if (acct.status !== 'active') {
        throw Object.assign(Error(`Cannot arm auto-trading while account is ${acct.status}.`), { status: 400 });
      }
      acct.autoEnabled = body.enabled !== undefined ? Boolean(body.enabled) : !acct.autoEnabled;
      persistAccount(acct);
      addLedger(acct.id, acct.autoEnabled ? 'auto_armed' : 'auto_paused', { strategy: acct.strategy, lotSize: acct.lotSize }, nowUtc);
      return { ok: true, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'manualOrder') {
      const res = openTradeInternal(acct, {
        side: body.side,
        strategy: 'manual',
        engine: 'Manual Paper',
        lotSize: body.lotSize ?? acct.lotSize,
        slDist: body.slDist,
        tpDist: body.tpDist,
        stopPrice: body.stopPrice,
        targetPrice: body.targetPrice
      }, latestQuote, nowUtc);
      if (!res.opened) {
        addLedger(acct.id, 'signal_blocked', {
          strategy: 'manual',
          engine: 'Manual Paper',
          side: body.side === 'sell' || body.side === -1 ? 'SHORT' : 'LONG',
          code: res.gate.code,
          reason: res.gate.reason,
          plannedRiskUsd: res.gate.plannedRiskUsd
        }, nowUtc);
        throw Object.assign(Error(res.gate.reason), { status: 400 });
      }
      return { ok: true, trade: res.trade, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'closeTrade') {
      const openList = getOpenTrades(acct.id);
      const tr = openList.find((t) => t.id === body.tradeId);
      if (!tr) throw Object.assign(Error('Open position not found.'), { status: 404 });
      const exitPx = latestQuote ? (tr.side === 1 ? latestQuote.bid : latestQuote.ask) : tr.entryPrice;
      const closed = closeTradeInternal(acct, tr, exitPx, 'MANUAL', nowUtc);
      return { ok: true, trade: closed, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'closeAll') {
      const closed = closeAllForAccount(acct, 'MANUAL_ALL', latestQuote, nowUtc);
      return { ok: true, closedCount: closed.length, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'withdraw') {
      if (getOpenTrades(acct.id).length) {
        throw Object.assign(Error('Close open positions before recording a withdrawal.'), { status: 400 });
      }
      const res = applyPropWithdrawal(acct, body.amountUsd, body.note, nowUtc);
      Object.assign(acct, res.account);
      persistAccount(acct);
      addLedger(acct.id, 'withdrawal', res.ledgerEntry, nowUtc);
      return { ok: true, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'syncBalance') {
      const res = applyPropBalanceSync(acct, body.reportedBalanceUsd, body.note, nowUtc);
      Object.assign(acct, res.account);
      persistAccount(acct);
      addLedger(acct.id, 'balance_sync', res.ledgerEntry, nowUtc);
      return { ok: true, classification: res.classification, delta: res.delta, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'advancePhase') {
      if (getOpenTrades(acct.id).length) {
        closeAllForAccount(acct, 'PHASE_ADVANCE', latestQuote, nowUtc);
      }
      const res = advancePropPhase(acct, nowUtc);
      Object.assign(acct, res.account);
      persistAccount(acct);
      addLedger(acct.id, 'phase_advance', res.ledgerEntry, nowUtc);
      return { ok: true, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'reset') {
      closeAllForAccount(acct, 'RESET', latestQuote, nowUtc);
      const fresh = createPropAccountRecord({
        ...acct,
        id: acct.id,
        phase: body.phase || acct.phase,
        autoEnabled: acct.autoEnabled
      }, nowUtc);
      Object.assign(acct, fresh);
      persistAccount(acct);
      addLedger(acct.id, 'account_reset', {
        phase: acct.phase,
        resetBalance: acct.balance
      }, nowUtc);
      return { ok: true, account: enrichAccount(acct, nowUtc), state: snapshot() };
    }

    if (act === 'delete') {
      accounts.delete(acct.id);
      openTradesByAccount.delete(acct.id);
      stmtDeleteAccount.run(acct.id);
      stmtDeleteCred.run(acct.id);
      stmtDeleteAccountTrades.run(acct.id);
      stmtDeleteAccountLedger.run(acct.id);
      return { ok: true, state: snapshot() };
    }

    throw Object.assign(Error('Unknown prop firm action.'), { status: 400 });
  }

  /**
   * Server-process-only helper for the future local Web MT5 real execution bot.
   * Never expose plaintext passwords over HTTP GET endpoints.
   */
  function getMt5Credentials(accountId) {
    const acct = accounts.get(String(accountId || ''));
    if (!acct) return null;
    const row = stmtGetCred.get(acct.id);
    let password = null;
    if (row) {
      try { password = decryptSecret(row, vaultKey); } catch { password = null; }
    }
    return {
      accountId: acct.id,
      terminalUrl: acct.mt5WebUrl || '',
      server: acct.mt5Server || '',
      login: acct.mt5Login || '',
      password
    };
  }

  return {
    onQuote,
    snapshot,
    action,
    getMt5Credentials,
    stop() {
      clearInterval(pollTimer);
    }
  };
}
