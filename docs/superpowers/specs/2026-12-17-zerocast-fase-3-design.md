# zerocast — Fase 3: pipeline de conversão e trava mínima (documento de design)

- **Data:** 2026-12-17
- **Autor:** Igor Pedrosa (com Claude)
- **Status:** aprovado pelo Igor em 2026-12-17 (após revisão independente)
- **Base:** [spec geral](2026-12-07-zerocast-design.md), [spec da fase 2](2026-12-09-zerocast-fase-2-design.md) (§1, nova ordem das fases) e [ADR 0012](../../adr/0012-demonstracao-do-pipeline-no-lugar-do-upload-aberto.md).

Convenção: itens marcados **[decisão do Claude]** foram escolhas do construtor, não confirmadas explicitamente pelo Igor. O resto foi decidido pelo Igor na conversa de 2026-12-17.

---

## 1. Intenção e porquê

Comprovar no CV o caminho **"vídeo → fila → processamento assíncrono → pronto"** na AWS e a **disciplina de custo** ("R$ 0, garantido por trava automática"), sem depender de o Igor estar online e sem conteúdo de terceiros (ADR 0012). A fase 3 fecha o marco "entra no CV" (spec geral §7: fases 1 a 3 concluídas).

### Critério de sucesso
Um recrutador logado e com e-mail confirmado abre **"Ver o pipeline em ação"**, escolhe um clipe, dispara a conversão e vê, ao vivo, as 4 qualidades sendo convertidas em paralelo com um "raio-x" de cada etapa (tempo na fila, duração na Lambda, tamanho gerado, segmentos), até o resultado tocar no player. No GitHub: worker com testes, infraestrutura em Terraform, ADRs das decisões desta fase e a trava documentada.

## 2. Mudança de escopo em relação às specs anteriores (decidida em 2026-12-17)

- **O pipeline converte só clipes curtos de demonstração.** A ingestão de filmes do catálogo pelo admin **sai** da fase 3 e continua pela CLI local (`pnpm media:encode` + `media:upload`). Motivo: um filme inteiro em 1080p não converte de forma confiável dentro do limite de 15 min da Lambda, e catálogo novo é raro. A spec da fase 2 (§1, item 3 da nova ordem) e a spec geral (§4.3 "Upload → pronto") passam a apontar para cá.
- **Sem SQS como gatilho do worker.** A API invoca o worker de forma **assíncrona** (fila interna da Lambda, com novas tentativas); o SQS fica como **fila de falhas definitivas** (DLQ). Motivo: com o SQS disparando a Lambda, a AWS consulta a fila vazia continuamente e isso gasta ~650 mil requisições/mês (~65% da cota grátis) sem nenhuma conversão (estimativa do re:Post; a cobrança das consultas vazias é confirmada pela AWS). Ligar e desligar o gatilho sob demanda foi avaliado e descartado: três atores (API, worker, trava) disputariam o mesmo interruptor. Vira ADR.
- **Trava mínima reduzida:** sem e-mail ao admin e sem nível 2 (pausar reprodução), que ficam na fase 5.
- **Redefinição de senha:** já entregue fora desta fase (spec de 2026-12-17).

## 3. Objetivos, não-objetivos e anti-objetivos

### Objetivos
1. Worker de conversão em Lambda (FFmpeg → HLS no R2), uma invocação por qualidade, em paralelo.
2. Página `/pipeline` com a demonstração ao vivo e o "raio-x".
3. Limites: uma conversão ativa por conta e 20 por dia no total.
4. Trava mínima de custo: medição de hora em hora, nível 1 a 80%, desligamento do worker, falha fechada, aviso no front, liberação manual pelo admin.
5. Infraestrutura nova em Terraform; deploy pelo GitHub Actions.

### Não-objetivos
- Ingestão de filmes do catálogo pelo pipeline (CLI continua).
- Upload de arquivos por usuários (ADR 0012).
- E-mail de alerta, nível 2 da trava, painel público de uso, AWS Budgets (fase 5).
- Admin Angular, toasts de erro (fase 4), exceto se o construtor precisar de um aviso de erro no fluxo da demonstração (aí segue o padrão de `role=alert` das telas atuais).

