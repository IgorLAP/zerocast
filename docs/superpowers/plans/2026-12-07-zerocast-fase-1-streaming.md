# zerocast — Fase 1 (Streaming) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Catálogo público com os três filmes da Blender servidos em HLS adaptativo a partir do Cloudflare R2 com cache, player acessível com legendas e troca de qualidade, app Next publicado.

**Architecture:** Monorepo Nx. Um app Next.js (`apps/web`) com catálogo estático (dados num pacote compartilhado, já que a API só chega na fase 2). Uma ferramenta de linha de comando (`tools/media`) converte os filmes localmente com FFmpeg para HLS fMP4 em 4 qualidades e envia ao R2 com cabeçalhos de cache distintos para manifestos (curto) e segmentos (imutável). O player usa hls.js com fallback para HLS nativo (Safari/iOS).

**Tech Stack:** Nx, pnpm, TypeScript (strict), Next.js (App Router, versão padrão do plugin `@nx/next`), React, hls.js, Vitest + Testing Library, Cypress + cypress-axe, FFmpeg/ffprobe, `@aws-sdk/client-s3` (API S3 do R2), GitHub Actions, Vercel Hobby, Cloudflare (DNS, R2, cache).

**Spec:** `docs/superpowers/specs/2026-12-07-zerocast-design.md` (§3.2, §3.3, §4.3 "Reprodução", §4.3.1, §5, §6, §7 fase 1)

## Global Constraints

- **Custo:** nenhum serviço pode gerar cobrança de uso; só cotas gratuitas permanentes. Única exceção: registro anual do domínio (spec §5.1).
- **R2 free tier:** 10 GB-mês, 1 M operações classe A, 10 M classe B por mês. Os três filmes devem caber em ≤ 4 GB (estimativa pelo ladder: ~2,9 GB).
- **GitHub:** repositório `https://github.com/IgorLAP/zerocast` (público, remoto `origin`). Push na `main` ao fim de cada task **depois** da revisão aprovada. Antes de cada push, conferir que nenhum `.env` (exceto `.env.example`) ou segredo está rastreado (`git ls-files | grep -E '(^|/)\.env' | grep -v '\.env\.example$'` → vazio).
- **Segredos** (tokens R2, Vercel) só em `.env.local` / variáveis do provedor; `.env*` no `.gitignore` (exceto `.env.example`).
- **Cobertura de testes ≥ 80%** (lines, branches, functions, statements) em todo projeto com testes unitários; o CI falha abaixo disso.
- **TypeScript strict** em todos os projetos.
- **Node 24 LTS**, **pnpm**; versões exatas fixadas no `package.json` no momento do scaffold.
- **Textos de interface em português (pt-BR).** Nomes de código em inglês.
- **Layout de chaves no R2:** manifesto master em prefixo próprio `m/<slug>/master.m3u8`; o resto em `catalog/<slug>/<rendition>/index.m3u8`, `catalog/<slug>/<rendition>/init.mp4`, `catalog/<slug>/<rendition>/seg_00001.m4s`, `catalog/<slug>/subs/<lang>.vtt`, `catalog/<slug>/poster.jpg`. O master referencia as qualidades por caminho relativo `../../catalog/<slug>/<rendition>/index.m3u8`. Prefixo `users/` **reservado** para uploads da fase 3 (não usar agora).
- **Por que o master fica em `m/`:** rotas de Worker do Cloudflare só aceitam curinga no fim do caminho, não por extensão. Com o master num prefixo próprio, a trava nível 2 (spec §5.3) poderá rodar um Worker **só** em `media.<domínio>/m/*` — uma requisição por sessão de reprodução —, sem tocar nos segmentos nem gastar a cota de Workers.
- **Manifestos e segmentos com regras de cache distinguíveis** (spec §5.3): manifestos `max-age=60`; segmentos e `init.mp4` `max-age=31536000, immutable`.
- **CORS da mídia:** `Access-Control-Allow-Origin: *` (o catálogo é público; sem credenciais). Origem específica não funciona com o cache do Cloudflare no plano Free, que não varia por `Origin`. O acesso a vídeos privados (fase 3) será controlado por token/URL assinada, não por CORS.
- **Shell:** o ambiente de desenvolvimento é Windows; comandos de terminal deste plano assumem **Git Bash**. Arquivos temporários vão em `tools/media/out/tmp/` (ignorado pelo git), nunca em `/tmp`.
- **ADRs:** decisões arquiteturais desta fase registradas em `docs/adr/` (formato curto: contexto, decisão, consequências), spec §6.
- **Subdomínios de um nível só** (`media.<domínio>`), spec §4.3.1.
- **Atribuição Creative Commons** visível na página de cada filme.

## Review Focus

