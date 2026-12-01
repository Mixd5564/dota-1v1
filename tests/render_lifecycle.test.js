import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Bone, Group, MeshStandardMaterial, Scene, Skeleton, SkinnedMesh } from 'three';
import { Camera } from '../src/render3d/camera3d.js';
import { disposeModel } from '../src/render3d/models3d.js';
import { particles } from '../src/render3d/particles3d.js';

test('removing a model disposes its skeleton once and preserves shared geometry and material', () => {
  const root = new Group();
  const skeleton = new Skeleton([new Bone()]);
  skeleton.computeBoneTexture();
  const geometry = new BoxGeometry();
  const material = new MeshStandardMaterial();
  const left = new SkinnedMesh(geometry, material);
  const right = new SkinnedMesh(geometry, material);
  left.skeleton = right.skeleton = skeleton;
  root.add(left, right);
  let boneDisposals = 0, sharedDisposals = 0;
  skeleton.boneTexture.addEventListener('dispose', () => boneDisposals++);
  geometry.addEventListener('dispose', () => sharedDisposals++);
  material.addEventListener('dispose', () => sharedDisposals++);
  disposeModel(root);
  disposeModel(root);
  assert.equal(boneDisposals, 1);
  assert.equal(sharedDisposals, 0);
  assert.equal(skeleton.boneTexture, null);
});

test('projection handles a zero-sized view and a ray pointing above the terrain', () => {
  const camera = new Camera();
  camera.resize(0, 0);
  assert.deepEqual(camera.screenToWorld(0, 0), camera.focus);
  assert.equal(camera.pick(0, 0), undefined);
  camera.resize(1280, 720);
  assert.deepEqual(camera.screenToWorld(640, -2000), camera.focus);
});

test('mixed particle sprays respect their shared capacity and reuse the buffers', () => {
  const scene = new Scene();
  const pool = particles(scene, 8);
  const mesh = scene.children[0];
  const matrices = mesh.instanceMatrix;
  pool.setDensity(150);
  pool.begin();
  pool.spray({ x: 1200, y: 1200 }, .2, 0xffaa33, 5, 15, 20);
  pool.treeCut({ x: 1200, y: 1200, biome: 'radiant' }, .3);
  pool.flush();
  assert.equal(mesh.count, 8);
  assert.equal(mesh.instanceColor.count, 8);
  pool.begin();
  pool.flush();
  assert.equal(mesh.count, 0);
  assert.equal(mesh.instanceMatrix, matrices);
  assert.equal(scene.children.length, 1);
});
