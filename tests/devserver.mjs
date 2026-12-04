// Servidor local de teste: serve /public e roda a função /api com dados FICTÍCIOS.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { todayIn } from '../src/core.mjs';
import { mockFetch } from './mock.mjs';
process.env.API_FOOTBALL_KEY = process.env.MOCK_NOKEY ? '' : 'teste';
process.env.ADMIN_PASSWORD ||= 'senha-teste-123';
const realFetch = globalThis.fetch;
const mf = mockFetch(todayIn());
globalThis.fetch = (u, o) => String(u).startsWith('https://v3.football') ? mf(u, o) : realFetch(u, o);
// Armazenamento em memória e IA FICTÍCIA (não chama a Anthropic)
const kv = new Map();
globalThis.__arenaStore = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)), delete: async k => kv.delete(k) };
process.env.ANTHROPIC_API_KEY ||= 'teste';
const { createDrafter, runJob } = await import('../src/draft.mjs');
const { fakeClient } = await import('./fakeai.mjs');
const drafter = createDrafter({ client: fakeClient(1500) });
const { default: handler } = await import('../netlify/functions/api.mjs');
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/noticia/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
    const r = await handler(new Request(url, { method: req.method, headers: req.headers, body }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
  }
  if (url.pathname === '/.netlify/functions/draft-background') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const ok = (req.headers.authorization || '') === 'Bearer ' + process.env.ADMIN_PASSWORD;
    res.writeHead(202); res.end();
    if (ok) runJob({ store: globalThis.__arenaStore, core: null, drafter, input: JSON.parse(Buffer.concat(chunks) || '{}') });
    return;
  }
  const p = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : url.pathname;
  try { const b = await readFile(new URL('../public' + p, import.meta.url)); res.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'text/plain' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(process.env.PORT || 8888, () => console.log('ok'));
