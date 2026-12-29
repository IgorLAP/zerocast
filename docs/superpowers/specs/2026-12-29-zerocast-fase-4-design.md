# zerocast — Fase 4: Design System, admin Angular e modo demonstração (documento de design)

- **Data:** 2026-12-29
- **Autor:** Igor Pedrosa (com Claude)
- **Status:** aprovado pelo Igor em 2026-12-29 (após revisão de construtor)
- **Base:** [spec geral](2026-12-07-zerocast-design.md) (§3.5, §3.5.1, §4.4, §6 item 4), [spec da fase 3](2026-12-17-zerocast-fase-3-design.md), [ADR 0012](../../adr/0012-demonstracao-do-pipeline-no-lugar-do-upload-aberto.md) e [backlog](../../backlog.md).

Convenção: itens marcados **[decisão do Claude]** são escolhas do construtor, não confirmadas explicitamente pelo Igor. O resto foi decidido pelo Igor na conversa de 2026-12-29.

---

## 1. Intenção e porquê

Comprovar no CV o que a spec geral promete e as fases 1 a 3 ainda não mostram: **Angular convivendo com Next num monorepo Nx** (micro-frontend com sessão e Design System compartilhados), um **RBAC de três níveis** visível nas duas pontas e a **operação de um sistema real** (custo medido, fila, trava) numa tela que um recrutador consegue abrir sozinho.

O Angular fica, mesmo sem o upload aberto: o Nx foi escolhido justamente para abrigar Next, Angular e NestJS no mesmo workspace, e tirar o Angular deixaria a arquitetura sem uma de suas razões. Para o painel não ser "um CRUD de 3 filmes em Angular", o conteúdo dele é a operação do pipeline e do custo zero, que é o que o projeto tem de mais forte.

### Critério de sucesso
Um recrutador com conta confirmada ativa o modo demonstração na página da conta, abre `admin.zerocast.dev` e, na primeira tela, entende o custo zero (consumo do mês por cota, estado da trava) e a fila de conversões. Em outra aba, dispara uma conversão em `zerocast.dev/pipeline` e a vê aparecer e avançar **ao vivo** na fila do admin. Os botões de escrita aparecem desabilitados com a dica do modo demonstração, e a API recusa a escrita mesmo se o front for adulterado. No GitHub: Design System com componentes usados pelos dois frameworks, testes do RBAC e as decisões em ADR.

## 2. Mudanças de escopo em relação à spec geral (decididas em 2026-12-29)

- **Sem aprovação de vídeos de usuários.** O upload aberto saiu (ADR 0012/0013), e com ele a lista de pendentes da spec geral §3.5.
- **Catálogo no admin: só metadados.** Sem envio de pôster ou legenda, que exigiriam upload. **[decisão do Claude]**
- **Comunicação entre os apps no sentido Next → admin.** A spec geral pedia que o Next refletisse ao vivo o que o admin muda. Como o recrutador fica em somente leitura, ele nunca conseguiria disparar isso. A demonstração do micro-frontend passa a ser: **a conversão iniciada no Next aparece ao vivo na fila do admin.** No sentido contrário, o Next só passa a mostrar o catálogo atualizado depois de uma edição, sem tempo real.
- **`BroadcastChannel` descartado:** não atravessa origens (`zerocast.dev` e `admin.zerocast.dev` são origens diferentes). O canal é a API, por polling.
- **Fase 4 entregue em dois PRs:** **4a** (Design System, toasts e backlog do Next) e **4b** (admin Angular, modo demonstração e endurecimento do cookie). **[decisão do Claude]**

## 3. Objetivos, não-objetivos e anti-objetivos

### Objetivos
1. Design System compartilhado: tokens e classes CSS para os primitivos, e Web Components para os componentes com comportamento, usados pelo Next e pelo Angular.
2. Toasts de erro no Next (e depois no admin), com um ponto único de tradução dos erros da API.
3. Itens de UI do backlog no Next (§4.3).
4. Painel admin em Angular, SPA estática em `admin.zerocast.dev`, com consumo, trava, fila e catálogo.
5. Modo admin demonstração self-service, somente leitura, com e-mails de outras contas mascarados.
6. Endurecimento de segurança do subdomínio novo e do cookie de sessão (§6).

### Não-objetivos
- Trava completa, e-mail ao admin e painel público de uso (fase 5).
- Fase de IA (RAG sobre legendas).
- Tempo real por SSE ou WebSocket.
- Gestão de contas no admin (listar, bloquear, apagar usuários).
- SSR do Angular.

