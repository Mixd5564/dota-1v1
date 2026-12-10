import { getAttackPoint } from './attributes.js';
import { attackDamageAgainst } from './combat.js';
import { isItemEnabled } from './config.js';
import { getMoveSpeed, physicalDamage, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { inRange } from './targeting.js';

export const TOWER_BUFFER = 44;
const CREEP_HORIZON = 1.25;

export function attackOrigin(hero, target) {
  const distance = distanceBetween(hero, target);
  const scale = Math.max(0, distance - hero.attackRange + 3) / (distance || 1);
  return { x: hero.x + (target.x - hero.x) * scale, y: hero.y + (target.y - hero.y) * scale };
}

export function inTowerZone(tower, point, buffer = TOWER_BUFFER) {
  return tower.alive && distanceBetween(tower, point) < tower.attackRange + buffer;
}

function damageBy(state, hero, unit, raw = attackDamageAgainst(unit, hero)) {
  return Math.max(0, physicalDamage(state, hero, raw) - (hero.modifiers.fleshHeap?.block ?? 0));
}

export function waveThreat(state, hero, enemies, allies, along, ownT1) {
  const screened = allies.some((creep) => along(creep) < along(hero) + 35
    && enemies.some((enemy) => distanceBetween(enemy, creep) < 280));
  const aggroedEnemyCreeps = enemies.filter((creep) => creep.attackTargetId === hero.id
    || creep.aggroTargetId === hero.id && creep.aggroUntil > state.matchTime);
  const incoming = state.projectiles.filter((shot) => shot.targetId === hero.id && !shot.isMiss
    && state.entities[shot.attackerId]?.type === 'creep').reduce((damage, shot) =>
    damage + damageBy(state, hero, state.entities[shot.attackerId], shot.damage), 0);
  const incomingDamage = aggroedEnemyCreeps.reduce((damage, creep) => {
    const gap = Math.max(0, distanceBetween(hero, creep) - creep.attackRange);
    const walk = gap / toWorldSpeed(getMoveSpeed(creep));
    const impact = Math.max(creep.cooldownRemaining, walk + (creep.windupRemaining ?? getAttackPoint(creep)));
    return damage + (impact <= CREEP_HORIZON ? damageBy(state, hero, creep) : 0);
  }, incoming);
  const closeMelee = aggroedEnemyCreeps.some((creep) => creep.kind === 'melee'
    && distanceBetween(hero, creep) <= creep.attackRange + 42 && along(creep) < along(hero) + 30);
  const unopposed = !screened && enemies.some((creep) => along(creep) < along(hero) + 45
    && distanceBetween(hero, creep) < (creep.kind === 'melee' ? 270 : 292));
  const underOwnTower = ownT1.alive && enemies.some((creep) => distanceBetween(ownT1, creep) < ownT1.attackRange);
  const pressured = aggroedEnemyCreeps.length >= 2 || unopposed;
  const kite = pressured && (!underOwnTower || closeMelee || incomingDamage > Math.max(35, hero.hp * .09));
  return { aggroedEnemyCreeps, incomingDamage, kite, screened, unopposed, underOwnTower };
}

export function effectiveHealth(target, elapsed) {
  let health = target.hp + target.hpRegen * elapsed + (target.modifiers.shield?.barrier ?? 0);
  for (const item of target.inventory) {
    if (!isItemEnabled(item) || item.cooldown > 0) continue;
    if (item.id === 'faerie_fire' && item.charges > 0) health += 85;
    if (item.id === 'magic_stick' || item.id === 'magic_wand') health += 15 * (item.charges ?? 0);
  }
  return health;
}

export function towerCanTank(state, hero, tower) {
  const tank = state.entities[tower.attackTargetId];
  if (!tank?.alive || tank.type !== 'creep' || tank.team !== hero.team || !inTowerZone(tower, tank, 0)
    || hero.hp < hero.maxHp * .64) return false;
  const pending = state.projectiles.filter((shot) => shot.targetId === tank.id && !shot.isMiss)
    .reduce((sum, shot) => sum + physicalDamage(state, tank, shot.damage), 0);
  return tank.hp > pending + 2 * physicalDamage(state, tank, tower.attackDamage);
}

export function siegeScreen(state, hero, tower, allies, advanced) {
  const tank = state.entities[tower.attackTargetId];
  if (!tank?.alive || tank.type !== 'creep' || tank.team !== hero.team || !inTowerZone(tower, tank, 0)) return false;
  const hit = physicalDamage(state, tank, tower.attackDamage);
  const pending = state.projectiles.filter((shot) => shot.targetId === tank.id && !shot.isMiss)
    .reduce((sum, shot) => sum + physicalDamage(state, tank, shot.damage), 0);
  const backup = allies.some((creep) => creep !== tank && creep.kind === 'melee'
    && inTowerZone(tower, creep, 0) && creep.hp > 2 * physicalDamage(state, creep, tower.attackDamage));
  const reserve = tank.hp - pending;
  return backup ? reserve > hit : reserve > (advanced ? 2.5 : 2) * hit;
}

export function canFinishSiegeSwing(state, hero, tower) {
  if (hero.attackTargetId !== tower.id || hero.windupRemaining == null || !inRange(hero, tower)) return false;
  const tank = state.entities[tower.attackTargetId];
  if (!tank?.alive || tank.type !== 'creep' || tank.team !== hero.team || !inRange(tower, tank)) return false;
  const incoming = state.projectiles.filter((shot) => shot.targetId === tank.id && !shot.isMiss)
    .reduce((total, shot) => total + physicalDamage(state, tank, shot.damage), 0);
  const hit = physicalDamage(state, tank, tower.attackDamage);
  return tank.hp - incoming > hit * 1.5
    && hero.windupRemaining + .2 < tower.cooldownRemaining + tower.attackCooldown;
}

export function survivesDive(state, hero, tower, point, elapsed, creepDamage) {
  const approach = distanceBetween(hero, point);
  const exit = Math.max(0, tower.attackRange + TOWER_BUFFER - distanceBetween(tower, point));
  const exposure = elapsed + (approach + exit) / toWorldSpeed(getMoveSpeed(hero)) + .35;
  const shots = 1 + Math.ceil(exposure / tower.attackCooldown);
  const pending = state.projectiles.filter((shot) => shot.targetId === hero.id && !shot.isMiss
    && state.entities[shot.attackerId]?.type === 'tower')
    .reduce((sum, shot) => sum + physicalDamage(state, hero, shot.damage), 0);
  return hero.hp - pending - creepDamage - shots * physicalDamage(state, hero, tower.attackDamage)
    > Math.max(160, hero.maxHp * .36);
}
