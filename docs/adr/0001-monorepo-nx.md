# 0001. Monorepo Nx com pnpm

Status: aceita (fase 1)

## Contexto

O zerocast terá, ao longo das fases, um site público (Next.js), contratos compartilhados, um catálogo, ferramentas de mídia e, depois, API NestJS, admin Angular e Lambda. Todos usam TypeScript e precisam compartilhar tipos (por exemplo, `Film`) sem publicar pacotes.

## Decisão

Um único repositório Nx gerenciado com pnpm. Projetos em `apps/` (web, web-e2e), `packages/` (`@zerocast/contracts`, `@zerocast/catalog`) e `tools/` (`media`). O escopo dos pacotes é `@zerocast/*`, TypeScript strict em todos, versões exatas no `package.json` e cobertura mínima de 80% definida em um preset único (`vitest.shared.ts`). Os alvos `lint`, `typecheck`, `test` e `build` rodam com `nx run-many`, e o CI executa os mesmos comandos.

## Consequências

- Mudanças que cruzam fronteiras (contrato + app + ferramenta) entram em um único commit e um único PR.
- O cache e o grafo do Nx evitam refazer trabalho no CI e localmente.
- Custa uma curva de aprendizado do Nx e um repositório que cresce; aceitável para um projeto de portfólio com várias aplicações.
- A Vercel precisa saber o diretório raiz do app (`apps/web`); isso está no [ADR 0004](0004-web-no-vercel-hobby-com-deploy-pelo-github.md).