### Anti-objetivos
- Qualquer custo de uso: o admin é estático e o polling só roda com run ativo.
- Escrita possível para `demo_admin` por qualquer caminho, mesmo com o front adulterado.
- Dado pessoal de outra conta trafegando sem máscara para quem não é `admin` (a máscara é aplicada na API, não na tela).
- Regressão de acessibilidade no Next ao migrar para o Design System.

## 4. Experiência

### 4.1 Ativação do modo demonstração (Next)
- Na página da conta (`/conta`), quem tem e-mail confirmado e papel `user` vê o botão **"Ver painel admin (modo demonstração)"**, com uma linha explicando que é somente leitura. Ao ativar, o papel vira `demo_admin` e a página mostra o link para `admin.zerocast.dev`.
- Quem já é `demo_admin` vê o link e o botão **"Sair do modo demonstração"**, que volta o papel para `user`. **[decisão do Claude]**
- O `admin` vê só o link.
- Sem e-mail confirmado, o botão aparece desabilitado com a explicação (o mesmo padrão da página do pipeline).

### 4.2 Painel admin (Angular)
Layout escolhido pelo Igor: **painel único com abas** (mockup B da conversa de 2026-12-29).

- **Topo:** marca "zerocast admin", e-mail da sessão e link de volta para o site. Para `demo_admin`, uma faixa fixa: "Modo demonstração: você vê tudo, mas não pode alterar nada."
- **Aba Visão geral** (primeira tela):
  - **Consumo do mês:** uma barra por métrica da guard (`lambdaRequests`, `lambdaGbSeconds`, `sqsRequests`, `r2StorageGb`, `r2ClassA`, `r2ClassB`) com o percentual do limite, destacando a partir de 80% (o limiar da trava), e a hora da última medição.
  - **Trava de custo:** estado (ligada/desligada), motivo e horário se ligada, falhas seguidas de medição, e o botão **"Liberar trava"** com confirmação.
  - **Fila agora:** quantos runs estão ativos e quantos foram criados hoje, com link para a aba Fila.
- **Aba Fila:** runs de todas as contas nas últimas 24 h, do mais novo para o mais antigo: conta (mascarada para `demo_admin`), clipe, status, qualidades concluídas (n/4), horário e motivo da falha. Atualiza ao vivo enquanto houver run ativo (§5.4). Escolher um run mostra o raio-x dele (os mesmos dados do raio-x do Next).
- **Aba Consumo:** o histórico do mês por métrica (os snapshots horários da guard), em gráfico simples de linha ou barras. **[decisão do Claude: forma do gráfico fica com o construtor, seguindo a skill de visualização]**
- **Aba Catálogo:** lista dos filmes e formulário de edição dos **campos editoriais**: título, sinopse, ano e duração. Caminhos (`posterPath`, `masterPath`), legendas e licença ficam fora do formulário: editados à mão, podem quebrar a reprodução, e vêm de `packages/catalog`. **[decisão do Claude]**
- **Modo demonstração:** todos os botões de escrita (liberar trava, salvar filme) aparecem **desabilitados**, com a dica "Ação disponível apenas para o administrador. Este é um modo demonstração."
- **Sem sessão ou sem papel:** sem sessão, o admin redireciona para o login do Next (`zerocast.dev/entrar`), que volta para o admin depois de entrar. Com papel `user`, mostra uma tela explicando como ativar o modo demonstração, com link para `/conta`. O admin não tem tela de login própria. Hoje o `/entrar` ignora `?next=` externo (com teste); ele passa a aceitar só a origem exata `https://admin.zerocast.dev` além dos caminhos internos, para não virar redirecionamento aberto. **[decisão do Claude]**

