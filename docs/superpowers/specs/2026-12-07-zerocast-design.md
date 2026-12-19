# zerocast — Documento de design

> Streaming de vídeo com entrega adaptativa, conversão assíncrona e custo de infraestrutura zero, por design.

- **Data:** 2026-12-07
- **Autor:** Igor Pedrosa (com Claude)
- **Status:** revisado (leitura por um revisor independente), aguardando aprovação do Igor

> **Mudança de rumo em 2026-12-09:** o upload aberto a usuários cadastrados (§3.4 e partes de §2, §3.1, §3.5, §4.3 e §7) foi substituído por uma **demonstração do pipeline** com clipes já armazenados, e as contas passam a servir a "continuar assistindo" e "minha lista". A nova ordem das fases e o desenho da fase 2 estão em [2026-12-09-zerocast-fase-2-design.md](2026-12-09-zerocast-fase-2-design.md) (§1). Onde houver conflito, vale o documento mais novo.

Convenção deste documento: itens marcados **[decisão do Claude]** foram escolhas minhas durante o design, não confirmadas explicitamente pelo Igor — revisar. O resto foi decidido pelo Igor na conversa.

---

## 1. Intenção e porquê

O zerocast é um **projeto de portfólio** para o currículo de Desenvolvedor Full Stack do Igor. Ele existe para **comprovar na prática o que o CV afirma**, substituindo dois projetos antigos de estudo (Music Stream e Brazilian Film Vote) que hoje enfraquecem o currículo.

O tema espelha a experiência mais forte do Igor (Devvo): plataforma de vídeo sob demanda com permissionamento, CDN e baixa latência. O projeto precisa demonstrar, de forma verificável por um recrutador/tech lead:

- vídeo real hospedado em cloud, entregue de forma performática, adaptativa e **sob demanda** (só baixa o trecho que vai tocar, sem overload de dados);
- o caminho do upload até o vídeo pronto (fila, processamento assíncrono, status);
- back-end próprio (API + banco modelado), não só BaaS;
- AWS na prática (o Igor pretende tirar certificação AWS);
- disciplina de custo: **R$ 0 de gasto**, garantido por uma trava automática;
- qualidade: testes com meta de cobertura, CI/CD, acessibilidade, Design System, segurança;
- Spec-Driven Development com IA (as specs vivem no repositório);
- Angular ainda no repertório (micro-frontend), sem parecer forçado.

### Critério de sucesso

Um recrutador consegue, em poucos minutos: assistir a um filme com troca de qualidade fluida; criar conta, enviar um vídeo curto e ver o status ao vivo até ele tocar; ver o painel público de uso/custo; e, no GitHub, encontrar specs, testes com cobertura ≥ 80%, CI verde e um README que explica a arquitetura.

---

## 2. Objetivos, não-objetivos e anti-objetivos

### Objetivos
1. Streaming HLS adaptativo de filmes livres (Blender Foundation).
2. Upload por usuários cadastrados → fila → conversão HLS → status ao vivo → reprodução privada.
3. Painel admin em Angular (micro-frontend) que compartilha sessão e Design System com o app Next.
4. Trava de custo em dois níveis + aviso no front + painel público de uso.
5. Qualidade de engenharia visível (testes, CI/CD, a11y, segurança, specs).

### Não-objetivos
- Não é um produto com usuários reais nem um "YouTube aberto": não há catálogo público de conteúdo de terceiros.
- Sem monetização, pagamentos, recomendações, comentários, likes ou busca avançada.
- Sem live streaming (apenas VOD).
- Sem DRM (URLs assinadas/tokens bastam).
- Sem app mobile nativo.

### Anti-objetivos (falha mesmo que funcione)
- **Gerar qualquer cobrança.** Um centavo cobrado é falha do projeto.
- Micro-frontend que pareça enfeite, sem motivo de produto.
- Visitante anônimo conseguir publicar conteúdo, ou conteúdo de usuário aparecer publicamente sem aprovação do admin.
- Parecer projeto de estudo/tutorial (README genérico, sem testes, sem decisões registradas).
- Recrutador abrir o site e ele estar fora do ar ou levar um minuto para responder sem explicação.

