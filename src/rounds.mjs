// Matéria automática da rodada (resultados ou agenda), montada com os dados do site.
// O editor revisa no painel e publica; nada é publicado sozinho.
import { roundPt } from './clubs.mjs';

// Horário local de cada estado (Pará, Amapá e Tocantins estão 1h à frente de Manaus; Acre, 1h atrás)
const LOCAL = { AC: ['America/Rio_Branco', 'Rio Branco'], AM: ['America/Manaus', 'Manaus'], AP: ['America/Belem', 'Macapá'], PA: ['America/Belem', 'Belém'],
  RO: ['America/Porto_Velho', 'Porto Velho'], RR: ['America/Boa_Vista', 'Boa Vista'], TO: ['America/Araguaina', 'Palmas'] };
let TZ = 'America/Manaus';
const FINISHED = new Set(['FT', 'AET', 'PEN']);
const OFF = new Set(['PST', 'CANC', 'ABD', 'AWD', 'WO']);
// Apelido popular do estadual (etiqueta da matéria)
const POPULAR = { AM: 'Barezão', PA: 'Parazão' };

const ptComp = c => c.kind === 'state' ? `Campeonato ${c.name}` : String(c.name).replace(/^Serie /, 'Série ').replace('Copa Do Brasil', 'Copa do Brasil');
const dayLong = ts => { const s = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: '2-digit', month: '2-digit' }).format(new Date(ts * 1000)); return s[0].toUpperCase() + s.slice(1); };
const hour = ts => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ts * 1000)).replace(':00', 'h').replace(':', 'h');
const dayKey = ts => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ts * 1000));

// "1st Phase - 3" → "3ª rodada da 1ª fase"; "Regular Season - 5" → "5ª rodada"; "Semi-finals" → "semifinal"
const KO = s => String(s).replace(/Quarter-finals/i, 'quartas de final').replace(/Semi-finals/i, 'semifinal').replace(/Round of 16|8th Finals/i, 'oitavas de final')
  .replace(/\bFinals?\b/i, 'final').toLowerCase();
export function roundTitle(round) {
  const m = /^(.*) - (\d+)$/.exec(round);
  if (m) {
    const ph = roundPt(m[1]);
    return /^fase de grupos$/i.test(ph) || !ph ? `${m[2]}ª rodada` : `${m[2]}ª rodada da ${ph}`;
  }
  const k = /^(.*) - (.+)$/.exec(round);
  if (k) {
    if (/championship/i.test(k[1])) return /final/i.test(k[2]) ? 'grande final' : KO(k[2]);
    return `${KO(k[2])} da ${roundPt(k[1])}`;
  }
  return KO(round);
}
// "da 3ª rodada", "das quartas de final"; "A 3ª rodada", "As quartas de final"
const plural = l => /^(quartas|oitavas)/.test(l);
const de = l => (plural(l) ? 'das ' : 'da ') + l;
const art = l => (plural(l) ? 'As ' : 'A ') + l;
const isLeagueRound = r => / - \d+$/.test(r);

// Rodadas da competição, na ordem dos jogos
export function listRounds(games) {
  const by = new Map();
  for (const g of games) {
    const r = by.get(g.round) || by.set(g.round, { round: g.round, label: roundTitle(g.round), total: 0, done: 0, first: g.ts, last: g.ts }).get(g.round);
    r.total++; if (FINISHED.has(g.status)) r.done++;
    r.first = Math.min(r.first, g.ts); r.last = Math.max(r.last, g.ts);
  }
  return [...by.values()].sort((a, b) => a.first - b.first);
}
// Sugestão: última rodada com jogo encerrado (resultados) e próxima com jogo a fazer (agenda)
export function suggest(rounds, nowSec = Date.now() / 1000) {
  const results = [...rounds].reverse().find(r => r.done > 0)?.round || null;
  const agenda = rounds.find(r => r.done < r.total && r.last > nowSec - 6 * 3600)?.round || null;
  return { results, agenda };
}

function table(games) {
  const t = new Map();
  const row = x => t.get(x.id) || t.set(x.id, { name: x.name, p: 0, j: 0, v: 0, sg: 0, gp: 0 }).get(x.id);
  for (const g of games) {
    if (!FINISHED.has(g.status) || g.gh == null) continue;
    const h = row(g.home), a = row(g.away);
    h.j++; a.j++; h.gp += g.gh; a.gp += g.ga; h.sg += g.gh - g.ga; a.sg += g.ga - g.gh;
    if (g.gh > g.ga) { h.p += 3; h.v++; } else if (g.gh < g.ga) { a.p += 3; a.v++; } else { h.p++; a.p++; }
  }
  return [...t.values()].sort((x, y) => y.p - x.p || y.v - x.v || y.sg - x.sg || y.gp - x.gp || x.name.localeCompare(y.name, 'pt-BR'));
}

const score = g => `${g.home.name} ${g.gh} x ${g.ga} ${g.away.name}`;
const where = g => g.venue ? `, ${g.venue}${g.city ? ` (${g.city})` : ''}` : '';

