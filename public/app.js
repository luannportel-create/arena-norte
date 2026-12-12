{
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = 'America/Manaus';
const LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT', 'SUSP']);
const DONE = new Set(['FT', 'AET', 'PEN']);
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const hhmm = iso => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
// horário de um dado antigo: "14:30" se for de hoje, "07/12 às 14:30" se não
const stamp = ms => { const iso = new Date(ms).toISOString(); const day = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));
  return day === todayStr() ? hhmm(iso) : new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(new Date(ms)) + ' às ' + hhmm(iso); };
const noGames = s => {
  const n = dayName(s);
  return ['Hoje', 'Ontem', 'Amanhã'].includes(n) ? `${n}: nenhum jogo de clubes do Norte.` : `Nenhum jogo de clubes do Norte em ${n}.`;
};
const dayName = s => {
  const t = todayStr();
  if (s === t) return 'Hoje';
  if (s === addDays(t, -1)) return 'Ontem';
  if (s === addDays(t, 1)) return 'Amanhã';
  const [y, m, d] = s.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short' }).format(new Date(Date.UTC(y, m - 1, d)));
};
const MSG = {
  missing_key: 'Chave da API não configurada no Netlify (variável API_FOOTBALL_KEY).',
  api: 'Os dados estão temporariamente indisponíveis. Tente novamente em alguns minutos.',
  api_http: 'Os dados estão temporariamente indisponíveis. Tente novamente em alguns minutos.',
  rate_limit: 'Muitas consultas em pouco tempo. Tentando de novo em 1 minuto…',
  quota: 'Os dados estão temporariamente indisponíveis. Tente novamente mais tarde.',
  network: 'Os dados estão temporariamente indisponíveis. Tente novamente em alguns minutos.',
};
const ptName = n => String(n ?? '').replace(/^Serie /, 'Série ').replace('Copa Do Brasil', 'Copa do Brasil');
const ptGroup = g => String(g ?? '').replace(/^(\d+)(st|nd|rd|th) Round$/i, '$1ª fase').replace(/^Preliminary Round$/i, 'Preliminar').replace(/(\d+)(st|nd|rd|th) Phase/i, '$1ª fase').replace(/\bPhase\b/i, 'fase').replace(/\bGroup\b/i, 'Grupo').replace(/\bFinal Stage\b/i, 'Fase final');
const errText = e => {
  const d = e?.detail;
  const txt = d && typeof d === 'object' ? Object.values(d).join(' ') : String(d ?? '');
  if (/access to this date/i.test(txt)) return 'O plano atual da API só libera jogos de ontem, hoje e amanhã.';
  if (/access to this season/i.test(txt)) return 'O plano atual da API não libera esta temporada.';
  // detalhe técnico (em inglês, da API) só no console: o leitor vê a mensagem em português
  if (d) console.warn('API:', e?.error, d);
  return MSG[e?.error] || 'Não foi possível carregar os dados agora. Tente novamente em alguns minutos.';
};

async function get(path) {
  const r = await fetch(path);
  const j = await r.json().catch(() => ({ error: 'internal' }));
  if (!r.ok) throw j;
  return j;
}

const st = { comps: [], date: todayStr(), filter: 'Todos', league: null, groups: [], timer: null };
const logo = (src, alt = '') => src ? `<img class="lg" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" width="18" height="18">` : '';

