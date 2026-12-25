/**
 * Pure Champion setup alert detector (zero DOM / React dependencies for Node unit testing).
 * Compares previous study snapshot vs current snapshot:
 * - Suppresses stale historical setups on initial load unless the setup is brand-new (pendingFill or <= 120s old).
 * - Immediately emits 'long' or 'short' when a new active setup triggers.
 * - Immediately emits 'be' when an active trade transitions beLocked: false -> true.
 */
export function detectChampionAlertEvent(mode, data, prevSnapshot, { beLockEnabled = true, digits = 2 } = {}) {
  if (!data || data.status === 'history') {
    return { nextSnapshot: prevSnapshot, event: null };
  }
  const active = data.active || null;
  const nextSnapshot = {
    initialized: true,
    activeId: active ? active.id : null,
    beLocked: active ? Boolean(active.beLocked) : false
  };
  if (!active) {
    return { nextSnapshot, event: null };
  }

  const strategyShort = mode === 'shift-scalp'
    ? 'Dynamic Shift-Scalper (#6)'
    : mode === 'apex6r'
      ? 'Apex 6R · R-Ladder (#5)'
      : mode === 'sprint30'
        ? 'Sprint-30 Prop Turbo'
        : mode === 'fusion'
          ? 'Champion Fusion #3 · 3T $4BE'
          : mode === 'm5' ? 'Quad Fusion · M5' : 'Champion #1 · Multi-TF';
  const isFirstRead = !prevSnapshot || !prevSnapshot.initialized;
  const through = data.through || active.confirmedAt || 0;
  const ageSec = through - (active.confirmedAt ?? active.entryTime ?? 0);
  const isFreshOnLoad = Boolean(active.pendingFill) || (Number.isFinite(ageSec) && ageSec >= -60 && ageSec <= 120);

  if (active.id !== prevSnapshot?.activeId) {
    if (!isFirstRead || isFreshOnLoad) {
      return {
        nextSnapshot,
        event: {
          uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          dedupeKey: `${mode}:${active.id}:entry`,
          mode,
          kind: active.side > 0 ? 'long' : 'short',
          strategyShort,
          engine: active.engine,
          engineLabel: active.engineLabel || active.engine,
          side: active.side,
          entry: active.entry,
          entryZoneLow: active.entryZoneLow,
          entryZoneHigh: active.entryZoneHigh,
          entryBandHalf: active.entryBandHalf,
          stop: active.stop,
          initialStop: active.initialStop,
          target: active.target,
          beTriggerPrice: active.beTriggerPrice,
          beTriggerUsd: active.beTriggerUsd ?? null,
          beLockStop: active.beLockStop,
          riskUsd: active.riskUsd,
          rewardUsd: active.rewardUsd,
          rr: active.rr,
          pendingFill: Boolean(active.pendingFill),
          entryTime: active.entryTime,
          confirmedAt: active.confirmedAt,
          clock: data.clock || null,
          digits,
          at: Date.now()
        }
      };
    }
    return { nextSnapshot, event: null };
  }

  if (beLockEnabled && active.beLocked && !prevSnapshot.beLocked) {
    return {
      nextSnapshot,
      event: {
        uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        dedupeKey: `${mode}:${active.id}:be`,
        mode,
        kind: 'be',
        strategyShort,
        engine: active.engine,
        engineLabel: active.engineLabel || active.engine,
        side: active.side,
        entry: active.entry,
        entryZoneLow: active.entryZoneLow,
        entryZoneHigh: active.entryZoneHigh,
        entryBandHalf: active.entryBandHalf,
        stop: active.stop,
        initialStop: active.initialStop,
        target: active.target,
        beTriggerPrice: active.beTriggerPrice,
        beLockStop: active.beLockStop,
        riskUsd: active.riskUsd,
        rewardUsd: active.rewardUsd,
        rr: active.rr,
        pendingFill: false,
        entryTime: active.entryTime,
        confirmedAt: active.confirmedAt,
        clock: data.clock || null,
        digits,
        at: Date.now()
      }
    };
  }

  return { nextSnapshot, event: null };
}
