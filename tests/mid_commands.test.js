import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { GLYPH_COOLDOWN, GLYPH_DURATION, glyphCooldown, updateFortification } from '../src/engine/glyph.js';
import { laneToWorld, worldToLane } from '../src/engine/map.js';

const create = () => createLaneMatch({ botEnabled: false, mode: 'sandbox', random: () => 0.9 });
const step = 1 / 120;
function hit(state, target, source = state.entities.direHero) {
  state.projectiles.push({
    x: target.x, y: target.y, attackerId: source.id, targetId: target.id, damage: 50, speed: 900,
  });
}

test('directional move travels straight, meets the cliff head-on and keeps its bearing', () => {
  const engine = create();
  const { hero } = engine.state;
  const origin = laneToWorld(-280, 155);
  const target = laneToWorld(30, 210);
  const angle = Math.atan2(target.y - origin.y, target.x - origin.x);
  Object.assign(hero, origin, { angle: angle + Math.PI / 4 });
  engine.issueMoveCommand(target.x, target.y, hero.id, { directional: true });
  engine.update(step);
  assert.ok(Math.abs(hero.angle - angle - Math.PI / 4) < Math.PI / 4);
  assert.equal(hero.waypoints.length, 0);
  assert.equal(engine.state.moveMarkers[0].directional, true);

  engine.update(0.55);
  const distFromLine = (hero.x - origin.x) * Math.sin(angle) - (hero.y - origin.y) * Math.cos(angle);
  assert.ok(Math.abs(distFromLine) < 1e-7);
  engine.update(2);
  assert.equal(hero.directionalMove, false);
  const position = worldToLane(hero.x, hero.y);
  assert.ok(Math.abs(position.along + 132 + hero.radius) < 1e-7);
  assert.ok(position.across > 155);
  assert.ok(Math.abs(hero.angle - angle) < 1e-7);
  engine.update(0.2);
  assert.deepEqual(worldToLane(hero.x, hero.y), position);

  const nearby = laneToWorld(-200, 175);
  engine.issueMoveCommand(nearby.x, nearby.y, hero.id, { directional: true });
  engine.update(1);
  assert.ok(Math.hypot(hero.x - nearby.x, hero.y - nearby.y) < 1e-7);
});

test('Hold attacks in place, never chases, and Hold/Stop cancel windup and casting', () => {
  const engine = create();
  const { state } = engine;
  const { hero } = state;
  const enemy = state.entities.direHero;
  engine.sandboxToggleFreezeBot();
  const start = laneToWorld(-300);
  Object.assign(hero, start, { angle: 0 });
  Object.assign(enemy, { x: hero.x + 80, y: hero.y });
  engine.issueAttackCommand(enemy.id);
  engine.update(0.1);
  assert.ok(hero.windupRemaining > 0);
  engine.issueStopCommand();
  assert.equal(hero.windupRemaining, null);
  assert.equal(hero.cooldownRemaining, 0);

  engine.issueHoldCommand();
  engine.update(0.4);
  assert.ok(state.projectiles.some((p) => p.attackerId === hero.id));
  Object.assign(enemy, { x: 1400, y: 1400 });
  engine.update(0.15);
  assert.equal(hero.holdPosition, true);
  assert.deepEqual({ x: hero.x, y: hero.y }, start);
  engine.issueMoveCommand(start.x + 30, start.y);
  assert.equal(hero.holdPosition, false);

  engine.levelUpAbility(hero.id, 'raze');
  for (const cancel of [engine.issueHoldCommand, engine.issueStopCommand]) {
    const mana = hero.mana;
    assert.ok(engine.castAbility(hero.id, 'Q'));
    cancel();
    assert.equal(hero.casting, null);
    assert.equal(hero.mana, mana);
    assert.equal(hero.abilityCooldowns.Q, 0);
    hero.tpSlot.charges = 1;
    hero.tpSlot.cooldown = 0;
    assert.ok(engine.issueTpToFountain());
    cancel();
    assert.equal(hero.tpChannel, null);
    assert.equal(hero.mana, mana - 75);
    assert.equal(hero.tpSlot.charges, 0);
    assert.equal(hero.tpSlot.cooldown, 80);
  }
});

