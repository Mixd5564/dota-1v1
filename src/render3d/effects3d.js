import { hoverColors, TOWER_CRYSTAL_Y } from './models3d.js';
import { particles } from './particles3d.js';
import { RUNES } from '../engine/runes.js';
import { AGHANIM, ITEM_EFFECT_DURATION, MOVE_MARKER_DURATION, NECROMASTERY } from '../engine/config.js';
import * as T from 'three';
import { map } from '../engine/map.js';
import { WORLD } from '../engine/config.js';
import { elevationToWorldY, STAIR_STEPS, terrainHeight } from './coords.js';
import { isPointVisible, isEntityVisible } from '../engine/vision.js';
import { WARD_VISION } from '../engine/config.js';
import { getBlinkDestination, isWardPointWalkable } from '../engine/map.js';
import { getTpTargets } from '../engine/tp.js';
import { ITEMS } from '../engine/items.js';
import { SENTRY_ITEM, SENTRY_TRUE_SIGHT } from '../engine/wards.js';
import { hasBackdoor, isStructure, isStructureInvulnerable } from '../engine/structures.js';
import { getArmorReduction } from '../engine/modifiers.js';
import { VISUAL_DURATION } from '../engine/visualEvents.js';
import { TP_DURATION } from '../engine/tp.js';
import { isCourierFlying } from '../engine/courier.js';
import { createRequiemVfx, fearSymbol } from './requiemVfx.js';
const ring = new T.TorusGeometry(1, 0.026, 5, 64).rotateX(Math.PI / 2);
const shieldGeometry = new T.IcosahedronGeometry(1, 1);
const orb = new T.IcosahedronGeometry(1),
  beam = new T.CylinderGeometry(1, 1, 1, 8);
const lightColumn = new T.CylinderGeometry(.72, 1, 1, 24, 8, true);
const columnPositions = lightColumn.attributes.position;
const columnColors = new Float32Array(columnPositions.count * 4);
for (let i = 0; i < columnPositions.count; i++) {
  const y = columnPositions.getY(i) + .5;
  columnColors.set([1, 1, 1, Math.pow(1 - y, 1.65) * Math.min(1, y * 18)], i * 4);
}
lightColumn.setAttribute('color', new T.BufferAttribute(columnColors, 4));
const arrowShape = new T.Shape().moveTo(-1, .7).lineTo(0, -.2).lineTo(1, .7)
  .lineTo(1, 0).lineTo(0, -1).lineTo(-1, 0).closePath();
const chevron = new T.ShapeGeometry(arrowShape).rotateX(Math.PI / 2);
const shard = new T.OctahedronGeometry(1);
const axe = new T.BoxGeometry(1, 2, .4);
const factionColor = { radiant: 0x7dffe3, dire: 0xff6941 };
const goldLight = 0xffce65;
const baseRampDepth = Math.abs(map.baseRamps[0].highAlong - map.baseRamps[0].riverAlong);
const combatTextColors = { gold: 0xffcf50, deny: 0x87919d, level: 0xffdd65, damage: 0xff9570 };
export const VFX_DETAIL = Object.freeze({
  high: Object.freeze({ layers: 3, ornaments: 12, soulFraction: 1 }),
  medium: Object.freeze({ layers: 2, ornaments: 8, soulFraction: .65 }),
  low: Object.freeze({ layers: 1, ornaments: 4, soulFraction: .32 }),
});

export function structureDamageStage(unit) {
  if (!unit.alive) return 3;
  if (unit.hp * 4 < unit.maxHp) return 2;
  return unit.hp * 2 < unit.maxHp ? 1 : 0;
}

function projectileColor(kind, team) {
  if (kind === 'hero') return 0xe94c39;
  if (kind === 'neutral_frost') return 0xa2e7ff;
  if (kind === 'neutral_axe') return 0xb9c4a4;
  if (kind === 'neutral_bolt') return 0xb6a3fa;
  if (kind === 'lane_ranged') return team === 'dire' ? 0xff503e : 0x70ed70;
  return factionColor[team] ?? 0xffa66d;
}