---

## 3. Produto

### 3.1 Papéis
| Papel | Pode |
|---|---|
| **Visitante** (sem conta) | Navegar e assistir ao catálogo público; ver o painel de uso. |
| **Usuário cadastrado** (ex.: recrutador) | Tudo do visitante + enviar vídeos e assistir aos **próprios** vídeos (privados). Pode ativar sozinho o modo admin demonstração. |
| **Admin demonstração** | Tudo do usuário cadastrado + ver o painel admin inteiro, **somente leitura** (ver §3.5.1). |
| **Admin** (Igor) | Tudo + painel admin: gerenciar catálogo, aprovar vídeos de usuários para o catálogo público, ver fila de conversão, ver uso de cota, liberar a trava de custo. |

- Cadastro com **confirmação de e-mail** obrigatória antes de enviar vídeos.
- Existe um único admin, criado por seed/variável de ambiente **[decisão do Claude]**.

### 3.2 Catálogo
- Conteúdo inicial: filmes abertos da Blender Foundation — *Big Buck Bunny*, *Sintel*, *Tears of Steel* (licença Creative Commons; atribuição exibida na página de cada filme).
- Cada filme: título, sinopse, duração, poster, legendas oficiais (quando existirem) e créditos/licença.
- Página de catálogo + página do filme com player.

### 3.3 Player e entrega
- HLS com **múltiplas qualidades** (ladder sugerida **[decisão do Claude]**: 1080p, 720p, 480p, 360p; segmentos de ~4–6 s).
- O player baixa apenas os segmentos necessários e troca de qualidade conforme a banda (ABR).
- Legendas WebVTT selecionáveis.
- Acessível por teclado, com rótulos ARIA e foco visível.
- Filmes do catálogo: públicos. Vídeos de usuário: acesso só do dono (e do admin) via token/URL assinada de curta duração.

### 3.4 Upload (usuário cadastrado)
Regras (todas confirmadas pelo Igor):
- Vídeo enviado fica **privado** — só o dono assiste. Vai ao catálogo público apenas se o admin aprovar.
- Limite por envio: **até 100 MB e 2 minutos**.
- Cota: **3 vídeos por conta**.
- **Expiração automática** dos vídeos de usuário após **7 dias** (arquivos e registro).
- Status ao vivo na tela: `enviando → na fila → convertendo (por qualidade) → pronto` / `falhou` (com motivo).
- Upload direto do navegador para o storage via URL pré-assinada (o arquivo não passa pela API).
- Validação de tipo/duração no front **e** no back (o worker rejeita o que violar os limites).
- Proteção contra abuso do cadastro aberto **[decisão do Claude]**: captcha Cloudflare Turnstile (gratuito) no cadastro e no upload, e **cota global** de uploads por dia (ex.: 20/dia somando todas as contas), além da cota por conta. Objetivo: nenhum ator sozinho consegue disparar a trava de custo e bloquear o upload para o recrutador.

### 3.5 Painel admin (Angular)
- Lista de vídeos de usuários pendentes → aprovar para o catálogo / remover.
- CRUD do catálogo (metadados, poster, legendas).
- Fila de conversão (jobs, status, erros, retentativa).
- Uso de cota em detalhe e **botão de liberar a trava** (ver §5).
- Ao aprovar/alterar no admin, o catálogo do app Next reflete a mudança sem recarregar manualmente (ver §4.4).