test('Glyph protects T1 for seven seconds and lane creeps for three seconds', () => {
  const engine = create();
  const { state } = engine;
  const tower = state.entities.radiantT1;
  assert.equal(state.glyph.radiant.charges, 1);
  assert.ok(engine.triggerGlyph('radiant'));
  assert.equal(state.glyph.radiant.charges, 0);
  assert.equal(glyphCooldown(state, 'radiant'), GLYPH_COOLDOWN);
  assert.equal(tower.fortified, true);
  assert.equal(state.entities.direT1.fortified, false);
  assert.equal(engine.triggerGlyph('radiant'), false);
  assert.ok(engine.consumeSoundEvents().some(({ id }) => id === 'glyph'));
  engine.update(1);
  const creep = state.creeps.find(({ team }) => team === 'radiant');
  assert.equal(creep.fortified, true);
  for (const unit of [tower, creep]) hit(state, unit);
  engine.update(step);
  assert.equal(tower.hp, tower.maxHp);
  assert.equal(creep.hp, creep.maxHp);
  assert.equal(state.combatTexts.filter(({ text }) => text === '0').length, 2);
  engine.update(2.99 - state.matchTime);
  assert.equal(creep.fortified, true);
  engine.update(0.01);
  assert.equal(creep.fortified, false);
  engine.update(0.1);
  for (const unit of [tower, creep]) hit(state, unit);
  engine.update(step);
  assert.ok(creep.hp < creep.maxHp);
  assert.equal(tower.hp, tower.maxHp);
  engine.update(6.99 - state.matchTime);
  assert.equal(tower.fortified, true);
  engine.update(0.01);
  assert.equal(tower.fortified, false);
  assert.equal(creep.fortified, false);
  for (const unit of [tower, creep]) hit(state, unit);
  engine.update(step);
  assert.ok(tower.hp < tower.maxHp && creep.hp < creep.maxHp);
  assert.equal(engine.triggerGlyph('radiant'), false);

});

test('Glyph keeps recharging through activation, stops at two and restarts after spending', () => {
  const engine = create();
  const { state } = engine;
  const glyph = state.glyph.radiant;
  assert.equal(glyph.charges, 1);
  state.matchTime = 359.99;
  updateFortification(state);
  assert.equal(glyph.charges, 1);
  state.matchTime = 360;
  updateFortification(state);
  assert.equal(glyph.charges, 2);
  assert.equal(glyphCooldown(state, 'radiant'), 0);
  assert.ok(engine.triggerGlyph('radiant'));
  assert.equal(glyph.charges, 1);
  assert.equal(glyphCooldown(state, 'radiant'), GLYPH_COOLDOWN);
  assert.equal(engine.triggerGlyph('radiant'), false);
  assert.equal(glyph.charges, 1);
  state.matchTime += GLYPH_DURATION;
  assert.ok(engine.triggerGlyph('radiant'));
  assert.equal(glyph.charges, 0);
  assert.equal(glyphCooldown(state, 'radiant'), GLYPH_COOLDOWN - GLYPH_DURATION);
  state.matchTime = 720;
  updateFortification(state);
  assert.equal(glyph.charges, 1);
  assert.equal(glyphCooldown(state, 'radiant'), 360);
  state.matchTime = 1080;
  updateFortification(state);
  assert.equal(glyph.charges, 2);
  assert.equal(glyph.readyAt, null);
});

test('sandbox refresh fills Glyph and WTF permits activation with zero charges', () => {
  const engine = create();
  const { state } = engine;
  const glyph = state.glyph.radiant;
  assert.ok(engine.triggerGlyph('radiant'));
  engine.update(GLYPH_DURATION);
  assert.ok(engine.sandboxToggleWtf());
  assert.ok(engine.triggerGlyph('radiant'));
  assert.equal(glyph.charges, 0);
  assert.equal(glyph.readyAt, 360);
  assert.equal(engine.triggerGlyph('radiant'), false);
  engine.sandboxRefresh();
  assert.equal(glyph.charges, 2);
  assert.equal(glyphCooldown(state, 'radiant'), 0);
  assert.equal(engine.triggerGlyph('radiant'), false);
  engine.update(GLYPH_DURATION);
  assert.ok(engine.triggerGlyph('radiant'));
  assert.equal(glyph.charges, 2);
  assert.equal(glyph.readyAt, null);
});

test('only the hard bot uses Glyph after its low-health tower takes damage', () => {
  for (const botDifficulty of ['easy', 'medium', 'hard']) {
    const engine = createLaneMatch({ mode: 'sandbox', botDifficulty });
    const { state } = engine;
    const tower = state.entities.direT1;
    tower.hp = tower.maxHp * 0.34;
    engine.update(step);
    assert.equal(tower.fortified, false, botDifficulty);
    hit(state, tower, state.hero);
    engine.update(2 * step);
    assert.equal(tower.fortified, botDifficulty === 'hard', botDifficulty);
  }
});
