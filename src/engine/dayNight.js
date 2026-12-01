export const PHASE_DURATION = 300;
const TRANSITION_DURATION = 6;

export function createDayNight(time = 0) {
  const clock = { forcedPhase: null, forcedAt: 0, prematchDawn: time < 0 };
  updateDayNight(clock, time);
  return clock;
}

export function updateDayNight(clock, time) {
  if (time < 0) {
    clock.phase = 'night';
    clock.timeUntilSwitch = -time;
    clock.cycleProgress = 1;
    clock.nightFactor = 1;
    return;
  }
  const elapsed = Math.max(0, time - clock.forcedAt);
  const index = Math.floor((elapsed + 1e-8) / PHASE_DURATION);
  const phaseTime = Math.max(0, elapsed - index * PHASE_DURATION);
  const night = (index + Number(clock.forcedPhase === 'night')) % 2 === 1;
  const transition = index > 0 || (clock.prematchDawn && !clock.forcedPhase);
  const blend = transition ? Math.min(1, phaseTime / TRANSITION_DURATION) : 1;
  const smooth = blend * blend * (3 - 2 * blend);
  clock.phase = night ? 'night' : 'day';
  clock.nightFactor = night ? smooth : 1 - smooth;
  clock.timeUntilSwitch = PHASE_DURATION - phaseTime;
  clock.cycleProgress = (Number(night) * PHASE_DURATION + phaseTime) / (2 * PHASE_DURATION);
}

export function toggleDayNight(clock, time) {
  if (time < 0) return clock.phase;
  clock.forcedPhase = clock.phase === 'day' ? 'night' : 'day';
  clock.forcedAt = time;
  updateDayNight(clock, time);
  return clock.phase;
}
