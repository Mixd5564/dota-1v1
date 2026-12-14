import {
  COMBAT_TEXT_DURATION, FOUNTAIN_REJUVENATION, HERO_KILL_GOLD, HERO_RESPAWN_TIME, HIGH_GROUND_MISS_CHANCE, isItemEnabled, NECROMASTERY, SANDBOX_RESPAWN_TIME,
} from './config.js';
import { gainSouls, loseSoulsOnDeath, soulDamage, updateAbilities } from './abilities.js';
import { interruptChannels, releaseDismemberTarget } from './channels.js';
import { getAttackPoint, getFrostAttackTimeFactor, magicDamage, syncAttackCooldown } from './attributes.js';
import { updateLaneCreepOrder } from './creeps.js';
import { COURIER_BOUNTY, COURIER_RESPAWN_TIME } from './courier.js';
import { checkMatchResult } from './gameState.js';
import { gainGraftFlesh, isPudge } from './heroes/pudge.js';
import { isRestrained, updatePudgeCombat } from './heroes/pudgeCombat.js';
import { addItemEffect, blockMagicDamage, delayBlinkOnDamage, ITEMS, updateBasiliusAura, updateItems } from './items.js';
import { awardGold, recordDamage, recordMatchEvent } from './matchStats.js';
import { getElevation } from './map.js';
import { aggroNeutralCamp, MEDIUM_ABILITIES, updateNeutral, updateNeutralAuras } from './neutrals.js';
import { advanceDirectionalMove, clearPath, distanceBetween, followPath, moveUnit, resolveAlliedHeroCollision, setPath, turnToward } from './movement.js';
import { breakInvisibility, getAttackDamage, getMoveSpeed, interruptRegeneration, physicalDamage, restoreHealth, restoreMana, tickModifiers, toWorldSpeed, updateHeroRegeneration } from './modifiers.js';
import { addCombatText, rewardCreepDeath } from './progression.js';
import { queueSound } from './soundEvents.js';
import { queueVisual } from './visualEvents.js';
import { canDeny, inRange, isEnemy, nearestEnemyIn, setAttackTarget } from './targeting.js';
import { chooseTowerTarget, defendAgainstHeroHit } from './towers.js';
import { advanceTp } from './tp.js';
import { isEntityVisible, revealAttacker } from './vision.js';
import { updateSellTimers } from './sellback.js';
import { isStructure, isStructureInvulnerable, mitigateBackdoor, updateStructureHealth } from './structures.js';
import { getTalentBonus } from './talents.js';

const EPSILON = 1e-8;

export function attackDamageAgainst(unit, target) {
  const quelling = unit.type === 'hero' && target.type !== 'hero' && !isStructure(target)
    && unit.inventory.some((item) => item?.id === 'quelling_blade' && isItemEnabled(item));
  const ranged = unit.ranged ?? Boolean(unit.projectileSpeed);
  return getAttackDamage(unit) + (unit.type === 'hero' ? soulDamage(unit) : 0)
    + (quelling ? (ranged ? 4 : 8) : 0);
}

function projectileKind(unit) {
  if (unit.type === 'hero' || unit.type === 'fountain' || unit.type === 'tower') return unit.type;
  if (unit.type === 'creep') return 'lane_ranged';
  if (unit.variant === 'ghost') return 'neutral_frost';
  if (unit.variant === 'trollBerserker') return 'neutral_axe';
  return 'neutral_bolt';
}

