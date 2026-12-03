const icon = (name) => `/assets/icons/${name}.png`;
const scale = (distance) => Number((distance * .57).toFixed(2));

export const PUDGE_SPELLS = {
  hook: { range: [850, 875, 900, 925].map(scale), speed: scale(1450), radius: scale(100), mana: 110,
    cooldown: [18, 16, 14, 12], damage: [150, 220, 290, 360] },
  rot: { radius: scale(250), dps: [30, 60, 90, 120], slow: [.14, .20, .26, .32], tick: .2 },
  fleshHeap: { duration: 7, block: [7, 14, 21, 28], mana: [35, 40, 45, 50], cooldown: [20, 18, 16, 14] },
  dismember: { range: scale(160), mana: [100, 130, 170], cooldown: [30, 25, 20],
    duration: 3, creepDuration: 6, dps: [60, 90, 120], strength: [.3, .6, .9], tick: .5 },
};

const aghanim = {
  scepter: { extraRadius: scale(200), extraDps: 100, healReduction: .20,
    description: 'Rot получает +200 к радиусу и +100 маг. урона/с. Лечение и регенерация врагов в ауре снижаются на 20%.' },
  shard: { extraRange: scale(150), cooldownReduction: 5,
    description: 'Dismember получает +150 к дальности и −5 с перезарядки.' },
};

const talents = {
  tiers: [
    { level: 10, extraLevel: 27, left: 'pudgeArmor', right: 'rotSlow' },
    { level: 15, extraLevel: 28, left: 'hookDamage', right: 'spellLifesteal' },
    { level: 20, extraLevel: 29, left: 'hookCooldown', right: 'dismemberDuration' },
    { level: 25, extraLevel: 30, left: 'graftAndHeap', right: 'dismemberDamage' },
  ],
  values: { pudgeArmor: 4, rotSlow: .12, hookDamage: 120, spellLifesteal: .08,
    hookCooldown: 4, dismemberDuration: .8, graftAndHeap: .5, dismemberDamage: .5 },
  labels: {
    pudgeArmor: '+4 к броне', rotSlow: '+12% к замедлению Rot',
    hookDamage: '+120 урона Meat Hook', spellLifesteal: '+8% к магическому вампиризму',
    hookCooldown: '−4 с перезарядки Meat Hook', dismemberDuration: '+0,8 с Dismember',
    graftAndHeap: '×1,5 к блоку Flesh Heap и бонусу Graft Flesh', dismemberDamage: '+50% к урону и лечению Dismember',
  },
};

export const PUDGE = {
  id: 'pudge',
  name: 'Pudge',
  playable: true,
  primaryAttribute: 'str',
  attackType: 'melee',
  portrait: icon('hero_pudge'),
  stats: { moveSpeed: 280, turnRate: 9, radius: 25, maxHp: 670, armor: 0, attackDamage: 70,
    attackRange: scale(175), baseAttackTime: 1.7, attackPoint: .5, projectileSpeed: 0, ranged: false },
  attributes: { str: 25, agi: 14, int: 16 },
  attributeGrowth: { str: 3, agi: 1.4, int: 1.8 },
  resources: { maxMana: 267, manaRegen: 2, hpRegen: 2.5 },
  initAbilities() {
    return {
      abilities: { meat_hook: 0, rot: 0, flesh_heap: 0, dismember: 0 },
      abilityCooldowns: { Q: 0, W: 0, E: 0, R: 0 },
      casting: null, souls: 0, talents: {}, graftFleshStacks: 0,
    };
  },
  innate: {
    name: 'Graft Flesh', icon: icon('pudge_graft_flesh'),
    strengthPerStack: [1.1, 1.4, 1.7, 2],
    description: 'Навсегда повышает силу за убийства вражеских героев.',
  },
  abilities: {
    Q: { key: 'meat_hook', name: 'Meat Hook', icon: icon('pudge_meat_hook'), description: 'Бросает крюк и притягивает первую задетую цель.' },
    W: { key: 'rot', name: 'Rot', icon: icon('pudge_rot'), description: 'Ядовитое облако ранит Pudge и замедляет врагов.' },
    E: { key: 'flesh_heap', name: 'Flesh Heap', icon: icon('pudge_flesh_heap'), description: 'Временно блокирует часть каждого попадания.' },
    R: { key: 'dismember', name: 'Dismember', icon: icon('pudge_dismember'), description: 'Удерживает жертву, наносит урон и лечит Pudge.' },
  },
  talents,
  aghanim,
};

export const isPudge = (hero) => hero?.heroId === PUDGE.id;
export const graftPerStack = (hero) => PUDGE.innate.strengthPerStack[hero.abilities?.dismember ?? 0]
  * (hero.talents?.graftAndHeap ? 1 + talents.values.graftAndHeap : 1);
export const graftStrength = (hero) => (hero.graftFleshStacks ?? 0) * graftPerStack(hero);

export function updateGraftStats(hero, before) {
  const delta = graftStrength(hero) - before;
  hero.maxHp += delta * 22;
  if (hero.alive) hero.hp += delta * 22;
  hero.attackDamage += delta;
  hero.baseAttackDamage += delta;
  hero.hpRegen += delta * .1;
}

export function gainGraftFlesh(hero, stacks = 1) {
  const before = graftStrength(hero);
  hero.graftFleshStacks += stacks;
  updateGraftStats(hero, before);
}
