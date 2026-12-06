import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const pigment = {
  skin: [0xb89970, 0], cheek: [0xb78666, 0], leather: [0x4a3020, 1], cloth: [0x434538, 2],
  hair: [0x4c7039, 3], hairLight: [0x67854c, 3], scar: [0x641f21, 3], stain: [0x751616, 1],
  shadow: [0x302018, 3], mouth: [0x50251d, 3], tooth: [0xe3cc99, 3],
  eye: [0xf8ebaa, 3], pupil: [0x2d1f17, 3], thread: [0xa76f4d, 3], edge: [0xa8b2bd, 3],
};
const iron = {
  iron: 0x464b52, blade: 0x687078, rim: 0xa8b2bd, rust: 0x694e37, nick: 0x8c8173, blood: 0x751616,
};
const metal = new T.MeshStandardMaterial({ vertexColors: true, metalness: .72, roughness: .38,
  emissive: 0xa2917e, emissiveIntensity: .12 });
export const pudgeHookMaterial = metal;

const bodyMaterial = new T.MeshStandardMaterial({
  vertexColors: true, roughness: .82, emissive: 0x605238, emissiveIntensity: .10,
});
const rings = Object.fromEntries([
  ['radiant', 0x8feaab], ['dire', 0xea7a6b],
].map(([team, color]) => [team, new T.MeshBasicMaterial({ color })]));
const ringShape = new T.TorusGeometry(32, 1.25, 6, 32).rotateX(-Math.PI / 2);
const oval = (x, y, z) => new T.SphereGeometry(1, 16, 11).scale(x, y, z);
const box = (x, y, z) => new T.BoxGeometry(x, y, z);

function makeSurfaceAtlas() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const brush = tile.getContext('2d');
  if (!brush) return null;
  let seed = 63;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const fills = ['#f8f2de', '#e7ccab', '#ded6ba', '#ffffff'];
  for (let cell = 0; cell < fills.length; cell++) {
    const x = (cell % 2) * 64, y = Math.floor(cell / 2) * 64;
    brush.save();
    brush.beginPath();
    brush.rect(x, y, 64, 64);
    brush.clip();
    brush.fillStyle = fills[cell];
    brush.fillRect(x, y, 64, 64);
    if (cell < 3) {
      for (let i = 0; i < 260; i++) {
        const dark = noise() > .33;
        brush.fillStyle = dark ? '#472722' : '#fff3d4';
        brush.globalAlpha = .025 + noise() * (cell === 0 ? .12 : .22);
        brush.beginPath();
        brush.ellipse(x + noise() * 64, y + noise() * 64, .5 + noise() * 5,
          .5 + noise() * (cell === 1 ? 2 : 4), noise() * Math.PI, 0, Math.PI * 2);
        brush.fill();
      }
      for (let i = 0; i < 9; i++) {
        const startX = x + noise() * 64, startY = y + noise() * 64;
        brush.strokeStyle = cell === 0 ? '#79493a' : '#975e3c';
        brush.globalAlpha = .10 + noise() * .15;
        brush.beginPath();
        brush.moveTo(startX, startY);
        brush.lineTo(startX + 1 + noise() * 10, startY + 1 + noise() * 6);
        brush.stroke();
      }
    }
    brush.restore();
  }
  const texture = new T.CanvasTexture(tile);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function rod(start, finish, radius, tip = radius) {
  const a = new T.Vector3(...start), b = new T.Vector3(...finish);
  const delta = b.clone().sub(a);
  const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.clone().normalize());
  return new T.CylinderGeometry(tip, radius, delta.length(), 7)
    .applyQuaternion(rotation).translate(...a.add(b).multiplyScalar(.5));
}

function loop(radius, thickness, width = 1) {
  return new T.TorusGeometry(radius, thickness, 5, 11).scale(width, 1, 1);
}

