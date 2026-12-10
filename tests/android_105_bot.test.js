import assert from 'node:assert/strict';
import test from 'node:test';
import { createBot } from '../src/engine/bot.js';
import { createShadowFiendBot } from '../src/engine/botShadowFiend.js';
import { BOT_PROFILES } from '../src/engine/botProfiles.js';
import { canFinishSiegeSwing } from '../src/engine/botSafety.js';
import { setAttackTarget } from '../src/engine/targeting.js';
import { getMatchStats } from '../src/engine/matchStats.js';
import { laneToWorld } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';
import { createBotVision } from '../src/engine/vision.js';
import { createPudgeBotSkills } from '../src/engine/heroes/pudgeBot.js';
import { createSeededRandom } from '../src/engine/random.js';
import { spawnNeutralCamps } from '../src/engine/neutrals.js';
import { createLaneMatch } from './laneMatch.js';

function fixture(difficulty, hasTank = true, rivalDead = true) {
  const game = createLaneMatch({ skipPrematch: true, botEnabled: false, random: () => .9 });
  const { state } = game;
  const hero = state.entities.direHero, tower = state.entities.radiantT1;
  const tank = state.creeps.find((creep) => creep.team === hero.team);
  state.creeps = hasTank ? [tank] : [];
  state.units = state.units.filter((unit) => unit.type !== 'creep' || state.creeps.includes(unit));
  state.nextWaveAt = state.nextNeutralAt = Infinity;
  Object.assign(hero, laneToWorld(-255), { angle: Math.PI / 4 });
  Object.assign(state.hero, state.entities.radiantFountain.spawn ?? laneToWorld(-3100), {
    alive: !rivalDead, respawnTimer: 40,
  });
  if (hasTank) {
    Object.assign(tank, laneToWorld(-525), { hp: 550 });
    setAttackTarget(tower, tank.id);
  }
  const bot = createBot(game, 'dire', difficulty);
  const advance = (seconds) => {
    for (let i = 0; i < seconds / .04 && !state.matchResult; i++) {
      bot.update(.04);
      game.update(.04);
    }
  };
  return { game, bot, state, hero, tower, tank, advance };
}

for (const difficulty of Object.keys(BOT_PROFILES)) {
  test(`${difficulty} sieges with a tank and leaves on loss of its screen`, () => {
    const { state, hero, tower, tank, advance } = fixture(difficulty);
    advance(2.4);
    assert.ok(getMatchStats(state, 'dire').towerDamage > 0);
    assert.equal(tower.attackTargetId, tank.id);
    tank.hp = tower.attackDamage * 1.15;
    advance(.6);
    assert.notEqual(hero.attackTargetId, tower.id);
    assert.ok(distanceBetween({ x: hero.targetX, y: hero.targetY }, tower) > tower.attackRange);
  });
}

test('Pudge completes a started siege swing while the allied tank can take another shot', () => {
  const { state, hero, tower, tank } = fixture('hard');
  Object.assign(hero, laneToWorld(-595));
  hero.attackTargetId = tower.id;
  hero.windupRemaining = .4;
  tank.hp = 170;
  assert.ok(canFinishSiegeSwing(state, hero, tower));
  state.projectiles.push({ targetId: tank.id, damage: tower.attackDamage });
  assert.equal(canFinishSiegeSwing(state, hero, tower), false);
});

test('unsupported tower entry is blocked and a safe last blow ends the Classic match', () => {
  const empty = fixture('unfair', false);
  empty.advance(3);
  assert.ok(distanceBetween(empty.hero, empty.tower) >= empty.tower.attackRange);
  assert.equal(getMatchStats(empty.state, 'dire').towerDamage, 0);
  const finish = fixture('hard', true, false);
  finish.tower.hp = 5;
  finish.advance(2.5);
  assert.equal(finish.state.matchResult?.winner, 'dire');
  assert.equal(finish.state.matchResult?.reason, 'tower');
});

test('medium takes a visible rune rotation as a siege window while easy waits for a death', () => {
  for (const difficulty of ['easy', 'medium']) {
    const { game, state, advance } = fixture(difficulty, true, false);
    Object.assign(state.hero, laneToWorld(185, 320));
    game.issueHoldCommand(state.hero.id);
    advance(2.4);
    assert.equal(getMatchStats(state, 'dire').towerDamage > 0, difficulty === 'medium');
  }
});

