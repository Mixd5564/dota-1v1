const icon = (name) => `/assets/icons/${name}.png`;

export const QUEEN_OF_PAIN = {
  id: 'queen_of_pain',
  name: 'Queen of Pain',
  playable: false,
  comingSoon: true,
  primaryAttribute: 'int',
  attackType: 'ranged',
  portrait: icon('hero_queenofpain'),
  innate: {
    name: 'Bondage', icon: icon('innate_icon'),
    description: 'Возвращает ближайшим врагам часть урона, полученного от их заклинаний.',
  },
  abilities: {
    Q: { name: 'Shadow Strike', icon: icon('queenofpain_shadow_strike'), description: 'Отравленный кинжал замедляет жертву и наносит периодический урон.' },
    W: { name: 'Blink', icon: icon('queenofpain_blink'), description: 'Мгновенно перемещает героиню на небольшое расстояние.' },
    E: { name: 'Scream of Pain', icon: icon('queenofpain_scream_of_pain'), description: 'Крик наносит урон всем врагам вокруг героини.' },
    R: { name: 'Sonic Wave', icon: icon('queenofpain_sonic_wave'), description: 'Мощная звуковая волна наносит чистый урон и отталкивает врагов.' },
  },
};
