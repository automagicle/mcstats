# AGENTS.md

Notes for coding agents working on mcstats. The README explains how the site works; DESIGN.md is how it looks.

## Analytics

- **Don't activate Google Analytics or the site analytics on dev servers.** A dev server (`npm run dev`,
  `wrangler dev`, anything on localhost, a `.localhost`/`.test`/`.local` name or a private LAN address) must not load
  the Google tag, send GA4 events, or count visits and downloads.
- How that's kept: each page's `<head>` sets `window.mcsDev` from the hostname and only then loads the Google tag
  (the same snippet is in every `public/*.html` and in `src/gtag.js`; change them together). `public/track.js` and
  `public/visit.js` send nothing while `mcsDev` is true, and the Worker ignores `/api/site/visit` and doesn't count
  `/downloads/*.jar` when the request is for localhost (`src/siteanalytics.js`).
- A new page gets the same `<head>` snippet. Don't add another analytics or tracking script without the same check.
