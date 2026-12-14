// Página de cada jogo (/jogo/AAAA-MM-DD/time-x-time-ID), card para WhatsApp (/card/…png) e "onde assistir".
// O jogo vem da mesma lista de jogos do dia da página inicial (cache compartilhado: nenhuma consulta extra à API).
import { slugify, pageHtml, thumbHtml, esc } from './news.mjs';
import { clubTheme, staticCrest, roundPt } from './clubs.mjs';

const TV_KEY = 'tv';
const LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT', 'SUSP']);
const DONE = new Set(['FT', 'AET', 'PEN']);
const OFF = { PST: 'Adiado', CANC: 'Cancelado', ABD: 'Abandonado', TBD: 'A definir', WO: 'W.O.', AWD: 'Decisão do tribunal' };
const pt = s => String(s || '').replace(/\bSerie\b/, 'Série');
const fmt = (o, ts) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', ...o }).format(new Date(ts * 1000));
export const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

export const gamePath = (date, g) => `/jogo/${date}/${slugify(g.home.name)}-x-${slugify(g.away.name)}-${g.id}`;
// Versão do card no endereço: muda com placar, situação e transmissão (o WhatsApp guarda a prévia pelo endereço)
const cardVer = g => [g.status, g.goals.home ?? '', g.goals.away ?? '', g.tv || ''].join('.').replace(/[^\w.-]/g, '').slice(0, 40) || '0';
export const cardPath = (date, g, sq) => `/card/${date}/${g.id}.png?${sq ? 'f=sq&' : ''}v=${encodeURIComponent(cardVer(g))}`;

export function gameState(g) {
  if (LIVE.has(g.status)) return { live: true, label: g.status === 'HT' ? 'Intervalo' : g.elapsed != null ? `Ao vivo · ${g.elapsed}'` : 'Ao vivo' };
  if (DONE.has(g.status)) return { done: true, label: g.status === 'PEN' ? 'Encerrado · pênaltis' : g.status === 'AET' ? 'Encerrado · prorrogação' : 'Encerrado' };
  if (OFF[g.status]) return { off: true, label: OFF[g.status] };
  return { label: 'Pré-jogo' };
}

export function createGames({ store, core, clubs, news, now = () => Date.now() }) {
  let tvMem = null;
  async function tvMap() {
    if (tvMem && tvMem.exp > now()) return tvMem.v;
    let v = {};
    try { v = (store && await store.get(TV_KEY, { type: 'json' })) || {}; } catch {}
    tvMem = { v, exp: now() + 30e3 };
    return v;
  }
  async function setTv(id, text) {
    if (!/^\d{1,10}$/.test(String(id ?? ''))) throw Object.assign(new Error('Jogo inválido.'), { code: 'invalid' });
    const tv = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const all = { ...(await tvMap()) };
    if (tv) all[id] = { tv, at: now() }; else delete all[id];
    // limpeza: guarda só os últimos 60 dias
    for (const k in all) if (all[k].at < now() - 60 * 86400e3) delete all[k];
    if (store) await store.setJSON(TV_KEY, all);
    tvMem = { v: all, exp: now() + 30e3 };
    return { id: Number(id), tv };
  }
  // Junta "onde assistir" na lista de jogos do dia
  async function withTv(groups) {
    const tv = await tvMap();
    return groups.map(gr => ({ ...gr, games: gr.games.map(g => ({ ...g, tv: tv[g.id]?.tv || null })) }));
  }

  async function find(date, id, meta = {}) {
    if (!validDate(date) || !/^\d{1,10}$/.test(String(id))) return null;
    const groups = await withTv(await core.fixtures(date, meta));
    for (const gr of groups) { const g = gr.games.find(x => x.id === Number(id)); if (g) return { comp: gr.comp, game: g, date }; }
    return null;
  }

  // Escudo e cor de cada time: cadastro de clubes do site, escudo embutido, ou o da API
  async function sides(d) {
    const found = await Promise.race([clubs.byIds([d.game.home.id, d.game.away.id]).catch(() => []), new Promise(r => setTimeout(() => r([]), 2500))]);
    return ['home', 'away'].map(k => {
      const t = d.game[k], c = found.find(x => x.id === t.id), th = clubTheme(c);
      return { ...t, slug: c?.slug || null, logo: th?.logo || staticCrest(d.comp.uf, t.name) || t.logo || '', color: c?.color || null, bg: th?.bg || null };
    });
  }

  async function page(date, id) {
    const d = await find(date, id);
    if (!d) return null;
    const [home, away] = await sides(d);
    let related = [];
    try {
      related = (await news.published(300)).filter(n => (n.clubs || []).some(c => c === home.id || c === away.id)).slice(0, 4);
    } catch {}
    return { ...d, home, away, related };
  }

  return { tvMap, setTv, withTv, find, sides, page };
}

