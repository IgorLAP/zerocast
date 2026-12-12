# zerocast — Fase 2 (API e contas) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** API NestJS em AWS Lambda (atrás de CloudFront em `api.zerocast.dev`) com PostgreSQL no Neon, contas com confirmação de e-mail, catálogo servido pela API com ISR no Next, "continuar assistindo", "minha lista", e infraestrutura em Terraform com deploy por GitHub Actions via OIDC.

**Architecture:** Novo app `apps/api` (NestJS, ESM) que roda como servidor HTTP local e como handler de Lambda (Function URL, via `@codegenie/serverless-express`). Drizzle sobre `pg` fala com Postgres (Docker local, Neon em produção). O Next (`apps/web`) passa a buscar o catálogo da API no servidor com `revalidate: 300` e chama a API do navegador (`credentials: 'include'`) para conta, lista e progresso; a sessão é um cookie `httpOnly` em `.zerocast.dev`. Terraform em `infra/terraform` cria Lambda, IAM, CloudFront, ACM, OIDC do GitHub e DNS no Cloudflare; o estado fica num bucket R2 privado.

**Tech Stack:** Nx 24, pnpm, TypeScript strict, NestJS (versão estável atual), Drizzle ORM + drizzle-kit, `pg`, `hash-wasm` (argon2id em WASM, sem binário nativo), zod (validação de env), class-validator/class-transformer (DTOs), `@codegenie/serverless-express`, esbuild + `@swc/core` (bundle com metadados de decorators), Vitest + `unplugin-swc` + supertest, Next.js 16 (ISR), Cypress, Terraform ≥ 1.10 (providers `hashicorp/aws`, `cloudflare/cloudflare`), AWS Lambda (`nodejs24.x`, arm64), CloudFront (plano Free), ACM, SSM Parameter Store (Standard), Neon, Resend (API HTTP), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-09-zerocast-fase-2-design.md` (e a spec geral `docs/superpowers/specs/2026-12-07-zerocast-design.md` §5.1 e §6)

## Global Constraints

- **Custo zero:** nenhum serviço pode gerar cobrança de uso; só cotas gratuitas permanentes, preferindo as que bloqueiam em vez de cobrar excedente. Não usar S3, API Gateway, Secrets Manager (pago) nem NAT. Segredos da Lambda em **SSM Parameter Store Standard** (gratuito).
- **Branch:** todo o trabalho na branch `fase-2-api-contas`; commit ao fim de cada task depois da revisão aprovada; nunca commitar na `main`. Antes de cada commit: `git ls-files | grep -E '(^|/)\.env' | grep -v '\.env\.example$'` → vazio; `git ls-files | grep -E '\.tfstate|\.tfvars$'` → vazio.
- **Segredos** nunca no repositório nem no chat. O Igor cria contas, tokens e parâmetros nos painéis (passos marcados **[Igor]**), seguindo `docs/infra/fase-2.md`.
- **Cobertura ≥ 80%** (lines, branches, functions, statements) em todo projeto com testes unitários, usando `coverageThresholds` de `vitest.shared.ts`; o CI falha abaixo disso.
- **TypeScript strict**; **Node 24**; **pnpm**; versões **exatas** no `package.json` (sem `^`/`~`), fixadas no momento da instalação.
- **Textos de interface em pt-BR**; nomes de código em inglês; mensagens de erro da API (`message`) em pt-BR, prontas para exibir.
- **Região AWS:** `sa-east-1` (Lambda, SSM, IAM). Certificado ACM do CloudFront em `us-east-1`. Neon em `sa-east-1`.
- **Domínio:** API em `https://api.zerocast.dev` (subdomínio de um nível); site em `https://zerocast.dev`.
- **Cookie de sessão:** nome `zc_session`, `HttpOnly; Secure; SameSite=Lax; Path=/`, `Domain=.zerocast.dev` em produção (sem `Domain` em desenvolvimento), validade 30 dias com renovação deslizante. Cookie de dica para a UI: `zc_logged=1`, mesmos atributos **sem** `HttpOnly`. No banco só o **hash SHA-256** do token.
- **Cabeçalho de origem:** o CloudFront envia `x-origin-secret: <segredo>`; a API responde **403** a toda requisição sem o valor correto quando `ORIGIN_SECRET` estiver configurado (obrigatório quando `NODE_ENV=production`).
- **CSRF:** métodos que alteram estado (POST, PUT, PATCH, DELETE) exigem `Origin` presente na lista `CORS_ORIGINS`; os que têm corpo exigem `Content-Type: application/json`. Caso contrário, 403.
- **Senha:** mínimo **10** caracteres, máximo 128; argon2id (`hash-wasm`) com memória 19456 KiB, 2 iterações, paralelismo 1, sal aleatório de 16 bytes, saída codificada.
- **Token de confirmação de e-mail:** uso único, validade **24 h**; 32 bytes aleatórios em base64url; no banco só o hash SHA-256.
- **Rate limits:** cadastro 5/IP/hora; login 10/IP/15 min e 5/e-mail/15 min; reenvio de confirmação 3/usuário/hora. Excedido → 429 com `code: 'rate_limited'`. IP do cliente: cabeçalho `cloudfront-viewer-address` (parte antes do último `:`), senão `req.ip`.
- **E-mail:** normalizado com `trim().toLowerCase()` em cadastro e login.
- **Cadastro:** resposta **idêntica** (202, corpo `{}`) se o e-mail já existir; nesse caso nada é enviado.
- **Papéis:** `user | demo_admin | admin`. Rotas de escrita administrativas exigem `admin`; `demo_admin` recebe 403.
- **Progresso:** "assistido" quando `position ≥ 95%` da duração; "Continuar assistindo" mostra progresso entre 5% e 95%. O player salva a cada **15 s** de reprodução, ao pausar e ao sair da página.
- **ISR:** catálogo e páginas de filme com `revalidate = 300`.
- **Variáveis de ambiente** documentadas em `.env.example` por app, iguais às reais ao fim da fase (`apps/web`, `apps/api`, `infra/terraform/terraform.tfvars.example`, `tools/media`).
- **ADRs** em `docs/adr/` (formato curto: contexto, decisão, consequências), numeração a partir de `0006`.
- **Shell:** Windows com Git Bash; Docker Desktop para o Postgres local.

## Review Focus

1. **API fora do ar ou fria enquanto alguém assiste** → o filme continua tocando; falhas ao salvar progresso são silenciosas (sem alertas repetidos); as faixas "Continuar assistindo"/"Minha lista" simplesmente não aparecem. (Task 12 e Task 13)
2. **Link de confirmação clicado duas vezes, expirado ou adulterado** → mensagem amigável em pt-BR com opção de reenviar, nunca erro 500. (Task 6 e Task 12)
3. **Cookie `zc_logged` presente mas sessão expirada/revogada** → a API responde 401, o front apaga a dica e o cabeçalho volta a mostrar "Entrar". (Task 5 e Task 12)
4. **Duas abas salvando progresso ao mesmo tempo** → última escrita vence, sem 500 por conflito de chave (upsert com `ON CONFLICT`). (Task 7)
5. **E-mail com maiúsculas/espaços (`" Foo@X.com "`)** → mesma conta no cadastro e no login. (Task 6)

---

## Estrutura de arquivos

