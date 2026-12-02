import { TOWER } from './config.js';
import { worldToLane } from './map.js';

const advancedTower = { ...TOWER, maxHp: 2500, armor: 16, attackDamage: 172 };
const innerTower = { ...advancedTower, maxHp: 2600, armor: 21, hpRegen: 3 };
export const STRUCTURE_STATS = {
  T1: { ...TOWER, trueSight: 700 },
  T2: { ...advancedTower, trueSight: 700, backdoorGroup: 'outer', requires: ['T1'] },
  T3: { ...advancedTower, trueSight: 700, backdoorGroup: 'base', requires: ['T2'] },
  MeleeBarracks: { maxHp: 2200, armor: 15, hpRegen: 5, radius: 34, backdoorGroup: 'base', requires: ['T3'] },
  RangedBarracks: { maxHp: 1300, armor: 9, radius: 32, backdoorGroup: 'base', requires: ['T3'] },
  T4Left: { ...innerTower, trueSight: 700, backdoorGroup: 'base', requires: ['T3'] },
  T4Right: { ...innerTower, trueSight: 700, backdoorGroup: 'base', requires: ['T3'] },
  Ancient: { maxHp: 4500, armor: 13, hpRegen: 12, radius: 50, backdoorGroup: 'base', requires: ['T4Left', 'T4Right'] },
  Fountain: { maxHp: 9999, armor: 0, radius: 55, visionRadius: 1200, trueSight: 1200, flyingVision: true,
    attackRange: 260, attackDamage: 250, attackPoint: 0, attackCooldown: .15, projectileSpeed: 1800 },
};

export const STRUCTURE_LABELS = {
  T1: 'Башня T1', T2: 'Башня T2', T3: 'Башня T3',
  MeleeBarracks: 'Барак ближнего боя', RangedBarracks: 'Барак дальнего боя',
  T4Left: 'Башня T4 · левая', T4Right: 'Башня T4 · правая', Ancient: 'Трон', Fountain: 'Фонтан',
};
export const isStructure = (unit) => unit?.type === 'tower' || unit?.type === 'building' || unit?.type === 'fountain';
export const BACKDOOR_DELAY = 15;
const OUTER_RADIUS_SQ = 900 ** 2;

export function isStructureInvulnerable(state, unit) {
  if (state.serverVisibility && unit?.invulnerable !== undefined) return unit.invulnerable;
  return unit?.type === 'fountain' || Boolean(unit?.requires?.some((kind) => state.entities[unit.team + kind]?.alive));
}

export function hasBackdoor(state, unit) {
  return unit?.backdoorActive ?? Boolean(unit?.backdoorGroup
    && state.matchTime >= (state.backdoor?.[unit.team]?.[unit.backdoorGroup] ?? -Infinity) - 1e-8);
}

export function updateBackdoor(state) {
  const { matchTime, backdoor, entities } = state;
  for (const creep of state.creeps) {
    if (!creep.alive) continue;
    const team = creep.team === 'radiant' ? 'dire' : 'radiant';
    const outer = entities[team + 'T2'];
    const expiry = matchTime + BACKDOOR_DELAY;
    if (outer.alive && (creep.x - outer.x) ** 2 + (creep.y - outer.y) ** 2 <= OUTER_RADIUS_SQ) backdoor[team].outer = expiry;
    const { along, across } = worldToLane(creep.x, creep.y);
    if ((team === 'radiant' ? -along : along) >= state.map.baseApproach && Math.abs(across) <= 480) backdoor[team].base = expiry;
  }
}

export function updateStructureHealth(state, unit, dt) {
  if (!unit.alive) return;
  if (!hasBackdoor(state, unit)) unit.backdoorRestoreHp = undefined;
  const restore = unit.backdoorRestoreHp;
  if (restore > unit.hp) {
    unit.hp = Math.min(restore, unit.hp + 90 * dt);
    if (unit.hp >= restore) unit.backdoorRestoreHp = undefined;
  } else if (unit.hpRegen && unit.hp < unit.maxHp) {
    unit.hp = Math.min(unit.maxHp, unit.hp + unit.hpRegen * dt);
  }
}

export function mitigateBackdoor(state, unit, damage) {
  if (!(damage > 0) || !hasBackdoor(state, unit)) return damage;
  unit.backdoorRestoreHp = Math.max(unit.hp, unit.backdoorRestoreHp ?? 0);
  unit.backdoorHitAt = state.matchTime;
  return damage * .5;
}