1. **Falha de rede ou 404 no manifesto/segmento** → o player mostra mensagem de erro em pt-BR, nunca um spinner infinito. (teste na Task 6 + E2E na Task 7)
2. **Navegador sem MSE (iOS Safari)** → usa HLS nativo do `<video>` em vez de hls.js. (Task 6)
3. **Rede lenta / tela pequena** → hls.js não baixa qualidade acima do tamanho do player nem bufferiza além de 30 s (sem overload de dados). (Task 6, teste da config)
4. **Slug inexistente** em `/filmes/<slug>` → página 404 em pt-BR, não erro 500. (Task 5 + E2E)
5. **Arquivo de legenda ausente ou com erro** → o vídeo continua tocando; só a legenda falha. (Task 6)

---

## Estrutura de arquivos

```
zerocast/
├── apps/
│   ├── web/                          # Next.js
│   │   ├── src/app/layout.tsx         # layout raiz, importa tokens
│   │   ├── src/app/page.tsx           # catálogo
│   │   ├── src/app/filmes/[slug]/page.tsx
│   │   ├── src/app/not-found.tsx
│   │   ├── src/lib/media-url.ts
│   │   └── src/components/
│   │       ├── film-card.tsx
│   │       ├── film-attribution.tsx
│   │       └── player/
│   │           ├── video-player.tsx
│   │           ├── use-hls.ts
│   │           ├── hls-config.ts
│   │           └── quality-select.tsx
│   └── web-e2e/                      # Cypress
│       ├── src/e2e/*.cy.ts
│       └── fixtures/media/catalog/big-buck-bunny/...   # stream HLS minúsculo de teste
├── packages/
│   ├── contracts/src/film.ts          # tipos Film, SubtitleTrack
│   ├── catalog/src/catalog.ts         # dados dos 3 filmes + listFilms/getFilm
│   └── design-system/src/tokens.css   # CSS custom properties (claro/escuro)
├── tools/media/src/
│   ├── probe.ts        ladder.ts      ffmpeg-args.ts
│   ├── master-playlist.ts             srt-to-vtt.ts
│   ├── object-headers.ts              encode.ts (CLI)   upload.ts (CLI)
├── docs/infra/fase-1.md               # passos manuais de Cloudflare/R2/Vercel
├── docs/adr/000N-*.md                 # decisões arquiteturais da fase
├── .github/workflows/ci.yml
└── README.md
```

---

### Task 1: Workspace Nx, ferramentas e CI

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `nx.json`, `tsconfig.base.json`, `.gitignore`, `.prettierrc`, `eslint.config.mjs`, `vitest.workspace.ts`, `.nvmrc`, `.env.example`, `.github/workflows/ci.yml`, `README.md`
- Preserve: `docs/` e `.git/` já existentes

**Interfaces:**
- Produces: workspace onde `pnpm nx run-many -t lint typecheck test` roda; preset de cobertura compartilhado `coverageThresholds = { lines: 80, branches: 80, functions: 80, statements: 80 }` exportado de `vitest.shared.ts` na raiz, que todo `vitest.config.ts` de projeto importa.

- [ ] **Step 1:** Gerar o workspace Nx (preset TS com workspaces pnpm, sem Nx Cloud) num diretório temporário irmão e mover o conteúdo para `zerocast/` sem sobrescrever `docs/` nem `.git/`. Fixar Node 24 em `.nvmrc` e `engines`.
- [ ] **Step 2:** Configurar TypeScript strict, ESLint, Prettier, `.gitignore` (incluindo `.env*` com exceção `!.env.example`, `dist`, `coverage`, `.nx`, `tools/media/out`), e `vitest.shared.ts` com os thresholds acima.
- [ ] **Step 3:** Criar `.github/workflows/ci.yml`: em `pull_request` e `push` na `main`, `actions/checkout` com `fetch-depth: 0`, `nrwl/nx-set-shas` para definir base/head, Node 24 + pnpm com cache, `pnpm install --frozen-lockfile`, `pnpm nx affected -t lint typecheck test build`. Job de E2E é adicionado na Task 7. Verificar localmente com `pnpm nx run-many -t lint typecheck test build` e, após o push, conferir que o workflow passou (`gh run list --limit 1`). Badge de status do CI no README.
- [ ] **Step 4:** README inicial: frase de pitch da spec, link para a spec, como rodar (`pnpm install`, `pnpm nx dev web`).
- [ ] **Step 5:** Verificar: `pnpm nx run-many -t lint typecheck` → sem erros.
- [ ] **Step 6:** Commit `chore: workspace Nx com pnpm, TS strict, lint e CI`.

---

### Task 2: Contratos e catálogo

**Files:**
- Create: `packages/contracts/src/film.ts`, `packages/contracts/src/index.ts`
- Create: `packages/catalog/src/catalog.ts`, `packages/catalog/src/index.ts`, `packages/catalog/src/catalog.spec.ts`