```
docker-compose.yml                         Postgres 17 local (dev e testes)
packages/contracts/src/
  auth.ts  me.ts  api-error.ts  film.ts(+requests)   tipos compartilhados API ↔ web
apps/api/
  package.json  project.json  tsconfig*.json  vitest.config.ts  eslint.config.mjs
  drizzle.config.ts  .env.example
  scripts/bundle.mjs                       esbuild + swc → dist/lambda/index.mjs (+ zip)
  src/
    main.ts                                servidor local (porta API_PORT, padrão 3333)
    lambda.ts                              handler da Lambda (cacheia o app entre invocações)
    app.module.ts  create-app.ts           montagem do Nest (cookies, CORS, pipes, filtro)
    config/env.ts  config/ssm.ts           validação de env (zod) e carga de segredos do SSM
    common/origin-secret.guard.ts  csrf.guard.ts  api-exception.filter.ts  client-ip.ts
    db/schema.ts  db/db.module.ts  db/migrate.ts  db/seed.ts  db/migrations/*
    auth/password.ts  tokens.ts  sessions.service.ts  session.guard.ts  roles.guard.ts
         current-user.decorator.ts  rate-limit.service.ts  auth.service.ts  auth.controller.ts  dto/*
    mail/mailer.ts  resend.mailer.ts  log.mailer.ts  file.mailer.ts  mail.module.ts
    films/films.repository.ts  films.controller.ts  films.module.ts  dto/*
    me/progress.*  watchlist.*  me.controller.ts  me.module.ts
  test/setup-db.ts  test/app.ts            banco de teste e app de teste
apps/web/src/
  lib/api/config.ts  lib/api/films.ts  lib/api/client.ts  lib/session-hint.ts  lib/progress.ts
  app/cadastro  app/confirmar  app/entrar  app/conta  app/privacidade   (page.tsx + spec)
  components/account-menu.tsx  home-rows.tsx  watchlist-button.tsx
  components/player/use-watch-progress.ts  (video-player.tsx modificado)
apps/web-e2e/  (e2e com API real + Postgres; caixa de saída de e-mail em arquivo)
infra/terraform/  versions.tf backend.tf providers.tf variables.tf lambda.tf ssm.tf
                  cloudfront.tf acm.tf dns.tf github-oidc.tf outputs.tf terraform.tfvars.example
.github/workflows/ci.yml (modificado)  deploy-api.yml (novo)
docs/infra/fase-2.md  docs/adr/0006..0012  README.md
```

---

### Task 1: Contratos compartilhados da API

**Files:**
- Create: `packages/contracts/src/auth.ts`, `packages/contracts/src/me.ts`, `packages/contracts/src/api-error.ts`
- Modify: `packages/contracts/src/film.ts`, `packages/contracts/src/index.ts`

**Interfaces:**
- Produces (todos exportados de `@zerocast/contracts`):
  - `type Role = 'user' | 'demo_admin' | 'admin'`
  - `interface Me { id: string; email: string; role: Role; emailConfirmed: boolean }`
  - `interface RegisterRequest { email: string; password: string; acceptedPrivacy: true }`
  - `interface LoginRequest { email: string; password: string }`
  - `interface ConfirmEmailRequest { token: string }`
  - `interface DeleteAccountRequest { password: string }`
  - `interface WatchProgress { filmSlug: string; positionSeconds: number; durationSeconds: number; updatedAt: string }` (ISO 8601)
  - `interface SaveProgressRequest { positionSeconds: number; durationSeconds: number }`
  - `interface WatchlistItem { filmSlug: string; addedAt: string }`
  - `type ApiErrorCode = 'validation_failed' | 'unauthenticated' | 'forbidden' | 'not_found' | 'rate_limited' | 'invalid_credentials' | 'invalid_token' | 'internal'`
  - `interface ApiError { statusCode: number; code: ApiErrorCode; message: string }`
  - `type CreateFilmRequest = Film`; `type UpdateFilmRequest = Partial<Omit<Film, 'slug'>>`

- [ ] **Step 1: Criar os tipos acima** (somente tipos; `index.ts` reexporta com `export type *`).
- [ ] **Step 2: Verificar** — Run: `pnpm nx run-many -t typecheck build -p contracts web catalog` → sucesso.
- [ ] **Step 3: Commit** — `feat(contracts): tipos de autenticação, conta, progresso e erros da API`

---

### Task 2: Esqueleto do `apps/api` (Nest, config, guardas globais, health)

**Files:**
- Create: `apps/api/package.json` (`"name": "@zerocast/api"`, `"type": "module"`, `nx.name: "api"`, `test.options.coverage: true`), `apps/api/project.json` (targets abaixo), `apps/api/tsconfig.json`, `tsconfig.app.json`, `tsconfig.spec.json` (com `experimentalDecorators` e `emitDecoratorMetadata`), `apps/api/vitest.config.ts` (como o de `packages/catalog`, ambiente `node`, plugin `unplugin-swc`, cobertura excluindo `src/main.ts`, `src/lambda.ts`, `src/db/migrations/**`, `src/db/migrate.ts`, `src/db/seed.ts`, `**/*.module.ts`), `apps/api/eslint.config.mjs`, `apps/api/.env.example`
- Create: `src/main.ts`, `src/app.module.ts`, `src/create-app.ts`, `src/config/env.ts`, `src/common/origin-secret.guard.ts`, `src/common/csrf.guard.ts`, `src/common/api-exception.filter.ts`, `src/common/client-ip.ts`, `src/health/health.controller.ts`
- Create: `docker-compose.yml` (raiz): serviço `postgres` (`postgres:17`, porta `5432`, banco/usuário/senha `zerocast` — apenas local)
- Test: `src/config/env.spec.ts`, `src/common/*.spec.ts`, `src/health/health.e2e.spec.ts`

**Interfaces:**
- Produces:
  - `loadEnv(source?: NodeJS.ProcessEnv): Env` em `config/env.ts`, com `Env`:
    `{ nodeEnv: 'development'|'test'|'production'; port: number /*API_PORT, 3333*/; databaseUrl: string; appBaseUrl: string /*APP_BASE_URL*/; corsOrigins: string[] /*CORS_ORIGINS, separadas por vírgula*/; cookieDomain?: string; cookieSecure: boolean /*COOKIE_SECURE, padrão true*/; originSecret?: string; mailer: 'resend'|'log'|'file'; resendApiKey?: string; mailFrom: string; mailOutboxFile?: string }`
    Regras: `originSecret` obrigatório em produção; `resendApiKey` obrigatório se `mailer='resend'`; `mailOutboxFile` obrigatório se `mailer='file'`. Erro lista todas as variáveis inválidas.
  - Token de injeção `ENV` (provider com o `Env` carregado).
  - `createApp(env: Env): Promise<INestApplication>` em `create-app.ts`: `cookie-parser`, CORS (`origin: env.corsOrigins`, `credentials: true`), `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, `ApiExceptionFilter`, guardas globais `OriginSecretGuard` e `CsrfGuard`.
  - `clientIp(req: Request): string` em `common/client-ip.ts`.
  - `ApiExceptionFilter` converte qualquer exceção em `ApiError` (`@zerocast/contracts`); `HttpException` com corpo `{ code, message }` preserva ambos; erros desconhecidos → 500 `internal`, "Erro interno. Tente novamente." (sem detalhes).
  - `GET /health` → `200 { status: 'ok' }`.
- Targets do `project.json`: `serve` (`node --watch --env-file-if-exists=.env.local --import @swc-node/register/esm-register src/main.ts`, cwd `apps/api`), `db:migrate`, `db:generate` (`drizzle-kit generate`), `db:seed` (definidos na Task 3/4), `build` (Task 9). `lint`, `typecheck`, `test` vêm dos plugins.

- [ ] **Step 1: Instalar dependências** (versões exatas): `@nestjs/common @nestjs/core @nestjs/platform-express reflect-metadata rxjs cookie-parser class-validator class-transformer zod`; dev: `@nestjs/testing supertest @types/supertest @types/cookie-parser @types/express unplugin-swc`.
- [ ] **Step 2: Testes que falham**
  - `env.spec.ts`: `loadEnv({...mínimo válido})` devolve `corsOrigins` como array e `cookieSecure === true`; `NODE_ENV=production` sem `ORIGIN_SECRET` lança erro contendo `ORIGIN_SECRET`; `MAILER=resend` sem `RESEND_API_KEY` lança erro contendo `RESEND_API_KEY`.
  - `client-ip.spec.ts`: `cloudfront-viewer-address: '203.0.113.9:4567'` → `'203.0.113.9'`; `'2001:db8::1:443'` → `'2001:db8::1'`; sem cabeçalho → `req.ip`.
  - `health.e2e.spec.ts` (supertest com `createApp`): com `originSecret='s3cr3t'`, `GET /health` sem cabeçalho → 403 `{ code: 'forbidden' }`; com `x-origin-secret: s3cr3t` → 200 `{ status: 'ok' }`; sem `originSecret` configurado → 200 sem cabeçalho.
  - `csrf.guard.spec.ts` (via uma rota POST de teste montada no módulo de teste): POST sem `Origin` → 403; `Origin: https://evil.example` → 403; origem permitida com `Content-Type: text/plain` e corpo → 403; origem permitida + JSON → passa; GET sem `Origin` → passa.
  - `api-exception.filter.spec.ts`: `new Error('x')` → 500 `{ statusCode: 500, code: 'internal', message: 'Erro interno. Tente novamente.' }`; erro de validação do `ValidationPipe` → 400 `validation_failed`.
