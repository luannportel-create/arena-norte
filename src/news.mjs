import { V } from './version.mjs';
// Notícias: guardadas no armazenamento persistente (sem deploy a cada publicação).
const KEY = 'news';
const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

export function slugify(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'noticia';
}

export function createNews({ store, now = () => Date.now() }) {
  const mem = { list: null, at: 0 };

  async function all() {
    if (mem.list && (!store || now() - mem.at < 20e3)) return mem.list;
    let list = [];
    if (store) try { list = (await store.get(KEY, { type: 'json' })) || []; } catch {}
    mem.list = list; mem.at = now();
    return list;
  }
  async function save(list) {
    mem.list = list; mem.at = now();
    if (store) await store.setJSON(KEY, list);
  }

  const pub = n => ({ id: n.id, slug: n.slug, title: n.title, summary: n.summary, body: n.body, tag: n.tag,
    sourceName: n.sourceName, sourceUrl: n.sourceUrl, publishedAt: n.publishedAt, updatedAt: n.updatedAt,
    image: n.image || '', imageCredit: n.imageCredit || '', imageAuto: !!n.imageAuto, coverLeague: n.coverLeague || null, coverTeam: n.coverTeam || null, clubs: n.clubs || [] });

  async function published(limit = 30) {
    return (await all()).filter(n => n.status === 'published')
      .sort((a, b) => b.publishedAt - a.publishedAt).slice(0, limit).map(pub);
  }
  async function byClub(id, limit = 20) {
    return (await published(5000)).filter(n => n.clubs.includes(Number(id))).slice(0, limit);
  }
  async function bySlug(slug) {
    const n = (await all()).find(x => x.slug === slug && x.status === 'published');
    return n ? pub(n) : null;
  }

  async function upsert(input) {
    const list = [...await all()];
    const title = clean(input.title, 160);
    const body = clean(input.body, 20000);
    if (title.length < 8) throw Object.assign(new Error('Título muito curto.'), { code: 'invalid' });
    if (body.length < 40) throw Object.assign(new Error('Texto muito curto.'), { code: 'invalid' });
    let url = clean(input.sourceUrl, 500);
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    const status = input.status === 'published' ? 'published' : 'draft';
    const image = /^[a-f0-9]{24}$/.test(String(input.image || '')) ? input.image : '';
    const imageAuto = !!(image && input.imageAuto);
    const imageCredit = clean(input.imageCredit, 100);
    if (image && !imageAuto && !imageCredit) throw Object.assign(new Error('Informe o crédito da foto.'), { code: 'invalid' });
    const t = now();
    let n = input.id && list.find(x => x.id === input.id);
    const oldImage = n?.image || '';
    if (!n) {
      n = { id: t.toString(36) + Math.random().toString(36).slice(2, 7), createdAt: t };
      list.push(n);
    }
    if (!n.slug || n.status !== 'published') {
      let base = slugify(title), slug = base, i = 2;
      while (list.some(x => x !== n && x.slug === slug)) slug = `${base}-${i++}`;
      n.slug = slug;
    }
    Object.assign(n, {
      title, body, status, updatedAt: t,
      summary: clean(input.summary, 300) || body.split('\n')[0].slice(0, 220),
      tag: clean(input.tag, 40), sourceName: clean(input.sourceName, 80), sourceUrl: url,
      image, imageAuto, imageCredit: imageAuto ? '' : imageCredit,
      coverLeague: Number(input.coverLeague) || null, coverTeam: Number(input.coverTeam) || null,
      clubs: [...new Set((Array.isArray(input.clubs) ? input.clubs : []).map(Number).filter(x => Number.isInteger(x) && x > 0))].slice(0, 8),
    });
    if (status === 'published' && !n.publishedAt) n.publishedAt = t;
    if (status === 'draft') n.publishedAt = null;
    await save(list);
    return { item: n, replacedImage: oldImage && oldImage !== n.image ? oldImage : '' };
  }

  async function remove(id) {
    const list = await all();
    const n = list.find(x => x.id === id);
    await save(list.filter(x => x.id !== id));
    return n?.image || '';
  }

  return { all, published, byClub, bySlug, upsert, remove };
}

