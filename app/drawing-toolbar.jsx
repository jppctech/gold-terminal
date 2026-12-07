'use client';
import { useEffect, useRef, useState } from 'react';
import { TOOL_GROUPS, toolLabel } from '../lib/tv-drawings.mjs';
import { TvIcon } from './tv-icons';

export function ToolIcon({ id, size = 19 }) {
  return <TvIcon name={id || 'cursor'} size={size} />;
}

export default function DrawingToolbar({
  tool,
  onSelectTool,
  replay,
  magnet,
  onCycleMagnet,
  onSetMagnet,
  stayInDrawingMode,
  onToggleStayInDrawingMode,
  lockAllDrawings,
  onToggleLockAll,
  showDrawings,
  onToggleShowDrawings,
  showFavBar,
  onToggleFavBar,
  favTools,
  onToggleFavTool,
  onClearDrawings,
  onClearIndicators,
  onFitChart,
  hasSelection,
  onDeleteSelected
}) {
  const [openMenu, setOpenMenu] = useState(null);
  const [menuPos, setMenuPos] = useState({ left: 54, top: 64 });
  const [lastUsed, setLastUsed] = useState(() =>
    Object.fromEntries(TOOL_GROUPS.map((g) => [g.id, g.items[0].id]))
  );
  const root = useRef(null);

  useEffect(() => {
    for (const g of TOOL_GROUPS) {
      if (g.items.some((i) => i.id === tool)) {
        setLastUsed((prev) => (prev[g.id] === tool ? prev : { ...prev, [g.id]: tool }));
      }
    }
  }, [tool]);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e) => {
      if (!root.current?.contains(e.target)) setOpenMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [openMenu]);

  const toggleFlyout = (id, anchorEl) => {
    if (openMenu === id) {
      setOpenMenu(null);
      return;
    }
    const r = anchorEl?.closest('.drawgroup')?.getBoundingClientRect() || anchorEl?.getBoundingClientRect();
    if (r) {
      const top = Math.max(48, Math.min((window.innerHeight || 720) - 360, r.top));
      setMenuPos({ left: Math.round(r.right + 4), top: Math.round(top) });
    }
    setOpenMenu(id);
  };

  const pickTool = (id) => {
    onSelectTool(id);
    setOpenMenu(null);
  };

  return (
    <aside className="drawbar" ref={root} aria-label="Drawing toolbar">
      {TOOL_GROUPS.map((group) => {
        const activeId = lastUsed[group.id] || group.items[0].id;
        const isGroupActive = group.items.some((i) => i.id === tool);
        const single = group.items.length === 1;
        const shortcutHint = group.items.find((i) => i.id === activeId)?.shortcut;
        return (
          <div className="drawgroup" key={group.id}>
            <button
              type="button"
              title={`${toolLabel(activeId)}${shortcutHint ? ` (${shortcutHint})` : ''}`}
              aria-label={toolLabel(activeId)}
              className={isGroupActive ? 'chosen' : ''}
              disabled={!!replay && activeId !== 'cursor'}
              onClick={() => pickTool(activeId)}
            >
              <ToolIcon id={activeId} size={19} />
            </button>
            {!single && (
              <button
                type="button"
                className={'drawgroup-arrow' + (openMenu === group.id ? ' open' : '')}
                title={`${group.label} menu`}
                aria-label={`${group.label} menu`}
                aria-expanded={openMenu === group.id}
                disabled={!!replay}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFlyout(group.id, e.currentTarget);
                }}
              >
                <svg width="7" height="9" viewBox="0 0 7 9" aria-hidden="true">
                  <path d="M1.5 1.5L5.2 4.5L1.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {openMenu === group.id && (
              <div className="draw-flyout" role="menu" aria-label={group.label} style={{ left: menuPos.left, top: menuPos.top }}>
                <div className="draw-flyout-head">{group.label}</div>
                {group.items.map((item) => {
                  const starred = favTools.includes(item.id);
                  return (
                    <div key={item.id} className={'draw-flyout-row' + (tool === item.id ? ' active' : '')}>
                      <button type="button" role="menuitem" className="draw-flyout-item" onClick={() => pickTool(item.id)}>
                        <ToolIcon id={item.id} size={17} />
                        <span>{item.label}</span>
                        {item.shortcut && <kbd>{item.shortcut}</kbd>}
                      </button>
                      <button
                        type="button"
                        className={'draw-flyout-star' + (starred ? ' starred' : '')}
                        title={starred ? 'Remove from favorites' : 'Add to favorites bar'}
                        aria-label={starred ? `Unstar ${item.label}` : `Star ${item.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavTool(item.id);
                        }}
                      >
                        <TvIcon name={starred ? 'star-filled' : 'star'} size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <div className="drawsep" />

      <button
        type="button"
        title="Measure (Date & Price Range · R / Shift+Click)"
        aria-label="Measure"
        className={tool === 'date-and-price-range' ? 'chosen' : ''}
        disabled={!!replay}
        onClick={() => pickTool(tool === 'date-and-price-range' ? 'cursor' : 'date-and-price-range')}
      >
        <TvIcon name="ruler" size={19} />
      </button>

      {onFitChart && (
        <button
          type="button"
          title="Fit chart content (F / Alt+R)"
          aria-label="Fit chart content"
          onClick={onFitChart}
        >
          <TvIcon name="zoom-fit" size={18} />
        </button>
      )}

      <div className="drawsep" />

      <div className="drawgroup">
        <button
          type="button"
          title={`Magnet: ${magnet.toUpperCase()} (M · Ctrl to invert)`}
          aria-label="Magnet mode"
          className={magnet !== 'off' ? 'chosen' : ''}
          onClick={onCycleMagnet}
        >
          <TvIcon name="magnet" size={19} />
          {magnet === 'strong' && <span className="drawbadge">S</span>}
          {magnet === 'weak' && <span className="drawbadge">W</span>}
        </button>
        <button
          type="button"
          className={'drawgroup-arrow' + (openMenu === 'magnet' ? ' open' : '')}
          title="Magnet options"
          aria-label="Magnet options"
          aria-expanded={openMenu === 'magnet'}
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyout('magnet', e.currentTarget);
          }}
        >
          <svg width="7" height="9" viewBox="0 0 7 9" aria-hidden="true">
            <path d="M1.5 1.5L5.2 4.5L1.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {openMenu === 'magnet' && (
          <div className="draw-flyout compact" role="menu" style={{ left: menuPos.left, top: menuPos.top }}>
            <div className="draw-flyout-head">Magnet Snap</div>
            {[
              ['off', 'Off'],
              ['weak', 'Weak Magnet'],
              ['strong', 'Strong Magnet']
            ].map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="menuitem"
                className={'draw-flyout-item' + (magnet === mode ? ' active' : '')}
                onClick={() => {
                  onSetMagnet(mode);
                  setOpenMenu(null);
                }}
              >
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        title="Stay in Drawing Mode (keep tool active)"
        aria-label="Stay in Drawing Mode"
        className={stayInDrawingMode ? 'chosen' : ''}
        disabled={!!replay}
        onClick={onToggleStayInDrawingMode}
      >
        <TvIcon name="stay-drawing" size={19} />
      </button>

      <button
        type="button"
        title={lockAllDrawings ? 'Unlock all drawings' : 'Lock all drawings'}
        aria-label="Lock all drawings"
        className={lockAllDrawings ? 'chosen' : ''}
        disabled={!!replay}
        onClick={onToggleLockAll}
      >
        <TvIcon name={lockAllDrawings ? 'lock' : 'unlock'} size={18} />
      </button>

      <button
        type="button"
        title={`${showDrawings ? 'Hide' : 'Show'} all drawings (Ctrl+Alt+H)`}
        aria-label="Toggle drawings visibility"
        className={!showDrawings ? 'chosen' : ''}
        onClick={onToggleShowDrawings}
      >
        <TvIcon name={showDrawings ? 'eye' : 'eye-off'} size={19} />
      </button>

      <button
        type="button"
        title={showFavBar ? 'Hide favorite drawings bar' : 'Show favorite drawings bar'}
        aria-label="Toggle favorite drawings bar"
        className={showFavBar ? 'chosen' : ''}
        onClick={onToggleFavBar}
      >
        <TvIcon name={showFavBar ? 'star-filled' : 'star'} size={17} />
      </button>

      <div className="drawsep" />

      <div className="drawgroup">
        <button
          type="button"
          disabled={!!replay}
          title="Remove drawings / indicators"
          aria-label="Remove drawings menu"
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyout('trash', e.currentTarget);
          }}
        >
          <TvIcon name="trash" size={18} />
        </button>
        {openMenu === 'trash' && (
          <div className="draw-flyout compact" role="menu" style={{ left: menuPos.left, top: menuPos.top }}>
            <div className="draw-flyout-head">Remove</div>
            {hasSelection && (
              <button
                type="button"
                role="menuitem"
                className="draw-flyout-item"
                onClick={() => {
                  onDeleteSelected();
                  setOpenMenu(null);
                }}
              >
                <span>Remove selected</span>
                <kbd>Del</kbd>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="draw-flyout-item"
              onClick={() => {
                onClearDrawings();
                setOpenMenu(null);
              }}
            >
              <span>Remove all drawings</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="draw-flyout-item"
              onClick={() => {
                onClearIndicators();
                setOpenMenu(null);
              }}
            >
              <span>Remove all indicators</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
