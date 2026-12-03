import * as T from 'three';
import { RUNES } from '../engine/runes.js';
import { DEFAULT_HERO_ID } from '../engine/heroes/index.js';
import { instantiateHeroModel, tintGlbHero } from './glbHeroLoader.js';
import { createPudgeActor } from './pudgeModel.js';
import { loadModel } from './modelLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createActorModel, HERO_MODEL_SCALE, LANE_CREEP_MODEL_SCALE } from './actorModels.js';
const shapes = {
  arch: new T.TorusGeometry(1, .16, 5, 12, Math.PI),
  roof: new T.ConeGeometry(1, 2, 4).rotateY(Math.PI / 4),
  hex: new T.CylinderGeometry(1, 1, 2, 6).rotateX(Math.PI / 2),
  gem: new T.OctahedronGeometry(1),
  plinth: new T.CylinderGeometry(.86, 1, 2, 8),
  rib: new T.BoxGeometry(2, 2, 2),
  halo: new T.TorusGeometry(1, .045, 4, 24).rotateX(Math.PI / 2),
  pillar: new T.CylinderGeometry(0.7, 1, 2, 7),
  spike: new T.ConeGeometry(1, 2, 6),
  orb: new T.IcosahedronGeometry(1),
};
const materials = new Map();
const masonry = new Map();
const stoneSurface = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .8 });
export const hoverColors = { ally: 0xc3ef65, enemy: 0xff6842 };
const tintColors = Object.fromEntries(Object.entries({ hit: 0xffc0a8, level: 0xffcf67, ...hoverColors })
  .map(([key, color]) => [key, new T.Color(color)]));
export const INVISIBILITY_STEPS = 12;
const fixedGlow = new Set(['Soul core', 'Soul seams', 'Ember mask', 'Ember mantle', 'Faction ring', 'Animated talons']);
const tintMaterials = new WeakMap();
function tintMaterial(original, tint, translucent) {
  let variants = tintMaterials.get(original);
  if (!variants) tintMaterials.set(original, variants = {});
  const key = `${tint}-${translucent}`;
  if (!variants[key]) {
    const bright = original.clone();
    if (tint) {
      const color = tintColors[tint];
      bright.color?.lerp(color, tint === 'hit' ? .55 : .33);
      bright.emissive?.copy(color).multiplyScalar(.26);
    }
    if (translucent) {
      bright.transparent = true;
      bright.opacity *= 1 - .58 * (translucent === true ? 1 : translucent / INVISIBILITY_STEPS);
      bright.depthWrite = false;
    }
    variants[key] = bright;
  }
  return variants[key];
}

export function warmHeroTints(root) {
  for (const tint of [null, ...Object.keys(tintColors)]) {
    for (let step = 0; step <= INVISIBILITY_STEPS; step++) tintModel(root, tint, step);
  }
  tintModel(root, null);
}

export function tintModel(root, tint, translucent = false) {
  root.userData.tint = tint;
  root.userData.translucent = translucent;
  const rig = root.userData.rig;
  if (rig?.glb) {
    tintGlbHero(rig, tintColors[tint], tint === 'hit' ? .69 : .39,
      translucent === true ? 1 : translucent / INVISIBILITY_STEPS);
    return;
  }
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
    part.userData.ownedGeometry?.dispose();
    for (const material of part.userData.ownedMaterials ?? []) {
      disposeTintedMaterial(material);
    }
  });
  for (const skeleton of skeletons) skeleton.dispose();
}

export function disposeTintedMaterial(material) {
  for (const variant of Object.values(tintMaterials.get(material) ?? {})) variant.dispose();
  tintMaterials.delete(material);
  material.dispose();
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
  creep_melee: 33 * LANE_CREEP_MODEL_SCALE,
  creep_ranged: 36 * LANE_CREEP_MODEL_SCALE,
  courier: 42,
  ward: 32,
  rune: 38,
};
export function animateTower(root, time, night = 0) {
  const crystal = root.userData.towerCrystal;
  if (crystal) {
    crystal.rotation.y = time * 1.1;
    crystal.position.y = (root.userData.hoverY ?? TOWER_CRYSTAL_Y) + 3 * Math.sin(time * 2.2);
    const material = crystal.userData.originalMaterial ?? crystal.material;
    material.emissiveIntensity = .48 + night * .5;
  }
  const { trim } = root.userData;
  if (trim) {
    trim.rotation.y = -time * .62;
    trim.position.y = 2 * Math.sin(time * 1.4);
  }
}

