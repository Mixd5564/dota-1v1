export function resolveFrameLimit(preference, platform, legacyMobile = false) {
  if (preference === '60') return 60;
  if (preference === 'unlimited') return 0;
  return platform === 'android' || legacyMobile ? 60 : 0;
}

export function createFramePacer() {
  let deadline, previousLimit;
  return {
    shouldDraw(now, limit) {
      if (limit !== previousLimit) {
        previousLimit = limit;
        deadline = undefined;
      }
      if (!limit) return true;
      const interval = 1000 / limit;
      // Allow small rAF timestamp jitter while retaining phase on 90/120 Hz displays.
      if (deadline !== undefined && now + .15 < deadline) return false;
      deadline ??= now;
      deadline += Math.max(1, Math.floor((now + .15 - deadline) / interval) + 1) * interval;
      return true;
    },
    remaining(now) { return deadline === undefined ? null : Math.max(1, Math.ceil(deadline - now)); },
    reset() { deadline = undefined; },
  };
}
