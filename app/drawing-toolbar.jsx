'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowUpRight, Brush, ChevronRight, Circle, Crosshair,
  Eye, EyeOff, GitBranch, Highlighter, Layers, Lock, Magnet, MessageSquare, Minus,
  MoveVertical, PenTool, Pin, Ruler, Shapes, Square, Star, Trash2, TrendingDown,
  TrendingUp, Triangle, Type, Unlock, Waves
} from 'lucide-react';
import { TOOL_GROUPS, toolLabel } from '../lib/tv-drawings.mjs';

const GROUP_ICONS = {
  cursor: Crosshair,
  lines: TrendingUp,
  fib: Layers,
  patterns: Waves,
  positions: Ruler,
  shapes: Shapes,
  text: Type
};

export function ToolIcon({ id, size = 18 }) {
  if (id === 'long-position') return <span className="longicon">L</span>;
  if (id === 'short-position') return <span className="shorticon">S</span>;
  const map = {
    cursor: Crosshair,
    'trend-line': TrendingUp,
    ray: ArrowUpRight,
    'info-line': Activity,
    'extended-line': Minus,
    'trend-angle': ArrowUpRight,
    'horizontal-line': Minus,
    'horizontal-ray': ArrowUpRight,
    'vertical-line': MoveVertical,
    'cross-line': Crosshair,
    'parallel-channel': GitBranch,
    'disjoint-channel': GitBranch,
    'flat-top-bottom': GitBranch,
    'regression-trend': TrendingUp,
    'fib-retracement': Layers,
    'trend-based-fib-extension': Layers,
    'fib-channel': Layers,
    'fib-time-zone': Layers,
    'fib-speed-resistance-fan': Layers,
    'fib-circles': Circle,
    pitchfork: GitBranch,
    'schiff-pitchfork': GitBranch,
    'modified-schiff-pitchfork': GitBranch,
    'inside-pitchfork': GitBranch,
    'gann-box': Square,
    'gann-fan': Layers,
    rectangle: Square,
    'rotated-rectangle': Square,
    circle: Circle,
    ellipse: Circle,
    triangle: Triangle,
    brush: Brush,
    highlighter: Highlighter,
    arrow: ArrowUpRight,
    'arrow-marker': ArrowDownRight,
    polyline: PenTool,
    path: PenTool,
    curve: Waves,
    arc: Waves,
    text: Type,
    callout: MessageSquare,
    note: MessageSquare,
    comment: MessageSquare,
    'price-label': MessageSquare,
    'price-note': MessageSquare,
    pin: Pin,
    'flag-mark': Pin,
    'arrow-mark-up': TrendingUp,
    'arrow-mark-down': TrendingDown,
    signpost: Pin,
    'date-and-price-range': Ruler,
    'price-range': Ruler,
    'date-range': Ruler,
    'position-forecast': TrendingUp,
    'anchored-vwap': Activity,
    'fixed-range-volume-profile': Activity,
    'anchored-volume-profile': Activity
  };
  const Icon = map[id] || Waves;
  return <Icon size={size} />;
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
  hasSelection,
  onDeleteSelected
}) {
  const [openMenu, setOpenMenu] = useState(null);
  const [menuPos, setMenuPos] = useState({ left: 52, top: 100 });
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
      const top = Math.max(56, Math.min((window.innerHeight || 700) - 340, r.top));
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
        const FallbackIcon = GROUP_ICONS[group.id] || Crosshair;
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
              {activeId ? <ToolIcon id={activeId} size={18} /> : <FallbackIcon size={18} />}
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
                <ChevronRight size={10} />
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
                        <ToolIcon id={item.id} size={15} />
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
                        <Star size={12} fill={starred ? 'currentColor' : 'none'} />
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

      <div className="drawgroup">
        <button
          type="button"
          title={`Magnet: ${magnet.toUpperCase()} (M · Ctrl to invert)`}
          aria-label="Magnet mode"
          className={magnet !== 'off' ? 'chosen' : ''}
          onClick={onCycleMagnet}
        >
          <Magnet size={17} />
          {magnet === 'strong' && <span className="drawbadge">S</span>}
          {magnet === 'weak' && <span className="drawbadge">W</span>}
        </button>
        <button
          type="button"
          className={'drawgroup-arrow' + (openMenu === 'magnet' ? ' open' : '')}
          title="Magnet options"
          aria-label="Magnet options"
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyout('magnet', e.currentTarget);
          }}
        >
          <ChevronRight size={10} />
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
        <Pin size={17} />
      </button>

      <button
        type="button"
        title={lockAllDrawings ? 'Unlock all drawings' : 'Lock all drawings'}
        aria-label="Lock all drawings"
        className={lockAllDrawings ? 'chosen' : ''}
        disabled={!!replay}
        onClick={onToggleLockAll}
      >
        {lockAllDrawings ? <Lock size={17} /> : <Unlock size={17} />}
      </button>

      <button
        type="button"
        title={`${showDrawings ? 'Hide' : 'Show'} all drawings (Ctrl+Alt+H)`}
        aria-label="Toggle drawings visibility"
        className={!showDrawings ? 'chosen' : ''}
        onClick={onToggleShowDrawings}
      >
        {showDrawings ? <Eye size={17} /> : <EyeOff size={17} />}
      </button>

      <button
        type="button"
        title={showFavBar ? 'Hide favorite drawings bar' : 'Show favorite drawings bar'}
        aria-label="Toggle favorite drawings bar"
        className={showFavBar ? 'chosen' : ''}
        onClick={onToggleFavBar}
      >
        <Star size={16} fill={showFavBar ? 'currentColor' : 'none'} />
      </button>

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
          <Trash2 size={17} />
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
