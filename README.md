# zerocast

[![CI](https://github.com/IgorLAP/zerocast/actions/workflows/ci.yml/badge.svg)](https://github.com/IgorLAP/zerocast/actions/workflows/ci.yml)

Streaming de vídeo com entrega adaptativa, conversão assíncrona e custo de infraestrutura zero, por design.

Projeto de portfólio: HLS com bitrate adaptativo, monorepo Nx com pnpm e TypeScript strict. O desenho completo está em [docs/superpowers/specs/2026-12-07-zerocast-design.md](docs/superpowers/specs/2026-12-07-zerocast-design.md).

## Como rodar

Requisitos: Node 24 (`.nvmrc`) e pnpm.

```bash
pnpm install
pnpm nx dev web
```

## Verificações

```bash
pnpm nx run-many -t lint typecheck test build
```

Os projetos ficam em `apps/`, `packages/` e `tools/`; o escopo dos pacotes é `@zerocast/*`. O preset de cobertura (80%) vive em `vitest.shared.ts`.
