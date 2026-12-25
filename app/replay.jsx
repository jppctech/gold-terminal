'use client';

import { Play, Pause, SkipBack, SkipForward, X, History } from 'lucide-react';
import { goldHistoryClock } from '../lib/gold-history-clock.mjs';

export default function Replay({ bars, index, playing, setPlaying, speed, setSpeed, setIndex, onClose, zone = 'UTC', clockId }) {
  const atEnd = index >= bars.length - 1;
  const time = bars[index] && goldHistoryClock(clockId).toUtc(bars[index].time);
  const label = time ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(time * 1000)) : '—';
  return (
    <div className="replaybar">
      <span className="replay-label"><History size={16} /> BAR REPLAY</span>
      <button title="Previous candle" disabled={index <= 0} onClick={() => setIndex(index - 1)}><SkipBack size={16} /></button>
      <button title={playing ? 'Pause' : 'Play'} disabled={atEnd && !playing} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={17} /> : <Play size={17} />}</button>
      <button title="Next candle" disabled={atEnd} onClick={() => setIndex(index + 1)}><SkipForward size={16} /></button>
      <select aria-label="Replay speed" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
        {[0.5, 1, 2, 4, 8].map((value) => <option key={value} value={value}>{value}×</option>)}
      </select>
      <input type="range" aria-label="Replay candle" min={0} max={Math.max(0, bars.length - 1)} value={index} onChange={(event) => { setPlaying(false); setIndex(Number(event.target.value)); }} />
      <span className="replay-time">{label} · {bars.length ? index + 1 : 0}/{bars.length}</span>
      <button title="Exit replay" onClick={onClose}><X size={17} /></button>
    </div>
  );
}
