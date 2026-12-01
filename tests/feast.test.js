import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getAbilityStats, prepareCast } from '../src/engine/abilities.js';
import { getAttackPoint, getAttackSpeed } from '../src/engine/attributes.js';
import { createEngine } from '../src/engine/engine.js';
import { laneToWorld } from '../src/engine/map.js';
import { ICONS } from '../src/ui/icons.js';

const TICK = 1 / 120;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
function setup() {
  const game = createEngine({ mode: 'sandbox', botEnabled: false, random: () => .9 });
  game.sandboxSkipPrematch();
  const state = game.state;
  const { hero, entities: { direHero: rival } } = state;
  state.nextWaveAt = Infinity;
  state.units = [hero, rival];
  state.trees = [];
  for (const [unit, across] of [[hero, -45], [rival, 55]]) {
    Object.assign(unit, laneToWorld(0, across), { hpRegen: 0, manaRegen: 0, angle: Math.PI / 4 });
    game.issueStopCommand(unit.id);
  }
  return { game, state, hero, rival };
}

test('the official Feast icon has a valid PNG signature and resolves through HUD icons', () => {
  const png = readFileSync(new URL('../public/assets/icons/nevermore_frenzy.png', import.meta.url));
  assert.ok(png.length > 8);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(ICONS.feast, '/assets/icons/nevermore_frenzy.png');
});

for (const [index, attackSpeed] of [40, 50, 60, 70].entries()) {
  test(`Feast rank ${index + 1} consumes mana and souls and adds ${attackSpeed} attack speed for eight seconds`, () => {
    const { game, state, hero } = setup();
    hero.level = index * 2 + 1;
    hero.skillPoints = 20;
    for (let rank = 0; rank <= index; rank++) assert.ok(game.levelUpAbility(hero.id, 'feast'));
    assert.ok(game.levelUpAbility(hero.id, 'raze'));
    hero.mana = 280;
    hero.souls = 4;
    assert.equal(game.castAbility(hero.id, 'D'), false);
    hero.souls = 10;
    hero.mana = 74;
    assert.equal(game.castAbility(hero.id, 'D'), false);
    assert.equal(hero.souls, 10);
    hero.mana = 280;
    const speed = getAttackSpeed(hero), attackPoint = getAttackPoint(hero);
    assert.ok(game.castAbility(hero.id, 'D'));
    assert.equal(hero.mana, 205);
    assert.equal(hero.souls, 5);
    assert.equal(hero.abilityCooldowns.D, 16);
    assert.equal(hero.modifiers.feast.remaining, 8);
    assert.equal(getAttackSpeed(hero), speed + attackSpeed);
    assert.ok(getAttackPoint(hero) < attackPoint);
    near(getAbilityStats(hero, 'Q').castPoint, .55 / 1.2);
    near(getAbilityStats(hero, 'R').castPoint, 1.67 / 1.2);
    assert.equal(state.itemEffects.at(-1).unitId, hero.id);
    assert.equal(prepareCast(hero, 'D'), null);
    game.update(7.99);
    assert.ok(hero.modifiers.feast.remaining > 0);
    game.update(.01);
    assert.equal(hero.modifiers.feast, undefined);
    assert.equal(getAttackSpeed(hero), speed);
    near(getAttackPoint(hero), attackPoint);
    near(hero.abilityCooldowns.D, 8);
  });
}

test('Feast adds one soul to a last hit, deny, and hero kill up to Necromastery cap', () => {
  const { game, state, hero, rival } = setup();
  assert.ok(game.levelUpAbility(hero.id, 'feast'));
  hero.souls = 10;
  assert.ok(game.castAbility(hero.id, 'D'));
  function finish(target) {
    target.hp = 1;
    state.projectiles.push({ ...target, attackerId: hero.id, targetId: target.id, damage: 90, speed: 800 });
    game.update(TICK);
    assert.equal(target.alive, false);
  }
  const creep = (team) => ({ id: team + '-feast-test', type: 'creep', team, alive: true,
    radius: 15, x: rival.x, y: rival.y, modifiers: {}, armor: 0, hp: 100, maxHp: 100, goldBounty: 0, xpBounty: 0 });
  for (const team of ['dire', 'radiant']) {
    const target = creep(team);
    state.entities[target.id] = target;
    finish(target);
  }
  assert.equal(hero.lastHits, 1);
  assert.equal(hero.denies, 1);
  assert.equal(hero.souls, 9);
  finish(rival);
  assert.equal(hero.souls, 13);
  hero.souls = 19;
  const another = creep('dire');
  state.entities[another.id] = another;
  finish(another);
  assert.equal(hero.souls, 20);
});

test('Cyclone leaves the Feast countdown running and death clears its speed bonus', () => {
  const { game, state, hero, rival } = setup();
  assert.ok(game.levelUpAbility(hero.id, 'feast'));
  hero.souls = 9;
  assert.ok(game.castAbility(hero.id, 'D'));
  rival.inventory[0] = { id: 'cyclone', cooldown: 0 };
  assert.ok(game.issueCycloneCommand(0, hero.id, rival.id));
  game.update(1);
  assert.ok(hero.modifiers.cyclone);
  near(hero.modifiers.feast.remaining, 7);
  game.update(1.51);
  assert.equal(hero.modifiers.cyclone, undefined);
  state.projectiles.push({ ...hero, attackerId: rival.id, targetId: hero.id, speed: 800, damage: 2000 });
  game.update(TICK);
  assert.equal(hero.alive, false);
  assert.equal(hero.modifiers.feast, undefined);
  near(hero.attackCooldown, hero.baseAttackTime * 100 / getAttackSpeed(hero));
});
