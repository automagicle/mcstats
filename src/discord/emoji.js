// Application emojis (Developer Portal → the app → Emoji). Only the names in UPLOAD_NAMES need uploading;
// everything else stays as a short Unicode stand-in so replies don’t depend on dozens of custom icons.
import { discord } from './api.js';
import { iconNames } from './icons.js';

export const UPLOAD_NAMES = iconNames();

// name -> what to show when that emoji isn’t on the app yet.
const FALLBACK = {
  mcstats: '🟩',
  grass: '🟩',
  clock: '🕒',
  sword: '⚔',
  skull: '☠',
  star: '✦',
  compass: '🧭',
  diamond: '💎',
  book: '📖',
  player: '🙂',
  emerald: '🟢',
  bow: '🏹',
  tnt: '💥',
  // Unicode-only (no PNG to upload): status, ranks, meters, death causes that share an icon.
  status_up: '🟢',
  status_down: '🔴',
  status_paused: '⏸',
  status_unknown: '⚪',
  sun: '☀',
  trophy: '🏆',
  chat: '💬',
  door: '▶',
  chart: '📈',
  rank1: '🥇',
  rank2: '🥈',
  rank3: '🥉',
  bar: '█',
  bar_empty: '░',
  creeper: '💣',
  fire: '🔥',
  lava: '🌋',
  water: '💧',
  feather: '🪶',
  pearl: '🟣',
  potion: '🧪',
  wither: '☠',
  snow: '❄',
  anvil: '⚒',
  apple: '🍎',
  bolt: '⚡',
  sculk: '🟣',
  thorn: '🌵',
  barrier: '🚫',
  heart: '❤',
};

const TTL = 5 * 60 * 1000;
const MISS_TTL = 60 * 1000;
let cached = null;
let cachedAt = 0;
let cachedFor = TTL;

function kitFrom(items) {
  const by = new Map((items || []).map((e) => [e.name, e]));
  const mark = (name) => {
    const e = by.get(name);
    if (!e?.id) return FALLBACK[name];
    return `${e.animated ? '<a:' : '<:'}${e.name}:${e.id}>`;
  };
  const kit = {};
  for (const name of Object.keys(FALLBACK)) kit[name] = mark(name);
  // Prefer emerald for “up” when it’s been uploaded.
  if (by.has('emerald') && !by.has('status_up')) kit.status_up = mark('emerald');
  kit.btn = (name, unicode) => {
    const e = by.get(name);
    return e?.id ? { id: e.id, name: e.name, animated: !!e.animated } : { name: unicode };
  };
  return kit;
}

export const EM = kitFrom([]);

export async function loadEmojis(env) {
  if (cached && Date.now() - cachedAt < cachedFor) return cached;
  if (!env?.DISCORD_APP_ID || !env?.DISCORD_BOT_TOKEN) return EM;
  const r = await discord(env, 'GET', `/applications/${env.DISCORD_APP_ID}/emojis`).catch(() => null);
  if (!r?.ok) {
    cached = EM;
    cachedAt = Date.now();
    cachedFor = MISS_TTL;
    return EM;
  }
  const items = Array.isArray(r.data) ? r.data : r.data?.items || [];
  cached = kitFrom(items);
  cachedAt = Date.now();
  cachedFor = TTL;
  return cached;
}
