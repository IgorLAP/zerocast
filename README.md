# zerocast

[![CI](https://github.com/IgorLAP/zerocast/actions/workflows/ci.yml/badge.svg)](https://github.com/IgorLAP/zerocast/actions/workflows/ci.yml)

Streaming de vídeo com entrega adaptativa, conversão assíncrona e custo de infraestrutura zero, por design.

Projeto de portfólio: HLS com bitrate adaptativo (360p a 1080p), monorepo Nx com pnpm e TypeScript strict. Na fase 1, o site público toca três filmes de licença livre da Blender Foundation (Big Buck Bunny, Sintel e Tears of Steel) servidos do Cloudflare R2 atrás do cache do Cloudflare. O desenho completo está em [docs/superpowers/specs/2026-12-07-zerocast-design.md](docs/superpowers/specs/2026-12-07-zerocast-design.md).

Site: https://zerocast.dev

## Como a entrega funciona

```mermaid
flowchart LR
  B[Navegador<br/>hls.js ou HLS nativo] -->|HTML e JS| V[Site Next.js<br/>Vercel Hobby]
  B -->|manifestos e segmentos| C[Cloudflare<br/>cache + WAF]
  C -->|somente em falta de cache| R[(Cloudflare R2<br/>bucket zerocast-media)]
```

O site fica na Vercel; o vídeo nunca passa por ela. O navegador baixa o master HLS e os segmentos de `media.<dominio>`, que é servido pelo cache do Cloudflare. O R2 só é lido quando o objeto não está no cache, o que protege a cota gratuita.

### Por que manifestos e segmentos têm cache diferente

| Objeto | Cache-Control | Motivo |
|---|---|---|
| `m/<slug>/master.m3u8`, `index.m3u8` | `public, max-age=60` | O manifesto pode ser corrigido ou republicado; 60 s limita o tempo em que uma versão antiga fica em circulação. |
| `seg_*.m4s`, `init.mp4` | `public, max-age=31536000, immutable` | Um segmento publicado nunca muda (um novo encode usa outro slug), então pode ficar em cache por um ano sem revalidação. |
| `.vtt`, `poster.jpg` | `public, max-age=86400` | Mudam raramente, mas não são imutáveis. |

O master fica em um prefixo próprio (`m/`) para que uma futura trava de acesso possa rodar só nele. Os detalhes, inclusive o CORS `*`, estão no [ADR 0003](docs/adr/0003-r2-com-cache-e-master-em-prefixo-proprio.md).

## Como rodar localmente

Requisitos: Node 24 (`.nvmrc`), pnpm e, para converter vídeos, FFmpeg (`ffmpeg` e `ffprobe` no PATH).

```bash
pnpm install
NEXT_PUBLIC_MEDIA_BASE_URL=http://localhost:4400 pnpm nx dev web   # site em modo desenvolvimento
```

`NEXT_PUBLIC_MEDIA_BASE_URL` é a URL base da mídia, sem barra final (veja `apps/web/.env.example`; é a única variável do site). Para ter vídeo local, converta um filme e sirva `tools/media/out` com CORS, por exemplo `pnpm exec http-server tools/media/out -p 4400 --cors`.

Verificações (as mesmas do CI):

```bash
NEXT_PUBLIC_MEDIA_BASE_URL=https://media.example.com pnpm nx run-many -t lint typecheck test build
pnpm nx test catalog          # um projeto isolado
pnpm nx e2e web-e2e           # Cypress contra um servidor de mídia local de teste
```

Converter um filme para HLS (saída em `tools/media/out/`, ignorada pelo git):

```bash
pnpm media:encode --input caminho/do/filme.mp4 --slug meu-filme --subs en=legendas.srt
pnpm media:upload --slug meu-filme --dry-run   # lista chaves e cabeçalhos, sem credenciais
```

O envio real ao R2 (`pnpm media:upload --slug <slug>`, sem `--dry-run`) exige as credenciais em `tools/media/.env.local` (modelo em `tools/media/.env.example`); o passo a passo da infraestrutura está em [docs/infra/fase-1.md](docs/infra/fase-1.md).

Os projetos ficam em `apps/`, `packages/` e `tools/`; o escopo dos pacotes é `@zerocast/*`. O preset de cobertura (80%) vive em `vitest.shared.ts`.

## Decisões de arquitetura

- [0001 Monorepo Nx](docs/adr/0001-monorepo-nx.md)
- [0002 HLS fMP4 e ladder por largura](docs/adr/0002-hls-fmp4-e-ladder-por-largura.md)
- [0003 R2 com cache e master em prefixo próprio](docs/adr/0003-r2-com-cache-e-master-em-prefixo-proprio.md)
- [0004 Site na Vercel Hobby com deploy pelo GitHub](docs/adr/0004-web-no-vercel-hobby-com-deploy-pelo-github.md)
- [0005 hls.js com fallback nativo](docs/adr/0005-hls-js-com-fallback-nativo.md)

## Créditos

Os filmes são obras da Blender Foundation licenciadas sob Creative Commons Attribution 3.0; a atribuição aparece na página de cada filme.
