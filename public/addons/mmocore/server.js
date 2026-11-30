// The MMOCore add-on's part in the Worker (the rest of the add-on is addon.js and addon.css here): each player's
// level, class, professions, attributes, stats and skills, kept and read back for the dashboard.
//
// It's bundled into the Worker through src/addons.js (`server`), and kept out of the site's public files by
// public/.assetsignore. The Worker asks it at two places:
//   gear(db, reports)  every gear upload from the server mod, whether or not the add-on is on (so switching it on
//                      shows what was already reported): statements to keep the RPG profiles in it
//   routes             its own API, answered only where the add-on is switched on (src/api.js)
//
// The server mod (2.5.0, the Paper plugin with PlaceholderAPI) sends an `rpg` profile with each player's gear
// report, read from MMOCore's placeholders (%mmocore_level%, %mmocore_class%, %mmocore_profession_<id>% …) and
// any of the server owner's own (mcstats-rpg.properties). It's kept apart from the gear, in the server's database
// (the tables are made with the rest, src/tenant/schema.js v8):
//   rpg          each player's latest profile (one row per name)
//   rpg_history  a row whenever their level, class or one of their profession levels changed: their level over
//                time, and the RPG tab's recent level-ups
//
//   GET /api/rpg/player?name=<name>   { rpg: { ts, …profile } | null, history: [[ts, level, class, { prof: level }]] }
//   GET /api/rpg/summary              everyone's at once, for the RPG tab (not with the "No RPG tab" option)

import { canonName, canonUuid, playerGroup } from '../../../src/aliases.js';
import { notHidden } from '../../../src/hidden.js';
import { json } from '../../../src/util.js';

const ID_RE = /^[A-Za-z0-9_.:+-]{1,48}$/;
const ITEM_RE = /^[a-z0-9_.:/-]{1,64}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const NAME_RE = /^[A-Za-z0-9_.]{1,20}$/;
const HISTORY_ROWS = 2000; // per player, the newest

const text = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]|§[0-9a-fk-orx]/gi, '').trim().slice(0, max) : '');
const num = (v, lim = 1e15) => (Number.isFinite(v) && Math.abs(v) <= lim ? Math.round(v * 1000) / 1000 : null);
const int = (v, lim = 1e9) => (Number.isFinite(v) && Math.abs(v) <= lim ? Math.round(v) : null);
const pct = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v * 10) / 10)) : null);
const id = (v) => (typeof v === 'string' && ID_RE.test(v) ? v : null);
// an object with only the keys that came through
const some = (o) => {
  const out = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== '' && v !== undefined));
  return Object.keys(out).length ? out : null;
};