const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'noticia';
// "1st Phase - 2" → "1ª fase · rodada 2"; "Quarter-finals" → "Quartas de final"
const RPT = { 'quarter-finals': 'Quartas de final', 'quarter-final': 'Quartas de final', 'semi-finals': 'Semifinal', 'semi-final': 'Semifinal', 'finals': 'Final', 'final': 'Final', 'round of 16': 'Oitavas de final', 'regular season': 'Fase de grupos' };
const ptRound = r => String(r || '').split(' - ').map((x, i) => /^\d+$/.test(x.trim()) && i ? 'rodada ' + x.trim() : RPT[x.trim().toLowerCase()] || ptGroup(x.trim())).join(' · ');
function status(g) {
  if (LIVE.has(g.status)) return { t: g.status === 'HT' ? 'Intervalo' : (g.elapsed != null ? g.elapsed + "'" : 'Ao vivo'), live: true };
  if (DONE.has(g.status)) return { t: g.status === 'PEN' ? 'Pên.' : 'Enc.' };
  return { t: { PST: 'Adiado', CANC: 'Cancel.', ABD: 'Abandon.', TBD: 'A definir', WO: 'W.O.', AWD: 'Decisão' }[g.status] || hhmm(g.date) };
}
const won = (g, side) => g.goals.home != null && (side === 'home' ? g.goals.home > g.goals.away : g.goals.away > g.goals.home);

function renderStrip(groups) {
  const games = groups.flatMap(gr => gr.games.map(g => ({ g, c: gr.comp })));
  $('strip').innerHTML = games.length ? games.map(({ g, c }) => {
    const s = status(g);
    return `<div class="mc"><div class="c"><span>${logo(c.logo)}${esc(ptName(c.name))}</span><span class="${s.live ? 'live' : ''}">${esc(s.t)}</span></div>
      <div class="r"><span>${logo(g.home.logo)}${esc(g.home.name)}</span><span class="s">${esc(g.goals.home ?? '')}</span></div>
      <div class="r"><span>${logo(g.away.logo)}${esc(g.away.name)}</span><span class="s">${esc(g.goals.away ?? '')}</span></div></div>`;
  }).join('') : '';
  document.querySelector('.strip').hidden = !games.length; // sem jogos hoje: a faixa some
}

function renderGames() {
  const groups = st.groups;
  const names = ['Todos', ...groups.map(g => g.comp.name)];
  if (!names.includes(st.filter)) st.filter = 'Todos';
  $('filt').innerHTML = groups.length > 1 ? names.map(n => `<button class="fbtn" aria-pressed="${n === st.filter}" data-c="${esc(n)}">${logo(groups.find(g => g.comp.name === n)?.comp.logo)}${esc(ptName(n))}</button>`).join('') : '';
  const shown = groups.filter(g => st.filter === 'Todos' || g.comp.name === st.filter);
  $('games').innerHTML = shown.length ? shown.map(gr => `<div class="comp">${logo(gr.comp.logo)}${esc(ptName(gr.comp.name))}<span>${esc(ptRound(gr.games[0]?.round))}</span></div>` +
    gr.games.map(g => {
      const s = status(g);
      const href = `/jogo/${st.date}/${slug(g.home.name)}-x-${slug(g.away.name)}-${g.id}`;
      return `<a class="gm" href="${esc(href)}" aria-label="${esc(g.home.name + ' x ' + g.away.name + ': detalhes, onde assistir e card para compartilhar')}"><span class="h ${s.live ? 'live' : ''}">${esc(s.t)}</span>
        <div class="tm"><div class="${won(g, 'home') ? 'win' : ''}">${logo(g.home.logo)}${esc(g.home.name)}</div><div class="${won(g, 'away') ? 'win' : ''}">${logo(g.away.logo)}${esc(g.away.name)}</div></div>
        <div class="sc s"><span>${esc(g.goals.home ?? '-')}</span><span>${esc(g.goals.away ?? '-')}</span></div>
        ${g.venue || g.tv ? `<div class="v">${g.venue ? esc(g.venue) + (g.city ? ', ' + esc(g.city) : '') : ''}${g.tv && !DONE.has(g.status) ? `<span class="tv">${g.venue ? ' · ' : ''}Onde assistir: <b>${esc(g.tv)}</b></span>` : ''}</div>` : ''}</a>`;
    }).join('')).join('')
    : `<p class="empty">${esc(noGames(st.date))}</p>`;
}