export function effects(scene) {
  const groundPatch = new T.PlaneGeometry(2, 2, 32, 32).rotateX(-Math.PI / 2);
  const scorchMaterial = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { age: { value: 0 }, heat: { value: 0 } },
    vertexShader: `
      varying vec2 point;
      void main() {
        point = position.xz;
        vec4 world = modelMatrix * vec4(position, 1.);
        vec2 delta = world.xz - vec2(${WORLD.width / 2}., ${WORLD.height / 2}.);
        float bank = abs(delta.x - delta.y) * .70710678 - ${map.riverHalfWidth}.;
        bool stairs = abs(delta.x + delta.y) * .70710678 <= ${map.radiantStairs.halfWidth}.;
        float tread = ceil(bank * ${STAIR_STEPS}. / ${map.rampDepth}. - .00001) / ${STAIR_STEPS}.;
        float base = abs(delta.x - delta.y) * .70710678 - ${map.baseApproach}.;
        bool baseStairs = abs(delta.x + delta.y) * .70710678 <= ${map.baseRamps[0].halfWidth}.;
        float upper = baseStairs ? clamp(ceil(base * ${STAIR_STEPS}. / ${baseRampDepth}. - .00001) / ${STAIR_STEPS}., 0., 1.) : step(0., base);
        world.y = 2. + ${elevationToWorldY(1)}. * (upper + (stairs ? clamp(tread, 0., 1.) : step(0., bank)));
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec2 point;
      uniform float age;
      uniform float heat;
      void main() {
        float r = length(point);
        if (r > 1.) discard;
        float rim = smoothstep(.94, .975, r);
        float spiral = pow(.5 + .5*cos(atan(point.y,point.x)*3. + r*10. - age*9.), 8.);
        gl_FragColor = vec4(mix(vec3(.065,.022,.035),vec3(.76 + heat*.22,.08 + heat*.13,.12),max(rim, spiral*.6)), (1.-age)*.88);
      }`,
  });
  const scorchPool = Array.from({ length: 32 }, () => {
    const scar = new T.Mesh(groundPatch, scorchMaterial.clone());
    scar.visible = false;
    scene.add(scar);
    return scar;
  });
  const overflow = new T.Mesh(ring, new T.MeshBasicMaterial());
  function prepare(mesh) {
    mesh.userData.opaque = mesh.material;
    mesh.userData.translucent = new T.MeshBasicMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
    });
    mesh.userData.column = new T.MeshBasicMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, vertexColors: true, blending: T.AdditiveBlending, forceSinglePass: true,
    });
    mesh.visible = false;
    return mesh;
  }
  prepare(overflow);
  const pool = Array.from({ length: 512 }, () => {
    const mesh = prepare(new T.Mesh(ring, new T.MeshBasicMaterial()));
    scene.add(mesh);
    return mesh;
  });
  const sparks = particles(scene);
  const requiem = createRequiemVfx(scene);
  const soulOrbit = new T.InstancedMesh(orb, new T.MeshBasicMaterial({ color: 0xff9447 }), 64);
  const soulPose = new T.Object3D();
  soulOrbit.count = 0;
  soulOrbit.frustumCulled = false;
  soulOrbit.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const flash = new T.PointLight(0xff352f, 0, 220);
  scene.add(soulOrbit);
  const disc = new T.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  const arc = new T.TorusGeometry(1, .07, 4, 20, Math.PI * 0.8).rotateX(Math.PI / 2);
  const beamDirection = new T.Vector3(), up = new T.Vector3(0, 1, 0), textPoint = {};
  function fade(m, opacity) {
    const material = m.geometry === lightColumn ? m.userData.column : m.userData.translucent;
    material.color.copy(m.material.color);
    material.opacity = opacity;
    m.material = material;
    return m;
  }
  let collapseStart, detail = VFX_DETAIL.high, lastCount = 0, lastScars = 0;
  const scratch = {};
  function draw(state, mouse, hover, pulse, ward, blink, tp, inspected, itemAim, hoveredSentry, liveUnits, camera) {
    let count = 0, scars = 0;
    soulOrbit.count = 0;
    requiem.begin(state.matchTime, detail.layers);
    sparks.begin();
    flash.intensity = 0;
    function mark(p, r, color, geometry = ring, h = 2) {
      const m = count < pool.length ? pool[count++] : overflow;
      m.visible = true;
      m.geometry = geometry;
      m.material = m.userData.opaque;
      m.material.color.set(color);
      m.material.wireframe = false;
      m.scale.setScalar(r);
      m.quaternion.identity();
      m.position.set(p.x, terrainHeight(p.x, p.y) + h, p.y);
      return m;
    }
    const visible = (p) => isPointVisible(state, state.hero.team, p.x, p.y);
    const nearby = (p) => !camera || Math.abs(p.x - camera.focus.x) < camera.distance * 1.3
      && Math.abs(p.y - camera.focus.y) < camera.distance * 1.1;
    function column(p, width, height, color, strength) {
      fade(mark(p, width, color, lightColumn, height / 2 + 2), strength).scale.y = height;
    }
    function ornaments(p, radius, rotation, count, color, opacity, height = 4) {
      for (let i = 0; i < count; i++) {
        const angle = rotation + Math.PI * 2 * i / count;
        scratch.x = p.x + radius * Math.cos(angle);
        scratch.y = p.y + radius * Math.sin(angle);
        const glyph = fade(mark(scratch, 2.4, color, chevron, height), opacity);
        glyph.rotation.y = Math.PI / 2 - angle;
      }
    }
    function portal(p, color, secondary, progress, time) {
      const radius = 32 + 11 * progress;
      fade(mark(p, radius, secondary), .9);
      fade(mark(p, radius * .78, color, arc, 4), .92).rotation.y = -time * 4;
      ornaments(p, radius, time * 2.6, detail.ornaments, color, .86);
      column(p, 17 + 7 * progress, 155, color, .92);
      for (let i = 0; i < detail.layers; i++) {
        const phase = (time * .94 + i / detail.layers) % 1;
        fade(mark(p, 23 - 9 * phase, color, arc, 8 + phase * 115), .75 * Math.sin(Math.PI * phase)).rotation.y = time * 7 + i;
      }
      sparks.spray(p, (time + 100) % 1, secondary, 21, 22, 105);
    }
    function trail(p, size, length, color, height) {
      const m = mark(p, size, color, orb, height);
      m.scale.x = length;
      m.rotation.y = -p.angle;
      m.position.x -= Math.cos(p.angle) * length * 0.6;
      m.position.z -= Math.sin(p.angle) * length * 0.6;
      return m;
    }
    for (const p of state.projectiles) if (nearby(p) && visible(p)) {
      if (p.kind === 'fountain') {
        trail(p, 9, 42, p.team === 'radiant' ? 0x72f4ff : 0xff753d, 38);
        mark(p, 8, 0xfff0b3, orb, 38);
        continue;
      }
      if (p.kind === 'blood_grenade') {
        const progress = 1 - p.remainingDistance / Math.max(1, p.flightDistance);
        const height = 17 + Math.sin(Math.PI * progress) * 67;
        mark(p, 9, 0xa52539, orb, height).rotation.z = progress * 12;
        trail(p, 4, 17, 0xff5969, height);
        continue;
      }
      if (p.kind === 'neutral_frost') {
        trail(p, 5, 24, 0x60baff, 32);
        mark(p, 5, 0xceefff, orb, 32);
        continue;
      }
      const tower = p.kind === 'tower';
      const color = projectileColor(p.kind, p.team);
      const height = tower ? 37 : 26;
      if (p.kind === 'neutral_axe') {
        const head = mark(p, 5, color, axe, height);
        head.rotation.y = -p.angle;
        head.rotation.z = state.matchTime * 27;
      } else mark(p, tower ? 7 : 4.7, color, shard, height).rotation.y = -p.angle;
      trail(p, tower ? 6 : 3.2, tower ? 30 : 20, color, height);
      if (detail.layers > 1) trail(p, 1.6, 27, 0xffe6bf, height + 1);
    }
    for (const p of state.razeBursts) if (nearby(p) && visible(p)) {
      const t = p.age / p.duration;
      if (scars < scorchPool.length) {
        const scar = scorchPool[scars++];
        scar.position.set(p.x, 0, p.y);
        scar.visible = true;
        scar.scale.setScalar(p.radius);
        scar.material.uniforms.age.value = t;
        let overlap = 0;
        for (const other of state.razeBursts) {
          if (other !== p && (p.x - other.x) ** 2 + (p.y - other.y) ** 2 < p.radius ** 2 && visible(other)) overlap++;
        }
        scar.material.uniforms.heat.value = Math.min(1, overlap * .45);
      }
      if (t < .55) {
        const h = 140 * Math.sin(Math.PI * t / .55);
        const column = mark(p, 22 * (1 - t), 0x80132d, orb, h / 2);
        column.scale.y = h / 2;
        const intensity = 25000 * Math.max(0, 1 - t * 5);
        if (flash.parent && intensity > flash.intensity) {
          flash.position.copy(column.position);
          flash.intensity = intensity;
        }
        for (let i = 0; i < detail.layers; i++) {
          const tongue = fade(mark(p, 10 + i * 5 + t * 10, i ? 0x281b2d : 0xff5726, shard, h * (.52 + i * .12)), 1 - t * 1.55);
          tongue.position.x += (i - 1) * 15;
          tongue.scale.y = h * (.46 - i * .075);
          tongue.rotation.z = .24 * (i - 1);
        }
      }
      sparks.spray(p, t, 0xe43148, 28, 72, 115);
    }
    for (const p of state.soulWaves) if (nearby(p) && visible(p)) {
      requiem.draw(p);
      if (detail.layers > 1 && p.returning && p.distance < 30) {
        sparks.spray(p, p.distance / 30, 0xf45cba, 4, 17, 26);
      }
    }
    requiem.flush();
    if (!state.itemEffects.some(({ id }) => id === 'ancient_collapse')) collapseStart = undefined;
    for (const p of state.itemEffects) {
      const owner = state.entities[p.unitId];
      if (p.id === 'level_up') {
        if (!owner?.alive || !nearby(owner)
          || !(liveUnits ? liveUnits.has(owner) : isEntityVisible(state, state.hero.team, owner))) continue;
        const t = 1 - (p.expiresAt - state.matchTime) / VISUAL_DURATION.level_up;
        const light = Math.max(0, Math.min(1, t * 14, (1 - t) * 2.8));
        column(owner, 12 + t * 6, 148, goldLight, light);
        fade(mark(owner, 16 + 54 * t, goldLight), .86 * (1 - t));
        ornaments(owner, 16 + 54 * t, t, detail.ornaments, 0xffe6a8, 1 - t);
        sparks.spray(owner, t, goldLight, 32, 54, 145);
        continue;
      }
      if (p.id !== 'ancient_collapse' && (!nearby(p) || !isEntityVisible(state, state.hero.team, p))) continue;
      if (p.id === 'ancient_collapse') {
        collapseStart ??= performance.now();
        const progress = (performance.now() - collapseStart) / 1400;
        if (progress < 1) {
          const color = p.team === 'radiant' ? 0x9debd9 : 0xff6941;
          fade(mark(p, 36 + 205 * progress, color), 1 - progress);
          fade(mark(p, 42 * (1 - progress), color, orb, 60), .6 * (1 - progress));
          sparks.spray(p, progress, color, 48, 177, 154);
          sparks.spray(p, progress, 0x66544e, 22, 111, 77);
        }
        continue;
      }
      const t = Math.max(0, Math.min(1, 1 - (p.expiresAt - state.matchTime) / (VISUAL_DURATION[p.id] ?? ITEM_EFFECT_DURATION)));
      const remaining = 1 - t;
      if (p.id === 'soul_gain') {
        if (!owner?.alive || !(liveUnits ? liveUnits.has(owner) : isEntityVisible(state, state.hero.team, owner))) continue;
        for (let i = 0; i <= detail.layers; i++) {
          const progress = Math.max(0, t - i * .08);
          scratch.x = p.x + (owner.x - p.x) * progress;
          scratch.y = p.y + (owner.y - p.y) * progress;
          const rise = 14 + 25 * progress + 30 * Math.sin(progress * Math.PI);
          const mote = fade(mark(scratch, 6 - i, i ? 0xb21d38 : 0xff6d49, shard, rise), .88 - i * .17);
          mote.rotation.y = -Math.atan2(owner.y - p.y, owner.x - p.x);
          mote.scale.x *= 1.65;
        }
        if (t > .77) fade(mark(owner, 10 + t * 3, 0xff884f, orb, 37), remaining * 3);
        continue;
      }
      if (p.id === 'tp_arrive' || p.id === 'courier_delivery' || p.id === 'projectile_impact') {
        const teleport = p.id === 'tp_arrive', delivery = p.id === 'courier_delivery';
        const color = delivery ? goldLight : projectileColor(p.kind, p.team);
        const radius = teleport ? 64 : delivery ? 35 : 18;
        fade(mark(p, radius * (.26 + .74 * t), color), remaining);
        sparks.spray(p, t, color, teleport ? 28 : delivery ? 17 : 10, radius, teleport ? 93 : 41);
        if (teleport) column(p, 18 * remaining + 3, 88, color, remaining * .72);
        continue;
      }
      if (p.id === 'structure_destroyed') {
        const color = factionColor[p.team] ?? goldLight;
        fade(mark(p, p.radius * (.85 + 2.1 * t), color), remaining);
        fade(mark(p, 36 * remaining + 2, color, orb, 36), remaining * .64);
        for (let i = 0; i < detail.ornaments; i++) {
          const angle = i * 2.39996, spread = p.radius * (.25 + 2 * t);
          scratch.x = p.x + Math.cos(angle) * spread;
          scratch.y = p.y + Math.sin(angle) * spread;
          const debris = mark(scratch, (5 + i % 4) * remaining, p.team === 'dire' ? 0x574050 : 0xc3b994,
            shard, 75 * remaining + 72 * Math.sin(Math.PI * t));
          debris.rotation.set(t * 7 + i, angle, t * 5);
        }
        sparks.spray(p, t, color, 42, p.radius * 2.3, 134);
        continue;
      }
      if (p.id === 'neutral_lightning') {
        const end = { x: p.endX, y: p.endY };
        if (!visible(end)) continue;
        const dx = end.x - p.x, dy = end.y - p.y;
        const length = Math.hypot(dx, dy) || 1;
        let last = p, height = terrainHeight(p.x, p.y) + 35;
        const segments = 3 + detail.layers;
        for (let segment = 1; segment <= segments; segment++) {
          const progress = segment / segments;
          const swing = segment === segments ? 0 : (segment % 2 ? 1 : -1) * Math.min(length * .096, 27);
          const point = { x: p.x + dx * progress - dy * swing / length, y: p.y + dy * progress + dx * swing / length };
          const nextHeight = terrainHeight(point.x, point.y) + 21 + 21 * Math.sin(progress * Math.PI);
          const midpoint = { x: (last.x + point.x) / 2, y: (last.y + point.y) / 2 };
          const bolt = fade(mark(midpoint, 3.2, segment % 2 ? 0xb5eaff : 0xa584ff, beam), Math.max(0, 1.15 - t));
          bolt.position.y = (height + nextHeight) / 2;
          beamDirection.set(point.x - last.x, nextHeight - height, point.y - last.y);
          bolt.scale.y = beamDirection.length();
          bolt.quaternion.setFromUnitVectors(up, beamDirection.normalize());
          last = point;
          height = nextHeight;
        }
        fade(mark(end, 11 * remaining + 2, 0xb8a5ff, shard, 21), remaining);
        sparks.spray(end, t, 0xb8a5ff, 12, 32, 46);
        continue;
      }
      if (p.id === 'replenish_mana') {
        fade(mark(p, 28 + t * 105, 0x58c9ff, ring, 4), 1 - t);
        fade(mark(p, 20 + t * 65, 0xb9f1ff, arc, 7 + t * 32), 1 - t);
        sparks.spray(p, t, 0x8ddaff, 23, 80, 68);
        continue;
      }
      if (p.id === 'neutral_heal' || p.id === 'neutral_frost') {
        const heal = p.id === 'neutral_heal', age = Math.max(0, t);
        const color = heal ? 0x7aff96 : 0xa3ddff;
        fade(mark(p, 15 + age * 32, color, ring, 4), 1 - age);
        sparks.spray(p, age, color, 12, 28, heal ? 57 : 28);
        if (heal && p.endX !== undefined) {
          scratch.x = p.endX;
          scratch.y = p.endY;
          if (visible(scratch)) for (let i = 0; i < detail.layers + 2; i++) {
            const progress = (age + i * .17) % 1;
            scratch.x = p.endX + (p.x - p.endX) * progress;
            scratch.y = p.endY + (p.y - p.endY) * progress;
            fade(mark(scratch, 3.8, color, shard, 17 + 27 * Math.sin(progress * Math.PI)), remaining);
          }
        }
        continue;
      }
      if (p.id === 'feast') {
        const owner = state.entities[p.unitId];
        const point = owner?.alive && isEntityVisible(state, state.hero.team, owner) ? owner : p;
        const pull = Math.min(1, t / .71);
        const travel = (1 - pull) ** 2;
        if (pull < 1) for (let soul = 0; soul < 5; soul++) {
          const angle = soul * Math.PI * .4 + pull * .72;
          const height = 33 + (soul % 3 - 1) * 21 * travel + 10 * Math.sin(pull * Math.PI);
          const orbMesh = mark(point, 6.8 - pull * 3.2, soul % 2 ? 0x7d1429 : 0x3f1224, orb, height);
          orbMesh.position.x += Math.cos(angle) * 78 * travel;
          orbMesh.position.z += Math.sin(angle) * 78 * travel;
          orbMesh.scale.x *= 1.8;
          orbMesh.rotation.y = -angle;
        }
        fade(mark(p, 18 + t * 88, 0xff5d2c), 1 - t);
        fade(mark(point, 16 * (1 - Math.abs(t - .67)), 0xff9b54, orb, 33), Math.sin(Math.PI * t) * .8);
        continue;
      }
      if (p.id === 'tree_cut') {
        sparks.treeCut(p, t);
        continue;
      }
      if (p.id === 'blood_grenade') {
        fade(mark(p, ITEMS.blood_grenade.radius * (0.18 + 0.82 * t), 0xff384b), 1 - t);
        sparks.spray(p, t, 0xc92243, 40, 165, 80);
        continue;
      }
      if (p.id === 'mango') {
        fade(mark(p, 14 + 31 * t, 0x57e3ba), 1 - t);
        sparks.spray(p, t, 0x57cde4, 20, 35, 54);
        continue;
      }
      if (p.id === 'death' || p.id === 'souls') {
        const hero = p.id === 'souls';
        sparks.spray(p, t, hero ? 0xe1394d : 0x796963, hero ? 36 : 12, hero ? 68 : 30, hero ? 98 : 34);
        continue;
      }
      if (p.id === 'requiem') {
        fade(mark(p, 23 + t * 130, 0x230b24, disc, 3), remaining * .72);
        fade(mark(p, 28 + t * 144, 0xfb3c47), remaining * .94);
        sparks.spray(p, t, 0xfb6036, 43, 145, 75);
        continue;
      }
      if (p.id === 'requiem_collapse') {
        fade(mark(p, 88 - 56 * t, 0x260b29, disc, 3), remaining * .86);
        fade(mark(p, 18 + t * 90, 0xe54375), remaining);
        column(p, 12 + 22 * remaining, 89, 0xe62855, remaining);
        sparks.spray(p, t, 0xff443d, 32, 90, 92);
        continue;
      }
      if (p.id === 'requiem_heal') {
        const point = owner?.alive && isEntityVisible(state, state.hero.team, owner) ? owner : p;
        fade(mark(point, 18 + t * 58, 0x71ffa2, ring, 13 + t * 24), remaining);
        sparks.spray(point, t, 0xa2ffbd, 22, 38, 70);
        continue;
      }
      const color = RUNES[p.id]?.color || (p.id === 'blink' ? 0x46f4ee : p.id === 'raindrop_block' ? 0x79bcff : 0x82f79b);
      const point = p.activation && owner?.alive && isEntityVisible(state, state.hero.team, owner) ? owner : p;
      fade(mark(point, 7 + (RUNES[p.id] ? 47 : 32) * (p.departure ? 1 - t : t), color), remaining);
      if (RUNES[p.id]) fade(mark(point, 9 + 12 * remaining, color, shard, 24), remaining * .65);
      sparks.spray(point, t, color, 14, 29, 46, p.departure);
    }
    for (const event of state.combatTexts) {
      const p = textPoint;
      p.x = event.x;
      p.y = event.originY ?? event.y;
      if (!nearby(p) || !visible(p) || event.age >= .45) continue;
      const t = event.age / .45;
      const color = combatTextColors[event.kind];
      if (!color) continue;
      sparks.spray(p, t, color, event.kind === 'damage' ? 5 : 16, 32, 55);
    }
    for (const p of state.moveMarkers) {
      const target = state.entities[p.targetId];
      const point = target?.alive && (liveUnits ? liveUnits.has(target) : isEntityVisible(state, state.hero.team, target)) ? target : p;
      const t = p.age / MOVE_MARKER_DURATION;
      const color = p.attack ? 0xff514a : p.directional ? 0x42ebed : 0x6bff91;
      const base = (p.radius || 20) + (p.targetId ? 5 : 0);
      const radius = base + 17 * (1 - t);
      fade(mark(point, base * (1.05 - t * .3), color, ring, 4), 1 - t);
      if (p.directional) {
        const angle = Math.atan2(point.y - state.hero.y, point.x - state.hero.x);
        const arrow = fade(mark(point, 12 + 6 * (1 - t), color, chevron, 5), 1 - t);
        arrow.rotation.y = -angle - Math.PI / 2;
      }
      for (let i = 0; i < 4; i++) {
        const angle = i * Math.PI / 2 + (p.attack ? Math.PI / 4 : 0);
        scratch.x = point.x + Math.cos(angle) * radius;
        scratch.y = point.y + Math.sin(angle) * radius;
        const arrow = fade(mark(scratch, 6 - 2 * t, color, chevron, 4), 1 - t);
        arrow.rotation.y = Math.PI / 2 - angle;
      }
    }
    for (const rune of state.runes) if (rune && nearby(rune) && isEntityVisible(state, state.hero.team, rune)) {
      const time = state.matchTime, color = RUNES[rune.type].color;
      const ripple = (time + 100) % 1;
      fade(mark(rune, 16 + ripple * 17, color, ring, 8), .7 * (1 - ripple));
      for (let i = 0; i < detail.ornaments / 2; i++) {
        const phase = time * 2 + i * 2.39996;
        scratch.x = rune.x + Math.cos(phase) * 14;
        scratch.y = rune.y + Math.sin(phase) * 14;
        mark(scratch, 1.7, color, shard, 17 + 7 * Math.sin(phase + i)).rotation.y = phase;
      }
    }
    if (inspected?.alive && isEntityVisible(state, state.hero.team, inspected)) {
      mark(inspected, inspected.radius + 6, inspected.team === state.hero.team ? 0x71edbc : 0xff827c);
    }
    for (const u of state.units) {
      if (!u.alive || !nearby(u) || !(liveUnits ? liveUnits.has(u) : isEntityVisible(state, state.hero.team, u))) continue;
      const { dd, haste, regen, arcane, shield, phase } = u.modifiers;
      const beat = .5 + .5 * Math.sin(state.matchTime * 8);
      if (dd) {
        fade(mark(u, u.radius + 9 + beat * 3, 0x6d9fff, ring, 6), .65);
        for (const side of [-1, 1]) {
          scratch.x = u.x + Math.cos(u.angle + side * .81) * 24;
          scratch.y = u.y + Math.sin(u.angle + side * .81) * 24;
          fade(mark(scratch, 5 + beat * 2, 0x73acff, shard, 35), .8);
        }
      }
      if (regen) {
        fade(mark(u, u.radius + 6, 0x78ed85, orb, 22), .18 + .12 * beat);
        sparks.spray(u, (state.matchTime + 100) % 1, 0x78ff9c, 12, 24, 55);
      }
      if (u.modifiers.invis && u.team === state.hero.team) {
        fade(mark(u, u.radius + 7, 0xa999c2, arc, 12 + beat * 7), .24).rotation.y = state.matchTime * .7;
      }
      if (arcane) fade(mark(u, u.radius + 8, 0xd08bff, arc, 12 + beat * 6), .66).rotation.y = state.matchTime * 2;
      if (haste || phase) {
        fade(trail(u, 5, 25 + beat * 15, haste ? 0xff4b4d : 0xe4c279, 7), .73);
        if (haste && detail.layers > 1) fade(trail(u, 2.4, 38 + beat * 19, 0xffaa78, 13), .65);
      }
      if (shield?.barrier > 0) {
        const strength = shield.barrier / shield.capacity;
        fade(mark(u, u.radius + 8, 0x99dcff, shieldGeometry, 22), .12 + strength * .25).scale.y = 34;
        fade(mark(u, u.radius + 9 + beat * 2, 0xffd98a, ring, 5), .55);
      }
      if (u.modifiers.neutralFrost) {
        fade(mark(u, u.radius + 3, 0x9ddaec, ring, 5), .7);
        sparks.spray(u, (state.matchTime + 100) % 1, 0xb9edff, 8, 24, 34);
      }
      if (u.variant === 'koboldForeman' && u.modifiers.neutralSpeedAura) {
        fade(mark(u, 24 + Math.sin(state.matchTime * 4) * 2, 0xffcf5a), .81);
      }
      if (u.variant === 'trollPriest' && u.modifiers.neutralManaAura) {
        fade(mark(u, 26 + beat * 4, 0x53e8d8), .65);
        sparks.spray(u, (state.matchTime + 100) % 1, 0x83ffdb, 10, 23, 45);
      }
      if (u.variant === 'harpyStormcrafter') {
        fade(mark(u, 22 + beat * 4, 0x9d8aff, arc, 26), .34).rotation.y = state.matchTime * 4;
      }
      if (getArmorReduction(state, u) > 0) {
        fade(mark(u, u.radius + 6 + beat * 3, 0x7d457d, disc, 3), .16);
        fade(mark(u, u.radius + 7, 0x9e557f, arc, 4), .35).rotation.y = state.matchTime * .8;
      }
      if (u.modifiers?.cyclone) {
        const layers = 3 * detail.layers;
        for (let layer = 0; layer < layers; layer++) {
          const height = layer * 8 / layers;
          const strand = mark(u, 13 + height * 3.8, layer % 2 ? 0xacebff : 0xe9fbff, arc, 6 + height * 10);
          strand.rotation.y = state.matchTime * 10 + height * .72;
          fade(strand, .65 - height * .035);
        }
      }
      if (u.type === 'hero' || u.id === hover)
        mark(
          u,
          u.radius + (u === state.hero ? pulse * 8 : 0),
          u.id === hover ? hoverColors[u.team === state.hero.team ? 'ally' : 'enemy'] : u.team !== state.hero.team ? 0xfb7373 : 0x88ef9d,
        );
      if (u.modifiers?.feast) {
        const beat = .5 + .5 * Math.sin(state.matchTime * 9.5);
        fade(mark(u, 30 + beat * 5, 0xff581e), .57 + beat * .27);
        fade(mark(u, 27 + beat * 3, 0xab1834, disc), .2 + beat * .12);
        const elapsed = u.modifiers.feast.duration - u.modifiers.feast.remaining;
        fade(mark(u, 21 + 5 * beat, 0xf8512e, arc, 36), .7).rotation.y = state.matchTime * 6;
        if (detail.layers > 1) fade(mark(u, 23, goldLight, arc, 24), .56).rotation.y = -state.matchTime * 4;
        sparks.spray(u, elapsed * 1.8 % 1, 0xfb6a33, 28, 33, 79);
      }
      if (u.type === 'hero' && !u.modifiers?.feast) {
        const budget = Math.ceil(u.souls * detail.soulFraction);
        for (let i = 0; i < budget && soulOrbit.count < soulOrbit.instanceMatrix.count; i++) {
          const angle = state.matchTime * 1.8 + (i * 2 * Math.PI) / budget;
          const x = u.x + Math.cos(angle) * 24, y = u.y + Math.sin(angle) * 24;
          soulPose.position.set(x, terrainHeight(x, y) + 24 + 5 * Math.sin(angle * 2), y);
          soulPose.scale.setScalar(1.7 + Math.min(1.8, u.souls / 15));
          soulPose.updateMatrix();
          soulOrbit.setMatrixAt(soulOrbit.count++, soulPose.matrix);
        }
      }
      if (u.casting?.slot === 'R' && u.casting.kind !== 'dismember') {
        const t = 1 - u.casting.remaining / u.casting.castPoint;
        fade(mark(u, 49 + 21 * t, 0x270c26, disc, 4), .36 + .46 * t);
        ornaments(u, 45 + 17 * t, -state.matchTime * 2.3, detail.ornaments, 0xc53a61, .44 + t * .46);
        fade(mark(u, 51 + 14 * t, 0xdb2948), .47 + t * .42);
        for (let i = 0; i <= detail.layers; i++) {
          const phase = ((state.matchTime + 100) * (1.2 + t) + i / (detail.layers + 1)) % 1;
          const angle = phase * Math.PI * 3 + i * 2;
          const radius = 65 * (1 - phase) + 3;
          scratch.x = u.x + Math.cos(angle) * radius;
          scratch.y = u.y + Math.sin(angle) * radius;
          const mote = fade(mark(scratch, 8 - phase * 4, i % 2 ? 0x281321 : 0xfb4b39, orb, 7 + phase * 34), .72);
          mote.scale.x *= 2.2;
          mote.rotation.y = -angle + Math.PI / 2;
        }
        sparks.spray(u, t, 0xe7314d, 38, 105, 70, true);
      }
      if (u.modifiers.fear) {
        const clock = state.matchTime;
        const height = 115 + beat * 5;
        fade(mark(u, u.radius + 14, 0x401342, disc, 3), .45);
        for (let i = 0; i <= detail.layers; i++) {
          fade(mark(u, u.radius + 17 - i * 4, i % 2 ? 0xe94e76 : 0x9b408d, arc, 6 + i * 13), .7 - i * .1)
            .rotation.y = clock * (i % 2 ? -6 : 5) + i * 1.8;
        }
        fade(mark(u, 11 + beat * 2, 0xfb7caf, fearSymbol, height), .88).rotation.x = -.35;
        sparks.spray(u, ((clock + 100) * 1.8) % 1, 0xc85b9d, 14, u.radius + 13, 61);
      }
      if (u.kind === 'melee' && u.cooldownRemaining > u.attackCooldown - .16) {
        const swing = Math.max(0, u.attackCooldown - u.cooldownRemaining) / .16;
        fade(mark(u, 23, u.team === 'dire' ? 0xef526c : 0xc9f098, arc, 13), 1 - swing)
          .rotation.y = -u.angle + 1.9 * swing;
      }
      if (u.type === 'courier') {
        const flightAge = state.matchTime - (u.flightStartedAt ?? -Infinity);
        if (isCourierFlying(u) && (flightAge < .95 || state.matchTime < (u.boostUntil ?? -Infinity))) {
          const burst = Math.min(1, flightAge);
          trail(u, 4, 45 - 21 * burst, factionColor[u.team], 21 + burst * 49);
          sparks.spray(u, Math.min(burst, (state.matchTime + 100) % 1), goldLight, 13, 31, 74);
        }
        if (isCourierFlying(u)) fade(mark(u, 20, 0x151321, disc, 1.6), .32);
      }
      if (u.fortified) {
        const tower = isStructure(u);
        const wave = Math.sin(state.matchTime * 7);
        const shield = fade(mark(u, u.radius + 7 + 1.5 * wave, 0xffcf60, shieldGeometry, tower ? 57 : 16),
          .18 + .06 * wave);
        shield.scale.y = tower ? 67 : 25;
        mark(u, u.radius + 8 + 1.5 * wave, 0xffd881);
        const age = state.matchTime - (u.fortifiedHitAt ?? -Infinity);
        if (age < .4) sparks.spray(u, age / .4, 0xffdc92, 15, u.radius * 1.2, tower ? 82 : 35);
      }
      if (isStructure(u)) {
        const age = state.matchTime - (u.backdoorHitAt ?? -Infinity);
        if (hasBackdoor(state, u)) {
          const guarding = fade(mark(u, u.radius + 7, 0x8dd8e8, shieldGeometry, 39), .065 + beat * .035);
          guarding.scale.y = 56;
          guarding.rotation.y = state.matchTime * .7;
        }
        if (u.id === hover && isStructureInvulnerable(state, u)) {
          fade(mark(u, u.radius + 9, 0xf6da8a, shieldGeometry, 40), .23).scale.y *= 1.7;
        }
        if (age < .55) {
          fade(mark(u, u.radius + 10, 0x8affc7, shieldGeometry, 39), .46 * (1 - age / .55)).scale.y *= 1.55;
          fade(mark(u, u.radius + 11 + age * 26, 0xb0ffd1), 1 - age / .55);
        }
        const stage = structureDamageStage(u), time = state.matchTime + 100;
        if (stage) {
          const crack = mark(u, 1.4, u.team === 'dire' ? 0xf36b37 : 0x49392f, shard, u.type === 'tower' ? 45 : 23);
          crack.position.x += u.radius * .58;
          crack.position.z += u.radius * .26;
          crack.scale.set(1.4, stage === 2 ? 19 : 12, 1.4);
          crack.rotation.z = .3;
        }
        for (let i = 0; i < Math.min(stage, detail.layers); i++) {
          const phase = (time * .62 + i * .45 + u.x * .003) % 1;
          const smoke = fade(mark(u, 9 + phase * (stage === 2 ? 25 : 15), 0x36323a, orb, 46 + phase * 54), .35 * Math.sin(phase * Math.PI));
          smoke.position.x += (i - .5) * 15 + phase * 19;
          smoke.scale.y *= 1.4;
        }
        if (stage === 2) sparks.spray(u, time % 1, 0xff773f, 15, u.radius, 77);
        if (u.type === 'fountain') {
          fade(mark(u, 26 + beat * 8, factionColor[u.team], ring, 40), .46);
          sparks.spray(u, time * .76 % 1, factionColor[u.team], 20, 38, 58);
        }
      }
      if (u.modifiers?.invulnerable) mark(u, u.radius + 4, 0xffe59c, orb, 25).material.wireframe = true;
      if (u.tpChannel) {
        const progress = 1 - u.tpChannel.remaining / TP_DURATION;
        const color = factionColor[u.team], secondary = u.team === 'dire' ? 0xff9d60 : goldLight;
        portal(u, color, secondary, progress, state.matchTime);
      }
      if (u.type === 'tower' && detail.layers > 1) {
        const target =
          state.entities[u.attackTargetId] || state.units.find((v) => v.id === u.attackTargetId);
        if (target && visible(u) && visible(target)) {
          const charge = 1 - (u.windupRemaining ?? u.attackPoint) / u.attackPoint;
          fade(mark(u, 16 + 8 * charge, 0xffb178, orb, TOWER_CRYSTAL_Y), .32 + .5 * charge);
          const m = mark(u, 1.4, 0xffab75, beam, TOWER_CRYSTAL_Y);
          const dir = beamDirection.set(target.x, terrainHeight(target.x, target.y) + 20, target.y).sub(m.position);
          m.position.addScaledVector(dir, 0.5);
          m.scale.y = dir.length();
          m.quaternion.setFromUnitVectors(up, dir.normalize());
        }
      }
    }
    for (const u of state.units) {
      const destination = u.tpChannel?.destination;
      if (!destination || !nearby(destination) || !isEntityVisible(state, state.hero.team, u)
        || (u.team !== state.hero.team && !visible(destination))) continue;
      portal(destination, factionColor[u.team], u.team === 'dire' ? 0xff9d60 : goldLight,
        1 - u.tpChannel.remaining / TP_DURATION, state.matchTime);
    }
    for (let i = scars; i < lastScars; i++) scorchPool[i].visible = false;
    lastScars = scars;
    if (soulOrbit.count) soulOrbit.instanceMatrix.needsUpdate = true;
    sparks.flush();
    if (mouse && ward) {
      const sentry = itemAim?.item?.id === SENTRY_ITEM;
      mark(mouse, sentry ? SENTRY_TRUE_SIGHT : WARD_VISION, isWardPointWalkable(mouse.x, mouse.y)
        ? (sentry ? 0x73c7ff : 0x87eebe) : 0xeb777a);
    }
    if (hoveredSentry) mark(hoveredSentry, SENTRY_TRUE_SIGHT, 0x73c7ff);
    if (mouse && itemAim?.mode === 'grenadePlacement') mark(mouse, ITEMS.blood_grenade.radius, 0xff576a);
    if (blink) {
      const destination = mouse && getBlinkDestination(state.hero, mouse.x, mouse.y);
      if (destination) mark(destination, 9, 0x92caff);
    }
    if (tp) for (const p of getTpTargets(state, state.hero)) mark(p, p.radius || 50, 0x85bdff);
    for (let i = count; i < lastCount; i++) pool[i].visible = false;
    lastCount = count;
  }
  draw.setGraphics = (graphics) => {
    detail = VFX_DETAIL[graphics?.preset] ?? VFX_DETAIL.medium;
    sparks.setDensity(graphics?.particleDensity ?? 100);
    draw.setFlash(detail === VFX_DETAIL.high);
  };
  draw.setFlash = (enabled) => {
    if (enabled) scene.add(flash);
    else flash.removeFromParent();
  };
  draw.warmup = (state) => {
    const { x, y, team } = state.hero;
    const point = { x, y, team };
    const souls = NECROMASTERY.limit + AGHANIM.scepter.souls;
    const sample = {
      ...state,
      units: [
        { ...state.hero, souls, tpChannel: { destination: { x: x + 120, y }, remaining: 1.5 } },
        { ...state.hero, x: x + 24, modifiers: {
          cyclone: { remaining: 1 }, feast: { duration: 8, remaining: 7 }, neutralFrost: {},
          dd: {}, regen: {}, arcane: {}, shield: { barrier: 100, capacity: 200 }, invulnerable: {},
          fear: { remaining: 1, duration: 2.15 },
        }, casting: { slot: 'R', remaining: .5, castPoint: 1 } },
      ],
      razeBursts: [0, -30, 30].map((offset) => ({ x: x + offset, y, radius: 80, age: .09, duration: .9 })),
      soulWaves: Array.from({ length: souls * 2 }, (_, index) => ({
        ...point, angle: index * Math.PI * 2 / souls, distance: 25, returning: index >= souls,
      })),
      projectiles: ['hero', 'fountain', 'tower', 'lane_ranged', 'blood_grenade', 'neutral_frost', 'neutral_axe'].map((kind) => ({
        ...point, kind, angle: 0, flightDistance: 100, remainingDistance: 50,
      })),
      itemEffects: ['requiem', 'requiem_heal', 'requiem_collapse', 'feast', 'blood_grenade', 'neutral_lightning',
        'neutral_frost', 'neutral_heal', 'heal', 'level_up', 'tp_arrive', 'soul_gain', 'structure_destroyed',
        'projectile_impact', 'courier_delivery', ...Object.keys(RUNES)].map((id) => ({
        ...point, id, unitId: state.hero.id, endX: x + 50, endY: y, radius: 32, kind: 'tower',
        expiresAt: state.matchTime + (VISUAL_DURATION[id] ?? ITEM_EFFECT_DURATION) * .65,
      })),
      moveMarkers: [{ ...point, age: .1 }, { ...point, age: .1, directional: true }],
      runes: Object.keys(RUNES).map((type) => ({ ...point, type })),
    };
    draw(sample, null, null, 0);
  };
  draw.clear = () => {
    collapseStart = undefined;
    soulOrbit.count = 0;
    requiem.begin(0, detail.layers);
    for (const mesh of pool) mesh.visible = false;
    for (const scar of scorchPool) scar.visible = false;
    lastCount = lastScars = 0;
    flash.intensity = 0;
    sparks.begin();
    sparks.flush();
  };
  return draw;
}
