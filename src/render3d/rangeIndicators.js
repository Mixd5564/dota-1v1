import * as T from 'three';
import { WORLD } from '../engine/config.js';
import { laneToWorld, map } from '../engine/map.js';
import { campBlocker } from '../engine/neutrals.js';
import { isEntityVisible, isPointVisible } from '../engine/vision.js';
import { terrainDecalHeight, terrainHeight } from './coords.js';
import { hoverRanges, mapRanges } from './rangeGeometry.js';

const CIRCLE_SEGMENTS = 384;
const GUIDE_SEGMENTS = 96;
const inside = ({ x, y }) => x >= 0 && y >= 0 && x <= WORLD.width && y <= WORLD.height;

const guideVertexShader = `
    varying vec2 point;
    ${terrainDecalHeight}
    void main() {
      point = position.xz;
      vec4 world = modelMatrix * vec4(position, 1.);
      world.y = decalHeight(world.xz) + 2.9;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `;
function hookGuide(scene) {
  const shape = new T.PlaneGeometry(2, 2, 48, 48).rotateX(-Math.PI / 2);
  const fragmentShader = `
    varying vec2 point;
    uniform bool corridor;
    uniform float edge;
    void main() {
      float glow;
      float wash;
      if (corridor) {
        float side = abs(point.y);
        float tip = 1. - smoothstep(.024, .065, abs(.95 - point.x - .13 * side));
        float rail = smoothstep(.89, .97, side);
        glow = max(rail, tip * .86) * smoothstep(-1., -.81, point.x);
        wash = .13 + .15 * smoothstep(.38, .95, side);
      } else {
        float r = length(point);
        if (r > 1.) discard;
        glow = smoothstep(1. - edge, 1. - .30 * edge, r);
        wash = .22 * smoothstep(1. - 4.5 * edge, 1., r);
      }
      gl_FragColor = vec4(.072, 1., .21, max(wash, glow * .79));
      #include <colorspace_fragment>
    }
  `;
  const make = (corridor) => {
    const mesh = new T.Mesh(shape, new T.ShaderMaterial({
      uniforms: { corridor: { value: corridor }, edge: { value: .009 } },
      vertexShader: guideVertexShader, fragmentShader, transparent: true, depthWrite: false,
    }));
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
    return mesh;
  };
  const ring = make(false), corridor = make(true);
  return (aim) => {
    ring.visible = corridor.visible = Boolean(aim);
    if (!aim) return;
    const { x, y, radius, hookWidth, angle } = aim;
    ring.position.set(x, 0, y);
    ring.scale.set(radius, 1, radius);
    ring.material.uniforms.edge.value = 4 / radius;
    corridor.position.set(x + Math.cos(angle) * radius / 2, 0, y + Math.sin(angle) * radius / 2);
    corridor.rotation.y = -angle;
    corridor.scale.set(radius / 2, 1, hookWidth / 2);
  };
}

export const RAZE_PREVIEW = { color: 0xff532d, outline: 0x351014, fill: .24, edgeWidth: 7 };

function razeGuide(scene) {
  const geometry = new T.PlaneGeometry(2, 2, 32, 32).rotateX(-Math.PI / 2);
  const mesh = (line) => {
    const guide = new T.Mesh(geometry, new T.ShaderMaterial({
      uniforms: {
        line: { value: line }, edge: { value: .04 }, fill: { value: RAZE_PREVIEW.fill },
        color: { value: new T.Color(RAZE_PREVIEW.color) }, outline: { value: new T.Color(RAZE_PREVIEW.outline) },
      },
      vertexShader: guideVertexShader, transparent: true, depthWrite: false,
      fragmentShader: `
        varying vec2 point;
        uniform bool line;
        uniform float edge, fill;
        uniform vec3 color, outline;
        void main() {
          float r = line ? abs(point.y) : length(point);
          if (r > 1.) discard;
          float border = smoothstep(1. - edge * 1.65, 1. - edge, r);
          float rim = smoothstep(1. - edge * 2.4, 1. - edge * 1.7, r);
          float opacity = line ? .96 : mix(fill, .98, rim);
          gl_FragColor = vec4(mix(color, outline, border), opacity);
          #include <colorspace_fragment>
        }`,
    }));
    guide.visible = false;
    guide.frustumCulled = false;
    guide.renderOrder = line ? 2 : 3;
    scene.add(guide);
    return guide;
  };
  const circle = mesh(false), line = mesh(true);
  return (aim) => {
    circle.visible = line.visible = Boolean(aim);
    if (!aim) return;
    const { x, y, radius, guideFrom } = aim;
    const dx = x - guideFrom.x, dy = y - guideFrom.y;
    circle.position.set(x, 0, y);
    circle.scale.set(radius, 1, radius);
    circle.material.uniforms.edge.value = RAZE_PREVIEW.edgeWidth / radius;
    line.position.set(x - dx / 2, 0, y - dy / 2);
    line.rotation.y = -Math.atan2(dy, dx);
    line.scale.set(Math.hypot(dx, dy) / 2, 1, 3.5);
    line.material.uniforms.edge.value = .25;
  };
}

