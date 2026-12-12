// Função do Netlify: único ponto que fala com a API-Football e com o armazenamento.
// Variáveis no Netlify: API_FOOTBALL_KEY (dados) e ADMIN_PASSWORD (painel do editor).
import { timingSafeEqual, createHash } from 'node:crypto';
import { createCore, ApiError, todayIn } from '../../src/core.mjs';
import { createNews, articleHtml, listHtml } from '../../src/news.mjs';
import { jobKey, validId } from '../../src/draft.mjs';
import { createImages } from '../../src/images.mjs';
import { createFeeds } from '../../src/feeds.mjs';
import { createClubs, clubHtml, clubsIndexHtml, clubTheme } from '../../src/clubs.mjs';
import { listRounds, suggest, roundDraft } from '../../src/rounds.mjs';
import { createRanking, rankingHtml } from '../../src/ranking.mjs';
import { createGames, gameHtml, gamePath, cardSvg, createRenderer, crestUri, gameState } from '../../src/games.mjs';

let core, news, images, feeds, clubs, ranking, games, store, render;
const LIVE_TTL = Number(process.env.LIVE_TTL || 120); // segundos de cache dos jogos de hoje

function reply(body, status, ttl) {
  const h = { 'content-type': 'application/json; charset=utf-8' };
  if (status === 200 && ttl) {
    h['cache-control'] = 'public, max-age=30';
    h['netlify-cdn-cache-control'] = `public, durable, s-maxage=${ttl}, stale-while-revalidate=${ttl * 2}`;
  } else h['cache-control'] = 'no-store';
  return new Response(JSON.stringify(body), { status, headers: h });
}

const digest = s => createHash('sha256').update(String(s)).digest();
function isAdmin(req) {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass || pass.length < 8) return false;
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return timingSafeEqual(digest(got), digest(pass));
}

async function init() {
  if (core) return;
  store = null;
  // __arenaStore: só o servidor local de teste usa (armazenamento em memória)
  try { const { getStore } = await import('@netlify/blobs'); store = globalThis.__arenaStore || getStore('arena-cache'); } catch {}
  core = createCore({ key: process.env.API_FOOTBALL_KEY, store });
  news = createNews({ store });
  images = createImages({ store });
  feeds = createFeeds({ store, userAgent: process.env.FEED_UA || undefined });
  clubs = createClubs({ store, core, news, feeds });
  ranking = createRanking({ store });
  games = createGames({ store, core, clubs, news });
}

const HTML_HEAD = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60',
  'netlify-cdn-cache-control': 'public, durable, s-maxage=60, stale-while-revalidate=60' };
