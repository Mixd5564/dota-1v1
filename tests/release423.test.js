import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { fogFilter } from '../server/fogFilter.js';
import { GAME_VERSION, LEVEL_THRESHOLDS } from '../src/engine/config.js';
import { grantXp } from '../src/engine/progression.js';
import { TP_DURATION } from '../src/engine/tp.js';
import { overlay } from '../src/render3d/overlay2d.js';
import { resolveInterfaceMode } from '../src/settings/interfaceMode.js';
import { createSettingsStore } from '../src/settings/settingsStore.js';
import { getCastProgress } from '../src/ui/castProgress.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { ICONS } from '../src/ui/icons.js';
import { createSettingsModal, SETTINGS_MARKUP } from '../src/ui/settingsModal.js';
import { createLaneMatch } from './laneMatch.js';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root));

test('settings use the resolved interface mode and move focus out of the hidden keys tab', () => {
  const elements = new Map(), labels = new Map();
  function querySelector(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, Object.assign(new EventTarget(), {
        hidden: false,
        classList: { toggle() {} },
        setAttribute(name, value) { this[name] = value; },
        closest() { return labels.get(selector); },
        focus() { this.focused = true; },
      }));
    }
    return elements.get(selector);
  }
  const mouse = ['edgePanEnabled', 'cameraSpeed', 'rightClickDeny', 'directionalMove', 'autoRepeatRightClick'];
  for (const id of mouse) labels.set(`[data-option="${id}"]`, { hidden: false });
  const store = createSettingsStore();
  const modal = createSettingsModal({ querySelector }, store, () => {}, () => {});
  const viewport = { width: 844, height: 390, touchPoints: 1 };
  store.subscribe(({ interfaceMode }) => modal.setMobile(resolveInterfaceMode(interfaceMode, viewport) === 'mobile'));
  const keys = querySelector('#settings-tab-keys'), game = querySelector('#settings-tab-game');
  const mode = querySelector('[data-option="interfaceMode"]');
  const selectMode = (value) => {
    mode.value = value;
    mode.dispatchEvent(new Event('change'));
    assert.equal(mode.hidden, false);
  };
  modal.toggle();
  selectMode('desktop');
  keys.dispatchEvent(new Event('click'));
  assert.equal(keys['aria-selected'], 'true');
  assert.ok([...labels.values()].every(({ hidden }) => !hidden));
  selectMode('auto');
  assert.equal(keys.hidden, true);
  assert.equal(game.focused, true);
  assert.equal(game['aria-selected'], 'true');
  assert.equal(querySelector('#settings-panel-keys').hidden, true);
  assert.ok([...labels.values()].every(({ hidden }) => hidden));
  for (const id of ['showEnemyTowerRange', 'showDebugPanel', 'soundEnabled']) {
    assert.equal(querySelector(`[data-option="${id}"]`).hidden, false);
  }
  selectMode('mobile');
  assert.equal(keys.hidden, true);
  game.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'ArrowRight' }));
  assert.equal(querySelector('#settings-tab-graphics')['aria-selected'], 'true');
  selectMode('desktop');
  assert.equal(keys.hidden, false);
  assert.ok([...labels.values()].every(({ hidden }) => !hidden));
  assert.match(SETTINGS_MARKUP, /data-option="interfaceMode"/u);
});

test('active casts expose normalized HUD progress and drop it on cancellation or completion', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { state } = engine;
  const { hero } = state;
  state.nextWaveAt = Infinity;
  grantXp(state, hero, LEVEL_THRESHOLDS[5]);
  assert.ok(engine.levelUpAbility(hero.id, 'raze'));
  assert.ok(engine.levelUpAbility(hero.id, 'requiem'));
  for (const slot of ['Q', 'W', 'E', 'R']) {
    assert.ok(engine.castAbility(hero.id, slot));
    const duration = hero.casting.castPoint;
    assert.deepEqual(getCastProgress(hero), { slot, progress: 0 });
    engine.update(duration / 2);
    const indicator = getCastProgress(hero);
    assert.equal(indicator.slot, slot);
    assert.ok(Math.abs(indicator.progress - .5) < 1e-8);
    engine.issueStopCommand(hero.id);
    assert.equal(getCastProgress(hero), null);
  }
  assert.ok(engine.issueTpToFountain(hero.id));
  assert.deepEqual(getCastProgress(hero), { slot: 'TP', progress: 0 });
  engine.update(TP_DURATION / 2);
  assert.equal(getCastProgress(hero).slot, 'TP');
  assert.ok(Math.abs(getCastProgress(hero).progress - .5) < 1e-8);
  engine.update(TP_DURATION / 2 + .01);
  assert.equal(getCastProgress(hero), null);
  assert.ok(engine.castAbility(hero.id, 'Q'));
  hero.modifiers.cyclone = { remaining: 1 };
  assert.equal(getCastProgress(hero), null);
});