### Anti-objetivos
- **Qualquer cobrança.** Nada de ECR, S3, NAT, API Gateway, Step Functions acima da cota, `GetMetricData` do CloudWatch ou armazenamento efêmero da Lambda acima de 512 MB.
- Uma conversão que termina sem o status "pronto" chegar ao usuário (o worker grava o próprio progresso; ver §5.3).
- A demonstração quebrar o catálogo: um erro no pipeline nunca afeta a reprodução dos filmes.

## 4. Experiência

### 4.1 Página `/pipeline`
- **Visitante:** explicação curta do que a demonstração faz e botão "Entrar para ver o pipeline em ação" (`/entrar?next=/pipeline`).
- **Logado sem e-mail confirmado:** a mesma explicação e o pedido de confirmação, com o botão de reenvio que já existe em "Minha conta".
- **Logado e confirmado:** os 3 clipes (pôster do filme, título, duração) e o botão "Converter". Com uma conversão ativa da própria conta, a tela mostra essa conversão em vez da escolha.
- **Trava ativa:** aviso no lugar do botão, adaptado da spec geral §5.4: *"Demonstração pausada. Este é um projeto de portfólio que roda 100% dentro das cotas gratuitas de cloud. Para garantir custo zero, a conversão de vídeos é pausada automaticamente quando o uso mensal chega perto do limite. Os filmes do catálogo continuam disponíveis normalmente."*
- **Cota diária esgotada:** aviso "As conversões de hoje acabaram; volte amanhã." **[decisão do Claude]**
- "Minha conta" troca o aviso "A demonstração do pipeline de conversão chega em breve" por um link para `/pipeline`.

### 4.2 Durante e depois da conversão (o "raio-x")
- Etapas: `na fila → convertendo → montando → pronto` / `pronto (N de 4 qualidades)` / `falhou` (com motivo legível). Qualidade que falha aparece na sua linha com o motivo, sem esconder as que deram certo.
- Uma linha por qualidade (360p, 480p, 720p, 1080p) com estado e, quando pronta: duração da execução na Lambda, tempo na fila, tamanho gerado e número de segmentos.
- Linha do tempo do job: criado, primeira qualidade iniciada, última concluída, pronto; tempo total.
- Ao ficar pronto: o player existente toca o resultado (`master.m3u8` da execução), com troca de qualidade.
- A tela consulta o status por **polling a cada 1–2 s** enquanto não houver estado final **[decisão do Claude]** (SSE atrás de Lambda + Function URL + CloudFront é frágil; o polling cabe na cota).
- Resultado expirado (§5.6): o "raio-x" continua visível, o player some e aparece "O vídeo convertido foi apagado; converta de novo para assistir." **[decisão do Claude]**

## 5. Arquitetura

```
 Navegador ──► Next (/pipeline) ──► API (Lambda zerocast-api)
                                     │ 1. valida sessão, e-mail, trava, limites
                                     │ 2. cria o run + 4 renditions no Postgres
                                     │ 3. Invoke assíncrono ×4 (uma por qualidade)
                                     ▼
                         Lambda worker (FFmpeg, arm64)  ──falha definitiva──► SQS (DLQ)
                           │ baixa o clipe de demo/sources/ (R2)
                           │ converte uma qualidade, envia segmentos e playlist ao R2
                           │ grava progresso e métricas direto no Postgres
                           │ o último a terminar monta o master.m3u8
                           ▼
                         R2  demo/runs/{runId}/… + m/demo-{runId}/master.m3u8
                           ──► media.zerocast.dev (cache) ──► player

 EventBridge Scheduler (1 h) ──► Lambda guard ──► CloudWatch + Cloudflare GraphQL
                                       │ grava snapshot de uso; ≥ 80% → trava
                                       └─► worker com concorrência 0
```

### 5.1 Clipes de demonstração
- **3 clipes, um de cada filme da Blender do catálogo, com ~30 s cada** **[decisão do Claude]**, escolhidos em trechos com movimento (o "raio-x" fica mais interessante) e sem créditos.
- Um comando novo na CLI, `pnpm media:clip`, recorta o trecho do original (mesmo arquivo usado no `media:encode`) e envia um MP4 H.264/AAC 1080p para `demo/sources/{slug}.mp4` no R2. Recorte sem reencodar, ou com reencode único, fica a critério do construtor.
- A lista de clipes (slug, título, filme de origem, duração, pôster) é estática **[decisão do Claude]**: um arquivo no `packages/catalog` ou uma tabela com seed; o construtor escolhe pelo padrão atual do catálogo.

