import { cancelTpOrder } from './tp.js';

export function endDismember(state, caster, interrupted = true) {
  const targetId = caster.channelTargetId;
  if (!targetId) return;
  const target = state.entities[targetId];
  if (target?.modifiers.dismembered?.attackerId === caster.id) delete target.modifiers.dismembered;
  if (caster.casting?.kind === 'dismember') caster.casting = null;
  caster.channelTargetId = null;
  if (interrupted) {
    state.itemEffects = state.itemEffects.filter((effect) => effect.id !== 'dismember_hit' || effect.casterId !== caster.id);
  }
}

export function releaseDismemberTarget(state, target) {
  const caster = state.entities[target.modifiers.dismembered?.attackerId];
  if (caster?.channelTargetId === target.id) endDismember(state, caster);
}

export function interruptChannels(state, hero) {
  endDismember(state, hero);
  hero.casting = null;
  cancelTpOrder(hero);
}
