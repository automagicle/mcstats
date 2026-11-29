// Chart images Discord can fetch: hourly columns, and horizontal bars. Flat pixels, no smoothing.
//   GET /api/discord/chart.png?t=line&v=0,1,4,2&c=3d8a26
//   GET /api/discord/chart.png?t=bars&n=Steve,Alex&v=12,4&c=3d8a26&rank=1
import { encodePng } from './png.js';
import { drawText, fill, textWidth } from './font.js';

const BG = [28, 22, 18, 255];
const GRID = [62, 50, 40];
const INK = [236, 226, 196];
const GOLD = [246, 208, 72];
const SILVER = [196, 196, 190];
const COPPER = [196, 112, 64];
const TRACK = [48, 40, 34];

const NUM = /^-?\d+(\.\d+)?$/;
const NAME = /^[A-Za-z0-9_.]{1,16}$/;

export function lineChartUrl(origin, values, color) {
  const q = new URLSearchParams({ t: 'line', v: series(values), c: hex(color) });
  return `${origin}/api/discord/chart.png?${q}`;
}

export function barChartUrl(origin, names, values, color, { rank = false } = {}) {
  const q = new URLSearchParams({ t: 'bars', n: names.join(','), v: series(values), c: hex(color) });
  if (rank) q.set('rank', '1');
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
    png = await bars(names, values, color, q.get('rank') === '1');
  } else return new Response('Bad chart', { status: 400 });
  const res = new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });
  try { await cache.put(key, res.clone()); } catch { /* still serve it */ }
  return res;
}

function canvas(w, h) {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = BG[0];
    rgba[i + 1] = BG[1];
    rgba[i + 2] = BG[2];
    rgba[i + 3] = 255;
  }
  return rgba;
}

function rect(rgba, w, h, x, y, rw, rh, rgb, alpha = 255) {
  for (let yy = 0; yy < rh; yy++) for (let xx = 0; xx < rw; xx++) fill(rgba, w, h, x + xx, y + yy, rgb, alpha);
}

async function columns(values, color) {
  const W = 720;
  const H = 280;
  const rgba = canvas(W, H);
  const plotX = 28;
  const plotY = 36;
  const plotW = W - 48;
  const plotH = H - 72;
  const base = plotY + plotH;
  const max = Math.max(1, ...values);
  const light = color.map((c) => Math.min(255, c + 70));
  for (let g = 0; g <= 4; g++) {
    const y = plotY + Math.round((plotH * g) / 4);
    rect(rgba, W, H, plotX, y, plotW, 1, GRID);
  }
  drawText(rgba, W, H, plotX, 8, 'PLAYERS', INK, 2);
  drawText(rgba, W, H, W - 28 - textWidth(String(Math.round(max)), 2), 8, String(Math.round(max)), GOLD, 2);
  const colW = Math.max(2, Math.floor(plotW / values.length));
  let peakI = 0;
  values.forEach((v, i) => { if (v >= values[peakI]) peakI = i; });
  values.forEach((v, i) => {
    const bh = Math.round((v / max) * (plotH - 4));
    const x = plotX + i * colW;
    const gap = colW > 3 ? 1 : 0;
    rect(rgba, W, H, x, base - bh, Math.max(1, colW - gap), bh, color, 210);
    rect(rgba, W, H, x, base - bh, Math.max(1, colW - gap), 2, i === peakI ? GOLD : light);
  });
  drawText(rgba, W, H, plotX, H - 22, 'EARLIER', INK, 2);
  const now = 'NOW';
  drawText(rgba, W, H, plotX + plotW - textWidth(now, 2), H - 22, now, INK, 2);
  return encodePng(W, H, rgba);
}

async function bars(names, values, color, rank) {
  const rowH = 36;
  const W = 720;
  const H = 28 + names.length * rowH + 16;
  const rgba = canvas(W, H);
  const max = Math.max(1, ...values);
  const labelW = Math.max(...names.map((n) => textWidth(n.slice(0, 16), 2)), textWidth('0', 2));
  const nameX = 16;
  const barX = nameX + labelW + 14;
  const barMax = W - barX - 92;
  names.forEach((name, i) => {
    const y = 16 + i * rowH;
    const tone = rank && i === 0 ? GOLD : rank && i === 1 ? SILVER : rank && i === 2 ? COPPER : color;
    drawText(rgba, W, H, nameX, y + 8, name.slice(0, 16), INK, 2);
    rect(rgba, W, H, barX, y + 10, barMax, 14, TRACK);
    const bw = Math.round((values[i] / max) * barMax);
    if (bw > 0) rect(rgba, W, H, barX, y + 10, Math.max(4, bw), 14, tone);
    const label = trimNum(values[i]);
    drawText(rgba, W, H, barX + barMax + 8, y + 8, label, tone, 2);
  });
  return encodePng(W, H, rgba);
}

function trimNum(n) {
  if (n >= 100) return String(Math.round(n));
  const t = String(Math.round(n * 10) / 10);
  return t.endsWith('.0') ? t.slice(0, -2) : t;
}
