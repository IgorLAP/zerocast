# zerocast — Fase 4a: Design System, toasts e backlog do Next — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar a primeira metade da fase 4: Design System compartilhado (classes CSS + Web Components em Lit), toasts de erro no Next, os itens de UI do backlog e os clipes de demonstração de filmes fora do catálogo.

**Architecture:** `packages/design-system` passa a ter `components.css` (primitivos `zc-*`) e Web Components em Lit (`<zc-toaster>`, `<zc-status>`), testados em navegador real (Vitest browser + Playwright). O Next consome os dois; os Web Components são carregados só no cliente. Os clipes ganham contrato próprio (pôster, crédito, licença) e os antigos ficam aposentados mas resolvíveis.

**Tech Stack:** Nx 24, Next 16 / React 19, Lit 3, Vitest 3.2.7 (jsdom no web, browser mode no design-system), NestJS (API), TypeScript 6.

**Spec:** `docs/superpowers/specs/2026-12-29-zerocast-fase-4-design.md` (§2, §3, §4.3, §5.1, §8, §9). A 4b (admin Angular, modo demonstração, cookie, `<zc-confirm>`) terá plano próprio.

## Global Constraints

- Custo zero: nenhuma dependência ou serviço pago; nada novo rodando em servidor.
- Cobertura mínima de 80% (`vitest.shared.ts`) em todo projeto, incluindo o `design-system`.
- Acessibilidade: HTML nativo nos primitivos (`<button>`, `<label>`, `<input>`); nenhum formulário ou rótulo atravessa Shadow DOM; nenhuma regressão de foco ou leitor de tela no Next.
- Prefixo `zc-` em toda classe e todo custom element do Design System.
- Web Components nunca são importados no render do servidor do Next: só via `import()` no cliente.
- Copy em pt-BR com acentuação correta; mensagens de erro da API em `{ code, message }`.
- Erros de validação de formulário continuam inline (`role=alert`); toast só para falha de ação sem campo associado.
- O cadastro continua respondendo igual exista o e-mail ou não.
- Branch `feat/fase-4-ui` (já tem a spec e este plano; vira o PR da 4a); commits só dos arquivos que mudaram; não rodar prettier em Markdown inteiro.
- `.env.example` de cada app igual às variáveis reais ao fim da fase.

## Review Focus

1. **Run antigo com clipe aposentado** (`big-buck-bunny-clip` etc.) no histórico e no raio-x: título e pôster continuam aparecendo; não vira slug cru nem quebra. (Task 1 e Task 3.)
2. **Toast disparado antes de o `<zc-toaster>` estar definido** (primeiro clique logo após a hidratação): o aviso não pode se perder. (Task 6.)
3. **Cronômetro com relógio do navegador adiantado ou atrasado** em relação ao servidor: nunca mostra tempo negativo. (Task 5.)
4. **Aba do `/pipeline` em segundo plano durante a virada do dia UTC:** ao voltar, o status é buscado de novo e o botão "Converter" reflete o servidor. (Task 3.)
5. **Falha do Resend no reenvio da confirmação:** a pessoa vê o aviso, e o link anterior continua valendo (o token antigo não é apagado). (Task 7.)

---

### Task 1: Clipes com contrato próprio e clipes aposentados

**Files:**
- Modify: `packages/contracts/src/pipeline.ts` (interface `DemoClip`)
- Modify: `packages/catalog/src/demo-clips.ts`, `packages/catalog/src/index.ts`
- Test: `packages/catalog/src/demo-clips.spec.ts`
- Modify: `apps/worker/src/source.ts` (usa `findDemoClip`)
- Modify: `tools/media/src/clip.ts` (aceita só clipe ativo)
- Test: `apps/api/src/pipeline/pipeline.e2e.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  // packages/contracts
  export interface DemoClip {
    slug: string;
    title: string;            // ex.: 'Sprite Fright (clipe)'
    durationSeconds: number;
    posterPath: string;       // 'demo/posters/<slug>.jpg' nos novos; o do filme nos aposentados
    credit: { work: string; author: string; url: string };   // atribuição CC BY
    license: { name: string; url: string };                  // ex.: 'CC BY 4.0'
    retired: boolean;
  }
  // packages/catalog
  export const demoClips: readonly DemoClip[];            // só os ativos (retired === false)
  export function getDemoClip(slug: string): DemoClip | undefined;   // só ativo: criar run, media:clip
  export function findDemoClip(slug: string): DemoClip | undefined;  // ativo ou aposentado: exibir, worker
  ```