- [ ] **Step 3: Rodar e ver falhar** — `pnpm nx test api` → FAIL.
- [ ] **Step 4: Implementar** os arquivos listados.
- [ ] **Step 5: Rodar e ver passar** — `pnpm nx run-many -t lint typecheck test -p api` → PASS, cobertura ≥ 80%.
- [ ] **Step 6: `.env.example`** do `apps/api` com todas as variáveis de `Env` (comentário por variável; valores locais de exemplo: `DATABASE_URL=postgres://zerocast:zerocast@localhost:5432/zerocast`, `APP_BASE_URL=http://localhost:3000`, `CORS_ORIGINS=http://localhost:3000`, `COOKIE_SECURE=false`, `MAILER=log`, `MAIL_FROM=zerocast <no-reply@zerocast.dev>`).
- [ ] **Step 7: Commit** — `feat(api): esqueleto NestJS com config validada, guardas de origem e CSRF, e health`

---

### Task 3: Banco (Drizzle, schema, migrações, banco de teste)

**Files:**
- Create: `apps/api/drizzle.config.ts`, `src/db/schema.ts`, `src/db/db.module.ts`, `src/db/migrate.ts`, `src/db/migrations/` (gerado), `test/setup-db.ts`
- Modify: `apps/api/vitest.config.ts` (`globalSetup: ['test/setup-db.ts']`, `fileParallelism: false`), `apps/api/project.json` (`db:migrate`: `node --env-file-if-exists=.env.local --import @swc-node/register/esm-register src/db/migrate.ts`; `db:generate`)
- Test: `src/db/schema.spec.ts`

**Interfaces:**
- Produces:
  - Tabelas (nomes exatos): `users`, `sessions`, `email_tokens`, `films`, `film_subtitles`, `watch_progress`, `watchlist`, `rate_limits`, com as colunas do design §9. Detalhes fixados aqui: ids `uuid` com `gen_random_uuid()`; `users.email` `text unique not null`; `users.role` enum Postgres `role` (`user|demo_admin|admin`, padrão `user`); timestamps `timestamptz`; FKs de `sessions`, `email_tokens`, `watch_progress`, `watchlist` para `users` com `ON DELETE CASCADE`; FKs de `film_subtitles`, `watch_progress`, `watchlist` para `films.slug` com `ON DELETE CASCADE`; PK composta `(user_id, film_slug)` em `watch_progress` e `watchlist`; `email_tokens.purpose` texto (`'confirm_email'`); `rate_limits` com PK `(key, window_start)` e `count int`.
  - `DB` (token de injeção) → instância `NodePgDatabase<typeof schema>`; `DbModule` cria `pg.Pool` com `max: 1` quando `NODE_ENV=production` (Lambda), `max: 10` fora dela, `ssl` quando a URL tiver `sslmode=require`.
  - `runMigrations(databaseUrl: string): Promise<void>` em `db/migrate.ts` (usa `drizzle-orm/node-postgres/migrator`; executável como script).
  - `test/setup-db.ts`: global setup que usa `TEST_DATABASE_URL` (padrão `postgres://zerocast:zerocast@localhost:5432/zerocast_test`), cria o banco se não existir, aplica migrações. Exporta `resetDb(db)` (TRUNCATE de todas as tabelas com `RESTART IDENTITY CASCADE`).
- [ ] **Step 1: Instalar** `drizzle-orm pg`; dev `drizzle-kit @types/pg`.
- [ ] **Step 2: Teste que falha** — `schema.spec.ts`: inserir usuário e progresso, apagar o usuário → progresso some (cascade); inserir dois `users` com o mesmo e-mail → erro de unicidade; inserir `watch_progress` duplicado `(user, film)` com `onConflictDoUpdate` → uma linha com o valor novo.
- [ ] **Step 3: Rodar e ver falhar** — `docker compose up -d postgres && pnpm nx test api` → FAIL.
- [ ] **Step 4: Implementar schema, gerar migração** (`pnpm nx run api:db:generate`), módulo e setup de teste.
- [ ] **Step 5: Rodar e ver passar** — `pnpm nx test api` → PASS.
- [ ] **Step 6: Commit** — `feat(api): schema Drizzle, migrações e banco de teste`

---

### Task 4: Catálogo na API e seed

**Files:**
- Create: `src/films/films.repository.ts`, `films.controller.ts`, `films.module.ts`, `dto/create-film.dto.ts`, `dto/update-film.dto.ts`, `src/db/seed.ts`
- Modify: `apps/api/package.json` (dependência `@zerocast/catalog: workspace:*`), `project.json` (`db:seed`)
- Test: `src/films/films.e2e.spec.ts`, `src/db/seed.spec.ts`

**Interfaces:**
- Consumes: `DB`, `Film`/`CreateFilmRequest`/`UpdateFilmRequest` de `@zerocast/contracts`, `listFilms()` de `@zerocast/catalog`. Nesta task entram só as rotas **GET** e os métodos `create`/`update` do repositório; as rotas `POST`/`PATCH` (que dependem dos guardas) são montadas na Task 5.
- Produces:
  - `FilmsRepository.list(): Promise<Film[]>` (só `published = true`, ordenado por `year` e `title`), `findBySlug(slug: string): Promise<Film | null>`, `create(film: Film): Promise<Film>`, `update(slug: string, patch: UpdateFilmRequest): Promise<Film | null>`, `exists(slug: string): Promise<boolean>`.
  - `GET /films` → `Film[]`; `GET /films/:slug` → `Film` ou 404 `not_found` ("Filme não encontrado."). Respostas públicas com `Cache-Control: public, max-age=60`.
  - `seed(db, opts: { adminEmail?: string; adminInitialPassword?: string }): Promise<void>`: upsert dos filmes de `listFilms()` (atualiza metadados se já existirem); cria o admin **só se não existir** usuário com esse e-mail (papel `admin`, `email_confirmed_at = now()`); nunca altera a senha de um admin existente. Script lê `ADMIN_EMAIL` e `ADMIN_INITIAL_PASSWORD`.
- [ ] **Step 1: Testes que falham**
  - `films.e2e.spec.ts`: após `seed`, `GET /films` devolve os 3 slugs `big-buck-bunny`, `sintel`, `tears-of-steel` com o mesmo formato de `listFilms()` (`toEqual` por slug, incluindo `subtitles` e `license`); `GET /films/nao-existe` → 404 `not_found`; filme com `published=false` não aparece.
  - `seed.spec.ts`: rodar `seed` duas vezes → 3 filmes e 1 admin; segunda execução com outra senha não muda `password_hash`.
- [ ] **Step 2: Rodar e ver falhar** — `pnpm nx test api` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** — `pnpm nx run-many -t lint typecheck test -p api` → PASS.
- [ ] **Step 5: Commit** — `feat(api): catálogo servido pela API e seed de filmes e admin`

