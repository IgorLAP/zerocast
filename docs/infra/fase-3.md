# Infraestrutura da fase 3: guia passo a passo

Este guia reúne o que precisa ser feito nos painéis (Cloudflare, AWS, Neon) e no terminal para publicar a demonstração do pipeline e a trava mínima de custo da fase 3. A infraestrutura nova (worker, layer do FFmpeg, guard, DLQ, agendamento, permissões e a regra de ciclo de vida do R2) fica no Terraform, em `infra/terraform/`; o resto é configuração manual descrita aqui. O porquê de cada escolha está na spec (`docs/superpowers/specs/2026-12-17-zerocast-fase-3-design.md`, seções 2 e 5) e nos ADRs 0013 a 0016.

Regra de ouro continua valendo: **custo zero**. Só cotas gratuitas permanentes. Nada de S3, ECR, NAT, API Gateway, Step Functions, `GetMetricData` do CloudWatch, CloudWatch Logs Insights ou armazenamento efêmero da Lambda acima de 512 MB.

Segredos (connection strings, chaves, tokens) **nunca** vão para arquivo versionado nem para o chat. Onde o guia pede para "guardar", use o seu gerenciador de senhas.

> **Atenção, ordem obrigatória: o `terraform apply` (passo 6) vem ANTES do merge da branch `feat/fase-3-pipeline` na `main`.**
>
> O workflow `deploy-api` roda sozinho quando o CI passa na `main`. Sem o `apply` antes:
> - a API da fase 3 **não sobe** em produção, porque exige `WORKER_FUNCTION_NAME` (que só o Terraform define na Lambda da API), e o site perde a API;
> - o passo "Publicar o código do worker e da guard" falha, porque `zerocast-worker` e `zerocast-guard` ainda não existem.
>
> Por isso o `apply` roda a partir da própria branch (é nela que estão os `.tf` da fase 3). Se mesmo assim a publicação do worker e da guard falhar algum dia, rode de novo o workflow pela aba **Actions → Deploy da API → Run workflow** (`workflow_dispatch` na `main`); ele é idempotente.

Os passos 1 a 6 vêm antes do merge; o 7 é o merge; os demais, depois.

Resumo do estado:

