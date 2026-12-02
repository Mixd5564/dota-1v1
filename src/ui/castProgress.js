import { TP_DURATION } from '../engine/tp.js';

export function getCastProgress(hero) {
  if (!hero?.alive || hero.modifiers?.cyclone) return null;
  const channel = hero.tpChannel;
  const cast = channel ?? hero.casting;
  if (!cast || cast.remaining <= 0) return null;
  const duration = channel ? TP_DURATION : cast.castPoint;
  if (!(duration > 0)) return null;
  return {
    slot: channel ? 'TP' : cast.slot,
    progress: Math.max(0, Math.min(1, 1 - cast.remaining / duration)),
  };
}

export function castSectorPath(progress) {
  if (progress <= 0) return '';
  if (progress >= 1) return 'M0 0H100V100H0Z';
  const angle = 2 * Math.PI * progress;
  const radius = 72;
  const x = (50 + radius * Math.sin(angle)).toFixed(2);
  const y = (50 - radius * Math.cos(angle)).toFixed(2);
  return `M50 50V-22A72 72 0 ${Number(progress > .5)} 1 ${x} ${y}Z`;
}
