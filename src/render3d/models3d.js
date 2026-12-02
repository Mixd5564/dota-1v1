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
const fixedGlow = new Set(['Soul core', 'Soul seams', 'Ember mask', 'Ember mantle', 'Faction ring', 'Animated talons']);
const tintMaterials = new WeakMap();
function tintMaterial(original, tint, translucent) {
  let variants = tintMaterials.get(original);
  if (!variants) tintMaterials.set(original, variants = {});
  const key = `${tint}-${translucent}`;
  if (!variants[key]) {
    const bright = original.clone();
    if (tint) {
      const color = new T.Color(tintColors[tint]);
      bright.color?.lerp(color, tint === 'hit' ? .55 : .33);
      bright.emissive?.copy(color).multiplyScalar(.26);
    }
    if (translucent) {
      bright.transparent = true;
      bright.opacity *= .42;
      bright.depthWrite = false;
    }
    variants[key] = bright;
  }
  return variants[key];
}

export function tintModel(root, tint, translucent = false) {
  root.userData.tint = tint;
  root.userData.translucent = translucent;
  root.traverse((part) => {
    if (!part.isMesh) return;
    const original = part.userData.originalMaterial ?? part.material;
    const partTint = fixedGlow.has(part.name) ? null : tint;
    if (partTint || translucent) {
      part.userData.originalMaterial = original;
      part.material = Array.isArray(original)
        ? original.map((material) => tintMaterial(material, partTint, translucent)) : tintMaterial(original, partTint, translucent);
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
  building: 110,
  fountain: 110,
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
    crystal.position.y = (root.userData.hoverY ?? TOWER_CRYSTAL_Y) + 3 * Math.sin(time * 2.2);
    crystal.material.emissiveIntensity = .48 + night * .5;
  }
}

export function model(unit, key, useAsset = true, localSide = 'radiant') {
  if (key === 'hero' || key === 'courier' || key.startsWith('creep_')) return createActorModel(key, unit.team);
  const root = new T.Group(), body = new T.Group();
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
    if (unit.structure && unit.structure !== 'T1') {
      const tier = Number(unit.structure[1]);
      add('plinth', trim, 0, 3, 0, 40 + tier, 3);
      add('rib', trim, 0, 68, 0, 20, 2, 20).rotation.y = .79;
      if (tier === 3) add('halo', crystalColor, 0, 26, 0, 32, 11).castShadow = false;
      if (tier === 4) {
        add('spike', base, -22, 38, 0, 9, 27);
        add('spike', base, 22, 38, 0, 9, 27);
        add('halo', crystalColor, 0, 56, 0, 26, 11).castShadow = false;
      }
    }
  } else if (key === 'building' || key === 'fountain') {
    const dark = unit.team === 'dire';
    const stone = dark ? 0x342b43 : 0xc3b89e, trim = dark ? 0x9f4d57 : 0xc7a05f;
    const color = dark ? 0xfc5b46 : 0x6eeddf;
    const ancient = unit.structure === 'Ancient';
    add('plinth', stone, 0, 5, 0, ancient || key === 'fountain' ? 63 : 40, 5);
    add('plinth', trim, 0, 13, 0, ancient || key === 'fountain' ? 54 : 31, 4);
    let crystal;
    if (key === 'fountain') {
      add('plinth', stone, 0, 28, 0, 44, 13);
      add('halo', trim, 0, 40, 0, 39, 18);
      add('halo', color, 0, 37, 0, 28, 11).castShadow = false;
      crystal = add('gem', color, 0, 62, 0, 16, 29);
      root.userData.hoverY = 62;
    } else if (ancient) {
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * .4;
        add('spike', stone, Math.cos(angle) * 32, 45, Math.sin(angle) * 32, 10, 29);
      }
      add('halo', trim, 0, 28, 0, 39, 14).castShadow = false;
      crystal = add(dark ? 'pillar' : 'gem', color, 0, 63, 0, 28, 43);
      root.userData.hoverY = 63;
    } else {
      const ranged = unit.structure === 'RangedBarracks';
      add('rib', stone, 0, 27, 0, 29, 15, 20);
      add('rib', trim, 0, 42, 0, 33, 5, 23).rotation.y = ranged ? .36 : -.2;
      for (const sign of [-1, 1]) add(ranged ? 'spike' : 'pillar', stone, sign * 24, 43, 0, 8, 24);
      crystal = add('gem', color, 0, 58, 0, ranged ? 8 : 13, ranged ? 17 : 10);
      root.userData.hoverY = 58;
    }
    const glowKey = 'base-glow-' + color;
    if (!materials.has(glowKey)) materials.set(glowKey, new T.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: .65, roughness: .48,
    }));
    crystal.material = materials.get(glowKey);
    root.userData.towerCrystal = crystal;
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
    if (unit.type === 'shield') add('halo', 0xffd98a, 0, 9, 0, 15, 15);
  }
  if (useAsset && key !== 'rune' && (!unit.structure || unit.structure === 'T1')) loadModel(key, heights[key]).then((asset) => {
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
