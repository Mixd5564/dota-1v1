import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD } from '../engine/config.js';
import { worldToLane } from '../engine/map.js';
import { canPlantTree, PLANTED_RADIUS } from '../engine/trees.js';
import { isPointVisible } from '../engine/vision.js';
import { createEnvironmentLayout, createSceneryLayout, forestCanopy } from './environmentLayout.js';
import { terrainHeight } from './coords.js';
import { makeSurfaceTextures } from './terrainTextures.js';

function painted(geometry, color) {
  if (geometry.index) {
    const expanded = geometry.toNonIndexed();
    geometry.dispose();
    geometry = expanded;
  }
  const rgb = new T.Color(color);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  return geometry;
}

function solid(parts) {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function timber(base, tip, radius, color) {
  const from = new T.Vector3(...base), to = new T.Vector3(...tip);
  const vector = to.sub(from);
  const center = from.addScaledVector(vector, .5);
  const tilt = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), vector.clone().normalize());
  const geometry = new T.CylinderGeometry(radius * .35, radius, vector.length(), 5);
  geometry.applyQuaternion(tilt).translate(center.x, center.y, center.z);
  return painted(geometry, color);
}

const cone = (r, h, y, color) => painted(new T.ConeGeometry(r, h, 6).translate(0, y, 0), color);
const boulder = (x, y, z, sx, sy, sz, color) => painted(
  new T.DodecahedronGeometry(1).scale(sx, sy, sz).translate(x, y, z), color,
);

function rock(team) {
  if (team === 'radiant') return solid([
    boulder(0, .44, 0, .95, .55, .8, 0x6e765a),
    boulder(.1, .72, -.06, .66, .25, .53, 0x849a49),
  ]);
  return solid([
    painted(new T.CylinderGeometry(.35, .65, .95, 5).rotateZ(.32).translate(.16, .43, 0), 0x44454e),
    painted(new T.CylinderGeometry(.22, .38, .65, 5).rotateZ(-.42).translate(-.36, .29, .18), 0x57505b),
  ]);
}

function newCanopy(kind, detail) {
  const ash = kind === 'twistedAsh' || kind === 'cinderFir';
  const fir = kind === 'emeraldFir' || kind === 'cinderFir';
  const bark = ash ? 0x483642 : 0x6c4a31;
  const trunk = timber([0, 0, 0], fir ? [.035, .96, .07] : [.21, .71, -.07], fir ? .14 : .27, bark);
  if (fir) {
    const greens = ash ? [0x303141, 0x474454, 0x575361, 0x71636c] : [0x154638, 0x216551, 0x358473, 0x6d9d65];
    const heights = detail === 0 ? [.37, .65, .90] : [.30, .49, .69, .89];
    return solid([trunk, ...heights.map((height, index) => {
      const crown = new T.ConeGeometry(.94 - index * (detail ? .175 : .24), .47 - index * .026, detail > 1 ? 7 : 5);
      return painted(crown.rotateY(index * .62).rotateZ(.055 * (index % 2 ? -1 : 1))
        .translate(index * .032, height, .025 * index), greens[index]);
    }), ...(detail > 1 ? [timber([0, .54, 0], [-.61, .48, .23], .043, bark)] : [])]);
  }
  const crown = ash ? [0x413041, 0x67414a, 0x523c4f] : [0x31543d, 0x5d823e, 0x839b54];
  const parts = [trunk, timber([0, .03, 0], [-.48, .02, .25], .12, bark),
    timber([0, .32, 0], [-.62, .68, .25], .15, bark),
    timber([.20, .58, -.05], [.69, .86, -.24], .11, bark),
    boulder(-.42, .69, .27, ash ? .29 : .59, .25, ash ? .28 : .55, crown[0]),
    boulder(.47, .83, -.2, ash ? .31 : .67, .27, ash ? .29 : .52, crown[1])];
  if (!ash) parts.push(boulder(-.06, .91, -.31, .56, .28, .54, crown[2]));
  if (detail) parts.push(timber([-.36, .51, .16], [-.70, .91, .21], .066, bark),
    timber([.18, .64, -.08], [.25, 1.05, .24], .08, bark),
    boulder(.15, .95, .18, ash ? .19 : .47, .20, ash ? .19 : .43, crown[2]));
  if (detail === 2) parts.push(timber([0, .07, 0], [.51, .024, -.36], .17, bark),
    boulder(.32, .081, -.13, .15, .08, .27, ash ? 0xa6463e : 0x769252));
  return solid(parts);
}