const TV_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M21 6h-7.6l3.3-3.3-.7-.7L12 6 8 2l-.7.7L10.6 6H3a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2Zm0 12H3V8h18v10Z"/></svg>';
const WA_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>';

// Texto que acompanha o card no WhatsApp
export function shareText(d, url) {
  const g = d.game, s = gameState(g), comp = pt(d.comp.name);
  const head = s.done || s.live ? `${s.live ? 'AO VIVO' : 'FIM DE JOGO'}: ${g.home.name} ${g.goals.home ?? 0} x ${g.goals.away ?? 0} ${g.away.name}`
    : `${g.home.name} x ${g.away.name}, ${fmt({ weekday: 'long', day: '2-digit', month: '2-digit' }, g.ts)} às ${fmt({ hour: '2-digit', minute: '2-digit' }, g.ts)} (horário de Manaus)`;
  return `${head}\n${comp}${g.round ? ' · ' + roundPt(g.round) : ''}${g.tv && !s.done ? `\nOnde assistir: ${g.tv}` : ''}\n${url}`;
}

export function gameHtml(d, origin) {
  const { comp, game: g, home, away, date } = d;
  const s = gameState(g);
  const url = origin + gamePath(date, g);
  const name = `${g.home.name} x ${g.away.name}`;
  const when = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, g.ts);
  const hour = fmt({ hour: '2-digit', minute: '2-digit' }, g.ts);
  const scoreTxt = s.done || s.live ? `${g.goals.home ?? 0} x ${g.goals.away ?? 0}` : '';
  const title = `${scoreTxt ? `${g.home.name} ${scoreTxt} ${g.away.name}` : name}: ${s.done ? 'resultado' : s.live ? 'ao vivo' : 'onde assistir e horário'} | ${pt(comp.name)} | Arena Norte`;
  const desc = s.done ? `Resultado de ${name} pelo ${pt(comp.name)}${g.round ? ` (${roundPt(g.round)})` : ''}, ${when}.`
    : `${name} pelo ${pt(comp.name)}: ${when}, às ${hour} (horário de Manaus)${g.venue ? `, no ${g.venue}` : ''}. ${g.tv ? `Onde assistir: ${g.tv}.` : 'Veja onde assistir.'}`;
  const team = (t, side) => {
    const inner = `${t.logo ? `<img src="${esc(t.logo)}" alt="" width="96" height="96">` : '<span class="nocrest"></span>'}<b>${esc(t.name)}</b>`;
    return t.slug ? `<a class="gteam ${side}" href="/clube/${encodeURIComponent(t.slug)}">${inner}</a>` : `<div class="gteam ${side}">${inner}</div>`;
  };
  const center = s.done || s.live ? `<div class="gscore"><span>${esc(g.goals.home ?? 0)}</span><i>×</i><span>${esc(g.goals.away ?? 0)}</span></div>`
    : `<div class="gscore pre"><span>${esc(s.off ? '×' : hour)}</span></div>`;
  const tvRow = s.done ? (g.tv ? `<li>${TV_ICON}<span><b>Transmissão:</b> ${esc(g.tv)}</span></li>` : '')
    : `<li>${TV_ICON}<span><b>Onde assistir:</b> ${g.tv ? esc(g.tv) : 'transmissão ainda não confirmada'}</span></li>`;
  const sq = cardPath(date, g, true);
  const text = shareText(d, url);
  const rel = d.related.length ? `<section class="cb"><h2 class="hd">Notícias dos dois clubes</h2><ul class="alist">${d.related.map(n => `<li><a href="/noticia/${encodeURIComponent(n.slug)}">
