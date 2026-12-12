// Páginas de clube: lista vem dos estaduais (times com jogo na temporada), sem chamada extra à API.
// O editor ajusta no painel: esconder clube e apelidos usados para achar o clube nas manchetes do Giro.
import { norm } from './core.mjs';
import { slugify, pageHtml, esc, thumbHtml } from './news.mjs';
import { decodePng, mainColor } from './png.mjs';

// Os sete estados do Norte, em ordem alfabética (Acre, Amapá, Amazonas, Pará, Rondônia, Roraima, Tocantins)
export const CLUB_UFS = ['AC', 'AP', 'AM', 'PA', 'RO', 'RR', 'TO'];
export const UF_NAME = { AM: 'Amazonas', PA: 'Pará', RR: 'Roraima', AC: 'Acre', AP: 'Amapá', RO: 'Rondônia', TO: 'Tocantins' };

// Apelidos padrão (o editor pode trocar no painel).
// strong: basta aparecer na manchete. weak: só vale em manchete do mesmo estado (nome que também é palavra comum).
// O padrão é comparado com o nome do clube na fonte, sem acento.
const DEFAULTS = [
  [/^(clube do )?remo\b/, ['Clube do Remo', 'Leão Azul'], ['Remo', 'azulino', 'azulinos', 'Baenão']],
  [/paysandu/, ['Paysandu', 'Papão'], ['bicolor', 'bicolores', 'Curuzu']],
  [/tuna/, ['Tuna Luso'], ['Tuna']],
  [/aguia/, ['Águia de Marabá'], ['Águia']],
  [/bragantino/, ['Bragantino-PA'], []],
  [/^amazonas/, ['Amazonas FC', 'Onça-Pintada'], []],
  [/^manaus/, ['Manaus FC'], []],
  [/^nacional/, ['Nacional-AM'], ['Nacional', 'Naça']],
  [/sao raimundo/, ['São Raimundo-AM'], ['São Raimundo']],
  [/^fast/, ['Fast Clube'], ['Fast']],
  [/princesa/, ['Princesa do Solimões'], ['Princesa']],
  [/iranduba/, ['Iranduba'], []],
  [/parintins/, ['Parintins FC'], []],
];
export function defaultAliases(apiName) {
  const n = norm(apiName);
  const d = DEFAULTS.find(([re]) => re.test(n));
  return d ? { strong: d[1], weak: d[2] } : { strong: [], weak: [String(apiName || '').trim()].filter(Boolean) };
}

const words = s => ' ' + norm(s).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// A manchete fala do clube?
export function mentions(club, item) {
  const t = words(item.title);
  const has = a => { const w = words(a); return w.trim() && t.includes(w); };
  return club.strong.some(has) || (item.uf === club.uf && club.weak.some(has));
}
const cleanList = v => (Array.isArray(v) ? v : String(v ?? '').split(','))
  .map(x => String(x).trim().slice(0, 40)).filter(x => x.length >= 3).slice(0, 12);

