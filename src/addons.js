// Add-ons: features only some servers have, kept apart from the dashboard every server gets. People using the
// site know them as "extensions" (Admin → Extensions, #/admin/extensions); the code, the ADDONS and ADDON_OPTS
// settings, the API's fields and the /addons/ files keep the old name, so nothing stored or linked had to move.
//
// An add-on is a folder, public/addons/<id>/, with a script that registers itself with the dashboard
// (window.MCS_ADDONS, read by public/app.js: see "add-ons" there for the hooks) and usually a stylesheet.
// A server has the add-ons named in its ADDONS setting (comma separated); the Worker puts only those on
// its page (src/index.js), so no other server loads or shows any of it. A server's owners and admins switch
// them on and off on Admin → Server, except an add-on marked `superOnly`, which only the site's operators
// (SUPER_ADMIN_EMAIL) can switch, and which its owners and admins see only while it's on.
//
// An add-on can have a page of its own, with a tab in the top bar (the `page` hook in public/app.js), and
// routes of its own in the Worker, which answer only where it's switched on (hasAddon, below).
//
// An add-on can also have settings, which a server's admins set on Admin → Extensions once it has the add-on, kept in
// the server's ADDON_OPTS setting: `options: { key: { name, about, type?, … } }`, each one of
//   (no type)        on or off (false until switched on)
//   type: 'text'     a line of text: `max` characters at most, `placeholder` (shown when it's empty, which is its
//                    default), `list: true` for ids separated by commas (each checked against ID_LIST_RE)
//   type: 'choice'   one of `choices: [[value, label]]`, the first by default
// `section` groups them under a small heading on Admin → Extensions.
//
// An add-on can also have a part in the Worker, server.js in its folder (bundled in here, never served as a file:
// public/.assetsignore), given as `server`: its own API routes (answered only where it's on, src/api.js) and what it
// keeps from each gear upload (src/gear.js). See public/addons/mmocore/server.js.
//
// To add one: make the folder, list it here, and switch it on for the server.
import * as mmocoreServer from '../public/addons/mmocore/server.js';

export const ADDONS = {
  eggsmp: {
    name: 'Egg SMP eggs',
    about: 'Each player’s egg on their page (abilities, level, energy), in their 3D model’s off hand with its particles, and an Egg field on Admin → Players.',
    scripts: ['/addons/eggsmp/addon.js'],
    styles: ['/addons/eggsmp/addon.css'],
    // made for one server's own datapack, so it isn't offered to everyone
    superOnly: true,
  },
  advancements: {
    name: 'Advancements tab',
    about: 'An Advancements page, made for all-advancements runs: how far the whole server is, what’s left and who’s closest, who earned what first, and the same for each team. Needs the server mod.',
    scripts: ['/addons/advancements/addon.js'],
    styles: ['/addons/advancements/addon.css'],
    options: {
      shared: {
        name: 'Advancements are shared',
        about: 'For servers where everyone gets an advancement as soon as anyone earns it, so who earned it means nothing. The Advancements page then leaves players out: no names, no first-to-earn, no Players list.',
      },
    },
  },
  mmocore: {
    name: 'MMOCore RPG',
    about: 'For RPG servers built on MMOCore: each player’s level, class, professions, attributes, stats, skills and equipment on their page (custom items included), their level over time, and an RPG tab with the top levels, classes, professions, guilds and recent level-ups. Needs the Paper plugin and PlaceholderAPI.',
    scripts: ['/addons/mmocore/addon.js'],
    styles: ['/addons/mmocore/addon.css'],
    server: mmocoreServer,
    options: {
      notab: {
        section: 'RPG tab',
        name: 'No RPG tab',
        about: 'Keep the RPG stats on players’ pages only, without the RPG tab of top levels, classes and guilds.',
      },
      tab: {
        section: 'RPG tab',
        type: 'text', max: 16, placeholder: 'RPG',
        name: 'Tab name',
        about: 'What the tab in the top bar (and its page) is called, like “Classes” or your RPG’s own name.',
      },
      profile: {
        section: 'Player pages',
        type: 'choice', choices: [['short', 'Short'], ['full', 'Everything']],
        name: 'RPG profile opens',
        about: 'Short shows the top professions and the key stats, with Show more for the rest; Everything opens it all. Each visitor’s own pick is remembered over this.',
      },
      noequip: { section: 'Player pages', name: 'Leave out equipment', about: 'No equipment slots on the Character card (the 3D model still wears it).' },
      noquest: { section: 'Player pages', name: 'Leave out quests', about: 'Don’t show the quest a player is on.' },
      noguilds: { section: 'Player pages', name: 'Leave out guilds and parties', about: 'Don’t show which guild or party anyone is in, on their page or on the RPG tab.' },
      keystats: {
        section: 'Stats',
        type: 'text', list: true, max: 400, placeholder: 'attack_damage, max_health, max_mana, defense …',
        name: 'Key stats',
        about: 'The stats a short RPG profile shows, in order, by their MMOCore or MythicLib id. Blank picks the usual ones. Ones a player doesn’t have are skipped.',
      },
      hidestats: {
        section: 'Stats',
        type: 'text', list: true, max: 400, placeholder: 'luck, pvp_damage …',
        name: 'Stats left out',
        about: 'Stats never shown, by id, even when the plugin sends them.',
      },
      stamina: {
        section: 'Names',
        type: 'text', max: 24, placeholder: 'Stamina',
        name: 'Stamina is called',
        about: 'Mana takes each class’s own name from MMOCore; stamina and stellium can be renamed here.',
      },
      stellium: { section: 'Names', type: 'text', max: 24, placeholder: 'Stellium', name: 'Stellium is called', about: '' },
    },
  },
};

