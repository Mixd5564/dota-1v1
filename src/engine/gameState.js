import { createEntities } from './entities.js';
import { BOT_THINK_INTERVALS, normalizeWinCondition, PREMATCH_DURATION, WIN_CONDITIONS } from './config.js';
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

export function createGameState({ mode = 'duel', botDifficulty = 'medium', skipPrematch = false, winCondition, radiantHeroId, direHeroId } = {}) {
  const matchMode = ['sandbox', 'multiplayer'].includes(mode) ? mode : 'duel';
  const startsAtZero = matchMode !== 'sandbox' && skipPrematch === true;
  const matchTime = startsAtZero ? 0 : -PREMATCH_DURATION;
  const entities = createEntities(map, { radiantHeroId, direHeroId });
  const couriers = Object.fromEntries(map.bases.map((base) => [base.faction, createCourier(base)]));
  for (const courier of Object.values(couriers)) entities[courier.id] = courier;
  const state = {
    map,
    entities,
    units: Object.values(entities),
    hero: entities.radiantHero,
    radiantHeroId: entities.radiantHero.heroId,
    direHeroId: entities.direHero.heroId,
    mode: matchMode, skipPrematch: startsAtZero,
    winCondition: normalizeWinCondition(winCondition),
    trueSightIds: Object.fromEntries(['radiant', 'dire'].map((team) =>
      [team, map.structures.filter(({ id, faction }) => faction === team && entities[id].trueSight).map(({ id }) => id)])),
    backdoor: { radiant: { outer: -Infinity, base: -Infinity }, dire: { outer: -Infinity, base: -Infinity } },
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
    lastPowerRune: null,
    trees: createTrees(),
    treeRevision: 0,
    plantedTreeCount: 0,
    wards: [],
    wardShop: createWardShop(matchTime),
    nextRuneAt: RUNE_INTERVAL,
    nextWaveAt: 0,
    waveCount: 0,
    creeps: [],
    neutrals: [],
    nextNeutralAt: 60,
    neutralSequence: 0,
    moveMarkers: [],
    projectiles: [],
    hooks: [],
    hookSequence: 0,
    razeBursts: [],
    itemEffects: [],
    itemSequence: 0,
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
  const { kills, objective } = WIN_CONDITIONS[normalizeWinCondition(state.winCondition)];
  const killsWinner = kills ? (score.radiant >= kills ? 'radiant' : score.dire >= kills ? 'dire' : null) : null;
  const towerWinner = !entities['dire' + objective].alive ? 'radiant' : !entities['radiant' + objective].alive ? 'dire' : null;
  const winner = killsWinner ?? towerWinner;
  if (!winner) return false;
  state.matchResult = { winner, reason: killsWinner ? 'kills' : objective === 'Ancient' ? 'ancient' : 'tower', matchTime: state.matchTime };
  queueSound(state, winner === 'radiant' ? 'victory' : 'defeat', entities[`${winner}Hero`], true);
  return true;
}
