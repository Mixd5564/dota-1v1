import * as T from 'three';
import { renderPixelRatio } from '../settings/graphicsPresets.js';
import { createEnvironment } from './environment3d.js';
import { createMapLights } from './mapLights.js';
import { map } from '../engine/map.js';
import { DEFAULT_HERO_ID } from '../engine/heroes/index.js';
import { isEntityVisible, isPointVisible } from '../engine/vision.js';
import { isHoverTarget } from '../engine/targeting.js';
import { PLANTED_RADIUS } from '../engine/trees.js';
import { terrainHeight } from './coords.js';
import { makeTerrain } from './terrain3d.js';
import { model, heights, tintModel, warmHeroTints, animateTower, disposeModel,
  TOWER_CRYSTAL_Y, INVISIBILITY_STEPS } from './models3d.js';
import { createNeutralModel, neutralHeights } from './neutralModels.js';
import { animateActor } from './animations3d.js';
import { HERO_MODEL_SCALE, LANE_CREEP_MODEL_SCALE, setActorLow } from './actorModels.js';
import { loadModel } from './modelLoader.js';
import { disposeGlbHero, fadeGlbHero, preloadHeroModel, setGlbHeroShadows, setGlbWingProgress } from './glbHeroLoader.js';
import { RUNES } from '../engine/runes.js';
import { VISUAL_DURATION } from '../engine/visualEvents.js';
import { effects } from './effects3d.js';
import { createRangeIndicators } from './rangeIndicators.js';
import { overlay } from './overlay2d.js';
import { createPudgeVfx } from './pudgeVfx.js';
import { createCreepBatches } from './creepBatches.js';

