import { Box3, Color, Group, Mesh, MeshBasicMaterial, ShaderChunk, SRGBColorSpace, TorusGeometry, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { HERO_MODEL_PATHS } from './heroModelPaths.js';
import { createPudgeRig, isPudgeWeapon, preparePudgeSkin } from './pudgeRig.js';
import { prepareShadowFiendRig } from './shadowFiendRig.js';

export const GLB_HERO_CONFIG = Object.freeze({
  shadow_fiend: Object.freeze({
    path: HERO_MODEL_PATHS.shadow_fiend,
    targetHeight: 74,
    groundOffset: 9,
    yawOffset: Math.PI / 2,
    brightness: .33,
    emissiveIntensity: .18,
    charcoalFinish: true,
    projectileHeight: 40,
    fiendRig: true,
    omitMaterials: ['mat_particles'],
  }),
  pudge: Object.freeze({
    path: HERO_MODEL_PATHS.pudge,
    targetHeight: 79,
    groundOffset: 0,
    yawOffset: Math.PI / 2,
    brightness: 1.16,
    pudgeRig: true,
  }),
});

const ringShape = new TorusGeometry(29, 1.05, 6, 32).rotateX(-Math.PI / 2);
const rings = {
  radiant: new MeshBasicMaterial({ color: 0x8feaab }),
  dire: new MeshBasicMaterial({ color: 0xea7a6b }),
};

async function loadAsset(path) {
  if (typeof document === 'undefined') return null;
  const base = import.meta.env?.BASE_URL ?? '/';
  const url = base + path.slice(1);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const [buffer] = await Promise.all([response.arrayBuffer(), MeshoptDecoder.ready]);
  // A static host can return its HTML entry point with HTTP 200 for a missing asset.
  if (buffer.byteLength < 12 || new DataView(buffer).getUint32(0) !== 0x676c5446) {
    throw new Error(`Invalid GLB response from ${url}`);
  }
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(buffer, url.slice(0, url.lastIndexOf('/') + 1));
}

function trimExport(node, omit) {
  for (const child of [...node.children]) {
    if (child.isMesh) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      if (materials.every((material) => omit.includes(material.name))) child.removeFromParent();
    } else {
      trimExport(child, omit);
      if (!child.children.length && !child.isBone) child.removeFromParent();
    }
  }
}

function prepareTemplate(asset, config) {
  const { scene } = asset;
  if (config.omitMaterials?.length && !asset.animations?.length) trimExport(scene, config.omitMaterials);
  if (config.pudgeRig && !preparePudgeSkin(scene)) return null;
  const wings = config.fiendRig ? prepareShadowFiendRig(scene) : undefined;
  const wingParent = wings?.parent;
  wings?.removeFromParent();
  const facing = new Group();
  facing.rotation.y = config.yawOffset ?? 0;
  facing.add(scene);
  const bounds = new Box3();
  if (config.pudgeRig) {
    facing.updateMatrixWorld(true);
    facing.traverse((part) => {
      if (part.isMesh && !isPudgeWeapon(part)) bounds.expandByObject(part, true);
    });
  } else bounds.setFromObject(facing, true);
  if (wings) wingParent.add(wings);
  const height = bounds.max.y - bounds.min.y;
  if (!(height > 0) || !Number.isFinite(height)) return null;
  const center = bounds.getCenter(new Vector3());
  const scale = config.targetHeight / height;
  const normalized = new Group();
  facing.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  facing.scale.setScalar(scale);
  normalized.add(facing);
  return normalized;
}

