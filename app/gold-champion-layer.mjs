import { firstAtOrAfter } from '../lib/chart-viewport.mjs';
import { goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { nextBucket } from '../lib/market.mjs';

function containingBarTime(bars, storedTime, frame) {
  const index = firstAtOrAfter(bars, Math.floor(storedTime) + 1) - 1;
  const bar = bars[index];
  return bar && storedTime < nextBucket(bar.time, frame) ? bar.time : null;
}

function fmtPrice(v, digits = 2) {
  return Number.isFinite(v) ? v.toFixed(digits) : '—';
}

function fmtUsd(v) {
  if (!Number.isFinite(v)) return '';
  return (v >= 0 ? '+$' : '-$') + Math.abs(v).toFixed(0);
}

export function goldChampionLayer(chart, series, data, frame, isDark, getBars, digits = 2) {
  const timeScale = chart.timeScale();
  const { toStored } = goldHistoryClock(data.clock);
  const isShiftScalp = data.mode === 'shift-scalp';
  const isApex = data.mode === 'apex6r';
  const isSprint30 = data.mode === 'sprint30';
  const isFusion = data.mode === 'fusion';
  const isMulti = data.mode === 'multi' || (!isFusion && !isSprint30 && !isApex && !isShiftScalp && data.mode !== 'm5');
  const stratPrefix = isShiftScalp ? 'DSS' : isApex ? 'A6R' : isSprint30 ? 'S30' : isFusion ? 'F3' : isMulti ? 'MTF' : 'M5Q';

  const palette = isDark
    ? {
        win: '#22c55e',
        winSpine: 'rgba(34, 197, 94, 0.58)',
        winBg: 'rgba(34, 197, 94, 0.16)',
        winBgPast: 'rgba(34, 197, 94, 0.085)',
        loss: '#f43f5e',
        lossSpine: 'rgba(244, 63, 94, 0.58)',
        lossBg: 'rgba(244, 63, 94, 0.16)',
        lossBgPast: 'rgba(244, 63, 94, 0.085)',
        entry: isShiftScalp ? '#22d3ee' : isApex ? '#fb923c' : isSprint30 ? '#10b981' : isFusion ? '#a78bfa' : isMulti ? '#f0c85c' : '#38bdf8',
        entryBand: isShiftScalp ? 'rgba(34, 211, 238, 0.22)' : isApex ? 'rgba(251, 146, 60, 0.22)' : isSprint30 ? 'rgba(16, 185, 129, 0.22)' : isFusion ? 'rgba(167, 139, 250, 0.22)' : isMulti ? 'rgba(240, 200, 92, 0.22)' : 'rgba(56, 189, 248, 0.22)',
        be: '#f59e0b',
        vwap: 'rgba(240, 200, 92, 0.55)',
        pdh: 'rgba(34, 197, 94, 0.45)',
        pdl: 'rgba(244, 63, 94, 0.45)',
        lon: 'rgba(167, 139, 250, 0.45)',
        pillBg: 'rgba(17, 22, 34, 0.94)',
        pillBorder: 'rgba(255, 255, 255, 0.12)',
        ink: '#f1f5f9',
        muted: '#94a3b8'
      }
    : {
        win: '#059669',
        winSpine: 'rgba(5, 150, 105, 0.55)',
        winBg: 'rgba(5, 150, 105, 0.14)',
        winBgPast: 'rgba(5, 150, 105, 0.08)',
        loss: '#dc2626',
        lossSpine: 'rgba(220, 38, 38, 0.55)',
        lossBg: 'rgba(220, 38, 38, 0.14)',
        lossBgPast: 'rgba(220, 38, 38, 0.08)',
        entry: isShiftScalp ? '#0891b2' : isApex ? '#ea580c' : isSprint30 ? '#059669' : isFusion ? '#7c3aed' : isMulti ? '#b45309' : '#0284c7',
        entryBand: isShiftScalp ? 'rgba(8, 145, 178, 0.16)' : isApex ? 'rgba(234, 88, 12, 0.16)' : isSprint30 ? 'rgba(5, 150, 105, 0.16)' : isFusion ? 'rgba(124, 58, 237, 0.16)' : isMulti ? 'rgba(180, 83, 9, 0.16)' : 'rgba(2, 132, 199, 0.16)',
        be: '#d97706',
        vwap: 'rgba(180, 83, 9, 0.48)',
        pdh: 'rgba(5, 150, 105, 0.42)',
        pdl: 'rgba(220, 38, 38, 0.42)',
        lon: 'rgba(109, 40, 217, 0.42)',
        pillBg: 'rgba(255, 255, 255, 0.96)',
        pillBorder: 'rgba(15, 23, 42, 0.14)',
        ink: '#0f172a',
        muted: '#475569'
      };

  const renderer = {
    draw(target) {
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
        const bars = getBars();
        if (!bars.length || !data) return;

        const firstStored = bars[0].time;
        const lastStored = nextBucket(bars.at(-1).time, frame);
        const spacing = timeScale.options().barSpacing || 6;

        const yOf = (price) => {
          if (!Number.isFinite(price)) return null;
          const y = series.priceToCoordinate(price);
          return Number.isFinite(y) ? y : null;
        };

        const xOfUtc = (utc, clampEdge = false) => {
          const st = toStored(utc);
          if (st < firstStored) {
            if (!clampEdge) return null;
            const fx = timeScale.timeToCoordinate(firstStored);
            return fx === null ? 0 : fx - spacing / 2;
          }
          if (st >= lastStored) {
            const lx = timeScale.timeToCoordinate(bars.at(-1).time);
            return lx === null ? width : lx + spacing / 2;
          }
          const barTime = containingBarTime(bars, st, frame);
          if (barTime === null) {
            const idx = firstAtOrAfter(bars, st);
            const fallback = bars[Math.min(bars.length - 1, Math.max(0, idx))];
            return fallback ? timeScale.timeToCoordinate(fallback.time) : null;
          }
          return timeScale.timeToCoordinate(barTime);
        };

        const placedLabels = [];
        function queuePill(text, anchorX, y, accentColor, opts = {}) {
          if (y === null || y < 11 || y > height - 11) return;
          ctx.font = opts.bold ? '700 11px "Segoe UI", system-ui, sans-serif' : '600 10.5px "Segoe UI", system-ui, sans-serif';
          const padX = 7;
          const boxW = Math.ceil(ctx.measureText(text).width + padX * 2 + 4);
          const boxH = opts.bold ? 20 : 18;
          let left;
          if (opts.preferRightEdge) {
            // Sit cleanly right outside the bounded active box edge; tuck inside if near the right price axis
            left = anchorX + 6 + boxW <= width - 6 ? anchorX + 6 : anchorX - boxW - 6;
          } else {
            left = opts.alignRight ? anchorX - boxW : anchorX;
          }
          left = Math.max(4, Math.min(width - boxW - 4, left));

          // Smart vertical collision avoidance so Entry / SL / TP labels never stack on top of each other
          let drawY = y;
          if (opts.avoidOverlap !== false) {
            const collides = (cy) =>
              placedLabels.some((p) => Math.abs(p.cy - cy) < boxH + 2 && left < p.right && left + boxW > p.left);
            if (collides(drawY)) {
              const offsets = [-boxH - 2, boxH + 2, -(boxH + 2) * 2, (boxH + 2) * 2];
              let found = false;
              for (const dy of offsets) {
                if (y + dy >= 12 && y + dy <= height - 12 && !collides(y + dy)) {
                  drawY = y + dy;
                  found = true;
                  break;
                }
              }
              if (!found && !opts.priority) return;
            }
          }

          placedLabels.push({
            left,
            right: left + boxW,
            cy: drawY,
            boxW,
            boxH,
            text,
            accentColor,
            bold: !!opts.bold,
            solid: !!opts.solid
          });
        }

        function drawHLine(x1, x2, y, color, lineWidth = 1.25, dash = []) {
          if (y === null || y < -2 || y > height + 2 || x2 <= x1) return;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = lineWidth;
          ctx.setLineDash(dash);
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
          ctx.restore();
        }

        function drawArrow(x, y, side, color) {
          if (x === null || y === null || x < 0 || x > width || y < 8 || y > height - 8) return;
          ctx.save();
          ctx.fillStyle = color;
          ctx.strokeStyle = palette.pillBg;
          ctx.lineWidth = 1.4;
          const r = 6;
          const cy = side > 0 ? y + 11 : y - 11;
          ctx.beginPath();
          if (side > 0) {
            ctx.moveTo(x, cy - r);
            ctx.lineTo(x - r, cy + r - 1);
            ctx.lineTo(x + r, cy + r - 1);
          } else {
            ctx.moveTo(x, cy + r);
            ctx.lineTo(x - r, cy - r + 1);
            ctx.lineTo(x + r, cy - r + 1);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();

        // 1. Subtle Today Structural Context Lines (VWAP, PDH, PDL, London H/L)
        const lvl = data.levels;
        if (lvl && lvl.dayStart) {
          const dayX = Math.max(0, xOfUtc(lvl.dayStart, true) ?? 0);
          if (dayX < width - 30) {
            const guides = [
              [lvl.vwap, palette.vwap, 'VWAP', [3, 4]],
              [lvl.pdh, palette.pdh, 'PDH', [5, 5]],
              [lvl.pdl, palette.pdl, 'PDL', [5, 5]],
              [lvl.lonHigh, palette.lon, 'LON H', [2, 4]],
              [lvl.lonLow, palette.lon, 'LON L', [2, 4]]
            ];
            for (const [price, color, tag, dash] of guides) {
              if (!Number.isFinite(price)) continue;
              const y = yOf(price);
              if (y === null || y < 14 || y > height - 14) continue;
              drawHLine(dayX, width, y, color, 1, dash);
              // Keep micro structural tags subtly tucked on the left edge of today's session
              if ((isMulti || isFusion) && dayX + 55 < width) {
                ctx.font = '600 9.5px "Segoe UI", system-ui, sans-serif';
                ctx.fillStyle = color;
                ctx.textBaseline = 'bottom';
                ctx.fillText(`${tag} ${fmtPrice(price, digits)}`, Math.max(6, dayX + 5), y - 2);
              }
            }
          }
        }

        // 2. Render Closed Trades & Active Live Trade as Crisp TradingView Long/Short Boxes
        const allItems = [
          ...(data.trades || []).map((t) => ({ ...t, isOpen: false })),
          ...(data.active ? [{ ...data.active, isOpen: true }] : [])
        ];

        for (const t of allItems) {
          const endUtc = t.isOpen ? (data.through || t.entryTime + 60) : t.exitTime;
          if (!t.isOpen && toStored(endUtc) < firstStored) continue;
          if (toStored(t.entryTime) > lastStored) continue;

          const rawStart = xOfUtc(t.entryTime, true);
          if (rawStart === null || rawStart > width) continue;

          let rawEnd;
          if (t.isOpen) {
            // Bounded TradingView-style active box: starts at entry, stays a sleek cushion past the
            // latest live bar, and extends forward bar-by-bar as price progresses until SL/TP/BE/EOD hits.
            const latestBarX = timeScale.timeToCoordinate(bars.at(-1).time);
            const throughX = xOfUtc(endUtc, true);
            const currentBarX = Number.isFinite(latestBarX) && Number.isFinite(throughX)
              ? Math.max(latestBarX, throughX)
              : (Number.isFinite(latestBarX) ? latestBarX : throughX);
            const forwardCushion = Math.max(42, Math.min(115, spacing * 7));
            const initialMinSpan = Math.max(96, Math.min(180, spacing * 12));
            const anchorX = Number.isFinite(currentBarX) ? currentBarX : rawStart;
            rawEnd = Math.max(rawStart + initialMinSpan, anchorX + forwardCushion);
          } else {
            rawEnd = xOfUtc(endUtc, true);
          }
          if (rawEnd === null || !Number.isFinite(rawEnd)) rawEnd = rawStart + Math.max(28, spacing * 4);
          if (rawEnd < 0) continue;

          const left = Math.max(0, rawStart);
          const minSpan = t.isOpen ? Math.max(64, Math.min(140, spacing * 8)) : Math.max(22, spacing * 2);
          const right = Math.min(width - 2, Math.max(left + minSpan, rawEnd));
          if (right <= left) continue;

          const yEntry = yOf(t.entry);
          const yBandHi = yOf(t.entryZoneHigh);
          const yBandLo = yOf(t.entryZoneLow);
          const yInitStop = yOf(t.initialStop);
          const yStop = yOf(t.stop);
          const yTarget = yOf(t.target);
          if (yEntry === null || yStop === null || yTarget === null) continue;

          // Shaded Reward (Entry -> TP) & Risk (Entry -> SL) Position Boxes
          ctx.fillStyle = t.isOpen ? palette.winBg : palette.winBgPast;
          ctx.fillRect(left, Math.min(yEntry, yTarget), right - left, Math.max(2, Math.abs(yTarget - yEntry)));

          const riskRefY = t.beLocked && yInitStop !== null ? yInitStop : yStop;
          ctx.fillStyle = t.isOpen ? palette.lossBg : palette.lossBgPast;
          ctx.fillRect(left, Math.min(yEntry, riskRefY), right - left, Math.max(2, Math.abs(riskRefY - yEntry)));

          // Two-tone vertical left bracket: soft green on reward half (Entry -> TP), soft red on risk half (Entry -> SL)
          const clampY = (val) => Math.max(-2, Math.min(height + 2, val));
          const spineWidth = t.isOpen ? 1.8 : 1.05;
          ctx.lineWidth = spineWidth;
          ctx.strokeStyle = t.isOpen ? palette.win : palette.winSpine;
          ctx.beginPath();
          ctx.moveTo(left, clampY(yEntry));
          ctx.lineTo(left, clampY(yTarget));
          ctx.stroke();

          ctx.strokeStyle = t.isOpen ? palette.loss : palette.lossSpine;
          ctx.beginPath();
          ctx.moveTo(left, clampY(yEntry));
          ctx.lineTo(left, clampY(riskRefY));
          ctx.stroke();

          // Accurate Entry Tolerance Zone Band ("can be up and down a bit")
          if (yBandHi !== null && yBandLo !== null) {
            ctx.fillStyle = palette.entryBand;
            const bandTop = Math.min(yBandHi, yBandLo);
            const bandH = Math.max(4, Math.abs(yBandLo - yBandHi));
            const bandRight = t.isOpen
              ? Math.min(right, left + Math.min(96, Math.max(36, (right - left) * 0.45)))
              : Math.min(right, left + 46);
            ctx.fillRect(left, bandTop, Math.max(10, bandRight - left), bandH);
          }

          // Primary horizontal level lines: Entry (bold solid), TP (green dashed), SL / BE Lock (red/gold dashed)
          drawHLine(left, right, yEntry, palette.entry, t.isOpen ? 2 : 1.4, []);
          drawHLine(left, right, yTarget, palette.win, t.isOpen ? 1.6 : 1.15, [5, 4]);
          if (t.beLocked) {
            if (yInitStop !== null) drawHLine(left, right, yInitStop, palette.loss, 0.9, [2, 5]);
            drawHLine(left, right, yStop, palette.be, t.isOpen ? 1.8 : 1.25, [4, 3]);
          } else {
            drawHLine(left, right, yStop, palette.loss, t.isOpen ? 1.6 : 1.15, [5, 4]);
            if (t.isOpen && Number.isFinite(t.beTriggerPrice)) {
              const yBeTrig = yOf(t.beTriggerPrice);
              if (yBeTrig !== null) drawHLine(left, right, yBeTrig, palette.be, 0.95, [2, 6]);
            }
          }

          // Entry Anchor Dot & Directional Arrow right on the candle
          if (rawStart >= 0 && rawStart <= width) {
            drawArrow(rawStart, yEntry, t.side, t.side > 0 ? palette.win : palette.loss);
            ctx.fillStyle = palette.entry;
            ctx.beginPath();
            ctx.arc(rawStart, yEntry, t.isOpen ? 4 : 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = palette.pillBg;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }

          // Exit Anchor Dot for Closed Trades
          if (!t.isOpen && Number.isFinite(t.exitPrice)) {
            const yEx = yOf(t.exitPrice);
            const xEx = xOfUtc(endUtc, true);
            if (yEx !== null && xEx !== null && xEx >= 0 && xEx <= width) {
              const exColor = t.pnlUsd > 0 ? palette.win : t.exitReason === 'BE' ? palette.be : palette.loss;
              ctx.fillStyle = exColor;
              ctx.beginPath();
              ctx.arc(xEx, yEx, 3.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = palette.pillBg;
              ctx.lineWidth = 1.2;
              ctx.stroke();
            }
          }

          // Crisp Text Pills
          const dirTxt = t.side > 0 ? '▲ LONG' : '▼ SHORT';
          const boxWidth = right - left;

          if (t.isOpen) {
            const statusTag = t.pendingFill ? 'NEXT BAR' : `${t.unrealizedR >= 0 ? '+' : ''}${t.unrealizedR.toFixed(2)}R`;
            const bandTxt = Number.isFinite(t.entryBandHalf) ? ` ±${t.entryBandHalf.toFixed(2)}` : '';
            queuePill(
              `${dirTxt} [${stratPrefix}·${t.engine}] ${fmtPrice(t.entry, digits)}${bandTxt} · ${statusTag}`,
              right,
              yEntry,
              palette.entry,
              { preferRightEdge: true, bold: true, priority: true }
            );
            queuePill(
              `TP ${fmtPrice(t.target, digits)} (+${t.rr}R · +$${Math.round(t.rewardUsd)})`,
              right,
              yTarget,
              palette.win,
              { preferRightEdge: true, bold: true, priority: true }
            );
            if (t.beLocked) {
              const lockTag = t.beTriggerUsd ? `+$${(t.beLockUsd ?? 0.20).toFixed(2)} SAFE` : '+0.05R SAFE';
              queuePill(
                `BE LOCK ${fmtPrice(t.stop, digits)} (${lockTag})`,
                right,
                yStop,
                palette.be,
                { preferRightEdge: true, bold: true, priority: true }
              );
            } else {
              queuePill(
                `SL ${fmtPrice(t.stop, digits)} (-$${Math.round(t.riskUsd)})`,
                right,
                yStop,
                palette.loss,
                { preferRightEdge: true, bold: true, priority: true }
              );
              const yBeTrig = yOf(t.beTriggerPrice);
              if (yBeTrig !== null) {
                const trigTag = t.beTriggerUsd ? `+$${t.beTriggerUsd.toFixed(0)}` : '+1.3R';
                queuePill(`BE Trigger ${fmtPrice(t.beTriggerPrice, digits)} (${trigTag})`, right, yBeTrig, palette.be, { preferRightEdge: true });
              }
            }
          } else {
            // Historical closed trade pills (explicit Entry, SL, TP & result with zero clutter)
            const outColor = t.pnlUsd > 0 ? palette.win : t.exitReason === 'BE' ? palette.be : palette.loss;
            const exitPriceVal = t.exitReason === 'TP' ? t.target : t.exitReason === 'SL' || t.exitReason === 'BE' ? t.stop : t.exitPrice;
            const resText = `${t.exitReason} ${fmtPrice(exitPriceVal, digits)} (${t.rMultiple >= 0 ? '+' : ''}${t.rMultiple.toFixed(1)}R · ${fmtUsd(t.pnlUsd)})`;
            const bandSuffix = boxWidth >= 120 && Number.isFinite(t.entryBandHalf) ? ` ±${t.entryBandHalf.toFixed(2)}` : '';
            const entryText = boxWidth >= 84
              ? `${dirTxt} ${t.engine} ${fmtPrice(t.entry, digits)}${bandSuffix}`
              : `${t.side > 0 ? '▲L' : '▼S'} ${fmtPrice(t.entry, digits)}`;

            queuePill(entryText, left + 5, yEntry, palette.entry, { bold: false });
            const exitY = t.exitReason === 'TP' ? yTarget : t.exitReason === 'SL' || t.exitReason === 'BE' ? yStop : yOf(t.exitPrice) ?? yEntry;
            queuePill(resText, Math.min(width - 6, right), exitY, outColor, { alignRight: true, bold: true });
            if (boxWidth >= 48) {
              if (t.exitReason !== 'TP') queuePill(`TP ${fmtPrice(t.target, digits)}`, right - 2, yTarget, palette.win, { alignRight: true });
              if (t.exitReason !== 'SL' && t.exitReason !== 'BE') queuePill(`SL ${fmtPrice(t.stop, digits)}`, right - 2, yStop, palette.loss, { alignRight: true });
            }
          }
        }

        // 3. Draw All Queued Pills on Top so Prices Stay 100% Sharp Over Candles & Shading
        ctx.textBaseline = 'middle';
        for (const p of placedLabels) {
          const top = Math.round(p.cy - p.boxH / 2);
          ctx.fillStyle = palette.pillBg;
          ctx.strokeStyle = palette.pillBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(p.left, top, p.boxW, p.boxH, 4);
          else ctx.rect(p.left, top, p.boxW, p.boxH);
          ctx.fill();
          ctx.stroke();

          // Left colored accent stripe
          ctx.fillStyle = p.accentColor;
          ctx.fillRect(p.left, top + 1, 3, p.boxH - 2);

          ctx.font = p.bold ? '700 11px "Segoe UI", system-ui, sans-serif' : '600 10.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = p.bold ? p.accentColor : palette.ink;
          ctx.fillText(p.text, p.left + 8, p.cy + 0.5);
        }

        ctx.restore();
      });
    }
  };

  const views = [{ zOrder: () => 'normal', renderer: () => renderer }];
  return { paneViews: () => views };
}
