import { getAbilityStats } from '../engine/abilities.js';
import { getHeroDef } from '../engine/heroes/index.js';
import { getAbilityScale, getInnateScale, scaleMarkup } from './abilityScales.js';
import { iconMarkup } from './icons.js';
import { escapeLabel } from './labels.js';

export function mobileSkillsMarkup(hero, wtf = false) {
  const { innate, abilities } = getHeroDef(hero.heroId);
  const card = (ability, cost, scale) => `<article class="mobile-skill">
    ${iconMarkup(ability.icon)}
    <div><h3>${escapeLabel(ability.name)}</h3><small>${cost}</small>
      <p>${escapeLabel(ability.description)}</p><div class="mobile-skill-scale">${scaleMarkup(scale)}</div>
    </div>
  </article>`;
  return card(innate, 'Врождённая · 0 маны · КД 0 с', getInnateScale(hero))
    + Object.entries(abilities).map(([slot, ability]) => {
      const stats = getAbilityStats(hero, slot);
      const mana = wtf ? 0 : Number((stats.mana ?? 0).toFixed(2));
      const cooldown = wtf ? 0 : stats.cooldown ?? 0;
      return card(ability, `${mana} маны · КД ${cooldown} с`, getAbilityScale(hero, slot, stats));
    }).join('');
}
