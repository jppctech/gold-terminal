import { FRAMES } from './market.mjs';
import { KINDS, parseWorkspace } from './workspace.mjs';
import { flowSettings } from './order-flow.mjs';

export const layouts = { single: 'Single chart', columns: 'Side by side', rows: 'Stacked', grid: 'Four-chart grid' };
export const panelCount = { single: 1, columns: 2, rows: 2, grid: 4 };
export const timeZones = ['UTC', 'Asia/Kolkata', 'America/New_York', 'Europe/London', 'Asia/Tokyo'];
const validId = (id) => typeof id === 'string' && /^[a-f\d]{24}$/.test(id);
const label = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export function cleanInstrument(item) {
  if (!item || !validId(item.id) || !label(item.symbol, 100)) return null;
  return { id: item.id, symbol: label(item.symbol, 100), description: label(item.description, 200),
    ...(Number.isFinite(item.tickSize) && item.tickSize > 0 ? { tickSize: item.tickSize } : {}),
    group: label(item.group, 25), currency: label(item.currency, 12), digits: Math.max(0, Math.min(9, Number(item.digits) || 0)) };
}

export function readMarketWorkspace(raw) {
  const saved = raw && typeof raw === 'object' ? raw : {};
  const layout = Object.hasOwn(layouts, saved.layout) ? saved.layout : 'single';
  const slots = Array.from({ length: 4 }, (_, index) => saved.panes?.[index]?.slot);
  const validSlots = new Set(slots).size === 4 && slots.every((slot) => Number.isInteger(slot) && slot >= 0 && slot < 4);
  const panes = Array.from({ length: 4 }, (_, i) => {
    const pane = saved.panes?.[i];
    return { slot: validSlots ? pane.slot : i, instrument: cleanInstrument(pane?.instrument), frame: FRAMES.includes(pane?.frame) ? pane.frame : null,
      kind: KINDS.includes(pane?.kind) ? pane.kind : null, flow: flowSettings(pane?.flow),
      indicators: parseWorkspace({ indicators: pane?.indicators }).data.indicators ?? null };
  });
  const lists = Array.isArray(saved.lists) ? saved.lists.slice(0, 30).flatMap((list) => {
    if (!list || !label(list.id, 80) || !label(list.name, 60)) return [];
    const groups = Array.isArray(list.groups) ? list.groups.slice(0, 25).flatMap((group) => {
      if (!group || !label(group.id, 80) || !label(group.name, 60)) return [];
      const items = Array.isArray(group.items) ? group.items.slice(0, 250).map(cleanInstrument).filter(Boolean) : [];
      return [{ id: group.id, name: label(group.name, 60), items }];
    }) : [];
    return [{ id: list.id, name: label(list.name, 60), groups }];
  }) : [];
  if (!lists.length) lists.push({ id: 'favorites', name: 'Favorites', groups: [{ id: 'favorites-main', name: 'Symbols', items: [] }] });
  return { layout, active: Math.max(0, Math.min(panelCount[layout] - 1, Number.isInteger(saved.active) ? saved.active : 0)), panes, lists,
    activeList: lists.some((list) => list.id === saved.activeList) ? saved.activeList : lists[0].id,
    sync: { symbol: Boolean(saved.sync?.symbol), frame: Boolean(saved.sync?.frame), crosshair: Boolean(saved.sync?.crosshair) },
    sort: ['manual', 'symbol', 'price', 'change'].includes(saved.sort) ? saved.sort : 'manual' };
}

export function updatePane(workspace, field, value) {
  return { ...workspace, panes: workspace.panes.map((pane, index) => {
    if (index === workspace.active || (index < panelCount[workspace.layout] && workspace.sync[field === 'instrument' ? 'symbol' : field])) {
      return { ...pane, [field]: value };
    }
    return pane;
  }) };
}

export function changeLayout(workspace, layout) {
  if (!Object.hasOwn(layouts, layout)) return workspace;
  const count = panelCount[layout];
  if (count === panelCount[workspace.layout]) return { ...workspace, layout };
  const leader = workspace.panes[workspace.active];
  // Slots identify charts across layouts. Move the focused chart into view
  // without replacing the displaced chart or losing its settings on expansion.
  const ordered = [...workspace.panes].sort((a, b) => a.slot - b.slot);
  const from = ordered.indexOf(leader);
  const active = Math.min(from, count - 1);
  if (active !== from) [ordered[active], ordered[from]] = [ordered[from], ordered[active]];
  const panes = ordered.map((pane, i) => i < count ? {
    ...pane,
    instrument: workspace.sync.symbol ? leader.instrument : pane.instrument,
    frame: workspace.sync.frame ? leader.frame : pane.frame
  } : pane);
  return { ...workspace, layout, active, panes };
}

export function dailyChange(quote) {
  return quote && Number.isFinite(quote.price) && quote.previousClose > 0 ? (quote.price / quote.previousClose - 1) * 100 : null;
}
