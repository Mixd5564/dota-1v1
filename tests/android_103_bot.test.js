import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_PROFILES } from '../src/engine/botProfiles.js';
import { BOT_SHOP_ITEMS } from '../src/engine/botShop.js';
import { createEngine } from '../src/engine/engine.js';
import { getPlayableHeroes } from '../src/engine/heroes/index.js';
import { ITEMS } from '../src/engine/items.js';
import { laneToWorld } from '../src/engine/map.js';
import { getMatchStats } from '../src/engine/matchStats.js';

test('local duel samples the playable roster on start and rematch, and mirrors the player when selected', () => {
  const rolls = [0, .99, 0];
  const game = createEngine({ random: () => rolls.shift() });
  game.startNewMatch({ radiantHeroId: 'pudge', mirrorOnly: false });
  const heroes = getPlayableHeroes();
  assert.equal(game.state.direHeroId, heroes[0].id);
  game.resetMatch();
  assert.equal(game.state.direHeroId, heroes.at(-1).id);
  game.resetMatch();
  assert.equal(game.state.direHeroId, heroes[0].id);
  game.startNewMatch({ radiantHeroId: 'pudge', mirrorOnly: true });
  assert.equal(game.state.direHeroId, 'pudge');
  game.startNewMatch({ mode: 'sandbox', radiantHeroId: 'pudge', direHeroId: 'shadow_fiend', mirrorOnly: false });
  assert.equal(game.state.direHeroId, 'shadow_fiend');
});

test('the bot shop can order every item in the live catalog using normal shop rules', () => {
  assert.deepEqual(BOT_SHOP_ITEMS, Object.keys(ITEMS));
  const game = createEngine({ botEnabled: false, skipPrematch: true });
  for (const id of BOT_SHOP_ITEMS) {
    game.resetMatch();
    const hero = game.state.entities.direHero;
    hero.gold = Math.max(hero.gold, ITEMS[id].cost);
    assert.ok(game.buyItem(hero.id, id, true, true), id);
    assert.equal(hero.gold, Math.max(600, ITEMS[id].cost) - ITEMS[id].cost, id);
  }
});

function simulate(heroId, botDifficulty) {
  const game = createEngine({ botDifficulty, direHeroId: heroId, skipPrematch: true,
    winCondition: 'ancient', random: () => .81 });
  const { state } = game;
  const { direHero: bot } = state.entities;
  Object.assign(state.hero, laneToWorld(-370));
  game.issueHoldCommand();
  const deliveries = new Set(), activations = new Set();
  let longestStall = 0, stall = 0;
  for (let tick = 0; tick < 3000; tick++) {
    const { x, y } = bot;
    const cargo = state.couriers.dire.cargo.map(({ instance }) => instance);
    game.update(.1);
    for (const item of bot.inventory.concat(bot.backpack)) {
      if (item && cargo.includes(item.instance)) deliveries.add(item.id);
    }
    for (const id of ['tango', 'salve', 'clarity', 'bottle', 'phase']) {
      if (bot.modifiers[id]) activations.add(id);
    }
    for (const effect of state.itemEffects) {
      if (effect.sourceId === bot.id) activations.add(effect.id);
    }
    const target = state.entities[bot.attackTargetId];
    const traveling = bot.alive && !bot.casting && bot.waypoints.length
      && (!target || Math.hypot(bot.x - target.x, bot.y - target.y) > bot.attackRange + 25);
    stall = traveling && Math.hypot(bot.x - x, bot.y - y) < .02 ? stall + .1 : 0;
    longestStall = Math.max(stall, longestStall);
    assert.ok([bot.x, bot.y, bot.hp, bot.mana, bot.gold].every(Number.isFinite));
    game.consumeSoundEvents();
  }
  assert.ok(state.matchTime >= 299.9);
  const stats = getMatchStats(state, 'dire');
  return {
    heroId, botDifficulty, lh: stats.lastHits, dn: stats.denies, worth: Math.round(stats.netWorth),
    damage: Math.round(stats.heroDamage), runes: stats.runesPicked, casts: stats.razeCasts + stats.hookCasts,
    items: stats.inventory.map((item) => item?.id ?? '—'), delivered: [...deliveries], used: [...activations],
    longestStall: Math.round(longestStall * 10) / 10,
  };
}

test('five-minute lane simulations for both heroes show more denies at each difficulty', (t) => {
  const difficulties = Object.keys(BOT_PROFILES);
  const denies = difficulties.map(() => 0);
  for (const heroId of ['shadow_fiend', 'pudge']) {
    const results = difficulties.map((difficulty) => simulate(heroId, difficulty));
    for (const result of results) t.diagnostic(JSON.stringify(result));
    results.forEach(({ dn }, rank) => { denies[rank] += dn; });
    const boss = results.at(-1);
    assert.ok(boss.lh >= 12 && boss.dn >= 5, JSON.stringify(boss));
    assert.ok(boss.worth >= 1200 && boss.items.filter((item) => item !== '—').length >= 4, JSON.stringify(boss));
    assert.ok(boss.delivered.length >= 2 && boss.used.length >= 1 && boss.casts >= 2, JSON.stringify(boss));
    assert.ok(boss.longestStall < 8, JSON.stringify(boss));
  }
  for (let rank = 1; rank < denies.length; rank++) {
    assert.ok(denies[rank] > denies[rank - 1], `Denies must increase across both heroes: ${denies.join(' < ')}`);
  }
});
