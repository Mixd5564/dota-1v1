import { isWtfMode, NECROMASTERY, PRESENCE, RAZE, REQUIEM_LEVELS } from './config.js';
import { isEnemy, setAttackTarget } from './targeting.js';
import { queueSound } from './soundEvents.js';
import { addItemEffect, chargeEnergyItem } from './items.js';
import { clearPath } from './movement.js';
import { getSoulLimit, getTalentBonus } from './talents.js';
import { cancelTpOrder } from './tp.js';

export const ABILITY_SLOTS = ['Q', 'W', 'E', 'D', 'R'];
export const ABILITY_KEYS = { Q: 'raze', W: 'raze', E: 'raze', D: 'presence', R: 'requiem' };
const MAX_RANK = { raze: 4, presence: PRESENCE.reductions.length - 1, requiem: 3 };
export const { limit: SOUL_LIMIT, damageLevels: SOUL_DAMAGE_LEVELS } = NECROMASTERY;
const RAZE_DURATION = 0.9;
export const WAVE_RADIUS = 36;
export const WAVE_RANGE = 500;
const WAVE_SPEED = 420;
const EPSILON = 1e-8;

export function createAbilityState() {
  return {
    abilities: { raze: 0, presence: 0, requiem: 0 },
    abilityCooldowns: { Q: 0, W: 0, E: 0, R: 0 },
    casting: null,
    souls: 0,
    talents: {},
  };
}

export function nextAbilityLevelRequirement(hero, key) {
  const rank = hero?.abilities?.[key];
  if (!Number.isInteger(rank) || rank < 0 || !(rank < MAX_RANK[key])) return null;
  return key === 'requiem' ? REQUIEM_LEVELS[rank] : rank * 2 + 1;
}

export function canLevelUpAbility(hero, key) {
  const level = nextAbilityLevelRequirement(hero, key);
  return level !== null && hero.skillPoints > 0 && hero.level >= level;
}

export function learnAbility(hero, key) {
  if (!canLevelUpAbility(hero, key)) return false;
  hero.abilities[key]++;
  hero.skillPoints--;
  return true;
}

export function getAbilityStats(hero, slot) {
  const rank = hero.abilities[ABILITY_KEYS[slot]] ?? 0;
  const index = Math.max(0, rank - 1);
  const { manaMultiplier = 1, cooldownMultiplier = 1 } = hero.modifiers.arcane ?? {};
  const castScale = 1 - getTalentBonus(hero, 'castSpeed');
  if (slot === 'D') return {
    rank, maxRank: MAX_RANK.presence, radius: PRESENCE.radius,
    armorReduction: rank ? PRESENCE.reductions[rank] + getTalentBonus(hero, 'presenceArmor') : 0,
  };
  if (slot === 'R') {
    const fearBonus = getTalentBonus(hero, 'fearPerWave');
    return {
      rank, maxRank: 3, castPoint: 1.67 * castScale, mana: [150, 175, 200][index] * manaMultiplier,
      cooldown: [90, 80, 70][index] * cooldownMultiplier, damage: [80, 120, 160][index],
      fearDuration: .7 + fearBonus, fearCap: fearBonus ? 2.75 : 2.15,
    };
  }
  if (Object.hasOwn(RAZE.distances, slot)) return {
    rank, maxRank: 4, castPoint: 0.55 * castScale, mana: 75 * manaMultiplier, cooldown: 10 * cooldownMultiplier,
    damage: [90, 160, 230, 300][index], stackDamage: [50, 60, 70, 80][index] + getTalentBonus(hero, 'razeStackDamage'),
    addsAttack: Boolean(getTalentBonus(hero, 'razeAttack')),
    distance: RAZE.distances[slot],
    radius: RAZE.radius,
  };
  return null;
}

export function prepareCast(hero, slot, wtf = false) {
  if (!hero?.alive || !hero.abilities || slot === 'D' || hero.casting || hero.tpChannel || hero.modifiers.fear
    || hero.modifiers.cyclone) return null;
  const stats = getAbilityStats(hero, slot);
  if (!stats?.rank || (!wtf && (hero.abilityCooldowns[slot] > EPSILON || hero.mana < stats.mana))) return null;
  return { slot, remaining: stats.castPoint, ...stats, angle: hero.angle };
}

export function soulDamagePerSoul(hero) {
  return SOUL_DAMAGE_LEVELS.findLastIndex((level) => hero.level >= level) + 1;
}

export function soulDamage(hero) {
  return hero.souls * soulDamagePerSoul(hero);
}

export function gainSouls(hero, amount) {
  if (hero?.type === 'hero') hero.souls = Math.min(getSoulLimit(hero), hero.souls + amount);
}

function canHit(hero, target) {
  return target.type !== 'tower' && isEnemy(hero, target);
}

