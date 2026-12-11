// The language a server's pages are in. It's the server's own setting (LANG), changed on Admin → Server, and
// read here when its page is served (src/index.js): the page's <html lang> says it, and the one dictionary it
// needs, public/i18n/<code>.js, is put on the page ahead of app.js, which reads it as window.MCS_I18N (app.js
// "language"). English needs no dictionary: it's what the pages are written in.
//
// LANG: '' English (the default), 'auto' each viewer's own (their browser's languages, from Accept-Language, else
// English), or one of the codes in LANGS.
//
// What's translated is what visitors see: the top bar, the Activity, player, chat log and combat pages, dates and
// numbers. The admin pages, extensions, the Discord bot and the site's own pages (/join, /new, …) stay in English.

// code → its name in its own language, in the order Admin → Server lists them
export const LANGS = {
  en: 'English',
  ar: 'العربية',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  pl: 'Polski',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
  tr: 'Türkçe',
  uk: 'Українська',
  vi: 'Tiếng Việt',
  'zh-CN': '简体中文',
};

// the languages written right to left: their pages get <html dir="rtl">
export const RTL = ['ar'];

// '' , 'auto' or a code from what was sent (any case); null if it's none of them.
export function cleanLang(v) {
  const s = String(v ?? '').trim();
  if (s === '' || s === 'en') return '';
  if (s === 'auto') return 'auto';
  return Object.keys(LANGS).find((k) => k.toLowerCase() === s.toLowerCase()) ?? null;
}

// The language a browser asks for first that the site has, from its Accept-Language header ("pt-BR,pt;q=0.9,en;q=0.8").
// A tag matches a code exactly or by its language alone (es-MX → es, pt → pt-BR); nothing that matches is English.
export function fromAcceptLanguage(header) {
  const asked = String(header || '').split(',').map((part, i) => {
    const [tag, ...params] = part.trim().split(';');
    const q = Number(params.map((p) => p.trim()).find((p) => p.startsWith('q='))?.slice(2) ?? 1);
    return { tag: tag.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0, i };
  }).filter((x) => x.tag && x.tag !== '*' && x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  const codes = Object.keys(LANGS);
  for (const { tag } of asked) {
    // (Chinese as written in Taiwan, Hong Kong and Macau is Traditional: Simplified isn't the same language to its readers)
    const near = /^zh-(hant|tw|hk|mo)\b/.test(tag) ? undefined : codes.find((c) => c.toLowerCase().split('-')[0] === tag.split('-')[0]);
    const hit = codes.find((c) => c.toLowerCase() === tag) ?? near;
    if (hit) return hit;
  }
  return 'en';
}

// The code this page is shown in: the server's setting, or for 'auto' the viewer's own.
export function langOf(settings, request) {
  const set = cleanLang(settings?.LANG) ?? '';
  if (set === 'auto') return fromAcceptLanguage(request?.headers.get('Accept-Language'));
  return set || 'en';
}
