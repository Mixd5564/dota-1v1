import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { applyCommand } from '../server/commands.js';
import { GAME_VERSION } from '../src/engine/config.js';
import { createUnit } from '../src/engine/entities.js';
import { laneToWorld } from '../src/engine/map.js';
import { joystickIntent, pickDenyTarget, pickLastHitTarget, pickSmartAttackTarget } from '../src/engine/touchControls.js';
import { normalizeGraphics, renderPixelRatio, resolveGraphics } from '../src/settings/graphicsPresets.js';
import { resolveInterfaceMode } from '../src/settings/interfaceMode.js';
import { createSettingsStore } from '../src/settings/settingsStore.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { createLaneMatch } from './laneMatch.js';

function setup(mode = 'sandbox') {
  const game = createLaneMatch({ mode, botEnabled: false });
  const { state } = game;
  state.nextWaveAt = Infinity;
  state.trees = [];
  for (const [unit, across] of [[state.hero, 0], [state.entities.direHero, 125]]) {
    Object.assign(unit, laneToWorld(0, across), { hpRegen: 0 });
    game.issueStopCommand(unit.id);
  }
  return game;
}

function creep(state, id, team, offset, hp, armor = 0) {
  const unit = createUnit(id, 'creep', team, laneToWorld(0, offset), { maxHp: 400, armor, moveSpeed: 325, radius: 15 });
  unit.hp = hp;
  state.creeps.push(unit);
  state.units.push(unit);
  state.entities[id] = unit;
  return unit;
}

test('smart attack prioritizes a visible hero, creep, vulnerable building and revealed ward', () => {
  const { state } = setup();
  const { direHero, direT1, direT2 } = state.entities;
  Object.assign(direT1, laneToWorld(0, 40));
  Object.assign(direT2, laneToWorld(0, 10));
  const pawn = creep(state, 'enemy-test-creep', 'dire', 20, 200);
  const ward = { ...laneToWorld(0, 9), id: 'enemy-test-ward', team: 'dire', type: 'ward', alive: true, expiresAt: 60 };
  state.wards.push(ward);
  state.trueSightIds.radiant = [];
  const pick = () => pickSmartAttackTarget(state, 'radiant');
  assert.equal(pick(), direHero);
  direHero.modifiers.cyclone = {};
  assert.equal(pick(), pawn);
  pawn.alive = false;
  assert.equal(pick(), direT1);
  direT1.fortified = true;
  assert.equal(pick(), null);
  state.wards.push({ ...laneToWorld(0, 8), id: 'test-sentry', type: 'ward', team: 'radiant',
    sentry: true, alive: true, expiresAt: 60, visionUntil: 12 });
  assert.equal(pick(), ward);
});

test('last-hit selects a lethal in-range creep and deny enforces allegiance and threshold', () => {
  const { state } = setup();
  const low = creep(state, 'low-creep', 'dire', 100, 19);
  const tank = creep(state, 'armored-creep', 'dire', 160, 10, 250);
  const far = creep(state, 'far-creep', 'dire', 760, 1);
  const last = () => pickLastHitTarget(state, 'radiant');
  assert.equal(last(), low);
  low.hp = 150;
  assert.equal(last(), tank);
  assert.notEqual(last(), far);
  const ally = creep(state, 'ally-creep', 'radiant', 70, 200);
  const tower = state.entities.radiantT1;
  Object.assign(tower, laneToWorld(0, -160), { hp: tower.maxHp * .1 });
  const deny = () => pickDenyTarget(state, 'radiant');
  assert.equal(deny(), tower);
  tower.hp += 1;
  assert.equal(deny(), ally);
  ally.hp += 1;
  assert.equal(deny(), null);
});

