{
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = ms => ms ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)) : '';
let pw = '';
try { pw = sessionStorage.getItem('an_pw') || ''; } catch {}

async function call(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pw, ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.detail || j.error || 'erro'), { status: r.status, code: j.error });
  return j;
}
const msg = (el, text, kind = '') => { el.textContent = text; el.className = 'msg ' + kind; };
const ERR = { no_ai_key: 'IA desligada: falta a variável ANTHROPIC_API_KEY no Netlify.', ai_auth: 'A chave da IA foi recusada. Confira ANTHROPIC_API_KEY no Netlify.', ai_rate_limit: 'Limite da IA atingido. Tente em 1 minuto.', ai_api: 'A IA não respondeu. Tente de novo.', ai_refused: 'A IA recusou este material. Escreva manualmente.', ai_truncated: 'O texto saiu incompleto. Tente com um material menor.', ai_bad_output: 'A IA devolveu um formato inválido. Tente de novo.', fetch_failed: 'Não consegui abrir o link. Cole o texto da notícia no campo de texto.', unauthorized: 'Senha incorreta.', no_admin_password: 'Senha do editor não configurada no Netlify (variável ADMIN_PASSWORD, mínimo 8 caracteres).', rate_limit: 'Limite de consultas da API por minuto. Tente em 1 minuto.' };

// ---------- login ----------
async function enter() {
  try {
    await call('/api/admin/login', { method: 'POST' });
    try { sessionStorage.setItem('an_pw', pw); } catch {}
    $('login').hidden = true; $('app').hidden = false; $('logout').hidden = false;
    loadList(); loadComps(); aiStatus(); loadClubs(); fill(null);
  } catch (e) {
    pw = '';
    try { sessionStorage.removeItem('an_pw'); } catch {}
    msg($('lmsg'), ERR[e.code] || 'Não foi possível entrar.', 'err');
  }
}
$('login').addEventListener('submit', e => { e.preventDefault(); pw = $('pw').value; enter(); });
$('logout').addEventListener('click', () => { try { sessionStorage.removeItem('an_pw'); } catch {} location.reload(); });

// ---------- abas ----------
document.querySelector('.tabs2').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('.tabs2 button').forEach(t => t.setAttribute('aria-selected', t === b));
  $('pn').hidden = b.dataset.t !== 'n'; $('pc').hidden = b.dataset.t !== 'c'; $('pg').hidden = b.dataset.t !== 'g'; $('pk').hidden = b.dataset.t !== 'k'; $('pr').hidden = b.dataset.t !== 'r';
  if (b.dataset.t === 'k') loadClubs();
  if (b.dataset.t === 'r' && !rLoaded) loadRanking();
  if (b.dataset.t === 'g' && !gLoaded) loadGiro();
});

