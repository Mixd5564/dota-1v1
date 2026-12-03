import assert from 'node:assert/strict';
import test from 'node:test';
import { BLINK_OVERSHOOT_RANGE, BLINK_RANGE, ITEM_CAST_RANGE, WARD_VISION } from '../src/engine/config.js';
import { laneToWorld } from '../src/engine/map.js';
import { createEngine } from '../src/engine/engine.js';
import { UI_LABELS } from '../src/ui/labels.js';
import { hoverRanges, mapRanges } from '../src/render3d/rangeGeometry.js';

test('directional ranges track the hero position and current heading', () => {
  const { state: { hero } } = createEngine();
  for (const [slot, distance, label] of [
    ['Q', 105, UI_LABELS.razeQ], ['W', 230, UI_LABELS.razeW], ['E', 355, UI_LABELS.razeE],
  ]) {
    for (const angle of [0, Math.PI / 2, Math.PI]) {
      Object.assign(hero, { x: 450, y: 550, angle });
      const [range] = hoverRanges(hero, { ability: slot });
      assert.ok(Math.abs(range.x - 450 - Math.cos(angle) * distance) < 1e-8, label);
      assert.ok(Math.abs(range.y - 550 - Math.sin(angle) * distance) < 1e-8, label);
      assert.equal(range.radius, 80, label);
      assert.equal(range.guideFrom, hero);
    }
  }
  assert.equal(hoverRanges(hero, { ability: 'P' })[0].radius, 480, UI_LABELS.auraD);
  assert.deepEqual(hoverRanges(hero, { ability: 'D' }), []);
  assert.equal(hoverRanges(hero, { ability: 'R' })[0].radius, 536, UI_LABELS.ultR);
});

test('Meat Hook uses the ranked engine reach and full capture diameter in its guide', () => {
  const { state: { hero } } = createEngine({ radiantHeroId: 'pudge' });
  const angle = Math.atan2(25, 50);
  for (const [rank, length] of [484.5, 498.75, 513, 527.25].entries()) {
    hero.abilities.meat_hook = rank + 1;
    const [guide] = hoverRanges(hero, { ability: 'Q', aim: { x: hero.x + 50, y: hero.y + 25 } });
    assert.ok(Math.abs(guide.radius - length) < 1e-8);
    assert.ok(Math.abs(guide.hookWidth - 114) < 1e-8);
    assert.equal(guide.angle, angle);
  }
});

test('inventory ranges reflect placement, charge and blink mechanics', () => {
  const { state: { hero } } = createEngine();
  for (const [id, expected] of [
    ['blink_dagger', [BLINK_RANGE, BLINK_OVERSHOOT_RANGE]], ['observer_ward', [ITEM_CAST_RANGE.observer_ward]], ['magic_stick', [660]],
    ['magic_wand', [660]], ['tango', [ITEM_CAST_RANGE.tango]], ['iron_branch', [ITEM_CAST_RANGE.iron_branch]],
  ]) {
    hero.inventory[0] = { id };
    assert.deepEqual(hoverRanges(hero, { itemIndex: 0 }).map(({ radius }) => radius), expected, id);
  }
});

test('Alt highlights living towers and active allied wards', () => {
  const { state } = createEngine();
  Object.assign(state.hero, laneToWorld(0));
  state.wards.push(
    { x: 10, y: 20, team: 'radiant', expiresAt: 3 },
    { x: 30, y: 40, team: 'radiant', expiresAt: state.matchTime },
    { x: 50, y: 60, team: 'dire', expiresAt: 3 },
  );
  assert.deepEqual(mapRanges(state, true, false).map(({radius}) => radius), [400, WARD_VISION]);
  const { x, y } = state.entities.direT1;
  Object.assign(state.wards[0], { x, y });
  assert.deepEqual(mapRanges(state, true, false).map(({radius}) => radius), [400, 400, WARD_VISION]);
  assert.deepEqual(mapRanges(state, false, false), []);
  state.entities.direT1.alive = false;
  assert.deepEqual(mapRanges(state, true, false).map(({radius}) => radius), [400, WARD_VISION]);
});
