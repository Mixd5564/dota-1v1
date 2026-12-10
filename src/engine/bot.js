import { prepareCast } from './abilities.js';
import { createBotEconomy } from './botEconomy.js';
import { createBotLane } from './botLane.js';
import { BOT_PROFILES } from './botProfiles.js';
import { attackOrigin, canFinishSiegeSwing, effectiveHealth, inTowerZone, siegeScreen, survivesDive, TOWER_BUFFER, towerCanTank, waveThreat } from './botSafety.js';
import { createShadowFiendBot } from './botShadowFiend.js';
import { createBotMapPlan } from './botMapPlan.js';
import { CREEP_AGGRO_RANGE } from './creeps.js';
import { isPudge } from './heroes/pudge.js';
import { createPudgeBotSkills, visibleIncomingHook } from './heroes/pudgeBot.js';
import { canCastPudge, getPudgeAbilityStats, isRestrained } from './heroes/pudgeCombat.js';
import { buildPath, getElevation, laneToWorld, worldToLane } from './map.js';
import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { inRange } from './targeting.js';
import { TALENT_TIERS } from './talents.js';
import { createBotVision, hasLineOfSight } from './vision.js';
import { getWardPlacementRange } from './wards.js';
import { ITEMS } from './items.js';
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

export function createBot(engine, team = 'dire', botDifficulty = engine.state.botDifficulty) {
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
  const canAdvance = (point) => safe(point) && hostileTowers.every((tower) => !inTowerZone(tower, point));
  const vision = createBotVision(state, team);
  const front = (faction) => ['T1', 'T2', 'T3', 'T4Left', 'T4Right', 'Ancient']
    .map((kind) => state.entities[faction + kind]).find((building) => vision.unit(building) && building.alive);
  const profile = BOT_PROFILES[botDifficulty];
  const easy = botDifficulty === 'easy';
  const unfair = profile.elite;
  const hard = profile.advanced;
  const economy = createBotEconomy(engine, hero, fountain, vision, profile);
  const pudge = isPudge(hero) ? createPudgeBotSkills(engine, hero, safe, canAdvance, vision, profile) : null;
  const shadowFiend = pudge ? null : createShadowFiendBot(engine, hero, vision, profile);
  const counterPudge = !easy && !pudge && state[enemyTeam + 'HeroId'] === 'pudge';
  const plan = createBotMapPlan(state, hero, vision, moveTo, profile);
  const farm = createBotLane(state, hero, vision, pudge && botDifficulty === 'medium'
    ? { ...profile, farmPrediction: 2, farmReach: 150 } : profile);
  let usedGlyph = false;
  let nextThink = 0;
  let retreatingToFountain = false;
  let nextStrafeAt = -Infinity, stepSide = 1, dodgeUntil = -Infinity;
  let observed, sighting, recentPosition, stalledFor = 0, avoidUntil = -Infinity;
  let powerSpikeUntil = -Infinity;

  function lanePosition(allies, enemies) {
    const allyFront = Math.min(...allies.map(along));
    const enemyFront = Math.max(...enemies.map(along));
    const clash = Number.isFinite(allyFront) && Number.isFinite(enemyFront) && Math.abs(allyFront - enemyFront) <= 320;
    return lanePoint(clash ? Math.max(along(enemyT1) + 60,
      (allyFront + enemyFront) / 2 + (pudge ? 52 : 175)) : highGround);
  }

  function moveTo(point, tolerance = POSITION_TOLERANCE) {
    if (!safe(point)) point = lanePoint(enemyLimit);
    for (const tower of hostileTowers) {
      if (inTowerZone(tower, point)) point = lanePoint(along(tower) + tower.attackRange + TOWER_BUFFER + 20);
    }
    if (distanceBetween(hero, point) <= tolerance) {
      if (hero.waypoints.length || hero.attackTargetId || hero.faceTarget || hero.casting) {
        engine.issueStopCommand(hero.id);
      }
    } else if (hero.attackTargetId || hero.faceTarget || hero.casting || !hero.waypoints.length
      || Math.hypot(hero.targetX - point.x, hero.targetY - point.y) > tolerance) {
      engine.issueMoveCommand(point.x, point.y, hero.id);
    }
  }

  function attack(target, deny = false) {
    if (hero.attackTargetId !== target.id) engine.issueAttackCommand(target.id, deny, hero.id, { showMarker: false });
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
    if (pudge && hard) pudge.guard();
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

  function escapeWithItems(rival, rivalNearby, underTower) {
    if (!hard) return false;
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
        if (hard && hero.level >= 4 && !hero.abilities.flesh_heap
          && engine.levelUpAbility(hero.id, 'flesh_heap')) continue;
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

  function placeVisionWard(rival) {
    if (hero.wardOrder) return true;
    for (const id of ['observer_ward', 'ward_sentry']) {
      const slot = economy.activeSlot(id);
      if (slot < 0) continue;
      const sentry = id === 'ward_sentry';
      const range = getWardPlacementRange(id);
      const highGroundWard = lanePoint(highGround + 65, 125);
      const flankSpots = state.map.wardSpots.filter((site) => site.side === side);
      const sites = [highGroundWard, ...flankSpots, lanePoint(-highGround, 240), lanePoint(-highGround, -240)];
      sites.sort((a, b) => Number(distanceBetween(hero, a) > range) - Number(distanceBetween(hero, b) > range)
        || Number(a === highGroundWard) - Number(b === highGroundWard));
      for (const site of sites) {
        const distance = distanceBetween(hero, site);
        if (distance > range + 220 || !canAdvance(site)
          || rival && distanceBetween(rival, site) < 400
          || state.wards.some((ward) => ward.team === team && ward.sentry === sentry
            && distanceBetween(ward, site) < 405)) continue;
        const beyond = lanePoint(-highGround - 150, worldToLane(site.x, site.y).across * side);
        if (!sentry && site !== highGroundWard && vision.point(site) && vision.point(beyond)) continue;
        if (engine.issueWardCommand(slot, site.x, site.y, hero.id)) return true;
      }
    }
    return false;
  }

  return {
    resetOrders() {
      retreatingToFountain = false;
      nextThink = 0;
      nextStrafeAt = dodgeUntil = -Infinity;
      observed = null;
      sighting = null;
      powerSpikeUntil = -Infinity;
      pudge?.reset();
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
      if (sighting) sighting.time += delta;
      powerSpikeUntil += delta;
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
      if (hero.modifiers.fear || hero.modifiers.stun || hero.tpChannel || isRestrained(hero)) return;
      const hadUltimate = hero.abilities[pudge ? 'dismember' : 'requiem'];
      levelAbilities();
      if (!hadUltimate && hero.abilities[pudge ? 'dismember' : 'requiem']) powerSpikeUntil = state.matchTime + 32;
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
      const allies = state.creeps.filter((creep) => creep.alive && creep.team === team);
      const enemies = state.creeps.filter((creep) => creep.alive && creep.team === enemyTeam && safe(creep) && vision.unit(creep));
      const wave = waveThreat(state, hero, enemies, allies, along, ownT1);
      const tower = hostileTowers.find((unit) => inTowerZone(unit, hero));
      const opponent = vision.entity(rivalId);
      const seen = opponent?.alive && safe(opponent) ? opponent : null;
      const rival = seen && !seen.modifiers.cyclone ? seen : null;
      const rivalNearby = rival && distanceBetween(hero, rival) < 430;
      const sampleTime = state.matchTime - (observed?.time ?? state.matchTime);
      const velocity = rival && sampleTime > 0 && sampleTime < .8
        && distanceBetween(rival, observed) < (toWorldSpeed(getMoveSpeed(rival)) * 1.65 + 40) * sampleTime
        ? { x: (rival.x - observed.x) / sampleTime, y: (rival.y - observed.y) / sampleTime } : null;
      observed = rival ? { x: rival.x, y: rival.y, time: state.matchTime } : null;
      if (opponent?.alive) sighting = { x: opponent.x, y: opponent.y, time: state.matchTime, health: opponent.hp / opponent.maxHp };
      const enemyHitRange = rival ? Math.max(rival.attackRange, isPudge(rival) ? 210 : 435) : 0;
      const exposed = Boolean(tower || rival && distanceBetween(hero, rival) < enemyHitRange + 35);
      const recoveryRisk = Boolean(tower || rival && distanceBetween(hero, rival)
        < (isPudge(rival) ? getPudgeAbilityStats(rival, 'Q').range + 60 : 550)
        && hasLineOfSight(rival, hero, state));

      const dead = !state.entities[rivalId].alive;
      const offLane = (point) => Math.abs(worldToLane(point.x, point.y).across) > (hard ? 190 : 275);
      const left = sighting && (offLane(sighting) || along(sighting) < along(enemyT1) - 145
        || hard && sighting.health < .21 && (!opponent || velocity && along({
          x: rival.x + velocity.x, y: rival.y + velocity.y,
        }) < along(rival) - 25));
      const finish = hard && enemyT1.hp < enemyT1.maxHp * .19;
      const defenderFar = !rival || distanceBetween(rival, attackOrigin(hero, enemyT1)) > enemyHitRange + 100;
      const pushWindow = enemyT1.alive && (dead || !easy && (left
        || hard && !opponent && allies.some((creep) => along(creep) < highGround - 150)
          && (!sighting || state.matchTime - sighting.time > 2)
        || finish && defenderFar));
      const screen = enemyT1.alive && (siegeScreen(state, hero, enemyT1, allies, hard)
        || pudge && pushWindow && defenderFar && canFinishSiegeSwing(state, hero, enemyT1));
      const siege = pushWindow && screen && !wave.kite && health > .45 && defenderFar
        && !isStructureInvulnerable(state, enemyT1) && !hasBackdoor(state, enemyT1);

      function canFarm(target, deny = false) {
        const point = attackOrigin(hero, target);
        return hostileTowers.every((unit) => !inTowerZone(unit, point)
          || !deny && (unit === enemyT1 ? screen && defenderFar : towerCanTank(state, hero, unit)));
      }

      const lastHit = farm.lastHit(enemies, (creep) => canFarm(creep));
      const protectedTower = rival && hostileTowers.find((unit) => inTowerZone(unit, rival));
      const punish = rival && !tower && !protectedTower && !wave.kite && wave.aggroedEnemyCreeps.length < 2;
      const deepSiege = tower && tower !== enemyT1 && !enemyT1.alive && state.winCondition === 'ancient'
        && !rivalNearby && !isStructureInvulnerable(state, tower) && !hasBackdoor(state, tower)
        && towerCanTank(state, hero, tower);
      economy.update(health, exposed, seen, punish && !lastHit && !hero.casting, recoveryRisk);
      if (pudge && hard && (wave.incomingDamage > 38 || rival?.casting && inRange(rival, hero))) pudge.guard();
      const lethalStacks = pudge && hard && rival && !isPudge(rival)
        && hero.modifiers.razeStack?.stacks >= 2 && distanceBetween(hero, rival) < 510;
      if (health < (lethalStacks ? .39 : .26)) retreatingToFountain = true;

      let commit = false;
      let chasePoint;
      const powerRune = hero.modifiers.dd || hero.modifiers.haste || hero.modifiers.arcane;
      const keySlots = isPudge(rival) ? ['Q', 'R'] : ['Q', 'W', 'E', 'R'];
      const openings = keySlots.filter((slot) => rival?.abilityCooldowns[slot] > 2).length;
      const spike = powerRune || state.matchTime < powerSpikeUntil || openings >= 2;
      if (hard && rival && !retreatingToFountain && !wave.kite && distanceBetween(hero, rival) < hero.attackRange + 160) {
        const destination = attackOrigin(hero, rival);
        const estimate = (pudge ?? shadowFiend).burst(rival, velocity);
        commit = estimate.damage > effectiveHealth(rival, estimate.elapsed) + (spike && health > .54 ? -15 : 35);
        const pathTower = tower ?? hostileTowers.find((unit) => inTowerZone(unit, destination));
        if (pathTower || protectedTower) {
          const controlled = rival.modifiers.stun?.remaining ?? rival.modifiers.dismembered?.remaining ?? 0;
          commit &&= controlled >= estimate.elapsed + .1
            && (!pathTower || survivesDive(state, hero, pathTower, destination, estimate.elapsed, wave.incomingDamage));
        }
        if (!commit && !pathTower && !protectedTower && (!velocity || Math.hypot(velocity.x, velocity.y) < 75)
          && distanceBetween(hero, destination) > 16 && distanceBetween(hero, destination) < 135 && health > .48) {
          const close = (pudge ?? shadowFiend).burst(rival, velocity, destination);
          const travel = distanceBetween(hero, destination) / toWorldSpeed(getMoveSpeed(hero));
          if (close.damage > effectiveHealth(rival, close.elapsed + travel) + 55) chasePoint = destination;
        }
      }

      // Cancel windups and casts first when the tower changes target or a wave has no screen.
      if (tower && (tower.attackTargetId === hero.id || (tower === enemyT1
        ? !screen || !defenderFar || !lastHit && !siege : !commit && !deepSiege && !towerCanTank(state, hero, tower)))) {
        pudge?.rot(null, health);
        const decoy = allies.find((creep) => inRange(tower, creep));
        if (decoy && tower.attackTargetId === hero.id) engine.issueAttackCommand(decoy.id, true, hero.id, { showMarker: false });
        moveTo(lanePoint(along(tower) + tower.attackRange + TOWER_BUFFER + 24));
        return;
      }
      if (shadowFiend?.cancelMiss(rival, velocity)) return;
      if (pudge?.finishHook(rival, velocity, !tower && !wave.kite && !retreatingToFountain)) return;
      if (wave.kite && !retreatingToFountain) {
        const danger = wave.incomingDamage > Math.max(35, hero.hp * .09);
        pudge?.rot(null, health);
        if (!danger && hero.casting && shadowFiend) return;
        if (!danger && lastHit && inRange(hero, lastHit) && wave.aggroedEnemyCreeps.every((creep) => !inRange(creep, hero))) {
          attack(lastHit);
          return;
        }
        if (!danger && !hero.casting && shadowFiend?.use(enemies, null, { push: plan.pushingForRune, lastHit })) return;
        if (wave.screened && wave.aggroedEnemyCreeps.length) {
          const ally = allies.find((creep) => distanceBetween(hero, creep) < 260);
          if (ally) engine.issueAttackCommand(ally.id, true, hero.id, { showMarker: false });
        }
        const { across } = worldToLane(hero.x, hero.y);
        const back = ownT1.alive ? Math.min(along(ownT1) + 125, along(hero) + (danger ? 190 : 130)) : along(hero) + 165;
        moveTo(lanePoint(Math.max(along(hero) + 45, back), Math.max(-65, Math.min(65, across * side))), 12);
        return;
      }
      if (hero.casting && health >= .12) {
        pudge?.rot(null, health, true);
        return;
      }
      if (!retreatingToFountain && state.matchTime < dodgeUntil) return;
      const incoming = !easy && state[enemyTeam + 'HeroId'] === 'pudge' && visibleIncomingHook(state, hero, rivalId, vision);
      if (incoming) {
        const lateral = (hero.x - incoming.x) * -Math.sin(incoming.angle) + (hero.y - incoming.y) * Math.cos(incoming.angle);
        const angle = incoming.angle + (Math.sign(lateral) || stepSide) * Math.PI / 2;
        moveTo({ x: hero.x + Math.cos(angle) * profile.stride, y: hero.y + Math.sin(angle) * profile.stride }, 8);
        dodgeUntil = state.matchTime + profile.think * 1.95;
        return;
      }
      if (!retreatingToFountain && rival && dodgeRaze(rival)) return;
      if (hero.treeOrder && !tower && !retreatingToFountain && stalledFor < 1.4 && !lastHit) return;
      if ((!lastHit || retreatingToFountain) && economy.recoverWithTree(health, exposed || retreatingToFountain)) return;
      if (retreatingToFountain) {
        pudge?.rot(null, health);
        const atFountain = distanceBetween(hero, fountain) <= state.map.fountainRadius;
        if (!atFountain || hero.hp < hero.maxHp * .82 || hero.mana < hero.maxMana * .65) {
          if (!atFountain && escapeWithItems(rival, rivalNearby, Boolean(tower))) return;
          moveTo(atFountain ? hero : fountain);
          return;
        }
        retreatingToFountain = false;
      }

      if (economy.shouldRecover && recoveryRisk) {
        pudge?.rot(null, health);
        moveTo(lanePoint(Math.max(highGround + 140, along(hero) + 160)));
        return;
      }
      if (!rivalNearby && blockFirstWave(allies)) return;
      if (stalledFor > 1.4 && !tower) {
        stalledFor = 0;
        const { along: distance, across } = worldToLane(hero.x, hero.y);
        stepSide *= -1;
        moveTo(lanePoint(distance * side + 38, across * side + stepSide * 95), 12);
        avoidUntil = state.matchTime + .45;
        return;
      }
      if (state.matchTime < avoidUntil) return;

      const lift = opponent?.modifiers.cyclone;
      const requiem = hard && shadowFiend && hero.souls >= 5 && prepareCast(hero, 'R');
      if (requiem && opponent?.alive && lift?.attackerId === hero.id && canAdvance(opponent)) {
        if (lift.remaining > requiem.castPoint - .035) moveTo(opponent, 22);
        else if (distanceBetween(hero, opponent) < 155) engine.castAbility(hero.id, 'R');
        return;
      }
      if (requiem && punish && (spike || commit) && distanceBetween(hero, rival) < ITEMS.cyclone.range
        && !rival.modifiers.hookPull && hero.mana >= requiem.mana + ITEMS.cyclone.manaCost
        && engine.issueCycloneCommand(economy.activeSlot('cyclone'), rival.id, hero.id)) return;
      if (pudge && punish && rival.modifiers.hookPull?.attackerId === hero.id
        && canCastPudge(state, hero, 'R') && distanceBetween(hero, rival) <= getPudgeAbilityStats(hero, 'R').range
        && pudge.attack(rival, health, false, velocity, true)) return;

      const previousTarget = state.entities[hero.attackTargetId];
      const windup = hero.windupRemaining != null && previousTarget?.alive;
      if (windup && previousTarget.type === 'creep' && previousTarget.team !== team && canFarm(previousTarget)
        && (!unfair || !lastHit || lastHit === previousTarget || hero.windupRemaining < .09)) return;
      if (commit && !tower && !protectedTower) {
        if (pudge?.attack(rival, health, false, velocity, true) || shadowFiend?.use([], rival, { velocity, commit: true })) return;
        if (inRange(hero, rival)) { attack(rival); return; }
      }
      const pushing = pushWindow || plan.pushingForRune;
      if (siege && (finish || !enemies.length || tower === enemyT1)) {
        pudge?.rot(null, health);
        shadowFiend?.siegeBuff();
        attack(enemyT1);
        return;
      }
      if (shadowFiend && (pushing || profile.advanced && lastHit?.kind === 'ranged')
        && shadowFiend.use(enemies, null, { push: pushing, lastHit })) return;
      if (lastHit) {
        pudge?.rot(null, health);
        attack(lastHit);
        return;
      }
      if (shadowFiend?.use(enemies, null, { push: pushing })) return;
      if (pudge?.farmWithRot(enemies.filter((creep) => canFarm(creep)), health)) return;
      const setup = farm.approaching(enemies, (creep) => canFarm(creep));
      if (pudge && unfair && !tower && !wave.unopposed) {
        const ranged = setup?.kind === 'ranged' ? setup : enemies.find((creep) => creep.kind === 'ranged'
          && creep.hp < creep.maxHp * .48 && distanceBetween(hero, creep) < 400);
        if (ranged && !inRange(hero, ranged) && pudge.secureRangedCreep(ranged)) return;
      }
      if (setup) {
        const point = attackOrigin(hero, setup);
        if (distanceBetween(hero, point) > 12) moveTo(point, 10);
        else if (hero.attackTargetId && !windup) engine.issueStopCommand(hero.id);
        return;
      }

      if (hard && punish && !pushWindow && health > .48) {
        const elevation = getElevation(hero.x, hero.y);
        const rivalElevation = getElevation(rival.x, rival.y);
        const distance = distanceBetween(hero, rival);
        const approach = attackOrigin(hero, rival);
        const safeHarass = (point) => canAdvance(point) && getElevation(point.x, point.y) >= rivalElevation
          && enemies.every((creep) => creep.kind !== 'melee' || distanceBetween(creep, point) > CREEP_AGGRO_RANGE + 24);
        if (!wave.unopposed && (rivalElevation <= elevation || distance < 240)) {
          if (shadowFiend?.use([], rival, { velocity }) || pudge?.attack(rival, health, false, velocity)) return;
          const followUp = shadowFiend?.followUp(rival, velocity, (point) =>
            getElevation(point.x, point.y) >= elevation && safeHarass(point) && hasLineOfSight({ ...hero, ...point }, rival, state));
          if (followUp) {
            moveTo(followUp, 8);
            return;
          }
          if (hero.cooldownRemaining <= hero.attackPoint + .05 && hero.projectileSpeed && safeHarass(approach)
            && distance <= hero.attackRange + 42 && (elevation > rivalElevation || distance < hero.attackRange - 30)) {
            attack(rival);
            return;
          }
        }
      }

      if (pudge && pushWindow && defenderFar && !tower && health > .5 && !wave.unopposed
        && !enemies.some((creep) => along(creep) > highGround - 250)
        && allies.some((creep) => along(creep) < along(enemyT1) + 620)) {
        const staging = lanePoint(along(enemyT1) + enemyT1.attackRange + TOWER_BUFFER + 12);
        if (!siege && distanceBetween(hero, staging) > 24) {
          moveTo(staging, 15);
          return;
        }
      }

      const deny = !tower && farm.deny(allies, (creep) => canFarm(creep, true));
      if (deny) {
        attack(deny, true);
        return;
      }
      const lane = lanePosition(allies, enemies);
      const meeting = economy.meetingPoint;
      if (meeting && distanceBetween(hero, meeting) > 60
        && (!pudge || !unfair || !enemies.some((creep) => distanceBetween(hero, creep) < 280))) {
        pudge?.rot(null, health);
        moveTo(meeting, 32);
        return;
      }
      const urgent = ownTower.alive && enemies.some((creep) => distanceBetween(creep, ownTower) < 435);
      if (!tower && health > .45 && !urgent && !pushWindow) {
        const rune = plan.visibleRune();
        if (rune && (easy ? distanceBetween(hero, rune) < 180 : distanceBetween(hero, rune) < 740 || !rivalNearby)) {
          pudge?.rot(null, health);
          if (!pudge?.hookRune(rune) && hero.runeTargetId !== rune.id) engine.issueRuneCommand(rune.id, hero.id);
          return;
        }
        if (!easy && plan.scoutRune()) { pudge?.rot(null, health); return; }
      }
      if (chasePoint) { moveTo(chasePoint, 10); return; }
      if (siege && !urgent) {
        pudge?.rot(null, health);
        shadowFiend?.siegeBuff();
        attack(enemyT1);
        return;
      }
      if (deepSiege) { attack(tower); return; }
      if (pudge && !easy && punish && rival.projectileSpeed && wave.screened
        && along(hero) < highGround - 10 && state.matchTime >= hero.creepAggroReadyAt
        && enemies.filter((creep) => creep.kind === 'melee'
          && distanceBetween(hero, creep) < CREEP_AGGRO_RANGE).length >= 2
        && (health < .77 || rival.attackTargetId === hero.id)
        && distanceBetween(hero, rival) < rival.attackRange + 55) {
        engine.issueAttackCommand(rival.id, false, hero.id, { showMarker: false });
        moveTo(lanePoint(highGround + 25), 10);
        return;
      }
      if (punish && health > .40) {
        if (pudge?.attack(rival, health, false, velocity) || shadowFiend?.use([], rival, { velocity })) return;
        if (hard && pudge && !pushWindow && !urgent && !setup && !inRange(hero, rival)
          && canCastPudge(state, hero, 'Q') && hasLineOfSight(rival, hero, state)) {
          const { along: distance, across } = worldToLane(hero.x, hero.y);
          const destinations = [-1, 1].map((direction) => lanePoint(
            Math.max(distance * side, highGround - 70), across * side + direction * 135));
          const forestEntrances = [-1, 1].map((direction) => lanePoint(highGround + 25, direction * 212));
          const flank = [...destinations, ...forestEntrances].find((point) => canAdvance(point)
            && distanceBetween(point, rival) < getPudgeAbilityStats(hero, 'Q').range
            && !hasLineOfSight(rival, point, state) && hasLineOfSight({ ...hero, ...point }, rival, state));
          if (flank) { moveTo(flank); return; }
        }
        if (inRange(hero, rival) && (distanceBetween(hero, rival) < hero.attackRange - 19 || windup)) {
          if (windup && previousTarget === rival) return;
          if (hero.cooldownRemaining > hero.attackPoint + .05 && strafe(rival, hero)) return;
          attack(rival);
          return;
        }
      }
      if (previousTarget?.type === 'hero') engine.issueStopCommand(hero.id);
      if ((hard || pudge && !easy) && punish && wave.screened && along(hero) < highGround && state.matchTime >= hero.creepAggroReadyAt
        && enemies.filter((creep) => creep.kind === 'melee' && distanceBetween(hero, creep) < CREEP_AGGRO_RANGE).length >= 2) {
        engine.issueAttackCommand(rival.id, false, hero.id, { showMarker: false });
        moveTo(lanePoint(highGround + 22));
        return;
      }
      if (!easy && rivalNearby && (getElevation(rival.x, rival.y) > getElevation(hero.x, hero.y)
        || counterPudge && distanceBetween(hero, rival) < getPudgeAbilityStats(rival, 'W').radius + 28)) {
        moveTo(lane);
        return;
      }

      const advance = enemies.filter((creep) => inRange(hero, creep) && canFarm(creep))
        .sort((a, b) => a.hp - b.hp)[0];
      if (pudge && unfair && wave.screened && !tower && health > .69
        && (!rival || pushing || wave.underOwnTower || enemies.length <= allies.length && wave.aggroedEnemyCreeps.length === 0)) {
        const center = advance ?? enemies.filter((creep) => canFarm(creep) && distanceBetween(hero, creep) < hero.attackRange + 120)
          .sort((a, b) => a.hp - b.hp)[0];
        if (center && (!rival || distanceBetween(rival, center) > 160 || pushing || wave.underOwnTower
          || health > .73 && wave.aggroedEnemyCreeps.length === 0 && !rival.casting)) {
          if (inRange(hero, center)) {
            if (enemies.filter((creep) => distanceBetween(hero, creep) < getPudgeAbilityStats(hero, 'W').radius).length >= 2) {
              pudge.guard();
              pudge.rot(center, health);
            }
            attack(center);
          } else {
            moveTo(attackOrigin(hero, center), 9);
          }
          return;
        }
      }
      if (advance && (pushing || urgent || wave.screened && enemies.length <= allies.length
        && (!rivalNearby || pudge && health > .62 && distanceBetween(rival, advance) > rival.attackRange - 20))
        && (pudge || hero.hp > hero.maxHp * .55)) {
        pudge?.rot(advance, health);
        attack(advance);
        return;
      }
      if (pushWindow && wave.screened && !tower && !rivalNearby) {
        const target = enemies.filter((creep) => canFarm(creep) && distanceBetween(hero, creep) < 550)
          .sort((a, b) => distanceBetween(hero, a) - distanceBetween(hero, b))[0];
        if (target) { attack(target); return; }
      }
      const laneThreat = enemies.some((creep) => along(creep) > highGround - 250);
      const waveApproaching = allies.some((creep) => along(creep) > highGround && along(creep) < highGround + 550);
      const waveCanSiege = pushWindow && allies.some((creep) => along(creep) < along(enemyT1) + 620);
      if (!tower && !waveCanSiege && !plan.pushingForRune && (!pudge || !unfair || hero.level >= 5)
        && plan.farmCamp({ urgent: urgent || laneThreat, waveApproaching, lane, health, rivalNearby,
          wavePushed: !enemies.length || enemies.every((creep) => along(creep) < -highGround) }, (targets) => {
        const [target] = targets;
        if (pudge) {
          if (pudge.secureNeutral(target)) return;
          pudge.rot(target, health);
        }
        else if (shadowFiend.use(targets, null, { push: true })) return;
        attack(target);
      })) return;
      pudge?.rot(null, health);
      if (!rivalNearby && !urgent) {
        const objective = state.winCondition === 'ancient' ? front(enemyTeam)
          : vision.unit(enemyT1) && enemyT1.alive ? enemyT1 : null;
        if (objective && (objective !== enemyT1 || pushWindow) && safe(objective) && !isStructureInvulnerable(state, objective)
          && allies.some((creep) => distanceBetween(creep, objective) < 430)) {
          if (objective !== enemyT1 && !hasBackdoor(state, objective) && canFarm(objective)) attack(objective);
          else moveTo(attackOrigin(hero, objective));
          return;
        }
      }
      if (!tower && !rivalNearby && !urgent && placeVisionWard(rival)) return;
      moveTo(lane);
    },
  };
}
