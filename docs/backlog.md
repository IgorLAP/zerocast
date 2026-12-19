# Backlog

Ideias e pendências registradas fora de uma spec. Cada item diz de onde veio; quando entrar numa fase, ele sai daqui e vai para a spec dela.

## Para a fase de UI (fase 4)

- **Raio-x do pipeline parece travado entre as atualizações.** Os dados chegam ao vivo (polling de 1,5 s), mas entre uma resposta e outra nada se mexe na tela. Mostrar um cronômetro correndo em cada qualidade em conversão e no tempo total (calculado no cliente a partir de `startedAt`, corrigido a cada resposta), ou um indicador de atividade, sem inventar progresso que o worker não informa. Origem: verificação em produção da fase 3 (2026-12-19).
- **Clipes de demonstração de vídeos fora do catálogo.** Hoje os três clipes são trechos dos filmes do catálogo, o que enfraquece a percepção de que a conversão acontece na hora. Clipes de outros vídeos livres (CC BY / domínio público, por exemplo outros filmes abertos da Blender) deixam claro que o resultado é novo. Exige escolher as fontes e a licença, gerar com `media:clip`, atualizar `demoClips` em `packages/catalog` e os pôsteres. Origem: verificação em produção da fase 3 (2026-12-19).
- **Texto da página do pipeline.** Deixar explícito que a página é uma demonstração do funcionamento interno (fila, conversão paralela, montagem do master) e que os clipes são trechos curtos do próprio catálogo de propósito: seguros e baratos. Sem isso, a conversão de algo que já existe no catálogo soa gratuita e redundante. Origem: verificação em produção da fase 3 (2026-12-19).
- **Página do pipeline aberta na virada do dia UTC** continua mostrando "Convertido hoje" ou o aviso da conta até recarregar (o servidor já permite). Buscar `/pipeline/status` de novo em `visibilitychange`. Origem: revisão do limite por conta (2026-12-19).
- Toasts de erro no front (adiado desde a fase 2).

## Limite por conta (2026-12-19)

- O "3" está escrito à mão na mensagem `account_daily_quota` da API, no aviso do web e na spec; interpolar `ACCOUNT_DAILY_RUN_QUOTA` se o valor mudar.
- Um run que falha por motivo alheio ao usuário (`worker_unavailable`, trava de custo) também consome uma das 3 conversões da conta. Se o worker cair, uma pessoa pode perder as 3 no dia; avaliar não contar esses motivos.
- Falta teste de que `GET /pipeline/status` com sessão renovada devolve `Set-Cookie` pelo `OptionalSessionGuard` (o comportamento vem da função compartilhada com o `SessionGuard`).

## Adiados da revisão final da fase 3

- A licença e a origem do FFmpeg estão no guia (`docs/infra/fase-3.md`, passo 4), não num README do worker (spec §5.3).
- O `expired` (readyAt + 24 h) pode virar minutos depois de o ciclo de vida do R2 apagar os segmentos; um TTL de 23 h na API resolveria.
- Corrida rara entre a liberação manual da trava e a guard pode deixar o worker em concorrência 0 com a trava desligada; o guia (8.4) traz o comando para religar. Correção: `SELECT … FOR UPDATE` na liberação.
- `docs/infra/fase-2.md` ainda tem dois trechos "avise o agente".
- O driver do Postgres avisa no log do worker que `sslmode=require` é tratado como `verify-full`; trocar a connection string para `sslmode=verify-full` explícito silencia o aviso.