${thumbHtml(n, clubTheme(n.clubs?.includes(home.id) ? home : away))}<span>${n.tag ? `<span class="tag">${esc(n.tag)}</span>` : ''}<b>${esc(n.title)}</b></span></a></li>`).join('')}</ul></section>` : '';
  const clubLinks = [home, away].filter(t => t.slug).map(t => `<p><a class="more" href="/clube/${encodeURIComponent(t.slug)}">Tudo sobre o ${esc(t.name)} →</a></p>`).join('');
  const body = `<main class="w game">
<p class="crumb">${comp.logo ? `<img class="lg" src="${esc(comp.logo)}" alt="" width="20" height="20">` : ''}${esc(pt(comp.name))}${g.round ? ` › ${esc(roundPt(g.round))}` : ''}</p>
<h1 class="vh">${esc(name)}</h1>
<div class="gboard"><p class="gstate${s.live ? ' live' : ''}">${esc(s.label)}</p>
<div class="grow">${team(home, 'h')}${center}${team(away, 'a')}</div></div>
<div class="cgrid"><div class="cmain">
<section class="cb"><ul class="ginfo">
<li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm0 16H5V9h14v11Z"/></svg><span>${esc(when.charAt(0).toUpperCase() + when.slice(1))}${s.done ? '' : `, às <b>${esc(hour)}</b> (horário de Manaus)`}</span></li>
${g.venue ? `<li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.3 7 13 7 13s7-7.7 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg><span>${esc(g.venue)}${g.city ? `, ${esc(g.city)}` : ''}</span></li>` : ''}
${tvRow}
</ul></section>
<section class="cb gshare"><h2 class="hd">Compartilhe o jogo</h2>
<p class="hint">Imagem pronta para mandar nos grupos. No celular, o botão abre o WhatsApp com a imagem e o link.</p>
<img class="gcard" src="${esc(sq)}" alt="Card do jogo ${esc(name)}" width="540" height="540" loading="lazy">
<div class="share gbtns"><button type="button" class="wa" id="gwa" data-card="${esc(sq)}" data-text="${esc(text)}">${WA_ICON}Enviar no WhatsApp</button>
<a href="${esc(sq)}" download="arena-norte-${esc(slugify(name))}.png">Baixar imagem</a>
<button type="button" data-url="${esc(url)}" onclick="navigator.clipboard&amp;&amp;navigator.clipboard.writeText(this.dataset.url).then(()=>{this.textContent='Link copiado'})">Copiar link</button></div>
</section>
${rel}
</div><aside class="cside"><section class="cb"><h2 class="hd">Mais</h2><p><a class="more" href="/#tabela">Tabela: ${esc(pt(comp.name))} →</a></p><p><a class="more" href="/#jogos">Todos os jogos do dia →</a></p>${clubLinks}</section></aside></div>
<p><a class="back" href="/">← Placar e tabelas</a></p>
</main>
<script>
(function(){var b=document.getElementById('gwa');if(!b)return;b.addEventListener('click',async function(){var t=b.dataset.text;
try{if(navigator.canShare){var r=await fetch(b.dataset.card);var f=new File([await r.blob()],'arena-norte-jogo.png',{type:'image/png'});
if(navigator.canShare({files:[f]})){await navigator.share({files:[f],text:t});return;}}}catch(e){if(e&&e.name==='AbortError')return;}
location.href='https://wa.me/?text='+encodeURIComponent(t);});
${s.live ? "setTimeout(function(){if(!document.hidden)location.reload();else document.addEventListener('visibilitychange',function(){location.reload()},{once:true})},60000);" : ''}})();
</script>`;
  const status = s.done ? 'https://schema.org/EventScheduled' : s.off && g.status === 'PST' ? 'https://schema.org/EventPostponed' : s.off && g.status === 'CANC' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled';
  return pageHtml({ title, desc, url, image: origin + cardPath(date, g, false), body,
    ld: { '@context': 'https://schema.org', '@type': 'SportsEvent', name, sport: 'Futebol', url, startDate: new Date(g.ts * 1000).toISOString(), eventStatus: status,
      location: g.venue ? { '@type': 'Place', name: g.venue, address: g.city || undefined } : undefined,
      homeTeam: { '@type': 'SportsTeam', name: g.home.name }, awayTeam: { '@type': 'SportsTeam', name: g.away.name },
      superEvent: { '@type': 'SportsEvent', name: pt(comp.name) } } });
}

