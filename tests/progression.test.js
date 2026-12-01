import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/engine/gameState.js';
import { rewardCreepDeath } from '../src/engine/progression.js';

const transitionXp = [
  240, 400, 520, 600, 680, 760, 800, 820, 840, 860,
  880, 1000, 1050, 1100, 1150, 1200, 1250, 1300, 1350, 1500,
  1750, 2000, 2250, 2500, 3500, 4500, 5500, 6500, 7500,
];

function grant(state, xpBounty) {
  rewardCreepDeath(state, { x: state.hero.x, y: state.hero.y, team: 'dire', xpBounty });
}

test('creep XP advances every level at the specified threshold up to 30', () => {
  const state = createGameState();
  const { hero } = state;
  const initial = { ...hero };
  for (const [index, xp] of transitionXp.entries()) {
    assert.equal(hero.xpToNext, xp);
    grant(state, xp - 1);
    assert.equal(hero.level, index + 1);
    assert.equal(hero.xpToNext, 1);
    grant(state, 1);
    assert.equal(hero.level, index + 2);
  }
  assert.equal(hero.xpToNext, 0);
  assert.equal(hero.maxHp, initial.maxHp + 29 * 65);
  assert.equal(hero.hp, initial.hp + 29 * 65);
  assert.equal(hero.maxMana, initial.maxMana + 29 * 35);
  assert.equal(hero.mana, initial.mana + 29 * 35);
  assert.equal(hero.attackDamage, initial.attackDamage + 29 * 4);
  assert.equal(hero.baseAttackDamage, initial.baseAttackDamage + 29 * 4);
  assert.equal(hero.armor, initial.armor + 29 * 0.5);
  assert.ok(Math.abs(hero.hpRegen - (initial.hpRegen + 29 * 0.3)) < 1e-8);
  assert.ok(Math.abs(hero.manaRegen - (initial.manaRegen + 29 * 0.3)) < 1e-8);
  assert.equal(hero.skillPoints, initial.skillPoints + 29);

  const snapshot = { ...hero };
  grant(state, 10000);
  assert.deepEqual(hero, { ...snapshot, xp: snapshot.xp + 10000 });
});

test('one XP reward can cross multiple levels, including the final threshold', () => {
  const state = createGameState();
  grant(state, transitionXp.reduce((sum, xp) => sum + xp, 0) + 57);
  assert.equal(state.hero.level, 30);
  assert.equal(state.hero.xpToNext, 0);
  assert.equal(state.hero.skillPoints, 30);
});
