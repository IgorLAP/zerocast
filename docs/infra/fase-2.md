# Infraestrutura da fase 2: guia passo a passo

Este guia reúne o que precisa ser feito nos painéis (Neon, Resend, Cloudflare, AWS, GitHub, Vercel) e no terminal para publicar a API da fase 2 em `https://api.zerocast.dev`. A infraestrutura da AWS e os registros DNS ficam no Terraform, em `infra/terraform/`; o resto é configuração manual descrita aqui. O porquê de cada escolha está na spec (`docs/superpowers/specs/2026-12-09-zerocast-fase-2-design.md`, seções 5.2, 6 e 12).

Regra de ouro continua valendo: **custo zero**. Só cotas gratuitas permanentes, preferindo as que bloqueiam em vez de cobrar excedente. Nada de S3, API Gateway, Secrets Manager ou NAT.

Segredos (connection strings, chaves, tokens, `ORIGIN_SECRET`) **nunca** vão para arquivo versionado nem para o chat. Onde o guia pede para "guardar", use o seu gerenciador de senhas.

**Ordem:** os passos 1 a 7 e o 9 precisam estar feitos **antes de mergear o PR** da fase 2, porque o build do site na Vercel passa a depender da API no ar. O passo 8 pode ser feito a qualquer momento antes do merge; o workflow de deploy só roda a partir da `main`.

Resumo do estado:

| Passo | Quem | Estado |
|---|---|---|
| 1. Neon (Postgres) | Igor | feito (2026-12-12) |
| 2. Resend (e-mail) | Igor | feito (domínio verificado só em 2026-12-13) |
| 3. Cloudflare (bucket do estado, tokens) | Igor | feito (2026-12-12) |
| 4. AWS (perfil local, parâmetros SSM) | Igor | feito (2026-12-12) |
| 5. Build, `terraform init/plan/apply` e conferência no console | Igor | feito (2026-12-12) |
| 6. Plano CloudFront Free | Igor | feito (2026-12-12) |
| 7. Primeiro deploy (migrações e seed locais) e verificação (`curl`) | Igor | feito (2026-12-12) |
| 8. GitHub (environment `production`) | Igor | feito (2026-12-12) |
| 9. Vercel (`NEXT_PUBLIC_API_BASE_URL`) | Igor | feito (2026-12-12) |
| 10. Conferência de custo | Igor | pendente |

### Estado final esperado

Quando todos os passos estiverem feitos, é isto que deve existir em cada lugar (nomes e caminhos, nunca valores secretos):

| Onde | O que deve existir |
|---|---|
| Neon | Projeto `zerocast` (plano Free, `sa-east-1`), banco `zerocast` migrado e com o seed (3 filmes e o admin); duas connection strings guardadas no gerenciador de senhas (pooled e direta). |
| Resend | Domínio `zerocast.dev` em **Verified** e a chave `zerocast-api` (Sending access, só esse domínio). |
| Cloudflare | Bucket R2 privado `zerocast-tfstate`; token do R2 só para esse bucket; token de DNS (`Zone → DNS → Edit` em `zerocast.dev`). Registros DNS criados pelo Terraform: CNAME `api` (*DNS only*), validação do ACM e os do Resend. |
| AWS, SSM (`sa-east-1`, SecureString, Standard) | `/zerocast/api/DATABASE_URL` (pooled), `/zerocast/api/RESEND_API_KEY` e `/zerocast/api/ORIGIN_SECRET`. |
| AWS, criado pelo Terraform | Lambda `zerocast-api` (variáveis não secretas: `NODE_ENV`, `APP_BASE_URL`, `CORS_ORIGINS`, `COOKIE_DOMAIN`, `MAILER`, `MAIL_FROM`, `SSM_PREFIX`), Function URL, distribuição CloudFront com alias `api.zerocast.dev`, certificado ACM em `us-east-1`, provedor OIDC do GitHub e papel `zerocast-api-deploy`, log group com retenção de 14 dias. |
| AWS, manual | Plano CloudFront **Free** ativo na distribuição; orçamento *Zero spend*; perfil local `zerocast`. |
| GitHub, environment `production` | Restrito à branch `main`; variável `AWS_DEPLOY_ROLE_ARN`; segredos `DATABASE_URL_DIRECT`, `ADMIN_EMAIL` e `ADMIN_INITIAL_PASSWORD`. |
| Vercel, projeto `zerocast-web` | `NEXT_PUBLIC_MEDIA_BASE_URL` (já da fase 1) e `NEXT_PUBLIC_API_BASE_URL`, ambas em **Production** e **Preview**. `CATALOG_BUILD_FALLBACK` **não** existe na Vercel. |
| Neste computador (fora do git) | `infra/terraform/backend.hcl`, `infra/terraform/terraform.tfvars` e, se quiser rodar localmente, `apps/api/.env.local` e `apps/web/.env.local`. |

