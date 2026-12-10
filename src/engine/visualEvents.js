// Transient visual cues live on the simulation clock and travel with item effects.
export const VISUAL_DURATION = Object.freeze({
  level_up: 1.35,
  soul_gain: .72,
  tp_arrive: .65,
  structure_destroyed: 1.1,
  courier_delivery: .65,
  projectile_impact: .38,
  requiem_collapse: .75,
  requiem_heal: .52,
  hook_hit: .32,
  hook_rune: .40,
  warStomp: .5,
  intimidate: .5,
  purge: .5,
  dismember_hit: .44,
});

export function queueVisual(state, id, point, details) {
  state.itemEffects.push({
    id, x: point.x, y: point.y, team: point.team,
    expiresAt: state.matchTime + VISUAL_DURATION[id], ...details,
  });
}