### 3.5.1 Modo admin demonstração (Igor)
Para o recrutador conhecer o painel admin sem depender do Igor e sem poder causar dano:
- **Ativação self-service:** botão "Ver painel admin (modo demonstração)" na área do usuário cadastrado (com e-mail confirmado). Não requer aprovação do Igor.
- **Somente leitura:** vê o painel Angular inteiro com dados reais (fila, pendentes, uso de cota, estado da trava). Botões de ação aparecem **desabilitados**, com dica: "Ação disponível apenas para o administrador. Este é um modo demonstração".
- **Mascaramento de dados pessoais** de outros usuários (ex.: `r*****@gmail.com`), por LGPD **[decisão do Claude]**. O próprio usuário vê seus dados normalmente.
- **Bloqueio garantido na API**, não só na interface: toda rota de escrita do admin rejeita esse papel.
- Isso compõe um **RBAC de três níveis** (usuário, admin demonstração, admin) aplicado no front e no back — ponto a destacar no README.

### 3.6 Painel público de uso **[decisão do Claude, aceita pelo Igor]**
Página pública com barras de uso do mês (armazenamento, operações de leitura/escrita, invocações de processamento) versus o limite gratuito, custo do mês (R$ 0,00) e estado da trava.

---

## 4. Arquitetura

### 4.1 Visão geral

```
                ┌───────────────────────── Cloudflare ─────────────────────────┐
 Navegador ───► │  App Next.js (público + área do usuário)                     │
     │          │  Admin Angular (micro-frontend)                              │
     │          │  CDN/cache  ──►  R2 (HLS dos filmes e dos uploads)           │
     │          │  Cron de custo (agendado)                                    │
     │          └──────────────────────────────────────────────────────────────┘
     │ API (REST)
     ▼
  API NestJS ──► PostgreSQL
     │  ▲
     │  └──── callbacks de status do worker
     ▼
  AWS: SQS (fila de jobs) ──► Lambda worker (FFmpeg → HLS) ──► grava no R2
```

### 4.2 Decisões de stack (Igor)
- **Front público:** Next.js + TypeScript.
- **Admin:** Angular + TypeScript.
- **API:** NestJS + TypeScript.
- **Banco:** PostgreSQL.
- **Armazenamento e entrega de vídeo:** Cloudflare R2 + cache do Cloudflare.
- **Processamento:** AWS SQS + AWS Lambda (FFmpeg).
- **CI/CD:** GitHub Actions.

### 4.3 Fluxos

**Reprodução (catálogo):** página do filme → player pede o manifesto `.m3u8` → manifesto e segmentos servidos via cache do Cloudflare a partir do R2. A maioria das requisições deve ser cache hit (não consome operações do R2).

**Upload → pronto:**

> **Substituído na fase 3 (2026-12-17):** não há upload; o pipeline converte só clipes de demonstração já armazenados no R2, a API invoca o worker de forma assíncrona (o SQS fica só como DLQ) e o worker grava o progresso direto no Postgres. O fluxo vigente está na [spec da fase 3](2026-12-17-zerocast-fase-3-design.md) (§2 e §5) e nos ADRs 0013 a 0016.

1. Usuário pede upload → API valida cota/trava, cria registro `video` (`status=awaiting_upload`) e devolve URL pré-assinada do R2.
2. Navegador envia o arquivo direto ao R2 (pasta de originais).
3. Front confirma o upload à API → API publica job no **SQS**, `status=queued`.
4. **Lambda** consome o job: baixa o original do R2, valida duração/tamanho, roda FFmpeg gerando o ladder HLS, envia segmentos e manifestos ao R2, apaga o original **[decisão do Claude]**, e reporta progresso/resultado à API.
5. Front acompanha o status ao vivo (SSE ou polling — **a critério de quem implementar**).
6. Falhas: retentativas via SQS + dead-letter queue; após esgotar, `status=failed` com motivo.

**Expiração:** job agendado diário remove vídeos de usuário com mais de 7 dias (R2 + banco). Vídeos aprovados para o catálogo pelo admin **não expiram** **[decisão do Claude]**.

