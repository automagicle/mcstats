// The WysternCraft Classes extension: each player's WysternClasses class under their name on their page.
//
// Switched on by itself the first time the server mod (2.12.0, the Paper plugin with PlaceholderAPI) reports the
// plugin's classes, and off for good once an admin switches it off (src/extensions.js `auto`). The class comes with
// the player's gear report (`gear.wysternclass`, src/gear.js), so there's nothing to fetch. It's plain text, always
// in Minecraft's aqua (cyan), whatever colours the plugin gives it. A player with no class has no badge.
//
// While it's on, the MMOCore extension leaves out its own class badge (public/extensions/mmocore/extension.js), so a
// server running both shows this class, not MMOCore's.
//
// Files here:
//   extension.js     this: registers its hooks with the dashboard (public/app.js, "extensions")
//   extension.css    its styles
//   server.js        its part in the Worker: when it switches itself on
(() => {
  // Minecraft's aqua (§b), drawn as the site draws the game's colours (mcRuns: a text shadow on a light page)
  const CYAN = '#55ffff';
  let el, mcRuns;

  function playerBadges(name, gear) {
    const cls = gear?.wysternclass;
    if (!cls) return null;
    return [el('span', { class: 'wc-badge', title: 'Class' }, ...mcRuns([{ t: cls, c: CYAN }]))];
  }

  (window.MCS_EXTENSIONS ||= []).push({
    id: 'wysternclasses',
    setup(h) { ({ el, mcRuns } = h); },
    playerBadges,
  });
})();