function campFrame(camp, width, height, color) {
  const vertices = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const vertex = (along, across) => {
    const { x, y } = laneToWorld(camp.along + along, camp.across + across);
    return [x, terrainHeight(x, y) + height, y];
  };
  for (let i = 0; i < corners.length; i++) {
    const end = corners[(i + 1) % corners.length];
    const [a, b, c, d] = [corners[i], end, corners[i], end].map(([along, across], corner) => {
      const padding = corner < 2 ? width : -width;
      return vertex(along * (camp.halfAlong + padding), across * (camp.halfAcross + padding));
    });
    vertices.push(...a, ...b, ...c, ...c, ...b, ...d);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  return new T.Mesh(geometry, new T.MeshBasicMaterial({ color, side: T.DoubleSide, depthWrite: false }));
}

export function createRangeIndicators(scene) {
  const pool = [];
  const drawHookGuide = hookGuide(scene);
  const drawRazeGuide = razeGuide(scene);
  const boxes = map.camps.map((camp) => {
    const group = new T.Group();
    group.name = 'Spawn box ' + camp.id;
    const edge = campFrame(camp, 1.65, 2.4, 0xd4ee61);
    group.add(campFrame(camp, 3, 2.15, 0x383018), edge);
    edge.renderOrder = 2;
    group.visible = false;
    scene.add(group);
    return { camp, group, edge };
  });
  return function draw(state, options, { active, hover, alt, treeAim, itemAim }) {
    for (const { camp, group, edge } of boxes) {
      const showBlocker = alt || itemAim?.mode === 'wardPlacement';
      const nearby = camp.tier === 'medium' && (state.hero.x - camp.x) ** 2 + (state.hero.y - camp.y) ** 2 < 420 ** 2;
      group.visible = Boolean(active && (showBlocker || nearby && isPointVisible(state, state.hero.team, camp.x, camp.y)));
      if (group.visible) {
        const color = showBlocker ? (campBlocker(state, camp,
          (unit) => isEntityVisible(state, state.hero.team, unit)) ? 0xff5448 : 0xd4ee61) : 0x9b7e4f;
        edge.material.color.setHex(color);
      }
    }
    const aim = itemAim ?? treeAim;
    const abilityRanges = active ? hoverRanges(state.hero, aim ? { itemIndex: aim.slot } : hover) : [];
    drawHookGuide(abilityRanges.find((range) => range.hookWidth));
    drawRazeGuide(abilityRanges.find((range) => range.razePreview));
    const ranges = active ? [
      ...mapRanges(state, alt, options.showEnemyTowerRange),
      ...abilityRanges.filter((range) => !range.hookWidth && !range.razePreview),
    ] : [];
    ranges.forEach(({ x, y, radius, color, guideFrom, dashed }, index) => {
      let line = pool[index];
      if (!line) {
        const geometry = new T.BufferGeometry();
        const positions = new T.BufferAttribute(new Float32Array((CIRCLE_SEGMENTS + GUIDE_SEGMENTS) * 18), 3);
        geometry.setAttribute('position', positions.setUsage(T.DynamicDrawUsage));
        line = new T.LineSegments(geometry, new T.LineBasicMaterial({ transparent: true, depthWrite: false }));
        line.frustumCulled = false;
        pool.push(line);
        scene.add(line);
      }

      line.material.color.set(color);
      line.material.opacity = dashed ? 0.48 : 0.8;
      line.visible = true;
      const shape = [x, y, radius, guideFrom?.x, guideFrom?.y, dashed];
      if (line.userData.shape && shape.every((value, i) => value === line.userData.shape[i])) return;
      line.userData.shape = shape;

      const positions = line.geometry.getAttribute('position');
      let vertices = 0;
      const vertex = (point, height) => positions.setXYZ(vertices++, point.x, height + 2, point.y);
      function addSegment(a, b) {
        if (!inside(a) || !inside(b)) return;
        const startHeight = terrainHeight(a.x, a.y);
        const endHeight = terrainHeight(b.x, b.y);
        vertex(a, startHeight);
        if (Math.abs(startHeight - endHeight) > 8) {
          // Split across the cliff so the line follows both surfaces and the wall.
          let near = a, far = b;
          for (let i = 0; i < 12; i++) {
            const middle = { x: (near.x + far.x) / 2, y: (near.y + far.y) / 2 };
            if (Math.abs(terrainHeight(middle.x, middle.y) - startHeight) < 8) near = middle;
            else far = middle;
          }
          vertex(near, startHeight);
          vertex(near, startHeight);
          vertex(far, endHeight);
          vertex(far, endHeight);
        }
        vertex(b, endHeight);
      }

      const onCircle = (index) => {
        const angle = 2 * Math.PI * index / CIRCLE_SEGMENTS;
        return { x: x + radius * Math.cos(angle), y: y + radius * Math.sin(angle) };
      };
      for (let i = 0; radius && i < CIRCLE_SEGMENTS; i++) {
        if (!dashed || i % 12 < 7) addSegment(onCircle(i), onCircle(i + 1));
      }

      if (guideFrom) {
        const alongGuide = (index) => ({
          x: T.MathUtils.lerp(guideFrom.x, x, index / GUIDE_SEGMENTS),
          y: T.MathUtils.lerp(guideFrom.y, y, index / GUIDE_SEGMENTS),
        });
        for (let i = 0; i < GUIDE_SEGMENTS; i++) addSegment(alongGuide(i), alongGuide(i + 1));
      }

      positions.needsUpdate = true;
      line.geometry.setDrawRange(0, vertices);
    });
    for (let i = ranges.length; i < pool.length; i++) pool[i].visible = false;
  };
}