### 5.2 Disparo (API)
- `POST /pipeline/runs { clipSlug }` → `202 { runId }`. Acesso: logado e com e-mail confirmado (`403 email_not_confirmed` caso contrário).
- Ordem de validação, numa transação com bloqueio adequado para que duas requisições simultâneas não furem os limites:
  1. Trava ativa → `423 cost_lock` (ou outro código à escolha do construtor, com `code` estável para o front).
  2. Run ativo (`queued`/`processing`) da mesma conta → `409 run_in_progress` com o `runId` existente.
  3. 20 runs criados no dia (UTC **[decisão do Claude]**) → `429 daily_quota`.
- Cria o run e as 4 renditions; depois invoca o worker com `InvocationType=Event`, uma vez por qualidade, payload `{ runId, rendition }`.
- Se a invocação falhar (erro da AWS), marca o run `failed` com motivo e responde erro; nada fica preso em `queued`.
- `GET /pipeline/runs/:id` → estado completo do run e das renditions (o "raio-x"). Só o dono vê o próprio run **[decisão do Claude]**.
- `GET /pipeline/runs/current` (ou equivalente) → run ativo da conta, se houver, para a página retomar ao recarregar.
- `GET /pipeline/status` → `{ locked, dailyRemaining }` para a página decidir o que mostrar.
- `GET /pipeline/clips` → lista dos clipes (ou vem do `packages/catalog` no próprio Next).
- Tipos em `packages/contracts`.

### 5.3 Worker (Lambda)
- App novo `apps/worker` (Nx), Node 24, **arm64**, handler sem callback.
- **FFmpeg:** binário estático arm64 numa **Lambda layer (zip)** **[decisão do Claude]**; nada de imagem de container (ECR não tem cota grátis permanente). Licença e origem do binário registradas no README do worker.
- **Reaproveitamento:** a escada de qualidades (`ladder.ts`), os argumentos do FFmpeg (`ffmpeg-args.ts`), o manifesto principal (`master-playlist.ts`) e os cabeçalhos de objeto (`object-headers.ts`) saem de `tools/media` para um pacote compartilhado (ex.: `packages/media`), usado pela CLI e pelo worker. Comportamento da CLI inalterado (os testes atuais são a rede).
- **Uma invocação = uma qualidade:**
  1. Marca a rendition `processing` e grava `started_at` (o tempo na fila é `started_at - run.created_at`).
  2. Baixa `demo/sources/{slug}.mp4` do R2 para `/tmp` (API S3 do R2, credenciais no SSM).
  3. Roda o FFmpeg dessa qualidade, gerando segmentos e a playlist da qualidade.
  4. Envia os objetos para `demo/runs/{runId}/{rendition}/…` com `Content-Type` e `Cache-Control` corretos (mesma regra do `media:upload`).
  5. Grava `finished_at`, duração, bytes gerados, número de segmentos e `status=done`.
  6. **Junção:** um `UPDATE … RETURNING` atômico conta as renditions do run em **estado final** (`done` ou `failed`); quem vê a contagem chegar a 4 monta o master.
  7. Limpa o `/tmp`.
