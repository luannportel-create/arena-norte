// Ranking CBF do Norte: clubes e federações dos 7 estados, a partir da publicação oficial da CBF.
// O editor cola as linhas do documento no painel; nada é inventado nem buscado automaticamente.
import { pageHtml, esc } from './news.mjs';
import { CLUB_UFS, UF_NAME, staticCrest } from './clubs.mjs';
import SEED from './ranking-seed.mjs';

const KEY = 'ranking';
const NORTE = new Set(CLUB_UFS);
const UF_ALL = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));

const num = s => { const t = String(s ?? '').trim().replace(/\s/g, ''); if (!t || /^[-–=]$/.test(t)) return 0;
  const n = Number(t.replace(/^\+/, '').replace(/\./g, '').replace(',', '.').replace('–', '-')); return Number.isFinite(n) ? n : NaN; };
// Variação: "+3", "-2", "▲3", "▼2", "–" ou "0" (sem mudança), "NOVO" (estreia no ranking). Ausente = não informada.
const vary = s => { if (s === undefined) return null; const t = String(s).trim();
  if (/^novo$/i.test(t)) return 'novo'; return num(t.replace(/^▲\s*/, '+').replace(/^▼\s*/, '-')); };
const bad = v => Number.isNaN(v);
const cells = line => line.split(/\t|;|\s{2,}/).map(s => s.trim()).filter(Boolean);

// Federações: "posição; UF; pontos; variação de posição; variação de pontos" (variações opcionais)
// Clubes: "posição; clube; UF; pontos; variação de posição; variação de pontos" (variações opcionais)
export function parseRanking(text, kind) {
  const rows = [], errors = [];
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim(); if (!line || /^#/.test(line)) return;
    const c = cells(line), at = `Linha ${i + 1}`;
    if (kind === 'feds') {
      const [pos, uf, pts, dpos, dpts] = [num(c[0]), String(c[1] || '').toUpperCase(), num(c[2]), vary(c[3]), vary(c[4])];
      if (!(pos >= 1 && pos <= 27) || !UF_ALL.has(uf) || !(pts >= 0) || bad(dpos) || bad(dpts) || dpts === 'novo') return errors.push(`${at}: "${line}"`);
      rows.push({ pos, uf, pts, dpos, dpts });
    } else {
      const [pos, name, uf, pts, dpos, dpts] = [num(c[0]), String(c[1] || ''), String(c[2] || '').toUpperCase(), num(c[3]), vary(c[4]), vary(c[5])];
      if (!(pos >= 1 && pos <= 999) || name.length < 2 || name.length > 60 || !UF_ALL.has(uf) || !(pts >= 0) || bad(dpos) || bad(dpts) || dpts === 'novo') return errors.push(`${at}: "${line}"`);
      rows.push({ pos, name, uf, pts, dpos, dpts });
    }
  });
  const seen = new Set();
  for (const r of rows) { const k = kind === 'feds' ? r.uf : r.pos + r.name; if (seen.has(k)) errors.push(`Repetido: ${kind === 'feds' ? r.uf : r.name}`); seen.add(k); }
  return { rows: rows.sort((a, b) => a.pos - b.pos), errors };
}

export function createRanking({ store }) {
  let mem = null;
  return {
    async get() {
      if (mem && Date.now() - mem.at < 60e3) return mem.v;
      const v = (store ? await store.get(KEY, { type: 'json' }).catch(() => null) : null) || SEED;
      mem = { at: Date.now(), v }; return v;
    },
    // dry: só confere (prévia no painel), sem salvar
    async save({ edition, released, sourceUrl, feds, clubs, dry }) {
      const f = parseRanking(feds, 'feds'), c = parseRanking(clubs, 'clubs');
      const errors = [...f.errors, ...c.errors];
      if (!/^\d{4}$/.test(String(edition || ''))) errors.push('Edição: informe o ano (ex.: 2027).');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(released || ''))) errors.push('Data de divulgação inválida.');
      if (sourceUrl && !/^https:\/\/[^\s"<>]+$/.test(sourceUrl)) errors.push('Link da fonte inválido (use https://).');
      if (!f.rows.length && !c.rows.length) errors.push('Cole ao menos uma linha de federações ou de clubes.');
      const v = { edition: String(edition), released, sourceUrl: sourceUrl || '', feds: f.rows, clubs: c.rows.filter(r => NORTE.has(r.uf)),
        ignored: c.rows.filter(r => !NORTE.has(r.uf)).length, updatedAt: Date.now() };
      if (errors.length || dry) return { ok: !errors.length, errors, preview: v };
      if (!store) throw Object.assign(new Error('sem armazenamento'), { code: 'invalid' });
      await store.setJSON(KEY, v); mem = { at: Date.now(), v };
      return { ok: true, errors: [], preview: v };
    },
    raw: async () => (store ? await store.get(KEY, { type: 'json' }).catch(() => null) : null) || SEED,
  };
}

const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const fmt = n => new Intl.NumberFormat('pt-BR').format(n);
const delta = (d, unit = '') => d === null || d === undefined ? '<span class="eq">·</span>' : d === 'novo' ? '<span class="nw">novo</span>' : d > 0 ? `<span class="up">▲ ${fmt(d)}${unit}</span>` : d < 0 ? `<span class="dn">▼ ${fmt(-d)}${unit}</span>` : '<span class="eq">=</span>';
const day = iso => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };

// Liga o nome do ranking à página do clube (nome igual, ou um contém o outro com o mesmo estado)
function linker(siteClubs) {
  return (name, uf) => {
    const n = norm(name);
    const hit = siteClubs.find(c => c.uf === uf && norm(c.name) === n) || siteClubs.find(c => c.uf === uf && (norm(c.name).startsWith(n + ' ') || n.startsWith(norm(c.name) + ' ')));
    // escudo do clube do site; sem ele, o escudo que vem com o site (clube fora da lista da API)
    const logo = hit && /^(https:\/\/|\/(img|escudos)\/)/.test(hit.logo || '') ? hit.logo : staticCrest(uf, name);
    const crest = logo ? `<img class="rkc" src="${esc(logo)}" alt="" width="22" height="22" loading="lazy">` : '<span class="rkc"></span>';
    return hit ? `<a class="rkn" href="/clube/${encodeURIComponent(hit.slug)}">${crest}${esc(name)}</a>` : `<span class="rkn">${crest}${esc(name)}</span>`;
  };
}

// Bandeiras dos estados (arquivos em /bandeiras). Sem o arquivo, aparece a sigla do estado.
const FLAGS = Object.fromEntries(['PA', 'AM', 'AC', 'TO', 'RO', 'RR', 'AP'].map(uf => [uf, `/bandeiras/${uf.toLowerCase()}.png`]));
const flag = uf => FLAGS[uf] ? `<img class="rkf" src="${FLAGS[uf]}" alt="" width="30" height="21" loading="lazy">` : `<span class="rkf uf">${esc(uf)}</span>`;

export function rankingHtml(r, origin, siteClubs = []) {
  const url = `${origin}/ranking`;
  if (!r) {
    const body = `<main class="w art page rk"><h1 class="hd">Ranking CBF do Norte</h1>
<p class="lead">As posições dos clubes e das federações dos sete estados do Norte no ranking oficial da CBF.</p>
<p class="hint">O ranking desta temporada entra aqui em breve.</p><p><a class="back" href="/">← Placar e tabelas</a></p></main>`;
    return pageHtml({ title: 'Ranking CBF do Norte | Arena Norte', desc: 'Clubes e federações do Norte no ranking oficial da CBF.', url, image: `${origin}/og.jpg`, body });
  }
  const link = linker(siteClubs);
  // Posição no Norte com empate: quem divide a posição nacional divide a do Norte
  const nrank = (list, row) => 1 + list.filter(x => x.pos < row.pos).length;
  const hasDpts = list => list.some(x => x.dpts !== null && x.dpts !== undefined);
  const feds = r.feds.filter(f => NORTE.has(f.uf));
  const top = r.clubs[0];
  const fedT = feds.length ? `<h2 class="hd">Federações</h2>
<div class="scroll"><table class="rkt">${hasDpts(feds) ? '' : '<colgroup><col class="c1"><col class="c2"><col><col class="c4"><col class="c5"><col class="c6"></colgroup>'}<thead><tr><th>Norte</th><th>Brasil</th><th class="l" colspan="2">Estado</th><th>Pontos</th><th>Var. posição</th>${hasDpts(feds) ? '<th class="hm">Var. pontos</th>' : ''}</tr></thead><tbody>
${feds.map(f => `<tr><td><b>${nrank(feds, f)}º</b></td><td>${f.pos}º</td><td class="l" colspan="2"><span class="rkn">${flag(f.uf)}${esc(UF_NAME[f.uf])}</span></td><td><b>${fmt(f.pts)}</b></td><td>${delta(f.dpos)}</td>${hasDpts(feds) ? `<td class="hm">${delta(f.dpts)}</td>` : ''}</tr>`).join('')}
</tbody></table></div>` : '';
  const clubT = r.clubs.length ? `<h2 class="hd">Clubes</h2>
<div class="scroll"><table class="rkt"><colgroup><col class="c1"><col class="c2"><col><col class="c4"><col class="c5"><col class="c6"></colgroup><thead><tr><th>Norte</th><th>Brasil</th><th class="l">Clube</th><th>UF</th><th>Pontos</th><th>Var. posição</th></tr></thead><tbody>
${r.clubs.map(c => `<tr><td><b>${nrank(r.clubs, c)}º</b></td><td>${c.pos}º</td><td class="l">${link(c.name, c.uf)}</td><td>${c.uf}</td><td><b>${fmt(c.pts)}</b></td><td>${delta(c.dpos)}</td></tr>`).join('')}
</tbody></table></div>` : '';
  const src = `<p class="fonte">Fonte: CBF, Ranking Nacional de Clubes e Ranking Nacional de Federações ${esc(r.edition)}, divulgados em ${esc(day(r.released))}${r.sourceUrl ? ` (<a href="${esc(r.sourceUrl)}" rel="nofollow noopener" target="_blank">documento oficial</a>)` : ''}. "Norte" é a posição entre os clubes e federações dos sete estados da região; "Brasil", a posição nacional. As setas mostram a variação em relação à edição anterior.</p>`;
  const body = `<main class="w art page rk">
<span class="tag">Ranking CBF ${esc(r.edition)}</span>
<h1 class="hd">Ranking CBF do Norte</h1>
<p class="lead">${top ? `${esc(top.name)} é o clube do Norte mais bem colocado no ranking da CBF, em ${top.pos}º lugar no Brasil.` : 'As federações do Norte no ranking oficial da CBF.'} Veja a posição de ${r.clubs.length ? `${r.clubs.length} clubes e ` : ''}das federações dos sete estados.</p>
${fedT}
${clubT}
${src}
<p><a class="back" href="/">← Placar e tabelas</a></p>
</main>`;
  return pageHtml({ title: `Ranking CBF ${r.edition}: clubes e federações do Norte | Arena Norte`,
    desc: `Posição dos clubes e das federações do Amazonas, Pará, Acre, Amapá, Rondônia, Roraima e Tocantins no ranking oficial da CBF ${r.edition}.`,
    url, image: `${origin}/og.jpg`, body });
}