---

### Task 5: Sessões, guardas de autenticação e papéis, rate limit

**Files:**
- Create: `src/auth/password.ts`, `tokens.ts`, `sessions.service.ts`, `session.guard.ts`, `roles.guard.ts`, `current-user.decorator.ts`, `rate-limit.service.ts`, `session-cookie.ts`
- Modify: `src/films/films.controller.ts`
- Test: `src/auth/password.spec.ts`, `tokens.spec.ts`, `sessions.service.spec.ts`, `rate-limit.service.spec.ts`, `src/films/films-admin.e2e.spec.ts`

**Interfaces:**
- Produces:
  - `hashPassword(plain: string): Promise<string>`, `verifyPassword(plain: string, encoded: string): Promise<boolean>` (`hash-wasm`, parâmetros das Global Constraints).
  - `generateToken(): { token: string; hash: string }`, `hashToken(token: string): string` (SHA-256 hex).
  - `SessionsService.create(userId: string): Promise<{ token: string; expiresAt: Date }>`; `.resolve(token: string): Promise<SessionUser | null>` (renova `expires_at` para +30 dias se `last_seen_at` tiver mais de 24 h; sessão expirada → `null` e é apagada); `.revoke(token: string): Promise<void>`; `.revokeAllForUser(userId: string): Promise<void>`.
  - `interface SessionUser { id: string; email: string; role: Role; emailConfirmed: boolean }` (mesma forma de `Me`).
  - `setSessionCookies(res, token, expiresAt, env)` e `clearSessionCookies(res, env)` em `session-cookie.ts` (`zc_session` + `zc_logged`, atributos das Global Constraints).
  - `SessionGuard`: lê `zc_session`, resolve, anexa `req.user`; sem sessão válida → 401 `unauthenticated` ("Sua sessão expirou. Entre novamente.") **e** limpa os cookies na resposta.
  - `@Roles(...roles: Role[])` + `RolesGuard`: papel fora da lista → 403 `forbidden` ("Ação disponível apenas para o administrador.").
  - `@CurrentUser()` → `SessionUser`.
  - Em `films.controller.ts` (modificado): `POST /films` (201) e `PATCH /films/:slug` (200/404) com `SessionGuard` + `@Roles('admin')`, usando `FilmsRepository.create`/`update`.
  - `RateLimitService.hit(key: string, limit: number, windowSeconds: number): Promise<void>` → lança 429 `rate_limited` ("Muitas tentativas. Aguarde alguns minutos.") quando a contagem da janela atual passa de `limit`; usa `INSERT ... ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1 RETURNING count`.
- [ ] **Step 1: Testes que falham**
  - `password.spec.ts`: `verifyPassword('senha-correta-1', await hashPassword('senha-correta-1'))` → true; senha errada → false; dois hashes da mesma senha diferem.
  - `sessions.service.spec.ts`: `create` + `resolve` devolve o usuário; o banco não contém o token em claro (só `hashToken(token)`); sessão com `expires_at` no passado → `null`; `revoke` → `resolve` dá `null`; `resolve` com `last_seen_at` de 2 dias atrás estende `expires_at`.
  - `rate-limit.service.spec.ts`: `hit('k', 2, 60)` três vezes → a terceira lança 429; chave diferente não é afetada.
  - `films-admin.e2e.spec.ts`: `POST /films` sem sessão → 401 com `Set-Cookie` limpando `zc_logged`; com sessão `user` → 403; com `demo_admin` → 403; com `admin` → 201 e o filme aparece em `GET /films`; `PATCH /films/nao-existe` como admin → 404.
- [ ] **Step 2: Rodar e ver falhar** → FAIL.
- [ ] **Step 3: Implementar** (instalar `hash-wasm`).
- [ ] **Step 4: Rodar e ver passar** → PASS, cobertura ≥ 80%.
- [ ] **Step 5: Commit** — `feat(api): sessões em banco, guardas de sessão e papéis, rate limit`

---

### Task 6: Cadastro, confirmação, login, logout, conta e e-mail

**Files:**
- Create: `src/mail/mailer.ts`, `resend.mailer.ts`, `log.mailer.ts`, `file.mailer.ts`, `mail.module.ts`, `confirmation-email.ts`; `src/auth/auth.service.ts`, `auth.controller.ts`, `auth.module.ts`, `dto/*.dto.ts`; `src/me/me.controller.ts` (rotas `GET /me` e `DELETE /me`)
- Test: `src/mail/*.spec.ts`, `src/auth/auth.e2e.spec.ts`, `src/me/account.e2e.spec.ts`

**Interfaces:**
- Consumes: Task 5 inteira; `Env`.
- Produces:
  - `interface Mailer { sendConfirmation(to: string, confirmUrl: string): Promise<void> }` e token `MAILER`. `ResendMailer` faz `POST https://api.resend.com/emails` com `fetch` (sem SDK), `from: env.mailFrom`; resposta não-2xx → lança erro (o cadastro **não** falha por isso: registra no log e segue, porque a pessoa pode reenviar). `LogMailer` escreve no console. `FileMailer` acrescenta uma linha JSON `{ to, confirmUrl, sentAt }` em `env.mailOutboxFile` (usado pelo E2E).
  - `confirmationEmail(confirmUrl: string): { subject: string; html: string; text: string }` — assunto "Confirme seu e-mail no zerocast"; corpo em pt-BR com o link e a validade de 24 h.
  - Link: `${env.appBaseUrl}/confirmar?token=<token>`.
  - Rotas (corpos de `@zerocast/contracts`):
    - `POST /auth/register` → 202 `{}`; valida e-mail, senha 10–128, `acceptedPrivacy === true`; rate limit por IP.
    - `POST /auth/confirm` → 200 `Me` + cookies de sessão; token inválido, usado ou expirado → 400 `invalid_token` ("Este link de confirmação é inválido ou expirou.").
    - `POST /auth/resend-confirmation` (sessão) → 202 `{}`; já confirmado → 202 sem enviar; rate limit por usuário.
    - `POST /auth/login` → 200 `Me` + cookies; credenciais erradas ou e-mail inexistente → 401 `invalid_credentials` ("E-mail ou senha incorretos."), mesma mensagem nos dois casos; rate limits por IP e por e-mail.
    - `POST /auth/logout` (sessão opcional) → 204, revoga e limpa cookies.
    - `GET /me` (sessão) → `Me`.
    - `DELETE /me` (sessão, corpo `DeleteAccountRequest`) → 204, apaga o usuário (cascata) e limpa cookies; senha errada → 401 `invalid_credentials`; papel `admin` → 403 `forbidden` ("A conta de administrador não pode ser excluída.").
- [ ] **Step 1: Testes que falham** (`auth.e2e.spec.ts` com `FileMailer` num arquivo temporário)
  - cadastro de `" Foo@Example.com "` → 202; arquivo de saída tem 1 e-mail para `foo@example.com` com `confirmUrl` começando por `APP_BASE_URL/confirmar?token=`.
  - cadastro repetido do mesmo e-mail → 202 com corpo idêntico e **nenhum** novo e-mail.
  - `acceptedPrivacy` ausente → 400 `validation_failed`; senha de 9 caracteres → 400.
  - `POST /auth/confirm` com o token → 200 `Me` com `emailConfirmed: true` e `Set-Cookie` com `zc_session` (`HttpOnly`) e `zc_logged`; segundo uso do mesmo token → 400 `invalid_token`; token com `expires_at` passado → 400 `invalid_token`; token adulterado → 400.
  - login com `FOO@example.com` → 200; senha errada → 401 `invalid_credentials`; e-mail inexistente → 401 com a **mesma** mensagem; 6º login errado do mesmo e-mail em 15 min → 429.
  - logout → 204 e `GET /me` com o cookie antigo → 401.
  - usuário não confirmado consegue `GET /me` (com `emailConfirmed: false`).
  - `ResendMailer` (fetch mockado): envia `Authorization: Bearer <key>`, `to`, `subject`; resposta 500 → rejeita.
  - `account.e2e.spec.ts`: `DELETE /me` com senha certa → 204, usuário, sessões, progresso e lista somem; senha errada → 401; admin → 403.
