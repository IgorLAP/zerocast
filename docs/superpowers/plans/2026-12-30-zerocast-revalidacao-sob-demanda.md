# Revalidação sob demanda do catálogo — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** uma edição de filme pelo admin (`PATCH /films/:slug` ou `POST /films`) aparece no site já na primeira visita seguinte.

**Architecture:** o `fetch` do catálogo no Next leva a tag `catalog`; uma rota `POST /api/revalidate` no site, protegida por `REVALIDATE_SECRET`, chama `revalidateTag('catalog', { expire: 0 })`; a API (NestJS na Lambda) chama essa rota depois de gravar, com timeout de 2 s, sem nunca falhar a edição por causa do aviso.

**Tech Stack:** Next 16.5.1 (App Router), NestJS, Vitest (web e API), supertest, Zod (`env.ts`).

**Spec:** `docs/superpowers/specs/2026-12-30-zerocast-revalidacao-sob-demanda-design.md` · ADR `docs/adr/0020-revalidacao-sob-demanda-do-catalogo.md`

## Global Constraints

- Tag única: `catalog`. Rota: `POST /api/revalidate`. Cabeçalho: `x-revalidate-secret`. Variável: `REVALIDATE_SECRET` (nos dois apps).
- Revalidação: `revalidateTag('catalog', { expire: 0 })` (assinatura de 2 argumentos do Next 16; a de 1 argumento está obsoleta).
- Respostas da rota: `204` com o segredo certo; `401` sem corpo de detalhe nos demais casos (variável ausente, cabeçalho ausente, segredo errado). `Cache-Control: no-store`. Só `POST` exportado.
- Comparação do segredo em tempo constante (`crypto.timingSafeEqual`), checando tamanhos antes.
- API: timeout de **2000 ms** (`AbortSignal.timeout(2000)`); o aviso nunca lança; falha vira `warn` no log **sem o segredo**; sem segredo configurado, não chama nada.
- `REVALIDATE_SECRET` obrigatória em produção na API (mensagem do `env.ts`: `obrigatória em produção`), opcional fora dela.
- ISR de 300 s continua (`revalidate: 300` no `fetch` e `export const revalidate = 300` nas páginas).
- Ao fim, `.env.example` de cada app com as variáveis reais dele (preferência do Igor).
- Commits com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; não rodar prettier em Markdown inteiro.

## Review Focus

1. Segredo de **tamanho diferente** no cabeçalho: `timingSafeEqual` lança com buffers desiguais; a rota tem de responder 401, nunca 500 (teste na Task 1).
2. Segredo configurado com **espaço ou quebra de linha no fim** (cópia do PowerShell/painel): os dois lados aplicam `.trim()` ao valor configurado, e o teste prova que `"s3gr3do\n"` na variável aceita o cabeçalho `s3gr3do` (Tasks 1 e 2).
3. **Site lento ou fora** durante o salvar: o `PATCH` responde 200 com o filme mesmo com o `fetch` do aviso rejeitando (timeout/abort ou rede) ou devolvendo 500 (Task 2).
4. **Edição que falha não avisa**: `PATCH` com 404, 400 de validação ou 403 (`demo_admin`) não chama a rota (Task 2).
5. **Log sem segredo**: a mensagem de `warn` não contém o valor de `REVALIDATE_SECRET` (Task 2).

---

### Task 1: Site — tag `catalog` e rota `POST /api/revalidate`

**Files:**
- Modify: `apps/web/src/lib/api/films.ts` (função `request`)
- Modify: `apps/web/src/lib/api/films.spec.ts` (expectativas de `fetch`)
- Create: `apps/web/src/app/api/revalidate/route.ts`
- Create: `apps/web/src/app/api/revalidate/route.spec.ts`
- Modify: `apps/web/.env.example`

**Interfaces:**
- Produces: `POST(request: Request): Promise<Response>` em `route.ts`; contrato HTTP usado pela Task 2: `POST /api/revalidate`, cabeçalho `x-revalidate-secret`, `204` no sucesso.

- [ ] **Step 1: Ajustar os testes do `films.spec.ts`** — todas as expectativas `toHaveBeenCalledWith(url, { next: { revalidate: 300 } })` passam a `{ next: { revalidate: 300, tags: ['catalog'] } }` (para `/films` e `/films/:slug`).

- [ ] **Step 2: Escrever `route.spec.ts`** com `vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }))`, `vi.stubEnv` e `new Request('http://x/api/revalidate', { method: 'POST', headers })`:
  - `sem REVALIDATE_SECRET configurado responde 401` (mesmo com cabeçalho) e não chama `revalidateTag`;
  - `sem cabeçalho responde 401`;
  - `segredo errado responde 401`;
  - `segredo de tamanho diferente responde 401` (ex.: variável `abc123`, cabeçalho `abc`) — não lança;
  - `segredo certo responde 204 e chama revalidateTag('catalog', { expire: 0 })`, com `cache-control` `no-store`;
  - `variável com quebra de linha no fim aceita o segredo sem ela` (variável `s3gr3do\n`, cabeçalho `s3gr3do` → 204).