function aimAndAttack(state, unit, target, dt, random) {
  const facingTime = isStructure(unit) ? dt : turnToward(unit, target.x, target.y, dt);
  const attackPoint = getAttackPoint(unit);
  // The windup can occupy the end of the interval between launches.
  const wait = Math.max(0, unit.cooldownRemaining - attackPoint);
  const available = Math.min(facingTime, dt - wait);
  if (available <= 0) return;
  unit.windupRemaining = (unit.windupRemaining ?? attackPoint) - available;
  if (unit.windupRemaining > EPSILON || unit.cooldownRemaining > dt + EPSILON) return;

  unit.windupRemaining = null;
  // The caller subtracts this step once after acting.
  unit.cooldownRemaining = unit.attackCooldown * getFrostAttackTimeFactor(unit) + dt;
  breakInvisibility(unit);
  const { chance, multiplier } = MEDIUM_ABILITIES.criticalStrike;
  const crit = unit.variant === 'alphaWolf' && random() < chance;
  const damage = attackDamageAgainst(unit, target) * (crit ? multiplier : 1);
  aggroNeutralCamp(state, target, unit);
  revealAttacker(state, unit, target);
  if (unit.type === 'hero') {
    const hand = unit.hookInFlight ? 0 : (unit.nextAttackHand ?? 0);
    unit.lastAttack = { hand, time: state.matchTime };
    unit.nextAttackHand = 1 - hand;
    queueSound(state, 'attack_launch', unit, false, { variant: unit.heroId });
  } else if (unit.type === 'creep' || unit.type === 'tower') {
    queueSound(state, 'attack_launch', unit);
  }

  if (!unit.projectileSpeed) {
    impact(state, unit.id, target, damage, false);
    return;
  }
  const isUphill = getElevation(unit.x, unit.y) < getElevation(target.x, target.y);
  state.projectileSequence = (state.projectileSequence ?? 0) + 1;
  state.projectiles.push({
    id: state.projectileSequence,
    kind: projectileKind(unit),
    x: unit.x, y: unit.y,
    angle: Math.atan2(target.y - unit.y, target.x - unit.x),
    attackerId: unit.id,
    targetId: target.id,
    team: unit.team,
    ...(unit.type === 'hero' && { launch: unit.lastAttack }),
    speed: unit.projectileSpeed,
    damage,
    isMiss: unit.type !== 'fountain' && target.type !== 'ward' && isUphill && random() < HIGH_GROUND_MISS_CHANCE,
  });
}

function updateHero(state, hero, dt, random) {
  const fear = hero.modifiers.fear;
  if (fear) {
    const fountain = state.entities[hero.team + 'Fountain'];
    if (!hero.pathDestination) {
      setPath(hero, fountain.x, fountain.y);
      const step = hero.waypoints[0];
      if (step) hero.angle = Math.atan2(step.y - hero.y, step.x - hero.x);
    }
    followPath(hero, fountain.x, fountain.y, dt, 0, 0, state.trees);
    hero.targetX = hero.x;
    hero.targetY = hero.y;
    return;
  }
  const approach = (hero.treeOrder ?? hero.wardOrder ?? hero.itemOrder)?.approach;
  if (approach) {
    const { x, y } = approach;
    followPath(hero, x, y, dt, 0, 0, state.trees);
    return;
  }
  if (hero.directionalMove) {
    const stick = hero.joystick;
    if (stick && state.matchTime >= stick.until) {
      hero.joystick = null;
      hero.directionalMove = false;
      hero.targetX = hero.x;
      hero.targetY = hero.y;
    } else advanceDirectionalMove(hero, dt, state.trees);
    return;
  }
  if (hero.holdPosition) {
    const target = nearestEnemyIn(state.units, hero, hero.attackRange,
      (enemy) => !isStructureInvulnerable(state, enemy) && isEntityVisible(state, hero.team, enemy));
    setAttackTarget(hero, target?.id);
    if (target) aimAndAttack(state, hero, target, dt, random);
    return;
  }
  if (hero.faceTarget) {
    const { x, y } = hero.faceTarget;
    if (turnToward(hero, x, y, dt) > 0) hero.faceTarget = null;
    return;
  }

  let attackMove = hero === state.hero ? state.attackMove : hero.attackMove;
  let target = state.entities[hero.attackTargetId];
  if (target?.alive && !isEntityVisible(state, hero.team, target)) {
    const last = hero.lastSeenAttackPoint;
    if (isStructure(target)) {
      clearPath(hero);
      hero.targetX = hero.x;
      hero.targetY = hero.y;
    } else if (last) {
      hero.targetX = last.x;
      hero.targetY = last.y;
      setPath(hero, last.x, last.y);
    }
    if (hero === state.hero) state.attackMove = false;
    hero.attackMove = false;
    attackMove = false;
    target = null;
  }
  if ((!isEnemy(hero, target) && !canDeny(hero, target, hero.mobileDeny)) || isStructureInvulnerable(state, target)
    || (attackMove && !inRange(hero, target))) {
    target = attackMove ? nearestEnemyIn(state.units, hero, hero.attackRange,
      (enemy) => !isStructureInvulnerable(state, enemy) && isEntityVisible(state, hero.team, enemy)) : null;
    setAttackTarget(hero, target?.id);
  }

  if (target) {
    hero.lastSeenAttackPoint ??= {};
    hero.lastSeenAttackPoint.x = target.x;
    hero.lastSeenAttackPoint.y = target.y;
  } else {
    hero.lastSeenAttackPoint = null;
  }
  if (!target) {
    if (state.mode === 'multiplayer' || hero === state.hero || hero.pathDestination?.stoppingDistance === 0) {
      followPath(hero, hero.targetX, hero.targetY, dt, 0, 0, state.trees);
    } else if (hero.pathDestination) {
      clearPath(hero);
    }
    if (attackMove && !hero.waypoints.length) {
      hero.attackMove = false;
      if (hero === state.hero) state.attackMove = false;
    }
  } else if (inRange(hero, target)) {
    aimAndAttack(state, hero, target, dt, random);
  } else {
    hero.windupRemaining = null;
    followPath(hero, target.x, target.y, dt, hero.attackRange, state.mode === 'multiplayer' || hero === state.hero ? 0 : 24, state.trees);
  }
}