function tree(kind, detailed = false) {
  const roots = detailed
    ? [timber([0, .04, 0], [.45, .012, .29], .1, 0x59483c),
      timber([-.01, .05, 0], [-.43, .013, .37], .09, 0x675341)] : [];
  if (kind === 'pine') return solid([
    ...roots,
    timber([0, 0, 0], [0, .9, 0], .18, 0x77523a),
    cone(.96, .44, .36, 0x245243), cone(.82, .46, .51, 0x347154),
    cone(.65, .49, .66, 0x508651), cone(.42, .38, .84, 0x88aa63),
    ...(detailed ? [cone(.29, .33, .95, 0x8db16b),
      timber([0, .36, 0], [-.76, .28, -.16], .056, 0x527953)] : []),
  ]);
  if (kind === 'grove') return solid([
    ...roots,
    timber([0, 0, 0], [.1, .83, 0], .18, 0x6d5038),
    boulder(0, .75, 0, .76, .28, .68, 0x8eae56),
    boulder(.5, .62, -.05, .42, .25, .56, 0x4b8a51),
    boulder(-.46, .62, .18, .44, .24, .5, 0x326b47),
    boulder(.18, .92, .19, .45, .19, .41, 0x9dbb72),
    boulder(-.14, .58, -.47, .52, .23, .41, 0x608952),
    ...(detailed ? [boulder(.47, .81, .02, .44, .17, .32, 0x85a555),
      boulder(-.35, .78, -.32, .39, .2, .4, 0x769454),
      timber([0, .35, 0], [.53, .59, -.35], .09, 0x826455)] : []),
  ]);
  if (kind === 'charredPine') return solid([
    ...roots,
    timber([0, 0, 0], [.05, .96, 0], .2, 0x4c3b38),
    cone(.78, .36, .42, 0x302d37), cone(.61, .38, .59, 0x494150), cone(.34, .34, .8, 0x716073),
    timber([0, .45, 0], [.65, .64, -.32], .076, 0x775d5d),
    ...(detailed ? [timber([.04, .27, 0], [-.63, .49, .36], .085, 0x614650),
      timber([-.34, .4, .22], [-.54, .62, .45], .045, 0x82636a)] : []),
  ]);
  if (kind === 'planted') return solid([
    timber([0, 0, 0], [.08, .9, 0], .18, 0x837047),
    boulder(-.24, .69, .1, .61, .28, .54, 0x198b52),
    boulder(.4, .67, -.09, .49, .24, .52, 0x2fb871),
    boulder(.02, .87, .04, .52, .23, .53, 0x65ce72),
  ]);
  return solid([
    ...roots,
    timber([0, 0, 0], [.13, .97, 0], .19, 0x51434d),
    timber([.02, .28, 0], [-.71, .73, -.25], .11, 0x53424d),
    timber([.13, .56, 0], [.72, .89, .2], .1, 0x66505d),
    timber([-.39, .52, -.12], [-.62, .84, -.06], .065, 0x77636a),
    timber([.12, .43, .01], [.5, .64, -.65], .095, 0x584853),
    timber([.43, .66, .13], [.59, .93, .26], .054, 0x805b64),
    timber([-.34, .59, -.2], [-.62, .63, -.46], .045, 0x624950),
    ...(detailed ? [timber([.13, .86, 0], [-.19, 1.15, -.17], .045, 0x82606f),
      timber([.38, .59, -.45], [.63, .78, -.7], .04, 0x916770)] : []),
  ]);
}

