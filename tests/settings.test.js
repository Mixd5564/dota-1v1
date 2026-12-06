import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld } from '../src/engine/map.js';
import { createInputHandler } from '../src/input/inputHandler.js';
import { Camera } from './inputCamera.js';
import {
  DEFAULT_SETTINGS, SETTINGS_KEY, createSettingsStore, formatBindLabel, matchKeyboardEvent, matchMouseEvent,
} from '../src/settings/settingsStore.js';

function memoryStorage(initial) {
  const values = new Map(initial === undefined ? [] : [[SETTINGS_KEY, initial]]);
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

function dispatch(target, type, properties) {
  const event = Object.assign(new Event(type, { cancelable: true }), properties);
  target.dispatchEvent(event);
  return event;
}

function setup() {
  const engine = createLaneMatch({ botEnabled: false, random: () => 0.9 });
  const events = new EventTarget();
  const canvas = Object.assign(new EventTarget(), {
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => assert.fail('A bound mouse button must not start camera drag'),
  });
  const camera = new Camera();
  camera.resize(800, 600);
  const settings = createSettingsStore(memoryStorage());
  let time = 100;
  const input = createInputHandler(canvas, engine, camera, undefined, { settings, events, now: () => time });
  return {
    engine, events, canvas, camera, settings, input,
    advance: (ms) => { time += ms; },
    key: (type, code, modifiers) => dispatch(events, type, { code, ...modifiers }),
  };
}

test('mobile combat scale persists and invalid presets fall back to normal', () => {
  const storage = memoryStorage();
  const store = createSettingsStore(storage);
  for (const preset of ['compact', 'large', 'normal']) {
    store.setOption('combatScale', preset);
    assert.equal(createSettingsStore(storage).getSettings().combatScale, preset);
  }
  store.setOption('combatScale', 'unsupported');
  assert.equal(store.getSettings().combatScale, 'normal');
});

test('settings merge saved fields, notify subscribers, persist edits and restore defaults', () => {
  const storage = memoryStorage(JSON.stringify({
    binds: { abilityQ: 'Alt+KeyZ', abilityE: 'Mouse1', toggleShop: null },
    rightClickDeny: true, cameraSpeed: 1022, showDebugPanel: 'invalid', unsupported: true,
  }));
  const store = createSettingsStore(storage);
  assert.deepEqual(store.getSettings(), {
    ...DEFAULT_SETTINGS,
    binds: { ...DEFAULT_SETTINGS.binds, abilityQ: 'Alt+KeyZ', toggleShop: null },
    rightClickDeny: true, cameraSpeed: 1000,
  });
  const updates = [];
  const unsubscribe = store.subscribe((settings) => updates.push(settings));
  store.setOption('cameraSpeed', 1850);
  store.setBind('item0', 'Mouse4');
  assert.equal(updates.length, 2);
  assert.equal(updates[0].cameraSpeed, 1600);
  assert.deepEqual(createSettingsStore(storage).getSettings(), store.getSettings());
  unsubscribe();
  store.resetToDefaults();
  assert.equal(updates.length, 2);
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), DEFAULT_SETTINGS);
  assert.deepEqual(createSettingsStore(memoryStorage('{broken')).getSettings(), DEFAULT_SETTINGS);
  const unavailable = createSettingsStore({
    getItem() { throw new Error('unavailable'); },
    setItem() { throw new Error('unavailable'); },
  });
  unavailable.setOption('edgePanEnabled', false);
  assert.equal(unavailable.getSettings().edgePanEnabled, false);
});