- Clipes ativos (fontes sugeridas; **o Igor confere as licenças antes do merge** — spec §4.3). Slugs: `sprite-fright-clip` ("Sprite Fright", Blender Studio, 2021), `spring-clip` ("Spring", Blender Studio, 2019), `cosmos-laundromat-clip` ("Cosmos Laundromat", Blender Studio, 2015); licença `CC BY 4.0` (`https://creativecommons.org/licenses/by/4.0/`), `url` = página do filme em `studio.blender.org`, `durationSeconds: CLIP_SECONDS`.
- Aposentados: os três atuais (`big-buck-bunny-clip`, `sintel-clip`, `tears-of-steel-clip`), com o pôster e a licença do filme do catálogo (`getFilm(...)`), `retired: true`.

- [ ] **Step 1: Escrever os testes do catálogo** em `demo-clips.spec.ts`:
  - `demoClips` tem 3 itens, todos `retired: false`, com `credit.url` e `license.url` começando por `https://`, e `posterPath` igual a `demo/posters/${slug}.jpg`.
  - `getDemoClip('sintel-clip')` → `undefined`; `findDemoClip('sintel-clip')` → `{ retired: true, title: 'Sintel (clipe)' }` com o `posterPath` do filme `sintel`.
  - `getDemoClip('spring-clip')` e `findDemoClip('spring-clip')` → o mesmo objeto.
  - Slugs únicos entre ativos e aposentados.
- [ ] **Step 2: Rodar e ver falhar:** `pnpm nx test catalog` → FAIL (`findDemoClip` não existe).
- [ ] **Step 3: Implementar** o contrato e o catálogo. Os aposentados ficam numa lista interna `retiredClips`; `findDemoClip` procura nas duas.
- [ ] **Step 4: Teste na API** (`pipeline.e2e.spec.ts`): `POST /pipeline/runs` com `clipSlug: 'sintel-clip'` → 400 `unknown_clip`. Trocar nos testes existentes as constantes `CLIP`, `OTHER_CLIP`, `THIRD_CLIP` para os slugs ativos.
- [ ] **Step 5: Worker e CLI:** `source.ts` passa a usar `findDemoClip` (um run aceito antes do deploy continua convertendo); `clip.ts` continua com `getDemoClip`. Atualizar os testes do worker que usam os slugs antigos.
- [ ] **Step 6: Rodar:** `pnpm nx run-many -t test typecheck -p contracts catalog api worker` → PASS.
- [ ] **Step 7: Commit** `feat(catalog): clipes com crédito e licença próprios; antigos aposentados`.

### Task 2: `media:clip` gera e envia o pôster; guia dos clipes

**Files:**
- Modify: `tools/media/src/clip-args.ts`, `tools/media/src/clip.ts`
- Test: `tools/media/src/clip-args.spec.ts`
- Create: `docs/infra/fase-4.md` (seção "4a: clipes novos")

**Interfaces:**
- Produces: `buildPosterArgs(source: string, startSeconds: number, durationSeconds: number, output: string): string[]` — um quadro do meio do trecho (`-ss start + duração/2`, `-frames:v 1`, `-q:v 3`, escala para 1280 de largura).
- O `clip.ts` envia o pôster para `demo/posters/<clipSlug>.jpg` (fora das regras de expiração do R2: `demo/runs/` e `m/demo-`).

