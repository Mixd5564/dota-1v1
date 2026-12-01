import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NECROMASTERY } from '../engine/config.js';
export const HERO_MODEL_SCALE = .88;

const shell = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.64, metalness: 0.23 });
const flame = new T.MeshStandardMaterial({ color: 0xffc180, emissive: 0xff3d12, emissiveIntensity: 1.6, roughness: .4 });
const accent = new T.MeshStandardMaterial({
  vertexColors: true, color: 0x9b766d, emissive: 0xfc3e20, emissiveIntensity: .2, roughness: .53,
});
const coreShape = new T.IcosahedronGeometry(1, 2);
const ringShape = new T.TorusGeometry(24, .65, 5, 48).rotateX(-Math.PI / 2);
const heraldry = {
  radiant: new T.MeshBasicMaterial({ color: 0x78dbc4, transparent: true, opacity: .73, depthWrite: false }),
  dire: new T.MeshBasicMaterial({ color: 0xf57768, transparent: true, opacity: .73, depthWrite: false }),
};

function paint(geometry, color) {
  const rgb = new T.Color(color);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const tone = .88 + .12 * Math.sin(position.getY(i) * .17 + position.getX(i) * .11);
    colors.set([rgb.r * tone, rgb.g * tone, rgb.b * tone], i * 3);
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  const triangles = geometry.index ? geometry.toNonIndexed() : geometry;
  if (triangles !== geometry) geometry.dispose();
  return triangles;
}

function oval(x, y, z, w, h, d, color, tilt = 0) {
  return paint(new T.IcosahedronGeometry(1, 2).scale(w, h, d).rotateZ(tilt).translate(x, y, z), color);
}

function plate(x, y, z, w, h, d, color, tilt = 0) {
  return paint(new T.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z), color);
}