// Economia: com a aba em segundo plano, a atualização espera o leitor voltar (sem consultas à toa)
const whenVisible = fn => () => {
  if (!document.hidden) return fn();
  document.addEventListener('visibilitychange', function go() { if (!document.hidden) { document.removeEventListener('visibilitychange', go); fn(); } });
};
async function loadGames(quiet) {
  $('dname').textContent = dayName(st.date);
  $('date').value = st.date;
  $('today').hidden = st.date === todayStr();
  if (!quiet) $('games').innerHTML = '<p class="empty">Carregando…</p>';
  try {
    const d = await get('/api/fixtures?date=' + st.date);
    st.groups = d.groups;
    renderGames();
    if (st.date === todayStr()) renderStrip(d.groups);
    const live = d.groups.some(g => g.games.some(x => LIVE.has(x.status)));
    $('upd').textContent = d.stale ? 'Dados de ' + stamp(d.stale) + ' · atualização em breve'
      : 'Atualizado às ' + hhmm(new Date().toISOString()) + (live ? ' · ao vivo' : '');
    clearTimeout(st.timer);
    if (live && st.date === todayStr()) st.timer = setTimeout(whenVisible(() => loadGames(true)), 60000);
  } catch (e) {
    $('games').innerHTML = `<p class="empty err">${esc(errText(e))}</p>`;
    if (e?.error === 'rate_limit') { clearTimeout(st.timer); st.timer = setTimeout(() => loadGames(true), 65000); }
  }
}

async function loadStrip() {
  if (st.date === todayStr()) return; // loadGames já preenche
  try { renderStrip((await get('/api/fixtures?date=' + todayStr())).groups); }
  catch (e) { $('strip').innerHTML = `<p class="empty err">${esc(errText(e))}</p>`; }
}

const PT = [[/relegation/i, 'Rebaixamento'], [/promotion/i, 'Classificação'], [/next round/i, 'Próxima fase'], [/semi/i, 'Semifinal'], [/quarter/i, 'Quartas de final'], [/final/i, 'Final'], [/libertadores/i, 'Libertadores'], [/sudamericana/i, 'Sul-Americana']];
const ptDesc = d => (PT.find(([r]) => r.test(d)) || [0, d])[1];
const mark = d => /relegat|rebaix/i.test(d) ? 'z' : /promot|next|round|semi|quart|final|libertad|sudam|qualif|classif/i.test(d) ? 'q' : '';

