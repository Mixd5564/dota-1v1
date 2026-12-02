import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { WORLD } from '../src/engine/config.js';
import { createInputHandler } from '../src/input/inputHandler.js';
import { getElevation, laneToWorld } from '../src/engine/map.js';
import { createVisionGrid, isEntityVisible, isPointVisible, updateVisionGrid } from '../src/engine/vision.js';
import { Camera } from './inputCamera.js';
import { createMinimap, minimapToWorld } from '../src/ui/minimap.js';

function setup(botEnabled = false, mode = 'duel') {
  const engine = createLaneMatch({ botEnabled, mode, random: () => 0.9 });
  engine.state.nextWaveAt = Infinity;
  return { engine, state: engine.state, hero: engine.state.hero, enemy: engine.state.entities.direHero };
}

test('river vision cannot see high ground, while allies and wards on high ground can', () => {
  const { engine, state, hero, enemy } = setup();
  Object.assign(hero, laneToWorld(0));
  Object.assign(enemy, laneToWorld(180));
  assert.equal(getElevation(hero.x, hero.y), 0);
  assert.equal(getElevation(enemy.x, enemy.y), 1);
  assert.equal(isEntityVisible(state, 'radiant', enemy), false);
  assert.equal(engine.getTargetAt(enemy.x, enemy.y), undefined);
  engine.issueAttackCommand(enemy.id);
  assert.equal(hero.attackTargetId, null);
  assert.equal(isEntityVisible(state, 'radiant', state.entities.direT1), false);

  Object.assign(hero, laneToWorld(-145));
  assert.equal(isEntityVisible(state, 'radiant', enemy), true);
  Object.assign(hero, laneToWorld(0));
  const ward = { ...laneToWorld(180, 100), expiresAt: 180, team: 'radiant', type: 'ward' };
  state.wards.push(ward);
  assert.equal(isEntityVisible(state, 'radiant', enemy), true);
  assert.equal(isEntityVisible(state, 'dire', ward), true);
  const grid = createVisionGrid();
  updateVisionGrid(state, 'radiant', grid);
  const col = Math.floor(enemy.x / grid.dx);
  const row = Math.floor(enemy.y / grid.dy);
  assert.equal(grid.visible[row * grid.size + col], 1);
  state.wards.length = 0;
  updateVisionGrid(state, 'radiant', grid);
  assert.equal(grid.visible[row * grid.size + col], 0);
});

test('a launched attack from fog reveals its attacker and surroundings for 1.8 seconds', () => {
  const { engine, state, hero, enemy } = setup();
  Object.assign(hero, laneToWorld(0));
  Object.assign(enemy, laneToWorld(180));
  engine.issueStopCommand(hero.id);
  const nearby = laneToWorld(180, 125);
  assert.equal(isPointVisible(state, 'radiant', nearby.x, nearby.y), false);
  engine.issueAttackCommand(hero.id, false, enemy.id);
  engine.update(0.34);
  assert.equal(isEntityVisible(state, 'radiant', enemy), false);
  engine.update(0.025);
  assert.ok(state.projectiles.some(({ attackerId }) => attackerId === enemy.id));
  assert.equal(isEntityVisible(state, 'radiant', enemy), true);
  assert.equal(isPointVisible(state, 'radiant', nearby.x, nearby.y), true);
  const expiresAt = enemy.revealUntil.radiant;
  assert.ok(expiresAt - state.matchTime > 1.77);
  engine.issueStopCommand(enemy.id);
  engine.update(expiresAt - state.matchTime - 0.001);
  assert.equal(isEntityVisible(state, 'radiant', enemy), true);
  engine.update(0.001);
  assert.equal(isEntityVisible(state, 'radiant', enemy), false);
  assert.equal(isPointVisible(state, 'radiant', nearby.x, nearby.y), false);
});

test('losing sight drops the chase and stops the hero at the last visible position', () => {
  const { engine, hero, enemy } = setup();
  Object.assign(hero, laneToWorld(0));
  const last = laneToWorld(100);
  Object.assign(enemy, last);
  engine.issueAttackCommand(enemy.id);
  engine.update(0.02);
  Object.assign(enemy, laneToWorld(180));
  engine.update(0.02);
  assert.equal(hero.attackTargetId, null);
  assert.deepEqual({ x: hero.targetX, y: hero.targetY }, last);
  engine.update(1);
  assert.ok(Math.hypot(hero.x - last.x, hero.y - last.y) < 1e-7);
  assert.equal(hero.waypoints.length, 0);
});