- **Montagem do master (sucesso parcial, decidido pelo Igor em 2026-12-17):** o master lista **só as qualidades `done`** e é enviado por último. Com 4 `done` → run `ready`; com 1 a 3 → run `ready` com aviso **"Pronto (3 de 4 qualidades)"** e o motivo de cada falha no "raio-x", e o player toca com troca entre as qualidades existentes; com 0 → run `failed`. A montagem é idempotente (pode ser disparada mais de uma vez sem efeito duplicado).
- **Falha comum:** erro do FFmpeg, do R2 ou do banco → o próprio worker marca a rendition `failed` com motivo legível e segue para a junção.
- **Novas tentativas:** configuração assíncrona da Lambda com no máximo **1 nova tentativa** e idade máxima do evento curta **[decisão do Claude]**; destino de falha = fila SQS DLQ. O worker precisa ser idempotente por `(runId, rendition)`: uma nova tentativa sobrescreve os objetos e não conta a junção duas vezes.
- **Execução que morre sem gravar** (timeout, OOM): uma rendition em `processing` há mais que o timeout do worker + folga, ou pendente há mais que alguns minutos, é marcada `failed` ("tempo esgotado") **[decisão do Claude]**. Dois pontos fazem essa varredura: o `GET` do run (a página consulta a cada 1–2 s, então com a página aberta o master sai logo após o prazo) e a Lambda `guard` a cada hora (cobre quem fechou a página). Se a marcação completar os 4 estados finais, quem marcou **invoca o worker em modo "montar o master"** (`{ runId, action: 'assemble' }`, assíncrono). A DLQ não é consumida; serve de registro para investigação.
- **Trava de custo:** é o único caso em que o run inteiro vira `failed` sem master, de propósito (§5.5).
- **Orçamento:** memória, timeout e parâmetros do FFmpeg ficam com o construtor, desde que a média por run (4 qualidades de um clipe de ~30 s) fique **≤ 300 GB-s** e o `/tmp` dentro dos 512 MB grátis. Com 20 runs/dia isso dá ≤ 180 mil GB-s/mês, abaixo da cota de 400 mil somada ao uso da API. O construtor mede e registra o valor real no guia da fase. **Se passar do orçamento [decisão do Claude]**, cede primeiro a duração do clipe (30 s → 20 s), depois o preset do FFmpeg no worker (mais rápido que o da CLI, aceitando arquivo um pouco maior); a cota diária de 20 e a qualidade 1080p só caem por último, com o Igor consultado.

### 5.4 Banco
- **Esquema compartilhado:** o esquema Drizzle (`apps/api/src/db/schema.ts`) vira um pacote (ex.: `packages/db`) usado pela API e pelo worker; migrações continuam saindo de um lugar só.
- Tabelas novas (nomes e colunas finais com o construtor):
  - `pipeline_runs`: id, user_id (cascade na exclusão da conta), clip_slug, status (`queued`/`processing`/`ready`/`failed`), error, created_at, ready_at, renditions_done.
  - `pipeline_renditions`: run_id, name, status, started_at, finished_at, duration_ms, output_bytes, segment_count, error; PK `(run_id, name)`.
  - `usage_snapshots`: taken_at, metric, value, limit, source — alimenta a trava agora e o painel público na fase 5.
  - `cost_lock`: linha única com locked, reason, locked_at, released_at, consecutive_failures.
