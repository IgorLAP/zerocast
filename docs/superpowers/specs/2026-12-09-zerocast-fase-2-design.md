# zerocast — Fase 2: API e contas (documento de design)

- **Data:** 2026-12-09
- **Autor:** Igor Pedrosa (com Claude)
- **Status:** aprovado pelo Igor em 2026-12-09 (após revisão independente)
- **Base:** [spec geral](2026-12-07-zerocast-design.md) e fase 1 no ar (https://zerocast.dev)

Convenção: itens marcados **[decisão do Claude]** foram escolhas minhas como construtor, não confirmadas explicitamente pelo Igor. O resto foi decidido pelo Igor na conversa de 2026-12-09.

---

## 1. Mudança de rumo do produto (decidida em 2026-12-09)

A ideia original do Igor era um **streaming**, não um "YouTube aberto". O upload por qualquer usuário cadastrado (spec geral §3.4) foi avaliado como excesso de engenharia e risco: captcha, cotas por conta, expiração, moderação, responsabilidade por conteúdo de terceiros no domínio, e um estranho podendo esgotar a cota.

**Novo rumo:**
- **Sai:** upload de arquivos por usuários, limite de 100 MB/2 min, cota de 3 vídeos por conta, expiração de 7 dias, aprovação de vídeos de usuários para o catálogo, captcha no upload.
- **Fica:** o pipeline de conversão (SQS → Lambda FFmpeg → R2). Ele é usado pelo **admin** para adicionar filmes ao catálogo.
- **Entra (fase 3):** botão **"Ver o pipeline em ação"** para o usuário logado. Ele escolhe um **clipe curto já armazenado no R2** (recortado dos filmes da Blender), dispara a conversão e acompanha o status ao vivo até tocar o resultado. Limites: uma conversão por vez por conta, cota global por dia (ex.: 20) e apagamento automático do resultado após algumas horas. O recrutador vê o pipeline ao vivo sem depender de o Igor estar online, e sem conteúdo de terceiros.
- **Contas passam a servir a:** "continuar assistindo" e "minha lista" (fase 2), a demonstração do pipeline (fase 3) e o modo admin demonstração (fase 4).

A spec geral recebe uma nota apontando para esta seção; as seções afetadas (§2, §3.1, §3.4, §3.5, §4.3, §7) passam a ser lidas à luz dela.

### Nova ordem das fases
1. Streaming — **feita**.
2. **API e contas** (este documento): NestJS + PostgreSQL, cadastro com confirmação de e-mail, login, catálogo servido pela API, "continuar assistindo", "minha lista", infraestrutura AWS como código.
3. Pipeline: SQS + Lambda FFmpeg, ingestão de filmes pelo admin (via CLI/API até o Angular existir), demonstração ao vivo para o usuário logado, trava mínima de custo. *(Revisto em 2026-12-17: a ingestão de filmes sai da fase 3 e continua pela CLI local, e o SQS deixa de ser o gatilho do worker e fica só como DLQ; ver a [spec da fase 3](2026-12-17-zerocast-fase-3-design.md), §2.)*
4. Admin Angular + Design System compartilhado + modo admin demonstração.
5. Restante da trava de custo + painel público de uso + AWS Budgets.

---

## 2. Intenção e porquê

Comprovar no CV o **back-end próprio** (API + banco modelado + autenticação), **AWS na prática** e **infraestrutura como código**, sem quebrar o que já está no ar. As certificações-alvo do Igor são **AWS Cloud Practitioner** e **AWS Developer Associate**; o Terraform foi escolhido pelo peso no mercado.

### Critério de sucesso
Um recrutador consegue: criar conta, receber e confirmar o e-mail, entrar, assistir a um filme, sair e voltar mais tarde para **continuar do ponto onde parou**, e montar a própria **lista**. No GitHub: API com testes (≥ 80%), infraestrutura em Terraform versionada, deploy pelo GitHub Actions sem chave fixa, ADRs das decisões desta fase.

## 3. Objetivos, não-objetivos e anti-objetivos

### Objetivos
1. API NestJS em AWS Lambda, servida em `api.zerocast.dev` via CloudFront.
2. PostgreSQL (Neon) com o catálogo, usuários, sessões, progresso e lista.
3. Cadastro com confirmação de e-mail, login, logout, sessão compartilhável entre subdomínios.
4. Catálogo servido pela API, sem deixar o site dependente da API estar no ar.
5. "Continuar assistindo" e "minha lista" para usuários logados.
6. RBAC de três papéis já modelado (usuário, admin demonstração, admin) e o admin criado por seed.
7. Infraestrutura AWS e DNS da API em Terraform; deploy da API pelo GitHub Actions com OIDC.

### Não-objetivos (desta fase)
- Pipeline de conversão, SQS, demonstração ao vivo (fase 3).
- Admin Angular, modo admin demonstração na interface, Design System compartilhado (fase 4).
- Trava de custo, painel de uso (fases 3 e 5).
- Recuperação de senha por e-mail **[decisão do Claude: fica para depois]**. **Entra na fase 3** (decidido com o Igor em 2026-12-13): o cadastro repetido não troca a senha (proteção contra tomada de conta), e sem redefinição quem esqueceu a senha do primeiro cadastro não tem saída. Fluxo previsto: "Esqueci minha senha" em `/entrar`, token de uso único por e-mail (mesmo modelo do `email_tokens`, propósito `reset_password`, validade curta), resposta idêntica exista o e-mail ou não, tela de nova senha e encerramento de todas as sessões ao trocar. O aviso de cadastro repetido passa a apontar para ele.
- Login social (Google/GitHub).
- Importar para o Terraform os recursos da fase 1 (bucket de mídia, regras de cache e WAF): continuam como estão, documentados em `docs/infra/fase-1.md`.

### Anti-objetivos
- **Qualquer cobrança.** Todo serviço novo precisa de cota gratuita permanente e, de preferência, bloquear em vez de cobrar excedente.
- **O site cair ou ficar lento porque a API caiu ou está fria.** O catálogo e as páginas de filme precisam continuar no ar com a API fora.
- Segredos no repositório ou chave fixa da AWS no CI.
- Credenciais do R2 ou segredos da API chegando ao front.

---

## 4. Restrições

- Tudo da spec geral §5.1 (custo zero) e §6 (qualidade: cobertura ≥ 80%, CI, a11y, segurança, ADRs).
- Conta AWS **legada** do Igor (regras *always free* de Lambda; ver spec geral §5.1). Conferir no console antes de criar recursos.
- Subdomínios de um nível só (`api.zerocast.dev`).
- O Igor executa os passos de painel (AWS, Cloudflare, Neon, Resend, Vercel, GitHub) e manda prints para conferência; credenciais nunca passam pelo chat.
- `.env.example` por app refletindo exatamente as variáveis reais (front, API, Terraform), conferidos ao fim da fase.
- Textos de interface em pt-BR; código em inglês; TypeScript strict; versões exatas.

---

## 5. Abordagens consideradas

### 5.1 Onde a API roda
| Opção | Prós | Contras | Resultado |
|---|---|---|---|
| **AWS Lambda + Function URL** | Cota *always free* (1 M req, 400 mil GB-s); mesmo ecossistema do worker da fase 3; certificação AWS | Partida a frio (~1–2 s) após ociosidade; NestJS precisa de adaptador | **Escolhida (Igor)** |
| VM grátis (Oracle Always Free) | Sempre ligada, sem partida a frio | Manter servidor, TLS e atualizações; risco de recuperação da VM ociosa | Descartada |
| Render free | Simples | Hiberna 30–60 s; Postgres grátis expira | Descartada (spec §5.2) |

### 5.2 Domínio da API
A Function URL tem domínio da AWS (`*.lambda-url.<região>.on.aws`). Com ele, o cookie de sessão seria de terceiros e não poderia ser compartilhado com `zerocast.dev` e o futuro `admin.zerocast.dev`. Por isso a API precisa responder em `api.zerocast.dev`.

| Opção | Resultado |
|---|---|
| **CloudFront na frente da Function URL**, com certificado ACM grátis | **Escolhida (Igor)**. Desde nov/2025 há o plano fixo **CloudFront Free (US$ 0/mês, 1 M requisições e 100 GB/mês, sem cobrança de excedente)**. Fica tudo na AWS. |
| Proxy do Cloudflare (DNS laranja) direto na Function URL | Exige reescrever o cabeçalho `Host`; mais frágil. Descartada. |

**Trancar a Function URL:** a forma oficial (OAC) exige que o **cliente** calcule o SHA-256 do corpo de todo POST/PUT e o envie em `x-amz-content-sha256` ([docs AWS](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-lambda.html)). Isso complica cadastro, login e progresso. **[decisão do Claude]** Em vez disso: Function URL com `AuthType NONE` e o CloudFront injeta um **cabeçalho secreto** de origem; a API rejeita (403) qualquer requisição sem ele. O segredo vive no Terraform/Secrets do GitHub e na variável de ambiente da Lambda, e pode ser rotacionado.

### 5.3 Por que o site não depende da API estar no ar
Um cache na frente da API (Cloudflare ou CloudFront) não basta: com pouco tráfego, o objeto pode ser descartado a qualquer hora, e `stale-if-error` só vale enquanto ele ainda estiver guardado. Já a **revalidação incremental do Next (ISR) na Vercel** guarda a página gerada de forma persistente: se a API falhar ao revalidar, a Vercel continua servindo a última versão. O HTML chega pronto e a API recebe só uma chamada por intervalo de revalidação. **Escolhido**: catálogo e páginas de filme buscados no servidor do Next com `revalidate` (sugestão: 300 s).

### 5.4 Infraestrutura como código
| Opção | Prós | Contras | Resultado |
|---|---|---|---|
| **Terraform** | Mais pedido no mercado; multinuvem (AWS + Cloudflare no mesmo código) | Não cai nas provas AWS; exige guardar o estado | **Escolhida (Igor)** |
| AWS SAM | Cai na Developer Associate | Só AWS; YAML | Descartada |
| AWS CDK | TypeScript; estado gerenciado pela AWS | Pouco cobrado nas provas; só AWS | Descartada |
| Console + guia | Rápido | Deploy manual; nada versionado | Descartada |

Para compensar as provas, o Igor confere cada recurso criado no console (prints), e o README/ADR explica o equivalente em CloudFormation/SAM quando útil.

### 5.5 Sessão
| Opção | Resultado |
|---|---|
| **Sessão no banco + token opaco em cookie `httpOnly`** | **[decisão do Claude]** Revogável (logout encerra de verdade), simples, serve ao Angular na fase 4 pelo cookie de domínio pai. |
| JWT em cookie | Não revogável sem lista de bloqueio; sem ganho real aqui. Descartada. |

### 5.6 ORM
**[decisão do Claude]** **Drizzle** com o driver serverless do Neon: leve na partida a frio da Lambda e com migrações em SQL versionadas. Prisma foi considerado (mais conhecido), mas é mais pesado no cenário Lambda.

### 5.7 E-mail transacional
**[decisão do Claude]** **Resend**, plano grátis permanente: 100 e-mails/dia e 3.000/mês, bloqueia em vez de cobrar excedente ([preços](https://resend.com/docs/knowledge-base/what-is-resend-pricing)). Remetente `no-reply@zerocast.dev` (domínio verificado por registros DNS criados pelo Terraform). Amazon SES descartado: sem cota grátis permanente fora do EC2.

---

## 6. Arquitetura

```
Navegador ──► zerocast.dev (Vercel, Next ISR) ──(servidor, a cada ~300 s)──┐
    │                                                                      ▼
    ├──► api.zerocast.dev ──► CloudFront (plano Free) ──► Lambda Function URL (NestJS) ──► Neon (Postgres)
    │        (cookie de sessão em .zerocast.dev)              │ cabeçalho secreto           │
    │                                                         └──► Resend (e-mail)
    └──► media.zerocast.dev ──► Cloudflare cache + WAF ──► R2   (inalterado da fase 1)
```

- **DNS:** `api.zerocast.dev` é um CNAME no Cloudflare em modo *DNS only* apontando para o domínio do CloudFront (o certificado é do ACM, emitido em `us-east-1`, validado por DNS).
- **Região:** Lambda e Neon na **mesma região, `sa-east-1` (São Paulo)**, para reduzir latência (o Neon oferece São Paulo, confirmado em 2026-12-09). O certificado do CloudFront fica sempre em `us-east-1` (exigência da AWS), então o Terraform já nasce com dois provedores AWS (o principal e um alias `us-east-1`), qualquer que seja a região escolhida.
- **Lambda:** Node 24, arm64 (mais barato por GB-s e dentro da cota), memória sugerida 512 MB, timeout 10 s, concorrência reservada baixa (ex.: 5) para limitar abuso **[decisão do Claude]**. NestJS empacotado em um único arquivo (esbuild/Nx) com adaptador para Lambda.
- **CloudFront:** comportamento padrão sem cache (`CachingDisabled`), encaminhando cookies, query string e o cabeçalho `Origin` (política `AllViewerExceptHostHeader`), métodos GET/HEAD/OPTIONS/POST/PUT/PATCH/DELETE. Cachear `GET /films` é opcional e fica a critério do construtor.
- **Estado do Terraform:** bucket R2 **privado e separado** da mídia (ex.: `zerocast-tfstate`), via backend S3 compatível. Lock por arquivo (`use_lockfile`) se o R2 suportar; senão, aceitar execução sem lock e garantir no CI que só um job de `apply` roda por vez (`concurrency`).
- **Terraform gerencia:** Lambda e seu papel IAM, Function URL, CloudFront (+ assinatura do plano Free, se o provider suportar; senão, passo manual documentado), certificado ACM, provedor OIDC do GitHub e o papel de deploy, registros DNS no Cloudflare (`api.`, validação do ACM, registros do Resend). Neon, Resend e Vercel ficam fora do Terraform (configuração manual documentada).

---

## 7. Produto

### 7.1 Papéis (modelados agora, usados ao longo das fases)
| Papel | Na fase 2 |
|---|---|
| Visitante | Navega e assiste ao catálogo (como hoje). |
| `user` | + "continuar assistindo", "minha lista", página "Minha conta". |
| `demo_admin` | Existe no modelo e nos guards da API; sem interface até a fase 4. |
| `admin` | Igor, criado por seed a partir de variável de ambiente. Na fase 2, pode criar/editar filmes pela API (rotas de escrita do catálogo), protegidas por papel. |

Toda rota de escrita administrativa rejeita `demo_admin` **na API** (testado), como exige a spec geral §3.5.1.

### 7.2 Telas no Next
- **Cadastro:** e-mail, senha (mínimo 10 caracteres **[decisão do Claude]**), aceite da política de privacidade. Ao enviar: "Enviamos uma mensagem para {e-mail}…", igual exista a conta ou não. Conta nova recebe o link de confirmação; e-mail que **já tem conta** recebe um aviso de tentativa de cadastro (no máximo 1 por hora por e-mail, sem 429 para não revelar a conta), dizendo que a senha digitada não foi salva e como entrar. A conta continua com a senha do primeiro cadastro (acrescentado em 2026-12-13).
- **Privacidade (`/privacidade`) [decisão do Claude]:** texto curto em pt-BR escrito pelo construtor e revisado pelo Igor: projeto de portfólio sem fins comerciais, quais dados guarda (e-mail, hash da senha, progresso, lista), para quê, que não compartilha com terceiros além dos operadores de infraestrutura (AWS, Neon, Resend, Vercel, Cloudflare), e como excluir a conta (LGPD).
- **Confirmação:** `/confirmar?token=...` → confirma e entra, ou mostra "link expirado ou inválido" com botão para reenviar.
- **Entrar / Sair.**
- **Minha conta:** e-mail, status de confirmação, botão de reenviar confirmação (com limite), aviso "A demonstração do pipeline de conversão chega em breve", e **"Excluir minha conta"** (com confirmação por senha), que apaga a conta e tudo ligado a ela.
- **Cabeçalho:** "Entrar" para visitante; e-mail/"Minha conta" e "Sair" para logado.
- **Catálogo (home):** para logado, faixa **"Continuar assistindo"** (filmes com progresso a partir de 10 s — ou 5% da duração, se for menor — e abaixo de 95%) e **"Minha lista"**, carregadas no cliente (o resto da página continua ISR). Se a API falhar, as faixas simplesmente não aparecem; o catálogo segue.
- **Página do filme:** botão "Adicionar à minha lista"/"Remover"; o player retoma da posição salva (com aviso "Continuando de 12:34" e opção "Começar do início").

Quem não confirmou o e-mail pode entrar e usar lista/progresso **[decisão do Claude]**; a confirmação passa a ser exigida para a demonstração do pipeline (fase 3). Isso mantém o fluxo leve para o recrutador sem perder a confirmação obrigatória onde ela protege algo.

### 7.3 Progresso
- O player envia a posição a cada ~15 s de reprodução, ao pausar e ao sair da página (`fetch` com `keepalive` ou `sendBeacon`). Sem login, nada é enviado.
- Guarda-se a posição em segundos e a duração; ≥ 95% conta como assistido (sai de "Continuar assistindo"). Abaixo de 10 s (ou 5% da duração em vídeo com menos de 200 s) conta como play sem querer e não oferece retomada; o limite era só 5%, trocado em 2026-12-13 porque em filme curto parecia defeito e em filme longo exigiria minutos assistidos.

---

## 8. API (esboço do contrato)

Tipos compartilhados em `packages/contracts`. Prefixo sem versão (`/films`, não `/v1/films`) **[decisão do Claude]**.

| Método e rota | Acesso | Descrição |
|---|---|---|
| `GET /health` | público | Verifica a API (e opcionalmente o banco). |
| `GET /films`, `GET /films/:slug` | público | Catálogo (mesmo formato do tipo `Film` atual). |
| `POST /films`, `PATCH /films/:slug` | `admin` | Escrita do catálogo. |
| `POST /auth/register` | público, com rate limit | Cria conta e envia e-mail de confirmação. Resposta idêntica se o e-mail já existir (não revela cadastro). |
| `POST /auth/confirm` | público | Confirma com token de uso único, validade 24 h. |
| `POST /auth/resend-confirmation` | logado, rate limit | Reenvia confirmação. |
| `POST /auth/login`, `POST /auth/logout` | público / logado | Cria e encerra sessão. |
| `POST /auth/forgot-password` | público, rate limit | Envia o link de redefinição (uso único, 1 h). Resposta sempre 202, igual exista o e-mail ou não. (acrescentado em 2026-12-17) |
| `POST /auth/reset-password` | público, rate limit | Troca a senha com o token, encerra todas as sessões e abre uma nova. (acrescentado em 2026-12-17) |
| `GET /me` | logado | Conta atual (e-mail, papel, confirmado). |
| `DELETE /me` | logado, exige senha | Exclui a conta; sessões, tokens, progresso e lista em cascata. O admin não pode se excluir. |
| `GET /me/progress`, `PUT /me/progress/:slug` | logado | Progresso. |
| `GET /me/list`, `PUT /me/list/:slug`, `DELETE /me/list/:slug` | logado | Minha lista (PUT/DELETE idempotentes). |

### Segurança
- Cookie `zc_session`: `HttpOnly; Secure; SameSite=Lax; Domain=.zerocast.dev; Path=/`, validade 30 dias com renovação deslizante. No banco guarda-se só o **hash** do token.
- **CSRF [decisão do Claude]:** `SameSite=Lax` não protege entre subdomínios do mesmo site, então rotas que alteram estado exigem `Content-Type: application/json` e um `Origin` da lista permitida (`https://zerocast.dev`, futuramente `https://admin.zerocast.dev`).
- CORS restrito às mesmas origens, com `credentials: true`.
- Senhas com **argon2id** (biblioteca com binário pronto para Lambda arm64, ex.: `@node-rs/argon2`).
- Rate limit em cadastro, login e reenvio **[decisão do Claude]**: contador no Postgres por IP/e-mail e janela (Lambda não tem memória compartilhada). Mensagem de erro de login genérica.
- Cabeçalho secreto do CloudFront exigido em toda requisição (§5.2).
- Validação de entrada com `class-validator`/DTOs; respostas de erro sem detalhes internos.

---

## 9. Dados (esboço)

- `users` (id, email único normalizado, password_hash, role `user|demo_admin|admin`, email_confirmed_at, created_at)
- `sessions` (id, user_id, token_hash, expires_at, created_at, last_seen_at)
- `email_tokens` (id, user_id, token_hash, purpose, expires_at, used_at)
- `films` (slug pk, title, synopsis, year, duration_seconds, poster_path, master_path, license_name, license_url, license_credit, published, created_at, updated_at) e `film_subtitles` (film_slug, lang, label, path, is_default)
- `watch_progress` (user_id, film_slug, position_seconds, duration_seconds, updated_at; pk user+film)
- `watchlist` (user_id, film_slug, added_at; pk user+film)
- `rate_limits` (chave, janela, contagem)

Seed: os três filmes atuais (a partir de `@zerocast/catalog`) e o admin (e-mail e senha inicial por variável de ambiente, só na primeira execução). Migrações versionadas e aplicadas no deploy.

Depois da fase 2, `@zerocast/catalog` deixa de ser fonte do site; ele pode permanecer só como dado do seed **[decisão do Claude]**.

---

## 10. Next.js: como o catálogo muda
- Home e `/filmes/[slug]` buscam da API no servidor com `revalidate` (~300 s); `dynamicParams` passa a `true` para filmes novos aparecerem sem novo deploy; slug inexistente continua dando 404 em pt-BR.
- **Build sem a API no ar:** o build (Vercel e CI) não pode depender da API de produção. **[decisão do Claude]** `generateStaticParams` retorna vazio quando a API não responde (páginas geradas na primeira visita) e o CI usa uma API falsa/fixture. O construtor define o mecanismo.
- Nova variável pública `NEXT_PUBLIC_API_BASE_URL=https://api.zerocast.dev` (e, se o servidor do Next precisar de outra URL, uma variável de servidor).
- **Previews da Vercel:** o login não funciona neles (`*.vercel.app` é outro site e o cookie de `.zerocast.dev` não vai). O catálogo funciona. Limitação aceita.
- Chamadas com credenciais (`credentials: 'include'`) só nas partes de conta, lista e progresso.

---

## 11. Desenvolvimento local e testes
- Postgres local em Docker (`docker compose`) para desenvolvimento e testes de integração **[decisão do Claude]**; Neon só em produção.
- E-mail local: adaptador que escreve no log/console em vez de enviar (interface `Mailer` com implementação Resend em produção).
- API: unitários e integração (Nest + banco real em Docker), cobertura ≥ 80%, incluindo testes de que `demo_admin` não escreve e de que requisição sem o cabeçalho do CloudFront é rejeitada.
- Web: componentes novos com Testing Library; E2E Cypress cobrindo cadastro → confirmação (lendo o token do log/banco de teste) → login → progresso salvo → retomada → minha lista; checagem de a11y nas novas telas.
- CI: novos jobs de testes da API com Postgres de serviço; `terraform fmt -check` e `terraform validate` em PR; `terraform plan` em PR quando houver credencial.

## 12. Deploy
- **API:** na `main`, o GitHub Actions assume o papel AWS via **OIDC** (sem chave fixa), roda as migrações no Neon e publica o novo código da Lambda.
- **Infra:** `terraform plan` em PR; `terraform apply` na `main` **ou manual pelo Igor na fase 2** **[decisão do Claude: começar com apply manual local e passar para o CI quando estável]**.
- **Web:** como hoje (Vercel pelo GitHub), com a nova variável.

---

## 13. O que fica a critério do construtor
- Adaptador NestJS ↔ Lambda (ex.: `@codegenie/serverless-express` ou equivalente mantido).
- Mecanismo de API falsa no build/CI do Next.
- Estrutura de módulos do Nest, formato exato das respostas de erro, intervalo exato de revalidação.
- Cachear ou não `GET /films` no CloudFront.
- Layout visual das novas telas (seguindo os tokens de `packages/design-system`).

## 14. ADRs previstos
Lambda + Function URL + CloudFront com cabeçalho secreto; ISR como proteção contra queda da API; Terraform com estado no R2; sessão no banco em cookie de domínio pai; Drizzle + Neon; Resend; mudança de rumo (upload aberto → demonstração do pipeline).

## 15. Pendências a conferir pelo Igor antes do plano
- ~~Conta AWS: plano fixo **CloudFront Free** disponível?~~ **Confirmado em 2026-12-09:** o plano Free pode ser selecionado na conta legada, com origem "Other" (onde entra a Function URL) e campo de cabeçalho de origem personalizado. Plano B não é necessário.
- **Lambda Web Functions** (formato novo, aparece como tipo de origem no CloudFront) foram consideradas e **adiadas**: regiões iniciais sem `sa-east-1`, cobertura pela cota *always free* não confirmada e proteção recomendada por OAC. Reavaliar no futuro; elas dispensariam o adaptador do NestJS.
- ~~Neon: região disponível?~~ **Confirmado:** `sa-east-1` (São Paulo).
- Resend: conta criada e domínio `zerocast.dev` a verificar (passo do plano).