---

## Parte A. O que o Terraform cria (e o que não cria)

Arquivos em `infra/terraform/`:

| Arquivo | O que define |
|---|---|
| `versions.tf` | Terraform `~> 1.17.3`; providers `hashicorp/aws ~> 6.74.0` e `cloudflare/cloudflare ~> 5.29.0` (hashes travados em `.terraform.lock.hcl` para Linux, Windows e macOS ARM). |
| `backend.tf` | Estado no R2 (bucket `zerocast-tfstate`, chave `fase-2/terraform.tfstate`) pelo backend `s3`, com lock por arquivo (`use_lockfile`). O endpoint vem de `backend.hcl` (fora do git). |
| `providers.tf` | `aws` em `sa-east-1`, `aws` com alias `us_east_1` (certificado do CloudFront) e `cloudflare` (token em `CLOUDFLARE_API_TOKEN`). |
| `variables.tf` | `aws_profile`, `cloudflare_zone_id`, `origin_secret` (sensível), `resend_dns_records`, `lambda_zip_path`. |
| `lambda.tf` | Lambda `zerocast-api` (Node 24, arm64, 512 MB, 10 s, concorrência reservada 5), log group com retenção de 14 dias, papel de execução, Function URL `NONE` e as duas permissões públicas da Function URL. |
| `ssm.tf` | Permissão da Lambda para ler `/zerocast/api/*` e decifrar com a chave `aws/ssm`. **Não cria os valores.** |
| `acm.tf` | Certificado de `api.zerocast.dev` em `us-east-1`, validado por DNS no Cloudflare. |
| `cloudfront.tf` | Distribuição com alias `api.zerocast.dev`, origem na Function URL (`https-only`, cabeçalho `x-origin-secret`), sem cache (`CachingDisabled`) e a política de origem gerenciada `Managed-AllViewerExceptHostHeader` (todos os cabeçalhos menos `Host`, todos os cookies e query strings, e `CloudFront-Viewer-Address`; o plano Free não aceita política customizada). |
| `dns.tf` | CNAME `api` → CloudFront (*DNS only*) e os registros do Resend. |
| `github-oidc.tf` | Provedor OIDC do GitHub e o papel `zerocast-api-deploy` (só `UpdateFunctionCode`, `GetFunction` e `GetFunctionConfiguration` na `zerocast-api`, só para `repo:IgorLAP@47355583/zerocast@1487267216:environment:production`, o `sub` imutável do GitHub, com os IDs do dono e do repositório). |
| `outputs.tf` | `cloudfront_domain_name`, `cloudfront_distribution_id`, `lambda_function_name`, `lambda_function_url`, `deploy_role_arn`. |

Fica **fora** do Terraform (manual, neste guia): Neon, conta e chave do Resend, bucket do estado e tokens do Cloudflare, valores dos parâmetros SSM, assinatura do plano CloudFront Free, GitHub e Vercel. O bucket de mídia `zerocast-media` e as regras de cache/WAF da fase 1 também continuam fora.

Ferramentas no seu computador (Git Bash): Terraform **1.17.3** (ou outro 1.17.x a partir dele), AWS CLI v2, `openssl` (já vem no Git Bash), `pnpm`.

---

## Parte B. Passos do Igor

### Passo 1. Neon (Postgres)

1. Em https://console.neon.tech, crie o projeto `zerocast` no plano **Free**, região **AWS South America East 1 (São Paulo)** (`sa-east-1`), Postgres na versão padrão. O banco padrão pode se chamar `zerocast`.
2. Em **Connect**, copie duas connection strings e troque o `sslmode=require` do fim por `sslmode=verify-full` (o driver `pg` já trata `require` como `verify-full` e avisa no log) e guarde no gerenciador de senhas, **sem colar no chat**:
   - **Pooled** (o host tem `-pooler`): vai para a Lambda, no parâmetro SSM `/zerocast/api/DATABASE_URL` (passo 4).
   - **Direta** (sem `-pooler`): usada nas migrações e no seed, no segredo `DATABASE_URL_DIRECT` do GitHub (passo 8).
