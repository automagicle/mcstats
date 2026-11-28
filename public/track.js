// Events for Google Tag Manager, which hands them to GA4 (README, "Analytics events"). Each one says what kind of thing
// happened and where it started, never who: no email, no server's name or address, no file or key.
//
//   cta_click      a link to /join, /new, /account or /mod was clicked   cta, ui_location, from_page
//   mod_download   a mod jar was clicked                                 loader, mc_version, mod_version, ui_location, from_page
//   login          signing in worked                                     method
//   sign_up        a new account was made                                method
//   password_reset an existing account set a new password                method
//   server_join    the join form let someone in                          method
//   server_create  a server was made on /new                             server_visibility
//
// The last five also carry the cta, ui_location and from_page of the last link clicked in this tab (or 'direct'), so
// a sign-up can be traced back to, say, the header's "Create a server" on the homepage.
(() => {
  const w = window;
  w.dataLayer = w.dataLayer || [];
  const KEY = 'mcs_from';
  // every key, every time: GTM's data layer remembers keys between pushes, so one event's loader can't leak into the next
  const BLANK = { cta: null, ui_location: null, from_page: null, method: null, loader: null, mc_version: null, mod_version: null, server_visibility: null };

  const PAGES = { '/': 'home', '/join': 'join', '/new': 'new', '/account': 'account', '/servers': 'servers', '/mod': 'mod', '/site-analytics': 'site_analytics' };
  const pageType = () => PAGES[location.pathname.replace(/\/+$/, '') || '/'] || 'server';

  // where on the page: a data-where on the element or around it, else the header, the footer, or the section's id
  const where = (el) => el.closest('[data-where]')?.dataset.where
    || (el.closest('header.top') && 'header') || (el.closest('footer') && 'footer')
    || el.closest('section[id]')?.id || 'page';

  const CTAS = { '/join': 'join', '/new': 'create', '/account': 'sign_in', '/mod': 'get_mod' };
  const ctaOf = (a) => {
    let u;
    try { u = new URL(a.href, location.href); } catch { return null; }
    if (u.origin !== location.origin) return null;
    if (/^\/downloads\/[^/]+\.jar$/i.test(u.pathname)) return 'download';
    return CTAS[u.pathname.replace(/\/+$/, '')] || null;
  };

  const push = (event, params) => new Promise((resolve) => {
    // resolves once GTM has run the event's tags, or after a moment if GTM is blocked or slow, so a page can wait
    // for it before moving on without ever being held up
    const t = setTimeout(resolve, 800);
    w.dataLayer.push({ ...BLANK, ...params, event, eventCallback: () => { clearTimeout(t); resolve(); }, eventTimeout: 800 });
  });

  const lastFrom = () => {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; }
  };

  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element && e.target.closest('a[href]');
    const cta = a && ctaOf(a);
    if (!cta) return;
    const from = { cta, ui_location: where(a), from_page: pageType() };
    try { sessionStorage.setItem(KEY, JSON.stringify(from)); } catch { /* private mode: events just say 'direct' */ }
    if (cta === 'download') {
      push('mod_download', { ...from, loader: a.dataset.loader || null, mc_version: a.dataset.mc || null, mod_version: a.dataset.version || null });
    } else push('cta_click', from);
  }, true);

  // for the pages' own code: await mcsTrack('login', { method: 'password' }) before navigating away
  w.mcsTrack = (event, params = {}) => {
    const f = lastFrom();
    return push(event, { cta: f.cta || 'direct', ui_location: f.ui_location || 'direct', from_page: f.from_page || 'direct', ...params });
  };
})();
