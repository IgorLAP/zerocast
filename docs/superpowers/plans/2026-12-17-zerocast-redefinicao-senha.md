# Redefinição de senha — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Esqueci minha senha" por e-mail, com link de uso único válido por 1 hora, que troca a senha, encerra todas as sessões e já entra na conta.

**Architecture:** Duas rotas novas no `AuthController` (`/auth/forgot-password`, `/auth/reset-password`) sobre o `AuthService`, reaproveitando `email_tokens` com `purpose = 'reset_password'`, `generateToken`/`hashToken`, `RateLimitService` e o piso de tempo do cadastro. Template de e-mail novo no `Mailer`. Duas telas Next (`/esqueci-senha`, `/redefinir-senha`) no molde de `/entrar` e `/confirmar`.

**Tech Stack:** NestJS 11 + Drizzle (Postgres/Neon), class-validator, Vitest + supertest; Next (App Router) + Testing Library; Cypress.

**Spec:** `docs/superpowers/specs/2026-12-17-zerocast-redefinicao-senha-design.md`

## Global Constraints

- Branch `feat/redefinicao-senha`; nunca commitar na `main`. Commitar só os arquivos da task; não rodar prettier em Markdown.
- Validade do link: **1 hora** (`RESET_TTL_MS = HOUR * 1000`).
- Limites: `forgot:ip:{ip}` 5 por hora com `hit` (429); `forgot:email:{email}` 1 por hora com `tryHit` (silencioso); `reset:ip:{ip}` 10 por 15 min com `hit`.
- Resposta do `forgot-password`: sempre `202 {}`, segurada até `registerMinResponseMs` (mesmo campo do cadastro; os testes o zeram no `beforeEach`).
- E-mail sem conta: nada é enviado.
- Senha nova: mínimo 10, máximo 128 caracteres (igual ao `RegisterDto`).
- Erro de token: `400 { code: 'invalid_token', message: 'Este link de redefinição é inválido ou expirou.' }`.
- Textos em pt-BR com acentuação; tom das telas atuais.
- Gates de cada task: `pnpm nx run-many -t lint typecheck test -p <projetos tocados>`. Os testes da API precisam do Postgres local (Docker Desktop aberto).

## Review Focus

1. Token de **confirmação** usado em `/auth/reset-password` → 400 (o filtro por `purpose` não pode faltar). Teste na Task 2.
2. Dois `reset-password` simultâneos com o mesmo token → só um 200. Teste na Task 2.
3. Conta **não confirmada** que redefine → passa a `emailConfirmed: true`. Teste na Task 2.
4. E-mail com maiúsculas/espaços no `forgot-password` acha a conta (`normalizeEmail`). Teste na Task 2.
5. O cookie da sessão antiga deixa de valer depois da troca; o novo cookie vale. Teste na Task 2.

---

### Task 1: Contratos e e-mails

**Files:**
- Modify: `packages/contracts/src/auth.ts`
- Create: `apps/api/src/mail/password-reset-email.ts`
- Modify: `apps/api/src/mail/account-exists-email.ts`, `mailer.ts`, `resend.mailer.ts`, `file.mailer.ts`, `log.mailer.ts`
- Test: `apps/api/src/mail/mail.spec.ts`

**Interfaces:**
- Produces:
  - `ForgotPasswordRequest { email: string }` e `ResetPasswordRequest { token: string; password: string }` em `@zerocast/contracts`.
  - `passwordResetEmail(resetUrl: string): { subject: string; html: string; text: string }`.
  - `accountExistsEmail(loginUrl: string, forgotPasswordUrl: string)`.
  - `Mailer.sendPasswordReset(to: string, resetUrl: string): Promise<void>`.
  - `Mailer.sendAccountExists(to: string, loginUrl: string, forgotPasswordUrl: string): Promise<void>`.
  - `FileMailer` grava `{ to, kind: 'password_reset', resetUrl, sentAt }` e passa a incluir `forgotPasswordUrl` na linha `account_exists`.

- [ ] **Step 1: Testes que falham em `mail.spec.ts`**, no estilo dos de `accountExistsEmail`:
  - `passwordResetEmail('http://x.co/redefinir-senha?token=a&b')`: assunto `'Redefinição de senha no zerocast'`; o HTML contém o link escapado (`&amp;`); o texto contém a URL crua, `'1 hora'` e `'Se não foi você'`.
  - `accountExistsEmail(login, forgot)`: HTML e texto contêm `forgot` (escapado no HTML).
  - `ResendMailer.sendPasswordReset` faz POST com o assunto acima; `FileMailer.sendPasswordReset` grava `kind: 'password_reset'` e `resetUrl`; `FileMailer.sendAccountExists` grava `forgotPasswordUrl`; `LogMailer.sendPasswordReset` resolve `undefined`.
