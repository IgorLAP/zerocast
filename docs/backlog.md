# Backlog

Ideias e pendências registradas fora de uma spec. Cada item diz de onde veio; quando entrar numa fase, ele sai daqui e vai para a spec dela.

## Limite por conta (2026-12-19)

- O "3" está escrito à mão na mensagem `account_daily_quota` da API, no aviso do web e na spec; interpolar `ACCOUNT_DAILY_RUN_QUOTA` se o valor mudar.

## Adiados da revisão final da fase 3

- A guard roda `failActiveRuns` com o `locked` lido antes: se o admin liberar e alguém criar um run nesses milissegundos, o run novo falha com "pausada pela trava de custo" (não gasta a conversão da conta). Fechar com `WHERE EXISTS (SELECT 1 FROM cost_lock WHERE locked)` no `failActiveRuns`. Origem: revisão das dívidas da fase 3 (2026-12-29).

- A licença e a origem do FFmpeg estão no guia (`docs/infra/fase-3.md`, passo 4), não num README do worker (spec §5.3).

## Adiados da revisão final da fase 4a

Origem de todos: revisão final da fase 4a (2026-12-29).

- O cronômetro do `<zc-status>` não corrige o relógio do cliente pelo do servidor: a spec (§4.3) pede "corrigido a cada resposta", e o plano reduziu a um clamp em 0 (tempo negativo vira 0).
- O status da `/pipeline` não tem guarda de sequência: uma resposta antiga que chegue depois pode sobrescrever a nova (se corrige no fetch seguinte).
- O CI baixa o Chromium do Playwright em toda execução; falta cache de `~/.cache/ms-playwright`.
- Testes instáveis: "retoma o run atual" em `pipeline-demo.spec.tsx` falha cerca de 1 vez em 3 (e "run que falha pela trava busca o status de novo e mostra o aviso de trava", no mesmo arquivo, também já falhou), e o primeiro spec do e2e (`account.cy.ts`) às vezes falha porque a API ainda não subiu.
- `<zc-status>` com `started-at` inválido mantém o intervalo de 100 ms rodando; o `tsconfig.spec` do design-system declara os tipos `vitest/globals` e `node`, mas os specs não usam globais.
- Toaster: o leitor de tela lê o "Fechar" junto com a mensagem; a borda do toast de erro usa `--zc-color-focus` (falta um token de erro?).
- Exceção larga no ESLint: `'@zerocast/design-system/*'` em `checkDynamicDependenciesExceptions`.
- Reenvio da confirmação: o delete do token novo não tem `try/catch` (um 500 ali mascara o 502); o rate limit é consumido mesmo quando o envio falha (decisão consciente).
- As fontes dos clipes (`demo/sources/*.mp4`) abrem pela URL pública de `media.zerocast.dev` (desde a fase 3): só o worker precisa lê-las, pelo token do R2. Bloquear o prefixo com uma regra da Cloudflare (WAF ou regra de cache/redirecionamento) no Terraform. Risco baixo: trechos de 20 s de filmes CC BY. Visto em 2026-12-29.
- Higiene de teste da 4a: a remoção do listener de `visibilitychange` não tem teste; `visibility` não é reiniciado no `beforeEach`; há um cast em `run-history.spec`; o teste de slugs únicos é tautológico.

## Adiados da fase 4b

- Cookie de sessão com o prefixo `__Host-` (`__Host-zc_session`): o navegador só aceita esse nome sem `Domain` e com `Path=/`, o que fecha o cookie tossing aceito como risco no [ADR 0019](adr/0019-cookie-de-sessao-so-no-host-da-api.md) (um subdomínio de `zerocast.dev` plantando um `zc_session` com `Path` mais longo, que a renovação fixaria). Exige outra transição de nome (aceitar os dois por um tempo). Origem: revisão da Task 3 da 4b (2026-12-29).

Da revisão final da 4b (2026-12-29):

- A máscara de e-mail em `adminViews` decide por `role === 'demo_admin'`: torná-la fail-closed (`role !== 'admin'` mascara), para um papel novo nunca ver e-mail inteiro por engano.
- A11y: na `/conta`, o foco se perde depois de ativar ou sair do modo demonstração (o botão clicado é trocado por outro).
- O cadastro iniciado a partir do admin perde o `next`: só o login usa `safeNext`, então quem cria a conta não volta ao painel.
- O e2e do admin usa `experimentalOriginDependencies` para injetar o axe no `cy.origin`; trocar por `win.axe.run` na janela do admin.
- No admin, um 403 nos GETs do painel com o papel ainda `admin`/`demo_admin` leva a `/ativar`, que diria "sem acesso" (`core/auth-failure.ts`): reler o `/me` e só ir a `/ativar` se o papel não der acesso. Hoje nenhum GET do painel nega esses papéis.
