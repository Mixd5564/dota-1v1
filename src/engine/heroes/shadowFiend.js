export const HERO_ATTRIBUTES = { str: 19, agi: 20, int: 16 };
export const HERO_ATTRIBUTE_GROWTH = { str: 3, agi: 3, int: 3 };

export const HERO = {
  moveSpeed: 305,
  turnRate: 9, // Radians per second.
  radius: 22,
  maxHp: 600,
  armor: 2,
  attackDamage: 52,
  attackRange: 285,
  baseAttackTime: 1.8,
  attackPoint: 0.35,
  projectileSpeed: 800,
};

export const FEAST = {
  name: 'Feast of Souls', mana: 75, souls: 5, cooldown: 16, duration: 8,
  attackSpeed: [40, 50, 60, 70], castSpeed: .20, bonusSouls: 1,
  description: 'Ускоряет атаки и заклинания. Добивания и убийства дают дополнительную душу.',
};

export const NECROMASTERY = {
  limit: 20,
  damageLevels: [1, 3, 6, 9],
  creepSouls: 1,
  heroSouls: 3,
  deathLossFraction: 0.4,
};

export const AGHANIM = {
  scepter: { id: 'ultimate_scepter', souls: 5, cooldown: 30, returnDamage: 0.4, returnHeal: 1 },
  shard: { id: 'aghanims_shard', razeCooldown: 2, slowPerStack: 0.12 },
};

export const RAZE = { radius: 80, distances: { Q: 105, W: 230, E: 355 } };
export const PRESENCE = { radius: 480, reductions: [0, 4, 5, 6, 7] };
export const REQUIEM_FEAR = Object.freeze({ perWave: .7, cap: 2.15 });
export const REQUIEM_LEVELS = [6, 12, 18];

export const TALENT_TIERS = [
  { level: 10, extraLevel: 27, left: 'feastAttackSpeed', right: 'razeStackDamage' },
  { level: 15, extraLevel: 28, left: 'razeDamage', right: 'presenceBuildings' },
  { level: 20, extraLevel: 29, left: 'requiemSlowDuration', right: 'soulDamage' },
  { level: 25, extraLevel: 30, left: 'razeAttack', right: 'feastCastSpeed' },
];

export const TALENT_VALUES = {
  feastAttackSpeed: 30, razeStackDamage: 30, razeDamage: 120, presenceBuildings: 1,
  requiemSlowDuration: 1, soulDamage: 2, razeAttack: 1, feastCastSpeed: .30,
};

export const TALENT_LABELS = {
  feastAttackSpeed: `+${TALENT_VALUES.feastAttackSpeed} к скорости атаки от Feast of Souls`,
  razeStackDamage: `+${TALENT_VALUES.razeStackDamage} к доп. урону за попадание Shadowraze`,
  razeDamage: `+${TALENT_VALUES.razeDamage} к урону от Shadowraze`,
  presenceBuildings: 'Presence of the Dark Lord действует на постройки',
  requiemSlowDuration: '+1 с замедления от Requiem of Souls',
  soulDamage: `+${TALENT_VALUES.soulDamage} к урону за душу`,
  razeAttack: 'Shadowraze наносит урон от атак',
  feastCastSpeed: `Feast of Souls ускоряет заклинания на ${TALENT_VALUES.feastCastSpeed * 100}%`,
};

const icon = (name) => '/assets/icons/' + name + '.png';

export const SHADOW_FIEND = {
  id: 'shadow_fiend',
  name: 'Shadow Fiend',
  playable: true,
  primaryAttribute: 'agi',
  attackType: 'ranged',
  portrait: icon('hero'),
  stats: HERO,
  attributes: HERO_ATTRIBUTES,
  attributeGrowth: HERO_ATTRIBUTE_GROWTH,
  resources: { maxMana: 280, manaRegen: 2, hpRegen: 1.5 },
  initAbilities() {
    return {
      abilities: { raze: 0, feast: 0, presence: 0, requiem: 0 },
      abilityCooldowns: { Q: 0, W: 0, E: 0, D: 0, R: 0 },
      casting: null,
      souls: 0,
      talents: {},
    };
  },
  innate: {
    name: 'Necromastery', icon: icon('ability_innate'), ...NECROMASTERY,
    description: 'Души за добивания усиливают атаки.',
  },
  abilities: {
    Q: { key: 'raze', name: 'Shadowraze (Near)', icon: icon('ability_q'), description: 'Разлом рядом с героем.' },
    W: { key: 'raze', name: 'Shadowraze (Medium)', icon: icon('ability_w'), description: 'Разлом на средней дистанции.' },
    E: { key: 'raze', name: 'Shadowraze (Far)', icon: icon('ability_e'), description: 'Разлом на дальней дистанции.' },
    D: { key: 'feast', ...FEAST, icon: icon('nevermore_frenzy'), description: 'Ускоряет атаки и касты, даёт больше душ.' },
    P: { key: 'presence', name: 'Presence of the Dark Lord', icon: icon('ability_d'), description: 'Аура снижает броню врагов.' },
    R: { key: 'requiem', name: 'Requiem of Souls', icon: icon('ability_r'), description: 'Волны душ ранят, замедляют и пугают.' },
  },
  talents: { tiers: TALENT_TIERS, values: TALENT_VALUES, labels: TALENT_LABELS },
  aghanim: AGHANIM,
};
