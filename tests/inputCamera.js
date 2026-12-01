import { PanControls } from '../src/render3d/panControls.js';
import { WORLD } from '../src/engine/config.js';
function bound(position, viewport, world) {
  if (viewport >= world) return (world - viewport) / 2;
  return Math.max(0, Math.min(world - viewport, position));
}

export class Camera extends PanControls {
  x = 0;
  y = 0;
  width = 0;
  height = 0;
  resize(width, height) {
    this.width = width;
    this.height = height;
    this.panBy(0, 0);
  }

  panBy(dx, dy) {
    this.x = bound(this.x + dx, this.width, WORLD.width);
    this.y = bound(this.y + dy, this.height, WORLD.height);
  }

  centerOn(x, y) {
    this.panBy(x - this.width / 2 - this.x, y - this.height / 2 - this.y);
  }

  follow(x, y, dt) {
    const targetX = bound(x - this.width / 2, this.width, WORLD.width);
    const targetY = bound(y - this.height / 2, this.height, WORLD.height);
    const blend = 1 - Math.exp(-18 * dt);
    this.panBy((targetX - this.x) * blend, (targetY - this.y) * blend);
  }

  screenToWorld(x, y) {
    return { x: x + this.x, y: y + this.y };
  }

  worldToScreen(x, y) {
    return { x: x - this.x, y: y - this.y };
  }
}

