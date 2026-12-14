import { BLINK_COOLDOWN, isItemEnabled, isWtfMode, LEVEL_THRESHOLDS, MOVE_MARKER_DURATION, PASSIVE_GOLD_PER_SECOND, WORLD } from './config.js';
import { activateFeast, learnAbility, prepareCast } from './abilities.js';
import { getFrostAttackTimeFactor, syncAttackCooldown } from './attributes.js';
import { createBot } from './bot.js';
import { checkMatchResult, createGameState } from './gameState.js';
import { respawnHero, updateCombat } from './combat.js';
import { boostCourier, collectStash, commandCourierDeliver, updateCouriers } from './courier.js';
import { toggleDayNight, updateDayNight } from './dayNight.js';
import { drawCreepAggro, dropCreepAggro, limitCreepDisplacement, removeDeadCreeps, separateCreeps, updateWaves } from './creeps.js';
import { aggroNeutralCamp, removeDeadNeutrals, spawnNeutralCamps, updateNeutralSpawns } from './neutrals.js';
import { activateGlyph, refillGlyph, updateFortification } from './glyph.js';
import { DEFAULT_HERO_ID, pickBotHero } from './heroes/index.js';
import { gainGraftFlesh, isPudge } from './heroes/pudge.js';
import { canCastPudge, canDismemberTarget, castPudge, getPudgeAbilityStats, isRestrained } from './heroes/pudgeCombat.js';
import { addItemEffect, assembleShopItems, buyItem, canBuyItem, castTreeItem, consumeItemCharge, getAvailableItems, getTreeItem, isInBaseShop, ITEMS, moveItem, sellItem, useItem } from './items.js';
import { getBlinkDestination, isWardPointWalkable, laneToWorld } from './map.js';
import { clearPath, distanceBetween, setPath } from './movement.js';
import { grantXp } from './progression.js';
import { awardGold } from './matchStats.js';
import { getNextAffordableQuickbuyItem, getQuickbuyComponents, isQuickbuyStepReady } from './quickbuy.js';
import { createSeededRandom } from './random.js';
import { breakInvisibility, getCooldown, getManaCost } from './modifiers.js';
import { findRuneAt, pickupRune, spawnPowerRune, spawnWaterRunes, updateRunes } from './runes.js';
import { queueSound } from './soundEvents.js';
import { updateSellTimers } from './sellback.js';
import { isStructureInvulnerable, updateBackdoor } from './structures.js';
import { getSoulLimit, learnTalent, nextTalentTier } from './talents.js';
import { canDeny, isEnemy, setAttackTarget } from './targeting.js';
import { JOYSTICK_LEASE, joystickIntent, pickDenyTarget, pickLastHitTarget, pickSmartAttackTarget } from './touchControls.js';
import { defendAgainstHeroHit, dropTowerAggro } from './towers.js';
import { endDismember, releaseDismemberTarget } from './channels.js';
import { canPlantTree, findTreeApproachPath, updateTrees } from './trees.js';
import { cancelTpOrder, finishTp, getTpTargets, startTp } from './tp.js';
import { isEntityVisible, isPointVisible } from './vision.js';
import { getWardItem, getWardPlacementRange, placeWard, updateWards } from './wards.js';

