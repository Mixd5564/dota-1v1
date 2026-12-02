import { hoverColors, TOWER_CRYSTAL_Y } from './models3d.js';
import { particles } from './particles3d.js';
import { RUNES } from '../engine/runes.js';
import { AGHANIM, ITEM_EFFECT_DURATION, NECROMASTERY } from '../engine/config.js';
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
import { isStructure, isStructureInvulnerable } from '../engine/structures.js';
const ring = new T.TorusGeometry(1, 0.026, 5, 64).rotateX(Math.PI / 2);
const shieldGeometry = new T.IcosahedronGeometry(1, 1);
const orb = new T.IcosahedronGeometry(1),
  beam = new T.CylinderGeometry(1, 1, 1, 8);
const baseRampDepth = Math.abs(map.baseRamps[0].highAlong - map.baseRamps[0].riverAlong);
const combatTextColors = { gold: 0xffcf50, deny: 0x87919d, level: 0xffdd65, damage: 0xff9570 };
export function effects(scene) {
  const scorchPool = [];
  const groundPatch = new T.PlaneGeometry(2, 2, 32, 32).rotateX(-Math.PI / 2);
  const scorchMaterial = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { age: { value: 0 } },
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
      void main() {
        float r = length(point);
        if (r > 1.) discard;
        float rim = smoothstep(.94, .975, r);
        float spiral = pow(.5 + .5*cos(atan(point.y,point.x)*3. + r*10. - age*9.), 8.);
        gl_FragColor = vec4(mix(vec3(.065,.022,.035),vec3(.93,.08,.15),max(rim, spiral*.6)), (1.-age)*.88);
      }`,
  });
  const pool = [], sparks = particles(scene);
  const soulOrbit = new T.InstancedMesh(orb, new T.MeshBasicMaterial({ color: 0xff9447 }), 64);
  const soulPose = new T.Object3D();
  soulOrbit.count = 0;
  soulOrbit.frustumCulled = false;
  soulOrbit.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const flash = new T.PointLight(0xff352f, 0, 220);
  scene.add(flash, soulOrbit);
  const disc = new T.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  const arc = new T.TorusGeometry(1, .07, 4, 20, Math.PI * 0.8).rotateX(Math.PI / 2);
  const beamDirection = new T.Vector3(), up = new T.Vector3(0, 1, 0), textPoint = {};
  function fade(m, opacity) {
    const material = m.userData.translucent;
    material.color.copy(m.material.color);
    material.opacity = opacity;
    m.material = material;
    return m;
  }
  let collapseStart;
  function draw(state, mouse, hover, pulse, ward, blink, tp, inspected, itemAim, hoveredSentry, liveUnits) {
    let count = 0, scars = 0;
    soulOrbit.count = 0;
    sparks.begin();
    flash.intensity = 0;
    function mark(p, r, color, geometry = ring, h = 2) {
      let m = pool[count++];
      if (!m) {
        m = new T.Mesh(ring, new T.MeshBasicMaterial());
        m.userData.opaque = m.material;
        m.userData.translucent = new T.MeshBasicMaterial({ transparent: true, depthWrite: false });
        scene.add(m);
        pool.push(m);
      }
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
    function trail(p, size, length, color, height) {
      const m = mark(p, size, color, orb, height);
      m.scale.x = length;
      m.rotation.y = -p.angle;
      m.position.x -= Math.cos(p.angle) * length * 0.6;
      m.position.z -= Math.sin(p.angle) * length * 0.6;
    }
    for (const p of state.projectiles) if (visible(p)) {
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
      const tower = state.entities[p.attackerId]?.type === 'tower';
      trail(p, tower ? 7 : 4, tower ? 23 : 13, p.team === 'dire' ? 0xff5947 : 0xffd070, 23);
      mark(p, tower ? 6 : 3, 0xffefd0, orb, 23);
    }
    for (const p of state.razeBursts) if (visible(p)) {
      const t = p.age / p.duration;
      let scar = scorchPool[scars++];
      if (!scar) {
        scar = new T.Mesh(groundPatch, scorchMaterial.clone());
        scorchPool.push(scar);
        scene.add(scar);
      }
      scar.position.set(p.x, terrainHeight(p.x, p.y), p.y);
      scar.visible = true;
      scar.scale.setScalar(p.radius);
      scar.material.uniforms.age.value = t;
      if (t < .55) {
        const h = 140 * Math.sin(Math.PI * t / .55);
        const column = mark(p, 22 * (1 - t), 0x80132d, orb, h / 2);
        column.scale.y = h / 2;
        const intensity = 25000 * Math.max(0, 1 - t * 5);
        if (intensity > flash.intensity) {
          flash.position.copy(column.position);
          flash.intensity = intensity;
        }
      }
      sparks.spray(p, t, 0xe43148, 28, 72, 115);
    }
    for (const p of state.soulWaves) if (visible(p)) {
      trail(p, 9, p.returning ? 36 : Math.min(45, 1 + p.distance / 2), p.returning ? 0xf45368 : 0xc82546, 16);
      mark(p, 8, p.returning ? 0x9be3a1 : 0x55112b, orb, 17);
    }
    if (!state.itemEffects.some(({ id }) => id === 'ancient_collapse')) collapseStart = undefined;
    for (const p of state.itemEffects) if (p.id === 'ancient_collapse' || isEntityVisible(state, state.hero.team, p)) {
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
      const t = 1 - (p.expiresAt - state.matchTime) / ITEM_EFFECT_DURATION;
      if (p.id === 'neutral_lightning') {
        const end = { x: p.endX, y: p.endY };
        if (!visible(end)) continue;
        const dx = end.x - p.x, dy = end.y - p.y;
        const length = Math.hypot(dx, dy) || 1;
        let last = p, height = terrainHeight(p.x, p.y) + 35;
        for (let segment = 1; segment <= 6; segment++) {
          const progress = segment / 6;
          const swing = segment === 6 ? 0 : (segment % 2 ? 1 : -1) * Math.min(length * .096, 27);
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
        fade(mark(p, 15 + t * 100, 0xff4864), 1 - t);
        continue;
      }
      if (p.id === 'requiem_heal') {
        fade(mark(p, 18 + t * 58, 0x71ffa2, ring, 13 + t * 24), 1 - t);
        fade(mark(p, 11 + t * 42, 0xff3654, ring, 5), 1 - t);
        sparks.spray(p, t, 0xa2ffbd, 18, 38, 70);
        continue;
      }
      const color = RUNES[p.id]?.color || (p.id === 'blink' ? 0x46f4ee : p.id === 'raindrop_block' ? 0x79bcff : 0x82f79b);
      fade(mark(p, 7 + 32 * (p.departure ? 1 - t : t), color), 1 - t);
      sparks.spray(p, t, color, 14, 29, 46, p.departure);
    }
    for (const event of state.combatTexts) {
      const p = textPoint;
      p.x = event.x;
      p.y = event.originY ?? event.y;
      if (!visible(p) || event.age >= .45) continue;
      const t = event.age / .45;
      const color = combatTextColors[event.kind];
      if (!color) continue;
      sparks.spray(p, t, color, event.kind === 'damage' ? 5 : 16, 32, 55);
      if (event.kind === 'level') {
        fade(mark(p, 11, color, beam, 66), .6 * (1 - t)).scale.y = 132;
        fade(mark(p, 20 + 20 * t, color), 1 - t);
      }
    }
    for (const p of state.moveMarkers)
      mark(p, Math.max(5, (p.radius || 32) - p.age * 24), p.attack ? 0xff6670 : p.directional ? 0xf5ce75 : 0x7affaa);
    if (inspected?.alive && isEntityVisible(state, state.hero.team, inspected)) {
      mark(inspected, inspected.radius + 6, inspected.team === state.hero.team ? 0x71edbc : 0xff827c);
    }
    for (const u of state.units) {
      if (!u.alive || !(liveUnits ? liveUnits.has(u) : isEntityVisible(state, state.hero.team, u))) continue;
      const { dd, haste, regen, arcane, shield, phase } = u.modifiers;
      const beat = .5 + .5 * Math.sin(state.matchTime * 8);
      if (dd) fade(mark(u, u.radius + 9 + beat * 3, 0x6d9fff, ring, 6), .65);
      if (regen) fade(mark(u, u.radius + 6, 0x78ed85, orb, 22), .18 + .12 * beat);
      if (arcane) fade(mark(u, u.radius + 8, 0xd08bff, arc, 12 + beat * 6), .66).rotation.y = state.matchTime * 2;
      if (haste || phase) trail(u, 5, 25 + beat * 15, haste ? 0xff6360 : 0xe4c279, 7);
      if (shield) {
        const strength = shield.barrier / shield.capacity;
        fade(mark(u, u.radius + 8, 0x99dcff, shieldGeometry, 22), .12 + strength * .25).scale.y = 34;
        fade(mark(u, u.radius + 9 + beat * 2, 0xffd98a, ring, 5), .55);
      }
      if (u.modifiers.neutralFrost) fade(mark(u, u.radius + 3, 0x9ddaec, ring, 5), .7);
      if (u.variant === 'koboldForeman' && u.modifiers.neutralSpeedAura) {
        fade(mark(u, 24 + Math.sin(state.matchTime * 4) * 2, 0xffcf5a), .81);
      }
      if (u.modifiers?.cyclone) {
        for (let layer = 0; layer < 9; layer++) {
          const strand = mark(u, 13 + layer * 3.8, layer % 2 ? 0xacebff : 0xe9fbff, arc, 6 + layer * 10);
          strand.rotation.y = state.matchTime * 10 + layer * 0.72;
          fade(strand, 0.65 - layer * 0.035);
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
        sparks.spray(u, elapsed * .77 % 1, 0xd8273f, 20, 33, 79);
      }
      if (u.type === 'hero' && !u.modifiers?.feast)
        for (let i = 0; i < u.souls && soulOrbit.count < soulOrbit.instanceMatrix.count; i++) {
          const angle = state.matchTime * 1.8 + (i * 2 * Math.PI) / u.souls;
          const x = u.x + Math.cos(angle) * 24, y = u.y + Math.sin(angle) * 24;
          soulPose.position.set(x, terrainHeight(x, y) + 24 + 5 * Math.sin(angle * 2), y);
          soulPose.scale.setScalar(1.7 + Math.min(1.8, u.souls / 15));
          soulPose.updateMatrix();
          soulOrbit.setMatrixAt(soulOrbit.count++, soulPose.matrix);
        }
      if (u.casting?.slot === 'R') {
        const t = 1 - u.casting.remaining / u.casting.castPoint;
        fade(mark(u, 28 + 12 * t, 0xc81135, disc), .2 + .6 * t);
        sparks.spray(u, t, 0xe7314d, 38, 105, 70, true);
      }
      if (u.kind === 'melee' && u.cooldownRemaining > u.attackCooldown - .16) {
        mark(u, 22, 0xffcca3, arc, 14).rotation.y = -u.angle + 12 * (u.attackCooldown - u.cooldownRemaining);
      }
      if (u.fortified) {
        const tower = isStructure(u);
        const wave = Math.sin(state.matchTime * 7);
        const shield = fade(mark(u, u.radius + 7 + 1.5 * wave, 0xffcf60, shieldGeometry, tower ? 57 : 16),
          .18 + .06 * wave);
        shield.scale.y = tower ? 67 : 25;
        mark(u, u.radius + 8 + 1.5 * wave, 0xffd881);
      }
      if (isStructure(u) && (u.id === hover || state.matchTime - (u.backdoorHitAt ?? -Infinity) < .55)) {
        if (isStructureInvulnerable(state, u)) fade(mark(u, u.radius + 9, 0xf6da8a, shieldGeometry, 40), .23).scale.y *= 1.7;
        if (state.matchTime - (u.backdoorHitAt ?? -Infinity) < .55) {
          fade(mark(u, u.radius + 10, 0x6ab8ff, shieldGeometry, 39), .31).scale.y *= 1.55;
          mark(u, u.radius + 11, 0x9de8ff);
        }
      }
      if (u.modifiers?.invulnerable) mark(u, u.radius + 4, 0xffe59c, orb, 25).material.wireframe = true;
      if (u.tpChannel)
        for (const p of [u, u.tpChannel.destination])
          if (visible(p) || u.team === state.hero.team) {
            const color = u.team !== state.hero.team ? 0xff677d : 0x76e8ab;
            mark(p, 29, color);
            mark(p, 23, color, arc, 4).rotation.y = state.matchTime * 5;
            for (let i = 0; i < 6; i++) {
              const angle = state.matchTime * 2 + i * Math.PI / 3;
              const rune = mark(p, 2.4, color, orb, 5);
              rune.position.x += 27 * Math.cos(angle);
              rune.position.z += 27 * Math.sin(angle);
              rune.scale.y = 4;
            }
            fade(mark(p, 7, color, beam, 70), .42).scale.y = 140;
          }
      if (u.type === 'tower') {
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
    for (let i = scars; i < scorchPool.length; i++) scorchPool[i].visible = false;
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
    for (let i = count; i < pool.length; i++) pool[i].visible = false;
  }
  draw.setDensity = sparks.setDensity;
  draw.warmup = (state) => {
    const { x, y, team } = state.hero;
    const point = { x, y, team };
    const souls = NECROMASTERY.limit + AGHANIM.scepter.souls;
    const tower = state.entities[team + 'T1'];
    const sample = {
      ...state,
      units: [
        { ...state.hero, souls },
        { ...state.hero, x: x + 24, modifiers: {
          cyclone: { remaining: 1 }, feast: { duration: 8, remaining: 7 }, neutralFrost: {},
        }, casting: { slot: 'R', remaining: .5, castPoint: 1 } },
      ],
      razeBursts: [0, -30, 30].map((offset) => ({ x: x + offset, y, radius: 80, age: .09, duration: .9 })),
      soulWaves: Array.from({ length: souls * 2 }, (_, index) => ({
        ...point, angle: index * Math.PI * 2 / souls, distance: 25, returning: index >= souls,
      })),
      projectiles: ['attack', 'fountain', 'blood_grenade', 'neutral_frost'].map((kind) => ({
        ...point, kind, angle: 0, flightDistance: 100, remainingDistance: 50, attackerId: tower.id,
      })),
      itemEffects: ['requiem', 'requiem_heal', 'feast', 'blood_grenade', 'neutral_lightning',
        'neutral_frost', 'neutral_heal', 'heal'].map((id) => ({
        ...point, id, endX: x + 50, endY: y, expiresAt: state.matchTime + ITEM_EFFECT_DURATION * .65,
      })),
    };
    draw(sample, null, null, 0);
  };
  draw.clear = () => {
    collapseStart = undefined;
    soulOrbit.count = 0;
    for (const mesh of pool) mesh.visible = false;
    for (const scar of scorchPool) scar.visible = false;
    flash.intensity = 0;
    sparks.begin();
    sparks.flush();
  };
  return draw;
}
