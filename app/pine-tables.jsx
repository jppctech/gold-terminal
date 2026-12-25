import { memo, useMemo } from 'react';

const sizes = { tiny: 9, small: 11, normal: 13, large: 16, huge: 21 };
const border = (width, color) => Number(width) > 0
  ? { borderStyle: 'solid', borderWidth: Math.min(10, Number(width)), borderColor: color || 'var(--tv-border)' }
  : {};
const dimension = (percent, pixels) => Number(percent) > 0 ? pixels * Math.min(100, Number(percent)) / 100 : undefined;

const PineTable = memo(function PineTable({ table, title, width, height }) {
  // Bound the number of DOM nodes even for large or mostly empty script tables.
  const cols = Math.min(table.columns, 32);
  const rows = Math.min(table.rows, Math.floor(512 / cols));
  const cellBorder = border(table.border_width, table.border_color);
  return <table aria-label={title} style={{ backgroundColor: table.bgcolor, ...border(table.frame_width, table.frame_color) }}>
    {(cols < table.columns || rows < table.rows) && <caption>Showing {rows} of {table.rows} rows, {cols} of {table.columns} columns</caption>}
    <tbody>
      {table.cells.slice(0, rows).map((row, i) => (
        <tr key={i}>{row.slice(0, cols).map((cell, j) => (
          <td key={j} style={{
            ...cellBorder,
            backgroundColor: cell?.bgcolor,
            color: cell?.text_color,
            fontSize: typeof cell?.text_size === 'number'
              ? Math.max(6, Math.min(cell.text_size, 72)) : sizes[cell?.text_size],
            textAlign: cell?.text_halign || 'center',
            verticalAlign: cell?.text_valign === 'center' ? 'middle' : cell?.text_valign || 'middle',
            width: dimension(cell?.width, width),
            height: dimension(cell?.height, height)
          }}>{String(cell?.text ?? '')}</td>
        ))}</tr>
      ))}
    </tbody>
  </table>;
});

export default function PineTables({ outputs, width, height, children }) {
  const groups = useMemo(() => {
    const byPosition = new Map();
    for (const output of outputs) {
      // A script may create a replacement table at the same position on each bar.
      const latest = new Map();
      for (const table of output.tables || []) {
        const position = /^(top|middle|bottom)_(left|center|right)$/.test(table.position) ? table.position : 'top_right';
        latest.set(position, table);
      }
      for (const [position, table] of latest) {
        if (!table.cells.some((row) => row.some(Boolean))) continue;
        if (!byPosition.has(position)) byPosition.set(position, []);
        byPosition.get(position).push({ table, title: output.title, id: output.scriptId });
      }
    }
    return byPosition;
  }, [outputs]);

  if (!groups.size || !width || !height) return children;
  return <>
    {!groups.has('top_right') && children}
    <div className="pine-tables" style={{ width, height }}>
      {[...groups].map(([position, entries]) => (
        <div key={position} className="pine-table-group" data-position={position}>
          {position === 'top_right' && children}
          {entries.map(({ table, title, id }) => <PineTable key={id} {...{ table, title, width, height }} />)}
        </div>
      ))}
    </div>
  </>;
}