**Interfaces:**
- Produces (`@zerocast/contracts`):
  ```ts
  export interface SubtitleTrack { lang: string; label: string; path: string; default?: boolean }
  export interface FilmLicense { name: string; url: string; credit: string }
  export interface Film {
    slug: string; title: string; synopsis: string; year: number; durationSeconds: number;
    posterPath: string; masterPath: string; subtitles: SubtitleTrack[]; license: FilmLicense;
  }
  ```
  Caminhos (`posterPath`, `masterPath`, `path`) são **relativos** à URL base de mídia (ex.: `m/sintel/master.m3u8`).
- Produces (`@zerocast/catalog`): `listFilms(): Film[]` (ordem: Big Buck Bunny, Sintel, Tears of Steel) e `getFilm(slug: string): Film | undefined`.

Dados iniciais (duração é corrigida na Task 8 com o valor do ffprobe):

| slug | title | year | durationSeconds | licença / crédito |
|---|---|---|---|---|
| `big-buck-bunny` | Big Buck Bunny | 2008 | 596 | CC BY 3.0 · "(c) copyright 2008, Blender Foundation / www.bigbuckbunny.org" |
| `sintel` | Sintel | 2010 | 888 | CC BY 3.0 · "(c) copyright Blender Foundation / www.sintel.org" |
| `tears-of-steel` | Tears of Steel | 2012 | 734 | CC BY 3.0 · "(CC) Blender Foundation / mango.blender.org" |

URL da licença: `https://creativecommons.org/licenses/by/3.0/`. Sinopses: 1–2 frases em pt-BR, escritas por quem implementar. Legendas: `big-buck-bunny` nenhuma (sem diálogo); `sintel` e `tears-of-steel` com `en` ("English") e `pt` ("Português", `default: true`) **se** houver legenda oficial em português nos sites da Blender; senão só `en` com `default: true`.

- [ ] **Step 1: Testes que falham** em `catalog.spec.ts`:
  - `listFilms()` retorna 3 filmes com slugs `['big-buck-bunny','sintel','tears-of-steel']` nessa ordem;
  - slugs únicos; todo `masterPath === \`m/${slug}/master.m3u8\`` e `posterPath === \`catalog/${slug}/poster.jpg\``;
  - todo `path` de legenda casa `/^catalog\/[a-z-]+\/subs\/[a-z-]+\.vtt$/` e no máximo uma legenda por filme tem `default: true`;
  - `getFilm('sintel')?.title === 'Sintel'`; `getFilm('nao-existe') === undefined`.
- [ ] **Step 2:** `pnpm nx test catalog` → FAIL.
- [ ] **Step 3:** Implementar tipos e dados.
- [ ] **Step 4:** `pnpm nx test catalog` → PASS, cobertura ≥ 80%.
- [ ] **Step 5:** Commit `feat(catalog): contratos Film e catálogo dos filmes Blender`.

---

### Task 3: Ferramenta de mídia — conversão para HLS

**Files:**
- Create: `tools/media/src/probe.ts`, `ladder.ts`, `ffmpeg-args.ts`, `master-playlist.ts`, `srt-to-vtt.ts`, `encode.ts` + `*.spec.ts` correspondentes
- Modify: `package.json` raiz (script `media:encode`)

**Interfaces:**
- Produces:
  ```ts
  // probe.ts
  export interface SourceInfo { width: number; height: number; fps: number; durationSeconds: number }
  export function parseFfprobe(json: unknown): SourceInfo
  export async function probe(inputPath: string): Promise<SourceInfo>   // roda ffprobe -print_format json -show_streams -show_format
  // ladder.ts
  export interface Rendition { name: '1080p'|'720p'|'480p'|'360p'; width: number;
    videoKbps: number; maxrateKbps: number; bufsizeKbps: number; profile: 'high'|'main'; level: '4.0'|'3.1'; codecs: string }
  export const LADDER: readonly Rendition[]
  export const AUDIO_KBPS = 128
  export function selectLadder(sourceWidth: number): Rendition[]
  export function outputHeight(r: Rendition, source: { width: number; height: number }): number  // mantém o aspecto, arredonda para par
  // ffmpeg-args.ts
  export function buildRenditionArgs(input: string, outDir: string, r: Rendition, fps: number): string[]
  export function buildPosterArgs(input: string, outFile: string, atSeconds: number): string[]
  // master-playlist.ts
  export function buildMasterPlaylist(slug: string, renditions: Rendition[], source: { width: number; height: number }): string
  // srt-to-vtt.ts
  export function srtToVtt(srt: string): string
  ```
- CLI: `pnpm media:encode --input <arquivo> --slug <slug> [--subs <lang>=<arquivo.srt|.vtt> ...]` → escreve em `tools/media/out/` seguindo o layout de chaves das Global Constraints (`m/<slug>/master.m3u8` + `catalog/<slug>/...`).

