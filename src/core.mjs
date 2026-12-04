// Lógica do portal: descobre competições do Norte na API-Football,
// identifica os clubes da região e filtra jogos e tabelas.
export const BASE = 'https://v3.football.api-sports.io';
export const TZ = 'America/Manaus';

// Estaduais da Região Norte (nome como aparece na API-Football, comparado sem acento)
export const STATE = [
  ['AM', 'Amazonense'], ['PA', 'Paraense'], ['RR', 'Roraimense'], ['AC', 'Acreano'],
  ['AP', 'Amapaense'], ['RO', 'Rondoniense'], ['TO', 'Tocantinense'],
];
// Competições nacionais/regionais. regional=true mostra todos os jogos;
// nas demais, só jogos com ao menos um clube do Norte.
export const NATIONAL = [
  ['Copa Verde', true], ['Copa Norte', true], ['Serie A', false], ['Serie B', false], ['Serie C', false],
  ['Serie D', false], ['Copa Do Brasil', false],
];

export const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const todayIn = (tz = TZ, d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
const isErr = e => e && (Array.isArray(e) ? e.length > 0 : Object.keys(e).length > 0);

export class ApiError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail; }
}

export function createCore({ key, fetchImpl = fetch, now = () => Date.now() }) {
  const mem = new Map(); // cache em memória da instância (reduz consumo da cota)

  async function api(path, params, ttlMs = 0) {
    if (!key) throw new ApiError('missing_key');
    const url = BASE + path + '?' + new URLSearchParams(params);
    const hit = mem.get(url);
    if (hit && hit.exp > now()) return hit.data;
    const res = await fetchImpl(url, { headers: { 'x-apisports-key': key } });
    if (!res.ok) throw new ApiError('api_http', res.status);
    const json = await res.json();
    if (isErr(json.errors)) throw new ApiError('api', json.errors);
    const data = json.response || [];
    if (ttlMs) mem.set(url, { data, exp: now() + ttlMs });
    return data;
  }

  const pickSeason = seasons => {
    const list = seasons || [];
    return list.find(s => s.current) || list.reduce((a, b) => (!a || b.year > a.year ? b : a), null);
  };

  async function competitions() {
    const leagues = await api('/leagues', { country: 'Brazil' }, 12 * 3600e3);
    const byName = new Map();
    for (const l of leagues) {
      const k = norm(l.league?.name);
      if (!byName.has(k)) byName.set(k, l);
    }
    const out = [];
    for (const [uf, name] of STATE) {
      const l = byName.get(norm(name));
      if (l) out.push(shape(l, { kind: 'state', uf }));
    }
    for (const [name, regional] of NATIONAL) {
      const l = byName.get(norm(name));
      if (l) out.push(shape(l, { kind: 'national', regional }));
    }
    return out;
    function shape(l, extra) {
      const s = pickSeason(l.seasons);
      return {
        id: l.league.id, name: l.league.name, type: l.league.type, logo: l.league.logo,
        season: s?.year ?? null, standings: !!s?.coverage?.standings, ...extra,
      };
    }
  }

  // IDs dos clubes do Norte = todos que disputam os estaduais da região
  async function northTeams(comps) {
    const ids = new Set();
    const states = comps.filter(c => c.kind === 'state' && c.season);
    const lists = await Promise.all(states.map(c =>
      api('/teams', { league: c.id, season: c.season }, 12 * 3600e3).catch(() => [])));
    for (const list of lists) for (const t of list) if (t.team?.id) ids.add(t.team.id);
    return ids;
  }

  async function context() {
    const comps = await competitions();
    const north = await northTeams(comps);
    return { comps, north };
  }

  const team = (t, north) => ({ id: t.id, name: t.name, logo: t.logo, north: north.has(t.id) });

  async function fixtures(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError('bad_date');
    const { comps, north } = await context();
    const byId = new Map(comps.map(c => [c.id, c]));
    const ttl = date === todayIn() ? 60e3 : 30 * 60e3;
    const all = await api('/fixtures', { date, timezone: TZ }, ttl);
    const groups = new Map();
    for (const f of all) {
      const c = byId.get(f.league?.id);
      if (!c) continue;
      const h = f.teams.home, a = f.teams.away;
      if (c.kind === 'national' && !c.regional && !north.has(h.id) && !north.has(a.id)) continue;
      if (!groups.has(c.id)) groups.set(c.id, { comp: c, games: [] });
      groups.get(c.id).games.push({
        id: f.fixture.id, date: f.fixture.date, ts: f.fixture.timestamp,
        status: f.fixture.status?.short, elapsed: f.fixture.status?.elapsed,
        venue: f.fixture.venue?.name || null, city: f.fixture.venue?.city || null,
        round: f.league.round || '',
        home: team(h, north), away: team(a, north),
        goals: { home: f.goals?.home ?? null, away: f.goals?.away ?? null },
      });
    }
    const order = new Map(comps.map((c, i) => [c.id, i]));
    return [...groups.values()]
      .sort((x, y) => order.get(x.comp.id) - order.get(y.comp.id))
      .map(g => ({ ...g, games: g.games.sort((x, y) => x.ts - y.ts) }));
  }

  async function standings(leagueId, season) {
    const { comps, north } = await context();
    const c = comps.find(x => x.id === Number(leagueId));
    if (!c) throw new ApiError('unknown_league');
    const yr = season || c.season;
    const res = await api('/standings', { league: c.id, season: yr }, 15 * 60e3);
    // A API pode devolver vários blocos (um por grupo/fase): junta todos
    const groups = res.flatMap(x => x?.league?.standings || []);
    return {
      comp: c, season: yr,
      groups: groups.map(rows => ({
        name: rows[0]?.group || '',
        rows: rows.map(r => ({
          rank: r.rank, team: team(r.team, north), points: r.points, diff: r.goalsDiff,
          played: r.all?.played, win: r.all?.win, draw: r.all?.draw, lose: r.all?.lose,
          gf: r.all?.goals?.for, ga: r.all?.goals?.against,
          form: r.form || '', desc: r.description || '',
        })),
      })),
    };
  }

  return { api, competitions, northTeams, fixtures, standings, context };
}