function tendril(points, width, color, end = 0.08) {
  const path = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)));
  const length = 11;
  const radial = 6;
  const frames = path.computeFrenetFrames(length, false);
  const positions = [], uv = [], indices = [];
  for (let step = 0; step <= length; step++) {
    const center = path.getPointAt(step / length);
    const radius = width * T.MathUtils.lerp(1, end, step / length);
    const normal = frames.normals[step], tangent = frames.binormals[step];
    for (let edge = 0; edge <= radial; edge++) {
      const angle = edge * Math.PI * 2 / radial;
      const a = Math.cos(angle) * radius, b = Math.sin(angle) * radius;
      positions.push(center.x + a * normal.x + b * tangent.x, center.y + a * normal.y + b * tangent.y,
        center.z + a * normal.z + b * tangent.z);
      uv.push(step / length, edge / radial);
      if (step === length || edge === radial) continue;
      const corner = step * (radial + 1) + edge, next = corner + radial + 1;
      indices.push(corner, corner + 1, next, next, corner + 1, next + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return paint(geometry, color);
}

function baked(parts) {
  const result = mergeGeometries(parts);
  for (const piece of parts) piece.dispose();
  return result;
}

const armor = 0x302a3d, graphite = 0x1b1b2b, copper = 0xa4593f, edge = 0x695168;
function buildHero() {
  const chest = [
    oval(-3, 35, 0, 12, 19, 14, graphite, -.19),
    oval(-4, 51, 0, 10, 9, 8, armor, -.25),
    oval(4, 58, 0, 8, 10, 9, graphite, -.18),
    plate(9, 54, 0, 7, 4, 9, copper, -.23),
    oval(-10, 41, 0, 8, 16, 11, 0x524057, -.22),
  ];
  const eyes = [], armorEdges = [], arms = [], robe = [];
  for (const side of [-1, 1]) {
    const z = (value) => value * side;
    chest.push(tendril([[-3, 59, z(5)], [-11, 67, z(9)], [-10, 77, z(14)], [-3, 80, z(13)]], 3.2, edge));
    chest.push(tendril([[-12, 27, z(8)], [-18, 19, z(10)], [-14, 11, z(14)]], 3, copper));
    for (let rib = 0; rib < 4; rib++) {
      const y = 31 + rib * 4;
      chest.push(tendril([[-8, y + 3, z(12)], [3, y + 1, z(13)], [10, y - 2, z(7)]], 1.6, rib % 2 ? edge : armor, .42));
    }
    eyes.push(oval(10, 59, z(4.4), 2.6, 1.3, 3.6, 0xff6a22, -.2));
    eyes.push(plate(12, 54, z(2.8), 1.7, 1.25, 1.4, 0xffaa57, -.17));
    armorEdges.push(tendril([[-12, 47, z(10)], [-4, 43, z(15)], [4, 40, z(13)], [9, 37, z(9)]], 1.05, copper, .27));
    armorEdges.push(tendril([[-10, 34, z(14)], [-4, 31, z(13)], [4, 28, z(8)]], .9, copper, .22));
    const upper = baked([
      oval(-1, -3, z(2.5), 10, 6, 10, armor),
      oval(-5, 0, z(6), 9, 4, 7, edge, .18),
      tendril([[-4, -2, z(3)], [-8, -8, z(7)], [-1, -17, z(6)]], 4.1, graphite, .76),
      tendril([[-7, 0, z(3)], [-10, 1, z(8)], [-13, 5, z(14)]], 2.7, copper),
    ]);
    const claw = [oval(2, -11, 0, 5, 7, 5, armor), oval(4, -17, 0, 4, 4, 6, graphite)];
    for (let finger = -1; finger <= 1; finger++) {
      claw.push(tendril([[4, -17, finger * 3.5], [8, -21, finger * 4.4], [13, -20, finger * 4.3]], 1.6, copper));
    }
    arms.push({ side, upper, claw: baked(claw) });
  }
  for (let ribbon = 0; ribbon < 5; ribbon++) {
    const angle = ribbon * Math.PI * .4;
    const points = [0, 1, 2, 3, 4].map((step) => {
      const radius = 14 - step * 2.5, turn = angle + step * .69;
      return [Math.cos(turn) * radius - step * 2, 27 - step * 5, Math.sin(turn) * radius];
    });
    robe.push(tendril(points, 5.2, [0x31273e, 0x72433f, 0x271f33, 0x4e344d, 0x904635][ribbon]));
  }
  const embers = new T.BufferGeometry();
  const points = new Float32Array(24 * 3);
  for (let i = 0; i < 24; i++) {
    points[i * 3] = i * 2.39996;
    points[i * 3 + 1] = 15 + i % 9;
    points[i * 3 + 2] = (i * .61803) % 1;
  }
  embers.setAttribute('position', new T.BufferAttribute(points, 3));
  return { chest: baked(chest), eyes: baked(eyes), armorEdges: baked(armorEdges), arms, robe: baked(robe), embers };
}

function buildCourier(dark) {
  const coat = dark ? 0x332a40 : 0xe9ddd2;
  const flank = dark ? 0x574154 : 0xab9084;
  const trim = dark ? 0xcc594e : 0xd9a84e;
  const harness = dark ? 0x41232f : 0x75513d;
  const body = [
    oval(-3, 16, 0, 17, 9, 8, coat, -.06),
    oval(13, 20, 0, 7, 11, 6, coat, -.4),
    oval(19, 27, 0, 9, 5, 5, flank, -.35),
    oval(24, 24, 0, 6, 4.3, 4.5, dark ? 0x66505b : 0x75666a),
    plate(-4, 23, 0, 18, 3, 14, harness),
    plate(-6, 24.7, 0, 14, 1.4, 13, trim),
    tendril([[-16, 20, 0], [-23, 18, 0], [-26, 13, 1], [-29, 11, 1]], 2.8, flank),
  ];
  const limbs = [], wings = [];
  for (const side of [-1, 1]) {
    body.push(oval(19, 29, side * 4.1, 2.2, 1.3, 1.35, dark ? 0xf97661 : 0x292a37));
    body.push(tendril([[14, 29, side * 3.5], [11, dark ? 34 : 37, side * 5], [dark ? 16 : 9, dark ? 39 : 42, side * 7]],
      dark ? 2.65 : 3.1, dark ? trim : coat, .11));
    body.push(oval(-5, 20, side * 9.2, 8, 5, 3, harness));
    body.push(plate(-3, 20, side * 12, 3.1, 3, 1.6, trim));
    body.push(tendril([[23, 25, side * 3], [19, 24, side * 6], [14, 21, side * 6]], 1, trim, .78));
    for (const x of [-14, 10]) {
      limbs.push({ x, side, geometry: baked([
        tendril([[0, -1, 0], [x < 0 ? 3 : -1, -8, .25], [-2, -14, .3]], 2.5, flank, .6),
        oval(-1.5, -14.5, .3, 3.6, 2.15, 2.4, dark ? graphite : 0x453944),
      ]) });
    }
    if (dark) wings.push({ side, geometry: baked([
      oval(-7, 2, side * 7, 9, 2, 6, graphite, -.15),
      oval(-11, 3, side * 13, 6.5, 1.4, 5.5, harness, -.22),
      tendril([[0, 0, 0], [-3, 4, side * 9], [-15, 1, side * 18]], 1.9, trim),
    ]) });
  }
  const cargo = baked([oval(0, 0, 0, 8, 5.5, 5.5, dark ? 0xba6a56 : 0xe1b270),
    plate(-1, 3, 0, 2.4, 4.4, 11, trim), plate(-1, 4.7, 0, 3.8, 1.4, 3.5, 0xffc979)]);
  return { body: baked(body), limbs, wings, cargo };
}

let templates;
function mesh(group, geometry, material = shell, shadow = true) {
  const part = new T.Mesh(geometry, material);
  part.castShadow = shadow;
  group.add(part);
  return part;
}

function heroModel(root, team, design) {
  mesh(root, design.chest).name = 'Obsidian armor';
  mesh(root, design.eyes, flame, false).name = 'Ember mask';
  const core = mesh(root, coreShape, flame.clone(), false);
  const edges = mesh(root, design.armorEdges, accent.clone(), false);
  edges.name = 'Soul seams';
  core.name = 'Soul core';
  core.position.set(6, 38, 0);
  mesh(root, ringShape, heraldry[team], false).name = 'Faction ring';
  const robe = mesh(root, design.robe, shell, false);
  const arms = design.arms.map(({ side, upper, claw }) => {
    const shoulder = new T.Group(), wrist = new T.Group();
    shoulder.position.set(-4, 47, side * 13);
    wrist.position.set(-1, -13, side * 6);
    root.add(shoulder);
    shoulder.add(wrist);
    mesh(shoulder, upper);
    const talons = mesh(wrist, claw, accent.clone());
    talons.name = 'Animated talons';
    return { side, shoulder, wrist, talons };
  });
  const motes = new T.Points(design.embers, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { clock: { value: 0 }, charge: { value: 0 } },
    vertexShader: `
      uniform float clock, charge;
      varying float glow;
      void main() {
        float life = fract(position.z + clock*.45);
        float angle = position.x + clock*.7 + life*2.;
        float radius = position.y + life*14.;
        vec3 p = vec3(cos(angle)*radius, 8.+life*62., sin(angle)*radius);
        vec4 mv = modelViewMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1200. + charge*1900.) / -mv.z, 1., 5.);
        glow = smoothstep(0., .14, life)*(1.-life)*(charge*.8+.17)*step(position.z, .19 + charge*.81);
      }`,
    fragmentShader: `varying float glow;
      void main() {
        float mask = 1.-smoothstep(.05,.5,length(gl_PointCoord-.5));
        gl_FragColor = vec4(1.,.34,.12,mask*glow);
      }`,
  }));
  motes.frustumCulled = false;
  root.add(motes);
  root.userData.rig = { core, edges, robe, arms, motes };
}

