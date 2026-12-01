import * as T from 'three';
import { WORLD } from '../engine/config.js';
import { terrainHeight } from './coords.js';
import { hoverRanges, mapRanges } from './rangeGeometry.js';

const CIRCLE_SEGMENTS = 384;
const GUIDE_SEGMENTS = 96;
const inside = ({ x, y }) => x >= 0 && y >= 0 && x <= WORLD.width && y <= WORLD.height;

export function createRangeIndicators(scene) {
  const pool = [];
  return function draw(state, options, { active, hover, alt, treeAim }) {
    const ranges = active ? [
      ...mapRanges(state, alt, options.showEnemyTowerRange),
      ...hoverRanges(state.hero, treeAim ? { itemIndex: treeAim.slot } : hover),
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
      for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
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
