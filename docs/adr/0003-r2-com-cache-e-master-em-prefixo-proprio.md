# 0003. R2 com cache do Cloudflare e master em prefixo próprio

Status: aceita (fase 1); emendada pelo [ADR 0013](0013-pipeline-so-para-clipes-de-demonstracao.md) na fase 3: o prefixo `users/` deixa de existir, o CORS aberto continua e o master da demonstração fica em `m/demo-{runId}/`.

## Contexto

A mídia precisa sair de um armazenamento sem custo de saída e com cota gratuita permanente: o Cloudflare R2 (10 GB-mês, 1 M de operações classe A e 10 M de classe B por mês, saída gratuita). Para reduzir leituras no bucket e proteger a cota, o tráfego passa pelo cache do Cloudflare em `media.<dominio>`. O acesso público `r2.dev` fica desativado, porque ele não passa pelas regras do domínio (cache, WAF).

Manifestos e segmentos têm ciclos de vida diferentes: o manifesto pode mudar, o segmento nunca muda depois de publicado.

## Decisão

- **Cache distinguível por tipo:** manifestos `.m3u8` com `Cache-Control: public, max-age=60`; segmentos `.m4s` e `init.mp4` com `public, max-age=31536000, immutable`; legendas e pôster com `max-age=86400`. A ferramenta de envio (`object-headers.ts`) grava esses cabeçalhos em cada objeto, e a Cache Rule do Cloudflare usa "Eligible for cache" com Edge TTL "Use cache-control header if present, bypass cache if not" (objetos sem o cabeçalho, como um 404, não são cacheados).
- **Master em prefixo próprio:** `m/<slug>/master.m3u8`, enquanto o resto fica em `catalog/<slug>/...`. O master referencia as qualidades por caminho relativo (`../../catalog/<slug>/<qualidade>/index.m3u8`). Rotas de Worker do Cloudflare só aceitam curinga no fim do caminho, não por extensão; com o master isolado, a futura trava nível 2 poderá rodar um Worker só em `media.<dominio>/m/*` (uma requisição por sessão de reprodução), sem tocar nos segmentos nem consumir a cota de Workers.
- **Prefixo `users/` reservado** para os uploads da fase 3.
- **CORS `Access-Control-Allow-Origin: *`** (métodos GET e HEAD). O catálogo é público e não usa credenciais. Uma origem específica não funciona com o cache do plano Free, que não varia por `Origin`: a primeira resposta cacheada valeria para todos e quebraria os demais sites (inclusive `localhost`). O acesso a vídeos privados (fase 3) será controlado por token ou URL assinada, não por CORS.
- **Hotlink:** regra do WAF em `media.<dominio>` bloqueia `Referer` presente que não seja do próprio domínio nem de `localhost`; `Referer` vazio é permitido (players nativos, `curl`); deploys de preview da Vercel da própria conta (`https://zerocast-...-igorlaps-projects.vercel.app/`) também são permitidos, para os previews tocarem.
- **Ordem do envio:** o `master.m3u8` é enviado por último, para nunca existir um master apontando para qualidades ainda ausentes; há um limite de 1,5 GB por filme como proteção da cota.

## Consequências

- Reprodução repetida é servida do cache do Cloudflare; o R2 só vê as faltas de cache.
- Publicar um filme novo ou corrigir um manifesto leva até 60 s para aparecer; segmentos nunca são sobrescritos (um novo encode usa outro slug).
- O CORS aberto torna o conteúdo público de fato; isso é intencional para o catálogo e precisa ser revisto na fase 3.
- A regra de hotlink protege a cota contra incorporação em outros sites, mas não contra quem forja o `Referer`; a trava completa fica para as fases seguintes.