// The profile as the mod sends it (mod/README.md), re-checked; null when there's nothing in it.
function cleanRpg(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {};
  out.src = r.src === 'mmocore' ? 'mmocore' : 'custom';
  const level = int(r.level, 1e6);
  if (level !== null && level >= 0) out.level = level;
  for (const k of ['exp', 'next']) { const v = num(r[k]); if (v !== null && v >= 0) out[k] = v; }
  if (pct(r.pct) !== null) out.pct = pct(r.pct);
  const c = r.class;
  if (c && typeof c === 'object') {
    const cls = some({
      id: id(typeof c.id === 'string' ? c.id.toLowerCase() : null),
      name: text(c.name, 40),
      color: typeof c.color === 'string' && COLOR_RE.test(c.color) ? c.color.toLowerCase() : null,
      icon: typeof c.icon === 'string' && ITEM_RE.test(c.icon) ? c.icon.replace(/^minecraft:/, '') : null,
      max: int(c.max, 1e6),
    });
    if (cls && (cls.id || cls.name)) out.class = cls;
  }
  const mana = text(r.mana_name, 24);
  if (mana) out.mana_name = mana;
  if (r.res && typeof r.res === 'object') {
    const res = some(Object.fromEntries(['health', 'mana', 'stamina', 'stellium'].map((k) => [k, num(r.res[k], 1e9)])));
    if (res) out.res = res;
  }
  if (r.points && typeof r.points === 'object') {
    const points = some(Object.fromEntries(['skill', 'class', 'attribute', 'reallocation', 'skill_tree'].map((k) => [k, int(r.points[k], 1e6)])));
    if (points) out.points = points;
  }
  const list = (v, max, f) => (Array.isArray(v) ? v.slice(0, max).map(f).filter(Boolean) : []);
  const attrs = list(r.attrs, 24, (a) => a && id(a.id) && some({ id: a.id, name: text(a.name, 32) || null, v: num(a.v, 1e6), spent: int(a.spent, 1e6), max: int(a.max, 1e6) }));
  if (attrs.length) out.attrs = attrs;
  const profs = list(r.profs, 32, (p) => p && id(p.id) && some({ id: p.id.toLowerCase(), name: text(p.name, 32) || null, level: int(p.level, 1e6), pct: pct(p.pct), exp: num(p.exp), next: num(p.next) }));
  if (profs.length) out.profs = profs;
  if (r.stats && typeof r.stats === 'object' && !Array.isArray(r.stats)) {
    const stats = {};
    for (const [k, v] of Object.entries(r.stats).slice(0, 64)) {
      const key = typeof k === 'string' && /^[a-z0-9_]{1,48}$/i.test(k) ? k.toLowerCase() : null;
      if (key && num(v, 1e12) !== null) stats[key] = num(v, 1e12);
    }
    if (Object.keys(stats).length) out.stats = stats;
  }
  const skills = list(r.skills, 12, (s) => s && (text(s.name, 40) || id(s.id)) && some({ slot: int(s.slot, 99), id: id(s.id), name: text(s.name, 40) || null, level: int(s.level, 1e5) }));
  if (skills.length) out.skills = skills;
  if (r.guild && typeof r.guild === 'object') {
    const guild = some({ name: text(r.guild.name, 40), tag: text(r.guild.tag, 12) });
    if (guild?.name) out.guild = guild;
  }
  const party = list(r.party, 12, (n) => (typeof n === 'string' && NAME_RE.test(n) ? n : null));
  if (party.length) out.party = party;
  if (r.quest && typeof r.quest === 'object') {
    const quest = some({ name: text(r.quest.name, 60), progress: text(r.quest.progress, 40), objective: text(r.quest.objective, 120) });
    if (quest?.name) out.quest = quest;
  }
  const extra = list(r.extra, 16, (e) => e && text(e.label, 32) && text(e.value, 64) !== '' && { label: text(e.label, 32), value: text(e.value, 64) });
  if (extra.length) out.extra = extra;
  return Object.keys(out).length > 1 ? out : null;
}

// What a history row remembers of a profile: its level, class and each profession's level.
const profLevels = (p) => Object.fromEntries((p.profs || []).filter((x) => Number.isInteger(x.level)).map((x) => [x.id, x.level]));

// Statements to keep these players' profiles: [{ name, uuid, ts (seconds), rpg }]. A history row is added when
// the level, class or a profession level differs from what was last kept (or there was nothing yet).
async function storeRpg(db, reports) {
  if (!reports.length) return [];
  const names = reports.map((r) => r.name);
  const { results } = await db.prepare(`SELECT name, ts, level, class, data FROM rpg WHERE name IN (${names.map(() => '?').join(', ')})`).bind(...names).all();
  const had = new Map(results.map((r) => [r.name, r]));
  const out = [];
  for (const { name, uuid, ts, rpg } of reports) {
    const old = had.get(name);
    if (old && old.ts > ts) continue; // an older report arriving late
    const cls = rpg.class?.id || rpg.class?.name || null;
    const profs = profLevels(rpg);
    let oldProfs = {};
    try { oldProfs = old ? profLevels(JSON.parse(old.data)) : {}; } catch { /* unreadable: counts as changed */ }
    const changed = !old || old.level !== (rpg.level ?? null) || old.class !== cls
      || Object.entries(profs).some(([k, v]) => oldProfs[k] !== v);
    out.push(db.prepare(
      `INSERT INTO rpg (name, uuid, ts, level, class, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(name) DO UPDATE SET uuid = excluded.uuid, ts = excluded.ts, level = excluded.level, class = excluded.class, data = excluded.data`
    ).bind(name, uuid, ts, rpg.level ?? null, cls, JSON.stringify(rpg)));
    if (changed) out.push(db.prepare('INSERT INTO rpg_history (name, ts, level, class, profs) VALUES (?, ?, ?, ?, ?)').bind(name, ts, rpg.level ?? null, cls, JSON.stringify(profs)));
  }
  return out;
}

