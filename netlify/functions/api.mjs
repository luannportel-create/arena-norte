// Função do Netlify: único ponto que fala com a API-Football.
// A chave fica na variável de ambiente API_FOOTBALL_KEY do Netlify, nunca no navegador.
import { createCore, ApiError, todayIn } from '../../src/core.mjs';

let core;
const LIVE_TTL = Number(process.env.LIVE_TTL || 120); // segundos de cache dos jogos de hoje

function reply(body, status, ttl) {
  const h = { 'content-type': 'application/json; charset=utf-8' };
  if (status === 200 && ttl) {
    h['cache-control'] = 'public, max-age=30';
    h['netlify-cdn-cache-control'] = `public, durable, s-maxage=${ttl}, stale-while-revalidate=${ttl * 2}`;
  } else h['cache-control'] = 'no-store';
  return new Response(JSON.stringify(body), { status, headers: h });
}

export default async (req) => {
  if (!core) {
    let store = null;
    try { const { getStore } = await import('@netlify/blobs'); store = getStore('arena-cache'); } catch {}
    core = createCore({ key: process.env.API_FOOTBALL_KEY, store });
  }
  const url = new URL(req.url);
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
      return reply(data, 200, 900);
    }
    if (route === 'check') {
      return reply(await core.check(url.searchParams.get('league') || ''), 200, 3600);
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

export const config = { path: '/api/*' };