### 4.3.1 Domínio (Igor)
- O projeto usa um **domínio próprio** gerenciado no Cloudflare (nome exato a definir pelo Igor; ex.: `zerocast.dev`). É a **única exceção aceita** ao custo zero: gasto fixo anual de registro, não de uso.
- Subdomínios sugeridos **[decisão do Claude]**: app Next na raiz ou `www`, `admin.` (Angular), `api.` (NestJS), `media.` (R2 com cache do Cloudflare) — ex.: `admin.zerocast.dev`. São subdomínios do **mesmo** domínio, sem custo adicional (registros DNS e certificado Universal SSL gratuitos no Cloudflare). Manter subdomínios de **um nível só**: níveis mais profundos (ex.: `v1.api.zerocast.dev`) exigiriam certificado pago.
- Motivos: o cache do Cloudflare na frente do R2 exige domínio próprio (`r2.dev` tem limite de taxa e não usa cache), e a sessão compartilhada entre Next e Angular pode usar cookie no domínio pai.

### 4.4 Micro-frontend (Next ↔ Angular)
- Dois apps separados (split vertical): Next serve o site público e a área do usuário; Angular serve o admin.
- **Compartilham:** sessão de login (mesmo mecanismo de autenticação da API), Design System (tokens + componentes base) e um canal de eventos.
- **Comunicação:** quando o admin aprova/altera conteúdo, o app Next reflete a mudança (ex.: catálogo atualiza sozinho). O mecanismo (eventos do servidor via API, BroadcastChannel entre abas do mesmo domínio, etc.) fica **a critério de quem implementar**, desde que seja demonstrável.
- O Design System é um pacote do monorepo consumido pelos dois apps; tokens em CSS custom properties para funcionar igual em React e Angular **[decisão do Claude]**.

### 4.5 Repositório
- Monorepo único no GitHub, público **[decisão do Claude]**, gerenciado com **Nx** (Igor) — suporte oficial a Angular, Next.js e NestJS no mesmo workspace e execução de tarefas só nos projetos afetados.
- Pastas sugeridas: `apps/web` (Next), `apps/admin` (Angular), `apps/api` (NestJS), `apps/worker` (Lambda), `packages/design-system`, `packages/contracts` (tipos/DTOs compartilhados), `docs/` (specs, ADRs).

---

## 5. Custo zero e trava

### 5.1 Restrição dura
**Nada pode gerar cobrança de uso.** Qualquer serviço escolhido por quem implementar precisa ter cota gratuita **permanente** (não trial que expira) suficiente para o uso de portfólio, e preferencialmente sem cobrança de excedente. Única exceção aceita pelo Igor: o registro anual do domínio (§4.3.1).

O portfólio precisa ficar no ar **indefinidamente** — trials que expiram não servem.

**Conta AWS (Igor):** será usada a conta AWS **já existente** do Igor (anterior às mudanças de 2025 → regras legadas; as cotas *always free* de Lambda e SQS se mantêm). Verificado pelo Igor em 2026-12-07: a página Free Tier mostra ofertas no formato legado (*always free*), sem aviso de plano Free nem créditos, e a fatura está em US$ 0,00. Lambda e SQS aparecerão na página quando começarem a ser usados — conferir na fase 3.

### 5.2 Cotas pesquisadas (2026-12-07, fontes oficiais)
| Serviço | Cota gratuita relevante | Observação |
|---|---|---|
| Cloudflare R2 | 10 GB-mês, 1 M operações classe A (escrita), 10 M classe B (leitura), **egress grátis** | Excedente é cobrado; arredonda para cima. |
| AWS Lambda | 1 M requisições + 400.000 GB-s/mês (always free) | Vale em plano Free e Paid. Armazenamento efêmero acima de 512 MB é cobrado. |
| AWS SQS | 1 M requisições/mês (always free) | Cada 64 KB conta como 1 requisição. |
| AWS (conta nova) | Plano Free: sem cobrança, mas **expira em 6 meses**; plano Paid: cobra o que exceder créditos/always free | Não se aplica: será usada a conta existente do Igor (§5.1). |
| AWS S3 | Sem cota permanente para contas novas | **Não usar S3** — uploads vão direto ao R2. |
| Neon (PostgreSQL) | 1 GB por projeto, 100 CU-h/mês, 5 GB transferência; **não cobra excedente no Free** (bloqueia escrita) | Candidato. |
| Render (API) | 750 h/mês, mas **hiberna** quando ocioso (cold start 30–60 s); Postgres grátis expira em 30 dias | Hibernação conflita com anti-objetivo de site lento. |

