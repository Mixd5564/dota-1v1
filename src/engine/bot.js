import { prepareCast } from './abilities.js';
import { isItemEnabled } from './config.js';
import { createBotEconomy } from './botEconomy.js';
import { createBotLane } from './botLane.js';
import { BOT_PROFILES } from './botProfiles.js';
import { createShadowFiendBot } from './botShadowFiend.js';
import { createBotMapPlan } from './botMapPlan.js';
import { CREEP_AGGRO_RANGE } from './creeps.js';
import { isPudge } from './heroes/pudge.js';
import { createPudgeBotSkills, visibleIncomingHook } from './heroes/pudgeBot.js';
import { getPudgeAbilityStats, isRestrained } from './heroes/pudgeCombat.js';
import { ITEMS } from './items.js';
import { buildPath, getElevation, laneToWorld, worldToLane } from './map.js';
import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { inRange } from './targeting.js';
import { TALENT_TIERS } from './talents.js';
import { createBotVision } from './vision.js';
import { hasBackdoor, isStructureInvulnerable } from './structures.js';

const RAZES = ['Q', 'W', 'E'];
const POSITION_TOLERANCE = 20;

function headingTo(hero, target) {
  return Math.atan2(target.y - hero.y, target.x - hero.x);
}

function razeCenter(hero, angle, cast) {
  return {
    x: hero.x + Math.cos(angle) * cast.distance,
    y: hero.y + Math.sin(angle) * cast.distance,
  };
}

