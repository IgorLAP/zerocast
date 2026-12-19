# Fase 3 — pipeline de conversão e trava mínima: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Demonstração "Ver o pipeline em ação": o usuário confirmado dispara a conversão de um clipe curto, 4 Lambdas convertem as qualidades em paralelo, a tela mostra o "raio-x" ao vivo e o resultado toca; uma trava mede o uso de hora em hora e desliga o worker a 80% de qualquer cota grátis.

**Architecture:** A API (NestJS na Lambda) valida limites e invoca o worker de forma assíncrona uma vez por qualidade. O worker (Lambda arm64 com FFmpeg em layer) converte, envia ao R2 e grava progresso direto no Postgres; a última qualidade em estado final monta o master (sucesso parcial). Uma Lambda `guard` agendada mede CloudWatch + Cloudflare, grava snapshots, trava/destrava pela concorrência reservada do worker e varre runs vencidos. Lógica pura e acesso ao banco do pipeline ficam em pacotes compartilhados (`packages/hls`, `packages/db`).

**Tech Stack:** Nx + pnpm, NestJS 11, Drizzle + Postgres (Neon), AWS SDK v3 (Lambda, CloudWatch, S3 para o R2, SSM), Next (App Router) + hls.js, Vitest, Cypress, Terraform (aws ~> 6.74, cloudflare ~> 5.29), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-17-zerocast-fase-3-design.md`

## Global Constraints

- Branch `feat/fase-3-pipeline`; nunca commitar na `main`. Commitar só os arquivos da task; não rodar prettier em Markdown nem em arquivos não tocados. Mensagens de commit terminam com as linhas `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` e `Claude-Session: https://claude.ai/code/session_01R1uCqVGxvQ636XTcs38H7L`.
- Custo zero: nada de ECR, S3, NAT, API Gateway, Step Functions, `GetMetricData` (só `GetMetricStatistics`), `/tmp` acima de 512 MB.
- Qualidades: as 4 da escada atual (`360p`, `480p`, `720p`, `1080p`), limitadas pela largura da fonte como hoje (`selectLadder`).
- Limites: 1 run ativo (`queued`/`processing`) por conta; **20 runs por dia UTC** no total; trava a **80%** de qualquer métrica; falha fechada após **3** medições seguidas com erro; concorrência reservada do worker **8** em operação e **0** travado; idade máxima do evento assíncrono **900 s**; no máximo **1** nova tentativa assíncrona.
- Caminhos no R2: fonte `demo/sources/{clipSlug}.mp4`; qualidades `demo/runs/{runId}/{rendition}/…`; master `m/demo-{runId}/master.m3u8` com variantes `../../demo/runs/{runId}/{rendition}/index.m3u8`; cabeçalhos por `headersFor` (master e playlists `max-age=60`, segmentos imutáveis). Master enviado por último.
- Expiração do resultado: **1 dia** (regra de ciclo de vida do R2 em `demo/runs/` e `m/demo-`).
- Orçamento do worker: média **≤ 300 GB-s por run** (4 qualidades de clipe ~30 s).
- Sucesso parcial: master lista só as qualidades `done`; 4 `done` → `ready`; 1–3 → `ready` com `renditionsFailed > 0`; 0 → `failed`. Trava de custo → run `failed` com motivo `"pausada pela trava de custo"`, sem master.
- Execução vencida: rendition `processing` há mais que `WORKER_TIMEOUT_S + 60 s`, ou `queued` há mais que **15 min**, vira `failed` com motivo `"tempo esgotado"`.
- Textos em pt-BR com acentuação; aviso de trava (spec §4.1): *"Demonstração pausada. Este é um projeto de portfólio que roda 100% dentro das cotas gratuitas de cloud. Para garantir custo zero, a conversão de vídeos é pausada automaticamente quando o uso mensal chega perto do limite. Os filmes do catálogo continuam disponíveis normalmente."*
- Camadas: API controller + DTO → service com Drizzle (padrão local); worker/guard: handler fino → funções puras + adaptadores de I/O injetáveis (para teste).
- Gates por task: `pnpm nx run-many -t lint typecheck test -p <projetos tocados>`; testes com banco precisam do Postgres local (`docker compose up -d postgres`).
- Ao fim da fase: `.env.example` de cada app com as variáveis reais; `docs/infra/fase-3.md` com os passos manuais do Igor.