$('stand').addEventListener('click', e => {
  const b = e.target.closest('.vt [data-v]'); if (!b) return;
  $('stand').querySelectorAll('.vt button').forEach(x => { x.setAttribute('aria-selected', x === b); x.setAttribute('aria-pressed', x === b); });
  $('stand').querySelectorAll('.view').forEach(v => v.hidden = v.dataset.view !== b.dataset.v);
});
async function loadStand() {
  const box = $('stand');
  if (!st.league) { box.innerHTML = '<p class="empty">Nenhuma competição com tabela disponível.</p>'; return; }
  box.innerHTML = '<p class="empty">Carregando…</p>';
  try {
    const d = await get('/api/standings?league=' + st.league);
    if (!d.groups.length && !d.knockout?.length) { box.innerHTML = `<p class="empty">Tabela de ${esc(ptName(d.comp.name))} ${esc(d.season)} ainda não publicada.</p>`; return; }
    const descs = new Map();
    const table = gr => `<div style="overflow-x:auto"><table><thead><tr><th>#</th><th>Time</th><th>P</th><th>J</th><th class="hm">V</th><th class="hm">E</th><th class="hm">D</th><th>SG</th></tr></thead><tbody>` +
      gr.rows.map(r => {
        const m = mark(r.desc); if (m && r.desc) descs.set(ptDesc(r.desc), m);
        return `<tr class="${d.comp.kind === 'national' && r.team.north ? 'n' : ''}"><td><span class="pos ${m}" title="${esc(ptDesc(r.desc))}">${esc(r.rank)}</span></td>
          <td><span class="tn">${logo(r.team.logo)}${esc(r.team.name)}</span></td><td class="s">${esc(r.points)}</td><td>${esc(r.played)}</td>
          <td class="hm">${esc(r.win)}</td><td class="hm">${esc(r.draw)}</td><td class="hm">${esc(r.lose)}</td><td>${r.diff > 0 ? '+' : ''}${esc(r.diff)}</td></tr>`;
      }).join('') + '</tbody></table></div>';
    // Abas por fase: cada fase mostra a classificação e o seu mata-mata; a grande final tem aba própria
    const KO = { 'quarter-finals': 'Quartas de final', 'quarter-final': 'Quartas de final', 'semi-finals': 'Semifinal', 'semi-final': 'Semifinal', 'finals': 'Final', 'final': 'Final', 'round of 16': 'Oitavas de final' };
    const phaseOf = r => String(r).includes(' - ') ? String(r).split(' - ')[0].trim() : '';
    const ROUND = (r, inPhase) => /^championship/i.test(r) ? 'Grande final'
      : String(r).split(' - ').slice(inPhase ? 1 : 0).map(x => KO[x.trim().toLowerCase()] || ptGroup(x)).join(' · ');
    const koHtml = (games, inPhase) => {
      let last = null;
      return games.map(g => {
        const r = ROUND(g.round, inPhase);
        const head = r !== last ? `<div class="gt">${esc(r)}</div>` : '';
        last = r;
        return head + `<div class="gm"><span class="h">${esc(status(g).t)}</span>
          <div class="tm"><div class="${g.gh > g.ga ? 'win' : ''}">${logo(g.home.logo)}${esc(g.home.name)}</div><div class="${g.ga > g.gh ? 'win' : ''}">${logo(g.away.logo)}${esc(g.away.name)}</div></div>
          <div class="sc s"><span>${esc(g.gh ?? '-')}</span><span>${esc(g.ga ?? '-')}</span></div></div>`;
      }).join('');
    };
    const SHORT = r => ({ 'Quartas de final': 'Quartas', 'Oitavas de final': 'Oitavas' })[ROUND(r)] || ROUND(r);
    const krow = g => {
      const pw = g.pen ? (g.pen[0] > g.pen[1] ? 'h' : 'a') : (g.gh > g.ga ? 'h' : g.ga > g.gh ? 'a' : '');
      const st = g.pen ? `pên. ${esc(g.pen[0])}–${esc(g.pen[1])}` : esc(status(g).t);
      return `<div class="kr"><span class="ks">${st}</span><span class="kh2${pw === 'h' ? ' win' : ''}"><span class="kn">${esc(g.home.name)}</span>${logo(g.home.logo)}</span>` +
        `<b class="kp">${esc(g.gh ?? '-')} × ${esc(g.ga ?? '-')}</b><span class="ka${pw === 'a' ? ' win' : ''}">${logo(g.away.logo)}<span class="kn">${esc(g.away.name)}</span></span></div>`;
    };
    const views = [], ko = d.knockout || [];
    const phases = d.computed && d.groups.every(g => /: classificação geral$/.test(g.name));
    if (phases) {
      const used = new Set();
      const final = ko.filter(g => /^championship/i.test(g.round));
      final.forEach(g => used.add(g));
      if (final.length) views.push({ label: 'Grande final', html: koHtml(final) });
      for (const gr of d.groups) {
        const ph = gr.name.replace(/: classificação geral$/, '');
        const games = ko.filter(g => !used.has(g) && phaseOf(g.round) === ph);
        games.forEach(g => used.add(g));
        views.push({ label: ptGroup(ph), html: table(gr) + (games.length ? '<div class="gt kh">Mata-mata</div>' + koHtml(games, true) : '') });
      }
      const rest = ko.filter(g => !used.has(g));
      if (rest.length) views.push({ label: 'Mata-mata', html: koHtml(rest) });
    } else {
      if (!d.groups.length && ko.length) {
        // Copa só de mata-mata: uma aba por fase, a mais recente primeiro, um jogo por linha
        const rounds = [];
        for (const g of ko) { let r = rounds.find(x => x.round === g.round); if (!r) rounds.push(r = { round: g.round, games: [] }); r.games.push(g); }
        for (const r of rounds.reverse()) views.push({ label: SHORT(r.round), html: `<div class="kl">${r.games.map(krow).join('')}</div>` });
      }
      if (d.groups.length) views.push({ label: 'Classificação', html: d.groups.map(gr => (d.groups.length > 1 ? `<div class="gt">${esc(ptGroup(gr.name))}</div>` : '') + table(gr)).join('') });
      if (ko.length && d.groups.length) views.unshift({ label: 'Mata-mata', html: koHtml(ko) }); // fase decisiva primeiro
    }
    const leg = [...descs].map(([t, m]) => `<span><i style="background:${m === 'z' ? '#c62828' : 'var(--g2)'}"></i>${esc(t)}</span>`).join('') +
      (d.comp.kind === 'national' ? '<span><i style="background:var(--hl);outline:1px solid var(--line)"></i>Clube do Norte</span>' : '');
    const warn = d.fallback ? `<p class="old">Mostrando a temporada ${esc(d.season)}. O plano atual da API não libera a temporada em andamento.</p>` : '';
    const note = d.computed ? '<p class="old">Classificação calculada pela Arena Norte com base nos resultados dos jogos.</p>' : '';
    const staleNote = d.stale ? `<p class="old">Tabela de ${esc(stamp(d.stale))}. A atualização volta em breve.</p>` : '';
    const tabs = views.length > 1 ? `<div class="filt vt" role="tablist">${views.map((v, i) => `<button class="fbtn" role="tab" data-v="${i}" aria-selected="${i === 0}" aria-pressed="${i === 0}">${esc(v.label)}</button>`).join('')}</div>` : '';
    const html = views.map((v, i) => `<div class="view" data-view="${i}"${i ? ' hidden' : ''}>${v.html}</div>`).join('');
    const head = `<p class="sthd">${logo(d.comp.logo)}<b>${esc(ptName(d.comp.name))}</b></p>`;
    box.innerHTML = head + staleNote + warn + note + tabs + html + `<div class="leg"><span>Temporada ${esc(d.season)}</span>${leg}</div>`;
  } catch (e) {
    box.innerHTML = `<p class="empty err">${esc(errText(e))}</p>`;
    if (e?.error === 'rate_limit') setTimeout(loadStand, 65000);
  }
}

