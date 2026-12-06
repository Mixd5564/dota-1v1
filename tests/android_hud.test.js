import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Matrix4, OrthographicCamera, Scene } from 'three';
import { createEngine } from '../src/engine/engine.js';
import { createActorModel, setActorLow } from '../src/render3d/actorModels.js';
import { createCreepBatches } from '../src/render3d/creepBatches.js';
import { worldBarSize } from '../src/render3d/overlay2d.js';
import { supportsFullscreen } from '../src/ui/fullscreen.js';
import { mobileSkillsMarkup } from '../src/ui/mobileSkills.js';

const source = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('mobile combat has no hold-to-describe path and the skills tab draws the selected hero', () => {
  const control = source('src/ui/mobileControls.js');
  const css = source('src/ui/mobile.css');
  assert.doesNotMatch(control, /holdTimer|showMobileAbilityDescription/);
  assert.match(css, /\.hero-actions \.ability-tooltip \{ display: none; \}/);
  assert.match(css, /\.inventory-cell > \.ability-tooltip \{ display: none; \}/);
  const shadow = createEngine().state.hero;
  const pudge = createEngine({ radiantHeroId: 'pudge' }).state.hero;
  const sfSkills = mobileSkillsMarkup(shadow);
  const pudgeSkills = mobileSkillsMarkup(pudge);
  assert.match(sfSkills, /Necromastery[\s\S]*Shadowraze[\s\S]*Requiem of Souls/);
  assert.doesNotMatch(sfSkills, /Meat Hook/);
  assert.match(pudgeSkills, /Graft Flesh[\s\S]*Meat Hook[\s\S]*Dismember/);
  assert.match(pudgeSkills, /маны · КД \d+ с/);
  assert.match(pudgeSkills, /Урон: \d+ \/ \d+ \/ \d+ \/ \d+/);
});

test('Android hides fullscreen controls while web and desktop keep them', () => {
  const document = { documentElement: { requestFullscreen() {} }, exitFullscreen() {} };
  assert.equal(supportsFullscreen(document, 'android'), false);
  assert.equal(supportsFullscreen(document, 'web'), true);
  assert.equal(supportsFullscreen(document, 'desktop'), true);
  assert.match(source('src/ui/settingsModal.js'), /CLIENT_PLATFORM === 'android' \? '' :/);
});

test('mobile telemetry shares the top grid with rune timers and sits below modal panels', () => {
  const css = source('src/ui/hud.css');
  const mobile = source('src/ui/mobile.css');
  const z = (selector) => Number(css.match(new RegExp(selector + '\\s*\\{[^}]*?z-index:\\s*(\\d+)'))[1]);
  assert.ok(z('\\.hud-telemetry') < z('\\.settings-backdrop'));
  assert.ok(z('\\.hud-telemetry') < z('\\.match-end'));
  assert.match(css, /\.hud-telemetry \{[^}]*pointer-events: none/);
  assert.match(css, /:has\(\.settings-backdrop:not\(\[hidden\]\)[\s\S]*?\.hud-telemetry[\s\S]*?display: none/);
  assert.match(mobile, /\.match-status \{[^}]*inset: var\(--m-top\)[^}]*var\(--m-score-width\)[^}]*var\(--minimap-size\)/);
  assert.match(mobile, /\.hud-telemetry \{[^}]*grid-area: 1 \/ 1/);
  assert.match(mobile, /\.match-countdowns \{[^}]*grid-area: 1 \/ 2/);
});

test('mobile creep HP bars are compact with desktop dimensions preserved', () => {
  assert.deepEqual(worldBarSize('creep', false), { width: 30, height: 5 });
  assert.deepEqual(worldBarSize('creep', true), { width: 17, height: 3 });
  for (const type of ['hero', 'tower']) assert.ok(worldBarSize(type, true).width < worldBarSize(type, false).width);
});

test('creep batching reuses original geometry, materials and both animated leg transforms', () => {
  const scene = new Scene();
  const camera = new OrthographicCamera(-120, 120, 120, -120, 1, 200);
  camera.position.z = 100;
  const creeps = Array.from({ length: 10 }, (_, index) => {
    const root = createActorModel('creep_melee', 'radiant');
    root.position.x = index * 6;
    root.userData.rig.legs[0].rotation.z = .3;
    setActorLow(root, true);
    return root;
  });
  const batches = createCreepBatches(scene);
  batches.begin(camera, true);
  for (const creep of creeps) batches.add(creep);
  batches.finish();
  assert.equal(scene.children.length, 3);
  const { legs } = creeps[0].userData.rig;
  const legBatch = scene.children.find((mesh) => mesh.geometry === legs[0].geometry);
  assert.equal(legBatch.count, 20);
  assert.equal(legBatch.material, legs[0].material);
  assert.equal(legBatch.castShadow, false);
  assert.equal(scene.children.filter((mesh) => mesh.castShadow).length, 2);
  const matrix = new Matrix4();
  legBatch.getMatrixAt(0, matrix);
  assert.ok(matrix.elements.every((value, i) => Math.abs(value - legs[0].matrixWorld.elements[i]) < 1e-5));
  creeps[0].userData.translucent = 5;
  batches.begin(camera, true);
  batches.add(creeps[0]);
  batches.finish();
  assert.ok(creeps[0].parent === scene);
  assert.ok(scene.children.filter((mesh) => mesh.isInstancedMesh).every(({ count }) => count === 0));
  batches.release();
  assert.deepEqual(scene.children, [creeps[0]]);
});
