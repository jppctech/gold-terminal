'use client';
import { useEffect, useRef, useState } from 'react';
import {
  EMOJI_CATEGORIES,
  TOOL_GROUPS,
  VECTOR_GLYPH_ICONS,
  toolLabel
} from '../lib/tv-drawings.mjs';
import { TvIcon } from './tv-icons';

export function ToolIcon({ id, size = 19 }) {
  return <TvIcon name={id || 'cursor'} size={size} />;
}

const RECENT_EMOJI_KEY = 'aurum.recent.glyphs.v1';

export default function DrawingToolbar({
  tool,
  onSelectTool,
  onSelectGlyph,
  onAddImageFile,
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
  showIndicators = true,
  onToggleShowIndicators,
  onToggleHideAll,
  showFavBar,
  onToggleFavBar,
  favTools,
  onToggleFavTool,
  onClearDrawings,
  onClearIndicators,
  onClearAll,
  onFitChart,
  isZoomed = false,
  onZoomOut,
  hasSelection,
  onDeleteSelected
}) {
  const [openMenu, setOpenMenu] = useState(null);
  const [menuPos, setMenuPos] = useState({ left: 54, top: 64 });
  const [emojiTab, setEmojiTab] = useState('emojis'); // 'emojis' | 'icons'
  const [emojiCat, setEmojiCat] = useState('trading');
  const [recentGlyphs, setRecentGlyphs] = useState(['🔥', '🎯', '🚀', '⚡', '✅', '❌']);
  const [lastUsed, setLastUsed] = useState(() =>
    Object.fromEntries(TOOL_GROUPS.map((g) => [g.id, g.items[0].id]))
  );
  const root = useRef(null);
  const imgInputRef = useRef(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_EMOJI_KEY) || 'null');
      if (Array.isArray(saved) && saved.length) setRecentGlyphs(saved.slice(0, 12));
    } catch {
      /* ignore */
    }
  }, []);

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

  const toggleFlyout = (id, anchorEl, estHeight = 420) => {
    if (openMenu === id) {
      setOpenMenu(null);
      return;
    }
    const r = anchorEl?.closest('.drawgroup')?.getBoundingClientRect() || anchorEl?.getBoundingClientRect();
    if (r) {
      const vh = window.innerHeight || 760;
      const top = Math.max(46, Math.min(vh - Math.min(estHeight, vh - 56), r.top));
      setMenuPos({ left: Math.round(r.right + 4), top: Math.round(top) });
    }
    setOpenMenu(id);
  };

  const pickTool = (id) => {
    if (id === 'image') {
      setOpenMenu(null);
      imgInputRef.current?.click();
      return;
    }
    onSelectTool(id);
    setOpenMenu(null);
  };

  const pickGlyph = (glyph) => {
    const nextRecent = [glyph, ...recentGlyphs.filter((g) => g !== glyph)].slice(0, 12);
    setRecentGlyphs(nextRecent);
    try {
      localStorage.setItem(RECENT_EMOJI_KEY, JSON.stringify(nextRecent));
    } catch {
      /* ignore */
    }
    if (onSelectGlyph) onSelectGlyph(glyph);
    else onSelectTool('font-icon');
    setOpenMenu(null);
  };

  const onImageChosen = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onAddImageFile) return;
    onAddImageFile(file);
  };

  const anyHidden = !showDrawings || !showIndicators;
  const activeEmojiCategory = EMOJI_CATEGORIES.find((c) => c.id === emojiCat) || EMOJI_CATEGORIES[0];

  return (
    <aside className="drawbar" ref={root} aria-label="Drawing toolbar">
      <input
        ref={imgInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        hidden
        onChange={onImageChosen}
      />

      {TOOL_GROUPS.map((group) => {
        const activeId = lastUsed[group.id] || group.items[0].id;
        const isGroupActive = group.items.some((i) => i.id === tool);
        const isEmoji = Boolean(group.isEmojiPicker);
        const single = !isEmoji && group.items.length === 1;
        const shortcutHint = group.items.find((i) => i.id === activeId)?.shortcut;

        return (
          <div className="drawgroup" key={group.id}>
            <button
              type="button"
              title={`${isEmoji ? 'Emojis & Icons' : toolLabel(activeId)}${shortcutHint ? ` (${shortcutHint})` : ''}`}
              aria-label={isEmoji ? 'Emojis and Icons' : toolLabel(activeId)}
              className={isGroupActive || (isEmoji && openMenu === group.id) ? 'chosen' : ''}
              disabled={!!replay && activeId !== 'cursor'}
              onClick={(e) => {
                if (isEmoji) {
                  e.stopPropagation();
                  toggleFlyout(group.id, e.currentTarget, 420);
                } else {
                  pickTool(activeId);
                }
              }}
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
                  toggleFlyout(group.id, e.currentTarget, isEmoji ? 420 : 520);
                }}
              >
                <svg width="7" height="9" viewBox="0 0 7 9" aria-hidden="true">
                  <path d="M1.5 1.5L5.2 4.5L1.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}

            {openMenu === group.id && !isEmoji && (
              <div
                className="draw-flyout"
                role="menu"
                aria-label={group.label}
                style={{ left: menuPos.left, top: menuPos.top }}
              >
                {(group.sections || [{ title: group.label, items: group.items }]).map((sec, sIdx) => (
                  <div className="draw-flyout-section" key={sec.title || sIdx}>
                    {sIdx > 0 && <div className="draw-flyout-sep" />}
                    <div className="draw-flyout-head">{sec.title}</div>
                    {sec.items.map((item) => {
                      const starred = favTools.includes(item.id);
                      return (
                        <div key={item.id} className={'draw-flyout-row' + (tool === item.id ? ' active' : '')}>
                          <button
                            type="button"
                            role="menuitem"
                            className="draw-flyout-item"
                            onClick={() => pickTool(item.id)}
                          >
                            <ToolIcon id={item.id} size={18} />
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
                ))}
              </div>
            )}

            {openMenu === group.id && isEmoji && (
              <div
                className="draw-flyout emoji-flyout"
                role="dialog"
                aria-label="Emojis and Icons"
                style={{ left: menuPos.left, top: menuPos.top }}
              >
                {emojiTab === 'emojis' && (
                  <div className="emoji-cat-bar">
                    {EMOJI_CATEGORIES.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={emojiCat === c.id ? 'active' : ''}
                        title={c.label}
                        aria-label={c.label}
                        onClick={() => setEmojiCat(c.id)}
                      >
                        <span>{c.icon}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="emoji-body">
                  {recentGlyphs.length > 0 && (
                    <>
                      <div className="draw-flyout-head">RECENTLY USED</div>
                      <div className="emoji-grid">
                        {recentGlyphs.map((g, idx) => (
                          <button
                            key={`r-${idx}-${g}`}
                            type="button"
                            className="emoji-cell"
                            title={`Stamp ${g} on chart`}
                            onClick={() => pickGlyph(g)}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {emojiTab === 'emojis' ? (
                    <>
                      <div className="draw-flyout-head">{activeEmojiCategory.label.toUpperCase()}</div>
                      <div className="emoji-grid">
                        {activeEmojiCategory.items.map((g, idx) => (
                          <button
                            key={`e-${idx}-${g}`}
                            type="button"
                            className="emoji-cell"
                            title={`Stamp ${g} on chart`}
                            onClick={() => pickGlyph(g)}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="draw-flyout-head">VECTOR ICONS</div>
                      <div className="emoji-grid icons-mode">
                        {VECTOR_GLYPH_ICONS.map((g, idx) => (
                          <button
                            key={`v-${idx}-${g}`}
                            type="button"
                            className="emoji-cell"
                            title={`Stamp ${g} on chart`}
                            onClick={() => pickGlyph(g)}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div className="emoji-tabs">
                  <button
                    type="button"
                    className={emojiTab === 'emojis' ? 'active' : ''}
                    onClick={() => setEmojiTab('emojis')}
                  >
                    Emojis
                  </button>
                  <button
                    type="button"
                    className={emojiTab === 'icons' ? 'active' : ''}
                    onClick={() => setEmojiTab('icons')}
                  >
                    Icons
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      <div className="drawsep" />

      <button
        type="button"
        title="Measure | Shift + Click on the chart (R)"
        aria-label="Measure"
        className={tool === 'date-and-price-range' ? 'chosen' : ''}
        disabled={!!replay}
        onClick={() => pickTool(tool === 'date-and-price-range' ? 'cursor' : 'date-and-price-range')}
      >
        <TvIcon name="ruler" size={19} />
      </button>

      <button
        type="button"
        title="Zoom In (drag a box on the chart)"
        aria-label="Zoom In"
        className={tool === 'zoom-in' ? 'chosen' : ''}
        onClick={() => pickTool(tool === 'zoom-in' ? 'cursor' : 'zoom-in')}
      >
        <TvIcon name="zoom-in" size={18} />
      </button>

      {(isZoomed || onZoomOut) && isZoomed && (
        <button
          type="button"
          title="Zoom Out (reset view · Alt+R)"
          aria-label="Zoom Out"
          onClick={onZoomOut || onFitChart}
        >
          <TvIcon name="zoom-out" size={18} />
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
            toggleFlyout('magnet', e.currentTarget, 180);
          }}
        >
          <svg width="7" height="9" viewBox="0 0 7 9" aria-hidden="true">
            <path d="M1.5 1.5L5.2 4.5L1.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {openMenu === 'magnet' && (
          <div className="draw-flyout compact" role="menu" style={{ left: menuPos.left, top: menuPos.top }}>
            <div className="draw-flyout-head">MAGNET SNAP</div>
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

      <div className="drawgroup">
        <button
          type="button"
          title={`${showDrawings ? 'Hide' : 'Show'} all drawings (Ctrl+Alt+H)`}
          aria-label="Toggle drawings visibility"
          className={anyHidden ? 'chosen' : ''}
          onClick={onToggleShowDrawings}
        >
          <TvIcon name={showDrawings ? 'hide-drawings' : 'eye-off'} size={19} />
        </button>
        <button
          type="button"
          className={'drawgroup-arrow' + (openMenu === 'hide' ? ' open' : '')}
          title="Hide options"
          aria-label="Hide options"
          aria-expanded={openMenu === 'hide'}
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyout('hide', e.currentTarget, 180);
          }}
        >
          <svg width="7" height="9" viewBox="0 0 7 9" aria-hidden="true">
            <path d="M1.5 1.5L5.2 4.5L1.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {openMenu === 'hide' && (
          <div className="draw-flyout compact" role="menu" style={{ left: menuPos.left, top: menuPos.top }}>
            <div className="draw-flyout-head">VISIBILITY</div>
            <button
              type="button"
              role="menuitem"
              className={'draw-flyout-item' + (!showDrawings ? ' active' : '')}
              onClick={() => {
                onToggleShowDrawings();
                setOpenMenu(null);
              }}
            >
              <span>{showDrawings ? 'Hide drawings' : 'Show drawings'}</span>
            </button>
            {onToggleShowIndicators && (
              <button
                type="button"
                role="menuitem"
                className={'draw-flyout-item' + (!showIndicators ? ' active' : '')}
                onClick={() => {
                  onToggleShowIndicators();
                  setOpenMenu(null);
                }}
              >
                <span>{showIndicators ? 'Hide indicators' : 'Show indicators'}</span>
              </button>
            )}
            {onToggleHideAll && (
              <button
                type="button"
                role="menuitem"
                className={'draw-flyout-item' + (!showDrawings && !showIndicators ? ' active' : '')}
                onClick={() => {
                  onToggleHideAll();
                  setOpenMenu(null);
                }}
              >
                <span>{!showDrawings && !showIndicators ? 'Show all' : 'Hide all'}</span>
              </button>
            )}
          </div>
        )}
      </div>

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
          title="Remove objects"
          aria-label="Remove drawings menu"
          onClick={(e) => {
            e.stopPropagation();
            toggleFlyout('trash', e.currentTarget, 220);
          }}
        >
          <TvIcon name="trash" size={18} />
        </button>
        {openMenu === 'trash' && (
          <div className="draw-flyout compact" role="menu" style={{ left: menuPos.left, top: menuPos.top }}>
            <div className="draw-flyout-head">REMOVE</div>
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
              <span>Remove drawings</span>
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
              <span>Remove indicators</span>
            </button>
            {onClearAll && (
              <button
                type="button"
                role="menuitem"
                className="draw-flyout-item"
                onClick={() => {
                  onClearAll();
                  setOpenMenu(null);
                }}
              >
                <span>Remove drawings &amp; indicators</span>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