// Página da notícia renderizada no servidor: o Google lê e o WhatsApp mostra a prévia
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = ms => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', dateStyle: 'long', timeStyle: 'short' }).format(new Date(ms));

export const isSubhead = t => t.length <= 70 && !t.includes('\n') && !/[.!?:;,…"”)]$/.test(t) && t.split(/\s+/).length <= 10;

// clubs: [{ slug, name, logo }] dos clubes marcados na matéria (links para a página do clube)
// Compartilhar: WhatsApp primeiro (principal canal no Norte); link simples, sem script de terceiros
export function shareBar(title, url) {
  const t = encodeURIComponent(title), u = encodeURIComponent(url), wa = encodeURIComponent(`${title}\n${url}`);
  return `<div class="share" aria-label="Compartilhar">
<span>Compartilhe</span>
<a class="wa" href="https://wa.me/?text=${wa}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>WhatsApp</a>
<a href="https://www.facebook.com/sharer/sharer.php?u=${u}" target="_blank" rel="noopener">Facebook</a>
<a href="https://x.com/intent/post?text=${t}&amp;url=${u}" target="_blank" rel="noopener">X</a>
<button type="button" data-url="${esc(url)}" onclick="navigator.clipboard&amp;&amp;navigator.clipboard.writeText(this.dataset.url).then(()=>{this.textContent='Link copiado'})">Copiar link</button>
</div>`;
}

export function articleHtml(n, origin, clubs = [], theme = null) {
  const url = `${origin}/noticia/${encodeURIComponent(n.slug)}`;
  const paras = n.body.split(/\n\s*\n/).map(p => {
    const t = p.trim();
    // Intertítulo: "## Texto" ou linha curta sozinha, sem pontuação final
    if (/^#{1,3}\s+/.test(t)) return `<h2>${esc(t.replace(/^#{1,3}\s+/, ''))}</h2>`;
    if (isSubhead(t)) return `<h2>${esc(t)}</h2>`;
    return `<p>${esc(t).replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
  const src = n.sourceName ? `<p class="fonte">Com informações de ${n.sourceUrl ? `<a href="${esc(n.sourceUrl)}" rel="nofollow noopener" target="_blank">${esc(n.sourceName)}</a>` : esc(n.sourceName)}.</p>` : '';
  const img = n.image ? `${origin}/img/${n.image}.jpg` : `${origin}/og.jpg`;
  const photo = n.image && !n.imageAuto
    ? `<figure class="cover"><img src="/img/${esc(n.image)}.jpg" width="1200" height="675" alt="">${n.imageCredit ? `<figcaption>Foto: ${esc(n.imageCredit)}</figcaption>` : ''}</figure>`
    // Sem foto: faixa com a cor e o escudo do clube da matéria
    : theme && /^#[0-9a-f]{6}$/i.test(theme.bg) ? `<div class="ahero" style="--club:${theme.bg}" aria-hidden="true">${/^(https:\/\/|\/(img|escudos)\/)/.test(theme.logo) ? `<img src="${esc(theme.logo)}" alt="" width="160" height="160">` : ''}</div>` : '';
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'NewsArticle', headline: n.title, description: n.summary, image: [img],
    datePublished: new Date(n.publishedAt).toISOString(), dateModified: new Date(n.updatedAt).toISOString(),
    publisher: { '@type': 'Organization', name: 'Arena Norte' }, mainEntityOfPage: url }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(n.title)} | Arena Norte</title>
<meta name="description" content="${esc(n.summary)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Arena Norte">
<meta property="og:title" content="${esc(n.title)}"><meta property="og:description" content="${esc(n.summary)}">
<meta property="og:url" content="${esc(url)}"><meta name="twitter:card" content="summary_large_image">
<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="${n.image ? 675 : 630}">
<script type="application/ld+json">${ld}</script>
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&family=Figtree:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css?v=${V}">
</head><body>
<header><div class="w top"><a class="logo hd" href="/" aria-label="Arena Norte, início">
<svg width="46" height="32" viewBox="-10 -10 166.4 115.1" aria-hidden="true"><rect x="-8" y="-8" width="162.4" height="111.1" rx="18" fill="#fff" stroke="#ff6a13" stroke-width="4"/><path fill="#064e43" d="M67.5 0L70.5 1.6L69.8 4.6L72.1 7.4L70.1 14.4L75.1 22.1L77.9 22.1L80.6 25.6L88.8 20.8L90.2 19.1L95.7 16.3L101.2 18L108.2 17.3L114.4 5.3L120 19.1L125.8 22.7L121.8 27.5L122.4 30.8L132.1 32.6L127.6 39.6L136 33.9L146.4 36.7L138.4 53.2L133.4 56.6L137.4 59.8L135.6 68.1L138.2 71.5L142.1 71.6L138.8 77.1L143.8 83.5L139.9 86.6L142.1 92.7L131.3 94.8L128 91.7L123.4 93.9L121.8 91.7L119.3 92.9L118.6 86.4L120.3 79.8L87.6 78.8L82.6 75.2L80.5 70.8L78.4 75.6L63.3 75.6L63.3 84.5L71.8 84.6L70.7 87.9L71.6 89.8L67.6 95.1L48.5 91.9L43.5 86.9L43.4 80.8L36.8 81.5L29.2 87.6L17.6 88.7L17.4 80.7L9.2 84.1L0 72.7L0.6 69.1L3 67L2.9 61.8L8.4 55.3L14.3 53.4L17.7 38.1L14 33.7L14 29.8L19 27.2L18.5 26.3L14.8 26.2L15.9 21.7L25.3 21.7L29.8 20.4L30.8 26L39.4 26.5L49.7 17.9L49.3 17.4L45.6 16.9L42.6 7.6L50.7 9.8Z"/></svg>
<span class="wm">arena<b>norte</b></span></a></div></header>
<main class="w art">
${n.tag ? `<span class="tag">${esc(n.tag)}</span>` : ''}
<h1 class="hd">${esc(n.title)}</h1>
<p class="lead">${esc(n.summary)}</p>
<p class="meta">Publicado em ${esc(when(n.publishedAt))}${n.updatedAt - n.publishedAt > 60e3 ? ` · atualizado em ${esc(when(n.updatedAt))}` : ''}</p>
${photo}
<div class="body">${paras}</div>
${src}
${shareBar(n.title, url)}
${clubs.length ? `<p class="chips">${clubs.map(c => `<a href="/clube/${esc(c.slug)}">${c.logo ? `<img src="${esc(c.logo)}" alt="" width="20" height="20" loading="lazy">` : ''}${esc(c.name)}</a>`).join('')}</p>` : ''}
<p><a class="back" href="/">← Placar e tabelas</a></p>
</main>
<footer><div class="w"><p class="src">Arena Norte · futebol da Região Norte · <a href="/sobre">Sobre</a> · <a href="/contato">Contato</a> · <a href="/anuncie">Anuncie</a> · <a href="/privacidade">Privacidade</a></p></div></footer>
</body></html>`;
}

// Miniatura da lista: foto da matéria; sem foto, cor e escudo do clube (ou a marca do Arena Norte)
const MAPSVG = '<svg viewBox="0 0 146.4 95.1" aria-hidden="true"><path fill="currentColor" d="M67.5 0L70.5 1.6L69.8 4.6L72.1 7.4L70.1 14.4L75.1 22.1L77.9 22.1L80.6 25.6L88.8 20.8L90.2 19.1L95.7 16.3L101.2 18L108.2 17.3L114.4 5.3L120 19.1L125.8 22.7L121.8 27.5L122.4 30.8L132.1 32.6L127.6 39.6L136 33.9L146.4 36.7L138.4 53.2L133.4 56.6L137.4 59.8L135.6 68.1L138.2 71.5L142.1 71.6L138.8 77.1L143.8 83.5L139.9 86.6L142.1 92.7L131.3 94.8L128 91.7L123.4 93.9L121.8 91.7L119.3 92.9L118.6 86.4L120.3 79.8L87.6 78.8L82.6 75.2L80.5 70.8L78.4 75.6L63.3 75.6L63.3 84.5L71.8 84.6L70.7 87.9L71.6 89.8L67.6 95.1L48.5 91.9L43.5 86.9L43.4 80.8L36.8 81.5L29.2 87.6L17.6 88.7L17.4 80.7L9.2 84.1L0 72.7L0.6 69.1L3 67L2.9 61.8L8.4 55.3L14.3 53.4L17.7 38.1L14 33.7L14 29.8L19 27.2L18.5 26.3L14.8 26.2L15.9 21.7L25.3 21.7L29.8 20.4L30.8 26L39.4 26.5L49.7 17.9L49.3 17.4L45.6 16.9L42.6 7.6L50.7 9.8Z"/></svg>';
export function thumbHtml(n, theme) {
  if (n.image && !n.imageAuto) return `<img src="/img/${esc(n.image)}.jpg" alt="" loading="lazy" width="1200" height="675">`;
  const bg = theme && /^#[0-9a-f]{6}$/i.test(theme.bg) ? theme.bg : '#064e43';
  const logo = theme && /^(https:\/\/|\/(img|escudos)\/)/.test(theme.logo || '') ? theme.logo : '';
  return `<span class="thumb" style="--club:${bg}">${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" width="96" height="96">` : MAPSVG}</span>`;
}

// Lista de todas as notícias publicadas (página /noticias), 20 por página
// themeOf(n): tema do clube da matéria (cor e escudo), para as matérias sem foto
export function listHtml(items, origin, page = 1, per = 20, themeOf = () => null) {
  const pages = Math.max(1, Math.ceil(items.length / per));
  const p = Math.min(Math.max(1, page), pages);
  const slice = items.slice((p - 1) * per, p * per);
  const day = ms => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(ms));
  const card = n => `<li><a href="/noticia/${encodeURIComponent(n.slug)}">
${thumbHtml(n, themeOf(n))}
<span>${n.tag ? `<span class="tag">${esc(n.tag)}</span>` : ''}<b>${esc(n.title)}</b>${n.summary ? `<span class="sum">${esc(n.summary)}</span>` : ''}<span class="meta">${esc(day(n.publishedAt))}</span></span></a></li>`;
  const nav = pages > 1 ? `<nav class="pager" aria-label="Páginas">${p > 1 ? `<a href="/noticias${p - 1 > 1 ? `?p=${p - 1}` : ''}">← Mais recentes</a>` : '<span></span>'}<span>Página ${p} de ${pages}</span>${p < pages ? `<a href="/noticias?p=${p + 1}">Mais antigas →</a>` : '<span></span>'}</nav>` : '';
  const url = `${origin}/noticias${p > 1 ? `?p=${p}` : ''}`;
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Notícias${p > 1 ? ` (página ${p})` : ''} | Arena Norte</title>
<meta name="description" content="Todas as notícias do Arena Norte sobre o futebol da Região Norte.">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&family=Figtree:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css?v=${V}">
</head><body>
<header><div class="w top"><a class="logo hd" href="/" aria-label="Arena Norte, início">
<svg width="46" height="32" viewBox="-10 -10 166.4 115.1" aria-hidden="true"><rect x="-8" y="-8" width="162.4" height="111.1" rx="18" fill="#fff" stroke="#ff6a13" stroke-width="4"/><path fill="#064e43" d="M67.5 0L70.5 1.6L69.8 4.6L72.1 7.4L70.1 14.4L75.1 22.1L77.9 22.1L80.6 25.6L88.8 20.8L90.2 19.1L95.7 16.3L101.2 18L108.2 17.3L114.4 5.3L120 19.1L125.8 22.7L121.8 27.5L122.4 30.8L132.1 32.6L127.6 39.6L136 33.9L146.4 36.7L138.4 53.2L133.4 56.6L137.4 59.8L135.6 68.1L138.2 71.5L142.1 71.6L138.8 77.1L143.8 83.5L139.9 86.6L142.1 92.7L131.3 94.8L128 91.7L123.4 93.9L121.8 91.7L119.3 92.9L118.6 86.4L120.3 79.8L87.6 78.8L82.6 75.2L80.5 70.8L78.4 75.6L63.3 75.6L63.3 84.5L71.8 84.6L70.7 87.9L71.6 89.8L67.6 95.1L48.5 91.9L43.5 86.9L43.4 80.8L36.8 81.5L29.2 87.6L17.6 88.7L17.4 80.7L9.2 84.1L0 72.7L0.6 69.1L3 67L2.9 61.8L8.4 55.3L14.3 53.4L17.7 38.1L14 33.7L14 29.8L19 27.2L18.5 26.3L14.8 26.2L15.9 21.7L25.3 21.7L29.8 20.4L30.8 26L39.4 26.5L49.7 17.9L49.3 17.4L45.6 16.9L42.6 7.6L50.7 9.8Z"/></svg>
<span class="wm">arena<b>norte</b></span></a></div></header>
<main class="w art list">
<h1 class="hd">Notícias</h1>
${slice.length ? `<ul class="alist">${slice.map(card).join('\n')}</ul>` : '<p class="meta">Nenhuma notícia publicada ainda.</p>'}
${nav}
<p><a class="back" href="/">← Placar e tabelas</a></p>
</main>
<footer><div class="w"><p class="src">Arena Norte · futebol da Região Norte · <a href="/sobre">Sobre</a> · <a href="/contato">Contato</a> · <a href="/anuncie">Anuncie</a> · <a href="/privacidade">Privacidade</a></p></div></footer>
</body></html>`;
}

// Esqueleto comum das páginas geradas no servidor (clubes)
export function pageHtml({ title, desc, url, image, body, ld }) {
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Arena Norte">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image)}">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&family=Figtree:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css?v=${V}">
</head><body>
<header><div class="w top"><a class="logo hd" href="/" aria-label="Arena Norte, início">
<svg width="46" height="32" viewBox="-10 -10 166.4 115.1" aria-hidden="true"><rect x="-8" y="-8" width="162.4" height="111.1" rx="18" fill="#fff" stroke="#ff6a13" stroke-width="4"/><path fill="#064e43" d="M67.5 0L70.5 1.6L69.8 4.6L72.1 7.4L70.1 14.4L75.1 22.1L77.9 22.1L80.6 25.6L88.8 20.8L90.2 19.1L95.7 16.3L101.2 18L108.2 17.3L114.4 5.3L120 19.1L125.8 22.7L121.8 27.5L122.4 30.8L132.1 32.6L127.6 39.6L136 33.9L146.4 36.7L138.4 53.2L133.4 56.6L137.4 59.8L135.6 68.1L138.2 71.5L142.1 71.6L138.8 77.1L143.8 83.5L139.9 86.6L142.1 92.7L131.3 94.8L128 91.7L123.4 93.9L121.8 91.7L119.3 92.9L118.6 86.4L120.3 79.8L87.6 78.8L82.6 75.2L80.5 70.8L78.4 75.6L63.3 75.6L63.3 84.5L71.8 84.6L70.7 87.9L71.6 89.8L67.6 95.1L48.5 91.9L43.5 86.9L43.4 80.8L36.8 81.5L29.2 87.6L17.6 88.7L17.4 80.7L9.2 84.1L0 72.7L0.6 69.1L3 67L2.9 61.8L8.4 55.3L14.3 53.4L17.7 38.1L14 33.7L14 29.8L19 27.2L18.5 26.3L14.8 26.2L15.9 21.7L25.3 21.7L29.8 20.4L30.8 26L39.4 26.5L49.7 17.9L49.3 17.4L45.6 16.9L42.6 7.6L50.7 9.8Z"/></svg>
<span class="wm">arena<b>norte</b></span></a></div></header>
${body}
<footer><div class="w"><p class="src">Arena Norte · futebol da Região Norte · <a href="/clubes">Clubes</a> · <a href="/ranking">Ranking CBF</a> · <a href="/sobre">Sobre</a> · <a href="/contato">Contato</a> · <a href="/anuncie">Anuncie</a> · <a href="/privacidade">Privacidade</a></p></div></footer>
</body></html>`;
}
export { esc };