test('network snapshots and cached world plates track both visible heroes as their levels change', () => {
  const { state } = createLaneMatch({ mode: 'multiplayer', botEnabled: false, skipPrematch: true });
  const { hero, entities: { direHero: rival } } = state;
  Object.assign(rival, { x: hero.x + 8, y: hero.y, flyingVision: true });
  for (const unit of [hero, rival]) grantXp(state, unit, LEVEL_THRESHOLDS[1]);
  grantXp(state, rival, LEVEL_THRESHOLDS[3] - rival.xp);
  for (const side of ['radiant', 'dire']) {
    const packet = JSON.parse(JSON.stringify(fogFilter(state, side)));
    assert.deepEqual(packet.entities.filter(({ type }) => type === 'hero').map(({ team, level }) => [team, level]),
      [['radiant', 2], ['dire', 4]]);
  }
  const drawnLevels = [], drawnPortraits = [], plates = [];
  const portrait = { complete: true, naturalWidth: 100, naturalHeight: 50 };
  const context = { setTransform() {}, clearRect() {}, fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }),
    fillText(text) { drawnLevels.push(text); }, drawImage(image) { drawnPortraits.push(image.src); } };
  const canvas = {
    ownerDocument: { createElement: (type) => type === 'img' ? portrait : { getContext: () => context } },
    getContext: () => ({ ...context, drawImage: (...args) => plates.push(args.slice(1)) }),
  };
  const world = overlay(canvas);
  world.resize(844, 390, 1);
  assert.equal(portrait.src, ICONS.portrait);
  state.combatTexts.length = 0;
  const actors = new Map([[hero, { top: 50 }], [rival, { top: 50 }]]);
  const camera = { width: 844, height: 390,
    worldToScreen(x, _y, _z, point) { point.x = x - hero.x + 200; point.y = 90; return point; } };
  world.draw(state, camera, actors);
  world.draw(state, camera, actors);
  assert.deepEqual(drawnLevels, ['2', '4']);
  assert.deepEqual(drawnPortraits, [ICONS.portrait, ICONS.portrait]);
  assert.equal(plates.length, 4);
  assert.ok(plates.every(([, y, , height]) => y + height === 90));
  grantXp(state, rival, LEVEL_THRESHOLDS[4] - rival.xp);
  state.combatTexts.length = 0;
  world.draw(state, camera, actors);
  assert.deepEqual(drawnLevels, ['2', '4', '5']);
});

test('4.2.3 remains a patch and all 49 protected files retain their reference digests', () => {
  assert.equal(CHANGELOG.find(({ version }) => version === '4.2.3').type, 'patch');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(JSON.parse(read('package.json')).version, GAME_VERSION);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, GAME_VERSION);
  assert.equal(lock.packages[''].version, GAME_VERSION);
  const manifest = read('tests/protected-assets.sha256').toString().trim().split(/\r?\n/u);
  manifest.push(
    'a8bd7df2c6b3abda2fe6b5cf61d12545b14e2bd62d2442fefa960e4dd08a19e7  public/assets/icons/aghanims_shard.png',
    'a2e37040d90d987932686105567dd963f18caedd498f03ae26f0f10f9e20634f  public/assets/icons/ultimate_scepter.png',
  );
  const icons = readdirSync(new URL('public/assets/icons/', root)).filter((name) => /\.(png|svg)$/u.test(name))
    .map((name) => 'public/assets/icons/' + name).filter((path) => manifest.some((row) => row.endsWith('  ' + path)));
  assert.equal(icons.length, 48);
  assert.deepEqual(manifest.map((row) => row.split('  ')[1]).sort(), [...icons, 'src/ui/labels.js'].sort());
  for (const row of manifest) {
    const [sha, file] = row.split('  ');
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), sha, file);
  }
});