3. O plano Free do Neon suspende o banco ocioso e para ao atingir a cota (não cobra excedente). Não cadastre cartão.

### Passo 2. Resend (e-mail)

1. Crie a conta em https://resend.com (plano **Free**: 100 e-mails/dia, 3.000/mês, bloqueia em vez de cobrar).
2. Em **Domains → Add Domain**, informe `zerocast.dev` (região padrão).
3. O painel mostra a tela **Fill in your DNS Records**: um `TXT` em `resend._domainkey` (DKIM), dois `CNAME` em **Enable Sending** (`rsend` e `send`, *DNS Only*) e um `TXT` em `_dmarc` (recomendado). Deixe **Enable receiving** desligado (o site só envia). **Não clique em "Auto configure" nem em "Go to Cloudflare"** e não crie os registros no Cloudflare à mão: o Terraform cria todos, e um registro criado por fora faz o `apply` falhar por duplicata. Copie cada linha, com o conteúdo inteiro (clique no valor cortado para copiar), para `resend_dns_records` no `infra/terraform/terraform.tfvars`, que é a cópia local do `terraform.tfvars.example` (passo 5). Exemplo do formato, com valores fictícios:

```hcl
resend_dns_records = [
  { type = "TXT", name = "resend._domainkey", content = "p=<chave_publica_dkim>" },
  { type = "CNAME", name = "rsend", content = "<valor_do_painel>.mta.net" },
  { type = "CNAME", name = "send", content = "<valor_do_painel>.mta.net" },
  { type = "TXT", name = "_dmarc", content = "v=DMARC1; p=none;" },
]
```

   O `name` pode ser relativo (como no painel) ou completo; `@` vale para a raiz. TTL *Auto* e *DNS Only* já são o padrão no Terraform (`ttl = 1`, `proxied = false`). Se o Cloudflare já tiver um `_dmarc` em `zerocast.dev`, deixe essa linha de fora. Se o painel pedir um `MX`, inclua `priority`. Esses valores são públicos (ficam no DNS), então podem ficar no `terraform.tfvars`, que mesmo assim é ignorado pelo git. Saia da tela sem clicar em "I've already added the records"; a verificação é no item 5.
4. Em **API Keys → Create API Key**: nome `zerocast-api`, permissão **Sending access**, domínio **zerocast.dev**. Copie a chave (aparece uma vez) para o gerenciador de senhas; ela vai para `/zerocast/api/RESEND_API_KEY` no passo 4.
5. Depois do `apply` (passo 5), volte em **Domains** e clique em **Verify**; o estado deve ficar **Verified**. **Não pule este item:** sem ele, o cadastro funciona mas nenhum e-mail sai — o Resend responde 403 e o log da Lambda mostra `Falha ao enviar o e-mail de confirmação: Resend respondeu 403: validation_error: The zerocast.dev domain is not verified...` (aconteceu na verificação de 2026-12-13; o painel do Resend, em **Logs**, mostra o mesmo motivo). Depois de verificar, quem já se cadastrou usa o reenvio da confirmação.

### Passo 3. Cloudflare (bucket do estado e tokens)

#### 3.1 Bucket privado do estado

1. Em **R2 Object Storage → Create bucket**: nome `zerocast-tfstate`, localização automática, classe **Standard**.
2. Em **Settings**, deixe **R2.dev subdomain** desativado e **não** adicione domínio customizado. O bucket é privado; só o token do passo 3.2 acessa.

#### 3.2 Token do R2 só para o bucket do estado

1. Em **R2 Object Storage → Manage API tokens → Create API token**.
2. Permissão **Object Read & Write**, escopo **Apply to specific buckets only** → `zerocast-tfstate`.
3. Copie **Access Key ID** e **Secret Access Key** para o gerenciador de senhas. Anote também o **Account ID** (aparece na página do R2).
4. Essas credenciais entram **só** como variáveis da sessão do terminal (passo 5), nunca em arquivo versionado.

#### 3.3 Token de API do Cloudflare para o DNS