Valores fixos do ladder. A qualidade é escolhida **pela largura**, porque Sintel (1920x818) e Tears of Steel (1920x800) são widescreen; a altura sai do aspecto original, **sem tarja preta (pad)**.

| name | largura | videoKbps | maxrateKbps | bufsizeKbps | profile/level | codecs |
|---|---|---|---|---|---|---|
| 1080p | 1920 | 5000 | 5350 | 7500 | high / 4.0 | `avc1.640028,mp4a.40.2` |
| 720p | 1280 | 2800 | 2996 | 4200 | high / 4.0 | `avc1.640028,mp4a.40.2` |
| 480p | 854 | 1400 | 1498 | 2100 | main / 3.1 | `avc1.4d401f,mp4a.40.2` |
| 360p | 640 | 800 | 856 | 1200 | main / 3.1 | `avc1.4d401f,mp4a.40.2` |

Parâmetros de `buildRenditionArgs` (por qualidade, uma execução de ffmpeg cada): `libx264`, `-profile:v`/`-level` da tabela, `-b:v`/`-maxrate`/`-bufsize`, escala `scale=W:-2` (largura da tabela, altura proporcional e par), GOP fixo de 2 s (`-g`/`-keyint_min` = `Math.round(fps*2)`, `-sc_threshold 0`), áudio `aac` `128k` 48 kHz estéreo, `-f hls -hls_time 6 -hls_playlist_type vod -hls_segment_type fmp4 -hls_flags independent_segments -hls_fmp4_init_filename init.mp4 -hls_segment_filename <outDir>/<name>/seg_%05d.m4s <outDir>/<name>/index.m3u8`. Pôster: frame em `atSeconds = durationSeconds * 0.1`, largura 1280, JPEG.

- [ ] **Step 1: Testes que falham:**
  - `parseFfprobe(fixture)` de um JSON de ffprobe real (salvar em `tools/media/src/__fixtures__/ffprobe-1080p.json`, fps vindo de `r_frame_rate` "24/1") → `{ width:1920, height:1080, fps:24, durationSeconds: <valor do fixture> }`; JSON sem stream de vídeo → lança `Error('Nenhum stream de vídeo encontrado')`.
  - `selectLadder(1920)` → 4 qualidades; `selectLadder(1280)` → `['720p','480p','360p']`; `selectLadder(426)` → `['360p']` (nunca vazio; menor qualidade sempre presente).
  - `outputHeight(LADDER[0], {width:1920,height:818})` → `818`; `outputHeight(LADDER[1], {width:1920,height:818})` → `546`; `outputHeight(LADDER[1], {width:1920,height:1080})` → `720`.
  - `buildRenditionArgs('in.mp4','out',LADDER[1],24)` contém `'-g','48'`, `'-b:v','2800k'`, `'-maxrate','2996k'`, `'-vf','scale=1280:-2'`, `'-hls_time','6'`, `'-hls_segment_type','fmp4'` e termina em `'out/catalog/<slug>/720p/index.m3u8'` (o slug vem do caminho `outDir` passado pelo CLI; no teste use `outDir='out/catalog/x'` e espere `'out/catalog/x/720p/index.m3u8'`).
  - `buildMasterPlaylist('sintel', selectLadder(1280), {width:1920,height:818})` começa com `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS`, tem a linha `#EXT-X-STREAM-INF:BANDWIDTH=3124000,AVERAGE-BANDWIDTH=2928000,RESOLUTION=1280x546,CODECS="avc1.640028,mp4a.40.2"` seguida de `../../catalog/sintel/720p/index.m3u8`, e lista do maior para o menor. (BANDWIDTH = (maxrate+128)·1000; AVERAGE = (video+128)·1000.)
  - `srtToVtt` converte `1\n00:00:01,000 --> 00:00:02,500\nOlá\n` em `WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nOlá\n`; aceita CRLF e remove BOM.
- [ ] **Step 2:** `pnpm nx test media` → FAIL.
- [ ] **Step 3:** Implementar os módulos puros e o CLI `encode.ts` (orquestra: probe → selectLadder → ffmpeg por qualidade → master → pôster → legendas convertidas para `.vtt`). Falha com mensagem clara se `ffmpeg`/`ffprobe` não estiverem no PATH.
- [ ] **Step 4:** `pnpm nx test media` → PASS, cobertura ≥ 80% (o CLI `encode.ts` pode ficar fora da cobertura via `coverage.exclude`).
- [ ] **Step 5:** Smoke test manual (Git Bash): gerar um vídeo de teste `ffmpeg -f lavfi -i testsrc2=size=854x480:rate=24 -f lavfi -i sine -t 8 -shortest tools/media/out/tmp/t.mp4`, rodar `pnpm media:encode --input tools/media/out/tmp/t.mp4 --slug teste` e abrir `tools/media/out/m/teste/master.m3u8` no `ffplay` (vem junto com o FFmpeg) → toca, e as qualidades 480p e 360p existem.
- [ ] **Step 6:** Commit `feat(media): conversão HLS fMP4 multi-qualidade com FFmpeg`.

