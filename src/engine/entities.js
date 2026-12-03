import { BACKPACK_SIZE, BASE_HERO_MR, INVENTORY_SIZE, LEVEL_THRESHOLDS, STARTING_GOLD } from './config.js';
import { STRUCTURE_STATS } from './structures.js';
import { syncAttackCooldown } from './attributes.js';
import { DEFAULT_HERO_ID, requirePlayableHero } from './heroes/index.js';
import { createTpSlot } from './tp.js';

export function createUnit(id, type, team, { x, y }, stats) {
  return {
    id, type, team, x, y, ...stats,
    hp: stats.maxHp,
    modifiers: {},
    magicResistance: 0,
    alive: true,
    respawnTimer: 0,
    attackTargetId: null,
    windupRemaining: null,
    cooldownRemaining: 0,
  };
}

function createHero(id, team, spawn, angle, definition) {
  const hero = {
    ...createUnit(id, 'hero', team, spawn, definition.stats),
    heroId: definition.id,
    ...definition.initAbilities(),
    hasAghsShard: false,
    ...definition.resources,
    mana: definition.resources.maxMana,
    baseAttackDamage: definition.stats.attackDamage,
    magicResistance: BASE_HERO_MR,
    bonusAttributes: { str: 0, agi: 0, int: 0 },
    attackSpeedBonus: 0,
    skillPoints: 1,
    targetX: spawn.x,
    targetY: spawn.y,
    waypoints: [],
    pathDestination: null,
    angle,
    holdPosition: false,
    directionalMove: false,
    spawnAngle: angle,
    gold: STARTING_GOLD,
    inventory: Array(INVENTORY_SIZE).fill(null),
    backpack: Array(BACKPACK_SIZE).fill(null),
    stash: Array(INVENTORY_SIZE).fill(null),
    tpSlot: createTpSlot(),
    tpChannel: null,
    quickbuyTarget: null,
    runeTargetId: null,
    treeOrder: null,
    xp: 0,
    level: 1,
    xpToNext: LEVEL_THRESHOLDS[1],
    lastHits: 0,
    denies: 0,
    creepAggroReadyAt: -Infinity,
    nextAttackHand: 0,
  };
  syncAttackCooldown(hero);
  return hero;
}

export function createEntities(map, { radiantHeroId = DEFAULT_HERO_ID, direHeroId = DEFAULT_HERO_ID } = {}) {
  const radiant = requirePlayableHero(radiantHeroId);
  const dire = requirePlayableHero(direHeroId);
  const [radiantFountain, direFountain] = map.bases;
  return {
    ...Object.fromEntries(map.structures.map((entry) => [entry.id, {
      ...createUnit(entry.id, entry.type, entry.faction, entry, STRUCTURE_STATS[entry.kind]), structure: entry.kind,
    }])),
    radiantHero: createHero('radiantHero', 'radiant', radiantFountain, -Math.PI / 4, radiant),
    direHero: createHero('direHero', 'dire', direFountain, 3 * Math.PI / 4, dire),
  };
}
