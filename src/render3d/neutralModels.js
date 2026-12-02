import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const neutralHeights = {
  kobold: 35, koboldSoldier: 43, koboldForeman: 48, trollBerserker: 51, trollPriest: 56,
  fellSpirit: 46, ghost: 57, harpyScout: 49, harpyStormcrafter: 57,
};

const shapes = {
  cube: new T.BoxGeometry(2, 2, 2),
  stone: new T.IcosahedronGeometry(1, 0),
  prism: new T.CylinderGeometry(.8, 1, 2, 6),
  spike: new T.ConeGeometry(1, 2, 5),
  gem: new T.OctahedronGeometry(1),
  ring: new T.TorusGeometry(1, .07, 3, 20).rotateX(-Math.PI / 2),
};
const surface = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .8 });
const flameSurface = new T.MeshBasicMaterial({ vertexColors: true });
const spectralSurface = new T.MeshBasicMaterial({ vertexColors: true, opacity: .43, transparent: true, depthWrite: false });
const ghostSurface = new T.MeshStandardMaterial({
  vertexColors: true, flatShading: true, transparent: true, opacity: .78, depthWrite: false, emissive: 0x30274e,
});
const blueprints = new Map();

function sculpt() {
  const parts = [];
  function add(shape, color, x, y, z, width, height, depth, angle = 0) {
    let geometry = shapes[shape].clone();
    if (geometry.index) {
      const source = geometry;
      geometry = source.toNonIndexed();
      source.dispose();
    }
    geometry.scale(width, height, depth).rotateZ(angle).translate(x, y, z);
    const vertexCount = geometry.attributes.position.count;
    const colors = new Float32Array(vertexCount * 3);
    const paint = new T.Color(color);
    for (let vertex = 0; vertex < vertexCount; vertex++) paint.toArray(colors, vertex * 3);
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    parts.push(geometry);
  }
  function finish() {
    if (!parts.length) return null;
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    return geometry;
  }
  return { add, finish };
}