---

### Task 4: Ferramenta de mídia — envio ao R2

**Files:**
- Create: `tools/media/src/object-headers.ts`, `tools/media/src/upload.ts`, `tools/media/src/object-headers.spec.ts`, `tools/media/src/collect-files.spec.ts`
- Modify: `.env.example` (variáveis abaixo), `package.json` raiz (script `media:upload`)

**Interfaces:**
- Produces:
  ```ts
  export interface ObjectHeaders { contentType: string; cacheControl: string }
  export function headersFor(key: string): ObjectHeaders          // lança para extensão desconhecida
  export function collectFiles(rootDir: string): Promise<{ key: string; filePath: string }[]>  // key relativa a rootDir, sempre com '/'
  ```
- CLI: `pnpm media:upload --slug <slug> [--dry-run]` envia `tools/media/out/m/<slug>/**` e `tools/media/out/catalog/<slug>/**` ao bucket, com as mesmas chaves (o master por último, para nunca existir um master apontando para qualidades ainda não enviadas). Variáveis: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (endpoint `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`, região `auto`).

Tabela de `headersFor`:

| sufixo | contentType | cacheControl |
|---|---|---|
| `.m3u8` | `application/vnd.apple.mpegurl` | `public, max-age=60` |
| `.m4s` | `video/iso.segment` | `public, max-age=31536000, immutable` |
| `init.mp4` | `video/mp4` | `public, max-age=31536000, immutable` |
| `.vtt` | `text/vtt; charset=utf-8` | `public, max-age=86400` |
| `.jpg` | `image/jpeg` | `public, max-age=86400` |

- [ ] **Step 1: Testes que falham:** um caso por linha da tabela; `headersFor('a/b.exe')` lança `Error('Tipo de arquivo não suportado: a/b.exe')`; `collectFiles` sobre um diretório temporário com `master.m3u8` e `720p/seg_00001.m4s` retorna as chaves `['720p/seg_00001.m4s','master.m3u8']` (ordenadas, separador `/` também no Windows).
- [ ] **Step 2:** `pnpm nx test media` → FAIL.
- [ ] **Step 3:** Implementar; `upload.ts` usa `PutObjectCommand` com `ContentType`/`CacheControl` de `headersFor`; recusa qualquer chave que comece com `users/` (prefixo reservado); `--dry-run` só imprime chave + cabeçalhos; aborta antes de enviar se o total do slug passar de 1,5 GB (proteção da cota de 10 GB).
- [ ] **Step 4:** `pnpm nx test media` → PASS; `pnpm media:upload --slug teste --dry-run` lista os arquivos do smoke test com os cabeçalhos certos.
- [ ] **Step 5:** Commit `feat(media): envio ao R2 com cabeçalhos de cache por tipo`.

---

### Task 5: App web — tokens, catálogo, página do filme, 404

**Files:**
- Create: `packages/design-system/src/tokens.css`, `packages/design-system/package.json`
- Create: `apps/web/` (gerado por `@nx/next`), `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/filmes/[slug]/page.tsx`, `src/app/not-found.tsx`, `src/lib/media-url.ts`, `src/components/film-card.tsx`, `src/components/film-attribution.tsx` + specs
- Modify: `.env.example` (`NEXT_PUBLIC_MEDIA_BASE_URL=https://media.<dominio>`)

**Interfaces:**
- Consumes: `listFilms`, `getFilm`, `Film` (Task 2).
- Produces: `mediaUrl(path: string, base?: string): string` — junta base e caminho sem barra dupla; base padrão `process.env.NEXT_PUBLIC_MEDIA_BASE_URL`; lança `Error('NEXT_PUBLIC_MEDIA_BASE_URL não configurada')` sem base. Página do filme renderiza `<VideoPlayer>` (Task 6) — até lá, um placeholder com o mesmo lugar no layout.
- Tokens: CSS custom properties `--zc-color-bg`, `--zc-color-surface`, `--zc-color-text`, `--zc-color-text-muted`, `--zc-color-accent`, `--zc-color-focus`, `--zc-space-1..6`, `--zc-radius`, `--zc-font-sans`; tema escuro como padrão (é um streaming) e claro via `@media (prefers-color-scheme: light)`; foco visível `:focus-visible { outline: 3px solid var(--zc-color-focus); outline-offset: 2px }`. Contraste texto/fundo ≥ 4.5:1 nos dois temas.