- [ ] **Step 2: Rodar e ver falhar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** → PASS, cobertura ≥ 80%.
- [ ] **Step 5: Commit** — `feat(api): cadastro com confirmação de e-mail, login, logout e exclusão de conta`

---

### Task 7: Progresso e "minha lista"

**Files:**
- Create: `src/me/progress.service.ts`, `src/me/watchlist.service.ts`, `src/me/dto/save-progress.dto.ts`, `src/me/me.module.ts`
- Modify: `src/me/me.controller.ts`
- Test: `src/me/progress.e2e.spec.ts`, `src/me/watchlist.e2e.spec.ts`

**Interfaces:**
- Consumes: `SessionGuard`, `CurrentUser`, `FilmsRepository.exists`.
- Produces:
  - `GET /me/progress` → `WatchProgress[]` (mais recente primeiro).
  - `PUT /me/progress/:slug` (corpo `SaveProgressRequest`) → 204; validação: `durationSeconds > 0`, `0 ≤ positionSeconds ≤ durationSeconds + 5` (senão 400); filme inexistente → 404. Upsert com `ON CONFLICT (user_id, film_slug) DO UPDATE`.
  - `GET /me/list` → `WatchlistItem[]` (mais recente primeiro); `PUT /me/list/:slug` → 204 idempotente; `DELETE /me/list/:slug` → 204 idempotente; filme inexistente no PUT → 404.
- [ ] **Step 1: Testes que falham**
  - progresso: sem sessão → 401; PUT `{positionSeconds: 120, durationSeconds: 635}` → 204 e GET devolve 1 item com esses valores; dois PUT **concorrentes** (`Promise.all`) para o mesmo filme → ambos 204 e 1 linha; posição negativa → 400; slug inexistente → 404; usuário A não vê progresso do usuário B.
  - lista: PUT duas vezes → 204 e 1 item; DELETE de item ausente → 204; ordem por `addedAt` desc.
- [ ] **Step 2: Rodar e ver falhar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** — `pnpm nx run-many -t lint typecheck test -p api` → PASS.
- [ ] **Step 5: Commit** — `feat(api): progresso de reprodução e minha lista`

---

### Task 8: Handler da Lambda, carga de segredos do SSM e bundle

**Files:**
- Create: `src/lambda.ts`, `src/config/ssm.ts`, `apps/api/scripts/bundle.mjs`
- Modify: `apps/api/project.json` (target `build`: `node scripts/bundle.mjs`, outputs `{projectRoot}/dist/lambda`), `apps/api/package.json`
- Test: `src/config/ssm.spec.ts`, `src/lambda.spec.ts`

**Interfaces:**
- Produces:
  - `loadSecretsFromSsm(prefix: string, client?: SSMClient): Promise<Record<string, string>>`: `GetParametersByPath` com `WithDecryption: true`, paginado; nome `/zerocast/api/DATABASE_URL` vira chave `DATABASE_URL`.
  - `handler` exportado de `lambda.ts`: na primeira invocação, se `SSM_PREFIX` existir, mescla os segredos em `process.env`, chama `loadEnv()`, `createApp(env)`, `app.init()` e cria o handler de `@codegenie/serverless-express`; invocações seguintes reutilizam a mesma promessa (inclusive em concorrência).
  - `scripts/bundle.mjs`: esbuild com plugin que transforma `.ts` via `@swc/core` (`decorators` legacy, `decoratorMetadata: true`), `platform: 'node'`, `target: 'node24'`, `format: 'esm'`, banner com `createRequire` para dependências CommonJS, entrada `src/lambda.ts` → `dist/lambda/index.mjs`, externos opcionais do Nest (`@nestjs/microservices`, `@nestjs/websockets`, `class-transformer/storage`, `pg-native`) e `@aws-sdk/*` (já presente no runtime da Lambda); depois gera `dist/lambda/api.zip` contendo `index.mjs`. Falha se o bundle passar de 10 MB.
- [ ] **Step 1: Testes que falham**
  - `ssm.spec.ts` (client mockado com duas páginas): devolve `{ DATABASE_URL, RESEND_API_KEY, ORIGIN_SECRET }`.
  - `lambda.spec.ts`: duas chamadas concorrentes ao `handler` com um evento Function URL v2 de `GET /health` (com `x-origin-secret`) → ambas 200 e `createApp` chamado uma vez (mock).
- [ ] **Step 2: Rodar e ver falhar** → FAIL.
- [ ] **Step 3: Implementar** (instalar `@codegenie/serverless-express @aws-sdk/client-ssm`; dev `esbuild`).
- [ ] **Step 4: Rodar e ver passar** — `pnpm nx run-many -t test build -p api` → PASS; `ls apps/api/dist/lambda` mostra `index.mjs` e `api.zip`.
- [ ] **Step 5: Fumaça local do bundle** — com o Postgres local e `.env.local`, rodar um script único (`node -e`) que importa `dist/lambda/index.mjs` e invoca `handler` com um evento `GET /films` → status 200 e 3 filmes. Registrar o comando em `apps/api/README.md` (seção curta "Como testar o bundle").
- [ ] **Step 6: Commit** — `feat(api): handler da Lambda, segredos do SSM e bundle único`

---

### Task 9: Terraform (AWS + Cloudflare) e guia de infraestrutura

**Files:**
- Create: `infra/terraform/{versions.tf,backend.tf,providers.tf,variables.tf,lambda.tf,ssm.tf,acm.tf,cloudfront.tf,dns.tf,github-oidc.tf,outputs.tf,terraform.tfvars.example,.terraform.lock.hcl}`, `infra/terraform/backend.hcl.example`
- Create: `docs/infra/fase-2.md`
- Modify: `.gitignore` (`.terraform/`, `*.tfstate*`, `*.tfvars` exceto `*.tfvars.example`, `backend.hcl`)

