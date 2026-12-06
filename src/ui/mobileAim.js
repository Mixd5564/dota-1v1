import { ITEM_CAST_RANGE, WORLD, isItemEnabled } from '../engine/config.js';
import { canDismemberTarget, getPudgeAbilityStats } from '../engine/heroes/pudgeCombat.js';
import { isEntityVisible, isPointVisible } from '../engine/vision.js';
import { nearbyTrees } from '../engine/treeSpatial.js';
import { TANGO_RANGE } from '../engine/trees.js';
import { getAbilityStats } from '../engine/abilities.js';
import { canCastTp } from '../engine/tp.js';
import { nearestVisibleEnemyHero } from '../input/abilityAim.js';

export const AIM_RADIUS = 36;
export const AIM_DEADZONE = 7;
export const ITEM_MODES = {
  blink_dagger: 'blinkPlacement', blood_grenade: 'grenadePlacement', cyclone: 'cycloneTarget',
  observer_ward: 'wardPlacement', ward_sentry: 'wardPlacement',
  iron_branch: 'treePlacement', quelling_blade: 'treeTarget', tango: 'treeTarget',
};
const PLACE_COMMAND = {
  blinkPlacement: 'issueBlinkCommand', grenadePlacement: 'issueGrenadeCommand',
  wardPlacement: 'issueWardCommand', treePlacement: 'issuePlantCommand',
};
const QUICK_PRIORITY = [
  'blink_dagger', 'cyclone', 'black_king_bar', 'blade_mail', 'magic_wand', 'magic_stick',
  'bottle', 'phase_boots', 'faerie_fire', 'observer_ward', 'salve', 'tango', 'clarity',
  'enchanted_mango', 'arcane_boots', 'power_treads', 'blood_grenade', 'ward_sentry', 'quelling_blade', 'iron_branch',
];

export function quickItemSlots(inventory) {
  return inventory.flatMap((item, slot) => {
    const priority = QUICK_PRIORITY.indexOf(item?.id);
    return priority < 0 ? [] : [{ slot, priority }];
  }).sort((a, b) => a.priority - b.priority).slice(0, 3).map(({ slot }) => slot);
}

export function aimVector(aim, x, y) {
  const dx = x - aim.startX, dy = y - aim.startY;
  const length = Math.hypot(dx, dy);
  const radius = dy > 0 ? Math.max(AIM_DEADZONE + 2, Math.min(AIM_RADIUS, (aim.bottomGap ?? Infinity) - 2)) : AIM_RADIUS;
  const scale = Math.max(length, radius);
  return { dx: dx / scale, dy: dy / scale, aimed: length > AIM_DEADZONE,
    strength: Math.max(0, Math.min(1, (length - AIM_DEADZONE) / (radius - AIM_DEADZONE))) };
}

export function aimPoint(camera, hero, aim, vector) {
  let angle = hero.angle;
  if (vector.aimed) {
    const x = camera.width / 2, y = camera.height / 2;
    const center = camera.screenToWorld(x, y, true);
    const edge = camera.screenToWorld(x + vector.dx * AIM_RADIUS, y + vector.dy * AIM_RADIUS, true);
    angle = Math.atan2(edge.y - center.y, edge.x - center.x);
  }
  const { mode, ability, item } = aim;
  const range = mode === 'hook' ? getPudgeAbilityStats(hero, 'Q').range
    : mode === 'raze' ? getAbilityStats(hero, ability).distance
    : mode === 'bite' ? Math.max(280, getPudgeAbilityStats(hero, 'R').range)
    : mode === 'tp' ? Math.hypot(WORLD.width, WORLD.height) : ITEM_CAST_RANGE[item.id];
  const reach = mode === 'hook' || mode === 'raze' ? range : range * vector.strength;
  return { x: hero.x + Math.cos(angle) * reach, y: hero.y + Math.sin(angle) * reach, angle };
}

