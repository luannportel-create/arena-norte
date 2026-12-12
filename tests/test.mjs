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
await assert.rejects(bad.competitions(), e => e.code === 'quota');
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
// Copa regional sem tabela na API (Copa Verde): mata-mata e fase de grupos vêm dos jogos
{
  const base = mockFetch(todayIn());
  const G = (id, h, a, gh, ga, round) => ({ fixture: { id, timestamp: id, status: { short: 'FT' } }, league: { id: 5, round }, teams: { home: { id: h[0], name: h[1] }, away: { id: a[0], name: a[1] } }, goals: { home: gh, away: ga } });
  const R = [20, 'Remo'], P = [21, 'Paysandu'], N = [10, 'Nacional'];
  let resp = [G(1, R, N, 2, 0, '1st Round'), G(2, P, R, 1, 1, 'Semi-finals'), G(3, R, P, 1, 0, 'Final')];
  const f = async url => {
    const u = new URL(url);
    if (u.pathname === '/standings') return { ok: true, json: async () => ({ errors: [], response: [] }) };
    if (u.pathname === '/fixtures' && u.searchParams.get('league')) return { ok: true, json: async () => ({ errors: [], response: resp }) };
    return base(url);
  };
  const sd = await createCore({ key: 'x', fetchImpl: f }).standings(5);
  assert.equal(sd.groups.length, 0);
  assert.deepEqual(sd.knockout.map(g => g.round), ['1st Round', 'Semi-finals', 'Final'], 'toda rodada sem "grupo" é mata-mata');
  resp = [G(1, R, N, 2, 0, 'Group Stage - 1'), G(2, P, N, 3, 0, 'Group Stage - 2'), G(3, R, P, 1, 0, 'Final')];
  const s2 = await createCore({ key: 'x', fetchImpl: f }).standings(5);
  assert.equal(s2.computed, true);
  assert.deepEqual(s2.groups[0].rows.map(r => r.team.name), ['Paysandu', 'Remo', 'Nacional']);
  assert.equal(s2.knockout.length, 1);
  console.log('ok: copa regional (Copa Verde/Norte)');
}
// Página do jogo, "onde assistir" e card
{
  const { createGames, gameHtml, gamePath, cardSvg, createRenderer, shareText } = await import('../src/games.mjs');
  const { readFile } = await import('node:fs/promises');
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const c = createCore({ key: 'x', fetchImpl: mockFetch(todayIn()) });
  const g = createGames({ store, core: c, clubs: { byIds: async () => [] }, news: { published: async () => [] } });
  await assert.rejects(g.setTv('abc', 'TV'), e => e.code === 'invalid');
  await g.setTv(1, '  TV Cultura   e YouTube  ');
  const d = await g.page(todayIn(), 1);
  assert.equal(d.game.tv, 'TV Cultura e YouTube');
  assert.equal(gamePath(todayIn(), d.game), `/jogo/${todayIn()}/time-am-a-x-time-am-b-1`);
  assert.equal(await g.page(todayIn(), 999), null);
  assert.equal(await g.page('ontem', 1), null);
  const html = gameHtml(d, 'https://x');
  assert.ok(html.includes('"@type":"SportsEvent"') && html.includes('TV Cultura e YouTube') && html.includes('/card/'), 'página com dados estruturados, transmissão e card');
  assert.ok(shareText(d, 'https://x/j').includes('AO VIVO: Time AM A 2 x 1 Time AM B'));
  const svg = cardSvg({ ...d, home: {}, away: {} }, { sq: true });
  assert.ok(svg.includes('TIME AM A') && svg.includes('AO VIVO'));
  assert.ok(!cardSvg({ ...d, game: { ...d.game, home: { name: '<x>' } }, home: {}, away: {} }).includes('<x>'), 'nome escapado');
  const png = await createRenderer(p => readFile(new URL('../public' + p, import.meta.url)))(svg);
  assert.equal(png[0], 0x89, 'gera PNG');
  await g.setTv(1, '');
  assert.equal((await g.page(todayIn(), 1)).game.tv, null, 'apagar transmissão');
  console.log('ok: página do jogo e card');
}
// Notícias e correções
{
  const { createNews, articleHtml } = await import('../src/news.mjs');
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const n = createNews({ store });
  await assert.rejects(n.upsert({ title: 'curto', body: 'x' }), e => e.code === 'invalid');
  const { item: a } = await n.upsert({ title: 'Remo anuncia volante para 2027', body: 'Primeiro parágrafo com <script>alert(1)</script> fatos.\n\nSegundo parágrafo da notícia.', status: 'draft' });
  assert.equal((await n.published()).length, 0, 'rascunho não aparece');
  await n.upsert({ ...a, status: 'published' });
  const { item: b } = await n.upsert({ title: 'Remo anuncia volante para 2027', body: 'Outra notícia com o mesmo título, texto suficiente.', status: 'published' });
  assert.equal(b.slug, 'remo-anuncia-volante-para-2027-2', 'slug único');
  const html = articleHtml(await n.bySlug(a.slug), 'https://x');
  assert.ok(!html.includes('<script>alert'), 'texto escapado');
  assert.ok(html.includes('og:title'));
  assert.ok(html.includes('https://wa.me/?text=') && html.includes(encodeURIComponent('https://x/noticia/')), 'botão de WhatsApp com o link da matéria');
  assert.ok(html.includes('href="/anuncie"'), 'rodapé com Anuncie');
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
// Capas: imagem guardada, foto exige crédito, troca apaga a antiga, página com og:image
{
  const { createImages } = await import('../src/images.mjs');
  const { createNews, articleHtml } = await import('../src/news.mjs');
  const kv = new Map();
  const store = { get: async (k, o) => kv.has(k) ? (o?.type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null,
    setJSON: async (k, v) => kv.set(k, JSON.stringify(v)), set: async (k, v) => kv.set(k, v), delete: async k => kv.delete(k) };
  const im = createImages({ store });
  const jpg = new Uint8Array(5000); jpg.set([0xff, 0xd8, 0xff]);
  await assert.rejects(im.save(new Uint8Array(5000)), e => e.code === 'invalid', 'só JPEG');
  await assert.rejects(im.save(new Uint8Array(800 * 1024).fill(0xff)), e => e.code === 'invalid', 'tamanho máximo');
  const id = await im.save(jpg);
  assert.equal((await im.load(id)).byteLength, 5000);
  assert.equal(await im.load('../fixes'), null);
  const n = createNews({ store });
  const base = { title: 'Paysandu vence clássico e assume a ponta', body: 'Texto suficiente para a notícia de teste do clássico.', status: 'published' };
  await assert.rejects(n.upsert({ ...base, image: id }), e => e.code === 'invalid' && /crédito/.test(e.message), 'foto sem crédito');
  const { item } = await n.upsert({ ...base, image: id, imageCredit: 'Fulano/Paysandu' });
  let html = articleHtml(await n.bySlug(item.slug), 'https://x');
  assert.ok(html.includes(`og:image" content="https://x/img/${id}.jpg"`));
  assert.ok(html.includes('Foto: Fulano/Paysandu'));
  const id2 = await im.save(jpg);
  const r = await n.upsert({ ...item, image: id2, imageAuto: true, imageCredit: '' });
  assert.equal(r.replacedImage, id, 'avisa qual imagem apagar');
  html = articleHtml(await n.bySlug(item.slug), 'https://x');
  assert.ok(!html.includes('<figure'), 'capa automática não aparece dentro da matéria');
  const { item: semCapa } = await n.upsert({ ...base, title: 'Notícia antiga sem capa nenhuma' });
  assert.ok(articleHtml(await n.bySlug(semCapa.slug), 'https://x').includes('https://x/og.jpg'), 'imagem padrão');
  assert.equal(await n.remove(item.id), id2, 'exclusão devolve a imagem para apagar');
  console.log('ok: capas');
}
{
  const { articleHtml, isSubhead } = await import('../src/news.mjs');
  assert.equal(isSubhead('Crescimento acelerado e falta de preparação'), true);
  assert.equal(isSubhead('O Remo perdeu por 3 a 0.'), false);
  const h = articleHtml({ slug: 's', title: 'T', summary: 'S', body: 'Abertura do texto.\n\nCrescimento acelerado e falta de preparação\n\n## Próximos passos\n\nFim.', publishedAt: 1, updatedAt: 1 }, 'https://x');
  assert.ok(h.includes('<h2>Crescimento acelerado e falta de preparação</h2>') && h.includes('<h2>Próximos passos</h2>'));
  console.log('ok: intertítulos');
}
// Giro do Norte: leitura de feeds, filtro, descoberta, ocultar
{
  const { createFeeds, parseFeed, discoverFeed, classify } = await import('../src/feeds.mjs');
  const rss = items => `<?xml version="1.0"?><rss><channel>${items.map(([t, l, d]) => `<item><title><![CDATA[${t}]]></title><link>${l}</link><pubDate>${d}</pubDate></item>`).join('')}</channel></rss>`;
  const atom = `<feed><entry><title>Paysandu acerta com zagueiro &amp; lateral</title><link rel="alternate" href="https://b.com/1"/><updated>2026-12-08T10:00:00Z</updated></entry></feed>`;
  assert.equal(parseFeed(atom)[0].title, 'Paysandu acerta com zagueiro & lateral');
  assert.equal(discoverFeed('<link rel="alternate" type="application/rss+xml" href="/rss.xml">', 'https://x.com/a/'), 'https://x.com/rss.xml');
  assert.equal(classify('Prefeitura anuncia obras', { scope: 'general', uf: 'PA' }), null);
  const reg = { scope: 'regional', uf: 'AP' };
  for (const t of ['Copa Promessas K1 Amador chega à 8ª edição com três disputas de cinturão', 'Após perder o pai, amazonense de 15 anos se torna mundial de Jiu-Jítsu',
    'Automobilismo e artes marciais dominam fim de semana em Roraima', 'Juventude vira sobre o ECT Tailândia e é campeão do Paraense de Futsal Adulto 2026',
    'Copa Rio Branco Sub-9 tem semifinalistas definidos']) assert.equal(classify(t, reg), null, t);
  for (const t of ['União vence e garante primeira vaga na final do Tocantinense Sub-17', 'Baré apresenta elenco para temporada 2027', 'E.C. Macapá lança campanha para arrecadar recursos para a Copinha'])
    assert.ok(classify(t, reg), t);
  const now = Date.parse('2026-12-08T12:00:00Z');
  const d = new Date(now - 3600e3).toUTCString();
  const sources = [
    { id: 'a', name: 'Fonte A', site: 'https://a.com/', feed: 'https://a.com/feed', uf: 'PA', scope: 'general' },
    { id: 'b', name: 'Fonte B', site: 'https://b.com/', feed: 'https://b.com/feed-quebrado', uf: 'AM', scope: 'regional' },
    { id: 'c', name: 'Fonte C', site: 'https://c.com/', feed: 'https://c.com/feed', uf: 'AM', scope: 'general' },
  ];
  const f = async url => {
    if (url === 'https://a.com/feed') return { ok: true, text: async () => rss([['Remo vence o Paysandu no Mangueirão', 'https://a.com/1', d], ['Trânsito em Belém tem mudanças', 'https://a.com/2', d], ['Remo vence o Paysandu no Mangueirão!', 'https://a.com/3', d]]) };
    if (url === 'https://b.com/') return { ok: true, text: async () => '<head><link rel="alternate" type="application/atom+xml" href="https://b.com/atom"></head>' };
    if (url === 'https://b.com/atom') return { ok: true, text: async () => atom };
    return { ok: false, status: 404, text: async () => '' };
  };
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const fe = createFeeds({ store, fetchImpl: f, now: () => now, sources });
  const r = await fe.list();
  assert.deepEqual(r.items.map(i => i.title).sort(), ['Paysandu acerta com zagueiro & lateral', 'Remo vence o Paysandu no Mangueirão'], 'filtra e tira duplicada');
  const ad = await fe.admin();
  assert.equal(ad.sources.find(s => s.id === 'b').url, 'https://b.com/atom', 'feed descoberto pela página');
  assert.equal(ad.sources.find(s => s.id === 'c').ok, false);
  await fe.setHidden(r.items[0].id, true);
  assert.equal((await fe.list()).items.length, 1, 'ocultada some do site');
  // manchete guardada antes de uma regra nova: some na leitura, sem esperar nova busca
  const saved = JSON.parse(kv.get('feed'));
  saved.items.push({ id: 'aaaaaaaaaaaa', title: 'Copa Rio Branco Sub-9 tem semifinalistas definidos', link: 'https://x/9', ts: now, source: 'Fonte B', sourceId: 'b', uf: 'AC' });
  kv.set('feed', JSON.stringify(saved));
  assert.ok(!(await fe.list()).items.some(i => i.id === 'aaaaaaaaaaaa'));
  console.log('ok: giro do norte');
}
{
  const { listHtml } = await import('../src/news.mjs');
  const items = Array.from({ length: 45 }, (_, i) => ({ slug: 's' + i, title: 'Notícia ' + i, summary: '', tag: '', publishedAt: 1e12 - i * 1e6 }));
  const p1 = listHtml(items, 'https://x');
  assert.ok(p1.includes('Página 1 de 3') && p1.includes('/noticias?p=2') && p1.includes('Notícia 19') && !p1.includes('Notícia 20<'));
  assert.ok(listHtml(items, 'https://x', 3).includes('Notícia 44') && listHtml(items, 'https://x', 99).includes('Página 3 de 3'));
  console.log('ok: página de notícias');
}
{
  const { createClubs, mentions, defaultAliases, clubHtml, clubsIndexHtml } = await import('../src/clubs.mjs');
  const { createNews, articleHtml } = await import('../src/news.mjs');
  // apelidos e manchetes
  const remo = { uf: 'PA', ...defaultAliases('Remo') }, nac = { uf: 'AM', ...defaultAliases('Nacional') }, ama = { uf: 'AM', ...defaultAliases('Amazonas') };
  assert.ok(mentions(remo, { title: 'Remo anuncia volante', uf: 'PA' }));
  assert.ok(!mentions(remo, { title: 'Remo olímpico: atleta vence em SP', uf: 'SP' }), 'apelido fraco só no mesmo estado');
  assert.ok(mentions(remo, { title: 'Leão Azul encara o Amazonas', uf: 'AM' }), 'apelido forte vale em qualquer estado');
  assert.ok(!mentions(remo, { title: 'Remontada do Paysandu', uf: 'PA' }), 'palavra inteira');
  assert.ok(mentions(nac, { title: 'Naça confirma técnico', uf: 'AM' }));
  assert.ok(!mentions(ama, { title: 'Chuva no Amazonas adia jogo', uf: 'AM' }), 'nome do estado não conta como clube');
  assert.ok(mentions(ama, { title: 'Amazonas FC estreia na Série B', uf: 'AM' }));
  // lista, endereço fixo, edição e página
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const core = createCore({ key: 'x', fetchImpl: mockFetch(todayIn()), store });
  const news = createNews({ store });
  const feeds = { list: async () => ({ items: [] }) };
  const clubs = createClubs({ store, core, news, feeds });
  const list = await clubs.list();
  assert.ok(list.length > 0 && list.every(c => ['AM', 'PA'].includes(c.uf) && c.slug));
  assert.equal(new Set(list.map(c => c.slug)).size, list.length, 'endereços únicos');
  const c0 = list[0];
  const saved = await clubs.save({ id: c0.id, hidden: false, strong: 'Time Teste, Clube Teste', weak: '' });
  assert.deepEqual(saved.strong, ['Time Teste', 'Clube Teste']);
  assert.equal(saved.slug, c0.slug, 'endereço não muda');
  const { item } = await news.upsert({ title: 'Matéria marcada com clube', body: 'x'.repeat(50), status: 'published', clubs: [c0.id, 'abc'] });
  assert.deepEqual(item.clubs, [c0.id]);
  const d = await clubs.page(c0.slug);
  assert.equal(d.news.length, 1);
  const html = clubHtml(d, 'https://x');
  assert.ok(html.includes(c0.name) && html.includes('Matéria marcada com clube') && html.includes('SportsTeam'));
  assert.ok(clubsIndexHtml(await clubs.visible(), 'https://x').includes(`/clube/${c0.slug}`));
  assert.ok(articleHtml((await news.published())[0], 'https://x', await clubs.byIds([c0.id])).includes(`/clube/${c0.slug}`));
  const col = await clubs.save({ id: c0.id, hidden: false, strong: 'Time Teste', weak: '', color: '#F5D000' });
  assert.equal(col.color, '#f5d000');
  const themed = clubHtml(await clubs.page(c0.slug), 'https://x');
  assert.ok(themed.includes('themed') && themed.includes('--club:#897400'), 'amarelo escurecido para leitura');
  assert.equal((await clubs.save({ id: c0.id, color: 'vermelho' })).color, '', 'cor inválida apaga');
  // clube cadastrado à mão (fora da lista da API), inclusive em estado sem estadual na API
  const bare = await clubs.create({ name: '  Baré ', uf: 'rr' });
  assert.ok(bare.manual && bare.id >= 900000000 && bare.uf === 'RR' && bare.slug === 'bare' && bare.name === 'Baré');
  assert.equal(bare.logo, '/escudos/bare.png', 'escudo embutido');
  await assert.rejects(clubs.create({ name: 'BARE', uf: 'RR' }), e => e.code === 'invalid' && /já está/.test(e.message), 'sem duplicar');
  await assert.rejects(clubs.create({ name: 'X', uf: 'SP' }), e => e.code === 'invalid');
  const b2 = await clubs.create({ name: 'Clube Novo AM', uf: 'AM' });
  assert.equal(b2.id, bare.id + 1); assert.ok(b2.league, 'estadual do estado');
  await news.upsert({ title: 'Baré vai a Goiás na Copa do Brasil', body: 'x'.repeat(50), status: 'published', clubs: [bare.id] });
  const pb = await clubs.page('bare');
  assert.ok(pb && pb.games === null && pb.table === null && pb.news.length === 1);
  assert.ok(clubHtml(pb, 'https://x').includes('Baré vai a Goiás'));
  assert.equal((await clubs.save({ id: bare.id, hidden: false, color: '#c8102e', strong: '', weak: '' })).color, '#c8102e', 'edita como os outros');
  assert.equal((await clubs.byIds([bare.id]))[0].slug, 'bare');
  const rn = await clubs.save({ id: b2.id, name: '  Clube Renomeado ', hidden: false, strong: '', weak: '' });
  assert.equal(rn.name, 'Clube Renomeado'); assert.equal(rn.slug, b2.slug, 'renomear não muda o endereço');
  assert.equal((await clubs.save({ id: c0.id, name: 'Outro', hidden: false, strong: '', weak: '' })).name, c0.name, 'clube da API não muda de nome');
  await clubs.save({ id: c0.id, hidden: true, reset: true });
  assert.equal(await clubs.page(c0.slug), null, 'clube oculto some do site');
  console.log('ok: páginas de clube');
}
{
  const { decodePng, mainColor } = await import('../src/png.mjs');
  const { readFileSync } = await import('node:fs');
  const f = n => readFileSync(new URL(n, import.meta.url));
  assert.equal(mainColor(decodePng(f('./crest-rgba.png'))), '#1b2a4a');
  assert.equal(mainColor(decodePng(f('./crest-pal.png'))), '#1b2a4a', 'paleta de 2 bits');
  // cor automática na primeira visita, guardada; não tenta de novo
  const { createClubs } = await import('../src/clubs.mjs');
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const comp = { id: 7, kind: 'state', uf: 'PA', name: 'Paraense', logo: '' };
  const core = { context: async () => ({ comps: [comp] }), leagueTeams: async () => ({ teams: [{ id: 5, apiName: 'Remo', name: '', logo: 'https://x/5.png' }] }),
    leagueGames: async () => { throw new Error('x'); }, standings: async () => { throw new Error('x'); } };
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, arrayBuffer: async () => f('./crest-rgba.png') }; };
  const clubs = createClubs({ store, core, news: { byClub: async () => [] }, feeds: { list: async () => ({ items: [] }) }, fetchImpl });
  assert.equal((await clubs.page('remo')).club.color, '#1b2a4a');
  await clubs.page('remo');
  assert.equal(calls, 1, 'escudo lido uma vez só');
  // escudo em alta do site para o Remo; escudo enviado no painel tem prioridade; cor continua vindo da API
  assert.equal((await clubs.bySlug('remo')).logo, '/escudos/remo.png');
  await clubs.save({ id: 5, crest: 'a'.repeat(24) });
  assert.equal((await clubs.bySlug('remo')).logo, '/img/' + 'a'.repeat(24) + '.png');
  await clubs.save({ id: 5, crest: '' });
  assert.equal((await clubs.bySlug('remo')).logo, '/escudos/remo.png');
  console.log('ok: cor pelo escudo');
}
{
  // API fora (limite diário): o site mostra o último dado bom, com o horário
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  let down = false;
  const ok = mockFetch(todayIn());
  const fetchImpl = async (u, o) => down ? { ok: true, json: async () => ({ errors: { requests: 'You have reached the request limit for the day' }, response: [] }) } : ok(u, o);
  let t = 1e12;
  const c1 = createCore({ key: 'x', fetchImpl, store, now: () => t });
  const m1 = {}; const g1 = await c1.fixtures(todayIn(), m1);
  assert.ok(g1.length && !m1.stale);
  const s1 = await c1.standings(3, undefined, {});
  down = true; t += 86400e3 * 2; // dois dias depois, API bloqueada, instância nova
  const c2 = createCore({ key: 'x', fetchImpl, store, now: () => t });
  const m2 = {}; const g2 = await c2.fixtures(todayIn(), m2);
  assert.deepEqual(g2.map(g => g.comp.id), g1.map(g => g.comp.id));
  assert.equal(m2.stale, 1e12, 'horário do dado guardado');
  const m3 = {}; const s2 = await c2.standings(3, undefined, m3);
  assert.equal(s2.groups.length, s1.groups.length); assert.ok(m3.stale);
  // sem dado guardado: erro continua
  await assert.rejects(createCore({ key: 'x', fetchImpl, store: null }).fixtures(todayIn(), {}), e => e.code === 'quota');
  console.log('ok: último dado bom quando a API falha');
}
{
  const { listRounds, suggest, roundDraft } = await import('../src/rounds.mjs');
  const T = (id, name) => ({ id, name });
  const R = T(1, 'Remo'), P = T(2, 'Paysandu'), U = T(3, 'Tuna Luso'), A = T(4, 'Águia de Marabá');
  const d0 = Date.UTC(2027, 0, 9, 19) / 1000, D = 86400;
  const g = (round, ts, h, a, gh, ga, status = 'FT', venue = 'Baenão') => ({ round, ts, home: h, away: a, gh, ga, status, venue, city: 'Belém' });
  const games = [
    g('1st Phase - 1', d0, R, U, 3, 0), g('1st Phase - 1', d0 + 3600, P, A, 1, 1),
    g('1st Phase - 2', d0 + 7 * D, U, P, 0, 2), g('1st Phase - 2', d0 + 7 * D + 3600, A, R, null, null, 'NS', 'Zinho Oliveira'),
    g('1st Phase - Quarter-finals', d0 + 30 * D, R, P, null, null, 'NS'),
  ];
  const comp = { name: 'Paraense', kind: 'state', uf: 'PA' };
  const rounds = listRounds(games);
  assert.deepEqual(rounds.map(r => r.label), ['1ª rodada da 1ª fase', '2ª rodada da 1ª fase', 'quartas de final da 1ª fase']);
  assert.deepEqual(suggest(rounds, d0 + 7 * D + 100), { results: '1st Phase - 2', agenda: '1st Phase - 2' });
  const r1 = roundDraft({ comp, season: 2027, games, round: '1st Phase - 1', kind: 'results' });
  assert.equal(r1.title, 'Campeonato Paraense 2027: os resultados da 1ª rodada da 1ª fase');
  assert.equal(r1.tag, 'Parazão');
  assert.ok(r1.body.includes('Remo 3 x 0 Tuna Luso') && r1.body.includes('Maior vitória: Remo 3 x 0 Tuna Luso.') && r1.body.includes('1º Remo: 3 pontos'));
  assert.ok(r1.summary.includes('Remo lidera'));
  assert.deepEqual(r1.clubs.sort(), [1, 2, 3, 4]);
  const r2 = roundDraft({ comp, season: 2027, games, round: '1st Phase - 2', kind: 'results' });
  assert.ok(r2.body.includes('## Ainda falta') && r2.body.includes('Águia de Marabá x Remo'));
  const ag = roundDraft({ comp, season: 2027, games, round: '1st Phase - Quarter-finals', kind: 'agenda' });
  assert.equal(ag.title, 'Campeonato Paraense 2027: veja os jogos das quartas de final da 1ª fase');
  assert.ok(ag.body.startsWith('As quartas de final') && ag.body.includes('Remo x Paysandu: ') && ag.body.includes('Baenão (Belém)'));
  assert.throws(() => roundDraft({ comp, season: 2027, games, round: '1st Phase - Quarter-finals', kind: 'results' }), e => e.code === 'invalid');
  console.log('ok: matéria da rodada');
}
{
  // Dados fictícios de teste (não são do ranking real)
  const { createRanking, parseRanking, rankingHtml } = await import('../src/ranking.mjs');
  const kv = new Map();
  const store = { get: async k => kv.has(k) ? JSON.parse(kv.get(k)) : null, setJSON: async (k, v) => kv.set(k, JSON.stringify(v)) };
  const p = parseRanking('10\tPA\t3.000\t+2\t+150\n11;AM;2.900;-1;-20\nlixo', 'feds');
  assert.equal(p.rows.length, 2); assert.equal(p.rows[0].pts, 3000); assert.equal(p.rows[1].dpos, -1); assert.equal(p.errors.length, 1);
  const rk = createRanking({ store });
  const bad = await rk.save({ edition: '27', released: '2026-12-07', feds: '', clubs: '' });
  assert.ok(!bad.ok && bad.errors.length >= 2 && !kv.has('ranking'));
  const dry = await rk.save({ edition: '2099', released: '2099-12-07', feds: '1;SP;9.000;0;0\n10;PA;3.000;2;150', clubs: '50;Time Teste A;PA;1.000;+3;+10\n5;Time Paulista;SP;9.000;0;0\n80;Time Teste B;AM;800;-2;-5', dry: true });
  assert.ok(dry.ok && !kv.has('ranking') && dry.preview.clubs.length === 2 && dry.preview.ignored === 1);
  const ok = await rk.save({ edition: '2099', released: '2099-12-07', sourceUrl: 'https://exemplo.test/ranking.pdf', feds: '1;SP;9.000;0;0\n10;PA;3.000;2;150', clubs: '50;Time Teste A;PA;1.000;+3;+10\n80;Time Teste B;AM;800;-2;-5' });
  assert.ok(ok.ok && kv.has('ranking'));
  const html = rankingHtml(await rk.get(), 'https://x', [{ name: 'Time Teste A', uf: 'PA', slug: 'time-teste-a' }]);
  assert.ok(html.includes('Time Teste A é o clube do Norte mais bem colocado') && html.includes('href="/clube/time-teste-a"'));
  assert.ok(html.includes('Pará') && !html.includes('São Paulo') && html.includes('07/12/2099') && html.includes('▲ 3'));
  assert.ok(rankingHtml(null, 'https://x').includes('entra aqui em breve'));
  // Dados reais extraídos dos PDFs da CBF (edição 2027)
  const SEED = (await import('../src/ranking-seed.mjs')).default;
  assert.equal(SEED.feds.length, 27); assert.equal(SEED.clubs.length, 37);
  assert.equal(SEED.feds.reduce((a, f) => a + f.pos, 0), 378, 'posições 1 a 27, sem falha');
  assert.deepEqual(SEED.clubs.slice(0, 2).map(c => [c.pos, c.name, c.pts]), [[26, 'Remo', 6191], [34, 'Paysandu', 4472]]);
  const real = rankingHtml(SEED, 'https://x');
  assert.ok(real.includes('Remo é o clube do Norte mais bem colocado no ranking da CBF, em 26º lugar'));
  assert.ok(real.includes('>novo<') && !real.includes('Var. pontos'));
  const tie = [...real.matchAll(/<tr><td><b>(\d+)º<\/b><\/td><td>151º/g)].map(m => m[1]);
  assert.equal(tie.length, 2); assert.equal(tie[0], tie[1], 'empate na posição nacional = empate no Norte');
  assert.equal(parseRanking('63;Águia de Marabá;PA;1.829;▲4\n138;Guaporé;RO;400;NOVO', 'clubs').rows.map(r => r.dpos).join(), '4,novo');
  console.log('ok: ranking CBF do Norte');
}
