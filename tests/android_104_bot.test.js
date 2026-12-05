import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_PROFILES } from '../src/engine/botProfiles.js';
import { createEngine } from '../src/engine/engine.js';
import { updateWaves } from '../src/engine/creeps.js';
import { laneToWorld, worldToLane } from '../src/engine/map.js';
import { getMatchStats } from '../src/engine/matchStats.js';
import { distanceBetween } from '../src/engine/movement.js';
import { createLaneMatch } from './laneMatch.js';

function place(game, hero, along, across = 0) {
  Object.assign(hero, laneToWorld(along, across));
  game.issueStopCommand(hero.id);
}

function lane(creeps = [], options) {
  const game = createLaneMatch({ random: () => .9, botDifficulty: 'unfair', ...options });
  const { state } = game;
  updateWaves(state, 0);
  state.nextWaveAt = Infinity;
  const kept = creeps.map(([id, along, hp]) => Object.assign(state.entities[id], laneToWorld(along), { hp }));
  state.units = state.units.filter((unit) => unit.type !== 'creep' || kept.includes(unit));
  state.creeps = kept;
  const bot = state.entities.direHero;
  place(game, state.hero, -1000);
  return { game, bot, state, kept };
}

test('a bot gives ground to an unopposed wave until friendly T1 fires on it', () => {
  const { game, bot, state, kept } = lane([['radiant-1-0', 110, 550], ['radiant-1-1', 140, 550]]);
  place(game, bot, 210);
  for (const creep of kept) {
    creep.aggroTargetId = bot.id;
    creep.aggroUntil = 2.3;
    creep.attackTargetId = bot.id;
  }
  game.update(.025);
  assert.equal(bot.attackTargetId, null);
  assert.ok(worldToLane(bot.targetX, bot.targetY).along > 260);
  game.update(1.3);
  assert.ok(kept.some((creep) => state.entities.direT1.attackTargetId === creep.id));
  assert.ok(getMatchStats(state, 'dire').creepDamageTaken < 25);
});

test('T1 prevents speculative harassment and denies, and focused bots cancel their cast to leave', () => {
  const { game, bot, state } = lane([['dire-1-0', -560, 25]], { botDifficulty: 'unfair' });
  const tower = state.entities.radiantT1;
  place(game, bot, -181);
  place(game, state.hero, -320);
  state.hero.hp = state.hero.maxHp * .75;
  game.update(.35);
  assert.ok(distanceBetween(bot, tower) > tower.attackRange);
  assert.equal(bot.attackTargetId, null);
  assert.equal(bot.casting, null);
  place(game, bot, -325);
  tower.attackTargetId = bot.id;
  assert.ok(game.castAbility(bot.id, 'Q'));
  game.update(.07);
  assert.equal(bot.casting, null);
  assert.ok(distanceBetween({ x: bot.targetX, y: bot.targetY }, tower) > tower.attackRange + 20);
});

test('exiting T1 replaces a pursuit path even when its remembered destination is already safe', () => {
  const { game, bot, state } = lane();
  const tower = state.entities.radiantT1;
  place(game, bot, -375);
  const safe = laneToWorld(-192);
  Object.assign(bot, { attackTargetId: tower.id, targetX: safe.x, targetY: safe.y,
    waypoints: [tower] });
  tower.attackTargetId = bot.id;
  game.update(.06);
  assert.equal(bot.attackTargetId, null);
  game.update(1.7);
  assert.ok(distanceBetween(bot, tower) > tower.attackRange + 20);
});

test('the enemy ranged creep wins priority over a high-health rival and a simultaneous deny', () => {
  const { game, bot, state, kept: [ranged] } = lane([['radiant-1-3', 51, 26], ['dire-1-0', 130, 23]]);
  place(game, state.hero, 108);
  bot.mana = 0;
  game.update(.015);
  assert.equal(bot.attackTargetId, ranged.id);
  game.update(.8);
  assert.ok(bot.lastHits > 0);
});

