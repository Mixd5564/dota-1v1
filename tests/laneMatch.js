import { createDayNight } from '../src/engine/dayNight.js';
import { createEngine } from '../src/engine/engine.js';
import { createGlyphState } from '../src/engine/glyph.js';
import { laneToWorld } from '../src/engine/map.js';
import { createWardShop } from '../src/engine/wards.js';

export function createLaneMatch(options) {
  const game = createEngine(options);
  const { state } = game;
  state.matchTime = 0;
  state.dayNight = createDayNight();
  state.glyph = createGlyphState();
  state.wardShop = createWardShop();
  for (const [hero, along] of [[state.hero, -295], [state.entities.direHero, 210]]) {
    const { x, y } = laneToWorld(along);
    Object.assign(hero, { x, y, targetX: x, targetY: y });
  }
  return game;
}