- [ ] **Step 1: Testes que falham:**
  - `mediaUrl('catalog/x/master.m3u8','https://m.ex/')` → `'https://m.ex/catalog/x/master.m3u8'`; sem base → lança a mensagem acima.
  - Página do catálogo renderiza 3 links com nomes acessíveis "Big Buck Bunny", "Sintel", "Tears of Steel", apontando para `/filmes/<slug>`, cada um com `<img alt="Pôster de <título>">`.
  - Página do filme `sintel` mostra `<h1>Sintel</h1>`, ano, duração formatada `14 min` (minutos arredondados para baixo), sinopse e a atribuição com link para a licença.
  - `generateStaticParams()` retorna os 3 slugs; slug inexistente chama `notFound()`.
  - `not-found.tsx` mostra "Filme não encontrado" e link "Voltar ao catálogo".
- [ ] **Step 2:** `pnpm nx test web` → FAIL.
- [ ] **Step 3:** Implementar (páginas geradas estaticamente; `<html lang="pt-BR">`; metadados de título por página).
- [ ] **Step 4:** `pnpm nx test web` → PASS, cobertura ≥ 80%; `pnpm nx build web` → sucesso.
- [ ] **Step 5:** Commit `feat(web): catálogo, página do filme, 404 e design tokens`.

---

### Task 6: Player HLS acessível

**Files:**
- Create: `apps/web/src/components/player/hls-config.ts`, `use-hls.ts`, `quality-select.tsx`, `video-player.tsx` + specs
- Modify: `apps/web/src/app/filmes/[slug]/page.tsx` (troca o placeholder pelo player)

**Interfaces:**
- Consumes: `mediaUrl` (Task 5), `Film`, `SubtitleTrack` (Task 2).
- Produces:
  ```ts
  export const HLS_CONFIG = { capLevelToPlayerSize: true, maxBufferLength: 30, maxMaxBufferLength: 60, startLevel: -1 } as const
  export interface QualityLevel { index: number; width: number; height: number; bitrate: number; label: string }
  export function labelForWidth(width: number): string  // 1920→'1080p', 1280→'720p', 854→'480p', 640→'360p'; outra largura → `${width}w`
  // O rótulo vem da largura porque filmes widescreen têm alturas como 818 ou 546.
  export type PlayerErrorKind = 'network' | 'media' | 'unsupported'
  export interface PlayerError { kind: PlayerErrorKind; message: string }
  export function useHls(video: React.RefObject<HTMLVideoElement | null>, src: string): {
    levels: QualityLevel[]; currentLevel: number | 'auto'; setLevel(level: number | 'auto'): void; error: PlayerError | null }
  export function VideoPlayer(props: { src: string; poster: string; title: string; subtitles: { src: string; lang: string; label: string; default?: boolean }[] }): JSX.Element
  ```

Comportamento:
- `Hls.isSupported()` → hls.js com `HLS_CONFIG`; senão, se `video.canPlayType('application/vnd.apple.mpegurl')` → `video.src = src` (nativo, `levels` vazio, seletor oculto); senão → erro `unsupported`.
- Erro fatal de rede → `network`. Erro fatal de mídia → uma tentativa de `hls.recoverMediaError()`; se repetir → `media`. Erros **não fatais** (inclui falha de legenda) são ignorados.
- Mensagens exatas: network "Não foi possível carregar o vídeo. Verifique sua conexão e tente novamente."; media "Ocorreu um erro na reprodução do vídeo."; unsupported "Seu navegador não suporta a reprodução deste vídeo." Exibidas em `role="alert"`.
- `<video controls playsInline crossOrigin="anonymous" preload="metadata" aria-label={title}>` com `<track kind="subtitles">` por legenda. Controles nativos (acessíveis por teclado) + `<select>` "Qualidade" com "Automática" e os níveis do maior para o menor. Atalhos tratados num `onKeyDown` do contêiner do player (`data-testid="player"`, `tabIndex={0}`), com `preventDefault()` nas teclas tratadas para não duplicar o comportamento nativo do `<video>`: Espaço/`k` play/pause, `←`/`→` ±5 s, `m` mudo, `f` tela cheia, `c` liga/desliga a legenda padrão.
- Destrói a instância hls.js no unmount e ao trocar `src`.

