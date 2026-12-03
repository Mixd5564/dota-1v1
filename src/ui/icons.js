function svgURI(markup) {
  return `data:image/svg+xml,${encodeURIComponent(markup)}`;
}

function tile(light, dark, art) {
  return svgURI(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs><linearGradient id="metal" x2="1" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>
    <path fill="#11191f" d="M0 0h64v64H0z"/>
    <path fill="url(#metal)" opacity=".32" d="M0 0h64v64H0z"/>
    <path d="M8 51V13l5-5h38l5 5v38l-5 5H13z" fill="none" stroke="${light}" opacity=".3"/>
    ${art}
  </svg>`);
}

function fracture(color, y) {
  return tile(color, '#4b262e', `<path d="m11 49 14-9 7 ${y - 40} 7 ${40 - y} 14 9-15-4-6 7-6-7z" fill="url(#metal)" stroke="${color}" stroke-width="1.5"/>
    <path d="m18 53 14 4 14-4M17 30l-3-5m33 5 3-5" fill="none" stroke="${color}" stroke-width="2"/>`);
}

function bottle(fill, color, rune = '') {
  return tile(color, '#213447', `<path d="M25 10h14v13l7 9v16l-5 5H23l-5-5V32l7-9z" fill="#172c36" stroke="#d1ebe4" stroke-width="2"/>
    ${fill < 48 ? `<path d="M21 ${fill}h22V47l-4 3H25l-4-3z" fill="${color}" opacity=".85"/>` : ''}
    <path d="M25 10h14v6H25zm-2 18h2v15h-2z" fill="#e4c79b"/>${rune}`);
}

const leaf = '<path d="M16 45c4-18 13-29 33-29-3 16-13 26-28 28m-7 8 25-25" fill="url(#metal)" stroke="#c9e6a1" stroke-width="2"/>';
const blade = '<path d="m23 46 6-8-4-4 4-4 5 4L47 16l3-3-1 8-13 17 5 4-3 4-5-4-5 8z" fill="#e3d4ad" stroke="#685839"/>';
const shield = '<path d="m32 13 16 7v14c-1 9-8 15-16 19-8-4-15-10-16-19V20z" fill="url(#metal)" stroke="#dfc899" stroke-width="2"/><path d="M32 19v28m-10-20h20" stroke="#433b32" stroke-width="2"/>';
const boot = '<path d="M23 12h18l-5 23 5 4 12 3v9H13v-9l8-5z" fill="url(#metal)" stroke="#e6bf84" stroke-width="2"/><path d="m24 23 14 2m-15 4 14 2M14 47h38" stroke="#513925" stroke-width="2"/>';
const flame = '<path d="M34 12c9 15 13 19 12 29-1 8-7 13-14 13-9 0-15-5-15-13 0-6 3-11 9-17-1 8 2 10 4 11 4-6 5-14 4-23z" fill="url(#metal)" stroke="#ffce94" stroke-width="2"/>';
const emblem = (path) => `<path d="${path}" fill="none" stroke="#fff3cf" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;

export const FALLBACK_ICON = tile('#e5c588', '#424951', '<path d="m32 16 16 16-16 16-16-16z" fill="none" stroke="#ddc392" stroke-width="2"/><circle cx="32" cy="32" r="3" fill="#ddc392"/>');
const iconDirectory = `${import.meta.env?.BASE_URL ?? '/'}assets/icons/`;
const SVG_ICONS = {
  portrait: `${iconDirectory}ash-weaver.svg`,
  Q: fracture('#ffb47c', 22), W: fracture('#f68d86', 16), E: fracture('#ed879e', 10),
  D: tile('#c49dd5', '#4d365c', shield + '<path d="m23 22 7 9-3 8m13-11-6 7 3 8" stroke="#301d38" stroke-width="2" fill="none"/>'),
  R: tile('#c58ecb', '#463252', '<circle cx="32" cy="32" r="18" fill="none" stroke="#dda4d7" stroke-width="2"/><path d="M32 11v42M11 32h42M17 17l30 30m0-30L17 47" stroke="#c98db6" stroke-width="2"/><circle cx="32" cy="32" r="7" fill="#f3c1e3"/>'),
  innate: tile('#90dec9', '#335362', '<path d="M20 40c0-13 12-26 12-26s12 13 12 26c0 7-5 11-12 11s-12-4-12-11z" fill="url(#metal)" stroke="#aeefdb" stroke-width="2"/><path d="M26 39h12m-6-8v14" stroke="#143f42" stroke-width="2"/>'),
  iron_branch: tile('#a8c782', '#4d5134', '<path d="m19 50 21-35m-8 13-13-7m15 5 13-5m-23 19-9-6" stroke="#d7bc83" stroke-width="4" fill="none"/>'),
  tango: tile('#a8c782', '#3f594b', leaf),
  faerie_fire: tile('#faab70', '#793f48', flame),
  salve: tile('#bde9a1', '#416454', '<path d="M24 12h16v8l5 9v21l-4 4H23l-4-4V29l5-9z" fill="url(#metal)" stroke="#f1f3cc" stroke-width="2"/><path d="M32 30v15m-7-7h14" stroke="#efffd2" stroke-width="2"/>'),
  boots: tile('#d6ae71', '#694735', boot),
  wraith_band: tile('#bfa0e6', '#514066', '<path d="m14 36 8-15h20l8 15-8 10H22z" fill="url(#metal)" stroke="#dac8fb" stroke-width="2"/><path d="m32 18 8 14-8 10-8-10z" fill="#d9b7f2"/>'),
  bottle_3: bottle(29, '#75cccf'), bottle_2: bottle(35, '#75cccf'),
  bottle_1: bottle(42, '#75cccf'), bottle_0: bottle(50, '#7a929a'),
  bottle_dd: bottle(29, '#679ee7', emblem('m25 41 12-12m-8 2h8v8')),
  bottle_haste: bottle(29, '#f2806f', emblem('M36 25 26 38h8l-5 8')),
  bottle_regen: bottle(29, '#7bd89c', emblem('M32 28v16m-7-8h14')),
  bottle_arcane: bottle(29, '#b68aeb', emblem('m32 27 7 9-7 9-7-9z')),
  bottle_shield: bottle(29, '#99dcff', emblem('M32 29l6 3v5l-6 6-6-6v-5z')),
  bottle_invis: bottle(29, '#dbc3ff', emblem('M24 36q8-11 16 0-8 10-16 0zm2 6 12-12')),
  observer_ward: tile('#efc16f', '#5b462f', '<path d="M12 31q20-28 40 0-20 28-40 0z" fill="#d6a452" stroke="#f5dcab" stroke-width="2"/><circle cx="32" cy="31" r="7" fill="#242432"/><circle cx="34" cy="29" r="2" fill="#fff4ca"/>'),
  magic_stick: tile('#a9dcbf', '#3c5040', '<path d="m19 52 23-37 5 3-24 37z" fill="#c39568" stroke="#f1cf9a"/><path d="m36 22 4-9 9-4 4 8-6 9z" fill="#9eecd0" stroke="#def9e9" stroke-width="2"/>'),
  magic_wand: tile('#d2bbe7', '#484160', '<path d="m18 53 23-30 5 4-24 30z" fill="#ccab81" stroke="#f7e0b8"/><path d="m41 12 9-5 5 9-5 10-10-1-7-7z" fill="#c1aff5" stroke="#f0deff" stroke-width="2"/><path d="m16 22 3-7 2 7 6 2-6 3-2 6-3-6-6-3z" fill="#e9d6ff"/>'),
  power_treads: tile('#e0b779', '#594233', boot + '<path d="M15 46h37m-28-27 13 3m-15 10 12 3" stroke="#e2d49b" stroke-width="2"/>'),
  infused_raindrops: tile('#8fd0f2', '#2d4b69', '<path d="m32 11 13 21a15 15 0 1 1-26 0z" fill="url(#metal)" stroke="#d1f0fd" stroke-width="2"/><path d="M25 36q-3 7 4 10m8-25 5 9" fill="none" stroke="#e2f7ff" stroke-width="2"/>'),
  blink_dagger: tile('#99cef4', '#364775', blade + '<path d="m15 33 12-12m6-7 5-5M13 45l6-6m12 15 15-15 5-2" fill="none" stroke="#afe7ff" stroke-width="2"/>'),
  tp_scroll: tile('#92caff', '#344b77', '<path d="M22 16h25q-5 3-5 10v18H17q5-3 5-10z" fill="#eadfbd" stroke="#fff4d4" stroke-width="2"/><path d="M28 25h8m-8 6h8m-8 6h5" stroke="#5176a0" stroke-width="2"/><circle cx="40" cy="43" r="5" fill="#ac4050"/>'),
  courier: tile('#edca88', '#473d42', '<path d="M32 34Q21 12 8 17q8 22 24 23 16-1 24-23-13-5-24 17z" fill="#ecd8b4" stroke="#fff0ce" stroke-width="2"/><rect x="25" y="31" width="14" height="15" rx="3" fill="#ad7642" stroke="#fff0ce" stroke-width="2"/>'),
  fountain: tile('#8fd9cb', '#38585f', emblem('M32 16c4 9 12 15 12 25a12 12 0 0 1-24 0c0-10 8-16 12-25zM26 41h12m-6-6v12')),
  damage: tile('#b7a480', '#3c4649', blade), armor: tile('#cdb487', '#505a62', shield),
  speed: tile('#c7b78e', '#4c544d', boot),
  tower: tile('#c9b181', '#424956', emblem('M17 49h30m-25 0 3-27-6-4v-8h8v6h10v-6h8v8l-6 4 3 27M31 49V36h3v13')),
  creep: tile('#b3c18b', '#485041', shield + blade),
  clarity: tile('#b9ecff', '#294e84', emblem('M25 12h14v9l8 13-5 17H22l-5-17 8-13Zm7 14-7 12h7l-2 7 11-13h-8Z')),
  fear: tile('#ffadba', '#582148', '<path d="M32 9 46 20l5 13-8 9-4 12-7-6-7 6-4-12-8-9 5-13Z" fill="#ec91bc" stroke="#ffd2db" stroke-width="2"/><path d="m19 28 11 5-4 6-7-5zm26 0-11 5 4 6 7-5zM32 37l4 7h-8z" fill="#3c182d"/>'),
  gold: tile('#e7ba66', '#614b2a', '<circle cx="32" cy="32" r="18" fill="url(#metal)" stroke="#ffe5a5" stroke-width="2"/><path d="m32 21 9 11-9 11-9-11z" fill="none" stroke="#735225" stroke-width="2"/>'),
};

const PNG_FILES = {
  portrait: 'hero.png',
  innate: 'ability_innate.png',
  Q: 'ability_q.png', W: 'ability_w.png', E: 'ability_e.png', D: 'ability_d.png', R: 'ability_r.png',
  feast: 'nevermore_frenzy.png',
  iron_branch: 'item_iron_branch.png', tango: 'item_tango.png', faerie_fire: 'item_faerie_fire.png',
  salve: 'item_salve.png', clarity: 'item_clarity.png', boots: 'item_boots.png', wraith_band: 'item_wraith_band.png',
  bottle_3: 'item_bottle_3.png', bottle_2: 'item_bottle_2.png',
  bottle_1: 'item_bottle_1.png', bottle_0: 'item_bottle_0.png',
  bottle_dd: 'item_bottle_dd.png', bottle_haste: 'item_bottle_haste.png',
  bottle_regen: 'item_bottle_regen.png', bottle_arcane: 'item_bottle_arcane.png',
  observer_ward: 'item_observer_ward.png',
  magic_stick: 'item_magic_stick.png', magic_wand: 'item_magic_wand.png',
  power_treads: 'item_power_treads.png', infused_raindrops: 'item_infused_raindrops.png',
  blink_dagger: 'item_blink_dagger.png',
  tp_scroll: 'item_tpscroll.png',
  courier: 'courier.png',
  ward_sentry: 'ward_sentry.png',
  enchanted_mango: 'enchanted_mango.png', blood_grenade: 'blood_grenade.png', quelling_blade: 'quelling_blade.png',
  circlet: 'circlet.png', slippers: 'slippers.png', mantle: 'mantle.png', gauntlets: 'gauntlets.png',
  null_talisman: 'null_talisman.png', bracer: 'bracer.png', wind_lace: 'wind_lace.png', void_stone: 'void_stone.png',
  phase_boots: 'phase_boots.png', arcane_boots: 'arcane_boots.png', gloves: 'gloves.png',
  belt_of_strength: 'belt_of_strength.png', boots_of_elves: 'boots_of_elves.png', robe: 'robe.png',
  ogre_axe: 'ogre_axe.png', blade_of_alacrity: 'blade_of_alacrity.png',
  kaya: 'kaya.png', sange: 'sange.png', yasha: 'yasha.png', kaya_and_sange: 'kaya_and_sange.png',
  sange_and_yasha: 'sange_and_yasha.png', yasha_and_kaya: 'yasha_and_kaya.png',
  staff_of_wizardry: 'staff_of_wizardry.png', cyclone: 'cyclone.png', recipe: 'recipe.png',
  ultimate_scepter: 'ultimate_scepter.png', aghanims_shard: 'aghanims_shard.png',
};

export const ICONS = Object.freeze({
  ...SVG_ICONS,
  ...Object.fromEntries(Object.entries(PNG_FILES).map(([key, file]) => [key, iconDirectory + file])),
});

const TREAD_COLORS = {
  str: [1.73, .24, .26],
  int: [.22, .72, 1.86],
  agi: [.17, 1.48, .77],
};
const TREAD_ICONS = new Map();
let treadIconsReady;

export function prepareTreadIcons() {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve();
  return treadIconsReady ??= new Promise((resolve) => {
    const boot = new Image();
    boot.onload = () => {
      try {
        const surface = document.createElement('canvas');
        surface.width = boot.naturalWidth;
        surface.height = boot.naturalHeight;
        const paint = surface.getContext('2d');
        if (!paint) return;
        paint.drawImage(boot, 0, 0);
        const original = paint.getImageData(0, 0, surface.width, surface.height);
        const tinted = paint.createImageData(surface.width, surface.height);
        for (const [attribute, color] of Object.entries(TREAD_COLORS)) {
          tinted.data.set(original.data);
          for (let i = 0; i < original.data.length; i += 4) {
            const r = original.data[i], g = original.data[i + 1], b = original.data[i + 2];
            const leather = Math.min(1, Math.max(0, (r - b - 9) / 27));
            const light = r * .24 + g * .63 + b * .13;
            for (let channel = 0; channel < 3; channel++) {
              const from = original.data[i + channel];
              const to = light * color[channel] + Math.max(0, light - 100) * .54;
              tinted.data[i + channel] = from + (to - from) * leather;
            }
          }
          paint.putImageData(tinted, 0, 0);
          TREAD_ICONS.set(`power_treads_${attribute}`, surface.toDataURL('image/png'));
        }
      } catch {
        // A missing or unreadable image keeps the original icon as fallback.
      } finally {
        resolve();
      }
    };
    boot.onerror = resolve;
    boot.src = ICONS.power_treads;
  });
}

function isTreadVariant(key) {
  return key?.startsWith('power_treads_') && Object.hasOwn(TREAD_COLORS, key.slice('power_treads_'.length));
}

function iconSource(key) {
  if (key?.startsWith('/assets/icons/')) return key;
  return TREAD_ICONS.get(key) ?? (isTreadVariant(key) ? ICONS.power_treads : ICONS[key]) ?? FALLBACK_ICON;
}

export function getItemIcon(item) {
  if (!item) return null;
  if (item.id.startsWith('recipe_')) return 'recipe';
  if (item.id === 'power_treads' && Object.hasOwn(TREAD_COLORS, item.treadAttr)) return `power_treads_${item.treadAttr}`;
  if (item.id !== 'bottle') return item.id;
  const rune = `bottle_${item.storedRune}`;
  return item.storedRune && Object.hasOwn(ICONS, rune) ? rune : `bottle_${item.charges ?? 3}`;
}

export function iconMarkup(key, className = '', field = '') {
  return `<img class="hud-icon ${className}" data-icon="${key ?? ''}"${field ? ` data-field="${field}"` : ''}
    ${key ? `src="${iconSource(key)}"` : 'hidden'} alt="" draggable="false">`;
}

export function setIcon(image, key) {
  if ((image.dataset.icon || null) === key) return;
  image.dataset.icon = key ?? '';
  image.hidden = !key;
  if (key) {
    image.src = iconSource(key);
    if (isTreadVariant(key) && !TREAD_ICONS.has(key)) void prepareTreadIcons().then(() => {
      if (image.dataset.icon === key && TREAD_ICONS.has(key)) image.src = TREAD_ICONS.get(key);
    });
  }
  else image.removeAttribute('src');
}

export function attachIconFallbacks(root) {
  for (const image of root.querySelectorAll('[data-icon]')) {
    image.addEventListener('error', () => {
      const current = image.getAttribute('src');
      if (!current || current === FALLBACK_ICON) return;
      const fallback = SVG_ICONS[isTreadVariant(image.dataset.icon) ? 'power_treads' : image.dataset.icon];
      image.src = fallback && current !== fallback ? fallback : FALLBACK_ICON;
    });
  }
}
