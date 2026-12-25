/**
 * Pure JavaScript Pine Script v5 / v6 Interpreter & Strategy Backtester.
 * Zero DOM dependencies and zero eval/Function usage — safe, fast, and unit-testable.
 */

import { goldHistoryClock } from './gold-history-clock.mjs';

const KEYWORDS = new Set([
  'var', 'varip', 'if', 'else', 'for', 'to', 'by', 'while', 'break',
  'and', 'or', 'not', 'true', 'false', 'na'
]);

const TYPE_QUALIFIERS = new Set(['series', 'simple', 'const', 'input']);
const TYPE_NAMES = new Set(['int', 'float', 'bool', 'string', 'color', 'table']);
const LOOP_BREAK = Symbol('break');

const COLOR_MAP = {
  red: '#f23645',
  green: '#089981',
  blue: '#2962ff',
  orange: '#ff9800',
  yellow: '#f5c542',
  purple: '#9c27b0',
  aqua: '#00bcd4',
  teal: '#089981',
  lime: '#26a69a',
  fuchsia: '#e040fb',
  maroon: '#880e4f',
  navy: '#1e3a8a',
  olive: '#808000',
  silver: '#b2b5be',
  gray: '#787b86',
  grey: '#787b86',
  white: '#ffffff',
  black: '#131722'
};

function hexToRgba(color, transp = 0) {
  const c = String(color || '#2962ff').trim();
  const alpha = Math.max(0, Math.min(1, 1 - (Number(transp) || 0) / 100));
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    }
    if (hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    }
  }
  return c;
}

function isNaVal(v) {
  return v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v));
}

function toBool(v) {
  if (isNaVal(v)) return false;
  return Boolean(v);
}

function toNum(v) {
  if (isNaVal(v)) return NaN;
  return Number(v);
}

/* ── Tokenizer ────────────────────────────────────────────────────────── */
export function tokenizePine(source) {
  const tokens = [];
  const rawLines = String(source || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const indentStack = [0];
  let parenDepth = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const lineNum = lineIdx + 1;
    const raw = rawLines[lineIdx];

    // Strip // comments outside strings
    let line = '';
    let inStr = null;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inStr) {
        line += ch;
        if (ch === '\\' && i + 1 < raw.length) {
          line += raw[++i];
        } else if (ch === inStr) {
          inStr = null;
        }
      } else if (ch === '"' || ch === "'") {
        inStr = ch;
        line += ch;
      } else if (ch === '/' && raw[i + 1] === '/') {
        break;
      } else {
        line += ch;
      }
    }

    const trimmed = line.trim();
    if (!trimmed) continue;

    // Count leading indentation (tabs = 4 spaces)
    let indent = 0;
    let pos = 0;
    while (pos < line.length && (line[pos] === ' ' || line[pos] === '\t')) {
      indent += line[pos] === '\t' ? 4 : 1;
      pos++;
    }

    // Handle indentation only at top-level of parentheses
    if (parenDepth === 0) {
      const top = indentStack[indentStack.length - 1];
      if (indent > top) {
        indentStack.push(indent);
        tokens.push({ type: 'INDENT', value: indent, line: lineNum });
      } else {
        while (indent < indentStack[indentStack.length - 1]) {
          indentStack.pop();
          tokens.push({ type: 'DEDENT', value: indent, line: lineNum });
        }
      }
    }

    while (pos < line.length) {
      const ch = line[pos];
      if (ch === ' ' || ch === '\t') {
        pos++;
        continue;
      }

      // Hex color literal #RRGGBB or #RRGGBBAA
      if (ch === '#') {
        const m = /^#[0-9a-fA-F]{6,8}/.exec(line.slice(pos));
        if (m) {
          tokens.push({ type: 'STRING', value: m[0], line: lineNum });
          pos += m[0].length;
          continue;
        }
      }

      // String literal
      if (ch === '"' || ch === "'") {
        const quote = ch;
        let str = '';
        pos++;
        while (pos < line.length && line[pos] !== quote) {
          if (line[pos] === '\\' && pos + 1 < line.length) {
            const nxt = line[pos + 1];
            str += nxt === 'n' ? '\n' : nxt === 't' ? '\t' : nxt;
            pos += 2;
          } else {
            str += line[pos++];
          }
        }
        if (pos < line.length && line[pos] === quote) pos++;
        tokens.push({ type: 'STRING', value: str, line: lineNum });
        continue;
      }

      // Number
      if ((ch >= '0' && ch <= '9') || (ch === '.' && line[pos + 1] >= '0' && line[pos + 1] <= '9')) {
        const m = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(line.slice(pos));
        if (m) {
          tokens.push({ type: 'NUMBER', value: Number(m[0]), line: lineNum });
          pos += m[0].length;
          continue;
        }
      }

      // Identifier or keyword
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
        const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(pos));
        const word = m[0];
        tokens.push({ type: KEYWORDS.has(word) ? 'KW' : 'IDENT', value: word, line: lineNum });
        pos += word.length;
        continue;
      }

      // Two-char operators
      const two = line.slice(pos, pos + 2);
      if ([':=', '==', '!=', '<=', '>=', '=>', '+=', '-=', '*=', '/='].includes(two)) {
        tokens.push({ type: 'OP', value: two, line: lineNum });
        pos += 2;
        continue;
      }

      // Single-char delimiters / operators
      if ('()[]'.includes(ch)) {
        if (ch === '(' || ch === '[') parenDepth++;
        else parenDepth = Math.max(0, parenDepth - 1);
        tokens.push({ type: ch, value: ch, line: lineNum });
        pos++;
        continue;
      }

      if ('+-*/%<>=?:,.'.includes(ch)) {
        tokens.push({ type: ch === ',' || ch === '.' ? ch : 'OP', value: ch, line: lineNum });
        pos++;
        continue;
      }

      throw new Error(`Line ${lineNum}: Unexpected character '${ch}'`);
    }

    if (parenDepth === 0) {
      tokens.push({ type: 'NEWLINE', value: '\n', line: lineNum });
    }
  }

  while (indentStack.length > 1) {
    indentStack.pop();
    tokens.push({ type: 'DEDENT', value: 0, line: rawLines.length });
  }
  tokens.push({ type: 'EOF', value: null, line: rawLines.length });
  return tokens;
}