// ---------- cor do clube ----------
export const validColor = c => /^#[0-9a-f]{6}$/i.test(String(c || ''));
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const lum = a => { const [r, g, b] = a.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Ajusta a cor do clube para o texto ficar legível: escurece no fundo claro, clareia no fundo escuro
export function readable(color, bg) {
  let c = rgb(color); const b = rgb(bg); const toward = lum(b) > 0.5 ? 0 : 255;
  for (let i = 0; i < 40 && contrast(c, b) < 4.5; i++) c = c.map(v => v + (toward - v) * 0.08);
  return hex(c);
}

// Escudos em alta qualidade que vêm com o site (o editor pode trocar no painel)
// Chave: estado + começo do nome, só letras e números (vale para "Princesa Solimões" e "Princesa do Solimões")
const STATIC_CREST = {
  PA: { remo: '/escudos/remo.png' },
  RR: { bare: '/escudos/bare.png' },
  AM: { princesa: '/escudos/princesa.png' },
  RO: { guapore: '/escudos/guapore.png', realariquemes: '/escudos/real-ariquemes.png' },
  TO: { interporto: '/escudos/interporto.png' },
};
const flat = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const staticCrest = (uf, ...names) => {
  const m = STATIC_CREST[uf] || {};
  for (const n of names.map(flat).filter(Boolean)) for (const k in m) if (n.startsWith(k)) return m[k];
  return '';
};
export const okLogo = l => /^(https:\/\/|\/(img|escudos)\/)/.test(String(l || ''));

// Cor de fundo (texto branco por cima) e escudo do clube para capas e cartões
export function clubTheme(c) {
  if (!c) return null;
  return { id: c.id, name: c.name, logo: c.logo || '', bg: validColor(c.color) ? readable(c.color, '#ffffff') : '#064e43' };
}

const FINISHED = new Set(['FT', 'AET', 'PEN']);
const OFF = new Set(['PST', 'CANC', 'ABD', 'AWD', 'WO']);

export function createClubs({ store, core, news, feeds, now = () => Date.now(), ufs = CLUB_UFS, fetchImpl = globalThis.fetch }) {
  let mem = null, memAt = 0, memTtl = 0;

  async function registry() {
    if (!store) return mem?.reg || {};
    try { return (await store.get('clubs', { type: 'json' })) || {}; } catch { return {}; }
  }

  async function list({ fresh = false } = {}) {
    if (!fresh && mem && now() - memAt < memTtl) return mem.clubs;
    const reg = await registry();
    const { comps } = await core.context();
    const out = [];
    let complete = true;
    for (const c of comps.filter(x => x.kind === 'state' && ufs.includes(x.uf))) {
      // lista de times guardada por 12 h: a lista de clubes não gasta consulta da API a cada visita
      const k = `clubteams:${c.id}`;
      let hit = null;
      if (store) try { hit = await store.get(k, { type: 'json' }); } catch {}
      let teams = hit && hit.exp > now() ? hit.teams : null;
      if (!teams) {
        try {
          teams = (await core.leagueTeams(c.id)).teams.map(({ id, apiName, name, logo }) => ({ id, apiName, name, logo }));
          if (store) try { await store.setJSON(k, { exp: now() + 12 * 3600e3, teams }); } catch {}
        } catch (e) { complete = false; teams = hit?.teams || []; }
      }
      for (const t of teams) if (!out.some(x => x.t.id === t.id)) out.push({ t, c });
    }
    // endereço fixo por clube: definido na primeira vez e guardado (link não muda se o nome for corrigido)
    const used = new Set(Object.values(reg).map(r => r.slug));
    let changed = false;
    // Clubes cadastrados à mão pelo editor (fora da lista da API, ex.: Baré)
    const stateComp = uf => comps.find(x => x.kind === 'state' && x.uf === uf) || null;
    for (const [id, r] of Object.entries(reg)) {
      if (!r.manual || !ufs.includes(r.manual.uf)) continue;
      const c = stateComp(r.manual.uf) || { id: null, uf: r.manual.uf, name: '', logo: '' };
      out.push({ t: { id: Number(id), apiName: r.manual.name, name: r.manual.name, logo: '' }, c, manual: true });
    }
    const clubs = out.map(({ t, c, manual }) => {
      const r = reg[t.id] || {};
      if (!r.slug) {
        let base = slugify(t.name || t.apiName), slug = base;
        if (used.has(slug)) slug = `${base}-${c.uf.toLowerCase()}`;
        for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
        used.add(slug); r.slug = slug; reg[t.id] = r; changed = true;
      }
      const d = defaultAliases(t.apiName);
      return {
        id: t.id, slug: r.slug, name: t.name || t.apiName, apiName: t.apiName, uf: c.uf, apiLogo: t.logo, crest: r.crest || '',
        logo: r.crest ? `/img/${r.crest}.png` : staticCrest(c.uf, t.apiName, t.name) || t.logo,
        league: c.id, leagueName: c.name, leagueLogo: c.logo || '', hidden: !!r.hidden, color: r.color || '',
        strong: r.strong || d.strong, weak: r.weak || d.weak, custom: !!(r.strong || r.weak), manual: !!manual,
      };
    }).sort((a, b) => CLUB_UFS.indexOf(a.uf) - CLUB_UFS.indexOf(b.uf) || a.name.localeCompare(b.name, 'pt-BR'));
    if (changed && store) try { await store.setJSON('clubs', reg); } catch {}
    mem = { clubs, reg }; memAt = now(); memTtl = complete ? 60e3 : 30e3;
    return clubs;
  }
  const visible = async () => (await list()).filter(c => !c.hidden);
  async function bySlug(slug) { return (await visible()).find(c => c.slug === slug) || null; }
  async function byIds(ids = []) {
    if (!ids.length) return [];
    try { const all = await visible(); return ids.map(id => all.find(c => c.id === id)).filter(Boolean); } catch { return []; }
  }

  async function save(input) {
    const id = Number(input?.id);
    if (!Number.isInteger(id)) throw Object.assign(new Error('bad'), { code: 'invalid' });
    const reg = await registry();
    const r = reg[id] || {};
    if (!r.slug) throw Object.assign(new Error('bad'), { code: 'invalid' });
    r.hidden = !!input.hidden;
    // clube cadastrado à mão: o nome pode ser corrigido (o endereço continua o mesmo)
    if (r.manual && input.name !== undefined) {
      const name = String(input.name).replace(/\s+/g, ' ').trim().slice(0, 40);
      if (name.length >= 2) r.manual = { ...r.manual, name };
    }
    if (input.color !== undefined) { if (validColor(input.color)) r.color = input.color.toLowerCase(); else delete r.color; }
    if (input.crest !== undefined) { if (/^[a-f0-9]{24}$/.test(String(input.crest))) r.crest = input.crest; else delete r.crest; }
    if (input.reset) { delete r.strong; delete r.weak; }
    else { r.strong = cleanList(input.strong); r.weak = cleanList(input.weak); }
    reg[id] = r;
    if (store) await store.setJSON('clubs', reg);
    mem = null;
    return (await list({ fresh: true })).find(c => c.id === id);
  }

  // Cadastra um clube que não veio da API. Id alto para nunca bater com id da API.
  async function create(input) {
    const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40), uf = String(input?.uf ?? '').toUpperCase();
    if (name.length < 2 || !CLUB_UFS.includes(uf)) throw Object.assign(new Error('Informe o nome do clube e o estado.'), { code: 'invalid' });
    const all = await list({ fresh: true });
    const dup = all.find(c => c.uf === uf && norm(c.name) === norm(name));
    if (dup) throw Object.assign(new Error(`${dup.name} já está na lista${dup.hidden ? ' (escondido: marque "Mostrar")' : ''}.`), { code: 'invalid' });
    const reg = await registry();
    const id = Math.max(900000000, ...Object.keys(reg).map(Number).filter(n => n >= 900000000)) + 1;
    const used = new Set(Object.values(reg).map(r => r.slug));
    let base = slugify(name), slug = base;
    if (used.has(slug)) slug = `${base}-${uf.toLowerCase()}`;
    for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
    reg[id] = { slug, manual: { name, uf } };
    if (store) await store.setJSON('clubs', reg);
    mem = null;
    return (await list({ fresh: true })).find(c => c.id === id);
  }

  // Sem cor definida: tenta uma vez a cor principal do escudo e guarda (o editor pode trocar no painel)
  async function autoColor(club) {
    const reg = await registry();
    const r = reg[club.id];
    const src = /^https:\/\//.test(club.logo) ? club.logo : club.apiLogo;
    if (!r || r.color || r.colorTried || !src) return club;
    r.colorTried = true;
    try {
      const res = await fetchImpl(src, { signal: AbortSignal.timeout(3000) });
      if (res.ok) { const c = mainColor(decodePng(await res.arrayBuffer())); if (validColor(c)) r.color = c; }
    } catch {}
    if (store) try { await store.setJSON('clubs', reg); } catch {}
    if (mem?.reg) mem = null;
    return { ...club, color: r.color || '' };
  }

  // Dados da página do clube. Cada parte falha sozinha, sem derrubar a página.
  async function page(slug) {
    let club = await bySlug(slug);
    if (!club) return null;
    if (!club.color) club = await autoColor(club);
    const t = now() / 1000;
    const [games, table, own, giro] = await Promise.all([
      !club.league ? null : core.leagueGames(club.league).then(r => {
        const mine = r.games.filter(g => g.home.id === club.id || g.away.id === club.id);
        return {
          season: r.season, fallback: r.fallback, comp: r.comp.name,
          last: mine.filter(g => FINISHED.has(g.status)).sort((a, b) => b.ts - a.ts).slice(0, 5),
          next: mine.filter(g => !FINISHED.has(g.status) && !OFF.has(g.status) && g.ts > t - 3 * 3600).sort((a, b) => a.ts - b.ts).slice(0, 5),
        };
      }).catch(() => null),
      !club.league ? null : core.standings(club.league).then(r => {
        for (const g of r.groups) {
          const row = g.rows.find(x => x.team.id === club.id);
          if (row) return { group: g.name, row, size: g.rows.length, season: r.season };
        }
        return null;
      }).catch(() => null),
      news.byClub(club.id, 12).catch(() => []),
      feeds.list({ limit: 300 }).then(r => r.items.filter(i => mentions(club, i)).slice(0, 15)).catch(() => []),
    ]);
    return { club, games, table, news: own, giro };
  }

  return { list, visible, bySlug, byIds, save, create, page };
}

