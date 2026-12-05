import { Box3, Group, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HERO_MODEL_DIRECTORY } from './heroModelPaths.js';
const cache = new Map();
export async function loadModel(name, height) {
  const file = name + '.glb';
  if (!__MODEL_FILES__.includes(file)) return null;
  if (!cache.has(file))
    cache.set(
      file,
      new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${HERO_MODEL_DIRECTORY}/${file}`).catch(() => null),
    );
  const gltf = await cache.get(file);
  if (!gltf) return null;
  const mesh = clone(gltf.scene),
    box = new Box3().setFromObject(mesh),
    size = box.max.y - box.min.y;
  if (!(size > 0)) return null;
  const center = box.getCenter(new Vector3());
  mesh.position.sub(new Vector3(center.x, box.min.y, center.z));
  mesh.traverse((child) => {
    if (child.isMesh) child.castShadow = true;
  });
  const group = new Group();
  group.add(mesh);
  group.scale.setScalar(height / size);
  return group;
}
