// Função do Netlify: único ponto que fala com a API-Football e com o armazenamento.
// Variáveis no Netlify: API_FOOTBALL_KEY (dados) e ADMIN_PASSWORD (painel do editor).
import { timingSafeEqual, createHash } from 'node:crypto';
import { createCore, ApiError, todayIn } from '../../src/core.mjs';
import { createNews, articleHtml } from '../../src/news.mjs';
import { jobKey, validId } from '../../src/draft.mjs';

let core, news, store;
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
}

export default async (req) => {
  await init();
  const url = new URL(req.url);

  // Página pública da notícia (HTML pronto para Google e WhatsApp)
  if (url.pathname.startsWith('/noticia/')) {
    const n = await news.bySlug(decodeURIComponent(url.pathname.slice(9)));
    if (!n) return new Response('<!DOCTYPE html><meta charset="utf-8"><title>Notícia não encontrada</title><p>Notícia não encontrada. <a href="/">Voltar</a></p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response(articleHtml(n, url.origin), { headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60',
      'netlify-cdn-cache-control': 'public, durable, s-maxage=120, stale-while-revalidate=600' } });
  }

  const route = url.pathname.replace(/^\/api\/?/, '');
  try {
    if (route === 'competitions') {
      return reply({ competitions: (await core.context()).comps, today: todayIn() }, 200, 6 * 3600);
    }
    if (route === 'fixtures') {
      const date = url.searchParams.get('date') || todayIn();
      const today = todayIn();
      const ttl = date === today ? LIVE_TTL : date < today ? 6 * 3600 : 1800;
      return reply({ date, today, groups: await core.fixtures(date) }, 200, ttl);
    }
    if (route === 'standings') {
      const data = await core.standings(url.searchParams.get('league'), url.searchParams.get('season'));
      return reply(data, 200, 300);
    }
    if (route === 'news') {
      return reply({ news: (await news.published(20)).map(({ body, ...n }) => n) }, 200, 60);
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
        try { return reply({ item: await news.upsert(await req.json()) }, 200); }
        catch (e) { if (e.code === 'invalid') return reply({ error: 'invalid', detail: e.message }, 400); throw e; }
      }
      if (a === 'news' && req.method === 'DELETE') { await news.remove(url.searchParams.get('id')); return reply({ ok: true }, 200); }
      if (a === 'draft') {
        // Sem id: diz se a IA está configurada. Com id: estado do rascunho em produção.
        const id = url.searchParams.get('id');
        if (!id) return reply({ ready: !!process.env.ANTHROPIC_API_KEY }, 200);
        if (!validId(id)) return reply({ error: 'invalid' }, 400);
        const job = store ? await store.get(jobKey(id), { type: 'json' }) : null;
        return reply(job || { status: 'pending' }, 200);
      }
      if (a === 'teams') return reply(await core.leagueTeams(url.searchParams.get('league')), 200);
      if (a === 'fixes' && req.method === 'GET') return reply(await core.loadFixes(), 200);
      if (a === 'fixes' && req.method === 'POST') return reply(await core.saveFixes(await req.json()), 200);
      return reply({ error: 'not_found' }, 404);
    }
    return reply({ error: 'not_found' }, 404);
  } catch (e) {
    if (e instanceof ApiError) {
      const status = e.code === 'missing_key' ? 503 : e.code === 'rate_limit' ? 429 : /bad_date|unknown_league/.test(e.code) ? 400 : 502;
      return reply({ error: e.code, detail: e.detail ?? null }, status);
    }
    console.error(e);
    return reply({ error: 'internal' }, 500);
  }
};

export const config = { path: ['/api/*', '/noticia/*'] };