function paint(name, geometry) {
  const [hex, tile] = pigment[name] ?? [iron[name], 3];
  const color = new T.Color(hex);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const colors = new Float32Array(position.count * 3);
  let minU = 0, minV = 0, maxU = 1, maxV = 1;
  for (let i = 0; i < uv.count; i++) {
    minU = Math.min(minU, uv.getX(i));
    minV = Math.min(minV, uv.getY(i));
    maxU = Math.max(maxU, uv.getX(i));
    maxV = Math.max(maxV, uv.getY(i));
  }
  for (let i = 0; i < position.count; i++) {
    colors.set([color.r, color.g, color.b], 3 * i);
    uv.setXY(i, ((tile % 2) * 64 + 2 + (uv.getX(i) - minU) / (maxU - minU) * 60) / 128,
      ((1 - Math.floor(tile / 2)) * 64 + 2 + (uv.getY(i) - minV) / (maxV - minV) * 60) / 128);
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  if (!geometry.index) geometry.setIndex(Array.from({ length: position.count }, (_, i) => i));
  return geometry;
}

function merge(parts) {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function sculpt(describe) {
  const organic = [], forged = [];
  describe((name, geometry, x = 0, y = 0, z = 0) => {
    const bucket = pigment[name] ? organic : forged;
    bucket.push(paint(name, geometry.translate(x, y, z)));
  });
  return [
    ...organic.length ? [[merge(organic), bodyMaterial]] : [],
    ...forged.length ? [[merge(forged), metal]] : [],
  ];
}

function armorLinks(add, points, radius = 2.9) {
  for (let i = 0; i < points.length; i++) {
    const [x, y, z] = points[i];
    add(i % 3 ? 'iron' : 'nick', loop(radius, .62, 1.42)
      .rotateZ(.69).rotateY(i % 2 ? .66 : -.45), x, y, z);
  }
}

function polygon(points) {
  const shape = new T.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}

function plate(shape, depth = 2.2, bevel = .75) {
  return new T.ExtrudeGeometry(shape, {
    depth, steps: 1, curveSegments: 8, bevelEnabled: bevel > 0, bevelSize: bevel,
    bevelThickness: bevel, bevelSegments: 1,
  }).translate(0, 0, -depth * .5);
}

let hookGeometry;
export function createHookGeometry() {
  return hookGeometry ??= merge([
    paint('iron', plate(polygon([
      [1, -2.6], [13, -3.4], [22, -1.5], [30, 4], [33, 11], [32, 18],
      [27, 24], [18, 27], [11, 25], [6.8, 21], [4, 13], [11, 17], [13.5, 14.8],
      [15.2, 19], [21, 20], [26, 16], [27, 11], [22, 6], [13, 3.2], [1, 2.6],
    ]), 3.7, .85).rotateX(Math.PI / 2)),
    paint('rim', plate(polygon([[4.8, 14], [6.8, 21], [11, 25], [18, 27], [13, 23.8], [8.8, 19.8]]), .48, 0)
      .translate(0, 0, -2.55).rotateX(Math.PI / 2)),
    paint('blood', plate(polygon([[5.2, 14.5], [10.5, 17.4], [13.3, 15.3], [14.2, 20],
      [18, 21], [13, 22.8], [8, 20]]), .3, 0).translate(0, 0, -2.57).rotateX(Math.PI / 2)),
    paint('rust', loop(4.5, 1.28, 1.28).rotateX(Math.PI / 2).translate(-2.6, 0, 0)),
  ]);
}

let parts;
function buildParts() {
  const torso = sculpt((add) => {
    add('skin', oval(24, 23, 28).rotateZ(.30), -4, 62, 0);
    add('skin', oval(23, 19, 25).rotateZ(-.4), -15, 70, 0);
    add('skin', oval(19, 14, 18).rotateX(.23), 8, 65, -12);
    add('skin', oval(21, 15, 19).rotateX(-.17), 6, 66, 13);
    add('cheek', oval(18, 17, 24), 1, 44, 1);
    add('leather', oval(20, 6, 27), 8, 33, 0);
    add('rust', box(5, 9.5, 12).rotateX(.18), 27, 33, -5);
    add('shadow', box(1.7, 4.7, 7).rotateX(.18), 30, 33, -5);
    add('leather', rod([-21, 80, -19], [-33, 67, -4], 3.4, 3.3));
    add('leather', rod([-33, 67, -4], [-25, 51, 14], 3.8));
    add('leather', rod([-21, 76, 19], [-28, 66, 8], 2.7));
    add('leather', rod([-28, 66, 8], [-21, 48, -12], 2.7));
    add('rust', box(3.2, 8, 9).rotateX(.4), -33, 67, -3);
    add('leather', rod([9, 76, -24], [24, 61, -12], 3.1));
    add('leather', rod([11, 77, 21], [25, 63, 11], 2.6));
    armorLinks(add, Array.from({ length: 10 }, (_, i) =>
      [18 + Math.sin(i / 9 * Math.PI) * 13.5, 74 - i * 4.05, 24 - i * 4.8]));
    armorLinks(add, Array.from({ length: 8 }, (_, i) =>
      [-27 - Math.sin(i / 7 * Math.PI) * 9, 78 - i * 4, 17 - i * 4.8]), 2.75);
  });

  // Its own pivot lets the belly lag the shoulders while the fasteners stay with the flesh.
  const belly = sculpt((add) => {
    add('skin', oval(29, 21, 29).rotateX(.06), 12, 42, 0);
    add('cheek', oval(16, 13, 19).rotateX(-.2), 8, 38, -15);
    const seam = [[28, 56, -19], [33, 54, -16], [36, 52, -13], [39.5, 48, -7],
      [41.3, 45, -1], [41.4, 42, 4], [39.6, 40, 10], [37.7, 38, 15], [34, 36, 18]];
    for (let i = 1; i < seam.length; i++) add('scar', rod(seam[i - 1], seam[i], 1.15, .95));
    for (let i = 1; i < seam.length - 1; i++) {
      const [x, y, z] = seam[i];
      add(i % 3 ? 'edge' : 'thread', rod([x + .14, y - 1.9, z - 1.8], [x + .88, y + 2.3, z + 1.2], .58));
    }
    add('scar', oval(.9, 2.6, 4.6).rotateX(.42), 34, 39, -15);
  });

  const head = sculpt((add) => {
    add('skin', oval(14, 13.6, 14).rotateZ(-.17), 2, 3, 0);
    add('cheek', oval(10, 8.5, 13), 8, -4, 0);
    add('shadow', oval(9, 6, 12), 9, -9, 0);
    add('skin', oval(10, 7.4, 12.5), 10, -7, 0);
    add('mouth', oval(2.4, 3.1, 9.4).rotateX(-.10), 18.5, -4.4, 0);
    add('cheek', oval(3.5, 2.6, 11).rotateX(.1), 17, -7.3, 0);
    for (const side of [-1, 1]) {
      add('cheek', oval(4.4, 5, 3.5).rotateX(side * -.2), -1, 1, side * 13);
      add('shadow', oval(2.4, 2.7, 4.7).rotateX(side * .18), 14, 4.8, side * 6.1);
      add('eye', oval(1.7, 1.23, 2.65).rotateX(side * -.19), 15.8, 4.9, side * 6.25);
      add('pupil', oval(.9, .92, .85), 17.12, 5, side * 6.1);
      add('skin', oval(4.1, 2.82, 6.4).rotateX(side * -.30), 12.9, 7.2, side * 6);
      add('cheek', oval(4.1, 3.1, 5.2), 11.6, .15, side * 8.8);
      add('tooth', rod([18.2, -6.6, side * 6.9], [20.2, -1.7, side * 8.2], 1.6, .22));
      add('tooth', rod([18.8, -2.4, side * 3.8], [19.9, -5.0, side * 4.4], 1.1, .40));
      add('hair', rod([-8, 10, side * 9], [-13, 6, side * 14], 3.6, .35));
      add('hairLight', rod([-1, 12, side * 10], [-5, 7, side * 14], 2.1, .25));
    }
    add('skin', oval(5.1, 3.8, 4.9).rotateZ(-.28), 16.5, 1.6, -.55);
    add('shadow', oval(.9, 1.15, 1.25), 20.8, -.23, 2);
    add('shadow', oval(.9, 1.07, 1.32), 20.9, .08, -2.7);
    add('scar', rod([13.8, 11.6, 6.3], [16.4, 8.5, 7.8], .51, .33));
    add('hair', oval(12, 4.8, 10).rotateZ(.16), -4, 13, .15);
    add('hair', oval(5.5, 9, 10), -11, 7, 0);
    for (const [i, path] of [
      [[-4, 14, -5], [-8, 18.5, -7], [-13, 20, -8]],
      [[-1, 14, 0], [-4, 21.3, -1.5], [-10, 22, -3]],
      [[-5, 15, 3], [-9, 20, 5], [-15, 18, 7]],
      [[-8, 13, 8], [-13, 15, 10], [-17, 10, 12]],
      [[-11, 11, -7], [-17, 11, -8], [-19, 6, -6]],
    ].entries()) {
      add(i % 2 ? 'hairLight' : 'hair', rod(path[0], path[1], 3.25, 2));
      add(i % 2 ? 'hairLight' : 'hair', rod(path[1], path[2], 2.12, .17));
    }
    add('rust', loop(2.5, .58).rotateY(-.33), -1, -3, 15);
  });

  const arms = [-1, 1].map((side) => sculpt((add) => {
    add('skin', oval(14, 12.5, 13).rotateZ(.3), -1, -3, side * 5);
    add('skin', oval(13, 13.2, 12).rotateZ(.58), 6, -13, side * 11);
    add('cheek', oval(14, 10.1, 9.5).rotateZ(-.43), 15, -21, side * 14);
    add('leather', oval(11, 8.2, 9).rotateZ(.30), 16, -24, side * 14);
    add('stain', oval(8.7, 1.1, 5.1).rotateZ(.25), 18, -16, side * 14);
    add('skin', oval(8.3, 5.9, 8.2).rotateZ(.17), 24, -26, side * 15);
    add('cheek', oval(4.5, 4, 4.5).rotateZ(.3), 28, -23.6, side * 12);
    if (side === -1) {
      add('iron', oval(16.5, 9.2, 13.4).rotateX(-.43).rotateZ(-.24), -3, 6.2, -8.7);
      add('rust', oval(13.2, 5.8, 13).rotateX(-.49).rotateZ(.12), -4, 3, -10.3);
      const shoulder = polygon([[-14, 0], [-9, -6], [-1, -8], [10, -5], [14, -1], [11, 5], [4, 8], [-7, 5]]);
      add('blade', plate(shoulder, 2.45, .68).rotateX(-1.35).rotateZ(-.20), -5, 12.4, -12.6);
      add('edge', rod([8, 13.4, -15], [-3, 14.9, -20.6], .95, .76));
      add('edge', rod([-3, 14.9, -20.6], [-13.7, 12.3, -17.9], .76));
      for (const [x, y, z] of [[5, 13, -17], [-2, 14, -20], [-9, 13, -18]]) {
        add('edge', oval(1.15, 1.3, 1.15), x, y + 1.1, z);
      }
      for (const [x, y, z, shift] of [[1, 14, -14, 1.7], [-7, 15, -15, -2.6], [-14, 12, -13, -3.4]]) {
        add('blade', rod([x, y, z], [x + shift, y + 7.8, z - 3], 2.25, .24));
      }
      add('leather', rod([19, -25, -13], [34, -26, -19], 2.75, 2.5));
      add('rim', rod([18, -25, -13], [20, -25, -14], 3.25));
      const blade = polygon([
        [0, -2], [6, -4], [10, -7], [24, -7], [25, -5], [28, -7], [39, -5], [45, 0],
        [45, 11], [41, 18], [32, 20], [16, 18], [6, 13], [6, 5], [0, 3],
      ]);
      const hole = new T.Path();
      hole.absarc(36.8, 12, 3.35, 0, Math.PI * 2, true);
      blade.holes.push(hole);
      const mount = (geometry) => geometry.rotateX(-1.22).rotateY(.47).rotateZ(-.16).translate(31, -25, -17.8);
      add('blade', mount(plate(blade, 2.4, .69)));
      add('edge', mount(plate(polygon([[7, 12.4], [15, 17.6], [32, 19.8], [40.7, 17.6], [44.8, 10.3],
        [42.8, 8.1], [38, 14], [31.9, 16.1], [16.4, 14.8]]), .49, 0).translate(0, 0, 2.02)));
      add('stain', mount(plate(polygon([[11, 15], [16, 16.3], [21, 16.7], [22, 15], [27, 17.7],
        [32, 17.7], [28, 15.7], [26, 12.8], [23, 14.5], [19, 13.5], [18, 15]]), .29, 0).translate(0, 0, 2.32)));
    } else {
      armorLinks(add, [[9, -16, 18], [13, -16, 21.7], [18, -18, 22], [23, -21, 22], [26, -22.5, 20.5]],
        2.65);
      add('rust', box(6, 4, 5).rotateY(.32), 18, -18, 19);
    }
  }));

  const legs = [-1, 1].map((side) => sculpt((add) => {
    add('cloth', oval(13.4, 13, 12).rotateX(side * .18), -2, -8, side * 2);
    add('leather', oval(12, 11.2, 9.4).rotateZ(.17), 1, -17, side * 2);
    add('leather', oval(16.4, 6.45, 10).rotateY(side * .20), 8, -22.2, side * 4.7);
    add('shadow', oval(15.6, 2.2, 9.6).rotateY(side * .20), 8, -25.7, side * 4.5);
    add('thread', rod([9, -18, side * 1.1], [11, -18, side * 8], .58));
    add('rust', box(5.3, 3.3, 3.4).rotateY(side * -.2), 8, -18.4, side * 5);
  }));

  const flaps = [-1, 1].map((side) => sculpt((add) => {
    const panel = polygon([[1, 0], [20, 0], [19, 24], [14, 22], [10, 27], [7, 22], [2, 25], [-2, 14]]);
    const fold = (shape, depth, offset) => plate(shape, depth, .4)
      .rotateZ(side > 0 ? .08 : -.06).rotateY(Math.PI / 2 + side * .14).rotateZ(-.17)
      .translate(offset, 0, side * 3);
    add('leather', fold(panel, 1.35, 0));
    const stain = polygon([[3, 4], [9, 2], [13, 8], [14, 5], [18, 11], [14, 16], [14, 20],
      [10, 15], [8, 19], [8, 13], [4, 12]]);
    add('stain', fold(stain, .4, 1));
  }));

  return { torso, belly, head, arms, legs, flaps };
}

function joint(geometryParts, parent, x = 0, y = 0, z = 0) {
  const group = new T.Group();
  group.position.set(x, y, z);
  for (const [geometry, material] of geometryParts) {
    const mesh = new T.Mesh(geometry, material);
    mesh.castShadow = true;
    group.add(mesh);
  }
  parent.add(group);
  return group;
}

export function createPudgeActor(team) {
  if (!bodyMaterial.map && typeof document !== 'undefined') bodyMaterial.map = makeSurfaceAtlas();
  parts ??= buildParts();
  const root = new T.Group();
  root.name = 'Pudge · arena butcher';
  const body = joint(parts.torso, root);
  const belly = joint(parts.belly, body);
  const head = joint(parts.head, body, 23, 72.5, 0);
  const sides = [-1, 1];
  const arms = sides.map((side, i) => joint(parts.arms[i], body, 0, 64 + i * 1.8, side * 25));
  const legs = sides.map((side, i) => joint(parts.legs[i], root, -8, 27, side * 13));
  const flaps = sides.map((side, i) => {
    const flap = joint(parts.flaps[i], body, 29, 33, side < 0 ? -3 : 3);
    flap.rotation.x = Math.PI;
    if (side < 0) flap.scale.z = -1;
    return flap;
  });

  const hookHand = joint([], arms[1], 28, -27, 17);
  const heldHook = new T.Mesh(createHookGeometry(), pudgeHookMaterial);
  heldHook.rotation.set(-.12, -.77, -.12);
  heldHook.castShadow = true;
  hookHand.add(heldHook);
  const ring = new T.Mesh(ringShape, rings[team]);
  ring.position.y = 1.2;
  ring.name = 'Faction ring';
  root.add(ring);
  root.userData.ownedGeometry = heldHook.geometry;
  root.userData.rig = { pudge: true, body, belly, head, legs, arms, flaps, heldHook, hookHand };
  return root;
}

export function animatePudge(rig, unit, time, speed, stride, attack) {
  const step = Math.sin(stride * .67);
  const breath = Math.sin(time * 2.5);
  const hookAge = Math.max(0, time - (unit.hookLaunchedAt ?? -Infinity));
  const launch = hookAge < .12 ? Math.sin(hookAge / .12 * Math.PI / 2) : Math.max(0, 1 - (hookAge - .12) * 3.5);
  const preparation = time - (unit.hookPreparingAt ?? -Infinity);
  const drawHook = preparation >= 0 && preparation < .34 ? Math.min(1, preparation / .18) : 0;
  const biting = unit.casting?.kind === 'dismember';
  const bite = biting ? .52 + Math.sin(time * 21) * .32 : 0;
  rig.body.rotation.x = step * speed * .09 + bite * .10;
  rig.body.rotation.z = -.07 * speed - bite * .21 + breath * .013;
  rig.body.position.y = Math.abs(step) * speed * 2.8 + breath * .38;
  rig.belly.scale.set(1 + breath * .012, 1 + breath * .012, 1 + breath * .021);
  rig.belly.position.x = step * speed * .64;
  rig.head.rotation.z = bite * -.12 + breath * .015;
  rig.legs[0].rotation.z = speed * step * .69;
  rig.legs[1].rotation.z = -rig.legs[0].rotation.z;
  rig.flaps[0].rotation.z = step * speed * .19;
  rig.flaps[1].rotation.z = -step * speed * .22;
  rig.arms[0].rotation.z = .08 + step * speed * .33 - 1.68 * attack + bite * 1.07;
  rig.arms[0].rotation.y = .10 - attack * .82 + bite * .32;
  rig.arms[1].rotation.z = -.08 - step * speed * .32 - .65 * drawHook + 1.47 * launch + bite * 1.16;
  rig.arms[1].rotation.x = -.20 - launch * .49 - bite * .30;
  rig.heldHook.visible = !unit.hookInFlight;
}