- [ ] **Step 1: Teste** `buildPosterArgs('in.mp4', 30, 20, 'out.jpg')` contém `['-ss', '40']`, `['-frames:v', '1']` e termina em `'out.jpg'`.
- [ ] **Step 2: Rodar e ver falhar:** `pnpm nx test media` → FAIL.
- [ ] **Step 3: Implementar** `buildPosterArgs` e o envio no `clip.ts`, depois do upload do clipe.
- [ ] **Step 4: Rodar** → PASS.
- [ ] **Step 5: Guia** em `docs/infra/fase-4.md`, no padrão dos guias anteriores (um comando por vez, PowerShell): baixar cada filme da página oficial, conferir a licença na página (passo do Igor, antes do merge), escolher o início do trecho e rodar `pnpm media:clip <arquivo> <clipSlug> <início-s>`; conferir em `https://media.zerocast.dev/demo/posters/<slug>.jpg`. Os clipes antigos continuam no R2 (não apagar: o histórico usa os pôsteres dos filmes, e um run em andamento pode precisar da fonte).
- [ ] **Step 6: Commit** `feat(media): media:clip gera o pôster do clipe; guia da fase 4`.

### Task 3: `/pipeline`: atribuição, texto da demonstração e virada do dia

**Files:**
- Modify: `apps/web/src/app/pipeline/pipeline-demo.tsx`, `run-xray.tsx`, `run-history.tsx`
- Create: `apps/web/src/components/clip-credit.tsx`
- Test: `apps/web/src/app/pipeline/pipeline-demo.spec.tsx`, `run-xray.spec.tsx`, `run-history.spec.tsx`

**Interfaces:**
- Consumes: `demoClips`, `findDemoClip` (Task 1).
- Produces: `ClipCredit({ clip }: { clip: DemoClip })` — `<p className="muted">` (a Task 4 migra para `zc-muted`) com "{credit.work}, de {credit.author} — licença <a href={license.url}>{license.name}</a>" e link para `credit.url`.

- [ ] **Step 1: Testes:**
  - Cada clipe da lista mostra o crédito com link para a licença (`getByRole('link', { name: 'CC BY 4.0' })`).
  - O raio-x de um run mostra o crédito do clipe; um run com `clipSlug: 'sintel-clip'` mostra o título "Sintel (clipe)" no raio-x e no histórico (não o slug).
  - A introdução contém exatamente: "Esta página é uma demonstração do funcionamento interno do zerocast: a fila, a conversão das 4 qualidades em paralelo e a montagem do master HLS. Os clipes são trechos curtos de filmes abertos, de propósito: assim a conversão é segura e cabe nas cotas gratuitas."
  - Com a página carregada, disparar `visibilitychange` com `document.visibilityState = 'visible'` chama `fetchPipelineStatus` de novo e atualiza `convertedToday`; com `'hidden'`, não chama.
- [ ] **Step 2: Rodar e ver falhar:** `pnpm nx test web` → FAIL.
- [ ] **Step 3: Implementar:** `ClipCredit`; raio-x e histórico com `findDemoClip`; texto novo na introdução (manter a frase atual sobre as 4 qualidades se não repetir a nova); listener de `visibilitychange` no `PipelineDemo`, removido no cleanup, ativo só para membro logado.
- [ ] **Step 4: Rodar** `pnpm nx test web` → PASS.
- [ ] **Step 5: Commit** `feat(web): crédito dos clipes, texto da demonstração e status ao voltar para a aba`.

### Task 4: Design System — primitivos em CSS e migração do Next

**Files:**
- Create: `packages/design-system/src/components.css`
- Modify: `packages/design-system/package.json` (export `./components.css`)
- Modify: `apps/web/src/app/layout.tsx` (importa `components.css` depois de `tokens.css`), `apps/web/src/app/globals.css`, e todos os componentes do Next que usam as classes migradas
- Test: `apps/web/src/app/layout.spec.tsx` (mock do novo CSS, como o de `tokens.css`)

**Interfaces:**
- Produces (classes, com as mesmas regras visuais de hoje em `globals.css`):