async function loadComps() {
  try {
    const d = await get('/api/competitions');
    st.comps = d.competitions.filter(c => c.standings || c.regional); // copas regionais: mata-mata pelos jogos
    $('league').innerHTML = st.comps.map(c => `<option value="${esc(c.id)}">${esc(ptName(c.name))}</option>`).join('');
    // Menu enxuto: Notícias · Jogos · Tabelas (estaduais e nacionais numa segunda linha) · Clubes · Ranking
    const item = c => `<a data-l="${esc(c.id)}">${c.logo ? `<span class="cl"><img src="${esc(c.logo)}" alt="" width="16" height="16" loading="lazy"></span>` : ''}${esc(ptName(c.name))}</a>`;
    const states = st.comps.filter(c => c.kind === 'state').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), others = st.comps.filter(c => c.kind !== 'state');
    $('nav').innerHTML = '<a href="/noticias">Notícias</a><a class="on" href="#jogos">Jogos</a>' +
      (st.comps.length ? '<button type="button" class="ddb" id="ddb" aria-expanded="false" aria-controls="ddm">Tabelas <span aria-hidden="true">▾</span></button>' : '') +
      '<a href="/clubes">Clubes</a><a href="/ranking">Ranking</a>';
    $('ddmi').innerHTML = (states.length ? `<span class="ddg">Estaduais</span>${states.map(item).join('')}` : '') +
      (others.length ? `<span class="ddg">Nacionais</span>${others.map(item).join('')}` : '');
    st.league = st.comps[0]?.id ?? null;
  } catch (e) {
    $('stand').innerHTML = `<p class="empty err">${esc(errText(e))}</p>`;
    if (e?.error === 'rate_limit') setTimeout(start, 65000);
    return false;
  }
  return true;
}

