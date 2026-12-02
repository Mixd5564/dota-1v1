import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const palette = {
  hide: 0x879a73, flesh: 0xa39e7a, leather: 0x50342b, seam: 0xd1bb93,
  iron: 0x626e76, edge: 0xc3d0c8, cloth: 0x442d28, rust: 0x732f39, hair: 0x262b32,
  copper: 0xaa7545, glass: 0xd9b027,
};
const materials = Object.fromEntries(Object.entries(palette).map(([name, color]) => [name,
  new T.MeshStandardMaterial({ color, roughness: name === 'edge' ? .34 : .83,
    metalness: ['iron', 'edge', 'copper'].includes(name) ? .56 : 0 })]));
const oval = (x, y, z) => new T.SphereGeometry(1, 10, 7).scale(x, y, z);
const block = (x, y, z) => new T.BoxGeometry(x, y, z);
const segment = ([x, y, z], end, thickness) => {
  const delta = new T.Vector3(end[0] - x, end[1] - y, end[2] - z);
  const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.clone().normalize());
  return new T.CylinderGeometry(thickness, thickness, delta.length(), 5)
    .applyQuaternion(rotation).translate(x + delta.x / 2, y + delta.y / 2, z + delta.z / 2);
};

function sculpt(group, describe) {
  const parts = new Map();
  describe((type, geometry, x = 0, y = 0, z = 0) => {
    if (!parts.has(type)) parts.set(type, []);
    parts.get(type).push(geometry.translate(x, y, z));
  });
  for (const [type, geometries] of parts) {
    const geometry = mergeGeometries(geometries);
    for (const shape of geometries) shape.dispose();
    const mesh = new T.Mesh(geometry, materials[type]);
    mesh.castShadow = true;
    group.add(mesh);
  }
}

export function createHookGeometry() {
  const curve = new T.CatmullRomCurve3([
    [-10, 0, 0], [1, 0, 0], [10, 0, 2], [12, 0, 9], [9, 0, 14], [3, 0, 13], [1, 0, 9],
  ].map(([x, y, z]) => new T.Vector3(x, y, z)));
  return new T.TubeGeometry(curve, 13, 1.65, 6);
}

export function createPudgeActor(team) {
  const root = new T.Group();
  root.name = 'Pudge · arena butcher';
  const body = new T.Group();
  root.add(body);
  sculpt(body, (add) => {
    add('hide', oval(24, 27, 24), 0, 51);
    add('flesh', oval(21, 17, 22), 6, 43);
    // The asymmetric harness and welded mask give the arena model a distinct silhouette.
    add('leather', block(4, 27, 30).rotateX(-.11).rotateZ(.23), 25, 30, 2);
    add('rust', oval(.8, 4, 4), 27.4, 25, -5);
    add('rust', oval(1, 6, 2.4), 26.4, 32, 7);
    add('cloth', block(4, 38, 6).rotateX(-.53), 22, 56, -10);
    add('copper', block(5, 6, 6), 25, 47, -5);
    add('rust', segment([25, 48, -12], [25, 60, 2], .9));
    for (let i = 0; i < 6; i++) {
      const z = -12 + i * 2.5;
      add('seam', segment([25.5, 46 + i * 2, z + 1.5], [25.5, 51 + i * 2, z - 1.5], .48));
    }
    add('flesh', oval(13, 13, 14), 10, 78);
    add('hair', oval(11, 6, 9), 4, 89);
    add('hair', oval(6, 5, 6), -6, 92);
    add('iron', block(5, 12, 20).rotateZ(-.13), 21, 75);
    add('copper', block(4, 5, 23), 22, 82);
    add('glass', oval(1.7, 1.6, 2.9), 25, 83, 5);
    add('glass', oval(1.7, 1.6, 2.9), 25, 83, -5);
    for (const z of [-5, 0, 5]) add('edge', block(1.3, 1.6, 1.3), 24, 73, z);
  });

  const legs = [-1, 1].map((side) => {
    const leg = new T.Group();
    leg.position.set(-3, 26, side * 12);
    root.add(leg);
    sculpt(leg, (add) => {
      add('cloth', oval(9, 13, 8), 0, -9);
      add('leather', block(16, 11, 14), 2, -20);
      add('copper', block(3, 6, 11), 9, -18);
    });
    return leg;
  });

  const arms = [-1, 1].map((side) => {
    const arm = new T.Group();
    arm.position.set(1, 63, side * 22);
    body.add(arm);
    sculpt(arm, (add) => {
      add('hide', oval(10, 12, 10), 0, -5, side * 4);
      add('flesh', oval(8, 13, 7).rotateZ(.45), 6, -19, side * 5);
      add('leather', oval(8, 4, 8), 11, -22, side * 5);
      add('flesh', oval(7, 5, 6), 14, -27, side * 5);
      if (side === -1) {
        add('iron', oval(14, 7, 12).rotateX(-.27), 0, 4, side * 6);
        add('copper', block(15, 2, 4).rotateX(-.24), 0, 9, side * 7);
      }
    });
    return arm;
  });
  const blade = new T.Shape();
  blade.moveTo(0, 0); blade.lineTo(31, 1); blade.quadraticCurveTo(40, 4, 34, 13);
  blade.quadraticCurveTo(22, 20, 2, 12); blade.closePath();
  const cleaver = new T.Mesh(new T.ExtrudeGeometry(blade, { depth: 2, bevelEnabled: false }), materials.edge);
  cleaver.position.set(16, -33, -5);
  cleaver.rotation.z = -.35;
  cleaver.castShadow = true;
  arms[0].add(cleaver);

  const hookHand = new T.Group();
  hookHand.position.set(19, -29, 5);
  arms[1].add(hookHand);
  const heldHook = new T.Mesh(createHookGeometry(), materials.iron);
  heldHook.rotation.x = Math.PI * .52;
  heldHook.castShadow = true;
  hookHand.add(heldHook);
  const ring = new T.Mesh(new T.TorusGeometry(32, 1.25, 6, 32),
    new T.MeshBasicMaterial({ color: team === 'radiant' ? 0x8feaab : 0xea7a6b }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 1.2;
  ring.name = 'Faction ring';
  root.add(ring);
  root.userData.rig = { pudge: true, body, legs, arms, heldHook, hookHand };
  return root;
}

export function animatePudge(rig, unit, time, speed, stride, attack) {
  const step = Math.sin(stride * .7);
  const launch = Math.max(0, 1 - (time - (unit.hookLaunchedAt ?? -Infinity)) * 3);
  const bite = unit.casting?.kind === 'dismember' ? .65 + Math.sin(time * 21) * .28 : 0;
  rig.body.rotation.x = step * speed * .09 + bite * .10;
  rig.body.rotation.z = -.07 * speed - bite * .21;
  rig.body.position.y = Math.abs(step) * speed * 2.8;
  rig.legs[0].rotation.z = speed * step * .69;
  rig.legs[1].rotation.z = -rig.legs[0].rotation.z;
  rig.arms[0].rotation.z = .08 + step * speed * .38 - 1.6 * attack + bite * 1.18;
  rig.arms[0].rotation.y = .10 - attack * .82;
  rig.arms[1].rotation.z = -.08 - step * speed * .35 + 1.62 * launch + bite * 1.22;
  rig.arms[1].rotation.x = -.20 - launch * .49 - bite * .30;
  rig.heldHook.visible = !unit.hookInFlight;
}
