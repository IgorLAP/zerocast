# zerocast — Fase 4b: admin Angular, modo demonstração e cookie host-only — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar a segunda metade da fase 4: painel admin em Angular (`admin.zerocast.dev`) com consumo, trava, fila ao vivo e catálogo; modo demonstração self-service somente leitura; cookie de sessão só no host da API; `<zc-confirm>`, skeleton e spinner no Design System.

**Architecture:** A API ganha um módulo `admin` de leitura (papéis `admin` e `demo_admin`, e-mail mascarado na própria API) e a troca de papel em `/me/demo-admin`; o `zc_session` deixa de ter `Domain`. O admin é uma SPA Angular estática em `apps/admin`, sem SSR, que fala com a API com `credentials: 'include'` e usa as classes `zc-*` e os Web Components do Design System. Projeto da Vercel, domínio e DNS do admin nascem no Terraform.

**Tech Stack:** Nx 24.1, Angular (a versão que o `@nx/angular` 24.1.0 instala), Next 16 / React 19, NestJS, Drizzle/Postgres, Lit 3, Vitest 3.2.7, Cypress, Terraform (aws, cloudflare, vercel).

**Spec:** `docs/superpowers/specs/2026-12-29-zerocast-fase-4-design.md` (§2, §3, §4.1, §4.2, §4.4, §5, §6, §7, §8, §9). A 4a já está em produção (PR #18).

## Global Constraints

- Custo zero: o admin é estático (sem função na Vercel); polling só com aba visível (§5.4); nenhum serviço pago.
- Toda rota `/admin/*` nova exige `SessionGuard` + `RolesGuard` com `@Roles('admin', 'demo_admin')`; escrita continua `@Roles('admin')`. O papel vem sempre da API; o front só habilita/desabilita botões.
- Máscara de e-mail aplicada **na API**, nunca no front: para `demo_admin`, e-mail de outra conta sai como `<primeira letra do usuário>*****@<domínio inteiro>` (sempre 5 asteriscos, ex.: `r*****@gmail.com`); o próprio e-mail sai inteiro; para `admin`, tudo inteiro.
- Copy exata: faixa do admin "Modo demonstração: você vê tudo, mas não pode alterar nada."; dica dos botões de escrita "Ação disponível apenas para o administrador. Este é um modo demonstração."; botões do Next "Ver painel admin (modo demonstração)" e "Sair do modo demonstração".
- Erro da API sempre `{ code, message }`; 403 de e-mail não confirmado é `email_not_confirmed`.
- Cobertura mínima de 80% (`vitest.shared.ts`) em todo projeto, incluindo `apps/admin`.
- Acessibilidade: HTML nativo; nada de formulário ou rótulo atravessando Shadow DOM; `prefers-reduced-motion` respeitado nas animações novas.
- Prefixo `zc-` em toda classe e custom element do Design System. Web Components no Next só via `import()` no cliente; no Angular, `CUSTOM_ELEMENTS_SCHEMA` só nos componentes que os usam.
- Angular: sem SSR, sem `bypassSecurityTrust*`, sem `innerHTML` com dado da API.
- Branch `feat/fase-4b` (já tem o acréscimo §4.4 na spec e este plano); commits só dos arquivos que mudaram; não rodar prettier em Markdown inteiro.
- `.env.example` de cada app igual às variáveis reais ao fim da fase.
- Mudanças em produção (apply do Terraform, token da Vercel, variáveis em painel) são do Igor, pelo guia `docs/infra/fase-4.md`.

## Review Focus

1. **Dois `zc_session` na mesma requisição** durante a transição (o antigo com `Domain=.zerocast.dev` e o novo só do host): se o primeiro for de uma sessão revogada, a pessoa não pode parecer deslogada. (Task 3: tenta cada valor até um resolver.)
2. **Origem parecida no `?next=`:** `https://admin.zerocast.dev.evil.com`, `https://admin.zerocast.dev@evil.com`, `http://admin.zerocast.dev` e `https://admin.zerocast.dev/../x` não podem virar redirecionamento externo. (Task 8.)
3. **`admin` chamando `DELETE /me/demo-admin`** (ou `POST`): o papel `admin` nunca é rebaixado. (Task 4.)
4. **E-mail curto ou estranho na máscara** (`a@x.co`, `Joao.Silva+tag@sub.dominio.com.br`): nunca sai o usuário inteiro para `demo_admin`, e o tamanho real não vaza. (Task 6.)
5. **Aba do admin em segundo plano com run ativo:** o polling para enquanto a aba está oculta e volta (com uma busca imediata) ao ficar visível. (Task 11.)

---

### Task 1: Design System — `zc-skeleton`, `zc-spinner` e `<zc-confirm>`

**Files:**
- Modify: `packages/design-system/src/components.css`
- Create: `packages/design-system/src/confirm.ts`, `packages/design-system/src/confirm.spec.ts`
- Modify: `packages/design-system/src/index.ts`

**Interfaces:**
- Produces (CSS): `.zc-skeleton` (bloco cinza com brilho animado; quem usa define largura/altura; `display: inline-block`), `.zc-spinner` (círculo girando, `1em`, herda `currentColor`). Com `@media (prefers-reduced-motion: reduce)`, nenhuma das duas anima. Marcação de uso do spinner:
  ```html
  <p class="zc-loading" role="status"><span class="zc-spinner" aria-hidden="true"></span> <span class="zc-visually-hidden">Carregando…</span></p>
  ```
  (`.zc-loading`: flex com gap pequeno.)
- Produces (Lit, Light DOM, sem decorators — mesmo padrão de `status.ts`/`toaster.ts`):
  ```ts
  export class ZcConfirm extends LitElement {
    // atributos: heading, message, confirm-label (padrão 'Confirmar'), cancel-label (padrão 'Cancelar')
    open(): Promise<boolean>; // abre <dialog> modal; resolve true no confirmar, false no cancelar/Esc
  }
  ```
  Registrado como `zc-confirm` em `index.ts` (definição idempotente, como os outros) e exportado.
- Comportamento: `showModal()`; foco inicial no botão **cancelar** (ação destrutiva nunca é o padrão); Esc (evento `cancel` do `<dialog>`) resolve `false`; ao fechar, devolve o foco ao elemento que tinha foco antes de `open()`; chamar `open()` com o diálogo já aberto devolve a mesma promise. Botões com `zc-button` (confirmar) e `zc-button zc-button--secondary` (cancelar); `<dialog aria-labelledby>` apontando para o título.

- [ ] **Step 1: Testes em `confirm.spec.ts`** (Vitest browser, padrão `mount` do `status.spec.ts`):
  - renderiza em Light DOM (`shadowRoot === null`) e o `<dialog>` começa fechado;
  - `open()` → `dialog.open === true`, `document.activeElement` é o botão com texto `cancel-label`;
  - clicar no botão de confirmar resolve `true` e fecha; clicar em cancelar resolve `false`;
  - disparar `cancel` no `<dialog>` (Esc) resolve `false`;
  - depois de fechar, o foco volta para um `<button>` de fora que estava focado antes;
  - `heading` e `message` aparecem; o `<dialog>` tem nome acessível igual ao `heading`.
- [ ] **Step 2:** `pnpm nx test design-system` → FAIL (elemento não existe).
- [ ] **Step 3:** Implementar `confirm.ts`, registrar em `index.ts`, e adicionar `.zc-skeleton`, `.zc-spinner`, `.zc-loading` e o estilo do `<dialog>` de `zc-confirm` em `components.css` usando só tokens existentes.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test build -p design-system` → PASS, cobertura ≥ 80%.
- [ ] **Step 5:** Commit `feat(design-system): zc-skeleton, zc-spinner e <zc-confirm>`.

### Task 2: Next — header sem salto e spinner nos carregamentos

**Files:**
- Modify: `apps/web/src/lib/session-hint.ts` (+ spec)
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/components/account-menu.tsx` (+ `account-menu.spec.tsx`)
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/app/conta/account-page.tsx:70-76`, `apps/web/src/app/pipeline/pipeline-demo.tsx:188-193` (+ specs se mudarem)

**Interfaces:**
- Consumes: `.zc-skeleton`, `.zc-spinner`, `.zc-loading` (Task 1).
- Produces em `session-hint.ts`:
  ```ts
  export const SESSION_ATTR = 'data-session';
  export function syncSessionAttr(doc?: Document): void; // põe/tira data-session="1" no <html> conforme hasSessionHint()
  export const SESSION_ATTR_SCRIPT: string; // script inline mínimo que faz o mesmo antes da primeira pintura
  ```
  `clearSessionHint()` e `announceSessionChange()` passam a chamar `syncSessionAttr()`.
- Decisão do plano (por que um script inline): o menu é renderizado no servidor, que não vê a dica (`zc_logged` é lida por JS); ler o cookie no layout com `cookies()` tornaria o site todo dinâmico e perderia o cache do catálogo. Um `<script>` inline bloqueante no `<head>` (`dangerouslySetInnerHTML={{ __html: SESSION_ATTR_SCRIPT }}`, `<html suppressHydrationWarning>`) marca o `<html>` antes da pintura, e o CSS escolhe o que mostrar: zero salto para logado e para visitante. O site não tem CSP, então o inline não quebra nada.
- `AccountMenu`, enquanto o `/me` não resolveu: renderiza **os dois** — `<span className="zc-skeleton account-skeleton" aria-hidden="true" />` (≈ largura do menu logado) e `<Link className="account-anon" href="/entrar">Entrar</Link>`. CSS em `globals.css`: `html[data-session] .account-anon { display: none }` e `html:not([data-session]) .account-skeleton { display: none }`. Resolvido: `me` → `<nav>` atual; falha ou sem dica → só o link. Sem dica, não chama o `/me` (como hoje).
- "Carregando…" da `/conta` e da `/pipeline` vira a marcação `.zc-loading` da Task 1 (o texto continua, oculto visualmente).

- [ ] **Step 1: Testes:**
  - `session-hint.spec.ts`: com o cookie `zc_logged=1`, `syncSessionAttr()` põe `data-session="1"` no `<html>`; sem o cookie, tira; `clearSessionHint()` tira; executar `new Function(SESSION_ATTR_SCRIPT)()` tem o mesmo efeito que `syncSessionAttr()`.
  - `account-menu.spec.tsx`: com dica e `/me` pendente, existe o skeleton com `aria-hidden="true"` e ainda não existe `nav[aria-label="Conta"]`; quando o `/me` resolve, aparece o e-mail e o skeleton some; sem dica, `/me` não é chamado e só aparece o link "Entrar"; `/me` rejeitado → só o link "Entrar".
  - `account-page.spec.tsx` / `pipeline-demo.spec.tsx`: o estado de carregamento é `role="status"` com o texto "Carregando…" e um `.zc-spinner` `aria-hidden`.
- [ ] **Step 2:** `pnpm nx test web` → FAIL nos testes novos.
- [ ] **Step 3:** Implementar conforme as Interfaces.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test build -p web` (env do README) → PASS.
- [ ] **Step 5:** Commit `feat(web): menu da conta sem salto (skeleton) e spinner nos carregamentos`.

### Task 3: API — cookie de sessão só no host da API

**Files:**
- Modify: `apps/api/src/auth/session-cookie.ts` (+ `session-cookie.spec.ts`)
- Modify: `apps/api/src/auth/session.guard.ts` (leitura do token)
- Modify: `apps/api/src/config/env.ts` (só o comentário/semântica de `COOKIE_DOMAIN`)
- Modify: `apps/api/.env.example`
- Test: `apps/api/src/auth/auth.e2e.spec.ts`

**Interfaces:**
- `COOKIE_DOMAIN` mantém o nome (sem mudança no Terraform) e passa a significar: domínio do `zc_logged` e do `zc_session` **antigo** a apagar. O `zc_session` novo nunca leva `Domain`.
- `setSessionCookies(res, token, expiresAt, env)`: `zc_session` sem `domain` (httpOnly, secure, lax, path `/`, `expires`); `zc_logged` com `domain` (como hoje); e, se `env.cookieDomain` existir, um terceiro `Set-Cookie` apagando `zc_session` com `Domain=<cookieDomain>` (valor vazio, `expires` em 1970).
- `clearSessionCookies(res, env)`: apaga `zc_session` sem domínio, `zc_session` com domínio (se houver) e `zc_logged` com domínio.
- Novo em `session-cookie.ts`: `export function sessionTokens(cookieHeader: string | undefined): string[]` — todos os valores de `zc_session` no cabeçalho `Cookie` bruto, na ordem, sem vazios. `authenticate()` em `session.guard.ts` tenta `sessions.resolve` em cada um e usa o primeiro que resolver; se o que resolveu não for o primeiro (ou se vier mais de um), reemite os cookies com `setSessionCookies` mesmo sem renovação, para limpar o antigo.

- [ ] **Step 1: Testes:**
  - `session-cookie.spec.ts`: em produção (`cookieDomain='.zerocast.dev'`), o `Set-Cookie` do `zc_session` não tem `Domain`; o do `zc_logged` tem `Domain=.zerocast.dev`; existe um `Set-Cookie` de `zc_session` com `Domain=.zerocast.dev` e `Expires=Thu, 01 Jan 1970`; sem `cookieDomain` (dev), não há o terceiro cookie. `clearSessionCookies` apaga os três. `sessionTokens('a=1; zc_session=x; zc_session=y')` → `['x','y']`; `sessionTokens(undefined)` → `[]`.
  - `auth.e2e.spec.ts`: login devolve `zc_session` sem `Domain` quando `cookieDomain` está configurado no env de teste (use um env de teste com `cookieDomain`), mais o apagamento do antigo; logout apaga os três; requisição a `GET /me` com `Cookie: zc_session=<token revogado>; zc_session=<token válido>` → 200 com o usuário do token válido.
- [ ] **Step 2:** `pnpm nx test api` → FAIL.
- [ ] **Step 3:** Implementar; atualizar o comentário de `COOKIE_DOMAIN` em `env.ts` e em `apps/api/.env.example`.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p api` → PASS.
- [ ] **Step 5:** Commit `feat(api): zc_session só no host da API, apagando o cookie antigo do domínio pai`.

### Task 4: API — modo demonstração (`/me/demo-admin`)

**Files:**
- Modify: `apps/api/src/me/me.controller.ts`
- Modify: o serviço de usuários/conta usado pelo `MeController` (onde a conta é lida e apagada hoje) — novo método `setDemoAdmin`
- Test: `apps/api/src/me/demo-admin.e2e.spec.ts` (novo, padrão `cookieFor(role)` de `films-admin.e2e.spec.ts:31-49`)

**Interfaces:**
- `POST /me/demo-admin` (200, devolve `Me`): `user` com e-mail confirmado → `demo_admin`; `user` sem e-mail confirmado → 403 `{ code: 'email_not_confirmed', message: 'Confirme seu e-mail para ver o painel admin.' }`; `demo_admin` ou `admin` → sem mudança.
- `DELETE /me/demo-admin` (200, devolve `Me`): `demo_admin` → `user`; `user` ou `admin` → sem mudança (o `admin` **nunca** é rebaixado).
- Ambos com `SessionGuard` (classe) e o `CsrfGuard` global de sempre. O `UPDATE` filtra pelo papel de origem no `WHERE` (`role = 'user'` / `role = 'demo_admin'`), para nunca tocar um `admin` mesmo em corrida.

- [ ] **Step 1: Testes e2e:** os seis casos acima (incluindo `admin` → `POST` e `DELETE` continuam `admin`, conferido no banco); sem sessão → 401; sem `Origin` permitido → 403; depois do `POST`, `GET /me` na **mesma** sessão já devolve `role: 'demo_admin'` (papel lido a cada requisição); `demo_admin` continua recebendo 403 em `POST /admin/cost-lock/release`.
- [ ] **Step 2:** `pnpm nx test api` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p api` → PASS.
- [ ] **Step 5:** Commit `feat(api): ativar e sair do modo demonstração em /me/demo-admin`.

### Task 5: API — `GET /admin/overview` e `GET /admin/usage`

**Files:**
- Create: `packages/contracts/src/admin.ts` (exportado em `index.ts`)
- Modify: `apps/worker/src/guard/usage.ts`, `apps/worker/src/guard/decide.ts` (passam a importar as constantes de `contracts`)
- Create: `apps/api/src/admin/admin.module.ts`, `admin.controller.ts`, `admin.service.ts`; registrar em `app.module.ts`
- Test: `apps/api/src/admin/admin.e2e.spec.ts`

**Interfaces:**
- Produces em `@zerocast/contracts`:
  ```ts
  export const USAGE_METRICS = ['lambdaRequests','lambdaGbSeconds','sqsRequests','r2StorageGb','r2ClassA','r2ClassB'] as const;
  export type UsageMetricName = (typeof USAGE_METRICS)[number];
  export const LOCK_THRESHOLD = 0.8; // o worker usa no lugar de LOCK_AT
  export interface AdminUsageNow { metric: UsageMetricName; value: number; limit: number; percent: number; takenAt: string } // percent = round(value/limit*100, 1)
  export interface AdminCostLock { locked: boolean; reason: string | null; lockedAt: string | null; releasedAt: string | null; consecutiveFailures: number }
  export interface AdminOverview { usage: AdminUsageNow[]; lock: AdminCostLock; runs: { active: number; today: number } }
  export interface AdminUsageSeries { metric: UsageMetricName; limit: number; points: { takenAt: string; value: number }[] }
  export interface AdminUsage { from: string; series: AdminUsageSeries[] }
  ```
  `Metric` do worker vira alias de `UsageMetricName`; `LOCK_AT = LOCK_THRESHOLD` (sem mudar comportamento; os testes do worker continuam passando).
- `AdminController`: `@Controller('admin') @UseGuards(SessionGuard, RolesGuard) @Roles('admin', 'demo_admin')`.
  - `GET /admin/overview`: `usage` = o snapshot mais recente de cada métrica (na ordem de `USAGE_METRICS`; métrica sem snapshot fica de fora); `lock` = a linha única de `cost_lock`; `runs.active` = runs com status `queued` ou `processing` de todas as contas; `runs.today` = runs criados desde 00:00 UTC de hoje.
  - `GET /admin/usage`: `from` = início do mês UTC; uma série por métrica de `USAGE_METRICS` (vazia se não houver pontos), pontos em ordem cronológica desde `from`, `limit` do snapshot mais recente da métrica (0 se não houver).
  - Respostas com `Cache-Control: no-store`.

- [ ] **Step 1: Testes e2e** (insira snapshots, runs e o estado da trava direto no banco):
  - `admin` e `demo_admin` → 200; `user` → 403 `forbidden`; sem sessão → 401 (para as duas rotas);
  - overview com dois snapshots da mesma métrica devolve só o mais recente, com `percent` certo (ex.: 850000/1000000 → 85);
  - `runs.active` conta `queued`+`processing` de duas contas diferentes e não conta `ready`/`failed`; `runs.today` não conta run de ontem (UTC);
  - `lock` reflete `locked`, `reason`, `consecutiveFailures`;
  - usage ignora snapshot do mês anterior e ordena os pontos.
- [ ] **Step 2:** `pnpm nx test api` → FAIL.
- [ ] **Step 3:** Implementar contratos, ajuste do worker e o módulo.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p contracts api worker` → PASS.
- [ ] **Step 5:** Commit `feat(api): visão geral e histórico de consumo para o painel admin`.

### Task 6: API — `GET /admin/runs` e `GET /admin/runs/:id`, com máscara de e-mail

**Files:**
- Modify: `packages/contracts/src/admin.ts`
- Create: `apps/api/src/admin/mask-email.ts` (+ `mask-email.spec.ts`)
- Modify: `apps/api/src/admin/admin.controller.ts`, `admin.service.ts`
- Test: `apps/api/src/admin/admin.e2e.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface AdminRunView extends PipelineRunView { accountEmail: string }
  export interface AdminRunList { runs: AdminRunView[] }
  // apps/api
  export function maskEmail(email: string): string; // 'rafael@gmail.com' → 'r*****@gmail.com'
  ```
- `maskEmail`: primeira letra do usuário + exatamente 5 asteriscos + `@` + domínio inteiro; sem `@` → `'*****'`.
- `GET /admin/runs`: runs de todas as contas criados nas últimas 24 h (mesma janela de `CURRENT_WINDOW_MS`), no máximo 50, do mais novo para o mais antigo, cada um no formato de `toRunView(run, renditions, now)` (`apps/api/src/pipeline/run-view.ts:27`) mais `accountEmail`. `GET /admin/runs/:id`: um run de qualquer conta, 404 `not_found` se não existir (id não-UUID também → 404, sem 500).
- Regra da máscara: aplicada no serviço, com base em `user.role` da requisição: `demo_admin` → `maskEmail` em todo e-mail que não seja o da própria sessão; `admin` → inteiro.

- [ ] **Step 1: Testes:**
  - `mask-email.spec.ts`: `'rafael@gmail.com'` → `'r*****@gmail.com'`; `'a@x.co'` → `'a*****@x.co'`; `'Joao.Silva+tag@sub.dominio.com.br'` → `'J*****@sub.dominio.com.br'`; `'semarroba'` → `'*****'`.
  - e2e: com runs de duas contas, `demo_admin` recebe o próprio e-mail inteiro e o da outra mascarado, e **o corpo da resposta (JSON serializado) não contém o e-mail completo da outra conta**; `admin` recebe os dois inteiros; `user` → 403; limite de 50 e ordem decrescente; run de 25 h atrás fica de fora; `/admin/runs/:id` de outra conta → 200 com máscara para `demo_admin`; id inexistente e id inválido → 404.
- [ ] **Step 2:** `pnpm nx test api` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p contracts api` → PASS.
- [ ] **Step 5:** Commit `feat(api): fila de runs de todas as contas para o admin, com e-mail mascarado para demo_admin`.

### Task 7: API — seed preserva os campos editoriais

**Files:**
- Modify: `apps/api/src/films/films.repository.ts:73-80` (`upsertFilm`)
- Test: `apps/api/src/db/seed.spec.ts`

**Interfaces:**
- `upsertFilm(tx, film)`: filme novo → insere inteiro (como hoje); filme existente → atualiza só os campos técnicos (`posterPath`, `masterPath`, `license`, legendas via `replaceSubtitles`) e **preserva** `title`, `synopsis`, `year`, `durationSeconds` e `published`.

- [ ] **Step 1: Testes em `seed.spec.ts`:** depois de um seed, um `UPDATE` direto muda `title` e `synopsis` e muda o `posterPath`; um segundo seed mantém `title`/`synopsis` editados e restaura o `posterPath` do catálogo; um filme apagado da tabela volta inteiro no seed seguinte.
- [ ] **Step 2:** `pnpm nx test api` → FAIL.
- [ ] **Step 3:** Implementar (`onConflictDoUpdate` com `set` só das colunas técnicas).
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p api` → PASS.
- [ ] **Step 5:** Commit `fix(api): seed não desfaz as edições editoriais do admin`.

### Task 8: Next — modo demonstração na `/conta` e `?next=` do admin

**Files:**
- Modify: `apps/web/src/lib/safe-next.ts` (+ spec)
- Create: `apps/web/src/lib/admin-url.ts`
- Modify: `apps/web/src/app/entrar/login-form.tsx` (+ `login-form.spec.tsx`)
- Modify: `apps/web/src/app/conta/account-page.tsx` (+ `account-page.spec.tsx`)
- Modify: `apps/web/.env.example`

**Interfaces:**
- `admin-url.ts`: `export const ADMIN_URL: string` = `process.env.NEXT_PUBLIC_ADMIN_URL` sem barra final, padrão `'https://admin.zerocast.dev'`.
- `safeNext(next, adminUrl = ADMIN_URL): string`: continua aceitando caminhos internos como hoje; aceita também `next` cuja origem (`new URL(next).origin`) seja **exatamente** `adminUrl` e cujo texto comece por `adminUrl` seguido de fim, `/`, `?` ou `#`; qualquer outra coisa → `'/'`.
- `login-form.tsx`: destino interno → `router.push` (como hoje); destino do admin → `window.location.assign(destino)`.
- `/conta`, nova seção "Painel admin" depois da situação do e-mail, conforme o papel de `me.role`:
  - `user` confirmado: texto "Veja o painel de operação do zerocast em somente leitura." e botão "Ver painel admin (modo demonstração)" → `POST /me/demo-admin`; sucesso atualiza `me` e mostra o link "Abrir o painel admin" (`href={ADMIN_URL}`).
  - `user` não confirmado: o mesmo botão `disabled`, com `aria-describedby` apontando para "Confirme seu e-mail para ver o painel admin."
  - `demo_admin`: link "Abrir o painel admin" e botão "Sair do modo demonstração" (`zc-button--secondary`) → `DELETE /me/demo-admin`.
  - `admin`: só o link.
  - Falha nas duas ações → `toastError` (padrão da 4a); botão `disabled` enquanto a requisição está em curso.

- [ ] **Step 1: Testes:**
  - `safe-next.spec.ts`: aceita `https://admin.zerocast.dev`, `https://admin.zerocast.dev/` e `https://admin.zerocast.dev/fila`; rejeita `https://admin.zerocast.dev.evil.com`, `https://admin.zerocast.dev@evil.com`, `http://admin.zerocast.dev`, `//admin.zerocast.dev`, `https://evil.example` e `javascript:alert(1)`; os casos internos atuais continuam.
  - `login-form.spec.tsx`: com `?next=https://admin.zerocast.dev`, o login bem-sucedido chama `window.location.assign` com essa URL e não chama `router.push`; o teste "ignora ?next= externo" continua.
  - `account-page.spec.tsx`: os quatro estados de papel acima (texto, botão, link com `href` igual a `ADMIN_URL`); ativar chama `POST /me/demo-admin` e mostra o link; sair chama `DELETE` e volta o botão; falha → toast.
- [ ] **Step 2:** `pnpm nx test web` → FAIL.
- [ ] **Step 3:** Implementar; documentar `NEXT_PUBLIC_ADMIN_URL` em `apps/web/.env.example` (opcional, padrão de produção).
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test build -p web` → PASS.
- [ ] **Step 5:** Commit `feat(web): modo demonstração na conta e retorno do login para o admin`.

### Task 9: Admin — esqueleto Angular, sessão, guard e casca

**Files:**
- Modify: `package.json`, `nx.json` (via `pnpm nx add @nx/angular@24.1.0`)
- Create: `apps/admin/**` (gerado por `pnpm nx g @nx/angular:application apps/admin --bundler=esbuild --style=css --ssr=false --routing --e2eTestRunner=none` com o executor de testes Vitest que o gerador oferecer; se o gerador não oferecer Vitest, registre a decisão no relatório e use o padrão dele mantendo a cobertura de 80%)
- Create: `apps/admin/src/environments/environment.ts` (produção), `environment.development.ts`, `environment.e2e.ts` (+ `fileReplacements` em `project.json`)
- Create: `apps/admin/src/app/core/api.ts`, `core/session.ts`, `core/auth.guard.ts`, `core/toast.ts`
- Create: `apps/admin/src/app/shell/*`, `apps/admin/src/app/activate/*`
- Create: `apps/admin/vercel.json`

**Interfaces:**
- `environment`: `{ apiUrl, webUrl, adminUrl }` — produção `https://api.zerocast.dev`, `https://zerocast.dev`, `https://admin.zerocast.dev`; development `http://localhost:3333`, `http://localhost:3000`, `http://localhost:4300`; e2e `http://localhost:3333`, `http://localhost:3100`, `http://localhost:4300`. Porta do `serve`: 4300.
- `ApiClient` (injectable): `get<T>(path)`, `post<T>(path, body?)`, `patch<T>(path, body)` com `fetch`, `credentials: 'include'`, JSON; erro → `throw new ApiError(status, code, message)` (corpo `{ code, message }`; corpo ilegível → `code: 'unknown'`, mensagem "Não foi possível falar com o servidor. Tente novamente.").
- `SessionService`: `me: Signal<Me | null>`, `load(): Promise<Me | null>` (401 → `null`), `canWrite: Signal<boolean>` (= `role === 'admin'`), `isDemo: Signal<boolean>`.
- `authGuard` (`CanActivateFn`): sem sessão → `window.location.assign(\`${webUrl}/entrar?next=${encodeURIComponent(adminUrl)}\`)` e `false`; `role === 'user'` → `UrlTree` para `/ativar`; `admin`/`demo_admin` → `true`. A rota `/ativar` só exige sessão.
- Rotas: `''` (Visão geral), `fila`, `fila/:id`, `consumo`, `catalogo` (filhas da casca, com `authGuard`) e `ativar`. As telas das Tasks 10-12 entram nesses caminhos; nesta task, cada uma é um componente vazio com o título.
- Casca: topo com "zerocast admin", e-mail da sessão e link "Voltar ao site" (`webUrl`); para `demo_admin`, faixa fixa com a copy exata da faixa (Global Constraints); abas como `<nav aria-label="Seções">` com `routerLink` + `aria-current="page"`; `<zc-toaster>` na raiz; carregamento com a marcação `.zc-loading` (Task 1).
- `/ativar`: "Sua conta ainda não tem acesso ao painel." + link "Ativar o modo demonstração" para `${webUrl}/conta`.
- Design System: `styles` do `project.json` incluem `@zerocast/design-system/tokens.css` e `components.css`; `main.ts` faz `import('@zerocast/design-system/elements')`; `CUSTOM_ELEMENTS_SCHEMA` só nos componentes que usam `zc-*` elements.
- `core/toast.ts`: `toastError(message)` chamando `show()` do `<zc-toaster>` depois de `customElements.whenDefined('zc-toaster')` (mesmo papel do `apps/web/src/lib/toast.ts`).
- `apps/admin/vercel.json`: `buildCommand: "pnpm nx build admin"`, `outputDirectory` = o diretório `browser` que o build gerar, rewrite de tudo para `/index.html` (SPA), e cabeçalhos em `/(.*)`: `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://media.zerocast.dev data:; connect-src https://api.zerocast.dev; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`.

- [ ] **Step 1:** Adicionar o plugin e gerar o app; confirmar que `pnpm nx run-many -t lint test build -p admin` passa com o código gerado.
- [ ] **Step 2: Testes:** `ApiClient` (envia `credentials: 'include'`; erro `{code,message}` vira `ApiError`; corpo inválido vira `unknown`); `authGuard` (401 → `location.assign` com a URL exata de login e `next` codificado; `user` → `UrlTree('/ativar')`; `demo_admin` e `admin` → `true`); casca (faixa só para `demo_admin`, com a copy exata; e-mail da sessão; abas com `aria-current`); um teste que lê `apps/admin/vercel.json` e confere `script-src 'self'`, `connect-src https://api.zerocast.dev` e `frame-ancestors 'none'`. Rodar → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test build -p admin` → PASS (cobertura ≥ 80%); `pnpm nx affected -t lint typecheck test build` sem quebrar os outros projetos.
- [ ] **Step 5:** Commit `feat(admin): app Angular com sessão, guard de papéis e casca do painel`.

### Task 10: Admin — Visão geral, Consumo e liberar trava

**Files:**
- Create: `apps/admin/src/app/overview/*`, `apps/admin/src/app/usage/*`, `apps/admin/src/app/shared/write-button.*` (ou diretiva equivalente)

**Interfaces:**
- Consumes: `GET /admin/overview`, `GET /admin/usage` (Task 5), `POST /admin/cost-lock/release` (existente, 204), `<zc-confirm>` (Task 1), `SessionService.canWrite`.
- Botão de escrita (usado aqui e na Task 12): para quem não é `admin`, `disabled` com `aria-describedby` para um texto visível com a dica exata dos Global Constraints.
- Visão geral (`''`):
  - **Consumo do mês:** uma linha por métrica com rótulo legível (ex.: "Requisições da Lambda"), `<meter min=0 max=100 [value]=percent low=80 high=80 optimum=0>` com o percentual em texto ao lado ("85,0% de 1.000.000"), destaque visual a partir de 80%; "Última medição: <hora local>" pelo `takenAt` mais recente; sem dados → "Ainda não há medições neste mês."
  - **Trava de custo:** "Desligada" / "Ligada desde <hora>: <motivo>"; "Falhas seguidas de medição: N"; botão "Liberar trava" (só faz sentido ligado; desligada → botão ausente) → `zc-confirm.open()` com heading "Liberar a trava de custo?" e message "As conversões voltam a ser aceitas. Confira o consumo antes."; confirmado → `POST`; sucesso → recarrega o overview; erro → `toastError(message)`.
  - **Fila agora:** "N em andamento · M hoje" e link "Ver fila" para `fila`.
- Consumo (`consumo`): um gráfico de linha pequeno por métrica (small multiples), em SVG inline gerado no componente (sem biblioteca): eixo Y de 0 a 100% do limite, linha tracejada de referência em 80%, eixo X do dia 1 ao fim do mês; cada gráfico com `role="img"` e `aria-label` resumindo ("Requisições da Lambda: 12% do limite em 29/12"); abaixo, uma `<table class="zc-table">` oculta visualmente com os pontos, para leitor de tela. Série vazia → "Sem medições."

- [ ] **Step 1: Testes** (com `ApiClient` falso): percentuais e destaque ≥ 80; texto sem dados; trava desligada sem botão; trava ligada mostra motivo; para `demo_admin`, botão "Liberar trava" `disabled` com a dica exata e nenhum `POST` ao clicar; para `admin`, cancelar no diálogo não chama `POST`, confirmar chama `POST /admin/cost-lock/release` e recarrega; erro → toast; consumo desenha um gráfico por métrica com `aria-label`, e série vazia mostra "Sem medições.". Rodar → FAIL.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** `pnpm nx run-many -t lint typecheck test build -p admin` → PASS.
- [ ] **Step 4:** Commit `feat(admin): visão geral, consumo do mês e liberação da trava`.

### Task 11: Admin — Fila ao vivo e raio-x

**Files:**
- Create: `apps/admin/src/app/queue/*`, `apps/admin/src/app/core/live-poll.ts` (+ spec)

**Interfaces:**
- Consumes: `GET /admin/runs`, `GET /admin/runs/:id` (Task 6), `findDemoClip` de `@zerocast/catalog` (título do clipe; slug desconhecido → o próprio slug), `<zc-status>` (4a).
- `live-poll.ts`:
  ```ts
  export const ACTIVE_INTERVAL_MS = 1500;
  export const IDLE_INTERVAL_MS = 30_000;
  export function livePoll(fetchOnce: () => Promise<boolean /* há run ativo */>, opts?: { doc?: Document }): { stop(): void };
  ```
  Busca na hora; depois agenda com `ACTIVE_INTERVAL_MS` se a última resposta tinha run ativo, senão `IDLE_INTERVAL_MS`; com `document.visibilityState === 'hidden'`, não agenda; em `visibilitychange` para visível, busca na hora e volta a agendar; erro numa busca não para o ciclo (agenda com `IDLE_INTERVAL_MS`); `stop()` cancela timer e listener. Usado pela aba Fila (e pelo bloco "Fila agora" da Visão geral, que passa a usar o mesmo ciclo).
- Fila (`fila`): `<table class="zc-table">` com colunas Conta, Clipe, Status (`<zc-status>`), Qualidades (`n/4` de renditions `ready`), Criado em (hora local), Falha (`error` ou "—"); cada linha com link para `fila/:id`; lista vazia → "Nenhuma conversão nas últimas 24 horas."
- Raio-x (`fila/:id`): mesmos dados do raio-x do Next (status e cronômetro por qualidade com `<zc-status>`, tempos, tamanho, segmentos, erro), título do clipe, conta, e link "Voltar para a fila"; 404 → "Conversão não encontrada."; também usa `livePoll` enquanto o run estiver ativo.

- [ ] **Step 1: Testes:** `live-poll.spec.ts` com timers falsos: com run ativo, busca a cada 1500 ms; sem run ativo, a cada 30 s; aba oculta não busca; ao ficar visível, busca na hora; erro não para o ciclo; `stop()` para tudo. Fila: renderiza o e-mail exatamente como veio (inclusive mascarado), título do clipe pelo catálogo, `n/4`, vazio. Raio-x: 404 mostra a mensagem. Rodar → FAIL.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** `pnpm nx run-many -t lint typecheck test build -p admin` → PASS.
- [ ] **Step 4:** Commit `feat(admin): fila de conversões ao vivo e raio-x do run`.

### Task 12: Admin — Catálogo

**Files:**
- Create: `apps/admin/src/app/catalog/*`

**Interfaces:**
- Consumes: `GET /films` (existente; lista os publicados), `PATCH /films/:slug` (existente, `@Roles('admin')`), botão de escrita da Task 10.
- Lista dos filmes (título, ano); escolher um abre o formulário com **só** título, sinopse, ano e duração (segundos), com `<label>` nativo e as classes `zc-field`; validação no cliente: título e sinopse obrigatórios, ano inteiro entre 1900 e o ano atual + 1, duração inteira > 0; erros inline com `role="alert"` (padrão `zc-form-error`); "Salvar" é botão de escrita; sucesso → aviso "Filme salvo." (`zc-notice`, `role="status"`) e a lista recarrega; erro da API de validação → inline; outro erro → `toastError`. O `PATCH` envia só os 4 campos.

- [ ] **Step 1: Testes:** formulário só com os 4 campos; validação de cada regra; `demo_admin` vê "Salvar" desabilitado com a dica e nenhum `PATCH` sai; `admin` salva e o corpo do `PATCH` tem exatamente `{ title, synopsis, year, durationSeconds }`; erro → toast. Rodar → FAIL.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** `pnpm nx run-many -t lint typecheck test build -p admin` → PASS.
- [ ] **Step 4:** Commit `feat(admin): edição dos campos editoriais do catálogo`.

### Task 13: E2E — modo demonstração e fila do admin

**Files:**
- Modify: `apps/web-e2e/project.json` (servir o admin buildado com `--configuration=e2e` em `http://localhost:4300`; `CORS_ORIGINS=http://localhost:3100,http://localhost:4300`; `NEXT_PUBLIC_ADMIN_URL=http://localhost:4300` no build do web)
- Create: `apps/web-e2e/src/e2e/admin.cy.ts`

**Interfaces:**
- Consumes: tudo acima. Os usuários são criados pela UI e confirmados pela task `lastEmail` (padrão de `account.cy.ts`). Origem diferente → `cy.origin('http://localhost:4300', ...)`.

- [ ] **Step 1: Teste `admin.cy.ts`:** cadastrar e confirmar uma conta; na `/conta`, clicar em "Ver painel admin (modo demonstração)" e ver o link "Abrir o painel admin"; disparar uma conversão em `/pipeline`; no admin (`cy.origin`): ver a faixa com a copy exata, o botão "Liberar trava" ausente ou desabilitado conforme a trava, e na aba Fila uma linha com o próprio e-mail inteiro e o título do clipe; `cy.checkA11y()` (cypress-axe, como os outros specs) na Visão geral. Sem sessão, abrir o admin redireciona para `http://localhost:3100/entrar?next=...`.
- [ ] **Step 2:** `pnpm nx e2e web-e2e` → o spec novo falha antes dos ajustes de `project.json` e passa depois; os specs antigos continuam passando.
- [ ] **Step 3:** Commit `test(e2e): modo demonstração e fila do admin`.

### Task 14: Infra, ADRs e documentação

**Files:**
- Modify: `infra/terraform/versions.tf` (provider `vercel/vercel`, fixado com `~>` na versão estável atual do registry), `providers.tf` (`provider "vercel" {}`, token por `VERCEL_API_TOKEN` no ambiente, como o `CLOUDFLARE_API_TOKEN`)
- Create: `infra/terraform/admin.tf`: `vercel_project.admin` (nome `zerocast-admin`, repositório GitHub `IgorLAP/zerocast`, `root_directory = "apps/admin"`, sem framework, build/saída como o `vercel.json`), `vercel_project_domain.admin` (`admin.zerocast.dev`) e `cloudflare_dns_record.admin` (CNAME para o alvo da Vercel, `proxied = false`)
- Modify: `infra/terraform/lambda.tf:74` → `CORS_ORIGINS = "https://${local.domain},https://admin.${local.domain}"`
- Create: `docs/adr/0018-admin-como-spa-estatica-e-canal-por-polling.md`, `docs/adr/0019-cookie-de-sessao-so-no-host-da-api.md` (0019 substitui a parte de cookie do ADR 0009; marcar o 0009 como "parcialmente substituído por 0019")
- Modify: `docs/infra/fase-4.md` (seção "4b"), `README.md` (admin: como rodar `pnpm nx serve admin`, variáveis), `docs/backlog.md` (remover o que a 4b entregou), `apps/api/.env.example`/`apps/web/.env.example` conferidos

**Interfaces:**
- Decisão do plano (desvio da spec §7): o token da Vercel **não** vai para SSM nem para o CI, porque o CI só faz `terraform validate` (sem plan/apply) e o apply é local, como o do Cloudflare. Registrar no ADR 0018 e no guia.
- Guia, seção 4b, na ordem: (1) merge do PR (deploy da API com o cookie novo e as rotas admin; deploy do web); (2) criar o token da Vercel (escopo da conta pessoal) e carregar `VERCEL_API_TOKEN` na sessão do PowerShell com `Read-Host -AsSecureString`, mais o que o apply já exige (SSO, credenciais do R2, `CLOUDFLARE_API_TOKEN`, `TF_VAR_origin_secret`); (3) `terraform plan` e `apply` (CORS da API + projeto, domínio e DNS do admin); (4) conferir `https://admin.zerocast.dev` (cabeçalhos com `curl -I`, login pelo Next, modo demonstração); (5) depois de um login novo, conferir no DevTools que o `zc_session` está só em `api.zerocast.dev`. Incluir a conta do polling: com 20 runs/dia × ~3 min ativos × 40 req/min ≈ 2.400 req/dia ≈ 72 mil/mês no pior caso, mais o polling ocioso de 2 req/min por aba aberta — bem abaixo de 1 milhão.

- [ ] **Step 1:** Terraform: `terraform fmt -check` e `terraform init -backend=false && terraform validate` em `infra/terraform` → OK (o mesmo que o job `terraform` do CI).
- [ ] **Step 2:** ADRs, guia, README, backlog e `.env.example`.
- [ ] **Step 3:** Verificação completa: `NEXT_PUBLIC_MEDIA_BASE_URL=https://media.example.com NEXT_PUBLIC_API_BASE_URL=http://localhost:9 CATALOG_BUILD_FALLBACK=1 pnpm nx run-many -t lint typecheck test build --skip-nx-cache` → tudo verde; `pnpm nx e2e web-e2e` → verde.
- [ ] **Step 4:** Commit `docs: ADRs 0018 e 0019, guia da 4b e Terraform do admin na Vercel`.