function updateCreep(state, creep, dt, random) {
  const { x, y } = creep;
  const target = updateLaneCreepOrder(state, creep);
  if (!target) {
    const point = creep.laneReturn ?? creep.destination;
    followPath(creep, point.x, point.y, dt, 0, 0, state.trees);
  } else if (inRange(creep, target)) {
    aimAndAttack(state, creep, target, dt, random);
  } else {
    creep.windupRemaining = null;
    followPath(creep, target.x, target.y, dt, creep.attackRange, 12, state.trees);
  }
  const ally = state.entities[`${creep.team}Hero`];
  if (ally.alive && resolveAlliedHeroCollision(creep, ally, x, y, state.trees)) {
    creep.pathDestination = null;
  }
}

export function respawnHero(hero, point, time) {
  hero.respawnedAt = time;
  hero.holdPosition = hero.directionalMove = false;
  hero.joystick = null;
  hero.respawnTimer = 0;
  hero.alive = true;
  hero.hp = hero.maxHp;
  hero.mana = hero.maxMana;
  hero.x = hero.targetX = point.x;
  hero.y = hero.targetY = point.y;
  hero.angle = hero.spawnAngle;
}

function kill(state, unit, killer) {
  unit.hp = 0;
  unit.alive = false;
  if (isStructure(unit) && unit.structure !== 'Ancient') {
    queueVisual(state, 'structure_destroyed', unit, { radius: unit.radius });
  } else addItemEffect(state, unit.type === 'hero' ? 'souls' : unit.structure === 'Ancient' ? 'ancient_collapse' : 'death', unit, false);
  setAttackTarget(unit);
  unit.windupRemaining = null;
  unit.cooldownRemaining = 0;
  releaseDismemberTarget(state, unit);
  if (unit.type === 'hero') interruptChannels(state, unit);
  unit.modifiers = {};
  if (unit.type === 'courier') {
    unit.status = 'dead';
    unit.fetchAtBase = false;
    unit.respawnTimer = COURIER_RESPAWN_TIME;
    if (killer?.team !== unit.team && (killer?.type === 'hero' || killer?.type === 'tower')) {
      const recipient = killer.type === 'hero' ? killer : state.entities[`${killer.team}Hero`];
      awardGold(state, recipient, COURIER_BOUNTY);
      addCombatText(state, unit, `+${COURIER_BOUNTY}`, 'gold', 42);
    }
    return;
  }
  if (unit.type === 'hero') {
    if (isPudge(unit)) queueSound(state, 'pudge_death', unit);
    syncAttackCooldown(unit);
    state.matchStats[unit.team].deaths++;
    unit.respawnTimer = state.mode === 'sandbox' ? SANDBOX_RESPAWN_TIME : HERO_RESPAWN_TIME;
    clearPath(unit);
    unit.dismemberOrder = null;
    unit.faceTarget = null;
    unit.runeTargetId = null;
    unit.wardOrder = null;
    unit.treeOrder = null;
    unit.itemOrder = null;
    unit.lastSeenAttackPoint = null;
    unit.revealUntil = null;
    loseSoulsOnDeath(state, unit);
    if (killer && killer.team !== unit.team && killer.team in state.score) {
      state.score[killer.team]++;
      const type = state.score.radiant + state.score.dire === 1 ? 'first_blood' : 'hero_kill';
      recordMatchEvent(state, type, killer.team, unit.id);
      queueSound(state, 'kill', { team: killer.team, x: unit.x, y: unit.y }, true);
      gainSouls(killer, NECROMASTERY.heroSouls, state, unit);
      if (killer.type === 'hero') {
        if (isPudge(killer)) gainGraftFlesh(killer);
        awardGold(state, killer, HERO_KILL_GOLD);
        addCombatText(state, unit, `+${HERO_KILL_GOLD}`, 'gold', 42);
      }
    }
  }
  if (isStructure(unit)) {
    const opponent = unit.team === 'radiant' ? 'dire' : 'radiant';
    recordMatchEvent(state, 'tower_destroyed', opponent, unit.id);
    queueSound(state, 'tower_destroyed', { team: opponent, x: unit.x, y: unit.y }, true);
  }
  unit.attackMove = false;
  if (unit === state.hero) state.attackMove = false;
  if (unit.type === 'creep' || unit.type === 'neutral') rewardCreepDeath(state, unit, killer);
  else checkMatchResult(state);
}