- [ ] **Step 2:** `pnpm nx test api -- mail.spec` → FAIL (função inexistente).
- [ ] **Step 3: Implementar.** Template no formato do `accountExistsEmail` (Olá; "Recebemos um pedido para redefinir a senha da sua conta"; link "Definir nova senha"; "O link vale por 1 hora e só pode ser usado uma vez."; "Se não foi você: ignore esta mensagem; sua senha não mudou."). No `accountExistsEmail`, depois do parágrafo "Se foi você", acrescentar "Esqueceu a senha? Redefina aqui" com o link. Atualizar os comentários de cabeçalho do `FileMailer` com o novo `kind`. Contratos exportados pelo `index.ts` (já reexporta `auth.ts`).
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p api contracts` → PASS (o `auth.service.ts` ainda chama `sendAccountExists` com 2 argumentos: passe `this.forgotPasswordUrl()` agora, com `forgotPasswordUrl()` retornando `${base}/esqueci-senha`, no molde de `loginUrl()`; ajuste a asserção do e2e "aviso ao dono" para incluir `forgotPasswordUrl: \`${ORIGIN}/esqueci-senha\``).
- [ ] **Step 5: Commit** `feat(mail): e-mail de redefinição de senha e link no aviso de cadastro repetido`.

### Task 2: Rotas da API

**Files:**
- Create: `apps/api/src/auth/dto/forgot-password.dto.ts`, `apps/api/src/auth/dto/reset-password.dto.ts`
- Modify: `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/auth.controller.ts`
- Test: `apps/api/src/auth/auth.e2e.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`Mailer.sendPasswordReset`, contratos).
- Produces:
  - `AuthService.forgotPassword(email: string, ip: string): Promise<void>`
  - `AuthService.resetPassword(token: string, password: string, ip: string): Promise<AuthResult>`
  - `POST /auth/forgot-password` → `202 {}`; `POST /auth/reset-password` → `200 Me` + cookies de sessão (como `/auth/confirm`).
  - `ForgotPasswordDto` (email com `@Transform(normalizeEmail) @IsEmail() @MaxLength(254)`), `ResetPasswordDto` (token como no `ConfirmEmailDto`; password `@IsString() @MinLength(10) @MaxLength(128)`).

- [ ] **Step 1: Testes que falham** em `describe('POST /auth/forgot-password')` e `describe('POST /auth/reset-password')`, com helpers `forgot(email)` e `reset(token, password)` no molde de `register()`, e `resets()` filtrando a caixa por `kind === 'password_reset'` (acrescentar `resetUrl` e `forgotPasswordUrl` ao `OutboxLine`):
  - forgot: conta existente → `202 {}` e 1 e-mail com `resetUrl` começando por `${ORIGIN}/redefinir-senha?token=`; e-mail inexistente → `202 {}` e nenhum e-mail; `' FOO@Example.com '` acha `foo@example.com`; segundo pedido em 1 h → `202` sem segundo e-mail; 6º pedido do mesmo IP em 1 h → 429; falha do `sendPasswordReset` → 202 e `Logger.error` com a mensagem; piso de tempo respeitado com e sem conta (molde do teste do cadastro); token gravado com `purpose = 'reset_password'` e `expiresAt` ≈ agora + 1 h.
  - reset: token válido → 200 `Me` com `zc_session`; login com a senha nova → 200 e com a antiga → 401; cookie da sessão anterior → 401 em `/me`; segundo uso do token → 400 `invalid_token`; dois resets simultâneos → um 200 e um 400; token expirado (atualizar `expiresAt` no banco) → 400; token de **confirmação** → 400; conta não confirmada → `emailConfirmed: true` após o reset; outro token de reset pendente da mesma conta deixa de valer; senha com 9 caracteres → 400; 11ª tentativa do mesmo IP em 15 min → 429.
- [ ] **Step 2:** `pnpm nx test api -- auth.e2e` → FAIL (404 nas rotas).
- [ ] **Step 3: Implementar.**
  - `forgotPassword`: `hit('forgot:ip:…', 5, HOUR)`; `startedAt`; busca o usuário; se existe e `tryHit('forgot:email:…', 1, HOUR)`, insere token `reset_password` com `RESET_TTL_MS` e envia com try/catch + `Logger.error` (molde de `trySendConfirmation`); segura até `registerMinResponseMs`. Extrair o "segurar até o piso" do `register` para um helper privado `holdUntilFloor(startedAt: number)` usado pelos dois. Generalizar `insertConfirmationToken` para `insertToken(db, userId, purpose: 'confirm_email' | 'reset_password', ttlMs: number)`.
  - `resetPassword`: `hit('reset:ip:…', 10, QUARTER_HOUR)`; hash da senha **antes** da transação; na transação: `update emailTokens set usedAt = now()` com os mesmos filtros do `confirm` e `purpose = 'reset_password'`, `returning userId`; se nada, 400 `invalid_token`; `update users set passwordHash, emailConfirmedAt = coalesce(emailConfirmedAt, now())`; `delete sessions where userId`; `delete emailTokens where userId, purpose 'reset_password', usedAt is null`. Depois, `startSession(userId)`.
  - Controller: dois handlers no molde de `register` e `confirm` (o reset recebe `@Req()` para `clientIp`).
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p api` → PASS.
- [ ] **Step 5: Commit** `feat(auth): redefinição de senha por link de uso único`.