function bakeMasonry(body, key, surface) {
  let geometry = masonry.get(key);
  if (!geometry) {
    const parts = body.children.map((mesh) => {
      mesh.updateMatrix();
      const piece = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      piece.applyMatrix4(mesh.matrix);
      const colors = new Float32Array(piece.attributes.position.count * 3);
      const { position, normal, uv } = piece.attributes;
      const { r, g, b } = mesh.material.color;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        const top = Math.abs(normal.getY(i)) > .65;
        const u = !top && Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i)) ? z : x;
        uv.setXY(i, u / 37, (top ? z : y) / 37);
        const weather = .88 + Math.min(Math.max(y / 78, 0), 1) * .17;
        colors[i * 3] = r * weather;
        colors[i * 3 + 1] = g * weather;
        colors[i * 3 + 2] = b * weather;
      }
      piece.setAttribute('color', new T.BufferAttribute(colors, 3));
      return piece;
    });
    geometry = mergeGeometries(parts);
    for (const piece of parts) piece.dispose();
    masonry.set(key, geometry);
  }
  body.clear();
  const shell = new T.Mesh(geometry, surface);
  shell.castShadow = true;
  body.add(shell);
}

const heroModels = new Map([
  [DEFAULT_HERO_ID, (team) => createActorModel('hero', team)],
  ['pudge', createPudgeActor],
]);

