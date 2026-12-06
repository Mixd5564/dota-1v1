import { SHADOW_FIEND } from './shadowFiend.js';
import { PUDGE } from './pudge.js';
import { QUEEN_OF_PAIN } from './queenOfPain.js';
import { createSeededRandom } from '../random.js';

export const DEFAULT_HERO_ID = SHADOW_FIEND.id;
export const HEROES = Object.freeze(Object.fromEntries(
  [SHADOW_FIEND, PUDGE, QUEEN_OF_PAIN].map((hero) => [hero.id, Object.freeze(hero)]),
));
const playableHeroes = Object.freeze(Object.values(HEROES).filter((hero) => hero.playable));

export function getHeroDef(heroId) {
  return Object.hasOwn(HEROES, heroId) ? HEROES[heroId] : undefined;
}

export function getPlayableHeroes() {
  return playableHeroes;
}

export function pickBotHero(rng) {
  return playableHeroes[Math.floor(rng() * playableHeroes.length)].id;
}

export function isHeroPlayable(heroId) {
  return getHeroDef(heroId)?.playable === true;
}

export function requirePlayableHero(heroId) {
  if (!isHeroPlayable(heroId)) throw new RangeError(`Герой недоступен: ${heroId}`);
  return getHeroDef(heroId);
}

export function resolveMirrorHeroPick(pickA, pickB, rng = createSeededRandom()) {
  return pickA === pickB || rng() < 0.5 ? pickA : pickB;
}