**Interfaces:**
- Consumes: `apps/api/dist/lambda/api.zip` (só para o primeiro deploy; depois o CI atualiza o código).
- Produces (outputs): `cloudfront_domain_name`, `lambda_function_name` (`zerocast-api`), `lambda_function_url`, `deploy_role_arn`.
- Recursos e valores fixados:
  - Backend `s3` apontando para o R2: bucket `zerocast-tfstate`, `key = "fase-2/terraform.tfstate"`, `region = "auto"`, `endpoints.s3 = https://<account_id>.r2.cloudflarestorage.com` (vem de `backend.hcl`, fora do git), `skip_credentials_validation`, `skip_region_validation`, `skip_requesting_account_id`, `skip_metadata_api_check`, `skip_s3_checksum`, `use_path_style = true`, `use_lockfile = true` (se o `init`/`plan` falhar por falta de suporte a escrita condicional no R2, remover e anotar no guia).
  - Providers: `aws` (`sa-east-1`), `aws` alias `us_east_1`, `cloudflare` (token por variável de ambiente `CLOUDFLARE_API_TOKEN`).
  - Lambda `zerocast-api`: `nodejs24.x`, `arm64`, `handler = "index.handler"`, memória 512, timeout 10, `reserved_concurrent_executions = 5`; `lifecycle.ignore_changes = [filename, source_code_hash]`; env não secreto: `NODE_ENV=production`, `APP_BASE_URL=https://zerocast.dev`, `CORS_ORIGINS=https://zerocast.dev`, `COOKIE_DOMAIN=.zerocast.dev`, `MAILER=resend`, `MAIL_FROM=zerocast <no-reply@zerocast.dev>`, `SSM_PREFIX=/zerocast/api/`. Log group com retenção de 14 dias.
  - Function URL com `authorization_type = "NONE"`.
  - IAM da Lambda: logs básicos + `ssm:GetParametersByPath` em `arn:aws:ssm:sa-east-1:<conta>:parameter/zerocast/api/*` + `kms:Decrypt` com condição `kms:ViaService = ssm.sa-east-1.amazonaws.com`.
  - SSM: **o Terraform não cria os valores** (para não guardá-los no estado); o Igor cria `/zerocast/api/DATABASE_URL`, `/zerocast/api/RESEND_API_KEY` e `/zerocast/api/ORIGIN_SECRET` como `SecureString` (tier Standard). O valor do `ORIGIN_SECRET` também entra no Terraform como variável `sensitive` (`origin_secret`) para o cabeçalho do CloudFront — o estado fica no bucket R2 privado.
  - ACM em `us-east-1` para `api.zerocast.dev`, validação DNS por registro `cloudflare_dns_record` (proxied = false).
  - CloudFront: alias `api.zerocast.dev`; origem custom = domínio da Function URL, `https-only`, cabeçalho `x-origin-secret`; comportamento padrão com métodos todos, política de cache gerenciada `CachingDisabled`; **política de requisição de origem própria** encaminhando todos os cookies, todas as query strings e os cabeçalhos `Origin`, `Content-Type`, `Accept`, `User-Agent`, `CloudFront-Viewer-Address` (sem `Host`); `price_class = "PriceClass_All"`; `lifecycle.ignore_changes = [web_acl_id]` (o plano Free associa WAF próprio). A assinatura do plano **Free** é feita pelo Igor no console depois do `apply` (passo do guia), se o provider não tiver recurso para isso.
  - DNS no Cloudflare: `api` CNAME → domínio do CloudFront (`proxied = false`); registros do Resend (valores por variável `resend_dns_records`, lista de `{ type, name, content, priority? }`, copiados do painel do Resend).
  - OIDC: provedor `token.actions.githubusercontent.com`; papel `zerocast-api-deploy` com trust `repo:IgorLAP/zerocast:environment:production` e permissões só `lambda:UpdateFunctionCode`, `lambda:GetFunction`, `lambda:GetFunctionConfiguration` na função `zerocast-api`.
- `docs/infra/fase-2.md` (mesmo estilo de `docs/infra/fase-1.md`, tabela de estado no topo), passos **[Igor]** em ordem:
  1. Neon: projeto `zerocast` em São Paulo; copiar a connection string **pooled** (para a Lambda) e a **direta** (para migrações) — sem colar em chat.
  2. Resend: conta, domínio `zerocast.dev`, copiar registros DNS para o `terraform.tfvars`, criar API key de envio restrita ao domínio.
  3. Cloudflare: bucket R2 privado `zerocast-tfstate`; token R2 só para ele (credenciais em variáveis `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` da sessão do terminal, nunca em arquivo versionado); token de API com `Zone:DNS:Edit` só para `zerocast.dev`.
  4. AWS: usuário/sessão local para o `apply` (SSO ou chave temporária); criar os 3 parâmetros SSM; gerar `ORIGIN_SECRET` com `openssl rand -hex 32`.
  5. `pnpm nx build api`, `terraform init -backend-config=backend.hcl`, `plan`, `apply`; conferir no console (prints): Lambda, Function URL, CloudFront, certificado, papel OIDC.
  6. Assinar o plano **CloudFront Free** na distribuição criada.
  7. Verificar: `curl -i https://api.zerocast.dev/health` → 200; `curl -i <function-url>/health` → 403.
  8. GitHub: environment `production` (ramos permitidos `main` e, até o merge, `fase-2-api-contas`), variável `AWS_DEPLOY_ROLE_ARN`, segredos `DATABASE_URL_DIRECT`, `ADMIN_EMAIL`, `ADMIN_INITIAL_PASSWORD`.
  9. Vercel: `NEXT_PUBLIC_API_BASE_URL=https://api.zerocast.dev` (Production e Preview).
  10. Conferência de custo: página Free Tier/Billing da AWS e uso do Neon/Resend/R2 sem cobrança.
- [ ] **Step 1: Escrever o Terraform e o guia.**
- [ ] **Step 2: Verificar** — `terraform -chdir=infra/terraform fmt -check -recursive` e `terraform -chdir=infra/terraform init -backend=false && terraform -chdir=infra/terraform validate` → sucesso.
- [ ] **Step 3: Commit** — `feat(infra): Terraform da API (Lambda, CloudFront, ACM, OIDC, DNS) e guia da fase 2`
- [ ] **Step 4: [Igor] Executar os passos 1 a 7 do guia** e mandar os prints; o agente confere e marca a tabela de estado do guia. (Não bloqueia as Tasks 11–13, que rodam contra a API local.)

---

### Task 10: CI da API e workflow de deploy

**Files:**
- Modify: `.github/workflows/ci.yml`
- Create: `.github/workflows/deploy-api.yml`

**Interfaces:**
- Consumes: targets `api:test`, `api:build`, `api:db:migrate`, `api:db:seed`; output `deploy_role_arn`.
- Produces:
  - `ci.yml`, job `main`: serviço `postgres:17` (usuário/senha/banco `zerocast`, health check `pg_isready`), env `TEST_DATABASE_URL=postgres://zerocast:zerocast@localhost:5432/zerocast_test`; novo job `terraform` (só quando `infra/**` muda, via `dorny/paths-filter` ou `if` em `git diff`): `hashicorp/setup-terraform`, `fmt -check -recursive`, `init -backend=false`, `validate`.
  - `deploy-api.yml`: `on: workflow_run` (workflow `CI`, `completed`, branch `main`) com `if: conclusion == 'success'`, e `workflow_dispatch`; `environment: production`; `permissions: id-token: write, contents: read`; `concurrency: deploy-api`; passos: checkout do `head_sha`, pnpm/node, `pnpm nx build api`, `pnpm nx run api:db:migrate` com `DATABASE_URL=${{ secrets.DATABASE_URL_DIRECT }}`, `pnpm nx run api:db:seed` (mesma URL + `ADMIN_EMAIL`/`ADMIN_INITIAL_PASSWORD`), `aws-actions/configure-aws-credentials` (`role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}`, `aws-region: sa-east-1`), `aws lambda update-function-code --function-name zerocast-api --zip-file fileb://apps/api/dist/lambda/api.zip`, `aws lambda wait function-updated`, fumaça `curl -fsS https://api.zerocast.dev/health`.
- [ ] **Step 1: Escrever os workflows.**
- [ ] **Step 2: Verificar localmente** — `pnpm exec actionlint` (ou `docker run rhysd/actionlint`) sem erros; push da branch e CI verde no PR de rascunho.
- [ ] **Step 3: Commit** — `ci: Postgres para testes da API, validação do Terraform e deploy da API por OIDC`
- [ ] **Step 4: [Igor] Primeiro deploy** — rodar `deploy-api` por `workflow_dispatch` na branch `fase-2-api-contas`; conferir `GET https://api.zerocast.dev/films` → 3 filmes. **Precisa acontecer antes do merge**, porque o build do site na Vercel passará a depender da API.

---

### Task 11: Catálogo do site vindo da API (ISR)

**Files:**
- Create: `apps/web/src/lib/api/config.ts`, `apps/web/src/lib/api/films.ts`, `apps/web/.env.example` (modificado)
- Modify: `apps/web/src/app/page.tsx`, `apps/web/src/app/filmes/[slug]/page.tsx`, `apps/web/package.json` (remover `@zerocast/catalog`), `apps/web/tsconfig.json` (remover referência ao catalog), testes de páginas existentes
- Test: `apps/web/src/lib/api/films.spec.ts`, specs de páginas atualizados

