import { DEFAULT_SETTINGS } from '../settings/settingsStore.js';
const EDGE_SIZE = 20;
function edgeDirection(position, size) {
  const edge = Math.min(EDGE_SIZE, size / 2);
  if (position < edge) return position / edge - 1;
  if (position > size - edge) return (position - size + edge) / edge;
  return 0;
}

export class PanControls {
  #edgePanEnabled = DEFAULT_SETTINGS.edgePanEnabled;
  #cameraSpeed = DEFAULT_SETTINGS.cameraSpeed;

  setOptions({ edgePanEnabled, cameraSpeed }) {
    this.#edgePanEnabled = edgePanEnabled;
    this.#cameraSpeed = cameraSpeed;
  }

  updateEdgePan(pointer, dt) {
    if (
      !this.#edgePanEnabled ||
      !pointer ||
      pointer.x < 0 ||
      pointer.y < 0 ||
      pointer.x >= this.width ||
      pointer.y >= this.height
    )
      return;

    const dx = edgeDirection(pointer.x, this.width);
    const dy = edgeDirection(pointer.y, this.height);
    const scale = (this.#cameraSpeed * dt) / Math.max(1, Math.hypot(dx, dy));
    this.panBy(dx * scale, dy * scale);
  }
}