function courierModel(root, design) {
  const carriage = new T.Group();
  root.add(carriage);
  const body = mesh(carriage, design.body);
  body.name = 'Pack courier';
  const cargo = mesh(carriage, design.cargo, flame, false);
  cargo.name = 'Delivery parcel';
  cargo.position.set(-8, 29.5, 0);
  cargo.visible = false;
  const legs = design.limbs.map(({ x, side, geometry }) => {
    const leg = mesh(carriage, geometry);
    leg.position.set(x, 12, side * 5);
    leg.userData.phase = x * side < 0 ? Math.PI : 0;
    return leg;
  });
  const wings = design.wings.map(({ side, geometry }) => {
    const wing = mesh(carriage, geometry);
    wing.position.set(-3, 23.5, side * 4.5);
    wing.userData.side = side;
    return wing;
  });
  root.userData.rig = { carriage, cargo, legs, wings };
}

export function createActorModel(type, team) {
  templates ??= { hero: buildHero(), radiant: buildCourier(false), dire: buildCourier(true) };
  const root = new T.Group();
  root.name = type === 'hero' ? 'Ember Revenant' : team === 'radiant' ? 'Radiant pack donkey' : 'Dire ash courier';
  if (type === 'hero') {
    heroModel(root, team, templates.hero);
    root.scale.setScalar(HERO_MODEL_SCALE);
  } else courierModel(root, templates[team]);
  return root;
}

