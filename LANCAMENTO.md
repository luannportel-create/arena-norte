# Lista do lançamento — Arena Norte

Meta: lançamento discreto em 29/12, oficial de 5 a 7/01, Parazão começa em 9/01.
Marque `[x]` ao concluir. Itens com **(você)** dependem do editor; o resto, do desenvolvimento.

## Até 22/12 — decisões
- [ ] **(você)** Decidir a hospedagem: continuar na conta do JD Mercado ou separar (Netlify próprio ou Cloudflare)
- [ ] **(você)** Registrar o domínio no registro.br
- [ ] **(você)** Reservar @ no Instagram e criar o Canal do WhatsApp
- [ ] **(você)** Pedir às assessorias (Remo, Paysandu, Manaus FC, Amazonas FC, Nacional) autorização para usar fotos de divulgação com crédito; guardar as respostas
- [ ] **(você)** Enviar para preencher nas páginas: e-mail de contato, WhatsApp comercial (opcional), nome/razão social e CPF/CNPJ do responsável
- [ ] **(você)** Confirmar que a conta do Netlify está no seu nome (hoje aparece "Luan Almeida")
- [ ] **(você)** Netlify → Billing: ligar recarga automática de créditos com limite mensal
- [ ] **(você)** Criar o Cloudflare Web Analytics e enviar o token (medir audiência desde o 1º dia)
- [ ] **(você)** Decidir: Mercado da Bola (só oficial?) e destaque do jogo no carrossel

## 22 a 28/12 — dados de 2027
- [ ] **(você)** Assinar o plano pago da API-Football (perto de 26/12)
- [ ] Conferir em `/api/check?league=Paraense` se os jogos de 2027 aparecem
- [ ] Conferir se a Supercopa Grão-Pará (1ª rodada do Parazão) entra na tabela do jeito certo
- [ ] Revisar nomes e grupos no painel (aba Correções de dados) para 2027
- [ ] **(você)** Escrever as matérias de pré-temporada (prévia do Parazão e do Barezão)
- [ ] Testar no Netlify, com jogo real: página do jogo, card (/card/…png) e botão do WhatsApp no celular
- [ ] Conferir Copa Verde e Copa Norte na Tabela com a temporada 2027
- [ ] **(você)** Painel → Clubes: cor do Baré (#c8102e) e do Remo; escudos que faltarem

## Dia da publicação em produção
- [ ] Apagar as notícias de teste no painel (preview e produção usam o mesmo armazenamento)
- [ ] Preencher os campos marcados em amarelo em /contato e /privacidade (data da política = dia do lançamento)
- [ ] Netlify → Environment variables: conferir `API_FOOTBALL_KEY` e `ADMIN_PASSWORD` em Production
- [ ] Ligar o domínio no Netlify e esperar o HTTPS ficar ativo
- [ ] Trocar `og:image` da página inicial para o endereço completo (`https://<domínio>/og.jpg`)
- [ ] **(você)** Dizer "pode publicar" → juntar `ajustes` em `main` (deploy de produção: 15 créditos)
- [ ] Abrir o site no celular: placar, tabela, Giro do Norte, uma notícia, prévia no WhatsApp
- [ ] Conferir `https://<domínio>/robots.txt` (deve liberar o site e apontar o sitemap)

## Depois de no ar
- [ ] **(você)** Google Search Console: adicionar o domínio e enviar `https://<domínio>/sitemap.xml`
- [ ] **(você)** Toda segunda: print de Netlify → Usage & billing (créditos restantes)
- [ ] **(você)** No Giro do Norte, ocultar o que escapar do filtro

## Já resolvido no código
- Página de cada jogo, card para WhatsApp e "onde assistir" (aba Jogos do painel)
- Tabelas da Copa Verde e Copa Norte (mata-mata por fase)
- Ranking CBF com bandeiras e escudos
- Prévias (`ajustes--…`) bloqueiam o Google pelo robots.txt; só o domínio oficial é indexado
- Sitemap automático com páginas e notícias publicadas
- Atualização do placar ao vivo pausa com a aba em segundo plano
- CSS, JS e imagens guardados no navegador (menos requisições cobradas)