// GET /api/rpg/player?name=…: one player's profile (their newest account's) and the history of all of their accounts.
async function rpgPlayer(env, url, { opts }) {
  const db = env.DB;
  const name = url.searchParams.get('name') || '';
  if (!NAME_RE.test(name)) return json({ error: 'bad name' }, 400);
  const group = await playerGroup(db, { name });
  if (!group) return json({ rpg: null, history: [] });
  if (await db.prepare('SELECT 1 FROM hidden_players WHERE name = ?').bind(group.name).first()) return json({ error: 'not found' }, 404);
  const marks = group.names.map(() => '?').join(', ');
  const [latest, hist] = await db.batch([
    db.prepare(`SELECT ts, data FROM rpg WHERE name IN (${marks}) ORDER BY ts DESC LIMIT 1`).bind(...group.names),
    db.prepare(`SELECT ts, level, class, profs FROM rpg_history WHERE name IN (${marks}) ORDER BY ts DESC LIMIT ${HISTORY_ROWS}`).bind(...group.names),
  ]);
  let rpg = null;
  const row = latest.results[0];
  if (row) try { rpg = { ts: row.ts, ...JSON.parse(row.data) }; } catch { /* unreadable */ }
  if (rpg && opts.noguilds) { delete rpg.guild; delete rpg.party; }
  if (rpg && opts.noquest) delete rpg.quest;
  const history = hist.results.reverse().map((h) => {
    let profs = {};
    try { profs = JSON.parse(h.profs || '{}'); } catch { /* none */ }
    return [h.ts, h.level, h.class, profs];
  });
  return json({ rpg, history });
}

