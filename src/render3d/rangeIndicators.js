import * as T from 'three';
import { WORLD } from '../engine/config.js';
import { laneToWorld, map } from '../engine/map.js';
import { campBlocker } from '../engine/neutrals.js';
import { isEntityVisible } from '../engine/vision.js';
import { terrainHeight } from './coords.js';
import { hoverRanges, mapRanges } from './rangeGeometry.js';

const CIRCLE_SEGMENTS = 384;
const GUIDE_SEGMENTS = 96;
const inside = ({ x, y }) => x >= 0 && y >= 0 && x <= WORLD.width && y <= WORLD.height;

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
      group.visible = Boolean(active && (alt || itemAim?.mode === 'wardPlacement'));
      if (group.visible) edge.material.color.setHex(campBlocker(state, camp,
        (unit) => isEntityVisible(state, state.hero.team, unit)) ? 0xff5448 : 0xd4ee61);
    }
    const aim = itemAim ?? treeAim;
    const ranges = active ? [
      ...mapRanges(state, alt, options.showEnemyTowerRange),
      ...hoverRanges(state.hero, aim ? { itemIndex: aim.slot } : hover),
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
