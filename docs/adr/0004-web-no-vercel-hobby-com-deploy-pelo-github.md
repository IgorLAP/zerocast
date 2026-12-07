# 0004. Site na Vercel Hobby com deploy pelo GitHub

Status: aceita (fase 1)

## Contexto

O site Next.js é estático em sua maior parte (catálogo e páginas de filme geradas a partir de `@zerocast/catalog`) e só precisa saber a URL base da mídia. O plano Hobby da Vercel é gratuito e se integra ao GitHub, o que cabe na restrição de custo zero. O vídeo em si nunca passa pela Vercel; ele vem de `media.<dominio>` (ADR 0003).

## Decisão

- Projeto `zerocast-web` no plano Hobby, conectado ao repositório GitHub, com **root directory `apps/web`** e build command `pnpm nx build web` definido em `apps/web/vercel.json` (as libs do monorepo precisam ser compiladas antes do `next build`).
- Variável `NEXT_PUBLIC_MEDIA_BASE_URL=https://media.<dominio>` (sem barra final). Ela é exigida em build e em runtime; sem ela o build falha, em vez de gerar um site com URLs quebradas.
- Cada push na `main` publica em produção; branches e PRs geram previews (a regra de hotlink do WAF permite o `Referer` dos previews da própria conta, `https://zerocast-...-igorlaps-projects.vercel.app/`, então a mídia toca nos previews).
- O domínio `<dominio>` e o `www` apontam para a Vercel por DNS do Cloudflare em modo *DNS only* (exigência da Vercel); `www` redireciona com 308 (feito pela própria Vercel) para o apex, para existir uma única origem do site.
- O CI do GitHub Actions continua sendo o portão de qualidade (lint, typecheck, test, build, e2e).

## Consequências

- Deploy sem pipeline próprio para manter; reverter é promover um deploy anterior no painel.
- O plano Hobby é restrito a uso não comercial, adequado a um projeto de portfólio.
- Como o DNS está em modo *DNS only*, o site não passa pelo cache nem pelo WAF do Cloudflare; apenas `media.<dominio>` passa.
- Mudar a URL da mídia exige novo deploy, porque a variável `NEXT_PUBLIC_*` é embutida no build.
