import assert from 'node:assert/strict';
import test from 'node:test';
import { RAZE_PREVIEW } from '../src/render3d/rangeIndicators.js';
import { hoverRanges } from '../src/render3d/rangeGeometry.js';
import { createEngine } from '../src/engine/engine.js';
import { laneToWorld } from '../src/engine/map.js';
import { ITEM_CAST_RANGE } from '../src/engine/config.js';
import { aimPoint, aimVector, castMobileAim, quickItemSlots } from '../src/ui/mobileAim.js';

const camera = { width: 844, height: 390, screenToWorld: (x, y) => ({ x: y, y: x }) };
test('all aimed Shadowrazes use the opaque rim and translucent fill preview', () => {
  const hero = createEngine().state.hero;
  for (const ability of ['Q', 'W', 'E']) {
    const [range] = hoverRanges(hero, { ability, aim: { x: 100, y: 200, angle: 0 } });
    assert.ok(range.razePreview && range.guideFrom === hero && range.radius > 0);
    assert.deepEqual([range.x, range.y], [100, 200]);
    assert.equal(hoverRanges(hero, { ability })[0].razePreview, undefined);
  }
  assert.equal(RAZE_PREVIEW.color, 0xff532d);
  assert.ok(RAZE_PREVIEW.edgeWidth >= 6 && RAZE_PREVIEW.fill >= .2 && RAZE_PREVIEW.fill < .5);
});
const aim = (mode, rest) => ({ mode, startX: 730, startY: 215, ...rest });

function fixture() {
  const game = createEngine({ radiantHeroId: 'pudge', botEnabled: false, skipPrematch: true, random: () => .9 });
  const { state } = game;
  const { hero } = state;
  const enemy = state.entities.direHero;
  Object.assign(hero, laneToWorld(-30), { mana: 1000 });
  Object.assign(enemy, { x: hero.x + 55, y: hero.y });
  hero.abilities.meat_hook = 4;
  hero.abilities.dismember = 3;
  hero.inventory[0] = { id: 'cyclone', cooldown: 0 };
  return { game, state, hero, enemy };
}

test('Hook deadzone, camera-relative direction and cancellation preserve mana and cooldown', () => {
  const { game, state, hero } = fixture();
  const gesture = aim('hook');
  assert.equal(castMobileAim(game, camera, gesture, 734, 217), false);
  assert.equal(castMobileAim(game, camera, gesture, 774, 215, { cancelled: true }), false);
  assert.equal(hero.abilityCooldowns.Q, 0);
  assert.equal(hero.mana, 1000);
  assert.ok(castMobileAim(game, camera, gesture, 774, 215));
  assert.equal(state.hooks.length, 1);
  assert.ok(Math.abs(state.hooks[0].angle - Math.PI / 2) < 1e-8);
});

test('Dismember taps the hero and can magnetize to a creep with the stick', () => {
  const tap = fixture();
  assert.ok(castMobileAim(tap.game, camera, aim('bite'), 730, 215));
  assert.equal(tap.hero.channelTargetId, tap.enemy.id);
  const swipe = fixture();
  const creep = swipe.state.creeps.find((unit) => unit.team === 'dire');
  Object.assign(creep, { x: swipe.hero.x, y: swipe.hero.y + 75 });
  assert.ok(castMobileAim(swipe.game, camera, aim('bite'), 745, 215));
  assert.equal(swipe.hero.channelTargetId, creep.id);
});

test('Eul taps immediately on self and swipes to the enemy hero', () => {
  const tap = fixture();
  assert.ok(castMobileAim(tap.game, camera, aim('cycloneTarget', { item: tap.hero.inventory[0], slot: 0 }), 730, 215));
  assert.equal(tap.hero.modifiers.cyclone?.self, true);
  const swipe = fixture();
  assert.ok(castMobileAim(swipe.game, camera, aim('cycloneTarget', { item: swipe.hero.inventory[0], slot: 0 }), 730, 243));
  assert.equal(swipe.enemy.modifiers.cyclone?.attackerId, swipe.hero.id);
});

test('quick items honor priority and a bottom slot still reaches max range downwards', () => {
  const inventory = ['tango', 'bottle', 'quelling_blade', 'wraith_band', 'cyclone', 'blink_dagger'].map((id) => ({ id }));
  assert.deepEqual(quickItemSlots(inventory), [5, 4, 1]);
  assert.deepEqual(quickItemSlots([null, inventory[3]]), []);
  const { hero } = fixture();
  const bottom = aim('blinkPlacement', { item: inventory[5], startY: 370, bottomGap: 20 });
  const point = aimPoint(camera, hero, bottom, aimVector(bottom, 730, 388));
  assert.ok(Math.abs(point.x - hero.x - ITEM_CAST_RANGE.blink_dagger) < 1e-8);
});
