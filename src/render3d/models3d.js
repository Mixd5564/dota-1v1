import * as T from 'three';
import { RUNES } from '../engine/runes.js';
import { loadModel } from './modelLoader.js';
import { createActorModel, HERO_MODEL_SCALE } from './actorModels.js';
const shapes = {
  gem: new T.OctahedronGeometry(1),
  plinth: new T.CylinderGeometry(.86, 1, 2, 8),
  rib: new T.BoxGeometry(2, 2, 2),
  halo: new T.TorusGeometry(1, .045, 4, 24).rotateX(Math.PI / 2),
  pillar: new T.CylinderGeometry(0.7, 1, 2, 7),
  spike: new T.ConeGeometry(1, 2, 6),
  orb: new T.IcosahedronGeometry(1),
};
const materials = new Map();
export const hoverColors = { ally: 0xc3ef65, enemy: 0xff6842 };
const tintColors = { hit: 0xffc0a8, ...hoverColors };
const fixedGlow = new Set(['Soul core', 'Soul seams', 'Faction ring', 'Animated talons']);
const tintMaterials = new WeakMap();
function tintMaterial(original, tint) {
  let variants = tintMaterials.get(original);
  if (!variants) tintMaterials.set(original, variants = {});
  if (!variants[tint]) {
    const color = new T.Color(tintColors[tint]);
    const bright = original.clone();
    bright.color?.lerp(color, tint === 'hit' ? .55 : .33);
    bright.emissive?.copy(color).multiplyScalar(.26);
    variants[tint] = bright;
  }
  return variants[tint];
}

export function tintModel(root, tint) {
  root.userData.tint = tint;
  root.traverse((part) => {
    if (!part.isMesh || fixedGlow.has(part.name)) return;
    const original = part.userData.originalMaterial ?? part.material;
    if (tint) {
      part.userData.originalMaterial = original;
      part.material = Array.isArray(original)
        ? original.map((material) => tintMaterial(material, tint)) : tintMaterial(original, tint);
    } else if (part.userData.originalMaterial) {
      part.material = original;
      delete part.userData.originalMaterial;
    }
  });
}
export function disposeModel(root) {
  if (root.userData.disposed) return;
  root.userData.disposed = true;
  const skeletons = new Set();
  root.traverse((part) => {
    if (part.isSkinnedMesh && part.skeleton) skeletons.add(part.skeleton);
  });
  for (const skeleton of skeletons) skeleton.dispose();
}

export function part(group, shape, color, x, y, z, w, h, d = w) {
  if (!materials.has(color))
    materials.set(color, new T.MeshStandardMaterial({ color, flatShading: true }));
  const m = new T.Mesh(shapes[shape], materials.get(color));
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = true;
  group.add(m);
  return m;
}
export const TOWER_CRYSTAL_Y = 96;
export const heights = {
  hero: 80 * HERO_MODEL_SCALE,
  tower: 116,
  creep_melee: 27,
  creep_ranged: 32,
  courier: 42,
  ward: 32,
  rune: 22,
};
export function animateTower(root, time, night = 0) {
  const crystal = root.userData.towerCrystal;
  if (crystal) {
    crystal.rotation.y = time * 1.1;
    crystal.position.y = TOWER_CRYSTAL_Y + 3 * Math.sin(time * 2.2);
    crystal.material.emissiveIntensity = .48 + night * .5;
  }
}

export function model(unit, key, useAsset = true, localSide = 'radiant') {
  if (key === 'hero' || key === 'courier') return createActorModel(key, unit.team);
  const root = new T.Group(),
    body = new T.Group(),
    accent = unit.team !== localSide ? 0xe56373 : 0x8cde96;
  root.add(body);
  const add = (shape, color, ...dims) => part(body, shape, color, ...dims);
  if (key === 'tower') {
    const dark = unit.team === 'dire';
    const base = dark ? 0x39343f : 0x8d8270;
    const stone = dark ? 0x534753 : 0xc3b69a;
    const trim = dark ? 0xa66c61 : 0xcfaa60;
    add('plinth', base, 0, 4, 0, 36, 4);
    add('plinth', stone, 0, 10, 0, 31, 3);
    add('plinth', base, 0, 17, 0, 26, 5);
    add('pillar', stone, 0, 48, 0, 17, 28);
    add('plinth', trim, 0, 72, 0, 23, 3);
    add('plinth', stone, 0, 78, 0, 25, 4);
    add('plinth', base, 0, 82, 0, 16, 2);
    for (let i = 0; i < 4; i++) {
      const angle = (i + .5) * Math.PI / 2;
      const x = Math.cos(angle) * 19, z = Math.sin(angle) * 19;
      add('rib', base, x, 43, z, 5, 25, 4).rotation.y = -angle;
      add('gem', trim, x * 1.12, 69, z * 1.12, 5, 10).rotation.y = -angle;
      add('spike', stone, x, 82, z, 5, 9);
    }
    const crystalColor = unit.team !== localSide ? 0xff665f : 0x83e9ae;
    const crystal = add('gem', crystalColor, 0, TOWER_CRYSTAL_Y, 0, 11, 19);
    const glowKey = 'tower-glow-' + crystalColor;
    if (!materials.has(glowKey)) materials.set(glowKey, new T.MeshStandardMaterial({
      color: crystalColor, emissive: crystalColor, emissiveIntensity: .48, roughness: .35, flatShading: true,
    }));
    crystal.material = materials.get(glowKey);
    const halo = add('halo', trim, 0, TOWER_CRYSTAL_Y - 6, 0, 16, 11);
    halo.castShadow = false;
    root.userData.towerCrystal = crystal;
  } else if (key.startsWith('creep')) {
    add('pillar', accent, 0, 10, 0, 9, 9);
    add('orb', 0xb7a591, 2, 21, 0, 7, 7);
    if (key === 'creep_ranged') {
      add('pillar', 0x635347, 7, 14, 8, 2, 14);
      add('gem', accent, 7, 31, 8, 5, 5);
    } else add('gem', 0xc5ced0, 10, 12, 6, 12, 3);
  } else if (key === 'ward') {
    add('pillar', unit.sentry ? 0x537899 : 0xa78355, 0, 13, 0, 5, 13);
    add(unit.sentry ? 'gem' : 'orb', unit.sentry ? 0x53cafa : 0xf2d05a, 0, 29, 0, 10, 7);
    add('orb', 0x36253a, 7, 29, 0, 4, 5);
  } else {
    const color = RUNES[unit.type]?.color || 0xc78aff;
    const crystal = add('gem', color, 0, 14, 0, 10, 14);
    const key = 'rune-glow-' + color;
    if (!materials.has(key)) materials.set(key, new T.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: .65, roughness: .34, flatShading: true,
    }));
    crystal.material = materials.get(key);
  }
  if (useAsset) loadModel(key, heights[key]).then((asset) => {
    if (asset) {
      if (root.userData.disposed) {
        disposeModel(asset);
        return;
      }
      root.remove(body);
      delete root.userData.towerCrystal;
      root.add(asset);
      if (root.userData.tint) tintModel(root, root.userData.tint);
    }
  });
  return root;
}
