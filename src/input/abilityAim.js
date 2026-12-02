import { canDismemberTarget } from '../engine/heroes/pudgeCombat.js';
import { distanceBetween } from '../engine/movement.js';

export function nearestVisibleEnemyHero(state) {
  const { hero } = state;
  return state.units.find((unit) => unit.type === 'hero' && canDismemberTarget(state, hero, unit)) ?? null;
}

export function biteTarget(state, camera, screen, heroesOnly = false) {
  const qualifies = (unit) => (!heroesOnly || unit.type === 'hero') && canDismemberTarget(state, state.hero, unit);
  const point = camera.screenToWorld(screen.x, screen.y);
  return camera.pick?.(screen.x, screen.y, qualifies)
    ?? state.units.find((unit) => qualifies(unit) && distanceBetween(unit, point) <= unit.radius + 22);
}
