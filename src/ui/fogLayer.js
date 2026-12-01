import { WORLD } from '../engine/config.js';
import { createVisionGrid, updateVisionGrid } from '../engine/vision.js';

export function createFogLayer(surface) {
  const mask = surface.ownerDocument?.createElement('canvas');
  const context = mask?.getContext('2d');
  if (!context) return { update: () => false, draw() {} };

  const grid = createVisionGrid();
  mask.width = mask.height = grid.size;
  const pixels = context.createImageData(grid.size, grid.size);
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data[i] = 6;
    pixels.data[i + 1] = 10;
    pixels.data[i + 2] = 18;
  }
  let previousHero;
  let previousPhase;
  let previousTreeRevision;
  let lastUpdate = -Infinity;
  let settling = false;
  return {
    mask,
    update(state) {
      const phase = state.dayNight?.phase;
      const changed = previousHero !== state.hero || previousPhase !== phase || previousTreeRevision !== state.treeRevision;
      if (changed || state.matchTime - lastUpdate >= 1 / 30 - 1e-8) {
        const gridChanged = updateVisionGrid(state, state.hero.team, grid);
        const blend = changed ? 1 : Math.min(1, (state.matchTime - lastUpdate) / 0.1);
        previousHero = state.hero;
        previousPhase = phase;
        previousTreeRevision = state.treeRevision;
        lastUpdate = state.matchTime;
        if (!changed && !gridChanged && !settling) return false;
        settling = false;
        let dirty = false;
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
    draw(target, state) {
      this.update(state);
      target.imageSmoothingEnabled = true;
      target.drawImage(mask, 0, 0, WORLD.width, WORLD.height);
    },
  };
}
