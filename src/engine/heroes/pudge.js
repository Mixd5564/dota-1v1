const icon = (name) => `/assets/icons/${name}.png`;

export const PUDGE = {
  id: 'pudge',
  name: 'Pudge',
  playable: false,
  comingSoon: true,
  primaryAttribute: 'str',
  attackType: 'melee',
  portrait: icon('hero_pudge'),
  innate: {
    name: 'Graft Flesh', icon: icon('pudge_graft_flesh'),
    description: 'Навсегда повышает силу за убийства вражеских героев поблизости.',
  },
  abilities: {
    Q: { name: 'Meat Hook', icon: icon('pudge_meat_hook'), description: 'Бросает крюк и притягивает первую задетую цель.' },
    W: { name: 'Rot', icon: icon('pudge_rot'), description: 'Ядовитое облако ранит Pudge и замедляет врагов вокруг него.' },
    E: { name: 'Flesh Heap', icon: icon('pudge_flesh_heap'), description: 'Временно блокирует часть получаемого урона.' },
    R: { name: 'Dismember', icon: icon('pudge_dismember'), description: 'Удерживает жертву, нанося ей урон и восстанавливая здоровье Pudge.' },
  },
};