const MAX_STEP = 1 / 120;
const APPROACH_CHECK_INTERVAL = .8;
const APPROACH_RETARGET_DISTANCE = 24;
const CAST_EPSILON = 1e-7;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function createEngine({ seed, random = createSeededRandom(seed), botEnabled = true, mode, botDifficulty, skipPrematch, winCondition,
  radiantHeroId, direHeroId, mirrorOnly } = {}) {
  function opponentHero(matchMode, mirror, player, opponent) {
    if (!botEnabled || matchMode === 'sandbox' || matchMode === 'multiplayer' || mirror === undefined) return opponent;
    return mirror ? player ?? DEFAULT_HERO_ID : pickBotHero(random);
  }
  const state = createGameState({ mode, botDifficulty, skipPrematch, winCondition, radiantHeroId,
    direHeroId: opponentHero(mode, mirrorOnly, radiantHeroId, direHeroId) });
  let botMirror = mirrorOnly;
  const shopPurchases = new WeakMap();
  const quickbuySignals = new WeakMap();
  const baseCraftVisitors = new WeakSet();
  let bot;
  let paused = false;

  function getHero(id) {
    const unit = state.entities[id];
    return !paused && !state.matchResult && unit?.type === 'hero'
      && (unit.team === 'radiant' || !state.sandbox.botFrozen) ? unit : undefined;
  }

  function getControlledHero(id) {
    const hero = getHero(id);
    return hero?.alive && !hero.modifiers.fear && !hero.modifiers.cyclone
      && !hero.modifiers.stun && !isRestrained(hero) ? hero : undefined;
  }

  function setDestination(unit, x, y, attackMove, showMarker = true, directional = false) {
    if (!unit?.alive || unit.tpChannel || !Number.isFinite(x) || !Number.isFinite(y)) return;
    halt(unit);
    unit.targetX = directional ? x : clamp(x, unit.radius, WORLD.width - unit.radius);
    unit.targetY = directional ? y : clamp(y, unit.radius, WORLD.height - unit.radius);
    unit.holdPosition = false;
    unit.directionalMove = directional;
    if (!directional) setPath(unit, unit.targetX, unit.targetY);
    unit.attackMove = attackMove;
    if (unit === state.hero) state.attackMove = attackMove;
    if (showMarker && (unit === state.hero || state.mode === 'multiplayer')) {
      state.moveMarkers.push({ team: unit.team, x: unit.targetX, y: unit.targetY, age: 0, attack: attackMove, directional });
    }
  }

  function halt(unit) {
    endDismember(state, unit);
    unit.casting = null;
    unit.dismemberOrder = null;
    unit.directionalMove = false;
    unit.joystick = null;
    unit.windupRemaining = null;
    unit.faceTarget = null;
    unit.runeTargetId = null;
    unit.wardOrder = null;
    unit.treeOrder = null;
    unit.itemOrder = null;
    unit.lastSeenAttackPoint = null;
    setAttackTarget(unit);
    clearPath(unit);
    unit.attackMove = false;
    if (unit === state.hero) state.attackMove = false;
    unit.targetX = unit.x;
    unit.targetY = unit.y;
  }

  function issueStopCommand(heroId = state.hero.id) {
    const unit = getControlledHero(heroId);
    if (!unit) return;
    cancelTpOrder(unit);
    halt(unit);
    if (unit.modifiers.rot) unit.modifiers.rot.audioSuppressed = true;
    unit.holdPosition = false;
  }

  function issueHoldCommand(heroId = state.hero.id) {
    const hero = getControlledHero(heroId);
    if (!hero?.alive) return;
    issueStopCommand(heroId);
    hero.holdPosition = true;
  }

  function issueFaceCommand(heroId, x, y) {
    const unit = getControlledHero(heroId);
    if (!unit?.alive || unit.tpChannel || !Number.isFinite(x) || !Number.isFinite(y)) return;
    halt(unit);
    unit.faceTarget = { x, y };
  }

  function castAbility(heroId, slot) {
    const unit = getHero(heroId);
    if (isPudge(unit)) {
      const direction = { x: unit.x + Math.cos(unit.angle), y: unit.y + Math.sin(unit.angle) };
      return slot === 'R' ? issueDismemberCommand(unit.attackTargetId, heroId) : castPudge(state, unit, slot, direction, halt);
    }
    const cast = prepareCast(unit, slot, unit && isWtfMode(state, unit));
    if (!cast) {
      if (unit?.alive && (state.mode === 'multiplayer' || unit.team === 'radiant') && !unit.casting && ['Q', 'W', 'E', 'D', 'R'].includes(slot)) {
        queueSound(state, 'error', unit);
      }
      return false;
    }
    if (slot === 'D') {
      activateFeast(state, unit, cast);
      breakInvisibility(unit);
      return true;
    }
    breakInvisibility(unit);
    halt(unit);
    unit.casting = cast;
    queueSound(state, slot === 'R' ? 'requiem_cast' : 'raze_cast', unit);
    return true;
  }

  function issueHookCommand(heroId, x, y) {
    const hero = getControlledHero(heroId);
    return isPudge(hero) && castPudge(state, hero, 'Q', { x, y }, halt);
  }

  function issueDismemberCommand(targetId, heroId) {
    const hero = getControlledHero(heroId);
    const target = state.entities[targetId];
    if (!isPudge(hero) || !canDismemberTarget(state, hero, target)) return false;
    const stats = getPudgeAbilityStats(hero, 'R');
    if (!canCastPudge(state, hero, 'R', stats)) return false;
    if (distanceBetween(hero, target) <= stats.range + CAST_EPSILON) return castPudge(state, hero, 'R', target, halt);
    setDestination(hero, target.x, target.y, false, false);
    hero.dismemberOrder = target.id;
    return true;
  }

  function buy(heroId, itemId, delivery = false, completeRecipe = false, sound = 'buy') {
    const unit = getHero(heroId);
    const bought = buyItem(unit, itemId, state, delivery, completeRecipe);
    if (bought && unit.quickbuyTarget === itemId) unit.quickbuyTarget = null;
    if (unit && (state.mode === 'multiplayer' || unit.team === 'radiant') && Object.hasOwn(ITEMS, itemId)) queueSound(state, bought ? sound : 'error', unit);
    return bought;
  }

  function buyShopItem(heroId, itemId) {
    const hero = getHero(heroId);
    if (!hero || !Object.hasOwn(ITEMS, itemId)) return false;
    if (!shopPurchases.has(hero)) shopPurchases.set(hero, new Map());
    const purchases = shopPurchases.get(hero);
    if (state.matchTime - (purchases.get(itemId) ?? -Infinity) < .32) return false;
    if (!buy(heroId, itemId, false, true)) return false;
    purchases.set(itemId, state.matchTime);
    return true;
  }

  function pinQuickbuy(itemId, heroId = state.hero.id) {
    const hero = getHero(heroId);
    if (!hero || !getQuickbuyComponents(itemId, getAvailableItems(hero, state)).length) return false;
    hero.quickbuyTarget = itemId;
    return true;
  }

  function buyQuickbuy(itemId, heroId = state.hero.id) {
    const hero = getHero(heroId);
    if (!hero?.quickbuyTarget) return false;
    const target = hero.quickbuyTarget;
    const owned = getAvailableItems(hero, state);
    const next = itemId ?? getNextAffordableQuickbuyItem(target, owned, hero.gold,
      (id) => canBuyItem(hero, id, state));
    if (!next || !isQuickbuyStepReady(target, next, getQuickbuyComponents(target, owned))) return false;
    return buy(hero.id, next, false, false, 'quickbuy_confirm');
  }

  function notifyQuickbuy(hero) {
    const target = hero.quickbuyTarget;
    if (!target) {
      quickbuySignals.delete(hero);
      return;
    }
    const owned = getAvailableItems(hero, state);
    const components = getQuickbuyComponents(target, owned);
    const recipe = [target, ...components].join(':');
    let signal = quickbuySignals.get(hero);
    if (signal?.recipe !== recipe) {
      signal = { recipe, steps: new Set() };
      quickbuySignals.set(hero, signal);
    }
    const next = getNextAffordableQuickbuyItem(target, owned, hero.gold, (id) => canBuyItem(hero, id, state));
    if (!next || signal.steps.has(next)) return;
    signal.steps.add(next);
    queueSound(state, 'quickbuy_available', hero);
  }

  function sell(heroId, slotIndex, location) {
    const unit = getHero(heroId);
    const sold = sellItem(unit, slotIndex, state, location);
    if (sold && (state.mode === 'multiplayer' || unit.team === 'radiant')) queueSound(state, 'sell', unit);
    return sold;
  }

  function issueAttackCommand(targetId, allowAlly = false, heroId = state.hero.id, { showMarker = true, mobileDeny = false } = {}) {
    const unit = getControlledHero(heroId);
    const target = state.entities[targetId];
    if (!unit?.alive || unit.tpChannel || !target?.alive || target.modifiers?.cyclone || isStructureInvulnerable(state, target)
      || !isEntityVisible(state, unit.team, target)) return;
    if (target.team === unit.team) {
      if (!allowAlly || (!mobileDeny && target.type !== 'creep')) return;
      const towerDropped = target.type === 'creep' && dropTowerAggro(state, unit);
      const creepDropped = target.type === 'creep' && dropCreepAggro(state, unit);
      if (!canDeny(unit, target, mobileDeny)) {
        if (towerDropped || creepDropped) halt(unit);
        return;
      }
    } else if (target.type === 'hero') {
      drawCreepAggro(state, unit);
      defendAgainstHeroHit(state, unit, target);
    }
    unit.attackMove = false;
    unit.mobileDeny = mobileDeny;
    endDismember(state, unit);
    unit.casting = null;
    unit.faceTarget = null;
    unit.runeTargetId = null;
    unit.wardOrder = null;
    unit.treeOrder = null;
    unit.itemOrder = null;
    unit.targetX = unit.x;
    unit.targetY = unit.y;
    unit.holdPosition = false;
    unit.directionalMove = false;
    unit.joystick = null;
    setAttackTarget(unit, targetId);
    unit.lastSeenAttackPoint = { x: target.x, y: target.y };
    clearPath(unit);
    if (unit === state.hero) state.attackMove = false;
    if (showMarker && (unit === state.hero || state.mode === 'multiplayer')) {
      state.moveMarkers.push({ team: unit.team, x: target.x, y: target.y, age: 0, attack: true,
        radius: target.radius, targetId: target.id });
    }
  }

  function getTargetAt(x, y, alliedCreeps = false, denyableOnly = false) {
    const atPoint = (unit) =>
      unit.alive && (isEnemy(state.hero, unit)
        || (alliedCreeps && unit.type === 'creep' && (!denyableOnly || canDeny(state.hero, unit))))
      && Math.hypot(unit.x - x, unit.y - y) <= unit.radius && isEntityVisible(state, state.hero.team, unit);
    return state.units.findLast(atPoint) ?? state.wards.findLast(atPoint);
  }

  function tryPickupRune(unit, rune) {
    if (pickupRune(state, unit, rune) && unit.runeTargetId === rune.id) halt(unit);
  }

  function issueRuneCommand(runeId, heroId = state.hero.id, { showMarker = true } = {}) {
    const unit = getControlledHero(heroId);
    const rune = state.runes.find((rune) => rune?.id === runeId);
    if (!unit?.alive || unit.tpChannel || !rune || unit.runeTargetId === runeId || !isEntityVisible(state, unit.team, rune)) return;
    setDestination(unit, rune.x, rune.y, false, showMarker);
    unit.runeTargetId = runeId;
    tryPickupRune(unit, rune);
  }

  function issueWardCommand(slot, x, y, heroId = state.hero.id) {
    const hero = getControlledHero(heroId);
    const item = getWardItem(hero, slot);
    if (!hero?.alive || hero.tpChannel || !item || !isWardPointWalkable(x, y)) return false;
    const range = getWardPlacementRange(item.id);
    const order = { slot, item, x, y };
    if (Math.hypot(hero.x - x, hero.y - y) <= range + CAST_EPSILON) {
      halt(hero);
      return placeWard(state, hero, order);
    }
    return queueApproach(hero, 'wardOrder', { ...order, target: { x, y }, range });
  }

  function issueGrenadeCommand(slot, x, y, heroId = state.hero.id) {
    const hero = getControlledHero(heroId);
    if (hero?.inventory[slot]?.id !== 'blood_grenade' || !Number.isFinite(x) || !Number.isFinite(y)
      || useItem(state, hero, slot) !== 'grenadePlacement'
      || x < 0 || y < 0 || x > WORLD.width || y > WORLD.height) return false;
    const spec = ITEMS.blood_grenade;
    const remainingDistance = Math.hypot(x - hero.x, y - hero.y);
    if (!isWtfMode(state, hero) && hero.grenadeReadyAt > state.matchTime) return false;
    if (remainingDistance > spec.range + CAST_EPSILON) return queueApproach(hero, 'itemOrder', {
      slot, item: hero.inventory[slot], target: { x, y }, range: spec.range, mode: 'grenadePlacement',
    });
    halt(hero);
    hero.holdPosition = false;
    breakInvisibility(hero);
    const cooldown = isWtfMode(state, hero) ? 0 : getCooldown(hero, spec.cooldown);
    hero.grenadeReadyAt = state.matchTime + cooldown;
    for (const item of [...hero.inventory, ...hero.backpack]) if (item?.id === 'blood_grenade') item.cooldown = cooldown;
    consumeItemCharge(hero, slot);
    state.projectileSequence = (state.projectileSequence ?? 0) + 1;
    state.projectiles.push({ id: state.projectileSequence, kind: 'blood_grenade', attackerId: hero.id, team: hero.team,
      x: hero.x, y: hero.y, angle: Math.atan2(y - hero.y, x - hero.x), speed: spec.speed,
      remainingDistance, flightDistance: remainingDistance });
    return true;
  }

  function issueCycloneCommand(slot, targetId, heroId = state.hero.id) {
    const hero = getHero(heroId);
    const target = state.entities[targetId ?? heroId];
    if (hero?.inventory[slot]?.id !== 'cyclone' || useItem(state, hero, slot) !== 'cycloneTarget' || !target?.alive
      || (target.type !== 'hero' && target.type !== 'neutral')
      || target.modifiers.cyclone) return false;
    const spec = ITEMS.cyclone;
    if (target !== hero && !canCycloneTarget(hero, target)) return false;
    if (Math.hypot(hero.x - target.x, hero.y - target.y) > spec.range + CAST_EPSILON) {
      return queueApproach(hero, 'itemOrder', {
        slot, item: hero.inventory[slot], target, range: spec.range, mode: 'cycloneTarget',
      });
    }
    breakInvisibility(hero);
    hero.inventory[slot].fullSellTimer = 0;
    if (!isWtfMode(state, hero)) {
      hero.mana -= getManaCost(hero, spec.manaCost);
      hero.inventory[slot].cooldown = getCooldown(hero, spec.cooldown);
    }
    const effects = target === hero ? ['razeStack', 'blood_grenade', 'fear', 'requiemSlow', 'neutralFrost'] : ['tango', 'salve', 'bottle', 'clarity'];
    if (target === hero) target.cooldownRemaining /= getFrostAttackTimeFactor(hero);
    for (const id of effects) delete target.modifiers[id];
    if (hero !== target) halt(hero);
    halt(target);
    releaseDismemberTarget(state, target);
    delete target.modifiers.hookPull;
    target.holdPosition = false;
    cancelTpOrder(target);
    target.modifiers.cyclone = { remaining: spec.duration, duration: spec.duration, attackerId: hero.id, self: hero === target };
    state.projectiles = state.projectiles.filter(({ targetId }) => targetId !== target.id);
    queueSound(state, 'cyclone', target);
    aggroNeutralCamp(state, target, hero);
    return true;
  }

  function canCycloneTarget(hero, target) {
    return target.alive && !target.modifiers.cyclone && target.team !== hero.team
      && !hero.modifiers.fear && !hero.tpChannel && isEntityVisible(state, hero.team, target);
  }

  function issueBlinkCommand(slot, x, y, heroId = state.hero.id) {
    const hero = getControlledHero(heroId);
    const item = hero?.inventory[slot];
    if (!hero?.alive || hero.tpChannel || item?.id !== 'blink_dagger' || !isItemEnabled(item) || item.cooldown > 0) return false;
    const destination = getBlinkDestination(hero, x, y, state.trees);
    if (!destination) return false;
    breakInvisibility(hero);
    const origin = { x: hero.x, y: hero.y, team: hero.team };
    halt(hero);
    const dx = destination.x - hero.x;
    const dy = destination.y - hero.y;
    if (dx || dy) hero.angle = Math.atan2(dy, dx);
    hero.holdPosition = false;
    hero.teleportSequence = (hero.teleportSequence ?? 0) + 1;
    hero.x = hero.targetX = destination.x;
    hero.y = hero.targetY = destination.y;
    state.projectiles = state.projectiles.filter(({ targetId }) => targetId !== hero.id);
    item.cooldown = isWtfMode(state, hero) ? 0 : getCooldown(hero, BLINK_COOLDOWN);
    item.fullSellTimer = 0;
    addItemEffect(state, 'blink', origin, false, true);
    addItemEffect(state, 'blink', hero, false);
    queueSound(state, 'blink', isEntityVisible(state, 'radiant', origin) ? origin : hero);
    return true;
  }

  function issueTreeCommand(heroId, slot, itemId, treeId, point) {
    const hero = getControlledHero(heroId);
    const item = getTreeItem(state, hero, slot);
    if (!hero?.alive || hero.tpChannel || item?.id !== itemId) return false;
    const target = item.id === 'iron_branch' ? point : state.trees.find((tree) => tree.id === treeId && tree.alive);
    if (!target || target.isBoundary || (item.id === 'iron_branch' && !canPlantTree(state, target.x, target.y))) return false;
    if (target.isPlanted && !isPointVisible(state, hero.team, target.x, target.y)) return false;
    const range = ITEMS[item.id].treeRange;
    const order = { slot, item, target, range };
    if (Math.hypot(hero.x - target.x, hero.y - target.y) <= range + CAST_EPSILON) {
      halt(hero);
      hero.holdPosition = false;
      return castTreeItem(state, hero, order);
    }
    return queueApproach(hero, 'treeOrder', order);
  }

  function queueApproach(hero, key, order) {
    const path = findTreeApproachPath(hero, order.target, order.range, state.trees);
    if (!path.length) return false;
    halt(hero);
    hero.holdPosition = false;
    hero[key] = order;
    Object.assign(order, { checkedAt: state.matchTime, checkX: hero.x, checkY: hero.y, detours: 0 });
    setApproachPath(hero, order, path);
    return true;
  }

  function isApproachValid(hero, { slot, item, target, mode }) {
    if (mode) return hero.inventory[slot] === item && useItem(state, hero, slot) === mode
      && (mode === 'cycloneTarget' ? canCycloneTarget(hero, target)
        : isWtfMode(state, hero) || (hero.grenadeReadyAt ?? -Infinity) <= state.matchTime);
    if (getWardItem(hero, slot) === item) return isWardPointWalkable(target.x, target.y);
    return getTreeItem(state, hero, slot) === item && target.alive !== false
      && (!target.isPlanted || isPointVisible(state, hero.team, target.x, target.y))
      && (item.id !== 'iron_branch' || canPlantTree(state, target.x, target.y));
  }

  function setApproachPath(hero, order, path) {
    const approach = path.at(-1);
    order.approach = approach;
    order.aimX = order.target.x;
    order.aimY = order.target.y;
    hero.pathDestination = { ...approach, stoppingDistance: 0 };
    hero.waypoints = path;
  }

  function advanceApproach(hero, order) {
    if (!isApproachValid(hero, order)) {
      halt(hero);
      return;
    }
    const { slot, target, range, mode } = order;
    if (Math.hypot(hero.x - target.x, hero.y - target.y) <= range + CAST_EPSILON) {
      if (mode === 'grenadePlacement') issueGrenadeCommand(slot, target.x, target.y, hero.id);
      else if (mode === 'cycloneTarget') issueCycloneCommand(slot, target.id, hero.id);
      else if (hero.wardOrder) placeWard(state, hero, order);
      else castTreeItem(state, hero, order);
      halt(hero);
      return;
    }
    const retarget = mode === 'cycloneTarget' && state.matchTime - order.checkedAt >= .18
      && Math.hypot(order.aimX - target.x, order.aimY - target.y) >= APPROACH_RETARGET_DISTANCE;
    if (!retarget && hero.waypoints.length && state.matchTime - order.checkedAt < APPROACH_CHECK_INTERVAL) return;
    const moved = Math.hypot(hero.x - order.checkX, hero.y - order.checkY);
    Object.assign(order, { checkedAt: state.matchTime, checkX: hero.x, checkY: hero.y });
    if (!retarget && hero.waypoints.length && moved >= 12) return;
    const path = retarget || order.detours < 2 ? findTreeApproachPath(hero, target, range, state.trees) : [];
    if (!path.length) {
      halt(hero);
      return;
    }
    if (!retarget) order.detours++;
    setApproachPath(hero, order, path);
  }

  function issueTpCommand(x, y, heroId = state.hero.id) {
    const hero = getHero(heroId);
    if (!startTp(state, hero, x, y)) return false;
    halt(hero);
    hero.holdPosition = false;
    return true;
  }

  function issueTpToFountain(heroId = state.hero.id) {
    const hero = getHero(heroId);
    if (!hero) return false;
    const [fountain] = getTpTargets(state, hero);
    return issueTpCommand(fountain.x, fountain.y, heroId);
  }

  function resetMatch({ mode = state.mode, botDifficulty = state.botDifficulty, skipPrematch = state.skipPrematch,
    winCondition = state.winCondition, radiantHeroId = state.radiantHeroId, direHeroId = state.direHeroId,
    mirrorOnly = botMirror } = {}) {
    Object.assign(state, createGameState({ mode, botDifficulty, skipPrematch, winCondition, radiantHeroId,
      direHeroId: opponentHero(mode, mirrorOnly, radiantHeroId, direHeroId) }));
    botMirror = mirrorOnly;
    paused = false;
    bot = botEnabled && state.mode !== 'multiplayer' ? createBot(commands) : null;
  }

  function sandboxAction(action) {
    return (...args) => state.mode === 'sandbox' && !paused && action(...args);
  }

  function skipSandboxPrematch() {
    if (state.matchTime >= 0) return false;
    const delta = -state.matchTime;
    // Keep active effects on their remaining time when the match clock jumps.
    const shift = (entry, field) => {
      if (Number.isFinite(entry?.[field])) entry[field] += delta;
    };
    for (const effect of [...state.wards, ...state.itemEffects]) shift(effect, 'expiresAt');
    for (const ward of state.wards) shift(ward, 'visionUntil');
    for (const unit of state.units) {
      for (const field of ['hitAt', 'lastDamageAt', 'respawnedAt', 'creepAggroReadyAt', 'grenadeReadyAt',
        'flightStartedAt', 'boostUntil', 'boostReadyAt', 'fortifiedHitAt', 'backdoorHitAt',
        'aggroUntil', 'deaggroUntil', 'reaggroAt']) shift(unit, field);
      shift(unit.treeOrder ?? unit.wardOrder ?? unit.itemOrder, 'checkedAt');
      shift(unit.lastAttack, 'time');
      shift(unit.lastSpell, 'time');
      if (unit.type === 'neutral') {
        for (const field of ['outsideSince', 'healReadyAt', 'lightningReadyAt']) shift(unit, field);
      }
      for (const team of Object.keys(unit.revealUntil ?? {})) shift(unit.revealUntil, team);
    }
    for (const team of ['radiant', 'dire']) {
      for (const field of ['readyAt', 'activeUntil', 'creepActiveUntil']) shift(state.glyph[team], field);
      shift(state.wardShop[team], 'nextAt');
      shift(state.backdoor[team], 'outer');
      shift(state.backdoor[team], 'base');
    }
    bot?.shiftClock(delta);
    state.matchTime = 0;
    updateDayNight(state.dayNight, 0);
    updateWaves(state, 0);
    return true;
  }

  function refresh(hero) {
    if (hero.alive) {
      hero.hp = hero.maxHp;
      hero.mana = hero.maxMana;
    }
    for (const slot of Object.keys(hero.abilityCooldowns)) hero.abilityCooldowns[slot] = 0;
    for (const item of [...hero.inventory, ...hero.backpack]) if (item) item.cooldown = 0;
    hero.tpSlot.cooldown = 0;
    hero.grenadeReadyAt = state.matchTime;
    hero.blinkDamageLock = 0;
  }

  function update(dt) {
    if (paused || !Number.isFinite(dt) || dt <= 0 || checkMatchResult(state)) return;

    const steps = Math.ceil(dt / MAX_STEP);
    if (!Number.isSafeInteger(steps)) return;
    const step = dt / steps;
    const heroes = [state.hero, state.entities.direHero];
    for (let i = 0; i < steps; i++) {
      for (const marker of state.moveMarkers) marker.age += step;
      while (state.moveMarkers[0]?.age >= MOVE_MARKER_DURATION) state.moveMarkers.shift();
      updateWaves(state, step);
      updateDayNight(state.dayNight, state.matchTime);
      updateFortification(state);
      updateBackdoor(state);
      for (let effect = state.itemEffects.length - 1; effect >= 0; effect--) {
        if (state.itemEffects[effect].expiresAt <= state.matchTime + 1e-8) state.itemEffects.splice(effect, 1);
      }
      updateRunes(state, random);
      updateWards(state);
      updateNeutralSpawns(state, random);
      updateTrees(state, step);
      const earningTime = Math.min(step, Math.max(0, state.matchTime));
      for (const hero of heroes) updateSellTimers(state, hero, step);
      if (earningTime > 0) {
        for (const hero of heroes) awardGold(state, hero, PASSIVE_GOLD_PER_SECOND * earningTime);
      }
      bot?.update(step);
      updateCouriers(state, step);
      for (const hero of heroes) {
        if (hero.alive && hero.stash.some(Boolean) && isInBaseShop(hero)) {
          if (!baseCraftVisitors.has(hero)) assembleShopItems(hero, state);
          baseCraftVisitors.add(hero);
        } else baseCraftVisitors.delete(hero);
        const order = hero.treeOrder ?? hero.wardOrder ?? hero.itemOrder;
        if (order && !isApproachValid(hero, order)) halt(hero);
      }
      const creepStarts = state.creeps.map((creep) => ({ creep, x: creep.x, y: creep.y, pulled: Boolean(creep.modifiers.hookPull) }));
      updateCombat(state, step, random);
      removeDeadCreeps(state);
      removeDeadNeutrals(state);
      if (!state.matchResult) separateCreeps(state.creeps, step, state.entities, state.trees);
      for (const { creep, x, y, pulled } of creepStarts) {
        if (creep.alive && !pulled && !isRestrained(creep)) limitCreepDisplacement(creep, x, y, step, state.trees);
      }
      if (state.matchResult) break;
      for (const hero of heroes) {
        if (hero.tpChannel || hero.modifiers.fear || isRestrained(hero) || (hero.team === 'dire' && state.sandbox.botFrozen)) continue;
        if (hero.dismemberOrder) {
          const target = state.entities[hero.dismemberOrder];
          if (!canDismemberTarget(state, hero, target)) halt(hero);
          else if (distanceBetween(hero, target) <= getPudgeAbilityStats(hero, 'R').range + CAST_EPSILON) {
            if (!castPudge(state, hero, 'R', target, halt)) halt(hero);
          }
          else if (Math.hypot(target.x - hero.targetX, target.y - hero.targetY) > APPROACH_RETARGET_DISTANCE)
            issueDismemberCommand(target.id, hero.id);
        }
        const order = hero.treeOrder ?? hero.wardOrder ?? hero.itemOrder;
        if (order) advanceApproach(hero, order);
        for (const rune of state.runes) {
          if (rune && !state.hooks.some((hook) => hook.runeId === rune.id)) tryPickupRune(hero, rune);
        }
      }
    }
    if (!state.matchResult) {
      for (const hero of heroes) if (hero === state.hero || state.mode === 'multiplayer') notifyQuickbuy(hero);
    }
  }

  const commands = {
    state, update, resetMatch, startNewMatch: resetMatch, getTargetAt, issueRuneCommand, issueStopCommand, issueHoldCommand, issueAttackCommand,
    issueTpCommand, issueTpToFountain,
    commandCourierBoost: (team = 'radiant') => !paused && !state.matchResult && boostCourier(state, state.couriers[team]),
    commandCourierReturn(team = 'radiant') {
      const courier = state.couriers[team];
      if (!paused && !state.matchResult && courier?.alive && courier.status !== 'idle_base') {
        courier.status = 'returning';
        courier.fetchAtBase = false;
      }
    },
    triggerGlyph: (team) => !paused && !state.matchResult && activateGlyph(state, team),
    commandCourierDeliver: (team = 'radiant') => !paused && !state.matchResult && commandCourierDeliver(state, team),
    sandboxAddLevel: sandboxAction(() => {
      const targetXp = LEVEL_THRESHOLDS[state.hero.level];
      if (targetXp !== undefined) grantXp(state, state.hero, targetXp - state.hero.xp);
    }),
    sandboxMaxLevel: sandboxAction(() => {
      const missing = LEVEL_THRESHOLDS.at(-1) - state.hero.xp;
      if (missing > 0) grantXp(state, state.hero, missing);
    }),
    sandboxAddGold: sandboxAction((amount = 1000) => {
      if (Number.isFinite(amount) && amount > 0) state.hero.gold += amount;
    }),
    sandboxMaxSouls: sandboxAction(() => {
      if (isPudge(state.hero)) gainGraftFlesh(state.hero, 10);
      else state.hero.souls = getSoulLimit(state.hero);
    }),
    sandboxSkipPrematch: sandboxAction(skipSandboxPrematch),
    sandboxToggleDayNight: sandboxAction(() => toggleDayNight(state.dayNight, state.matchTime)),
    sandboxRefresh: sandboxAction(() => {
      refresh(state.hero);
      refillGlyph(state, state.hero.team);
    }),
    sandboxToggleWtf: sandboxAction(() => {
      state.sandbox.wtfMode = !state.sandbox.wtfMode;
      if (state.sandbox.wtfMode) {
        for (const slot of Object.keys(state.hero.abilityCooldowns)) state.hero.abilityCooldowns[slot] = 0;
        for (const item of [...state.hero.inventory, ...state.hero.backpack]) if (item) item.cooldown = 0;
        state.hero.tpSlot.cooldown = 0;
      }
      return state.sandbox.wtfMode;
    }),
    sandboxSpawnRune: sandboxAction((type) => state.matchTime >= 0
      && (type === 'water' ? spawnWaterRunes(state) : spawnPowerRune(state, random))),
    sandboxSpawnNeutrals: sandboxAction(() => spawnNeutralCamps(state, random)),
    sandboxJumpTo: (id) => {
      if (state.mode !== 'sandbox' || paused) return false;
      const runeIndex = ['riverNorth', 'riverSouth'].indexOf(id);
      const point = state.map.runeSpots[runeIndex]
        ?? state.map.structures.find((entry) => entry.id === id)
        ?? state.map.camps.find((entry) => entry.id === id);
      if (!point) return false;
      finishTp(state, state.hero);
      halt(state.hero);
      respawnHero(state.hero, point, state.matchTime);
      state.hero.teleportSequence = (state.hero.teleportSequence ?? 0) + 1;
      return true;
    },
    sandboxRespawnBot: sandboxAction(() => {
      const hero = state.entities.direHero;
      finishTp(state, hero);
      halt(hero);
      hero.modifiers = {};
      hero.revealUntil = null;
      respawnHero(hero, laneToWorld(0), state.matchTime);
      refresh(hero);
      state.projectiles = state.projectiles.filter((projectile) => projectile.targetId !== hero.id);
      bot?.resetOrders();
    }),
    sandboxToggleFreezeBot: sandboxAction(() => {
      state.sandbox.botFrozen = !state.sandbox.botFrozen;
      if (state.sandbox.botFrozen) {
        const hero = state.entities.direHero;
        if (isPudge(hero)) delete hero.modifiers.rot;
        finishTp(state, hero);
        halt(hero);
        hero.casting = null;
      }
      return state.sandbox.botFrozen;
    }),
    get paused() { return paused; },
    setPaused: (active) => { paused = Boolean(active); },
    getRuneAt: (x, y) => {
      const rune = findRuneAt(state, x, y);
      return isEntityVisible(state, state.hero.team, rune) ? rune : undefined;
    },
    issueWardCommand, issueBlinkCommand, issueGrenadeCommand, issueCycloneCommand,
    issueTangoCommand: (slot, treeId, heroId = state.hero.id) => issueTreeCommand(heroId, slot, 'tango', treeId),
    issueQuellingCommand: (slot, treeId, heroId = state.hero.id) => issueTreeCommand(heroId, slot, 'quelling_blade', treeId),
    issuePlantCommand: (slot, x, y, heroId = state.hero.id) => issueTreeCommand(heroId, slot, 'iron_branch', null, { x, y }),
    issueQuickPlantCommand(slot, heroId = state.hero.id) {
      const hero = getControlledHero(heroId);
      if (!hero) return false;
      const { x, y, angle, radius } = hero;
      const offset = radius + 24;
      return issueTreeCommand(heroId, slot, 'iron_branch', null,
        { x: x + Math.cos(angle) * offset, y: y + Math.sin(angle) * offset });
    },
    castAbility, issueFaceCommand, issueHookCommand, issueDismemberCommand,
    issueMobileAttack(heroId, mode) {
      const hero = getControlledHero(heroId);
      if (!hero || hero.casting || hero.tpChannel) return false;
      const select = mode === 'deny' ? pickDenyTarget : mode === 'lastHit' ? pickLastHitTarget : pickSmartAttackTarget;
      const target = select(state, hero.team);
      if (!target) return false;
      issueAttackCommand(target.id, mode === 'deny', hero.id, { mobileDeny: mode === 'deny' });
      return true;
    },
    issueJoystick(heroId, dx, dy) {
      const hero = getControlledHero(heroId);
      if (!hero || hero.casting || hero.tpChannel) return false;
      const intent = joystickIntent(hero, dx, dy);
      if (!intent) {
        if (hero.joystick && hero.directionalMove) halt(hero);
        return true;
      }
      if (!hero.joystick || !hero.directionalMove) halt(hero);
      hero.holdPosition = false;
      hero.directionalMove = true;
      hero.joystick = { ...intent, until: state.matchTime + JOYSTICK_LEASE };
      return true;
    },
    buyItem: buy, buyShopItem, pinQuickbuy, buyQuickbuy,
    clearQuickbuy(heroId = state.hero.id) {
      const hero = getHero(heroId);
      if (!hero) return;
      hero.quickbuyTarget = null;
      quickbuySignals.delete(hero);
    },
    collectStash: (heroId = state.hero.id) => !paused && !state.matchResult && collectStash(state, getHero(heroId)),
    sellItem: sell,
    moveItem: (heroId, from, to) => moveItem(state, getHero(heroId), from, to),
    useItem: (heroId, slotIndex) => useItem(state, getHero(heroId), slotIndex),
    learnTalent(heroId, level, side) {
      const hero = getHero(heroId);
      if (!learnTalent(hero, level, side)) return false;
      if (hero.modifiers.feast) syncAttackCooldown(hero);
      return true;
    },
    learnNextTalent(heroId, side) {
      const hero = getHero(heroId);
      return commands.learnTalent(heroId, nextTalentTier(hero, side), side);
    },
    consumeSoundEvents() {
      const events = state.soundEvents;
      state.soundEvents = [];
      return events;
    },
    levelUpAbility(heroId, abilityKey) {
      const hero = getHero(heroId);
      const learned = learnAbility(hero, abilityKey);
      if (learned && abilityKey === 'feast' && hero.modifiers.feast) syncAttackCooldown(hero);
      if (hero && (state.mode === 'multiplayer' || hero.team === 'radiant') && Object.hasOwn(hero.abilities, abilityKey)) {
        queueSound(state, learned ? 'ability_level' : 'error', hero);
      }
      return learned;
    },
    getEnemyAt: (x, y) => getTargetAt(x, y),
    issueMoveCommand: (x, y, heroId = state.hero.id, { showMarker = true, directional = false } = {}) =>
      setDestination(getControlledHero(heroId), x, y, false, showMarker, directional),
    issueAttackMoveCommand: (x, y, heroId = state.hero.id) => setDestination(getControlledHero(heroId), x, y, true),
  };
  bot = botEnabled && state.mode !== 'multiplayer' ? createBot(commands) : null;
  return commands;
}
