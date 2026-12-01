import * as T from 'three';
import { PanControls } from './panControls.js';
import { terrainHeight, clampCamera, worldToEngine, DEFAULT_ZOOM_DISTANCE, clampZoomDistance } from './coords.js';
import { WORLD } from '../engine/config.js';
export class Camera extends PanControls {
  view = new T.PerspectiveCamera(44, 1, 1, 6500);
  ray = new T.Raycaster();
  distance = DEFAULT_ZOOM_DISTANCE;
  desiredDistance = DEFAULT_ZOOM_DISTANCE;
  focus = { x: WORLD.width / 2, y: WORLD.height / 2 };
  terrain = [];
  colliders = [];
  resize(width, height) {
    this.width = width;
    this.height = height;
    if (!(width > 0 && height > 0)) return;
    this.view.aspect = width / height;
    this.view.updateProjectionMatrix();
    this.sync();
  }
  sync() {
    const { x, y } = this.focus,
      h = terrainHeight(x, y);
    this.view.position.set(x, h + this.distance * Math.sin(1.012), y + this.distance * Math.cos(1.012));
    this.view.lookAt(x, h, y);
    this.view.updateMatrixWorld();
  }
  centerOn(x, y) {
    this.focus = clampCamera(x, y);
    this.sync();
  }
  follow(x, y, dt) {
    const k = 1 - Math.exp(-18 * dt);
    this.centerOn(this.focus.x + (x - this.focus.x) * k, this.focus.y + (y - this.focus.y) * k);
  }
  panBy(dx, dy) {
    if (!(this.height > 0)) return;
    const scale = (this.distance * 0.81) / this.height;
    this.centerOn(this.focus.x + dx * scale, this.focus.y + (dy * scale) / Math.sin(1.012));
  }
  zoom(delta) {
    this.desiredDistance = clampZoomDistance(this.desiredDistance * Math.exp(-delta * 0.001));
  }
  tick(dt) {
    const blend = 1 - Math.exp(-14 * dt);
    this.distance = clampZoomDistance(T.MathUtils.lerp(this.distance, this.desiredDistance, blend));
    this.sync();
  }
  aim(x, y) {
    if (!(this.width > 0 && this.height > 0 && Number.isFinite(x) && Number.isFinite(y))) return false;
    this.ray.setFromCamera({ x: (x / this.width) * 2 - 1, y: 1 - (y / this.height) * 2 }, this.view);
    return true;
  }
  screenToWorld(x, y, flat = false) {
    if (!this.aim(x, y)) return { ...this.focus };
    const hit = !flat && this.ray.intersectObjects(this.terrain, false)[0];
    const point = hit?.point || this.ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3());
    return point ? worldToEngine(point) : { ...this.focus };
  }
  pick(x, y, qualifies = () => true) {
    if (!this.aim(x, y)) return undefined;
    const hit = this.ray.intersectObjects(this.colliders, false)
      .find(({ object }) => qualifies(object.userData.unit));
    return hit?.object.userData.unit;
  }
  worldToScreen(x, y, offset = 0) {
    const v = new T.Vector3(x, terrainHeight(x, y) + offset, y).project(this.view);
    return { x: ((v.x + 1) * this.width) / 2, y: ((1 - v.y) * this.height) / 2 };
  }
}