test('advanced Shadow Fiend cancels a missed Shadowraze before paying its mana or cooldown', () => {
  const { game, state, hero } = fixture('hard', false, false);
  const enemy = state.hero;
  Object.assign(hero, laneToWorld(120), { angle: 3 * Math.PI / 4, mana: 500 });
  Object.assign(enemy, laneToWorld(-125));
  hero.abilities.raze = 4;
  const skills = createShadowFiendBot(game, hero, createBotVision(state, hero.team), BOT_PROFILES.hard);
  assert.ok(skills.use([], enemy));
  const cast = hero.casting;
  assert.ok(cast);
  const mana = hero.mana;
  const stop = game.issueStopCommand;
  let stopped = 0;
  game.issueStopCommand = (id) => { stopped++; stop(id); };
  Object.assign(enemy, laneToWorld(-290, 190));
  assert.ok(skills.cancelMiss(enemy, { x: -145, y: 120 }));
  assert.equal(stopped, 1);
  assert.equal(hero.casting, null);
  assert.equal(hero.mana, mana);
  assert.equal(hero.abilityCooldowns[cast.slot], 0);
});

test('a purchased Observer Ward is placed near a rune', () => {
  const { game, state, hero, advance } = fixture('hard', false);
  Object.assign(hero, state.couriers.dire.base);
  assert.ok(game.buyItem(hero.id, 'observer_ward'));
  Object.assign(hero, laneToWorld(230, -735));
  advance(6);
  assert.ok(state.wards.some((ward) => ward.team === 'dire' && !ward.sentry
    && state.map.wardSpots.some((spot) => distanceBetween(ward, spot) < 1)
    && state.map.runeSpots.some((spot) => distanceBetween(ward, spot) < 300)));
});

test('Pudge abandons a wound-up Hook if a creep enters the line before release', () => {
  const { game, state, hero, tank } = fixture('hard', true, false);
  const enemy = state.hero;
  hero.heroId = 'pudge';
  Object.assign(hero, laneToWorld(120), { mana: 700 });
  Object.assign(enemy, laneToWorld(-160));
  hero.abilities.meat_hook = 4;
  const vision = createBotVision(state, hero.team);
  const skills = createPudgeBotSkills(game, hero, () => true, () => true, vision, BOT_PROFILES.hard);
  assert.ok(skills.attack(enemy, 1, false));
  assert.ok(hero.faceTarget);
  Object.assign(tank, laneToWorld(-20));
  let stopped = 0;
  const stop = game.issueStopCommand;
  game.issueStopCommand = (id) => { stopped++; stop(id); };
  assert.ok(skills.finishHook(enemy, null, true));
  assert.equal(stopped, 1);
  assert.equal(state.hooks.length, 0);
  assert.equal(hero.mana, 700);
  assert.equal(hero.abilityCooldowns.Q, 0);
});

test('simulation randomness is reproducible with an explicit seed', () => {
  const take = (seed) => Array.from({ length: 8 }, createSeededRandom(seed));
  assert.deepEqual(take(105), take(105));
  assert.notDeepEqual(take(105), take(106));
});

test('advanced Shadow Fiends on either side take a camp in a clear lane window', () => {
  for (const [team, difficulty] of [['radiant', 'hard'], ['dire', 'unfair']]) {
    const game = createLaneMatch({ skipPrematch: true, botEnabled: false, random: () => .42 });
    const { state } = game;
    state.matchTime = 92;
    state.nextWaveAt = 120;
    state.nextNeutralAt = 120;
    state.creeps = [];
    state.units = state.units.filter((unit) => unit.type !== 'creep');
    assert.ok(spawnNeutralCamps(state, () => .42));
    const camp = state.map.camps.find((entry) => entry.faction === team);
    const hero = state.entities[team + 'Hero'];
    const rival = state.entities[(team === 'dire' ? 'radiant' : 'dire') + 'Hero'];
    Object.assign(rival, laneToWorld(team === 'dire' ? -3110 : 3110));
    game.issueHoldCommand(rival.id);
    Object.assign(hero, laneToWorld(camp.along * .8, camp.across), { level: 5, mana: 300 });
    hero.abilities.raze = 3;
    game.issueStopCommand(hero.id);
    const bot = createBot(game, team, difficulty);
    const targets = state.neutrals.filter(({ campId }) => campId === camp.id);
    for (let step = 0; step < 100; step++) {
      bot.update(.04);
      game.update(.04);
    }
    assert.ok(targets.some((target) => target.hp < target.maxHp), team);
  }
});
