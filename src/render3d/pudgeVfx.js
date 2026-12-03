import * as T from 'three';
import { isPudge } from '../engine/heroes/pudge.js';
import { isPointVisible } from '../engine/vision.js';
import { VISUAL_DURATION } from '../engine/visualEvents.js';
import { terrainDecalHeight, terrainHeight } from './coords.js';
import { createHookGeometry, pudgeHookMaterial } from './pudgeModel.js';

const linkCap = 60;
const flashCap = 64;
const TAU = Math.PI * 2;
const choices = { high: [60, 15, 20, 9], medium: [48, 12, 14, 7], low: [36, 8, 8, 5] };
const rotColors = [new T.Color(0x7a8a2b), new T.Color(0x9aa834), new T.Color(0x4b5719)];
const heapColors = [new T.Color(0xd6ecd3), new T.Color(0x9cc8a6)];
const wakeColor = new T.Color(0x643339);
const rand = (i) => (Math.sin(i * 73.49 + 3.28) * 43758.5453) % 1 + .5;
const fract = (x) => x - Math.floor(x);

function texture(paint) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  paint(ctx);
  return new T.CanvasTexture(canvas);
}

function cloudMap() {
  return texture((ctx) => {
    for (let i = 0; i < 29; i++) {
      const a = i * 2.39996, r = fract(rand(i)) * 30;
      const x = 48 + Math.cos(a) * r, y = 48 + Math.sin(a) * r;
      const cloud = ctx.createRadialGradient(x, y, 0, x, y, Math.min(42 - r * .26, 47 - r));
      cloud.addColorStop(0, '#fff4');
      cloud.addColorStop(.46, '#fff2');
      cloud.addColorStop(1, '#fff0');
      ctx.fillStyle = cloud;
      ctx.fillRect(0, 0, 96, 96);
    }
  });
}

function stainMap() {
  return texture((ctx) => {
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.39996, r = fract(rand(i + 45)) * 39;
      const x = 48 + Math.cos(angle) * r, y = 48 + Math.sin(angle) * r;
      const size = r < 17 ? 13 : 1.5 + fract(rand(i + 72)) * 5;
      const stain = ctx.createRadialGradient(x, y, 0, x, y, size);
      stain.addColorStop(0, '#fffd');
      stain.addColorStop(.57, '#fffb');
      stain.addColorStop(1, '#fff0');
      ctx.fillStyle = stain;
      ctx.fillRect(x - size, y - size, size * 2, size * 2);
    }
  });
}