test('binds use physical key codes, separate Alt and reject protected mouse buttons', () => {
  assert.ok(matchKeyboardEvent({ code: 'KeyQ', key: 'й' }, 'KeyQ'));
  assert.ok(matchKeyboardEvent({ code: 'KeyQ', altKey: true, key: 'й' }, 'Alt+KeyQ'));
  assert.equal(matchKeyboardEvent({ code: 'KeyQ', altKey: true }, 'KeyQ'), false);
  assert.equal(matchKeyboardEvent({ code: 'KeyQ' }, 'Alt+KeyQ'), false);
  assert.ok(matchKeyboardEvent({ code: 'F1' }, 'F1'));
  assert.ok(matchMouseEvent({ button: 1 }, 'Mouse3'));
  assert.ok(matchMouseEvent({ button: 3, altKey: true }, 'Alt+Mouse4'));
  assert.ok(matchMouseEvent({ button: 4 }, 'Mouse5'));
  assert.equal(matchMouseEvent({ button: 4, altKey: true }, 'Mouse5'), false);
  assert.equal(matchMouseEvent({ button: 0 }, 'Mouse1'), false);
  assert.equal(matchMouseEvent({ button: 2 }, 'Mouse2'), false);
  const binds = ['KeyQ', 'Alt+KeyQ', 'Digit1', 'Mouse4', 'Alt+Mouse5', 'Space', 'F1', null];
  assert.deepEqual(binds.map(formatBindLabel), ['Q', 'ALT+Q', '1', 'M4', 'ALT+M5', 'SPACE', 'F1', '—']);
});

test('a new bind clears its previous owner, including when loading partial settings', () => {
  const storage = memoryStorage(JSON.stringify({ binds: { abilityQ: 'KeyW' } }));
  const store = createSettingsStore(storage);
  assert.equal(store.getSettings().binds.abilityW, null);
  assert.equal(store.setBind('item0', 'KeyW'), 'abilityQ');
  assert.equal(store.getSettings().binds.abilityQ, null);
  store.setBind('item0', 'Mouse2');
  assert.equal(store.getSettings().binds.item0, 'KeyW');
  assert.equal(createSettingsStore(storage).getSettings().binds.abilityQ, null);
});

test('select hero centers on each press, pulses and clears attack mode', () => {
  const { camera, canvas, input, engine, key, advance } = setup();
  key('keydown', 'KeyA');
  assert.equal(canvas.style.cursor, 'crosshair');
  key('keydown', 'F1');
  assert.equal(canvas.style.cursor, '');
  assert.equal(input.selectionPulse, 1);
  input.updateCamera(0.016);
  key('keyup', 'F1');
  assert.deepEqual(camera.worldToScreen(engine.state.hero.x,engine.state.hero.y),{x:400,y:300});
  advance(250);
  key('keydown', 'F1');
  assert.deepEqual(camera.worldToScreen(engine.state.hero.x, engine.state.hero.y), { x: 400, y: 300 });
});

test('holding selection follows until the physical button is released', () => {
  const { camera, engine, input, key, advance, canvas, events, settings } = setup();
  const { hero } = engine.state;
  settings.setBind('selectHero', 'Alt+Mouse3');
  dispatch(canvas, 'pointerdown', { pointerType: 'mouse', button: 1, altKey: true, clientX: 400, clientY: 300 });
  advance(179);
  input.updateCamera(0.016);
  assert.equal(camera.x, hero.x - 400);
  advance(2);
  input.updateCamera(0.016);
  assert.equal(camera.x, hero.x - 400);
  const x = camera.x;
  hero.x += 100;
  input.updateCamera(0.016);
  assert.ok(camera.x > x && camera.x < hero.x - 400);
  key('keyup', 'AltLeft');
  input.updateCamera(0.2);
  assert.ok(camera.x > x + 90);
  dispatch(events, 'mouseup', { button: 1 });
  const afterRelease = camera.x;
  hero.x += 50;
  input.updateCamera(0.1);
  assert.equal(camera.x, afterRelease);
});

test('Ctrl upgrades the remapped ability, Alt gates casts and side buttons block browser navigation', () => {
  const { engine, settings, key, canvas, events } = setup();
  const { hero } = engine.state;
  settings.setBind('abilityQ', 'KeyZ');
  key('keydown', 'KeyQ', { ctrlKey: true });
  assert.equal(hero.abilities.raze, 0);
  key('keydown', 'KeyZ', { ctrlKey: true });
  assert.equal(hero.abilities.raze, 1);
  key('keydown', 'KeyZ', { altKey: true });
  assert.equal(hero.casting, null);
  settings.setBind('abilityQ', 'Alt+Mouse4');
  assert.equal(dispatch(canvas, 'mousedown', { button: 3 }).defaultPrevented, true);
  assert.equal(hero.casting, null);
  assert.equal(dispatch(canvas, 'mousedown', { button: 3, altKey: true }).defaultPrevented, true);
  assert.equal(hero.casting?.slot, 'Q');
  assert.equal(dispatch(events, 'auxclick', { button: 4 }).defaultPrevented, true);
});

