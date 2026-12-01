import assert from 'node:assert/strict';
import test from 'node:test';
import { LEVEL_THRESHOLDS } from '../src/engine/config.js';
import { createLaneMatch } from './laneMatch.js';
import { createMatchStats, getMatchStats, getNetWorth } from '../src/engine/matchStats.js';
import { grantXp } from '../src/engine/progression.js';
import { pickupRune } from '../src/engine/runes.js';

const step = 1 / 120;
function strike(engine, attacker, target, damage) {
  engine.state.projectiles.push({ x: target.x, y: target.y, attackerId: attacker.id, targetId: target.id, damage, speed: 900 });
  engine.update(step);
}

test('GPM and XPM use earned income and elapsed time while Net Worth includes pending orders only once', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { state } = engine;
  const { hero, couriers: { radiant: courier } } = state;
  assert.equal(getMatchStats(state, 'radiant').gpm, 0);
  assert.equal(getNetWorth(hero, courier), 700);
  state.nextWaveAt = Infinity;
  engine.update(2);
  grantXp(state, hero, 90);
  hero.gold += 1000;
  assert.ok(engine.buyItem(hero.id, 'boots'));
  assert.ok(engine.commandCourierDeliver(hero.team));
  assert.ok(engine.buyItem(hero.id, 'power_treads'));
  assert.ok(engine.buyItem(hero.id, 'tp_scroll'));
  const stats = getMatchStats(state, 'radiant');
  assert.ok(Math.abs(stats.gpm - 90) < 1e-7);
  assert.ok(Math.abs(stats.xpm - 2700) < 1e-7);
  assert.ok(Math.abs(stats.netWorth - 1703) < 1e-7);
  const treads = hero.stash.find((item) => item?.id === 'power_treads');
  const boots = { id: 'boots' };
  hero.inventory[1] = boots;
  treads.components = [boots];
  assert.ok(Math.abs(getNetWorth(hero, courier) - stats.netWorth) < 1e-7);
});

test('released Razes count once, record actual enemy damage, and store objectives with match time', () => {
  const engine = createLaneMatch({ botEnabled: false, random: () => .9, botDifficulty: 'hard' });
  const { state } = engine;
  state.nextWaveAt = Infinity;
  const { hero, entities: { direHero: rival, direT1 } } = state;
  Object.assign(hero, { x: 1200, y: 1200, angle: 0 });
  Object.assign(rival, { x: 1305, y: 1200, hpRegen: 0 });
  engine.issueStopCommand();
  grantXp(state, hero, LEVEL_THRESHOLDS[5]);
  assert.ok(engine.levelUpAbility(hero.id, 'raze'));
  assert.ok(engine.castAbility(hero.id, 'Q'));
  engine.update(.1);
  engine.issueStopCommand();
  assert.equal(getMatchStats(state, 'radiant').razeCasts, 0);
  assert.ok(engine.castAbility(hero.id, 'Q'));
  engine.update(.55);
  let stats = getMatchStats(state, 'radiant');
  assert.equal(stats.razeAccuracy, 100);
  assert.equal(stats.razeHits, 1);
  assert.ok(Math.abs(stats.heroDamage - (rival.maxHp - rival.hp)) < 1e-8);
  assert.ok(engine.castAbility(hero.id, 'E'));
  engine.update(.55);
  assert.equal(getMatchStats(state, 'radiant').razeAccuracy, 50);

  const rune = { type: 'water', x: rival.x, y: rival.y };
  state.runes[0] = rune;
  assert.ok(pickupRune(state, rival, rune));
  rival.hp = 1;
  strike(engine, hero, rival, 300);
  direT1.hp = 12;
  strike(engine, hero, direT1, 300);
  stats = getMatchStats(state, 'radiant');
  const bot = getMatchStats(state, 'dire');
  assert.equal(stats.kills, 1);
  assert.equal(stats.towerDamage, 12);
  assert.equal(bot.deaths, 1);
  assert.equal(bot.runesPicked, 1);
  assert.equal(state.matchResult.winner, 'radiant');
  assert.deepEqual(state.matchStats.timeline.map(({ type, actor, target }) => [type, actor, target]), [
    ['level_6', 'player', hero.id], ['first_blood', 'player', rival.id], ['tower_destroyed', 'player', direT1.id],
  ]);
  assert.equal(state.matchStats.timeline.at(-1).time, state.matchResult.matchTime);
  engine.resetMatch();
  assert.deepEqual(state.matchStats, createMatchStats());
  assert.equal(state.botDifficulty, 'hard');
  assert.equal(state.matchResult, null);
  assert.equal(getMatchStats(state, 'radiant').kills, 0);
});

test('a second hero kill is recorded separately and awards the duel to the bot', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { state } = engine;
  state.nextWaveAt = Infinity;
  const { hero, entities: { direHero } } = state;
  for (let n = 0; n < 2; n++) {
    hero.hp = 1;
    strike(engine, direHero, hero, 300);
    if (n === 0) engine.update(hero.respawnTimer + step);
  }
  assert.equal(state.matchResult.winner, 'dire');
  assert.deepEqual(state.matchStats.timeline.map(({ type, actor }) => [type, actor]),
    [['first_blood', 'bot'], ['hero_kill', 'bot']]);
});
