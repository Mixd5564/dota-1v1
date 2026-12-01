import { isPointVisible } from './vision.js';

export const GLYPH_SOUND = 'glyph';
export const TP_CHANNEL_SOUND = 'tp_channel';
export const TP_COMPLETE_SOUND = 'tp_complete';
export const COURIER_DELIVER_SOUND = 'courier_deliver';

export function queueSound(state, id, { team, x, y }, global = false) {
  state.soundEvents.push({
    id, team, x, y, global,
    audibleForRadiant: global || team === 'radiant' || isPointVisible(state, 'radiant', x, y),
  });
}