export function mobileUnitTarget(state, mode, point) {
  const hero = state.hero;
  let best, bestScore = Infinity;
  for (const unit of state.units) {
    if (mode === 'bite' ? !canDismemberTarget(state, hero, unit)
      : unit.type !== 'hero' || unit.team === hero.team || !unit.alive
        || unit.modifiers.cyclone || !isEntityVisible(state, hero.team, unit)) continue;
    const dx = unit.x - hero.x, dy = unit.y - hero.y;
    const forward = dx * Math.cos(point.angle) + dy * Math.sin(point.angle);
    const sideways = Math.abs(dx * Math.sin(point.angle) - dy * Math.cos(point.angle));
    if (forward <= 0 || sideways > forward * .9 + unit.radius) continue;
    const score = Math.hypot(unit.x - point.x, unit.y - point.y) + sideways * .7;
    if (mode === 'bite' && score > 175 || score >= bestScore) continue;
    best = unit;
    bestScore = score;
  }
  return best;
}

export function mobileTreeTarget(state, aim, point, automatic = false) {
  const { hero } = state;
  const range = automatic ? TANGO_RANGE + 150 : 70;
  let nearest, best = range;
  for (const tree of nearbyTrees(state.trees, point.x - range, point.y - range, point.x + range, point.y + range)) {
    if (!tree.alive || tree.isPlanted && !isPointVisible(state, hero.team, tree.x, tree.y)) continue;
    const distance = Math.hypot(tree.x - point.x, tree.y - point.y);
    if (distance > best || !automatic && aim.item.id === 'quelling_blade'
      && Math.hypot(tree.x - hero.x, tree.y - hero.y) > ITEM_CAST_RANGE.quelling_blade + 70) continue;
    best = distance;
    nearest = tree;
  }
  return nearest;
}

export function itemUnavailable(item) {
  return !isItemEnabled(item) || item.cooldown > 0;
}

export function castMobileAim(engine, camera, aim, x, y, { cancelled, tpPoint, aimRaze } = {}) {
  if (cancelled) return false;
  const { item, slot, mode, ability } = aim;
  const { state, state: { hero } } = engine;
  const vector = aimVector(aim, x, y);
  const point = aimPoint(camera, hero, aim, vector);
  if (mode === 'hook') return vector.aimed && engine.issueHookCommand(hero.id, point.x, point.y);
  if (mode === 'bite') {
    const target = vector.aimed ? mobileUnitTarget(state, mode, point) : nearestVisibleEnemyHero(state);
    return target && engine.issueDismemberCommand(target.id, hero.id);
  }
  if (mode === 'raze') return vector.aimed ? aimRaze(point, ability) : engine.castAbility(hero.id, ability);
  if (mode === 'tp') {
    if (!canCastTp(state, hero)) return false;
    if (!vector.aimed) return engine.issueTpToFountain(hero.id);
    const destination = tpPoint ?? point;
    return engine.issueTpCommand(destination.x, destination.y, hero.id);
  }
  const active = hero.inventory[slot];
  if (!active || active.id !== item.id || active.instance !== item.instance || engine.useItem(hero.id, slot) === false) return false;
  if (mode === 'cycloneTarget') {
    if (!vector.aimed) return engine.issueCycloneCommand(slot, null, hero.id);
    const target = mobileUnitTarget(state, mode, point);
    return target && engine.issueCycloneCommand(slot, target.id, hero.id);
  }
  if (mode === 'treeTarget') {
    if (!vector.aimed && item.id !== 'tango') return false;
    const tree = mobileTreeTarget(state, aim, vector.aimed ? point : hero, !vector.aimed);
    const command = item.id === 'tango' ? 'issueTangoCommand' : 'issueQuellingCommand';
    return tree && engine[command](slot, tree.id, hero.id);
  }
  return vector.aimed && engine[PLACE_COMMAND[mode]]?.(slot, point.x, point.y, hero.id);
}
