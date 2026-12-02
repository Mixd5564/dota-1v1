import * as T from 'three';
import { terrainHeight } from './coords.js';

// Particles are sampled from event age, so pausing and cancelling need no cleanup.
export function particles(scene, capacity = 2304) {
  const mesh = new T.InstancedMesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial(), capacity);
  const pose = new T.Object3D(), tint = new T.Color();
  mesh.setColorAt(0, tint);
  mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(mesh);
  let density = 1;
  function upload(attribute) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
    attribute.needsUpdate = true;
  }
  return {
    setDensity(percent) { density = percent / 100; },
    begin() { mesh.count = 0; },
    spray(p, fraction, color, count, radius, height, inward = false) {
      const t = Math.min(1, Math.max(0, fraction));
      const travel = inward ? 1 - t : t;
      const floor = terrainHeight(p.x, p.y);
      const budget = Math.round(count * density);
      for (let i = 0; i < budget && mesh.count < capacity; i++) {
        const angle = i * 2.39996 + travel * (inward ? 3 : 0.65);
        const spread = radius * travel * (0.4 + (i % 7) / 10);
        pose.position.set(p.x + Math.cos(angle) * spread, floor + 3 + height * travel * (0.4 + i % 5 / 6),
          p.y + Math.sin(angle) * spread);
        pose.scale.setScalar(1 + 3 * (1 - travel));
        pose.scale.y *= 1.8;
        pose.updateMatrix();
        mesh.setMatrixAt(mesh.count, pose.matrix);
        mesh.setColorAt(mesh.count++, tint.set(color).multiplyScalar(1 - 0.65 * travel));
      }
    },
    treeCut(p, fraction) {
      const t = Math.min(1, Math.max(0, fraction));
      const floor = terrainHeight(p.x, p.y);
      const budget = Math.round(18 * density);
      for (let i = 0; i < budget && mesh.count < capacity; i++) {
        const angle = i * 2.39996;
        const chip = i % 4 === 0;
        const spread = t * (22 + i % 7 * 5);
        pose.position.set(p.x + Math.cos(angle) * spread,
          floor + (1 - t) * (chip ? 9 : 32 + i % 5 * 4) + t * (1 - t) * 112,
          p.y + Math.sin(angle) * spread);
        pose.rotation.set(angle + t * 7, t * 8, angle);
        pose.scale.set(chip ? 2 : 3.4, chip ? 3.8 : 1.1, 1.8).multiplyScalar(1 - t);
        pose.updateMatrix();
        mesh.setMatrixAt(mesh.count, pose.matrix);
        mesh.setColorAt(mesh.count++, tint.set(chip ? 0xb08353 : p.biome === 'dire' ? 0x8e747d : 0x9aca66));
      }
      pose.rotation.set(0, 0, 0);
    },
    flush() {
      if (!mesh.count) return;
      upload(mesh.instanceMatrix);
      upload(mesh.instanceColor);
    },
  };
}