- [ ] **Step 3: Rodar e ver falhar**

Run: `pnpm nx test web`
Expected: FAIL em `films.spec.ts` (sem `tags`) e em `route.spec.ts` (módulo inexistente).

- [ ] **Step 4: Implementar** — em `films.ts`, `next: { revalidate: REVALIDATE_SECONDS, tags: [CATALOG_TAG] }`, com `export const CATALOG_TAG = 'catalog'` (a rota importa a constante). Em `route.ts`: `export async function POST(request: Request)`, lê `process.env.REVALIDATE_SECRET?.trim()` a cada chamada, compara com `crypto.timingSafeEqual` (de `node:crypto`) só se os `Buffer`s tiverem o mesmo tamanho, e responde `new Response(null, { status, headers: { 'cache-control': 'no-store' } })`.

- [ ] **Step 5: Rodar e ver passar**

Run: `pnpm nx test web` e `pnpm nx lint web`
Expected: PASS.

- [ ] **Step 6: `.env.example` do site** — acrescentar, com comentário de uma linha: `REVALIDATE_SECRET=` (segredo da rota `POST /api/revalidate`, o mesmo de `/zerocast/api/REVALIDATE_SECRET`; na Vercel só em Production; sem ela, a rota responde 401). Ajustar a linha "O site não usa credenciais", que deixa de ser verdade.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/lib/api/films.ts apps/web/src/lib/api/films.spec.ts apps/web/src/app/api/revalidate apps/web/.env.example
git commit -m "feat(web): tag catalog no fetch e rota de revalidação sob demanda"
```

---

### Task 2: API — `REVALIDATE_SECRET`, `SiteRevalidator` e aviso depois de gravar

**Files:**
- Modify: `apps/api/src/config/env.ts` (+ `env.spec.ts`)
- Modify: `apps/api/.env.example`
- Create: `apps/api/src/films/site-revalidator.ts`
- Create: `apps/api/src/films/site-revalidator.spec.ts`
- Modify: `apps/api/src/films/films.module.ts` (provider `SiteRevalidator`)
- Modify: `apps/api/src/films/films.controller.ts` (`create` e `update`)
- Modify: `apps/api/src/films/films-admin.e2e.spec.ts`

**Interfaces:**
- Consumes: contrato HTTP da Task 1 (`POST ${appBaseUrl}/api/revalidate`, `x-revalidate-secret`, `204`).
- Produces: `Env.revalidateSecret?: string`; `class SiteRevalidator { revalidateCatalog(): Promise<void> }` (`@Injectable()`, recebe `@Inject(ENV) env: Env`; nunca rejeita).

- [ ] **Step 1: Testes do `env.spec.ts`**
  - `exige REVALIDATE_SECRET em produção`: o objeto de produção do teste existente (com `ORIGIN_SECRET` e `WORKER_FUNCTION_NAME`) sem `REVALIDATE_SECRET` lança `/REVALIDATE_SECRET/`; com `REVALIDATE_SECRET: ' x\n'` devolve `revalidateSecret === 'x'` (trim).
  - Fora de produção: `revalidateSecret` é `undefined` sem a variável.
  - Atualizar os testes de produção existentes que passam a precisar da variável.

- [ ] **Step 2: Testes do `site-revalidator.spec.ts`** (`vi.stubGlobal('fetch', fetchMock)`, `vi.spyOn(Logger.prototype, 'warn')`, `testEnv({ revalidateSecret: 's3gr3do' })`):
  - `chama POST http://localhost:3000/api/revalidate com o cabeçalho` — `fetchMock` chamado com essa URL, `method: 'POST'`, `headers: { 'x-revalidate-secret': 's3gr3do' }` e um `signal` (`expect.any(AbortSignal)`);
  - `sem segredo não chama nada` (`testEnv()` sem `revalidateSecret`);
  - `status diferente de 204 loga warn e resolve` (resposta 401);
  - `erro de rede loga warn e resolve` (`fetchMock.mockRejectedValue(new TypeError('fetch failed'))`);
  - `timeout loga warn e resolve` (`mockRejectedValue(new DOMException('x', 'TimeoutError'))`);
  - `o warn não contém o segredo` (nenhum argumento de `warn` inclui `s3gr3do`);
  - `appBaseUrl com barra final não duplica a barra` (`appBaseUrl: 'http://localhost:3000/'`).

- [ ] **Step 3: Testes no `films-admin.e2e.spec.ts`** — `createApp(testEnv({ revalidateSecret: 's3gr3do' }))`, `fetch` global mockado (`vi.stubGlobal`, restaurado no `afterEach`) respondendo `new Response(null, { status: 204 })`:
  - `PATCH bem-sucedido avisa o site` (uma chamada para `http://localhost:3000/api/revalidate`);
  - `POST bem-sucedido avisa o site`;
  - `PATCH com aviso falhando ainda responde 200 com o filme` (`fetch` rejeitando e, em outro caso, respondendo 500);
  - `PATCH de slug inexistente (404), corpo inválido (400) e demo_admin (403) não avisam` (`fetch` não chamado).