| Hoje no Next | Design System |
|---|---|
| `button` (elemento) | `.zc-button` |
| `button.danger` | `.zc-button.zc-button--secondary` |
| `.link-button` | `.zc-link-button` |
| `.form` | `.zc-form` |
| `.field`, `.field-check`, `.field input` | `.zc-field`, `.zc-field--check`, `.zc-field input` |
| `.actions` | `.zc-actions` |
| `.form-error` | `.zc-form-error` |
| `.notice` | `.zc-notice` |
| `.muted` | `.zc-muted` |
| `.narrow` | `.zc-narrow` |
| `.xray table` (+ `caption`, `th`, `td`) | `.zc-table` |

- O `body`, `a`, `main` e as classes específicas de página (`site-header`, `film-grid`, `clip-list`, `xray`, `run-history`, `account-*`, `player`, `prose`) continuam em `globals.css`. Seletores de página que estilizam `button` (ex.: `.run-history button`) passam a mirar `.zc-button` dentro do contexto.

- [ ] **Step 1: Criar `components.css`** com as regras movidas e trocadas para os nomes da tabela; remover do `globals.css` as regras movidas.
- [ ] **Step 2: Trocar os `className`** em todos os componentes do Next (`grep -rn "className=" apps/web/src`), e adicionar `className="zc-button"` (ou `zc-link-button`) a cada `<button>`.
- [ ] **Step 3: Verificar que nada ficou para trás:** `grep -rnE "\"(form|field|field-check|actions|form-error|notice|muted|narrow|link-button|danger)\"|className=\"[^\"]*\b(form-error|muted|notice)\b" apps/web/src` → nenhuma ocorrência fora de `zc-*`; e todo `<button` em `apps/web/src` tem `zc-button` ou `zc-link-button`.
- [ ] **Step 4: Rodar:** `pnpm nx run-many -t lint typecheck test build -p web` → PASS (os testes usam papéis, não classes).
- [ ] **Step 5: Conferência visual:** `pnpm nx dev web` e abrir `/`, `/entrar`, `/conta`, `/pipeline`: mesma aparência de antes (tirar print antes de começar a task para comparar).
- [ ] **Step 6: Commit** `feat(design-system): primitivos zc-* em CSS; Next migrado`.

### Task 5: Design System — base de Web Components e `<zc-status>`

**Files:**
- Create: `packages/design-system/{tsconfig.json,tsconfig.lib.json,tsconfig.spec.json,eslint.config.mjs,vitest.config.ts}` (no padrão de `packages/catalog`)
- Create: `packages/design-system/src/status.ts`, `src/elapsed.ts`, `src/index.ts`
- Test: `packages/design-system/src/status.spec.ts`, `src/elapsed.spec.ts`
- Modify: `packages/design-system/package.json` (deps `lit`; devDeps `@vitest/browser@3.2.7`, `playwright`; export `./elements` → `src/index.ts`)
- Modify: `.github/workflows/ci.yml` (instala o Chromium do Playwright antes do `nx affected`)
- Create: `docs/adr/0017-design-system-hibrido.md` (spec §8: classes CSS para primitivos, Web Components em Lit para componentes com comportamento; trade-offs da tabela do §5.1)

**Interfaces:**
- Produces:
  ```ts
  // src/elapsed.ts (função pura, testada em node ou browser)
  export function formatElapsed(fromIso: string, toMs: number): string; // '12,3 s'; nunca negativo (clamp em 0); '1 min 05 s' a partir de 60 s
  // src/status.ts
  // <zc-status status="queued|processing|done|failed|ready" label="Convertendo" started-at="ISO" finished-at="ISO">
  //   Mostra o rótulo e, com started-at, o tempo decorrido: corre a cada 100 ms enquanto não houver
  //   finished-at; com finished-at, fixo em finished-at − started-at. Light DOM. O tempo que corre fica
  //   em <span aria-hidden="true">; o rótulo é o texto acessível (o anúncio do estado é da região viva da página).
  export class ZcStatus extends LitElement {}
  // src/index.ts: registra os elementos (customElements.define se ainda não definido) e reexporta.
  ```
- Lit sem decorators (`static properties`), para não mexer no `tsconfig.base.json`.