Estimativa de armazenamento: 3 filmes Blender em 4 qualidades ≈ 2,5–3 GB **[estimativa do Claude]**, bem abaixo de 10 GB; vídeos de usuários são pequenos e expiram.

Ainda a definir por quem implementar, respeitando §5.1: hospedagem do app Next, do admin Angular, da API NestJS e serviço de e-mail transacional (confirmação de cadastro e alertas). Sugestões a avaliar **[decisão do Claude, não pesquisadas a fundo]**: Next e Angular em Cloudflare Pages/Workers ou Vercel Hobby; API NestJS em AWS Lambda com Function URL (sem API Gateway, que não tem cota permanente) ou outro host sem hibernação.

### 5.3 Trava em dois níveis (confirmado pelo Igor)
| Nível | Gatilho | Efeito |
|---|---|---|
| 1 | Qualquer métrica ≥ **80%** do limite gratuito do mês | **Upload bloqueado**. Aviso no front. E-mail ao admin. Vídeos continuam tocando. |
| 2 | Leituras do R2 ≥ **95%** do limite do mês | **Reprodução também pausada** até a virada do mês (ou liberação manual). Aviso equivalente no front. |

- **Medição:** tarefa agendada (≈ de hora em hora) consulta a API de métricas do Cloudflare (armazenamento e operações do R2) e as métricas/billing da AWS; grava o snapshot no banco (alimenta o painel público).
- **AWS — trava própria [decisão do Claude]:** o AWS Budgets bloqueia com atraso e não segura Lambda/SQS de forma confiável, então ele é só a **segunda linha** (alerta + *Budget Action* em valor muito baixo, ex.: US$ 0,50). A **primeira linha** é a nossa trava: ao atingir o nível 1, ela desliga diretamente o processamento (ex.: desativa o *event source mapping* SQS→Lambda e/ou zera a concorrência reservada do worker), usando métricas do CloudWatch de invocações e GB-s, que chegam bem antes do billing.
- **Como o nível 2 pausa a reprodução [decisão do Claude]:** a trava atua só nos **manifestos HLS** (`.m3u8`) — uma requisição por sessão de reprodução —, por exemplo com um Worker/regra na frente dos manifestos. Os segmentos continuam servidos direto do cache. Assim não há camada extra no caminho de cada segmento nem consumo relevante da cota de Workers. Isso afeta a arquitetura de entrega já na **fase 1**: manifestos e segmentos devem ter caminhos/regras de cache distinguíveis.
- **Atraso das métricas:** os números chegam com horas de atraso, por isso os gatilhos ficam bem abaixo de 100%.
- **Liberação (Igor):** o **nível 1 (upload)** só é desfeito **manualmente pelo admin** (botão no painel Angular), após revisão — inclusive após a virada do mês. O **nível 2 (reprodução)** se libera **automaticamente na virada do mês**, quando as cotas zeram, para o site nunca ficar fora do ar por esquecimento.
- **Fail-safe:** se a medição falhar repetidamente (API de métricas fora), o sistema trava o upload por precaução **[decisão do Claude]**.

### 5.4 Aviso no front (texto base, aprovado pelo Igor)
> **Envio de vídeos pausado**
> Este é um projeto de portfólio que roda 100% dentro das cotas gratuitas de cloud. Para garantir custo zero, o envio de novos vídeos é pausado automaticamente quando o uso mensal chega perto do limite. Os vídeos publicados continuam disponíveis normalmente.