$('prev').addEventListener('click', () => { st.date = addDays(st.date, -1); loadGames(); });
$('next').addEventListener('click', () => { st.date = addDays(st.date, 1); loadGames(); });
$('today').addEventListener('click', () => { st.date = todayStr(); loadGames(); });
$('date').addEventListener('change', e => { if (e.target.value) { st.date = e.target.value; loadGames(); } });
$('filt').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { st.filter = b.dataset.c; renderGames(); } });
$('league').addEventListener('change', e => { st.league = Number(e.target.value); loadStand(); });
const pickLeague = e => {
  const a = e.target.closest('a[data-l]'); if (!a) return;
  $('ddm').hidden = true; $('ddb')?.setAttribute('aria-expanded', 'false');
  st.league = Number(a.dataset.l); $('league').value = a.dataset.l; loadStand();
  $('tabela').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};
$('nav').addEventListener('click', e => {
  const b = e.target.closest('#ddb');
  if (b) { const open = $('ddm').hidden; $('ddm').hidden = !open; b.setAttribute('aria-expanded', String(open)); return; }
  pickLeague(e);
});
$('ddm').addEventListener('click', pickLeague);

const ago = ms => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 60) return `Há ${Math.max(m, 1)} min`;
  if (m < 1440) return `Há ${Math.round(m / 60)} h`;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: 'short' }).format(new Date(ms));
};
async function loadNews(tries = 2) {
  try {
    let news;
    try { ({ news } = await get('/api/news')); }
    catch (e) { if (tries > 1) { setTimeout(() => loadNews(tries - 1), 4000); return; } throw e; }
    if (!news.length) return;
    // Só fotos aparecem no site; a capa automática serve para a prévia no WhatsApp/Google
    const photo = n => n.image && !n.imageAuto && /^[a-f0-9]{24}$/.test(n.image) ? `/img/${n.image}.jpg` : '';
    const list = news.slice(0, 6);
    // Carrossel: uma notícia por vez, da mais recente para a mais antiga
    $('news').className = 'car';
    $('news').innerHTML = `<div class="ctrack" id="ctrack">${list.map((n, i) => {
      const ph = photo(n), th = !ph && n.theme && /^#[0-9a-f]{6}$/i.test(n.theme.bg) ? n.theme : null;
      const logo = th && /^(https:\/\/|\/(img|escudos)\/)/.test(th.logo) ? th.logo : '';
      const style = ph ? ` style="--img:url('${ph}')"` : th ? ` style="--club:${th.bg}"` : '';
      return `<a class="nc feat${ph ? ' ph' : ''}${th ? ' th' : ''}" href="/noticia/${encodeURIComponent(n.slug)}"${style} aria-roledescription="slide" aria-label="${i + 1} de ${list.length}"${i ? ' tabindex="-1"' : ''}>
      ${logo ? `<img class="wm" src="${esc(logo)}" alt="" width="220" height="220"${i ? ' loading="lazy"' : ''}>` : ''}
      ${n.tag ? `<span class="tag">${esc(n.tag)}</span>` : ''}<h3>${esc(n.title)}</h3><p>${esc(n.summary)}</p><span class="meta">${esc(ago(n.publishedAt))}</span></a>`;
    }).join('')}</div>${list.length > 1 ? `<button class="cnav prev" type="button" aria-label="Notícia anterior">‹</button><button class="cnav next" type="button" aria-label="Próxima notícia">›</button>
    <div class="cdots" role="tablist" aria-label="Escolher notícia">${list.map((_, i) => `<button type="button" role="tab" aria-label="Notícia ${i + 1}"${i ? '' : ' aria-selected="true"'}></button>`).join('')}</div>` : ''}`;
    $('noticias').hidden = false;
    if (list.length > 1) carousel(list.length);
  } catch {}
}
function carousel(total) {
  const track = $('ctrack'), box = $('news'), dots = [...box.querySelectorAll('.cdots button')];
  let cur = 0, timer = null;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const go = (i, smooth = true) => { cur = (i + total) % total; track.scrollTo({ left: cur * track.clientWidth, behavior: smooth && !reduce ? 'smooth' : 'auto' }); };
  const mark = () => { const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); cur = i;
    dots.forEach((d, k) => d.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    [...track.children].forEach((c, k) => c.tabIndex = k === i ? 0 : -1); };
  let t; track.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(mark, 80); }, { passive: true });
  box.querySelector('.prev').addEventListener('click', () => { go(cur - 1); restart(); });
  box.querySelector('.next').addEventListener('click', () => { go(cur + 1); restart(); });
  dots.forEach((d, k) => d.addEventListener('click', () => { go(k); restart(); }));
  const stop = () => { clearInterval(timer); timer = null; };
  const start = () => { if (timer) return; timer = setInterval(() => { if (!document.hidden) go(cur + 1); }, 7000); };
  const restart = () => { stop(); start(); };
  box.addEventListener('mouseenter', stop); box.addEventListener('mouseleave', start);
  // Pausa só para quem navega pelo teclado; clique em seta/bolinha não trava o giro
  box.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) stop(); });
  box.addEventListener('focusout', start);
  // No celular: pausa enquanto o dedo está na tela e volta a girar logo depois
  track.addEventListener('touchstart', stop, { passive: true });
  track.addEventListener('touchend', () => setTimeout(start, 3000), { passive: true });
  addEventListener('resize', () => go(cur, false));
  start();
}

