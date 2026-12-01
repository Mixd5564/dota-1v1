import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../src/engine/engine.js';
import { computeMagicResistance, getAttackSpeed, getAttribute, getMagicResistanceBreakdown, magicDamage } from '../src/engine/attributes.js';
import { physicalDamage } from '../src/engine/modifiers.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

test('hero resistance combines base and Intelligence, and lane creeps have zero base resistance', () => {
  const { state } = createEngine({ skipPrematch: true, botEnabled: false });
  const { hero, creeps } = state;
  assert.equal(getAttribute(hero, 'int').total, 16);
  const { base, intelligence } = getMagicResistanceBreakdown(hero);
  assert.equal(base, .25);
  assert.equal(intelligence, .016);
  near(computeMagicResistance(hero), .266);
  assert.equal(computeMagicResistance(creeps[0]), 0);
  hero.level++;
  near(computeMagicResistance(hero), .269);
});

test('external sources multiply, invalid sources are ignored, and physical damage uses armor alone', () => {
  const { state, state: { hero } } = createEngine({ botEnabled: false });
  const before = physicalDamage(state, hero, 100);
  hero.modifiers = { shield: { magicResistance: .2 }, weakness: { magicResistance: -.15 }, invalid: { magicResistance: NaN } };
  near(magicDamage(hero, 100), 100 * .734 * .8 * 1.15);
  assert.equal(physicalDamage(state, hero, 100), before);
  hero.modifiers.immunity = { magicResistance: 10 };
  assert.equal(magicDamage(hero, 100), 0);
});

test('Power Treads change displayed attributes, resistance and the same attack-speed scale used by the interval', () => {
  const game = createEngine({ mode: 'sandbox', botEnabled: false });
  const { hero } = game.state;
  assert.equal(getAttackSpeed(hero), 120);
  game.sandboxAddGold(2000);
  assert.ok(game.buyItem(hero.id, 'power_treads'));
  assert.equal(getAttribute(hero, 'str').total, 29);
  assert.equal(getAttackSpeed(hero), 145);
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(getAttribute(hero, 'int').total, 26);
  near(computeMagicResistance(hero), .276);
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(getAttribute(hero, 'agi').total, 30);
  assert.equal(getAttackSpeed(hero), 155);
  near(computeMagicResistance(hero), .266);
  game.sandboxMaxLevel();
  assert.ok(game.learnTalent(hero.id, 10, 'left'));
  assert.ok(game.levelUpAbility(hero.id, 'feast'));
  hero.souls = 5;
  assert.ok(game.castAbility(hero.id, 'D'));
  assert.equal(getAttackSpeed(hero), 312);
  near(hero.attackCooldown, 180 / getAttackSpeed(hero));
});
