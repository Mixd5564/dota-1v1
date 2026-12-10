import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MEDIUM_ABILITIES } from '../engine/neutrals.js';

export const neutralHeights = {
  kobold: 35, koboldSoldier: 43, koboldForeman: 48, trollBerserker: 51, trollPriest: 56,
  fellSpirit: 46, ghost: 57, harpyScout: 49, harpyStormcrafter: 57,
  centaurConqueror: 70, centaurCourser: 52, alphaWolf: 45, giantWolf: 36, satyrMindstealer: 65, satyrBanisher: 54,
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
  let gait, tail;
  const legs = (points, width, tint, foot, scale = 1) => {
    const upper = sculpt(), lower = sculpt();
    upper.add('prism', tint, .08, -.41, 0, .91, .61, .83, .067);
    lower.add('prism', tint, -.13, -.43, 0, .53, .59, .58, -.13);
    lower.add('stone', foot, .30, -.91, 0, 1, .17, .81);
    gait = { points, width, scale, upper: upper.finish(), lower: lower.finish() };
  };
  const makeTail = (x, y, color, scale) => {
    const tuft = sculpt();
    tuft.add('stone', color, -8, 2, 0, 10, 4, 4, -.4);
    tuft.add('spike', color, -13, 2, 0, 3, 5, 2, -1.84);
    tail = { geometry: tuft.finish(), x: x * scale, y: y * scale, scale };
  };
  if (variant.startsWith('centaur')) {
    const conqueror = variant === 'centaurConqueror';
    const scale = conqueror ? 1.25 : .93;
    const hide = conqueror ? 0x9b6248 : 0xb98d63;
    const armor = conqueror ? 0x87563b : 0x52756c;
    const add = (shape, color, x, y, z, w, h, d, angle) =>
      body.add(shape, color, x * scale, y * scale, z * scale, w * scale, h * scale, d * scale, angle);
    add('stone', hide, -6, 18, 0, 23, 10, 11);
    add('stone', armor, 10, 32, 0, 9, 14, 11, -.16);
    add('stone', hide, 12, 47, 0, 7, 7, 6);
    makeTail(-23, 18, 0x453531, scale);
    legs([[-19, 17, 7], [10, 17, 7]], 4, hide, 0x372b2a, scale);
    add('stone', conqueror ? 0x656070 : 0xf0cd91, 8, 50, 0, 6, 8, 7);
    add('stone', armor, -8, 22, 0, 16, 5, 13);
    add('prism', 0xb48b60, 12, 27, 0, 9.5, 2, 10.5);
    for (const side of [-1, 1]) {
      add('stone', hide, 11, 33, side * 12, 4, 11, 4, -.45);
      add('stone', armor, 9, 40, side * 12, 8, 4, 7, -.42);
      add('gem', 0xd7b173, 13, 39, side * 16, 2, 2.7, 1.8);
      add('spike', 0xe9cf9d, 9, 53, side * 7, 2.3, conqueror ? 8 : 5, 2.3, conqueror ? .8 : .55);
      add('gem', 0xffc167, 16.4, 48, side * 4, 1.2, .95, .95);
    }
    add('prism', 0x50322c, 19, 34, 15, 1.7, 17, 1.7, -.35);
    add('gem', conqueror ? 0xadc4c8 : 0xe8c08a, 25, 50, 15, conqueror ? 10 : 3.5, 7, 3, -.35);
    if (conqueror) {
      add('gem', 0xf9d29b, 30, 50, 15, 5, 7, 2.6, -.35);
      add('spike', 0xb6aea7, 26, 54, 15, 2.6, 8, 2.5, -.35);
    } else {
      add('prism', 0xd8c19a, 11, 35, -15, 7, 2, 7, Math.PI / 2);
      add('gem', 0x68a88f, 13, 35, -15, 3, 4, 4);
    }
  } else if (variant === 'alphaWolf' || variant === 'giantWolf') {
    const alpha = variant === 'alphaWolf';
    const scale = alpha ? 1.15 : .9, fur = alpha ? 0x8e9ca9 : 0x6d6055;
    const mane = alpha ? 0xcbd6d6 : 0x443938;
    const add = (shape, color, x, y, z, w, h, d, angle) =>
      body.add(shape, color, x * scale, y * scale, z * scale, w * scale, h * scale, d * scale, angle);
    add('stone', fur, -4, 19, 0, 22, 10, 9, .09);
    add('stone', mane, 11, 23, 0, 11, 13, 11, -.5);
    add('stone', fur, 21, 28, 0, 8, 7.5, 6);
    add('prism', mane, 27, 24, 0, 4.4, 6, 4.4, Math.PI / 2);
    add('stone', 0x242430, 32, 25, 0, 2.8, 2, 3.2);
    makeTail(-21, 19, mane, scale);
    legs([[-15, 18, 7], [10, 18, 7]], 3.9, fur, 0x40393e, scale);
    for (const side of [-1, 1]) {
      add('spike', mane, 18, 34, side * 4.5, 3.5, 5.3, 2.1, .32);
      bright.add('gem', alpha ? 0xffb53c : 0xff803f, 25 * scale, 30 * scale, side * 4.1 * scale, 1.4, .94, 1.16);
      add('spike', 0xeeddb7, 26, 21, side * 3.7, 1.25, 3.5, 1.2, .19);
      add('stone', mane, 11, 25, side * 8, 8, 8, 4, -.4);
      add('spike', alpha ? 0x9baab3 : 0x6a5654, 2, 27, side * 8, 4.5, 8, 4, 1.28);
    }
  } else if (variant.startsWith('satyr')) {
    const caster = variant === 'satyrBanisher';
    const scale = caster ? .88 : 1;
    const skin = caster ? 0x8f6ea7 : 0xba575b;
    const robes = caster ? 0x4c427a : 0x553943;
    const add = (shape, color, x, y, z, w, h, d, angle) =>
      body.add(shape, color, x * scale, y * scale, z * scale, w * scale, h * scale, d * scale, angle);
    add('stone', robes, -1, 31, 0, 10, 13, 12);
    add('stone', skin, 3, 46, 0, 7, 8, 8);
    legs([[-3, 21, 6]], 4.1, robes, 0x33262b, scale);
    if (caster) {
      add('stone', 0x302744, -3, 48, 0, 8.5, 10, 9.5);
      add('stone', 0x493450, -9, 30, 0, 5.7, 21, 12, -.18);
    } else {
      add('gem', 0xea8b7b, 7, 32, 0, 4.6, 8, 6);
      add('spike', 0x57325f, -.5, 42, 0, 3, 7, 3, .65);
    }
    add('spike', skin, 10, 43, 0, 2.8, 4.8, 4, -1.35);
    for (const side of [-1, 1]) {
      add('stone', skin, 2, 32, side * 13, 4.5, 9, 4.3, -.43);
      add('prism', 0xb27865, 6, 28, side * 14, 4, 3.8, 4, -.58);
      add('spike', 0xf2cda8, -4, 58, side * 6, 2.2, 5.2, 2.1, 1.09);
      if (!caster) add('gem', 0xddc0cf, 10, 23, side * 15, 6, 4, 2.8, -.3);
      add('spike', 0xe2c0a3, -1, 54, side * 6, 3, 8, 2.7, .62);
      add('gem', caster ? 0x8bffda : 0xffba57, 8, 48, side * 4.8, 1.3, .9, 1);
    }
    add('prism', 0x574055, 13, 29, 15, 1.6, caster ? 24 : 12, 1.6, -.2);
    if (caster) bright.add('gem', 0xc98dff, 17 * scale, 54 * scale, 15 * scale, 4.6, 6.5, 4.4);
    else add('gem', 0xe8c0bb, 20, 38, 15, 6.7, 4.4, 2.8, -.35);
  } else if (variant.startsWith('kobold')) {
    const soldier = variant === 'koboldSoldier', chief = variant === 'koboldForeman';
    const hide = chief ? 0xb7784d : 0x956641;
    const size = soldier ? 1.17 : chief ? 1.27 : 1;
    const add = (shape, color, x, y, z, w, h, d, angle) =>
      body.add(shape, color, x * size, y * size, z * size, w * size, h * size, d * size, angle);
    add('stone', soldier ? 0x596572 : 0x6e4434, 0, 15, 0, 8, 9, 8);
    add('stone', hide, 3, 24, 0, 8, 6, 8);
    legs([[0, 9, 4.7]], 3, hide, 0x4c3531, size);
    add('stone', 0x3e3030, 8.2, 20.7, 0, 5.2, 2.3, 5.4);
    add('gem', soldier ? 0xc3b2a1 : 0xb58a5c, 5, 15.5, 0, 4.7, 4.4, 3.9);
    add('spike', hide, 10, 23, 0, 3, 5, 3, -1.5);
    for (const side of [-1, 1]) {
      add('spike', 0xe0b597, 11, 22, side * 2.7, .8, 2.4, .85, -.11);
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
    legs([[0, 17, 6]], 4.7, 0x524552, 0x382d3a);
    body.add('stone', priest ? 0x4a726a : 0x7d695b, -3, 23, 0, 9, 5, 11);
    body.add('spike', priest ? 0xafc67a : 0xb78056, 1, 48, 0, 4, 5, 5, .45);
    for (const side of [-1, 1]) {
      body.add('gem', 0xd0a367, 4, 20, side * 9.5, 2, 2.2, 1.7);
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
    body.add('gem', cold, 7, 28 + height, 0, 4.2, 8, 5.5);
    body.add('spike', mantle, -5, 52 + height, 0, 4, 7, 6, .59);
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
    body.add('gem', storm ? 0x85afff : 0xb98a76, 8, 33, 0, 3.8, 5, 5.5);
    body.add('spike', edge, -12, 17, 0, 5, 14, 6, 2.56);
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
  return { body: body.finish(), bright: bright.finish(), trail: trail.finish(), wings, gait, tail };
}

export function createNeutralModel(variant) {
  if (!blueprints.has(variant)) blueprints.set(variant, build(variant));
  const blueprint = blueprints.get(variant);
  const root = new T.Group();
  root.name = variant;
  const spectral = variant === 'ghost' || variant === 'fellSpirit';
  root.userData.instancedNeutral = !spectral;
  const body = new T.Mesh(blueprint.body, spectral ? ghostSurface : surface);
  body.castShadow = !spectral;
  body.name = 'Torso';
  root.add(body);
  const { bright, trail, wings, gait, tail } = blueprint;
  root.userData.body = body;
  root.userData.legs = gait?.points.flatMap(([x, y, z], row) => [-1, 1].map((side) => {
    const { width, scale } = gait;
    const hip = new T.Group(), knee = new T.Group();
    hip.name = `Hip ${row + 1} ${side < 0 ? 'L' : 'R'}`;
    knee.name = 'Knee';
    hip.position.set(x * scale, y * scale, z * side * scale);
    knee.position.y = -y * scale * .57;
    const upper = new T.Mesh(gait.upper, surface), lower = new T.Mesh(gait.lower, surface);
    upper.scale.set(width * scale, y * scale * .57, width * scale);
    lower.scale.set(width * scale, y * scale * .44, width * scale);
    upper.castShadow = lower.castShadow = true;
    hip.add(upper, knee);
    knee.add(lower);
    root.add(hip);
    return { hip, knee, beat: (row + (side < 0 ? 1 : 0)) * Math.PI, front: row === 1 };
  })) ?? [];
  if (tail) {
    const mesh = new T.Mesh(tail.geometry, surface);
    mesh.name = 'Tail';
    mesh.position.set(tail.x, tail.y, 0);
    mesh.scale.setScalar(tail.scale);
    root.userData.tail = mesh;
    root.add(mesh);
  }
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

const castByVariant = { centaurConqueror: 'warStomp', giantWolf: 'intimidate', satyrBanisher: 'purge' };

export function animateNeutral(root, time, seed, { unit, speed = 0, stride = 0, attack = 0 } = {}) {
  const { wings, trail, highlight, legs, tail, body } = root.userData;
  const phase = time * 5.4 + seed;
  const ability = castByVariant[root.name];
  const elapsed = ability ? time - (unit?.abilityReadyAt ?? -Infinity) + MEDIUM_ABILITIES[ability].cooldown : Infinity;
  const cast = elapsed >= 0 && elapsed < .48 ? Math.sin(Math.PI * elapsed / .48) : 0;
  const rear = ability === 'warStomp' ? cast : 0;
  body.scale.y = 1 + .023 * Math.sin(phase * .58) + cast * .025;
  body.position.y = speed * Math.abs(Math.sin(stride)) * 2.4 + rear * 6;
  body.rotation.z = .14 * attack + .52 * rear + cast * (ability === 'intimidate' ? .19 : -.12);
  for (const { hip, knee, beat, front } of legs) {
    const swing = Math.sin(stride + beat) * speed;
    hip.rotation.z = swing * .43 + (front ? rear * .97 : -rear * .26);
    knee.rotation.z = -.16 + Math.max(0, -swing) * .68 - rear * .28;
  }
  if (tail) tail.rotation.y = Math.sin(phase * .85) * (.2 + speed * .42);

  if (highlight) highlight.position.y = .55 * Math.sin(phase * 2);
  if (trail) {
    trail.rotation.x = .18 * Math.sin(phase * .7);
    trail.scale.x = 1 + .1 * Math.cos(phase);
  }
  if (wings.length) {
    const flap = (.68 + speed * .21) * Math.sin(phase * 1.4) + attack * .36;
    wings[0].rotation.x = flap;
    wings[1].rotation.x = -flap;
  }
  return wings.length || trail ? 3 + 2.9 * Math.sin(phase * .67) : 0;
}
