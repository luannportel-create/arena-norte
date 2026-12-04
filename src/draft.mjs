// Rascunho com IA: extrai os fatos de um texto (ou página) e escreve uma matéria ORIGINAL.
// Nunca publica sozinho: o resultado volta para o formulário do editor revisar.
import Anthropic from '@anthropic-ai/sdk';

export const MODEL = 'claude-opus-5-5';

const SYSTEM = `Você é redator do Arena Norte, portal de futebol da Região Norte do Brasil (AM, PA, RR, AC, AP, RO, TO).
Sua tarefa: a partir de um material de referência de outro veículo, escrever uma matéria ORIGINAL em português do Brasil.

Regras de direitos autorais (obrigatórias):
- Use do material apenas FATOS: placares, datas, nomes, contratações, lesões, números, decisões. Fatos não têm dono; o texto, sim.
- Não copie frases nem parafraseie de perto. Não siga a ordem de parágrafos nem a estrutura do original. Escolha seu próprio ângulo e sua própria abertura.
- Citações diretas (falas entre aspas) só se forem curtas (até 2 frases), essenciais, e sempre atribuídas a quem falou e ao veículo de origem.
- Não invente nada. Se um dado não estiver no material nem nos dados do Arena Norte, não escreva. Na dúvida, deixe de fora e registre em "conferir".

Valor próprio (o que diferencia o Arena Norte):
- Quando houver "Dados do Arena Norte" (tabela, jogos), use-os para dar contexto: posição na tabela, pontos, próximo adversário, distância para a zona de classificação. Cite esses números exatamente como recebidos.
- Foque no impacto para o torcedor da Região Norte.

Estilo: jornalístico, direto, frases curtas, sem clichês ("vem com tudo", "promete"), sem adjetivos de torcida. Título informativo com até 90 caracteres. Resumo de 1 a 2 frases (até 220 caracteres). Texto de 3 a 6 parágrafos, separados por uma linha em branco, sem subtítulos nem marcação.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['titulo', 'resumo', 'etiqueta', 'texto', 'fatos', 'conferir'],
  properties: {
    titulo: { type: 'string', description: 'Título original, até 90 caracteres' },
    resumo: { type: 'string', description: '1 a 2 frases, até 220 caracteres' },
    etiqueta: { type: 'string', description: 'Clube ou competição principal, ex.: Remo, Barezão, Série C' },
    texto: { type: 'string', description: 'Corpo da matéria; parágrafos separados por linha em branco' },
    fatos: { type: 'array', items: { type: 'string' }, description: 'Lista dos fatos usados, cada um em uma linha curta, para o editor conferir' },
    conferir: { type: 'array', items: { type: 'string' }, description: 'Pontos duvidosos ou que o editor deve verificar antes de publicar (pode ser vazio)' },
  },
};

const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

// Texto legível de uma página HTML (sem scripts, menus e marcação)
export function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|h\d|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function fetchPage(url, fetchImpl = fetch) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15e3);
  try {
    const r = await fetchImpl(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (compatible; ArenaNorteBot/1.0)', accept: 'text/html' } });
    if (!r.ok) throw Object.assign(new Error('fetch'), { code: 'fetch_failed', detail: `HTTP ${r.status}` });
    return htmlToText(await r.text()).slice(0, 30000);
  } catch (e) {
    if (e.code) throw e;
    throw Object.assign(new Error('fetch'), { code: 'fetch_failed', detail: e.name === 'AbortError' ? 'tempo esgotado' : 'sem acesso' });
  } finally { clearTimeout(t); }
}

// Tabela resumida em texto, para a IA dar contexto com números reais
export function standingsContext(sd) {
  if (!sd?.groups?.length) return '';
  const lines = [`${sd.comp?.name || ''} ${sd.season || ''}${sd.computed ? ' (calculada pelos resultados)' : ''}`];
  for (const g of sd.groups.slice(0, 4)) {
    lines.push(g.name ? `${g.name}:` : 'Classificação:');
    for (const r of g.rows) lines.push(`${r.rank}. ${r.team.name}: ${r.points} pts, ${r.played ?? '?'} jogos, ${r.win ?? '?'}V ${r.draw ?? '?'}E ${r.lose ?? '?'}D, saldo ${r.diff ?? '?'}`);
  }
  const ko = (sd.knockout || []).slice(-8);
  if (ko.length) {
    lines.push('Mata-mata:');
    for (const k of ko) lines.push(`${k.round}: ${k.home.name} ${k.gh ?? ''} x ${k.ga ?? ''} ${k.away.name} (${k.status || ''})`);
  }
  return lines.join('\n');
}

export function createDrafter({ apiKey = process.env.ANTHROPIC_API_KEY, client } = {}) {
  const c = client || (apiKey ? new Anthropic({ apiKey }) : null);

  async function draft({ text, sourceName, sourceUrl, context, angle }) {
    if (!c) throw Object.assign(new Error('no key'), { code: 'no_ai_key' });
    const material = clean(text, 30000);
    if (material.length < 80) throw Object.assign(new Error('Material curto demais.'), { code: 'invalid', detail: 'Cole o texto da notícia ou um link que abra sem login.' });
    const parts = [
      `Material de referência (fonte: ${clean(sourceName, 80) || 'não informada'}${sourceUrl ? `, ${clean(sourceUrl, 500)}` : ''}):\n<material>\n${material}\n</material>`,
    ];
    if (context) parts.push(`Dados do Arena Norte (confiáveis, use para contexto):\n<dados>\n${clean(context, 8000)}\n</dados>`);
    if (angle) parts.push(`Ângulo pedido pelo editor: ${clean(angle, 300)}`);
    parts.push('Escreva a matéria seguindo as regras.');

    const res = await c.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: parts.join('\n\n') }],
    });
    if (res.stop_reason === 'refusal') throw Object.assign(new Error('refusal'), { code: 'ai_refused' });
    if (res.stop_reason === 'max_tokens') throw Object.assign(new Error('max_tokens'), { code: 'ai_truncated' });
    const out = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    let j;
    try { j = JSON.parse(out); } catch { throw Object.assign(new Error('json'), { code: 'ai_bad_output' }); }
    return {
      title: clean(j.titulo, 160), summary: clean(j.resumo, 300), tag: clean(j.etiqueta, 40), body: clean(j.texto, 20000),
      facts: (j.fatos || []).map(f => clean(f, 300)).slice(0, 30), check: (j.conferir || []).map(f => clean(f, 300)).slice(0, 20),
      sourceName: clean(sourceName, 80), sourceUrl: clean(sourceUrl, 500),
      usage: { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0 },
    };
  }
  return { draft, ready: !!c };
}

// Tarefa completa (roda na função em segundo plano): busca a página, junta a tabela, chama a IA, guarda o resultado.
export const jobKey = id => 'draft/' + id;
export const validId = id => /^[a-z0-9]{8,40}$/.test(String(id || ''));

export async function runJob({ store, core, drafter, input, fetchImpl, now = () => Date.now() }) {
  const id = input?.id;
  if (!validId(id)) return;
  const save = v => store.setJSON(jobKey(id), { ...v, at: now() });
  await save({ status: 'running' });
  try {
    let text = String(input.text || '').trim();
    if (text.length < 80 && input.sourceUrl) text = await fetchPage(String(input.sourceUrl), fetchImpl);
    let context = '';
    if (input.league && core) {
      try { context = standingsContext(await core.standings(input.league)); } catch { /* sem tabela: segue sem contexto */ }
    }
    const result = await drafter.draft({ text, sourceName: input.sourceName, sourceUrl: input.sourceUrl, context, angle: input.angle });
    await save({ status: 'done', result, usedTable: !!context });
  } catch (e) {
    if (!e.code) console.error(e);
    const code = e.code || (e.status === 401 ? 'ai_auth' : e.status === 429 ? 'ai_rate_limit' : e.status ? 'ai_api' : 'internal');
    await save({ status: 'error', error: code, detail: e.detail || null });
  }
}