- O worker conecta no Neon com a mesma `DATABASE_URL` (SSM), com a mesma política de timeout e nova tentativa de conexão da API (PR #8).

### 5.5 Trava mínima
- **Agendamento:** EventBridge Scheduler, de hora em hora (cota grátis permanente), invoca a Lambda `guard` (pode viver no `apps/worker` como segundo handler ou num app próprio; a critério do construtor).
- **Medição (mês corrente, UTC):**
  - **Escopo: a conta inteira, não só o zerocast [decisão do Claude].** As cotas grátis valem por conta, e as duas contas não são exclusivas: a AWS tem outro uso (ex.: Glue), e o Cloudflare tem ao menos o bucket do estado do Terraform (ADR 0008). Medir só o projeto poderia mostrar 70% com a conta real em 100%.
  - AWS via **`GetMetricStatistics`** do CloudWatch (na cota grátis da API; `GetMetricData` não está): invocações e duração **de todas as Lambdas da região, por função** (listadas com `ListFunctions`) → requisições e GB-s (duração × memória de cada função); requisições de **todas as filas SQS** da região (`ListQueues` + métricas de envio, recebimento, exclusão e recebimentos vazios por fila). Uso em outras regiões fica fora; o guia da fase registra que a conta só usa `sa-east-1` e o Igor confere a página de Free Tier no fim do mês.
  - Cloudflare via API GraphQL de análise: armazenamento e operações classe A e classe B **de todos os buckets R2 da conta**. Token só de leitura de análise, no SSM.
- **Snapshot:** grava cada métrica com o limite gratuito correspondente em `usage_snapshots`.
- **Nível 1:** qualquer métrica ≥ **80%** do limite mensal → `cost_lock.locked = true` com o motivo, e concorrência reservada do worker = **0** (`PutFunctionConcurrency`). A API recusa novos runs enquanto a trava estiver ativa.
- **Runs em andamento quando a trava dispara [decisão do Claude]:** a guard marca na hora os runs `queued`/`processing` e suas renditions pendentes como `failed` com motivo "pausada pela trava de custo"; a tela mostra esse motivo junto do aviso de demonstração pausada. Uma execução que já estava rodando pode terminar e gravar `done` na sua rendition, mas a junção não monta o master de um run `failed`.
- **Falha fechada:** **3 medições seguidas com erro** **[decisão do Claude]** → trava com motivo "medição indisponível" (mesmo tratamento dos runs em andamento).
- **Concorrência do worker em operação normal [decisão do Claude]:** reservada em **8** (dois runs simultâneos com as 4 qualidades em paralelo), definida no Terraform, como os 5 da API. A idade máxima do evento assíncrono fica longa o bastante (ex.: 15 min) para que invocações acima do teto esperem na fila interna da Lambda em vez de irem para a DLQ.
- **Liberação:** só manual, pelo admin: `POST /admin/cost-lock/release` (papel `admin`; `demo_admin` recebe 403, como toda escrita administrativa) destrava e **volta a concorrência reservada do worker para 8** (`PutFunctionConcurrency`, não `DeleteFunctionConcurrency`, que deixaria o worker sem teto). O valor 8 vem de configuração compartilhada com o Terraform. Não destrava sozinha na virada do mês (spec geral §5.3).
- **Varredura de runs vencidos:** a cada execução, a guard também marca renditions vencidas e dispara a montagem quando cabível (§5.3).
- **Permissões IAM mínimas:** a API só pode `lambda:InvokeFunction` no worker e mexer na concorrência do worker; a guard só lê métricas (CloudWatch, `ListFunctions`, `ListQueues`), mexe na concorrência do worker e pode invocá-lo para a montagem.

### 5.6 Resultado no R2 e entrega
- Qualidades em `demo/runs/{runId}/{rendition}/…`; o **master segue o ADR 0003** e fica em `m/demo-{runId}/master.m3u8`, referenciando as qualidades por caminho relativo (`../../demo/runs/{runId}/{rendition}/index.m3u8`), para que a futura trava nível 2 (Worker em `media.<dominio>/m/*`) cubra também a demonstração **[decisão do Claude]**. Tudo servido por `media.zerocast.dev` com as regras atuais de cache e WAF.
- **ADR 0003, pontas soltas fechadas nesta fase [decisão do Claude]:** o prefixo reservado `users/` deixa de existir (não há upload de usuários, ADR 0012); o CORS aberto continua, porque os resultados da demonstração são tão públicos quanto o catálogo (quem tem o `runId` vê o vídeo de um clipe da Blender; não há dado pessoal). A ADR 0013 registra as duas emendas.
- **Expiração:** regra de ciclo de vida do R2 apagando objetos com **1 dia** (o menor prazo da regra; a ADR 0012 falava em "algumas horas") nos prefixos `demo/runs/` e `m/demo-` **[decisão do Claude]**. Se a regra não puder ir para o Terraform (o bucket da fase 1 está fora dele), vira passo manual no guia.
- O registro do run continua no banco (histórico do "raio-x"); a API marca o resultado como expirado pela idade: 23 h depois de pronto, 1 h antes de a regra de 1 dia poder apagar os segmentos.
- Cópias em cache podem sobreviver ao objeto até o TTL do cache; aceitável para a demonstração.

### 5.7 Infraestrutura e deploy
- **Terraform:** worker + layer do FFmpeg, guard, papéis IAM, configuração assíncrona com DLQ (SQS), EventBridge Scheduler, parâmetros SSM novos (credenciais do R2 para o worker, token de análise do Cloudflare), permissões novas da Lambda da API, e a regra de ciclo de vida do R2 se o provider permitir.
- **Deploy:** o workflow do GitHub Actions passa a publicar a API, o worker e a guard (mesmo OIDC).
- **Guia `docs/infra/fase-3.md`:** passos manuais do Igor (token do Cloudflare, clipes, apply), no formato dos guias das fases 1 e 2, incluindo a conferência de que Lambda e SQS aparecem na página de Free Tier da conta (spec geral §5.1).
- **`.env.example`** de cada app atualizado com as variáveis reais ao fim da fase.

### 5.8 Camadas (conformidade com a doutrina)
Conforme o padrão local do projeto: na API, controller + DTO `class-validator` → service com Drizzle (como `auth` e `me`); no worker e na guard, handler fino → funções puras testáveis (escada, argumentos, junção, cálculo de uso) + adaptadores de I/O (R2, banco, CloudWatch, Cloudflare, Lambda). Sem exceções.

## 6. ADRs desta fase
- **0013** — Pipeline só para clipes de demonstração; catálogo continua pela CLI. Emenda o ADR 0003 (fim do prefixo `users/`, CORS aberto mantido, master da demonstração em `m/demo-{runId}/`).
- **0014** — Invocação assíncrona da Lambda em vez de SQS como gatilho (consulta da fila vazia; SQS fica como DLQ).
- **0015** — Worker grava o progresso direto no Postgres, com esquema compartilhado.
- **0016** — Trava mínima: métricas oficiais de hora em hora, concorrência 0, liberação manual.

## 7. Testes
- **Unitários:** escada e argumentos (os atuais continuam passando após a extração), cálculo de GB-s e percentuais, decisão da trava (limiar, falha fechada), montagem do master, detecção de execução expirada.
- **Integração (Postgres local):** limites da API (run ativo, cota diária, trava, concorrência de duas requisições), junção atômica do worker (4 estados finais simultâneos montam o master uma vez só), sucesso parcial (master só com as `done`; 0 `done` → `failed`), varredura de execução vencida pelo `GET` e pela guard disparando a montagem, idempotência da nova tentativa e da montagem.
- **Worker com FFmpeg real:** um teste que converte um clipe pequeno de fixture localmente (o repositório já tem fixtures de mídia), marcado para rodar no CI se o tempo couber.
- **Front:** estados da página (visitante, não confirmado, confirmado, trava, cota esgotada, em andamento, pronto, pronto parcial, falhou, expirado).
- **E2E (Cypress):** fluxo da página com a API local e o worker simulado ou real, a critério do construtor; `checkA11y` na página.

## 8. Fica com o construtor
Nomes de pacotes, tabelas e rotas; memória e timeout do worker dentro do orçamento; recorte exato dos clipes; textos finais das telas (pt-BR, tom das telas atuais); como simular o worker no e2e; código HTTP exato da trava.

## 9. Mudanças após o deploy (2026-12-19)
- **Limite de 3 conversões por conta por dia (UTC)**, além da cota global de 20: sem ele, uma conta sozinha gastava as 20 conversões do dia e tirava a demonstração de todo mundo. Runs falhos contam, como na cota global, menos os de falha alheia ao usuário: worker não acionado (`o worker não pôde ser acionado`) e trava de custo (`pausada pela trava de custo`). Na cota global todos contam, porque ela protege o custo. Resposta: 429 `account_daily_quota`; o `GET /pipeline/status` passa a trazer `accountRemaining` (`null` para visitante).
- **Cada clipe uma vez por dia por conta:** com um run `ready` do mesmo clipe hoje, um novo POST responde 409 `clip_already_converted`; um run falho não bloqueia a nova tentativa (e conta no limite de 3). Motivo: converter de novo o mesmo clipe não mostra nada novo e só gasta a cota. O status traz `convertedToday`, e a página marca o clipe como "Convertido hoje". Ordem das checagens: trava de custo, run ativo, clipe já convertido, limite da conta, cota global.
- **Clipes de 20 s** (eram 30 s): o run medido em produção gastou ~430 GB-s, acima do teto de 300 GB-s por run; encurtar o clipe é o primeiro passo da ordem da §5.3. A duração vem de `CLIP_SECONDS` em `packages/catalog`, que também é a duração padrão do `media:clip`.
- **Preset `veryfast` do x264 no worker** (o catálogo continua no `medium` padrão): com os clipes de 20 s, o run ainda gastou ~376 GB-s (parte do tempo é fixa: baixar o clipe, iniciar o FFmpeg, enviar os segmentos). Um preset mais rápido é o segundo passo da ordem da §5.3; a cota diária e o 1080p ficam como estão.
- **Histórico de conversões da conta (últimas 24 h) na página:** nova rota `GET /pipeline/runs` (com sessão) devolve `{ runs }` com os runs da conta criados nas últimas 24 h, do mais novo para o mais antigo (no máximo 10), cada um no formato do raio-x. A página mostra a lista "Suas conversões" abaixo do raio-x; escolher um item leva o raio-x e o player para aquele run, e o mais recente vem escolhido. Só o run ativo é acompanhado por polling; ao terminar, a lista é buscada de novo. `GET /pipeline/runs/current` continua existindo, mas a página passou a usar a lista. Motivo: as conversões anteriores continuavam disponíveis no R2 e no banco, mas a página só mostrava a última.