### 4.3 Next: toasts e backlog de UI
- **Toasts:** o cliente da API do Next ganha um ponto único que traduz `{ code, message }` em toast (`<zc-toaster>`). Erros de validação de formulário continuam inline (`role=alert`), como hoje; o toast é para falhas de ação sem campo associado. O `/auth/resend-confirmation` passa a responder erro quando o envio do e-mail falhar (hoje responde 202 e engole o erro), e o Next mostra o toast. O cadastro continua respondendo igual exista o e-mail ou não (proteção contra enumeração, spec geral §6 item 4).
- **Raio-x:** cronômetro correndo em cada qualidade em conversão e no tempo total, calculado no cliente a partir de `startedAt` e corrigido a cada resposta, sem inventar progresso que o worker não informa.
- **Texto da página `/pipeline`:** deixa explícito que é uma demonstração do funcionamento interno (fila, conversão paralela, montagem do master) e que os clipes são trechos curtos de propósito: seguros e baratos.
- **Virada do dia UTC:** a página busca `/pipeline/status` de novo em `visibilitychange`.
- **Clipes de vídeos fora do catálogo:** trocar os três clipes por trechos de outros filmes abertos (por exemplo, filmes da Blender com licença CC BY), para ficar claro que a conversão gera algo novo. O construtor sugere as fontes com a licença de cada uma, e **o Igor confere as licenças antes de publicar**. Exige gerar com `media:clip`, atualizar `demoClips` em `packages/catalog` e os pôsteres. **[decisão do Claude: incluído na 4a]**
  - **Contrato do clipe:** hoje todo clipe herda pôster e dados de um filme do catálogo (`clipOf()` em `packages/catalog`). O clipe passa a ter pôster, título, licença e crédito próprios. **[decisão do Claude]**
  - **Clipes antigos aposentados, não apagados:** os três clipes atuais saem da lista de conversão, mas continuam resolvíveis pelo `clipSlug`, para o histórico do Next, o raio-x e a fila do admin não quebrarem com runs antigos. **[decisão do Claude]**
  - **Atribuição CC BY visível:** título, autor e licença (com link) aparecem no cartão do clipe na `/pipeline` e no raio-x do run. **[decisão do Claude]**

### 4.4 Estados de carregamento (pedido do Igor em 2026-12-29, acrescentado à 4b)
- **Header sem salto:** hoje o menu da conta mostra "Entrar" enquanto o `GET /me` não responde e depois troca para "e-mail · Minha conta · Sair". Com a dica de sessão (`hasSessionHint()`), o menu mostra um skeleton com a largura aproximada do menu logado até a resposta; sem a dica, mostra "Entrar" direto, sem piscar. Se o `/me` falhar, volta a "Entrar", como hoje.
- **Spinner no lugar de "Carregando…":** na `/conta` e na `/pipeline` (e nas telas do admin que carregam dados). O texto continua para leitor de tela.
- Os dois são primitivos CSS do Design System (§5.1), sem Web Component: não têm comportamento.

## 5. Arquitetura

```
 zerocast.dev (Next, Vercel)            admin.zerocast.dev (Angular SPA estática, Vercel)
        │  fetch com credentials                 │  fetch com credentials
        └──────────────┬─────────────────────────┘
                       ▼
             api.zerocast.dev (NestJS na Lambda)  ── cookie zc_session só neste host
                       │
                 Postgres (Neon): users, pipeline_runs, usage_snapshots, cost_lock, films
```

### 5.1 Design System (`packages/design-system`)
- **Tokens:** os atuais (`tokens.css`, CSS custom properties) continuam a base.
- **Classes CSS dos primitivos (prefixo `zc-`):** botão, campo (rótulo, entrada, erro), tabela, aviso e layout básico. Na 4b, também `zc-skeleton` (bloco com brilho, `aria-hidden`) e `zc-spinner` (dentro de uma região `role="status"` com texto oculto "Carregando"); com `prefers-reduced-motion: reduce`, os dois param de animar (§4.4). O `globals.css` do Next migra para elas. O HTML continua nativo (`<button>`, `<label>`, `<input>`), para manter a acessibilidade e os formulários como estão.
- **Web Components em Lit**, só para componentes com comportamento usados pelos dois apps:
  - `<zc-toaster>`: região `aria-live`, fila de avisos, fechamento por tempo e por botão.
  - Indicador de status de conversão (status de um run ou de uma qualidade, com o cronômetro do §4.3), usado no raio-x do Next e na fila do admin.
  - `<zc-confirm>`: diálogo de confirmação (liberar trava), sobre `<dialog>` nativo.
- **Light DOM ou Shadow DOM:** fica com o construtor por componente, com uma regra: nada de formulário ou rótulo atravessando a fronteira do Shadow DOM. **[decisão do Claude]**
- **SSR do Next:** os Web Components só aparecem depois de uma ação ou em telas já renderizadas no cliente. Onde aparecerem no primeiro render, reservar espaço com `:not(:defined)` para não haver salto.
- **Integração:** React 19 consome custom elements direto; no Angular, `CUSTOM_ELEMENTS_SCHEMA` nos componentes que os usam.
- **Testes:** os Web Components são testados em navegador real (modo browser do Vitest), porque o jsdom tem suporte parcial. **[decisão do Claude]**

Abordagens consideradas (escolha do Igor: **híbrido**):