export function createRenderer(canvas, fog, camera) {
  const gl = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  gl.shadowMap.type = T.PCFSoftShadowMap;
  gl.shadowMap.autoUpdate = false;
  const scene = new T.Scene();
  const creepBatches = createCreepBatches(scene);
  const battleOverlays = new T.Group();
  scene.add(battleOverlays);
  const blobs = new T.InstancedMesh(new T.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x091118, opacity: .24, transparent: true, depthWrite: false }), 128);
  const blobPose = new T.Object3D();
  blobs.count = 0;
  blobs.frustumCulled = false;
  blobs.instanceMatrix.setUsage(T.DynamicDrawUsage);
  battleOverlays.add(blobs);
  scene.background = new T.Color(0x303c46);
  scene.fog = new T.Fog(0x43525d, 850, 1630);
  const hemi = new T.HemisphereLight(0xffecd4, 0x50687a, 1.62);
  scene.add(hemi);
  const sun = new T.DirectionalLight(0xffe3b2, 2.4);
  sun.position.set(700, 1850, 1700);
  sun.target.position.set(map.bases[0].x, 0, map.bases[0].y);
  const shadowSpan = 1440;
  Object.assign(sun.shadow.camera, {
    left: -shadowSpan / 2, right: shadowSpan / 2, top: shadowSpan / 2, bottom: -shadowSpan / 2,
    near: 1050, far: 2630,
  });
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 1.6;
  sun.shadow.bias = -.00012;
  scene.add(sun, sun.target);
  const lighting = [
    [sun.color, 0xffe4bf, 0x88aaff], [hemi.color, 0xffefce, 0x9cbaff],
    [hemi.groundColor, 0x59627b, 0x323d64], [scene.background, 0x303c46, 0x141d35],
    [scene.fog.color, 0x43525d, 0x243452],
  ].map(([color, day, night]) => [color, new T.Color(day), new T.Color(night)]);
  let lastNight, mapDetail;
  function updateLighting(night) {
    if (lastNight === night) return;
    lastNight = night;
    for (const [color, day, dark] of lighting) color.lerpColors(day, dark, night);
    sun.intensity = (mapDetail === 2 ? 2.78 : 2.4) - night * (mapDetail === 2 ? 1.88 : 1.22);
    hemi.intensity = (mapDetail ? 1.56 : 1.78) - night * (mapDetail === 2 ? .39 : .24);
    scene.fog.near = (mapDetail ? 845 : 970) - night * 90;
    scene.fog.far = (mapDetail ? 1480 : 1660) - night * 144;
  }
  function centerShadows() {
    const texel = shadowSpan / sun.shadow.mapSize.x;
    const x = Math.round(camera.focus.x / texel) * texel;
    const z = Math.round(camera.focus.y / texel) * texel;
    sun.target.position.set(x, 0, z);
    sun.position.set(x - 560, 1840, z + 450);
  }
  const terrain = makeTerrain(scene, fog.mask);
  camera.terrain = terrain.ground;
  const environment = createEnvironment(scene, terrain.visibility);
  const mapLights = createMapLights(scene);
  const matchGeometries = new Set();
  function rememberGeometry(mesh) {
    mesh.traverse((part) => {
      if (part.geometry) matchGeometries.add(part.geometry);
    });
  }
  function makeModel(unit, key, useAsset) {
    const mesh = model(unit, key, useAsset, terrain.architecture);
    if (unit.structure) {
      const { towerCrystal, trim } = mesh.userData;
      mesh.traverse((part) => {
        if (part === mesh || part === towerCrystal || part === trim) return;
        part.updateMatrix();
        part.matrixAutoUpdate = false;
      });
    }
    rememberGeometry(mesh);
    return mesh;
  }
  const baseLights = map.structures.filter((point) => point.type === 'fountain' || point.kind === 'Ancient')
    .map((point) => ({ ...point, height: 78, power: 6400, unitId: point.id }));
  const accents = ['radiant', 'dire'].map((team) => {
    const color = team === 'dire' ? 0xff7559 : 0x8bf6ca;
    const anchors = [
      ...baseLights.filter(({ faction }) => faction === team),
      ...map.towers.filter(({ faction }) => faction === team).map((p) => ({
        ...p, height: TOWER_CRYSTAL_Y + 25, power: 5000, unitId: p.id,
      })),
      ...environment.anchors.filter((p) => p.team === team).map((p) => ({ ...p, power: 3300 })),
    ];
    return { color, anchors };
  });

  function updateAccentLights(state) {
    mapLights.begin();
    if (!mapDetail) return;
    const night = state.dayNight?.nightFactor ?? 0;
    const intensity = (mapDetail === 2 ? .18 : .11) * (1 + night * .55);
    function add({ x, y }, color, height, radius) {
      const base = terrainHeight(x, y);
      mapLights.add(x, base + height, y, radius, color, intensity, false);
      mapLights.add(x, base + 1.4, y, radius * 2.45, color, intensity * .23, true);
    }
    for (const { color, anchors } of accents) {
      let nearest, distance = 720;
      for (const anchor of anchors) {
        const delta = Math.hypot(anchor.x - camera.focus.x, anchor.y - camera.focus.y);
        if (delta >= distance) continue;
        if (anchor.unitId) {
          const unit = state.entities[anchor.unitId];
          if (!unit?.alive || !isEntityVisible(state, state.hero.team, unit)) continue;
        } else if (!isPointVisible(state, state.hero.team, anchor.x, anchor.y)) continue;
        distance = delta;
        nearest = anchor;
      }
      if (nearest) add(nearest, color, nearest.height - 18, Math.sqrt(nearest.power) * .64);
    }
    for (const rune of state.runes) {
      if (rune && isEntityVisible(state, state.hero.team, rune) &&
        Math.abs(rune.x - camera.focus.x) + Math.abs(rune.y - camera.focus.y) < 910) {
        add(rune, RUNES[rune.type].color, 24 + Math.sin(state.matchTime * 2.8) * 3, 32);
      }
    }
    mapLights.end();
  }

  const actors = new Map(), live = new Set(), leveling = new Set(), screenPoint = {},
    hitGeometry = new T.SphereGeometry(1, 10, 8),
    invisible = new T.MeshBasicMaterial({ visible: false });
  const actorModels = new Map();
  function applyActorGraphics(mesh, options) {
    const rig = mesh.userData.rig;
    if (rig?.glb) setGlbHeroShadows(rig, options);
    else setActorLow(mesh, options?.preset === 'low');
    rememberGeometry(mesh);
  }
  function getActorModel(unit, key) {
    const id = key === 'hero' ? unit.team + ':' + (unit.heroId ?? DEFAULT_HERO_ID) : unit.team + ':' + key;
    if (!actorModels.has(id)) {
      const mesh = model(unit, key, false);
      if (key === 'hero' && !mesh.userData.rig?.glb) warmHeroTints(mesh);
      applyActorGraphics(mesh, graphics);
      actorModels.set(id, mesh);
    }
    return actorModels.get(id);
  }
  const ranges = createRangeIndicators(battleOverlays);
  const cues = effects(battleOverlays),
    hud = overlay(document.querySelector('#world-overlay'));
  const warmedMatchups = new Map();
  let dpr = 1, width, height, drawableRatio, graphics, renderedHero, pudgeVfx, warmupGeneration = 0;
  let shadowTime = -Infinity, shadowX, shadowY;
  let overlayTime = -Infinity, overlayX, overlayY, overlayDistance;
  function removeActor({ mesh }) {
    if (!mesh.userData.rig) disposeModel(mesh);
    scene.remove(mesh);
  }
  function resize(w, h, deviceRatio, mode = graphics?.renderScale) {
    dpr = deviceRatio;
    const ratio = renderPixelRatio(mode, dpr);
    if (w === undefined || (w === width && h === height && ratio === drawableRatio)) return;
    width = w;
    height = h;
    drawableRatio = ratio;
    gl.setDrawingBufferSize(w, h, ratio);
    hud.resize(w, h, ratio);
    overlayTime = -Infinity;
  }

  function setShadows(enabled) {
    gl.shadowMap.enabled = sun.castShadow = enabled;
    if (enabled) gl.shadowMap.needsUpdate = true;
  }
  function releaseShadow() {
    sun.shadow.map?.dispose();
    sun.shadow.mapPass?.dispose();
    sun.shadow.map = sun.shadow.mapPass = null;
  }
  function applyMapGraphics(options) {
    const next = options.environmentDetail !== 'full' ? 0 : options.preset === 'medium' ? 1 : 2;
    if (mapDetail === next) return;
    mapDetail = next;
    for (const [unit, { mesh }] of actors) if (unit.structure) tintModel(mesh, null);
    terrain.setDetail(next);
    environment.setStoneMaps(terrain.architecture);
    environment.setDetail(next > 0, next === 2);
    gl.toneMapping = next === 2 ? T.ACESFilmicToneMapping : T.NoToneMapping;
    gl.toneMappingExposure = 1.04;
    lastNight = undefined;
  }
  async function precompile(state, beforeCompile) {
    const point = state.hero;
    const generation = warmupGeneration;
    const heroIds = new Set([state.radiantHeroId, state.direHeroId]);
    const [wardAsset] = await Promise.all([loadModel('ward', heights.ward), ...[...heroIds].map(preloadHeroModel)]);
    if (generation !== warmupGeneration) return;
    applyMapGraphics(graphics);
    environment.update(state);
    const neutralPreviews = Object.keys(neutralHeights).map(createNeutralModel);
    await beforeCompile();
    if (generation !== warmupGeneration) return;
    for (const actor of actors.values()) removeActor(actor);
    actors.clear();
    renderedHero = null;
    const preview = new T.Group();
    const reused = [];
    for (const team of ['radiant', 'dire']) {
      reused.push(getActorModel({ team, heroId: state[team + 'HeroId'] }, 'hero'), getActorModel({ team }, 'courier'));
      for (const key of ['creep_melee', 'creep_ranged']) preview.add(model({ team }, key, false));
      for (const structure of map.structures) {
        if (structure.faction === team) {
          preview.add(makeModel({ team, structure: structure.kind }, structure.type, false));
        }
      }
    }
    for (const type of Object.keys(RUNES)) preview.add(model({ type }, 'rune', false));
    const cloaks = [...heroIds].map((heroId) => model({ team: 'radiant', heroId }, 'hero', false));
    for (const cloak of cloaks) {
      applyActorGraphics(cloak, graphics);
      tintModel(cloak, 'ally', INVISIBILITY_STEPS);
      preview.add(cloak);
    }
    const ward = model({ team: 'radiant' }, 'ward', false);
    if (wardAsset) ward.add(wardAsset);
    preview.add(ward, model({ sentry: true }, 'ward', false));
    preview.add(...neutralPreviews);
    for (const mesh of preview.children) {
      mesh.position.set(point.x, terrainHeight(point.x, point.y) + 10, point.y - 42);
    }
    let offset = 0;
    for (const mesh of reused) {
      mesh.position.set(point.x + offset * 22, terrainHeight(point.x, point.y) + 10, point.y + 20);
      preview.add(mesh);
      offset++;
    }
    const sample = {
      ...state,
      trees: [...state.trees, { x: point.x + 42, y: point.y, alive: true, isPlanted: true, radius: PLANTED_RADIUS, id: 'preview' }],
    };
    const wingPreviews = [...reused, ...cloaks].map((mesh) => mesh.userData.rig).filter((rig) => rig?.glb && rig.wings);
    try {
      scene.add(preview);
      rememberGeometry(preview);
      for (const rig of wingPreviews) setGlbWingProgress(rig, 1);
      terrain.update(state.matchTime, fog.update(state), state.dayNight?.nightFactor ?? 0);
      environment.update(sample, { target: sample.trees.at(-1), plant: { x: point.x - 42, y: point.y } });
      cues.warmup(state);
      if (state.radiantHeroId === 'pudge' || state.direHeroId === 'pudge') {
        pudgeVfx ??= createPudgeVfx(scene);
        const { x, y, team } = point;
        const patch = { x: x + 84, y: y - 28, team };
        const preview = { ...point, heroId: 'pudge', modifiers: { rot: { radius: 142.5 }, fleshHeap: {} } };
        pudgeVfx.draw({
          ...state,
          hooks: [{ ...patch, angle: 0, originX: x, originY: y }],
          itemEffects: ['hook_hit', 'hook_rune', 'dismember_hit'].map((id) =>
            ({ ...patch, id, expiresAt: state.matchTime + VISUAL_DURATION[id] * .6, endX: x, endY: y })),
        }, [preview], null, 'high', true);
      }
      const hookHero = state.units.find((unit) => unit.heroId === 'pudge' && unit.alive);
      ranges(hookHero ? { ...sample, hero: hookHero } : sample, {}, { active: true, alt: true, hover: { ability: 'Q' } });
      if (graphics.shadows) centerShadows();
      updateAccentLights(state);
      creepBatches.begin(camera.view, Boolean(graphics.shadows));
      for (const mesh of preview.children) {
        if (mesh.userData.rig?.laneCreep || mesh.userData.instancedNeutral) creepBatches.add(mesh);
      }
      creepBatches.finish();
      gl.compile(scene, camera.view);
      const textures = new Set();
      scene.traverseVisible((part) => {
        if (!part.material) return;
        for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
          for (const texture of Object.values(material)) {
            if (texture?.isTexture && texture.image && !texture.isRenderTargetTexture) textures.add(texture);
          }
        }
      });
      for (const texture of textures) gl.initTexture(texture);
      gl.render(scene, camera.view);
    } finally {
      // Clear the sample before the browser can present it.
      gl.clear();
      creepBatches.begin(camera.view, false);
      creepBatches.finish();
      environment.update(state);
      cues.clear();
      for (const rig of wingPreviews) setGlbWingProgress(rig, 0);
      pudgeVfx?.clear();
      cues.setGraphics(graphics);
      ranges(state, {}, { active: false });
      scene.remove(preview);
      for (const mesh of reused) mesh.removeFromParent();
      for (const cloak of cloaks) {
        if (!cloak.userData.rig?.glb) continue;
        cloak.removeFromParent();
        disposeGlbHero(cloak.userData.rig);
      }
      disposeModel(preview);
    }
  }
  return {
    warmup(state, beforeCompile) {
      const key = [state.radiantHeroId, state.direHeroId, graphics?.preset].join(':');
      if (warmedMatchups.has(key)) return Promise.all([warmedMatchups.get(key), beforeCompile()]);
      const pending = precompile(state, beforeCompile).catch((error) => {
        if (warmedMatchups.get(key) === pending) warmedMatchups.delete(key);
        throw error;
      });
      warmedMatchups.set(key, pending);
      return pending;
    },
    get memory() { return gl.info.memory; },
    get drawCalls() { return gl.info.render.calls; },
    releaseMatch() {
      creepBatches.release();
      warmupGeneration++;
      warmedMatchups.clear();
      for (const actor of actors.values()) removeActor(actor);
      actors.clear();
      live.clear();
      leveling.clear();
      renderedHero = null;
      for (const [id, mesh] of actorModels) {
        if (!mesh.userData.rig) continue;
        mesh.removeFromParent();
        if (mesh.userData.rig.glb) disposeGlbHero(mesh.userData.rig);
        else disposeModel(mesh);
        actorModels.delete(id);
      }
      cues.release(matchGeometries);
      pudgeVfx?.dispose();
      pudgeVfx = undefined;
      hud.clear();
      if (mapDetail !== undefined) {
        mapDetail = undefined;
        terrain.release();
        environment.release();
        mapLights.release();
        const materials = new Set();
        battleOverlays.traverse((mesh) => {
          if (mesh.isInstancedMesh) mesh.dispose();
          if (mesh.geometry) matchGeometries.add(mesh.geometry);
          for (const mat of [mesh.material, mesh.userData.opaque, mesh.userData.translucent, mesh.userData.column]) {
            if (mat?.isMaterial) materials.add(mat);
          }
        });
        for (const geometry of matchGeometries) geometry.dispose();
        matchGeometries.clear();
        for (const mat of materials) mat.dispose();
        releaseShadow();
        if (sun.castShadow) gl.shadowMap.needsUpdate = true;
      }
      gl.renderLists.dispose();
    },
    setGraphics(next) {
      if (graphics === next || (graphics && graphics.preset === next.preset
        && graphics.shadows === next.shadows && graphics.renderScale === next.renderScale
        && graphics.particleDensity === next.particleDensity && graphics.environmentDetail === next.environmentDetail)) return;
      if (graphics?.preset !== next.preset || graphics?.shadows !== next.shadows) {
        for (const mesh of actorModels.values()) applyActorGraphics(mesh, next);
        for (const actor of actors.values()) applyActorGraphics(actor.mesh, next);
      }
      if (graphics?.shadows !== next.shadows) {
        releaseShadow();
        sun.shadow.mapSize.setScalar(next.shadows || 1024);
        sun.shadow.needsUpdate = true;
        setShadows(next.shadows > 0);
      }
      if (graphics?.renderScale !== next.renderScale) resize(width, height, dpr, next.renderScale);
      graphics = next;
      if (mapDetail !== undefined) applyMapGraphics(next);
      fog.setRate?.(next.preset === 'low' ? 18 : next.preset === 'medium' ? 24 : 30, next.preset === 'low' ? 128 : 192);
      blobs.visible = !next.shadows;
      cues.setGraphics(next);
      if (next.shadows) gl.shadowMap.needsUpdate = true;
    },
    resize,
    draw(state, camera, mouse, hover, options, pulse, ward, blink, tp, rangeState) {
      const night = state.dayNight?.nightFactor ?? 0;
      updateLighting(night);
      const { x, y } = camera.focus;
      if (sun.castShadow && (gl.shadowMap.needsUpdate || renderedHero !== state.hero
        || state.matchTime - shadowTime >= 1 / (graphics?.preset === 'medium' ? 16 : 24)
        || Math.abs(x - shadowX) + Math.abs(y - shadowY) >= 24)) {
        centerShadows();
        gl.shadowMap.needsUpdate = true;
        shadowTime = state.matchTime;
        shadowX = x;
        shadowY = y;
      }
      if (renderedHero !== state.hero) {
        for (const actor of actors.values()) removeActor(actor);
        actors.clear();
        cues.clear();
        renderedHero = state.hero;
        overlayTime = -Infinity;
      }
      terrain.update(state.matchTime, fog.update(state), night);
      environment.update(state, {
        target: rangeState.active && rangeState.treeTarget,
        plant: rangeState.active && rangeState.treeAim?.mode === 'treePlacement' && mouse,
      });
      updateAccentLights(state);
      live.clear();
      leveling.clear();
      for (const cue of state.itemEffects) {
        if (cue.id === 'level_up' && cue.expiresAt - state.matchTime > VISUAL_DURATION.level_up - .36) {
          leveling.add(cue.unitId);
        }
      }
      const team = state.hero.team;
      for (const unit of state.units) if (unit.alive !== false && isEntityVisible(state, team, unit)) live.add(unit);
      for (const ward of state.wards) if (ward.alive !== false && isEntityVisible(state, team, ward)) live.add(ward);
      for (const rune of state.runes) if (rune && isEntityVisible(state, team, rune)) live.add(rune);
      const target = state.entities[hover];
      const hovered = isHoverTarget(state.hero, target) && live.has(target) ? target : null;
      creepBatches.begin(camera.view, sun.castShadow);
      for (const [u, a] of actors)
        if (!live.has(u)) {
          if (a.mesh.userData.tint || a.mesh.userData.translucent) tintModel(a.mesh, null);
          if (u.alive === false &&
              isEntityVisible(state, team, u)) {
            a.deathTime ??= performance.now();
            const fade = (performance.now() - a.deathTime) / (u.structure === 'Ancient' ? 780 : 450);
            if (fade < 1) {
              const rig = a.mesh.userData.rig;
              if (rig?.glb) fadeGlbHero(rig, rig.pudgeSkin ? 1 - T.MathUtils.smoothstep(fade, .38, 1) : 1 - fade);
              else a.mesh.scale.setScalar((u.type === 'hero' ? HERO_MODEL_SCALE
                : rig?.laneCreep ? LANE_CREEP_MODEL_SCALE : 1) * (1 - fade));
              const fall = rig?.pudgeSkin ? T.MathUtils.smoothstep(fade, 0, .74) : fade;
              a.mesh.rotation.z = fall * 1.4;
              a.mesh.position.y = terrainHeight(u.x, u.y) + (rig?.pudgeSkin ? fall * 15 - fade * 5 : -fade * 12);
              if (rig?.laneCreep || a.mesh.userData.instancedNeutral) creepBatches.add(a.mesh);
              continue;
            }
          }
          removeActor(a);
          actors.delete(u);
        }
      camera.colliders.length = 0;
      blobs.count = 0;
      for (const u of live) {
        let a = actors.get(u);
        if (!a) {
          const key = u.type === 'neutral' ? u.variant : u.type === 'creep' ? 'creep_' + u.kind
            : heights[u.type] ? u.type : 'rune';
          const mesh = u.type === 'neutral' ? createNeutralModel(key)
            : key === 'hero' || key === 'courier' ? getActorModel(u, key) : makeModel(u, key, !u.sentry);
          applyActorGraphics(mesh, graphics);
          const rig = mesh.userData.rig;
          if (rig?.glb) fadeGlbHero(rig, 1);
          mesh.scale.setScalar(rig?.laneCreep ? LANE_CREEP_MODEL_SCALE : 1);
          mesh.rotation.set(0, 0, 0);
          a = {
            mesh,
            hit: new T.Mesh(hitGeometry, invisible),
            height: rig?.glb ? rig.height * HERO_MODEL_SCALE
              : rig?.pudge ? 92 * HERO_MODEL_SCALE : heights[key] ?? neutralHeights[key],
            key,
            phase: u.type === 'neutral' ? Number(u.id.slice(8)) * 2.399 : 0,
          };
          a.hit.userData.unit = u;
          a.hit.matrixAutoUpdate = false;
          actors.set(u, a);
          // Picking manages its own matrices. The render and shadow passes only need the model.
          if (!rig?.laneCreep && !mesh.userData.instancedNeutral) scene.add(a.mesh);
        }
        const rig = a.mesh.userData.rig, t = state.matchTime,
          offset = u.type === 'hero' ? 2 + 2 * Math.sin(t * 3)
            : a.key === 'rune' ? 3 + Math.sin(t * 2.8) * 3 : 0;
        const cyclone = u.modifiers?.cyclone;
        const lift = cyclone ? Math.min(1, (cyclone.duration - cyclone.remaining) / 0.18, cyclone.remaining / 0.22)
          * (52 + 5 * Math.sin(t * 7)) : 0;
        const ground = terrainHeight(u.x, u.y);
        a.top = offset + lift + a.height;
        a.mesh.position.set(u.x, rig?.glb ? ground : ground + offset + lift, u.y);
        a.mesh.rotation.y = a.key === 'rune' ? t : -(u.angle || 0);
        if (a.deathTime !== undefined) {
          if (rig?.glb) fadeGlbHero(rig, 1);
          delete a.deathTime;
          a.mesh.scale.setScalar(rig?.laneCreep ? LANE_CREEP_MODEL_SCALE : 1);
          a.mesh.rotation.x = a.mesh.rotation.z = 0;
          a.lift = 0;
          a.x = u.x;
          a.z = u.y;
        }
        const hit = t - (u.hitAt ?? -Infinity) < .09;
        const tint = u === hovered ? (u.team === state.hero.team ? 'ally' : 'enemy')
          : hit ? 'hit' : leveling.has(u.id) ? 'level' : null;
        const invis = u.team === team && u.modifiers?.invis;
        const opacityStep = invis ? Math.round(INVISIBILITY_STEPS * Math.max(0, Math.min(1,
          (RUNES.invis.duration + RUNES.invis.fade - invis.remaining) / RUNES.invis.fade))) : 0;
        if (tint !== (a.mesh.userData.tint ?? null) || opacityStep !== (a.mesh.userData.translucent || 0)) {
          tintModel(a.mesh, tint, opacityStep);
        }
        if ((!u.structure && a.key !== 'ward' && a.key !== 'rune') || cyclone) animateActor(a, u, t, lift, state);
        if (rig?.laneCreep || a.mesh.userData.instancedNeutral) creepBatches.add(a.mesh);
        if (rig?.glb) a.top = a.height + rig.flight.position.y * a.mesh.scale.y;
        if (u.type === 'courier') a.top = a.mesh.position.y - ground + a.height;
        if (u.structure) animateTower(a.mesh, t, night);
        const hitRadius = (u.radius || 12) * (rig?.laneCreep ? LANE_CREEP_MODEL_SCALE : 1);
        const hitPosition = a.mesh.position;
        const hitY = hitPosition.y + a.height / 2 + (rig?.glb ? lift : 0);
        if (a.hit.position.x !== hitPosition.x || a.hit.position.y !== hitY
          || a.hit.position.z !== hitPosition.z || a.hit.scale.x !== hitRadius || a.hit.scale.y !== a.height / 2) {
          a.hit.position.set(hitPosition.x, hitY, hitPosition.z);
          a.hit.scale.set(hitRadius, a.height / 2, hitRadius);
          a.hit.updateMatrix();
          a.hit.updateMatrixWorld();
        }
        if (u.alive) camera.colliders.push(a.hit);
        if (blobs.visible && blobs.count < blobs.instanceMatrix.count
          && (u.type === 'hero' || u.type === 'creep' || u.type === 'courier' || u.type === 'neutral')) {
          blobPose.position.set(u.x, ground + 1.1, u.y);
          blobPose.scale.setScalar((u.radius || 15) * 1.25);
          blobPose.updateMatrix();
          blobs.setMatrixAt(blobs.count++, blobPose.matrix);
        }
      }
      creepBatches.finish();
      if (blobs.count) blobs.instanceMatrix.needsUpdate = true;
      const pointer = rangeState.pointer;
      const hoveredSentry = pointer && state.wards.find((unit) => {
        if (!unit.sentry || !live.has(unit)) return false;
        const { x, y } = camera.worldToScreen(unit.x, unit.y, 22, screenPoint);
        return Math.hypot(x - pointer.x, y - pointer.y) <= 18;
      });
      cues(state, mouse, hovered?.id, pulse, ward, blink, tp, rangeState.inspectedUnit, rangeState.itemAim, hoveredSentry, live, camera, actors);
      pudgeVfx?.draw(state, live, actors, graphics?.preset);
      ranges(state, options, rangeState);
      gl.render(scene, camera.view);
      const time = performance.now();
      const overlayRate = graphics?.preset === 'low' ? 36 : 72;
      if (time - overlayTime >= 1000 / overlayRate
        || Math.abs(overlayX - x) + Math.abs(overlayY - y) > 10 || overlayDistance !== camera.distance) {
        hud.draw(state, camera, actors, rangeState.mobileHud);
        overlayTime = time;
        overlayX = x;
        overlayY = y;
        overlayDistance = camera.distance;
      }
    },
  };
}