1. Em **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Nome `zerocast-terraform-dns`. Permissão **Zone → DNS → Edit**. Recursos da zona: **Include → Specific zone → zerocast.dev**.
3. Copie o token para o gerenciador de senhas.
4. Na página **Overview** de `zerocast.dev`, copie o **Zone ID** (coluna da direita, seção API). Ele vai em `cloudflare_zone_id` no `terraform.tfvars`. Usamos variável (e não busca pelo nome da zona) para que o token precise só de `DNS:Edit`.

### Passo 4. AWS (perfil local e parâmetros SSM)

#### 4.1 Perfil local para o `apply`

Use um perfil nomeado `zerocast`, de preferência com IAM Identity Center (SSO), que dá credenciais temporárias:

```bash
aws configure sso --profile zerocast   # região padrão: sa-east-1
aws sso login --profile zerocast
aws sts get-caller-identity --profile zerocast
```

Sem SSO, crie uma chave de acesso temporária para um usuário administrador, coloque em `~/.aws/credentials` sob `[zerocast]` e apague a chave no console ao fim da fase.

Importante: **não** exporte `AWS_PROFILE` na sessão do `terraform`. O Terraform recebe o perfil pela variável `aws_profile` (no `terraform.tfvars`), e as variáveis `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` da sessão ficam reservadas às credenciais do R2, usadas pelo backend do estado. O provedor da AWS com perfil explícito ignora essas variáveis; por isso o `plan` mostra o aviso **"Configuration conflict detected"** ("The Profile is now used instead of the environment variable credentials"), que é esperado.

#### 4.2 Alerta de gasto zero

Em **Billing and Cost Management → Budgets → Create budget**, escolha o modelo **Zero spend budget** com o seu e-mail. Orçamentos sem ações são gratuitos.

#### 4.3 Cota de concorrência da Lambda

A Lambda reserva 5 execuções simultâneas, e a AWS exige que sobrem pelo menos 10 sem reserva. Em contas novas, o limite da conta pode ser 10, e aí o `apply` falha com `... decreases account's UnreservedConcurrentExecution below its minimum value of [10]`. Confira antes, em `sa-east-1`:

```bash
aws lambda get-account-settings --profile zerocast --region sa-east-1 --query AccountLimit.ConcurrentExecutions
```

Se der `10`, peça aumento em **Service Quotas → AWS Lambda → Concurrent executions** (gratuito; o padrão é 1000). Se não quiser esperar, tire temporariamente a concorrência reservada da API (`reserved_concurrent_executions` em `infra/terraform/lambda.tf`) e volte com ela quando a cota subir.

#### 4.4 Parâmetros SSM

Todos em **`sa-east-1`**, tipo **SecureString**, tier **Standard** (gratuito), chave KMS padrão **`aws/ssm`** (gratuita). O Terraform não cria os valores para que eles não fiquem no estado.

No Git Bash, comece a sessão com `export MSYS_NO_PATHCONV=1`: sem isso, o Git Bash converte argumentos que começam com `/` (como `/zerocast/api/...`) em caminhos do Windows antes de chegarem ao `aws.exe`.

```bash
export MSYS_NO_PATHCONV=1
```

1. Gere e grave o `ORIGIN_SECRET` sem que o valor apareça na tela:

```bash
ORIGIN_SECRET=$(openssl rand -hex 32)
aws ssm put-parameter --profile zerocast --region sa-east-1 \
  --name /zerocast/api/ORIGIN_SECRET --type SecureString --tier Standard \
  --value "$ORIGIN_SECRET"
unset ORIGIN_SECRET
```

2. Crie `/zerocast/api/DATABASE_URL` (connection string **pooled** do Neon) e `/zerocast/api/RESEND_API_KEY` (chave do Resend). Pelo console: **Systems Manager → Parameter Store → Create parameter**, com os mesmos tipo, tier e chave. Ou pelo terminal, lendo o valor sem eco:

```bash
read -rs -p 'DATABASE_URL (pooled): ' V && echo && aws ssm put-parameter --profile zerocast --region sa-east-1 \
  --name /zerocast/api/DATABASE_URL --type SecureString --tier Standard --value "$V"; unset V
read -rs -p 'RESEND_API_KEY: ' V && echo && aws ssm put-parameter --profile zerocast --region sa-east-1 \
  --name /zerocast/api/RESEND_API_KEY --type SecureString --tier Standard --value "$V"; unset V
```

3. Confira (lista só os nomes):