// ---------- Card (SVG → PNG) ----------
const MAP = 'M67.5 0L70.5 1.6L69.8 4.6L72.1 7.4L70.1 14.4L75.1 22.1L77.9 22.1L80.6 25.6L88.8 20.8L90.2 19.1L95.7 16.3L101.2 18L108.2 17.3L114.4 5.3L120 19.1L125.8 22.7L121.8 27.5L122.4 30.8L132.1 32.6L127.6 39.6L136 33.9L146.4 36.7L138.4 53.2L133.4 56.6L137.4 59.8L135.6 68.1L138.2 71.5L142.1 71.6L138.8 77.1L143.8 83.5L139.9 86.6L142.1 92.7L131.3 94.8L128 91.7L123.4 93.9L121.8 91.7L119.3 92.9L118.6 86.4L120.3 79.8L87.6 78.8L82.6 75.2L80.5 70.8L78.4 75.6L63.3 75.6L63.3 84.5L71.8 84.6L70.7 87.9L71.6 89.8L67.6 95.1L48.5 91.9L43.5 86.9L43.4 80.8L36.8 81.5L29.2 87.6L17.6 88.7L17.4 80.7L9.2 84.1L0 72.7L0.6 69.1L3 67L2.9 61.8L8.4 55.3L14.3 53.4L17.7 38.1L14 33.7L14 29.8L19 27.2L18.5 26.3L14.8 26.2L15.9 21.7L25.3 21.7L29.8 20.4L30.8 26L39.4 26.5L49.7 17.9L49.3 17.4L45.6 16.9L42.6 7.6L50.7 9.8Z';
const x = v => esc(v);
// Tamanho da fonte para o nome caber na largura (Barlow Condensed: ~0,46 em por letra)
const fit = (s, width, max) => Math.max(26, Math.min(max, Math.floor(width / (Math.max(4, String(s).length) * 0.47))));