- [ ] **Step 1: Testes que falham** (hls.js mockado com `vi.mock('hls.js')`):
  - `HLS_CONFIG` tem exatamente os valores acima.
  - Com `isSupported=true`: cria `Hls` com `HLS_CONFIG`, chama `loadSource(src)` e `attachMedia(video)`; ao emitir `MANIFEST_PARSED` com níveis de largura 640 (altura 272) e 1280 (altura 546), `levels` vira `[{label:'720p'},{label:'360p'}]` (ordem decrescente).
  - `labelForWidth(1920) === '1080p'`, `labelForWidth(854) === '480p'`, `labelForWidth(1000) === '1000w'`.
  - `setLevel(1)` define `hls.currentLevel = 1`; `setLevel('auto')` define `-1`.
  - Erro `{fatal:true,type:NETWORK_ERROR}` → alerta com a mensagem de rede; `{fatal:false,...}` → nenhum alerta.
  - Erro fatal de mídia: 1ª vez chama `recoverMediaError` sem alerta; 2ª vez mostra a mensagem de mídia.
  - `isSupported=false` e `canPlayType` → `'maybe'`: `video.src === src`, seletor de qualidade ausente.
  - `isSupported=false` e `canPlayType` → `''`: alerta "Seu navegador não suporta…".
  - Unmount chama `hls.destroy()`.
  - Teclado: `ArrowRight` com `currentTime=10` → `15`; `m` alterna `muted`; `c` alterna o `mode` da track padrão entre `showing` e `hidden`.
  - Renderiza um `<track>` por legenda com `srclang`/`label` corretos e `default` só na marcada.
- [ ] **Step 2:** `pnpm nx test web` → FAIL.
- [ ] **Step 3:** Implementar e ligar na página do filme (`src = mediaUrl(film.masterPath)`, pôster e legendas via `mediaUrl`).
- [ ] **Step 4:** `pnpm nx test web` → PASS, cobertura ≥ 80%.
- [ ] **Step 5:** Commit `feat(web): player HLS adaptativo acessível com legendas`.

---

### Task 7: E2E e acessibilidade automatizada

**Files:**
- Create: `apps/web-e2e/` (gerado por `@nx/cypress`), `src/e2e/catalog.cy.ts`, `src/e2e/film.cy.ts`, `src/support/e2e.ts` (cypress-axe)
- Modify: `package.json` raiz (devDependencies `http-server`, `cypress-axe`, `axe-core`, `start-server-and-test`)
- Create: `apps/web-e2e/fixtures/media/m/big-buck-bunny/master.m3u8` e `apps/web-e2e/fixtures/media/catalog/big-buck-bunny/**` — stream de teste gerado com a ferramenta da Task 3 a partir de `testsrc2` 854x480, 8 s (resulta em 480p + 360p), mais `poster.jpg`. Tamanho total < 2 MB.
- Modify: `.github/workflows/ci.yml` (job `e2e`)

**Interfaces:**
- Consumes: app web (Tasks 5–6), ferramenta `media:encode` (Task 3).
- O E2E sobe um servidor estático com CORS (`http-server fixtures/media -p 4400 --cors`) e builda o web com `NEXT_PUBLIC_MEDIA_BASE_URL=http://localhost:4400`.

- [ ] **Step 1: Specs (falham até o target existir):**
  - Catálogo: 3 cards visíveis; clicar em "Big Buck Bunny" leva a `/filmes/big-buck-bunny`.
  - Filme: depois de `video.play()` (vídeo mudo), em até 10 s `readyState >= 2` e `currentTime > 0`; seletor "Qualidade" tem opções `Automática`, `480p`, `360p`.
  - Erro: `cy.intercept('GET','**/master.m3u8',{statusCode:404})` → alerta com "Não foi possível carregar o vídeo".
  - 404: `cy.visit('/filmes/nao-existe',{failOnStatusCode:false})` mostra "Filme não encontrado".
  - A11y: `cy.injectAxe(); cy.checkA11y()` sem violações em `/` e em `/filmes/big-buck-bunny`.
  - Teclado: `cy.get('[data-testid=player]').focus().trigger('keydown',{key:'m'})` alterna `muted` do vídeo.
- [ ] **Step 2:** `pnpm nx e2e web-e2e` → specs rodam e passam.
- [ ] **Step 3:** Job `e2e` no CI (depende do job principal; instala o binário do Cypress com cache; roda o mesmo comando).
- [ ] **Step 4:** Commit `test(web): E2E de reprodução, erros, 404 e acessibilidade`.

---

### Task 8: Infraestrutura, conversão dos filmes e deploy

Esta task mistura passos do **Igor** (contas, compras, painéis) e passos executáveis. Cada passo do Igor é marcado **[Igor]**; quem implementar escreve o guia e confere o resultado.

**Files:**
- Create: `docs/infra/fase-1.md` (guia passo a passo com os valores abaixo)
- Modify: `packages/catalog/src/catalog.ts` (durações reais do ffprobe e legendas efetivamente disponíveis), `README.md`