// ---------- notícias ----------
let items = [];
async function loadList() {
  try { items = (await call('/api/admin/news')).news.sort((a, b) => b.updatedAt - a.updatedAt); }
  catch (e) { $('nlist').innerHTML = `<li class="empty2">${esc(ERR[e.code] || 'Erro ao carregar.')}</li>`; return; }
  $('nlist').innerHTML = items.length ? items.map(n => `<li>
      <b data-e="${esc(n.id)}">${esc(n.title)}</b>
      <span class="st ${n.status === 'published' ? 'pub' : 'dr'}">${n.status === 'published' ? 'Publicada' : 'Rascunho'}</span>
      <span class="acts"><span class="hint">${esc(when(n.publishedAt || n.updatedAt))}</span>
      ${n.status === 'published' ? `<a href="/noticia/${encodeURIComponent(n.slug)}" target="_blank" rel="noopener">Ver</a><button data-c="${esc(n.slug)}">Copiar link</button>` : ''}
      <button class="del" data-d="${esc(n.id)}">Excluir</button></span></li>`).join('')
    : '<li class="empty2">Nenhuma notícia ainda. Escreva a primeira ao lado.</li>';
}
function fill(n) {
  $('nid').value = n?.id || ''; $('ntitle').value = n?.title || ''; $('ntag').value = n?.tag || '';
  $('nsrc').value = n?.sourceName || ''; $('nurl').value = n?.sourceUrl || ''; $('nsum').value = n?.summary || ''; $('nbody').value = n?.body || '';
  $('ftitle').textContent = n ? 'Editar notícia' : 'Nova notícia';
  msg($('nmsg'), '');
  cov = { photo: null, image: n?.image || '', auto: !n?.image || !!n?.imageAuto };
  $('ncred').value = n?.imageCredit || ''; $('cfile').value = '';
  setCrest(n?.coverLeague, n?.coverTeam);
  showCover();
  clubTouched = !!n; setClubs(n?.clubs || []);
}
$('new').addEventListener('click', () => { fill(null); $('ntitle').focus(); });
$('nlist').addEventListener('click', async e => {
  const ed = e.target.closest('[data-e]'), del = e.target.closest('[data-d]'), cp = e.target.closest('[data-c]');
  if (ed) { fill(items.find(n => n.id === ed.dataset.e)); $('ntitle').focus(); }
  if (cp) {
    try { await navigator.clipboard.writeText(location.origin + '/noticia/' + cp.dataset.c); cp.textContent = 'Copiado'; }
    catch { cp.textContent = location.origin + '/noticia/' + cp.dataset.c; }
  }
  if (del) {
    if (del.dataset.ok !== '1') { del.dataset.ok = '1'; del.textContent = 'Confirmar exclusão'; return; }
    await call('/api/admin/news?id=' + encodeURIComponent(del.dataset.d), { method: 'DELETE' });
    if ($('nid').value === del.dataset.d) fill(null);
    loadList();
  }
});
$('nform').addEventListener('submit', async e => {
  e.preventDefault();
  const status = e.submitter?.dataset.s || 'draft';
  const btns = $('nform').querySelectorAll('button'); btns.forEach(b => b.disabled = true);
  try {
    if (!cov.auto && !$('ncred').value.trim()) throw Object.assign(new Error('Informe o crédito da foto.'), { code: 'invalid' });
    if ($('ntitle').value.trim().length < 8) throw Object.assign(new Error('Título muito curto.'), { code: 'invalid' });
    msg($('nmsg'), 'Salvando…');
    let image = cov.image;
    if (cov.photo) image = await upload(cov.photo);
    else if (cov.auto) image = await upload(await renderAuto());
    const { item } = await call('/api/admin/news', { method: 'POST', body: JSON.stringify({
      id: $('nid').value || undefined, title: $('ntitle').value, tag: $('ntag').value, sourceName: $('nsrc').value,
      sourceUrl: $('nurl').value, summary: $('nsum').value, body: $('nbody').value, status,
      image, imageAuto: cov.auto, imageCredit: $('ncred').value, coverLeague: $('clg2').value, coverTeam: $('cteam').value, clubs: getClubs() }) });
    cov = { photo: null, image: item.image, auto: item.imageAuto || !item.image };
    $('nid').value = item.id; $('ftitle').textContent = 'Editar notícia'; showCover();
    msg($('nmsg'), status === 'published' ? 'Publicada. Aparece na página inicial em até 1 minuto.' : 'Rascunho salvo.', 'ok');
    loadList();
  } catch (err) {
    msg($('nmsg'), err.code === 'invalid' ? err.message : (ERR[err.code] || 'Não foi possível salvar.'), 'err');
  } finally { btns.forEach(b => b.disabled = false); }
});

// ---------- capa ----------
let cov = { photo: null, image: '', auto: true }, crestImg = null, crestFor = '', previewUrl = '';
const W = 1200, H = 675;
const canvasBlob = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q));

async function upload(blob) {
  const r = await fetch('/api/admin/image', { method: 'POST', headers: { authorization: 'Bearer ' + pw, 'content-type': 'image/jpeg' }, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.detail || 'Falha ao enviar a imagem.'), { code: j.error === 'invalid' ? 'invalid' : j.error });
  return j.id;
}

// Foto do editor: recorta no centro em 16:9 e reduz para ~150–400 KB
async function toJpeg(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw Object.assign(new Error('Formato não suportado. Envie JPG, PNG ou WebP.'), { code: 'invalid' }); }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const s = Math.max(W / bmp.width, H / bmp.height), w = bmp.width * s, h = bmp.height * s;
  c.getContext('2d').drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
  let q = 0.82, b;
  do { b = await canvasBlob(c, q); q -= 0.1; } while (b.size > 450e3 && q > 0.4);
  return { blob: b, small: bmp.width < 900 };
}

async function loadCrest(id) {
  if (!id) return null;
  if (crestFor === id) return crestImg;
  try {
    const r = await fetch('/api/admin/logo?id=' + id, { headers: { authorization: 'Bearer ' + pw } });
    crestImg = r.ok ? await createImageBitmap(await r.blob()) : null;
  } catch { crestImg = null; }
  crestFor = id;
  return crestImg;
}