// crests: { home: dataUri|null, away: dataUri|null }
export function cardSvg(d, { sq = false, crests = {}, site = 'arenanorte' } = {}) {
  const g = d.game, s = gameState(g);
  const W = sq ? 1080 : 1200, H = sq ? 1080 : 630;
  const cx = W / 2, col = sq ? 300 : 330; // distância do centro até cada time
  const top = sq ? 330 : 172, crestS = sq ? 280 : 196;
  const nameY = top + crestS + (sq ? 70 : 58);
  const hc = d.home?.color || '#0f6b5c', ac = d.away?.color || '#0f6b5c';
  const when = fmt({ weekday: 'short', day: '2-digit', month: '2-digit' }, g.ts).replace('.', '').toUpperCase();
  const hour = fmt({ hour: '2-digit', minute: '2-digit' }, g.ts);
  const comp = pt(d.comp.name).toUpperCase() + (g.round ? '  ·  ' + roundPt(g.round).toUpperCase() : '');
  const crest = (uri, cxx) => uri ? `<image href="${uri}" x="${cxx - crestS / 2}" y="${top}" width="${crestS}" height="${crestS}" preserveAspectRatio="xMidYMid meet"/>`
    : `<circle cx="${cxx}" cy="${top + crestS / 2}" r="${crestS * 0.42}" fill="rgba(255,255,255,.12)"/>`;
  const nameW = sq ? 400 : 380;
  const name = (t, cxx) => `<text x="${cxx}" y="${nameY}" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="${fit(t, nameW, sq ? 64 : 54)}" fill="#fff">${x(String(t).toUpperCase())}</text>`;
  const midY = top + crestS / 2;
  let center, badge;
  if (s.done || s.live) {
    const fs = sq ? 190 : 150, gap = sq ? 46 : 38, y = midY + fs * 0.35;
    center = `<text x="${cx - gap}" y="${y}" text-anchor="end" font-family="Barlow Condensed" font-weight="700" font-size="${fs}" fill="#fff">${x(g.goals.home ?? 0)}</text>
<text x="${cx}" y="${y - fs * 0.08}" text-anchor="middle" font-family="Barlow Condensed" font-weight="500" font-size="${fs * 0.5}" fill="rgba(255,255,255,.55)">×</text>
<text x="${cx + gap}" y="${y}" text-anchor="start" font-family="Barlow Condensed" font-weight="700" font-size="${fs}" fill="#fff">${x(g.goals.away ?? 0)}</text>`;
    badge = s.live ? { t: s.label.toUpperCase(), bg: '#d32f2f' } : { t: g.status === 'PEN' ? 'FIM DE JOGO · PÊNALTIS' : g.status === 'AET' ? 'FIM DE JOGO · PRORROGAÇÃO' : 'FIM DE JOGO', bg: 'rgba(255,255,255,.16)' };
  } else {
    const fs = sq ? 120 : 96;
    center = `<text x="${cx}" y="${midY - (sq ? 18 : 8)}" text-anchor="middle" font-family="Barlow Condensed" font-weight="600" font-size="${sq ? 46 : 38}" fill="rgba(255,255,255,.75)">${x(when)}</text>
<text x="${cx}" y="${midY + fs * 0.75}" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="${fs}" fill="#fff">${x(s.off ? 'X' : hour)}</text>`;
    const day = t => fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }, t);
    badge = s.off ? { t: s.label.toUpperCase(), bg: '#b26a00' } : { t: day(g.ts) === day(Date.now() / 1000) ? 'HOJE TEM JOGO' : 'PRÓXIMO JOGO', bg: '#f28c28' };
  }
  const bw = badge.t.length * (sq ? 17 : 14) + 48, bh = sq ? 58 : 46, by = sq ? 196 : 104;
  const badgeSvg = `<rect x="${cx - bw / 2}" y="${by}" width="${bw}" height="${bh}" rx="${bh / 2}" fill="${badge.bg}"/><text x="${cx}" y="${by + bh * 0.7}" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="${sq ? 34 : 28}" letter-spacing="1.5" fill="#fff">${x(badge.t)}</text>`;
  const info = [g.venue && `${g.venue}${g.city ? ' · ' + g.city : ''}`, s.done ? '' : g.tv ? `ONDE ASSISTIR: ${g.tv}` : ''].filter(Boolean);
  const infoY = nameY + (sq ? 110 : 62);
  const infoSvg = info.map((t, i) => `<text x="${cx}" y="${infoY + i * (sq ? 56 : 42)}" text-anchor="middle" font-family="Barlow Condensed" font-weight="${i === 1 ? 700 : 500}" font-size="${fit(t, W - 160, sq ? 42 : 32)}" fill="${i === 1 ? '#ffc078' : 'rgba(255,255,255,.8)'}">${x(i === 1 ? t.toUpperCase() : t)}</text>`).join('');
  const foot = H - (sq ? 70 : 44);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="lh" x1="0" x2="1"><stop offset="0" stop-color="${x(hc)}" stop-opacity=".75"/><stop offset="1" stop-color="${x(hc)}" stop-opacity="0"/></linearGradient>