```bash
aws ssm get-parameters-by-path --profile zerocast --region sa-east-1 --path /zerocast/api/ --query 'Parameters[].Name'
```

Deve listar os três. Tire um print da lista no console.

### Passo 5. Build, `terraform init/plan/apply` e conferência

1. Gere o pacote da Lambda (usado só na criação; depois o CI publica o código):

```bash
pnpm nx build api
ls -l apps/api/dist/lambda/api.zip
```

2. Crie os arquivos locais a partir dos modelos (ambos ignorados pelo git):

```bash
cd infra/terraform
cp backend.hcl.example backend.hcl            # troque <account_id> pelo Account ID do Cloudflare
cp terraform.tfvars.example terraform.tfvars  # preencha cloudflare_zone_id e resend_dns_records
```

3. Prepare a sessão do terminal (as variáveis somem ao fechar o terminal):

```bash
export MSYS_NO_PATHCONV=1   # impede o Git Bash de converter /zerocast/api/... em caminho do Windows
read -rs -p 'R2 Access Key ID: ' AWS_ACCESS_KEY_ID && echo && export AWS_ACCESS_KEY_ID
read -rs -p 'R2 Secret Access Key: ' AWS_SECRET_ACCESS_KEY && echo && export AWS_SECRET_ACCESS_KEY
read -rs -p 'Cloudflare API token (DNS): ' CLOUDFLARE_API_TOKEN && echo && export CLOUDFLARE_API_TOKEN
read -rs -p 'Vercel API token: ' VERCEL_API_TOKEN && echo && export VERCEL_API_TOKEN   # desde a fase 4b (docs/infra/fase-4.md, passo 2 da seção 4b)
aws sso login --profile zerocast
export TF_VAR_origin_secret=$(aws ssm get-parameter --profile zerocast --region sa-east-1 \
  --name /zerocast/api/ORIGIN_SECRET --with-decryption --query Parameter.Value --output text | tr -d '\r')
```

   O `origin_secret` vem do próprio SSM, então o valor do cabeçalho do CloudFront é sempre igual ao que a Lambda lê. O `tr -d '\r'` tira o fim de linha do Windows que o `aws.exe` acrescenta; sem ele, o valor teria um `\r` a mais e o Terraform recusaria a variável (ela precisa ter exatamente 64 caracteres hexadecimais).

4. Confira se a conta já tem o provedor OIDC do GitHub (a conta é antiga e pode ter, de outro projeto). Só pode existir um por URL; se o `apply` tentar criar outro, falha com `EntityAlreadyExists`:

```bash
aws iam list-open-id-connect-providers --profile zerocast
```

   Se a lista **não** tiver um ARN terminando em `oidc-provider/token.actions.githubusercontent.com`, siga para o próximo item. Se tiver, importe-o antes do `plan` (depois do `init` abaixo), trocando `<account_id>` pelo ID da conta AWS:

```bash
terraform import aws_iam_openid_connect_provider.github   arn:aws:iam::<account_id>:oidc-provider/token.actions.githubusercontent.com
```

   O `plan` pode então mostrar uma alteração nesse recurso (por exemplo, `client_id_list`); é esperado e inofensivo para os outros projetos, desde que `sts.amazonaws.com` continue na lista.

5. Rode:

```bash
terraform init -backend-config=backend.hcl
terraform plan -out=fase-2.tfplan
terraform apply fase-2.tfplan
rm fase-2.tfplan   # o plano salvo contém o origin_secret em claro
```

   O `plan` deve mostrar só criações (cerca de 20 recursos). O `apply` espera a validação do certificado (alguns minutos) e a criação da distribuição (de 5 a 15 minutos). No fim, ele mostra os outputs; guarde `deploy_role_arn` (passo 8) e `lambda_function_url` (passo 7). Para ver de novo: `terraform output`.

   Se o `init` ou o `plan` falhar com erro de lock (escrita condicional não suportada pelo R2), apague a linha `use_lockfile = true` de `backend.tf`, rode `terraform init -reconfigure -backend-config=backend.hcl` e anote aqui que o estado ficou sem lock (o CI deve rodar no máximo um `apply` por vez). (Em 2026-12-12 o lock no R2 funcionou.)

   No PowerShell, ponha entre aspas os argumentos com `=` e ponto (`terraform init "-backend-config=backend.hcl"`, `terraform plan "-out=fase-2.tfplan"`); sem aspas, o PowerShell quebra o argumento no ponto e o Terraform responde `No positional arguments are expected`.

   Se o `apply` falhar em `aws_lambda_permission.url_public` com `ResourceConflictException: The statement id (FunctionURLAllowPublicAccess) provided already exists`, a AWS criou o statement sozinha junto com a Function URL `NONE` (aconteceu no apply de 2026-12-12). O statement criado é idêntico ao declarado; importe-o e confirme que o `plan` não mostra mudanças:

