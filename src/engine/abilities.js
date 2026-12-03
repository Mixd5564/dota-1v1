import { getCooldown, getManaCost, restoreHealth } from './modifiers.js';
import { AGHANIM, FEAST, hasActiveScepter, isWtfMode, ITEM_EFFECT_DURATION, NECROMASTERY, PRESENCE, RAZE, REQUIEM_FEAR, REQUIEM_LEVELS } from './config.js';
import { getAttackPoint, syncAttackCooldown } from './attributes.js';
import { isEnemy, setAttackTarget } from './targeting.js';
import { queueSound } from './soundEvents.js';
import { queueVisual } from './visualEvents.js';
import { addItemEffect, chargeEnergyItem } from './items.js';
import { clearPath } from './movement.js';
import { getFeastAttackSpeed, getFeastCastSpeed, getSoulLimit, getTalentBonus } from './talents.js';
import { interruptChannels } from './channels.js';
import { isStructure } from './structures.js';

import { SHADOW_FIEND } from './heroes/shadowFiend.js';
import { graftStrength, isPudge, updateGraftStats } from './heroes/pudge.js';
import { getPudgeAbilityStats, isRestrained } from './heroes/pudgeCombat.js';

export const ABILITY_SLOTS = Object.keys(SHADOW_FIEND.abilities);
export const ABILITY_KEYS = Object.fromEntries(ABILITY_SLOTS.map((slot) => [slot, SHADOW_FIEND.abilities[slot].key]));
const MAX_RANK = { raze: 4, feast: 4, presence: PRESENCE.reductions.length - 1, requiem: 3 };
export const { limit: SOUL_LIMIT, damageLevels: SOUL_DAMAGE_LEVELS } = NECROMASTERY;
const RAZE_DURATION = 0.9;
export const WAVE_RADIUS = 36;
export const WAVE_RANGE = 500;
const WAVE_SPEED = 420;
const EPSILON = 1e-8;
const requiemCooldown = (index, multiplier, scepter) =>
  ([90, 80, 70][index] - (scepter ? AGHANIM.scepter.cooldown : 0)) * multiplier;

export function nextAbilityLevelRequirement(hero, key) {
  const rank = hero?.abilities?.[key];
  const max = isPudge(hero) ? key === 'dismember' ? 3 : 4 : MAX_RANK[key];
  if (!Number.isInteger(rank) || rank < 0 || !(rank < max)) return null;
  return key === 'requiem' || key === 'dismember' ? REQUIEM_LEVELS[rank] : rank * 2 + 1;
}

export function canLevelUpAbility(hero, key) {
  const level = nextAbilityLevelRequirement(hero, key);
  return level !== null && hero.skillPoints > 0 && hero.level >= level;
}

export function learnAbility(hero, key) {
  if (!canLevelUpAbility(hero, key)) return false;
  const before = key === 'dismember' ? graftStrength(hero) : 0;
  hero.abilities[key]++;
  if (key === 'dismember') updateGraftStats(hero, before);
  hero.skillPoints--;
  return true;
}

