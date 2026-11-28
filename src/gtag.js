// The Google tag (GA4), for the few pages the Worker writes itself. The static pages in public/ carry the same lines
// right after <head>; change both together. track.js sends the events (README, "Analytics events").
export const GTAG = `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-P48FXVKN"></script>
<script>window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date());</script>
<script src="/track.js" defer></script>`;