test('physical Ctrl and Alt upgrade shortcuts work with Cyrillic and Latin labels', () => {
  const { engine, key } = setup();
  const { hero } = engine.state;
  hero.level = 30;
  hero.skillPoints = 8;
  key('keydown', 'KeyW', { key: 'ц', ctrlKey: true });
  assert.equal(hero.abilities.raze, 1);
  for (const [code, label] of [['KeyQ', 'q'], ['KeyW', 'ц'], ['KeyE', 'e'], ['KeyD', 'в'], ['KeyR', 'r']]) {
    assert.equal(key('keydown', code, { key: label, altKey: true }).defaultPrevented, true);
  }
  assert.equal(hero.abilities.raze, 4);
  assert.equal(hero.abilities.feast, 1);
  assert.equal(hero.abilities.requiem, 1);
  assert.equal(hero.casting, null);
});

test('old audio settings keep master and mute and initialize independent channel levels', () => {
  const storage = memoryStorage(JSON.stringify({ masterVolume: 35, soundEnabled: false }));
  const store = createSettingsStore(storage);
  assert.equal(store.getSettings().masterVolume, 35);
  assert.equal(store.getSettings().soundEnabled, false);
  assert.equal(store.getSettings().musicVolume, 70);
  assert.equal(store.getSettings().sfxVolume, 70);
  store.setOption('musicVolume', 23);
  store.setOption('sfxVolume', -3);
  const restored = createSettingsStore(storage).getSettings();
  assert.deepEqual([restored.masterVolume, restored.musicVolume, restored.sfxVolume, restored.soundEnabled],
    [35, 25, 0, false]);
});

test('right-click denies only when enabled and allied creeps have strictly less than half HP', () => {
  const { engine, canvas, settings, key } = setup();
  engine.update(1);
  const creep = engine.state.entities['radiant-1-0'];
  Object.assign(creep, laneToWorld(0), { hp: 20 });
  const click = (button) => {
    dispatch(canvas, button === 2 ? 'mousedown' : 'pointerdown', { pointerType: 'mouse', button, clientX: creep.x, clientY: creep.y });
  };
  click(2);
  assert.equal(engine.state.hero.attackTargetId, null);
  settings.setOption('rightClickDeny', true);
  click(2);
  assert.equal(engine.state.hero.attackTargetId, creep.id);
  creep.hp = creep.maxHp / 2;
  click(2);
  assert.equal(engine.state.hero.attackTargetId, null);
  settings.setOption('rightClickDeny', false);
  creep.hp = 20;
  key('keydown', 'KeyA');
  click(0);
  assert.equal(engine.state.hero.attackTargetId, creep.id);
});

test('camera edge speed and pause change behavior without advancing simulation', () => {
  const { camera, engine, settings } = setup();
  settings.subscribe((options) => camera.setOptions(options));
  settings.setOption('edgePanEnabled', false);
  camera.updateEdgePan({ x: 799, y: 300 }, 0.1);
  assert.equal(camera.x, 0);
  settings.setOption('cameraSpeed', 1600);
  settings.setOption('edgePanEnabled', true);
  camera.updateEdgePan({ x: 799, y: 300 }, 0.1);
  assert.equal(camera.x, 152);
  engine.update(1);
  const snapshot = structuredClone(engine.state);
  engine.setPaused(true);
  engine.issueMoveCommand(500, 500);
  engine.update(5);
  assert.deepEqual(engine.state, snapshot);
  engine.setPaused(false);
  engine.update(0.05);
  assert.ok(Math.abs(engine.state.matchTime - 1.05) < 1e-8);
});

