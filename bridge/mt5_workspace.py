"""On-demand MT5 market data and demo-only execution over private stdin/stdout."""
import hashlib
import json
import math
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR

from mt5_bridge import BROKER_TZ_NAME, OFFSET, mt5, rates, rates_before, tick_bars, to_utc_msc


class Rejected(Exception):
    pass


def account_context():
    terminal, account = mt5.terminal_info(), mt5.account_info()
    if not terminal or not terminal.connected or not account:
        raise Rejected('MT5 is disconnected')
    return terminal, account


def account_key(account):
    return hashlib.sha256(f'{account.server}:{account.login}'.encode()).hexdigest()


def trade_status(terminal, account):
    demo = account.trade_mode == mt5.ACCOUNT_TRADE_MODE_DEMO
    reason = None
    if not demo:
        reason = 'Connect an MT5 demo account to use trading controls.'
    elif not account.trade_allowed:
        reason = 'The connected demo account does not allow trading.'
    elif not account.trade_expert:
        reason = 'The broker does not allow automated orders on this demo account.'
    elif terminal.tradeapi_disabled:
        reason = 'External Python trading is disabled in MT5.'
    elif not terminal.trade_allowed:
        reason = 'Automated trading is off in the connected MT5 terminal.'
    status = dict(demo=demo, allowed=reason is None, disabledReason=reason, currency=account.currency,
                  accountKey=account_key(account), broker=account.server)
    if demo:
        for key, field in [('balance', 'balance'), ('equity', 'equity'), ('marginFree', 'margin_free')]:
            value = getattr(account, field, None)
            status[key] = value if value is not None and math.isfinite(value) else None
    return status


def require_demo(terminal, account, request, writing=False):
    status = trade_status(terminal, account)
    if not status['demo'] or status['accountKey'] != request.get('accountKey'):
        raise Rejected('The connected MT5 demo account changed. Enable demo trading again.')
    if writing and not status['allowed']:
        raise Rejected('Automated trading is disabled for this MT5 demo session')


def feed_identity(account, info):
    suffix = f'tz={BROKER_TZ_NAME}' if BROKER_TZ_NAME else f'offset={OFFSET}'
    basis = 'last' if info.chart_mode == 1 else 'bid'
    return f'{account.server}|{info.name}|{basis}|{suffix}'


def symbol_data(account, info):
    return dict(feed=feed_identity(account, info), symbol=info.name, description=info.description,
                path=info.path, digits=info.digits, currency=info.currency_profit,
                tickSize=info.trade_tick_size, tradeMode=info.trade_mode)


def instrument(account, request):
    info = mt5.symbol_info(request['symbol'])
    if not info or feed_identity(account, info) != request['feed']:
        raise Rejected('Symbol is unavailable on the connected broker')
    if not info.select and not mt5.symbol_select(info.name, True):
        raise Rejected('MT5 could not subscribe to the selected instrument')
    return info


previous_closes = {}


def quote(account, request):
    info = instrument(account, request)
    tick = mt5.symbol_info_tick(info.name)
    if not tick:
        return None
    basis = 'last' if info.chart_mode == 1 else 'bid'
    price = getattr(tick, basis)
    if not math.isfinite(price) or price <= 0 or not (0 < tick.bid <= tick.ask):
        return None
    stamp = to_utc_msc(tick.time_msc)
    now = int(time.time() * 1000)
    key = (account.server, info.name)
    checked, previous = previous_closes.get(key, (0, None))
    if now - checked >= 60000:
        bars, _ = rates(info.name, '1D', 2)
        previous = bars[-2]['close'] if len(bars) >= 2 else previous
        previous_closes[key] = (now, previous)
    return dict(time=stamp // 1000, time_msc=stamp, price=price, bid=tick.bid, ask=tick.ask,
                spread=tick.ask - tick.bid, receivedAt=now, previousClose=previous, source='mt5')


def decimal_value(value, label):
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value) or value <= 0:
        raise Rejected(f'Enter a positive {label}')
    return Decimal(str(value))


def grid_price(value, step, rounding):
    return (value / step).to_integral_value(rounding=rounding) * step


