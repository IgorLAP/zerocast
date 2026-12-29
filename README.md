# zerocast

[![CI](https://github.com/IgorLAP/zerocast/actions/workflows/ci.yml/badge.svg)](https://github.com/IgorLAP/zerocast/actions/workflows/ci.yml)

Streaming de vídeo com entrega adaptativa, conversão assíncrona e custo de infraestrutura zero, por design.

Projeto de portfólio: HLS com bitrate adaptativo (360p a 1080p), monorepo Nx com pnpm e TypeScript strict. Na fase 1, o site público toca três filmes de licença livre da Blender Foundation (Big Buck Bunny, Sintel e Tears of Steel) servidos do Cloudflare R2 atrás do cache do Cloudflare. Na fase 2, entram a API (NestJS em AWS Lambda, com PostgreSQL no Neon) e as contas: cadastro com confirmação de e-mail, login, "continuar assistindo" e "minha lista". O desenho geral está em [docs/superpowers/specs/2026-12-07-zerocast-design.md](docs/superpowers/specs/2026-12-07-zerocast-design.md) e o da fase 2 em [docs/superpowers/specs/2026-12-09-zerocast-fase-2-design.md](docs/superpowers/specs/2026-12-09-zerocast-fase-2-design.md).

Site: https://zerocast.dev

## Como a entrega funciona

```mermaid
flowchart LR
  B["Navegador (hls.js ou HLS nativo)"]
  V["Site Next.js na Vercel Hobby (ISR)"]
  C["Cloudflare: cache e WAF"]
  R[("Cloudflare R2: bucket zerocast-media")]
  CF["CloudFront (plano Free): api.zerocast.dev"]
  L["Lambda com NestJS (Function URL)"]
  N[("Neon: PostgreSQL")]
  E["Resend: e-mail"]

  B -->|"HTML e JS"| V
  B -->|"manifestos e segmentos"| C
  C -->|"somente em falta de cache"| R
  B -->|"conta, lista e progresso (cookie de sessão)"| CF
  V -->|"catálogo, a cada 300 s"| CF
  CF -->|"cabeçalho x-origin-secret"| L
  L --> N
  L -->|"confirmação de cadastro"| E
```

O site fica na Vercel; o vídeo nunca passa por ela. O navegador baixa o master HLS e os segmentos de `media.<dominio>`, que é servido pelo cache do Cloudflare. O R2 só é lido quando o objeto não está no cache, o que protege a cota gratuita.

### Por que manifestos e segmentos têm cache diferente

| Objeto | Cache-Control | Motivo |
|---|---|---|
| `m/<slug>/master.m3u8`, `index.m3u8` | `public, max-age=60` | O manifesto pode ser corrigido ou republicado; 60 s limita o tempo em que uma versão antiga fica em circulação. |
| `seg_*.m4s`, `init.mp4` | `public, max-age=31536000, immutable` | Um segmento publicado nunca muda (um novo encode usa outro slug), então pode ficar em cache por um ano sem revalidação. |
| `.vtt`, `poster.jpg` | `public, max-age=86400` | Mudam raramente, mas não são imutáveis. |

O master fica em um prefixo próprio (`m/`) para que uma futura trava de acesso possa rodar só nele. Os detalhes, inclusive o CORS `*`, estão no [ADR 0003](docs/adr/0003-r2-com-cache-e-master-em-prefixo-proprio.md).

## Contas e API

A API (`apps/api`, NestJS) roda em AWS Lambda e responde em `https://api.zerocast.dev`, atrás de um CloudFront no plano Free; a Lambda só aceita requisições com o cabeçalho secreto que o CloudFront injeta ([ADR 0006](docs/adr/0006-api-em-lambda-function-url-atras-do-cloudfront.md)). Os dados ficam em PostgreSQL no Neon, acessados com Drizzle ([ADR 0010](docs/adr/0010-drizzle-e-postgres-no-neon.md)).

- **Catálogo:** o site busca `GET /films` no servidor com ISR (`revalidate = 300`), então continua no ar mesmo com a API fora ([ADR 0007](docs/adr/0007-isr-protege-o-site-da-queda-da-api.md)).
- **Cadastro e login:** e-mail e senha (mínimo de 10 caracteres, argon2id), e-mail de confirmação pelo Resend ([ADR 0011](docs/adr/0011-resend-para-e-mail-transacional.md)); cadastrar de novo um e-mail que já tem conta não troca a senha e manda ao dono um aviso da tentativa, com resposta igual para não revelar quem tem conta e sessão no banco com cookie `HttpOnly` só no host da API (`api.zerocast.dev`), com CSRF por `Origin` e rate limit ([ADR 0009](docs/adr/0009-sessao-no-banco-em-cookie-do-dominio-pai.md) e [ADR 0019](docs/adr/0019-cookie-de-sessao-so-no-host-da-api.md)). Quem não confirmou o e-mail pode usar lista e progresso.
- **Continuar assistindo e minha lista:** o player salva a posição a cada 15 s, ao pausar e ao sair da página. A retomada é oferecida a partir de 10 s assistidos (ou 5% da duração, em vídeo com menos de 200 s), e a partir de 95% o filme conta como assistido.
- **Papéis:** `user`, `demo_admin` e `admin`. A escrita do catálogo é só do `admin`; o `demo_admin` recebe 403 na API. Quem tem e-mail confirmado vira `demo_admin` sozinho na página da conta (modo demonstração do painel admin, abaixo).
- **Privacidade e exclusão:** `/privacidade` descreve os dados guardados; "Minha conta" permite excluir a conta e tudo ligado a ela.
- **Infraestrutura como código:** Lambda, CloudFront, ACM, papel de deploy e DNS ficam em `infra/terraform/`, com estado em bucket R2 privado ([ADR 0008](docs/adr/0008-terraform-com-estado-no-r2.md)). O deploy do código da API é feito pelo GitHub Actions com OIDC, sem chave fixa. O passo a passo dos painéis está em [docs/infra/fase-2.md](docs/infra/fase-2.md).
- **Rumo do produto:** não há upload aberto; o pipeline de conversão é mostrado por uma demonstração para o usuário logado ([ADR 0012](docs/adr/0012-demonstracao-do-pipeline-no-lugar-do-upload-aberto.md)).

## Demonstração do pipeline e trava de custo

Em `/pipeline`, quem está logado e com e-mail confirmado escolhe um dos 3 clipes de ~30 s (recortados dos filmes da Blender e guardados no R2) e dispara a conversão. A API cria o run e invoca a Lambda do worker (`apps/worker`, FFmpeg numa layer arm64) de forma assíncrona, uma vez por qualidade; as 4 qualidades convertem em paralelo e a página mostra, ao vivo, o "raio-x" de cada uma (tempo na fila, duração na Lambda, tamanho, segmentos) até o resultado tocar no player.

- **Sem SQS como gatilho:** a fila interna da invocação assíncrona dispensa a consulta contínua da fila vazia; o SQS fica só como DLQ ([ADR 0014](docs/adr/0014-invocacao-assincrona-em-vez-de-sqs-como-gatilho.md)). O worker grava o progresso direto no Postgres, com o esquema compartilhado em `packages/db` ([ADR 0015](docs/adr/0015-worker-grava-direto-no-postgres.md)).
- **Limites:** uma conversão ativa por conta e 20 por dia no total. O resultado é apagado do R2 em 1 dia por uma regra de ciclo de vida; o catálogo continua entrando pela CLI ([ADR 0013](docs/adr/0013-pipeline-so-para-clipes-de-demonstracao.md)).
- **Trava mínima de custo:** de hora em hora, a Lambda `guard` mede o consumo do mês da conta inteira (Lambda e SQS pelo CloudWatch, R2 pela API de análise da Cloudflare) e grava em `usage_snapshots`. Com qualquer métrica em 80% da cota, ou 3 medições seguidas com erro, a demonstração trava: a concorrência do worker vai a 0, os runs em andamento falham com o motivo e a página mostra o aviso de pausa. Só o admin libera ([ADR 0016](docs/adr/0016-trava-minima-de-custo.md)).

O passo a passo da infraestrutura desta fase está em [docs/infra/fase-3.md](docs/infra/fase-3.md).

## Painel admin

O painel (`apps/admin`, Angular 22, SPA estática sem SSR) fica em `https://admin.zerocast.dev`, num segundo projeto da Vercel Hobby criado pelo Terraform junto com o domínio e o DNS. Mostra o consumo do mês por cota, a trava de custo, a fila de conversões de todas as contas (ao vivo, por polling da API só com a aba visível), o histórico de consumo e o catálogo, com edição dos campos editoriais ([ADR 0018](docs/adr/0018-admin-como-spa-estatica-e-canal-por-polling.md)).

- **Sem login próprio:** sem sessão, o painel manda para o `/entrar` do site, que volta para o admin depois de entrar.
- **Modo demonstração:** na `/conta`, quem tem e-mail confirmado clica em "Ver painel admin (modo demonstração)" e vira `demo_admin`: vê tudo, com os e-mails das outras contas mascarados pela própria API, e os botões de escrita desabilitados. A API recusa a escrita mesmo com o front adulterado.
- **Design System compartilhado:** usa as mesmas classes `zc-*` e os mesmos Web Components do site.

O passo a passo da infraestrutura da 4b está em [docs/infra/fase-4.md](docs/infra/fase-4.md#4b-painel-admin-modo-demonstração-e-cookie-só-no-host-da-api).

## Custo zero

Tudo roda em cotas gratuitas **permanentes**, sem trial que expira. A única despesa é o registro anual do domínio. Na escolha entre serviços, ganha o que **bloqueia** ao atingir o limite em vez de cobrar o excedente. Onde o excedente seria cobrado, há uma contenção no próprio desenho.

| Serviço | Uso | Plano e cota | No limite |
|---|---|---|---|
| Cloudflare R2 | Mídia HLS e estado do Terraform | 10 GB-mês, 1 milhão de operações classe A e 10 milhões de classe B por mês; saída gratuita | Cobraria. Contido pelo cache do Cloudflare na frente (segmentos com cache longo) e pelo WAF que bloqueia hotlink |
| Cloudflare (DNS, cache, WAF) | Domínio, `media.` e regras de proteção | Plano Free | Sem cobrança |
| Vercel | Site Next.js e painel admin (estático, sem função) | Hobby (uso não comercial) | Sem cobrança: o plano não tem faturamento |
| AWS Lambda | API NestJS, worker de conversão e guard da trava | *Always free*: 1 milhão de requisições e 400 mil GB-s por mês | Cobraria. Contido pela concorrência reservada (API 5, worker 8, guard 1), pelo teto de requisições do CloudFront Free, pela cota de 20 conversões por dia e pela trava de custo |
| AWS SQS | Fila de falhas (DLQ) do worker | *Always free*: 1 milhão de requisições por mês | Cobraria. Sem consulta contínua: a fila só recebe as invocações que esgotam as tentativas |
| AWS EventBridge Scheduler | Execução da guard de hora em hora | 14 milhões de invocações por mês, *always free* | Uso fixo de ~720 por mês |
| AWS CloudFront | Frente da API em `api.` | Plano Free: US$ 0/mês, 1 milhão de requisições e 100 GB por mês | Sem cobrança de excedente |
| AWS SSM, KMS, ACM, CloudWatch Logs | Segredos, certificado e logs (retenção de 14 dias) | Parâmetros Standard e certificado público sem custo; os SecureString são decifrados pela chave gerenciada `aws/ssm` (20 mil requisições ao KMS por mês, *always free*); logs com 5 GB por mês *always free* | Logs contidos pela retenção curta; o KMS só é chamado na partida a frio da Lambda |
| Neon | PostgreSQL | Free, sem cartão | Para ao atingir a cota; suspende o banco ocioso |
| Resend | E-mail de confirmação | Free: 100 e-mails por dia, 3.000 por mês | Bloqueia o envio |
| GitHub Actions | CI e deploy | Gratuito em repositório público | Sem cobrança |

Ficaram de fora, de propósito: S3, API Gateway, Secrets Manager, NAT e Amazon SES, que não têm cota gratuita permanente para este uso. O orçamento *Zero spend* da AWS avisa por e-mail no primeiro centavo, e a conferência periódica de cada painel está no [guia da fase 2](docs/infra/fase-2.md) (passo 10).

A trava mínima (fase 3) desliga a conversão quando o uso chega perto da cota (veja [Demonstração do pipeline e trava de custo](#demonstração-do-pipeline-e-trava-de-custo)). Vem depois, na fase 5: e-mail de alerta, o nível 2 da trava (pausar a reprodução) e um **painel público de uso** com o consumo real de cada serviço contra a cota ([spec, seção 5](docs/superpowers/specs/2026-12-07-zerocast-design.md)).

## Como rodar localmente

Requisitos: Node 24 (`.nvmrc`), pnpm, Docker (Postgres local) e, para converter vídeos, FFmpeg (`ffmpeg` e `ffprobe` no PATH).

```bash
pnpm install
docker compose up -d postgres                  # Postgres local (usuário, senha e banco: zerocast)
cp apps/api/.env.example apps/api/.env.local   # com MAILER=log, o link de confirmação aparece no log da API
pnpm nx run api:db:migrate
pnpm nx run api:db:seed                        # os 3 filmes; com ADMIN_EMAIL e ADMIN_INITIAL_PASSWORD, também o admin
pnpm nx run api:serve                          # API em http://localhost:3333
```

Em outro terminal, o site (porta 3000, a que `CORS_ORIGINS` e `APP_BASE_URL` do `.env.example` da API esperam):

```bash
NEXT_PUBLIC_MEDIA_BASE_URL=http://localhost:4400 NEXT_PUBLIC_API_BASE_URL=http://localhost:3333 pnpm nx dev web
```

`NEXT_PUBLIC_MEDIA_BASE_URL` é a URL base da mídia e `NEXT_PUBLIC_API_BASE_URL` a da API, ambas sem barra final (veja `apps/web/.env.example`, que lista também o opcional `NEXT_PUBLIC_ADMIN_URL`, a URL do painel admin, com padrão `https://admin.zerocast.dev`). As variáveis da API estão comentadas em `apps/api/.env.example`. Para ter vídeo local, converta um filme e sirva `tools/media/out` com CORS, por exemplo `pnpm exec http-server tools/media/out -p 4400 --cors`.

O painel admin, em outro terminal (porta 4300, que o `CORS_ORIGINS` do `.env.example` da API já aceita):

```bash
pnpm nx serve admin                            # admin em http://localhost:4300
```

O admin não lê variáveis de ambiente: as URLs da API, do site e do próprio painel vêm de `apps/admin/src/environments/` (o `serve` usa a configuração `development`: API em `localhost:3333`, site em `localhost:3000`). Para o link da `/conta` e o retorno do login apontarem para o admin local, suba o site com `NEXT_PUBLIC_ADMIN_URL=http://localhost:4300` além das duas variáveis acima. Para entrar no painel, use a conta do `ADMIN_EMAIL` do seed ou ative o modo demonstração na `/conta` com uma conta confirmada.

O `nx dev web` constrói o `packages/design-system` antes de subir e consome o `dist` dos Web Components: mudança nos elementos em Lit não tem HMR, rode `pnpm nx build design-system` e recarregue a página (o CSS do Design System vem do código-fonte e atualiza na hora).

Verificações (as mesmas do CI):

```bash
NEXT_PUBLIC_MEDIA_BASE_URL=https://media.example.com NEXT_PUBLIC_API_BASE_URL=http://localhost:9 CATALOG_BUILD_FALLBACK=1 pnpm nx run-many -t lint typecheck test build
pnpm nx test catalog          # um projeto isolado
pnpm nx e2e web-e2e           # Cypress contra a API real, Postgres local (docker compose up -d postgres) e mídia de teste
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
- [0006 API em Lambda com Function URL atrás do CloudFront](docs/adr/0006-api-em-lambda-function-url-atras-do-cloudfront.md)
- [0007 ISR protege o site da queda da API](docs/adr/0007-isr-protege-o-site-da-queda-da-api.md)
- [0008 Terraform com estado no R2](docs/adr/0008-terraform-com-estado-no-r2.md)
- [0009 Sessão no banco com cookie do domínio pai](docs/adr/0009-sessao-no-banco-em-cookie-do-dominio-pai.md)
- [0010 Drizzle e Postgres no Neon](docs/adr/0010-drizzle-e-postgres-no-neon.md)
- [0011 Resend para e-mail transacional](docs/adr/0011-resend-para-e-mail-transacional.md)
- [0012 Demonstração do pipeline no lugar do upload aberto](docs/adr/0012-demonstracao-do-pipeline-no-lugar-do-upload-aberto.md)
- [0013 Pipeline só para clipes de demonstração](docs/adr/0013-pipeline-so-para-clipes-de-demonstracao.md)
- [0014 Invocação assíncrona em vez de SQS como gatilho](docs/adr/0014-invocacao-assincrona-em-vez-de-sqs-como-gatilho.md)
- [0015 Worker grava direto no Postgres](docs/adr/0015-worker-grava-direto-no-postgres.md)
- [0016 Trava mínima de custo](docs/adr/0016-trava-minima-de-custo.md)
- [0017 Design System híbrido: classes CSS e Web Components em Lit](docs/adr/0017-design-system-hibrido.md)
- [0018 Admin como SPA estática e canal Next → admin por polling](docs/adr/0018-admin-como-spa-estatica-e-canal-por-polling.md)
- [0019 Cookie de sessão só no host da API](docs/adr/0019-cookie-de-sessao-so-no-host-da-api.md)

## Design System

Tokens e primitivos em CSS, Web Components em Lit, consumidos pelo site (React) e pelo painel admin (Angular). A decisão está no ADR 0017, na lista acima.

## Créditos

Os filmes são obras da Blender Foundation licenciadas sob Creative Commons Attribution 3.0; a atribuição aparece na página de cada filme.