function lowTree(kind) {
  if (kind === 'pine' || kind === 'charredPine') {
    const green = kind === 'pine';
    return solid([
      painted(new T.CylinderGeometry(.10, .16, .6, 4).translate(0, .3, 0), green ? 0x705238 : 0x46363a),
      cone(.91, .61, .44, green ? 0x417456 : 0x37313c),
      cone(.54, .62, .75, green ? 0x6c9a50 : 0x56434f),
      cone(.36, .44, .99, green ? 0x91ab5d : 0x615059),
    ]);
  }
  if (kind === 'grove') return solid([
    painted(new T.CylinderGeometry(.11, .16, .68, 4).translate(0, .34, 0), 0x735640),
    painted(new T.IcosahedronGeometry(1).scale(.98, .36, .86).translate(0, .65, 0), 0x4c7f51),
    painted(new T.IcosahedronGeometry(1).scale(.49, .24, .45).translate(-.48, .68, .2), 0x659456),
    painted(new T.IcosahedronGeometry(1).scale(.58, .26, .49).translate(.13, .86, -.08), 0x85a758),
  ]);
  return solid([
    timber([0, 0, 0], [.12, 1, 0], .17, 0x53434e),
    timber([0, .32, 0], [-.72, .79, -.35], .12, 0x5f4b51),
    timber([.08, .42, 0], [.75, .87, .35], .105, 0x785760),
    timber([.35, .63, .18], [.54, .95, .19], .06, 0x5f4b51),
  ]);
}

function lantern(dark) {
  const stone = dark ? 0x43353d : 0xb9a481;
  const cap = dark ? 0x815041 : 0xd4be89;
  return solid([
    painted(new T.CylinderGeometry(.59, .79, .15, 6).translate(0, .075, 0), stone),
    painted(new T.CylinderGeometry(.47, .56, .54, 6).translate(0, .42, 0), stone),
    painted(new T.CylinderGeometry(.71, .46, .16, 6).translate(0, .75, 0), cap),
  ]);
}

function fissure() {
  const points = [[-.88, .02], [-.44, -.2], [-.17, .08], [.24, -.1], [.8, .31]];
  const strips = [];
  for (let i = 1; i < points.length; i++) {
    const [x1, z1] = points[i - 1], [x2, z2] = points[i];
    const geometry = new T.BoxGeometry(Math.hypot(x2 - x1, z2 - z1) + .05, .1, .055)
      .rotateY(-Math.atan2(z2 - z1, x2 - x1)).translate((x1 + x2) / 2, .45, (z1 + z2) / 2);
    strips.push(painted(geometry, i % 2 ? 0xf36b27 : 0xb7381d));
  }
  return solid(strips);
}

function decorationGeometry(kind, team) {
  switch (kind) {
    case 'mossRock': case 'basalt': return rock(team);
    case 'lantern': case 'brazier': return lantern(team === 'dire');
    case 'fissure': return fissure();
    case 'tuft': return solid([
      timber([0, 0, 0], [-.58, .68, 0], .1, 0x87924a),
      timber([.2, 0, .2], [.28, .96, -.23], .09, 0xa4a154),
      timber([-.2, 0, .2], [.14, .72, .7], .09, 0x72884e),
    ]);
    default: {
      const [dark, light] = team === 'radiant' ? [0x49664a, 0x7e9346] : [0x564752, 0x75616e];
      return solid([boulder(-.32, .4, 0, .62, .44, .62, dark), boulder(.33, .49, .13, .58, .5, .56, light)]);
    }
  }
}

