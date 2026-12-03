import { estimateRequiemDamage, getAbilityStats, prepareCast, soulDamage } from './abilities.js';
import { magicDamage } from './attributes.js';
import { BOT_THINK_INTERVALS, isItemEnabled } from './config.js';
import { createBotEconomy } from './botEconomy.js';
import { createBotMapPlan } from './botMapPlan.js';
import { CREEP_AGGRO_RANGE } from './creeps.js';
import { isPudge } from './heroes/pudge.js';
import { createPudgeBotSkills, visibleIncomingHook } from './heroes/pudgeBot.js';
import { getPudgeAbilityStats, isRestrained } from './heroes/pudgeCombat.js';
import { getTreeItem, ITEMS } from './items.js';
import { buildPath, getElevation, laneToWorld, worldToLane } from './map.js';
import { getAttackDamage, getMoveSpeed, physicalDamage, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { canDeny, inRange } from './targeting.js';
import { TANGO_RANGE } from './trees.js';
import { TALENT_TIERS } from './talents.js';
import { createBotVision } from './vision.js';
import { hasBackdoor, isStructureInvulnerable } from './structures.js';

const RAZE_BANDS = [['Q', 30, 175], ['W', 155, 300], ['E', 280, 425]];
const FACING_TOLERANCE = 0.22;
const POSITION_TOLERANCE = 20;
const MICRO = {
  easy: { delay: .7, stride: 42, dodge: 0 },
  medium: { delay: .47, stride: 71, dodge: .2 },
  hard: { delay: .34, stride: 91, dodge: .09 },
  unfair: { delay: .22, stride: 108, dodge: .04 },
};

function headingTo(hero, target) {
  return Math.atan2(target.y - hero.y, target.x - hero.x);
}

function razeCenter(hero, angle, cast) {
  return {
    x: hero.x + Math.cos(angle) * cast.distance,
    y: hero.y + Math.sin(angle) * cast.distance,
  };
}

function razeKillValue(state, hero, angle, cast, enemies) {
  const center = razeCenter(hero, angle, cast);
  let value = 0;
  for (const creep of enemies) {
    if (distanceBetween(center, creep) > cast.radius) continue;
    const stacks = creep.modifiers.razeStack?.stacks ?? 0;
    const attack = cast.addsAttack ? physicalDamage(state, creep, getAttackDamage(hero) + soulDamage(hero)) : 0;
    const damage = magicDamage(creep, cast.damage + stacks * cast.stackDamage) + attack;
    if (creep.hp <= damage) value += creep.kind === 'ranged' ? 1.5 : 1;
  }
  return value;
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
  const vision = createBotVision(state, team);
  const front = (faction) => ['T1', 'T2', 'T3', 'T4Left', 'T4Right', 'Ancient']
    .map((kind) => state.entities[faction + kind]).find((building) => vision.unit(building) && building.alive);
  const { botDifficulty } = state;
  const easy = botDifficulty === 'easy';
  const unfair = botDifficulty === 'unfair';
  const hard = botDifficulty === 'hard' || unfair;
  const micro = MICRO[botDifficulty];
  const economy = createBotEconomy(engine, hero, fountain, vision);
  const pudge = isPudge(hero) ? createPudgeBotSkills(engine, hero, safe, vision) : null;
  const counterPudge = !easy && !pudge && state[enemyTeam + 'HeroId'] === 'pudge';
  const plan = createBotMapPlan(state, hero, vision, moveTo);
  let usedGlyph = false;
  let nextThink = 0;
  let retreatingToFountain = false;
  let nextStrafeAt = -Infinity, stepSide = 1, dodgeUntil = -Infinity;
  let nextHeroRazeAt = -Infinity;
  let observed;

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
    nextStrafeAt = state.matchTime + micro.delay;
    const heading = facing + stepSide * Math.PI / 2;
    const distance = rival ? distanceBetween(hero, rival) : Infinity;
    const spacing = distance < 190 ? micro.stride * .48 : distance > 310 && rival ? -24 : 0;
    const away = rival ? headingTo(rival, hero) : 0;
    const point = {
      x: anchor.x + Math.cos(heading) * micro.stride + Math.cos(away) * spacing,
      y: anchor.y + Math.sin(heading) * micro.stride + Math.sin(away) * spacing,
    };
    if (getElevation(point.x, point.y) < getElevation(hero.x, hero.y) && !rival) return false;
    moveTo(point, 11);
    return true;
  }

  function dodgeRaze(rival) {
    const cast = rival.casting;
    if (easy || isPudge(rival) || !RAZE_BANDS.some(([slot]) => slot === cast?.slot)) return false;
    const center = razeCenter(rival, cast.angle, cast);
    if (distanceBetween(hero, center) > cast.radius + 22) return false;
    if (cast.castPoint - cast.remaining + 1e-8 < micro.dodge) return true;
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
      return engine.issueBlinkCommand(economy.activeSlot('blink_dagger'),
        rival.x - Math.cos(angle) * 96, rival.y - Math.sin(angle) * 96, hero.id);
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

  function aimRaze(slot, target, hits) {
    const angle = headingTo(hero, target);
    const delta = angle - hero.angle;
    if (Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < FACING_TOLERANCE && hits(hero.angle)) {
      return engine.castAbility(hero.id, slot);
    }
    engine.issueFaceCommand(hero.id, target.x, target.y);
    return true;
  }

  function useAbilities(enemies, rival, retreatOnly = false, clearing = false, velocity = null) {
    if (pudge) return pudge.attack(rival, hero.hp / hero.maxHp, retreatOnly);
    const distance = rival ? distanceBetween(hero, rival) : Infinity;
    const requiem = distance <= hero.attackRange && hero.souls >= 6 && prepareCast(hero, 'R');
    if (requiem &&
      ((distance < 165 && rival.hp < rival.maxHp) || rival.hp < rival.maxHp * 0.55
        || magicDamage(rival, estimateRequiemDamage(hero, rival, requiem)) >= rival.hp)
      && engine.castAbility(hero.id, 'R')) return true;

    if (!retreatOnly && !hero.modifiers.feast && hero.mana >= 150
      && (distance <= hero.attackRange + 100 || enemies.filter((creep) => inRange(hero, creep)).length >= 2)) {
      if (prepareCast(hero, 'D')) engine.castAbility(hero.id, 'D');
    }
    const razes = RAZE_BANDS.map(([slot, min, max]) => ({ slot, min, max, cast: prepareCast(hero, slot) }))
      .filter(({ cast }) => cast);
    const heroRaze = rival && state.matchTime >= nextHeroRazeAt && razes.flatMap((raze) => {
      const { slot, cast, min, max } = raze;
      const lead = easy || !velocity ? 0 : cast.castPoint * (hard ? .85 : .55);
      const point = lead ? { x: rival.x + velocity.x * lead, y: rival.y + velocity.y * lead } : rival;
      const range = distanceBetween(hero, point);
      if (range < min || range > max) return [];
      const angle = headingTo(hero, point);
      return [{ slot, cast, point, value: 38 * razeKillValue(state, hero, angle, cast, enemies)
        - Math.abs(range - cast.distance) }];
    }).sort((a, b) => b.value - a.value)[0];
    if (heroRaze) {
      const { slot, cast, point } = heroRaze;
      const used = aimRaze(slot, point, (angle) => distanceBetween(razeCenter(hero, angle, cast), point) <= cast.radius);
      if (easy && hero.casting) nextHeroRazeAt = state.matchTime + 5;
      return used;
    }

    if (retreatOnly || !clearing && hero.mana <= hero.maxMana * .55) return false;
    const valueAt = (angle, cast) => razeKillValue(state, hero, angle, cast, enemies)
      + (clearing ? .5 * enemies.filter((unit) => distanceBetween(razeCenter(hero, angle, cast), unit) <= cast.radius).length : 0);
    let best;
    for (const { slot, cast } of razes) {
      for (const target of enemies) {
        const value = valueAt(headingTo(hero, target), cast);
        if (value > (best?.value ?? 0)) best = { slot, cast, target, value };
      }
    }
    return best ? aimRaze(best.slot, best.target, (angle) => valueAt(angle, best.cast) >= best.value) : false;
  }

  function findLastHit(creeps) {
    const damage = getAttackDamage(hero) + soulDamage(hero);
    let range = hero.attackRange + 140;
    let target;
    for (const creep of creeps) {
      const distance = distanceBetween(hero, creep);
      if (distance > range) continue;
      let hp = creep.hp;
      if (!easy) {
        const approach = Math.max(0, distance - hero.attackRange);
        const flight = hero.projectileSpeed ? Math.max(0, distance - approach - creep.radius) / hero.projectileSpeed : 0;
        const impact = Math.max(approach / toWorldSpeed(getMoveSpeed(hero)) + (hero.windupRemaining ?? hero.attackPoint),
          hero.cooldownRemaining) + flight;
        for (const shot of state.projectiles) {
          if (shot.targetId === creep.id && shot.attackerId !== hero.id && !shot.isMiss
            && (distanceBetween(shot, creep) - creep.radius) / shot.speed < impact
            && vision.point(shot)) {
            hp -= physicalDamage(state, creep, shot.damage);
          }
        }
        if (hard) for (const unit of state.creeps) {
          if (unit.projectileSpeed || unit.attackTargetId !== creep.id || unit.windupRemaining == null
            || unit.windupRemaining >= impact || !inRange(unit, creep)
            || !vision.unit(unit)) continue;
          hp -= physicalDamage(state, creep, getAttackDamage(unit));
        }
      }
      const margin = easy ? 1.35 : hard ? 1 : 1.15;
      if (hp > 0 && hp <= physicalDamage(state, creep, damage) * margin) {
        target = creep;
        range = distance;
      }
    }
    return target;
  }

  return {
    resetOrders() {
      retreatingToFountain = false;
      nextThink = 0;
      nextStrafeAt = dodgeUntil = -Infinity;
      observed = null;
      plan.reset();
    },
    shiftClock(delta) {
      nextHeroRazeAt += delta;
      nextStrafeAt += delta;
      dodgeUntil += delta;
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
      nextThink = BOT_THINK_INTERVALS[botDifficulty];
      if (hero.modifiers.fear || hero.tpChannel || isRestrained(hero)) return;
      levelAbilities();
      if (!safe(hero)) {
        moveTo(lanePoint(enemyLimit + 64));
        return;
      }

      const health = hero.hp / hero.maxHp;
      if (hero.casting && health >= 0.12) {
        pudge?.rot(null, health, true);
        return;
      }
      if (health < 0.26) retreatingToFountain = true;
      const tower = state.map.towers.map(({ id }) => state.entities[id])
        .find((unit) => unit.team === enemyTeam && inRange(unit, hero) && vision.unit(unit) && unit.alive);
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
      const incoming = counterPudge && visibleIncomingHook(state, hero, rivalId, vision);
      if (incoming) {
        const angle = incoming.angle + stepSide * Math.PI / 2;
        moveTo({ x: hero.x + Math.cos(angle) * micro.stride, y: hero.y + Math.sin(angle) * micro.stride }, 8);
        dodgeUntil = state.matchTime + micro.delay * .65;
        return;
      }
      if (!retreatingToFountain && rival && dodgeRaze(rival)) return;
      if (hero.treeOrder && !underTower && !retreatingToFountain) return;
      const tango = hero.inventory.findIndex((item, slot) => item?.id === 'tango' && getTreeItem(state, hero, slot));
      if (health < 0.7 && !hero.modifiers.tango && tango >= 0) {
        let nearest;
        let best = Infinity;
        for (const tree of state.trees) {
          const distance = distanceBetween(hero, tree);
          if (distance >= best || !vision.point(tree) || !tree.alive) continue;
          nearest = tree;
          best = distance;
        }
        if (nearest && (best <= TANGO_RANGE || (!underTower && !retreatingToFountain))
          && engine.issueTangoCommand(tango, nearest.id, hero.id) && hero.treeOrder) return;
      }
      if (retreatingToFountain) {
        const atFountain = distanceBetween(hero, fountain) <= state.map.fountainRadius;
        if (!atFountain || health < 0.82 || hero.mana < hero.maxMana * 0.65) {
          if (hard && !atFountain && !underTower && health > 0.14 && rivalNearby
            && useAbilities([], rival, true)) return;
          if (!atFountain && usePositionItems(rival, rivalNearby, underTower, true)) return;
          moveTo(atFountain ? hero : fountain);
          return;
        }
        retreatingToFountain = false;
      }

      const allies = state.creeps.filter((creep) => creep.alive && creep.team === hero.team);
      if (tower && (tower.attackTargetId === hero.id || !allies.some((creep) => inRange(tower, creep)))) {
        pudge?.rot(null, health);
        moveTo(lanePoint(along(tower) + tower.attackRange + 48));
        return;
      }

      const enemies = state.creeps.filter((creep) => creep.team !== team && vision.unit(creep) && creep.alive && safe(creep));
      if (!pudge && seen && usePositionItems(seen, rivalNearby, underTower, false)) return;
      if (counterPudge && rivalNearby && distanceBetween(hero, rival) < getPudgeAbilityStats(rival, 'W').radius + 38) {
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
      if ((!pudge || !fightingNeutral || rival) && useAbilities(enemies, rival, false, plan.pushingForRune, velocity)) return;
      const lastHit = findLastHit(enemies);
      if (lastHit) {
        attack(lastHit, false);
        return;
      }
      const deny = findLastHit(allies.filter((creep) => canDeny(hero, creep)));
      if (deny) {
        attack(deny, true);
        return;
      }
      const lane = lanePosition(allies, enemies);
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
        else if (useAbilities(targets, null, false, true)) return;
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
      else if (!strafe(rivalNearby ? rival : null, rivalNearby ? hero : lane)) moveTo(lane);
    },
  };
}