// The add-ons a server's settings switch on, in the order above; names this site doesn't have are dropped.
export const addonList = (settings) => {
  const on = new Set(String(settings?.ADDONS || '').split(',').map((s) => s.trim()));
  return Object.keys(ADDONS).filter((id) => on.has(id));
};

// Whether a server (its settings, or the env made from them: src/tenantenv.js) has an add-on switched on.
export const hasAddon = (settings, id) => addonList(settings).includes(id);

// Whether this sign-in may switch an add-on on or off here: owners and admins (src/roles.js canManage), and only
// the site's operators for one marked superOnly.
export const canSwitchAddon = (id, perms, canManage) => !!ADDONS[id] && (perms.super || (canManage && !ADDONS[id].superOnly));

// A list setting's ids: letters, digits, _ . - : (stat ids, item ids).
const ID_LIST_RE = /^[A-Za-z0-9_.:-]{1,48}$/;

// A setting's value as given, checked against its kind: the value to keep, or undefined if it isn't one.
export function cleanOption(spec, v) {
  if (!spec.type) return typeof v === 'boolean' ? v : undefined;
  if (spec.type === 'choice') return spec.choices.some(([c]) => c === v) ? v : undefined;
  if (spec.type === 'text') {
    if (typeof v !== 'string') return undefined;
    const t = v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
    if (t.length > (spec.max || 60)) return undefined;
    if (!spec.list) return t;
    const ids = t.split(',').map((x) => x.trim()).filter(Boolean);
    return ids.every((x) => ID_LIST_RE.test(x)) ? ids.join(', ') : undefined;
  }
  return undefined;
}
// What a setting is until it's set: off, the first choice, or empty text.
const optionDefault = (spec) => (!spec.type ? false : spec.type === 'choice' ? spec.choices[0][0] : '');

// The settings of the add-ons a server has, as they're set: { addonId: { key: value } } (true|false, a choice, or
// text). Settings of add-ons it doesn't have, and ones this site doesn't know, aren't there.
export function addonOptions(settings) {
  let saved = {};
  try { saved = JSON.parse(settings?.ADDON_OPTS || '{}') || {}; } catch { /* unreadable: all as they come */ }
  const out = {};
  for (const id of addonList(settings)) {
    if (!ADDONS[id].options) continue;
    out[id] = Object.fromEntries(Object.entries(ADDONS[id].options).map(([key, spec]) => {
      const v = cleanOption(spec, saved?.[id]?.[key]);
      return [key, v === undefined ? optionDefault(spec) : v];
    }));
  }
  return out;
}
export const addonOption = (settings, id, key) => addonOptions(settings)[id]?.[key] === true;
