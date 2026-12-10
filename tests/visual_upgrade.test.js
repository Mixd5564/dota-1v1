import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { makeTerrain } from '../src/render3d/terrain3d.js';
import { createMenuBackdrop } from '../src/ui/menuBackdrop.js';

function canvas() {
  const surface = {};
  const context = {
    canvas: surface,
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  context.getImageData = context.createImageData;
  for (const name of ['clearRect', 'fillRect', 'beginPath', 'ellipse', 'fill', 'stroke',
    'moveTo', 'lineTo', 'putImageData', 'drawImage']) context[name] = () => {};
  surface.getContext = () => context;
  return surface;
}

test('menu owns one RAF while visible, and stops in battle, when hidden and with reduced motion', () => {
  const motion = Object.assign(new EventTarget(), { matches: false });
  const ownerDocument = Object.assign(new EventTarget(), { hidden: false });
  const view = ownerDocument.defaultView = new EventTarget();
  const frames = new Map();
  let next = 0;
  view.matchMedia = () => motion;
  view.requestAnimationFrame = (tick) => { frames.set(++next, tick); return next; };
  view.cancelAnimationFrame = (id) => frames.delete(id);
  ownerDocument.createElement = (kind) => kind === 'canvas' ? canvas() : new EventTarget();
  const surface = Object.assign(canvas(), { ownerDocument, clientWidth: 1920, clientHeight: 1080, dataset: {} });
  const backdrop = createMenuBackdrop(surface);
  const render = () => {
    const [id, callback] = frames.entries().next().value;
    frames.delete(id);
    callback(100);
  };

  assert.equal(frames.size, 0);
  backdrop.setVisible(true);
  backdrop.setVisible(true);
  render();
  assert.equal(frames.size, 1);
  assert.equal(surface.width, 1600);
  backdrop.setEconomy(true);
  render();
  assert.equal(surface.width, 720);
  assert.equal(frames.size, 1);
  ownerDocument.hidden = true;
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 0);
  ownerDocument.hidden = false;
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 1);
  motion.matches = true;
  motion.dispatchEvent(new Event('change'));
  assert.equal(frames.size, 0);
  motion.matches = false;
  motion.dispatchEvent(new Event('change'));
  assert.equal(frames.size, 1);
  backdrop.setVisible(false);
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 0);
  assert.equal(surface.dataset.running, 'false');
  backdrop.setVisible(true);
  assert.equal(frames.size, 1);
});

test('terrain swaps albedo and relief by preset and releases match resources', () => {
  const scene = new Scene();
  const terrain = makeTerrain(scene, { ownerDocument: { createElement: canvas } });
  const { material } = scene.getObjectByName('radiant bank');
  const { material: water } = scene.getObjectByName('River');
  const { geometry } = scene.getObjectByName('radiant stairs');
  const picks = [...terrain.ground];
  const disposed = [];
  for (const level of [0, 1, 2, 0]) {
    terrain.setDetail(level);
    const { map, normalMap, roughnessMap } = material;
    assert.equal(map.image.width, 256 << level);
    assert.equal(normalMap?.image.width ?? 0, level ? map.image.width : 0);
    assert.equal(roughnessMap?.image.width ?? 0, level ? map.image.width : 0);
    terrain.setDetail(level);
    assert.equal(material.map, map);
    assert.deepEqual(terrain.ground, picks);
    for (const texture of [map, normalMap, roughnessMap].filter(Boolean)) {
      texture.addEventListener('dispose', () => disposed.push(texture));
    }
  }
  assert.equal(disposed.length, 7);
  for (const resource of [water.map, geometry, terrain.visibility, terrain.architecture]) {
    resource.addEventListener('dispose', () => disposed.push(resource));
  }
  terrain.release();
  terrain.release();
  assert.equal(disposed.length, 12);
  assert.equal(new Set(disposed).size, disposed.length);
  assert.equal(material.map, null);
  terrain.setDetail(1);
  assert.equal(material.map.image.width, 512);
  terrain.release();
});
