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
// Rascunho com IA (cliente falso: nenhum custo)
{
  const { createDrafter, runJob, htmlToText, standingsContext, jobKey, MODEL } = await import('../src/draft.mjs');
  const { fakeClient } = await import('./fakeai.mjs');
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  assert.equal(htmlToText('<html><script>x()</script><nav>menu</nav><p>Remo &amp; Paysandu</p><p>2 x 1</p></html>'), 'Remo & Paysandu\n2 x 1');
  const ctx = standingsContext({ comp: { name: 'Paraense' }, season: 2024, groups: [{ name: '', rows: [{ rank: 1, team: { name: 'Remo' }, points: 20, played: 8, win: 6, draw: 2, lose: 0, diff: 10 }] }], knockout: [] });
  assert.ok(ctx.includes('1. Remo: 20 pts'));
  // sem chave: erro claro
  await assert.rejects(createDrafter({ apiKey: '' }).draft({ text: 'x'.repeat(100) }), e => e.code === 'no_ai_key');
  const ai = fakeClient();
  const d = createDrafter({ client: ai });
  // material curto e sem link: não chama a IA
  await runJob({ store, drafter: d, input: { id: 'abcdefgh1', text: 'curto' } });
  assert.equal((await store.get(jobKey('abcdefgh1'))).error, 'invalid');
  assert.equal(ai.last, null);
  // link: busca a página, usa a tabela, devolve rascunho (nunca publica)
  const page = async () => ({ ok: true, text: async () => '<p>' + 'O Remo anunciou nesta quinta a contratação de um volante. '.repeat(3) + '</p>' });
  const core = { standings: async () => ({ comp: { name: 'Paraense' }, season: 2024, groups: [{ name: '', rows: [{ rank: 2, team: { name: 'Remo' }, points: 18 }] }] }) };
  await runJob({ store, core, drafter: d, fetchImpl: page, input: { id: 'abcdefgh2', sourceUrl: 'https://exemplo.com/n', sourceName: 'Exemplo', league: 2 } });
  const job = await store.get(jobKey('abcdefgh2'));
  assert.equal(job.status, 'done'); assert.equal(job.usedTable, true);
  assert.equal(job.result.title, 'Remo confirma volante e mira acesso em 2027');
  assert.equal(job.result.sourceName, 'Exemplo');
  assert.equal(ai.last.model, MODEL);
  assert.equal(ai.last.output_config.format.type, 'json_schema');
  assert.ok(ai.last.messages[0].content.includes('2. Remo: 18 pts'), 'tabela vai como contexto');
  assert.ok(ai.last.messages[0].content.includes('contratação de um volante'), 'texto da página vai como material');
  // recusa da IA vira mensagem, não erro genérico
  const refuse = createDrafter({ client: fakeClient(0, { stop_reason: 'refusal', content: [] }) });
  await runJob({ store, drafter: refuse, input: { id: 'abcdefgh3', text: 'y'.repeat(100) } });
  assert.equal((await store.get(jobKey('abcdefgh3'))).error, 'ai_refused');
  // id inválido é ignorado
  await runJob({ store, drafter: d, input: { id: '../x', text: 'y'.repeat(100) } });
  console.log('ok: rascunho com IA');
}