test('mobile commands operate on the authenticated side and joystick expires or releases without cancelling casts', () => {
  const game = setup('multiplayer');
  const { state } = game;
  const hero = state.entities.direHero;
  hero.angle = Math.PI / 4;
  const start = { x: hero.x, y: hero.y };
  const look = joystickIntent(hero, 1, 0);
  assert.equal(look.angle, 0);
  assert.equal(look.x, start.x + 240);
  assert.equal(joystickIntent(hero, .1, .1), null);
  const diagonal = joystickIntent(hero, 3, 4);
  assert.equal(diagonal.strength, 1);
  assert.equal(diagonal.dx, .6);
  assert.equal(diagonal.dy, .8);
  assert.ok(Math.abs(diagonal.angle - Math.atan2(4, 3)) < 1e-12);
  assert.equal(applyCommand(game, 'dire', 'issueJoystick', [2, 0]), undefined);
  assert.equal(applyCommand(game, 'dire', 'issueJoystick', [1, 0]), true);
  game.update(.25);
  assert.ok(hero.x > start.x);
  assert.ok(Math.abs(hero.angle) < 1e-8);
  assert.equal(state.hero.directionalMove, false);
  game.update(.12);
  assert.equal(hero.directionalMove, false);
  hero.abilities.raze = 1;
  assert.equal(applyCommand(game, 'dire', 'castAbility', ['Q']), true);
  applyCommand(game, 'dire', 'issueJoystick', [0, 0]);
  assert.equal(hero.casting.slot, 'Q');
  game.update(.6);
  assert.ok(state.razeBursts[0].x > hero.x + 100);
  assert.equal(applyCommand(game, 'dire', 'issueMobileAttack', ['attack']), true);
  assert.equal(hero.attackTargetId, state.hero.id);
});

test('automatic graphics and interface preferences resolve and persist while manual presets keep their limits', () => {
  const phone = { width: 844, height: 390, touchPoints: 5 };
  const desktop = { width: 1920, height: 1080, coarse: false };
  assert.equal(resolveInterfaceMode('auto', phone), 'mobile');
  assert.equal(resolveInterfaceMode('auto', { width: 390, height: 844, coarse: true }), 'mobile');
  assert.equal(resolveInterfaceMode('auto', desktop), 'desktop');
  assert.equal(resolveInterfaceMode('desktop', phone), 'desktop');
  assert.equal(resolveInterfaceMode('mobile', desktop), 'mobile');
  const settings = normalizeGraphics({ preset: 'auto' });
  assert.equal(resolveGraphics(settings, 'mobile').preset, 'low');
  assert.equal(resolveGraphics(settings, 'desktop').preset, 'high');
  for (const [preset, ratio] of [['low', 1], ['medium', 1.25], ['high', 2]]) {
    const graphics = normalizeGraphics({ preset });
    assert.equal(resolveGraphics(graphics, 'mobile'), graphics);
    assert.equal(renderPixelRatio(graphics.renderScale, 3), ratio);
  }
  const data = new Map();
  const storage = { getItem: (id) => data.get(id), setItem: (id, value) => data.set(id, value) };
  const store = createSettingsStore(storage);
  store.setOption('interfaceMode', 'mobile');
  store.setGraphics('preset', 'low');
  store.setGraphics('preset', 'auto');
  assert.equal(createSettingsStore(storage).getSettings().interfaceMode, 'mobile');
  assert.equal(createSettingsStore(storage).getSettings().graphics.preset, 'auto');
});

test('major 4.0.0 keeps all 49 protected files byte-identical', () => {
  assert.equal(GAME_VERSION, '4.0.0');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(CHANGELOG[0].type, 'major');
  const manifest = readFileSync(new URL('./protected-assets.sha256', import.meta.url), 'utf8').trim().split(/\r?\n/);
  manifest.push(
    'a8bd7df2c6b3abda2fe6b5cf61d12545b14e2bd62d2442fefa960e4dd08a19e7  public/assets/icons/aghanims_shard.png',
    'a2e37040d90d987932686105567dd963f18caedd498f03ae26f0f10f9e20634f  public/assets/icons/ultimate_scepter.png',
  );
  assert.equal(manifest.length, 49);
  assert.equal(readdirSync(new URL('../public/assets/icons/', import.meta.url)).filter((name) => /\.(png|svg)$/.test(name)).length, 48);
  for (const line of manifest) {
    const [sha, path] = line.split('  ');
    assert.equal(createHash('sha256').update(readFileSync(new URL(`../${path}`, import.meta.url))).digest('hex'), sha, path);
  }
});