// comp: { name, kind, uf }; games: todos os jogos da temporada (nomes já corrigidos)
export function roundDraft({ comp, season, games, round, kind }) {
  const list = games.filter(g => g.round === round).sort((a, b) => a.ts - b.ts);
  if (!list.length) throw Object.assign(new Error('Rodada sem jogos.'), { code: 'invalid' });
  const [tz, city] = LOCAL[comp.uf] || LOCAL.AM;
  TZ = tz;
  const name = ptComp(comp), label = roundTitle(round), tag = POPULAR[comp.uf] || name.replace(/^Campeonato /, '');
  const clubs = [...new Set(list.flatMap(g => [g.home.id, g.away.id]))];
  const parts = [];

  if (kind === 'agenda') {
    const todo = list.filter(g => !FINISHED.has(g.status) && !OFF.has(g.status));
    if (!todo.length) throw Object.assign(new Error('Esta rodada não tem jogos a disputar.'), { code: 'invalid' });
    const days = new Map();
    for (const g of todo) (days.get(dayKey(g.ts)) || days.set(dayKey(g.ts), []).get(dayKey(g.ts))).push(g);
    parts.push(`${art(label)} do ${name} ${season} ${plural(label) ? 'têm' : 'tem'} ${todo.length} ${todo.length === 1 ? 'jogo' : 'jogos'}. Confira datas, horários (de ${city}) e locais.`);
    for (const gs of days.values()) {
      parts.push(`## ${dayLong(gs[0].ts)}`);
      parts.push(gs.map(g => `${g.home.name} x ${g.away.name}: ${hour(g.ts)}${where(g)}`).join('\n'));
    }
    const off = list.filter(g => OFF.has(g.status));
    if (off.length) parts.push(`## Jogos adiados ou cancelados`, off.map(g => `${g.home.name} x ${g.away.name}`).join('\n'));
    parts.push('Horários sujeitos a alteração pela federação. Acompanhe o placar ao vivo e a tabela no Arena Norte.');
    const first = todo[0];
    return {
      title: `${name} ${season}: veja os jogos ${de(label)}`,
      summary: `Datas, horários e locais dos ${todo.length} jogos ${de(label)} do ${tag}, a partir de ${dayLong(first.ts).toLowerCase()}.`,
      body: parts.join('\n\n'), tag, clubs,
    };
  }

  // resultados
  const done = list.filter(g => FINISHED.has(g.status) && g.gh != null);
  if (!done.length) throw Object.assign(new Error('Esta rodada ainda não tem jogos encerrados.'), { code: 'invalid' });
  const goals = done.reduce((s, g) => s + g.gh + g.ga, 0);
  const pend = list.filter(g => !FINISHED.has(g.status));
  parts.push(`${done.length === list.length ? (plural(label) ? 'Terminaram' : 'Terminou') : (plural(label) ? 'Já têm resultados' : 'Já tem resultados')} ${art(label).toLowerCase()} do ${name} ${season}. Foram ${done.length} ${done.length === 1 ? 'jogo' : 'jogos'} e ${goals} ${goals === 1 ? 'gol' : 'gols'}${done.length > 1 ? `, média de ${(goals / done.length).toFixed(1).replace('.', ',')} por partida` : ''}.`);
  parts.push('## Resultados');
  parts.push(done.map(g => score(g) + (g.status === 'PEN' ? ' (decidido nos pênaltis)' : '')).join('\n'));
  if (done.length > 1) {
    const big = [...done].sort((a, b) => Math.abs(b.gh - b.ga) - Math.abs(a.gh - a.ga) || (b.gh + b.ga) - (a.gh + a.ga))[0];
    const hw = done.filter(g => g.gh > g.ga).length, aw = done.filter(g => g.gh < g.ga).length, dr = done.length - hw - aw;
    const lines = [];
    if (big.gh !== big.ga) lines.push(`Maior vitória: ${score(big)}.`);
    lines.push(`Mandantes venceram ${hw}, visitantes venceram ${aw} e ${dr} ${dr === 1 ? 'jogo terminou empatado' : 'jogos terminaram empatados'}.`);
    parts.push('## Números da rodada', lines.join('\n'));
  }
  if (pend.length) parts.push('## Ainda falta', pend.map(g => `${g.home.name} x ${g.away.name}${OFF.has(g.status) ? ' (adiado)' : `: ${dayLong(g.ts).toLowerCase()}, ${hour(g.ts)}`}`).join('\n'));
  // tabela da fase depois desta rodada (só em rodada de pontos corridos)
  let leader = '';
  if (isLeagueRound(round)) {
    const phase = round.replace(/ - \d+$/, ''), upto = Math.max(...list.map(g => g.ts));
    const tb = table(games.filter(g => g.round.startsWith(phase + ' - ') && g.ts <= upto));
    if (tb.length) {
      leader = tb[0].name;
      const top = tb.slice(0, Math.min(tb.length, 4));
      parts.push('## Como fica a tabela', top.map((r, i) => `${i + 1}º ${r.name}: ${r.p} ${r.p === 1 ? 'ponto' : 'pontos'} (${r.v} ${r.v === 1 ? 'vitória' : 'vitórias'}, saldo ${r.sg > 0 ? '+' : ''}${r.sg})`).join('\n'));
    }
  }
  parts.push('Classificação completa, próximos jogos e placar ao vivo no Arena Norte.');
  const big = [...done].sort((a, b) => Math.abs(b.gh - b.ga) - Math.abs(a.gh - a.ga))[0];
  return {
    title: `${name} ${season}: os resultados ${de(label)}`,
    summary: leader ? `${goals} gols em ${done.length} jogos; ${leader} lidera após ${art(label).toLowerCase()} do ${tag}.` : `${goals} gols em ${done.length} jogos ${plural(label) ? 'nas' : 'na'} ${label} do ${tag}. Destaque para ${score(big)}.`,
    body: parts.join('\n\n'), tag, clubs,
  };
}
