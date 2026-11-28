// The Google tag, for the few pages the Worker writes itself. The static pages in public/ carry the same lines
// right after <head>; change both together.
export const GTAG = `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-P48FXVKN"></script>
<script>window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date());</script>`;
