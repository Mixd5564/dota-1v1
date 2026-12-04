import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AGHANIM, NECROMASTERY } from '../engine/config.js';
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

function oval(x, y, z, w, h, d, color, tilt = 0, detail = 2) {
  return paint(new T.IcosahedronGeometry(1, detail).scale(w, h, d).rotateZ(tilt).translate(x, y, z), color);
}

function plate(x, y, z, w, h, d, color, tilt = 0) {
  return paint(new T.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z), color);
}

function tendril(points, width, color, end = 0.08, length = 11, radial = 6) {
  const path = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)));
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

const armor = 0x211c28, graphite = 0x0f1018, copper = 0xa4593f, edge = 0x695168;
function mantle(detailed) {
  const fabric = new T.PlaneGeometry(1, 1, detailed ? 25 : 12, detailed ? 12 : 5);
  const points = fabric.getAttribute('position');
  for (let i = 0; i < points.count; i++) {
    const theta = (points.getX(i) + .5) * Math.PI * 2;
    const length = .5 - points.getY(i);
    const fold = Math.sin(theta * 5 + length * 4);
    const radius = (14 - length * 9) * (1 + .26 * fold);
    points.setXYZ(i, Math.cos(theta) * radius - length ** 1.26 * 17,
      29 - length * (25 + fold * 6), Math.sin(theta) * radius);
  }
  fabric.computeVertexNormals();
  return paint(fabric, 0x33263d);
}