```bash
terraform import aws_lambda_permission.url_public zerocast-api/FunctionURLAllowPublicAccess
terraform plan   # esperado: No changes
```

6. Confira no console da AWS e tire prints:
   - **Lambda → Functions → `zerocast-api`** (região São Paulo): runtime Node.js 24.x, arm64, 512 MB, timeout 10 s, concorrência reservada 5, variáveis de ambiente (sem segredos), aba **Function URL** com auth `NONE`.
   - **CloudFront → Distributions**: alias `api.zerocast.dev`, origem `*.lambda-url.sa-east-1.on.aws` com o cabeçalho `x-origin-secret`, comportamento padrão com `CachingDisabled` e a política de origem `Managed-AllViewerExceptHostHeader`.
   - **Certificate Manager** (região **N. Virginia / us-east-1**): `api.zerocast.dev` com estado **Issued**.
   - **IAM → Identity providers**: `token.actions.githubusercontent.com`; **IAM → Roles → `zerocast-api-deploy`**: relação de confiança com `repo:IgorLAP@47355583/zerocast@1487267216:environment:production`. O repositório usa o `sub` imutável (`gh api repos/IgorLAP/zerocast/actions/oidc/customization/sub` mostra `use_immutable_subject: true` e o prefixo); com o formato antigo (`repo:IgorLAP/zerocast:...`), o `deploy-api` falha com `Not authorized to perform sts:AssumeRoleWithWebIdentity`.
   - **CloudWatch → Log groups**: `/aws/lambda/zerocast-api` com retenção de 14 dias.
   - No Cloudflare, **DNS → Records** de `zerocast.dev`: `api` (CNAME, *DNS only*), o registro de validação do ACM e os do Resend.

### Passo 6. Plano CloudFront Free

O provider da AWS (6.74) tem o recurso `aws_pricingplanmanager_subscription`, mas a assinatura do plano CloudFront exige uma web ACL do WAF entre os recursos. Criada pelo Terraform, essa web ACL seria cobrada por hora até a assinatura entrar em vigor (e para sempre, se a assinatura falhasse). Pelo console, o plano cria e cobre a web ACL de uma vez. Por isso este passo é manual; o Terraform já ignora a web ACL que o plano associa à distribuição (`ignore_changes = [web_acl_id]`).

1. Em **CloudFront → Distributions**, abra a distribuição de `api.zerocast.dev` (ID em `terraform output cloudfront_distribution_id`).
   Antes de assinar, confira na página do plano de preço que o plano **Free** aceita esta distribuição: origem customizada (a Function URL) e política de requisição de origem gerenciada (`Managed-AllViewerExceptHostHeader`). Política de origem customizada deixa o Free e o Pro desabilitados (tooltip "custom origin request policies"); por isso o Terraform usa a gerenciada. Se o console disser que ela não é elegível, ou se o Free não aparecer como opção, **pare aqui** e guarde um print da mensagem antes de decidir o que fazer. Não deixe a distribuição no modelo pago por uso (*pay-as-you-go*) sem avisar: se for preciso, desative a distribuição (**Disable**) até decidirmos.
2. Procure a seção/aba de **plano de preço** (Pricing plan / Flat-rate plan) e escolha **Free** (US$ 0/mês, 1 milhão de requisições e 100 GB por mês, sem cobrança de excedente). Aceite a criação da web ACL proposta pelo assistente.
3. Confirme que o plano aparece como **Free** e **ativo**. Tire um print.
4. Rode `terraform plan` de novo: não deve haver mudanças.

Atenção: enquanto a distribuição estiver no plano, a AWS impede apagá-la ou trocar a web ACL. Antes de um eventual `terraform destroy`, cancele o plano no console.

### Passo 7. Primeiro deploy e verificação

#### 7.1 Primeiro deploy: migrações e seed locais