Valores do guia:
- Bucket R2: `zerocast-media`, classe Standard. Domínio customizado do bucket: `media.<dominio>`. **Acesso público via `r2.dev` desativado.**
- CORS do bucket: `[{"AllowedOrigins":["*"],"AllowedMethods":["GET","HEAD"],"AllowedHeaders":["*"],"MaxAgeSeconds":86400}]` (ver Global Constraints: origem específica quebra com o cache).
- `www.<dominio>` redireciona (301) para `<dominio>` — uma origem só para o site.
- Proteção contra hotlink: regra customizada do WAF (o plano Free inclui algumas) em `media.<dominio>` bloqueando requisições cujo `Referer` exista e não seja do próprio domínio nem de `localhost`. `Referer` vazio é permitido (players nativos e `curl`).
- Cache Rule (Cloudflare → Caching → Cache Rules) para `hostname eq "media.<dominio>"`: **Eligible for cache**, Edge TTL **"Use cache-control header if present"**, Browser TTL "Respect origin".
- Token R2: permissão *Object Read & Write* restrita ao bucket `zerocast-media`, guardado só em `.env.local`.
- Vercel Hobby: projeto `zerocast-web` com root `apps/web`, variável `NEXT_PUBLIC_MEDIA_BASE_URL=https://media.<dominio>`, domínio `<dominio>` + `www` apontando via DNS do Cloudflare (registros em modo *DNS only*, conforme exigido pela Vercel).

- [ ] **Step 1 [Igor]:** Escolher e comprar o domínio; adicioná-lo ao Cloudflare (plano Free).
- [ ] **Step 2 [Igor]:** Ativar o R2 (pode pedir forma de pagamento; o uso fica no free tier), criar bucket, domínio customizado, CORS, Cache Rule e token conforme os valores acima. Criar alerta de faturamento do Cloudflare, se disponível na conta.
- [ ] **Step 3:** Baixar os masters oficiais em 1080p nas páginas de download da Blender (`peach.blender.org`, `durian.blender.org`, `mango.blender.org`) e as legendas oficiais; registrar as URLs exatas usadas em `docs/infra/fase-1.md`. Os arquivos ficam fora do repositório.
- [ ] **Step 4:** `pnpm media:encode` dos 3 filmes; conferir com `du -sh tools/media/out` (Git Bash) que o total é ≤ 4 GB; atualizar `durationSeconds` e `subtitles` no catálogo com o que foi gerado; `pnpm nx test catalog` → PASS.
- [ ] **Step 5:** `pnpm media:upload --slug <slug> --dry-run` e depois sem `--dry-run`, para cada filme.
- [ ] **Step 6: Verificar cache e cabeçalhos:**
  - `curl -sI https://media.<dominio>/catalog/sintel/720p/seg_00001.m4s` duas vezes → segunda resposta com `cf-cache-status: HIT` e `cache-control: public, max-age=31536000, immutable`.
  - `curl -sI https://media.<dominio>/m/sintel/master.m3u8` → `cache-control: public, max-age=60` e `content-type: application/vnd.apple.mpegurl`.
  - `curl -sI -H "Origin: https://<dominio>" .../m/sintel/master.m3u8` e o mesmo com `Origin: http://localhost:3000`, **depois** do primeiro curl sem `Origin` → os dois com `access-control-allow-origin: *` (prova que o cache não "grudou" um cabeçalho errado).
  - `curl -sI -H "Referer: https://exemplo.com/" .../catalog/sintel/poster.jpg` → `403` (hotlink bloqueado).
- [ ] **Step 7 [Igor]:** Conectar o projeto da Vercel (Hobby) ao repositório GitHub com root `apps/web` e a variável `NEXT_PUBLIC_MEDIA_BASE_URL`; cada push na `main` publica automaticamente. Depois do push desta task, abrir `https://<dominio>` no desktop e no celular: os 3 filmes tocam, a qualidade troca, as legendas aparecem.
- [ ] **Step 8:** Conferir no painel do R2 o uso do mês (armazenamento e operações) e anotar em `docs/infra/fase-1.md` como linha de base.
- [ ] **Step 9:** ADRs em `docs/adr/`: `0001-monorepo-nx.md`, `0002-hls-fmp4-e-ladder-por-largura.md`, `0003-r2-com-cache-e-master-em-prefixo-proprio.md` (inclui o CORS `*`), `0004-web-no-vercel-hobby-com-deploy-pelo-github.md`, `0005-hls-js-com-fallback-nativo.md`.
- [ ] **Step 10:** README: link do site, diagrama simples da entrega (navegador → Cloudflare cache → R2), por que manifestos e segmentos têm cache diferente, como rodar local, link para os ADRs. Commit `docs: guia de infraestrutura da fase 1, ADRs e README`.

---

## Fora desta fase (planos próprios depois)

API NestJS + PostgreSQL + contas (fase 2) · upload/SQS/Lambda + trava mínima (fase 3) · admin Angular + admin demonstração + Design System completo (fase 4) · trava completa + painel público de uso (fase 5).
