import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD } from '../engine/config.js';
import { canPlantTree, PLANTED_RADIUS } from '../engine/trees.js';
import { isPointVisible } from '../engine/vision.js';
import { createEnvironmentLayout } from './environmentLayout.js';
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

function tree(kind) {
  if (kind === 'pine') return solid([
    timber([0, 0, 0], [0, .9, 0], .18, 0x77523a),
    cone(.96, .44, .36, 0x245243), cone(.82, .46, .51, 0x347154),
    cone(.65, .49, .66, 0x508651), cone(.42, .38, .84, 0x88aa63),
  ]);
  if (kind === 'grove') return solid([
    timber([0, 0, 0], [.1, .83, 0], .18, 0x6d5038),
    boulder(0, .75, 0, .76, .28, .68, 0x8eae56),
    boulder(.5, .62, -.05, .42, .25, .56, 0x4b8a51),
    boulder(-.46, .62, .18, .44, .24, .5, 0x326b47),
    boulder(.18, .92, .19, .45, .19, .41, 0x9dbb72),
    boulder(-.14, .58, -.47, .52, .23, .41, 0x608952),
  ]);
  if (kind === 'charredPine') return solid([
    timber([0, 0, 0], [.05, .96, 0], .2, 0x4c3b38),
    cone(.78, .36, .42, 0x302d37), cone(.61, .38, .59, 0x494150), cone(.34, .34, .8, 0x716073),
    timber([0, .45, 0], [.65, .64, -.32], .076, 0x775d5d),
  ]);
  if (kind === 'planted') return solid([
    timber([0, 0, 0], [.08, .9, 0], .18, 0x837047),
    boulder(-.24, .69, .1, .61, .28, .54, 0x198b52),
    boulder(.4, .67, -.09, .49, .24, .52, 0x2fb871),
    boulder(.02, .87, .04, .52, .23, .53, 0x65ce72),
  ]);
  return solid([
    timber([0, 0, 0], [.13, .97, 0], .19, 0x51434d),
    timber([.02, .28, 0], [-.71, .73, -.25], .11, 0x53424d),
    timber([.13, .56, 0], [.72, .89, .2], .1, 0x66505d),
    timber([-.39, .52, -.12], [-.62, .84, -.06], .065, 0x77636a),
    timber([.12, .43, .01], [.5, .64, -.65], .095, 0x584853),
    timber([.43, .66, .13], [.59, .93, .26], .054, 0x805b64),
    timber([-.34, .59, -.2], [-.62, .63, -.46], .045, 0x624950),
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

function material(visibility, clock, glowing = false, bark = null) {
  const mat = new T.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: .9, map: bark,
    emissive: glowing ? 0xff6c22 : 0,
    emissiveIntensity: glowing ? .36 : 0,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.propMask = { value: visibility };
    shader.uniforms.propTime = clock;
    shader.vertexShader = 'varying vec2 propUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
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
  mat.customProgramCacheKey = () => glowing ? 'environment-glow' : 'environment';
  return mat;
}

export function createEnvironment(scene, visibility) {
  const layout = createEnvironmentLayout();
  const primary = new T.Group(), secondary = new T.Group();
  primary.name = 'Primary scenery';
  secondary.name = 'Secondary scenery';
  scene.add(primary, secondary);
  const pose = new T.Object3D(), clock = { value: 0 };
  const stone = material(visibility, clock);
  const glow = material(visibility, clock, true);
  const bark = visibility.image?.ownerDocument ? makeSurfaceTextures(visibility.image.ownerDocument, 'bark').map : null;
  const forestSurface = material(visibility, clock, false, bark);

  function batch(group, entries, geometry, surface, shadows, dynamic = false) {
    const mesh = new T.InstancedMesh(geometry, surface, entries.length);
    mesh.name = entries[0].kind;
    if (dynamic) mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    entries.forEach((entry, index) => {
      pose.position.set(entry.x, terrainHeight(entry.x, entry.y), entry.y);
      pose.rotation.y = entry.angle;
      pose.scale.set(entry.radius, entry.height, entry.radius);
      pose.updateMatrix();
      mesh.setMatrixAt(index, pose.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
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

  const forest = new Map(), planted = [];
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
  const neutralTint = new T.Color(1, 1, 1), highlightTint = new T.Color(1.13, 1.55, 1.12);
  let registry, highlighted, revision;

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
      if (!variants.has(tree.variant)) variants.set(tree.variant, []);
      variants.get(tree.variant).push({
        ...tree, kind: tree.variant, source: tree, radius: tree.radius * 2.15,
        height: tree.radius * (tree.variant === 'grove' ? 3.25 : 3.65),
        angle: (tree.x + tree.y * 1.63) % (2 * Math.PI),
      });
    }
    for (const [kind, entries] of variants) {
      const crown = batch(primary, entries, tree(kind), forestSurface, true, true);
      const stumps = batch(primary, entries, stump, forestSurface, true, true);
      stumps.name = kind + ' stumps';
      entries.forEach((entry, index) => {
        crown.setColorAt(index, neutralTint);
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
    }
    if (target?.id !== highlighted) {
      for (const [id, tint] of [[highlighted, neutralTint], [target?.id, highlightTint]]) {
        const record = forest.get(id);
        if (!record) continue;
        record.crown.setColorAt(record.index, tint);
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
    anchors: layout.secondary.filter(({ kind }) => kind === 'brazier' || kind === 'lantern'),
    setDetail(full) { secondary.visible = full; },
    update(state, { target, plant } = {}) {
      clock.value = state.matchTime;
      glow.emissiveIntensity = .36 + (state.dayNight?.nightFactor ?? 0) * .56;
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