export function getAbilityStats(hero, slot) {
  if (isPudge(hero)) return getPudgeAbilityStats(hero, slot);
  const rank = hero.abilities[ABILITY_KEYS[slot]] ?? 0;
  const index = Math.max(0, rank - 1);
  const cooldownMultiplier = getCooldown(hero, 1);
  const castScale = 1 / (1 + (hero.modifiers.feast ? getFeastCastSpeed(hero) : 0) + (hero.castSpeed ?? 0));
  if (slot === 'D') return {
    rank, maxRank: MAX_RANK.feast, castPoint: 0, mana: getManaCost(hero, FEAST.mana),
    cooldown: FEAST.cooldown * cooldownMultiplier, souls: FEAST.souls, duration: FEAST.duration,
    attackSpeed: getFeastAttackSpeed(hero), castSpeed: getFeastCastSpeed(hero), bonusSouls: FEAST.bonusSouls,
  };
  if (slot === 'P') return {
    rank, maxRank: MAX_RANK.presence, radius: PRESENCE.radius,
    armorReduction: PRESENCE.reductions[rank], affectsBuildings: Boolean(getTalentBonus(hero, 'presenceBuildings')),
  };
  if (slot === 'R') {
    return {
      rank, maxRank: 3, castPoint: 1.67 * castScale, mana: getManaCost(hero, [150, 175, 200][index]),
      cooldown: requiemCooldown(index, cooldownMultiplier, hasActiveScepter(hero)),
      cooldownMultiplier, damage: [80, 120, 160][index],
      fearDuration: REQUIEM_FEAR.perWave, fearCap: REQUIEM_FEAR.cap,
    };
  }
  if (Object.hasOwn(RAZE.distances, slot)) return {
    rank, maxRank: 4, castPoint: 0.55 * castScale, mana: getManaCost(hero, 75), cooldown: 10 * cooldownMultiplier,
    damage: [90, 160, 230, 300][index] + getTalentBonus(hero, 'razeDamage'),
    stackDamage: [50, 60, 70, 80][index] + getTalentBonus(hero, 'razeStackDamage'),
    addsAttack: Boolean(getTalentBonus(hero, 'razeAttack')),
    distance: RAZE.distances[slot],
    radius: RAZE.radius,
  };
  return null;
}

export function prepareCast(hero, slot, wtf = false) {
  if (!hero?.alive || !hero.abilities || slot === 'P' || hero.casting || hero.tpChannel || hero.modifiers.fear
    || hero.modifiers.cyclone || isRestrained(hero)) return null;
  const stats = getAbilityStats(hero, slot);
  if (!stats?.rank || (slot === 'D' && hero.souls < stats.souls)
    || (!wtf && (hero.abilityCooldowns[slot] > EPSILON || hero.mana < stats.mana))) return null;
  return { slot, remaining: stats.castPoint, ...stats, angle: hero.angle };
}

export function describeFeast(stats) {
  return `Тратит ${stats.souls} душ. На ${stats.duration} с даёт +${stats.attackSpeed} к скорости атаки и +${Math.round(stats.castSpeed * 100)}% к скорости каста.\n+${stats.bonusSouls} душа за добивание, денай или убийство героя.`;
}

export function soulDamagePerSoul(hero) {
  return SOUL_DAMAGE_LEVELS.findLastIndex((level) => hero.level >= level) + 1 + getTalentBonus(hero, 'soulDamage');
}

export function soulDamage(hero) {
  return hero.souls * soulDamagePerSoul(hero);
}

export function gainSouls(hero, amount, state, source) {
  if (hero?.type === 'hero' && !isPudge(hero)) {
    hero.souls = Math.min(getSoulLimit(hero), hero.souls + amount + (hero.modifiers.feast ? FEAST.bonusSouls : 0));
    if (source) queueVisual(state, 'soul_gain', source, { unitId: hero.id });
  }
}

export function activateFeast(state, hero, cast) {
  const wtf = isWtfMode(state, hero);
  const oldPoint = getAttackPoint(hero);
  if (!wtf) hero.mana -= cast.mana;
  hero.souls -= cast.souls;
  hero.abilityCooldowns.D = wtf ? 0 : cast.cooldown;
  hero.modifiers.feast = { remaining: cast.duration, duration: cast.duration };
  syncAttackCooldown(hero);
  if (hero.windupRemaining != null) hero.windupRemaining *= getAttackPoint(hero) / oldPoint;
  hero.cooldownRemaining = Math.min(hero.cooldownRemaining, hero.attackCooldown);
  chargeEnergyItem(state, hero);
  state.itemEffects.push({ id: 'feast', unitId: hero.id, x: hero.x, y: hero.y, team: hero.team,
    expiresAt: state.matchTime + ITEM_EFFECT_DURATION });
  queueSound(state, 'feast', hero);
}

