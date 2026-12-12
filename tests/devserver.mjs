// Servidor local de teste: serve /public e roda a função /api com dados FICTÍCIOS.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { todayIn } from '../src/core.mjs';
import { mockFetch } from './mock.mjs';
process.env.API_FOOTBALL_KEY = process.env.MOCK_NOKEY ? '' : 'teste';
process.env.ADMIN_PASSWORD ||= 'senha-teste-123';
const realFetch = globalThis.fetch;
const mf = mockFetch(todayIn());
// Feeds FICTÍCIOS para o Giro do Norte
function sampleRss(uf) {
  const t = uf === 'PA' ? ['Remo anuncia volante para a temporada 2027', 'Paysandu define elenco para a estreia no Parazão', 'Tuna Luso confirma técnico', 'Vôlei: equipe paraense vence torneio']
    : ['Manaus FC apresenta reforços para o Barezão', 'Prefeitura de Manaus anuncia obras', 'Amazonas FC encerra pré-temporada', 'Nacional anuncia novo técnico para o Barezão'];
  return `<rss><channel>${t.map((x, i) => `<item><title>${x}</title><link>https://exemplo.com/${uf}/${i}</link><pubDate>${new Date(Date.now() - (i + 1) * 3600e3).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
}
// Escudos: arquivo local de teste (MOCK_CREST), sem acessar a internet
const crest = process.env.MOCK_CREST ? await readFile(process.env.MOCK_CREST) : null;
globalThis.fetch = (u, o) => String(u).startsWith('http://localhost') ? realFetch(u, o) : String(u).startsWith('https://v3.football') ? mf(u, o)
  : String(u).startsWith('https://media.api-sports.io') ? Promise.resolve(crest ? new Response(crest, { headers: { 'content-type': 'image/png' } }) : new Response('', { status: 404 }))
  : String(u) === 'https://ge.globo.com/rss/ge/pa/' ? Promise.resolve(new Response(sampleRss('PA')))
  : String(u) === 'https://www.acritica.com/feed' ? Promise.resolve(new Response(sampleRss('AM')))
  : Promise.resolve(new Response('', { status: 503 }));
// Armazenamento em memória e IA FICTÍCIA (não chama a Anthropic)
const kv = new Map();
globalThis.__arenaStore = { get: async (k, o) => kv.has(k) ? (o?.type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)), set: async (k, v) => kv.set(k, v), delete: async k => kv.delete(k) };
process.env.ANTHROPIC_API_KEY ||= 'teste';
const { createDrafter, runJob } = await import('../src/draft.mjs');
const { fakeClient } = await import('./fakeai.mjs');
const drafter = createDrafter({ client: fakeClient(1500) });
const { default: handler } = await import('../netlify/functions/api.mjs');
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', jpg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon', wasm: 'application/wasm', ttf: 'font/ttf' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:' + (process.env.PORT || 8888));
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/noticia') || url.pathname.startsWith('/clube') || url.pathname.startsWith('/ranking') || url.pathname.startsWith('/jogo/') || url.pathname.startsWith('/card/') || url.pathname.startsWith('/img/') || url.pathname === '/robots.txt' || url.pathname === '/sitemap.xml') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
    const r = await handler(new Request(url, { method: req.method, headers: req.headers, body }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  if (url.pathname === '/.netlify/functions/draft-background') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const ok = (req.headers.authorization || '') === 'Bearer ' + process.env.ADMIN_PASSWORD;
    res.writeHead(202); res.end();
    if (ok) runJob({ store: globalThis.__arenaStore, core: null, drafter, input: JSON.parse(Buffer.concat(chunks) || '{}') });
    return;
  }
  const p = url.pathname === '/' ? '/index.html' : /^\/(admin|sobre|contato|anuncie|privacidade)$/.test(url.pathname) ? url.pathname + '.html' : url.pathname;
  try { const b = await readFile(new URL('../public' + p, import.meta.url)); res.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'text/plain' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(process.env.PORT || 8888, () => console.log('ok'));