function shadeCharcoal(shader) {
  const diffuse = ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', `
    float ash = dot(sampledDiffuseColor.rgb, vec3(.24, .60, .16));
    sampledDiffuseColor.rgb = mix(vec3(ash) * vec3(.77, .89, 1.03), sampledDiffuseColor.rgb, .27);
    diffuseColor *= sampledDiffuseColor;
  `);
  const embers = ShaderChunk.emissivemap_fragment.replace('totalEmissiveRadiance *= emissiveColor.rgb;', `
    float emberMask = smoothstep(.16, .51, emissiveColor.r)
      * smoothstep(.04, .25, emissiveColor.r - max(emissiveColor.g, emissiveColor.b));
    vec3 coalGlow = vec3(sqrt(emissiveColor.r), emissiveColor.g * .85, emissiveColor.b * .77);
    totalEmissiveRadiance *= coalGlow * emberMask;
  `);
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', diffuse)
    .replace('#include <emissivemap_fragment>', `
      ${embers}
      float rim = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
      totalEmissiveRadiance += vec3(.0045, .0057, .0076) * (.44 + 1.6 * rim * rim);
    `);
}

function shadePudge(shader, statusGlow) {
  shader.uniforms.pudgeStatusGlow = statusGlow;
  shader.fragmentShader = 'uniform vec3 pudgeStatusGlow;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
    #include <emissivemap_fragment>
    float rim = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
    totalEmissiveRadiance += diffuseColor.rgb * vec3(.068, .059, .047)
      + pudgeStatusGlow * (.37 + .63 * rim * rim);
  `);
}

function instantiate(heroId, template, config, team) {
  const model = clone(template);
  const surfaces = new Map(), wingSurfaces = new Map(), meshes = [], skeletons = new Set();
  let sharedSkeleton;
  const statusGlow = config.pudgeRig ? { value: new Color(0) } : null;
  const wings = model.getObjectByName('wingsGroup'), wingMeshes = new Set();
  wings?.traverse((part) => { if (part.isMesh) wingMeshes.add(part); });
  function independent(source, wing) {
    const cache = wing ? wingSurfaces : surfaces;
    if (!cache.has(source)) {
      const material = source.clone();
      if (material.map) material.map.colorSpace = SRGBColorSpace;
      if (material.emissiveMap) material.emissiveMap.colorSpace = SRGBColorSpace;
      material.color?.multiplyScalar(config.brightness ?? 1);
      if (material.metalness !== undefined) material.metalness = Math.min(material.metalness, config.pudgeRig ? .45 : .38);
      if (material.roughness !== undefined) material.roughness = Math.max(.48, material.roughness);
      if (material.emissive && config.charcoalFinish) {
        material.emissiveIntensity = material.emissiveMap ? config.emissiveIntensity : 0;
        material.onBeforeCompile = shadeCharcoal;
      }
      if (material.emissive && statusGlow) material.onBeforeCompile = (shader) => shadePudge(shader, statusGlow);
      if (wing) {
        material.transparent = true;
        material.depthWrite = false;
      }
      cache.set(source, {
        material, color: material.color?.clone(), baseGlow: material.emissiveIntensity,
        opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite, wing,
      });
    }
    return cache.get(source).material;
  }
  model.traverse((part) => {
    if (!part.isMesh) return;
    meshes.push(part);
    if (part.isSkinnedMesh) {
      if (part.userData.pudgeSharedSkin || config.fiendRig && part.skeleton.bones[0]?.name === 'fiendRoot') {
        sharedSkeleton ??= part.skeleton;
        part.skeleton = sharedSkeleton;
      }
      if (config.pudgeRig) part.frustumCulled = false;
      skeletons.add(part.skeleton);
    }
    const materialForPart = (source) => independent(source, wingMeshes.has(part));
    part.material = Array.isArray(part.material) ? part.material.map(materialForPart) : materialForPart(part.material);
  });
  const root = new Group();
  root.name = `${heroId} GLB`;
  const flight = new Group(), pose = new Group();
  const pivotHeight = config.targetHeight * .33;
  pose.position.y = pivotHeight;
  model.position.y = (config.groundOffset ?? 0) - pivotHeight;
  pose.add(model);
  flight.add(pose);
  const ring = new Mesh(ringShape, rings[team]);
  ring.name = 'Faction ring';
  ring.position.y = 1.5;
  root.add(flight, ring);
  const pudgeSkin = config.pudgeRig ? createPudgeRig(model) : null;
  const rig = root.userData.rig = {
    glb: true, height: config.targetHeight + (config.groundOffset ?? 0),
    flight, pose, ring, meshes, skeletons, wingMeshes, wings,
    arms: ['leftArmPivot', 'rightArmPivot'].map((name) => model.getObjectByName(name)),
    attackHands: config.fiendRig ? ['leftFiendPalm', 'rightFiendPalm'].map((name) => model.getObjectByName(name)) : null,
    pudgeSkin, hookHand: pudgeSkin?.hookHand, statusGlow,
    surfaces: [...surfaces.values(), ...wingSurfaces.values()],
    wingOpacity: -1,
    fade: 1, opacityStep: 0, castsShadows: false, receivesShadows: false,
  };
  setGlbWingProgress(rig, 0);
  return root;
}