const softError = (msg, status) => new Response(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Arena Norte</title><p>${msg} <a href="/">Voltar</a></p>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

export default async (req) => {
  await init();
  const url = new URL(req.url);

  // Página pública da notícia (HTML pronto para Google e WhatsApp)
  if (url.pathname === '/noticias' || url.pathname === '/noticias/') {
    const all = await news.published(5000), pg = Number(url.searchParams.get('p')) || 1;
    const themeOf = await themesFor(all.slice((Math.max(1, pg) - 1) * 20, Math.max(1, pg) * 20));
    return new Response(listHtml(all, url.origin, pg, 20, themeOf), { headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60',
      'netlify-cdn-cache-control': 'public, durable, s-maxage=120, stale-while-revalidate=600' } });
  }
  // Ranking CBF do Norte
  if (url.pathname === '/ranking' || url.pathname === '/ranking/') {
    const r = await ranking.get();
    const site = r ? await clubs.visible().catch(() => []) : [];
    return new Response(rankingHtml(r, url.origin, site), { headers: HTML_HEAD });
  }
  // Páginas de clube
  if (url.pathname === '/clubes' || url.pathname === '/clubes/') {
    try { return new Response(clubsIndexHtml(await clubs.visible(), url.origin), { headers: HTML_HEAD }); }
    catch { return softError('Lista de clubes indisponível no momento. Tente em alguns minutos.', 503); }
  }
  if (url.pathname.startsWith('/clube/')) {
    let d;
    try { d = await clubs.page(decodeURIComponent(url.pathname.slice(7)).replace(/\/$/, '')); }
    catch { return softError('Página do clube indisponível no momento. Tente em alguns minutos.', 503); }
    if (!d) return softError('Clube não encontrado.', 404);
    return new Response(clubHtml(d, url.origin), { headers: HTML_HEAD });
  }
  if (url.pathname.startsWith('/noticia/')) {
    const n = await news.bySlug(decodeURIComponent(url.pathname.slice(9)));
    if (!n) return new Response('<!DOCTYPE html><meta charset="utf-8"><title>Notícia não encontrada</title><p>Notícia não encontrada. <a href="/">Voltar</a></p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
    const cl = await clubs.byIds(n.clubs);
    const cover = Number(n.coverTeam) && (cl.find(c => c.id === Number(n.coverTeam)) || (await clubs.byIds([Number(n.coverTeam)]))[0]);
    return new Response(articleHtml(n, url.origin, cl, clubTheme(cover || cl[0])), { headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60',
      'netlify-cdn-cache-control': 'public, durable, s-maxage=120, stale-while-revalidate=600' } });
  }

  // Página do jogo: /jogo/AAAA-MM-DD/remo-x-tuna-123456
  if (url.pathname.startsWith('/jogo/')) {
    const m = url.pathname.match(/^\/jogo\/(\d{4}-\d{2}-\d{2})\/(?:[a-z0-9-]*-)?(\d{1,10})\/?$/);
    if (!m) return softError('Jogo não encontrado.', 404);
    let d;
    try { d = await games.page(m[1], m[2]); }
    catch { return softError('Página do jogo indisponível no momento. Tente em alguns minutos.', 503); }
    if (!d) return softError('Jogo não encontrado.', 404);
    const canon = gamePath(m[1], d.game);
    if (decodeURIComponent(url.pathname) !== canon) return new Response(null, { status: 301, headers: { location: canon, 'cache-control': 'public, max-age=3600' } });
    const s = gameState(d.game);
    const ttl = s.live ? 30 : s.done ? 600 : 120;
    return new Response(gameHtml(d, url.origin), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=30',
      'netlify-cdn-cache-control': `public, durable, s-maxage=${ttl}, stale-while-revalidate=${ttl}` } });
  }
  // Card do jogo (PNG): 1200×630 para a prévia do link; ?f=sq 1080×1080 para mandar como imagem
  if (url.pathname.startsWith('/card/')) {
    const m = url.pathname.match(/^\/card\/(\d{4}-\d{2}-\d{2})\/(\d{1,10})\.png$/);
    if (!m) return new Response('Not found', { status: 404 });
    try {
      const d = await games.find(m[1], m[2]);
      if (!d) return new Response('Not found', { status: 404 });
      const [home, away] = await games.sides(d);
      const load = async p => { const r = await fetch(url.origin + p); if (!r.ok) throw new Error('asset ' + p); return r.arrayBuffer(); };
      render ||= createRenderer(load);
      const [hc, ac] = await Promise.all([crestUri(home.logo, load), crestUri(away.logo, load)]);
      const png = await render(cardSvg({ ...d, home, away }, { sq: url.searchParams.get('f') === 'sq', crests: { home: hc, away: ac }, site: url.hostname.replace(/^www\./, '') }));
      const s = gameState(d.game), ttl = s.live ? 60 : s.done ? 86400 : 600;
      return new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': `public, max-age=${Math.min(ttl, 300)}`,
        'netlify-cdn-cache-control': `public, durable, s-maxage=${ttl}, stale-while-revalidate=${ttl}` } });
    } catch (e) { console.error(e); return new Response('Indisponível', { status: 503, headers: { 'cache-control': 'no-store' } }); }
  }

  // Endereços de prévia (ajustes--…, deploy-preview-…) não podem ser indexados: duplicariam o site oficial
  const preview = url.hostname.includes('--') || url.hostname === 'localhost';
  if (url.pathname === '/robots.txt') {
    const body = preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${url.origin}/sitemap.xml\n`;
    return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  }
  if (url.pathname === '/sitemap.xml') {
    const iso = ms => new Date(ms).toISOString();
    const pages = ['/', '/noticias', '/clubes', '/ranking', '/sobre', '/contato', '/anuncie', '/privacidade'].map(p => `<url><loc>${url.origin}${p}</loc></url>`);
    const arts = (await news.published(1000)).map(n => `<url><loc>${url.origin}/noticia/${encodeURIComponent(n.slug)}</loc><lastmod>${iso(n.updatedAt || n.publishedAt)}</lastmod></url>`);
    // Jogos de hoje (lista já em cache: nenhuma consulta extra)
    const td = todayIn();
    const gm = (await core.fixtures(td).catch(() => [])).flatMap(gr => gr.games).map(g => `<url><loc>${url.origin}${gamePath(td, g)}</loc></url>`);
    const cl = (await clubs.visible().catch(() => [])).map(c => `<url><loc>${url.origin}/clube/${encodeURIComponent(c.slug)}</loc></url>`);
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...pages, ...gm, ...cl, ...arts].join('\n')}\n</urlset>`,
      { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600', 'netlify-cdn-cache-control': 'public, durable, s-maxage=600' } });
  }

  // Imagem de capa (endereço nunca muda: cache de 1 ano)
  if (url.pathname.startsWith('/img/')) {
    const buf = await images.load(url.pathname.slice(5).replace(/\.(jpg|png)$/, ''));
    if (!buf) return new Response('Not found', { status: 404 });
    const isPng = new Uint8Array(buf, 0, 1)[0] === 0x89;
    return new Response(buf, { headers: { 'content-type': isPng ? 'image/png' : 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable',
      'netlify-cdn-cache-control': 'public, durable, s-maxage=31536000, immutable' } });
  }

  const route = url.pathname.replace(/^\/api\/?/, '');
  try {
    if (route === 'competitions') {
      return reply({ competitions: (await core.context()).comps, today: todayIn() }, 200, 6 * 3600);
    }
    if (route === 'fixtures') {
      const date = url.searchParams.get('date') || todayIn();
      const today = todayIn();
      const ttl = date === today ? LIVE_TTL : date < today ? 6 * 3600 : 600;
      const meta = {};
      const groups = await games.withTv(await core.fixtures(date, meta));
      // dado antigo (API falhou): cache curto, para pegar o dado novo assim que a API voltar
      return reply({ date, today, groups, stale: meta.stale || null }, 200, meta.stale ? 120 : ttl);
    }
    if (route === 'standings') {
      const meta = {};
      const data = await core.standings(url.searchParams.get('league'), url.searchParams.get('season'), meta);
      return reply({ ...data, stale: meta.stale || null }, 200, meta.stale ? 120 : 300);
    }
    if (route === 'news') {
      // Tema do clube (cor e escudo) para as notícias sem foto
      const list = (await news.published(20)).map(({ body, ...n }) => n);
      const themeOf = await themesFor(list);
      return reply({ news: list.map(n => ({ ...n, theme: themeOf(n) })) }, 200, themeOf.ok ? 60 : 15);
    }
    if (route === 'feed') {
      return reply(await feeds.list({ uf: url.searchParams.get('uf') || '' }), 200, 300);
    }
    if (route === 'check') {
      return reply(await core.check(url.searchParams.get('league') || ''), 200, 3600);
    }

    // Painel do editor
    if (route.startsWith('admin/')) {
      if (!process.env.ADMIN_PASSWORD) return reply({ error: 'no_admin_password' }, 503);
      if (!isAdmin(req)) return reply({ error: 'unauthorized' }, 401);
      const a = route.slice(6);
      if (a === 'login') return reply({ ok: true }, 200);
      if (a === 'news' && req.method === 'GET') return reply({ news: await news.all() }, 200);
      if (a === 'news' && req.method === 'POST') {
        try {
          const { item, replacedImage } = await news.upsert(await req.json());
          if (replacedImage) await images.remove(replacedImage);
          return reply({ item }, 200);
        }
        catch (e) { if (e.code === 'invalid') return reply({ error: 'invalid', detail: e.message }, 400); throw e; }
      }
      if (a === 'news' && req.method === 'DELETE') { await images.remove(await news.remove(url.searchParams.get('id'))); return reply({ ok: true }, 200); }
      if (a === 'image' && req.method === 'POST') {
        try { return reply({ id: await images.save(await req.arrayBuffer()) }, 200); }
        catch (e) { if (e.code === 'invalid') return reply({ error: 'invalid', detail: e.message }, 400); throw e; }
      }
      if (a === 'logo') {
        // Escudo do clube pela mesma origem do painel (o navegador só deixa desenhar na capa assim)
        const id = url.searchParams.get('id');
        if (!/^\d{1,7}$/.test(id || '')) return reply({ error: 'invalid' }, 400);
        const r = await fetch(`https://media.api-sports.io/football/teams/${id}.png`);
        if (!r.ok) return reply({ error: 'not_found' }, 404);
        return new Response(await r.arrayBuffer(), { headers: { 'content-type': r.headers.get('content-type') || 'image/png', 'cache-control': 'private, max-age=86400' } });
      }
      if (a === 'draft') {
        // Sem id: diz se a IA está configurada. Com id: estado do rascunho em produção.
        const id = url.searchParams.get('id');
        if (!id) return reply({ ready: !!process.env.ANTHROPIC_API_KEY }, 200);
        if (!validId(id)) return reply({ error: 'invalid' }, 400);
        const job = store ? await store.get(jobKey(id), { type: 'json' }) : null;
        return reply(job || { status: 'pending' }, 200);
      }
      if (a === 'feed' && req.method === 'GET') return reply(await feeds.admin({ force: url.searchParams.has('refresh') }), 200);
      if (a === 'feed' && req.method === 'POST') { const b = await req.json(); await feeds.setHidden(b.id, !!b.hidden); return reply({ ok: true }, 200); }
      if (a === 'clubs' && req.method === 'GET') return reply({ clubs: await clubs.list({ fresh: true }) }, 200);
      if (a === 'clubs' && req.method === 'POST') {
        try { const b = await req.json(); return reply({ club: b?.create ? await clubs.create(b.create) : await clubs.save(b) }, 200); }
        catch (e) { if (e.code === 'invalid') return reply({ error: 'invalid', detail: e.message === 'bad' ? '' : e.message }, 400); throw e; }
      }
      if (a === 'round') {
        // Sem rodada: lista as rodadas. Com rodada: devolve o rascunho da matéria (não salva nada)
        const g = await core.leagueGames(url.searchParams.get('league'));
        const round = url.searchParams.get('round');
        if (!round) { const rounds = listRounds(g.games); return reply({ comp: g.comp, season: g.season, fallback: g.fallback, rounds, suggest: suggest(rounds) }, 200); }
        try { return reply({ draft: roundDraft({ comp: g.comp, season: g.season, games: g.games, round, kind: url.searchParams.get('kind') }) }, 200); }
        catch (e) { if (e.code === 'invalid') return reply({ error: 'invalid', detail: e.message }, 400); throw e; }
      }
      if (a === 'games') return reply({ groups: await games.withTv(await core.fixtures(url.searchParams.get('date') || todayIn())) }, 200);
      if (a === 'tv' && req.method === 'POST') {
        try { const b = await req.json(); return reply(await games.setTv(b?.id, b?.tv), 200); }
        catch (e) { if (e.code === 'invalid') return reply({ error: 'invalid', detail: e.message }, 400); throw e; }
      }
      if (a === 'ranking' && req.method === 'GET') return reply({ ranking: await ranking.raw() }, 200);
      if (a === 'ranking' && req.method === 'POST') return reply(await ranking.save(await req.json()), 200);
      if (a === 'teams') return reply(await core.leagueTeams(url.searchParams.get('league')), 200);
      if (a === 'fixes' && req.method === 'GET') return reply(await core.loadFixes(), 200);
      if (a === 'fixes' && req.method === 'POST') return reply(await core.saveFixes(await req.json()), 200);
      return reply({ error: 'not_found' }, 404);
    }
    return reply({ error: 'not_found' }, 404);
  } catch (e) {
    if (e instanceof ApiError) {
      const status = e.code === 'missing_key' ? 503 : e.code === 'rate_limit' ? 429 : e.code === 'quota' ? 503 : /bad_date|unknown_league/.test(e.code) ? 400 : 502;
      return reply({ error: e.code, detail: e.detail ?? null }, status);
    }
    console.error(e);
    return reply({ error: 'internal' }, 500);
  }
};

// Tema (cor e escudo) do clube de cada matéria. Nunca espera pela API de futebol:
// sem a lista de clubes em 2,5 s, as matérias saem sem a cor do clube (ok = false).
async function themesFor(list) {
  const ids = [...new Set(list.flatMap(n => [Number(n.coverTeam) || 0, ...(n.clubs || [])]).filter(Boolean))];
  const found = ids.length ? await Promise.race([clubs.byIds(ids).catch(() => []), new Promise(r => setTimeout(() => r(null), 2500))]) : [];
  const byId = new Map((found || []).map(c => [c.id, c]));
  const f = n => clubTheme(byId.get(Number(n.coverTeam)) || (n.clubs || []).map(id => byId.get(id)).find(Boolean));
  f.ok = !!found;
  return f;
}

export const config = { path: ['/api/*', '/noticias', '/noticia/*', '/clubes', '/clube/*', '/ranking', '/jogo/*', '/card/*', '/img/*', '/robots.txt', '/sitemap.xml'] };