// ---------- HTML ----------
const day = ts => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', weekday: 'short', day: '2-digit', month: '2-digit' }).format(new Date(ts * 1000)).replace('.', '');
const hour = ts => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', hour: '2-digit', minute: '2-digit' }).format(new Date(ts * 1000));
const ago = ms => {
  const m = Math.round((Date.now() - ms) / 60e3);
  if (m < 60) return `há ${Math.max(1, m)} min`;
  if (m < 1440) return `há ${Math.round(m / 60)} h`;
  return `há ${Math.round(m / 1440)} d`;
};
const crest = (src, size = 20) => src ? `<img src="${esc(src)}" alt="" width="${size}" height="${size}" loading="lazy">` : '';
const pt = s => String(s || '').replace(/\bSerie\b/, 'Série');
// "1st Phase - 3" → "1ª fase, rodada 3"
export const roundPt = r => String(r || '').replace(/^(\d)(st|nd|rd|th) Phase/i, '$1ª fase').replace(/Regular Season/i, 'Fase de grupos')
  .replace(/ - (\d+)$/, ', rodada $1').replace(/Quarter-finals/i, 'quartas de final').replace(/Semi-finals/i, 'semifinal').replace(/\bFinals?\b/i, 'final')
  .replace(/^Championship/i, 'Decisão');