function sceneryGeometry(kind, team) {
  const dark = team === 'dire';
  const stone = dark ? 0x68606e : 0x9ca186;
  const bright = dark ? 0xff743b : 0xffd18a;
  const column = (top, bottom, height, y, color, sides = 8) =>
    painted(new T.CylinderGeometry(top, bottom, height, sides).translate(0, y, 0), color);
  const ring = (radius, thickness, y, color) =>
    painted(new T.TorusGeometry(radius, thickness, 4, 24).rotateX(-Math.PI / 2).translate(0, y, 0), color);
  switch (kind) {
    case 'watchstone':
      return solid([column(.68, .92, .17, .08, stone, 6), column(.38, .51, .68, .42, stone, 5),
        column(.66, .32, .15, .83, dark ? 0x72525e : 0xc3b489, 6), ring(.38, .034, .9, bright),
        boulder(.10, 1.01, 0, .14, .18, .14, dark ? 0xd35046 : 0x9fe0a2)]);
    case 'forestFloor':
      return solid([timber([-.76, .2, -.43], [.71, .14, -.13], .25, 0x735031),
        boulder(-.18, .28, -.16, .43, .22, .31, 0x698146),
        ...[-.58, .38, .63].flatMap((x, i) => [
          painted(new T.CylinderGeometry(.055, .074, .36 + i * .06, 5).translate(x, .18, .36 - x * .25), 0xb9ac80),
          boulder(x, .43 + i * .06, .36 - x * .25, .16, .11, .16, i % 2 ? 0xe7bd65 : 0xb86c50),
        ])]);
    case 'crypt':
      return solid([boulder(-.4, .11, 0, .49, .15, .34, 0x5b4a56),
        timber([-.8, .06, -.46], [.52, .25, -.18], .14, 0x513842),
        boulder(.22, .21, .41, .24, .26, .21, 0xc2a892),
        boulder(.32, .22, .56, .12, .09, .12, 0x362b3b),
        boulder(-.39, .53, .16, .19, .56, .22, 0xb84a4c)]);
    case 'shoreLife':
      return solid([painted(new T.CircleGeometry(.7, 7).rotateX(-Math.PI / 2).translate(0, .08, 0), 0x417747),
        boulder(.20, .12, -.09, .20, .09, .21, 0xd098ad),
        ...[0, .32, .62].map((x, i) => timber([x, -.01, -.36], [x + .10, .45 + i * .2, -.4], .047, 0x898151))]);
    case 'slagPool':
      return solid([boulder(-.22, .12, 0, .70, .22, .63, 0x4c3f4b),
        boulder(.40, .15, -.31, .43, .31, .4, 0x6f535e), boulder(.28, .15, .37, .22, .27, .19, 0xa84547)]);
    case 'shore':
      return solid([boulder(.15, .12, 0, .72, .44, .68, stone), boulder(-.52, .1, -.2, .28, .23, .52, 0x536457)]);
    case 'ruin':
      return solid([column(.8, .97, .15, .075, stone), column(.47, .56, .64, .45, stone, 6),
        column(.54, .61, .095, .72, 0xc3b194), boulder(.49, .19, -.22, .45, .19, .48, 0x667c49),
        boulder(-.12, .91, .03, .5, .15, .38, 0xa39c81), ring(.53, .032, .37, 0xbfb397)]);
    case 'banner': {
      const cloth = dark ? 0x561f38 : 0x435f46;
      const emblem = dark ? 0xe4774c : 0xead194;
      return solid([column(.26, .48, .1, .05, stone),
        timber([-.6, 0, 0], [-.6, 1.04, .02], .064, stone),
        timber([-.70, .91, 0], [.77, .91, 0], .044, stone),
        painted(new T.BoxGeometry(1.11, .46, .06).translate(.01, .66, 0), cloth),
        painted(new T.BoxGeometry(.78, .21, .055).rotateZ(.27).translate(.1, .44, .006), cloth),
        painted(new T.BoxGeometry(.26, .13, .072).rotateZ(.45).translate(.05, .69, 0), emblem),
        painted(new T.BoxGeometry(.1, .25, .075).rotateZ(-.35).translate(.05, .68, 0), emblem)]);
    }
    case 'obsidian':
      return solid([boulder(0, .11, 0, .82, .22, .75, 0x4b444f),
        painted(new T.ConeGeometry(.42, .94, 5).rotateZ(.39).translate(-.14, .49, 0), 0x423e57),
        painted(new T.ConeGeometry(.32, .78, 4).rotateZ(-.44).translate(.41, .40, .12), 0x756077),
        painted(new T.ConeGeometry(.09, .54, 4).rotateZ(-.44).translate(.45, .43, .32), bright)]);
    case 'runeSlab':
      return solid([boulder(0, .3, 0, .92, .48, .75, 0x59505d),
        timber([-.42, .73, -.29], [.24, .81, .03], .058, bright),
        timber([.21, .8, .02], [-.1, .77, .4], .065, 0xd94e36)]);
    case 'roots':
      return solid([timber([-.88, .04, 0], [-.17, .48, .22], .22, 0x5c4448),
        timber([-.22, .47, .24], [.65, .03, -.34], .18, 0x6a4f54),
        timber([-.22, .39, .17], [.5, .03, .71], .16, 0x493940)]);
    case 'fern': case 'flowers': {
      const leaves = [];
      for (let leaf = 0; leaf < 7; leaf++) {
        const x = Math.cos(leaf * .9) * .81, z = Math.sin(leaf * .9) * .75;
        const y = .4 + Math.sin(leaf * 2.4) * .24;
        leaves.push(timber([0, 0, 0], [x, y, z], .08, 0x677c3d));
        leaves.push(boulder(x * .74, y, z * .72, .24, .16, .19,
          kind === 'flowers' ? (leaf % 2 ? 0xe6bc73 : 0xd6c6bf) : (leaf % 2 ? 0x809e51 : 0x527b46)));
      }
      return solid(leaves);
    }
    case 'campfire':
      return solid(Array.from({ length: 8 }, (_, i) =>
        boulder(.68 * Math.cos(i * .785), .13, .68 * Math.sin(i * .785), .24, .23, .21, stone))
        .concat([timber([-.5, .05, -.4], [.47, .23, .2], .16, 0x5f3b30),
          timber([.28, .06, -.46], [-.33, .24, .5], .17, 0x6f4a35)]));
    case 'flame':
      return solid([painted(new T.OctahedronGeometry(1).scale(.32, .44, .34).translate(0, .48, 0), 0xff9a4f),
        painted(new T.OctahedronGeometry(1).scale(.18, .4, .17).translate(.12, .62, -.08), 0xffdc7b)]);
    case 'ritual':
      return solid([column(.91, 1, .13, .08, stone, 9), ring(.7, .049, .18, bright),
        ring(.56, .021, .19, 0xb34240), column(.28, .42, .38, .34, 0x5b4555, 5)]);
    case 'bone':
      return solid([timber([-.63, .07, 0], [.5, .21, .26], .14, 0xb19d83),
        boulder(-.57, .15, 0, .2, .18, .23, 0xc7b394), boulder(.53, .2, .28, .19, .17, .22, 0xc7b394)]);
    case 'runePlinth':
      return solid([column(.76, 1, .4, .09, stone, 8), column(.66, .76, .26, .37, stone, 8),
        ring(.64, .029, .52, dark ? 0x5395ac : 0x6ab7ab), ring(.46, .015, .52, dark ? 0x847aa9 : 0xa6c8b3),
        ...Array.from({ length: 8 }, (_, i) => {
          const angle = i * Math.PI / 4;
          return boulder(Math.cos(angle) * .79, .29, Math.sin(angle) * .79, .12, .17, .12, bright);
        })]);
    case 'motes':
      return solid(Array.from({ length: 7 }, (_, i) => boulder(Math.sin(i * 5.53) * .82, (i + 1) / 8,
        Math.cos(i * 3.17) * .79, .023, .023, .023, dark ? 0xef8055 : 0xe7ee7d)));
    default: return decorationGeometry(kind, team);
  }
}