### Task 3: Telas no Next

**Files:**
- Create: `apps/web/src/app/esqueci-senha/page.tsx`, `forgot-password-form.tsx`, `forgot-password-form.spec.tsx`
- Create: `apps/web/src/app/redefinir-senha/page.tsx`, `reset-password-form.tsx`, `reset-password-form.spec.tsx`
- Modify: `apps/web/src/app/entrar/login-form.tsx` (+ seu spec), `apps/web/src/app/pages.spec.tsx`

**Interfaces:**
- Consumes: rotas da Task 2 via `apiFetch`; `errorMessage`, `hasCode`, `announceSessionChange`.
- Produces: `ForgotPasswordForm`, `ResetPasswordForm` (client components); rotas `/esqueci-senha` (título "Esqueci minha senha") e `/redefinir-senha` (título "Nova senha"), com `metadata.title` igual ao título e `<Suspense>` em volta do form que lê `useSearchParams`, como em `/confirmar`.

- [ ] **Step 1: Testes que falham** (molde de `login-form.spec.tsx` e `confirm-email.spec.tsx`):
  - `login-form`: link "Esqueci minha senha" com `href="/esqueci-senha"`.
  - `ForgotPasswordForm`: envia `POST /auth/forgot-password { email }` e mostra em `role=status` "Se houver uma conta com {email}, enviamos um link para redefinir a senha. Ele vale por 1 hora."; erro (ex.: 429) aparece em `role=alert`.
  - `ResetPasswordForm`: sem token → alerta "Este link de redefinição é inválido ou expirou." com link para `/esqueci-senha`, sem formulário; com token, envia `{ token, password }`, chama `announceSessionChange` e `router.replace('/')`; `invalid_token` → mesmo alerta com link; outro erro → `errorMessage` em `role=alert`; campo com `minLength={10}`, `autoComplete="new-password"`, rótulo "Nova senha".
  - `pages.spec.tsx`: `esqueci-senha` → "Esqueci minha senha"; `redefinir-senha` → "Nova senha".
- [ ] **Step 2:** `pnpm nx test web` → FAIL.
- [ ] **Step 3: Implementar** no molde do `LoginForm` (ids `forgot-email`, `reset-password`; `aria-describedby` para o erro; botão com `aria-busy`). O token é lido uma vez de `useSearchParams().get('token')`; o envio é por submit (não no efeito), então não precisa da guarda de StrictMode do `/confirmar`. No `ForgotPasswordForm`, depois do sucesso, esconder o formulário.
- [ ] **Step 4:** `pnpm nx run-many -t lint typecheck test -p web` → PASS.
- [ ] **Step 5: Commit** `feat(web): telas de esqueci minha senha e nova senha`.

### Task 4: Fluxo no Cypress

**Files:**
- Modify: `apps/web-e2e/cypress.config.ts`, `apps/web-e2e/src/e2e/account.cy.ts`

- [ ] **Step 1:** Task `lastResetEmail(to): { resetUrl: string } | null` no molde de `lastEmail` (`kind === 'password_reset'`), registrada em `on('task', …)`.
- [ ] **Step 2:** Novo `it('redefine a senha pelo link do e-mail')`: cadastra um e-mail novo (sem confirmar) → `/entrar` → clica "Esqueci minha senha" → envia o e-mail → vê a mensagem → visita `resetUrl` → nova senha → `.account-menu` mostra o e-mail → "Sair" → entra com a senha nova → `checkA11y` nas duas telas.
- [ ] **Step 3:** `pnpm nx e2e web-e2e` (Docker aberto) → PASS.
- [ ] **Step 4: Commit** `test(e2e): fluxo de redefinição de senha`.