export function animateActorModel(rig, unit, time, speed, stride, attack, cast, progress) {
  if (rig.core) {
    const souls = Math.min(1, (unit.souls ?? 0) / NECROMASTERY.limit);
    const charge = cast === 'R' ? Math.max(progress, souls) : souls;
    const feast = Boolean(unit.modifiers?.feast);
    const pulse = .9 + .1 * Math.sin(time * (3 + charge * 4));
    rig.core.scale.setScalar((4 + charge * 3.5) * pulse);
    rig.core.rotation.y = time * (1 + charge * 2);
    rig.core.material.emissiveIntensity = (.55 + charge * 2.7 + (feast ? 4.1 : 0)) * pulse;
    rig.edges.material.emissiveIntensity = .13 + (charge * .86 + (feast ? 2.2 : 0)) * pulse;
    rig.robe.rotation.y = time * (1.3 + speed * 1.7);
    rig.motes.material.uniforms.clock.value = time;
    rig.motes.material.uniforms.charge.value = charge;
    for (const { side, shoulder, wrist, talons } of rig.arms) {
      talons.material.emissiveIntensity = feast ? 1.65 * pulse : .11;
      const sweep = side === 1 ? attack : attack * .42;
      const castLift = cast ? Math.sin(progress * Math.PI / (cast === 'R' ? 2 : 1.2)) : 0;
      shoulder.rotation.z = .04 - sweep * .87 + castLift * (cast === 'R' ? 1.65 : 2);
      shoulder.rotation.x = side * (-.22 - castLift * .45);
      wrist.rotation.z = .16 + sweep * 1.1 + (cast && cast !== 'R' ? -.75 * progress : 0);
    }
  } else {
    rig.cargo.visible = Boolean(unit.cargo?.length ?? unit.carryingCargo);
    if (rig.status !== unit.status) {
      rig.status = unit.status;
      rig.departedAt = time;
    }
    const surge = unit.status === 'delivering' ? Math.max(0, 1 - (time - rig.departedAt) * 2) : 0;
    rig.carriage.rotation.z = -.07 * speed - .24 * surge;
    for (const leg of rig.legs) leg.rotation.z = Math.sin(stride + leg.userData.phase) * (.14 + speed * .45 + surge * .18);
    for (const wing of rig.wings) wing.rotation.x = wing.userData.side * (.15 + Math.sin(time * (8 + speed * 4)) * (.44 + surge * .2));
  }
}
