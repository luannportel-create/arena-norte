# Arena Norte — MVP (placar e tabelas)

Placar ao vivo, jogos por dia e tabelas dos estaduais da Região Norte
(AM, PA, RR, AC, AP, RO, TO) e dos clubes do Norte nas competições da CBF
(Séries A–D, Copa do Brasil) e na Copa Verde.

## Como funciona
- `public/` — site (HTML, CSS, JS puro).
- `netlify/functions/api.mjs` — função do Netlify em `/api/*`. É a única parte que fala com a API-Football.
  A chave fica **só** na variável de ambiente `API_FOOTBALL_KEY` do Netlify.
- `src/core.mjs` — regras: descobre as competições pelo nome, identifica os clubes do Norte
  (todos os que jogam os estaduais da região) e filtra os jogos das competições nacionais.
- Cache na CDN do Netlify para economizar a cota da API (jogos de hoje: `LIVE_TTL`, padrão 120 s).

## Publicar (Netlify + GitHub)
1. Crie uma conta grátis em dashboard.api-football.com e copie a API Key.
2. Suba esta pasta para um repositório no GitHub.
3. Netlify → Add new site → Import from GitHub → escolha o repositório (as configurações vêm do `netlify.toml`).
4. Netlify → Site configuration → Environment variables → `API_FOOTBALL_KEY` = sua chave. Opcional: `LIVE_TTL` (segundos).
5. Deploy. Teste em `https://SEU-SITE.netlify.app/api/competitions`.

## Ajustes
- Competições: listas `STATE` e `NATIONAL` em `src/core.mjs`.
- Testes: `npm test`. Servidor local com dados fictícios: `node tests/devserver.mjs` → http://localhost:8888