function releaseRaze(state, hero, cast, dealMagicDamage, dealAttackDamage) {
  const stats = state.matchStats[hero.team];
  stats.razeCasts++;
  const x = hero.x + Math.cos(cast.angle) * cast.distance;
  const y = hero.y + Math.sin(cast.angle) * cast.distance;
  state.razeBursts.push({ x, y, radius: cast.radius, age: 0, duration: RAZE_DURATION });
  queueSound(state, 'raze_hit', { team: hero.team, x, y });
  let hitHero = false;
  for (const target of state.units) {
    if (!canHit(hero, target) || Math.hypot(target.x - x, target.y - y) > cast.radius) continue;
    if (!hitHero && target.type === 'hero') {
      stats.razeHits++;
      hitHero = true;
    }
    const stacks = target.modifiers.razeStack?.stacks ?? 0;
    dealMagicDamage(state, hero, target, cast.damage + stacks * cast.stackDamage);
    if (state.matchResult) return;
    if (target.alive && cast.addsAttack && (target.type === 'hero' || target.type === 'creep')) {
      dealAttackDamage(state, hero, target);
      if (state.matchResult) return;
    }
    if (target.alive) target.modifiers.razeStack = {
      stacks: stacks + 1, remaining: 7, slow: Math.min(0.3, (stacks + 1) * 0.1),
    };
  }
}

function requiemAngles(hero, cast) {
  const count = Math.max(1, hero.souls);
  return Array.from({ length: count }, (_, i) => cast.angle + i * Math.PI * 2 / count);
}

function inWave(x, y, dx, dy, distance, radius) {
  const projection = Math.max(0, Math.min(distance, x * dx + y * dy));
  return Math.hypot(x - projection * dx, y - projection * dy) <= radius;
}

export function estimateRequiemDamage(hero, target, cast) {
  const x = target.x - hero.x;
  const y = target.y - hero.y;
  const hits = requiemAngles(hero, cast).filter((angle) =>
    inWave(x, y, Math.cos(angle), Math.sin(angle), WAVE_RANGE, WAVE_RADIUS));
  return cast.damage * hits.length;
}

function releaseRequiem(state, hero, cast) {
  queueSound(state, 'requiem_release', hero);
  addItemEffect(state, 'requiem', hero, false);
  for (const angle of requiemAngles(hero, cast)) {
    state.soulWaves.push({
      x: hero.x, y: hero.y, angle, distance: 0, radius: WAVE_RADIUS,
      casterId: hero.id, damage: cast.damage, hitIds: new Set(),
      originX: hero.x, originY: hero.y, fearDuration: cast.fearDuration, fearCap: cast.fearCap,
    });
  }
}

function fearHero(state, target, wave) {
  const previous = target.modifiers.fear?.remaining ?? 0;
  target.modifiers.fear = {
    remaining: Math.min(wave.fearCap, previous + wave.fearDuration), duration: wave.fearCap,
    x: wave.originX, y: wave.originY, angle: wave.angle,
  };
  target.casting = target.faceTarget = target.runeTargetId = target.wardOrder = target.treeOrder = null;
  target.lastSeenAttackPoint = target.windupRemaining = null;
  target.holdPosition = target.directionalMove = false;
  setAttackTarget(target);
  clearPath(target);
  cancelTpOrder(target);
  target.attackMove = false;
  if (target === state.hero) state.attackMove = false;
}

function advanceWave(state, wave, dt, dealMagicDamage) {
  const distance = Math.min(WAVE_SPEED * dt, WAVE_RANGE - wave.distance);
  const dx = Math.cos(wave.angle);
  const dy = Math.sin(wave.angle);
  const hero = state.entities[wave.casterId];
  for (const target of state.units) {
    if (!canHit(hero, target) || wave.hitIds.has(target.id)) continue;
    const x = target.x - wave.x;
    const y = target.y - wave.y;
    if (!inWave(x, y, dx, dy, distance, wave.radius)) continue;
    wave.hitIds.add(target.id);
    dealMagicDamage(state, hero, target, wave.damage);
    if (state.matchResult) return true;
    if (target.alive) {
      target.modifiers.requiemSlow = { remaining: 2.5, slow: 0.25 };
      if (target.type === 'hero' && wave.fearDuration) fearHero(state, target, wave);
    }
  }
  wave.x += dx * distance;
  wave.y += dy * distance;
  wave.distance += distance;
  return wave.distance < WAVE_RANGE - EPSILON;
}

export function updateAbilities(state, dt, dealMagicDamage, dealAttackDamage) {
  for (const burst of state.razeBursts) burst.age += dt;
  while (state.razeBursts[0]?.age >= RAZE_DURATION) state.razeBursts.shift();
  for (let i = 0; i < state.soulWaves.length;) {
    if (advanceWave(state, state.soulWaves[i], dt, dealMagicDamage)) i++;
    else state.soulWaves.splice(i, 1);
    if (state.matchResult) return;
  }
  for (const hero of [state.entities.radiantHero, state.entities.direHero]) {
    for (const slot of Object.keys(hero.abilityCooldowns)) {
      hero.abilityCooldowns[slot] = Math.max(0, hero.abilityCooldowns[slot] - dt);
    }
    const cast = hero.casting;
    if (!hero.alive || !cast) continue;
    cast.remaining -= dt;
    if (cast.remaining > EPSILON) continue;
    hero.casting = null;
    const wtf = isWtfMode(state, hero);
    if (!wtf && hero.mana < cast.mana) {
      if (state.mode === 'multiplayer' || hero.team === 'radiant') queueSound(state, 'error', hero);
      continue;
    }
    if (!wtf) hero.mana -= cast.mana;
    hero.abilityCooldowns[cast.slot] = wtf ? 0 : cast.cooldown;
    chargeEnergyItem(state, hero);
    if (cast.slot === 'R') releaseRequiem(state, hero, cast);
    else releaseRaze(state, hero, cast, dealMagicDamage, dealAttackDamage);
    if (state.matchResult) return;
  }
}
