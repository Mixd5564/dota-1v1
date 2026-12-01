import { estimateRequiemDamage, getAbilityStats, prepareCast, soulDamage } from './abilities.js';
import { magicDamage } from './attributes.js';
import { AGHANIM, BOT_THINK_INTERVALS, isItemEnabled } from './config.js';
import { getAvailableItems, getEnergyItem, getTreeItem, ITEMS, getSellPrice } from './items.js';
import { laneToWorld, worldToLane } from './map.js';
import { getAttackDamage, getMoveSpeed, physicalDamage, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { canDeny, inRange } from './targeting.js';
import { TANGO_RANGE } from './trees.js';
import { TALENT_TIERS } from './talents.js';
import { isEntityVisible, isPointVisible } from './vision.js';
import { getQuickbuyComponents } from './quickbuy.js';
import { hasBackdoor, isStructureInvulnerable } from './structures.js';

const RAZE_BANDS = [['Q', 30, 175], ['W', 155, 300], ['E', 280, 425]];
const FACING_TOLERANCE = 0.22;
const POSITION_TOLERANCE = 20;
const ITEM_BUILD = ['tango', 'faerie_fire', 'iron_branch', 'iron_branch', 'bottle', 'boots', 'wraith_band'];
const HARD_ITEM_BUILD = ['tango', 'faerie_fire', 'iron_branch', 'bottle', 'boots', 'magic_stick', 'infused_raindrops'];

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

function lanePosition(state, allies, enemies) {
  const highGround = state.map.direStairs.highAlong;
  const along = ({ x, y }) => worldToLane(x, y).along;
  const direFront = Math.min(...allies.map(along));
  const radiantFront = Math.max(...enemies.map(along));
  const clash = Number.isFinite(direFront) && Number.isFinite(radiantFront)
    && Math.abs(direFront - radiantFront) <= 300;
  return laneToWorld(clash ? Math.max(highGround, (direFront + radiantFront) / 2 + 210) : highGround);
}

export function createBot(engine) {
  const { state } = engine;
  const { direHero: hero, radiantHero: rival, radiantT1: enemyT1, radiantFountain: enemyFountain } = state.entities;
  const fountain = state.map.bases.find(({ faction }) => faction === hero.team);
  const enemyLimit = worldToLane(enemyFountain.x, enemyFountain.y).along + enemyFountain.attackRange + 42;
  const safe = (unit) => worldToLane(unit.x, unit.y).along >= enemyLimit;
  const front = (team) => ['T1', 'T2', 'T3', 'T4Left', 'T4Right', 'Ancient']
    .map((kind) => state.entities[team + kind]).find((building) => building.alive);
  const { botDifficulty } = state;
  const easy = botDifficulty === 'easy';
  const hard = botDifficulty === 'hard';
  let usedGlyph = false;
  const build = hard ? HARD_ITEM_BUILD : ITEM_BUILD;
  const courier = state.couriers.dire;
  let nextThink = 0;
  let retreatingToFountain = false;
  let nextPurchase = 0;
  let nextHeroRazeAt = -Infinity;

  function shop() {
    const items = () => getAvailableItems(hero, state);
    const hasItem = (id) => items().some((item) => item.id === id);
    const hasSpace = () => items().length < hero.inventory.length;
    const buyParts = (id) => getQuickbuyComponents(id, items()).every((part) => engine.buyItem(hero.id, part));
    while (nextPurchase < build.length) {
      const itemId = build[nextPurchase];
      if (itemId === 'wraith_band') {
        const cost = getQuickbuyComponents(itemId, items()).reduce((sum, id) => sum + ITEMS[id].cost, 0);
        const branch = hero.inventory.findIndex((item) => item?.id === 'iron_branch');
        if (!hero.inventory.includes(null) && branch >= 0 && hero.gold + getSellPrice('iron_branch') >= cost) {
          engine.sellItem(hero.id, branch);
        }
        if (!buyParts(itemId)) break;
        nextPurchase++;
        continue;
      }
      if (!hasSpace()) {
        const branch = hero.inventory.findIndex((item) => item?.id === 'iron_branch');
        if (branch < 0 || hero.gold + getSellPrice('iron_branch') < ITEMS[itemId].cost) break;
        engine.sellItem(hero.id, branch);
      }
      if (!engine.buyItem(hero.id, itemId)) break;
      nextPurchase++;
    }
    if (nextPurchase >= (hard ? build.length : build.indexOf('boots') + 1)) {
      for (const itemId of ['magic_stick', 'infused_raindrops']) {
        if (hasSpace() && !hasItem(itemId)) engine.buyItem(hero.id, itemId);
      }
    }
    if (hard && hasSpace() && !hasItem('observer_ward')
      && !state.wards.some((ward) => ward.team === hero.team && !ward.sentry)) engine.buyItem(hero.id, 'observer_ward');
    if (hard && state.matchTime > 60 && hasSpace() && !hasItem('ward_sentry')
      && !state.wards.some((ward) => ward.team === hero.team && ward.sentry)) engine.buyItem(hero.id, 'ward_sentry');
    if (hard && nextPurchase === build.length && hero.gold >= ITEMS.bracer.cost && !hasItem('bracer')
      && hero.inventory.concat(hero.backpack).some((item) => !item)) buyParts('bracer');
    if (hard && nextPurchase === build.length) {
      const { scepter, shard } = AGHANIM;
      if (hero.gold >= ITEMS[scepter.id].cost && !hasItem(scepter.id) && hero.inventory.includes(null)) {
        engine.buyItem(hero.id, scepter.id);
      }
      if (hero.gold >= ITEMS[shard.id].cost && !hero.hasAghsShard && !hasItem(shard.id)) engine.buyItem(hero.id, shard.id);
    }
    if (hero.stash.some(Boolean) || (courier.cargo.length && hero.inventory.includes(null))) {
      engine.commandCourierDeliver('dire');
    }
  }

  function useItems(health, inCombat) {
    const slotFor = (id) => hero.inventory.findIndex((item) => item?.id === id && isItemEnabled(item)
      && (item.charges > 0 || item.storedRune));
    if (inCombat && health < 0.25) engine.useItem(hero.id, slotFor('faerie_fire'));
    if (!inCombat && health < 0.65 && !hero.modifiers.salve
      && distanceBetween(hero, fountain) > state.map.fountainRadius) engine.useItem(hero.id, slotFor('salve'));
    const energy = getEnergyItem(hero);
    const missingHp = hero.maxHp - hero.hp;
    if (energy?.charges >= 3 && (hard
      ? health < 0.29 || (energy.charges >= 6 && missingHp >= energy.charges * 15 && hero.maxMana - hero.mana >= energy.charges * 15)
      : health < 0.45 || (inCombat && hero.mana < hero.maxMana * 0.25))) {
      engine.useItem(hero.id, hero.inventory.indexOf(energy));
    }

    const slot = slotFor('bottle');
    const bottle = hero.inventory[slot];
    if (!bottle) return;
    if (bottle.storedRune) {
      if (inCombat) engine.useItem(hero.id, slot);
    } else if ((!hard || !inCombat) && !hero.modifiers.bottle && (health < 0.65 || hero.mana < hero.maxMana * 0.5)) {
      engine.useItem(hero.id, slot);
    }
  }

  function moveTo(point, tolerance = POSITION_TOLERANCE) {
    if (!safe(point)) point = laneToWorld(enemyLimit);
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

  function levelAbilities() {
    while (hero.skillPoints > 0) {
      const choices = hard ? ['right', 'left', 'right', 'left'] : easy ? ['left', 'right', 'left', 'right']
        : ['left', 'left', 'right', 'right'];
      if (TALENT_TIERS.some(({ level }, index) => {
        const preferred = choices[index];
        return engine.learnTalent(hero.id, level, preferred)
          || engine.learnTalent(hero.id, level, preferred === 'left' ? 'right' : 'left');
      })) continue;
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

  function useAbilities(enemies, rivalVisible, retreatOnly = false) {
    const distance = rivalVisible ? distanceBetween(hero, rival) : Infinity;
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
    const heroRaze = rivalVisible && state.matchTime >= nextHeroRazeAt
      && razes.filter(({ min, max }) => distance >= min && distance <= max)
      .sort((a, b) => Math.abs(distance - a.cast.distance) - Math.abs(distance - b.cast.distance))[0];
    if (heroRaze) {
      const { slot, cast } = heroRaze;
      const used = aimRaze(slot, rival, (angle) => distanceBetween(razeCenter(hero, angle, cast), rival) <= cast.radius);
      if (easy && hero.casting) nextHeroRazeAt = state.matchTime + 5;
      return used;
    }

    if (retreatOnly || hero.mana <= hero.maxMana * 0.55) return false;
    let best;
    for (const { slot, cast } of razes) {
      for (const target of enemies) {
        const value = razeKillValue(state, hero, headingTo(hero, target), cast, enemies);
        if (value > (best?.value ?? 0)) best = { slot, cast, target, value };
      }
    }
    return best ? aimRaze(best.slot, best.target, (angle) => razeKillValue(state, hero, angle, best.cast, enemies) >= best.value) : false;
  }

  function findLastHit(creeps) {
    const damage = getAttackDamage(hero) + soulDamage(hero);
    let range = hero.attackRange + 140;
    let target;
    for (const creep of creeps) {
      const distance = distanceBetween(hero, creep);
      if (distance > range) continue;
      let hp = creep.hp;
      if (hard) {
        const approach = Math.max(0, distance - hero.attackRange);
        const flight = Math.max(0, distance - approach - creep.radius) / hero.projectileSpeed;
        const impact = Math.max(approach / toWorldSpeed(getMoveSpeed(hero)) + (hero.windupRemaining ?? hero.attackPoint),
          hero.cooldownRemaining) + flight;
        for (const shot of state.projectiles) {
          if (shot.targetId === creep.id && shot.attackerId !== hero.id && !shot.isMiss
            && (distanceBetween(shot, creep) - creep.radius) / shot.speed < impact) {
            hp -= physicalDamage(state, creep, shot.damage);
          }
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

  function contestRune() {
    const visible = state.runes.filter((rune) => isEntityVisible(state, hero.team, rune));
    const rune = visible.sort((a, b) => distanceBetween(hero, a) - distanceBetween(hero, b))[0];
    if (rune) {
      engine.issueRuneCommand(rune.id, hero.id);
      return true;
    }
    if (hard && state.nextRuneAt - state.matchTime <= 3.5) {
      const spot = [...state.map.runeSpots].sort((a, b) => distanceBetween(hero, a) - distanceBetween(hero, b))[0];
      moveTo(spot, 55);
      return true;
    }
    return false;
  }

  return {
    resetOrders() {
      retreatingToFountain = false;
      nextThink = 0;
    },
    shiftClock(delta) {
      nextHeroRazeAt += delta;
    },
    update(dt) {
      if (state.sandbox.botFrozen) return;
      const ownTower = state.winCondition === 'ancient' ? front('dire') ?? state.entities.direT1 : state.entities.direT1;
      if (hard && !usedGlyph && ownTower.alive && ownTower.hp < ownTower.maxHp * 0.35
        && state.matchTime - ownTower.lastDamageAt <= 1) {
        usedGlyph = engine.triggerGlyph(ownTower.team);
      }
      nextThink -= dt;
      if (nextThink > 1e-8 || !hero.alive || hero.hp <= 0 || hero.modifiers.cyclone) return;
      nextThink = BOT_THINK_INTERVALS[botDifficulty];
      levelAbilities();
      shop();
      if (hero.modifiers.fear) return;
      if (!safe(hero)) {
        moveTo(laneToWorld(enemyLimit + 64));
        return;
      }

      const health = hero.hp / hero.maxHp;
      if (hero.casting && health >= 0.12) return;
      if (health < 0.26) retreatingToFountain = true;
      const tower = state.map.towers.map(({ id }) => state.entities[id])
        .find((unit) => unit.team === 'radiant' && unit.alive && inRange(unit, hero)) ?? enemyT1;
      const underTower = tower.alive && inRange(tower, hero);
      const rivalVisible = rival.alive && safe(rival) && !rival.modifiers.cyclone && isEntityVisible(state, hero.team, rival);
      const rivalNearby = rivalVisible && distanceBetween(hero, rival) <= 430;
      useItems(health, underTower || rivalNearby);
      if (hero.treeOrder && !underTower && !retreatingToFountain) return;
      const tango = hero.inventory.findIndex((item, slot) => item?.id === 'tango' && getTreeItem(state, hero, slot));
      if (health < 0.7 && !hero.modifiers.tango && tango >= 0) {
        let nearest;
        let best = Infinity;
        for (const tree of state.trees) {
          if (!tree.alive || (tree.isPlanted && !isPointVisible(state, hero.team, tree.x, tree.y))) continue;
          const distance = distanceBetween(hero, tree);
          if (distance >= best) continue;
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
            && useAbilities([], rivalVisible, true)) return;
          moveTo(atFountain ? hero : fountain);
          return;
        }
        retreatingToFountain = false;
      }

      const allies = state.creeps.filter((creep) => creep.alive && creep.team === hero.team);
      if (tower.alive && (tower.attackTargetId === hero.id
        || (underTower && !allies.some((creep) => inRange(tower, creep))))) {
        const escape = worldToLane(tower.x, tower.y).along + tower.attackRange + 48;
        moveTo(laneToWorld(escape));
        return;
      }

      const enemies = state.creeps.filter((creep) => creep.alive && creep.team !== hero.team && safe(creep)
        && isEntityVisible(state, hero.team, creep));
      if (hard && !underTower && health > 0.45 && contestRune()) return;
      if (useAbilities(enemies, rivalVisible)) return;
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
      if (rivalVisible && !underTower && health > 0.4
        && distanceBetween(hero, rival) <= hero.attackRange + 60
        && enemies.filter((creep) => distanceBetween(hero, creep) <= 200).length < 3) {
        attack(rival, false);
        return;
      }
      if (state.winCondition === 'ancient') {
        if (enemies.some((creep) => distanceBetween(creep, ownTower) < 420) && distanceBetween(hero, ownTower) > 250) {
          moveTo(ownTower, 170);
          return;
        }
        const objective = front('radiant');
        if (objective && safe(objective) && !isStructureInvulnerable(state, objective)
          && allies.some((creep) => distanceBetween(creep, objective) < 430)) {
          if (!hasBackdoor(state, objective)) attack(objective, false);
          else moveTo(objective, hero.attackRange);
          return;
        }
        if (!enemyT1.alive && objective && allies.length && !underTower) {
          const lead = Math.min(...allies.map((creep) => worldToLane(creep.x, creep.y).along));
          moveTo(laneToWorld(Math.max(worldToLane(objective.x, objective.y).along + 315, lead + 160)));
          return;
        }
      }
      if (hard && !underTower) {
        if (hero.wardOrder) return;
        const slot = hero.inventory.findIndex((item) => (item?.id === 'observer_ward' || item?.id === 'ward_sentry')
          && item.charges > 0 && isItemEnabled(item));
        if (slot >= 0) {
          const ward = laneToWorld(state.map.direStairs.highAlong + 65, 125);
          if (engine.issueWardCommand(slot, ward.x, ward.y, hero.id)) return;
        }
      }
      if (!easy && !hard && !underTower && health > 0.4 && contestRune()) return;
      moveTo(lanePosition(state, allies, enemies));
    },
  };
}
