import assert from 'node:assert/strict';
import test from 'node:test';
import { LEVEL_THRESHOLDS, PASSIVE_GOLD_PER_SECOND, STARTING_GOLD } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { laneToWorld, worldToLane } from '../src/engine/map.js';
import { getMatchDuration, getMatchStats } from '../src/engine/matchStats.js';
import { getLevelProgress, grantXp } from '../src/engine/progression.js';
import { getNextRuneInfo, RUNE_INTERVAL } from '../src/engine/runes.js';
import { formatMatchClock } from '../src/ui/matchClock.js';
import { renderMatchResults } from '../src/ui/matchResults.js';

test('night prematch ends exactly at zero and the regular match schedule begins', () => {
  const game = createEngine({ botEnabled: false });
  const { state, state: { dayNight, hero } } = game;
  assert.deepEqual([state.matchTime, dayNight.phase, dayNight.nightFactor, dayNight.timeUntilSwitch],
    [-90, 'night', 1, 90]);
  assert.equal(formatMatchClock(state.matchTime), '-1:30');
  assert.equal(getNextRuneInfo(state.matchTime).remaining, RUNE_INTERVAL + 90);
  assert.equal(state.entities.radiantT1.fortified, undefined);
  game.update(89.999);
  assert.equal(dayNight.phase, 'night');
  assert.equal(formatMatchClock(state.matchTime), '-0:01');
  assert.equal(state.creeps.length, 0);
  assert.ok(state.runes.every((rune) => !rune));
  assert.equal(hero.gold, STARTING_GOLD);
  assert.equal(state.entities.direHero.gold, STARTING_GOLD);
  assert.equal(state.entities.radiantT1.fortified, false);
  game.update(.001);
  assert.equal(state.matchTime, 0);
  assert.equal(formatMatchClock(state.matchTime), '00:00');
  assert.equal(dayNight.phase, 'day');
  assert.equal(dayNight.nightFactor, 1);
  assert.equal(state.creeps.length, 8);
  assert.equal(state.nextWaveAt, 30);
  assert.equal(state.nextRuneAt, RUNE_INTERVAL);
  assert.ok(state.runes.every((rune) => !rune));
  assert.equal(hero.gold, STARTING_GOLD);
  game.update(3);
  assert.ok(Math.abs(dayNight.nightFactor - .5) < 1e-8);
  assert.ok(Math.abs(hero.gold - STARTING_GOLD - 3 * PASSIVE_GOLD_PER_SECOND) < 1e-8);
  state.matchTime = RUNE_INTERVAL - .01;
  state.nextWaveAt = Infinity;
  game.update(.01);
  assert.ok(state.runes.every((rune) => rune?.type === 'water'));
  state.matchTime = 299.99;
  game.update(.01);
  assert.equal(dayNight.phase, 'night');
  assert.equal(dayNight.timeUntilSwitch, 300);
});

test('duel skip starts in daylight with a wave and remains selected for replay', () => {
  const game = createEngine({ botEnabled: false });
  assert.equal(game.sandboxSkipPrematch(), false);
  game.startNewMatch({ skipPrematch: true });
  for (let replay = 0; replay < 2; replay++) {
    const { state } = game;
    assert.deepEqual([state.matchTime, state.dayNight.phase, state.dayNight.nightFactor, state.waveCount],
      [0, 'day', 0, 1]);
    assertAtFountains(state);
    game.update(1);
    game.resetMatch();
  }
});

test('sandbox skip starts the wave once and preserves the remaining times of active actions', () => {
  const game = createEngine({ mode: 'sandbox', skipPrematch: true, botEnabled: false });
  const { state, state: { hero } } = game;
  assert.equal(state.matchTime, -90);
  assert.equal(game.sandboxSpawnRune(), false);
  assert.equal(game.sandboxToggleDayNight(), 'night');
  assertAtFountains(state);
  assert.ok(game.triggerGlyph('radiant'));
  assert.ok(game.buyItem(hero.id, 'observer_ward'));
  const slot = hero.inventory.findIndex((item) => item?.id === 'observer_ward');
  const ward = laneToWorld(worldToLane(hero.x, hero.y).along + 70, 60);
  assert.ok(game.issueWardCommand(slot, ward.x, ward.y));
  assert.equal(state.wards.length, 1);
  game.update(1);
  const wardRemaining = state.wards[0].expiresAt - state.matchTime;
  const glyphRemaining = state.glyph.radiant.activeUntil - state.matchTime;
  assert.equal(game.sandboxSkipPrematch(), true);
  assert.deepEqual([state.matchTime, state.dayNight.phase, state.waveCount], [0, 'day', 1]);
  assert.equal(state.wards[0].expiresAt, wardRemaining);
  assert.equal(state.glyph.radiant.activeUntil, glyphRemaining);
  assert.equal(hero.gold, STARTING_GOLD);
  assert.equal(game.sandboxSkipPrematch(), false);
  assert.equal(state.creeps.length, 8);
  game.resetMatch();
  assert.equal(state.matchTime, -90);
  assert.equal(state.creeps.length, 0);
  assertAtFountains(state);
});