test('a contested purchase leaves stash on the next decision and is delivered at a safe meeting point', () => {
  const { game, bot, state } = lane();
  place(game, state.hero, 50);
  place(game, bot, 190);
  assert.ok(game.buyItem(bot.id, 'enchanted_mango', true));
  game.update(.06);
  const courier = state.couriers.dire;
  assert.equal(courier.status, 'delivering');
  assert.ok(courier.rendezvous);
  assert.ok(courier.cargo.some((item) => item.id === 'enchanted_mango'));
  assert.ok(!bot.stash.some(Boolean));
  let delivered = false;
  for (let step = 0; step < 350 && !delivered; step++) {
    game.update(.1);
    delivered = bot.inventory.concat(bot.backpack).some((item) => item?.id === 'enchanted_mango')
      || state.itemEffects.some((effect) => effect.id === 'mango');
  }
  assert.ok(getMatchStats(state, 'dire').courierDeliveries >= 1);
  assert.ok(delivered);
});

test('a bot returning to fountain collects stash even with a dead courier and full storage', () => {
  const { game, bot, state } = lane();
  const courier = state.couriers.dire;
  bot.gold = 3000;
  Object.assign(bot, courier.base);
  for (let i = 0; i < 9; i++) assert.ok(game.buyItem(bot.id, 'iron_branch'));
  place(game, bot, 210);
  assert.ok(game.buyItem(bot.id, 'boots', true));
  courier.alive = false;
  courier.respawnTimer = 30;
  Object.assign(bot, courier.base);
  game.issueStopCommand(bot.id);
  game.update(.06);
  assert.ok(!bot.stash.some(Boolean));
  assert.ok(bot.inventory.concat(bot.backpack).some((item) => item?.id === 'boots'));
});

test('a courier waits for the bot to clear two slots during the same handoff', () => {
  const { game, bot, state } = lane();
  const courier = state.couriers.dire;
  bot.gold = 4000;
  Object.assign(bot, courier.base);
  for (let i = 0; i < 9; i++) assert.ok(game.buyItem(bot.id, 'iron_branch'));
  place(game, bot, 250);
  for (const id of ['boots', 'blink_dagger']) assert.ok(game.buyItem(bot.id, id, true));
  for (let tick = 0; tick < 240 && courier.status !== 'returning'; tick++) game.update(.1);
  const carried = bot.inventory.concat(bot.backpack);
  assert.ok(carried.some((item) => item?.id === 'boots'));
  assert.ok(carried.some((item) => item?.id === 'blink_dagger'));
  assert.equal(getMatchStats(state, 'dire').courierDeliveries, 1);
});

test('every difficulty starts from the same rules, earns passive income at the same rate and never orders Quelling Blade', () => {
  const initial = new Map();
  for (const heroId of ['shadow_fiend', 'pudge']) {
    for (const botDifficulty of Object.keys(BOT_PROFILES)) {
      const game = createEngine({ direHeroId: heroId, botDifficulty, skipPrematch: true, random: () => .62 });
      const { state } = game;
      const bot = state.entities.direHero;
      const stats = ({ gold, xp, hp, mana, attackDamage, baseAttackDamage, hpRegen, manaRegen, abilityCooldowns }) =>
        ({ gold, xp, hp, mana, attackDamage, baseAttackDamage, hpRegen, manaRegen, abilityCooldowns: { ...abilityCooldowns } });
      if (!initial.has(heroId)) initial.set(heroId, stats(bot));
      assert.deepEqual(stats(bot), initial.get(heroId));
      state.creeps.length = 0;
      state.units = state.units.filter((unit) => unit.type !== 'creep');
      state.nextWaveAt = Infinity;
      const buy = game.buyItem;
      game.buyItem = (...args) => {
        assert.notEqual(args[1], 'quelling_blade');
        return buy(...args);
      };
      game.update(5);
      assert.equal(bot.xp, 0);
      assert.equal(bot.baseAttackDamage, initial.get(heroId).baseAttackDamage);
      assert.equal(state.matchStats.dire.goldEarned, state.matchStats.radiant.goldEarned);
      assert.ok(Math.abs(state.matchStats.dire.goldEarned - 7.5) < 1e-8);
    }
  }
});