function gameRow(g, club) {
  const done = FINISHED.has(g.status);
  let res = '';
  if (done && g.gh != null) {
    const mine = g.home.id === club.id ? g.gh - g.ga : g.ga - g.gh;
    res = mine > 0 ? '<b class="res v" title="Vitória">V</b>' : mine < 0 ? '<b class="res d" title="Derrota">D</b>' : '<b class="res e" title="Empate">E</b>';
  }
  const score = done ? `${esc(g.gh)} x ${esc(g.ga)}` : 'x';
  return `<li>${res || '<span class="res"></span>'}<div><span class="when">${esc(day(g.ts))}${done ? '' : ` · ${esc(hour(g.ts))}`} · ${esc(roundPt(g.round))}</span>
<div class="ln"><span class="tm h">${esc(g.home.name)}${crest(g.home.logo)}</span><span class="sc">${score}</span><span class="tm a">${crest(g.away.logo)}${esc(g.away.name)}</span></div></div></li>`;
}

export function clubHtml(d, origin) {
  const { club, games, table, news, giro } = d;
  const url = `${origin}/clube/${encodeURIComponent(club.slug)}`;
  const title = `${club.name}: notícias, jogos e tabela | Arena Norte`;
  const desc = `Tudo sobre o ${club.name}: próximos jogos, resultados, posição no ${pt(club.leagueName)} e as últimas notícias.`;
  const sec = [];
  if (games && (games.next.length || games.last.length)) {
    const note = games.fallback ? `<p class="hint">Dados da temporada ${esc(games.season)}. A temporada atual aparece aqui assim que os jogos forem divulgados.</p>` : '';
    sec.push(`<section class="cb"><h2 class="hd">${club.leagueLogo ? `<img class="lg" src="${esc(club.leagueLogo)}" alt="" width="20" height="20">` : ''}Jogos no ${esc(pt(games.comp))}</h2>${note}
${games.next.length ? `<h3>Próximos jogos</h3><ul class="cg">${games.next.map(g => gameRow(g, club)).join('')}</ul>` : ''}
${games.last.length ? `<h3>Últimos resultados</h3><ul class="cg">${games.last.map(g => gameRow(g, club)).join('')}</ul>` : ''}</section>`);
  }
  if (table) {
    const r = table.row;
    sec.push(`<section class="cb"><h2 class="hd">Classificação</h2><p class="hint">${esc(roundPt(table.group.replace(': classificação geral', '')))} · temporada ${esc(table.season)}</p>
<div class="cpos"><span class="big">${esc(r.rank)}º</span><span>de ${esc(table.size)}</span></div>
<table class="cmini"><thead><tr><th>P</th><th>J</th><th>V</th><th>E</th><th>D</th><th>SG</th></tr></thead>
<tbody><tr><td><b>${esc(r.points)}</b></td><td>${esc(r.played)}</td><td>${esc(r.win)}</td><td>${esc(r.draw)}</td><td>${esc(r.lose)}</td><td>${esc(r.diff > 0 ? '+' + r.diff : r.diff)}</td></tr></tbody></table>
<p><a class="more" href="/#tabela">Ver tabela completa →</a></p></section>`);
  }
  const own = news.length ? `<section class="cb"><h2 class="hd">Notícias do Arena Norte</h2><ul class="alist">${news.map(n => `<li><a href="/noticia/${encodeURIComponent(n.slug)}">
${thumbHtml(n, clubTheme(club))}
<span>${n.tag ? `<span class="tag">${esc(n.tag)}</span>` : ''}<b>${esc(n.title)}</b>${n.summary ? `<span class="sum">${esc(n.summary)}</span>` : ''}</span></a></li>`).join('')}</ul></section>` : '';
  const gi = giro.length ? `<section class="cb"><h2 class="hd">Giro: o ${esc(club.name)} na imprensa</h2><p class="hint">Manchetes de outros sites. O link abre a matéria no site original.</p>
<ol class="glist one">${giro.map(i => `<li><a href="${esc(i.link)}" target="_blank" rel="noopener nofollow"><span class="gt2">${esc(i.title)}</span><span class="meta">${esc(i.source)} · ${esc(ago(i.ts))}</span></a></li>`).join('')}</ol></section>` : '';
  const empty = !own && !gi ? `<section class="cb"><p class="hint">Ainda não há notícias recentes sobre o ${esc(club.name)}. Volte em breve.</p></section>` : '';
  const theme = validColor(club.color) ? ` themed" style="--club-raw:${club.color};--club:${readable(club.color, '#ffffff')};--club-d:${readable(club.color, '#0b1210')}` : '';
  const body = `<main class="w club${theme}">
<p class="crumb"><a href="/clubes">Clubes</a> › ${esc(UF_NAME[club.uf] || club.uf)}</p>
<div class="chead">${crest(club.logo, 72)}<div><h1 class="hd">${esc(club.name)}</h1><p class="meta">${esc(UF_NAME[club.uf] || club.uf)} · ${club.leagueLogo ? `<img class="lg" src="${esc(club.leagueLogo)}" alt="" width="20" height="20">` : ''}${esc(pt(club.leagueName))}</p></div></div>
<div class="cgrid"><div class="cmain">${own}${gi}${empty}</div><aside class="cside">${sec.join('')}</aside></div>
<p><a class="back" href="/">← Placar e tabelas</a></p>
</main>`;
  return pageHtml({ title, desc, url, image: club.logo ? (club.logo.startsWith('/') ? origin + club.logo : club.logo) : `${origin}/og.jpg`, body,
    ld: { '@context': 'https://schema.org', '@type': 'SportsTeam', name: club.name, sport: 'Futebol', url, logo: club.logo || undefined } });
}

