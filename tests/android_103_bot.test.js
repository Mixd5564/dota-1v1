import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_SHOP_ITEMS } from '../src/engine/botShop.js';
import { createEngine } from '../src/engine/engine.js';
import { getPlayableHeroes } from '../src/engine/heroes/index.js';
import { ITEMS } from '../src/engine/items.js';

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

test('the bot shop uses the live catalog while Quelling Blade remains available to the player', () => {
  assert.deepEqual(BOT_SHOP_ITEMS, Object.keys(ITEMS).filter((id) => id !== 'quelling_blade'));
  assert.ok(ITEMS.quelling_blade);
  const game = createEngine({ botEnabled: false, skipPrematch: true });
  for (const id of BOT_SHOP_ITEMS) {
    game.resetMatch();
    const hero = game.state.entities.direHero;
    hero.gold = Math.max(hero.gold, ITEMS[id].cost);
    assert.ok(game.buyItem(hero.id, id, true, true), id);
    assert.equal(hero.gold, Math.max(600, ITEMS[id].cost) - ITEMS[id].cost, id);
  }
});