// Giro do Norte: manchetes de outros sites, com link para a fonte
const UFS = { AM: 'Amazonas', PA: 'Pará', RR: 'Roraima', AC: 'Acre', AP: 'Amapá', RO: 'Rondônia', TO: 'Tocantins' };
let giro = [], gUf = '', gAll = false;
function drawGiro() {
  const all = giro.filter(i => !gUf || i.uf === gUf);
  const list = gAll ? all : all.slice(0, 12);
  $('gmore').hidden = gAll || all.length <= 12;
  $('glist').innerHTML = list.length ? list.map(i => `<li><a href="${esc(i.link)}" target="_blank" rel="noopener">
    <span class="gt2">${esc(i.title)}</span><span class="meta">${esc(i.source)}${i.uf ? ' · ' + esc(i.uf) : ''} · ${esc(ago(i.ts))} <span aria-hidden="true">↗</span></span></a></li>`).join('')
    : '<li class="empty">Nenhuma manchete deste estado agora.</li>';
}
async function loadGiro() {
  try {
    const { items } = await get('/api/feed');
    if (!items.length) return;
    giro = items;
    const ufs = Object.keys(UFS).filter(u => items.some(i => i.uf === u)); // mesma ordem do menu: AM, PA, RR, AC, AP, RO, TO
    $('gfilt').innerHTML = [['', 'Todos'], ...ufs.map(u => [u, UFS[u] || u])].map(([u, n]) => `<button class="fbtn" data-uf="${u}" aria-pressed="${u === gUf}">${esc(n)}</button>`).join('');
    drawGiro();
    $('giro').hidden = false;
  } catch {}
}
$('gmore').addEventListener('click', () => { gAll = true; drawGiro(); });
$('gfilt').addEventListener('click', e => {
  const b = e.target.closest('[data-uf]'); if (!b) return;
  gUf = b.dataset.uf;
  $('gfilt').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  drawGiro();
});

async function start() {
  loadNews();
  loadGiro();
  if (!(await loadComps())) return;
  await loadGames();
  await loadStand();
  loadStrip();
}
start();
}