- [ ] **Step 4: Rodar e ver falhar**

Run: `pnpm nx test api`
Expected: FAIL nos testes novos (campo, classe e chamadas inexistentes). O e2e precisa do Postgres local (Docker Desktop aberto).

- [ ] **Step 5: Implementar**
  - `env.ts`: `REVALIDATE_SECRET: z.string().optional()` no schema; no `superRefine`, `need('REVALIDATE_SECRET', 'obrigatória em produção')` quando `NODE_ENV === 'production'` e ausente; no retorno, `revalidateSecret: v.REVALIDATE_SECRET?.trim() || undefined`; campo `revalidateSecret?: string` no tipo `Env`.
  - `site-revalidator.ts`: `revalidateCatalog()` conforme as Global Constraints; URL com `appBaseUrl.replace(/\/+$/, '')`; `Logger` do Nest (`new Logger(SiteRevalidator.name)`), mensagem com o motivo (status ou `error.name`).
  - `films.module.ts`: `SiteRevalidator` em `providers`.
  - `films.controller.ts`: injetar `SiteRevalidator`; em `create` e `update`, `await this.revalidator.revalidateCatalog()` depois da gravação bem-sucedida e antes do `return` (no `update`, depois do `if (!film) throw notFound()`).

- [ ] **Step 6: Rodar e ver passar**

Run: `pnpm nx test api` e `pnpm nx lint api`
Expected: PASS.

- [ ] **Step 7: `.env.example` da API** — `REVALIDATE_SECRET=` depois do `ORIGIN_SECRET`, com comentário: segredo do aviso ao site (`POST APP_BASE_URL/api/revalidate`); obrigatório em produção (SSM `/zerocast/api/REVALIDATE_SECRET`); vazio em desenvolvimento desliga o aviso.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/config apps/api/src/films apps/api/.env.example
git commit -m "feat(api): avisa o site para revalidar o catálogo depois de gravar filme"
```

---

### Task 3: Docs — guia da implantação, passo 4.6 e backlog

**Files:**
- Modify: `docs/infra/fase-4.md`
- Modify: `docs/backlog.md`
- Modify: `docs/adr/0020-revalidacao-sob-demanda-do-catalogo.md` (status `aceita` ao fim)

**Interfaces:** nenhuma de código. Usa os nomes das Tasks 1 e 2.

- [ ] **Step 1: Seção nova no fim de `docs/infra/fase-4.md`, "Revalidação sob demanda do catálogo (ADR 0020)"**, com passos do Igor, um comando por bloco, PowerShell 5.1:
  1. Gerar o segredo sem mostrar no chat (gerador criptográfico pela instância, que existe no PowerShell 5.1): `$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $s = -join ($b | ForEach-Object { '{0:x2}' -f $_ })`.
  2. SSM: `aws sso login --profile zerocast` e `aws ssm put-parameter --profile zerocast --region sa-east-1 --name /zerocast/api/REVALIDATE_SECRET --type SecureString --value $s`.
  3. Vercel, projeto `zerocast` → Settings → Environment Variables: `REVALIDATE_SECRET`, só **Production**, valor colado de `$s | Set-Clipboard`; depois limpar a área de transferência (`Set-Clipboard -Value ' '`) e `Remove-Variable s`.
  4. **Só então** o merge (a API não sobe em produção sem o parâmetro). O deploy da API e o da Vercel publicam o resto.
  5. Conferência: `curl.exe -s -o NUL -w "%{http_code}" -X POST https://zerocast.dev/api/revalidate` → `401`; editar um título no admin, recarregar o site uma vez e ver o valor novo; voltar o título. Se não aparecer, o log da Lambda (`aws logs tail`) mostra o `warn` do `SiteRevalidator` com o motivo.
  6. Rotação: repetir 1–3 com valor novo e, depois, um novo deploy da API (a Lambda lê o SSM na partida a frio) e um redeploy do site.

- [ ] **Step 2: Passo 4.6 do mesmo guia** — trocar a frase do atraso (de "~6 a ~11 min" até "na hora.") por: o site mostra o valor novo já na primeira visita depois de salvar (revalidação sob demanda, ADR 0020); se o aviso falhar, vale o ISR (até ~11 min) e o motivo fica no log da API.

- [ ] **Step 3: Backlog** — remover o item "Revalidação sob demanda do catálogo" (e o cabeçalho "Da conferência em produção da 4b (2026-12-30):" se ficar vazio).

- [ ] **Step 4: ADR 0020** — `Status: aceita (2026-12-30)`.

- [ ] **Step 5: Commit**

```bash
git add docs/infra/fase-4.md docs/backlog.md docs/adr/0020-revalidacao-sob-demanda-do-catalogo.md
git commit -m "docs: implantação da revalidação sob demanda e passo 4.6"
```