O GitHub só dispara `workflow_dispatch`/`workflow_run` de um workflow que já existe na `main`, então o primeiro deploy **não** passa pelo workflow. O código já foi publicado pelo `terraform apply` (zip de `apps/api/dist/lambda/api.zip`, gerado por `pnpm nx build api`). Falta preparar o banco. No Git Bash, na raiz do repositório, digitando os valores no seu terminal (nunca em arquivo versionado nem no chat):

```bash
export DATABASE_URL='<connection string direta do Neon>'
export ADMIN_EMAIL='<e-mail do admin>'
export ADMIN_INITIAL_PASSWORD='<senha inicial, mínimo 10 caracteres>'
pnpm nx run api:db:migrate
pnpm nx run api:db:seed
unset DATABASE_URL ADMIN_EMAIL ADMIN_INITIAL_PASSWORD
```

Depois do merge, os deploys vêm do workflow `deploy-api` (automático após o CI na `main`, ou manual por `workflow_dispatch` na `main`).

#### 7.2 Verificação

```bash
curl -i https://api.zerocast.dev/health
curl -i "$(terraform output -raw lambda_function_url)health"
```

Esperado:

- O primeiro responde **200** (pode demorar 1 a 2 s na partida a frio).
- O segundo, direto na Function URL e sem o cabeçalho secreto, responde **403**.
- `curl https://api.zerocast.dev/films` devolve os **3 filmes** do catálogo.

Se o primeiro der 403, o `origin_secret` do Terraform difere do parâmetro SSM: refaça o `export TF_VAR_origin_secret=...` do passo 5 e rode `plan`/`apply`. Se der 502/503, veja os logs em **CloudWatch → `/aws/lambda/zerocast-api`** (falta de parâmetro SSM, connection string errada etc.).

### Passo 8. GitHub (environment `production`)

Em **github.com/IgorLAP/zerocast → Settings → Environments → New environment** `production`:

1. **Deployment branches and tags → Selected branches and tags**: adicione somente `main`.
2. **Environment variables**: `AWS_DEPLOY_ROLE_ARN` = valor de `terraform output -raw deploy_role_arn`.
3. **Environment secrets**:
   - `DATABASE_URL_DIRECT`: connection string **direta** do Neon (passo 1).
   - `ADMIN_EMAIL`: e-mail do admin inicial.
   - `ADMIN_INITIAL_PASSWORD`: senha inicial do admin (mínimo 10 caracteres; gere no gerenciador de senhas).

### Passo 9. Vercel

Em **Vercel → projeto zerocast → Settings → Environment Variables**, crie `NEXT_PUBLIC_API_BASE_URL` = `https://api.zerocast.dev` para **Production** e **Preview**. Refaça o deploy para a variável valer.

### Passo 10. Conferência de custo

Alguns dias depois do `apply` e de novo no fim do mês, confira e tire prints:

- **AWS → Billing and Cost Management → Free Tier**: Lambda, CloudWatch Logs e SSM dentro das cotas gratuitas; **Bills** com US$ 0,00. CloudFront deve aparecer no plano Free (sem cobrança por uso).
- **Neon → Billing/Usage**: plano Free, sem cartão.
- **Resend → Usage**: plano Free.
- **Cloudflare → R2 → Overview**: uso do `zerocast-tfstate` (alguns KB) e nenhuma cobrança em **Billing**.

---

## Parte C. Manutenção

- **Rotação do `ORIGIN_SECRET`:** grave um valor novo no SSM (passo 4.4, item 1, com `--overwrite`), refaça o `export MSYS_NO_PATHCONV=1` e o `export TF_VAR_origin_secret=...` do passo 5 e rode `plan -out=fase-2.tfplan`/`apply fase-2.tfplan`, seguidos de `rm fase-2.tfplan`. A Lambda só lê o SSM na partida a frio; para forçar uma nova, publique o código de novo (workflow de deploy) ou altere qualquer configuração da função. Durante os minutos da troca, parte das requisições pode receber 403.
- **Código da API:** o Terraform ignora mudanças no pacote (`ignore_changes = [filename, source_code_hash]`); quem publica é o workflow de deploy do GitHub Actions, com o papel `zerocast-api-deploy`.
- **Atualizar providers:** mude a versão em `versions.tf` e rode `terraform init -upgrade` seguido de `terraform providers lock -platform=linux_amd64 -platform=windows_amd64 -platform=darwin_arm64`; commite o `.terraform.lock.hcl`.