def fill_policy(info):
    if info.filling_mode & 2:
        return mt5.ORDER_FILLING_IOC
    if info.filling_mode & 1:
        return mt5.ORDER_FILLING_FOK
    if info.trade_exemode != mt5.SYMBOL_TRADE_EXECUTION_MARKET:
        return mt5.ORDER_FILLING_RETURN
    raise Rejected('The broker has no supported market order filling policy for this symbol')


def current_tick(info):
    tick = mt5.symbol_info_tick(info.name)
    now = int(time.time() * 1000)
    if not tick or not (0 < tick.bid <= tick.ask) or not -5000 <= now - to_utc_msc(tick.time_msc) <= 15000:
        raise Rejected('A fresh MT5 bid and ask are required')
    return tick


def verify_protection(info, tick, side, sl, tp, editing=False):
    point = decimal_value(info.point, 'broker point size')
    level = max(info.trade_stops_level, info.trade_freeze_level if editing else 0)
    distance = Decimal(level) * point
    trigger = Decimal(str(tick.bid if side == 'buy' else tick.ask))
    low, high = (sl, tp) if side == 'buy' else (tp, sl)
    if not low < trigger < high or min(trigger - low, high - trigger) < distance:
        raise Rejected('SL or TP is on the wrong side or too close to the broker trigger price')


def market_order(account, info, request):
    side = request.get('side')
    if side not in ('buy', 'sell'):
        raise Rejected('Choose Buy or Sell')
    buy = side == 'buy'
    allowed_modes = (mt5.SYMBOL_TRADE_MODE_FULL, mt5.SYMBOL_TRADE_MODE_LONGONLY if buy else mt5.SYMBOL_TRADE_MODE_SHORTONLY)
    if info.trade_mode not in allowed_modes:
        raise Rejected('This symbol does not allow opening positions on that side')
    tick = current_tick(info)
    step = decimal_value(info.trade_tick_size, 'broker tick size')
    order_type = mt5.ORDER_TYPE_BUY if buy else mt5.ORDER_TYPE_SELL
    entry = Decimal(str(tick.ask if buy else tick.bid))
    preset = request['preset']
    stop_distance = decimal_value(preset['stopTicks'], 'stop distance') * step
    target_distance = decimal_value(preset['targetTicks'], 'target distance') * step
    sl = grid_price(entry - stop_distance if buy else entry + stop_distance, step, ROUND_FLOOR if buy else ROUND_CEILING)
    tp = grid_price(entry + target_distance if buy else entry - target_distance, step, ROUND_CEILING if buy else ROUND_FLOOR)
    if min(sl, tp) <= 0:
        raise Rejected('SL and TP prices must be positive')
    verify_protection(info, tick, side, sl, tp)
    vmin = decimal_value(info.volume_min, 'broker minimum lots')
    vmax = decimal_value(info.volume_max, 'broker maximum lots')
    volume_step = decimal_value(info.volume_step, 'broker lot step')
    amount = decimal_value(preset['amount'], 'position size')

    def pnl(volume, close):
        result = mt5.order_calc_profit(order_type, info.name, float(volume), float(entry), float(close))
        if result is None or not math.isfinite(result):
            raise Rejected('MT5 could not estimate P&L for this symbol')
        return result

    if preset['mode'] == 'risk':
        loss = -pnl(vmin, sl)
        if loss <= 0:
            raise Rejected('MT5 could not estimate the stop loss at minimum size')
        raw_volume = min(vmax, vmin * amount / Decimal(str(loss)))
        volume = vmin + ((raw_volume - vmin) / volume_step).to_integral_value(rounding=ROUND_FLOOR) * volume_step
    else:
        volume = amount
        if (volume - vmin) % volume_step:
            raise Rejected(f'Lots must use the broker step of {volume_step}')
    if not vmin <= volume <= vmax:
        raise Rejected(f'The calculated size is outside the broker range of {vmin}–{vmax} lots')
    loss, gain = -pnl(volume, sl), pnl(volume, tp)
    margin = mt5.order_calc_margin(order_type, info.name, float(volume), float(entry))
    if loss <= 0 or gain <= 0 or margin is None or not math.isfinite(margin):
        raise Rejected('MT5 could not estimate margin and both exits')
    # MT5 reports P&L in the account currency and may round to its displayed precision.
    if preset['mode'] == 'risk' and Decimal(str(loss)) > amount:
        raise Rejected('Calculated loss exceeds the risk budget at the available lot step')
    order = dict(action=mt5.TRADE_ACTION_DEAL, symbol=info.name, type=order_type, volume=float(volume), price=float(entry),
                 sl=float(sl), tp=float(tp), deviation=10, type_time=mt5.ORDER_TIME_GTC, type_filling=fill_policy(info))
    estimate = dict(volume=float(volume), entry=float(entry), sl=float(sl), tp=float(tp), margin=margin,
                    loss=loss, reward=gain, ratio=gain / loss, currency=account.currency,
                    marginFree=account.margin_free)
    return order, estimate


