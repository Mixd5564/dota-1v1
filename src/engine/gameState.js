import { createEntities } from './entities.js';
import { BOT_THINK_INTERVALS, PREMATCH_DURATION } from './config.js';
import { createCourier } from './courier.js';
import { updateWaves } from './creeps.js';
import { createDayNight } from './dayNight.js';
import { createGlyphState } from './glyph.js';
import { map } from './map.js';
import { RUNE_INTERVAL } from './runes.js';
import { queueSound } from './soundEvents.js';
import { createMatchStats } from './matchStats.js';
import { createTrees } from './trees.js';
import { createWardShop } from './wards.js';

export function createGameState({ mode = 'duel', botDifficulty = 'medium', skipPrematch = false } = {}) {
  const matchMode = ['sandbox', 'multiplayer'].includes(mode) ? mode : 'duel';
  const startsAtZero = matchMode !== 'sandbox' && skipPrematch === true;
  const matchTime = startsAtZero ? 0 : -PREMATCH_DURATION;
  const entities = createEntities(map);
  const couriers = Object.fromEntries(map.bases.map((base) => [base.faction, createCourier(base)]));
  for (const courier of Object.values(couriers)) entities[courier.id] = courier;
  const state = {
    map,
    entities,
    units: Object.values(entities),
    hero: entities.radiantHero,
    mode: matchMode, skipPrematch: startsAtZero,
    botDifficulty: Object.hasOwn(BOT_THINK_INTERVALS, botDifficulty) ? botDifficulty : 'medium',
    sandbox: { wtfMode: false, botFrozen: false },
    couriers,
    attackMove: false,
    glyph: createGlyphState(matchTime),
    matchTime,
    dayNight: createDayNight(matchTime),
    score: { radiant: 0, dire: 0 },
    matchResult: null,
    matchStats: createMatchStats(),
    runes: Array(map.runeSpots.length).fill(null),
    trees: createTrees(),
    treeRevision: 0,
    plantedTreeCount: 0,
    wards: [],
    wardShop: createWardShop(matchTime),
    nextRuneAt: RUNE_INTERVAL,
    nextWaveAt: 0,
    waveCount: 0,
    creeps: [],
    moveMarkers: [],
    projectiles: [],
    razeBursts: [],
    itemEffects: [],
    soulWaves: [],
    combatTexts: [],
    soundEvents: [],
  };
  if (startsAtZero) updateWaves(state, 0);
  return state;
}

export function checkMatchResult(state) {
  if (state.mode === 'sandbox') return false;
  if (state.matchResult) return true;
  const { score, entities } = state;
  const killsWinner = score.radiant >= 2 ? 'radiant' : score.dire >= 2 ? 'dire' : null;
  const towerWinner = !entities.direT1.alive ? 'radiant' : !entities.radiantT1.alive ? 'dire' : null;
  const winner = killsWinner ?? towerWinner;
  if (!winner) return false;
  state.matchResult = { winner, reason: killsWinner ? 'kills' : 'tower', matchTime: state.matchTime };
  queueSound(state, winner === 'radiant' ? 'victory' : 'defeat', entities[`${winner}Hero`], true);
  return true;
}
