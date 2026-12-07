'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, SlidersHorizontal } from 'lucide-react';
import { defaultStyleFor } from 'lightweight-charts-drawing';

const palette = [
  '#ffffff', '#e2e8f0', '#94a3b8', '#64748b', '#334155', '#0f172a', '#000000',
  '#f23645', '#ea580c', '#f59e0b', '#eab308', '#84cc16', '#089981', '#06b6d4',
  '#0ea5e9', '#2962ff', '#4f46e5', '#9c27b0', '#d946ef', '#ec4899', '#d6aa60',
  '#78350f', '#a16207', '#475569'
];

const FILLABLE_KINDS = new Set([
  'rectangle', 'rotated-rectangle', 'circle', 'ellipse', 'triangle',
  'parallel-channel', 'disjoint-channel', 'flat-top-bottom',
  'price-range', 'date-range', 'date-and-price-range',
  'polyline', 'callout', 'note', 'text'
]);

const EXTENDABLE_KINDS = new Set(['trend-line', 'ray', 'extended-line', 'info-line', 'trend-angle']);
const FIB_KINDS = new Set(['fib-retracement', 'trend-based-fib-extension', 'fib-channel']);

export default function DrawingStyle({ drawing, onChange, compact = false }) {
  const [open, setOpen] = useState(false);
  const [field, setField] = useState('color');
  const root = useRef(null);
  const defaults = drawing?.kind ? defaultStyleFor(drawing.kind) : {};
  const s = { ...defaults, ...(drawing?.style || {}) };
  const isPosition = drawing?.kind === 'long-position' || drawing?.kind === 'short-position';
  const hasFill = FILLABLE_KINDS.has(drawing?.kind);
  const opacityPct = isPosition
    ? Math.max(0, Math.min(100, 100 - (Number.isFinite(s.targetTransparency) ? s.targetTransparency : 80)))
    : Math.max(0, Math.min(100, 100 - (Number.isFinite(s.transparency) ? s.transparency : 80)));

  useEffect(() => {
    setOpen(false);
  }, [drawing?.id]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const colorFields = isPosition
    ? [
        ['color', 'Line color'],
        ['targetColor', 'Target color'],
        ['stopColor', 'Stop color']
      ]
    : hasFill
      ? [
          ['color', 'Border / line color'],
          ['backgroundColor', 'Fill color']
        ]
      : [['color', 'Line color']];

  const activeHex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#2962ff');

  const setOpacity = (pct) => {
    const tr = Math.max(0, Math.min(100, 100 - pct));
    if (isPosition) onChange({ stopTransparency: tr, targetTransparency: tr });
    else onChange({ fillBackground: pct > 0, transparency: tr });
  };

  return (
    <div className={'drawing-style' + (compact ? ' compact' : '')} ref={root}>
      {!compact && (
        <div className="style-heading">
          <SlidersHorizontal size={14} /> Appearance
        </div>
      )}
      <div className="style-controls">
        {colorFields.map(([k, title], idx) => (
          <button
            type="button"
            key={k}
            className="swatch-trigger"
            title={title}
            aria-label={title}
            aria-expanded={open && field === k}
            disabled={drawing.locked}
            onClick={() => {
              setField(k);
              setOpen((v) => (field === k ? !v : true));
            }}
          >
            <i style={{ background: activeHex(s[k] || s.color) }} />
            {!compact && idx === 0 && 'Color'}
            <ChevronDown size={idx === 0 ? 13 : 11} />
          </button>
        ))}
        <select
          aria-label="Line width"
          value={[1, 2, 3, 4].includes(s.width) ? s.width : 2}
          disabled={drawing.locked}
          onChange={(e) => onChange({ width: Number(e.target.value) })}
        >
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {n}px
            </option>
          ))}
        </select>
        <select
          aria-label="Line pattern"
          value={s.lineStyle || 'solid'}
          disabled={drawing.locked}
          onChange={(e) => onChange({ lineStyle: e.target.value })}
        >
          <option value="solid">Solid</option>
          <option value="dashed">Dash</option>
          <option value="dotted">Dot</option>
        </select>
      </div>

      {open && (
        <div className="color-popover" role="dialog" aria-label="Drawing colors">
          <div className="palette-heading">
            {colorFields.find(([k]) => k === field)?.[1] || 'Color'}
            <button onClick={() => setOpen(false)} aria-label="Close palette">
              ×
            </button>
          </div>
          <div className="palette-grid">
            {palette.map((color) => (
              <button
                type="button"
                key={color}
                aria-label={'Select ' + color}
                aria-pressed={activeHex(s[field] || s.color).toLowerCase() === color.toLowerCase()}
                style={{ background: color }}
                onClick={() => {
                  onChange(field === 'backgroundColor' ? { backgroundColor: color, fillBackground: true } : { [field]: color });
                  setOpen(false);
                }}
              >
                {activeHex(s[field] || s.color).toLowerCase() === color.toLowerCase() && (
                  <Check size={13} color={['#ffffff', '#e2e8f0', '#eab308', '#f59e0b'].includes(color) ? '#0f172a' : 'white'} />
                )}
              </button>
            ))}
          </div>
          <label className="custom-color">
            Custom color{' '}
            <input
              type="color"
              aria-label="Custom color picker"
              value={activeHex(s[field] || s.color)}
              onChange={(e) => onChange(field === 'backgroundColor' ? { backgroundColor: e.target.value, fillBackground: true } : { [field]: e.target.value })}
            />
          </label>
          {compact && (hasFill || isPosition) && (
            <label className="opacity-control">
              <span>
                Fill opacity <b>{opacityPct}%</b>
              </span>
              <input
                type="range"
                min="0"
                max="80"
                step="5"
                disabled={drawing.locked}
                value={Math.min(80, opacityPct)}
                onChange={(e) => setOpacity(Number(e.target.value))}
              />
            </label>
          )}
        </div>
      )}

      {!compact && (hasFill || isPosition) && (
        <label className="opacity-control">
          <span>
            Fill opacity <b>{opacityPct}%</b>
          </span>
          <input
            type="range"
            min="0"
            max="80"
            step="5"
            disabled={drawing.locked}
            value={Math.min(80, opacityPct)}
            onChange={(e) => setOpacity(Number(e.target.value))}
          />
        </label>
      )}

      {!compact && EXTENDABLE_KINDS.has(drawing?.kind) && (
        <div className="style-toggles">
          <label className="check">
            <input type="checkbox" disabled={drawing.locked} checked={!!s.extendLeft} onChange={(e) => onChange({ extendLeft: e.target.checked })} /> Extend left
          </label>
          <label className="check">
            <input type="checkbox" disabled={drawing.locked} checked={!!s.extendRight} onChange={(e) => onChange({ extendRight: e.target.checked })} /> Extend right
          </label>
          <label className="check">
            <input type="checkbox" disabled={drawing.locked} checked={!!s.showStats} onChange={(e) => onChange({ showStats: e.target.checked })} /> Show stats
          </label>
        </div>
      )}

      {!compact && FIB_KINDS.has(drawing?.kind) && (
        <div className="style-toggles">
          <label className="check">
            <input type="checkbox" disabled={drawing.locked} checked={!!s.reverse} onChange={(e) => onChange({ reverse: e.target.checked })} /> Reverse levels
          </label>
          <label className="check">
            <input type="checkbox" disabled={drawing.locked} checked={!!s.fibLevelsAsPercents} onChange={(e) => onChange({ fibLevelsAsPercents: e.target.checked })} /> Levels as %
          </label>
        </div>
      )}
    </div>
  );
}