function build(variant) {
  const body = sculpt(), bright = sculpt(), trail = sculpt();
  const wings = [];
  if (variant.startsWith('kobold')) {
    const soldier = variant === 'koboldSoldier', chief = variant === 'koboldForeman';
    const hide = chief ? 0xb7784d : 0x956641;
    const size = soldier ? 1.17 : chief ? 1.27 : 1;
    const add = (shape, color, x, y, z, w, h, d, angle) =>
      body.add(shape, color, x * size, y * size, z * size, w * size, h * size, d * size, angle);
    add('stone', soldier ? 0x596572 : 0x6e4434, 0, 15, 0, 8, 9, 8);
    add('stone', hide, 3, 24, 0, 8, 6, 8);
    add('spike', hide, 10, 23, 0, 3, 5, 3, -1.5);
    for (const side of [-1, 1]) {
      add('stone', 0x523931, 1, 4, side * 4.5, 5, 4, 3.3);
      add('stone', hide, 1, 15, side * 8, 5, 3, 3);
      add('spike', 0xc98e69, 1, 24, side * 8, 2.4, 4.6, 3, -.35);
      add('gem', 0xf0cd69, 8, 25, side * 4.3, 1.2, 1, 1);
    }
    add('prism', soldier ? 0x879ca5 : 0x6e4131, 0, 29, 0, 7, 2, 7);
    add('prism', 0xe9c889, 0, 32, 0, 2, 2.5, 2);
    add('gem', 0xd7b676, 1.6, 30, 0, 1.15, 3.2, 1.35);
    add('gem', 0xf3db9d, -1.35, 29, .6, .75, 4.1, 1.15);
    bright.add('gem', 0xffc062, 0, 36 * size, 0, 2.9, 4, 2.7);
    add('prism', 0x64462f, 8, 13, -9, 1.2, soldier ? 14 : 9, 1.3, -.29);
    if (soldier) {
      add('spike', 0xa2b2ba, 13, 30, -9, 2.8, 5.5, 2.8, -.29);
      add('prism', 0x3c545e, 8, 14, 8, 7, 2.4, 7, Math.PI / 2);
      add('gem', 0xc4a36a, 11, 14, 8, 2, 3, 3);
      for (const sign of [-1, 1]) add('gem', 0xa2b2ba, 8, 14 + sign * 5, 9.5, 1.2, 1.1, 1.2);
    } else if (chief) {
      add('gem', 0xc59655, 6, 17, 0, 3, 4, 4);
      add('prism', 0x49332b, -6, 13, 11, 1.2, 10, 1.2, 1.8);
      add('prism', 0x49332b, -16, 10, 11, 1.1, 5, 1.1, 2.42);
      bright.add('gem', 0xff7c37, 13, 29, -11, 4, 7, 4);
    } else {
      add('stone', 0x929896, 11, 23, -9, 7, 2.4, 2.7, -.36);
    }
  } else if (variant.startsWith('troll')) {
    const priest = variant === 'trollPriest';
    const skin = priest ? 0x799a60 : 0x5c8068;
    body.add('stone', priest ? 0x4c796b : 0x615442, -2, 26, 0, 10, 14, 12, .2);
    body.add('stone', skin, 5, 41, 0, 8, 8, 8);
    body.add('spike', priest ? 0xafc67a : 0xb78056, 1, 48, 0, 4, 5, 5, .45);
    for (const side of [-1, 1]) {
      body.add('prism', 0x443746, 1, 9, side * 6, 4.7, 8.5, 4.7, .14);
      body.add('stone', skin, 0, 27, side * 12, 6, 10, 5, -.43);
      body.add('spike', 0xe7d2a3, 12, 39, side * 4, 1.5, 4.8, 1.4, -.4);
      body.add('gem', 0xf4cb78, 11, 44, side * 5, 1.1, .95, 1.05);
      body.add('prism', priest ? 0x395d5b : 0xb65a4e, 10.1, 42, side * 6.1, .55, 2.1, 1.8, .36);
    }
    if (priest) {
      body.add('stone', 0x385753, -.8, 43, 0, 9, 10, 9, .18);
      body.add('stone', 0x274448, -9, 22, 0, 5, 19, 12);
      body.add('prism', 0x6c4a36, 11, 23, -16, 1.6, 23, 1.7, -.18);
      body.add('prism', 0xc6bb72, 15, 46, -16, 4, 5, 4, -.18);
      bright.add('gem', 0x8cfbbb, 16, 53, -16, 4.7, 6, 4.7);
    } else {
      for (const side of [-1, 1]) {
        body.add('spike', 0xc4ae8a, -3, 35, side * 13, 5, 6, 4, side * .15);
        body.add('prism', 0x634130, 9, 20, side * 14, 1.5, 9, 1.5, -.55);
        body.add('gem', 0xa6aa99, 14, 27, side * 14, 6, 5.5, 3.6, -.28);
      }
    }
  } else if (variant === 'ghost' || variant === 'fellSpirit') {
    const ice = variant === 'ghost';
    const mantle = ice ? 0x6ebed7 : 0x7161a3;
    const cold = ice ? 0xa5eeff : 0xc0a1f2;
    const height = ice ? 7 : 0;
    body.add('stone', mantle, -1, 32 + height, 0, 11, 16, 12, -.18);
    body.add('stone', ice ? 0x244966 : 0x292444, 7, 41 + height, 0, 5, 7, 7);
    for (const side of [-1, 1]) {
      body.add('spike', mantle, 1, 34 + height, side * 12, 4, 9, 4, 2.35);
      bright.add('gem', cold, 12, 42 + height, side * 3.2, 1.4, 1.2, 1.7);
    }
    for (let ribbon = 0; ribbon < 6; ribbon++) {
      const z = (ribbon - 2) * 4;
      trail.add('spike', ribbon % 2 ? cold : mantle, -10 - 2 * ribbon, 18 - Math.abs(z) / 2, z,
        3.4, 13 + ribbon, 3.5, 2.18);
    }
  } else {
    const storm = variant === 'harpyStormcrafter';
    const feathers = storm ? 0x5266ae : 0x4e465b;
    const edge = storm ? 0x9b85e9 : 0x726089;
    body.add('stone', feathers, -1, 29, 0, 11, 15, 9, -.42);
    body.add('stone', storm ? 0x8881bb : 0x776b7c, 5, 41, 0, 7, 8, 6);
    body.add('spike', 0xd5a060, 12, 41, 0, 3, 5, 3, -1.79);
    body.add('spike', edge, 0, 48, 0, 4, 7, 5, .78);
    for (const side of [-1, 1]) {
      body.add('spike', 0xc5a574, 4, 14, side * 4.5, 2.3, 7, 2.4, 2.55);
      bright.add('gem', storm ? 0xbcf0ff : 0xe9bd75, 10, 44, side * 3.5, 1.4, 1, 1);
      for (let claw = -1; claw <= 1; claw++) {
        body.add('spike', 0xd7b078, 8, 9, side * 4.5 + claw * 1.7, .8, 3.3, .65, -1.23);
      }
      const wing = sculpt();
      wing.add('stone', feathers, -4, 0, 9 * side, 12, 2.5, 12);
      for (let feather = 0; feather < 5; feather++) {
        wing.add('spike', feather % 2 ? edge : feathers, -7 - feather * 2.5, -1.5,
          (11 + feather * 4.8) * side, 3.5, 11 - feather * .75, 3.5, 1.12);
      }
      wings.push(wing.finish());
    }
    if (storm) {
      bright.add('gem', 0x91c9ff, 5, 33, 0, 3.6, 5.6, 3.6);
      trail.add('ring', 0x9a8bff, 0, 22, 0, 20, 20, 20);
    }
  }
  return { body: body.finish(), bright: bright.finish(), trail: trail.finish(), wings };
}

export function createNeutralModel(variant) {
  if (!blueprints.has(variant)) blueprints.set(variant, build(variant));
  const blueprint = blueprints.get(variant);
  const root = new T.Group();
  root.name = variant;
  const spectral = variant === 'ghost' || variant === 'fellSpirit';
  const body = new T.Mesh(blueprint.body, spectral ? ghostSurface : surface);
  body.castShadow = !spectral;
  root.add(body);
  const { bright, trail, wings } = blueprint;
  if (bright) {
    root.userData.highlight = new T.Mesh(bright, flameSurface);
    root.userData.highlight.name = 'Soul seams';
    root.add(root.userData.highlight);
  }
  if (trail) {
    root.userData.trail = new T.Mesh(trail, spectralSurface);
    root.add(root.userData.trail);
  }
  root.userData.wings = wings.map((geometry, index) => {
    const mesh = new T.Mesh(geometry, surface);
    mesh.position.set(-1, 33, index ? 6 : -6);
    root.add(mesh);
    return mesh;
  });
  return root;
}

export function animateNeutral(root, time, seed) {
  const { wings, trail, highlight } = root.userData;
  const phase = time * 5.4 + seed;
  if (highlight) highlight.position.y = .55 * Math.sin(phase * 2);
  if (trail) {
    trail.rotation.x = .18 * Math.sin(phase * .7);
    trail.scale.x = 1 + .1 * Math.cos(phase);
  }
  if (wings.length) {
    const flap = .72 * Math.sin(phase * 1.4);
    wings[0].rotation.x = flap;
    wings[1].rotation.x = -flap;
  }
  return wings.length || trail ? 3 + 2.9 * Math.sin(phase * .67) : 0;
}
