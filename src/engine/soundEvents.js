import { isEntityVisible, isPointVisible } from './vision.js';

export const GLYPH_SOUND = 'glyph';
export const TP_CHANNEL_SOUND = 'tp_channel';
export const TP_COMPLETE_SOUND = 'tp_complete';
export const COURIER_DELIVER_SOUND = 'courier_deliver';

const HERO_CUES = new Set([TP_CHANNEL_SOUND, 'tp_start', 'dismember', 'dismember_tick', 'requiem_cast', 'raze_cast', 'attack_launch']);

export function queueSound(state, id, source, global = false, details) {
  const { id: unitId, type, team, x, y } = source;
  state.soundEvents.push({
    id, team, x, y, global, ...details,
    ...(type === 'hero' && (HERO_CUES.has(id) || id === 'consume' && details?.variant === 'clarity') && { unitId }),
    audibleForRadiant: global || team === 'radiant'
      || (type === 'hero' ? isEntityVisible(state, 'radiant', source) : isPointVisible(state, 'radiant', x, y)),
  });
}
