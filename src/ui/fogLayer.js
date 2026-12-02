import { WORLD } from '../engine/config.js';
import { createVisionGrid, updateVisionGrid } from '../engine/vision.js';

export function createFogLayer(surface) {
  const mask = surface.ownerDocument?.createElement('canvas');
  const context = mask?.getContext('2d');
  if (!context) return { update: () => false, draw() {} };

  let grid, pixels, resized;
  let previousHero;
  let previousPhase;
  let previousTreeRevision;
  const wardIds = [];
  let rate = 30;
  let lastUpdate = -Infinity;
  let settling = false;
  function resize(size) {
    if (grid?.size === size) return;
    grid = createVisionGrid(size);
    mask.width = mask.height = size;
    pixels = context.createImageData(size, size);
    for (let i = 0; i < pixels.data.length; i += 4) {
      pixels.data[i] = 6;
      pixels.data[i + 1] = 10;
      pixels.data[i + 2] = 18;
    }
    resized = true;
  }
  resize(192);
  return {
    mask,
    updated: false,
    setRate(hz, size = 192) { rate = hz; resize(size); },
    update(state) {
      this.updated = false;
      const phase = state.dayNight?.phase;
      const wardChange = wardIds.length !== state.wards.length
        || state.wards.some((ward, index) => ward.id !== wardIds[index]);
      const changed = resized || previousHero !== state.hero || previousPhase !== phase
        || previousTreeRevision !== state.treeRevision || wardChange;
      if (changed || state.matchTime - lastUpdate >= 1 / rate - 1e-8) {
        this.updated = true;
        const gridChanged = updateVisionGrid(state, state.hero.team, grid);
        const blend = changed ? 1 : Math.min(1, (state.matchTime - lastUpdate) / 0.1);
        previousHero = state.hero;
        previousPhase = phase;
        previousTreeRevision = state.treeRevision;
        if (wardChange) {
          wardIds.length = state.wards.length;
          state.wards.forEach((ward, index) => { wardIds[index] = ward.id; });
        }
        lastUpdate = state.matchTime;
        if (!changed && !gridChanged && !settling) return false;
        settling = false;
        let dirty = resized;
        resized = false;
        for (let i = 0, index = 3; i < grid.visible.length; i++, index += 4) {
          const target = grid.visible[i] ? 0 : 180;
          const alpha = pixels.data[index];
          if (alpha === target) continue;
          const step = Math.max(1, Math.round(Math.abs(target - alpha) * blend));
          const next = target > alpha ? alpha + step : alpha - step;
          settling ||= next !== target;
          dirty = true;
          pixels.data[index] = next;
        }
        if (dirty) context.putImageData(pixels, 0, 0);
        return dirty;
      }
      return false;
    },
    draw(target) {
      target.imageSmoothingEnabled = true;
      target.drawImage(mask, 0, 0, WORLD.width, WORLD.height);
    },
  };
}
