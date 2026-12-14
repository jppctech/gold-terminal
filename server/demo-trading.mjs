import { randomUUID } from 'node:crypto';
import { createMT5Worker } from './mt5-rpc.mjs';

const armDuration = 4 * 60 * 60 * 1000;
const requestPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const ticketPattern = /^\d{1,20}$/;
const positive = (n) => Number.isFinite(n) && n > 0;
const badRequest = (message, status = 400) => Object.assign(Error(message), { status });

export function validatePreset(preset) {
  if (!preset || !['lots', 'risk'].includes(preset.mode) || !positive(preset.amount) ||
      !Number.isSafeInteger(preset.stopTicks) || !positive(preset.stopTicks) ||
      !Number.isSafeInteger(preset.targetTicks) || !positive(preset.targetTicks)) {
    throw badRequest('Enter a position size and positive whole numbers of ticks for SL and TP.');
  }
  return { mode: preset.mode, amount: preset.amount, stopTicks: preset.stopTicks, targetTicks: preset.targetTicks };
}

export function createDemoTrading(db, market, worker = createMT5Worker('trade')) {
  db.exec(`CREATE TABLE IF NOT EXISTS demo_trade_requests(
    id TEXT PRIMARY KEY, account TEXT NOT NULL, resource TEXT NOT NULL, created INTEGER NOT NULL,
    input TEXT NOT NULL, result TEXT NOT NULL, state TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS demo_trade_unresolved ON demo_trade_requests(account, state, resource);`);
  const get = db.prepare('SELECT * FROM demo_trade_requests WHERE id=?');
  const unresolved = db.prepare("SELECT id, resource FROM demo_trade_requests WHERE account=? AND state IN ('pending','unknown') ORDER BY created DESC");
  const insert = db.prepare('INSERT INTO demo_trade_requests VALUES (?,?,?,?,?,?,?)');
  const update = db.prepare('UPDATE demo_trade_requests SET result=?,state=? WHERE id=?');
  const arms = new Map();
  const inFlight = new Set();

  function releaseExpired() {
    for (const [token, arm] of arms) if (arm.until < Date.now()) arms.delete(token);
  }

  async function state() {
    try { return await worker.call({ command: 'status' }); }
    catch (error) {
      arms.clear();
      throw badRequest(error.message, 503);
    }
  }

  function checkArm(token, context) {
    releaseExpired();
    const arm = arms.get(token);
    if (!arm || !context.demo || arm.account !== context.accountKey) {
      arms.delete(token);
      throw badRequest('Enable one-click trading for the connected demo session first.', 403);
    }
  }

  async function openInput(body) {
    if (!['buy', 'sell'].includes(body.side)) throw badRequest('Choose Buy or Sell.');
    const preset = validatePreset(body.preset);
    const instrument = await market.resolve(body.instrument || '');
    if (!instrument) throw badRequest('Select an available MT5 instrument.');
    return { instrument: instrument.id, symbol: instrument.symbol, feed: instrument.feed, side: body.side, preset };
  }

  const selectResult = (row) => ({ requestId: row.id, ...JSON.parse(row.result) });

  return {
    async status() {
      const { accountKey, ...context } = await state();
      if (!context.demo) return { ...context, positions: [], unresolved: [] };
      const positions = await worker.call({ command: 'positions', accountKey });
      return { ...context, profile: accountKey.slice(0, 20), positions, unresolved: unresolved.all(accountKey) };
    },
    async action(body) {
      const { action, token } = body;
      if (action === 'disarm') {
        arms.delete(token);
        return { armed: false };
      }
      const context = await state();
      if (!context.demo) throw badRequest('Trade controls are available on MT5 demo accounts only.', 403);
      const accountKey = context.accountKey;
      if (action === 'preview') {
        return worker.call({ command: 'preview', accountKey, ...await openInput(body) });
      }
      if (action === 'arm') {
        if (!context.allowed) throw badRequest(context.disabledReason || 'Enable automated trading in the connected MT5 demo terminal first.', 403);
        releaseExpired();
        if (arms.size >= 100) arms.delete(arms.keys().next().value);
        const arm = randomUUID();
        const until = Date.now() + armDuration;
        arms.set(arm, { account: accountKey, until });
        return { token: arm, until, profile: accountKey.slice(0, 20) };
      }
      if (!requestPattern.test(body.requestId || '')) throw badRequest('Invalid request ID.');
      const known = get.get(body.requestId);
      if (known && known.account !== accountKey) throw badRequest('Request belongs to a different demo account.', 403);
      if (action === 'reconcile') {
        if (!known) throw badRequest('Unknown request.', 404);
        if (known.state === 'pending' && inFlight.has(known.id)) return selectResult(known);
        if (!['pending', 'unknown'].includes(known.state)) return selectResult(known);
        const input = JSON.parse(known.input);
        const result = await worker.call({ command: 'reconcile', accountKey, ...input, createdAt: known.created });
        update.run(JSON.stringify(result), result.state, known.id);
        return { requestId: known.id, ...result };
      }
      if (!['open', 'close', 'protect'].includes(action)) throw badRequest('Invalid demo action.');
      if (known) return selectResult(known);
      checkArm(token, context);
      if (!context.allowed) {
        arms.delete(token);
        throw badRequest(context.disabledReason || 'Automated trading is disabled in MT5.', 403);
      }
      let input;
      let resource;
      if (action === 'open') {
        input = await openInput(body);
        resource = `open:${input.instrument}`;
      } else {
        if (!ticketPattern.test(body.ticket || '')) throw badRequest('Invalid position ticket.');
        input = { ticket: body.ticket };
        resource = `position:${body.ticket}`;
        if (action === 'protect') {
          if (!positive(body.sl) || !positive(body.tp)) throw badRequest('Enter positive SL and TP prices.');
          Object.assign(input, { sl: body.sl, tp: body.tp });
        }
      }
      checkArm(token, context);
      const command = { ...input, operation: action, comment: `AU${body.requestId.replaceAll('-', '').slice(0, 26)}` };
      const created = Date.now();
      const pending = { state: 'pending', message: 'Waiting for confirmation from MT5.' };
      // Reserve before IPC. A crash leaves a durable pending request and never resends it.
      db.exec('BEGIN IMMEDIATE');
      try {
        const duplicate = get.get(body.requestId);
        if (duplicate) {
          db.exec('COMMIT');
          if (duplicate.account !== accountKey) throw badRequest('Request belongs to a different demo account.', 403);
          return selectResult(duplicate);
        }
        if (unresolved.all(accountKey).some((row) => row.resource === resource)) {
          throw badRequest('Check the existing request result before submitting another action.', 409);
        }
        insert.run(body.requestId, accountKey, resource, created, JSON.stringify(command), JSON.stringify(pending), 'pending');
        db.exec('COMMIT');
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
      let result;
      inFlight.add(body.requestId);
      try { result = await worker.call({ command: 'execute', accountKey, ...command }); }
      catch (error) { result = { state: error.definitive ? 'rejected' : 'unknown', message: error.message }; }
      finally { inFlight.delete(body.requestId); }
      update.run(JSON.stringify(result), result.state, body.requestId);
      return { requestId: body.requestId, ...result };
    },
    stop() { arms.clear(); worker.stop(); }
  };
}
