'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PINE_TEMPLATES } from '../lib/pine-engine.mjs';
import { TvIcon } from './tv-icons';

const fmtMoney = (v) => {
  if (!Number.isFinite(v)) return '—';
  const sign = v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const fmtSignedMoney = (v) => {
  if (!Number.isFinite(v)) return '—';
  const sign = v > 0 ? '+' : v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const fmtPct = (v, signed = false) => {
  if (!Number.isFinite(v)) return '—';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${v.toFixed(2)}%`;
};

const fmtRatio = (v) => {
  if (v === Infinity) return '∞';
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(2);
};

const fmtTs = (sec, zone) => {
  if (!Number.isFinite(sec)) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: zone || 'UTC',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date(sec * 1000));
  } catch {
    return new Date(sec * 1000).toISOString().slice(0, 16).replace('T', ' ');
  }
};

function EquityChart({ curve, initialCapital }) {
  if (!curve || curve.length < 2) {
    return <div className="st-chart-empty">Not enough equity points to plot curve.</div>;
  }
  const W = 780;
  const H = 172;
  const padL = 62;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vals = curve.map((p) => p.equity);
  const minY = Math.min(initialCapital, ...vals);
  const maxY = Math.max(initialCapital, ...vals);
  const spanY = Math.max(1e-6, maxY - minY);
  const xFor = (idx) => padL + (idx / Math.max(1, curve.length - 1)) * plotW;
  const yFor = (v) => padT + (1 - (v - minY) / spanY) * plotH;

  const baseY = yFor(initialCapital);
  const linePath = curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.equity).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${xFor(curve.length - 1).toFixed(1)},${baseY.toFixed(1)} L${xFor(0).toFixed(1)},${baseY.toFixed(1)} Z`;

  const lastEq = curve[curve.length - 1].equity;
  const positive = lastEq >= initialCapital;
  const strokeColor = positive ? '#089981' : '#f23645';

  // Drawdown bars at bottom
  const maxDD = Math.max(0.01, ...curve.map((p) => p.drawdown || 0));
  const ddH = 26;

  return (
    <div className="st-equity-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="st-equity-svg" preserveAspectRatio="none" aria-label="Strategy equity curve">
        <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke="var(--tv-border)" strokeDasharray="3 3" />
        <line x1={padL} y1={baseY} x2={W - padR} y2={baseY} stroke="var(--tv-muted)" strokeDasharray="3 3" strokeOpacity="0.55" />
        <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="var(--tv-border)" />

        <path d={areaPath} fill={strokeColor} fillOpacity="0.14" />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="1.8" strokeLinejoin="round" />

        {/* Drawdown shading along bottom */}
        {curve.length <= 400 &&
          curve.map((p, i) => {
            if (!p.drawdown) return null;
            const h = Math.min(ddH, (p.drawdown / maxDD) * ddH);
            return (
              <rect
                key={i}
                x={xFor(i) - 1}
                y={H - padB - h}
                width="2"
                height={h}
                fill="#f23645"
                fillOpacity="0.28"
              />
            );
          })}

        <text x={padL - 6} y={padT + 9} textAnchor="end" className="st-axis-txt">
          {fmtMoney(maxY)}
        </text>
        <text x={padL - 6} y={baseY + 3} textAnchor="end" className="st-axis-txt">
          {fmtMoney(initialCapital)}
        </text>
        <text x={padL - 6} y={H - padB} textAnchor="end" className="st-axis-txt">
          {fmtMoney(minY)}
        </text>
      </svg>
    </div>
  );
}

export default function BottomDock({
  open,
  tab, // 'pine' | 'tester'
  onTabChange,
  onClose,
  height,
  onResizeHeight,
  maximized,
  onToggleMaximize,
  pineScripts,
  activeScriptId,
  onSelectScript,
  onSaveScript,
  onCreateScript,
  onApplyTemplate,
  onToggleScriptEnabled,
  onUpdateScriptInputs,
  activeResult,
  backtestState, // { running, scope, range, customFrom, customTo, initialCapital, orderQty, commissionPct, slippage, barsCount, firstTime, lastTime, result }
  chartFirstTime = null,
  chartLastTime = null,
  chartBarsCount = 0,
  onUpdateBacktestConfig,
  onRunBacktestAll,
  onJumpToTime,
  frame,
  zone
}) {
  const [stSubTab, setStSubTab] = useState('overview'); // 'overview' | 'summary' | 'trades' | 'properties'
  const [showInputs, setShowInputs] = useState(false);
  const [showStSettings, setShowStSettings] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCode, setDraftCode] = useState('');
  const [dirty, setDirty] = useState(false);
  const editorRef = useRef(null);
  const gutterRef = useRef(null);

  const activeScript = useMemo(
    () => pineScripts.find((s) => s.id === activeScriptId) || pineScripts[0] || null,
    [pineScripts, activeScriptId]
  );

  useEffect(() => {
    if (!activeScript) return;
    setDraftName(activeScript.name);
    setDraftCode(activeScript.code);
    setDirty(false);
  }, [activeScript?.id, activeScript?.updatedAt]);

  const lineCount = useMemo(() => Math.max(12, draftCode.split('\n').length), [draftCode]);

  if (!open) return null;

  const startDrag = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const move = (ev) => {
      const next = Math.max(180, Math.min(Math.round((window.innerHeight || 820) * 0.78), startH + (startY - ev.clientY)));
      onResizeHeight(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const handleSave = (enableOnChart = null) => {
    if (!activeScript) return;
    onSaveScript(activeScript.id, {
      name: draftName.trim() || 'Untitled Pine Script',
      code: draftCode,
      ...(enableOnChart !== null ? { enabled: enableOnChart } : {})
    });
    setDirty(false);
  };

  const handleEditorKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSave(true);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSave(null);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = draftCode.slice(0, start) + '    ' + draftCode.slice(end);
      setDraftCode(next);
      setDirty(true);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 4;
      });
    }
  };

  const testerResult = backtestState?.result || activeResult;
  const bt = testerResult?.backtest || null;
  const sum = bt?.summary || null;
  const inputsSpec = activeResult?.inputs || testerResult?.inputs || [];
  const availFirst = backtestState.firstTime ?? chartFirstTime;
  const availLast = backtestState.lastTime ?? chartLastTime;
  const availBars = backtestState.barsCount || testerResult?.barsProcessed || chartBarsCount || 0;
  const toIsoDate = (sec) => (Number.isFinite(sec) ? new Date(sec * 1000).toISOString().slice(0, 10) : '');

  return (
    <section
      className={'tv-dock' + (maximized ? ' maximized' : '')}
      style={maximized ? undefined : { height }}
      aria-label="Pine Editor and Strategy Tester"
    >
      <div className="tv-dock-resizer" onPointerDown={startDrag} title="Drag to resize bottom panel" />

      <div className="tv-dock-header">
        <div className="tv-dock-tabs">
          <button
            type="button"
            className={'tv-dock-tab' + (tab === 'pine' ? ' active' : '')}
            onClick={() => onTabChange('pine')}
          >
            <TvIcon name="pine-code" size={15} />
            <span>Pine Editor</span>
          </button>
          <button
            type="button"
            className={'tv-dock-tab' + (tab === 'tester' ? ' active' : '')}
            onClick={() => onTabChange('tester')}
          >
            <TvIcon name="strategy-tester" size={15} />
            <span>Strategy Tester</span>
            {sum && sum.totalTrades > 0 && (
              <span className={'tv-dock-metric ' + (sum.netProfit >= 0 ? 'up' : 'down')}>
                {fmtSignedMoney(sum.netProfit)}
              </span>
            )}
          </button>
        </div>

        <div className="tv-dock-script-pick">
          <select
            aria-label="Active Pine script"
            value={activeScript?.id || ''}
            onChange={(e) => onSelectScript(e.target.value)}
          >
            {pineScripts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="tv-dock-win">
          <button
            type="button"
            className="tv-icon-btn sm"
            title={maximized ? 'Restore height' : 'Maximize panel'}
            aria-label={maximized ? 'Restore bottom panel' : 'Maximize bottom panel'}
            onClick={onToggleMaximize}
          >
            <TvIcon name={maximized ? 'chevron-down' : 'chevron-up'} size={15} />
          </button>
          <button
            type="button"
            className="tv-icon-btn sm"
            title="Close bottom panel"
            aria-label="Close bottom panel"
            onClick={onClose}
          >
            <TvIcon name="close" size={15} />
          </button>
        </div>
      </div>

      {/* ── PINE EDITOR TAB ──────────────────────────────────────────── */}
      {tab === 'pine' && (
        <div className="pine-pane">
          <div className="pine-toolbar">
            <input
              type="text"
              className="pine-name-input"
              value={draftName}
              aria-label="Script name"
              placeholder="Script name"
              onChange={(e) => {
                setDraftName(e.target.value);
                setDirty(true);
              }}
            />

            <select
              className="pine-tpl-select"
              aria-label="Load starter template"
              value=""
              onChange={(e) => {
                const tpl = PINE_TEMPLATES.find((t) => t.id === e.target.value);
                if (tpl) onApplyTemplate(tpl);
              }}
            >
              <option value="" disabled>
                Load Template...
              </option>
              {PINE_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <button type="button" className="pine-btn" onClick={onCreateScript} title="Create blank Pine script">
              <TvIcon name="plus" size={14} />
              <span>New</span>
            </button>

            <button
              type="button"
              className={'pine-btn' + (dirty ? ' dirty' : '')}
              onClick={() => handleSave(null)}
              title="Save script (Ctrl+S)"
            >
              <TvIcon name="save" size={14} />
              <span>Save</span>
            </button>

            <button
              type="button"
              className="pine-btn primary"
              onClick={() => handleSave(true)}
              title="Save & apply script to chart (Ctrl+Enter)"
            >
              <TvIcon name="play" size={14} />
              <span>{activeScript?.enabled ? 'Update on chart' : 'Add to chart'}</span>
            </button>

            <button
              type="button"
              className="pine-btn accent"
              onClick={() => {
                handleSave(true);
                onTabChange('tester');
                onRunBacktestAll(activeScript?.id, draftCode);
              }}
              title="Backtest strategy across all stored historical bars"
            >
              <TvIcon name="strategy-tester" size={14} />
              <span>Backtest All Data</span>
            </button>

            {inputsSpec.length > 0 && (
              <button
                type="button"
                className={'pine-btn' + (showInputs ? ' active' : '')}
                onClick={() => setShowInputs((v) => !v)}
              >
                <TvIcon name="settings" size={14} />
                <span>Inputs ({inputsSpec.length})</span>
              </button>
            )}

            <div className="pine-status">
              {activeResult?.error ? (
                <span className="down" title={activeResult.error}>
                  Error: {activeResult.error}
                </span>
              ) : activeResult?.ok ? (
                <span className="muted">
                  Compiled · {activeResult.barsProcessed?.toLocaleString() || 0} bars ({activeResult.elapsedMs}ms)
                </span>
              ) : null}
            </div>
          </div>

          <div className="pine-workspace">
            <div className="pine-editor-wrap">
              <div className="pine-gutter" ref={gutterRef} aria-hidden="true">
                {Array.from({ length: lineCount }, (_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                ref={editorRef}
                className="pine-textarea"
                spellCheck={false}
                value={draftCode}
                aria-label="Pine Script code editor"
                onChange={(e) => {
                  setDraftCode(e.target.value);
                  setDirty(true);
                }}
                onScroll={(e) => {
                  if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }}
                onKeyDown={handleEditorKeyDown}
              />
            </div>

            {showInputs && inputsSpec.length > 0 && activeScript && (
              <aside className="pine-inputs-drawer" aria-label="Script inputs">
                <div className="pine-inputs-head">
                  <span>Script Inputs</span>
                  <button type="button" className="tv-icon-btn sm" onClick={() => setShowInputs(false)}>
                    <TvIcon name="close" size={13} />
                  </button>
                </div>
                <div className="pine-inputs-list">
                  {inputsSpec.map((inp) => {
                    const currentVal = Object.prototype.hasOwnProperty.call(activeScript.inputs || {}, inp.key)
                      ? activeScript.inputs[inp.key]
                      : inp.defval;
                    return (
                      <label key={inp.key} className="pine-input-row">
                        <span>{inp.title}</span>
                        {inp.type === 'bool' ? (
                          <input
                            type="checkbox"
                            checked={Boolean(currentVal)}
                            onChange={(e) => onUpdateScriptInputs(activeScript.id, { ...activeScript.inputs, [inp.key]: e.target.checked })}
                          />
                        ) : inp.type === 'int' || inp.type === 'float' ? (
                          <input
                            type="number"
                            min={inp.minval}
                            max={inp.maxval}
                            step={inp.step || (inp.type === 'int' ? 1 : 0.1)}
                            value={currentVal ?? ''}
                            onChange={(e) =>
                              onUpdateScriptInputs(activeScript.id, {
                                ...activeScript.inputs,
                                [inp.key]: inp.type === 'int' ? Math.trunc(Number(e.target.value)) : Number(e.target.value)
                              })
                            }
                          />
                        ) : (
                          <input
                            type="text"
                            value={String(currentVal ?? '')}
                            onChange={(e) =>
                              onUpdateScriptInputs(activeScript.id, { ...activeScript.inputs, [inp.key]: e.target.value })
                            }
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
              </aside>
            )}
          </div>
        </div>
      )}

      {/* ── STRATEGY TESTER TAB ──────────────────────────────────────── */}
      {tab === 'tester' && (
        <div className="st-pane">
          <div className="st-config-bar">
            <label className="st-ctrl">
              <span>Range</span>
              <select
                value={backtestState.range}
                onChange={(e) => {
                  const nextRange = e.target.value;
                  const patch = { range: nextRange };
                  if (nextRange === 'custom') {
                    if (!backtestState.customFrom && availFirst) patch.customFrom = toIsoDate(availFirst);
                    if (!backtestState.customTo && availLast) patch.customTo = toIsoDate(availLast);
                  }
                  onUpdateBacktestConfig(patch);
                }}
              >
                <option value="all">All available data</option>
                <option value="1d">Last 24 hours</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="90d">Last 90 days</option>
                <option value="custom">Custom date range...</option>
              </select>
            </label>

            {backtestState.range === 'custom' && (
              <div className="st-date-inputs">
                <input
                  type="date"
                  aria-label="Backtest start date"
                  value={backtestState.customFrom || ''}
                  min={availFirst ? toIsoDate(availFirst) : undefined}
                  max={availLast ? toIsoDate(availLast) : undefined}
                  onChange={(e) => onUpdateBacktestConfig({ customFrom: e.target.value })}
                />
                <span className="muted">→</span>
                <input
                  type="date"
                  aria-label="Backtest end date"
                  value={backtestState.customTo || ''}
                  min={availFirst ? toIsoDate(availFirst) : undefined}
                  max={availLast ? toIsoDate(availLast) : undefined}
                  onChange={(e) => onUpdateBacktestConfig({ customTo: e.target.value })}
                />
              </div>
            )}

            <label className="st-ctrl">
              <span>Data Scope</span>
              <select
                value={backtestState.scope}
                onChange={(e) => onUpdateBacktestConfig({ scope: e.target.value })}
              >
                <option value="all">All Stored History (SQLite + Local Cache)</option>
                <option value="chart">Loaded Chart Bars</option>
              </select>
            </label>

            <button
              type="button"
              className={'st-cfg-btn' + (showStSettings ? ' active' : '')}
              onClick={() => setShowStSettings((v) => !v)}
            >
              <TvIcon name="settings" size={14} />
              <span>
                {fmtMoney(backtestState.initialCapital)} · {backtestState.orderQty} oz
              </span>
            </button>

            <button
              type="button"
              className="pine-btn primary"
              disabled={backtestState.running}
              onClick={() => onRunBacktestAll(activeScript?.id, dirty ? draftCode : undefined)}
            >
              <TvIcon name="play" size={13} />
              <span>{backtestState.running ? 'Running...' : 'Backtest All Data'}</span>
            </button>

            <div className="st-span-info muted">
              {frame} · {availBars.toLocaleString()} bars
              {availFirst && availLast
                ? ` (${fmtTs(availFirst, zone)} — ${fmtTs(availLast, zone)})`
                : ''}
            </div>
          </div>

          {showStSettings && (
            <div className="st-settings-strip">
              <label>
                Initial Capital ($)
                <input
                  type="number"
                  min="100"
                  step="500"
                  value={backtestState.initialCapital}
                  onChange={(e) => onUpdateBacktestConfig({ initialCapital: Math.max(100, Number(e.target.value) || 10000) })}
                />
              </label>
              <label>
                Order Size (oz)
                <input
                  type="number"
                  min="0.01"
                  step="0.1"
                  value={backtestState.orderQty}
                  onChange={(e) => onUpdateBacktestConfig({ orderQty: Math.max(0.01, Number(e.target.value) || 1) })}
                />
              </label>
              <label>
                Commission (%)
                <input
                  type="number"
                  min="0"
                  max="5"
                  step="0.01"
                  value={backtestState.commissionPct}
                  onChange={(e) => onUpdateBacktestConfig({ commissionPct: Math.max(0, Number(e.target.value) || 0) })}
                />
              </label>
              <label>
                Slippage ($/oz)
                <input
                  type="number"
                  min="0"
                  max="20"
                  step="0.05"
                  value={backtestState.slippage}
                  onChange={(e) => onUpdateBacktestConfig({ slippage: Math.max(0, Number(e.target.value) || 0) })}
                />
              </label>
            </div>
          )}

          {testerResult?.error && (
            <div className="st-error-banner">
              <strong>Pine Script Error:</strong> {testerResult.error}
            </div>
          )}

          {!sum || sum.totalTrades === 0 ? (
            <div className="st-empty-state">
              <TvIcon name="candles" size={38} />
              <h3>Trades are required to see strategy report</h3>
              <p>
                {testerResult?.meta?.kind !== 'strategy'
                  ? 'The active script is an indicator. Switch to a Pine strategy or use strategy(...) to run a backtest.'
                  : 'This strategy did not generate any closed trades with the current bars and settings. Try loading more history, changing timeframe, or adjusting parameters.'}
              </p>
              <div className="st-empty-actions">
                <button
                  type="button"
                  className="pine-btn primary"
                  onClick={() => onRunBacktestAll(activeScript?.id, dirty ? draftCode : undefined)}
                >
                  Run Full-History Backtest
                </button>
                <button type="button" className="pine-btn" onClick={() => onTabChange('pine')}>
                  Open Pine Editor
                </button>
              </div>
            </div>
          ) : (
            <div className="st-report">
              <div className="st-subtabs" role="tablist">
                {[
                  ['overview', 'Overview'],
                  ['summary', 'Performance Summary'],
                  ['trades', `List of Trades (${bt.trades.length})`],
                  ['properties', 'Properties']
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={stSubTab === id}
                    className={stSubTab === id ? 'active' : ''}
                    onClick={() => setStSubTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {stSubTab === 'overview' && (
                <div className="st-overview">
                  <div className="st-kpi-grid">
                    <div className="st-kpi">
                      <span className="st-kpi-label">Net Profit</span>
                      <strong className={sum.netProfit >= 0 ? 'up' : 'down'}>{fmtSignedMoney(sum.netProfit)}</strong>
                      <small className={sum.netProfitPct >= 0 ? 'up' : 'down'}>{fmtPct(sum.netProfitPct, true)}</small>
                    </div>
                    <div className="st-kpi">
                      <span className="st-kpi-label">Total Closed Trades</span>
                      <strong>{sum.totalTrades}</strong>
                      <small className="muted">
                        {sum.winningTrades}W · {sum.losingTrades}L
                      </small>
                    </div>
                    <div className="st-kpi">
                      <span className="st-kpi-label">Percent Profitable</span>
                      <strong>{fmtPct(sum.winRate)}</strong>
                      <small className="muted">Payoff {fmtRatio(sum.payoffRatio)}</small>
                    </div>
                    <div className="st-kpi">
                      <span className="st-kpi-label">Profit Factor</span>
                      <strong className={sum.profitFactor >= 1 ? 'up' : 'down'}>{fmtRatio(sum.profitFactor)}</strong>
                      <small className="muted">Sharpe {fmtRatio(sum.sharpeRatio)}</small>
                    </div>
                    <button
                      type="button"
                      className="st-kpi clickable"
                      disabled={sum.maxDrawdownTroughTime == null}
                      title={sum.maxDrawdownTroughTime != null ? 'Click to jump chart to Max Drawdown trough' : 'No drawdown recorded'}
                      onClick={() => sum.maxDrawdownTroughTime != null && onJumpToTime?.(sum.maxDrawdownTroughTime)}
                    >
                      <span className="st-kpi-label">Max Drawdown ↗</span>
                      <strong className="down">-{fmtMoney(sum.maxDrawdown)}</strong>
                      <small className="down">-{fmtPct(sum.maxDrawdownPct)}</small>
                    </button>
                    <div className="st-kpi">
                      <span className="st-kpi-label">Avg Trade</span>
                      <strong className={sum.avgTrade >= 0 ? 'up' : 'down'}>{fmtSignedMoney(sum.avgTrade)}</strong>
                      <small className="muted">{sum.avgBarsInTrade.toFixed(1)} avg bars</small>
                    </div>
                  </div>
                  <EquityChart curve={bt.equityCurve} initialCapital={sum.initialCapital} />
                </div>
              )}

              {stSubTab === 'summary' && (
                <div className="st-table-wrap">
                  <table className="st-table">
                    <thead>
                      <tr>
                        <th>Metric</th>
                        <th>All</th>
                        <th>Long</th>
                        <th>Short</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Net Profit</td>
                        <td className={sum.netProfit >= 0 ? 'up' : 'down'}>{fmtSignedMoney(sum.netProfit)} ({fmtPct(sum.netProfitPct, true)})</td>
                        <td className={sum.longStats.netProfit >= 0 ? 'up' : 'down'}>{fmtSignedMoney(sum.longStats.netProfit)}</td>
                        <td className={sum.shortStats.netProfit >= 0 ? 'up' : 'down'}>{fmtSignedMoney(sum.shortStats.netProfit)}</td>
                      </tr>
                      <tr>
                        <td>Gross Profit</td>
                        <td className="up">{fmtMoney(sum.grossProfit)}</td>
                        <td className="up">{fmtMoney(sum.longStats.grossProfit)}</td>
                        <td className="up">{fmtMoney(sum.shortStats.grossProfit)}</td>
                      </tr>
                      <tr>
                        <td>Gross Loss</td>
                        <td className="down">{fmtMoney(sum.grossLoss)}</td>
                        <td className="down">{fmtMoney(sum.longStats.grossLoss)}</td>
                        <td className="down">{fmtMoney(sum.shortStats.grossLoss)}</td>
                      </tr>
                      <tr>
                        <td>Profit Factor</td>
                        <td>{fmtRatio(sum.profitFactor)}</td>
                        <td>{fmtRatio(sum.longStats.profitFactor)}</td>
                        <td>{fmtRatio(sum.shortStats.profitFactor)}</td>
                      </tr>
                      <tr>
                        <td>Total Closed Trades</td>
                        <td>{sum.totalTrades}</td>
                        <td>{sum.longStats.totalTrades}</td>
                        <td>{sum.shortStats.totalTrades}</td>
                      </tr>
                      <tr>
                        <td>Percent Profitable</td>
                        <td>{fmtPct(sum.winRate)}</td>
                        <td>{fmtPct(sum.longStats.winRate)}</td>
                        <td>{fmtPct(sum.shortStats.winRate)}</td>
                      </tr>
                      <tr>
                        <td>Avg Trade</td>
                        <td className={sum.avgTrade >= 0 ? 'up' : 'down'}>{fmtSignedMoney(sum.avgTrade)}</td>
                        <td>{fmtSignedMoney(sum.longStats.avgTrade)}</td>
                        <td>{fmtSignedMoney(sum.shortStats.avgTrade)}</td>
                      </tr>
                      <tr>
                        <td>Avg Winning Trade</td>
                        <td className="up">{fmtMoney(sum.avgWin)}</td>
                        <td>{fmtMoney(sum.longStats.avgWin)}</td>
                        <td>{fmtMoney(sum.shortStats.avgWin)}</td>
                      </tr>
                      <tr>
                        <td>Avg Losing Trade</td>
                        <td className="down">{fmtMoney(sum.avgLoss)}</td>
                        <td>{fmtMoney(sum.longStats.avgLoss)}</td>
                        <td>{fmtMoney(sum.shortStats.avgLoss)}</td>
                      </tr>
                      <tr>
                        <td>Largest Winning Trade</td>
                        <td className="up">{fmtMoney(sum.largestWin)}</td>
                        <td>{fmtMoney(sum.longStats.largestWin)}</td>
                        <td>{fmtMoney(sum.shortStats.largestWin)}</td>
                      </tr>
                      <tr>
                        <td>Largest Losing Trade</td>
                        <td className="down">{fmtMoney(sum.largestLoss)}</td>
                        <td>{fmtMoney(sum.longStats.largestLoss)}</td>
                        <td>{fmtMoney(sum.shortStats.largestLoss)}</td>
                      </tr>
                      <tr>
                        <td>Max Consecutive Wins / Losses</td>
                        <td>{sum.maxConsecWins} / {sum.maxConsecLosses}</td>
                        <td>—</td>
                        <td>—</td>
                      </tr>
                      <tr>
                        <td>Max Drawdown</td>
                        <td className="down">{fmtMoney(sum.maxDrawdown)} ({fmtPct(sum.maxDrawdownPct)})</td>
                        <td>—</td>
                        <td>—</td>
                      </tr>
                      <tr>
                        <td>Buy &amp; Hold Return</td>
                        <td className={sum.buyAndHoldReturn >= 0 ? 'up' : 'down'}>{fmtSignedMoney(sum.buyAndHoldReturn)} ({fmtPct(sum.buyAndHoldPct, true)})</td>
                        <td>—</td>
                        <td>—</td>
                      </tr>
                      <tr>
                        <td>Commission Paid</td>
                        <td>{fmtMoney(sum.totalCommission)}</td>
                        <td>—</td>
                        <td>—</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {stSubTab === 'trades' && (
                <div className="st-table-wrap">
                  <table className="st-table trades">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Side</th>
                        <th>Signal</th>
                        <th>Entry Time</th>
                        <th>Exit Time</th>
                        <th>Entry</th>
                        <th>Exit</th>
                        <th>Qty</th>
                        <th>P&amp;L</th>
                        <th>P&amp;L %</th>
                        <th>Cum. P&amp;L</th>
                        <th>Bars</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bt.trades
                        .slice()
                        .reverse()
                        .map((t) => (
                          <tr
                            key={t.index}
                            className="clickable"
                            title="Click to jump chart to trade entry"
                            onClick={() => onJumpToTime?.(t.entryTime)}
                          >
                            <td>{t.index}</td>
                            <td className={t.side === 'long' ? 'up' : 'down'}>{t.side.toUpperCase()}</td>
                            <td>
                              {t.entryId} → {t.exitId}
                            </td>
                            <td>{fmtTs(t.entryTime, zone)}</td>
                            <td>{fmtTs(t.exitTime, zone)}</td>
                            <td>{t.entryPrice.toFixed(2)}</td>
                            <td>{t.exitPrice.toFixed(2)}</td>
                            <td>{t.qty}</td>
                            <td className={t.pnl >= 0 ? 'up' : 'down'}>{fmtSignedMoney(t.pnl)}</td>
                            <td className={t.pnlPct >= 0 ? 'up' : 'down'}>{fmtPct(t.pnlPct, true)}</td>
                            <td className={t.cumPnl >= 0 ? 'up' : 'down'}>{fmtSignedMoney(t.cumPnl)}</td>
                            <td>{t.bars}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

              {stSubTab === 'properties' && (
                <div className="st-props">
                  <div className="st-prop-row">
                    <span>Strategy</span>
                    <strong>{testerResult.meta?.title || activeScript?.name}</strong>
                  </div>
                  <div className="st-prop-row">
                    <span>Timeframe</span>
                    <strong>{frame}</strong>
                  </div>
                  <div className="st-prop-row">
                    <span>Bars Processed</span>
                    <strong>{(testerResult.barsProcessed || 0).toLocaleString()}</strong>
                  </div>
                  <div className="st-prop-row">
                    <span>Execution Time</span>
                    <strong>{testerResult.elapsedMs} ms</strong>
                  </div>
                  <div className="st-prop-row">
                    <span>Initial Capital</span>
                    <strong>{fmtMoney(sum.initialCapital)}</strong>
                  </div>
                  <div className="st-prop-row">
                    <span>Order Size</span>
                    <strong>{backtestState.orderQty} oz</strong>
                  </div>
                  <div className="st-prop-row">
                    <span>Commission / Slippage</span>
                    <strong>
                      {backtestState.commissionPct}% / ${backtestState.slippage}
                    </strong>
                  </div>
                  {inputsSpec.map((inp) => (
                    <div className="st-prop-row" key={inp.key}>
                      <span>Input · {inp.title}</span>
                      <strong>
                        {String(
                          Object.prototype.hasOwnProperty.call(activeScript?.inputs || {}, inp.key)
                            ? activeScript.inputs[inp.key]
                            : inp.defval
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