**Interfaces:**
- Produces:
  - `apiBaseUrl(base = process.env.NEXT_PUBLIC_API_BASE_URL): string` — sem barra final; ausente → lança "NEXT_PUBLIC_API_BASE_URL não configurada".
  - `fetchFilms(): Promise<Film[]>` e `fetchFilm(slug: string): Promise<Film | null>` (404 → `null`; outro erro → lança `ApiUnavailableError`), ambos com `fetch(..., { next: { revalidate: 300 } })`.
  - Fallback **só para o CI**: quando `CATALOG_BUILD_FALLBACK=1` e a API falha durante o build, `fetchFilms` devolve `[]` e `generateStaticParams` devolve `[]`. Sem a variável, a falha derruba o build (na Vercel, o deploy anterior continua no ar).
  - Páginas: `export const revalidate = 300`; `/filmes/[slug]` com `dynamicParams = true`; slug inexistente → `notFound()` (404 em pt-BR já existente).
- [ ] **Step 1: Testes que falham** — `films.spec.ts` (fetch mockado): lista devolve os filmes; `fetchFilm('x')` com 404 → `null`; 500 → rejeita com `ApiUnavailableError`; com `CATALOG_BUILD_FALLBACK=1` e 500 → `[]`. Specs das páginas passam a mockar `fetchFilms`/`fetchFilm` em vez de `@zerocast/catalog`.
- [ ] **Step 2: Rodar e ver falhar** — `pnpm nx test web` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** — `pnpm nx run-many -t lint typecheck test -p web` → PASS; `CATALOG_BUILD_FALLBACK=1 NEXT_PUBLIC_API_BASE_URL=http://localhost:9 NEXT_PUBLIC_MEDIA_BASE_URL=https://media.example.com pnpm nx build web` → sucesso. Atualizar o passo do `ci.yml` (job `main`) com essas duas variáveis.
- [ ] **Step 5: `.env.example` do web** com `NEXT_PUBLIC_MEDIA_BASE_URL` e `NEXT_PUBLIC_API_BASE_URL` (comentários: públicas; `CATALOG_BUILD_FALLBACK` é só do CI e não vai para a Vercel).
- [ ] **Step 6: Commit** — `feat(web): catálogo buscado da API com revalidação incremental`

---

### Task 12: Telas de conta no site

**Files:**
- Create: `apps/web/src/lib/api/client.ts`, `apps/web/src/lib/session-hint.ts`, `apps/web/src/components/account-menu.tsx`, `apps/web/src/app/{cadastro,confirmar,entrar,conta,privacidade}/page.tsx` (+ componentes de formulário client em cada pasta, ex.: `register-form.tsx`)
- Modify: `apps/web/src/app/layout.tsx` (menu de conta no cabeçalho), `globals.css` (formulários com tokens do design system)
- Test: `*.spec.tsx` ao lado de cada arquivo

**Interfaces:**
- Consumes: rotas da Task 6; tipos `Me`, `ApiError`.
- Produces:
  - `apiFetch<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T>` — sempre `credentials: 'include'`; com `json`, envia `Content-Type: application/json`; resposta 204 → `undefined`; não-2xx → lança `ApiClientError { status, code, message }` (de `ApiError`); erro de rede → `ApiClientError` com `code: 'internal'` e "Não foi possível falar com o servidor. Tente novamente."; **401 → chama `clearSessionHint()`**.
  - `hasSessionHint(): boolean`, `clearSessionHint(): void` (apaga `zc_logged` no domínio atual e em `.zerocast.dev`).
  - `AccountMenu` (client): sem dica → link "Entrar"; com dica → busca `GET /me`; sucesso → e-mail + links "Minha conta" e "Sair"; 401 → volta a "Entrar".
  - `/cadastro`: e-mail, senha (dica "mínimo de 10 caracteres"), checkbox "Li e aceito a política de privacidade" com link para `/privacidade`; sucesso → "Enviamos um link de confirmação para <e-mail>. Ele vale por 24 horas."
  - `/confirmar?token=`: chama `POST /auth/confirm` ao carregar; sucesso → "E-mail confirmado!" e redireciona para `/`; `invalid_token` → "Este link de confirmação é inválido ou expirou." com link para `/entrar` e, se houver sessão, botão "Reenviar e-mail de confirmação".
  - `/entrar`: e-mail, senha; sucesso → `/` (ou `?next=` se for caminho interno começando com `/`); erros da API exibidos em região `role="alert"`.
  - `/conta`: sem sessão → redireciona para `/entrar?next=/conta`; mostra e-mail, "E-mail confirmado"/"E-mail não confirmado" + "Reenviar e-mail de confirmação"; aviso "A demonstração do pipeline de conversão chega em breve."; "Excluir minha conta" abre confirmação com campo de senha e botão "Excluir definitivamente".
  - `/privacidade`: texto estático pt-BR com os pontos do design §7.2 (portfólio sem fins comerciais; dados guardados: e-mail, hash da senha, progresso e lista; finalidade; operadores AWS, Neon, Resend, Vercel, Cloudflare; exclusão pela página "Minha conta"; contato pelo GitHub do projeto).
  - A11y: todo campo com `<label>`, erros associados por `aria-describedby`, foco no título da página após navegação de sucesso, botões desabilitados durante envio com `aria-busy`.
- [ ] **Step 1: Testes que falham** (Testing Library, `apiFetch` mockado)
  - `client.spec.ts`: 204 → `undefined`; 400 com `ApiError` → lança com `code` e `message`; 401 → `clearSessionHint` chamado; falha de rede → mensagem em pt-BR.
  - `account-menu.spec.tsx`: sem dica não chama `/me` e mostra "Entrar"; com dica e `/me` OK mostra o e-mail; com dica e 401 mostra "Entrar".
  - `register-form.spec.tsx`: envio sem aceitar a política → botão desabilitado; sucesso mostra a mensagem com o e-mail; erro `rate_limited` mostra a mensagem da API em `role="alert"`.
  - `confirmar` (componente client): token válido → "E-mail confirmado!"; `invalid_token` → mensagem de link inválido.
  - `login-form.spec.tsx`: `invalid_credentials` → "E-mail ou senha incorretos."; `?next=https://evil.example` é ignorado (vai para `/`).
  - `conta`: exclusão com senha errada mostra o erro; sucesso redireciona para `/` e limpa a dica.
- [ ] **Step 2: Rodar e ver falhar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** — `pnpm nx run-many -t lint typecheck test -p web` → PASS, cobertura ≥ 80%.
- [ ] **Step 5: Commit** — `feat(web): cadastro, confirmação, login, minha conta e política de privacidade`

---

### Task 13: Progresso no player, "Continuar assistindo" e "Minha lista"

**Files:**
- Create: `apps/web/src/lib/progress.ts`, `apps/web/src/components/player/use-watch-progress.ts`, `apps/web/src/components/home-rows.tsx`, `apps/web/src/components/watchlist-button.tsx`
- Modify: `apps/web/src/components/player/video-player.tsx` (prop opcional `filmSlug?: string`), `apps/web/src/app/filmes/[slug]/page.tsx`, `apps/web/src/app/page.tsx`
- Test: specs ao lado de cada arquivo