| Passo | Quem | Estado |
|---|---|---|
| 1. Cota de concorrência da Lambda (≥ 24) | Igor | feito em 2026-12-19 (cota 1000) |
| 2. Cloudflare (regras atuais do bucket, token do Terraform, token R2 do worker, token de análise) | Igor | feito em 2026-12-19 |
| 3. Parâmetros SSM em `/zerocast/worker/` e `/zerocast/guard/` | Igor | feito em 2026-12-19 |
| 4. Layer do FFmpeg (zip) | Igor | feito em 2026-12-19 (7.0.2, `md5sum` OK, 51.062.405 bytes) |
| 5. Clipes de demonstração (`media:clip`) | Igor | feito em 2026-12-19 |
| 6. Build, `terraform plan/apply` e conferência no console | Igor | feito em 2026-12-19 (19 criados, 2 alterados, 0 destruídos) |
| 7. Merge e deploy | Igor | feito em 2026-12-19 (PRs #10, #11 e #12) |
| 8. Verificação em produção | Igor | em andamento: 8.1, 8.2 e 8.3 ok em 2026-12-19 (guard mediu as 6 métricas; nomes do GraphQL da Cloudflare confirmados) |
| 9. GB-s medido por run | Igor | feito em 2026-12-19: ~174 GB-s com clipes de 20 s e `veryfast` |
| 10. Conferência de custo (Free Tier com Lambda e SQS) | Igor | pendente |

Nenhum segredo ou variável nova no GitHub: o deploy usa o mesmo papel OIDC (`AWS_DEPLOY_ROLE_ARN`), que o `apply` amplia para o worker e a guard.

### Estado final esperado

| Onde | O que deve existir |
|---|---|
| Cloudflare | Token do Terraform com `Zone → DNS → Edit` em `zerocast.dev` **e** `Account → Workers R2 Storage → Edit`; token R2 do worker (Object Read & Write só em `zerocast-media`); token de API `Account Analytics: Read` para a guard. Bucket `zerocast-media` com três regras de ciclo de vida, criadas pelo Terraform: `expira-demo-runs`, `expira-masters-demo` e `Default Multipart Abort Rule`. Objetos `demo/sources/big-buck-bunny-clip.mp4`, `demo/sources/sintel-clip.mp4` e `demo/sources/tears-of-steel-clip.mp4`. |
| AWS, SSM (`sa-east-1`, SecureString, Standard, `aws/ssm`) | `/zerocast/worker/DATABASE_URL`, `/zerocast/worker/R2_ACCESS_KEY_ID`, `/zerocast/worker/R2_SECRET_ACCESS_KEY`, `/zerocast/guard/DATABASE_URL`, `/zerocast/guard/CLOUDFLARE_ANALYTICS_TOKEN` (além dos três de `/zerocast/api/` da fase 2). |
| AWS, criado pelo Terraform | Lambda `zerocast-worker` (arm64, 2048 MB, 300 s, `/tmp` de 512 MB, concorrência reservada 8, layer `ffmpeg`); layer `ffmpeg`; fila `zerocast-worker-dlq`; Lambda `zerocast-guard` (256 MB, 60 s, concorrência reservada 1); agenda `zerocast-guard-hourly` no EventBridge Scheduler; papéis `zerocast-worker-exec`, `zerocast-guard-exec` e `zerocast-guard-scheduler`; log groups `/aws/lambda/zerocast-worker` e `/aws/lambda/zerocast-guard` (14 dias). Na API: variáveis `WORKER_INVOKER`, `WORKER_FUNCTION_NAME`, `WORKER_TIMEOUT_S`, `WORKER_RESERVED_CONCURRENCY` e a política `worker-control`. |
| Neon | Migração da fase 3 aplicada (tabelas `pipeline_runs`, `pipeline_renditions`, `usage_snapshots` e `cost_lock` com a linha `id = 1`), pelo workflow de deploy. |
| Neste computador (fora do git) | `infra/terraform/terraform.tfvars` com `cloudflare_account_id` e `ffmpeg_layer_zip_path`; o zip da layer; `tools/media/.env.local` (já da fase 1). |

---

## Parte A. O que o Terraform cria (e o que não cria)

Arquivos novos ou alterados em `infra/terraform/`:

| Arquivo | O que define |
|---|---|
| `worker.tf` | Lambda `zerocast-worker` (Node 24, arm64, `index.handler`, 2048 MB, timeout 300 s em `local.worker_timeout_s`, `/tmp` de 512 MB, concorrência reservada `var.worker_reserved_concurrency`), layer `ffmpeg` (zip de `var.ffmpeg_layer_zip_path`, montada em `/opt`), DLQ `zerocast-worker-dlq` (retenção de 14 dias), log group, papel de execução (logs, `sqs:SendMessage` na DLQ, leitura de `/zerocast/worker/`) e a configuração assíncrona: 1 nova tentativa, eventos de até 15 min, falha definitiva para a DLQ. Ambiente: `NODE_ENV`, `SSM_PREFIX=/zerocast/worker/`, `R2_ACCOUNT_ID`, `R2_BUCKET=zerocast-media`, `FFMPEG_PATH=/opt/bin/ffmpeg`, `FFPROBE_PATH=/opt/bin/ffprobe`. |
| `guard.tf` | Lambda `zerocast-guard` (256 MB, 60 s, concorrência 1, sem novas tentativas), papel com `cloudwatch:GetMetricStatistics`, `lambda:ListFunctions` e `sqs:ListQueues` (medição) e `lambda:PutFunctionConcurrency`/`lambda:InvokeFunction` só no worker, mais a leitura de `/zerocast/guard/`; agenda `zerocast-guard-hourly` (`rate(1 hour)`, sem novas tentativas) com papel próprio. Ambiente: `NODE_ENV`, `SSM_PREFIX=/zerocast/guard/`, `WORKER_FUNCTION_NAME`, `WORKER_TIMEOUT_S`, `CLOUDFLARE_ACCOUNT_ID`. |
| `r2-lifecycle.tf` | `cloudflare_r2_bucket_lifecycle.media`: apaga com 1 dia os objetos em `demo/runs/` e `m/demo-` e repete a regra padrão do R2 (abortar uploads multipart incompletos após 7 dias). **Substitui todas as regras do bucket** (passo 2.1). |
| `lambda.tf` | Na API: as quatro variáveis `WORKER_*` e a política `worker-control` (`lambda:InvokeFunction` e `lambda:PutFunctionConcurrency` só no worker). |
| `ssm.tf` | Permissões de leitura separadas: o worker lê só `/zerocast/worker/*` e a guard só `/zerocast/guard/*` (ambos decifram com `aws/ssm`). **Não cria os valores.** |
| `github-oidc.tf` | O papel `zerocast-api-deploy` passa a publicar também `zerocast-worker` e `zerocast-guard`. |
| `variables.tf` | Novas: `cloudflare_account_id` (obrigatória), `ffmpeg_layer_zip_path` (obrigatória), `worker_reserved_concurrency` (padrão 8), `worker_zip_path` e `guard_zip_path` (padrões no build do Nx). |
| `outputs.tf` | Novos: `worker_function_name`, `guard_function_name`, `worker_dlq_url`, `ffmpeg_layer_arn`. |

Fica **fora** do Terraform (manual, neste guia): tokens da Cloudflare, valores dos parâmetros SSM, o zip da layer e os clipes em `demo/sources/`. O bucket `zerocast-media` em si continua fora (só as regras de ciclo de vida entram).

O workflow `deploy-api` agora faz: build de `api` e `worker` → migrações → seed → publica a API → publica o worker e a guard → fumaça em `/films` e `/pipeline/status`.

---

## Parte B. Passos do Igor

No Git Bash, comece cada sessão com `export MSYS_NO_PATHCONV=1`: sem isso, o Git Bash converte argumentos que começam com `/` (como `/zerocast/worker/...` ou `/aws/lambda/...`) em caminhos do Windows.

### Passo 1. Cota de concorrência da Lambda

As concorrências reservadas somam **14** (API 5 + worker 8 + guard 1), e a AWS exige que sobrem pelo menos **10** sem reserva. Então a cota da conta em `sa-east-1` precisa ser **≥ 24**; com menos, o `apply` falha com `... decreases account's UnreservedConcurrentExecution below its minimum value of [10]`.

```bash
aws lambda get-account-settings --profile zerocast --region sa-east-1 --query AccountLimit.ConcurrentExecutions
```

Se der menos de 24, peça aumento em **Service Quotas → AWS Lambda → Concurrent executions** (gratuito; o padrão é 1000). Se o aumento não sair, baixe `worker_reserved_concurrency` no `terraform.tfvars` (por exemplo, com cota 20: `worker_reserved_concurrency = 4`, um run por vez com as 4 qualidades em paralelo). A API recebe o mesmo valor em `WORKER_RESERVED_CONCURRENCY` e o usa ao liberar a trava.

### Passo 2. Cloudflare

#### 2.1 Regras de ciclo de vida atuais do bucket de mídia

O `apply` **substitui todas** as regras de ciclo de vida de `zerocast-media` pelas três declaradas em `r2-lifecycle.tf`. Antes, em **R2 Object Storage → zerocast-media → Settings → Object lifecycle rules**, confira o que existe:

- Só a regra padrão (**Default Multipart Abort Rule**, abortar multipart após 7 dias): nada a fazer; ela é declarada de novo no Terraform.
- Qualquer outra regra: anote e, antes do `apply`, pare e acrescente a regra ao `r2-lifecycle.tf`; senão, ela some.

Alternativa sem ampliar o token (2.2): apague `infra/terraform/r2-lifecycle.tf` e crie à mão, nesse mesmo painel, duas regras de expiração ("Delete objects") com 1 dia, uma para o prefixo `demo/runs/` e outra para `m/demo-`.

#### 2.2 Ampliar o token do Terraform

O token usado em `CLOUDFLARE_API_TOKEN` (fase 2, passo 3.3, `zerocast-terraform-dns`) precisa de mais uma permissão para gerenciar o ciclo de vida do bucket:

1. Em **My Profile → API Tokens**, edite o token `zerocast-terraform-dns`.
2. Mantenha **Zone → DNS → Edit** em `zerocast.dev` e adicione **Account → Workers R2 Storage → Edit**, com **Account Resources → Include →** a sua conta.
3. Salve. O valor do token não muda.

#### 2.3 Account ID

Copie o **Account ID** (página **R2 Object Storage → Overview**, ou o trecho de 32 caracteres hexadecimais na URL do painel). Ele vai em `cloudflare_account_id` no `terraform.tfvars` (passo 6). O Terraform o usa no ciclo de vida, no `R2_ACCOUNT_ID` do worker e no `CLOUDFLARE_ACCOUNT_ID` da guard.

#### 2.4 Token R2 do worker

1. Em **R2 Object Storage → Manage API tokens → Create API token**.
2. Nome `zerocast-worker`, permissão **Object Read & Write**, escopo **Apply to specific buckets only** → `zerocast-media`.
3. Copie **Access Key ID** e **Secret Access Key** (aparece uma vez) para o gerenciador de senhas. Vão para o SSM no passo 3.

Use um token próprio do worker, não o do `media:upload`: assim dá para revogar um sem derrubar o outro.

#### 2.5 Token de análise para a guard

1. Em **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Nome `zerocast-guard-analytics`. Permissão **Account → Account Analytics → Read** (só essa), **Account Resources → Include →** a sua conta.
3. Copie o token para o gerenciador de senhas. Vai para `/zerocast/guard/CLOUDFLARE_ANALYTICS_TOKEN` no passo 3.

A guard usa esse token só na API GraphQL de análise, para ler armazenamento e operações classe A e B de todos os buckets R2 da conta.

### Passo 3. Parâmetros SSM em `/zerocast/worker/` e `/zerocast/guard/`

Cada Lambda lê, na partida a frio, todos os parâmetros sob o próprio `SSM_PREFIX` (`GetParametersByPath`, decifrados) e os mescla ao ambiente: o worker lê `/zerocast/worker/` e a guard lê `/zerocast/guard/`. Os caminhos são separados para cada uma alcançar só os próprios segredos (a guard não vê as credenciais R2 de escrita; o worker não vê o token de análise). São 5 parâmetros em 2 caminhos, todos em **`sa-east-1`**, tipo **SecureString**, tier **Standard**, chave **`aws/ssm`**:

| Parâmetro | Quem lê | Valor |
|---|---|---|
| `/zerocast/worker/DATABASE_URL` | worker | Connection string **pooled** do Neon (host com `-pooler`), com `sslmode=verify-full`; a mesma de `/zerocast/api/DATABASE_URL`. Com `sslmode=require`, o driver `pg` avisa no log que trata o modo como `verify-full`. |
| `/zerocast/worker/R2_ACCESS_KEY_ID` | worker | Access Key ID do token do passo 2.4. |
| `/zerocast/worker/R2_SECRET_ACCESS_KEY` | worker | Secret Access Key do token do passo 2.4. |
| `/zerocast/guard/DATABASE_URL` | guard | A mesma connection string de `/zerocast/worker/DATABASE_URL`. |
| `/zerocast/guard/CLOUDFLARE_ANALYTICS_TOKEN` | guard | Token do passo 2.5. |

Não crie `R2_ACCOUNT_ID`, `R2_BUCKET`, `CLOUDFLARE_ACCOUNT_ID`, `WORKER_FUNCTION_NAME` nem `WORKER_TIMEOUT_S`: não são segredos e vêm do ambiente que o Terraform define (um parâmetro com o mesmo nome no SSM sobreporia o ambiente).

```bash
export MSYS_NO_PATHCONV=1

# DATABASE_URL: copiada do parâmetro da API para os dois caminhos, sem aparecer na tela.
V=$(aws ssm get-parameter --profile zerocast --region sa-east-1 --name /zerocast/api/DATABASE_URL \
  --with-decryption --query Parameter.Value --output text | tr -d '\r') && \
for P in /zerocast/worker/DATABASE_URL /zerocast/guard/DATABASE_URL; do
  aws ssm put-parameter --profile zerocast --region sa-east-1 \
    --name "$P" --type SecureString --tier Standard --value "$V"
done; unset V

read -rs -p 'R2_ACCESS_KEY_ID (worker): ' V && echo && aws ssm put-parameter --profile zerocast --region sa-east-1 \
  --name /zerocast/worker/R2_ACCESS_KEY_ID --type SecureString --tier Standard --value "$V"; unset V
read -rs -p 'R2_SECRET_ACCESS_KEY (worker): ' V && echo && aws ssm put-parameter --profile zerocast --region sa-east-1 \
  --name /zerocast/worker/R2_SECRET_ACCESS_KEY --type SecureString --tier Standard --value "$V"; unset V
read -rs -p 'CLOUDFLARE_ANALYTICS_TOKEN (guard): ' V && echo && aws ssm put-parameter --profile zerocast --region sa-east-1 \
  --name /zerocast/guard/CLOUDFLARE_ANALYTICS_TOKEN --type SecureString --tier Standard --value "$V"; unset V
```

Confira (lista só os nomes; devem ser três no worker e dois na guard):

```bash
aws ssm get-parameters-by-path --profile zerocast --region sa-east-1 --path /zerocast/worker/ --query 'Parameters[].Name'
aws ssm get-parameters-by-path --profile zerocast --region sa-east-1 --path /zerocast/guard/ --query 'Parameters[].Name'
```

Para trocar um valor depois, repita o `put-parameter` com `--overwrite` (a `DATABASE_URL` nos dois caminhos). O worker e a guard só releem o SSM na partida a frio; para forçar, publique o código de novo (workflow de deploy).

### Passo 4. Layer do FFmpeg

O worker roda `ffmpeg` e `ffprobe` de `/opt/bin/`, que vêm de uma Lambda layer (zip). Os dois binários são obrigatórios.

**Origem e licença:** build estático para Linux arm64 de John Van Sickle (https://johnvansickle.com/ffmpeg/), **fixado no FFmpeg 7.0.2**. Enquanto a 7.0.2 for a release atual do site (era em dezembro de 2026), ela só existe em `https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz`, uma URL que aponta sempre para a release mais nova e muda sem aviso; quando sair uma versão nova, a 7.0.2 passa para `https://johnvansickle.com/ffmpeg/old-releases/ffmpeg-7.0.2-arm64-static.tar.xz`. Por isso o roteiro abaixo baixa da URL atual e **confere que a pasta extraída é `ffmpeg-7.0.2-arm64-static`**; se for outra versão, troque para a URL de `old-releases/` (veja o tamanho abaixo). Como inclui `libx264`, o build é licenciado sob a **GPLv3** (o `GPLv3.txt` vem no pacote). A layer só roda na conta da AWS do projeto e não é redistribuída; o código do zerocast não é ligado ao FFmpeg, só o executa como processo. Os builds `linuxarm64-gpl` de BtbN (https://github.com/BtbN/FFmpeg-Builds/releases) **não** servem como substitutos: são maiores e não cabem numa layer de upload direto.

**Limite de tamanho:** a Lambda aceita zip de layer de até **50 MiB (52.428.800 bytes)** enviado direto (o Terraform manda o zip no próprio `PublishLayerVersion`, sem S3), e até **250 MB descompactado**. O zip do 7.0.2 tem **48,7 MiB (51.062.405 bytes)** e ~97,4 MiB descompactado: cabe, com folga de só 2,6%. Uma versão mais nova costuma crescer, por isso o guia fixa a 7.0.2 e o roteiro abaixo confere o tamanho antes de qualquer `apply`.

**Por que não zipar no Windows:** o Explorer e o `Compress-Archive` não gravam a permissão de execução do Unix, e a Lambda falharia com `EACCES` ao rodar `/opt/bin/ffmpeg`. O roteiro abaixo grava `bin/ffmpeg` e `bin/ffprobe` com `0755` explicitamente.

No Git Bash, numa pasta **fora do repositório**:

```bash
mkdir -p ~/zerocast-ffmpeg-layer && cd ~/zerocast-ffmpeg-layer
curl -fLO https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz
curl -fLO https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz.md5
md5sum -c ffmpeg-release-arm64-static.tar.xz.md5          # esperado: OK
tar -xJf ffmpeg-release-arm64-static.tar.xz
SRC=$(ls -d ffmpeg-*-arm64-static) && echo "$SRC"          # esperado: ffmpeg-7.0.2-arm64-static
# Se não for 7.0.2: apague a pasta e repita as linhas acima com
# https://johnvansickle.com/ffmpeg/old-releases/ffmpeg-7.0.2-arm64-static.tar.xz (e o .md5, se publicado lá).

python - "$SRC" ffmpeg-layer-arm64.zip <<'EOF'
import os, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for name in ('ffmpeg', 'ffprobe'):
        info = zipfile.ZipInfo('bin/' + name, date_time=(2024, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.create_system = 3                      # Unix: a Lambda respeita os bits abaixo
        info.external_attr = 0o100755 << 16         # arquivo comum, rwxr-xr-x
        with open(os.path.join(src, name), 'rb') as f:
            z.writestr(info, f.read(), compresslevel=9)
for i in zipfile.ZipFile(out).infolist():
    print(oct(i.external_attr >> 16), i.filename, i.file_size)
EOF
s=$(stat -c %s ffmpeg-layer-arm64.zip); echo "$s bytes"
[ "$s" -lt 52428800 ] && echo "cabe" || echo "NÃO CABE: não aplique"
```

(Se `python` não existir no Git Bash, use `py` no lugar.)

Esperado: duas linhas `0o100755 bin/ffmpeg …` e `0o100755 bin/ffprobe …`, `51062405 bytes` (48,7 MiB, com o 7.0.2) e `cabe`. O `md5sum -c` confere o download contra o `.md5` publicado ao lado do arquivo; se o `.md5` não estiver lá, não prossiga com um arquivo não conferido.

Se aparecer `NÃO CABE: não aplique` (por exemplo, ao trocar para uma versão mais nova), não rode o `apply` e não recorra ao S3 (anti-objetivo; a cota grátis dele não é permanente e o papel de deploy precisaria de permissões novas). Volte para a 7.0.2 ou adote o **plano B, duas layers**:

- uma layer `ffmpeg`, com só `bin/ffmpeg`, e outra `ffprobe`, com só `bin/ffprobe` (cerca de 24 MiB cada no 7.0.2), cada zip conferido contra os mesmos 52.428.800 bytes;
- a Lambda aceita até 5 layers e mescla o conteúdo delas em `/opt`, então os dois binários continuam em `/opt/bin/ffmpeg` e `/opt/bin/ffprobe`, sem conflito e sem mudar `FFMPEG_PATH`/`FFPROBE_PATH`; o total descompactado fica bem abaixo de 250 MB;
- custa um segundo `aws_lambda_layer_version` em `worker.tf`, uma segunda variável de caminho do zip e o roteiro acima gerando dois zips (um nome por zip). Hoje o Terraform publica uma layer só; essa mudança fica para quando for preciso.

Aponte o caminho absoluto do zip em `ffmpeg_layer_zip_path` no `terraform.tfvars` (passo 6), com barras normais, por exemplo `"C:/Users/<voce>/zerocast-ffmpeg-layer/ffmpeg-layer-arm64.zip"`. **O zip precisa existir em todo `plan`/`apply`** (o Terraform calcula o hash dele); não apague a pasta. Um zip diferente publica uma versão nova da layer.

### Passo 5. Clipes de demonstração (`media:clip`)

O worker converte os clipes de `demo/sources/{clipSlug}.mp4` no R2. Cada clipe é recortado do mesmo arquivo original usado no `media:encode` e **sempre escalado para 1920 de largura** (altura proporcional; H.264/AAC), para as 4 qualidades saírem sem ampliar filmes de proporção larga; prefira originais com 1920 de largura ou mais.

Requisitos: `ffmpeg` no PATH e as credenciais do R2 em `tools/media/.env.local`, as mesmas do `media:upload` (modelo em `tools/media/.env.example`; token da fase 1, passo 2.6).

1. Gere os pacotes de que a CLI depende (o `tsx` importa o `dist` deles):

```bash
pnpm nx run-many -t build -p catalog hls
```

2. Para cada um dos 3 clipes, escolha um trecho de ~20 s com movimento e sem créditos, e rode `pnpm media:clip <arquivo-fonte> <clipSlug> <início-s>` (a duração padrão vem de `CLIP_SECONDS` em `packages/catalog`, hoje 20 s, o mesmo valor que a página mostra):

```bash
pnpm media:clip "<caminho>/big_buck_bunny_1080p.mp4" big-buck-bunny-clip <início-s>
pnpm media:clip "<caminho>/sintel_1080p.mkv"          sintel-clip         <início-s>
pnpm media:clip "<caminho>/tears_of_steel_1080p.mov"  tears-of-steel-clip <início-s>
```

   (Os nomes dos arquivos são exemplos; use os seus.) Cada execução termina com `enviado: demo/sources/<clipSlug>.mp4 (bucket 'zerocast-media')`. Se usar outra duração (quarto argumento), ajuste `CLIP_SECONDS` em `packages/catalog` para a página mostrar o valor certo.

3. Anote os inícios usados:

| Clipe | Arquivo de origem | Início (s) | Duração (s) |
|---|---|---|---|
| `big-buck-bunny-clip` | `bbb_sunflower_1080p_30fps_normal.mp4` | 420 | 20 |
| `sintel-clip` | `Sintel.2010.1080p.mkv` | 305 | 20 |
| `tears-of-steel-clip` | `tears_of_steel_1080p.mov` | 365 | 20 |

Os clipes ficam fora das regras de expiração (`demo/sources/` não casa com `demo/runs/` nem com `m/demo-`).

### Passo 6. Build, `terraform plan/apply` e conferência (antes do merge)

Rode tudo a partir da branch `feat/fase-3-pipeline`.

1. Gere os pacotes das Lambdas (usados só na criação; depois o CI publica o código):

```bash
git switch feat/fase-3-pipeline
pnpm nx run-many -t build -p api worker
ls -l apps/api/dist/lambda/api.zip apps/worker/dist/lambda/worker.zip apps/worker/dist/lambda/guard.zip
```

2. No `infra/terraform/terraform.tfvars` (cópia local, fora do git), acrescente as variáveis novas (o modelo está em `terraform.tfvars.example`):

```hcl
cloudflare_account_id = "<account_id_de_32_caracteres_hex>"
ffmpeg_layer_zip_path = "C:/Users/<voce>/zerocast-ffmpeg-layer/ffmpeg-layer-arm64.zip"
# worker_reserved_concurrency = 8   # só se a cota do passo 1 exigir menos
```

3. Prepare a sessão como na fase 2 (passo 5, item 3): `MSYS_NO_PATHCONV`, credenciais do R2 do **estado** em `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`, `CLOUDFLARE_API_TOKEN` (o token ampliado no passo 2.2), `aws sso login --profile zerocast` e `TF_VAR_origin_secret` lido do SSM. Desde a fase 4b, também `VERCEL_API_TOKEN` (`docs/infra/fase-4.md`, passo 2 da seção 4b), exigido em todo `plan`/`apply`.

4. Rode:

```bash
cd infra/terraform
terraform init -backend-config=backend.hcl
terraform plan -out=fase-3.tfplan
terraform apply fase-3.tfplan
rm fase-3.tfplan   # o plano salvo contém o origin_secret em claro
```

   O `plan` deve mostrar **só criações e alterações, nada destruído**: criação do worker, da layer, da DLQ, da guard, da agenda, dos papéis, dos log groups, das configurações assíncronas, da política `worker-control` e do ciclo de vida do bucket; alteração no lugar da Lambda da API (ganha as quatro variáveis `WORKER_*`) e da política do papel `zerocast-api-deploy` (ganha os ARNs do worker e da guard). Se aparecer um `destroy` ou `replace`, não aplique: pare e revise o plano.

   A Lambda da API em produção ainda roda o código da fase 2 até o merge; as variáveis novas não a afetam. Até o primeiro deploy rodar a migração da fase 3, a execução de hora em hora da guard falha com `relation "cost_lock" does not exist` (ou `Linha da trava de custo (cost_lock id = 1) não encontrada`); é inofensivo, porque essa falha acontece antes da medição e não conta para a falha fechada.

   No PowerShell, ponha entre aspas os argumentos com `=` e ponto (`terraform plan "-out=fase-3.tfplan"`).

5. Confira no console da AWS (região São Paulo) e tire prints:
   - **Lambda → `zerocast-worker`**: Node.js 24.x, arm64, 2048 MB, 5 min, armazenamento efêmero 512 MB, concorrência reservada 8, layer `ffmpeg`, **Configuration → Asynchronous invocation**: 1 nova tentativa, 15 min, destino de falha `zerocast-worker-dlq`.
   - **Lambda → `zerocast-guard`**: 256 MB, 1 min, concorrência reservada 1, 0 novas tentativas.
   - **Lambda → `zerocast-api` → Configuration → Environment variables**: `WORKER_INVOKER=aws`, `WORKER_FUNCTION_NAME=zerocast-worker`, `WORKER_TIMEOUT_S=300`, `WORKER_RESERVED_CONCURRENCY=8`.
   - **EventBridge → Scheduler → Schedules**: `zerocast-guard-hourly`, `rate(1 hour)`, estado *Enabled*.
   - **SQS**: `zerocast-worker-dlq`, vazia.
   - Na Cloudflare, **zerocast-media → Settings → Object lifecycle rules**: as três regras.

### Passo 7. Merge e deploy

1. Com o `apply` feito, faça o merge do PR da fase 3 na `main`.
2. O CI roda na `main` e, se passar, dispara o workflow **Deploy da API**, que roda a migração da fase 3 e o seed, publica a API, o worker e a guard e faz a fumaça em `/films` e `/pipeline/status`.
3. Acompanhe em **Actions**. Se a publicação do worker ou da guard falhar (por exemplo, `ResourceNotFoundException` porque o `apply` ainda não tinha rodado), corrija a causa e rode de novo por **Run workflow** (`workflow_dispatch`).

### Passo 8. Verificação em produção

#### 8.1 Fumaça

```bash
curl -i https://api.zerocast.dev/films              # 200, os 3 filmes
curl -i https://api.zerocast.dev/pipeline/status    # 200, {"locked":false,"dailyRemaining":20} antes do 1º run do dia (UTC)
```

#### 8.2 Um run de ponta a ponta

1. Em https://zerocast.dev/pipeline, com uma conta de e-mail confirmado, escolha um clipe e clique em **Converter**.
2. Esperado: a escolha dos clipes dá lugar ao raio-x; as 4 qualidades passam de "na fila" a "convertendo" e "concluída", com duração na Lambda, tempo na fila, tamanho e segmentos; o run passa (às vezes rápido demais para ver) por "montando" e fica **pronto**, a linha do tempo mostra as quatro etapas e o tempo total, e o player toca, com troca de qualidade.
3. Confira os logs e a DLQ:

```bash
export MSYS_NO_PATHCONV=1
aws logs tail /aws/lambda/zerocast-worker --since 30m --profile zerocast --region sa-east-1
aws sqs get-queue-attributes --profile zerocast --region sa-east-1 \
  --queue-url "$(cd infra/terraform && terraform output -raw worker_dlq_url)" \
  --attribute-names ApproximateNumberOfMessages     # esperado: "0"
```

   Se uma qualidade falhar, o motivo aparece na linha dela e no log. Erro de `EACCES` ou `ENOENT` em `/opt/bin/ffmpeg` indica zip da layer sem permissão de execução ou sem `bin/` (passo 4).

4. Anote o GB-s do run (passo 9).

#### 8.3 Guard: uma execução manual e os snapshots

Invoque a guard uma vez à mão, sem esperar a agenda:

```bash
aws lambda invoke --profile zerocast --region sa-east-1 --function-name zerocast-guard guard-out.json
cat guard-out.json; rm guard-out.json
aws logs tail /aws/lambda/zerocast-guard --since 10m --profile zerocast --region sa-east-1
```

Esperado: a resposta sem `FunctionError`, `guard-out.json` com `"locked":false`, e no log uma linha JSON com `"outcome":{"ok":true,...}` e as seis métricas. Depois, no **SQL Editor do Neon**:

```sql
select taken_at, metric, value, "limit", round((value / "limit" * 100)::numeric, 1) as pct, source
from usage_snapshots order by taken_at desc limit 6;

select * from cost_lock;
```

Devem aparecer seis linhas da execução (`lambdaRequests`, `lambdaGbSeconds`, `sqsRequests`, `r2StorageGb`, `r2ClassA`, `r2ClassB`) e `cost_lock` com `locked = false` e `consecutive_failures = 0`.

**Isto confere os nomes dos campos da API GraphQL da Cloudflare** (`r2StorageAdaptiveGroups`, `r2OperationsAdaptiveGroups`), que não foram testados contra a API real. Se estiverem errados (ou o token sem permissão), o log mostra `Medição de consumo falhou: …`, nenhum snapshot é gravado e `consecutive_failures` sobe. Na **3ª falha seguida** a guard trava a demonstração ("medição indisponível"), zera a concorrência do worker e falha os runs em andamento (falha fechada). Corrija a causa (token no SSM ou a consulta em `apps/worker/src/guard/cloudflare-metrics.ts`, com novo deploy), invoque a guard de novo para confirmar a medição e então libere a trava (8.4).

Confira também em **EventBridge → Scheduler** que `zerocast-guard-hourly` está ativa; na hora seguinte, `usage_snapshots` ganha mais seis linhas.

#### 8.4 Como liberar a trava

A liberação é só manual, pelo admin (papel `admin`; `demo_admin` recebe 403). Não há tela de admin ainda (fase 4): em https://zerocast.dev, logado como admin, abra o console do navegador (F12) e rode:

```js
await fetch('https://api.zerocast.dev/admin/cost-lock/release', { method: 'POST', credentials: 'include' }).then((r) => r.status)
```

Esperado: `204`. A API primeiro volta a concorrência reservada do worker para `WORKER_RESERVED_CONCURRENCY` (8) e só então destrava; se a AWS recusar, responde `502` com `worker_unavailable` e a trava continua. Antes de liberar, resolva a causa: se o uso continuar em 80% ou mais, a próxima execução da guard trava de novo.

A liberação e a guard seguram a mesma linha de `cost_lock` (`FOR UPDATE`) enquanto mexem na concorrência do worker, então não se intercalam. Se, mesmo assim, a demonstração não converter depois de liberar a trava (as qualidades ficam "na fila" até "tempo esgotado"), confira a concorrência do worker e volte para 8:

```bash
export MSYS_NO_PATHCONV=1
aws lambda get-function-concurrency --profile zerocast --region sa-east-1 --function-name zerocast-worker
aws lambda put-function-concurrency --profile zerocast --region sa-east-1 \
  --function-name zerocast-worker --reserved-concurrent-executions 8
```

### Passo 9. GB-s medido por run

O orçamento da spec (§5.3) é de **no máximo 300 GB-s por run** (4 qualidades de um clipe de ~30 s); com 20 runs por dia, isso fica abaixo da cota de 400 mil GB-s por mês somada à API. Cada qualidade é uma invocação do worker, e a última a terminar também monta o master.

Logo depois de um run (sem outro run no meio), liste as linhas `REPORT` do worker:

```bash
export MSYS_NO_PATHCONV=1
aws logs tail /aws/lambda/zerocast-worker --since 30m --filter-pattern REPORT --profile zerocast --region sa-east-1
```

Cada linha traz `Billed Duration: <ms>` e `Memory Size: 2048 MB`. O GB-s do run é a soma das 4 `Billed Duration` em segundos × 2 (GB). Exemplo: 4 invocações de 30.000 ms → 120 s × 2 GB = 240 GB-s. O "raio-x" da página mostra a duração de cada qualidade e serve de conferência.

Não use o CloudWatch Logs Insights para isso: ele cobra por GB consultado.

| Data | Clipe | Billed Duration 360p / 480p / 720p / 1080p (ms) | GB-s do run | Dentro de 300? |
|---|---|---|---|---|
| 2026-12-19 | `tears-of-steel-clip` (30 s) | 23.037 / 31.622 / 56.649 / 103.719 | ~430 | não: aplicar a ordem abaixo |
| 2026-12-19 | `big-buck-bunny-clip` (20 s, `medium`) | 24.107 / 27.447 / 55.025 / 81.333 | ~376 | não: preset `veryfast` no worker |
| 2026-12-19 | `sintel-clip` (20 s, `veryfast`) | 13.199 / 15.471 / 22.753 / 35.690 | ~174 | sim |

Se passar de 300 GB-s, a ordem combinada na spec é: primeiro encurtar o clipe (30 s → 20 s), depois um preset do FFmpeg mais rápido no worker; a cota diária de 20 e a qualidade 1080p só caem por último, com o Igor consultado.

### Passo 10. Conferência de custo

Alguns dias depois do deploy e de novo no fim do mês, confira e tire prints:

- **AWS → Billing and Cost Management → Free Tier**: **Lambda** (requisições e GB-s) e **SQS** (requisições; a guard lista as filas a cada hora) aparecem e estão dentro das cotas, assim como CloudWatch (chamadas de API da medição), CloudWatch Logs e SSM. **Bills** com US$ 0,00.
- A conta só usa `sa-east-1`; a guard não mede outras regiões. Se a página de Free Tier mostrar uso em outra região, investigue.
- **Cloudflare → R2 → Overview**: armazenamento e operações de `zerocast-media` e `zerocast-tfstate` coerentes com os `r2*` de `usage_snapshots`; nenhuma cobrança em **Billing**.
- No Neon, `select metric, max(value / "limit") from usage_snapshots where taken_at > date_trunc('month', now()) group by metric;` dá o pico do mês por métrica.

---

## Parte C. Manutenção

- **Latência de detecção:** a guard roda de hora em hora. Os runs vencidos (rendition `queued` há mais de 15 min, ou `processing` há mais que o timeout do worker + 60 s) também são varridos a cada `GET` de run na API (`apps/api/src/pipeline/pipeline.service.ts`), então com a página aberta o usuário vê "tempo esgotado" logo após o prazo. Sem nenhum `GET` (página fechada), quem varre é só a guard: um run com rendition parada na fila, ou com a montagem do master caída no meio (reservada há mais de 15 min, varrida só pela guard), pode levar até cerca de **75 minutos** (15 min + 1 h) para virar `failed`. A trava em si também pode demorar até 1 h (mais o atraso de alguns minutos das métricas do CloudWatch) para disparar.
- **Concorrência do worker:** o Terraform só a define na criação (`ignore_changes`), para um `apply` não desfazer a trava. Para mudar o teto depois, mude `worker_reserved_concurrency` no `terraform.tfvars`, rode `plan`/`apply` (atualiza o `WORKER_RESERVED_CONCURRENCY` da API) e aplique o valor na função à mão, se a trava não estiver ativa:

```bash
aws lambda put-function-concurrency --profile zerocast --region sa-east-1 \
  --function-name zerocast-worker --reserved-concurrent-executions <n>
```

- **Nova versão do FFmpeg:** gere um zip novo (passo 4, a partir da URL `release` ou de outro arquivo de `old-releases/`), confira que o roteiro imprime `cabe` (se imprimir `NÃO CABE`, veja o plano B de duas layers no passo 4), aponte `ffmpeg_layer_zip_path` e rode `plan`/`apply`; sai uma versão nova da layer e o worker passa a usá-la. Atualize a versão e o tamanho citados no passo 4.
- **DLQ:** ninguém consome a `zerocast-worker-dlq`; ela guarda por 14 dias as invocações que esgotaram as tentativas. Se tiver mensagens, leia com `aws sqs receive-message --queue-url <url>` para investigar e apague depois.
- **Código do worker e da guard:** o Terraform ignora mudanças no pacote; quem publica é o workflow de deploy, com o papel `zerocast-api-deploy`.
- **Tokens:** para trocar o token R2 do worker ou o de análise, grave o valor novo no SSM com `--overwrite` (passo 3) e publique o código de novo para forçar a partida a frio.
