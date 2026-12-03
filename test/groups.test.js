// Teams from the game (src/teamsync.js): LuckPerms groups from the mod's online list, MMOCore guilds from players' RPG
// stats, and the LuckPerms extension that switches itself on (src/addons.js `auto`).
import { describe, expect, it } from 'vitest';
import { call, makeServer, newKey, upload, viewerCookie } from './helpers.js';

const A = '00000000-0000-4000-8000-0000000000b1', B = '00000000-0000-4000-8000-0000000000b2';
const online = (key, players, groups) => upload(key, null, { path: '/api/ingest/online', body: { players, ...(groups && { groups }) } });
const admin = (s, body) => call(`/${s.slug}/api/admin/server`, { method: body ? 'POST' : 'GET', cookie: s.cookie, ...(body && { body }) });
const roster = async (s, cookie) => (await call(`/${s.slug}/api/roster?season=1`, { cookie })).json();
const GROUPS = [{ id: 'admin', name: 'Admin', weight: 100, color: '#FF5555', prefix: '[Admin]' }, { id: 'default', weight: 0 }, { id: 'BAD ID!' }];

describe('teams from groups and guilds', () => {
  it('the first groups switch the LuckPerms extension on, and on a server with no teams they become the teams', async () => {
    const s = await makeServer('grp-a');
    const key = await newKey(s);
    const viewer = await viewerCookie(s);
    expect((await (await admin(s)).json()).addons).toEqual([]);
    const res = await online(key, [{ uuid: A, name: 'Ann', group: 'admin' }, { uuid: B, name: 'Bob', group: 'default' }], GROUPS);
    expect(res.status).toBe(200);
    const st = await (await admin(s)).json();
    expect(st.addons).toEqual(['luckperms']);
    expect(st.team_source).toBe('groups');
    expect(st.team_sources).toEqual({ groups: true, guilds: false });
    expect(await (await call(`/${s.slug}`, { cookie: viewer })).text()).toContain('"team_source":"groups"');

    // teams named and coloured by group, heaviest first, out of the Combat scoreboard until shown; everyone on theirs
    const r = await roster(s, viewer);
    expect(r.teams.map((t) => [t.id, t.name, t.color, t.bar, t.chart, t.activity])).toEqual([['admin', 'Admin', '#ff5555', false, false, true], ['default', 'default', expect.stringMatching(/^#[0-9a-f]{6}$/), false, false, true]]);
    expect(r.players.map((p) => [p.ign, p.team]).sort()).toEqual([['Ann', 'admin'], ['Bob', 'default']]);
    const groups = await (await call(`/${s.slug}/api/groups`, { cookie: viewer })).json();
    expect(groups.players).toEqual({ Ann: 'admin', Bob: 'default' });
    expect(groups.groups.map((g) => g.id)).toEqual(['admin', 'default']);

    // a new group: their team follows, and what they did before stays with the old one
    await online(key, [{ uuid: A, name: 'Ann', group: 'admin' }, { uuid: B, name: 'Bob', group: 'admin' }], GROUPS);
    const r2 = await roster(s, viewer);
    expect(r2.players.find((p) => p.ign === 'Bob').team).toBe('admin');
    expect(r2.history).toEqual([expect.objectContaining({ ign: 'Bob', team: 'default' })]);

    // switched off by an admin: it stays off
    expect((await (await admin(s, { addons: [] })).json()).addons).toEqual([]);
    await online(key, [{ uuid: A, name: 'Ann', group: 'admin' }], GROUPS);
    expect((await (await admin(s)).json()).addons).toEqual([]);
    expect((await call(`/${s.slug}/api/groups`, { cookie: viewer })).status).toBe(404);
  });

  it('a server with teams of its own keeps them; guilds can be the teams instead', async () => {
    const s = await makeServer('grp-b');
    const key = await newKey(s);
    const viewer = await viewerCookie(s);
    expect((await admin(s, { team_source: 'nonsense' })).status).toBe(400);
    expect((await (await admin(s, { team_source: 'guilds' })).json()).team_source).toBe('guilds');
    const rpg = (name, uuid, guild) => ({ uuid, name, ts: Date.now(), armor: {}, items: [], rpg: { src: 'mmocore', level: 5, ...(guild && { guild: { name: guild, tag: 'DR' } }) } });
    await upload(key, null, { path: '/api/ingest/gear', body: { players: [rpg('Ann', A, 'Dragon Riders'), rpg('Bob', B, null)] } });
    const r = await roster(s, viewer);
    expect(r.teams.map((t) => [t.id, t.name])).toEqual([['dragon-riders', 'Dragon Riders']]);
    expect(r.players.map((p) => [p.ign, p.team])).toEqual([['Ann', 'dragon-riders']]);
    // groups arriving later switch the extension on, but don't take over teams that are already there
    await online(key, [{ uuid: A, name: 'Ann', group: 'vip' }], [{ id: 'vip' }]);
    const st = await (await admin(s)).json();
    expect([st.addons, st.team_source]).toEqual([['luckperms'], 'guilds']);
  });
});