/* ── Recursive-Descent Parser ─────────────────────────────────────────── */
export function parsePine(source) {
  const tokens = tokenizePine(source);
  let i = 0;
  let loopDepth = 0;

  const peek = (off = 0) => tokens[Math.min(i + off, tokens.length - 1)];
  const next = () => tokens[i++];
  const match = (type, value = null) => {
    const t = peek();
    if (t.type === type && (value === null || t.value === value)) {
      i++;
      return t;
    }
    return null;
  };
  const expect = (type, value = null) => {
    const t = match(type, value);
    if (!t) {
      const cur = peek();
      throw new Error(`Line ${cur.line}: Expected ${value || type}, got '${cur.value ?? cur.type}'`);
    }
    return t;
  };
  const skipNewlines = () => {
    while (peek().type === 'NEWLINE') i++;
  };

  function parseProgram() {
    const body = [];
    skipNewlines();
    while (peek().type !== 'EOF') {
      body.push(parseStmt());
      skipNewlines();
    }
    return { type: 'Program', body };
  }

  function parseBlock() {
    if (peek().type === 'NEWLINE') {
      skipNewlines();
      if (match('INDENT')) {
        const body = [];
        skipNewlines();
        while (peek().type !== 'DEDENT' && peek().type !== 'EOF') {
          body.push(parseStmt());
          skipNewlines();
        }
        match('DEDENT');
        return body;
      }
      return [];
    }
    return [parseStmt()];
  }

  function isFuncDefAhead() {
    if (peek().type !== 'IDENT' || peek(1).type !== '(') return false;
    let j = i + 2;
    let depth = 1;
    while (j < tokens.length && depth > 0) {
      if (tokens[j].type === '(') depth++;
      else if (tokens[j].type === ')') depth--;
      j++;
    }
    return tokens[j]?.type === 'OP' && tokens[j]?.value === '=>';
  }

  // Only consume <T> in a type annotation or an array.new<T>(...) call.
  // Ordinary expressions must retain the comparison operators.
  function hasTypeArgument(offset, following) {
    return peek(offset).value === '<' && peek(offset + 1).type === 'IDENT' &&
      peek(offset + 2).value === '>' && peek(offset + 3).type === following;
  }

  function parseTypePrefix() {
    while (peek().type === 'IDENT' && TYPE_QUALIFIERS.has(peek().value) && peek(1).type === 'IDENT') next();
    if (peek().type !== 'IDENT') return;
    if (peek().value === 'array' && hasTypeArgument(1, 'IDENT')) i += 4;
    else if (TYPE_NAMES.has(peek().value) && peek(1).type === 'IDENT') next();
  }

  function parseLoopBody() {
    loopDepth++;
    try { return parseBlock(); }
    finally { loopDepth--; }
  }

  function parseStmt() {
    skipNewlines();
    const t = peek();

    // Tuple destructuring: [a, b, c] = expr
    if (t.type === '[') {
      const save = i;
      try {
        next();
        const names = [];
        while (peek().type !== ']' && peek().type !== 'EOF') {
          if (peek().type === 'IDENT' && TYPE_NAMES.has(peek().value) && peek(1).type === 'IDENT') next();
          names.push(expect('IDENT').value);
          if (!match(',')) break;
        }
        expect(']');
        if (match('OP', '=') || match('OP', ':=')) {
          const expr = parseExpr();
          match('NEWLINE');
          return { type: 'TupleAssign', names, expr, line: t.line };
        }
      } catch {
        /* backtrack */
      }
      i = save;
    }

    // Function definition: name(a, b) => ...
    if (isFuncDefAhead()) {
      const name = next().value;
      expect('(');
      const params = [];
      while (peek().type !== ')' && peek().type !== 'EOF') {
        parseTypePrefix();
        const pName = expect('IDENT').value;
        let def = null;
        if (match('OP', '=')) def = parseExpr();
        params.push({ name: pName, def });
        if (!match(',')) break;
      }
      expect(')');
      expect('OP', '=>');
      const body = parseBlock();
      return { type: 'FuncDef', name, params, body, line: t.line };
    }

    // If statement / expression
    if (t.type === 'KW' && t.value === 'if') {
      return parseIf();
    }

    if (match('KW', 'break')) {
      if (!loopDepth) throw new Error(`Line ${t.line}: 'break' outside loop`);
      return { type: 'BreakStmt', line: t.line };
    }

    // For loops: for item in collection, or for idx = start to end [by step]
    if (t.type === 'KW' && t.value === 'for') {
      next();
      const varName = expect('IDENT').value;
      if (match('IDENT', 'in')) {
        const collection = parseExpr();
        return { type: 'ForInStmt', varName, collection, body: parseLoopBody(), line: t.line };
      }
      expect('OP', '=');
      const from = parseExpr();
      expect('KW', 'to');
      const to = parseExpr();
      const step = match('KW', 'by') ? parseExpr() : null;
      const body = parseLoopBody();
      return { type: 'ForStmt', varName, from, to, step, body, line: t.line };
    }

    // While loop
    if (t.type === 'KW' && t.value === 'while') {
      next();
      const test = parseExpr();
      const body = parseLoopBody();
      return { type: 'WhileStmt', test, body, line: t.line };
    }

    // Variable declaration: [var|varip] [type] ident = expr
    let isVar = false;
    const save = i;
    if (match('KW', 'var') || match('KW', 'varip')) isVar = true;
    parseTypePrefix();
    if (peek().type === 'IDENT') {
      const op = peek(1);
      if (op.type === 'OP' && ['=', ':=', '+=', '-=', '*=', '/='].includes(op.value)) {
        const name = next().value;
        const assignOp = next().value;
        const value = parseExpr();
        match('NEWLINE');
        return { type: 'Assign', name, op: assignOp, isVar, value, line: t.line };
      }
    }
    if (isVar) throw new Error(`Line ${t.line}: Invalid 'var' declaration`);
    i = save;

    const expr = parseExpr();
    match('NEWLINE');
    return { type: 'ExprStmt', expr, line: t.line };
  }

  function parseIf() {
    const start = expect('KW', 'if');
    const test = parseExpr();
    const consequent = parseBlock();
    let alternate = null;
    skipNewlines();
    if (match('KW', 'else')) {
      if (peek().type === 'KW' && peek().value === 'if') {
        alternate = [parseIf()];
      } else {
        alternate = parseBlock();
      }
    }
    return { type: 'IfStmt', test, consequent, alternate, line: start.line };
  }

  function parseExpr() {
    if (peek().type === 'KW' && peek().value === 'if') return parseIf();
    return parseTernary();
  }

  function parseTernary() {
    let expr = parseOr();
    if (match('OP', '?')) {
      const consequent = parseExpr();
      expect('OP', ':');
      const alternate = parseExpr();
      return { type: 'Ternary', test: expr, consequent, alternate, line: expr.line };
    }
    return expr;
  }

  function parseOr() {
    let left = parseAnd();
    while (match('KW', 'or')) {
      left = { type: 'Binary', op: 'or', left, right: parseAnd(), line: left.line };
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (match('KW', 'and')) {
      left = { type: 'Binary', op: 'and', left, right: parseNot(), line: left.line };
    }
    return left;
  }

  function parseNot() {
    if (match('KW', 'not')) {
      const arg = parseNot();
      return { type: 'Unary', op: 'not', arg, line: arg.line };
    }
    return parseCompare();
  }

  function parseCompare() {
    let left = parseAdd();
    while (peek().type === 'OP' && ['==', '!=', '<', '>', '<=', '>='].includes(peek().value)) {
      const op = next().value;
      left = { type: 'Binary', op, left, right: parseAdd(), line: left.line };
    }
    return left;
  }

  function parseAdd() {
    let left = parseMul();
    while (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
      const op = next().value;
      left = { type: 'Binary', op, left, right: parseMul(), line: left.line };
    }
    return left;
  }

  function parseMul() {
    let left = parseUnary();
    while (peek().type === 'OP' && ['*', '/', '%'].includes(peek().value)) {
      const op = next().value;
      left = { type: 'Binary', op, left, right: parseUnary(), line: left.line };
    }
    return left;
  }

  function parseUnary() {
    if (peek().type === 'OP' && (peek().value === '-' || peek().value === '+')) {
      const t = next();
      return { type: 'Unary', op: t.value, arg: parseUnary(), line: t.line };
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let node = parsePrimary();
    while (true) {
      if (match('.')) {
        const prop = next();
        if (prop.type !== 'IDENT' && prop.type !== 'KW') {
          throw new Error(`Line ${prop.line}: Expected property name after '.'`);
        }
        node = { type: 'Member', object: node, prop: prop.value, line: node.line };
        if (memberPath(node) === 'array.new' && hasTypeArgument(0, '(')) {
          node.elementType = peek(1).value;
          i += 3;
        }
      } else if (match('(')) {
        const args = [];
        while (peek().type !== ')' && peek().type !== 'EOF') {
          if ((peek().type === 'IDENT' || peek().type === 'KW') && peek(1).type === 'OP' && peek(1).value === '=') {
            const k = next().value;
            next();
            args.push({ name: k, value: parseExpr() });
          } else {
            args.push({ name: null, value: parseExpr() });
          }
          if (!match(',')) break;
        }
        expect(')');
        node = { type: 'Call', callee: node, args, line: node.line, callId: `c${node.line}_${i}` };
      } else if (match('[')) {
        const index = parseExpr();
        expect(']');
        node = { type: 'Index', object: node, index, line: node.line };
      } else {
        break;
      }
    }
    return node;
  }

  function parsePrimary() {
    const t = peek();
    if (match('NUMBER')) return { type: 'Literal', value: t.value, line: t.line };
    if (match('STRING')) return { type: 'Literal', value: t.value, line: t.line };
    if (match('KW', 'true')) return { type: 'Literal', value: true, line: t.line };
    if (match('KW', 'false')) return { type: 'Literal', value: false, line: t.line };
    if (match('KW', 'na')) return peek().type === '('
      ? { type: 'Ident', name: 'na', line: t.line }
      : { type: 'Literal', value: null, line: t.line };
    if (match('IDENT')) return { type: 'Ident', name: t.value, line: t.line };
    if (match('(')) {
      const expr = parseExpr();
      expect(')');
      return expr;
    }
    if (match('[')) {
      const items = [];
      while (peek().type !== ']' && peek().type !== 'EOF') {
        items.push(parseExpr());
        if (!match(',')) break;
      }
      expect(']');
      return { type: 'Tuple', items, line: t.line };
    }
    throw new Error(`Line ${t.line}: Unexpected token '${t.value ?? t.type}'`);
  }

  return parseProgram();
}

/* ── Helper: Resolve positional + named arguments ─────────────────────── */
function bindArgs(rawArgs, paramNames) {
  const out = {};
  let posIdx = 0;
  for (const a of rawArgs) {
    if (a.name) {
      out[a.name] = a.value;
    } else {
      if (posIdx < paramNames.length) out[paramNames[posIdx]] = a.value;
      posIdx++;
    }
  }
  return out;
}

function memberPath(node) {
  if (!node) return '';
  if (node.type === 'Ident') return node.name;
  if (node.type === 'Member') return `${memberPath(node.object)}.${node.prop}`;
  return '';
}

// Chart timestamps use Unix seconds. Pine's time, time_close and timestamp()
// use milliseconds. Use a regular interval across missing bars and weekends.
function chartInterval(bars, options) {
  const explicit = Number(options.timeframeSeconds ?? options.timeframeMinutes * 60);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const counts = new Map();
  let interval = 300, best = 0;
  for (let i = 1; i < Math.min(512, bars.length); i++) {
    const seconds = bars[i].time - bars[i - 1].time;
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    const count = (counts.get(seconds) || 0) + 1;
    counts.set(seconds, count);
    if (count > best || (count === best && seconds < interval)) {
      best = count;
      interval = seconds;
    }
  }
  return interval;
}

function parseSession(value) {
  const [hours, days = '1234567', extra] = String(value === '24x7' ? '0000-0000' : value).split(':');
  if (extra !== undefined || !/^[1-7]+$/.test(days)) throw Error('Invalid Pine session: ' + value);
  const ranges = hours.split(',').map(range => {
    const match = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(range);
    if (!match) throw Error('Invalid Pine session: ' + value);
    const [sh, sm, eh, em] = match.slice(1).map(Number);
    if (sh > 23 || sm > 59 || eh > 23 || em > 59) throw Error('Invalid Pine session: ' + value);
    return [sh * 60 + sm, eh * 60 + em];
  });
  return (date) => {
    const minutes = date.getUTCHours() * 60 + date.getUTCMinutes(), day = date.getUTCDay();
    return ranges.some(([start, end]) => {
      if (start === 0 && end === 0) return days.includes(day + 1);
      if (start < end) return minutes >= start && minutes < end && days.includes(day + 1);
      // An overnight Pine session is named for the day on which it ends.
      if (minutes >= start) return days.includes((day + 1) % 7 + 1);
      return minutes < end && days.includes(day + 1);
    });
  };
}

function higherCandles(bars, length, interval) {
  const candles = [];
  let current;
  for (let i = 0; i < length; i++) {
    const bar = bars[i];
    const time = Math.floor(bar.time / interval) * interval;
    const ticks = Number(bar.tick_volume || bar.samples || 1);
    if (time !== current?.time) {
      current = { ...bar, time, time_close: time + interval, tick_volume: ticks };
      candles.push(current);
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.tick_volume += ticks;
    }
  }
  return candles;
}

const priceSeries = new Set(['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'time', 'time_close']);
function isHigherExpression(node) {
  if (!node) return false;
  switch (node.type) {
    case 'Literal': return true;
    case 'Ident': return priceSeries.has(node.name);
    case 'Unary': return isHigherExpression(node.arg);
    case 'Binary': return isHigherExpression(node.left) && isHigherExpression(node.right);
    case 'Index': return isHigherExpression(node.object) && isHigherExpression(node.index);
    case 'Call': return /^(ta|math)\.[a-z_]+$/.test(memberPath(node.callee)) &&
      node.args.every(arg => isHigherExpression(arg.value));
    default: return false;
  }
}

// Represent local calendar fields as a UTC Date so the host's time zone never
// affects results. Cache the last conversion for hour/minute/year/... on one bar.
function createClock(defaultZone) {
  const zones = new Map();
  function local(ms, zone = defaultZone) {
    if (!Number.isFinite(ms)) return new Date(NaN);
    let z = zones.get(zone);
    if (!z) {
      const match = /^(?:Etc\/UTC|UTC|GMT|Z)(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/i.exec(zone);
      if (match) {
        const hours = Number(match[2] || 0), minutes = Number(match[3] || 0);
        if (hours > 23 || minutes >= 60) throw new Error(`Invalid time zone: ${zone}`);
        z = { offset: (match[1] === '-' ? -1 : 1) * (hours * 60 + minutes) * 60000 };
      } else {
        z = { formatter: new Intl.DateTimeFormat('en-US', {
          timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
        }) };
      }
      zones.set(zone, z);
    }
    if (z.ms === ms) return z.date;
    z.ms = ms;
    if (z.formatter) {
      const p = {};
      for (const { type, value } of z.formatter.formatToParts(ms)) p[type] = Number(value);
      z.date = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, new Date(ms).getUTCMilliseconds()));
    } else {
      z.date = new Date(ms + z.offset);
    }
    return z.date;
  }

  function timestamp(...args) {
    if (args.length === 1) return Date.parse(String(args[0]));
    const zone = typeof args[0] === 'string' ? args.shift() : defaultZone;
    const [year, month, day, hour = 0, minute = 0, second = 0] = args;
    if (!args.every(Number.isFinite)) return NaN;
    const wall = Date.UTC(year, month - 1, day, hour, minute, second);
    // Recompute the offset at the candidate instant for IANA daylight changes.
    let instant = wall;
    for (let k = 0; k < 3; k++) {
      const diff = wall - local(instant, zone).getTime();
      if (diff === 0) return instant;
      instant += diff;
    }
    return NaN; // Nonexistent local time during a clock change.
  }

  function format(ms, pattern = "yyyy-MM-dd'T'HH:mm:ss", zone) {
    const d = local(ms, zone);
    if (!Number.isFinite(d.getTime())) return 'na';
    const parts = { yyyy: d.getUTCFullYear(), MM: d.getUTCMonth() + 1, dd: d.getUTCDate(),
      HH: d.getUTCHours(), mm: d.getUTCMinutes(), ss: d.getUTCSeconds() };
    return pattern.replace(/'([^']*)'|yyyy|MM|dd|HH|mm|ss/g, (token, literal) =>
      literal ?? String(parts[token]).padStart(token.length, '0'));
  }
  return { local, timestamp, format };
}

function roundToTick(value, tick) {
  if (!Number.isFinite(value) || !(tick > 0)) return NaN;
  const ticks = value / tick;
  // Avoid a one-tick miss at an exact half or a binary float tail on a target.
  const rounded = Math.round(ticks + Number.EPSILON * Math.abs(ticks));
  return Number((rounded * tick).toPrecision(15));
}

/* ── Backtest Report Computation ──────────────────────────────────────── */
export function computeBacktestReport(trades, equityCurve, bars, initialCapital, openProfit, totalCommission) {
  const closed = trades.length;
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const even = closed - wins.length - losses.length;
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const netProfit = trades.reduce((s, t) => s + t.pnl, 0);
  const netProfitPct = initialCapital > 0 ? (netProfit / initialCapital) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const winRate = closed > 0 ? (wins.length / closed) * 100 : 0;
  const avgTrade = closed > 0 ? netProfit / closed : 0;
  const avgTradePct = closed > 0 ? trades.reduce((s, t) => s + t.pnlPct, 0) / closed : 0;
  const avgWin = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLoss = losses.length > 0 ? grossLoss / losses.length : 0;
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? Infinity : 0;
  const largestWin = wins.length > 0 ? Math.max(...wins.map((t) => t.pnl)) : 0;
  const largestLoss = losses.length > 0 ? Math.min(...losses.map((t) => t.pnl)) : 0;
  const avgBarsInTrade = closed > 0 ? trades.reduce((s, t) => s + t.bars, 0) / closed : 0;

  let maxConsecWins = 0;
  let maxConsecLosses = 0;
  let cw = 0;
  let cl = 0;
  for (const t of trades) {
    if (t.pnl > 0) {
      cw++;
      cl = 0;
      if (cw > maxConsecWins) maxConsecWins = cw;
    } else if (t.pnl < 0) {
      cl++;
      cw = 0;
      if (cl > maxConsecLosses) maxConsecLosses = cl;
    } else {
      cw = 0;
      cl = 0;
    }
  }

  let peak = initialCapital;
  let peakTime = bars[0]?.time ?? null;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let maxDrawdownPeakTime = null;
  let maxDrawdownTroughTime = null;
  let maxDrawdownPeakEquity = initialCapital;
  let maxDrawdownTroughEquity = initialCapital;
  let peakBar = bars[0];
  let maxDrawdownPeakPrice = null;
  let maxDrawdownTroughPrice = null;

  // Account for every tested candle before reducing the points sent to the chart.
  for (let i = 0; i < equityCurve.length; i++) {
    const pt = equityCurve[i];
    const eqHigh = Number.isFinite(pt.equityHigh) ? Math.max(pt.equity, pt.equityHigh) : pt.equity;
    const eqLow = Number.isFinite(pt.equityLow) ? Math.min(pt.equity, pt.equityLow) : pt.equity;
    if (eqHigh > peak) {
      peak = eqHigh;
      peakTime = pt.time;
      peakBar = bars[i];
    }
    const dd = Math.max(0, peak - eqLow);
    const ddPct = peak > 0 ? (dd / peak) * 100 : 0;
    pt.drawdown = dd;
    pt.drawdownPct = ddPct;
    if (dd > maxDrawdown) {
      maxDrawdown = dd;
      maxDrawdownPeakTime = peakTime;
      maxDrawdownTroughTime = pt.time;
      maxDrawdownPeakEquity = peak;
      maxDrawdownTroughEquity = eqLow;
      maxDrawdownPeakPrice = peakBar.high;
      maxDrawdownTroughPrice = bars[i].low;
    }
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
  }

  if (equityCurve.length > 2000) {
    const stride = Math.ceil(equityCurve.length / 1200);
    const exits = new Set(trades.map((trade) => trade.exitTime));
    equityCurve = equityCurve.filter((pt, i) => i % stride === 0 || i === equityCurve.length - 1 ||
      pt.time === maxDrawdownPeakTime || pt.time === maxDrawdownTroughTime || exits.has(pt.time));
  }

  // Sharpe approximation on trade returns
  let sharpeRatio = 0;
  if (closed >= 2) {
    const rets = trades.map((t) => t.pnlPct / 100);
    const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
    const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
    const sd = Math.sqrt(variance);
    if (sd > 0) sharpeRatio = (mean / sd) * Math.sqrt(Math.min(252, rets.length));
  }

  const firstBar = bars[0];
  const lastBar = bars.at(-1);
  const buyAndHoldPct = firstBar && lastBar && firstBar.open > 0 ? ((lastBar.close - firstBar.open) / firstBar.open) * 100 : 0;
  const buyAndHoldReturn = (initialCapital * buyAndHoldPct) / 100;

  const sideStats = (side) => {
    const list = trades.filter((t) => t.side === side);
    const w = list.filter((t) => t.pnl > 0);
    const l = list.filter((t) => t.pnl < 0);
    const gp = w.reduce((s, t) => s + t.pnl, 0);
    const gl = Math.abs(l.reduce((s, t) => s + t.pnl, 0));
    const np = list.reduce((s, t) => s + t.pnl, 0);
    return {
      totalTrades: list.length,
      winningTrades: w.length,
      losingTrades: l.length,
      winRate: list.length ? (w.length / list.length) * 100 : 0,
      netProfit: np,
      netProfitPct: initialCapital > 0 ? (np / initialCapital) * 100 : 0,
      grossProfit: gp,
      grossLoss: gl,
      profitFactor: gl > 0 ? gp / gl : gp > 0 ? Infinity : 0,
      avgTrade: list.length ? np / list.length : 0,
      avgWin: w.length ? gp / w.length : 0,
      avgLoss: l.length ? gl / l.length : 0,
      largestWin: w.length ? Math.max(...w.map((t) => t.pnl)) : 0,
      largestLoss: l.length ? Math.min(...l.map((t) => t.pnl)) : 0
    };
  };

  return {
    barsCount: bars.length,
    firstTime: firstBar?.time ?? null,
    lastTime: lastBar?.time ?? null,
    summary: {
      initialCapital,
      finalEquity: initialCapital + netProfit + openProfit,
      netProfit,
      netProfitPct,
      openProfit,
      grossProfit,
      grossLoss,
      profitFactor,
      maxDrawdown,
      maxDrawdownPct,
      maxDrawdownPeakTime,
      maxDrawdownTroughTime,
      maxDrawdownPeakEquity,
      maxDrawdownTroughEquity,
      maxDrawdownPeakPrice,
      maxDrawdownTroughPrice,
      winRate,
      totalTrades: closed,
      winningTrades: wins.length,
      losingTrades: losses.length,
      evenTrades: even,
      avgTrade,
      avgTradePct,
      avgWin,
      avgLoss,
      payoffRatio,
      largestWin,
      largestLoss,
      maxConsecWins,
      maxConsecLosses,
      avgBarsInTrade,
      totalCommission,
      buyAndHoldReturn,
      buyAndHoldPct,
      sharpeRatio,
      longStats: sideStats('long'),
      shortStats: sideStats('short')
    },
    equityCurve,
    trades
  };
}

/* ── Main Runtime Evaluator ───────────────────────────────────────────── */
/**
 * Pass bars in ascending order with time (and optional time_close) in Unix
 * seconds. Pine input.time overrides use milliseconds. Supply timeframeSeconds
 * or timeframeMinutes for sparse data, otherwise the common interval is used.
 * Calendar frames can supply timeframeMultiplier and barCloseTime(unixSeconds).
 * options.syminfo overrides ticker, currency, timezone, pointvalue, mincontract
 * and mintick. Set options.isStandard for nonstandard charts. Commission overrides
 * use cashPerContract, cashPerOrder or commissionPct according to the header.
 * The host can render table data from result.tables[i].cells[row][column].
 */
export function runPineScript(source, bars = [], options = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  let ast;
  try {
    ast = parsePine(source);
  } catch (err) {
    return {
      ok: false,
      error: err.message || 'Pine syntax error',
      meta: { kind: 'indicator', title: 'Untitled Script', overlay: true },
      inputs: [],
      plots: [],
      hlines: [],
      tables: [],
      markers: [],
      backtest: null,
      barsProcessed: 0,
      elapsedMs: 0
    };
  }
  return runProgram(ast, bars, options, t0);
}

function runProgram(ast, bars, options, t0, expression) {
  const inputOverrides = options.inputOverrides || {};
  const startTime = Number.isFinite(options.startTime) ? options.startTime : -Infinity;
  const endTime = Number.isFinite(options.endTime) ? options.endTime : Infinity;

  const isStrategy = ast.body.some((statement) =>
    statement.type === 'ExprStmt' && statement.expr.type === 'Call' && memberPath(statement.expr.callee) === 'strategy');
  const explicitQty = options.orderQty ?? options.defaultQty;
  const meta = {
    kind: isStrategy ? 'strategy' : 'indicator',
    title: 'Custom Pine Script',
    shorttitle: '',
    overlay: true,
    initial_capital: Number(options.initialCapital) || 10000,
    default_qty_value: Number(explicitQty) || 1,
    commission_value: Number(options.commissionPct ?? 0),
    slippage: Number(options.slippage ?? 0),
    pyramiding: 0
  };
  let metaLocked = false;

  const extractedInputs = [];
  const inputByKey = new Map();

  const plotsById = new Map();
  const hlinesById = new Map();
  const tables = [];
  const markers = [];
  let entryMarker = null;
  const warnings = [];
  const sessions = new Map();
  const higherFrames = new Map();
  const securityCalls = new Map();

  // Per-bar variable history & persistent `var` state
  const seriesHistory = new Map(); // varName -> Array of values per bar
  let persistentVars = new Map(); // varName -> latest value for `var`
  const userFuncs = new Map();
  let taState = new Map(); // callId -> state object

  // Strategy broker state
  let initialCapital = meta.initial_capital;
  let defaultQty = meta.default_qty_value;
  let slippagePts = meta.slippage;
  let posSize = 0; // positive = long, negative = short
  let posAvgPrice = 0;
  let posEntryTime = 0;
  let posEntryBar = 0;
  let posEntryId = '';
  let posEntryComm = 0;
  let posRunUp = 0;
  let posDrawdown = 0;
  let pendingEntry = null;
  let onOpenFill = false;
  let pendingClose = null;
  const closeValues = new Map();
  const drawings = [];
  let replayClose = false;
  let exitOrder = null; // { id, fromEntry, stop, limit, loss, profit, trailPoints, trailOffset, comment, bestPrice }
  let realizedPnl = 0;
  let totalCommission = 0;
  const trades = [];
  const equityCurve = [];

  // The tester shares chart data with indicators. Only a strategy should stop at
  // the chosen end date, including its last_bar_index and barstate.islast values.
  if (!Array.isArray(bars)) bars = [];
  const interval = chartInterval(bars, options);
  const symbol = {
    ticker: 'XAUUSD', currency: 'USD', timezone: 'Etc/UTC',
    mintick: 0.01, mincontract: 1, pointvalue: 1, ...options.syminfo
  };
  symbol.tickerid ??= symbol.ticker;
  const clock = createClock(symbol.timezone);
  const { toUtc } = goldHistoryClock(options.clockId);
  const period = options.timeframePeriod ?? (interval < 60 ? interval + 'S'
    : interval < 86400 ? String(interval / 60) : interval === 604800 ? '1W' : interval / 86400 + 'D');
  const closeTime = bar => bar.time_close ?? options.barCloseTime?.(bar.time) ?? (bar.time + interval);
  const nBars = isStrategy && Number.isFinite(endTime)
    ? bars.findLastIndex((bar) => bar.time <= endTime) + 1
    : bars.length;
  let barIdx = 0;
  let curBar = null;

  // Built-in series getter
  function getBuiltinSeries(name, offset = 0) {
    const idx = barIdx - offset;
    if (idx < 0 || idx >= nBars) return NaN;
    const b = idx === barIdx ? curBar : bars[idx];
    switch (name) {
      case 'open': return b.open;
      case 'high': return b.high;
      case 'low': return b.low;
      case 'close': return b.close;
      case 'volume': return Number(b.tick_volume || b.samples || 1);
      case 'hl2': return (b.high + b.low) / 2;
      case 'hlc3': return (b.high + b.low + b.close) / 3;
      case 'ohlc4': return (b.open + b.high + b.low + b.close) / 4;
      case 'hlcc4': return (b.high + b.low + b.close + b.close) / 4;
      case 'time': return toUtc(b.time) * 1000;
      case 'time_close': return toUtc(closeTime(b)) * 1000;
      case 'bar_index': return idx;
      case 'last_bar_index': return Math.max(0, nBars - 1);
      default: return undefined;
    }
  }

  function getSeriesAt(name, offset = 0) {
    const off = Math.max(0, Math.trunc(Number(offset) || 0));
    const bVal = getBuiltinSeries(name, off);
    if (bVal !== undefined) return bVal;
    const hist = seriesHistory.get(name);
    if (!hist) return null;
    const idx = barIdx - off;
    if (idx < 0 || idx >= hist.length) return null;
    return hist[idx];
  }

  function getExprHist(key) {
    let arr = taState.get(key);
    if (!arr) {
      arr = [];
      taState.set(key, arr);
    }
    return arr;
  }

  function resolveSource(val) {
    if (typeof val === 'string') {
      const b = getBuiltinSeries(val, 0);
      if (b !== undefined) return b;
    }
    return val;
  }

  function calcCommission(price, qty) {
    const rate = Math.max(0, meta.commission_value);
    if (meta.commission_type === 'cash_per_contract') return Math.abs(qty) * rate;
    if (meta.commission_type === 'cash_per_order') return rate;
    return Math.abs(price * qty * symbol.pointvalue) * (rate / 100);
  }

  function openProfitAt(price) {
    return posSize ? (price - posAvgPrice) * posSize * symbol.pointvalue - posEntryComm : 0;
  }

  function closePosition(fillPrice, exitId, comment = '') {
    if (posSize === 0) return;
    const side = posSize > 0 ? 'long' : 'short';
    const qty = Math.abs(posSize);
    const slip = side === 'long' ? -slippagePts : slippagePts;
    const execPrice = fillPrice + slip;
    const exitComm = calcCommission(execPrice, qty);
    const rawPnl = (execPrice - posAvgPrice) * posSize * symbol.pointvalue;
    const pnl = rawPnl - posEntryComm - exitComm;
    const notional = Math.abs(posAvgPrice * qty * symbol.pointvalue);
    const pnlPct = notional > 0 ? (pnl / notional) * 100 : 0;
    realizedPnl += pnl;
    totalCommission += exitComm;
    trades.push({
      index: trades.length + 1,
      side,
      entryId: posEntryId,
      exitId: exitId || 'Close',
      entryTime: posEntryTime,
      exitTime: curBar.time,
      entryBarIndex: posEntryBar,
      exitBarIndex: barIdx,
      entryPrice: posAvgPrice,
      exitPrice: execPrice,
      qty,
      pnl,
      pnlPct,
      cumPnl: realizedPnl,
      commission: posEntryComm + exitComm,
      bars: Math.max(1, barIdx - posEntryBar),
      runUp: posRunUp,
      drawdown: posDrawdown,
      comment: comment || exitId || ''
    });
    markers.push({
      time: curBar.time,
      position: side === 'long' ? 'aboveBar' : 'belowBar',
      color: pnl >= 0 ? '#089981' : '#f23645',
      shape: side === 'long' ? 'arrowDown' : 'arrowUp',
      text: `${exitId || 'Exit'} ${pnl >= 0 ? '+$' : '-$'}${Math.abs(pnl).toFixed(2)}`
    });
    posSize = 0;
    posAvgPrice = 0;
    posEntryComm = 0;
    posRunUp = 0;
    posDrawdown = 0;
    exitOrder = null;
    pendingClose = null;
  }

  function openPosition(side, id, qtyReq, fillPrice, comment = '') {
    const inWindow = curBar.time >= startTime && curBar.time <= endTime;
    if (!inWindow) return;
    const qty = Number.isFinite(qtyReq) && qtyReq > 0 ? qtyReq : defaultQty;
    const dir = side === 'long' ? 1 : -1;
    // Reverse if opposite side open
    if (posSize !== 0 && Math.sign(posSize) !== dir) {
      closePosition(fillPrice, `Rev→${id}`, comment);
    }
    if (posSize !== 0 && meta.pyramiding <= 0) return;

    const slip = dir > 0 ? slippagePts : -slippagePts;
    const execPrice = fillPrice + slip;
    const entryComm = calcCommission(execPrice, qty);
    totalCommission += entryComm;

    if (posSize === 0) {
      posSize = dir * qty;
      posAvgPrice = execPrice;
      posEntryTime = curBar.time;
      posEntryBar = barIdx;
      posEntryId = id || (dir > 0 ? 'Long' : 'Short');
      posEntryComm = entryComm;
      posRunUp = 0;
      posDrawdown = 0;
    } else {
      const prevAbs = Math.abs(posSize);
      const nextAbs = prevAbs + qty;
      posAvgPrice = (posAvgPrice * prevAbs + execPrice * qty) / nextAbs;
      posSize = dir * nextAbs;
      posEntryComm += entryComm;
    }

    entryMarker = {
      time: curBar.time,
      position: dir > 0 ? 'belowBar' : 'aboveBar',
      color: dir > 0 ? '#089981' : '#f23645',
      shape: dir > 0 ? 'arrowUp' : 'arrowDown',
      text: comment || id || (dir > 0 ? 'Long' : 'Short')
    };
    markers.push(entryMarker);
    return true;
  }

  function recordMove(price) {
    const change = (price - posAvgPrice) * posSize * symbol.pointvalue;
    posRunUp = Math.max(posRunUp, change);
    posDrawdown = Math.max(posDrawdown, -change);
  }

  function checkIntrabarExits() {
    if (posSize === 0) return;
    const isLong = posSize > 0;
    if (!exitOrder || (exitOrder.fromEntry && exitOrder.fromEntry !== posEntryId)) {
      recordMove(curBar.high);
      recordMove(curBar.low);
      return;
    }

    let stopPrice = Number.isFinite(exitOrder.stop) ? exitOrder.stop : null;
    let limitPrice = Number.isFinite(exitOrder.limit) ? exitOrder.limit : null;
    if (stopPrice === null && Number.isFinite(exitOrder.loss) && exitOrder.loss > 0) {
      stopPrice = posAvgPrice + (isLong ? -1 : 1) * exitOrder.loss * symbol.mintick;
    }
    if (limitPrice === null && Number.isFinite(exitOrder.profit) && exitOrder.profit > 0) {
      limitPrice = posAvgPrice + (isLong ? 1 : -1) * exitOrder.profit * symbol.mintick;
    }
    if (Number.isFinite(exitOrder.trailPoints) && exitOrder.trailPoints > 0 && Number.isFinite(exitOrder.trailOffset)) {
      if (isLong) {
        exitOrder.bestPrice = Math.max(exitOrder.bestPrice ?? posAvgPrice, curBar.high);
        if (exitOrder.bestPrice >= posAvgPrice + exitOrder.trailPoints * symbol.mintick) {
          const tStop = exitOrder.bestPrice - exitOrder.trailOffset * symbol.mintick;
          stopPrice = stopPrice === null ? tStop : Math.max(stopPrice, tStop);
        }
      } else {
        exitOrder.bestPrice = Math.min(exitOrder.bestPrice ?? posAvgPrice, curBar.low);
        if (exitOrder.bestPrice <= posAvgPrice - exitOrder.trailPoints * symbol.mintick) {
          const tStop = exitOrder.bestPrice + exitOrder.trailOffset * symbol.mintick;
          stopPrice = stopPrice === null ? tStop : Math.min(stopPrice, tStop);
        }
      }
    }

    const { open, high, low } = curBar;
    // Historical fill callbacks use the nearest extreme first. Keep the
    // original conservative stop-first policy for legacy strategies and ties.
    const highFirst = meta.calc_on_order_fills && high - open !== open - low
      ? high - open < open - low : !isLong;
    const path = highFirst ? [open, high, low] : [open, low, high];
    for (let i = 0; i < path.length; i++) {
      const price = path[i];
      const stop = stopPrice !== null && (isLong ? price <= stopPrice : price >= stopPrice);
      const limit = limitPrice !== null && (isLong ? price >= limitPrice : price <= limitPrice);
      if (stop || limit) {
        const fill = i === 0 ? open : stop ? stopPrice : limitPrice;
        const comment = stop ? exitOrder.commentLoss : exitOrder.commentProfit;
        recordMove(fill);
        closePosition(fill, exitOrder.id, comment || exitOrder.comment || (stop ? 'SL' : 'TP'));
        return;
      }
      recordMove(price);
    }
  }

  /* ── Stateful TA & Built-in Function Library ──────────────────────── */
  function requestSecurity(node, env) {
    const args = bindArgs(node.args, ['symbol', 'timeframe', 'expression', 'gaps', 'lookahead']);
    const ticker = evalExpr(args.symbol, env);
    const resolution = String(evalExpr(args.timeframe, env));
    const seconds = Number(resolution) * 60;
    const gaps = evalExpr(args.gaps, env);
    const lookahead = evalExpr(args.lookahead, env);
    const fail = message => { throw Error(`Line ${node.line}: request.security ${message}`); };
    if (ticker !== '' && ticker !== symbol.tickerid && ticker !== symbol.ticker) fail('requires the chart symbol.');
    if (!/^\d+$/.test(resolution) || seconds <= interval || seconds >= 86400 || seconds % interval || options.isStandard === false) {
      fail('requires a higher intraday timeframe divisible by the standard chart interval.');
    }
    if (gaps && gaps !== 'gaps_off') fail('supports barmerge.gaps_off.');
    if (lookahead && lookahead !== 'lookahead_off' && lookahead !== 'lookahead_on') fail('received an invalid lookahead value.');

    let request = securityCalls.get(node.callId);
    if (!request) {
      const source = args.expression;
      let series = source, offset = 0;
      if (lookahead === 'lookahead_on') {
        offset = source?.type === 'Index' ? Number(source.index.value) : 0;
        if (!Number.isSafeInteger(offset) || offset < 1) fail('requires a positive history offset with barmerge.lookahead_on.');
        series = source.object;
      }
      if (!isHigherExpression(series)) fail('requires an expression using built-in bar data, literals or supported TA functions.');
      let candles = higherFrames.get(seconds);
      if (!candles) {
        candles = higherCandles(bars, nBars, seconds);
        higherFrames.set(seconds, candles);
      }
      const { values, warnings: higherWarnings } = runProgram({ body: [] }, candles, {
        ...options, timeframeSeconds: seconds, timeframePeriod: resolution, barCloseTime: undefined
      }, t0, series);
      warnings.push(...higherWarnings);
      request = { candles, values, seconds, lookahead, offset, index: 0 };
      securityCalls.set(node.callId, request);
    }
    if (request.seconds !== seconds || request.lookahead !== lookahead) fail('requires fixed timeframe and lookahead per call.');
    const { candles, values, offset } = request;
    while (candles[request.index + 1]?.time <= curBar.time) request.index++;
    const candle = candles[request.index];
    const confirmed = !onOpenFill && barIdx + 1 < nBars && closeTime(curBar) >= candle.time_close;
    return values[request.index - (offset || (confirmed ? 0 : 1))] ?? NaN;
  }

  function evalCall(node, env) {
    const path = memberPath(node.callee);
    if (path === 'request.security') return requestSecurity(node, env);
    const rawArgs = node.args.map((a) => ({ name: a.name, value: evalExpr(a.value, env) }));
    if (meta.calc_on_order_fills) {
      // Publish only the final calculation's visuals, even on an entry+exit bar.
      if (path === 'plot' || path === 'plotshape' || path === 'plotchar' || path === 'table.cell') {
        if (!onOpenFill) drawings.push({ node, path, rawArgs });
        return path === 'plot' ? node.callId : null;
      }
      // Replaying a close must not advance a rolling window a second time.
      if (!onOpenFill && (path.startsWith('ta.') || path === 'math.sum' || path === 'fixnan')) {
        if (replayClose && closeValues.has(node.callId)) return closeValues.get(node.callId);
        const value = dispatchCall(node, env, path, rawArgs);
        closeValues.set(node.callId, value);
        return value;
      }
    }
    return dispatchCall(node, env, path, rawArgs);
  }

  function dispatchCall(node, env, path, rawArgs) {
    const cid = node.callId;

    // Script header declarations
    if (path === 'indicator' || path === 'study' || path === 'strategy') {
      if (!metaLocked) {
        const a = bindArgs(rawArgs, ['title', 'shorttitle', 'overlay']);
        meta.kind = path === 'strategy' ? 'strategy' : 'indicator';
        if (a.title) meta.title = String(a.title);
        if (a.shorttitle) meta.shorttitle = String(a.shorttitle);
        if (a.overlay !== undefined) meta.overlay = Boolean(a.overlay);
        if (options.initialCapital === undefined && Number.isFinite(Number(a.initial_capital))) {
          initialCapital = Number(a.initial_capital);
          meta.initial_capital = initialCapital;
        }
        if (explicitQty === undefined && Number.isFinite(Number(a.default_qty_value))) {
          defaultQty = Number(a.default_qty_value);
          meta.default_qty_value = defaultQty;
        }
        if (a.commission_type) meta.commission_type = a.commission_type;
        const fee = meta.commission_type === 'cash_per_contract' ? options.cashPerContract
          : meta.commission_type === 'cash_per_order' ? options.cashPerOrder : options.commissionPct;
        const rate = Number(fee ?? a.commission_value ?? 0);
        if (!Number.isFinite(rate)) throw new Error(`Line ${node.line}: Invalid commission value`);
        meta.commission_value = rate;
        if (a.calc_on_order_fills !== undefined) meta.calc_on_order_fills = toBool(a.calc_on_order_fills);
        if (a.process_orders_on_close !== undefined || meta.calc_on_order_fills) {
          meta.process_orders_on_close = toBool(a.process_orders_on_close);
        }
        if (options.slippage == null && Number.isFinite(Number(a.slippage))) {
          const declared = Number(a.slippage);
          // Pine declares slippage in integer ticks. Preserve the fractional
          // price offsets accepted by older Tickspire scripts.
          slippagePts = Number.isInteger(declared) ? declared * symbol.mintick : declared;
          meta.slippage = slippagePts;
        }
        if (Number(a.margin_long) > 0 || Number(a.margin_short) > 0) {
          warnings.push('Tickspire simulates orders and equity without broker margin calls.');
        }
        if (Number.isFinite(Number(a.pyramiding))) meta.pyramiding = Number(a.pyramiding);
        metaLocked = true;
      }
      return null;
    }

    // Inputs: input.int / input.float / input.bool / input.string / input.source / input.color / input
    if (path === 'input' || path.startsWith('input.')) {
      const sub = path === 'input' ? 'auto' : path.slice(6);
      const a = bindArgs(rawArgs, ['defval', 'title', 'minval', 'maxval', 'step', 'options']);
      const key = String(a.title || cid);
      if (barIdx === 0 && !inputByKey.has(key)) {
        let type = sub;
        if (type === 'auto') {
          type = typeof a.defval === 'boolean' ? 'bool' : typeof a.defval === 'string' ? 'string' : 'float';
        }
        const spec = {
          key,
          title: String(a.title || `Input ${extractedInputs.length + 1}`),
          type,
          defval: a.defval,
          minval: a.minval,
          maxval: a.maxval,
          step: a.step,
          options: Array.isArray(a.options) ? a.options : null
        };
        inputByKey.set(key, spec);
        extractedInputs.push(spec);
      }
      const val = Object.prototype.hasOwnProperty.call(inputOverrides, key) ? inputOverrides[key] : a.defval;
      if (sub === 'int' || sub === 'time') return Math.trunc(Number(val));
      if (sub === 'float') return Number(val);
      if (sub === 'bool') return Boolean(val);
      if (sub === 'source') return resolveSource(val);
      return val;
    }

    if (path === 'runtime.error') throw new Error(`Line ${node.line}: ${rawArgs[0]?.value}`);

    // Array values are references. A var array keeps its contents across bars.
    if (path === 'array.new' || /^array\.new_(int|float|string|bool|color|table)$/.test(path)) {
      const { size = 0, initial_value = null } = bindArgs(rawArgs, ['size', 'initial_value']);
      if (!Number.isInteger(size) || size < 0 || size > 100000) {
        throw new Error(`Line ${node.line}: Invalid array size ${size}`);
      }
      return new Array(size).fill(initial_value);
    }
    if (path === 'array.push' || path === 'array.size' || path === 'array.get' || path === 'array.set') {
      const { id, index, value } = bindArgs(rawArgs, path === 'array.push' ? ['id', 'value'] : ['id', 'index', 'value']);
      if (!Array.isArray(id)) throw new Error(`Line ${node.line}: ${path} requires an array`);
      if (path === 'array.size') return id.length;
      if (path === 'array.push') {
        if (id.length >= 100000) throw new Error(`Line ${node.line}: Array size limit exceeded`);
        id.push(value);
        return null;
      }
      const idx = index < 0 ? id.length + index : index;
      if (!Number.isInteger(idx) || idx < 0 || idx >= id.length) {
        throw new Error(`Line ${node.line}: Array index ${index} out of bounds`);
      }
      if (path === 'array.get') return id[idx];
      id[idx] = value;
      return null;
    }

    // Keep a serializable table for chart clients. Each cell replaces its prior value.
    if (path === 'table.new') {
      const a = bindArgs(rawArgs, ['position', 'columns', 'rows', 'bgcolor', 'frame_color', 'frame_width', 'border_color', 'border_width']);
      if (![a.rows, a.columns].every(n => Number.isInteger(n) && n > 0) || a.rows * a.columns > 100000) {
        throw new Error(`Line ${node.line}: Invalid table dimensions`);
      }
      const table = { ...a, cells: Array.from({ length: a.rows }, () => Array(a.columns).fill(null)) };
      tables.push(table);
      return table;
    }
    if (path === 'table.cell') {
      const { table_id: table, column, row, ...cell } = bindArgs(rawArgs,
        ['table_id', 'column', 'row', 'text', 'width', 'height', 'text_color', 'text_halign', 'text_valign', 'text_size', 'bgcolor']);
      if (!table?.cells || !Number.isInteger(column) || !Number.isInteger(row) ||
          column < 0 || column >= table.columns || row < 0 || row >= table.rows) {
        throw new Error(`Line ${node.line}: Invalid table cell`);
      }
      table.cells[row][column] = cell;
      return null;
    }

    // Outputs: plot / hline / plotshape / plotchar
    if (path === 'plot') {
      const a = bindArgs(rawArgs, ['series', 'title', 'color', 'linewidth', 'style']);
      const v = toNum(a.series);
      let p = plotsById.get(cid);
      if (!p) {
        p = {
          id: cid,
          title: String(a.title || `Plot ${plotsById.size + 1}`),
          color: typeof a.color === 'string' && a.color ? a.color : '#2962ff',
          lineWidth: Math.max(1, Math.min(4, Number(a.linewidth) || 2)),
          ...(a.style ? { style: a.style } : {}),
          hist: a.style === 'histogram' || a.style === 'columns',
          pane: !meta.overlay,
          data: []
        };
        plotsById.set(cid, p);
      }
      if (Number.isFinite(v)) {
        const pt = { time: curBar.time, value: v };
        if (typeof a.color === 'string' && a.color && a.color !== p.color) pt.color = a.color;
        p.data.push(pt);
      } else if (a.style === 'linebr' && p.data.at(-1)?.value !== undefined) {
        p.data.push({ time: curBar.time });
      }
      return p.id;
    }

    if (path === 'hline') {
      if (barIdx === 0) {
        const a = bindArgs(rawArgs, ['price', 'title', 'color', 'linestyle', 'linewidth']);
        const price = toNum(a.price);
        if (Number.isFinite(price)) {
          hlinesById.set(cid, {
            id: cid,
            price,
            title: String(a.title || ''),
            color: typeof a.color === 'string' ? a.color : '#787b86',
            linestyle: a.linestyle || 'dashed',
            pane: !meta.overlay
          });
        }
      }
      return cid;
    }

    if (path === 'plotshape' || path === 'plotchar') {
      const a = bindArgs(rawArgs, ['series', 'title', 'style', 'location', 'color', 'offset', 'text']);
      if (toBool(a.series)) {
        const loc = String(a.location || 'abovebar');
        const position = loc.includes('below') ? 'belowBar' : 'aboveBar';
        const st = String(a.style || '');
        const shape = st.includes('down') ? 'arrowDown' : st.includes('up') ? 'arrowUp' : st.includes('circle') ? 'circle' : position === 'belowBar' ? 'arrowUp' : 'arrowDown';
        const marker = {
          time: curBar.time,
          position,
          color: typeof a.color === 'string' ? a.color : '#2962ff',
          shape,
          text: String(a.text || a.char || a.title || '')
        };
        // Prefer the script's styling if it labels the same broker fill.
        if (entryMarker?.time === marker.time && entryMarker.position === position && entryMarker.text === marker.text) {
          Object.assign(entryMarker, marker);
        } else markers.push(marker);
      }
      return null;
    }

    if (path === 'fill' || path === 'bgcolor' || path === 'barcolor' || path === 'alertcondition' || path === 'alert') {
      return null;
    }

    if (path.startsWith('strategy.opentrades.') || path.startsWith('strategy.closedtrades.')) {
      const index = rawArgs[0]?.value;
      const open = path.startsWith('strategy.opentrades.');
      const trade = open ? null : trades[index];
      if (!Number.isInteger(index) || (open ? index !== 0 || posSize === 0 : !trade)) return null;
      switch (node.callee.prop) {
        case 'entry_bar_index': return open ? posEntryBar : trade.entryBarIndex;
        case 'entry_price': return open ? posAvgPrice : trade.entryPrice;
        case 'size': return open ? posSize : trade.side === 'long' ? trade.qty : -trade.qty;
        case 'exit_bar_index': return trade?.exitBarIndex ?? null;
        case 'exit_price': return trade?.exitPrice ?? null;
        case 'exit_comment': return trade?.comment ?? null;
      }
    }

    // Strategy order calls
    if (path === 'strategy.entry') {
      const a = bindArgs(rawArgs, ['id', 'direction', 'qty', 'limit', 'stop', 'oca_name', 'oca_type', 'comment']);
      const side = a.direction === 'short' || a.direction === -1 ? 'short' : 'long';
      const id = String(a.id || side), qty = toNum(a.qty), comment = String(a.comment || '');
      if (meta.process_orders_on_close === false && isNaVal(a.limit) && isNaVal(a.stop)) {
        if (curBar.time >= startTime && curBar.time <= endTime) pendingEntry = { side, id, qty, comment };
      } else {
        const fill = !isNaVal(a.limit) ? Number(a.limit) : !isNaVal(a.stop) ? Number(a.stop) : curBar.close;
        openPosition(side, id, qty, fill, comment);
      }
      return null;
    }

    if (path === 'strategy.exit') {
      const a = bindArgs(rawArgs, ['id', 'from_entry', 'qty', 'qty_percent', 'profit', 'limit', 'loss', 'stop', 'trail_price', 'trail_points', 'trail_offset', 'oca_name', 'comment']);
      if (posSize !== 0 || pendingEntry) {
        const order = {
          id: String(a.id || 'Exit'),
          fromEntry: a.from_entry ? String(a.from_entry) : '',
          stop: a.stop !== undefined && !isNaVal(a.stop) ? Number(a.stop) : null,
          limit: a.limit !== undefined && !isNaVal(a.limit) ? Number(a.limit) : null,
          loss: a.loss !== undefined && !isNaVal(a.loss) ? Number(a.loss) : null,
          profit: a.profit !== undefined && !isNaVal(a.profit) ? Number(a.profit) : null,
          trailPoints: a.trail_points !== undefined && !isNaVal(a.trail_points) ? Number(a.trail_points) : null,
          trailOffset: a.trail_offset !== undefined && !isNaVal(a.trail_offset) ? Number(a.trail_offset) : null,
          comment: a.comment ? String(a.comment) : '',
          commentProfit: a.comment_profit,
          commentLoss: a.comment_loss,
          bestPrice: posAvgPrice
        };
        if (pendingEntry && (!order.fromEntry || pendingEntry.id === order.fromEntry)) pendingEntry.exit = order;
        else if (posSize !== 0) exitOrder = order;
      }
      return null;
    }

    if (path === 'strategy.close' || path === 'strategy.close_all') {
      const all = path === 'strategy.close_all';
      const a = bindArgs(rawArgs, all ? ['comment', 'alert_message', 'immediately']
        : ['id', 'comment', 'qty', 'qty_percent', 'alert_message', 'immediately']);
      if (posSize !== 0 && (all || !a.id || String(a.id) === posEntryId)) {
        const id = all ? 'Close All' : `Close ${a.id || ''}`.trim();
        const comment = String(a.comment || (all ? 'Close All' : 'Close'));
        if (meta.process_orders_on_close === false && !a.immediately) pendingClose = { id, comment };
        else closePosition(curBar.close, id, comment);
      }
      return null;
    }

    // Core utility built-ins
    if (path === 'nz') {
      const v = rawArgs[0]?.value;
      const rep = rawArgs.length > 1 ? rawArgs[1].value : 0;
      return isNaVal(v) ? rep : v;
    }
    if (path === 'na') return isNaVal(rawArgs[0]?.value);
    if (path === 'fixnan') {
      const st = taState.get(cid) || { last: NaN };
      const v = rawArgs[0]?.value;
      if (!isNaVal(v)) st.last = v;
      taState.set(cid, st);
      return st.last;
    }
    if (path === 'int') return Math.trunc(toNum(rawArgs[0]?.value));
    if (path === 'float') return toNum(rawArgs[0]?.value);
    if (path === 'bool') return toBool(rawArgs[0]?.value);
    if (path === 'time') {
      const { timeframe, session, timezone } = bindArgs(rawArgs, ['timeframe', 'session', 'timezone']);
      if (timeframe && timeframe !== period) throw Error(`Line ${node.line}: time() requires the current chart timeframe.`);
      const time = getBuiltinSeries('time');
      if (!session) return time;
      if (!sessions.has(session)) sessions.set(session, parseSession(session));
      return sessions.get(session)(clock.local(time, timezone)) ? time : NaN;
    }
    if (path === 'timestamp') return clock.timestamp(...rawArgs.map(a => a.value));
    if (path === 'hour' || path === 'minute' || path === 'second' || path === 'dayofmonth' ||
        path === 'month' || path === 'year' || path === 'dayofweek') {
      const { time, timezone } = bindArgs(rawArgs, ['time', 'timezone']);
      const d = clock.local(time, timezone);
      switch (path) {
        case 'hour': return d.getUTCHours();
        case 'minute': return d.getUTCMinutes();
        case 'second': return d.getUTCSeconds();
        case 'dayofmonth': return d.getUTCDate();
        case 'month': return d.getUTCMonth() + 1;
        case 'year': return d.getUTCFullYear();
        case 'dayofweek': return d.getUTCDay() + 1;
      }
    }
    if (path.startsWith('str.')) {
      const v = rawArgs[0]?.value, arg = rawArgs[1]?.value;
      switch (path) {
        case 'str.split': return String(v).split(String(arg));
        case 'str.trim': return String(v).trim();
        case 'str.length': return String(v).length;
        case 'str.substring': return String(v).slice(arg, rawArgs[2]?.value);
        case 'str.tonumber': return String(v).trim() === '' ? NaN : toNum(v);
        case 'str.format_time': return clock.format(v, arg, rawArgs[2]?.value);
        case 'str.tostring': {
          if (isNaVal(v)) return 'na';
          const decimals = /^0\.(0+)(#*)$/.exec(arg);
          if (typeof v !== 'number' || !decimals) return String(v);
          const [, required, optional] = decimals;
          const fixed = v.toFixed(Math.min(100, required.length + optional.length));
          const minLen = fixed.indexOf('.') + 1 + required.length;
          return fixed.slice(0, minLen) + fixed.slice(minLen).replace(/0+$/, '');
        }
      }
    }
    if (path === 'color.new') return hexToRgba(rawArgs[0]?.value, rawArgs[1]?.value ?? 0);
    if (path === 'color.rgb') {
      const r = Math.round(toNum(rawArgs[0]?.value) || 0);
      const g = Math.round(toNum(rawArgs[1]?.value) || 0);
      const b = Math.round(toNum(rawArgs[2]?.value) || 0);
      const a = 1 - (Number(rawArgs[3]?.value) || 0) / 100;
      return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    }

    // Math library
    if (path.startsWith('math.')) {
      const fn = path.slice(5);
      const vals = rawArgs.map((a) => toNum(a.value));
      switch (fn) {
        case 'abs': return Math.abs(vals[0]);
        case 'max': return Math.max(...vals);
        case 'min': return Math.min(...vals);
        case 'round': return vals.length > 1 ? Number(vals[0].toFixed(Math.max(0, vals[1]))) : Math.round(vals[0]);
        case 'round_to_mintick': return roundToTick(vals[0], symbol.mintick);
        case 'floor': return Math.floor(vals[0]);
        case 'ceil': return Math.ceil(vals[0]);
        case 'sqrt': return Math.sqrt(vals[0]);
        case 'pow': return Math.pow(vals[0], vals[1]);
        case 'log': return Math.log(vals[0]);
        case 'log10': return Math.log10(vals[0]);
        case 'exp': return Math.exp(vals[0]);
        case 'sign': return Math.sign(vals[0]);
        case 'sin': return Math.sin(vals[0]);
        case 'cos': return Math.cos(vals[0]);
        case 'tan': return Math.tan(vals[0]);
        case 'avg': return vals.reduce((s, x) => s + x, 0) / (vals.length || 1);
        case 'sum': {
          const hist = getExprHist(cid);
          hist.push(vals[0]);
          const len = Math.max(1, Math.trunc(vals[1] || 1));
          if (hist.length < len) return NaN;
          let sum = 0;
          for (let k = hist.length - len; k < hist.length; k++) sum += hist[k];
          return sum;
        }
        default: return NaN;
      }
    }

    // Technical Analysis (`ta.*`)
    if (path.startsWith('ta.')) {
      return evalTa(path.slice(3), rawArgs, cid);
    }

    // User-defined function
    const fn = userFuncs.get(path);
    if (fn) {
      const localEnv = new Map(env);
      const bound = bindArgs(rawArgs, fn.params.map((p) => p.name));
      for (const p of fn.params) {
        localEnv.set(p.name, bound[p.name] !== undefined ? bound[p.name] : p.def ? evalExpr(p.def, env) : null);
      }
      let ret = null;
      for (const s of fn.body) ret = evalStmt(s, localEnv);
      return ret;
    }

    warnings.push(`Unsupported call: ${path}`);
    return null;
  }

  function evalTa(fn, rawArgs, cid) {
    const v0 = rawArgs[0]?.value;
    const v1 = rawArgs[1]?.value;
    const v2 = rawArgs[2]?.value;

    if (fn === 'tr') {
      const handleNa = Boolean(v0);
      if (barIdx === 0) return handleNa ? curBar.high - curBar.low : curBar.high - curBar.low;
      const pc = bars[barIdx - 1].close;
      return Math.max(curBar.high - curBar.low, Math.abs(curBar.high - pc), Math.abs(curBar.low - pc));
    }

    if (fn === 'sma') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 14));
      let st = taState.get(cid);
      if (!st) { st = { buf: [], sum: 0 }; taState.set(cid, st); }
      st.buf.push(x);
      if (Number.isFinite(x)) st.sum += x;
      if (st.buf.length > len) {
        const old = st.buf.shift();
        if (Number.isFinite(old)) st.sum -= old;
      }
      if (st.buf.length < len || st.buf.some((n) => !Number.isFinite(n))) return NaN;
      return st.sum / len;
    }

    if (fn === 'ema') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 14));
      let st = taState.get(cid);
      if (!st) { st = { seed: [], prev: NaN }; taState.set(cid, st); }
      if (!Number.isFinite(x)) return st.prev;
      if (!Number.isFinite(st.prev)) {
        st.seed.push(x);
        if (st.seed.length < len) return NaN;
        st.prev = st.seed.reduce((s, y) => s + y, 0) / len;
        return st.prev;
      }
      const alpha = 2 / (len + 1);
      st.prev = alpha * x + (1 - alpha) * st.prev;
      return st.prev;
    }

    if (fn === 'rma') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 14));
      let st = taState.get(cid);
      if (!st) { st = { seed: [], prev: NaN }; taState.set(cid, st); }
      if (!Number.isFinite(x)) return st.prev;
      if (!Number.isFinite(st.prev)) {
        st.seed.push(x);
        if (st.seed.length < len) return NaN;
        st.prev = st.seed.reduce((s, y) => s + y, 0) / len;
        return st.prev;
      }
      st.prev = (st.prev * (len - 1) + x) / len;
      return st.prev;
    }

    if (fn === 'wma') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 14));
      const buf = getExprHist(cid);
      buf.push(x);
      if (buf.length > len) buf.shift();
      if (buf.length < len || buf.some((n) => !Number.isFinite(n))) return NaN;
      let num = 0;
      let den = 0;
      for (let k = 0; k < len; k++) {
        num += buf[k] * (k + 1);
        den += k + 1;
      }
      return num / den;
    }

    if (fn === 'vwma') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 20));
      const vol = Number(curBar.tick_volume || curBar.samples || 1);
      let st = taState.get(cid);
      if (!st) { st = { pv: [], v: [] }; taState.set(cid, st); }
      st.pv.push(x * vol);
      st.v.push(vol);
      if (st.pv.length > len) { st.pv.shift(); st.v.shift(); }
      if (st.pv.length < len) return NaN;
      const sumPV = st.pv.reduce((s, y) => s + y, 0);
      const sumV = st.v.reduce((s, y) => s + y, 0);
      return sumV > 0 ? sumPV / sumV : NaN;
    }

    if (fn === 'vwap') {
      const x = rawArgs.length ? toNum(v0) : (curBar.high + curBar.low + curBar.close) / 3;
      const vol = Math.max(1, Number(curBar.tick_volume || curBar.samples || 1));
      const day = Math.floor(curBar.time / 86400);
      let st = taState.get(cid);
      if (!st || st.day !== day) { st = { day, pv: 0, v: 0 }; taState.set(cid, st); }
      st.pv += x * vol;
      st.v += vol;
      return st.v > 0 ? st.pv / st.v : x;
    }

    if (fn === 'atr') {
      const len = Math.max(1, Math.trunc(toNum(v0) || 14));
      const tr = barIdx === 0
        ? curBar.high - curBar.low
        : Math.max(curBar.high - curBar.low, Math.abs(curBar.high - bars[barIdx - 1].close), Math.abs(curBar.low - bars[barIdx - 1].close));
      return evalTa('rma', [{ value: tr }, { value: len }], cid + ':rma');
    }

    if (fn === 'rsi') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 14));
      let st = taState.get(cid);
      if (!st) { st = { prev: NaN }; taState.set(cid, st); }
      const chg = Number.isFinite(st.prev) ? x - st.prev : NaN;
      st.prev = x;
      const up = Number.isFinite(chg) ? Math.max(chg, 0) : NaN;
      const dn = Number.isFinite(chg) ? Math.max(-chg, 0) : NaN;
      const avgUp = evalTa('rma', [{ value: up }, { value: len }], cid + ':up');
      const avgDn = evalTa('rma', [{ value: dn }, { value: len }], cid + ':dn');
      if (!Number.isFinite(avgUp) || !Number.isFinite(avgDn)) return NaN;
      if (avgDn === 0) return avgUp === 0 ? 50 : 100;
      return 100 - 100 / (1 + avgUp / avgDn);
    }

    if (fn === 'macd') {
      const x = toNum(v0);
      const fastLen = Math.max(1, Math.trunc(toNum(v1) || 12));
      const slowLen = Math.max(1, Math.trunc(toNum(v2) || 26));
      const sigLen = Math.max(1, Math.trunc(toNum(rawArgs[3]?.value) || 9));
      const fast = evalTa('ema', [{ value: x }, { value: fastLen }], cid + ':f');
      const slow = evalTa('ema', [{ value: x }, { value: slowLen }], cid + ':s');
      const m = Number.isFinite(fast) && Number.isFinite(slow) ? fast - slow : NaN;
      const sig = evalTa('ema', [{ value: m }, { value: sigLen }], cid + ':g');
      const hist = Number.isFinite(m) && Number.isFinite(sig) ? m - sig : NaN;
      return [m, sig, hist];
    }

    if (fn === 'stdev') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 20));
      const buf = getExprHist(cid);
      buf.push(x);
      if (buf.length > len) buf.shift();
      if (buf.length < len || buf.some((n) => !Number.isFinite(n))) return NaN;
      const mean = buf.reduce((s, y) => s + y, 0) / len;
      const variance = buf.reduce((s, y) => s + (y - mean) ** 2, 0) / len;
      return Math.sqrt(variance);
    }

    if (fn === 'bb') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 20));
      const mult = toNum(v2) || 2;
      const basis = evalTa('sma', [{ value: x }, { value: len }], cid + ':m');
      const dev = evalTa('stdev', [{ value: x }, { value: len }], cid + ':sd');
      return [basis, basis + mult * dev, basis - mult * dev];
    }

    if (fn === 'kc') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 20));
      const mult = toNum(v2) || 2;
      const basis = evalTa('ema', [{ value: x }, { value: len }], cid + ':m');
      const atr = evalTa('atr', [{ value: len }], cid + ':a');
      return [basis, basis + mult * atr, basis - mult * atr];
    }

    if (fn === 'supertrend') {
      const factor = toNum(v0) || 3;
      const period = Math.max(1, Math.trunc(toNum(v1) || 10));
      const atr = evalTa('atr', [{ value: period }], cid + ':atr');
      let st = taState.get(cid);
      if (!st) { st = { upper: NaN, lower: NaN, dir: 1, line: NaN }; taState.set(cid, st); }
      if (!Number.isFinite(atr)) return [NaN, 1];
      const hl2 = (curBar.high + curBar.low) / 2;
      const rawUp = hl2 + factor * atr;
      const rawLo = hl2 - factor * atr;
      const prevClose = barIdx > 0 ? bars[barIdx - 1].close : curBar.close;
      const upper = !Number.isFinite(st.upper) || rawUp < st.upper || prevClose > st.upper ? rawUp : st.upper;
      const lower = !Number.isFinite(st.lower) || rawLo > st.lower || prevClose < st.lower ? rawLo : st.lower;
      let dir = st.dir;
      if (!Number.isFinite(st.line)) dir = curBar.close >= hl2 ? -1 : 1; // Pine convention: -1 = uptrend, 1 = downtrend
      else if (st.dir === 1 && curBar.close > upper) dir = -1;
      else if (st.dir === -1 && curBar.close < lower) dir = 1;
      st.upper = upper;
      st.lower = lower;
      st.dir = dir;
      st.line = dir === -1 ? lower : upper;
      return [st.line, dir];
    }

    if (fn === 'crossover' || fn === 'crossunder' || fn === 'cross') {
      const a = toNum(v0);
      const b = toNum(v1);
      let st = taState.get(cid);
      if (!st) { st = { pa: NaN, pb: NaN }; taState.set(cid, st); }
      const { pa, pb } = st;
      st.pa = a;
      st.pb = b;
      if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(pa) || !Number.isFinite(pb)) return false;
      const over = pa <= pb && a > b;
      const under = pa >= pb && a < b;
      if (fn === 'crossover') return over;
      if (fn === 'crossunder') return under;
      return over || under;
    }

    if (fn === 'highest' || fn === 'lowest') {
      const hasSrc = rawArgs.length >= 2;
      const x = toNum(hasSrc ? v0 : fn === 'highest' ? curBar.high : curBar.low);
      const len = Math.max(1, Math.trunc(toNum(hasSrc ? v1 : v0) || 14));
      const buf = getExprHist(cid);
      buf.push(x);
      if (buf.length > len) buf.shift();
      if (buf.length < len) return NaN;
      return fn === 'highest' ? Math.max(...buf) : Math.min(...buf);
    }

    if (fn === 'pivothigh' || fn === 'pivotlow') {
      const isHi = fn === 'pivothigh';
      const hasSrc = rawArgs.length >= 3;
      const x = toNum(hasSrc ? v0 : isHi ? curBar.high : curBar.low);
      const left = Math.max(1, Math.trunc(toNum(hasSrc ? v1 : v0) || 3));
      const right = Math.max(1, Math.trunc(toNum(hasSrc ? v2 : v1) || 3));
      const winLen = left + right + 1;
      const buf = getExprHist(cid);
      buf.push(x);
      if (buf.length > winLen) buf.shift();
      if (buf.length < winLen) return null;
      const pivot = buf[left];
      if (!Number.isFinite(pivot)) return null;
      for (let k = 0; k < winLen; k++) {
        if (k === left) continue;
        if (isHi ? buf[k] >= pivot : buf[k] <= pivot) return null;
      }
      return pivot;
    }

    if (fn === 'change') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 1));
      const buf = getExprHist(cid);
      buf.push(x);
      if (buf.length > len + 1) buf.shift();
      if (buf.length <= len) return NaN;
      return x - buf[0];
    }

    if (fn === 'mom') return evalTa('change', rawArgs, cid);

    if (fn === 'roc') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 12));
      const buf = getExprHist(cid);
      buf.push(x);
      if (buf.length > len + 1) buf.shift();
      if (buf.length <= len || buf[0] === 0) return NaN;
      return ((x - buf[0]) / buf[0]) * 100;
    }

    if (fn === 'stoch') {
      const src = toNum(v0);
      const hi = toNum(v1);
      const lo = toNum(v2);
      const len = Math.max(1, Math.trunc(toNum(rawArgs[3]?.value) || 14));
      const hh = evalTa('highest', [{ value: hi }, { value: len }], cid + ':h');
      const ll = evalTa('lowest', [{ value: lo }, { value: len }], cid + ':l');
      if (!Number.isFinite(hh) || !Number.isFinite(ll) || hh === ll) return 50;
      return ((src - ll) / (hh - ll)) * 100;
    }

    if (fn === 'cum') {
      const x = toNum(v0);
      let st = taState.get(cid);
      if (!st) { st = { sum: 0 }; taState.set(cid, st); }
      if (Number.isFinite(x)) st.sum += x;
      return st.sum;
    }

    if (fn === 'barssince') {
      let st = taState.get(cid);
      if (!st) { st = { count: null }; taState.set(cid, st); }
      if (toBool(v0)) st.count = 0;
      else if (st.count !== null) st.count++;
      return st.count === null ? NaN : st.count;
    }

    if (fn === 'valuewhen') {
      const cond = toBool(v0);
      const val = v1;
      const occ = Math.max(0, Math.trunc(toNum(v2) || 0));
      const buf = getExprHist(cid);
      if (cond) buf.unshift(val);
      if (buf.length > 50) buf.pop();
      return occ < buf.length ? buf[occ] : NaN;
    }

    if (fn === 'rising' || fn === 'falling') {
      const x = toNum(v0);
      const len = Math.max(1, Math.trunc(toNum(v1) || 1));
      const buf = getExprHist(cid);
      buf.push(x);
      if (buf.length > len + 1) buf.shift();
      if (buf.length <= len) return false;
      for (let k = 1; k < buf.length; k++) {
        if (fn === 'rising' ? !(buf[k] > buf[k - 1]) : !(buf[k] < buf[k - 1])) return false;
      }
      return true;
    }

    warnings.push(`Unsupported ta.${fn}`);
    return NaN;
  }

  function evalExpr(node, env) {
    if (!node) return null;
    switch (node.type) {
      case 'Literal':
        return node.value;
      case 'Ident': {
        const name = node.name;
        if (env.has(name)) return env.get(name);
        const b = getBuiltinSeries(name, 0);
        if (b !== undefined) return b;
        if (name === 'hour') return new Date(curBar.time * 1000).getUTCHours();
        if (name === 'minute') return new Date(curBar.time * 1000).getUTCMinutes();
        if (name === 'second') return new Date(curBar.time * 1000).getUTCSeconds();
        if (name === 'dayofmonth') return new Date(curBar.time * 1000).getUTCDate();
        if (name === 'dayofweek') return new Date(curBar.time * 1000).getUTCDay() + 1;
        if (name === 'month') return new Date(curBar.time * 1000).getUTCMonth() + 1;
        if (name === 'year') return new Date(curBar.time * 1000).getUTCFullYear();
        if (persistentVars.has(name)) return persistentVars.get(name);
        if (seriesHistory.has(name)) {
          const h = seriesHistory.get(name);
          return h[barIdx] ?? h[h.length - 1] ?? null;
        }
        return null;
      }
      case 'Member': {
        const path = memberPath(node);
        if (path.startsWith('color.')) return COLOR_MAP[node.prop] || '#2962ff';
        if (path.startsWith('strategy.commission.')) return node.prop;
        if (path === 'strategy.long') return 'long';
        if (path === 'strategy.short') return 'short';
        if (path === 'strategy.percent_of_equity') return 'percent_of_equity';
        if (path === 'strategy.fixed') return 'fixed';
        if (path === 'strategy.position_size') return posSize;
        if (path === 'strategy.position_avg_price') return posAvgPrice;
        if (path === 'strategy.closedtrades') return trades.length;
        if (path === 'strategy.opentrades') return posSize !== 0 ? 1 : 0;
        if (path === 'strategy.netprofit') return realizedPnl;
        if (path === 'strategy.equity') return initialCapital + realizedPnl + openProfitAt(curBar.close);
        if (path.startsWith('syminfo.')) return symbol[node.prop] ?? null;
        if (path === 'timeframe.period') return period;
        if (path.startsWith('barmerge.')) return node.prop;
        if (path === 'timeframe.isminutes') return interval >= 60 && interval < 86400 && interval % 60 === 0;
        if (path === 'timeframe.multiplier') return options.timeframeMultiplier ?? (interval < 60 ? interval : interval < 86400 ? interval / 60 : interval / 86400);
        if (path === 'chart.is_standard') return options.isStandard ?? true;
        if (path.startsWith('text.align_')) return node.prop.slice(6);
        if (path.startsWith('position.') || path.startsWith('currency.')) return node.prop;
        if (path === 'barstate.isfirst') return barIdx === 0;
        if (path === 'barstate.islast') return barIdx === nBars - 1;
        if (path === 'barstate.isconfirmed') {
          return !onOpenFill && (barIdx < nBars - 1 || toUtc(closeTime(curBar)) <= (options.confirmedThrough ?? Infinity));
        }
        if (path === 'barstate.ishistory') return true;
        if (path.startsWith('location.') || path.startsWith('shape.') || path.startsWith('plot.style_') || path.startsWith('hline.style_') || path.startsWith('size.')) {
          return node.prop.replace(/^style_/, '');
        }
        const obj = evalExpr(node.object, env);
        return obj && typeof obj === 'object' ? obj[node.prop] : null;
      }
      case 'Index': {
        const off = Math.max(0, Math.trunc(toNum(evalExpr(node.index, env)) || 0));
        if (node.object.type === 'Ident') {
          if (off === 0 && env.has(node.object.name)) return env.get(node.object.name);
          return getSeriesAt(node.object.name, off);
        }
        // Expression indexing: cache per-bar values of subexpression
        const key = `idx:${node.line}:${memberPath(node.object) || node.object.type}`;
        const hist = getExprHist(key);
        const val = evalExpr(node.object, env);
        hist[barIdx] = val;
        return barIdx - off >= 0 ? hist[barIdx - off] : null;
      }
      case 'Unary': {
        const v = evalExpr(node.arg, env);
        if (node.op === 'not') return !toBool(v);
        if (node.op === '-') return -toNum(v);
        return +toNum(v);
      }
      case 'Binary': {
        if (node.op === 'and') return toBool(evalExpr(node.left, env)) && toBool(evalExpr(node.right, env));
        if (node.op === 'or') return toBool(evalExpr(node.left, env)) || toBool(evalExpr(node.right, env));
        const l = evalExpr(node.left, env);
        const r = evalExpr(node.right, env);
        if (node.op === '+') {
          if (typeof l === 'string' || typeof r === 'string') return String(l ?? '') + String(r ?? '');
          return toNum(l) + toNum(r);
        }
        if (node.op === '-') return toNum(l) - toNum(r);
        if (node.op === '*') return toNum(l) * toNum(r);
        if (node.op === '/') {
          const rv = toNum(r);
          return rv === 0 ? NaN : toNum(l) / rv;
        }
        if (node.op === '%') return toNum(l) % toNum(r);
        if (node.op === '==') return (isNaVal(l) && isNaVal(r)) || l === r;
        if (node.op === '!=') return !(isNaVal(l) && isNaVal(r)) && l !== r;
        if (node.op === '<') return toNum(l) < toNum(r);
        if (node.op === '>') return toNum(l) > toNum(r);
        if (node.op === '<=') return toNum(l) <= toNum(r);
        if (node.op === '>=') return toNum(l) >= toNum(r);
        return null;
      }
      case 'Ternary':
        return toBool(evalExpr(node.test, env)) ? evalExpr(node.consequent, env) : evalExpr(node.alternate, env);
      case 'IfStmt':
        return evalIf(node, env);
      case 'Call':
        return evalCall(node, env);
      case 'Tuple':
        return node.items.map((x) => evalExpr(x, env));
      default:
        return null;
    }
  }

  function writeVar(name, val, isVarDecl, env) {
    env.set(name, val);
    if (isVarDecl || persistentVars.has(name)) persistentVars.set(name, val);
    let hist = seriesHistory.get(name);
    if (!hist) {
      hist = new Array(nBars).fill(null);
      seriesHistory.set(name, hist);
    }
    hist[barIdx] = val;
  }

  function evalIf(node, env) {
    let last = null;
    if (toBool(evalExpr(node.test, env))) {
      for (const s of node.consequent) last = evalStmt(s, env);
    } else if (node.alternate) {
      for (const s of node.alternate) last = evalStmt(s, env);
    }
    return last;
  }

  // Unwind nested if blocks only as far as the innermost loop.
  function evalLoopBody(body, env) {
    let last = null;
    try {
      for (const s of body) last = evalStmt(s, env);
    } catch (err) {
      if (err === LOOP_BREAK) return LOOP_BREAK;
      throw err;
    }
    return last;
  }

  function evalStmt(node, env) {
    switch (node.type) {
      case 'FuncDef':
        if (barIdx === 0) userFuncs.set(node.name, node);
        return null;
      case 'Assign': {
        if (node.isVar && persistentVars.has(node.name)) {
          const prev = persistentVars.get(node.name);
          writeVar(node.name, prev, true, env);
          return prev;
        }
        let val = evalExpr(node.value, env);
        if (['+=', '-=', '*=', '/='].includes(node.op)) {
          const cur = toNum(env.has(node.name) ? env.get(node.name) : persistentVars.get(node.name));
          const rhs = toNum(val);
          if (node.op === '+=') val = cur + rhs;
          else if (node.op === '-=') val = cur - rhs;
          else if (node.op === '*=') val = cur * rhs;
          else if (node.op === '/=') val = rhs === 0 ? NaN : cur / rhs;
        }
        writeVar(node.name, val, node.isVar, env);
        return val;
      }
      case 'TupleAssign': {
        const res = evalExpr(node.expr, env);
        const arr = Array.isArray(res) ? res : [res];
        node.names.forEach((name, idx) => writeVar(name, arr[idx] ?? null, false, env));
        return arr;
      }
      case 'IfStmt':
        return evalIf(node, env);
      case 'BreakStmt':
        throw LOOP_BREAK;
      case 'ForInStmt': {
        const collection = evalExpr(node.collection, env);
        if (!Array.isArray(collection)) throw new Error(`Line ${node.line}: Expected an array after 'in'`);
        const hadBinding = env.has(node.varName), previous = env.get(node.varName);
        let last = null;
        for (let k = 0; k < collection.length; k++) {
          if (k >= 100000) throw new Error(`Line ${node.line}: Array loop limit exceeded`);
          env.set(node.varName, collection[k]);
          const value = evalLoopBody(node.body, env);
          if (value === LOOP_BREAK) break;
          last = value;
        }
        if (hadBinding) env.set(node.varName, previous);
        else env.delete(node.varName);
        return last;
      }
      case 'ForStmt': {
        const from = Math.trunc(toNum(evalExpr(node.from, env)) || 0);
        const to = Math.trunc(toNum(evalExpr(node.to, env)) || 0);
        const step = node.step ? toNum(evalExpr(node.step, env)) : from <= to ? 1 : -1;
        if (!Number.isFinite(step) || step === 0) return null;
        let last = null;
        let guard = 0;
        for (let k = from; step > 0 ? k <= to : k >= to; k += step) {
          if (++guard > 2000) break;
          env.set(node.varName, k);
          const value = evalLoopBody(node.body, env);
          if (value === LOOP_BREAK) break;
          last = value;
        }
        return last;
      }
      case 'WhileStmt': {
        let last = null;
        let guard = 0;
        while (toBool(evalExpr(node.test, env)) && ++guard <= 2000) {
          const value = evalLoopBody(node.body, env);
          if (value === LOOP_BREAK) break;
          last = value;
        }
        return last;
      }
      case 'ExprStmt':
        return evalExpr(node.expr, env);
      default:
        return null;
    }
  }

  function calculate() {
    const env = new Map();
    for (const stmt of ast.body) evalStmt(stmt, env);
  }

  function fillAtOpen() {
    if (pendingClose) closePosition(curBar.open, pendingClose.id, pendingClose.comment);
    if (!pendingEntry) return;
    const order = pendingEntry;
    pendingEntry = null;
    if (!openPosition(order.side, order.id, order.qty, curBar.open, order.comment)) return;
    if (order.exit) exitOrder = { ...order.exit, bestPrice: posAvgPrice };
    if (!meta.calc_on_order_fills) return;

    // Let the script protect or reject the actual fill before either extreme
    // is visited. Roll back transient series state, retaining the broker orders.
    const bar = curBar, committedTA = taState, committedVars = persistentVars;
    onOpenFill = true;
    try {
      curBar = { ...bar, high: bar.open, low: bar.open, close: bar.open };
      taState = structuredClone(committedTA);
      persistentVars = structuredClone(committedVars);
      calculate();
    } finally {
      curBar = bar;
      taState = committedTA;
      persistentVars = committedVars;
      onOpenFill = false;
    }
  }

  // Execute across every bar
  if (expression) {
    const values = [];
    for (barIdx = 0; barIdx < nBars; barIdx++) {
      curBar = bars[barIdx];
      values.push(evalExpr(expression, new Map()));
    }
    return { values, warnings: [...new Set(warnings)] };
  }
  try {
    for (barIdx = 0; barIdx < nBars; barIdx++) {
      curBar = bars[barIdx];
      if (pendingEntry || pendingClose) fillAtOpen();
      checkIntrabarExits();
      const beforeClose = trades.length;
      calculate();
      if (meta.calc_on_order_fills) {
        if (trades.length !== beforeClose) {
          // An immediate market close changed the trade record during this pass.
          drawings.length = 0;
          replayClose = true;
          calculate();
          replayClose = false;
        }
        for (const { node, path, rawArgs } of drawings) dispatchCall(node, null, path, rawArgs);
        drawings.length = 0;
        closeValues.clear();
      }
      // Earlier bars warm up indicators without contributing to the report.
      if (meta.kind === 'strategy' && curBar.time >= startTime) {
        const openPnl = openProfitAt(curBar.close);
        const bestOpen = openProfitAt(posSize > 0 ? curBar.high : curBar.low);
        const worstOpen = openProfitAt(posSize > 0 ? curBar.low : curBar.high);
        const eq = initialCapital + realizedPnl + openPnl;
        const equityHigh = initialCapital + realizedPnl + Math.max(openPnl, bestOpen);
        const equityLow = initialCapital + realizedPnl + Math.min(openPnl, worstOpen);
        equityCurve.push({ time: curBar.time, equity: eq, equityHigh, equityLow, drawdown: 0, drawdownPct: 0 });
      }
    }
  } catch (err) {
    return {
      ok: false,
      error: err.message || 'Pine runtime error',
      meta,
      inputs: extractedInputs,
      plots: [],
      hlines: [],
      tables: [],
      markers: [],
      backtest: null,
      barsProcessed: barIdx,
      elapsedMs: Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10) / 10
    };
  }

  const openProfit = nBars ? openProfitAt(bars[nBars - 1].close) : 0;
  const testedBars = equityCurve.length === bars.length ? bars : bars.slice(nBars - equityCurve.length, nBars);
  const backtest =
    meta.kind === 'strategy'
      ? computeBacktestReport(trades, equityCurve, testedBars, initialCapital, openProfit, totalCommission)
      : null;

  // Add explicit on-chart Max Drawdown trough marker when a strategy experienced drawdown
  if (backtest && backtest.summary.maxDrawdown > 0 && backtest.summary.maxDrawdownTroughTime != null) {
    markers.push({
      time: backtest.summary.maxDrawdownTroughTime,
      position: 'belowBar',
      color: '#d97706',
      shape: 'circle',
      text: `Max DD -$${backtest.summary.maxDrawdown.toFixed(2)} (-${backtest.summary.maxDrawdownPct.toFixed(2)}%)`
    });
  }

  const elapsedMs = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10) / 10;

  return {
    ok: true,
    error: null,
    warnings: [...new Set(warnings)],
    meta,
    inputs: extractedInputs,
    plots: [...plotsById.values()],
    hlines: [...hlinesById.values()],
    tables,
    markers: markers.slice(-2000),
    backtest,
    barsProcessed: nBars,
    elapsedMs
  };
}