- [ ] **Step 1: Configurar o projeto** (tsconfigs, eslint, `vitest.config.ts` com `test.browser = { enabled: true, provider: 'playwright', headless: true, instances: [{ browser: 'chromium' }] }`, coverage com `coverageThresholds`). Instalar: `pnpm add -F @zerocast/design-system lit` e `pnpm add -D -F @zerocast/design-system @vitest/browser@3.2.7 playwright`; `pnpm exec playwright install chromium`.
- [ ] **Step 2: Testes de `formatElapsed`:** `('2026-12-29T12:00:00Z', Date.parse('2026-12-29T12:00:12.34Z'))` → `'12,3 s'`; `toMs` antes de `from` → `'0,0 s'`; 65 s → `'1 min 05 s'`.
- [ ] **Step 3: Testes de `<zc-status>`** (com `vi.useFakeTimers()`): sem `started-at` mostra só o rótulo; com `started-at` e sem `finished-at`, avançar 1 s muda o tempo mostrado; com `finished-at`, avançar o relógio não muda nada; trocar `finished-at` para vazio volta a correr; ao ser removido do DOM, o intervalo é limpo (`vi.getTimerCount() === 0`).
- [ ] **Step 4: Rodar e ver falhar:** `pnpm nx test design-system` → FAIL.
- [ ] **Step 5: Implementar** `formatElapsed` e `ZcStatus` (intervalo criado em `connectedCallback`/`updated` só quando corre; limpo em `disconnectedCallback`).
- [ ] **Step 6: Rodar** `pnpm nx run-many -t lint typecheck test -p design-system` → PASS com cobertura ≥ 80%.
- [ ] **Step 7: CI:** passo `pnpm --filter @zerocast/design-system exec playwright install --with-deps chromium` antes do `nx affected`; ADR 0017.
- [ ] **Step 8: Commit** `feat(design-system): Web Components em Lit e <zc-status> com cronômetro`.

### Task 6: `<zc-toaster>` e toasts no Next

**Files:**
- Create: `packages/design-system/src/toaster.ts`; Test: `src/toaster.spec.ts`
- Modify: `packages/design-system/src/index.ts`
- Create: `apps/web/src/components/design-system-elements.tsx` (client component que faz `import('@zerocast/design-system/elements')` no `useEffect`)
- Create: `apps/web/src/types/custom-elements.d.ts` (tipos JSX de `zc-toaster` e `zc-status`)
- Create: `apps/web/src/lib/toast.ts`; Test: `apps/web/src/lib/toast.spec.ts`
- Modify: `apps/web/src/app/layout.tsx` (`<zc-toaster>` e `<DesignSystemElements />` no `body`)
- Modify: `apps/web/src/app/pipeline/run-xray.tsx` (usa `<zc-status>` por qualidade e no tempo total enquanto ativo)
- Modify: `pipeline-demo.tsx`, `conta/account-page.tsx`, `components/watchlist-button.tsx` (falhas de ação viram toast)
- Test: os specs desses componentes

**Interfaces:**
- Produces:
  ```ts
  // <zc-toaster>: região aria-live="polite" (role="status"); erros com aria-live="assertive" (role="alert").
  // Método: show(message: string, options?: { tone?: 'error' | 'info'; durationMs?: number }): void
  //   padrão tone 'error', durationMs 6000; cada toast tem botão "Fechar" (zc-link-button); no máximo 3 visíveis (o mais antigo sai).
  export class ZcToaster extends LitElement { show(message: string, options?: ToastOptions): void }
  // apps/web/src/lib/toast.ts
  export function showToast(message: string, options?: ToastOptions): void;
  //   Se <zc-toaster> ainda não estiver definido, enfileira e entrega em customElements.whenDefined('zc-toaster').
  export function toastError(error: unknown): void; // showToast(errorMessage(error), { tone: 'error' })
  ```
- Viram toast (e saem do inline): erro do reenvio de confirmação (pipeline e conta), erro do "Converter" (`convertError`), falha do botão "Minha lista". Continuam inline: erros de formulário, erro de carregamento da página, falha do run no raio-x, `tracked.error`.

