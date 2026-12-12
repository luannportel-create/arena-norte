import { createHash } from 'node:crypto';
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

// Logos próprios (troféu do logo oficial), no lugar do logo da API. Arquivos em public/logos.
export const LOCAL_LOGO = { AM: '/logos/barezao.png', PA: '/logos/parazao.png' };
const withLogo = c => (c.kind === 'state' && LOCAL_LOGO[c.uf] ? { ...c, logo: LOCAL_LOGO[c.uf] } : c);

export const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const todayIn = (tz = TZ, d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
const isErr = e => e && (Array.isArray(e) ? e.length > 0 : Object.keys(e).length > 0);

export class ApiError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail; }
}

// Erros em que vale mostrar o último dado bom em vez de erro (limite, API fora, rede)
const FALLBACK = new Set(['rate_limit', 'quota', 'api', 'api_http', 'network']);

export function createCore({ key, fetchImpl = fetch, now = () => Date.now(), store = null }) {
  const mem = new Map(); // cache em memória da instância
  let maxSeason; // última temporada liberada pelo plano (descoberta pela própria API)

  // Cache persistente (Netlify Blobs), compartilhado entre instâncias da função
  async function sget(k) {
    const m = mem.get('s:' + k);
    if (m && m.exp > now()) return m.v;
    if (!store) return null;
    try {
      const e = await store.get(k, { type: 'json' });
      if (e && e.exp > now()) { mem.set('s:' + k, e); return e.v; }
    } catch {}
    return null;
  }
  // Mesmo vencido: último valor guardado (para quando a API falha)
  async function sgetAny(k) {
    const m = mem.get('s:' + k);
    if (m) return m;
    if (!store) return null;
    try { return await store.get(k, { type: 'json' }); } catch { return null; }
  }
  async function sset(k, v, ttlMs) {
    const e = { v, exp: now() + ttlMs };
    mem.set('s:' + k, e);
    if (store) try { await store.setJSON(k, e); } catch {}
  }

  // Última resposta boa de cada consulta, guardada sem prazo: usada quando a API falha.
  // meta.stale recebe o horário desse dado, para o site avisar o leitor.
  const lastKey = url => 'last:' + createHash('sha1').update(url).digest('hex').slice(0, 20);
  async function api(path, params, ttlMs = 0, meta = null) {
    if (!key) throw new ApiError('missing_key');
    const url = BASE + path + '?' + new URLSearchParams(params);
    const hit = mem.get(url);
    if (hit && hit.exp > now()) { if (meta && hit.stale) meta.stale = hit.stale; return hit.data; }
    try {
      const data = await fetchApi(url);
      if (ttlMs) mem.set(url, { data, exp: now() + ttlMs });
      if (meta && store) try { await store.setJSON(lastKey(url), { data, at: now() }); } catch {}
      return data;
    } catch (e) {
      if (!meta || !FALLBACK.has(e.code)) throw e;
      let last = null;
      if (store) try { last = await store.get(lastKey(url), { type: 'json' }); } catch {}
      if (!last) throw e;
      // evita insistir na API por 5 min
      mem.set(url, { data: last.data, exp: now() + 5 * 60e3, stale: last.at });
      meta.stale = last.at;
      return last.data;
    }
  }
  async function fetchApi(url) {
    let res;
    try { res = await fetchImpl(url, { headers: { 'x-apisports-key': key } }); }
    catch { throw new ApiError('network'); }
    if (res.status === 429) throw new ApiError('rate_limit');
    if (!res.ok) throw new ApiError('api_http', res.status);
    const json = await res.json();
    if (isErr(json.errors)) {
      const txt = Object.values(json.errors).join(' ');
      if (/request limit for the day|requests? (limit|per day)/i.test(txt) || json.errors.requests) throw new ApiError('quota', json.errors);
      if (/too many requests|rate ?limit/i.test(txt) || json.errors.rateLimit) throw new ApiError('rate_limit', json.errors);
      const m = /access to this season, try from \d{4} to (\d{4})/i.exec(txt);
      if (m) throw new ApiError('season', { to: Number(m[1]) });
      throw new ApiError('api', json.errors);
    }
    return json.response || [];
  }

  async function loadMax() {
    if (maxSeason === undefined) maxSeason = (await sget('maxSeason')) ?? null;
    return maxSeason;
  }
  // Consulta com temporada; se o plano não libera, usa a última liberada (sem repetir o erro depois)
  async function seasonCall(path, params, ttlMs, meta = null) {
    const max = await loadMax();
    let season = Number(params.season);
    if (max && season > max) season = max;
    try {
      return { data: await api(path, { ...params, season }, ttlMs, meta), season, fallback: season !== Number(params.season) };
    } catch (e) {
      if (e.code !== 'season') throw e;
      maxSeason = e.detail.to;
      await sset('maxSeason', maxSeason, 6 * 3600e3); // 6 h: depois de assinar o plano pago, a temporada atual aparece no mesmo dia
      season = maxSeason;
      return { data: await api(path, { ...params, season }, ttlMs, meta), season, fallback: true };
    }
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

  // IDs dos clubes do Norte = todos que disputam os estaduais da região.
  // Uma consulta por vez, para respeitar o limite por minuto do plano.
  async function northTeams(comps) {
    const ids = new Set();
    let complete = true;
    for (const c of comps.filter(x => x.kind === 'state' && x.season)) {
      try {
        const { data } = await seasonCall('/teams', { league: c.id, season: c.season }, 12 * 3600e3);
        for (const t of data) if (t.team?.id) ids.add(t.team.id);
      } catch (e) {
        if (e.code === 'rate_limit') throw e;
        complete = false;
      }
    }
    return { ids, complete };
  }

  // Competições + clubes do Norte: calculado no máximo uma vez por dia
  async function context() {
    const hit = await sget('ctx');
    if (hit) return { comps: hit.comps.map(withLogo), north: new Set(hit.north) };
    let comps, ids, complete;
    try {
      comps = await competitions();
      ({ ids, complete } = await northTeams(comps));
    } catch (e) {
      const old = FALLBACK.has(e.code) && await sgetAny('ctx');
      if (!old?.v) throw e;
      mem.set('s:ctx', { v: old.v, exp: now() + 5 * 60e3 });
      return { comps: old.v.comps.map(withLogo), north: new Set(old.v.north) };
    }
    await sset('ctx', { comps, north: [...ids] }, (complete ? 24 : 1) * 3600e3);
    return { comps: comps.map(withLogo), north: ids };
  }

  // Correções do editor (nomes de times e grupos), guardadas no armazenamento persistente
  let fixes = { names: {}, groups: {} }, fixesAt = 0;
  async function loadFixes() {
    if (now() - fixesAt < 30e3) return fixes;
    fixesAt = now();
    if (store) try { fixes = (await store.get('fixes', { type: 'json' })) || fixes; } catch {}
    fixes.names ||= {}; fixes.groups ||= {};
    return fixes;
  }
  async function saveFixes(f) {
    const names = {}, groups = {};
    for (const [id, n] of Object.entries(f?.names || {})) {
      const v = String(n ?? '').trim().slice(0, 60);
      if (/^\d+$/.test(id) && v) names[id] = v;
    }
    for (const [lg, bySeason] of Object.entries(f?.groups || {})) {
      if (!/^\d+$/.test(lg) || typeof bySeason !== 'object') continue;
      for (const [yr, def] of Object.entries(bySeason || {})) {
        if (!/^\d{4}$/.test(yr) || typeof def !== 'object') continue;
        const clean = {};
        for (const [g, ids] of Object.entries(def || {})) {
          const name = String(g).trim().slice(0, 30);
          const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger);
          if (name && list.length) clean[name] = list;
        }
        if (Object.keys(clean).length) ((groups[lg] ||= {})[yr] = clean);
      }
    }
    fixes = { names, groups }; fixesAt = now();
    if (store) await store.setJSON('fixes', fixes);
    return fixes;
  }

  const team = (t, north) => ({ id: t.id, name: fixes.names[t.id] || t.name, logo: t.logo, north: north.has(t.id) });

  async function fixtures(date, meta = {}) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError('bad_date');
    await loadFixes();
    const { comps, north } = await context();
    const byId = new Map(comps.map(c => [c.id, c]));
    const ttl = date === todayIn() ? 60e3 : 30 * 60e3;
    const all = await api('/fixtures', { date, timezone: TZ }, ttl, meta);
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

  const KO = /quarter|semi|final|round of|knock|play-?off|oitavas|quartas/i;
  const FINISHED = new Set(['FT', 'AET', 'PEN']);

  // Jogos da competição na temporada (cache persistente: temporada encerrada não muda)
  async function leagueFixtures(c, yr, meta = null) {
    const k = `fx2:${c.id}:${yr}`; // fx2: inclui placar dos pênaltis
    const hit = await sget(k);
    if (hit) return hit;
    let data;
    try { ({ data } = await seasonCall('/fixtures', { league: c.id, season: yr }, 0)); }
    catch (e) {
      const old = FALLBACK.has(e.code) && await sgetAny(k);
      if (!old?.v) throw e;
      mem.set('s:' + k, { v: old.v, exp: now() + 5 * 60e3 });
      if (meta) meta.stale = Math.min(meta.stale || Infinity, old.exp - (yr < Number(todayIn().slice(0, 4)) ? 7 * 86400e3 : 30 * 60e3));
      return old.v;
    }
    const games = data.map(f => ({
      round: f.league.round || '', status: f.fixture.status?.short, ts: f.fixture.timestamp,
      home: { id: f.teams.home.id, name: f.teams.home.name, logo: f.teams.home.logo },
      away: { id: f.teams.away.id, name: f.teams.away.name, logo: f.teams.away.logo },
      gh: f.goals?.home ?? null, ga: f.goals?.away ?? null,
      ...(f.score?.penalty?.home != null ? { pen: [f.score.penalty.home, f.score.penalty.away] } : {}),
      venue: f.fixture.venue?.name || null, city: f.fixture.venue?.city || null,
    }));
    const past = yr < Number(todayIn().slice(0, 4));
    await sset(k, games, past ? 7 * 86400e3 : 30 * 60e3);
    return games;
  }

  // Classificação calculada pelos resultados (3 pontos por vitória)
  function computeTable(games, north) {
    const t = new Map();
    const row = x => t.get(x.id) || t.set(x.id, { team: team(x, north), points: 0, played: 0, win: 0, draw: 0, lose: 0, gf: 0, ga: 0 }).get(x.id);
    for (const g of games) {
      if (!FINISHED.has(g.status) || g.gh == null) continue;
      const h = row(g.home), a = row(g.away);
      h.played++; a.played++; h.gf += g.gh; h.ga += g.ga; a.gf += g.ga; a.ga += g.gh;
      if (g.gh > g.ga) { h.win++; h.points += 3; a.lose++; }
      else if (g.gh < g.ga) { a.win++; a.points += 3; h.lose++; }
      else { h.draw++; a.draw++; h.points++; a.points++; }
    }
    return [...t.values()]
      .map(r => ({ ...r, diff: r.gf - r.ga, form: '', desc: '' }))
      .sort((x, y) => y.points - x.points || y.win - x.win || y.diff - x.diff || y.gf - x.gf || x.team.name.localeCompare(y.team.name))
      .map((r, i) => ({ rank: i + 1, ...r }));
  }

  async function standings(leagueId, season, meta = {}) {
    await loadFixes();
    const { comps, north } = await context();
    const c = comps.find(x => x.id === Number(leagueId));
    if (!c) throw new ApiError('unknown_league');
    const { data: res, season: yr, fallback } = await seasonCall('/standings', { league: c.id, season: season || c.season }, 15 * 60e3, meta);
    // A API pode devolver vários blocos (um por grupo/fase): junta todos
    let groups = res.flatMap(x => x?.league?.standings || []).map(rows => ({
      name: rows[0]?.group || '',
      rows: rows.map(r => ({
        rank: r.rank, team: team(r.team, north), points: r.points, diff: r.goalsDiff,
        played: r.all?.played, win: r.all?.win, draw: r.all?.draw, lose: r.all?.lose,
        gf: r.all?.goals?.for, ga: r.all?.goals?.against,
        form: r.form || '', desc: r.description || '',
      })),
    }));
    let computed = false, knockout = [];
    // Estaduais e copas regionais (Copa Verde, Copa Norte): confere a tabela da API contra os jogos;
    // se faltar time, calcula pelos resultados. Nas copas, só rodadas de "grupo" contam como tabela.
    const cup = c.kind !== 'state' && c.regional;
    const isKO = r => (cup ? !/group|grupo/i.test(r) : KO.test(r));
    if (c.kind === 'state' || cup) {
      try {
        const games = await leagueFixtures(c, yr, meta);
        const groupGames = games.filter(g => !isKO(g.round));
        const fxTeams = new Set(groupGames.flatMap(g => [g.home.id, g.away.id]));
        const stTeams = new Set(groups.flatMap(g => g.rows.map(r => r.team.id)));
        if ([...fxTeams].some(id => !stTeams.has(id))) {
          // Uma tabela por fase ("1st Phase - 3" → "1st Phase"), da mais recente para a mais antiga
          const phases = new Map();
          for (const g of groupGames) {
            const ph = g.round.includes(' - ') ? g.round.split(' - ')[0] : 'Fase de grupos';
            if (!phases.has(ph)) phases.set(ph, []);
            phases.get(ph).push(g);
          }
          groups = [...phases].sort((a, b) => Math.max(...b[1].map(g => g.ts)) - Math.max(...a[1].map(g => g.ts)))
            .map(([ph, gs]) => ({ name: ph + ': classificação geral', rows: computeTable(gs, north) }));
          computed = true;
        }
        knockout = games.filter(g => isKO(g.round)).sort((a, b) => a.ts - b.ts).map(g => ({
          round: g.round, status: g.status, date: new Date(g.ts * 1000).toISOString(), home: team(g.home, north), away: team(g.away, north), gh: g.gh, ga: g.ga, pen: g.pen || null,
        }));
      } catch (e) {
        if (e.code === 'rate_limit' && !groups.length) throw e;
      }
    }
    // Grupos definidos pelo editor: pontos da fase de grupos, separados por grupo
    const def = fixes.groups[c.id]?.[yr];
    if (def && Object.keys(def).length) {
      try {
        const games = (await leagueFixtures(c, yr)).filter(g => !KO.test(g.round));
        const firstPhase = games.length ? games.reduce((a, b) => (a.ts < b.ts ? a : b)).round.split(' - ')[0] : '';
        const overall = computeTable(games.filter(g => g.round.split(' - ')[0] === firstPhase), north);
        groups = Object.entries(def).map(([name, ids]) => ({
          name, rows: overall.filter(r => ids.includes(r.team.id)).map((r, i) => ({ ...r, rank: i + 1 })),
        })).filter(g => g.rows.length);
        computed = true;
      } catch (e) { if (e.code === 'rate_limit') throw e; }
    }
    return { comp: c, season: yr, fallback, computed, groups, knockout };
  }

  async function leagueTeams(leagueId) {
    await loadFixes();
    const { comps, north } = await context();
    const c = comps.find(x => x.id === Number(leagueId));
    if (!c) throw new ApiError('unknown_league');
    const max = await loadMax();
    const yr = max && c.season > max ? max : c.season;
    const games = await leagueFixtures(c, yr);
    const seen = new Map();
    for (const g of games) for (const t of [g.home, g.away]) if (!seen.has(t.id)) seen.set(t.id, { id: t.id, apiName: t.name, name: fixes.names[t.id] || '', logo: t.logo });
    return { comp: c, season: games.length ? yr : c.season, teams: [...seen.values()].sort((a, b) => a.apiName.localeCompare(b.apiName)), groups: fixes.groups[c.id]?.[yr] || {} };
  }

  // Jogos da temporada de uma competição, com nomes corrigidos (páginas de clube)
  async function leagueGames(leagueId, meta = null) {
    await loadFixes();
    const { comps, north } = await context();
    const c = comps.find(x => x.id === Number(leagueId));
    if (!c) throw new ApiError('unknown_league');
    const max = await loadMax();
    const yr = max && c.season > max ? max : c.season;
    const games = (await leagueFixtures(c, yr, meta)).map(g => ({ ...g, home: team(g.home, north), away: team(g.away, north) }));
    return { comp: c, season: yr, fallback: yr !== c.season, games };
  }

  // Diagnóstico: todos os jogos de uma competição na temporada, para conferir a cobertura
  async function check(leagueId) {
    const { comps } = await context();
    const c = comps.find(x => x.id === Number(leagueId) || norm(x.name) === norm(leagueId));
    if (!c) throw new ApiError('unknown_league');
    const { data, season } = await seasonCall('/fixtures', { league: c.id, season: c.season }, 6 * 3600e3);
    const teams = new Map();
    for (const f of data) for (const t of [f.teams.home, f.teams.away]) teams.set(t.name, (teams.get(t.name) || 0) + 1);
    const done = data.filter(f => ['FT', 'AET', 'PEN'].includes(f.fixture.status?.short)).length;
    return {
      competicao: c.name, temporada: season, jogos: data.length, encerrados: done,
      times: [...teams].sort((a, b) => b[1] - a[1]).map(([nome, jogos]) => ({ nome, jogos })),
      fases: [...new Set(data.map(f => f.league.round))],
    };
  }

  return { api, competitions, northTeams, fixtures, standings, context, check, leagueTeams, leagueGames, loadFixes, saveFixes };
}