def position_record(position):
    return dict(ticket=str(position.ticket), symbol=position.symbol,
                side='buy' if position.type == mt5.POSITION_TYPE_BUY else 'sell',
                volume=position.volume, entry=position.price_open, price=position.price_current,
                sl=position.sl, tp=position.tp, profit=position.profit)


def change_position(request):
    matches = mt5.positions_get(ticket=int(request['ticket']))
    if not matches or str(matches[0].ticket) != request['ticket']:
        raise Rejected('That position is no longer open')
    position = matches[0]
    info = mt5.symbol_info(position.symbol)
    if not info:
        raise Rejected('The broker symbol is unavailable')
    tick = current_tick(info)
    buy = position.type == mt5.POSITION_TYPE_BUY
    if request['operation'] == 'protect':
        step = decimal_value(info.trade_tick_size, 'broker tick size')
        sl, tp = decimal_value(request['sl'], 'stop price'), decimal_value(request['tp'], 'target price')
        if sl % step or tp % step:
            raise Rejected(f'SL and TP must use the broker tick size of {step}')
        verify_protection(info, tick, 'buy' if buy else 'sell', sl, tp, editing=True)
        return dict(action=mt5.TRADE_ACTION_SLTP, position=position.ticket, symbol=position.symbol, sl=float(sl), tp=float(tp))
    return dict(action=mt5.TRADE_ACTION_DEAL, position=position.ticket, symbol=position.symbol, volume=position.volume,
                type=mt5.ORDER_TYPE_SELL if buy else mt5.ORDER_TYPE_BUY, price=tick.bid if buy else tick.ask,
                deviation=10, type_time=mt5.ORDER_TIME_GTC, type_filling=fill_policy(info))


def execute(terminal, account, request):
    require_demo(terminal, account, request, writing=True)
    if request['operation'] == 'open':
        order, _ = market_order(account, instrument(account, request), request)
    else:
        order = change_position(request)
    order['comment'] = request['comment']
    preflight = mt5.order_check(order)
    if preflight is None or preflight.retcode != 0:
        raise Rejected(f'MT5 order check rejected the request: {preflight.comment if preflight else mt5.last_error()[1]}')
    # Recheck after preflight in case the desktop account changed during IPC.
    require_demo(*account_context(), request, writing=True)
    result = mt5.order_send(order)
    if result is None:
        return dict(state='unknown', message='MT5 did not confirm the request. Check the broker result before proceeding.')
    if result.retcode in (mt5.TRADE_RETCODE_DONE, mt5.TRADE_RETCODE_DONE_PARTIAL):
        state = 'filled' if result.retcode == mt5.TRADE_RETCODE_DONE else 'partial'
        return dict(state=state, message=result.comment, order=str(result.order), deal=str(result.deal),
                    volume=result.volume, price=result.price, code=result.retcode)
    if result.retcode in (mt5.TRADE_RETCODE_TIMEOUT, mt5.TRADE_RETCODE_CONNECTION, mt5.TRADE_RETCODE_PLACED):
        return dict(state='unknown', message=result.comment, code=result.retcode, order=str(result.order))
    return dict(state='rejected', message=result.comment, code=result.retcode)


def reconcile(terminal, account, request):
    require_demo(terminal, account, request)
    if request['operation'] == 'protect':
        matches = mt5.positions_get(ticket=int(request['ticket'])) or []
        if any(p.sl == request['sl'] and p.tp == request['tp'] for p in matches):
            return dict(state='verified', message='MT5 reports the requested stop and target on the position')
    start = datetime.fromtimestamp(request['createdAt'] / 1000, timezone.utc) - timedelta(minutes=2)
    deals = mt5.history_deals_get(start, datetime.now(timezone.utc) + timedelta(minutes=2)) or []
    fills = [deal for deal in deals if deal.comment == request['comment']]
    if fills:
        latest = fills[-1]
        return dict(state='verified', message='Matched the request to MT5 deal history', order=str(latest.order),
                    deal=str(latest.ticket), price=latest.price, volume=sum(deal.volume for deal in fills))
    return dict(state='unknown', message='No matching broker result yet. The request was not resent.')


