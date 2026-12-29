# Backlog

Ideias e pendências registradas fora de uma spec. Cada item diz de onde veio; quando entrar numa fase, ele sai daqui e vai para a spec dela.

## Limite por conta (2026-12-19)

- O "3" está escrito à mão na mensagem `account_daily_quota` da API, no aviso do web e na spec; interpolar `ACCOUNT_DAILY_RUN_QUOTA` se o valor mudar.

## Adiados da revisão final da fase 3

- A guard roda `failActiveRuns` com o `locked` lido antes: se o admin liberar e alguém criar um run nesses milissegundos, o run novo falha com "pausada pela trava de custo" (não gasta a conversão da conta). Fechar com `WHERE EXISTS (SELECT 1 FROM cost_lock WHERE locked)` no `failActiveRuns`. Origem: revisão das dívidas da fase 3 (2026-12-29).

- A licença e a origem do FFmpeg estão no guia (`docs/infra/fase-3.md`, passo 4), não num README do worker (spec §5.3).