// GET /api/rpg/summary: everyone's latest profile (a player's accounts as one, their newest), and the last level-ups.
//   { players: [{ name, uuid, ts, level, pct, class: {…}, profs: { id: level }, guild? }],
//     levels_7d: levels gained by everyone in the last 7 days,
//     classes: { id: { name, color, icon } }, profs: { id: name },
//     recent: [{ name, uuid, ts, level?: [from, to], class?: [from, to], profs?: [[id, level]] }] (one per update),
//     guilds: [{ name, tag, members, level }] (unless guilds are left out) }
async function rpgSummary(env, url, { opts }) {
  if (opts.notab) return json({ error: 'not found' }, 404);
  const db = env.DB;
  const main = canonName('r.name');
  const noGuilds = !!opts.noguilds;
  const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
  const [latest, recentRows, week] = await db.batch([
    db.prepare(`SELECT ${main} AS main, ${canonUuid('r.name', 'r.uuid')} AS uuid, r.ts, r.data FROM rpg r WHERE ${notHidden(main)} ORDER BY r.ts DESC LIMIT 5000`),
    // two rows each, to see what changed: the change and the one before it
    db.prepare(
      `SELECT ${canonName('h.name')} AS main, h.name AS acct, h.ts, h.level, h.class, h.profs,
              (SELECT json_array(p.level, p.class, p.profs) FROM rpg_history p WHERE p.name = h.name AND p.ts < h.ts ORDER BY p.ts DESC LIMIT 1) AS prev
       FROM rpg_history h WHERE ${notHidden(canonName('h.name'))} ORDER BY h.ts DESC LIMIT 120`
    ),
    // levels gained in the last 7 days, by everyone
    db.prepare(
      `SELECT COALESCE(SUM(h.level - (SELECT p.level FROM rpg_history p WHERE p.name = h.name AND p.ts < h.ts ORDER BY p.ts DESC LIMIT 1)), 0) AS n
       FROM rpg_history h WHERE h.ts >= ?1 AND h.level > (SELECT p.level FROM rpg_history p WHERE p.name = h.name AND p.ts < h.ts ORDER BY p.ts DESC LIMIT 1)
         AND ${notHidden(canonName('h.name'))}`
    ).bind(weekAgo),
  ]);
  const players = [];
  const seen = new Set();
  const classes = {}, profNames = {};
  const guilds = new Map();
  for (const row of latest.results) {
    const key = String(row.main).toLowerCase();
    if (seen.has(key)) continue; // newest first: their newest account's profile
    seen.add(key);
    let p;
    try { p = JSON.parse(row.data); } catch { continue; }
    const cls = p.class?.id || p.class?.name || null;
    if (cls && !classes[cls]) classes[cls] = { name: p.class.name || cls, ...(p.class.color && { color: p.class.color }), ...(p.class.icon && { icon: p.class.icon }), ...(p.class.max && { max: p.class.max }) };
    for (const pr of p.profs || []) profNames[pr.id] ??= pr.name || pr.id;
    const one = { name: row.main, uuid: row.uuid || null, ts: row.ts, level: p.level ?? null, ...(p.pct != null && { pct: p.pct }), ...(cls && { class: cls }), profs: profLevels(p) };
    if (!noGuilds && p.guild?.name) {
      one.guild = p.guild.name;
      const g = guilds.get(p.guild.name) || { name: p.guild.name, ...(p.guild.tag && { tag: p.guild.tag }), members: 0, levels: 0 };
      g.members++;
      g.levels += p.level || 0;
      guilds.set(p.guild.name, g);
    }
    players.push(one);
  }
  const recent = [];
  for (const h of recentRows.results) {
    if (!h.prev) continue; // the first thing reported about them is where they started, not a level-up
    let prev, profs;
    try { prev = JSON.parse(h.prev); profs = JSON.parse(h.profs || '{}'); } catch { continue; }
    const [pLevel, pClass, pProfsRaw] = prev;
    let pProfs = {};
    try { pProfs = JSON.parse(pProfsRaw || '{}'); } catch { /* none */ }
    const uuid = players.find((p) => p.name.toLowerCase() === String(h.main).toLowerCase())?.uuid || null;
    // one entry per update: its level and class changes, and the professions that went up in it, highest first
    const one = { name: h.main, uuid, ts: h.ts };
    if (h.level != null && pLevel != null && h.level > pLevel) one.level = [pLevel, h.level];
    if (h.class && pClass && h.class !== pClass) one.class = [pClass, h.class];
    const ups = Object.entries(profs).filter(([k, v]) => Number.isInteger(pProfs[k]) && v > pProfs[k]).sort((a, b) => b[1] - a[1]);
    if (ups.length) one.profs = ups.map(([k, v]) => [k, v]);
    if (one.level || one.class || one.profs) recent.push(one);
    if (recent.length >= 60) break;
  }
  return json({
    players,
    levels_7d: week.results[0]?.n || 0,
    classes,
    profs: profNames,
    recent: recent.slice(0, 60),
    ...(!noGuilds && { guilds: [...guilds.values()].map((g) => ({ name: g.name, ...(g.tag && { tag: g.tag }), members: g.members, level: Math.round(g.levels / g.members) })).sort((a, b) => b.members - a.members || b.level - a.level).slice(0, 50) }),
  });
}

// Every gear upload: [{ name, uuid, ts (seconds), report (as the mod sent it) }] -> statements keeping the RPG
// profiles in it.
export function gear(db, reports) {
  const profiles = reports.map(({ name, uuid, ts, report }) => ({ name, uuid, ts, rpg: cleanRpg(report.rpg) })).filter((r) => r.rpg);
  return storeRpg(db, profiles);
}

export const routes = { '/api/rpg/player': rpgPlayer, '/api/rpg/summary': rpgSummary };

// (for the tests)
export { cleanRpg };
