import { isEntityVisible, isPointVisible } from '../src/engine/vision.js';
import { getArmorReduction } from '../src/engine/modifiers.js';
import { getMatchStats } from '../src/engine/matchStats.js';
import { observeNeutralCamps } from '../src/engine/neutrals.js';
import { hasBackdoor, isStructure, isStructureInvulnerable } from '../src/engine/structures.js';

function observedTrees(state, point, known) {
  const planted = new Set();
  for (const tree of state.trees) {
    if (tree.isPlanted) planted.add(tree.id);
    if (!tree.isPlanted && tree.alive && !known.has(tree.id)) continue;
    if (!point(tree)) continue;
    if (tree.isPlanted ? tree.alive : !tree.alive) {
      known.set(tree.id, { tree: { ...tree }, expires: tree.isPlanted ? state.matchTime + tree.expireTimer : Infinity });
    } else known.delete(tree.id);
  }
  const result = [];
  for (const [id, { tree, expires }] of known) {
    if (expires <= state.matchTime || (tree.isPlanted && !planted.has(id) && point(tree))) known.delete(id);
    else result.push(tree);
  }
  return result;
}

export function fogFilter(state, side, knownTrees = new Map(), knownCamps = new Set()) {
  const visible = (u) => isEntityVisible(state, side, u);
  const point = (p) => isPointVisible(state, side, p.x, p.y);
  const hero = state.entities[side + 'Hero'];
  const carried = [...hero.inventory, ...hero.backpack];
  function encodeOrder(order) {
    if (!order?.components) return order;
    const { components, ...item } = order;
    return { ...item, componentSlots: components.map((part) => carried.indexOf(part)) };
  }
  const visibleUnits = state.units.filter(visible);
  const wards = state.wards.filter((ward) => ward.alive !== false && ward.expiresAt > state.matchTime && visible(ward));
  const visibleIds = new Set(visibleUnits.map(({ id }) => id));
  for (const ward of wards) visibleIds.add(ward.id);
  const knownId = (id) => visibleIds.has(id) ? id : null;
  const entities = visibleUnits.map((unit) => {
    // Movement orders and paths can point into fog even while their owner is visible.
    const {
      waypoints,
      targetX,
      targetY,
      pathDestination,
      lastSeenAttackPoint,
      chaseOrigin,
      laneReturn,
      wardOrder,
      faceTarget,
      runeTargetId,
      treeOrder,
      itemOrder,
      dismemberOrder,
      channelTargetId,
      joystick,
      home,
      packId,
      outsideSince,
      returning,
      proximityBlockId,
      reaggroAt,
      deaggroId,
      deaggroUntil,
      healReadyAt,
      lightningReadyAt,
      ...view
    } = unit;
    view.attackTargetId = knownId(view.attackTargetId);
    if (view.casting?.kind === 'dismember') view.casting = { ...view.casting, targetId: knownId(view.casting.targetId) };
    if (view.aggroTargetId) view.aggroTargetId = knownId(view.aggroTargetId);
    if (view.revealUntil) view.revealUntil = { [side]: view.revealUntil[side] };
    if (unit.type === 'courier') view.carryingCargo = unit.cargo?.length > 0;
    if (isStructure(unit)) {
      view.backdoorActive = hasBackdoor(state, unit);
      view.invulnerable = isStructureInvulnerable(state, unit);
    }
    if (unit.team !== side) {
      delete view.stash;
      delete view.cargo;
      delete view.quickbuyTarget;
      if (unit.type === 'hero') {
        delete view.gold;
        delete view.lastHits;
        delete view.denies;
        delete view.xp;
        delete view.xpToNext;
      }
      const publicItem = (item) => {
        if (!item) return item;
        const { fullSellTimer, ...status } = item;
        return status;
      };
      if (unit.inventory) view.inventory = unit.inventory.map(publicItem);
      if (unit.backpack) view.backpack = unit.backpack.map(publicItem);
      if (unit.tpSlot) view.tpSlot = publicItem(unit.tpSlot);
      if (view.tpChannel && !point(view.tpChannel.destination)) {
        view.tpChannel = { ...view.tpChannel, destination: null };
      }
    }
    if (unit.team === side && unit.stash) view.stash = unit.stash.map(encodeOrder);
    if (unit.team === side && unit.cargo) view.cargo = unit.cargo.map(encodeOrder);
    if (unit.type === 'hero') {
      view.fearRemaining = unit.modifiers.fear?.remaining ?? 0;
      view.fearTotal = unit.modifiers.fear?.duration ?? 0;
    }
    for (const key of ['cyclone', 'blood_grenade', 'hookPull', 'dismembered']) {
      if (view.modifiers?.[key]?.attackerId && !knownId(view.modifiers[key].attackerId)) {
        view.modifiers = { ...view.modifiers, [key]: { ...view.modifiers[key], attackerId: null } };
      }
    }
    view.treeOrder = unit.team === side && Boolean(treeOrder);
    view.visibleArmorReduction = getArmorReduction(state, unit);
    return view;
  });
  const resultStats =
    state.matchResult &&
    Object.fromEntries(['radiant', 'dire'].map((team) => [team, getMatchStats(state, team)]));
  return {
    entities,
    localSide: side,
    mode: state.mode,
    radiantHeroId: state.radiantHeroId,
    direHeroId: state.direHeroId,
    winCondition: state.winCondition,
    matchTime: state.matchTime,
    dayNight: state.dayNight,
    score: state.score,
    respawns: Object.fromEntries(
      ['radiant', 'dire'].map((team) => [team, state.entities[team + 'Hero'].respawnTimer]),
    ),
    matchResult: state.matchResult,
    resultStats,
    matchStats: state.matchResult && state.matchStats,
    sandbox: state.sandbox,
    glyph: Object.fromEntries(
      Object.entries(state.glyph).map(([team, g]) => [
        team,
        {
          ...g,
          activeUntil: Math.max(-1e9, g.activeUntil),
          creepActiveUntil: Math.max(-1e9, g.creepActiveUntil),
        },
      ]),
    ),
    wardShop: { [side]: state.wardShop[side] },
    nextRuneAt: state.nextRuneAt,
    nextWaveAt: state.nextWaveAt,
    runes: state.runes.map((r) => (visible(r) ? r : null)),
    wards,
    neutralCampMarkers: observeNeutralCamps(state, side, knownCamps),
    trees: observedTrees(state, point, knownTrees),
    projectiles: state.projectiles.filter(point).map(({ id, x, y, angle, kind, team, attackerId, flightDistance, remainingDistance }) =>
      ({ id, x, y, angle, kind, team, attackerId: knownId(attackerId), flightDistance, remainingDistance })),
    hooks: state.hooks.filter((hook) => hook.team === side || point(hook)).map((hook) => {
      const { id, x, y, angle, team, casterId, targetId, returning } = hook;
      let originX = hook.originX, originY = hook.originY;
      if (team !== side && !point({ x: originX, y: originY })) {
        originX = x;
        originY = y;
        const samples = Math.ceil(hook.distance / 20);
        for (let i = 1; i < samples; i++) {
          const sample = { x: x + (hook.originX - x) * i / samples, y: y + (hook.originY - y) * i / samples };
          if (!point(sample)) break;
          originX = sample.x;
          originY = sample.y;
        }
      }
      const rune = hook.runeId && state.runes.find((rune) => rune?.id === hook.runeId);
      return {
        id, x, y, angle, team, casterId: knownId(casterId), targetId: knownId(targetId),
        runeId: rune && visible(rune) ? rune.id : null, originX, originY, returning,
      };
    }),
    itemEffects: state.itemEffects.filter((effect) => {
      if (effect.id === 'level_up') return visibleIds.has(effect.unitId);
      if (effect.unitId && (effect.id === 'soul_gain' || effect.activation) && !visibleIds.has(effect.unitId)) return false;
      return effect.id === 'ancient_collapse' || (point(effect)
        && (effect.endX === undefined || isPointVisible(state, side, effect.endX, effect.endY)));
    })
      .map((effect) => {
        if (effect.id !== 'level_up') return effect;
        const { x, y } = state.entities[effect.unitId];
        return { ...effect, x, y };
      })
      .map((effect) => effect.unitId && !knownId(effect.unitId) ? { ...effect, unitId: null } : effect),
    razeBursts: state.razeBursts.filter(point),
    soulWaves: state.soulWaves
      .filter(point)
      .map(({ x, y, angle, distance, returning, canReturn }) => ({ x, y, angle, distance, returning: Boolean(returning), canReturn })),
    combatTexts: state.combatTexts.filter((p) => isPointVisible(state, side, p.x, p.originY ?? p.y)),
    moveMarkers: state.moveMarkers.filter(marker => marker.team === side),
    soundEvents: state.soundEvents
      .filter(
        (p) =>
          p.global || p.team === side || (!['buy', 'sell', 'error', 'gold'].includes(p.id) && point(p)),
      )
      .map((p) => ({
        id: ['victory', 'defeat'].includes(p.id)
          ? state.matchResult.winner === side
            ? 'victory'
            : 'defeat'
          : p.id,
        team: p.team,
        audibleForRadiant: true,
      })),
  };
}