| Abordagem | Trade-off | Decisão |
|---|---|---|
| A. Só tokens e classes CSS; cada framework escreve seus wrappers | Barata e segura para SSR e formulários, mas o compartilhamento é só visual e o comportamento é escrito duas vezes | descartada como solução única; vale para os primitivos |
| B. Tudo em Web Components | História de micro-frontend mais forte, mas flash no SSR do Next, formulário e acessibilidade difíceis com Shadow DOM e testes parciais no jsdom | descartada como solução única; vale para os componentes com comportamento |
| C. Uma biblioteca por framework, só tokens em comum | Mais idiomática, mas duplica tudo e quase anula o Design System compartilhado | descartada |
| **Híbrido: A para primitivos, B para componentes com comportamento** | O mesmo `<zc-toaster>` roda nos dois frameworks, sem brigar com SSR nem com formulário | **escolhida** |

### 5.2 App admin (`apps/admin`)
- Angular (versão atual suportada pelo plugin `@nx/angular` do workspace), SPA estática (`ng build`), sem SSR. **[decisão do Claude]**
- Hospedagem: segundo projeto na Vercel Hobby, apontado para `apps/admin`, domínio `admin.zerocast.dev`, **criado pelo Terraform** (§6.4). Custo zero: arquivos estáticos não consomem função.
- Cliente da API com `credentials: 'include'`, guard de rota que consulta `GET /me` e decide entre painel, tela "ative o modo demonstração" e redirecionamento para o login.
- O papel vem sempre da API; o front só usa para habilitar ou desabilitar botões.

### 5.3 API: rotas novas
Todas exigem sessão e papel `admin` ou `demo_admin` (`RolesGuard`), inclusive as de leitura.

| Rota | Quem | O que faz |
|---|---|---|
| `POST /me/demo-admin` | `user` com e-mail confirmado | Papel `user` → `demo_admin`. Recusa sem e-mail confirmado (403 `email_not_confirmed`). Para `admin`, não muda nada. |
| `DELETE /me/demo-admin` | `demo_admin` | Papel `demo_admin` → `user`. |
| `GET /admin/overview` | `admin`, `demo_admin` | Consumo mais recente por métrica (valor, limite, percentual, horário), estado da trava e contagem de runs ativos e de hoje. |
| `GET /admin/usage` | `admin`, `demo_admin` | Snapshots do mês corrente por métrica, para o gráfico. |
| `GET /admin/runs` | `admin`, `demo_admin` | Runs de todas as contas nas últimas 24 h (no máximo 50), no formato do raio-x mais o e-mail da conta. |
| `GET /admin/runs/:id` | `admin`, `demo_admin` | Um run de qualquer conta, no formato do raio-x. |

- **Máscara de e-mail na API:** para `demo_admin`, o e-mail de outras contas sai mascarado (`r*****@gmail.com`: primeira letra do usuário, asteriscos, domínio inteiro); o próprio e-mail sai inteiro. Para `admin`, tudo inteiro. Teste garante que o e-mail completo nunca sai na resposta para `demo_admin`.
- **Escrita continua só do `admin`:** `POST /admin/cost-lock/release`, `POST /films` e `PATCH /films/:slug` já recusam `demo_admin` com 403. Os testes passam a cobrir também as rotas novas.
- A troca de papel encerra as outras sessões? Não: o papel é lido do banco a cada requisição (`SessionsService.resolve`), então a mudança vale na hora para todas as sessões da conta.
- **Seed:** hoje o seed de cada deploy desfaz as edições do admin nos 3 filmes. Passa a inserir filmes novos inteiros e, nos existentes, **preservar os campos editoriais** (título, sinopse, ano, duração) e continuar sincronizando os técnicos (caminhos, legendas, licença), para correções em `packages/catalog` seguirem chegando à produção. **[decisão do Claude]**

### 5.4 Ao vivo no admin
- A aba Fila e o bloco "Fila agora" fazem polling de `GET /admin/runs` a cada 1,5 s (o mesmo intervalo do raio-x) **só enquanto houver run ativo e a aba do navegador estiver visível**; sem run ativo, a lista é buscada de novo a cada 30 s com a aba visível, para pegar runs novos. **[decisão do Claude: os 30 s]**
- Custo: o polling consome requisições da Lambda da API. Com o limite de 20 runs por dia e o polling só com a aba visível, fica muito abaixo da cota de 1 milhão de requisições por mês. O construtor confere a conta e registra no guia.

## 6. Segurança (pedido do Igor em 2026-12-29)

O nome `admin.` fica (decisão do Igor). Esconder o nome não protege, porque todo certificado HTTPS é publicado nos logs de Certificate Transparency. A proteção vem de:

