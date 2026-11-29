// Chart images Discord can fetch: hourly columns, and horizontal bars. Flat pixels, no smoothing.
//   GET /api/discord/chart.png?t=line&v=0,1,4,2&c=3d8a26
//   GET /api/discord/chart.png?t=bars&n=Steve,Alex&v=12,4&c=3d8a26&rank=1
import { encodePng } from './png.js';
import { drawText, fill, textWidth } from './font.js';

// Night colours from the site (public/style.css). Discord is dark, so the pictures use that theme:
// a deepslate panel, a 2px frame, and a flat shadow stepped down-right. Bars wear the server's accent.
const SURFACE = [26, 29, 33];
const EDGE = [46, 51, 58];
const PIT = [59, 65, 73];
const INK = [236, 238, 240];
const MUTED = [135, 142, 151];
const GRID = [36, 40, 45];
const TRACK = [12, 14, 16];
const GOLD = [217, 160, 42];
const SILVER = [182, 188, 196];
const BRONZE = [224, 112, 58];
const SHADOW = 4;
const CUT = 4;
const FRAME = 2;

const NUM = /^-?\d+(\.\d+)?$/;
const NAME = /^[A-Za-z0-9_.]{1,16}$/;

export function lineChartUrl(origin, values, color) {
  const q = new URLSearchParams({ t: 'line', v: series(values), c: hex(color) });
  return `${origin}/api/discord/chart.png?${q}`;
}

// `max` is the longest bar on the server, so a later page stays in scale with the leader.
// `unit` is drawn after the number (H for hours).
export function barChartUrl(origin, names, values, color, { rank = false, unit = '', max = 0 } = {}) {
  const q = new URLSearchParams({ t: 'bars', n: names.join(','), v: series(values), c: hex(color) });
  if (rank) q.set('rank', '1');
  if (unit) q.set('u', unit);
  if (max > 0) q.set('m', String(Math.round(Number(max) * 100) / 100));
  return `${origin}/api/discord/chart.png?${q}`;
}

const series = (values) => values.map((n) => String(Math.round(Number(n) * 100) / 100)).join(',');
const hex = (color) => (Number(color) >>> 0).toString(16).padStart(6, '0').slice(-6);

function parseColor(s) {
  if (!/^[0-9a-f]{6}$/i.test(s || '')) return null;
  const n = parseInt(s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function parseValues(s) {
  const parts = String(s || '').split(',');
  if (!parts.length || parts.length > 48 || parts.some((p) => !NUM.test(p))) return null;
  return parts.map((p) => Math.max(0, Math.min(1e6, Number(p))));
}

export async function serveChart(url) {
  const q = url.searchParams;
  if (url.search.length > 1800) return new Response('Bad chart', { status: 400 });
  const values = parseValues(q.get('v'));
  const color = parseColor(q.get('c')) || [90, 168, 52];
  if (!values) return new Response('Bad chart', { status: 400 });
  const cache = caches.default;
  const key = new Request(`https://mcstats-cache.invalid/discord-chart/${url.search}`);
  try {
    const hit = await cache.match(key);
    if (hit) return hit;
  } catch { /* draw it */ }
  let png;
  if (q.get('t') === 'line') png = await columns(values, color);
  else if (q.get('t') === 'bars') {
    const names = String(q.get('n') || '').split(',');
    if (names.length !== values.length || names.length > 12 || names.some((n) => !NAME.test(n))) return new Response('Bad chart', { status: 400 });
    const unit = String(q.get('u') || '').toUpperCase();
    if (unit && !/^[A-Z]{1,2}$/.test(unit)) return new Response('Bad chart', { status: 400 });
    const max = q.has('m') ? Number(q.get('m')) : 0;
    if (q.has('m') && (!NUM.test(q.get('m')) || max < 0 || max > 1e6)) return new Response('Bad chart', { status: 400 });
    png = await bars(names, values, color, q.get('rank') === '1', unit, max);
  } else return new Response('Bad chart', { status: 400 });
  const res = new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });
  try { await cache.put(key, res.clone()); } catch { /* still serve it */ }
  return res;
}

// A rectangle with one square clipped off each corner, the way panels are drawn on the site.
function cutRect(rgba, w, h, x, y, rw, rh, rgb, cut = CUT) {
  const c = rw < cut * 2 || rh < cut * 2 ? 0 : cut;
  for (let yy = 0; yy < rh; yy++) {
    for (let xx = 0; xx < rw; xx++) {
      if (c && ((xx < c && yy < c) || (xx >= rw - c && yy < c) || (xx < c && yy >= rh - c) || (xx >= rw - c && yy >= rh - c))) continue;
      fill(rgba, w, h, x + xx, y + yy, rgb);
    }
  }
}

