// Giro do Norte: manchetes de outros sites (só título + link + fonte). O leitor lê no site original.
// Nada de texto ou foto de terceiros é copiado.
import { createHash } from 'node:crypto';

// scope 'regional': o feed inteiro já é do esporte da região (aceita tudo, menos outros esportes)
// scope 'general': portal com tudo; só entra manchete com clube/competição do Norte
export const SOURCES = [
  { id: 'ge-pa', name: 'ge Pará', site: 'https://ge.globo.com/pa/', feeds: ['https://ge.globo.com/rss/ge/pa/'], uf: 'PA', scope: 'regional' },
  { id: 'ge-am', name: 'ge Amazonas', site: 'https://ge.globo.com/am/', feeds: ['https://ge.globo.com/rss/ge/am/'], uf: 'AM', scope: 'regional' },
  { id: 'ge-rr', name: 'ge Roraima', site: 'https://ge.globo.com/rr/', feeds: ['https://ge.globo.com/rss/ge/rr/'], uf: 'RR', scope: 'regional' },
  { id: 'ge-ac', name: 'ge Acre', site: 'https://ge.globo.com/ac/', feeds: ['https://ge.globo.com/rss/ge/ac/'], uf: 'AC', scope: 'regional' },
  { id: 'ge-ap', name: 'ge Amapá', site: 'https://ge.globo.com/ap/', feeds: ['https://ge.globo.com/rss/ge/ap/'], uf: 'AP', scope: 'regional' },
  { id: 'ge-ro', name: 'ge Rondônia', site: 'https://ge.globo.com/ro/', feeds: ['https://ge.globo.com/rss/ge/ro/'], uf: 'RO', scope: 'regional' },
  { id: 'ge-to', name: 'ge Tocantins', site: 'https://ge.globo.com/to/', feeds: ['https://ge.globo.com/rss/ge/to/'], uf: 'TO', scope: 'regional' },
  { id: 'oliberal', name: 'O Liberal', site: 'https://www.oliberal.com/esportes', feeds: ['https://www.oliberal.com/rss'], uf: 'PA', scope: 'general' },
  // portais gerais: tenta primeiro o feed só de esportes (categoria), depois o geral
  { id: 'dol', name: 'Diário do Pará', site: 'https://diariodopara.com.br/bola/', feeds: ['https://diariodopara.com.br/bola/feed/', 'https://diariodopara.com.br/category/bola/feed/', 'https://diariodopara.com.br/feed/'], uf: 'PA', scope: 'general' },
  { id: 'acritica', name: 'A Crítica', site: 'https://www.acritica.com/esportes', feeds: ['https://www.acritica.com/esportes/feed', 'https://www.acritica.com/category/esportes/feed', 'https://www.acritica.com/feed'], uf: 'AM', scope: 'general' },
  { id: 'portalamazonia', name: 'Portal Amazônia', site: 'https://portalamazonia.com/', feeds: ['https://portalamazonia.com/esportes/feed', 'https://portalamazonia.com/category/esportes/feed', 'https://portalamazonia.com/feed'], uf: 'AM', scope: 'general' },
  // Fora por enquanto (testado em 08/12): Rede Onda Digital e Clube do Remo bloqueiam leitura (403);
  // Paysandu, Manaus FC e Amazonas FC sem feed. O ge já cobre esses clubes.
];