- [ ] **Step 1: Testes do `<zc-toaster>`** (browser): `show('x')` cria um item com o texto dentro de `role="alert"`; `tone: 'info'` vai para `role="status"`; some após `durationMs` (fake timers); "Fechar" remove; o 4º `show` remove o 1º.
- [ ] **Step 2: Testes de `toast.ts`** (jsdom, com um custom element falso registrado no teste): `showToast` antes do `define` entrega depois do `define`, na ordem; `toastError(new ApiClientError(502, 'internal', 'm'))` mostra `'m'`.
- [ ] **Step 3: Testes dos componentes** (mock de `../../lib/toast`): falha no reenvio chama `toastError` e não renderiza `role="alert"` inline; idem para "Converter" e "Minha lista". Raio-x: uma qualidade `processing` com `startedAt` renderiza `zc-status` com `started-at` igual e sem `finished-at`.
- [ ] **Step 4: Rodar e ver falhar:** `pnpm nx run-many -t test -p design-system web` → FAIL.
- [ ] **Step 5: Implementar** toaster, `toast.ts`, loader, tipos JSX, layout e as trocas nos componentes. No raio-x, a coluna "Conversão" usa `<zc-status>` (rótulo vazio, só o tempo) quando houver `startedAt`; o "Tempo total" aparece com `<zc-status started-at={createdAt} finished-at={readyAt}>` também enquanto o run está ativo.
- [ ] **Step 6: Rodar** `pnpm nx run-many -t lint typecheck test build -p design-system web` → PASS.
- [ ] **Step 7: Conferir no navegador** (`pnpm nx dev web` com a API local): forçar erro no "Minha lista" (API parada) → toast aparece e é lido; cronômetro corre no raio-x durante uma conversão.
- [ ] **Step 8: Commit** `feat(web): toasts de erro com <zc-toaster> e cronômetro no raio-x`.

### Task 7: Reenvio da confirmação responde erro quando o e-mail falha

**Files:**
- Modify: `packages/contracts/src/api-error.ts` (novo código `email_send_failed`)
- Modify: `apps/api/src/auth/auth.service.ts` (`resendConfirmation`)
- Test: `apps/api/src/auth/auth.e2e.spec.ts`

**Interfaces:**
- Produces: `POST /auth/resend-confirmation` com falha no envio → `502 { code: 'email_send_failed', message: 'Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.' }`. O token novo é apagado e os anteriores continuam valendo (comportamento atual de "só depois do envio os links anteriores deixam de valer"). O `POST /auth/register` não muda.

- [ ] **Step 1: Teste e2e:** com o mailer falso configurado para falhar, `POST /auth/resend-confirmation` → 502 com o código e a mensagem acima; o token de confirmação anterior continua confirmando a conta; `POST /auth/register` com o mailer falhando continua 202 com a mesma resposta de sempre.
- [ ] **Step 2: Rodar e ver falhar:** `pnpm nx test api -- src/auth` → FAIL (hoje responde 202).
- [ ] **Step 3: Implementar:** quando `trySendConfirmation` devolve `false`, apagar o token recém-criado e lançar `BadGatewayException` com o corpo acima.
- [ ] **Step 4: Rodar** `pnpm nx test api` → PASS; `pnpm nx test web` (o Next já trata via `toastError` da Task 6).
- [ ] **Step 5: Commit** `fix(api): reenvio da confirmação avisa quando o e-mail não sai`.

### Task 8: Fechamento da 4a

**Files:**
- Modify: `docs/backlog.md` (remove os itens entregues: cronômetro, clipes fora do catálogo, texto da página, virada do dia UTC, toasts)
- Modify: `README.md` (seção do Design System: "tokens e primitivos em CSS, Web Components em Lit, consumidos por React e, na 4b, Angular")
- Modify: `apps/web-e2e/src/e2e/pipeline.cy.ts` (slugs e títulos dos clipes novos)

- [ ] **Step 1: E2E:** `pnpm nx e2e web-e2e` (Postgres local) → PASS com os clipes novos.
- [ ] **Step 2: Verificação completa:** `pnpm nx run-many -t lint typecheck test build` → PASS.
- [ ] **Step 3: Docs** (backlog e README).
- [ ] **Step 4: Commit** `docs: fecha a fase 4a`.