def recent_tick_bars(info, before, count):
    """Read up to two hours of actual ticks, skipping a closed session if necessary."""
    basis = 'last' if info.chart_mode == 1 else 'bid'
    stop = before
    if stop is None:
        stop = int(time.time()) + 1
        tick = mt5.symbol_info_tick(info.name)
        if tick and tick.time_msc > 0:
            stop = min(stop, to_utc_msc(tick.time_msc) // 1000 + 1)
    for attempt in range(2):
        if stop <= 0:
            return [], None
        # Start at a complete 30-second boundary so paging never clips the first candle.
        start = max(0, ((stop - 1) // 30 + 1 - min(count, 240)) * 30)
        rows, err = tick_bars(info.name, start, stop, basis)
        if rows or attempt or not start or (err and err[0] not in (1, -4)):
            return rows, err
        # Native minute history identifies the previous session without scanning days of ticks.
        previous, minute_error = rates_before(info.name, '1m', start, 2)
        if not previous:
            return [], minute_error or err
        stop = min(start, previous[-1]['time'] + 60)


def handle(role, request):
    command = request['command']
    terminal, account = account_context()
    if role == 'flow' and command == 'profile':
        from order_flow import capture
        return capture(instrument(account, request), request)
    if role == 'quotes' and command == 'catalog':
        symbols = mt5.symbols_get()
        if symbols is None:
            raise Rejected('MT5 could not load the broker catalog')
        return dict(broker=account.server, symbols=[symbol_data(account, info) for info in symbols])
    if role == 'quotes' and command == 'quotes':
        results = []
        for item in request['symbols']:
            try:
                results.append(quote(account, item))
            except Rejected:
                results.append(None)
        return results
    if role == 'history' and command == 'bars':
        info = instrument(account, request)
        frame, before, count = request['frame'], request.get('before'), request['count']
        if frame == '30s':
            rows, err = recent_tick_bars(info, before, count)
        else:
            rows, err = rates_before(info.name, frame, before, count) if before else rates(info.name, frame, count)
        if not rows and err and err[0] not in (1, -4):
            raise Rejected(f'MT5 history is temporarily unavailable: {err[1]}')
        return sorted(rows or [], key=lambda row: row['time'])
    if role == 'trade':
        if command == 'status':
            return trade_status(terminal, account)
        if command == 'positions':
            require_demo(terminal, account, request)
            positions = mt5.positions_get()
            if positions is None:
                raise Rejected('MT5 could not load open positions')
            return [position_record(p) for p in positions]
        if command == 'preview':
            require_demo(terminal, account, request)
            return market_order(account, instrument(account, request), request)[1]
        if command == 'execute':
            return execute(terminal, account, request)
        if command == 'reconcile':
            return reconcile(terminal, account, request)
    raise Rejected('Invalid MT5 workspace command')


def run(role):
    path = os.environ.get('MT5_TERMINAL_PATH', '').strip()
    connected = False
    try:
        for line in sys.stdin:
            request = json.loads(line)
            reply = dict(id=request['id'])
            try:
                if not connected:
                    connected = mt5.initialize(path, timeout=10000) if path else mt5.initialize(timeout=10000)
                    if not connected:
                        raise Rejected(f'MT5 initialization failed: {mt5.last_error()[1]}')
                reply['result'] = handle(role, request)
            except Rejected as error:
                reply['error'] = str(error)
            except Exception as error:
                if request.get('command') == 'execute':
                    reply['result'] = dict(state='unknown', message='MT5 execution could not be confirmed')
                else:
                    reply['error'] = str(error)
            if not (mt5.terminal_info() or False):
                mt5.shutdown()
                connected = False
            print(json.dumps(reply, allow_nan=False, separators=(',', ':')), flush=True)
    finally:
        mt5.shutdown()


if __name__ == '__main__':
    run(sys.argv[1])