function assertAtFountains(state) {
  for (const { faction, x, y } of state.map.bases) {
    const hero = state.entities[faction + 'Hero'];
    assert.deepEqual([hero.x, hero.y], [x, y]);
    const mid = laneToWorld(0);
    const pointsTowardMid = Math.cos(hero.angle) * (mid.x - x) + Math.sin(hero.angle) * (mid.y - y);
    assert.ok(pointsTowardMid > 0);
  }
}

test('the bot buys at the fountain and gets to its high ground before the first wave', () => {
  for (const botDifficulty of ['easy', 'medium', 'hard']) {
    const game = createEngine({ botDifficulty, random: () => .9 });
    const { state, state: { entities: { direHero } } } = game;
    assertAtFountains(state);
    game.update(1);
    assert.equal(direHero.inventory[0]?.id, 'tango');
    assert.ok(worldToLane(direHero.x, direHero.y).along < 3200);
    game.update(19);
    const along = worldToLane(direHero.x, direHero.y).along;
    assert.ok(along >= state.map.direStairs.highAlong - 25 && along < 350, `${botDifficulty}: ${along}`);
    assert.equal(state.creeps.length, 0);
  }
  const skipped = createEngine({ skipPrematch: true });
  assertAtFountains(skipped.state);
  skipped.update(1);
  assert.ok(worldToLane(skipped.state.entities.direHero.x, skipped.state.entities.direHero.y).along < 3200);
});

test('a prematch kill keeps its negative timeline stamp and zero rate in match results', () => {
  const game = createEngine({ botEnabled: false });
  const { state, state: { hero, entities: { direHero } } } = game;
  state.matchTime = -34;
  Object.assign(direHero, laneToWorld(-20));
  state.projectiles.push({ x: direHero.x, y: direHero.y, attackerId: hero.id, targetId: direHero.id, damage: 1000, speed: 900 });
  game.update(.01);
  assert.equal(state.matchStats.timeline[0].type, 'first_blood');
  assert.equal(formatMatchClock(state.matchStats.timeline[0].time), '-0:34');
  assert.ok(getMatchStats(state, hero.team).goldEarned > 0);
  grantXp(state, hero, 90);
  assert.deepEqual([getMatchStats(state, hero.team).gpm, getMatchStats(state, hero.team).xpm, getMatchDuration(state)], [0, 0, 0]);
  state.matchResult = { matchTime: state.matchTime, winner: hero.team, reason: 'kills' };
  const fields = Object.fromEntries(['resultTitle', 'resultReason', 'resultScore', 'resultStats', 'resultTimeline']
    .map((key) => [key, { classList: { toggle() {} } }]));
  renderMatchResults(fields, state);
  assert.match(fields.resultTimeline.innerHTML, /<time>-0:34<\/time>/);
  assert.match(fields.resultScore.textContent, /^00:00/);
});

test('level progress fills, carries surplus on level up and stays full at level 30', () => {
  const { state, state: { hero } } = createEngine({ botEnabled: false });
  assert.deepEqual(getLevelProgress(hero), { percent: 0, earned: 0, required: 240, remaining: 240, maxLevel: false });
  grantXp(state, hero, 120);
  assert.equal(getLevelProgress(hero).percent, 50);
  grantXp(state, hero, 160);
  assert.equal(hero.level, 2);
  assert.deepEqual(getLevelProgress(hero), { percent: 10, earned: 40, required: 400, remaining: 360, maxLevel: false });
  grantXp(state, hero, LEVEL_THRESHOLDS.at(-1) - hero.xp);
  assert.equal(hero.level, 30);
  assert.deepEqual(getLevelProgress(hero), { percent: 100, maxLevel: true });
});