**Interfaces:**
- Consumes: `apiFetch`, `hasSessionHint`, tipos `WatchProgress`, `WatchlistItem`, `Film`.
- Produces:
  - `isInProgress(p: WatchProgress): boolean` (5% ≤ posição/duração < 95%) e `formatTimestamp(seconds: number): string` (`754` → `"12:34"`, `3725` → `"1:02:05"`) em `lib/progress.ts`.
  - `useWatchProgress(videoRef, filmSlug: string | undefined)`: sem `filmSlug` ou sem dica de sessão → não faz nada; ao montar, `GET /me/progress` e, se houver progresso em andamento para o filme, expõe `resumeAt: number | null`; salva com `PUT /me/progress/:slug` a cada 15 s de reprodução, no `pause` e em `pagehide` (com `keepalive: true`); erros de rede/servidor são engolidos sem alerta; 401 para de tentar salvar.
  - No player: quando `resumeAt` existir, mostra "Continuando de 12:34" com botão "Começar do início"; ao carregar metadados, posiciona em `resumeAt`.
  - `WatchlistButton({ filmSlug })`: sem sessão → não renderiza; alterna "Adicionar à minha lista"/"Remover da minha lista" (`aria-pressed`); falha → volta ao estado anterior e mostra mensagem curta.
  - `HomeRows({ films })` (client, na home acima do catálogo): com sessão, busca progresso e lista; renderiza "Continuar assistindo" (filmes com `isInProgress`, mais recentes primeiro) e "Minha lista", reaproveitando `FilmCard`; seção vazia não aparece; falha da API → nada aparece.
- [ ] **Step 1: Testes que falham**
  - `progress.spec.ts`: `isInProgress` com 4%, 50%, 95% → false/true/false; `formatTimestamp` com os exemplos acima.
  - `use-watch-progress.spec.tsx` (timers falsos, `HTMLVideoElement` simulado): 15 s de `timeupdate` em reprodução → 1 PUT com a posição; `pause` → PUT; PUT rejeitado → nenhum erro exibido e o próximo intervalo tenta de novo; 401 → não tenta mais; sem dica de sessão → nenhum fetch.
  - `video-player.spec.tsx`: com `resumeAt = 754` mostra "Continuando de 12:34"; clicar "Começar do início" põe `currentTime = 0`.
  - `watchlist-button.spec.tsx`: alterna e chama PUT/DELETE; falha volta ao estado anterior.
  - `home-rows.spec.tsx`: com progresso a 50% de `sintel` mostra "Continuar assistindo" com Sintel; com `apiFetch` rejeitando não renderiza nenhuma seção.
- [ ] **Step 2: Rodar e ver falhar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** — `pnpm nx run-many -t lint typecheck test -p web` → PASS, cobertura ≥ 80%.
- [ ] **Step 5: Commit** — `feat(web): continuar assistindo, retomada no player e minha lista`

---

### Task 14: E2E com API real

**Files:**
- Modify: `apps/web-e2e/project.json` (target `e2e`), `apps/web-e2e/cypress.config.ts` (task `lastEmail`), `.github/workflows/ci.yml` (job `e2e` com serviço Postgres)
- Create: `apps/web-e2e/src/e2e/account.cy.ts`, `apps/web-e2e/src/support/commands.ts` (se necessário)
- Modify: `apps/web-e2e/src/e2e/catalog.cy.ts`, `film.cy.ts` (se precisarem de ajuste para dados vindos da API)

**Interfaces:**
- Consumes: tudo das Tasks 2–13.
- Produces:
  - Target `e2e`: (1) migrar e semear `postgres://zerocast:zerocast@localhost:5432/zerocast_e2e` (`api:db:migrate` + `api:db:seed`); (2) build do web com `NEXT_PUBLIC_MEDIA_BASE_URL=http://localhost:4400` e `NEXT_PUBLIC_API_BASE_URL=http://localhost:3333`; (3) `start-server-and-test` subindo a mídia de fixture (4400), a API via `api:serve` (3333, `MAILER=file`, `MAIL_OUTBOX_FILE=apps/web-e2e/tmp/outbox.jsonl`, `CORS_ORIGINS=http://localhost:3100`, `APP_BASE_URL=http://localhost:3100`, `COOKIE_SECURE=false`) e o `next start` (3100), depois `cypress run`. Usar sempre `localhost` (não `127.0.0.1`) para os cookies valerem entre as portas.
  - Cypress task `lastEmail(to: string): { confirmUrl: string } | null` lendo o arquivo de saída.
- [ ] **Step 1: Escrever `account.cy.ts`** — e-mail único por execução (`e2e+${Date.now()}@example.com`): cadastro → `lastEmail` → visitar `confirmUrl` → "E-mail confirmado!" → cabeçalho mostra o e-mail → abrir Big Buck Bunny, tocar mudo, avançar para 120 s, pausar → recarregar a página → "Continuando de 2:00" → adicionar à minha lista → home mostra "Continuar assistindo" e "Minha lista" com o filme → sair → cabeçalho mostra "Entrar" → entrar de novo → "Minha conta" → excluir a conta com a senha → tentar entrar → "E-mail ou senha incorretos.". `cy.checkA11y()` em `/cadastro`, `/entrar`, `/conta` e `/privacidade`.
- [ ] **Step 2: Rodar** — `docker compose up -d postgres && pnpm nx e2e web-e2e` → todos os specs passam (inclusive os da fase 1).
- [ ] **Step 3: CI** — job `e2e` com serviço `postgres:17` e as mesmas variáveis; push e conferir verde.
- [ ] **Step 4: Commit** — `test(e2e): fluxo de conta, progresso e minha lista contra a API real`

---

### Task 15: ADRs, README, `.env.example` e fechamento da fase

**Files:**
- Create: `docs/adr/0006-api-em-lambda-function-url-atras-do-cloudfront.md`, `0007-isr-protege-o-site-da-queda-da-api.md`, `0008-terraform-com-estado-no-r2.md`, `0009-sessao-no-banco-em-cookie-do-dominio-pai.md`, `0010-drizzle-e-postgres-no-neon.md`, `0011-resend-para-e-mail-transacional.md`, `0012-demonstracao-do-pipeline-no-lugar-do-upload-aberto.md`
- Modify: `README.md` (diagrama mermaid com API, CloudFront, Lambda, Neon, Resend; seção "Contas e API"; como rodar localmente com Docker + `api:serve`; lista de ADRs), `docs/infra/fase-2.md` (tabela de estado final), `.env.example` de `apps/web`, `apps/api`, `infra/terraform/terraform.tfvars.example`
- Modify (memória, fora do repo): `C:\Users\IGOR\.claude\projects\C--Users-IGOR-projetos-zerocast\memory\zerocast-estado.md`

**Interfaces:**
- Consumes: estado real de produção (Vercel, Lambda/SSM, GitHub environment) informado pelo Igor.

- [ ] **Step 1: Escrever os ADRs** (contexto, decisão, consequências; cada um cita a seção do design). O 0006 registra também as Lambda Web Functions como alternativa adiada; o 0010 registra o uso de `pg` em vez do driver serverless do Neon (um driver só para local e produção, conexões pooled do Neon) e o `hash-wasm` em vez de argon2 nativo (bundle único, sem binário por arquitetura).
- [ ] **Step 2: Conferência de variáveis** — comparar, item a item, `apps/web/.env.example` com as variáveis da Vercel; `apps/api/.env.example` com `Env` + env da Lambda (Terraform) + parâmetros SSM; `terraform.tfvars.example` com `variables.tf`. Nada sobrando nem faltando; segredos só como nome.
- [ ] **Step 3: Verificação final** — `NEXT_PUBLIC_MEDIA_BASE_URL=https://media.example.com NEXT_PUBLIC_API_BASE_URL=http://localhost:9 CATALOG_BUILD_FALLBACK=1 pnpm nx run-many -t lint typecheck test build` → tudo verde; `terraform fmt -check` e `validate` → OK; `pnpm nx e2e web-e2e` → verde.
- [ ] **Step 4: Commit** — `docs: ADRs, README e variáveis de ambiente da fase 2`
- [ ] **Step 5: Abrir o PR** `fase-2-api-contas` → `main` (descrição gerada pelos commits e ADRs). **[Igor]** confere que o deploy da API (Task 10, Step 4) já está no ar e faz o merge pelo navegador; depois verifica em produção: cadastro com e-mail real, confirmação, retomada de vídeo e minha lista.
- [ ] **Step 6: Atualizar a memória** do projeto: fase 2 no ar, próximo passo = design da fase 3 (pipeline e demonstração).