export function createGlbHeroLoader(configs = GLB_HERO_CONFIG, load = loadAsset) {
  const pending = new Map(), templates = new Map();
  return {
    preloadHeroModel(heroId) {
      const config = Object.hasOwn(configs, heroId) ? configs[heroId] : null;
      if (!config || config.enabled === false) return Promise.resolve(null);
      if (!pending.has(heroId)) {
        pending.set(heroId, Promise.resolve().then(() => load(config.path)).then((asset) => {
          if (!asset) return null;
          const template = asset.scene && prepareTemplate(asset, config);
          if (!template) throw new Error('Model has no usable geometry or rig');
          templates.set(heroId, template);
          return template;
        }).catch((error) => {
          pending.delete(heroId);
          console.warn(`Could not load hero model "${heroId}" (${config.path}):`, error);
          return null;
        }));
      }
      return pending.get(heroId);
    },
    instantiateHeroModel(heroId, team) {
      const template = templates.get(heroId);
      return template ? instantiate(heroId, template, configs[heroId], team) : null;
    },
    heroProjectileHeight(heroId) {
      return templates.has(heroId) ? configs[heroId].projectileHeight : undefined;
    },
  };
}

export const { preloadHeroModel, instantiateHeroModel, heroProjectileHeight } = createGlbHeroLoader();

function applyOpacity(rig) {
  const opacity = rig.fade * (1 - .58 * rig.opacityStep);
  for (const { material, opacity: base, transparent, depthWrite, wing } of rig.surfaces) {
    material.opacity = base * opacity * (wing ? rig.wingOpacity : 1);
    const blended = transparent || opacity < 1;
    if (material.transparent !== blended) {
      material.transparent = blended;
      material.needsUpdate = true;
    }
    material.depthWrite = depthWrite && opacity >= 1;
  }
  for (const mesh of rig.meshes) {
    mesh.castShadow = rig.castsShadows && opacity >= 1 && (!rig.wingMeshes.has(mesh) || rig.wingOpacity >= .99);
  }
}

export function setGlbWingProgress(rig, opening) {
  if (!rig.wings || rig.wingOpacity === opening) return;
  rig.wingOpacity = opening;
  rig.wings.visible = opening > 0;
  rig.wings.scale.set(.18 + .59 * opening, .2 + .57 * opening, .24 + .53 * opening);
  applyOpacity(rig);
}

export function tintGlbHero(rig, color, strength, opacityStep) {
  for (const { material, color: base } of rig.surfaces) {
    if (!base) continue;
    material.color.copy(base);
    if (color) material.color.lerp(color, strength);
  }
  rig.opacityStep = opacityStep;
  applyOpacity(rig);
}

export function fadeGlbHero(rig, fade) {
  if (rig.fade === fade) return;
  rig.fade = fade;
  rig.ring.visible = fade > .35;
  applyOpacity(rig);
}

export function setGlbHeroShadows(rig, graphics) {
  rig.castsShadows = Boolean(graphics?.shadows);
  rig.receivesShadows = rig.castsShadows && graphics.preset === 'high';
  for (const mesh of rig.meshes) mesh.receiveShadow = rig.receivesShadows;
  applyOpacity(rig);
}

export function disposeGlbHero(rig) {
  for (const { material } of rig.surfaces) material.dispose();
  for (const skeleton of rig.skeletons) skeleton.dispose();
}
