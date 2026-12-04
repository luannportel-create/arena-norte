// Função em SEGUNDO PLANO (até 15 min): a escrita da IA passa do limite de 10 s das funções comuns.
// O painel chama /.netlify/functions/draft-background, recebe 202 na hora e consulta /api/admin/draft?id=… até ficar pronto.
// Variável no Netlify: ANTHROPIC_API_KEY (secreta).
import { timingSafeEqual, createHash } from 'node:crypto';
import { createCore } from '../../src/core.mjs';
import { createDrafter, runJob } from '../../src/draft.mjs';

const digest = s => createHash('sha256').update(String(s)).digest();

export default async (req) => {
  const pass = process.env.ADMIN_PASSWORD;
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (req.method !== 'POST' || !pass || pass.length < 8 || !timingSafeEqual(digest(got), digest(pass))) return;
  const { getStore } = await import('@netlify/blobs');
  const store = getStore('arena-cache');
  const core = createCore({ key: process.env.API_FOOTBALL_KEY, store });
  await runJob({ store, core, drafter: createDrafter(), input: await req.json().catch(() => ({})) });
};