1. **Autorização sempre na API.** A SPA estática não tem segredo nem dado; quem baixa o JS ou adultera as respostas no próprio navegador não ganha acesso, porque toda rota confere sessão e papel no servidor. A máscara de e-mail também é aplicada na API (§5.3).
2. **Cookie de sessão só no host da API.** Hoje o `zc_session` é criado com `Domain=zerocast.dev` e vai em toda requisição para qualquer subdomínio (`media.`, o Next, o futuro `admin.`), embora só a API o leia. Passa a ser criado **sem `Domain`**, valendo só para `api.zerocast.dev`. O `zc_logged` (dica legível por JS) continua no domínio pai, para o Next e o admin enxergarem. Funciona porque os fronts chamam a API com `credentials: 'include'` e os três hosts são o mesmo site para o `SameSite=Lax`.
   - **Transição:** ao criar ou renovar a sessão, e no logout, a API também apaga o `zc_session` antigo com domínio pai (mesmo nome, `Domain=zerocast.dev`, validade zero), para o navegador não ficar com dois cookies de mesmo nome. No pior caso, alguém precisa entrar de novo.
   - **Configuração:** o `COOKIE_DOMAIN` passa a valer só para o `zc_logged` (e para apagar o cookie antigo). O construtor ajusta nomes e o `.env.example` (regra de env por app).
3. **CSRF:** a API já barra `POST` sem `Origin` permitido; `https://admin.zerocast.dev` entra em `CORS_ORIGINS`.
4. **Subdomain takeover:** o projeto do admin na Vercel, o domínio `admin.zerocast.dev` e o registro DNS no Cloudflare são recursos do **mesmo Terraform** (provider `vercel`), então nascem e morrem juntos e o DNS nunca sobra apontando para um projeto apagado (decisão do Igor). O projeto do site (`zerocast.dev`) continua fora do Terraform, sem migração.
5. **Cabeçalhos do admin (Vercel):** Content-Security-Policy restrita (`script-src 'self'`; `style-src 'self' 'unsafe-inline'`, porque o Angular injeta os estilos dos componentes em `<style>` e uma SPA estática não gera nonce por requisição; `connect-src` só para `api.zerocast.dev`) **[decisão do Claude: `'unsafe-inline'` só em estilos; scripts continuam estritos]**, `frame-ancestors 'none'`, `Referrer-Policy` e `X-Content-Type-Options`. O Angular já escapa o conteúdo por padrão; não usar `bypassSecurityTrust*`.

## 7. Infraestrutura e deploy
- **4a:** só código no Next e no Design System, deploy normal da Vercel. Os clipes novos sobem para o R2 com a CLI.
- **4b:** projeto do admin na Vercel, domínio e DNS (Cloudflare) pelo Terraform, com o provider `vercel` e um token da Vercel guardado como segredo (SSM e CI, no padrão dos tokens existentes); `CORS_ORIGINS` e variáveis do cookie na Lambda da API pelo Terraform. Passos em painéis (criar o token, primeiro apply) são do Igor, num guia `docs/infra/fase-4.md` no padrão dos guias anteriores, incluindo a ordem (API com o cookie novo e o CORS antes do admin no ar).
- Nx: `apps/admin` entra no CI (lint, testes, build) como os outros projetos.

## 8. ADRs desta fase
- **Design System híbrido:** classes CSS para primitivos e Web Components (Lit) para componentes com comportamento.
- **Admin como SPA estática e canal Next → admin por polling** (sem `BroadcastChannel`, SSE ou WebSocket).
- **Cookie de sessão só no host da API.**

## 9. Testes
- **Design System:** Web Components testados em navegador real (render, `aria-live` do toast, fila, fechamento, foco do diálogo).
- **API:** e2e das rotas novas (papéis, 401/403, máscara de e-mail, troca de papel, seed sem sobrescrever) e do cookie (sem `Domain` no `zc_session`, apaga o antigo, logout).
- **Next:** componentes da página da conta (ativar/sair do modo demonstração), toasts e cronômetro do raio-x, menu da conta com skeleton (com dica de sessão não mostra "Entrar" antes do `/me`) e spinner nos carregamentos; o e2e do Cypress continua passando.
- **Admin:** componentes e guard de rota (papéis, redirecionamento, botões desabilitados para `demo_admin`); e2e do Cypress cobrindo: ativar o modo demonstração no Next, abrir o admin, ver os botões desabilitados e ver um run disparado no Next aparecer na fila.
- Cobertura mínima de 80%, como no resto do monorepo.

## 10. Fica com o construtor
- Forma do gráfico de consumo e detalhes visuais do painel, seguindo os tokens e o mockup B.
- Light DOM ou Shadow DOM por Web Component, respeitando a regra do §5.1.
- Nomes de rotas internas do Angular e estrutura de pastas do `apps/admin`.
- Quais filmes abertos sugerir para os clipes novos (com a licença de cada um, para o Igor conferir).
