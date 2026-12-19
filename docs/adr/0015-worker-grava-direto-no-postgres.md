# 0015. Worker grava o progresso direto no Postgres

Status: aceita (fase 3)

## Contexto

Um anti-objetivo da fase 3 é uma conversão terminar sem o estado "pronto" chegar ao usuário (spec da fase 3, §3). O worker precisa registrar início, fim e métricas de cada qualidade (o "raio-x") e decidir quem monta o master quando as 4 qualidades terminam. As alternativas eram o worker chamar a API por HTTP (mais um salto pelo CloudFront, um segredo a mais e uma falha a mais entre a conversão e o registro) ou publicar o resultado numa fila (que exigiria um consumidor, com o mesmo custo de consulta que o ADR 0014 evita).

## Decisão

- **O worker conecta no mesmo Postgres do Neon que a API** e grava o próprio progresso: `processing` com `started_at`, depois `done` com duração, bytes gerados e número de segmentos, ou `failed` com motivo legível.
- **Esquema compartilhado:** o esquema Drizzle e as operações do pipeline (`startRendition`, `finishRendition`, `claimAssembly`, `markStaleRenditions` e as demais) vivem em `packages/db` (`@zerocast/db`), usado pela API, pelo worker e pela guard. As migrações continuam saindo de um lugar só, `apps/api/src/db/migrations`, aplicadas pelo workflow de deploy.
- **Junção atômica:** um `UPDATE … RETURNING` conta as renditions do run em estado final (`done` ou `failed`); quem vê a contagem chegar a 4 reserva a montagem (`claimAssembly`, idempotente) e envia o master por último, só com as qualidades `done`. Com 1 a 3 qualidades prontas, o run fica `ready` com aviso de sucesso parcial; com 0, `failed`.
- **Conexão:** a URL **pooled** do Neon, com `sslmode=require`, no parâmetro SSM `/zerocast/worker/DATABASE_URL`; uma conexão por instância da Lambda e o mesmo teto de 3 s por tentativa de conexão da API.
- **Execuções que morrem sem gravar** (timeout, falta de memória): rendition `processing` há mais que o timeout do worker + 60 s, ou `queued` há mais de 15 minutos, vira `failed` ("tempo esgotado"). A varredura roda em cada `GET` de run na API e de hora em hora na guard; a guard também falha os runs cuja montagem foi reservada há mais de 15 minutos sem terminar.

## Consequências

- O estado no banco é a fonte única do "raio-x": a página só consulta a API, que lê o banco.
- O worker e a guard dependem do Neon: se o banco estiver fora, a conversão falha e conta como falha da rendition (ou da execução, para a nova tentativa assíncrona).
- Mudar o esquema exige que a migração chegue ao banco antes do código novo do worker; o workflow de deploy roda as migrações antes de publicar a API, o worker e a guard.
- Até 8 conversões simultâneas abrem até 8 conexões a mais no Neon, além das da API; cabe no limite do pooler.