function material(visibility, clock, glowing = false, bark = null, motes = false) {
  const mat = new T.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: .9, map: bark,
    emissive: glowing ? 0xff6c22 : 0,
    emissiveIntensity: glowing ? .36 : 0,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.propMask = { value: visibility };
    shader.uniforms.propTime = clock;
    shader.vertexShader = 'uniform float propTime; varying vec2 propUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      ${motes ? 'transformed.y += sin(propTime*1.6 + position.y*35.)*.14; transformed.x += cos(propTime*.9 + position.x*5.)*.18;' : ''}
      vec4 prop = modelMatrix * instanceMatrix * vec4(position, 1.);
      propUv = vec2(prop.x / ${WORLD.width}., 1. - prop.z / ${WORLD.height}.);
    `);
    shader.fragmentShader = 'uniform sampler2D propMask; uniform float propTime; varying vec2 propUv;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', `
        #include <opaque_fragment>
        float shade = texture2D(propMask, propUv).a;
        ${glowing ? 'gl_FragColor.rgb *= .86 + .14 * sin(propTime * 6. + (propUv.x + propUv.y) * 123.);' : ''}
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * vec3(.08,.13,.23) + vec3(.008,.013,.025), shade);
      `);
  };
  mat.customProgramCacheKey = () => motes ? 'environment-motes' : glowing ? 'environment-glow' : 'environment';
  return mat;
}

export function createEnvironment(scene, visibility) {
  const layout = createEnvironmentLayout();
  const scenery = createSceneryLayout();
  const primary = new T.Group(), secondary = new T.Group(), landmarks = new T.Group(), accents = new T.Group();
  primary.name = 'Primary scenery';
  secondary.name = 'Secondary scenery';
  landmarks.name = 'Scenery details';
  accents.name = 'High scenery details';
  accents.visible = false;
  scene.add(primary, secondary, landmarks, accents);
  const pose = new T.Object3D(), clock = { value: 0 };
  const stone = material(visibility, clock);
  const glow = material(visibility, clock, true);
  const drifting = material(visibility, clock, true, null, true);
  const bark = visibility.image?.ownerDocument ? makeSurfaceTextures(visibility.image.ownerDocument, 'bark').map : null;
  const forestSurface = material(visibility, clock, false, bark);

  function batch(group, entries, geometry, surface, shadows, dynamic = false) {
    const mesh = new T.InstancedMesh(geometry, surface, entries.length);
    mesh.name = entries[0].kind;
    if (dynamic) mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    entries.forEach((entry, index) => {
      pose.position.set(entry.x, entry.elevation ?? terrainHeight(entry.x, entry.y), entry.y);
      pose.rotation.y = entry.angle;
      pose.scale.set(entry.radius, entry.height, entry.radius);
      pose.updateMatrix();
      mesh.setMatrixAt(index, pose.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = shadows;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  }

  for (const [tier, group] of [['primary', primary], ['secondary', secondary]]) {
    const families = new Map();
    for (const entry of layout[tier]) {
      const key = entry.team + '/' + entry.kind;
      if (!families.has(key)) families.set(key, []);
      families.get(key).push(entry);
    }
    for (const entries of families.values()) {
      const { kind, team } = entries[0];
      batch(group, entries, decorationGeometry(kind, team), kind === 'fissure' ? glow : stone, kind !== 'fissure');
      if (kind === 'lantern' || kind === 'brazier') {
        const color = team === 'radiant' ? 0xffd87c : 0xff772b;
        const flame = painted(new T.OctahedronGeometry(1).scale(.28, .135, .28).translate(0, .865, 0), color);
        batch(group, entries, flame, glow, false);
      }
    }
  }

  const families = new Map();
  for (const entry of scenery) {
    const key = [entry.team, entry.kind, entry.detail].join('/');
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(entry);
  }
  for (const entries of families.values()) {
    const { kind, team, detail } = entries[0];
    const group = detail === 'high' ? accents : detail === 'low' ? primary : landmarks;
    const mat = kind === 'motes' ? drifting : ['runeSlab', 'runePlinth', 'ritual', 'watchstone'].includes(kind) ? glow : stone;
    batch(group, entries, sceneryGeometry(kind, team), mat, false);
    if (['campfire', 'lantern', 'brazier'].includes(kind)) batch(group, entries, sceneryGeometry('flame', team), glow, false);
  }

  const forest = new Map(), planted = [];
  const treeBatches = [], treeGeometries = new Map();
  const stump = solid([
    painted(new T.CylinderGeometry(.28, .42, .24, 7).translate(0, .12, 0), 0x574038),
    painted(new T.CylinderGeometry(.25, .25, .02, 7).translate(0, .245, 0), 0xcf9d68),
  ]);
  const plantGeometry = tree('planted');
  const plantMaterial = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .8 });
  const ghostMaterial = new T.MeshBasicMaterial({ color: 0x70ffae, transparent: true, opacity: .46, depthWrite: false });
  const rootGeometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const rootMaterial = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 rootUv;
      void main() {
        rootUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 rootUv;
      void main() {
        float glow = 1. - smoothstep(.08, .5, length(rootUv - .5));
        gl_FragColor = vec4(.96, .72, .29, glow * glow * .54);
      }
    `,
  });
  const ghost = new T.Mesh(plantGeometry, ghostMaterial);
  ghost.name = 'Iron Branch preview';
  ghost.visible = false;
  scene.add(ghost);
  const highlight = new T.Mesh(new T.RingGeometry(.9, 1, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x8fff94, transparent: true, opacity: .9, depthWrite: false }));
  highlight.name = 'Tango target';
  highlight.visible = false;
  scene.add(highlight);
  const highlightTint = new T.Color(1.13, 1.55, 1.12);
  let registry, highlighted, revision, detail = 1;

  function writeTree(mesh, index, entry, shown) {
    pose.position.set(entry.x, terrainHeight(entry.x, entry.y), entry.y);
    pose.rotation.y = entry.angle;
    pose.scale.set(entry.radius, entry.height, entry.radius).multiplyScalar(shown ? 1 : 0);
    pose.updateMatrix();
    mesh.setMatrixAt(index, pose.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  function initializeForest(trees) {
    const variants = new Map();
    for (const tree of trees) {
      if (tree.isPlanted) continue;
      const { along, across } = worldToLane(tree.x, tree.y);
      const kind = forestCanopy(tree);
      const sector = [kind, Math.floor(along / 960), Math.sign(across)].join('/');
      if (!variants.has(sector)) variants.set(sector, []);
      const variation = .5 + .5 * Math.sin(tree.x * .27 + tree.y * .48);
      variants.get(sector).push({
        ...tree, kind, source: tree, radius: tree.radius * 2.15,
        height: tree.radius * (kind.endsWith('Fir') ? 4.65 : kind === 'oldOak' ? 3.93 : 3.50) * (.84 + .33 * variation),
        angle: (tree.x + tree.y * 1.63) % (2 * Math.PI),
        tint: new T.Color(.85 + .15 * variation, .90 + .16 * variation, .89 + .12 * variation),
      });
    }
    for (const entries of variants.values()) {
      const { kind } = entries[0];
      if (!treeGeometries.has(kind)) treeGeometries.set(kind, ['pine', 'ashTree'].includes(kind)
        ? [lowTree(kind), tree(kind), tree(kind, true)] : [0, 1, 2].map((level) => newCanopy(kind, level)));
      const geometries = treeGeometries.get(kind);
      const crown = batch(primary, entries, geometries[detail], forestSurface, true, true);
      crown.castShadow = detail === 2;
      treeBatches.push({ crown, geometries });
      const stumps = batch(primary, entries, stump, forestSurface, true, true);
      stumps.name = kind + ' stumps';
      stumps.visible = false;
      stumps.userData.cutCount = 0;
      entries.forEach((entry, index) => {
        crown.setColorAt(index, entry.tint);
        writeTree(stumps, index, entry, false);
        forest.set(entry.id, { crown, stumps, index, entry, alive: true });
      });
      crown.instanceColor.setUsage(T.DynamicDrawUsage);
    }
  }

  function updateForest(state, target) {
    if (!forest.size) initializeForest(state.trees);
    const changed = state.trees !== registry || state.treeRevision === undefined || state.treeRevision !== revision;
    if (state.trees !== registry) {
      registry = state.trees;
      for (const tree of registry) {
        const record = forest.get(tree.id);
        if (record) record.entry.source = tree;
      }
    }
    revision = state.treeRevision;
    if (changed) for (const record of forest.values()) {
      const { crown, stumps, index, entry } = record;
      if (record.alive === entry.source.alive) continue;
      record.alive = entry.source.alive;
      writeTree(crown, index, entry, record.alive);
      writeTree(stumps, index, entry, !record.alive);
      stumps.userData.cutCount += record.alive ? -1 : 1;
      stumps.visible = stumps.userData.cutCount > 0;
    }
    if (target?.id !== highlighted) {
      for (const [id, tint] of [[highlighted, null], [target?.id, highlightTint]]) {
        const record = forest.get(id);
        if (!record) continue;
        record.crown.setColorAt(record.index, tint ?? record.entry.tint);
        record.crown.instanceColor.needsUpdate = true;
      }
      highlighted = target?.id;
    }
  }

  function positionPlant(mesh, { x, y }) {
    mesh.position.set(x, terrainHeight(x, y), y);
    mesh.scale.set(PLANTED_RADIUS * 1.85, 43, PLANTED_RADIUS * 1.85);
  }

  return {
    anchors: [...layout.secondary, ...scenery].filter(({ kind }) =>
      ['brazier', 'lantern', 'campfire', 'ritual', 'obsidian', 'watchstone'].includes(kind)),
    setStoneMaps({ map, normalMap, roughnessMap }) {
      stone.dispose();
      Object.assign(stone, { map, normalMap, roughnessMap });
      stone.normalScale.set(.66, .66);
      stone.needsUpdate = true;
    },
    setDetail(full, high = full) {
      const next = high ? 2 : full ? 1 : 0;
      if (detail === next) return;
      detail = next;
      for (const [group, visible] of [[secondary, full], [landmarks, full], [accents, high]]) group.visible = visible;
      for (const { crown, geometries } of treeBatches) {
        crown.geometry = geometries[detail];
        crown.castShadow = detail === 2;
        crown.computeBoundingSphere();
      }
    },
    release() {
      const geometries = new Set([...treeGeometries.values()].flat());
      const materials = new Set([stone, glow, drifting, forestSurface]);
      for (const group of [primary, secondary, landmarks, accents, ghost, highlight,
        ...planted.flatMap(({ mesh, root }) => [mesh, root])]) {
        group.traverse((mesh) => {
          if (!mesh.isMesh) return;
          if (mesh.isInstancedMesh) mesh.dispose();
          geometries.add(mesh.geometry);
          materials.add(mesh.material);
        });
      }
      for (const geometry of geometries) geometry.dispose();
      for (const mat of materials) mat.dispose();
      stone.map = stone.normalMap = stone.roughnessMap = null;
      bark?.dispose();
    },
    update(state, { target, plant } = {}) {
      clock.value = state.matchTime;
      glow.emissiveIntensity = .36 + (state.dayNight?.nightFactor ?? 0) * .56;
      drifting.emissiveIntensity = glow.emissiveIntensity;
      updateForest(state, target);
      let count = 0;
      for (const tree of state.trees) {
        if (!tree.isPlanted || !tree.alive || !isPointVisible(state, state.hero.team, tree.x, tree.y)) continue;
        let pair = planted[count++];
        if (!pair) {
          const mesh = new T.Mesh(plantGeometry, plantMaterial);
          mesh.castShadow = mesh.receiveShadow = true;
          const root = new T.Mesh(rootGeometry, rootMaterial);
          mesh.name = 'Planted tree';
          scene.add(mesh, root);
          planted.push(pair = { mesh, root });
        }
        pair.mesh.visible = pair.root.visible = true;
        positionPlant(pair.mesh, tree);
        pair.root.position.copy(pair.mesh.position);
        pair.root.position.y += .8;
        pair.root.scale.setScalar(tree.id === target?.id ? 68 : 48);
      }
      for (let i = count; i < planted.length; i++) planted[i].mesh.visible = planted[i].root.visible = false;
      highlight.visible = Boolean(target?.alive);
      if (highlight.visible) {
        const pulse = .9 + .1 * Math.sin(clock.value * 8);
        highlight.material.opacity = pulse;
        highlight.position.set(target.x, terrainHeight(target.x, target.y) + 2.1, target.y);
        highlight.scale.setScalar(target.radius + 10);
      }
      ghost.visible = Boolean(plant && canPlantTree(state, plant.x, plant.y));
      if (ghost.visible) positionPlant(ghost, plant);
    },
  };
}
