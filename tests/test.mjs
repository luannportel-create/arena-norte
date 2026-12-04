import assert from 'node:assert/strict';
import { createCore, todayIn, ApiError } from '../src/core.mjs';
import { mockFetch } from './mock.mjs';
const today = todayIn();
const core = createCore({ key: 'x', fetchImpl: mockFetch(today) });
const { comps, north } = await core.context();
assert.deepEqual(comps.map(c => c.name), ['Amazonense', 'Paraense', 'Copa Verde', 'Serie C']);
assert.deepEqual([...north].sort(), [10, 11, 20, 21]);
const fx = await core.fixtures(today);
assert.deepEqual(fx.map(g => g.comp.name), ['Amazonense', 'Copa Verde', 'Serie C']);
assert.deepEqual(fx.find(g => g.comp.name === 'Serie C').games.map(g => g.id), [2], 'Série C só com clube do Norte');
const sd = await core.standings(3);
assert.equal(sd.groups[0].rows[0].team.north, true);
assert.equal(sd.groups[0].rows[1].team.north, false);
assert.deepEqual(sd.groups.map(g => g.name), ['Grupo A', 'Grupo B'], 'todos os grupos da resposta');
await assert.rejects(createCore({ key: '' }).fixtures(today), e => e instanceof ApiError && e.code === 'missing_key');
// API retornando erro (ex.: limite diário)
const bad = createCore({ key: 'x', fetchImpl: async () => ({ ok: true, json: async () => ({ errors: { requests: 'limit' }, response: [] }) }) });
await assert.rejects(bad.competitions(), e => e.code === 'api');
console.log('ok: todos os testes passaram');

// Plano que só libera até 2024: a temporada é trocada uma vez e lembrada
{
  const calls = [];
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const base = mockFetch(todayIn());
  const f = async url => {
    calls.push(url);
    const u = new URL(url);
    if (u.searchParams.get('season') === '2026') return { ok: true, json: async () => ({ errors: { plan: 'Free plans do not have access to this season, try from 2022 to 2024.' }, response: [] }) };
    return base(url);
  };
  const c1 = createCore({ key: 'x', fetchImpl: f, store });
  const sd = await c1.standings(1);
  assert.equal(sd.season, 2024); assert.equal(sd.fallback, true);
  const seasonErrors = calls.filter(u => u.includes('season=2026')).length;
  assert.equal(seasonErrors, 1, 'só uma consulta desperdiçada com a temporada bloqueada');
  // nova instância (outra execução da função) usa o cache persistente: zero consultas de contexto
  calls.length = 0;
  const c2 = createCore({ key: 'x', fetchImpl: f, store });
  await c2.standings(2);
  assert.deepEqual(calls.map(u => new URL(u).pathname), ['/standings', '/fixtures'], 'contexto vem do cache; jogos 1x');
  calls.length = 0; await c2.standings(2);
  assert.deepEqual(calls.map(u => new URL(u).pathname), [], 'segunda vez: tudo do cache');
  // limite por minuto vira erro próprio
  const rl = createCore({ key: 'x', fetchImpl: async () => ({ ok: true, json: async () => ({ errors: { rateLimit: 'Too many requests.' }, response: [] }) }) });
  await assert.rejects(rl.competitions(), e => e.code === 'rate_limit');
  console.log('ok: cache, temporada e limite por minuto');
}
{
  const c = createCore({ key: 'x', fetchImpl: mockFetch(todayIn()) });
  const r = await c.check('Paraense');
  assert.equal(r.competicao, 'Paraense');
  console.log('ok: diagnóstico');
}
// Tabela da API incompleta: calcula pelos resultados
{
  const base = mockFetch(todayIn());
  const G = (id, h, a, gh, ga, round) => ({ fixture: { id, timestamp: id, status: { short: 'FT' } }, league: { id: 2, round }, teams: { home: { id: h[0], name: h[1] }, away: { id: a[0], name: a[1] } }, goals: { home: gh, away: ga } });
  const R = [20, 'Remo'], P = [21, 'Paysandu'], T = [22, 'Tuna'];
  const f = async url => {
    const u = new URL(url);
    if (u.pathname === '/fixtures' && u.searchParams.get('league')) return { ok: true, json: async () => ({ errors: [], response: [
      G(1, R, P, 2, 1, '1st Phase - 1'), G(2, P, T, 1, 1, '1st Phase - 2'), G(3, T, R, 0, 3, '1st Phase - 3'), G(4, R, P, 1, 0, 'Finals')] }) };
    return base(url);
  };
  const c = createCore({ key: 'x', fetchImpl: f });
  const sd = await c.standings(2);
  assert.equal(sd.computed, true);
  assert.deepEqual(sd.groups[0].rows.map(r => [r.team.name, r.points, r.played]), [['Remo', 6, 2], ['Paysandu', 1, 2], ['Tuna', 1, 2]]);
  assert.equal(sd.knockout.length, 1);
  console.log('ok: tabela calculada pelos resultados');
}
// Notícias e correções
{
  const { createNews, articleHtml } = await import('../src/news.mjs');
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const n = createNews({ store });
  await assert.rejects(n.upsert({ title: 'curto', body: 'x' }), e => e.code === 'invalid');
  const a = await n.upsert({ title: 'Remo anuncia volante para 2027', body: 'Primeiro parágrafo com <script>alert(1)</script> fatos.\n\nSegundo parágrafo da notícia.', status: 'draft' });
  assert.equal((await n.published()).length, 0, 'rascunho não aparece');
  await n.upsert({ ...a, status: 'published' });
  const b = await n.upsert({ title: 'Remo anuncia volante para 2027', body: 'Outra notícia com o mesmo título, texto suficiente.', status: 'published' });
  assert.equal(b.slug, 'remo-anuncia-volante-para-2027-2', 'slug único');
  const html = articleHtml(await n.bySlug(a.slug), 'https://x');
  assert.ok(!html.includes('<script>alert'), 'texto escapado');
  assert.ok(html.includes('og:title'));
  const base = mockFetch(todayIn());
  const G = (id, h, a, gh, ga) => ({ fixture: { id, timestamp: id, status: { short: 'FT' } }, league: { id: 2, round: '1st Phase - 1' }, teams: { home: { id: h, name: 'T' + h }, away: { id: a, name: 'T' + a } }, goals: { home: gh, away: ga } });
  const fx = async url => {
    const u = new URL(url);
    if (u.pathname === '/fixtures' && u.searchParams.get('league')) return { ok: true, json: async () => ({ errors: [], response: [G(1, 20, 21, 1, 0), G(2, 21, 99, 2, 2)] }) };
    return base(url);
  };
  const c = createCore({ key: 'x', fetchImpl: fx, store });
  const f = await c.saveFixes({ names: { 21: 'Ypiranga AP', x: 'bad' }, groups: { 2: { 2026: { 'Grupo A': [20, 'z'], 'Grupo B': [21] } } } });
  assert.deepEqual(f.names, { 21: 'Ypiranga AP' });
  const sd = await c.standings(2);
  assert.deepEqual(sd.groups.map(g => g.name), ['Grupo A', 'Grupo B']);
  assert.equal(sd.groups[1].rows[0].team.name, 'Ypiranga AP');
  console.log('ok: notícias e correções');
}
