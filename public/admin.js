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
    loadList(); loadComps(); aiStatus();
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
  $('pn').hidden = b.dataset.t !== 'n'; $('pc').hidden = b.dataset.t !== 'c';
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
    const { item } = await call('/api/admin/news', { method: 'POST', body: JSON.stringify({
      id: $('nid').value || undefined, title: $('ntitle').value, tag: $('ntag').value, sourceName: $('nsrc').value,
      sourceUrl: $('nurl').value, summary: $('nsum').value, body: $('nbody').value, status }) });
    $('nid').value = item.id; $('ftitle').textContent = 'Editar notícia';
    msg($('nmsg'), status === 'published' ? 'Publicada. Aparece na página inicial em até 1 minuto.' : 'Rascunho salvo.', 'ok');
    loadList();
  } catch (err) {
    msg($('nmsg'), err.code === 'invalid' ? err.message : (ERR[err.code] || 'Não foi possível salvar.'), 'err');
  } finally { btns.forEach(b => b.disabled = false); }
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
  $('ftitle').textContent = 'Nova notícia (rascunho da IA)';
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

if (pw) enter();
}