## Review Focus

1. Duas requisições simultâneas de `POST /pipeline/runs` (mesma conta, ou a 20ª e a 21ª do dia) → só uma passa. Teste na Task 4.
2. As 4 qualidades terminando ao mesmo tempo (ou uma nova tentativa repetindo a conclusão) → o master é montado exatamente uma vez. Teste na Task 2.
3. Uma qualidade morre calada e ninguém está com a página aberta → a guard marca e dispara a montagem; o run não fica preso. Testes nas Tasks 2 e 7.
4. A trava dispara com um run em andamento → o run vira `failed` com o motivo da trava, e uma qualidade que conclui depois não monta master. Testes nas Tasks 2 e 7.
5. Exclusão de conta com run ativo → cascade sem quebrar o worker (a rendition que conclui depois de a linha sumir não lança erro não tratado). Teste na Task 2.

---

### Task 1: Pacote `@zerocast/hls` (extração de `tools/media`)

**Files:**
- Create: `packages/hls/` (package.json no molde de `packages/catalog`, `src/index.ts`, configs de lint/ts/vitest)
- Move (git mv, com os specs): `tools/media/src/ladder.ts`, `ffmpeg-args.ts`, `master-playlist.ts`, `object-headers.ts` → `packages/hls/src/`
- Modify: `tools/media/src/encode.ts`, `upload.ts`, `tools/media/package.json`

**Interfaces:**
- Produces: `@zerocast/hls` exporta `LADDER`, `Rendition`, `RenditionName = Rendition['name']`, `AUDIO_KBPS`, `selectLadder`, `outputHeight`, `buildRenditionArgs`, `headersFor`, `ObjectHeaders` e
  `buildMasterPlaylist(renditions: Rendition[], source: { width: number; height: number }, variantUri: (r: Rendition) => string): string`.

