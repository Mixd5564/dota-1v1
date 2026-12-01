import { WORLD } from '../engine/config.js';
import { createVisionGrid, updateVisionGrid } from '../engine/vision.js';

export function createFogLayer(surface) {
  const mask = surface.ownerDocument?.createElement('canvas');
  const context = mask?.getContext('2d');
  if (!context) return { draw() {} };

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
  return {
    mask,
    update(state) {
      const phase = state.dayNight?.phase;
      const changed = previousHero !== state.hero || previousPhase !== phase || previousTreeRevision !== state.treeRevision;
      if (changed || state.matchTime - lastUpdate >= 1 / 30 - 1e-8) {
        updateVisionGrid(state, state.hero.team, grid);
        const blend = changed ? 1 : Math.min(1, (state.matchTime - lastUpdate) / 0.1);
        for (let i = 0; i < grid.visible.length; i++) {
          const index = i * 4 + 3;
          pixels.data[index] += ((grid.visible[i] ? 0 : 180) - pixels.data[index]) * blend;
        }
        context.putImageData(pixels, 0, 0);
        previousHero = state.hero;
        previousPhase = phase;
        previousTreeRevision = state.treeRevision;
        lastUpdate = state.matchTime;
        return true;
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
