import { canDismemberTarget } from '../engine/heroes/pudgeCombat.js';
import { distanceBetween } from '../engine/movement.js';
import { getTpTargets } from '../engine/tp.js';

export function canSelfCastItem(mode) {
  return mode === 'cycloneTarget' || mode === 'blinkPlacement' || mode === 'treePlacement' || mode === 'tp';
}

export function selfCastItem(engine, mode, slot) {
  const { state, state: { hero } } = engine;
  if (mode === 'cycloneTarget') return engine.issueCycloneCommand(slot, null, hero.id);
  if (mode === 'treePlacement') return engine.issueQuickPlantCommand(slot, hero.id);
  if (mode === 'tp') return engine.issueTpToFountain(hero.id);
  const [fountain] = getTpTargets(state, hero);
  return engine.issueBlinkCommand(slot, fountain.x, fountain.y, hero.id);
}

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