(Nível 2 usa texto equivalente informando que a reprodução também está pausada.)

---

## 6. Qualidade de engenharia

- **Testes:** meta de **≥ 80% de cobertura** (régua herdada da Justa). Unitários e de integração na API e no worker; componentes nos fronts; **E2E (Cypress)** cobrindo cadastro → upload → status → assistir, e o fluxo de aprovação no admin. Badge de cobertura no README.
- **CI/CD (GitHub Actions):** lint, type-check, testes e cobertura em todo PR; deploy automático na `main`.
- **Acessibilidade:** player e navegação por teclado, legendas, contraste, rótulos; checagem automatizada de a11y no CI **[decisão do Claude]**.
- **Segurança:** RBAC (usuário / admin demonstração / admin) aplicado na API e refletido nos fronts, com testes cobrindo que o admin demonstração não consegue escrever; URLs assinadas de curta duração para conteúdo privado; CORS restrito às origens dos dois apps; sanitização de títulos/descrições de usuários (prevenção de XSS); rate limiting em cadastro/upload; segredos fora do repositório.
- **Spec-Driven Development:** este documento e as specs de cada fase versionados em `docs/`; decisões arquiteturais em ADRs.
- **README:** pitch em uma frase, diagrama de arquitetura, link do site, o porquê do custo zero, como rodar localmente, decisões e trade-offs.

---

## 7. Fases de entrega

1. **Streaming:** catálogo com os filmes Blender convertidos para HLS (conversão inicial pode ser feita localmente com FFmpeg e enviada ao R2), player adaptativo com legendas, deploy do app Next. *Já é demonstrável sozinho.*
2. **API + contas:** NestJS + PostgreSQL, cadastro com confirmação de e-mail, login, catálogo servido pela API.
3. **Upload e conversão:** URL pré-assinada, SQS, Lambda FFmpeg, status ao vivo, cotas, expiração. *(Redefinida em 2026-12-17: demonstração do pipeline com clipes já armazenados e trava mínima de custo, sem upload nem ingestão do catálogo pela Lambda; ver a [spec da fase 3](2026-12-17-zerocast-fase-3-design.md).)*
4. **Admin Angular + Design System compartilhado:** aprovação, fila, catálogo, comunicação com o Next. Inclui **tratamento de erros no front com toasts** (pedido do Igor em 2026-12-13, depois de um e-mail de confirmação recusado pelo Resend passar sem aviso): componente de toast no Design System e um ponto único no cliente da API que traduz `{ code, message }` em aviso. Restrição: o cadastro **continua** respondendo igual exista o e-mail ou não (§ proteção contra enumeração), então a falha de envio só pode aparecer no **reenvio** autenticado (`/auth/resend-confirmation`), que hoje engole o erro e responde 202 — passar a responder com erro quando o envio falhar. Se a fase 3 precisar de aviso de erro antes (upload, status), o toast é antecipado para ela.
5. **Trava de custo + painel público de uso + AWS Budgets.**

Testes, CI e a11y acompanham cada fase, não ficam para o fim.

**Marco "entra no CV" (Igor):** fases **1 a 3** concluídas, sem prazo fixo. O upload só é aberto a usuários cadastrados depois que a **trava mínima** (medição + nível 1 + desligamento do processamento na AWS + aviso no front) estiver ativa — essa parte da fase 5 é antecipada para dentro da fase 3. Até lá, o upload fica restrito ao admin. Admin Angular, painel público de uso e o restante da trava vêm em seguida.

---

## 8. O que fica a critério de quem implementar

- Bibliotecas de UI, player HLS, ORM, estratégia de auth (respeitando sessão compartilhada entre os dois apps).
- Mecanismo de status ao vivo (SSE, WebSocket, polling).
- Mecanismo de comunicação Next ↔ Angular (§4.4).
- Hospedagens ainda não definidas (§5.2), desde que cumpram §5.1.
- Parâmetros finos do FFmpeg e do ladder HLS.