function buildHero(detailed) {
  const contour = (x, y, z, w, h, d, color, tilt) => oval(x, y, z, w, h, d, color, tilt, detailed ? 2 : 1);
  const ridge = (points, width, color, end) => tendril(points, width, color, end, detailed ? 11 : 6, detailed ? 6 : 5);
  const chest = [
    contour(-4, 35, 0, 11, 19, 14, graphite, -.19),
    contour(-4, 51, 0, 10, 9, 8, armor, -.25),
    contour(3, 59, 0, 9, 10, 8, graphite, -.23),
    contour(10, 54, 0, 8, 3.5, 6, 0x514150, -.26),
    contour(8, 51, 0, 5, 7, 4, graphite, -.65),
    contour(-10, 41, 0, 8, 14, 11, 0x524057, -.22),
  ];
  const eyes = [], armorEdges = [], arms = [], robe = [mantle(detailed)];
  for (const side of [-1, 1]) {
    const z = (value) => value * side;
    chest.push(ridge([[-2, 60, z(5.5)], [-14, 64, z(12)], [-16, 73, z(16)], [-9, 80, z(17)], [1, 77, z(17)]], 4.3, edge));
    chest.push(ridge([[2, 61, z(1.6)], [10, 62, z(3.9)], [14, 61, z(6.7)]], 2.5, armor, .27));
    chest.push(ridge([[4, 55.8, z(6)], [12, 55.6, z(4.4)], [16, 55.5, z(.9)]], 1.6, edge, .16));
    for (let rib = 0; rib < 4; rib++) {
      const y = 30 + rib * 4.4;
      chest.push(ridge([[-7, y + 4, z(12)], [1, y + 2, z(15)], [8, y - 1, z(12)], [12, y - 2, z(4.5)]],
        1.85, rib % 2 ? 0x817082 : edge, .53));
      if (detailed) armorEdges.push(ridge([[1, y + 1, z(13.6)], [8, y - 1.5, z(11.9)], [12, y - 2, z(4.5)]],
        .61, 0xd38161, .47));
    }
    eyes.push(contour(10, 59.9, z(4.8), 2.7, .85, 2.9, 0xff6a22, -.20));
    eyes.push(ridge([[9, 55, z(4.8)], [13, 55, z(3.2)], [15, 54.8, 0]], .8, 0xff9f53, .43));
    if (detailed) {
      chest.push(ridge([[-6, 66, z(8)], [-12, 72, z(12.8)], [-8, 78, z(13.9)]], .85, 0xa18b91, .2));
      chest.push(ridge([[12, 54.8, z(2.2)], [13, 52.3, z(2.5)]], .66, 0xbe8a7f));
    }
    armorEdges.push(ridge([[-12, 47, z(10)], [-4, 43, z(15)], [4, 40, z(13)], [9, 37, z(9)]], 1.05, copper, .27));
    armorEdges.push(ridge([[-10, 34, z(14)], [-4, 31, z(13)], [4, 28, z(8)]], .9, copper, .22));
    const upper = baked([
      contour(-1, -3, z(2.5), 10, 6, 10, armor),
      contour(-5, 0, z(6), 9, 4, 7, edge, .18),
      ridge([[-4, -2, z(3)], [-8, -8, z(7)], [-1, -17, z(6)]], 4.1, graphite, .76),
      ridge([[-4, 2, z(3)], [-8, 3, z(8)], [-16, 6, z(13)]], 3.1, edge),
      ridge([[4, 0, z(4)], [-3, 0, z(10)], [-10, 1, z(15)]], 2.5, copper),
      ...(detailed ? [ridge([[2, -3, z(5)], [-5, -4, z(12)], [-13, -2, z(14)]], 1.3, 0x8c7381)] : []),
    ]);
    const claw = [contour(2, -11, 0, 5, 7, 5, armor), contour(4, -17, 0, 4, 4, 6, graphite)];
    for (let finger = -1; finger <= 1; finger++) {
      claw.push(ridge([[4, -17, finger * 3.5], [8, -21, finger * 4.4], [13, -20, finger * 4.3]], 1.6, copper));
    }
    arms.push({ side, upper, claw: baked(claw) });
  }
  for (let ribbon = 0; ribbon < (detailed ? 5 : 3); ribbon++) {
    const angle = ribbon * Math.PI * .4;
    const points = [0, 1, 2, 3, 4].map((step) => {
      const radius = 14 - step * 2.5, turn = angle + step * .69;
      return [Math.cos(turn) * radius - step * 2, 27 - step * 5, Math.sin(turn) * radius];
    });
    robe.push(ridge(points, detailed ? 2.8 : 2.4, [0x4a2d49, 0xa24a36, 0x3c2a43, 0x50364d, 0xb3523b][ribbon]));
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
  const limbs = [], wings = [], ears = [];
  for (const side of [-1, 1]) {
    body.push(oval(19, 29, side * 4.1, 2.2, 1.3, 1.35, dark ? 0xf97661 : 0x292a37));
    ears.push({ side, geometry: baked([
      tendril([[0, 0, 0], [-3, 8, side * 1.5], [-2, 15, side * 3.5]], 3.1, coat, .11),
      tendril([[1, 3, 0], [-1, 8, side * 1.5], [-1, 12, side * 2.6]], 1.05, flank, .2),
    ]) });
    body.push(oval(-5, 20, side * 9.2, 8, 5, 3, harness));
    body.push(plate(-3, 20, side * 12, 3.1, 3, 1.6, trim));
    body.push(plate(-8, 19, side * 12, 1.4, 6, 1.3, dark ? trim : 0x427962));
    body.push(tendril([[23, 25, side * 3], [19, 24, side * 6], [14, 21, side * 6]], 1, trim, .78));
    for (const x of [-14, 10]) {
      limbs.push({ x, side, geometry: baked([
        tendril([[0, -1, 0], [x < 0 ? 3 : -1, -8, .25], [-2, -14, .3]], 2.5, flank, .6),
        oval(-1.5, -14.5, .3, 3.6, 2.15, 2.4, dark ? graphite : 0x453944),
      ]) });
    }
    const feather = dark ? 0x633244 : 0xeee0bd;
    wings.push({ side, geometry: baked([
      oval(-7, 2, side * 7, 9, 2, 6, feather, -.15),
      oval(-11, 3, side * 13, 6.5, 1.4, 5.5, dark ? harness : 0xf6e9d2, -.22),
      tendril([[0, 0, 0], [-3, 4, side * 9], [-15, 1, side * 18]], 1.9, trim),
      ...[0, 1, 2, 3, 4].map((i) => tendril([
        [-4 - i, 2, side * (6 + i * 2.4)], [-14 - i * 2, 0, side * (9 + i * 3)],
        [-18 - i * 2, -2, side * (10 + i * 3.2)],
      ], 2.6, i % 2 ? trim : feather)),
    ]) });
  }
  const cargo = baked([oval(0, 0, 0, 8, 5.5, 5.5, dark ? 0xba6a56 : 0xe1b270),
    plate(-1, 3, 0, 2.4, 4.4, 11, trim), plate(-1, 4.7, 0, 3.8, 1.4, 3.5, 0xffc979)]);
  return { body: baked(body), limbs, wings, ears, cargo };
}

export const LANE_CREEP_MODEL_SCALE = 1.18;

function buildCreep(dark, ranged, detailed) {
  const cloth = dark ? 0x4c263d : 0x385c4d;
  const metal = dark ? 0x443c50 : 0x878d67;
  const trim = dark ? 0xb76052 : 0xd7b978;
  const energy = dark ? 0xf57757 : 0x88e9a1;
  const hood = dark ? 0x593348 : 0x537a5b;
  const cut = (x, y, z, w, h, d, color, tilt) => oval(x, y, z, w, h, d, color, tilt, detailed ? 1 : 0);
  const staffLine = (points, width, color) => tendril(points, width, color, .60, detailed ? 7 : 4, detailed ? 5 : 4);
  const body = [
    cut(-1, 13, 0, 7.3, ranged ? 8.5 : 7, ranged ? 6.4 : 7.6, cloth, -.14),
    cut(2, 20, 0, 6, 6.2, 6, ranged ? hood : metal, -.05),
    cut(7.5, 20, 0, 2.4, 3.2, 3.8, dark ? 0x956676 : 0xc9ae8b),
    plate(3, 11, 0, 8, 2.4, 13, trim),
  ];
  const legs = [];
  const toe = cut(2.4, -7, 0, 4.1, 2.1, 3.2, dark ? 0x211c2b : 0x4c4a3c);
  const shin = cut(.3, -4, 0, 2.5, 5.2, 2.5, ranged ? cloth : metal, .12);
  const leg = baked([toe, shin]);
  for (const side of [-1, 1]) {
    body.push(cut(0, 16, side * 6.3, 5, 3, 3.6, ranged ? hood : metal));
    body.push(cut(8.9, 21, side * 2.05, .6, .75, .8, energy));
    legs.push({ side, geometry: leg });
    if (ranged) {
      body.push(cut(-2, 9.0, side * 3.6, 6, 6.8, 3.4, hood, -.34));
      body.push(staffLine([[-3, 22, side * 4], [-4.7, 25.5, side * 4.2], [-3, 28, side * 2.9]], 1.7, hood));
    } else if (dark) {
      body.push(staffLine([[-.8, 22.5, side * 4], [-5, 27, side * 6.7], [-3.6, 30, side * 7.9]], 1.8, trim));
    }
    if (detailed) {
      body.push(plate(-.6, 16, side * 8.7, 6, 1.6, 2.2, trim, .24));
      body.push(plate(-2.2, ranged ? 8 : 13, side * 7, 6, 1.1, 1.1, trim, -.36));
    }
  }
  if (!ranged) {
    if (!dark) body.push(cut(-3, 25, 0, 7.1, 3.7, 1.7, trim, .24));
    // The shield lies on the outer arm so its faction emblem is visible from above.
    body.push(cut(6.6, 13.4, -8.7, 7.5, 7, 2.3, dark ? 0xa65748 : 0xc7a66c, -.21));
    body.push(cut(7.2, 14.2, -10.3, 6, 5.6, 1.5, dark ? 0x34304a : 0x327554, -.21));
    body.push(cut(7.6, 15, -11.5, 2.8, 3, 1.1, energy, -.24));
    if (dark && detailed) {
      body.push(plate(12.5, 18, -9.5, 5.0, 2.4, 3.0, trim, .55));
      body.push(plate(1.0, 10.1, -8.7, 4.4, 2.3, 2.8, trim, .65));
    }
  } else body.push(cut(-2.2, 26.4, 0, 4.2, 4.5, 5.4, hood, -.44));
  const weapon = [cut(-.2, -3.4, 1.2, 3.6, 5.5, 3.1, metal, -.37)];
  let glow;
  if (ranged) {
    weapon.push(staffLine([[5, -12, 1], [4, -2, 1.5], [dark ? 6.4 : 5, 7.4, 2.1], [8, 14, 2]], 1.2,
      dark ? 0x785067 : 0x976f43));
    weapon.push(cut(8, 13.6, 2, 3.2, 2.7, 3, trim), cut(8, 17.6, 2, 2.65, 3.7, 2.65, energy));
    if (detailed) glow = cut(8, 17.6, 2, 2.77, 3.84, 2.77, energy);
  } else {
    weapon.push(plate(6.5, -3.7, .3, 11, 1.7, 1.8, trim, .24));
    weapon.push(cut(12, -1.5, .3, dark ? 8 : 9.5, dark ? 3.7 : 2.5, 1.25, dark ? 0xa56c68 : 0xd4ddcb, .27));
    if (dark && detailed) weapon.push(plate(13.5, .55, .4, 3.3, 2.7, 1.4, energy, -.68));
  }
  return { body: baked(body), weapon: baked(weapon), glow, legs };
}

let templates;
const creepTemplates = new Map();
const staffGlow = new T.MeshBasicMaterial({ vertexColors: true });

function mesh(group, geometry, material = shell, shadow = true) {
  const part = new T.Mesh(geometry, material);
  part.castShadow = shadow;
  group.add(part);
  return part;
}

function heroModel(root, team, design, low) {
  const armor = mesh(root, design.chest);
  armor.name = 'Obsidian armor';
  const eyes = mesh(root, design.eyes, flame.clone(), false);
  eyes.name = 'Ember mask';
  const core = mesh(root, coreShape, flame.clone(), false);
  const edges = mesh(root, design.armorEdges, accent.clone(), false);
  edges.name = 'Soul seams';
  core.name = 'Soul core';
  core.position.set(6, 38, 0);
  mesh(root, ringShape, heraldry[team], false).name = 'Faction ring';
  const robe = mesh(root, design.robe, shell.clone(), false);
  robe.name = 'Ember mantle';
  const variants = [[armor, design.chest, low.chest], [eyes, design.eyes, low.eyes], [edges, design.armorEdges, low.armorEdges],
    [robe, design.robe, low.robe]];
  const arms = design.arms.map(({ side, upper, claw }, index) => {
    const shoulder = new T.Group(), wrist = new T.Group();
    shoulder.position.set(-4, 47, side * 13);
    wrist.position.set(-1, -13, side * 6);
    root.add(shoulder);
    shoulder.add(wrist);
    const shoulderArmor = mesh(shoulder, upper);
    const talons = mesh(wrist, claw, accent.clone());
    talons.name = 'Animated talons';
    variants.push([shoulderArmor, upper, low.arms[index].upper], [talons, claw, low.arms[index].claw]);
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
  root.userData.ownedMaterials = [eyes, core, edges, robe, motes, ...arms.map(({ talons }) => talons)]
    .map(({ material }) => material);
  root.userData.geometryVariants = variants;
  root.userData.rig = { core, eyes, edges, robe, arms, motes };
}

function courierModel(root, design) {
  const carriage = new T.Group();
  carriage.position.y = 4;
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
  const ears = design.ears.map(({ side, geometry }) => {
    const ear = mesh(carriage, geometry, shell, false);
    ear.position.set(14, 29, side * 3.5);
    ear.userData.side = side;
    return ear;
  });
  root.userData.rig = { carriage, cargo, legs, wings, ears };
}

export function createActorModel(type, team) {
  const root = new T.Group();
  if (type.startsWith('creep_')) {
    const ranged = type === 'creep_ranged', dark = team === 'dire';
    const key = team + ':' + type;
    if (!creepTemplates.has(key)) creepTemplates.set(key, [buildCreep(dark, ranged, true), buildCreep(dark, ranged, false)]);
    const [design, low] = creepTemplates.get(key);
    root.name = team + ' ' + (ranged ? 'lane mage' : 'lane warrior');
    const body = mesh(root, design.body);
    const arm = new T.Group();
    arm.position.set(1, 14, 6);
    root.add(arm);
    const weapon = mesh(arm, design.weapon);
    const variants = [[body, design.body, low.body], [weapon, design.weapon, low.weapon]];
    const legs = design.legs.map(({ side, geometry }, index) => {
      const leg = mesh(root, geometry, shell, false);
      geometry.computeBoundingBox();
      low.legs[index].geometry.computeBoundingBox();
      leg.position.set(-1, -geometry.boundingBox.min.y, side * 3.6);
      leg.userData.side = side;
      variants.push([leg, geometry, low.legs[index].geometry]);
      return leg;
    });
    const spark = design.glow ? mesh(arm, design.glow, staffGlow, false) : null;
    const muzzle = ranged ? new T.Object3D() : null;
    if (muzzle) {
      muzzle.position.set(8, 17.6, 2);
      arm.add(muzzle);
    }
    root.scale.setScalar(LANE_CREEP_MODEL_SCALE);
    root.userData.geometryVariants = variants;
    root.userData.rig = { laneCreep: true, arm, legs, ranged, spark, muzzle };
    return root;
  }
  templates ??= { hero: buildHero(true), heroLow: buildHero(false), radiant: buildCourier(false), dire: buildCourier(true) };
  root.name = type === 'hero' ? 'Ember Revenant' : team === 'radiant' ? 'Radiant pack donkey' : 'Dire ash courier';
  if (type === 'hero') {
    heroModel(root, team, templates.hero, templates.heroLow);
    root.scale.setScalar(HERO_MODEL_SCALE);
  } else courierModel(root, templates[team]);
  return root;
}

export function setActorLow(root, low) {
  if (!root.userData.geometryVariants) return;
  for (const [part, highGeometry, lowGeometry] of root.userData.geometryVariants) part.geometry = low ? lowGeometry : highGeometry;
  const { motes, spark, laneCreep, legs } = root.userData.rig;
  if (motes) motes.visible = !low;
  if (spark) spark.visible = !low;
  if (laneCreep) for (const leg of legs) leg.position.y = -leg.geometry.boundingBox.min.y;
}

export function animateActorModel(rig, unit, time, speed, stride, attack, cast, progress) {
  if (rig.core) {
    const souls = Math.min(1, (unit.souls ?? 0) / (NECROMASTERY.limit + AGHANIM.scepter.souls));
    const charge = cast === 'R' ? Math.max(progress, souls) : souls;
    const gathering = cast === 'R' ? progress ** 2 : 0;
    const feast = Boolean(unit.modifiers?.feast);
    const pulse = .9 + .1 * Math.sin(time * (3 + charge * 4));
    rig.core.scale.setScalar((4 + charge * 3.5) * pulse);
    rig.core.rotation.y = time * (1 + charge * 2);
    rig.core.material.emissiveIntensity = (.55 + charge * 2.7 + gathering * 3.2 + (feast ? 4.1 : 0)) * pulse;
    rig.core.material.emissive.setHex(feast ? 0xff9b37 : 0xff3d12);
    rig.eyes.material.emissive.setHex(feast ? 0xffbc53 : 0xff3820);
    rig.eyes.material.emissiveIntensity = (.6 + charge * 2.6 + (feast ? 1.9 : 0)) * pulse;
    rig.edges.material.emissiveIntensity = .13 + (charge * .86 + (feast ? 2.2 : 0)) * pulse;
    rig.robe.material.emissive.setHex(feast ? 0xc94922 : 0x741d27);
    rig.robe.material.emissiveIntensity = (.08 + charge * .66 + (feast ? .9 : 0)) * pulse;
    rig.robe.rotation.y = Math.sin(time * (1.7 + speed)) * .24;
    rig.robe.rotation.z = .10 + Math.sin(time * 3) * .075 + speed * .2;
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
  } else if (rig.laneCreep) {
    for (const leg of rig.legs) leg.rotation.z = leg.userData.side * Math.sin(stride) * speed * .77;
    rig.arm.rotation.z = rig.ranged ? .29 - attack * .82 : .12 - attack * 1.65 + Math.sin(stride) * speed * .18;
    rig.arm.rotation.y = attack * (rig.ranged ? -.27 : -.51);
  } else {
    rig.cargo.visible = Boolean(unit.cargo?.length ?? unit.carryingCargo);
    if (rig.status !== unit.status) {
      rig.status = unit.status;
      rig.departedAt = time;
    }
    const surge = unit.status === 'delivering' ? Math.max(0, 1 - (time - rig.departedAt) * 2) : 0;
    rig.carriage.rotation.z = -.07 * speed - .24 * surge;
    for (const leg of rig.legs) leg.rotation.z = Math.sin(stride + leg.userData.phase) * (.14 + speed * .45 + surge * .18);
    for (const ear of rig.ears) ear.rotation.z = Math.sin(time * 5 + ear.userData.side) * (.08 + speed * .14);
    for (const wing of rig.wings) {
      wing.visible = (rig.flight ?? 0) > .05;
      wing.scale.setScalar(Math.max(.05, rig.flight ?? 0));
      wing.rotation.x = wing.userData.side * (.15 + Math.sin(time * (8 + speed * 4)) * (.44 + surge * .2));
    }
  }
}
