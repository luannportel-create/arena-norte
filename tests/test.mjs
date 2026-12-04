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
  assert.deepEqual(calls.map(u => new URL(u).pathname), ['/standings']);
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
