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
await assert.rejects(createCore({ key: '' }).fixtures(today), e => e instanceof ApiError && e.code === 'missing_key');
// API retornando erro (ex.: limite diário)
const bad = createCore({ key: 'x', fetchImpl: async () => ({ ok: true, json: async () => ({ errors: { requests: 'limit' }, response: [] }) }) });
await assert.rejects(bad.competitions(), e => e.code === 'api');
console.log('ok: todos os testes passaram');