test('free wards use per-team stock, stack, path into range and expire after 180 seconds', () => {
  const { engine, state, hero } = setup(false, 'sandbox');
  assert.equal(engine.buyItem(hero.id, 'observer_ward'), true);
  assert.equal(hero.gold, 600);
  assert.equal(state.wardShop.radiant.stock, 0);
  assert.equal(state.wardShop.dire.stock, 1);
  assert.equal(engine.buyItem(hero.id, 'observer_ward'), false);
  engine.update(89.99);
  assert.equal(state.wardShop.radiant.stock, 0);
  engine.update(0.01);
  assert.equal(state.wardShop.radiant.stock, 1);
  assert.equal(state.wardShop.dire.stock, 2);
  assert.equal(engine.buyItem(hero.id, 'observer_ward'), true);
  assert.equal(hero.inventory[0].charges, 2);
  assert.equal(hero.inventory[1], null);
  assert.equal(engine.useItem(hero.id, 0), 'wardPlacement');
  const cliff = laneToWorld(132, 250);
  assert.equal(engine.issueWardCommand(0, cliff.x, cliff.y), false);
  const point = laneToWorld(180);
  const highGround = laneToWorld(500);
  assert.equal(engine.issueWardCommand(0, point.x, point.y), true);
  assert.equal(state.wards.length, 0);
  assert.ok(hero.waypoints.length > 0);
  engine.update(1.5);
  const [ward] = state.wards;
  assert.equal(ward.x, point.x);
  assert.equal(hero.inventory[0].charges, 1);
  assert.equal(isPointVisible(state, 'radiant', highGround.x, highGround.y), true);
  assert.equal(isEntityVisible(state, 'dire', ward), true);
  engine.update(ward.expiresAt - state.matchTime - 0.001);
  assert.equal(state.wards.length, 1);
  engine.update(0.001);
  assert.equal(state.wards.length, 0);
  assert.equal(isPointVisible(state, 'radiant', highGround.x, highGround.y), false);
  engine.resetMatch();
  assert.equal(state.wardShop.radiant.stock, 1);
  assert.equal(state.hero.inventory[0], null);
});

test('Dire does not harass or cast at a player hidden by high ground', () => {
  const { engine, state, hero, enemy } = setup(true);
  Object.assign(enemy, laneToWorld(0));
  Object.assign(hero, laneToWorld(-145), { hp: 100 });
  engine.issueStopCommand(hero.id);
  Object.assign(enemy, { level: 6, skillPoints: 6, souls: 6 });
  assert.equal(isEntityVisible(state, 'dire', hero), false);
  engine.update(0.05);
  assert.equal(enemy.casting, null);
  assert.equal(enemy.attackTargetId, null);
});

test('minimap coordinates scale and clamp to the full map', () => {
  const rect = { left: 14, top: 350, width: 196, height: 196 };
  assert.deepEqual(minimapToWorld(14, 350, rect), { x: 0, y: 0 });
  assert.deepEqual(minimapToWorld(112, 448, rect), laneToWorld(0));
  assert.deepEqual(minimapToWorld(210, 546, rect), { x: WORLD.width, y: WORLD.height });
  assert.deepEqual(minimapToWorld(-40, 800, rect), { x: 0, y: WORLD.height });
});

test('minimap drag moves the camera, right click issues orders, and settings block both', () => {
  const { engine, state, hero } = setup();
  const camera = new Camera();
  camera.resize(800, 600);
  const events = new EventTarget();
  const surface = Object.assign(new EventTarget(), {
    ownerDocument: { createElement: () => ({ getContext: () => ({}) }) },
    getContext: () => ({}),
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 200, height: 200 }),
    setPointerCapture() {},
    style: {},
  });
  const hud = { settingsOpen: false };
  const input = createInputHandler(surface, engine, camera, hud, { events });
  createMinimap(surface, camera, input, {}, () => hud.settingsOpen);
  const pointer = (type, button, x, y) => {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      pointerId: 1, button, clientX: x, clientY: y,
    });
    surface.dispatchEvent(event);
    return event;
  };
  assert.equal(pointer('pointerdown', 0, 110, 110).cancelBubble, true);
  assert.deepEqual(camera.screenToWorld(400, 300), laneToWorld(0));
  pointer('pointermove', -1, 160, 110);
  assert.deepEqual(camera.screenToWorld(400, 300), { x: WORLD.width * .75, y: WORLD.height * .5 });
  pointer('pointerup', 0, 160, 110);
  pointer('pointerdown', 2, 135, 110);
  assert.equal(hero.targetX, WORLD.width * .625);
  assert.equal(state.attackMove, false);
  events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyA' }));
  pointer('pointerdown', 2, 110, 160);
  assert.equal(hero.targetY, WORLD.height * .75);
  assert.equal(state.attackMove, true);
  hud.settingsOpen = true;
  pointer('pointerdown', 0, 110, 160);
  pointer('pointerdown', 2, 110, 100);
  assert.equal(hero.targetY, WORLD.height * .75);
  assert.equal(camera.x, WORLD.width * .75 - 400);
});