/* ── Ready-to-Use XAUUSD Pine Script Templates ────────────────────────── */
export const PINE_TEMPLATES = [
  {
    id: 'tpl-xau-origins-5r',
    name: 'XAUUSD M5 | Origins + Retests | 5R | $12-$30',
    category: 'strategy',
    description: 'Detects impulse displacement origin zones and enters on zone retest with bounded $12-$30 stop and 5R target.',
    code: `//@version=5
strategy("XAUUSD M5 | Origins + Retests | 5R", overlay=true, initial_capital=10000, default_qty_value=1)

atrLen   = input.int(14, "ATR Length", minval=5, maxval=50)
dispMult = input.float(1.6, "Displacement x ATR", minval=0.8, maxval=4.0, step=0.1)
minSl    = input.float(12.0, "Min Stop ($)", minval=1.0, maxval=100.0)
maxSl    = input.float(30.0, "Max Stop ($)", minval=2.0, maxval=150.0)
rrTarget = input.float(5.0, "Reward : Risk (R)", minval=1.0, maxval=10.0, step=0.5)
emaLen   = input.int(50, "Trend EMA", minval=10, maxval=200)

atrVal = ta.atr(atrLen)
trendEma = ta.ema(close, emaLen)

var float bullZoneHi = na
var float bullZoneLo = na
var bool  bullActive = false

var float bearZoneHi = na
var float bearZoneLo = na
var bool  bearActive = false

body = math.abs(close - open)
isBullImpulse = close > open and body >= atrVal * dispMult and close > trendEma
isBearImpulse = close < open and body >= atrVal * dispMult and close < trendEma

if isBullImpulse
    bullZoneHi := open
    bullZoneLo := low
    bullActive := true

if isBearImpulse
    bearZoneLo := open
    bearZoneHi := high
    bearActive := true

// Retest entry conditions
bullRetest = bullActive and low <= bullZoneHi and close > bullZoneLo and strategy.position_size == 0
bearRetest = bearActive and high >= bearZoneLo and close < bearZoneHi and strategy.position_size == 0

if bullRetest
    slDist = math.max(minSl, math.min(maxSl, close - bullZoneLo + atrVal * 0.25))
    strategy.entry("Origin Long", strategy.long)
    strategy.exit("Long 5R", "Origin Long", stop=close - slDist, limit=close + slDist * rrTarget)
    bullActive := false

if bearRetest
    slDist = math.max(minSl, math.min(maxSl, bearZoneHi - close + atrVal * 0.25))
    strategy.entry("Origin Short", strategy.short)
    strategy.exit("Short 5R", "Origin Short", stop=close + slDist, limit=close - slDist * rrTarget)
    bearActive := false

plot(trendEma, title="Trend EMA", color=#2962ff, linewidth=2)
plot(bullActive ? bullZoneHi : na, title="Bull Origin", color=#089981, linewidth=1)
plot(bearActive ? bearZoneLo : na, title="Bear Origin", color=#f23645, linewidth=1)
`
  },
  {
    id: 'tpl-ema-cross',
    name: 'EMA 20 / 50 Trend Crossover Strategy',
    category: 'strategy',
    description: 'Classic dual EMA trend-following crossover with ATR stop-loss and take-profit management.',
    code: `//@version=5
strategy("EMA 20 / 50 Crossover", overlay=true, initial_capital=10000, default_qty_value=1)

fastLen = input.int(20, "Fast EMA", minval=2, maxval=200)
slowLen = input.int(50, "Slow EMA", minval=5, maxval=400)
atrMult = input.float(2.0, "SL ATR Multiplier", minval=0.5, maxval=6.0, step=0.25)
rrRatio = input.float(2.5, "Risk/Reward Ratio", minval=1.0, maxval=8.0, step=0.5)

fastEma = ta.ema(close, fastLen)
slowEma = ta.ema(close, slowLen)
atrVal  = ta.atr(14)

longCond  = ta.crossover(fastEma, slowEma)
shortCond = ta.crossunder(fastEma, slowEma)

if longCond
    strategy.entry("Long", strategy.long)
    strategy.exit("Long Exit", "Long", stop=close - atrVal * atrMult, limit=close + atrVal * atrMult * rrRatio)

if shortCond
    strategy.entry("Short", strategy.short)
    strategy.exit("Short Exit", "Short", stop=close + atrVal * atrMult, limit=close - atrVal * atrMult * rrRatio)

plot(fastEma, title="Fast EMA", color=#eab65b, linewidth=2)
plot(slowEma, title="Slow EMA", color=#2962ff, linewidth=2)
`
  },
  {
    id: 'tpl-rsi-reversion',
    name: 'RSI Mean Reversion Strategy',
    category: 'strategy',
    description: 'Enters when RSI recovers from oversold/overbought extremes with configurable thresholds.',
    code: `//@version=5
strategy("RSI Mean Reversion", overlay=false, initial_capital=10000, default_qty_value=1)

rsiLen = input.int(14, "RSI Length", minval=2, maxval=50)
osLvl  = input.int(30, "Oversold", minval=5, maxval=45)
obLvl  = input.int(70, "Overbought", minval=55, maxval=95)

r = ta.rsi(close, rsiLen)

if ta.crossover(r, osLvl)
    strategy.entry("RSI Long", strategy.long)

if ta.crossunder(r, obLvl)
    strategy.entry("RSI Short", strategy.short)

plot(r, title="RSI", color=#b397ee, linewidth=2)
hline(obLvl, "Overbought", color=#f23645)
hline(50, "Midline", color=#787b86)
hline(osLvl, "Oversold", color=#089981)
`
  },
  {
    id: 'tpl-supertrend-strategy',
    name: 'Supertrend ATR Breakout Strategy',
    category: 'strategy',
    description: 'Follows ATR-based Supertrend flips with clean trailing reversals across all stored history.',
    code: `//@version=5
strategy("Supertrend Breakout", overlay=true, initial_capital=10000, default_qty_value=1)

atrPeriod = input.int(10, "ATR Period", minval=3, maxval=50)
factor    = input.float(3.0, "Factor", minval=1.0, maxval=8.0, step=0.25)

[st, dir] = ta.supertrend(factor, atrPeriod)

if dir < 0 and dir[1] > 0
    strategy.entry("ST Long", strategy.long)

if dir > 0 and dir[1] < 0
    strategy.entry("ST Short", strategy.short)

plot(st, title="Supertrend", color=dir < 0 ? #089981 : #f23645, linewidth=2)
`
  },
  {
    id: 'tpl-vwap-ema-ribbon',
    name: 'Session VWAP + Triple EMA Ribbon (Indicator)',
    category: 'indicator',
    description: 'Plots daily session VWAP alongside EMA 9, 21, and 55 for intraday gold structure.',
    code: `//@version=5
indicator("Session VWAP + EMA Ribbon", overlay=true)

len1 = input.int(9, "Fast EMA", minval=2, maxval=100)
len2 = input.int(21, "Mid EMA", minval=5, maxval=200)
len3 = input.int(55, "Slow EMA", minval=10, maxval=400)

v  = ta.vwap(hlc3)
e1 = ta.ema(close, len1)
e2 = ta.ema(close, len2)
e3 = ta.ema(close, len3)

plot(v,  title="VWAP", color=#2962ff, linewidth=2)
plot(e1, title="EMA 9", color=#089981, linewidth=1)
plot(e2, title="EMA 21", color=#eab65b, linewidth=1)
plot(e3, title="EMA 55", color=#f23645, linewidth=2)
`
  }
];