function updateHealth(state, unit, dt) {
  if (unit.alive && unit.hp <= 0) {
    kill(state, unit);
    return;
  }
  if (isStructure(unit)) {
    updateStructureHealth(state, unit, dt);
    return;
  }
  if (unit.type === 'neutral') return;
  const base = state.map.bases.find(({ faction }) => faction === unit.team);
  if (unit.type !== 'hero') {
    if (unit.alive && unit.modifiers.basilius) restoreMana(unit, unit.modifiers.basilius.manaRegen * dt);
    if (unit.alive && unit.hp < unit.maxHp && distanceBetween(unit, base) <= state.map.fountainRadius) {
      unit.hp = Math.min(unit.maxHp, unit.hp + unit.maxHp * FOUNTAIN_REJUVENATION.hpRate * dt);
    }
    return;
  }
  if (!unit.alive) {
    unit.respawnTimer = Math.max(0, unit.respawnTimer - dt);
    if (unit.respawnTimer > EPSILON) return;
    respawnHero(unit, base, state.matchTime);
  }
  updateHeroRegeneration(unit, dt, distanceBetween(unit, base) <= state.map.fountainRadius);
}

function dealDamage(state, attacker, target, damage, minHp = 0) {
  if (!target.alive || target.modifiers?.cyclone) return;
  if (target.fortified || isStructureInvulnerable(state, target)) {
    if (target.fortified) target.fortifiedHitAt = state.matchTime;
    addCombatText(state, target, '0', 'damage');
    return;
  }
  if (isStructure(target)) {
    if (damage > 0) target.lastDamageAt = state.matchTime;
    damage = mitigateBackdoor(state, target, damage);
  }
  const heap = target.modifiers?.fleshHeap;
  if (heap) {
    damage = Math.max(0, damage - heap.block);
    if (damage <= EPSILON) return;
  }
  const shield = target.modifiers?.shield;
  if (shield && damage > 0) {
    const absorbed = Math.min(shield.barrier, damage);
    shield.barrier -= absorbed;
    damage -= absorbed;
    if (shield.barrier <= EPSILON) delete target.modifiers.shield;
    if (damage <= EPSILON) return;
  }
  if (minHp) damage = Math.min(damage, Math.max(0, target.hp - minHp));
  if (minHp && damage <= EPSILON) return;
  recordDamage(state, attacker, target, damage);
  target.hp -= damage;
  if (damage > 0) {
    target.hitAt = state.matchTime;
    aggroNeutralCamp(state, target, attacker, true);
  }
  if (damage > 0 && target.type === 'hero' && attacker
    && (attacker.type === 'creep' || isStructure(attacker)
      || (attacker.type === 'hero' && attacker.team !== target.team))) updateSellTimers(state, target, Infinity);
  delayBlinkOnDamage(state, target, attacker, damage);
  interruptRegeneration(target, attacker, damage);
  addCombatText(state, target, `-${Math.round(damage)}`, 'damage');
  defendAgainstHeroHit(state, attacker, target);
  if (target.hp <= 0) kill(state, target, attacker);
}