export function createBot(engine, team = 'dire') {
  const { state } = engine;
  const enemyTeam = team === 'dire' ? 'radiant' : 'dire';
  const side = team === 'dire' ? 1 : -1;
  const along = ({ x, y }) => worldToLane(x, y).along * side;
  const lanePoint = (distance, across = 0) => laneToWorld(distance * side, across * side);
  const hero = state.entities[team + 'Hero'];
  const rivalId = enemyTeam + 'Hero';
  const enemyT1 = state.entities[enemyTeam + 'T1'];
  const enemyFountain = state.entities[enemyTeam + 'Fountain'];
  const fountain = state.map.bases.find(({ faction }) => faction === team);
  const highGround = state.map[team + 'Stairs'].highAlong * side;
  const enemyLimit = along(enemyFountain) + enemyFountain.attackRange + 42;
  const safe = (unit) => along(unit) >= enemyLimit;
  const hostileTowers = state.map.towers.filter(({ faction }) => faction === enemyTeam)
    .map(({ id }) => state.entities[id]);
  const canAdvance = (point) => safe(point) && hostileTowers.every((tower) =>
    !tower.alive || !inRange(tower, point)
    || state.creeps.some((creep) => creep.alive && creep.team === team && inRange(tower, creep)));
  const vision = createBotVision(state, team);
  const front = (faction) => ['T1', 'T2', 'T3', 'T4Left', 'T4Right', 'Ancient']
    .map((kind) => state.entities[faction + kind]).find((building) => vision.unit(building) && building.alive);
  const { botDifficulty } = state;
  const profile = BOT_PROFILES[botDifficulty];
  const easy = botDifficulty === 'easy';
  const unfair = profile.elite;
  const hard = profile.advanced;
  const economy = createBotEconomy(engine, hero, fountain, vision, profile);
  const pudge = isPudge(hero) ? createPudgeBotSkills(engine, hero, safe, canAdvance, vision, profile) : null;
  const shadowFiend = pudge ? null : createShadowFiendBot(engine, hero, vision, profile);
  const counterPudge = !easy && !pudge && state[enemyTeam + 'HeroId'] === 'pudge';
  const plan = createBotMapPlan(state, hero, vision, moveTo, profile);
  const farm = createBotLane(state, hero, vision, profile);
  let usedGlyph = false;
  let nextThink = 0;
  let retreatingToFountain = false;
  let nextStrafeAt = -Infinity, stepSide = 1, dodgeUntil = -Infinity;
  let observed, recentPosition, stalledFor = 0, avoidUntil = -Infinity;

  function lanePosition(allies, enemies) {
    const allyFront = Math.min(...allies.map(along));
    const enemyFront = Math.max(...enemies.map(along));
    const clash = Number.isFinite(allyFront) && Number.isFinite(enemyFront) && Math.abs(allyFront - enemyFront) <= 320;
    return lanePoint(clash ? Math.max(along(enemyT1) + 60,
      (allyFront + enemyFront) / 2 + (pudge ? 52 : 175)) : highGround);
  }

  function moveTo(point, tolerance = POSITION_TOLERANCE) {
    if (!safe(point)) point = lanePoint(enemyLimit);
    if (distanceBetween(hero, point) <= tolerance) {
      if (hero.waypoints.length || hero.attackTargetId || hero.faceTarget || hero.casting) {
        engine.issueStopCommand(hero.id);
      }
    } else if (!hero.waypoints.length || Math.hypot(hero.targetX - point.x, hero.targetY - point.y) > tolerance) {
      engine.issueMoveCommand(point.x, point.y, hero.id);
    }
  }

  function attack(target, deny) {
    if (hero.attackTargetId !== target.id) engine.issueAttackCommand(target.id, deny, hero.id);
  }

  function strafe(rival, anchor) {
    if (state.matchTime < nextStrafeAt) return true;
    const facing = rival?.angle ?? hero.spawnAngle;
    stepSide *= -1;
    nextStrafeAt = state.matchTime + profile.think * 3;
    const heading = facing + stepSide * Math.PI / 2;
    const distance = rival ? distanceBetween(hero, rival) : Infinity;
    const spacing = distance < 190 ? profile.stride * .48 : distance > 310 && rival ? -24 : 0;
    const away = rival ? headingTo(rival, hero) : 0;
    const point = {
      x: anchor.x + Math.cos(heading) * profile.stride + Math.cos(away) * spacing,
      y: anchor.y + Math.sin(heading) * profile.stride + Math.sin(away) * spacing,
    };
    if (getElevation(point.x, point.y) < getElevation(hero.x, hero.y) && !rival) return false;
    moveTo(point, 11);
    return true;
  }

  function dodgeRaze(rival) {
    const cast = rival.casting;
    if (easy || isPudge(rival) || !RAZES.includes(cast?.slot)) return false;
    const center = razeCenter(rival, cast.angle, cast);
    if (distanceBetween(hero, center) > cast.radius + 22) return false;
    if (cast.castPoint - cast.remaining + 1e-8 < profile.dodge) return true;
    const angleAway = headingTo(center, hero);
    let best, bestScore = -Infinity;
    for (const angle of [cast.angle + Math.PI / 2, cast.angle - Math.PI / 2, cast.angle + Math.PI,
      cast.angle, cast.angle + Math.PI / 4, cast.angle - Math.PI / 4, angleAway]) {
      const target = { x: hero.x + Math.cos(angle) * 145, y: hero.y + Math.sin(angle) * 145 };
      if (!safe(target)) continue;
      const firstStep = buildPath(hero.x, hero.y, target.x, target.y, hero.radius)[0];
      if (!firstStep) continue;
      const direction = headingTo(hero, firstStep);
      const delta = direction - hero.angle;
      const turnTime = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) / hero.turnRate;
      const travel = Math.min(distanceBetween(hero, firstStep),
        Math.max(0, cast.remaining - turnTime) * toWorldSpeed(getMoveSpeed(hero)));
      const reach = { x: hero.x + Math.cos(direction) * travel, y: hero.y + Math.sin(direction) * travel };
      const score = distanceBetween(center, reach) + getElevation(reach.x, reach.y) * 6;
      if (score > bestScore) {
        best = target;
        bestScore = score;
      }
    }
    if (!best) return false;
    engine.useItem(hero.id, economy.activeSlot('phase_boots'));
    if (unfair && bestScore < cast.radius
      && engine.issueBlinkCommand(economy.activeSlot('blink_dagger'), best.x, best.y, hero.id)) return true;
    moveTo(best, 8);
    dodgeUntil = state.matchTime + cast.remaining + .07;
    return true;
  }

  function usePositionItems(rival, rivalNearby, underTower, retreating) {
    if (!hard) return false;
    if (retreating) {
      engine.useItem(hero.id, economy.activeSlot('phase_boots'));
      const distance = distanceBetween(hero, fountain);
      if (distance > 450) {
        const angle = headingTo(hero, fountain);
        if (engine.issueBlinkCommand(economy.activeSlot('blink_dagger'),
          hero.x + Math.cos(angle) * 560, hero.y + Math.sin(angle) * 560, hero.id)) return true;
      }
      if (rivalNearby && distanceBetween(hero, rival) < 225
        && engine.issueCycloneCommand(economy.activeSlot('cyclone'), rival.id, hero.id)) return true;
      return !underTower && !rivalNearby && distance > 660 && engine.issueTpToFountain(hero.id);
    }
    const cyclone = rival?.modifiers.cyclone;
    if (cyclone?.attackerId === hero.id && hero.souls >= 5) {
      const cast = prepareCast(hero, 'R');
      if (!cast) return false;
      const distance = distanceBetween(hero, rival);
      if (distance > 115) moveTo(rival, 95);
      else if (cyclone.remaining <= cast.castPoint + distance / 420 + .14) return engine.castAbility(hero.id, 'R');
      return true;
    }
    if (!rivalNearby || underTower || hero.souls < 6) return false;
    const cycloneSlot = economy.activeSlot('cyclone');
    const cast = prepareCast(hero, 'R');
    if (!cast || cycloneSlot < 0 || hero.mana < cast.mana + ITEMS.cyclone.manaCost) return false;
    if (unfair && distanceBetween(hero, rival) > ITEMS.cyclone.range && rival.hp < rival.maxHp * .72) {
      const angle = headingTo(hero, rival);
      const point = { x: rival.x - Math.cos(angle) * 96, y: rival.y - Math.sin(angle) * 96 };
      return canAdvance(point) && engine.issueBlinkCommand(economy.activeSlot('blink_dagger'), point.x, point.y, hero.id);
    }
    return (rival.hp < rival.maxHp * .65 || rival.casting?.slot === 'R')
      && engine.issueCycloneCommand(cycloneSlot, rival.id, hero.id);
  }

  function levelAbilities() {
    while (hero.skillPoints > 0) {
      const choices = hard ? ['right', 'left', 'right', 'left'] : easy ? ['left', 'right', 'left', 'right']
        : ['left', 'left', 'right', 'right'];
      if (TALENT_TIERS.some(({ level }, index) => {
        const preferred = choices[index];
        return engine.learnTalent(hero.id, level, preferred)
          || engine.learnTalent(hero.id, level, preferred === 'left' ? 'right' : 'left');
      })) continue;
      if (pudge) {
        if (['dismember', 'meat_hook', 'rot', 'flesh_heap'].some((key) => engine.levelUpAbility(hero.id, key))) continue;
        break;
      }
      if (engine.levelUpAbility(hero.id, 'raze')) continue;
      if (engine.levelUpAbility(hero.id, 'requiem')) continue;
      if (engine.levelUpAbility(hero.id, 'feast')) continue;
      if (!engine.levelUpAbility(hero.id, 'presence')) break;
    }
  }

  function blockFirstWave(allies) {
    if (!hard || state.matchTime < 0 || state.matchTime > 13 || state.waveCount !== 1) return false;
    const lead = allies.filter((unit) => unit.kind === 'melee' && unit.laneState === 'march')
      .sort((a, b) => along(a) - along(b))[0];
    if (!lead || along(lead) < highGround + 270 || Math.abs(along(lead) - along(hero)) > 240) return false;
    const offset = worldToLane(lead.x, lead.y).across * side;
    const gap = hero.radius + lead.radius;
    moveTo(lanePoint(along(lead) - gap + 6, offset), 8);
    return true;
  }

  return {
    resetOrders() {
      retreatingToFountain = false;
      nextThink = 0;
      nextStrafeAt = dodgeUntil = -Infinity;
      observed = null;
      recentPosition = null;
      stalledFor = 0;
      avoidUntil = -Infinity;
      plan.reset();
    },
    shiftClock(delta) {
      shadowFiend?.shiftClock(delta);
      farm.shiftClock(delta);
      nextStrafeAt += delta;
      dodgeUntil += delta;
      avoidUntil += delta;
      if (recentPosition) recentPosition.time += delta;
      if (observed) observed.time += delta;
      economy.shiftClock(delta);
      pudge?.shiftClock(delta);
    },
    update(dt) {
      if (state.sandbox.botFrozen) return;
      const ownT1 = state.entities[team + 'T1'];
      const ownTower = state.winCondition === 'ancient' ? front(team) ?? ownT1 : ownT1;
      if (hard && !usedGlyph && ownTower.alive && ownTower.hp < ownTower.maxHp * 0.35
        && state.matchTime - ownTower.lastDamageAt <= 1) {
        usedGlyph = engine.triggerGlyph(ownTower.team);
      }
      nextThink -= dt;
      if (nextThink > 1e-8 || !hero.alive || hero.hp <= 0 || hero.modifiers.cyclone) return;
      nextThink = profile.think;
      if (hero.modifiers.fear || hero.tpChannel || isRestrained(hero)) return;
      levelAbilities();
      if (!safe(hero)) {
        moveTo(lanePoint(enemyLimit + 64));
        return;
      }

      const health = hero.hp / hero.maxHp;
      const traveling = hero.waypoints.length && !hero.casting && !hero.windupRemaining
        && Math.hypot(hero.targetX - hero.x, hero.targetY - hero.y) > 24;
      if (traveling && recentPosition && distanceBetween(hero, recentPosition) < .7) {
        stalledFor += state.matchTime - recentPosition.time;
      } else stalledFor = 0;
      recentPosition = { x: hero.x, y: hero.y, time: state.matchTime };
      if (hero.casting && health >= 0.12) {
        pudge?.rot(null, health, true);
        return;
      }
      if (health < 0.26) retreatingToFountain = true;
      const tower = hostileTowers.find((unit) => unit.alive && inRange(unit, hero) && vision.unit(unit));
      const underTower = Boolean(tower);
      const opponent = vision.entity(rivalId);
      const seen = opponent?.alive && safe(opponent) ? opponent : null;
      const rival = seen && !seen.modifiers.cyclone ? seen : null;
      const rivalNearby = rival && distanceBetween(hero, rival) <= 430;
      const sampleTime = state.matchTime - (observed?.time ?? state.matchTime);
      const velocity = rival && sampleTime > 0 && sampleTime < .8 && distanceBetween(rival, observed) < 280 * sampleTime
        ? { x: (rival.x - observed.x) / sampleTime, y: (rival.y - observed.y) / sampleTime } : null;
      const turning = rival && observed && Math.cos(observed.angle - rival.angle) < .91;
      observed = rival ? { x: rival.x, y: rival.y, angle: rival.angle, time: state.matchTime } : null;
      if (retreatingToFountain) pudge?.rot(null, health);
      economy.update(health, underTower || rivalNearby, seen);
      if (!retreatingToFountain && state.matchTime < dodgeUntil) return;
      const incoming = !easy && state[enemyTeam + 'HeroId'] === 'pudge' && visibleIncomingHook(state, hero, rivalId, vision);
      if (incoming) {
        const angle = incoming.angle + stepSide * Math.PI / 2;
        moveTo({ x: hero.x + Math.cos(angle) * profile.stride, y: hero.y + Math.sin(angle) * profile.stride }, 8);
        dodgeUntil = state.matchTime + profile.think * 3 * .65;
        return;
      }
      if (!retreatingToFountain && rival && dodgeRaze(rival)) return;
      if (hero.treeOrder && !underTower && !retreatingToFountain && stalledFor < 1.4) return;
      if (economy.recoverWithTree(health, underTower || Boolean(rivalNearby) || retreatingToFountain)) return;
      if (retreatingToFountain) {
        const atFountain = distanceBetween(hero, fountain) <= state.map.fountainRadius;
        if (!atFountain || health < 0.82 || hero.mana < hero.maxMana * 0.65) {
          if (hard && !atFountain && !underTower && health > 0.14 && rivalNearby
            && (pudge ? pudge.attack(rival, health, true, velocity) : shadowFiend.use([], rival, { retreat: true, velocity }))) return;
          if (!atFountain && usePositionItems(rival, rivalNearby, underTower, true)) return;
          moveTo(atFountain ? hero : fountain);
          return;
        }
        retreatingToFountain = false;
      }

      const allies = state.creeps.filter((creep) => creep.alive && creep.team === hero.team);
      if (!rivalNearby && blockFirstWave(allies)) return;
      if (tower && (tower.attackTargetId === hero.id || !allies.some((creep) => inRange(tower, creep)))) {
        pudge?.rot(null, health);
        const decoy = hard && tower.attackTargetId === hero.id && allies.find((creep) => inRange(tower, creep));
        if (decoy) engine.issueAttackCommand(decoy.id, true, hero.id, { showMarker: false });
        moveTo(lanePoint(along(tower) + tower.attackRange + 48));
        return;
      }
      if (stalledFor > 1.4 && !underTower) {
        stalledFor = 0;
        if (economy.cutPathTree()) return;
        const { along: distance, across } = worldToLane(hero.x, hero.y);
        stepSide *= -1;
        moveTo(lanePoint(distance * side + 38, across * side + stepSide * 95), 12);
        avoidUntil = state.matchTime + .45;
        return;
      }
      if (state.matchTime < avoidUntil) return;

      const enemies = state.creeps.filter((creep) => creep.team !== team && vision.unit(creep) && creep.alive && safe(creep));
      if (!pudge && seen && usePositionItems(seen, rivalNearby, underTower, false)) return;
      if (counterPudge && !unfair && rivalNearby && distanceBetween(hero, rival) < getPudgeAbilityStats(rival, 'W').radius + 38) {
        const angle = headingTo(rival, hero);
        const cover = allies.find((creep) => distanceBetween(creep, rival) < distanceBetween(hero, rival)
          && distanceBetween(creep, hero) < 240);
        const point = cover ?? hero;
        moveTo({ x: point.x + Math.cos(angle) * 115, y: point.y + Math.sin(angle) * 115 }, 12);
        return;
      }
      if (hero.windupRemaining != null && hero.attackTargetId) return;
      const urgent = ownTower.alive && enemies.some((creep) => distanceBetween(creep, ownTower) < 455);
      if (!underTower && health > .45 && !urgent) {
        const rune = plan.visibleRune();
        if (rune && (easy ? distanceBetween(hero, rune) < 180 : distanceBetween(hero, rune) < 740 || !rivalNearby)) {
          pudge?.rot(null, health);
          if (!pudge?.hookRune(rune) && hero.runeTargetId !== rune.id) engine.issueRuneCommand(rune.id, hero.id);
          return;
        }
        if (!easy && plan.scoutRune()) { pudge?.rot(null, health); return; }
      }
      const previousTarget = state.entities[hero.attackTargetId];
      const fightingNeutral = previousTarget?.type === 'neutral' && vision.unit(previousTarget) && previousTarget.alive;
      const lastHit = farm.lastHit(enemies);
      const threat = rival && (distanceBetween(hero, rival) < 210 || rival.hp / rival.maxHp < (unfair ? .55 : .32));
      if (pudge && (!lastHit || threat || !hard) && (!fightingNeutral || rival)
        && pudge.attack(rival, health, false, velocity)) return;
      if ((!lastHit || threat || unfair && lastHit.kind === 'ranged')
        && shadowFiend?.use(enemies, rival, { push: plan.pushingForRune, velocity, lastHit })) return;
      if (lastHit) {
        attack(lastHit, false);
        return;
      }
      const deny = farm.deny(allies);
      if (deny) {
        attack(deny, true);
        return;
      }
      const lane = lanePosition(allies, enemies);
      if (economy.needsRendezvous) {
        pudge?.rot(null, health);
        moveTo(lanePoint(Math.max(highGround + 140, along(hero) + 115)), 24);
        return;
      }
      if (!easy && rivalNearby && getElevation(rival.x, rival.y) > getElevation(hero.x, hero.y)) {
        moveTo(lane);
        return;
      }
      if ((hard || pudge && !easy) && rivalNearby && along(hero) < highGround
        && state.matchTime >= hero.creepAggroReadyAt && enemies.filter((creep) =>
          creep.kind === 'melee' && distanceBetween(hero, creep) <= CREEP_AGGRO_RANGE).length >= 2) {
        engine.issueAttackCommand(rival.id, false, hero.id);
        moveTo(lanePoint(highGround + 30));
        return;
      }
      if (rival && !underTower && health > 0.4
        && distanceBetween(hero, rival) <= hero.attackRange + 60
        && enemies.filter((creep) => distanceBetween(hero, creep) <= 200).length < 3) {
        if ((hero.cooldownRemaining > hero.attackPoint + .05 || (hard && turning))
          && strafe(rival, hero)) return;
        attack(rival, false);
        return;
      }
      if (urgent && distanceBetween(hero, ownTower) > 400) {
        moveTo(ownTower, 170);
        return;
      }
      if (!rivalNearby && !urgent) {
        const objective = state.winCondition === 'ancient' ? front(enemyTeam)
          : vision.unit(enemyT1) && enemyT1.alive ? enemyT1 : null;
        if (objective && safe(objective) && !isStructureInvulnerable(state, objective)
          && allies.some((creep) => distanceBetween(creep, objective) < 430)) {
          if (!hasBackdoor(state, objective)) attack(objective, false);
          else moveTo(objective, hero.attackRange);
          return;
        }
        if (objective && state.winCondition === 'ancient' && objective !== enemyT1 && allies.length && !underTower) {
          const lead = Math.min(...allies.map(along));
          moveTo(lanePoint(Math.max(along(objective) + 315, lead + 160)));
          return;
        }
      }
      const laneThreat = enemies.some((creep) => along(creep) > highGround - 250);
      const waveApproaching = allies.some((creep) => along(creep) > highGround && along(creep) < highGround + 550);
      if (!underTower && !plan.pushingForRune && plan.farmCamp({
        urgent: urgent || laneThreat, waveApproaching, lane, health, rivalNearby,
      }, (targets) => {
        const [target] = targets;
        if (pudge) pudge.rot(target, health);
        else if (shadowFiend.use(targets, null, { push: true })) return;
        attack(target, false);
      })) return;
      if (fightingNeutral) pudge?.rot(null, health);
      const advance = enemies.filter((creep) => distanceBetween(hero, creep) < hero.attackRange + 115)
        .sort((a, b) => a.hp - b.hp)[0];
      if (advance && (plan.pushingForRune || urgent || !rivalNearby && enemies.length <= allies.length)
        && (pudge || hero.hp > hero.maxHp * .55)) {
        pudge?.rot(advance, health);
        attack(advance, false);
        return;
      }
      if (hard && !underTower) {
        if (hero.wardOrder) return;
        const slot = hero.inventory.findIndex((item) => (item?.id === 'observer_ward' || item?.id === 'ward_sentry')
          && item.charges > 0 && isItemEnabled(item));
        if (slot >= 0) {
          const ward = lanePoint(highGround + 65, 125);
          if (engine.issueWardCommand(slot, ward.x, ward.y, hero.id)) return;
        }
      }
      if (!rivalNearby && distanceBetween(hero, lane) > 54) moveTo(lane);
      else if ((!rivalNearby && hard) || !strafe(rivalNearby ? rival : null, rivalNearby ? hero : lane)) moveTo(lane);
    },
  };
}