- [ ] **Step 1:** Em `master-playlist.spec.ts`, troque a chamada para a nova assinatura e adicione um caso com `variantUri = (r) => \`../../demo/runs/abc/${r.name}/index.m3u8\`` esperando essas URIs; o caso do catálogo passa `(r) => \`../../catalog/${slug}/${r.name}/index.m3u8\`` e mantém a saída atual byte a byte.
- [ ] **Step 2:** `pnpm nx test hls` → FAIL (pacote/assinatura inexistente).
- [ ] **Step 3:** Mova os arquivos, ajuste a assinatura, crie o pacote e faça a CLI importar de `@zerocast/hls`.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p hls media` → PASS; os testes que já existiam passam sem mudar asserções (só imports e a assinatura do master).
- [ ] **Step 5:** Commit `refactor(media): extrai a lógica de HLS para @zerocast/hls`.

### Task 2: Pacote `@zerocast/db` com o esquema e as operações do pipeline

**Files:**
- Create: `packages/db/` com `src/schema.ts` (movido de `apps/api/src/db/schema.ts`, com `schema.spec.ts`), `src/create-pool.ts` (o `RetryingPool` movido de `create-database.ts`, recebendo `logger: { warn(m: string): void; error(m: string): void }`), `src/pipeline.ts`, `src/pipeline.spec.ts` (integração, Postgres)
- Modify: `apps/api/src/db/create-database.ts` (usa `createPool` com o `Logger` do Nest), todos os imports de `../db/schema.js` na API, `apps/api/drizzle.config.ts` (`schema: '../../packages/db/src/schema.ts'`; migrações continuam em `apps/api/src/db/migrations`), `apps/api/test/setup-db.ts` (`TABLES` + tabelas novas)
- Create: migração gerada por `pnpm nx run api:db:generate`

**Interfaces:**
- Produces (tabelas, nomes TS em camelCase):
  - `pipelineRuns`: `id` uuid pk, `userId` (cascade), `clipSlug` text, `status` enum `pipeline_run_status` (`queued`,`processing`,`ready`,`failed`), `error` text null, `createdAt`, `readyAt` null, `finishedCount` int default 0, `doneCount` int default 0, `masterAssembledAt` null. Índices: `(user_id, status)`, `(created_at)`.
  - `pipelineRenditions`: pk `(runId, name)`, `runId` (cascade), `name` text, `status` enum `pipeline_rendition_status` (`queued`,`processing`,`done`,`failed`), `startedAt`, `finishedAt`, `durationMs`, `outputBytes` bigint, `segmentCount`, `error`, `attempts` int default 0.
  - `usageSnapshots`: `id`, `takenAt`, `metric` text, `value` double, `limit` double, `source` text (`aws`|`cloudflare`).
  - `costLock`: linha única (`id` int pk = 1), `locked` bool default false, `reason` text null, `lockedAt`, `releasedAt`, `consecutiveFailures` int default 0. A migração insere a linha.
  - Em `src/pipeline.ts` (todas recebem `db: NodePgDatabase<typeof schema>`):
    - `startRendition(db, runId, name, now): Promise<'started' | 'run_not_active'>` — `queued|failed(attempt retry)`→`processing`, `attempts+1`, `startedAt`; run `queued`→`processing`. Retorna `run_not_active` se o run não existe ou está `failed`/`ready`.
    - `finishRendition(db, runId, name, result: { status: 'done'; durationMs; outputBytes; segmentCount } | { status: 'failed'; error }, now): Promise<{ shouldAssemble: boolean }>` — idempotente: só conta na junção se a rendition ainda não estava em estado final; incrementa `finishedCount` (e `doneCount` se `done`) num único `UPDATE … RETURNING`; `shouldAssemble` é true só para quem levou `finishedCount` a 4 com o run ainda não `failed`.
    - `claimAssembly(db, runId, now): Promise<{ doneRenditions: string[] } | null>` — marca `masterAssembledAt` se nulo (atômico) e devolve as `done`; `null` se já montado, se o run é `failed`, ou se `finishedCount < 4`.
    - `completeRun(db, runId, doneCount, now)` — `doneCount > 0` → `ready` + `readyAt`; `0` → `failed` com `"nenhuma qualidade foi convertida"`.
    - `markStaleRenditions(db, now, workerTimeoutS): Promise<string[]>` — aplica a regra de vencimento das Global Constraints usando `finishRendition` (para contar na junção) e devolve os `runId` cujo `shouldAssemble` virou true.
    - `failActiveRuns(db, reason, now): Promise<number>` — runs `queued`/`processing` → `failed` com `reason`; renditions não finais → `failed`.
- [ ] **Step 1: Testes de integração que falham** em `pipeline.spec.ts` (mesmo setup de banco da API): junção com 4 `finishRendition` concorrentes (`Promise.all`) → exatamente um `shouldAssemble`; repetir `finishRendition` da mesma rendition não incrementa; `claimAssembly` concorrente → um só não-nulo; sucesso parcial (2 done/2 failed → `doneRenditions` com 2, `completeRun` → `ready`); 0 done → `failed`; `markStaleRenditions` marca `processing` vencida e `queued` > 15 min e devolve o run para montar; `failActiveRuns` com um run em andamento → `failed` com o motivo e `finishRendition` posterior devolve `shouldAssemble: false`; `startRendition` em run inexistente (conta excluída) → `run_not_active` e `finishRendition` em run inexistente resolve sem lançar.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** Mover esquema/pool, criar tabelas, gerar migração, implementar `pipeline.ts`. A API continua com o mesmo comportamento.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p db api` → PASS (a suíte da API inteira é a rede da mudança de imports).
- [ ] **Step 5:** Commit `feat(db): pacote compartilhado com o esquema e as operações do pipeline`.

### Task 3: Contratos e clipes

**Files:**
- Modify: `packages/contracts/src/` (novo `pipeline.ts` exportado no `index.ts`), `packages/catalog/src/` (novo `demo-clips.ts` exportado)

