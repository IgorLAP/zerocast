# 0018. Admin como SPA estática e canal Next → admin por polling

Status: aceita (fase 4)

## Contexto

A fase 4 traz o painel admin em Angular, em `admin.zerocast.dev`, ao lado do site em Next (spec da fase 4, §4.2, §5.2 e §5.4). O painel mostra consumo do mês, trava de custo, fila de conversões e catálogo, e precisa refletir ao vivo uma conversão disparada no Next, em outra origem. Tudo isso sem custo de uso: nada de função paga, servidor sempre ligado ou serviço de tempo real.

Opções para o canal entre os apps:

| Opção | Trade-off | Decisão |
|---|---|---|
| `BroadcastChannel` | Instantâneo e sem rede, mas só funciona na mesma origem; `zerocast.dev` e `admin.zerocast.dev` são origens diferentes | descartada |
| SSE ou WebSocket | Tempo real de verdade, mas exige conexão aberta, o que a Lambda atrás do CloudFront não sustenta sem serviço extra (API Gateway WebSocket, por exemplo) | descartada |
| **Polling da API** | Atraso de até 1,5 s e requisições a cada ciclo, mas usa a API e a Lambda que já existem, e o custo é contável | **escolhida** |

## Decisão

- **SPA estática, sem SSR:** Angular 22.2.7, construído com `@angular/build:application` e publicado na Vercel Hobby como arquivos estáticos (sem framework no projeto e sem função). A SPA não guarda segredo nem dado: toda rota da API confere sessão e papel, e a máscara de e-mail do `demo_admin` é aplicada na API.
- **Projeto da Vercel, domínio e DNS no Terraform** (`infra/terraform/admin.tf`, provider `vercel/vercel`): `vercel_project.admin` (`zerocast-admin`, `root_directory = "apps/admin"`), `vercel_project_domain.admin` e o CNAME `admin` no Cloudflare, em *DNS only*, com o alvo que a Vercel recomenda para o projeto (`vercel_domain_config`). Nascem e morrem juntos, então o DNS nunca sobra apontando para um projeto apagado (subdomain takeover). O site (`zerocast-web`) continua fora do Terraform (ADR 0004).
- **Token da Vercel fora do SSM e do CI** (desvio da spec §7, que pedia o token como segredo no SSM e no CI): o CI só roda `terraform validate`, que não autentica, e o `apply` é local, como o do Cloudflare. O token (com escopo do time Hobby) entra só na sessão do terminal do `apply` (`VERCEL_API_TOKEN`), e o time vai em `vercel_team` no `terraform.tfvars`.
- **Testes com `vitest-analog`** (`@analogjs/vitest-angular`), não com o `@angular/build:unit-test`, que exige Vitest 4 e mudaria a versão compartilhada da raiz (3.2.7).
- **`NX_IGNORE_UNSUPPORTED_TS_SETUP=true` nos geradores do `@nx/angular`:** o workspace usa project references, que o `@nx/angular` não suporta; o `init` e o gerador do app só rodaram com essa variável. Build, teste e lint não precisam dela. O admin fica fora do `tsconfig.json` raiz (não é `composite`) e tem `typecheck` explícito no `project.json`.
- **`inlineCritical: false` no build de produção:** o CSS crítico inline do Angular põe um `<script>` inline no `index.html`, que a CSP `script-src 'self'` bloquearia, deixando o painel sem estilo. A CSP fica em `apps/admin/vercel.json`, com `'unsafe-inline'` só em `style-src` (o Angular injeta os estilos dos componentes em `<style>`).
- **Polling com a aba visível** (`apps/admin/src/app/core/live-poll.ts`): a Fila e a Visão geral (bloco "Fila agora", que busca `/admin/overview`) buscam a cada 1,5 s enquanto a última resposta tinha run ativo e a cada 30 s sem run ativo; o raio-x de um run busca a cada 1,5 s enquanto ele está ativo e encerra o ciclo quando o run termina ou não existe (404), reagendando em 30 s depois de qualquer outro erro (rede, 5xx). Nas três telas, 401 e 403 encerram o ciclo: 401 leva ao login do site com volta para a mesma tela, e 403 (ex.: a pessoa saiu do modo demonstração) esquece a sessão em cache e leva a `/ativar`. Com a aba oculta, nada é buscado nem agendado; ao voltar a ficar visível, busca na hora e retoma o ciclo. Uma busca por vez.

## Consequências

- O admin não consome função da Vercel; o custo do polling cai na cota da Lambda da API e do CloudFront Free (1 milhão de requisições por mês). No pior caso, 20 runs por dia × ~3 min ativos × 40 requisições por minuto ≈ 2.400 por dia (~72 mil por mês) por aba do admin aberta, mais 2 por minuto por aba ociosa visível (~86 mil por mês se ficasse aberta o mês inteiro). A conta detalhada está no guia `docs/infra/fase-4.md` (seção 4b).
- O "ao vivo" tem até 1,5 s de atraso, e um run novo leva até 30 s para aparecer quando não havia run ativo.
- No sentido admin → Next não há tempo real: um título editado no admin leva até ~5 min para aparecer no site, pelo `revalidate = 300` do ISR (ADR 0007).
- Um `nx migrate` ou gerador futuro do `@nx/angular` pode recusar o workspace ou exigir a variável `NX_IGNORE_UNSUPPORTED_TS_SETUP`; se o Nx passar a suportar project references no Angular, ela sai.
- Os previews do admin na Vercel não falam com a API (o `CORS_ORIGINS` só aceita `https://admin.zerocast.dev`), como o login nos previews do site (ADR 0009).
- Criar ou trocar o token da Vercel é passo manual do Igor, no guia; perder o token só impede o próximo `apply`.
- Com o provider `vercel` no mesmo Terraform, todo `plan` ou `apply`, de qualquer fase, passa a exigir `VERCEL_API_TOKEN` na sessão (refresh do projeto e leitura do data source do domínio), mesmo quando a mudança não toca no admin.
