// Checks the dashboard's dictionaries (public/i18n/<code>.js, src/lang.js): every English text the page asks for
// in a language — L() and Ln() in public/app.js, T() in public/tenant.js, the few it says through L() from its own lists (presets, chart
// series, death causes, the in-game commands) and the words in public/stats.html outside the admin pages and
// Liveview — is in each one, nothing is left there that's no longer asked for, and the {placeholders} match.
// Run by npm test; exits 1 and lists what's wrong.
//   node scripts/i18n-check.mjs
import fs from 'fs';
import { LANGS } from '../src/lang.js';
const app = fs.readFileSync('public/app.js', 'utf8');
const unq = (s) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
const keys = new Map(); // English text -> null, or [one, other] for a count (Ln)
for (const m of app.matchAll(/\bL\('((?:[^'\\]|\\.)*)'/g)) keys.set(unq(m[1]), null);
// the top bar's Save and Sign in (public/tenant.js), through its own T()
for (const m of fs.readFileSync('public/tenant.js', 'utf8').matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) keys.set(unq(m[1]), null);
for (const m of app.matchAll(/\bLn\([^,]+,\s*'((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'/g)) keys.set(unq(m[2]), [unq(m[1]), unq(m[2])]);
// said through L() from data, not literals
const dyn = [
  'Last {n} hours', 'Last {n} days', 'Final {n} hours', 'Final {n} days', 'Today', 'Final day', 'All time', 'All',
  'online', 'avg (1 hour)', 'average', 'peak', 'Online', 'Chat', 'Names', 'Heads',
  'Chat message', 'Died', 'Advancement',
  'Player', 'Kills', 'Deaths', 'Sort by name', 'Players they killed', 'Every time they died, to a player or not', 'Kills for every death',
];
for (const k of dyn) if (!keys.has(k)) keys.set(k, null);
for (const m of app.matchAll(/^  \['\/mcstats[^']*', '((?:[^'\\]|\\.)*)'/gm)) keys.set(unq(m[1]), null);
const causes = app.match(/const CAUSE_LABELS = \{([\s\S]*?)\};/)[1];
for (const m of causes.matchAll(/: '([^']*)'/g)) keys.set(m[1], null);
// the page's own HTML, without the admin pages and Liveview (not translated yet)
let h = fs.readFileSync('public/stats.html', 'utf8');
const cut = (id) => {
  const a = h.indexOf(`<section id="${id}"`);
  let i = a, depth = 0;
  const re = /<(\/?)section\b/g; re.lastIndex = a;
  for (let m; (m = re.exec(h));) { depth += m[1] ? -1 : 1; if (!depth) { i = re.lastIndex; break; } }
  h = h.slice(0, a) + h.slice(h.indexOf('>', i) + 1);
};
cut('view-admin'); cut('view-live');
h = h.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '');
h = h.slice(h.indexOf('<body'));
const ent = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const html = new Set();
for (const m of h.matchAll(/>([^<]+)</g)) { const k = ent(m[1].trim().replace(/\s+/g, ' ')); if (/[A-Za-z]{2}/.test(k)) html.add(k); }
for (const m of h.matchAll(/\s(title|aria-label|placeholder|alt)="([^"]*)"/g)) { const k = ent(m[2].trim()); if (/[A-Za-z]{2}/.test(k)) html.add(k); }
for (const k of ['mcstats', 'IGN', 'PvP', 'Liveview']) html.delete(k);
for (const k of html) if (!keys.has(k)) keys.set(k, null);
const out = [...keys].map(([k, p]) => (p ? { k, one: p[0] } : { k }));
// every dictionary: what it's missing, what it has that nothing asks for any more, and {placeholders} that don't match
let bad = 0;
// every language Admin → Server offers has its dictionary, and each says which language it is
for (const code of Object.keys(LANGS).filter((c) => c !== 'en')) if (!fs.existsSync(`public/i18n/${code}.js`)) { bad++; console.log(`${code}: offered in src/lang.js but public/i18n/${code}.js is missing`); }
const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
for (const file of fs.readdirSync('public/i18n').filter((f) => f.endsWith('.js'))) {
  const window = {};
  new Function('window', fs.readFileSync(`public/i18n/${file}`, 'utf8'))(window);
  const dict = window.MCS_I18N.strings;
  if (`${window.MCS_I18N.lang}.js` !== file || !LANGS[window.MCS_I18N.lang]) { bad++; console.log(`${file}: says it's '${window.MCS_I18N.lang}', which isn't its name or isn't in src/lang.js`); }
  const missing = out.filter((x) => !(x.k in dict)).map((x) => x.k);
  const extra = Object.keys(dict).filter((k) => !keys.has(k));
  const wrong = out.filter((x) => x.k in dict).flatMap((x) => { const v = dict[x.k]; const forms = typeof v === 'string' ? [v] : x.one ? Object.values(v) : [null]; return forms.filter((f) => f == null || holes(f).split(',').some((h) => h && !holes(x.k).split(',').includes(h))).map(() => x.k); });
  for (const [what, list] of [['missing', missing], ['not used', extra], ['placeholders', wrong]]) if (list.length) { bad++; console.log(`${file} ${what} (${list.length}):`); for (const k of list) console.log(`  ${JSON.stringify(k)}`); }
}
if (bad) process.exit(1);
console.log(`${out.length} strings, ${out.filter((x) => x.one).length} of them counts`);
