import { isEntityVisible, isPointVisible } from '../src/engine/vision.js';
import { getArmorReduction } from '../src/engine/modifiers.js';
import { getMatchStats } from '../src/engine/matchStats.js';
import { hasBackdoor, isStructure, isStructureInvulnerable } from '../src/engine/structures.js';

export function fogFilter(state, side) {
  const visible = (u) => isEntityVisible(state, side, u);
  const point = (p) => isPointVisible(state, side, p.x, p.y);
  const hero = state.entities[side + 'Hero'];
  const carried = [...hero.inventory, ...hero.backpack];
  function encodeOrder(order) {
    if (!order?.components) return order;
    const { components, ...item } = order;
    return { ...item, componentSlots: components.map((part) => carried.indexOf(part)) };
  }
  const entities = state.units.filter(visible).map((unit) => {
    // Movement orders and paths can point into fog even while their owner is visible.
    const {
      waypoints,
      targetX,
      targetY,
      pathDestination,
      lastSeenAttackPoint,
      wardOrder,
      faceTarget,
      runeTargetId,
      treeOrder,
      ...view
    } = unit;
    if (unit.type === 'courier') view.carryingCargo = unit.cargo?.length > 0;
    if (isStructure(unit)) {
      view.backdoorActive = hasBackdoor(state, unit);
      view.invulnerable = isStructureInvulnerable(state, unit);
    }
    if (unit.team !== side) {
      delete view.stash;
      delete view.cargo;
      delete view.quickbuyTarget;
      const publicItem = (item) => {
        if (!item) return item;
        const { fullSellTimer, ...status } = item;
        return status;
      };
      if (unit.inventory) view.inventory = unit.inventory.map(publicItem);
      if (unit.backpack) view.backpack = unit.backpack.map(publicItem);
      if (unit.tpSlot) view.tpSlot = publicItem(unit.tpSlot);
      if (view.tpChannel && !point(view.tpChannel.destination)) view.tpChannel = null;
    }
    if (unit.team === side && unit.stash) view.stash = unit.stash.map(encodeOrder);
    if (unit.team === side && unit.cargo) view.cargo = unit.cargo.map(encodeOrder);
    if (view.modifiers?.fear) {
      const { x, y, ...fear } = view.modifiers.fear;
      view.modifiers = { ...view.modifiers, fear };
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
    wards: state.wards.filter((ward) => ward.alive !== false && ward.expiresAt > state.matchTime && visible(ward)),
    trees: state.trees.filter((tree) => (tree.isPlanted ? point(tree) : !tree.alive)),
    projectiles: state.projectiles.filter(point),
    itemEffects: state.itemEffects.filter((effect) => effect.id === 'ancient_collapse' || point(effect)),
    razeBursts: state.razeBursts.filter(point),
    soulWaves: state.soulWaves
      .filter(point)
      .map(({ x, y, angle, distance, returning }) => ({ x, y, angle, distance, returning: Boolean(returning) })),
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