function dealMagicDamage(state, attacker, target, damage, minHp = 0) {
  if (!target.alive || isStructure(target) || target.modifiers?.cyclone) return 0;
  damage *= 1 + (attacker?.spellAmp ?? 0);
  const remaining = blockMagicDamage(state, target, damage, magicDamage(target, damage));
  if (remaining <= 0) return 0;
  const hp = target.hp;
  dealDamage(state, attacker, target, remaining, minHp);
  const dealt = hp - target.hp;
  if (attacker?.type === 'hero' && target.type === 'hero' && attacker.team !== target.team && dealt > 0) {
    state.matchStats[target.team].magicHeroDamageTaken += dealt;
  }
  if (isPudge(attacker) && attacker.alive && attacker.team !== target.team && dealt > 0) {
    const lifesteal = getTalentBonus(attacker, 'spellLifesteal');
    if (lifesteal) restoreHealth(attacker, dealt * lifesteal);
  }
  return dealt;
}

function dealAttackDamage(state, attacker, target) {
  const damage = attackDamageAgainst(attacker, target);
  dealDamage(state, attacker, target, physicalDamage(state, target, damage));
}

function impact(state, attackerId, target, attackDamage, isMiss, kind) {
  if (target.modifiers?.cyclone) return;
  const attacker = state.entities[attackerId];
  if (target.type === 'ward') {
    if (--target.hp <= 0) {
      target.alive = false;
      delete state.entities[target.id];
      addItemEffect(state, 'death', target, false);
    }
    return;
  }
  if (attacker?.type === 'hero') {
    queueSound(state, isMiss ? 'miss' : 'attack_hit', { team: attacker.team, x: target.x, y: target.y });
  }
  if (isMiss) {
    addCombatText(state, target, 'MISS', 'miss');
    return;
  }
  if (attacker?.type === 'fountain' && !target.fortified) {
    const stacks = target.modifiers.fountainSwipes?.stacks ?? 0;
    attackDamage += stacks * 3;
    target.modifiers.fountainSwipes = { stacks: stacks + 1, remaining: 5, duration: 5 };
  }
  const damage = physicalDamage(state, target, attackDamage);
  dealDamage(state, attacker, target, damage);
  if (kind && kind !== 'neutral_frost') queueVisual(state, 'projectile_impact', target, {
    kind, team: attacker?.team ?? target.team, unitId: target.id,
  });
  if (target.alive && !target.fortified && damage > 0 && kind === 'neutral_frost') {
    const timeFactor = getFrostAttackTimeFactor(target);
    target.modifiers.neutralFrost = { remaining: 1.5, duration: 1.5 };
    const change = getFrostAttackTimeFactor(target) / timeFactor;
    target.cooldownRemaining *= change;
    if (target.windupRemaining != null) target.windupRemaining *= change;
    addItemEffect(state, 'neutral_frost', target, false);
  }
}

function advanceProjectile(state, projectile, dt) {
  if (projectile.kind === 'blood_grenade') {
    const distance = Math.min(projectile.remainingDistance, projectile.speed * dt);
    projectile.x += Math.cos(projectile.angle) * distance;
    projectile.y += Math.sin(projectile.angle) * distance;
    projectile.remainingDistance -= distance;
    if (projectile.remainingDistance > EPSILON) return true;
    const spec = ITEMS.blood_grenade;
    addItemEffect(state, 'blood_grenade', projectile, false);
    const attacker = state.entities[projectile.attackerId];
    for (const target of state.units) {
      if (isStructure(target) || !isEnemy(attacker, target) || distanceBetween(projectile, target) > spec.radius) continue;
      dealMagicDamage(state, attacker, target, spec.damage);
      if (target.alive) target.modifiers.blood_grenade = {
        remaining: spec.duration, duration: spec.duration, slow: spec.slow, attackerId: attacker.id,
      };
    }
    return false;
  }
  const target = state.entities[projectile.targetId];
  if (!target?.alive || target.modifiers?.cyclone) return false;
  const dx = target.x - projectile.x;
  const dy = target.y - projectile.y;
  const distance = Math.hypot(dx, dy);
  const step = projectile.speed * dt;
  if (distance <= step + target.radius) {
    impact(state, projectile.attackerId, target, projectile.damage, projectile.isMiss, projectile.kind);
    return false;
  }
  projectile.angle = Math.atan2(dy, dx);
  projectile.x += dx / distance * step;
  projectile.y += dy / distance * step;
  return true;
}