// Transparent outside a deepslate panel: frame, then the flat shadow one step down and to the right.
function panel(w, h) {
  const rgba = new Uint8Array(w * h * 4);
  cutRect(rgba, w, h, SHADOW, SHADOW, w - SHADOW, h - SHADOW, PIT);
  cutRect(rgba, w, h, 0, 0, w - SHADOW, h - SHADOW, EDGE);
  cutRect(rgba, w, h, FRAME, FRAME, w - SHADOW - FRAME * 2, h - SHADOW - FRAME * 2, SURFACE, CUT - FRAME);
  return rgba;
}

async function columns(values, color) {
  const W = 728;
  const H = 296;
  const rgba = panel(W, H);
  const plotX = 24;
  const plotY = 40;
  const plotW = W - SHADOW - 48;
  const plotH = H - SHADOW - 88;
  const base = plotY + plotH;
  const max = Math.max(1, ...values);
  for (let g = 0; g <= 4; g++) {
    const y = plotY + Math.round((plotH * g) / 4);
    cutRect(rgba, W, H, plotX, y, plotW, 2, GRID, 0);
  }
  drawText(rgba, W, H, plotX, 14, 'PLAYERS', INK, 2);
  const peak = String(Math.round(max));
  drawText(rgba, W, H, plotX + plotW - textWidth(peak, 2), 14, peak, color, 2);
  const colW = Math.max(2, Math.floor(plotW / values.length));
  let peakI = 0;
  values.forEach((v, i) => { if (v >= values[peakI]) peakI = i; });
  values.forEach((v, i) => {
    const bh = Math.round((v / max) * (plotH - 4));
    const x = plotX + i * colW;
    const gap = colW > 4 ? 2 : 0;
    const cw = Math.max(2, colW - gap);
    if (bh > 0) cutRect(rgba, W, H, x, base - bh, cw, bh, color, cw >= 8 && bh >= 8 ? 2 : 0);
    if (i === peakI && bh > 0) cutRect(rgba, W, H, x, base - bh, cw, Math.min(4, bh), GOLD, 0);
  });
  drawText(rgba, W, H, plotX, H - SHADOW - 24, 'EARLIER', MUTED, 2);
  const now = 'NOW';
  drawText(rgba, W, H, plotX + plotW - textWidth(now, 2), H - SHADOW - 24, now, MUTED, 2);
  return encodePng(W, H, rgba);
}

async function bars(names, values, color, rank, unit, scaleMax) {
  const rowH = 36;
  const W = 728;
  const H = 24 + names.length * rowH + 16 + SHADOW;
  const rgba = panel(W, H);
  // Length is the value itself against the server high score, not each row as a share of this picture.
  const ceiling = Math.max(1, scaleMax || 0, ...values);
  const labels = values.map((v) => trimNum(v) + unit);
  const labelW = Math.max(...names.map((n) => textWidth(n.slice(0, 16), 2)), textWidth('0', 2));
  const valueW = Math.max(...labels.map((l) => textWidth(l, 2)));
  const nameX = 18;
  const barX = nameX + labelW + 14;
  const barMax = Math.max(40, W - SHADOW - barX - valueW - 28);
  const barH = 12;
  names.forEach((name, i) => {
    const y = 16 + i * rowH;
    const tone = rank && i === 0 ? GOLD : rank && i === 1 ? SILVER : rank && i === 2 ? BRONZE : color;
    drawText(rgba, W, H, nameX, y + 8, name.slice(0, 16), INK, 2);
    cutRect(rgba, W, H, barX, y + 10, barMax, barH, TRACK, 2);
    const bw = Math.round((values[i] / ceiling) * barMax);
    if (bw > 0) cutRect(rgba, W, H, barX, y + 10, Math.max(4, bw), barH, tone, bw >= 8 ? 2 : 0);
    drawText(rgba, W, H, barX + barMax + 10, y + 8, labels[i], tone, 2);
  });
  return encodePng(W, H, rgba);
}

function trimNum(n) {
  if (n >= 100) return String(Math.round(n));
  const t = String(Math.round(n * 10) / 10);
  return t.endsWith('.0') ? t.slice(0, -2) : t;
}