function canHit(hero, target) {
  return !isStructure(target) && isEnemy(hero, target);
}

function releaseRaze(state, hero, cast, dealMagicDamage, dealAttackDamage) {
  const stats = state.matchStats[hero.team];
  stats.razeCasts++;
  const x = hero.x + Math.cos(cast.angle) * cast.distance;
  const y = hero.y + Math.sin(cast.angle) * cast.distance;
  state.razeBursts.push({ x, y, radius: cast.radius, age: 0, duration: RAZE_DURATION });
  queueSound(state, 'raze_hit', { team: hero.team, x, y });
  let hitHero = false;
  let hit = false;
  for (const target of state.units) {
    if (!canHit(hero, target) || Math.hypot(target.x - x, target.y - y) > cast.radius) continue;
    if (!hit && (target.type === 'hero' || target.type === 'creep' || target.type === 'neutral')) {
      stats.razeHits++;
      hit = true;
    }
    if (!hitHero && target.type === 'hero') {
      hitHero = true;
      if (hero.hasAghsShard) {
        hero.abilityCooldowns[cast.slot] = Math.max(0, hero.abilityCooldowns[cast.slot] - AGHANIM.shard.razeCooldown);
      }
    }
    const stacks = target.modifiers.razeStack?.stacks ?? 0;
    dealMagicDamage(state, hero, target, cast.damage + stacks * cast.stackDamage);
    if (state.matchResult) return;
    if (target.alive && cast.addsAttack) {
      dealAttackDamage(state, hero, target);
      if (state.matchResult) return;
    }
    if (target.alive) {
      const count = stacks + 1;
      target.modifiers.razeStack = {
        stacks: count, remaining: 7,
        slow: hero.hasAghsShard ? count * AGHANIM.shard.slowPerStack : Math.min(0.3, count * 0.1),
      };
    }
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

function releaseRequiem(state, hero, cast, deathSouls) {
  queueSound(state, 'requiem_release', hero);
  if (!deathSouls) addItemEffect(state, 'requiem', hero, false);
  const canReturn = !deathSouls && hasActiveScepter(hero);
  const castEffects = { collapsed: false, healed: false };
  const slowDuration = 2.5 + getTalentBonus(hero, 'requiemSlowDuration');
  const angles = deathSouls
    ? Array.from({ length: deathSouls }, (_, i) => cast.angle + i * Math.PI * 2 / deathSouls)
    : requiemAngles(hero, cast);
  for (const angle of angles) {
    state.soulWaves.push({
      id: state.soulWaveSequence = (state.soulWaveSequence ?? 0) + 1,
      x: hero.x, y: hero.y, angle, distance: 0, radius: WAVE_RADIUS,
      casterId: hero.id, damage: cast.damage, hitIds: new Set(), canReturn,
      casterDeaths: state.matchStats[hero.team].deaths,
      originX: hero.x, originY: hero.y, slowDuration, castEffects,
    });
  }
}

export function loseSoulsOnDeath(state, hero) {
  const lost = Math.floor(hero.souls * NECROMASTERY.deathLossFraction);
  hero.souls -= lost;
  if (!isPudge(hero) && hero.abilities.requiem && lost > 0) {
    releaseRequiem(state, hero, { ...getAbilityStats(hero, 'R'), angle: hero.angle }, lost);
  }
}

function fearHero(state, target) {
  const previous = target.modifiers.fear?.remaining ?? 0;
  const duration = Math.min(REQUIEM_FEAR.cap, previous + REQUIEM_FEAR.perWave);
  target.modifiers.fear = { remaining: duration, duration };
  if (previous > 0) return;
  interruptChannels(state, target);
  target.faceTarget = target.runeTargetId = target.wardOrder = target.treeOrder = target.itemOrder = target.dismemberOrder = null;
  target.joystick = null;
  target.lastSeenAttackPoint = target.windupRemaining = null;
  target.holdPosition = target.directionalMove = false;
  setAttackTarget(target);
  clearPath(target);
  target.attackMove = false;
  if (target === state.hero) state.attackMove = false;
}

function advanceWave(state, wave, dt, dealMagicDamage) {
  const hero = state.entities[wave.casterId];
  const casterAlive = hero.alive && wave.casterDeaths === state.matchStats[hero.team].deaths;
  const { originX: homeX, originY: homeY } = wave;
  const remaining = wave.returning ? Math.hypot(homeX - wave.x, homeY - wave.y) : WAVE_RANGE - wave.distance;
  const distance = Math.min(WAVE_SPEED * dt, remaining);
  const dx = Math.cos(wave.angle);
  const dy = Math.sin(wave.angle);
  for (const target of state.units) {
    if (!canHit(hero, target) || target.modifiers?.cyclone || wave.hitIds.has(target.id)) continue;
    const x = target.x - wave.x;
    const y = target.y - wave.y;
    if (!inWave(x, y, dx, dy, distance, wave.radius)) continue;
    wave.hitIds.add(target.id);
    const damage = dealMagicDamage(state, hero, target, wave.damage);
    if (wave.returning && target.type === 'hero' && damage > 0 && casterAlive && hero.alive && hero.hp < hero.maxHp) {
      restoreHealth(hero, damage * AGHANIM.scepter.returnHeal);
      wave.castEffects ??= {};
      if (!wave.castEffects.healed) {
        wave.castEffects.healed = true;
        queueVisual(state, 'requiem_heal', hero, { unitId: hero.id });
      }
    }
    if (state.matchResult) return true;
    if (target.alive) {
      if (!wave.returning || target.type === 'hero') {
        const duration = wave.slowDuration ?? 2.5;
        target.modifiers.requiemSlow = { remaining: duration, duration, slow: .25 };
      }
      if (target.type === 'hero') fearHero(state, target);
    }
  }
  wave.x += dx * distance;
  wave.y += dy * distance;
  wave.distance += distance;
  if (distance < remaining - EPSILON) return true;
  if (wave.returning) {
    wave.x = homeX;
    wave.y = homeY;
    wave.castEffects ??= {};
    if (!wave.castEffects.collapsed) {
      wave.castEffects.collapsed = true;
      queueVisual(state, 'requiem_collapse', { x: homeX, y: homeY, team: hero.team });
    }
    return false;
  }
  if (!wave.canReturn) return false;
  wave.returning = true;
  wave.angle = Math.atan2(homeY - wave.y, homeX - wave.x);
  wave.distance = 0;
  wave.damage *= AGHANIM.scepter.returnDamage;
  wave.hitIds.clear();
  return true;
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
    if (!hero.alive || !cast || cast.kind === 'dismember') continue;
    cast.remaining -= dt;
    if (cast.remaining > EPSILON) continue;
    hero.casting = null;
    const wtf = isWtfMode(state, hero);
    if (!wtf && hero.mana < cast.mana) {
      if (state.mode === 'multiplayer' || hero.team === 'radiant') queueSound(state, 'error', hero);
      continue;
    }
    if (!wtf) hero.mana -= cast.mana;
    hero.lastSpell = { slot: cast.slot, time: state.matchTime };
    const cooldown = cast.slot === 'R'
      ? requiemCooldown(cast.rank - 1, cast.cooldownMultiplier, hasActiveScepter(hero)) : cast.cooldown;
    hero.abilityCooldowns[cast.slot] = wtf ? 0 : cooldown;
    chargeEnergyItem(state, hero);
    if (cast.slot === 'R') releaseRequiem(state, hero, cast);
    else releaseRaze(state, hero, cast, dealMagicDamage, dealAttackDamage);
    if (state.matchResult) return;
  }
}