<linearGradient id="la" x1="1" x2="0"><stop offset="0" stop-color="${x(ac)}" stop-opacity=".75"/><stop offset="1" stop-color="${x(ac)}" stop-opacity="0"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="#0b1210"/>
<rect width="${W * 0.55}" height="${H}" fill="url(#lh)"/><rect x="${W * 0.45}" width="${W * 0.55}" height="${H}" fill="url(#la)"/>
<rect width="${W}" height="${H}" fill="#0b1210" opacity=".35"/>
<rect width="${W}" height="${sq ? 120 : 76}" fill="#064e43"/>
<text x="${cx}" y="${sq ? 76 : 49}" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="${fit(comp, W - 120, sq ? 40 : 32)}" letter-spacing="1" fill="#fff">${x(comp)}</text>
${badgeSvg}
${crest(crests.home, cx - col)}${crest(crests.away, cx + col)}
${name(g.home.name, cx - col)}${name(g.away.name, cx + col)}
${center}
${infoSvg}
<rect y="${foot - (sq ? 44 : 30)}" width="${W}" height="${H - foot + (sq ? 44 : 30)}" fill="#064e43"/>
${(() => { // marca: quadro branco com contorno laranja + "arenanorte"
  const fs = sq ? 44 : 34, tw = sq ? 64 : 50, th = tw * 115.1 / 166.4, total = tw + 12 + fs * 5.25, x0 = cx - total / 2;
  return `<svg x="${x0}" y="${foot - th / 2 - fs * 0.04}" width="${tw}" height="${th}" viewBox="-10 -10 166.4 115.1"><rect x="-8" y="-8" width="162.4" height="111.1" rx="18" fill="#fff" stroke="#ff6a13" stroke-width="5"/><path fill="#064e43" d="${MAP}"/></svg>
<text x="${x0 + tw + 12}" y="${foot + fs * 0.33}" font-family="Figtree" font-weight="900" font-size="${fs}" letter-spacing="${-fs * 0.035}" fill="#fff">arena<tspan fill="#ff6a13">norte</tspan></text>`;
})()}
<text x="${W - (sq ? 40 : 30)}" y="${foot + (sq ? 14 : 10)}" text-anchor="end" font-family="Barlow Condensed" font-weight="500" font-size="${sq ? 28 : 22}" fill="rgba(255,255,255,.7)">${x(site)}</text>
</svg>`;
}

// Renderizador (resvg em WebAssembly). Arquivos servidos pelo próprio site em /r/ (carregados 1x por instância).
let ready = null;
export function createRenderer(load) {
  return async function render(svg) {
    const mod = await import('@resvg/resvg-wasm');
    if (!ready) ready = (async () => {
      const [wasm, ...fonts] = await Promise.all(['/r/resvg.wasm', '/r/BarlowCondensed-Bold.ttf', '/r/BarlowCondensed-SemiBold.ttf', '/r/BarlowCondensed-Medium.ttf', '/r/Figtree-Black.ttf'].map(load));
      await mod.initWasm(wasm);
      return fonts.map(f => new Uint8Array(f));
    })().catch(e => { ready = null; throw e; });
    const fontBuffers = await ready;
    const r = new mod.Resvg(svg, { font: { fontBuffers, loadSystemFonts: false, defaultFontFamily: 'Barlow Condensed' } });
    const png = r.render().asPng();
    r.free?.();
    return png;
  };
}

// Escudo como data URI (PNG/JPEG); escudos do site (/escudos, /img) e da API
export async function crestUri(src, load, fetchImpl = globalThis.fetch) {
  if (!src) return null;
  try {
    const buf = src.startsWith('/') ? await load(src) : await (async () => { const r = await fetchImpl(src); if (!r.ok) throw 0; return r.arrayBuffer(); })();
    const b = Buffer.from(buf);
    const type = b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : null;
    return type ? `data:${type};base64,${b.toString('base64')}` : null;
  } catch { return null; }
}
