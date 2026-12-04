import { DynamicDrawUsage, Frustum, InstancedMesh, Matrix4 } from 'three';

export function createCreepBatches(scene) {
  const lookup = new Map(), batches = [];
  const frustum = new Frustum(), projection = new Matrix4();
  let shadows;

  function newMesh(part, capacity) {
    const mesh = new InstancedMesh(part.geometry, part.material, capacity);
    mesh.name = 'Lane creeps';
    mesh.castShadow = part.castShadow;
    mesh.receiveShadow = part.receiveShadow;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  }

  function addPart(part) {
    if (!part.isMesh || !part.visible) return;
    // A caster outside the view may still shadow visible geometry.
    if (!(shadows && part.castShadow) && !frustum.intersectsObject(part)) return;
    let materials = lookup.get(part.geometry);
    if (!materials) lookup.set(part.geometry, materials = new Map());
    let variants = materials.get(part.material);
    if (!variants) materials.set(part.material, variants = []);
    const flags = Number(part.castShadow) + 2 * Number(part.receiveShadow);
    let batch = variants[flags];
    if (!batch) {
      batch = { mesh: newMesh(part, 8), count: 0 };
      variants[flags] = batch;
      batches.push(batch);
    }
    if (batch.count === batch.mesh.instanceMatrix.count) {
      const previous = batch.mesh;
      batch.mesh = newMesh(part, batch.count * 2);
      batch.mesh.instanceMatrix.array.set(previous.instanceMatrix.array);
      scene.remove(previous);
      previous.dispose();
    }
    batch.mesh.setMatrixAt(batch.count++, part.matrixWorld);
  }

  return {
    begin(camera, castShadows) {
      shadows = castShadows;
      camera.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const batch of batches) batch.count = 0;
    },
    add(root) {
      // Transparent objects keep individual sorting, including translucent tint transitions.
      if (root.userData.translucent) {
        if (!root.parent) scene.add(root);
        return;
      }
      if (root.parent === scene) scene.remove(root);
      root.updateMatrixWorld();
      root.traverseVisible(addPart);
    },
    finish() {
      for (const { mesh, count } of batches) {
        mesh.count = count;
        mesh.visible = count > 0;
        if (count) {
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, count * 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
    release() {
      for (const { mesh } of batches) {
        scene.remove(mesh);
        mesh.dispose();
      }
      batches.length = 0;
      lookup.clear();
    },
  };
}