export function clubsIndexHtml(clubs, origin) {
  // Todos os sete estados aparecem, mesmo sem clube carregado ainda
  const body = `<main class="w club">
<h1 class="hd">Clubes</h1>
<p class="lead">Escolha o clube para ver notícias, próximos jogos e a posição na tabela.</p>
<nav class="ufnav" aria-label="Estados">${CLUB_UFS.map(uf => `<a href="#uf-${uf.toLowerCase()}">${esc(UF_NAME[uf])}</a>`).join('')}</nav>
${CLUB_UFS.map(uf => {
    const list = clubs.filter(c => c.uf === uf);
    return `<section class="cb" id="uf-${uf.toLowerCase()}"><h2 class="hd">${esc(UF_NAME[uf])}</h2>
${list.length ? `<ul class="crests">${list.map(c => `<li><a href="/clube/${encodeURIComponent(c.slug)}">${crest(c.logo, 48)}<span>${esc(c.name)}</span></a></li>`).join('')}</ul>`
      : `<p class="hint">Os clubes ${uf === 'RR' || uf === 'RO' ? 'de' : 'do'} ${esc(UF_NAME[uf])} entram aqui assim que os jogos do estadual forem divulgados.</p>`}</section>`;
  }).join('')}
<p><a class="back" href="/">← Placar e tabelas</a></p>
</main>`;
  return pageHtml({ title: 'Clubes do Norte | Arena Norte', desc: 'Notícias, jogos e tabela dos clubes dos sete estados do Norte: Amazonas, Pará, Roraima, Acre, Amapá, Rondônia e Tocantins.', url: `${origin}/clubes`, image: `${origin}/og.jpg`, body });
}
