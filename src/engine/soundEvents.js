import { isEntityVisible, isPointVisible } from './vision.js';

export const GLYPH_SOUND = 'glyph';
export const TP_CHANNEL_SOUND = 'tp_channel';
export const TP_COMPLETE_SOUND = 'tp_complete';
export const COURIER_DELIVER_SOUND = 'courier_deliver';

const CHANNELS = new Set([TP_CHANNEL_SOUND, 'dismember', 'requiem_cast', 'raze_cast']);

export function queueSound(state, id, source, global = false) {
  const { id: unitId, type, team, x, y } = source;
  state.soundEvents.push({
    id, team, x, y, global,
    ...(type === 'hero' && CHANNELS.has(id) && { unitId }),
    audibleForRadiant: global || team === 'radiant'
      || (type === 'hero' ? isEntityVisible(state, 'radiant', source) : isPointVisible(state, 'radiant', x, y)),
  });
}
