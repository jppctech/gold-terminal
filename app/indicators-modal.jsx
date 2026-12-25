'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GOLD_APEX6R_INDICATOR,
  GOLD_CHAMPION_INDICATOR,
  GOLD_FUSION_INDICATOR,
  GOLD_LIQUIDITY_INDICATOR,
  GOLD_QUAD_M5_INDICATOR,
  GOLD_SESSION_INDICATOR,
  GOLD_SHIFTSCALP_INDICATOR,
  GOLD_SPRINT30_INDICATOR,
  INDICATORS
} from '../lib/indicators.mjs';
import { studies } from '../lib/order-flow.mjs';
import { ChartNoAxesColumn } from 'lucide-react';
import { PINE_TEMPLATES } from '../lib/pine-engine.mjs';
import { TvIcon } from './tv-icons';
import { WorkspaceDialog } from './market-workspace';

function isStrategyCode(code = '') {
  return /^\s*strategy\s*\(/m.test(String(code));
}

export default function IndicatorsModal({
  open,
  onClose,
  onFlow,
  indicators,
  onToggleIndicator,
  onChangePeriod,
  pineScripts,
  onTogglePineScript,
  onCreatePineScript,
  onEditPineScript,
  onBacktestPineScript,
  onBacktestGoldStrategy,
  onDeletePineScript,
  onUseTemplate
}) {
  const [tab, setTab] = useState('technicals');
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = setTimeout(() => searchRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open]);

  const q = query.trim().toLowerCase();

  const filteredMyScripts = useMemo(
    () => (pineScripts || []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)),
    [pineScripts, q]
  );

  const filteredTechnicals = useMemo(
    () => INDICATORS.filter(([id, name, , description]) => {
      const aliases = id === GOLD_CHAMPION_INDICATOR ? ' champ c4 multi-tf online-20d quad fusion rr22 be13 2026 #1'
        : id === GOLD_QUAD_M5_INDICATOR ? ' quad fusion m5 single-tf 2026 #2'
        : id === GOLD_FUSION_INDICATOR ? ' fusion #3 3t 3 trades $4 be prop elite 2026 combined'
        : id === GOLD_SPRINT30_INDICATOR ? ' sprint 30 prop turbo bi-weekly payout sub 30 day fast pass #4'
        : id === GOLD_APEX6R_INDICATOR ? ' apex 6r ladder high rr fvg pdhl confluence d1 3-year #5'
        : id === GOLD_SHIFTSCALP_INDICATOR ? ' dynamic shift scalper vwap flip climax wick rsi3 high win rate low dd #6'
        : id === GOLD_SESSION_INDICATOR ? ' fxm goldmine asian'
        : id === GOLD_LIQUIDITY_INDICATOR ? ' david perk fair value gap fvg ifvg model 1 model 2' : '';
      return !q || `${id} ${name} ${description || ''}${aliases}`.toLowerCase().includes(q);
    }),
    [q]
  );

  const filteredTemplates = useMemo(
    () => PINE_TEMPLATES.filter((t) => !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)),
    [q]
  );

  if (!open) return null;

  const showAllSearch = Boolean(q);
  const matches = onFlow ? studies.filter(([key,title])=>('order flow '+key+' '+title+
    (key==='delta'?' cumulative cvd footprint':'')+(key==='tpo'?' time price opportunity':'')).toLowerCase().includes(q)):[];

  return (
    <WorkspaceDialog title="Indicators & scripts" onClose={onClose} wide>
      <div className="aurum-indicators">

        <div className="ind-modal-search">
          <TvIcon name="search" size={16} />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search indicators, strategies, or Pine scripts..."
            aria-label="Search indicators"
          />
          {query && (
            <button type="button" className="ind-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
              <TvIcon name="close" size={13} />
            </button>
          )}
        </div>

        <div className="ind-modal-body">
          <nav className="ind-sidebar" aria-label="Indicator categories">
            {onFlow&&<button className="ind-side-btn" type="button" onClick={()=>onFlow()}><ChartNoAxesColumn size={17}/><span>Order flow</span></button>}
            <button
              type="button"
              className={'ind-side-btn' + (!showAllSearch && tab === 'my-scripts' ? ' active' : '')}
              onClick={() => {
                setQuery('');
                setTab('my-scripts');
              }}
            >
              <TvIcon name="user" size={16} />
              <span>My scripts</span>
              <span className="ind-count">{pineScripts.length}</span>
            </button>

            <button
              type="button"
              className={'ind-side-btn' + (!showAllSearch && tab === 'technicals' ? ' active' : '')}
              onClick={() => {
                setQuery('');
                setTab('technicals');
              }}
            >
              <TvIcon name="indicators" size={16} />
              <span>Indicators</span>
              <span className="ind-count">{INDICATORS.length}</span>
            </button>

            <button
              type="button"
              className={'ind-side-btn' + (!showAllSearch && tab === 'templates' ? ' active' : '')}
              onClick={() => {
                setQuery('');
                setTab('templates');
              }}
            >
              <TvIcon name="template" size={16} />
              <span>Pine templates</span>
              <span className="ind-count">{PINE_TEMPLATES.length}</span>
            </button>

            <div className="ind-side-foot">
              <button
                type="button"
                className="ind-new-script-btn"
                onClick={() => {
                  onCreatePineScript();
                  onClose();
                }}
              >
                <TvIcon name="plus" size={15} />
                <span>New script</span>
              </button>
            </div>
          </nav>

          <div className="ind-content">

            <div className="ind-list">
              {showAllSearch&&matches.map(([key,title])=><button type="button" key={key} className="flow-result" onClick={()=>onFlow(key)}><ChartNoAxesColumn size={17}/>{title}<small>Order flow</small></button>)}
              {(showAllSearch || tab === 'my-scripts') && (
                <>
                  {showAllSearch && filteredMyScripts.length > 0 && <div className="ind-subhead">MY SCRIPTS</div>}
                  {!showAllSearch && filteredMyScripts.length === 0 && (
                    <div className="ind-empty">
                      <p>No personal Pine scripts yet.</p>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          onCreatePineScript();
                          onClose();
                        }}
                      >
                        <TvIcon name="pine-code" size={15} />
                        <span>Open Pine Editor</span>
                      </button>
                    </div>
                  )}
                  {filteredMyScripts.map((s) => {
                    const isStrat = isStrategyCode(s.code);
                    return (
                      <div key={s.id} className={'ind-row' + (s.enabled ? ' active' : '')}>
                        <button
                          type="button"
                          className="ind-row-main"
                          onClick={() => onTogglePineScript(s.id)}
                          title={s.enabled ? 'Remove from chart' : 'Add to chart'}
                        >
                          <span className="ind-row-name">{s.name}</span>
                          {isStrat && (
                            <span className="ind-strat-icon" title="Pine Strategy">
                              <TvIcon name="strategy" size={14} />
                            </span>
                          )}
                          {s.enabled && <span className="ind-on-chart">On chart</span>}
                        </button>
                        <div className="ind-row-actions">
                          {isStrat && (
                            <button
                              type="button"
                              title="Open in Strategy Tester"
                              aria-label={`Backtest ${s.name}`}
                              onClick={() => {
                                onBacktestPineScript(s.id);
                                onClose();
                              }}
                            >
                              <TvIcon name="strategy-tester" size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Edit in Pine Editor"
                            aria-label={`Edit ${s.name}`}
                            onClick={() => {
                              onEditPineScript(s.id);
                              onClose();
                            }}
                          >
                            <TvIcon name="edit" size={14} />
                          </button>
                          <button
                            type="button"
                            title="Delete script"
                            aria-label={`Delete ${s.name}`}
                            onClick={() => { onClose(); onDeletePineScript(s.id); }}
                          >
                            <TvIcon name="trash" size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {(showAllSearch || tab === 'technicals') && (
                <>
                  {showAllSearch && filteredTechnicals.length > 0 && <div className="ind-subhead">TECHNICALS</div>}
                  {filteredTechnicals.map(([id, label, defPeriod, description]) => {
                    const active = indicators.find((x) => x.id === id);
                    return (
                      <div key={id} className={'ind-row' + (active ? ' active' : '')}>
                        <button
                          type="button"
                          className="ind-row-main"
                          onClick={() => onToggleIndicator(id, defPeriod)}
                        >
                          <span className="ind-row-title-line">
                            <span className="ind-row-name">{label}</span>
                          </span>
                          {description && <span className="ind-row-desc">{description}</span>}
                          {active && <span className="ind-on-chart">On chart</span>}
                        </button>
                        <div className="ind-row-actions">
                          {[GOLD_CHAMPION_INDICATOR, GOLD_QUAD_M5_INDICATOR, GOLD_FUSION_INDICATOR, GOLD_SPRINT30_INDICATOR, GOLD_APEX6R_INDICATOR, GOLD_SHIFTSCALP_INDICATOR, GOLD_SESSION_INDICATOR, GOLD_LIQUIDITY_INDICATOR].includes(id) && (
                            <button type="button" title="Open in Strategy Tester" aria-label={'Backtest ' + label}
                              onClick={() => {
                                const map = {
                                  [GOLD_CHAMPION_INDICATOR]: 'champion-multi',
                                  [GOLD_QUAD_M5_INDICATOR]: 'quad-m5',
                                  [GOLD_FUSION_INDICATOR]: 'champion-fusion',
                                  [GOLD_SPRINT30_INDICATOR]: 'champion-sprint30',
                                  [GOLD_APEX6R_INDICATOR]: 'champion-apex6r',
                                  [GOLD_SHIFTSCALP_INDICATOR]: 'champion-shift-scalp',
                                  [GOLD_SESSION_INDICATOR]: 'session',
                                  [GOLD_LIQUIDITY_INDICATOR]: 'liquidity-1'
                                };
                                onBacktestGoldStrategy(map[id]);
                                onClose();
                              }}>
                              <TvIcon name="strategy-tester" size={14} />
                            </button>
                          )}
                          {active && defPeriod > 0 && (
                            <label className="ind-period-wrap" onClick={(e) => e.stopPropagation()}>
                              <span>Period</span>
                              <input
                                type="number"
                                min="2"
                                max="500"
                                value={active.period}
                                aria-label={`${id} period`}
                                onChange={(e) => onChangePeriod(id, Number(e.target.value) || defPeriod)}
                              />
                            </label>
                          )}
                          <button
                            type="button"
                            className={'ind-toggle-btn' + (active ? ' on' : '')}
                            onClick={() => onToggleIndicator(id, defPeriod)}
                          >
                            {active ? 'Remove' : 'Add'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {(showAllSearch || tab === 'templates') && (
                <>
                  {showAllSearch && filteredTemplates.length > 0 && <div className="ind-subhead">PINE TEMPLATES</div>}
                  {filteredTemplates.map((tpl) => (
                    <div key={tpl.id} className="ind-row tpl">
                      <div className="ind-row-main static">
                        <div className="ind-row-title-line">
                          <span className="ind-row-name">{tpl.name}</span>
                          {tpl.category === 'strategy' && (
                            <span className="ind-strat-icon" title="Pine Strategy">
                              <TvIcon name="strategy" size={14} />
                            </span>
                          )}
                        </div>
                        <span className="ind-row-desc">{tpl.description}</span>
                      </div>
                      <div className="ind-row-actions">
                        <button
                          type="button"
                          className="ind-toggle-btn"
                          onClick={() => {
                            onUseTemplate(tpl, { addToChart: true, openEditor: false });
                            onClose();
                          }}
                        >
                          Add to chart
                        </button>
                        <button
                          type="button"
                          title="Open code in Pine Editor"
                          onClick={() => {
                            onUseTemplate(tpl, { addToChart: false, openEditor: true });
                            onClose();
                          }}
                        >
                          <TvIcon name="pine-code" size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}

              {showAllSearch &&
                filteredMyScripts.length === 0 &&
                filteredTechnicals.length === 0 &&
                filteredTemplates.length === 0 && !matches.length && (
                  <div className="ind-empty">
                    <p>No indicators or scripts matched &ldquo;{query}&rdquo;.</p>
                  </div>
                )}
            </div>
          </div>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