function tickItemModifiers(state, unit, dt) {
  const cyclone = unit.modifiers.cyclone;
  if (cyclone) {
    cyclone.remaining = Math.max(0, cyclone.remaining - dt);
    if (cyclone.remaining <= EPSILON) {
      delete unit.modifiers.cyclone;
      if (cyclone.attackerId !== unit.id) {
        dealMagicDamage(state, state.entities[cyclone.attackerId], unit, ITEMS.cyclone.landingDamage);
      }
    }
  }
  const grenade = unit.modifiers.blood_grenade;
  if (grenade) {
    const before = grenade.remaining;
    grenade.remaining = Math.max(0, before - dt);
    if (grenade.remaining <= EPSILON) delete unit.modifiers.blood_grenade;
    const ticks = Math.ceil(before - EPSILON) - Math.ceil(grenade.remaining - EPSILON);
    if (ticks > 0) dealMagicDamage(state, state.entities[grenade.attackerId], unit, ITEMS.blood_grenade.dps * ticks);
  }
}

export function updateCombat(state, dt, random) {
  for (const text of state.combatTexts) text.age += dt;
  while (state.combatTexts[0]?.age >= COMBAT_TEXT_DURATION) state.combatTexts.shift();

  updateBasiliusAura(state);
  for (const unit of state.units) {
    if (unit.type === 'hero') {
      if (unit.modifiers.cyclone || unit.modifiers.fear || unit.modifiers.stun || isRestrained(unit)) {
        if (unit.casting || unit.tpChannel || unit.channelTargetId) interruptChannels(state, unit);
      }
      const { tpSlot } = unit;
      tpSlot.cooldown = tpSlot.cooldown > dt + EPSILON ? tpSlot.cooldown - dt : 0;
    }
    tickItemModifiers(state, unit, dt);
    const previousPoint = (unit.modifiers.feast || unit.modifiers.neutralFrost) && getAttackPoint(unit);
    const frostFactor = getFrostAttackTimeFactor(unit);
    const hadFeast = Boolean(unit.modifiers.feast);
    tickModifiers(unit, dt);
    const feastExpired = hadFeast && !unit.modifiers.feast;
    const frostExpired = frostFactor > 1 && !unit.modifiers.neutralFrost;
    if (feastExpired) syncAttackCooldown(unit);
    if (frostExpired) unit.cooldownRemaining /= frostFactor;
    if ((feastExpired || frostExpired) && previousPoint && unit.windupRemaining != null) {
      unit.windupRemaining *= getAttackPoint(unit) / previousPoint;
    }
    updateHealth(state, unit, dt);
    if (state.matchResult) return;
    if (unit.type === 'hero') updateItems(state, unit, dt);
  }
  for (let i = 0; i < state.projectiles.length;) {
    if (advanceProjectile(state, state.projectiles[i], dt)) i++;
    else state.projectiles.splice(i, 1);
    if (state.matchResult) return;
  }

  updateAbilities(state, dt, dealMagicDamage, dealAttackDamage);
  if (state.matchResult) return;
  if (state.radiantHeroId === 'pudge' || state.direHeroId === 'pudge') {
    updatePudgeCombat(state, dt, dealDamage, dealMagicDamage, kill);
    if (state.matchResult) return;
  }
  updateNeutralAuras(state, dt);
  const attackNeutralTarget = (match, actor, target, elapsed) => aimAndAttack(match, actor, target, elapsed, random);
  for (const unit of state.units) {
    const wasChanneling = unit.tpChannel;
    if (unit.type === 'hero') advanceTp(state, unit, dt);
    if (!unit.alive || unit.modifiers.cyclone || isRestrained(unit) || unit.modifiers.stun) continue;
    if (unit.type === 'hero' && !unit.casting && !wasChanneling
      && (unit.team === 'radiant' || !state.sandbox.botFrozen)) updateHero(state, unit, dt, random);
    if (unit.type === 'creep') updateCreep(state, unit, dt, random);
    if (unit.type === 'neutral') updateNeutral(state, unit, dt, attackNeutralTarget, dealMagicDamage);
    if (unit.type === 'tower' || unit.type === 'fountain') {
      const target = chooseTowerTarget(state, unit);
      setAttackTarget(unit, target?.id);
      if (target) aimAndAttack(state, unit, target, dt, random);
    }
    if (state.matchResult) return;
    unit.cooldownRemaining = Math.max(0, unit.cooldownRemaining - dt);
  }
}