export function model(unit, key, useAsset = true, architecture = stoneSurface) {
  if (key === 'hero') {
    const heroId = unit.heroId ?? DEFAULT_HERO_ID;
    return instantiateHeroModel(heroId, unit.team) ?? (heroModels.get(heroId) ?? heroModels.get(DEFAULT_HERO_ID))(unit.team);
  }
  if (key === 'courier' || key.startsWith('creep_')) return createActorModel(key, unit.team);
  const root = new T.Group(), body = new T.Group();
  root.add(body);
  const add = (shape, color, ...dims) => part(body, shape, color, ...dims);
  if (key === 'tower') {
    const dark = unit.team === 'dire';
    const tier = Number(unit.structure?.[1]) || 1;
    const base = dark ? 0x25212d : 0x788377;
    const stone = dark ? 0x39303e : 0xcfc8ac;
    const trim = dark ? 0xaa5237 : 0xc49b50;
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
      add(dark ? 'spike' : 'pillar', stone, x, 84, z, dark ? 6 : 4, dark ? 15 : 8);
      add(dark ? 'rib' : 'arch', dark ? 0xfe5021 : trim, x, dark ? 49 : 61, z,
        dark ? .65 : 7, dark ? 18 : 8, dark ? 2 : 5).rotation.y = -angle + Math.PI / 2;
      add('gem', dark ? 0x54393e : 0x5d7453, x * 1.34, 20, z * 1.34, 4, 6);
      if (tier >= 2) {
        add(dark ? 'spike' : 'pillar', base, x * 1.36, 24, z * 1.36, 5 + tier, 11 + tier * 2)
          .rotation.z = dark ? .12 : 0;
      }
      if (tier >= 3) add('gem', trim, x * 1.26, 73, z * 1.26, 4.5, 6 + tier);
    }
    const crystalColor = dark ? 0xff5430 : 0x73ffe0;
    const crystal = add('gem', crystalColor, 0, TOWER_CRYSTAL_Y, 0, 11, 19);
    const glowKey = 'tower-glow-' + crystalColor;
    if (!materials.has(glowKey)) materials.set(glowKey, new T.MeshStandardMaterial({
      color: crystalColor, emissive: crystalColor, emissiveIntensity: .48, roughness: .35, flatShading: true,
    }));
    crystal.material = materials.get(glowKey);
    const halo = add('halo', trim, 0, TOWER_CRYSTAL_Y - 6, 0, 16, 11);
    halo.castShadow = false;
    root.userData.towerCrystal = crystal;
    if (tier > 1) {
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
      add('plinth', stone, 0, 23, 0, 43, 9);
      add('halo', stone, 0, 34, 0, 39, 66);
      add('halo', trim, 0, 37, 0, 40, 30).castShadow = false;
      add('plinth', dark ? 0x9b3a23 : 0x318e99, 0, 33, 0, 37, .9);
      add('halo', color, 0, 34.1, 0, 26, 15).castShadow = false;
      for (let i = 0; i < 4; i++) {
        const angle = Math.PI * (.25 + i / 2);
        const x = Math.cos(angle) * 46, z = Math.sin(angle) * 46;
        add(dark ? 'spike' : 'pillar', stone, x, 25, z, 9, 24).rotation.z = dark ? -.17 : 0;
        add('gem', color, x, 50, z, 4, 9);
      }
      crystal = add('gem', color, 0, 62, 0, 16, 29);
      root.userData.hoverY = 62;
    } else if (ancient) {
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * .4;
        add(dark ? 'spike' : 'pillar', stone, Math.cos(angle) * 32, 45, Math.sin(angle) * 32, 10, 29);
        add('gem', trim, Math.cos(angle) * 33, 72, Math.sin(angle) * 33, 6, 12);
      }
      add('halo', trim, 0, 28, 0, 39, 14).castShadow = false;
      crystal = add('gem', color, dark ? -5 : 0, 63, 0, dark ? 18 : 20, 43);
      const crown = new T.Group();
      root.add(crown);
      part(crown, 'halo', color, 0, 58, 0, 25, 16).rotation.z = .24;
      part(crown, 'halo', trim, 0, 47, 0, 31, 16).rotation.z = -.25;
      if (dark) {
        part(crown, 'gem', color, 9, 62, 3, 10, 31).rotation.z = -.3;
        for (let i = 0; i < 4; i++) {
          part(crown, 'gem', stone, Math.cos(i * Math.PI / 2) * 35, 38 + i * 7,
            Math.sin(i * Math.PI / 2) * 35, 6, 9).rotation.z = i * .77;
        }
      }
      crown.traverse((mesh) => { mesh.castShadow = false; });
      root.userData.trim = crown;
      root.userData.hoverY = 63;
    } else {
      const ranged = unit.structure === 'RangedBarracks';
      add('rib', stone, 0, 24, -4, 28, 14, 18);
      add(ranged ? 'plinth' : 'roof', dark ? 0x482739 : 0x507764, 0, 43, -4,
        ranged ? 29 : 44, ranged ? 5 : 13, ranged ? 28 : 35);
      add('arch', trim, 0, 23, 18.5, 15, 15, 12);
      for (const sign of [-1, 1]) {
        add(dark ? 'spike' : 'pillar', stone, sign * 25, ranged ? 39 : 28, 10, 8, ranged ? 23 : dark ? 25 : 17);
        add('gem', color, sign * 25, ranged ? 62 : 42, 13, 4, 8);
      }
      if (!ranged) {
        add('rib', trim, 0, 35, 21, 1.4, 11, 1.4).rotation.z = -.56;
        add('rib', trim, 2, 32, 22, 6.5, 1.2, 1.5).rotation.z = -.56;
      }
      if (ranged) add('halo', color, 0, 53, -4, 18, 19).rotation.z = .29;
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
    const glowKey = 'rune-glow-' + color;
    const glass = unit.type === 'water' || unit.type === 'invis';
    if (!materials.has(glowKey)) materials.set(glowKey, new T.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: .65, roughness: .34, flatShading: true,
      transparent: glass, opacity: unit.type === 'invis' ? .56 : glass ? .78 : 1, depthWrite: !glass,
    }));
    const gem = (shape, x, y, z, w, h, d = w, tilt = 0) => {
      const mesh = add(shape, color, x, y + 22, z, w, h, d);
      mesh.material = materials.get(glowKey);
      mesh.rotation.z = tilt;
      mesh.castShadow = false;
    };
    if (unit.type === 'water') {
      gem('orb', 0, -2, 0, 9, 10);
      gem('spike', 0, 3, 0, 7, 13);
    } else if (unit.type === 'dd') {
      gem('gem', -6, 0, 0, 4.5, 15, 4, -.35);
      gem('gem', 6, 0, 0, 4.5, 15, 4, .35);
    } else if (unit.type === 'haste') {
      gem('gem', 0, 0, 0, 6, 13);
      gem('spike', -9, 1, 0, 4, 11, 3, .88);
      gem('spike', 9, 1, 0, 4, 11, 3, -.88);
    } else if (unit.type === 'shield') {
      add('hex', 0xffc767, 0, 22, 0, 13, 14, 2.8);
      gem('hex', 0, 0, 1.8, 11, 12, 2.6);
      gem('hex', 0, 0, -1.8, 11, 12, 2.6);
      gem('gem', 0, 0, 5, 4, 8, 2);
    } else if (unit.type === 'arcane') {
      gem('gem', 0, 0, 0, 6.5, 11);
      gem('halo', 0, 0, 0, 13, 12, 13, .72);
    } else if (unit.type === 'invis') {
      gem('gem', 0, 0, 0, 8, 14, 7, -.2);
      gem('gem', -7, -3, 0, 3, 9, 3, -.25);
    } else {
      gem('gem', 0, 0, 0, 8.5, 13);
      gem('gem', 7, -5, 0, 4, 7, 4, -.5);
      gem('gem', -7, -5, 0, 4, 7, 4, .5);
    }
  }
  const crystal = root.userData.towerCrystal;
  if (crystal) {
    root.add(crystal);
    bakeMasonry(body, unit.team + ':' + (unit.structure ?? key), architecture);
  }
  if (useAsset && key === 'ward') loadModel(key, heights[key]).then((asset) => {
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