export function createPudgeVfx(scene) {
  const group = new T.Group();
  scene.add(group);
  const pose = new T.Object3D();
  const start = new T.Vector3(), end = new T.Vector3(), delta = new T.Vector3();
  const xAxis = new T.Vector3(1, 0, 0);
  const facing = new T.Quaternion();
  const steel = new T.MeshStandardMaterial({ color: 0x53545b, metalness: .46, roughness: .38, emissive: 0x171418 });
  const linkShape = new T.TorusGeometry(1, .21, 5, 12);
  const hookShape = createHookGeometry();
  const hookMaterial = pudgeHookMaterial.clone();
  hookMaterial.metalness = .52;
  hookMaterial.roughness = .36;
  hookMaterial.color.setHex(0xe4dddb);
  const flyMaterial = new T.MeshBasicMaterial({ color: 0x212712 });
  const moteShape = new T.IcosahedronGeometry(1, 0);
  const glow = (color, opacity) => new T.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
  });
  function pool(geometry, material, count) {
    const mesh = new T.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  }
  function mesh(geometry, material) {
    const part = new T.Mesh(geometry, material);
    part.visible = false;
    group.add(part);
    return part;
  }
  const hooks = Array.from({ length: 2 }, () => ({
    chain: pool(linkShape, steel, linkCap),
    head: mesh(hookShape, hookMaterial),
    wake: pool(new T.SphereGeometry(1, 7, 4), glow(0xbeda9c, .22), 6),
  }));
  const cloudStyle = new T.InstancedBufferAttribute(new Float32Array(64 * 4), 4).setUsage(T.DynamicDrawUsage);
  const billboards = new T.PlaneGeometry(1, 1);
  billboards.setAttribute('puffStyle', cloudStyle);
  const fog = pool(billboards, new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { fogMap: { value: cloudMap() } },
    vertexShader: `
      varying vec2 cloudUv;
      varying vec4 tint;
      attribute vec4 puffStyle;
      void main() {
        cloudUv = uv;
        tint = puffStyle;
        vec4 p = modelViewMatrix * instanceMatrix[3];
        p.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      uniform sampler2D fogMap;
      varying vec2 cloudUv;
      varying vec4 tint;
      void main() {
        float density = texture2D(fogMap, cloudUv).a;
        gl_FragColor = vec4(tint.rgb, density * tint.a);
        #include <colorspace_fragment>
      }
    `,
  }), cloudStyle.count);
  fog.renderOrder = 2;
  const flies = pool(moteShape, flyMaterial, 40);
  const red = pool(moteShape, new T.MeshBasicMaterial({ color: 0x931c23, transparent: true, opacity: .85, depthWrite: false }), flashCap);
  const blue = pool(moteShape, glow(0x67aefe, .78), flashCap);
  const gold = pool(moteShape, glow(0xffcd6b, .8), flashCap);
  const heal = pool(moteShape, glow(0xa6dc60, .8), flashCap);
  const cuts = pool(new T.RingGeometry(.83, 1, 20, 1, -.9, 2.02).rotateX(-Math.PI / 2),
    glow(0xc11932, .62), 12);
  const bloodMap = stainMap();
  const ground = new T.PlaneGeometry(2, 2, 8, 8).rotateX(-Math.PI / 2);
  const stains = Array.from({ length: 12 }, () => ({
    part: mesh(ground, new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { ink: { value: bloodMap }, opacity: { value: 0 } },
      vertexShader: `
        varying vec2 groundUv;
        ${terrainDecalHeight}
        void main() {
          groundUv = uv;
          vec4 p = modelMatrix * vec4(position, 1.);
          p.y = decalHeight(p.xz) + 2.5;
          gl_Position = projectionMatrix * viewMatrix * p;
        }
      `,
      fragmentShader: `
        uniform sampler2D ink;
        uniform float opacity;
        varying vec2 groundUv;
        void main() {
          gl_FragColor = vec4(.19, .004, .009, opacity * texture2D(ink, groundUv).a);
          #include <colorspace_fragment>
        }
      `,
    })), expires: -Infinity,
  }));
  const smooth = T.MathUtils.smoothstep;

  function put(batch, x, y, z, width, height, depth, angle = 0) {
    if (batch.count >= batch.instanceMatrix.count) return;
    pose.position.set(x, y, z);
    pose.rotation.set(0, angle, angle * .35);
    pose.scale.set(width, height, depth);
    pose.updateMatrix();
    batch.setMatrixAt(batch.count++, pose.matrix);
  }

  function cloud(x, y, z, width, height, color, opacity) {
    if (fog.count >= fog.instanceMatrix.count) return;
    cloudStyle.setXYZW(fog.count, color.r, color.g, color.b, opacity);
    put(fog, x, y, z, width, height, 1);
  }

  function drawChain(slot, maxLinks) {
    delta.copy(end).sub(start);
    const distance = delta.length();
    if (distance < .5 || slot.chain.count >= maxLinks) return;
    const length = Math.min(maxLinks - slot.chain.count, Math.max(1, Math.ceil(distance / 12.5)));
    const spacing = distance / length;
    facing.setFromUnitVectors(xAxis, delta.normalize());
    for (let i = 0; i < length; i++) {
      pose.position.copy(start).lerp(end, (i + .5) / length);
      pose.position.y -= Math.sin((i + .5) / length * Math.PI) * Math.min(7, distance * .016);
      pose.quaternion.copy(facing);
      pose.rotateX(i % 2 ? Math.PI / 2 : 0);
      pose.scale.set(Math.max(4, spacing * .68), 4.1, 4.5);
      pose.updateMatrix();
      slot.chain.setMatrixAt(slot.chain.count++, pose.matrix);
    }
    slot.chain.instanceMatrix.needsUpdate = true;
  }

  function drawHook(slot, hook, state, actors, maxLinks) {
    const hero = state.entities[hook.casterId];
    const hand = hook.handVisible !== false && hero?.alive
      && Math.hypot(hero.x - hook.originX, hero.y - hook.originY) < 32
      && actors?.get(hero)?.mesh.userData.rig?.hookHand;
    const target = state.entities[hook.targetId];
    const capturedRune = hook.runeId && state.runes.find((rune) => rune?.id === hook.runeId);
    const tipVisible = hook.tipVisible !== false;
    const attached = tipVisible && actors?.has(target) ? target : tipVisible && capturedRune
      && isPointVisible(state, state.hero.team, capturedRune.x, capturedRune.y) ? capturedRune : hook;
    const segments = hook.segments ?? [hook];
    for (const [index, segment] of segments.entries()) {
      if (hand && index === segments.length - 1) hand.getWorldPosition(start);
      else start.set(segment.originX, terrainHeight(segment.originX, segment.originY) + 32, segment.originY);
      const tip = index === 0 && tipVisible ? attached : segment;
      end.set(tip.x, terrainHeight(tip.x, tip.y) + 24, tip.y);
      drawChain(slot, maxLinks);
    }
    if (!tipVisible) return;
    end.set(attached.x, terrainHeight(attached.x, attached.y) + 24, attached.y);
    const distance = Math.hypot(hook.x - hook.originX, hook.y - hook.originY);
    slot.head.visible = true;
    slot.head.position.copy(end);
    slot.head.rotation.set(Math.sin(state.matchTime * 16) * .25, -hook.angle + (hook.returning ? Math.PI : 0), .12);
    slot.head.scale.set(1.37, 1.18, 1.32);
    if (hook.targetId || hook.runeId) return;
    const direction = hook.returning ? -1 : 1;
    const a = hook.angle;
    for (let i = 1; i <= 4; i++) {
      const tail = Math.min(distance, i * 9) * direction;
      const x = end.x - Math.cos(a) * tail, z = end.z - Math.sin(a) * tail;
      const yy = end.y + Math.sin(i + state.matchTime * 14) * i * .8;
      put(slot.wake, x, yy, z, 17 - i * 2, .8, 2.6 - i * .35, -a);
      cloud(x, yy, z, 17 + i * 3, 10 + i * 2, wakeColor, .23);
      put(red, x + Math.sin(a) * (i - 2) * 3, yy - i * 2, z - Math.cos(a) * (i - 2) * 3, 2, 1.7, 1.5, -a);
    }
    slot.wake.instanceMatrix.needsUpdate = true;
  }

  function drawAura(unit, time, puffs, spores, wisps) {
    const y = terrainHeight(unit.x, unit.y);
    const { rot, fleshHeap } = unit.modifiers;
    if (fleshHeap) for (let i = 0; i < wisps; i++) {
      const phase = fract(time * .66 + i / wisps);
      const angle = i * 2.39996 + time * 1.45 + phase * .8;
      const radius = 23 + 13 * phase;
      cloud(unit.x + Math.cos(angle) * radius, y + 9 + phase * 64, unit.y + Math.sin(angle) * radius,
        38 + phase * 16, 31 + phase * 37, heapColors[i % 2], .61 * Math.sin(Math.PI * phase));
    }
    if (!rot) return;
    const radius = rot.radius;
    for (let i = 0; i < puffs; i++) {
      const phase = fract(time * .53 + i * .213);
      const angle = i * 2.399 + time * .72 + phase * .42;
      const r = radius * (.035 + .64 * fract(i * .618));
      const x = unit.x + Math.cos(angle) * r, z = unit.y + Math.sin(angle) * r;
      const size = Math.min((radius - r) * 2, radius * (.50 + phase * .35));
      cloud(x, terrainHeight(x, z) + 12 + phase * 50, z, size, size * .65, rotColors[i % 3],
        .56 * Math.sin(Math.PI * phase));
    }
    for (let i = 0; i < spores; i++) {
      const angle = TAU * i / spores - time * .6;
      const phase = ((time * .7 + i * .343) % 1 + 1) % 1;
      const x = unit.x + Math.cos(angle) * radius * (.22 + phase * .67);
      const z = unit.y + Math.sin(angle) * radius * (.22 + phase * .67);
      put(flies, x, terrainHeight(x, z) + 6 + phase * 62, z, 1.4, 1.1, 1.65, angle);
    }
  }

  function reset() {
    for (const { chain, head, wake } of hooks) {
      chain.count = wake.count = 0;
      head.visible = false;
    }
    fog.count = flies.count = red.count = blue.count = gold.count = heal.count = cuts.count = 0;
  }

  function clear() {
    reset();
    for (const stain of stains) { stain.expires = -Infinity; stain.part.visible = false; }
  }

  function draw(state, live, actors, preset, sample = false) {
    reset();
    const time = state.matchTime;
    const [maxLinks, puffs, spores, wisps] = choices[preset] ?? choices.medium;
    let active = 0;
    for (const hook of state.hooks ?? []) {
      if (active >= hooks.length) break;
      if (!state.serverVisibility && !sample && hook.team !== state.hero.team
        && !isPointVisible(state, state.hero.team, hook.x, hook.y)) continue;
      drawHook(hooks[active++], hook, state, actors, maxLinks);
    }
    for (const unit of live) if (isPudge(unit) && (unit.modifiers.rot || unit.modifiers.fleshHeap))
      drawAura(unit, time, puffs, spores, wisps);
    for (const cue of state.itemEffects) {
      if (!['hook_hit', 'hook_rune', 'dismember_hit'].includes(cue.id)
        || (!sample && !isPointVisible(state, state.hero.team, cue.x, cue.y))) continue;
      const life = Math.max(0, 1 - (cue.expiresAt - time) / VISUAL_DURATION[cue.id]);
      const dismember = cue.id === 'dismember_hit';
      if (dismember && cue.casterId && state.entities[cue.casterId]?.casting?.kind !== 'dismember') continue;
      const floor = terrainHeight(cue.x, cue.y) + (dismember ? 40 : 31);
      if (cue.id === 'hook_hit' && !stains.some((stain) => stain.event === cue.expiresAt && stain.x === cue.x && stain.y === cue.y)) {
        const stain = stains.find((entry) => entry.expires <= time);
        if (stain) {
          const born = cue.expiresAt - VISUAL_DURATION[cue.id];
          Object.assign(stain, { x: cue.x, y: cue.y, born, expires: born + 1.05, event: cue.expiresAt });
          stain.part.position.set(cue.x, 0, cue.y);
          stain.part.rotation.y = born * 2.4;
          stain.part.scale.setScalar(dismember ? 28 : 23);
        }
      }
      if (dismember && life < .61) {
        const direction = Math.atan2(cue.endY - cue.y, cue.endX - cue.x);
        for (let i = 0; i < 2; i++) {
          put(cuts, cue.x, floor + 5 + i * 13, cue.y, 22 + life * 33, 1, 18 + life * 26,
            -direction + i * 1.55 + life * 2.7);
        }
      }
      const drops = preset === 'low' ? 7 : dismember ? 16 : 12;
      for (let i = 0; i < drops; i++) {
        const angle = i * 2.399 + life * 1.7;
        const r = (dismember ? 11 : 6) + life * (22 + i * 3.8);
        const color = cue.id === 'hook_rune' ? (i % 2 ? gold : blue) : red;
        const lift = floor + Math.sin(Math.PI * life) * (15 + (i % 5) * 9) - 25 * life * life;
        put(color, cue.x + Math.cos(angle) * r, lift, cue.y + Math.sin(angle) * r,
          4.3 - 3.3 * life, 8.5 - 7 * life, 3 - 2 * life, angle);
        if (dismember) {
          const phase = Math.min(1, life + i * .04);
          if (i < 5) put(heal, T.MathUtils.lerp(cue.x, cue.endX, phase), floor + Math.sin(phase * Math.PI) * 17,
            T.MathUtils.lerp(cue.y, cue.endY, phase), 1.9, 1.9, 1.9, angle);
        }
      }
    }
    for (const stain of stains) {
      const active = time < stain.expires && (sample || isPointVisible(state, state.hero.team, stain.x, stain.y));
      stain.part.visible = active;
      if (active) stain.part.material.uniforms.opacity.value = .78 * (1 - smooth(time - stain.born, .29, 1.05));
    }
    for (const batch of [red, blue, gold, heal, cuts, fog, flies]) if (batch.count) batch.instanceMatrix.needsUpdate = true;
    if (fog.count) cloudStyle.needsUpdate = true;
  }
  function dispose() {
    group.removeFromParent();
    const geometries = new Set(), materials = new Set();
    for (const mesh of group.children) {
      mesh.dispose?.();
      geometries.add(mesh.geometry);
      materials.add(mesh.material);
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    fog.material.uniforms.fogMap.value?.dispose();
    bloodMap?.dispose();
    group.clear();
  }
  return { draw, clear, dispose };
}