function wrap(x, text, max) {
  const words = text.split(/\s+/), lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (x.measureText(t).width > max && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

// Capa automática: título + etiqueta + escudo, nas cores do Arena Norte
async function renderAuto() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  try { await Promise.all([document.fonts.load('700 80px "Barlow Condensed"'), document.fonts.load('700 26px Inter')]); } catch {}
  const crest = await loadCrest($('cteam').value);
  x.fillStyle = '#064e43'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#043a32'; x.beginPath(); x.moveTo(W * 0.64, 0); x.lineTo(W, 0); x.lineTo(W, H); x.lineTo(W * 0.5, H); x.fill();
  x.fillStyle = '#ff6a13'; x.fillRect(0, H - 14, W, 14);
  // marca
  x.save(); x.translate(72, 56); x.scale(1.7, 1.7);
  x.fillStyle = '#fff'; x.beginPath(); x.arc(15, 15, 14, 0, 7); x.fill();
  x.strokeStyle = '#064e43'; x.lineWidth = 3; x.lineCap = 'round'; x.stroke(new Path2D('M3 18c5-3 9 3 14 0s8-4 10-2'));
  x.fillStyle = '#ff6a13'; x.beginPath(); x.arc(15, 10, 4, 0, 7); x.fill();
  x.restore();
  x.font = '700 46px "Barlow Condensed", Inter, sans-serif'; x.textBaseline = 'middle';
  x.fillStyle = '#fff'; x.fillText('Arena', 136, 82);
  x.fillStyle = '#ff6a13'; x.fillText('Norte', 136 + x.measureText('Arena ').width, 82);
  // escudo
  if (crest) {
    const box = 330, s = Math.min(box / crest.width, box / crest.height), w = crest.width * s, h = crest.height * s;
    x.fillStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.arc(W - 240, H / 2, 215, 0, 7); x.fill();
    x.drawImage(crest, W - 240 - w / 2, H / 2 - h / 2, w, h);
  }
  // etiqueta e título
  const maxW = crest ? 700 : 1040;
  let y = 190;
  const tag = $('ntag').value.trim().toUpperCase();
  x.textBaseline = 'alphabetic';
  if (tag) { x.font = '700 28px Inter, sans-serif'; x.fillStyle = '#ff6a13'; x.fillText(tag, 72, y); y += 24; }
  const title = $('ntitle').value.trim() || 'Título da notícia';
  let size = 96, lines;
  do { x.font = `700 ${size}px "Barlow Condensed", Inter, sans-serif`; lines = wrap(x, title, maxW); size -= 4; } while (lines.length > 4 && size > 50);
  if (lines.length > 4) { lines = lines.slice(0, 4); lines[3] = lines[3].replace(/\s*\S*$/, '') + '…'; }
  size += 4;
  x.fillStyle = '#fff';
  lines.forEach((l, i) => x.fillText(l, 72, y + size * (i + 1) * 1.0));
  x.font = '500 24px Inter, sans-serif'; x.fillStyle = '#b9ccc6';
  x.fillText('Futebol da Região Norte', 72, H - 50);
  return canvasBlob(c, 0.86);
}

let tPrev;
async function showCover() {
  $('crm').hidden = cov.auto;
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
  if (cov.photo) { previewUrl = URL.createObjectURL(cov.photo); $('cprev').src = previewUrl; return; }
  if (!cov.auto && cov.image) { $('cprev').src = '/img/' + cov.image + '.jpg'; $('cstate').textContent = 'Foto enviada.'; return; }
  $('cstate').textContent = 'Sem foto: capa automática (atualiza ao salvar).';
  previewUrl = URL.createObjectURL(await renderAuto()); $('cprev').src = previewUrl;
}
const refreshAuto = () => { if (!cov.auto) return; clearTimeout(tPrev); tPrev = setTimeout(showCover, 400); };
$('ntitle').addEventListener('input', refreshAuto);
$('ntag').addEventListener('input', refreshAuto);
$('cfile').addEventListener('change', async () => {
  const f = $('cfile').files[0]; if (!f) return;
  try {
    const { blob, small } = await toJpeg(f);
    cov.photo = blob; cov.auto = false;
    $('cstate').textContent = (small ? 'Foto pequena: pode ficar borrada. ' : 'Foto pronta. ') + 'Informe o crédito e salve.';
    showCover(); $('ncred').focus();
  } catch (e) { msg($('nmsg'), e.message, 'err'); }
});
$('crm').addEventListener('click', () => { cov.photo = null; cov.auto = true; $('cfile').value = ''; $('ncred').value = ''; showCover(); });

async function setCrest(league, team) {
  $('clg2').value = league ? String(league) : '';
  await loadCrestTeams(team);
}
async function loadCrestTeams(team) {
  const lg = $('clg2').value;
  $('cteam').hidden = !lg;
  if (!lg) { $('cteam').innerHTML = ''; return refreshAuto(); }
  try {
    const t = await call('/api/admin/teams?league=' + lg);
    $('cteam').innerHTML = '<option value="">Escolha o clube</option>' + t.teams.map(x => `<option value="${esc(x.id)}">${esc(x.name || x.apiName)}</option>`).join('');
    if (team) $('cteam').value = String(team);
  } catch (e) { $('cteam').innerHTML = `<option value="">${esc(ERR[e.code] || 'Erro ao carregar clubes')}</option>`; }
  refreshAuto();
}
$('clg2').addEventListener('change', () => loadCrestTeams());
$('cteam').addEventListener('change', refreshAuto);

// ---------- giro do norte ----------
let gLoaded = false;
async function loadGiro(force) {
  gLoaded = true;
  $('ginfo').textContent = force ? 'Buscando nas fontes… (até 10 s)' : 'Carregando…';
  try {
    const d = await call('/api/admin/feed' + (force ? '?refresh=1' : ''));
    const ok = d.sources.filter(s => s.ok).length;
    $('ginfo').textContent = `${ok} de ${d.sources.length} fontes funcionando · ${d.items.length} manchetes · atualizado ${when(d.at)}`;
    $('gsrc').innerHTML = d.sources.map(s => `<li><span class="dot ${s.ok ? 'ok' : s.ok === false ? 'bad' : ''}"></span>
      <span><b>${esc(s.name)}</b> <span class="hint">${s.ok ? `${s.kept} de ${s.count} itens aproveitados` : s.ok === false ? 'sem feed' : 'ainda não testada'}</span></span>
      ${s.ok === false && s.err ? `<span class="err">${esc(s.err)}</span>` : ''}</li>`).join('');
    $('gitems').innerHTML = d.items.length ? d.items.map(i => `<li class="${i.hidden ? 'off' : ''}">
      <b><a href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.title)}</a></b>
      <span class="st ${i.hidden ? 'dr' : 'pub'}">${i.hidden ? 'Oculta' : esc(i.uf || '—')}</span>
      <span class="acts"><span class="hint">${esc(i.source)} · ${esc(when(i.ts))}</span><button data-h="${esc(i.id)}" data-v="${i.hidden ? '0' : '1'}">${i.hidden ? 'Mostrar' : 'Ocultar'}</button></span></li>`).join('')
      : '<li class="empty2">Nenhuma manchete ainda.</li>';
  } catch (e) { $('ginfo').textContent = ERR[e.code] || 'Erro ao carregar.'; }
}
$('grefresh').addEventListener('click', () => loadGiro(true));
$('gitems').addEventListener('click', async e => {
  const b = e.target.closest('[data-h]'); if (!b) return;
  b.disabled = true;
  try { await call('/api/admin/feed', { method: 'POST', body: JSON.stringify({ id: b.dataset.h, hidden: b.dataset.v === '1' }) }); loadGiro(); }
  catch { b.disabled = false; }
});

// ---------- rascunho com IA ----------
async function aiStatus() {
  try { const { ready } = await call('/api/admin/draft'); $('aoff').hidden = ready; $('agen').disabled = !ready; } catch {}
}
const wait = ms => new Promise(r => setTimeout(r, ms));
$('agen').addEventListener('click', async () => {
  const text = $('atext').value.trim(), url = $('aurl').value.trim();
  if (text.length < 80 && !url) return msg($('amsg'), 'Cole o link ou o texto da notícia de referência.', 'err');
  const id = (crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 32);
  $('agen').disabled = true; $('ainfo').hidden = true;
  msg($('amsg'), 'Gerando rascunho…');
  try {
    const r = await fetch('/.netlify/functions/draft-background', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pw },
      body: JSON.stringify({ id, text, sourceUrl: url, sourceName: $('asrc').value, league: $('alg').value || undefined, angle: $('aangle').value }) });
    if (r.status === 404) throw Object.assign(new Error(), { text: 'Função de rascunho não encontrada neste deploy.' });
    const t0 = Date.now();
    for (;;) {
      await wait(3000);
      const j = await call('/api/admin/draft?id=' + id);
      if (j.status === 'done') { useDraft(j); break; }
      if (j.status === 'error') throw Object.assign(new Error(), { code: j.error });
      const s = Math.round((Date.now() - t0) / 1000);
      if (j.status === 'pending' && s > 30) throw Object.assign(new Error(), { text: 'A tarefa não iniciou. O plano do Netlify pode não incluir funções em segundo plano.' });
      if (s > 240) throw Object.assign(new Error(), { text: 'Demorou demais. Tente de novo.' });
      msg($('amsg'), `Gerando rascunho… ${s} s`);
    }
  } catch (e) { msg($('amsg'), e.text || ERR[e.code] || 'Não foi possível gerar o rascunho.', 'err'); }
  finally { $('agen').disabled = false; }
});
function useDraft({ result: d, usedTable }) {
  fill(null);
  $('ntitle').value = d.title; $('ntag').value = d.tag; $('nsum').value = d.summary; $('nbody').value = d.body;
  $('nsrc').value = d.sourceName; $('nurl').value = d.sourceUrl;
  $('ftitle').textContent = 'Nova notícia (rascunho da IA)'; refreshAuto();
  const li = a => a.map(x => `<li>${esc(x)}</li>`).join('');
  $('ainfo').innerHTML = `<p class="hint">Confira cada fato abaixo contra a fonte antes de publicar.${usedTable ? ' A tabela do site foi usada como contexto.' : ''}</p>
    <h3>Fatos usados</h3><ul>${li(d.facts)}</ul>${d.check.length ? `<h3>Conferir antes de publicar</h3><ul class="warn">${li(d.check)}</ul>` : ''}`;
  $('ainfo').hidden = false;
  msg($('amsg'), 'Rascunho preenchido no formulário abaixo. Revise, ajuste e só então publique.', 'ok');
  $('nform').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- correções ----------
let fixes = { names: {}, groups: {} }, cur = null;
async function loadComps() {
  try {
    const [{ competitions }, f] = await Promise.all([fetch('/api/competitions').then(r => r.json()), call('/api/admin/fixes')]);
    fixes = f;
    const states = competitions.filter(c => c.kind === 'state');
    $('alg').innerHTML = '<option value="">Nenhuma</option>' + competitions.map(c => `<option value="${esc(c.id)}">${esc(c.name.replace('Serie', 'Série'))}${c.uf ? ` (${esc(c.uf)})` : ''}</option>`).join('');
    $('clg2').innerHTML = '<option value="">Sem escudo</option>' + states.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.uf)})</option>`).join('');
    $('rlg').innerHTML = '<option value="">Escolha</option>' + competitions.map(c => `<option value="${esc(c.id)}">${esc(c.name.replace('Serie', 'Série'))}${c.uf ? ` (${esc(c.uf)})` : ''}</option>`).join('');
    $('clg').innerHTML = states.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.uf)})</option>`).join('');
    loadTeams();
  } catch (e) { msg($('cmsg'), ERR[e.code] || 'Erro ao carregar competições.', 'err'); }
}
async function loadTeams() {
  $('ctb').innerHTML = '<tr><td colspan="4" class="empty2">Carregando…</td></tr>';
  try { cur = await call('/api/admin/teams?league=' + $('clg').value); }
  catch (e) { $('ctb').innerHTML = `<tr><td colspan="4" class="empty2">${esc(ERR[e.code] || 'Erro ao carregar times.')}</td></tr>`; return; }
  const groupOf = {};
  for (const [g, ids] of Object.entries(cur.groups || {})) for (const id of ids) groupOf[id] = g.replace(/^Grupo /, '');
  $('cinfo').textContent = `Temporada ${cur.season} · ${cur.teams.length} times`;
  $('ctb').innerHTML = cur.teams.length ? cur.teams.map(t => `<tr>
      <td>${t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy">` : ''}</td>
      <td>${esc(t.apiName)}</td>
      <td><input data-n="${esc(t.id)}" value="${esc(t.name)}" maxlength="60" aria-label="Nome corrigido de ${esc(t.apiName)}"></td>
      <td><input data-g="${esc(t.id)}" value="${esc(groupOf[t.id] || '')}" maxlength="3" aria-label="Grupo de ${esc(t.apiName)}"></td></tr>`).join('')
    : '<tr><td colspan="4" class="empty2">Nenhum jogo encontrado nesta temporada.</td></tr>';
}
$('clg').addEventListener('change', loadTeams);
$('csave').addEventListener('click', async () => {
  if (!cur) return;
  const names = { ...fixes.names };
  document.querySelectorAll('[data-n]').forEach(i => { const v = i.value.trim(); if (v) names[i.dataset.n] = v; else delete names[i.dataset.n]; });
  const def = {};
  document.querySelectorAll('[data-g]').forEach(i => { const g = i.value.trim().toUpperCase(); if (g) (def['Grupo ' + g] ||= []).push(Number(i.dataset.g)); });
  const groups = { ...fixes.groups, [cur.comp.id]: { ...(fixes.groups[cur.comp.id] || {}), [cur.season]: def } };
  $('csave').disabled = true;
  try {
    fixes = await call('/api/admin/fixes', { method: 'POST', body: JSON.stringify({ names, groups }) });
    msg($('cmsg'), 'Correções salvas. A tabela pública atualiza em até 5 minutos.', 'ok');
  } catch (e) { msg($('cmsg'), ERR[e.code] || 'Não foi possível salvar.', 'err'); }
  finally { $('csave').disabled = false; }
});

// ---------- clubes ----------
let clubs = [], clubTouched = false;
const words = s => ' ' + String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// mesma regra do Giro: apelido forte vale sempre; apelido do estado também vale na matéria (o editor confere)
const suggest = title => { const t = words(title); return clubs.filter(c => !c.hidden && [...c.strong, ...c.weak].some(a => words(a).trim() && t.includes(words(a)))).map(c => c.id); };
const getClubs = () => [...document.querySelectorAll('#nclubs input:checked')].map(i => Number(i.value));
function setClubs(ids) { document.querySelectorAll('#nclubs input').forEach(i => { i.checked = ids.includes(Number(i.value)); }); }
async function loadClubs() {
  try { clubs = (await call('/api/admin/clubs')).clubs; }
  catch (e) {
    $('nclubs').innerHTML = `<p class="hint">${esc(ERR[e.code] || 'Clubes indisponíveis agora.')}</p>`;
    $('ktb').innerHTML = `<tr><td colspan="7" class="empty2">${esc(ERR[e.code] || 'Erro ao carregar clubes.')}</td></tr>`; return;
  }
  const keep = getClubs();
  const by = {}; for (const c of clubs.filter(x => !x.hidden)) (by[c.uf] ||= []).push(c);
  $('nclubs').innerHTML = Object.keys(by).length ? Object.entries(by).map(([uf, list]) => `<div><b class="hint">${esc(uf)}</b>${list.map(c =>
    `<label><input type="checkbox" value="${esc(c.id)}">${c.logo ? `<img src="${esc(c.logo)}" alt="" width="18" height="18" loading="lazy">` : ''}${esc(c.name)}</label>`).join('')}</div>`).join('')
    : '<p class="hint">Nenhum clube encontrado ainda.</p>';
  const cur = items.find(n => n.id === $('nid').value);
  setClubs(cur ? cur.clubs || [] : keep);
  $('kinfo').textContent = `${clubs.length} clubes · ${clubs.filter(c => c.hidden).length} ocultos`;
  $('ktb').innerHTML = clubs.length ? clubs.map(c => `<tr data-k="${esc(c.id)}">
      <td>${c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy">` : ''}</td>
      <td><b>${esc(c.name)}</b><br><span class="hint">${esc(c.uf)} · <a href="/clube/${encodeURIComponent(c.slug)}" target="_blank" rel="noopener">/clube/${esc(c.slug)}</a></span></td>
      <td><input type="checkbox" class="kshow" ${c.hidden ? '' : 'checked'} aria-label="Mostrar ${esc(c.name)}"></td>
      <td><input type="color" class="kcol" value="${esc(c.color || '#064e43')}" data-set="${c.color ? 1 : 0}" aria-label="Cor de ${esc(c.name)}"></td>
      <td><input class="kst" value="${esc(c.strong.join(', '))}" maxlength="300" aria-label="Apelidos fortes de ${esc(c.name)}"></td>
      <td><input class="kwk" value="${esc(c.weak.join(', '))}" maxlength="300" aria-label="Apelidos do estado de ${esc(c.name)}"></td>
      <td><button class="btn ghost ksave" type="button">Salvar</button></td></tr>`).join('')
    : '<tr><td colspan="7" class="empty2">Nenhum clube encontrado na temporada.</td></tr>';
}
$('nclubs').addEventListener('change', () => { clubTouched = true; });
$('ntitle').addEventListener('input', () => { if (!clubTouched && clubs.length) setClubs(suggest($('ntitle').value)); });
async function saveClub(tr) {
  const st = tr.querySelector('.kst').value.trim(), wk = tr.querySelector('.kwk').value.trim(), col = tr.querySelector('.kcol');
  return (await call('/api/admin/clubs', { method: 'POST', body: JSON.stringify({ id: Number(tr.dataset.k), hidden: !tr.querySelector('.kshow').checked,
    strong: st, weak: wk, reset: !st && !wk, color: col.dataset.set === '1' ? col.value : '' }) })).club;
}
$('ktb').addEventListener('input', e => { if (e.target.classList.contains('kcol')) e.target.dataset.set = '1'; });
$('ktb').addEventListener('click', async e => {
  const b = e.target.closest('.ksave'); if (!b) return;
  b.disabled = true;
  try { const club = await saveClub(b.closest('tr')); msg($('kmsg'), `${club.name}: salvo. O site atualiza em até 2 minutos.`, 'ok'); loadClubs(); }
  catch (err) { msg($('kmsg'), ERR[err.code] || 'Não foi possível salvar.', 'err'); }
  finally { b.disabled = false; }
});
// Cor principal do escudo: ignora transparente, branco e cinza; pega a faixa de cor mais frequente
async function crestColor(id) {
  const r = await fetch('/api/admin/logo?id=' + id, { headers: { authorization: 'Bearer ' + pw } });
  if (!r.ok) return null;
  const img = await createImageBitmap(await r.blob());
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data, bins = new Map();
  for (let i = 0; i < d.length; i += 4) {
    const [R, G, B, A] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
    if (A < 128) continue;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    if (mn > 215 || (mx - mn < 25 && mx > 60)) continue; // branco e cinza
    const k = (R >> 5) + ',' + (G >> 5) + ',' + (B >> 5);
    const e = bins.get(k) || bins.set(k, { n: 0, r: 0, g: 0, b: 0 }).get(k);
    e.n++; e.r += R; e.g += G; e.b += B;
  }
  const best = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  if (!best) return null;
  return '#' + [best.r, best.g, best.b].map(v => Math.round(v / best.n).toString(16).padStart(2, '0')).join('');
}
$('kdetect').addEventListener('click', async () => {
  const rows = [...document.querySelectorAll('#ktb tr[data-k]')].filter(tr => tr.querySelector('.kcol').dataset.set !== '1');
  if (!rows.length) { msg($('kmsg'), 'Todos os clubes já têm cor. Para trocar, ajuste na linha e salve.', 'ok'); return; }
  $('kdetect').disabled = true; let ok = 0;
  for (const tr of rows) {
    msg($('kmsg'), `Detectando ${ok + 1} de ${rows.length}…`);
    try { const col = await crestColor(tr.dataset.k); if (col) { const i = tr.querySelector('.kcol'); i.value = col; i.dataset.set = '1'; await saveClub(tr); ok++; } } catch {}
  }
  $('kdetect').disabled = false;
  msg($('kmsg'), `${ok} de ${rows.length} clubes com cor detectada e salva. Confira na lista e ajuste se precisar.`, 'ok');
  loadClubs();
});

// ---------- matéria da rodada ----------
let rinfo = null;
async function loadRounds() {
  rinfo = null; $('rround').innerHTML = '<option value="">Carregando…</option>'; msg($('rmsg'), ''); $('rinfo').textContent = '';
  if (!$('rlg').value) { $('rround').innerHTML = '<option value="">Escolha o campeonato</option>'; return; }
  try { rinfo = await call('/api/admin/round?league=' + $('rlg').value); }
  catch (e) { $('rround').innerHTML = '<option value="">—</option>'; msg($('rmsg'), ERR[e.code] || 'Não foi possível carregar as rodadas.', 'err'); return; }
  pickRound();
}
function pickRound() {
  if (!rinfo) return;
  const kind = $('rkind').value, sel = rinfo.suggest[kind];
  $('rround').innerHTML = rinfo.rounds.length ? rinfo.rounds.map(r => `<option value="${esc(r.round)}" ${r.round === sel ? 'selected' : ''}>${esc(r.label)} · ${r.done}/${r.total} jogos encerrados</option>`).join('')
    : '<option value="">Sem jogos nesta temporada</option>';
  $('rinfo').textContent = `Temporada ${rinfo.season}${rinfo.fallback ? ' (o plano atual da API não libera a temporada em andamento)' : ''}`;
}
$('rlg').addEventListener('change', loadRounds);
$('rkind').addEventListener('change', pickRound);
$('rgen').addEventListener('click', async () => {
  if (!$('rround').value) { msg($('rmsg'), 'Escolha o campeonato e a rodada.', 'err'); return; }
  $('rgen').disabled = true;
  try {
    const { draft } = await call(`/api/admin/round?league=${$('rlg').value}&round=${encodeURIComponent($('rround').value)}&kind=${$('rkind').value}`);
    fill(null);
    $('ntitle').value = draft.title; $('ntag').value = draft.tag; $('nsum').value = draft.summary; $('nbody').value = draft.body;
    $('nsrc').value = 'Arena Norte'; clubTouched = true; setClubs(draft.clubs); refreshAuto();
    msg($('rmsg'), 'Matéria montada no formulário abaixo. Revise, acrescente o que quiser e clique em Publicar.', 'ok');
    $('ntitle').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) { msg($('rmsg'), e.code === 'invalid' ? e.message : (ERR[e.code] || 'Não foi possível montar a matéria.'), 'err'); }
  finally { $('rgen').disabled = false; }
});

if (pw) enter();

// ---------- ranking CBF ----------
let rLoaded = false;
const rowsToText = (rows, kind) => rows.map(r => (kind === 'feds' ? [r.pos, r.uf, r.pts, r.dpos, r.dpts] : [r.pos, r.name, r.uf, r.pts, r.dpos, r.dpts]).map(x => x ?? '').join(';').replace(/;+$/, '')).join('\n');
async function loadRanking() {
  try {
    const { ranking: r } = await call('/api/admin/ranking'); rLoaded = true;
    if (!r) return msg($('rmsg2'), 'Nenhum ranking publicado ainda.');
    $('redition').value = r.edition; $('rreleased').value = r.released; $('rsource').value = r.sourceUrl || '';
    $('rfeds').value = rowsToText(r.feds, 'feds'); $('rclubs').value = rowsToText(r.clubs, 'clubs');
    msg($('rmsg2'), `${r.seed ? 'Dados carregados dos PDFs oficiais (ainda não salvos por você)' : 'Publicado'}: edição ${r.edition}, ${r.feds.length} federações e ${r.clubs.length} clubes do Norte.`, 'ok');
  } catch (e) { msg($('rmsg2'), ERR[e.message] || 'Não consegui carregar o ranking.', 'err'); }
}
async function sendRanking(dry) {
  const body = { edition: $('redition').value.trim(), released: $('rreleased').value, sourceUrl: $('rsource').value.trim(), feds: $('rfeds').value, clubs: $('rclubs').value, dry };
  try {
    const r = await call('/api/admin/ranking', { method: 'POST', body: JSON.stringify(body) });
    const p = r.preview, norte = new Set(['AC', 'AP', 'AM', 'PA', 'RO', 'RR', 'TO']);
    $('rprev').innerHTML = (r.errors.length ? `<p class="msg err">Corrija antes de publicar:</p><ul class="hint">${r.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '') +
      `<p class="hint">Prévia: ${p.feds.length} federações (${p.feds.filter(f => norte.has(f.uf)).length} do Norte) e ${p.clubs.length} clubes do Norte${p.ignored ? `; ${p.ignored} clubes de outras regiões ignorados` : ''}. Confira linha a linha contra o documento.</p>` +
      (p.clubs.length ? `<div class="scroll"><table class="ct"><thead><tr><th>Norte</th><th>Brasil</th><th>Clube</th><th>UF</th><th>Pontos</th><th>Var.</th></tr></thead><tbody>${p.clubs.map((c, i) => `<tr><td>${i + 1}</td><td>${c.pos}</td><td>${esc(c.name)}</td><td>${c.uf}</td><td>${c.pts.toLocaleString('pt-BR')}</td><td>${c.dpos > 0 ? '+' : ''}${c.dpos}</td></tr>`).join('')}</tbody></table></div>` : '');
    if (!r.ok) return msg($('rmsg2'), 'Há linhas com problema (lista abaixo).', 'err');
    msg($('rmsg2'), dry ? 'Tudo certo. Confira a prévia e clique em Salvar e publicar.' : 'Ranking publicado. A página atualiza em até 2 minutos.', 'ok');
  } catch (e) { msg($('rmsg2'), ERR[e.message] || 'Não consegui salvar.', 'err'); }
}
$('rcheck').addEventListener('click', () => sendRanking(true));
$('rsave').addEventListener('click', () => { if (confirm('Publicar o ranking no site? Confira antes contra o documento oficial da CBF.')) sendRanking(false); });
}
