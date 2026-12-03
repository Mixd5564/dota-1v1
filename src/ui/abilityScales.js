import { getAbilityStats, soulDamagePerSoul } from '../engine/abilities.js';
import { NECROMASTERY } from '../engine/config.js';
import { getHeroDef } from '../engine/heroes/index.js';
import { graftPerStack, isPudge } from '../engine/heroes/pudge.js';

const FIELDS = {
  damage: 'Урон', stackDamage: 'Урон за стак', dps: 'Урон в секунду',
  cooldown: 'Перезарядка, с', mana: 'Расход маны', range: 'Дальность',
  distance: 'Дальность', radius: 'Радиус', slow: 'Замедление',
  block: 'Блок урона', duration: 'Длительность, с', armorReduction: 'Снижение брони',
  attackSpeed: 'Скорость атаки', strengthScale: 'Множитель силы',
};

export function getAbilityScale(hero, slot, current = getAbilityStats(hero, slot)) {
  const key = getHeroDef(hero.heroId)?.abilities[slot]?.key;
  if (!key || !current) return [];
  const ranks = Array.from({ length: current.maxRank }, (_, i) =>
    getAbilityStats({ ...hero, abilities: { ...hero.abilities, [key]: i + 1 } }, slot));
  return Object.entries(FIELDS).flatMap(([field, label]) => {
    const values = ranks.map((stats) => stats[field]);
    return new Set(values).size > 1
      ? [{ label, values, active: current.rank - 1, percent: field === 'slow' || field === 'strengthScale' }]
      : [];
  });
}

export function getInnateScale(hero) {
  if (isPudge(hero)) {
    const values = getHeroDef(hero.heroId).innate.strengthPerStack.map((_, dismember) =>
      graftPerStack({ ...hero, abilities: { ...hero.abilities, dismember } }));
    return [{ label: 'Сила за стак (по рангу Dismember)', values, active: hero.abilities.dismember }];
  }
  const levels = NECROMASTERY.damageLevels;
  return [{ label: 'Урон за душу (ур. ' + levels.join(' / ') + ')',
    values: levels.map((level) => soulDamagePerSoul({ level })),
    active: levels.findLastIndex((level) => level <= hero.level) }];
}

export function primaryAttribute(heroId) {
  return getHeroDef(heroId)?.primaryAttribute;
}

export const heroAvailability = (hero) => hero.comingSoon ? 'Скоро' : '';

export function scaleMarkup(rows) {
  return rows.map(({ label, values, active, percent }) =>
    `<div>${label}: ${values.map((value, i) => {
      const text = percent ? Math.round(value * 100) + '%' : Number(value.toFixed(2));
      return i === active ? `<b class="active-rank">${text}</b>` : text;
    }).join(' / ')}</div>`).join('');
}
