'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { INDICATORS } from '../lib/indicators.mjs';
import { PINE_TEMPLATES } from '../lib/pine-engine.mjs';
import { TvIcon } from './tv-icons';

function isStrategyCode(code = '') {
  return /^\s*strategy\s*\(/m.test(String(code));
}

export default function IndicatorsModal({
  open,
  onClose,
  indicators,
  onToggleIndicator,
  onChangePeriod,
  pineScripts,
  onTogglePineScript,
  onCreatePineScript,
  onEditPineScript,
  onBacktestPineScript,
  onDeletePineScript,
  onUseTemplate
}) {
  const [tab, setTab] = useState('my-scripts'); // 'my-scripts' | 'technicals' | 'templates'
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = setTimeout(() => searchRef.current?.focus(), 30);
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const filteredMyScripts = useMemo(
    () => (pineScripts || []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)),
    [pineScripts, q]
  );

  const filteredTechnicals = useMemo(
    () => INDICATORS.filter(([id, name]) => !q || id.toLowerCase().includes(q) || name.toLowerCase().includes(q)),
    [q]
  );

  const filteredTemplates = useMemo(
    () => PINE_TEMPLATES.filter((t) => !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)),
    [q]
  );

  if (!open) return null;

  const showAllSearch = Boolean(q);

  return (
    <div className="modalback" role="dialog" aria-modal="true" aria-label="Indicators, metrics, and strategies" onClick={onClose}>
      <div className="ind-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ind-modal-head">
          <h2>Indicators, metrics, and strategies</h2>
          <button type="button" className="tv-icon-btn" aria-label="Close indicators modal" onClick={onClose}>
            <TvIcon name="close" size={18} />
          </button>
        </div>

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
            <div className="ind-side-group">PERSONAL</div>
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

            <div className="ind-side-group">BUILT-IN</div>
            <button
              type="button"
              className={'ind-side-btn' + (!showAllSearch && tab === 'technicals' ? ' active' : '')}
              onClick={() => {
                setQuery('');
                setTab('technicals');
              }}
            >
              <TvIcon name="indicators" size={16} />
              <span>Technicals</span>
              <span className="ind-count">{INDICATORS.length}</span>
            </button>

            <div className="ind-side-group">PINE LIBRARY</div>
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
                <span>New Pine Script</span>
              </button>
            </div>
          </nav>

          <div className="ind-content">
            <div className="ind-list-head">
              <span>SCRIPT NAME</span>
              <span className="ind-list-head-right">ACTIONS</span>
            </div>

            <div className="ind-list">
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
                            onClick={() => onDeletePineScript(s.id)}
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
                  {filteredTechnicals.map(([id, label, defPeriod]) => {
                    const active = indicators.find((x) => x.id === id);
                    return (
                      <div key={id} className={'ind-row' + (active ? ' active' : '')}>
                        <button
                          type="button"
                          className="ind-row-main"
                          onClick={() => onToggleIndicator(id, defPeriod)}
                        >
                          <span className="ind-row-name">{label}</span>
                          {active && <span className="ind-on-chart">On chart</span>}
                        </button>
                        <div className="ind-row-actions">
                          {active && defPeriod > 0 && (
                            <label className="ind-period-wrap" onClick={(e) => e.stopPropagation()}>
                              <span>Len</span>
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
                            onUseTemplate(tpl, { addToChart: true, openEditor: true });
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
                filteredTemplates.length === 0 && (
                  <div className="ind-empty">
                    <p>No indicators or scripts matched &ldquo;{query}&rdquo;.</p>
                  </div>
                )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