test('held right click reissues current orders independently of the marker cadence', () => {
  const { engine, input, canvas, events, settings, advance } = setup();
  const click = () => dispatch(canvas, 'mousedown', { button: 2, clientX: 500, clientY: 340 });
  const move = (x) => dispatch(canvas, 'pointermove', {
    pointerType: 'mouse', buttons: 2, clientX: x, clientY: 340,
  });
  const tick = (ms) => { advance(ms); input.updateRightRepeat(); };
  const { hero, moveMarkers } = engine.state;
  assert.equal(settings.getSettings().autoRepeatRightClick, false);
  click();
  move(530);
  tick(300);
  assert.equal(hero.targetX, 500);

  settings.setOption('autoRepeatRightClick', true);
  click();
  move(560);
  tick(94);
  assert.equal(hero.targetX, 500);
  tick(1);
  assert.equal(hero.targetX, 560);
  assert.equal(moveMarkers.length, 2);
  move(590);
  tick(95);
  assert.equal(hero.targetX, 590);
  assert.equal(moveMarkers.length, 2);
  tick(95);
  assert.equal(moveMarkers.length, 3);

  for (const stop of [
    () => dispatch(events, 'mouseup', { button: 2 }),
    () => dispatch(events, 'blur'),
    () => { settings.setOption('autoRepeatRightClick', false); settings.setOption('autoRepeatRightClick', true); },
    () => { engine.setPaused(true); input.updateRightRepeat(); engine.setPaused(false); },
    () => { engine.levelUpAbility(hero.id, 'raze'); dispatch(events, 'keydown', { code: 'KeyQ' }); },
  ]) {
    click();
    move(610);
    stop();
    const targetAfterStop = hero.targetX;
    tick(300);
    assert.equal(hero.targetX, targetAfterStop);
  }
});

test('right click auto-repeat persists with other settings', () => {
  const storage = memoryStorage();
  createSettingsStore(storage).setOption('autoRepeatRightClick', true);
  assert.equal(createSettingsStore(storage).getSettings().autoRepeatRightClick, true);
});

test('Alt right-click uses directional move for the initial order and the repeat', () => {
  const { engine, input, settings, canvas, events, advance } = setup();
  const { hero } = engine.state;
  settings.setOption('autoRepeatRightClick', true);
  assert.equal(settings.getSettings().directionalMove, true);
  dispatch(canvas, 'mousedown', { button: 2, altKey: true, clientX: 500, clientY: 360 });
  assert.equal(hero.directionalMove, true);
  dispatch(canvas, 'pointermove', { pointerType: 'mouse', buttons: 2, clientX: 540, clientY: 360 });
  advance(95);
  input.updateRightRepeat();
  assert.equal(hero.targetX, 540);
  assert.equal(hero.directionalMove, true);
  dispatch(events, 'keyup', { code: 'AltLeft', altKey: false });
  advance(95);
  input.updateRightRepeat();
  assert.equal(hero.directionalMove, false);

  const storage = memoryStorage();
  createSettingsStore(storage).setOption('directionalMove', false);
  assert.equal(createSettingsStore(storage).getSettings().directionalMove, false);
  settings.setOption('directionalMove', false);
  dispatch(canvas, 'mousedown', { button: 2, altKey: true, clientX: 500, clientY: 360 });
  assert.equal(hero.directionalMove, false);
});
test('contextual talent binds survive reload without clearing an inventory bind and reset to 1 / 2', () => {
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key), setItem: (key, value) => entries.set(key, value) };
  const settings = createSettingsStore(storage);
  assert.equal(settings.setBind('talentLeft', 'Digit3'), null);
  const copy = createSettingsStore(storage);
  assert.equal(copy.getSettings().binds.talentLeft, 'Digit3');
  assert.equal(copy.getSettings().binds.item2, 'Digit3');
  copy.resetBinds();
  assert.equal(copy.getSettings().binds.talentLeft, 'Digit1');
  assert.equal(copy.getSettings().binds.talentRight, 'Digit2');
});