**Interfaces:**
- Produces:
  - `DemoClip { slug: string; title: string; filmSlug: string; durationSeconds: number; posterPath: string }` e `demoClips: readonly DemoClip[]` (3 itens, um por filme do catálogo, `posterPath` do filme de origem; slugs `big-buck-bunny-clip`, `sintel-clip`, `tears-of-steel-clip`; `durationSeconds` definitivo vem do recorte da Task 10 — use 30 até lá) e `getDemoClip(slug)`.
  - `CreatePipelineRunRequest { clipSlug: string }`, `CreatePipelineRunResponse { runId: string }`.
  - `PipelineRenditionView { name: '360p'|'480p'|'720p'|'1080p'; status: 'queued'|'processing'|'done'|'failed'; queuedMs: number|null; durationMs: number|null; outputBytes: number|null; segmentCount: number|null; error: string|null }`.
  - `PipelineRunView { id; clipSlug; status: 'queued'|'processing'|'ready'|'failed'; error: string|null; createdAt: string; readyAt: string|null; renditions: PipelineRenditionView[]; masterUrlPath: string|null; expired: boolean }` — `masterUrlPath` = `m/demo-{id}/master.m3u8` quando `ready` e não expirado; `expired` = `ready` há mais de 24 h.
  - `PipelineStatusView { locked: boolean; dailyRemaining: number }`.
- [ ] **Step 1:** Spec de `demo-clips` (3 clipes, `filmSlug` existe no catálogo, `getDemoClip` desconhecido → `undefined`).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `pnpm nx run-many -t lint typecheck test -p contracts catalog` → PASS.
- [ ] **Step 5:** Commit `feat(contracts): tipos do pipeline e clipes de demonstração`.

### Task 4: Módulo `pipeline` da API

**Files:**
- Create: `apps/api/src/pipeline/` (`pipeline.module.ts`, `pipeline.controller.ts`, `pipeline.service.ts`, `dto/create-run.dto.ts`, `worker-invoker.ts`, `pipeline.e2e.spec.ts`, `run-view.ts` + spec)
- Modify: `apps/api/src/app.module.ts`, `apps/api/src/config/env.ts` (+spec), `apps/api/package.json` (`@aws-sdk/client-lambda`)

**Interfaces:**
- Consumes: Tasks 2 e 3.
- Produces:
  - Env: `WORKER_FUNCTION_NAME` (obrigatória em produção), `WORKER_INVOKER` (`aws`|`fake`, default `fake` fora de produção), `WORKER_TIMEOUT_S` (default 300), `WORKER_RESERVED_CONCURRENCY` (default 8).
  - `WORKER_INVOKER` token; `interface WorkerInvoker { convert(runId: string, rendition: RenditionName): Promise<void>; assemble(runId: string): Promise<void> }`. `AwsWorkerInvoker` usa `InvokeCommand` com `InvocationType: 'Event'` e payload `{ runId, rendition }` / `{ runId, action: 'assemble' }`. `FakeWorkerInvoker` (dev/teste/e2e) registra as chamadas e, se `FAKE_WORKER_AUTOCOMPLETE=true`, conclui as 4 qualidades com métricas sintéticas e fecha o run via `@zerocast/db` (`claimAssembly` + `completeRun`), sem enviar arquivos **[ruling do plano: o e2e não roda FFmpeg nem R2; o Cypress verifica o estado "Pronto" e a presença do player, não a reprodução]**.
  - Rotas (todas sob o CSRF/origin guards globais):
    - `GET /pipeline/status` (público) → `PipelineStatusView`.
    - `POST /pipeline/runs` (sessão) → `202 CreatePipelineRunResponse`. Erros com `code`: `email_not_confirmed` 403, `unknown_clip` 400, `cost_lock` 423, `run_in_progress` 409 (corpo inclui `runId`), `daily_quota` 429.
    - `GET /pipeline/runs/current` (sessão) → `PipelineRunView | null` (o mais recente da conta, ativo ou concluído nas últimas 24 h).
    - `GET /pipeline/runs/:id` (sessão, só o dono; outro → 404) → `PipelineRunView`; antes de responder chama `markStaleRenditions` e `invoker.assemble` para cada run devolvido.