// Termos que identificam o futebol do Norte. "forte": basta aparecer. "fraco": precisa de palavra de futebol junto.
const T = (re, uf) => ({ re: new RegExp(`(^|[^\\p{L}])(${re})(?![\\p{L}])`, 'iu'), uf });
const STRONG = [
  T('clube do remo|le[aã]o azul|paysandu|pap[aã]o da curuzu|re-?pa|rexpa|tuna luso|[áa]guia de marab[áa]|paraz[aã]o|campeonato paraense|bragantino-pa|capit[aã]o po[çc]o', 'PA'),
  T('manaus fc|amazonas fc|onça-pintada|fast clube|princesa do solim[õo]es|manauara ec|bar[eé]z[aã]o|campeonato amazonense|arena da amaz[ôo]nia|parintins fc', 'AM'),
  T('campeonato roraimense|monte roraima|s[aã]o raimundo-rr', 'RR'),
  T('campeonato acreano|galvez|humait[áa]-ac|rio branco-ac|independ[êe]ncia-ac', 'AC'),
  T('campeonato amapaense|trem-ap|ypiranga-ap|santana-ap|orat[óo]rio-ap', 'AP'),
  T('campeonato rondoniense|ji-paran[áa] fc|porto velho ec|guapor[ée]|uni[aã]o cacoalense', 'RO'),
  T('campeonato tocantinense|tocantin[óo]polis|interporto|araguaína fc|capital-to', 'TO'),
  T('copa verde|copa norte', ''),
];
const WEAK = [
  T('remo|tuna|cameta|camet[áa]|castanhal|s[aã]o francisco', 'PA'),
  T('nacional|s[aã]o raimundo|manauara|fast', 'AM'),
  T('bar[eé]', 'RR'),
  T('rio branco|humait[áa]|independ[êe]ncia', 'AC'),
  T('trem|ypiranga|santana', 'AP'),
  T('porto velho|ji-paran[áa]', 'RO'),
  T('palmas|aragua[íi]na', 'TO'),
];
const FOOTBALL = /futebol|gol|jogo|partida|t[ée]cnico|treinador|elenco|contrat|refor[çc]o|estadual|s[ée]rie [a-d]|copa|campeonato|cl[áa]ssico|rodada|tabela|escala[çc]|venc[ei]|empat|derrot|atacante|zagueiro|meia|goleiro|volante|lateral|torcida|est[áa]dio|mangueir[aã]o|baen[aã]o|curuzu|colina|sub-\d+/i;
// Fora do Giro: outros esportes, futsal e base abaixo do sub-17 (decisão editorial; ajuste aqui)
const OTHER_SPORT = /v[ôo]lei|basquete|canoagem|nata[çc][aã]o|jud[ôo]|\bmma\b|\bufc\b|t[êe]nis|atletismo|handebol|surfe|skate|ciclismo|f[óo]rmula 1|\bf1\b|boxe|xadrez|jiu-?j[íi]tsu|kickboxing|\bk-?1\b|cintur[ãa]o|automobilismo|kart|artes marciais|muay thai|carat[êe]|karat[êe]|taekwondo|maratona|corrida de rua|beach tennis|futev[ôo]lei|futebol de areia|beach soccer|e-?sports|lutador|futsal|sub-(?:7|8|9|10|11|12|13|14|15)\b/i;

export function classify(title, src) {
  const t = String(title || '');
  if (OTHER_SPORT.test(t) && !STRONG.some(k => k.re.test(t))) return null;
  const strong = STRONG.find(k => k.re.test(t));
  if (src.scope === 'regional') return { uf: strong?.uf || src.uf };
  if (strong) return { uf: strong.uf || src.uf };
  const weak = WEAK.find(k => k.re.test(t));
  if (weak && FOOTBALL.test(t)) return { uf: weak.uf || src.uf };
  return null;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e.toLowerCase()] ?? m))
  .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };

// RSS 2.0 e Atom
export function parseFeed(xml) {
  const blocks = String(xml).match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.map(b => {
    let link = decode(tag(b, 'link'));
    if (!link) link = (b.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)/i) || b.match(/<link[^>]*href=["']([^"']+)/i) || [])[1] || '';
    if (!link) link = decode(tag(b, 'guid'));
    const date = decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'));
    const ts = Date.parse(date);
    return { title: decode(tag(b, 'title')).slice(0, 200), link: link.trim(), ts: Number.isFinite(ts) ? ts : 0 };
  }).filter(i => i.title && /^https?:\/\//i.test(i.link));
}

// Procura o endereço do feed na página inicial (<link rel="alternate" type="application/rss+xml">)
export function discoverFeed(html, base) {
  const links = String(html).match(/<link[^>]+>/gi) || [];
  for (const l of links) {
    if (!/application\/(rss|atom)\+xml/i.test(l)) continue;
    const href = (l.match(/href=["']([^"']+)/i) || [])[1];
    if (href) try { return new URL(href.replace(/&amp;/g, '&'), base).href; } catch {}
  }
  return '';
}

const idOf = link => createHash('sha1').update(link).digest('hex').slice(0, 12);
const MAX_AGE = 7 * 86400e3, STALE = 20 * 60e3, TIMEOUT = 4000, BUDGET = 8000; // funções comuns do Netlify param em 10 s

export function createFeeds({ store, fetchImpl = fetch, now = () => Date.now(), sources = SOURCES, userAgent = 'ArenaNorteBot/1.0 (agregador de manchetes; link para a fonte)' }) {
  const mem = new Map();
  const get = async (k, d) => { if (!store) return mem.get(k) ?? d; try { return (await store.get(k, { type: 'json' })) ?? d; } catch { return d; } };
  const set = async (k, v) => { if (store) await store.setJSON(k, v); else mem.set(k, v); };

  let deadline = Infinity;
  async function grab(url) {
    const left = Math.min(TIMEOUT, deadline - Date.now());
    if (left < 300) throw new Error('sem tempo nesta rodada');
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), left);
    try {
      const r = await fetchImpl(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': userAgent, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.5' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'tempo esgotado' : e.message || 'falha'); }
    finally { clearTimeout(t); }
  }

  async function readSource(src, known) {
    const tried = [];
    for (const url of [known, ...(src.feeds || [src.feed])].filter((u, i, a) => u && a.indexOf(u) === i)) {
      try { const items = parseFeed(await grab(url)); if (items.length) return { url, items }; tried.push(`${url}: sem itens`); }
      catch (e) { tried.push(`${url}: ${e.message}`); }
    }
    // último recurso: descobre o feed pela página inicial
    try {
      const found = discoverFeed(await grab(src.site), src.site);
      if (found && !tried.some(t => t.startsWith(found))) {
        const items = parseFeed(await grab(found));
        if (items.length) return { url: found, items };
        tried.push(`${found}: sem itens`);
      } else if (!found) tried.push(`${src.site}: sem feed anunciado`);
    } catch (e) { tried.push(`${src.site}: ${e.message}`); }
    throw new Error(tried.join(' | '));
  }

  async function refresh() {
    const t = now();
    deadline = Date.now() + BUDGET;
    const meta = await get('feedmeta', {});
    const old = await get('feed', { at: 0, items: [] });
    const srcById = new Map(sources.map(x => [x.id, x]));
    // reaplica o filtro atual nas manchetes guardadas (regra nova vale para as antigas)
    const byId = new Map(old.items.filter(i => t - i.ts < MAX_AGE && srcById.has(i.sourceId) && classify(i.title, srcById.get(i.sourceId))).map(i => [i.id, i]));
    await Promise.all(sources.map(async src => {
      try {
        const cfg = (src.feeds || [src.feed]).join(' ');
        // endereço já descoberto só vale se a lista de feeds da fonte não mudou
        const { url, items } = await readSource(src, meta[src.id]?.cfg === cfg ? meta[src.id].url : '');
        let kept = 0;
        for (const it of items) {
          const c = classify(it.title, src);
          if (!c) continue;
          const ts = it.ts && it.ts <= t + 3600e3 ? it.ts : t;
          if (t - ts > MAX_AGE) continue;
          const id = idOf(it.link);
          if (!byId.has(id)) byId.set(id, { id, title: it.title, link: it.link, ts, source: src.name, sourceId: src.id, uf: c.uf, club: !!src.club });
          kept++;
        }
        meta[src.id] = { ok: true, url, cfg, count: items.length, kept, at: t };
      } catch (e) {
        meta[src.id] = { ...meta[src.id], ok: false, err: String(e.message).slice(0, 400), at: t };
      }
    }));
    // mesma manchete em dois sites: fica a primeira
    const seen = new Set();
    const items = [...byId.values()].sort((a, b) => b.ts - a.ts).filter(i => {
      const k = i.title.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
      if (seen.has(k)) return false; seen.add(k); return true;
    }).slice(0, 300);
    const data = { at: t, items };
    await set('feed', data); await set('feedmeta', meta);
    return data;
  }

  let running = null;
  async function current({ force = false } = {}) {
    const data = await get('feed', { at: 0, items: [] });
    if (!force && now() - data.at < STALE) return data;
    running ||= refresh().finally(() => { running = null; });
    return running;
  }

  async function hidden() { return new Set(await get('feedhide', [])); }
  async function setHidden(id, hide) {
    if (!/^[a-f0-9]{12}$/.test(String(id))) return;
    const h = await hidden();
    if (hide) h.add(id); else h.delete(id);
    await set('feedhide', [...h].slice(-1000));
  }

  async function list({ uf, limit = 40 } = {}) {
    const [data, h] = await Promise.all([current(), hidden()]);
    // filtro aplicado também na leitura: mudança de regra vale na hora, sem esperar a próxima busca
    const ok = i => { const src = sources.find(x => x.id === i.sourceId); return src && classify(i.title, src); };
    return { at: data.at, items: data.items.filter(i => !h.has(i.id) && (!uf || i.uf === uf) && ok(i)).slice(0, limit) };
  }
  async function admin({ force = false } = {}) {
    const [data, h, meta] = [await current({ force }), await hidden(), await get('feedmeta', {})];
    return {
      at: data.at, items: data.items.slice(0, 150).map(i => ({ ...i, hidden: h.has(i.id) })),
      sources: sources.map(s => ({ id: s.id, name: s.name, site: s.site, ...(meta[s.id] || { ok: null }) })),
    };
  }
  return { refresh, current, list, admin, setHidden };
}
