import { GLYPH, isWtfMode } from './config.js';
import { GLYPH_SOUND, queueSound } from './soundEvents.js';
import { isStructure } from './structures.js';

export const GLYPH_DURATION = GLYPH.buildingDuration;
export const GLYPH_COOLDOWN = GLYPH.rechargeTime;
const EPSILON = 1e-8;

export function createGlyphState(time = 0) {
  const team = () => ({ activeUntil: -Infinity, creepActiveUntil: -Infinity,
    charges: GLYPH.initialCharges, readyAt: time + GLYPH_COOLDOWN });
  return { radiant: team(), dire: team() };
}

export function glyphCooldown(state, team) {
  const readyAt = state.glyph[team].readyAt;
  const remaining = readyAt === null ? 0 : readyAt - state.matchTime;
  return remaining > EPSILON ? remaining : 0;
}

export function canActivateGlyph(state, team) {
  if (!Object.hasOwn(state.glyph, team)) return false;
  const glyph = state.glyph[team];
  return glyph.activeUntil - state.matchTime <= EPSILON
    && (glyph.charges > 0 || isWtfMode(state, state.entities[team + 'Hero']));
}

export function refillGlyph(state, team) {
  const glyph = state.glyph[team];
  glyph.charges = GLYPH.maxCharges;
  glyph.readyAt = null;
}

function rechargeGlyph(glyph, time) {
  while (glyph.readyAt !== null && time + EPSILON >= glyph.readyAt) {
    glyph.charges++;
    glyph.readyAt = glyph.charges === GLYPH.maxCharges ? null : glyph.readyAt + GLYPH_COOLDOWN;
  }
}

export function updateFortification(state) {
  for (const glyph of Object.values(state.glyph)) rechargeGlyph(glyph, state.matchTime);
  for (const unit of state.units) {
    if (isStructure(unit) || unit.type === 'creep') {
      const glyph = state.glyph[unit.team];
      const expiry = unit.type === 'creep' ? glyph.creepActiveUntil : glyph.activeUntil;
      unit.fortified = unit.alive && expiry - state.matchTime > EPSILON;
    }
  }
}

export function activateGlyph(state, team) {
  if (!Object.hasOwn(state.glyph, team)) return false;
  const glyph = state.glyph[team];
  rechargeGlyph(glyph, state.matchTime);
  if (!canActivateGlyph(state, team)) return false;
  if (!isWtfMode(state, state.entities[team + 'Hero'])) {
    glyph.charges--;
    glyph.readyAt ??= state.matchTime + GLYPH_COOLDOWN;
  }
  glyph.activeUntil = state.matchTime + GLYPH_DURATION;
  glyph.creepActiveUntil = state.matchTime + GLYPH.creepDuration;
  updateFortification(state);
  queueSound(state, GLYPH_SOUND, state.entities[team + 'T1'], true);
  return true;
}