- [ ] **Step 1: Testes e2e que falham** (molde de `progress.e2e.spec.ts`, com `FakeWorkerInvoker`): visitante → 401 nas rotas de sessão; não confirmado → 403; clipe desconhecido → 400; sucesso → 202 e 4 `convert` com as qualidades certas, 4 renditions `queued`; segundo POST com run ativo → 409 com o mesmo `runId`; **dois POSTs simultâneos da mesma conta → um 202 e um 409**; 21º run do dia → 429, e com 19 já criados **dois POSTs simultâneos de contas diferentes → um 202 e um 429**; trava ativa → 423 e `status.locked=true`; falha do `invoker.convert` → run `failed` com motivo e resposta 502 `worker_unavailable`; `GET` de run alheio → 404; `GET` com rendition vencida → `failed` "tempo esgotado" e `assemble` chamado; `GET /pipeline/status` → `dailyRemaining` correto; exclusão de conta → runs somem.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implementar.** Limites numa transação com `pg_advisory_xact_lock` (uma chave global para a cota diária; a mesma transação checa a trava e o run ativo da conta) — garante o item 1 do Review Focus. Criar run + renditions na transação; invocar fora dela; em falha de invocação, marcar `failed` (`"o worker não pôde ser acionado"`).
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p api` → PASS.
- [ ] **Step 5:** Commit `feat(api): rotas da demonstração do pipeline`.

### Task 5: Trava na API (leitura e liberação)

**Files:**
- Create: `apps/api/src/cost-lock/` (`cost-lock.module.ts`, `cost-lock.controller.ts`, `cost-lock.service.ts`, `worker-concurrency.ts`, `cost-lock.e2e.spec.ts`)
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Produces: `WORKER_CONCURRENCY` token, `interface WorkerConcurrency { set(value: number): Promise<void> }` (AWS: `PutFunctionConcurrency` no `WORKER_FUNCTION_NAME`; fake em teste). `POST /admin/cost-lock/release` (`@Roles('admin')`) → `204`; destrava (`locked=false`, `releasedAt`, `consecutiveFailures=0`) e chama `set(WORKER_RESERVED_CONCURRENCY)`; se `set` falhar, a trava continua ativa e responde 502.
- [ ] **Step 1:** e2e: `user` → 403; `demo_admin` → 403; admin com trava ativa → 204, `GET /pipeline/status` → `locked:false`, `set(8)` chamado; falha do `set` → 502 e continua travado.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** gate da API → PASS.
- [ ] **Step 5:** Commit `feat(api): liberação manual da trava de custo`.

### Task 6: App `worker` (conversão e montagem)

**Files:**
- Create: `apps/worker/` (`package.json`/`project.json` com target `build` no molde de `apps/api/scripts/bundle.mjs` — esbuild sem swc —, `src/handler.ts`, `src/convert.ts`, `src/assemble.ts`, `src/ffmpeg.ts`, `src/r2.ts`, `src/config.ts`, specs)
- Modify: `.github/workflows/ci.yml` (instalar `ffmpeg` via apt no job de testes)

**Interfaces:**
- Consumes: `@zerocast/hls`, `@zerocast/db` (`startRendition`, `finishRendition`, `claimAssembly`, `completeRun`), `getDemoClip`.
- Produces:
  - `handler(event: { runId: string; rendition: RenditionName } | { runId: string; action: 'assemble' })`.
  - `interface Storage { download(key: string, file: string): Promise<void>; uploadDir(dir: string, prefix: string): Promise<{ bytes: number; files: number }>; put(key: string, body: string): Promise<void> }` — implementação S3 do R2 com `headersFor` em cada objeto.
  - `interface Encoder { encode(input: string, outDir: string, r: Rendition, fps: number): Promise<{ segmentCount: number }> }` — `spawn` de `FFMPEG_PATH` (default `/opt/bin/ffmpeg`) com `buildRenditionArgs`.
  - `convertRendition(deps: { db; storage; encoder; probe; now(): Date; tmpDir: string }, runId, rendition): Promise<void>` — fluxo da spec §5.3 (start → download → probe → encode → upload em `demo/runs/{runId}/{rendition}/` → finish; erro em qualquer etapa → `finish failed` com mensagem legível; sempre limpa o tmp; se `shouldAssemble`, chama `assembleRun`).
  - `assembleRun(deps, runId): Promise<void>` — `claimAssembly`; com `doneRenditions` vazia → `completeRun(0)`; senão gera o master com `buildMasterPlaylist(…, (r) => \`../../demo/runs/${runId}/${r.name}/index.m3u8\`)`, envia em `m/demo-{runId}/master.m3u8` e `completeRun`.
  - Config: SSM (`SSM_PREFIX`, mesmo `loadSecretsFromSsm`) com `DATABASE_URL`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
- [ ] **Step 1: Testes que falham:** com fakes de `storage`/`encoder` e banco real: sucesso grava métricas e chaves certas; falha do encoder → `failed` com motivo e tmp limpo; a 4ª conclusão monta o master só com as `done` e o envia por último; run `failed` pela trava → nada montado; `assemble` repetido → um envio só; evento de run inexistente → termina sem lançar. **Encoder real:** um teste que converte a fixture de `tools/media/src/__fixtures__` em 360p, `describe.runIf(ffmpegDisponível)`, verificando playlist e segmentos.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `pnpm nx run-many -t lint typecheck test build -p worker` → PASS; anote o tamanho do zip.
- [ ] **Step 5:** Commit `feat(worker): conversão por qualidade e montagem do master`.

### Task 7: Lambda `guard` (medição, trava e varredura)

**Files:**
- Create: `apps/worker/src/guard/` (`handler.ts`, `usage.ts` (puro), `decide.ts` (puro), `aws-metrics.ts`, `cloudflare-metrics.ts`, `apply.ts`, specs); o build do worker gera um segundo zip `guard.zip` (ou o mesmo zip com dois handlers — escolha do construtor, registrada)

**Interfaces:**
- Produces:
  - `FREE_LIMITS` (mensais): `lambdaRequests: 1_000_000`, `lambdaGbSeconds: 400_000`, `sqsRequests: 1_000_000`, `r2StorageGb: 10`, `r2ClassA: 1_000_000`, `r2ClassB: 10_000_000`.
  - `computeUsage(input: { functions: { memoryMb: number; invocations: number; durationMsSum: number }[]; sqsRequests: number; r2: { storageBytes: number; classA: number; classB: number } }): { metric: keyof typeof FREE_LIMITS; value: number; limit: number }[]`.
  - `decide(state: { locked: boolean; consecutiveFailures: number }, outcome: { ok: true; usage: … } | { ok: false; error: string }): { lock: boolean; reason: string | null; consecutiveFailures: number }` — ok com alguma métrica ≥ 0,8 × limite → trava com motivo `"<métrica> em N% da cota"`; ok abaixo → zera falhas, **não destrava** (só manual); erro → `consecutiveFailures+1`, trava com `"medição indisponível"` ao chegar a 3.
  - `aws-metrics`: `ListFunctions` (paginado) + `GetMetricStatistics` (`AWS/Lambda` `Invocations` Sum e `Duration` Sum por `FunctionName`, do 1º dia do mês UTC até agora, período 1 dia) e `ListQueues` + `GetMetricStatistics` (`AWS/SQS` `NumberOfMessagesSent`, `NumberOfMessagesReceived`, `NumberOfMessagesDeleted`, `NumberOfEmptyReceives`, Sum).
  - `cloudflare-metrics`: GraphQL `https://api.cloudflare.com/client/v4/graphql` com `r2StorageAdaptiveGroups` (máximo de `payloadSize` + `metadataSize` no mês, somado por bucket) e `r2OperationsAdaptiveGroups` (soma de `requests` por `actionType`, classificando em A/B pela tabela oficial do R2), todos os buckets da conta. Token `CLOUDFLARE_ANALYTICS_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` via SSM.
  - `apply`: grava snapshots; se `lock` e ainda não travado → `costLock` travado, `failActiveRuns(db, "pausada pela trava de custo")`, `PutFunctionConcurrency(worker, 0)`; sempre roda `markStaleRenditions` e invoca `assemble` para os runs devolvidos.
- [ ] **Step 1: Testes que falham:** `computeUsage` (GB-s = Σ duração s × memória GB por função; classes A/B); `decide` (79% não trava, 80% trava, 3 erros seguidos travam, ok zera o contador, travado continua travado); `apply` com fakes (trava → concorrência 0 + runs falhados uma única vez; varredura dispara `assemble`); adaptadores com respostas gravadas (fixtures JSON) — sem chamada de rede.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** gate do worker → PASS.
- [ ] **Step 5:** Commit `feat(worker): guard da trava de custo e varredura de runs vencidos`.

### Task 8: Página `/pipeline` no Next

**Files:**
- Create: `apps/web/src/app/pipeline/` (`page.tsx`, `pipeline-demo.tsx`, `run-xray.tsx`, `use-pipeline-run.ts`, specs), `apps/web/src/lib/api/pipeline.ts` (+spec)
- Modify: `apps/web/src/app/conta/account-page.tsx` (+spec: o aviso "chega em breve" vira link "Ver o pipeline em ação" para `/pipeline`), `apps/web/src/app/pages.spec.tsx` (título "Pipeline em ação")

**Interfaces:**
- Consumes: rotas da Task 4, `demoClips`, `VideoPlayer` (`src` = `mediaUrl(masterUrlPath)`; sem `filmSlug`, então não grava progresso).
- Produces: `usePipelineRun(runId: string | null)` com polling a cada **1500 ms** enquanto `status ∈ {queued, processing}`, parando em estado final e ao desmontar.
- [ ] **Step 1: Testes que falham** (molde dos specs atuais, `apiFetch` mockado): visitante → explicação + link `/entrar?next=/pipeline`; não confirmado → pedido de confirmação + botão de reenvio; confirmado → 3 clipes e botão "Converter" por clipe; `locked` → aviso de trava exato e sem botões; `dailyRemaining 0` → "As conversões de hoje acabaram; volte amanhã."; POST 409 → passa a acompanhar o `runId` devolvido; em andamento → uma linha por qualidade com estado; pronto → métricas por qualidade, tempo total e o player; pronto parcial → "Pronto (3 de 4 qualidades)" e o motivo da que falhou; falhou → motivo em `role=alert`; expirado → "O vídeo convertido foi apagado; converta de novo para assistir." sem player; o polling para em estado final (fake timers).
- [ ] **Step 2:** FAIL. **Step 3:** implementar (a11y: `role=status` com `aria-live` para mudanças de estado, sem anunciar cada tick). **Step 4:** `pnpm nx run-many -t lint typecheck test -p web` → PASS.
- [ ] **Step 5:** Commit `feat(web): página da demonstração do pipeline com o raio-x`.

### Task 9: Fluxo no Cypress

**Files:**
- Modify: `apps/web-e2e/project.json` (env da API no e2e: `WORKER_INVOKER=fake`, `FAKE_WORKER_AUTOCOMPLETE=true`), `apps/web-e2e/src/e2e/` (novo `pipeline.cy.ts`)

- [ ] **Step 1:** Teste: cadastro + confirmação (molde de `account.cy.ts`) → `/pipeline` → "Converter" no primeiro clipe → "Pronto" visível com as 4 qualidades → player presente → `checkA11y` na página nos estados inicial e pronto; visitante vê o link de entrar.
- [ ] **Step 2:** `pnpm nx e2e web-e2e` → PASS (todos os specs).
- [ ] **Step 3:** Commit `test(e2e): fluxo da demonstração do pipeline`.

### Task 10: Comando `media:clip`

**Files:**
- Create: `tools/media/src/clip.ts`, `tools/media/src/clip-args.ts` (+spec)
- Modify: `package.json` raiz (`"media:clip": "tsx tools/media/src/clip.ts"`)

**Interfaces:**
- Produces: `buildClipArgs(input: string, output: string, startSeconds: number, durationSeconds: number): string[]` (reencode único em H.264/AAC 1080p, `-movflags +faststart`); CLI `pnpm media:clip <arquivo-fonte> <clipSlug> <início-s> [duração-s=30]` que gera o MP4 e envia para `demo/sources/{clipSlug}.mp4` (mesmo cliente R2 e variáveis do `media:upload`, `Content-Type: video/mp4`, `Cache-Control: private, no-store`).
- [ ] **Step 1:** spec de `buildClipArgs` (ordem `-ss` antes de `-i`, `-t`, codecs, faststart).
- [ ] **Step 2:** FAIL. **Step 3:** implementar; se a duração final mudar, atualizar `durationSeconds` em `demoClips`. **Step 4:** gate `media` → PASS.
- [ ] **Step 5:** Commit `feat(media): comando para recortar e enviar os clipes de demonstração`.

### Task 11: Infraestrutura e deploy

**Files:**
- Create: `infra/terraform/worker.tf`, `infra/terraform/guard.tf`, `infra/terraform/r2-lifecycle.tf`
- Modify: `infra/terraform/lambda.tf` (env da API: `WORKER_FUNCTION_NAME`, `WORKER_INVOKER = "aws"`, `WORKER_TIMEOUT_S`, `WORKER_RESERVED_CONCURRENCY`; política IAM `lambda:InvokeFunction` e `lambda:PutFunctionConcurrency` só no ARN do worker), `ssm.tf` (comentário com os parâmetros novos em `/zerocast/worker/`), `variables.tf`, `outputs.tf`, `github-oidc.tf` (deploy pode `UpdateFunctionCode` no worker e na guard), `.github/workflows/deploy-api.yml` (build e publicação do worker e da guard, depois da API)

**Interfaces:**
- Worker: `zerocast-worker`, nodejs24.x, arm64, memória e timeout definidos pelo construtor dentro do orçamento (ponto de partida 2048 MB / 300 s), `ephemeral_storage` 512, `reserved_concurrent_executions = var.worker_reserved_concurrency` (default 8) com `lifecycle.ignore_changes` nesse campo (a trava o altera em tempo de execução), layer `ffmpeg` a partir de `var.ffmpeg_layer_zip_path`, `aws_lambda_function_event_invoke_config` com `maximum_retry_attempts = 1`, `maximum_event_age_in_seconds = 900` e `destination_config.on_failure` → `aws_sqs_queue.worker_dlq` (retenção 14 dias). Log group com retenção 14 dias.
- Guard: `zerocast-guard`, nodejs24.x, arm64, 256 MB, 60 s, `reserved_concurrent_executions = 1`; IAM: `cloudwatch:GetMetricStatistics`, `lambda:ListFunctions`, `sqs:ListQueues`, `lambda:PutFunctionConcurrency` e `lambda:InvokeFunction` só no worker, SSM de `/zerocast/worker/`. `aws_scheduler_schedule` `rate(1 hour)` com papel próprio para invocar a guard.
- R2: `cloudflare_r2_bucket_lifecycle` no bucket de mídia com regras de expiração de 1 dia para `demo/runs/` e `m/demo-` **se** o provider permitir gerenciar só o lifecycle de um bucket criado fora do Terraform; senão, o arquivo não é criado e o passo vai para o guia (registre a escolha).
- [ ] **Step 1:** `terraform fmt -check -recursive` e `terraform validate` (rodar dentro de `infra/terraform`, `init -backend=false`) → PASS. Não rodar `apply` (é do Igor).
- [ ] **Step 2:** Workflow: `actionlint` se disponível; senão revisão manual. Ordem: build API e worker → migrações → seed → publica API → publica worker e guard (`update-function-code` + `wait function-updated`) → fumaça (`/films` e `GET /pipeline/status`).
- [ ] **Step 3:** Commit `feat(infra): worker, guard, DLQ, agendamento e deploy da fase 3`.

### Task 12: Documentação

**Files:**
- Create: `docs/adr/0013-pipeline-so-para-clipes-de-demonstracao.md`, `0014-invocacao-assincrona-em-vez-de-sqs-como-gatilho.md`, `0015-worker-grava-direto-no-postgres.md`, `0016-trava-minima-de-custo.md` (formato dos ADRs atuais; 0013 emenda o 0003), `docs/infra/fase-3.md` (passos do Igor, formato dos guias 1 e 2: parâmetros SSM em `/zerocast/worker/`, token de análise do Cloudflare, layer do FFmpeg (origem, licença, como gerar o zip), `media:clip` dos 3 clipes, `terraform apply`, regra de ciclo de vida se manual, verificação em produção, conferência da Free Tier com Lambda e SQS aparecendo, registro do GB-s medido por run)
- Modify: `docs/superpowers/specs/2026-12-07-zerocast-design.md` (§4.3 e §7: nota apontando para a spec da fase 3), `docs/superpowers/specs/2026-12-09-zerocast-fase-2-design.md` (§1 item 3: nota), `apps/api/.env.example`, `apps/worker/.env.example`, `README.md` (seção curta do pipeline e da trava)

- [ ] **Step 1:** Escrever; cada ADR com contexto, decisão e consequências tirados da spec (§2, §5.3–5.6).
- [ ] **Step 2:** Conferir que todo `.env.example` lista exatamente as variáveis lidas pelo `config`/`env` de cada app (grep das chaves).
- [ ] **Step 3:** Commit `docs: ADRs e guia da fase 3`.
