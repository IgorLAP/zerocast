# Infraestrutura da fase 4: guia passo a passo

Este guia reúne o que precisa ser feito à mão na fase 4: a seção da [4a](#4a-clipes-novos) (clipes novos da demonstração) e a da [4b](#4b-painel-admin-modo-demonstração-e-cookie-só-no-host-da-api) (painel admin na Vercel, CORS da API e cookie de sessão só no host da API).

Segredos (chaves, tokens) **nunca** vão para arquivo versionado nem para o chat. Onde for preciso digitar credencial, digite você mesmo no terminal.

---

## 4a: clipes novos

Os clipes da demonstração passam a vir de três filmes abertos da Blender Foundation (baixados no Blender Studio), fora do catálogo, cada um com pôster próprio: `sprite-fright-clip` (Sprite Fright), `spring-clip` (Spring) e `cosmos-laundromat-clip` (Cosmos Laundromat). Os slugs, créditos e licenças estão em `packages/catalog/src/demo-clips.ts`.

O `media:clip` recorta o trecho, envia a fonte para `demo/sources/<clipSlug>.mp4` (com `Cache-Control: private, no-store`, que só impede o cache: o objeto continua acessível pela URL pública, como as fontes da fase 3) e, na mesma execução, gera o pôster a partir do quadro do meio do trecho (JPEG com 1280 de largura) e o envia para `demo/posters/<clipSlug>.jpg` (público, servido pelo cache do Cloudflare em `media.zerocast.dev`). Nenhum dos dois prefixos casa com as regras de expiração do R2 (`demo/runs/` e `m/demo-`).

> **Ordem: os passos abaixo vêm ANTES do merge da branch da fase 4a na `main`.** Depois do merge, a página só aceita run com os clipes novos e mostra os pôsteres deles; sem a fonte e o pôster no R2, o run falha e o pôster aparece quebrado.

Requisitos: `ffmpeg` no PATH e as credenciais do R2 em `tools/media/.env.local`, as mesmas do `media:upload` e da fase 3 (modelo em `tools/media/.env.example`). Os comandos são do PowerShell, na raiz do repositório.

### Passo 1. Baixar os filmes

Baixe cada filme na página oficial do Blender Studio, na maior resolução disponível com pelo menos 1920 de largura (o clipe é sempre escalado para 1920):

| Clipe | Página oficial |
|---|---|
| `sprite-fright-clip` | https://studio.blender.org/films/sprite-fright/ |
| `spring-clip` | https://studio.blender.org/films/spring/ |
| `cosmos-laundromat-clip` | https://studio.blender.org/films/cosmos-laundromat/ |

### Passo 2. Licenças (conferidas em 2026-12-29)

As licenças e atribuições abaixo foram conferidas pelo Igor nas páginas oficiais e já estão em `packages/catalog/src/demo-clips.ts`; a `/pipeline` mostra o crédito "Trecho de <obra>, de Blender Foundation (recortado e convertido). Licença <licença>.":

| Clipe | Licença | Atribuição pedida pela página |
|---|---|---|
| `sprite-fright-clip` | CC BY 1.0 | (CC) Blender Foundation \| studio.blender.org |
| `spring-clip` | CC BY 4.0 | © Blender Foundation \| cloud.blender.org/spring |
| `cosmos-laundromat-clip` | CC BY 3.0 | (CC) Blender Foundation \| gooseberry.blender.org |

Se trocar algum filme, confira a licença dele antes e ajuste o `demo-clips.ts` antes do merge. Só suba filme sob CC BY (sem ND, que proíbe o recorte).

### Passo 3. Gerar os pacotes de que a CLI depende

O `tsx` importa o `dist` deles:

```powershell
pnpm nx run-many -t build -p catalog hls
```

### Passo 4. Escolher o início de cada trecho

Abra cada filme num player e escolha um trecho de ~20 s com movimento, sem créditos nem tela preta. O pôster sai do quadro do meio do trecho (início + 10 s), então confira que esse quadro é bonito. Anote o início em segundos.

### Passo 5. Recortar e enviar cada clipe

Um comando por clipe (troque o caminho e o início pelos seus; a duração padrão vem de `CLIP_SECONDS` em `packages/catalog`, hoje 20 s):

```powershell
pnpm media:clip "<caminho>\sprite-fright.mp4" sprite-fright-clip <início-s>
```

```powershell
pnpm media:clip "<caminho>\spring.mp4" spring-clip <início-s>
```

```powershell
pnpm media:clip "<caminho>\cosmos-laundromat.mp4" cosmos-laundromat-clip <início-s>
```

Cada execução termina com duas linhas: `enviado: demo/sources/<clipSlug>.mp4 (bucket 'zerocast-media')` e `enviado: demo/posters/<clipSlug>.jpg (bucket 'zerocast-media')`. Se o pôster não ficou bom, rode de novo com outro início: os dois objetos são sobrescritos.

### Passo 6. Conferir os pôsteres

Abra no navegador:

- https://media.zerocast.dev/demo/posters/sprite-fright-clip.jpg
- https://media.zerocast.dev/demo/posters/spring-clip.jpg
- https://media.zerocast.dev/demo/posters/cosmos-laundromat-clip.jpg

O pôster fica em cache por até 1 dia (`public, max-age=86400`); se reenviar um pôster já aberto, a versão nova pode demorar a aparecer.

### Passo 7. Anotar os inícios usados

| Clipe | Arquivo de origem | Início (s) | Duração (s) |
|---|---|---|---|
| `sprite-fright-clip` | | | 20 |
| `spring-clip` | | | 20 |
| `cosmos-laundromat-clip` | | | 20 |

### Os clipes antigos ficam no R2

**Não apague** `demo/sources/big-buck-bunny-clip.mp4`, `demo/sources/sintel-clip.mp4` nem `demo/sources/tears-of-steel-clip.mp4`. Os clipes antigos foram aposentados (não aceitam run novo), mas o histórico de conversões continua exibindo os runs feitos com eles, usando os pôsteres dos filmes do catálogo, e um run em andamento no momento do deploy ainda pode precisar da fonte.

---

## 4b: painel admin, modo demonstração e cookie só no host da API

A 4b põe no ar o painel admin em Angular (`admin.zerocast.dev`, SPA estática na Vercel Hobby), o modo demonstração self-service e o `zc_session` só no host da API. O porquê está na spec (`docs/superpowers/specs/2026-12-29-zerocast-fase-4-design.md`, §5 a §7) e nos ADRs [0018](../adr/0018-admin-como-spa-estatica-e-canal-por-polling.md) e [0019](../adr/0019-cookie-de-sessao-so-no-host-da-api.md).

O que o Terraform cria ou altera (`infra/terraform/admin.tf` e `lambda.tf`):

| Recurso | O quê |
|---|---|
| `vercel_project.admin` | Projeto `zerocast-admin` no time Hobby da Vercel (o mesmo do `zerocast`, informado em `vercel_team`), ligado ao repositório `IgorLAP/zerocast` (branch de produção `main`), com `root_directory = "apps/admin"`, sem framework, build `pnpm nx build admin` e saída `dist/browser` (os mesmos do `apps/admin/vercel.json`, que traz também o rewrite da SPA e os cabeçalhos). |
| `vercel_project_domain.admin` | Domínio `admin.zerocast.dev` no projeto. |
| `cloudflare_dns_record.admin` | CNAME `admin` → alvo recomendado pela Vercel para o projeto (lido pelo data source `vercel_domain_config`), em *DNS only*. |
| `aws_lambda_function.api` (alteração) | `CORS_ORIGINS = "https://zerocast.dev,https://admin.zerocast.dev"`. |

Projeto, domínio e DNS nascem e morrem juntos no mesmo `apply`, então o CNAME nunca sobra apontando para um projeto apagado. O projeto do site (`zerocast`) continua fora do Terraform.

**Token da Vercel:** fica só na sessão do terminal do `apply`, como o `CLOUDFLARE_API_TOKEN`. Não vai para o SSM nem para o CI (desvio da spec §7, registrado no ADR 0018): o CI só roda `terraform validate`, que não autentica.

> **Daqui em diante, todo `terraform plan` ou `apply`, de qualquer fase, precisa de `VERCEL_API_TOKEN` na sessão**, porque o provider `vercel` faz o refresh do projeto do admin e lê o data source do domínio a cada execução. Sem o token, o `plan` falha. As receitas de sessão das fases 2 e 3 já mencionam isso.

> **Ordem:** merge primeiro (passo 1), depois o `apply` (passos 2 e 3). A API com o cookie novo e as rotas admin entra no ar pelo deploy normal; o `apply` só acrescenta o admin ao `CORS_ORIGINS` e cria o projeto, o domínio e o DNS. Entre o merge e o `apply`, o link "Abrir o painel admin" da `/conta` aponta para um endereço que ainda não existe; faça os passos 2 e 3 logo depois do merge.

Resumo do estado:

| Passo | Quem | Estado |
|---|---|---|
| 1. Merge do PR e deploy | Igor | feito em 2026-12-30 |
| 2. Token da Vercel e sessão do terminal | Igor | feito em 2026-12-30 |
| 3. `terraform plan` e `apply` | Igor | feito em 2026-12-30 |
| 4. Conferir `https://admin.zerocast.dev` | Igor | feito em 2026-12-30 |
| 5. Conferir o `zc_session` só em `api.zerocast.dev` | Igor | feito em 2026-12-30 |

### Passo 1. Merge do PR e deploy

1. Faça o merge do PR da 4b na `main`.
2. O CI roda na `main` e, se passar, dispara o workflow **Deploy da API**: publica a API com o cookie novo (`zc_session` sem `Domain`) e as rotas `/admin/*` e `/me/demo-admin`, e roda o seed, que agora preserva os campos editoriais dos filmes já existentes. A 4b não tem migração nova.
3. A Vercel publica o site (`zerocast`) sozinha, como em todo push na `main`. Não há variável nova no site: o `NEXT_PUBLIC_ADMIN_URL` é opcional e, sem ele, vale `https://admin.zerocast.dev`.
4. Fumaça: `curl.exe -i https://api.zerocast.dev/films` responde 200 e `curl.exe -i https://api.zerocast.dev/admin/overview` responde 401 (sem sessão).

### Passo 2. Token da Vercel e sessão do terminal

1. Em https://vercel.com/account/settings/tokens, crie um token:
   - **Token Name:** `zerocast-terraform-full`;
   - **Scope:** o time Hobby da conta (o mesmo do projeto do site, `zerocast`);
   - **Permissões:** acesso completo ao time (*Full Access*). Com permissões limitadas, o token lista projetos mas não lê o time, e o provider falha na inicialização com `team_unauthorized - You are not authorized`;
   - **Expiration:** curta (por exemplo, 7 dias). O token só é usado no `apply`; para o próximo, crie outro.

   Copie o valor uma vez e não o guarde em arquivo.
2. A conta da Vercel já tem o app do GitHub com acesso ao `IgorLAP/zerocast` (usado pelo `zerocast`); o projeto novo usa o mesmo. Se o `apply` falhar ao ligar o repositório, confira em **GitHub → Settings → Applications → Vercel** que o repositório está liberado.
3. No PowerShell, na raiz do repositório, prepare a sessão (as variáveis somem ao fechar o terminal; cada `Read-Host -AsSecureString` pede o valor sem mostrá-lo):

```powershell
Set-Location infra/terraform
function Read-Secret($prompt) { [System.Net.NetworkCredential]::new('', (Read-Host $prompt -AsSecureString)).Password }
$env:AWS_ACCESS_KEY_ID     = Read-Secret 'R2 Access Key ID (estado do Terraform)'
$env:AWS_SECRET_ACCESS_KEY = Read-Secret 'R2 Secret Access Key (estado do Terraform)'
$env:CLOUDFLARE_API_TOKEN  = Read-Secret 'Cloudflare API token (DNS)'
$env:VERCEL_API_TOKEN      = Read-Secret 'Vercel API token'
aws sso login --profile zerocast
$env:TF_VAR_origin_secret = (aws ssm get-parameter --profile zerocast --region sa-east-1 `
  --name /zerocast/api/ORIGIN_SECRET --with-decryption --query Parameter.Value --output text).Trim()
```

   O token com escopo de time só funciona quando a requisição informa o time; sem ele, a API responde `forbidden` (no primeiro `apply` da 4b, "You don't have permission to create the project"). Por isso o provider recebe o time pela variável `vercel_team`: copie o **Team ID** (começa com `team_`) de **vercel.com → Settings → Team Basics** e acrescente ao `infra/terraform/terraform.tfvars` a linha `vercel_team = "team_..."` (o arquivo é ignorado pelo git; veja o `terraform.tfvars.example`). Para conferir o token com o time antes do `plan`:

```powershell
$team = Read-Host 'Team ID'
(Invoke-RestMethod "https://api.vercel.com/v9/projects?teamId=$team&limit=5" -Headers @{Authorization="Bearer $env:VERCEL_API_TOKEN"}).projects | Select-Object name
```

   A lista deve trazer o `zerocast`.

   O `VERCEL_API_TOKEN` passa a ser exigido em todo `plan`/`apply` depois deste (também nos guias das fases 2 e 3); crie um token novo quando o anterior tiver expirado.

   As credenciais do R2 são as do **estado** (bucket `zerocast-tfstate`, fase 2, passo 3) e o token do Cloudflare é o `zerocast-terraform-dns` (ampliado na fase 3, passo 2.2), que já tem `Zone → DNS → Edit` em `zerocast.dev`, o bastante para o CNAME novo. O `.Trim()` tira o fim de linha do `aws.exe`; sem ele, o Terraform recusa o `origin_secret` (precisa ter exatamente 64 caracteres hexadecimais).

### Passo 3. `terraform plan` e `apply`

O provider `vercel/vercel` é novo, então o `init` precisa rodar de novo para baixá-lo (a versão está fixada no `.terraform.lock.hcl`):

```powershell
terraform init "-backend-config=backend.hcl"
terraform plan "-out=fase-4b.tfplan"
terraform apply fase-4b.tfplan
Remove-Item fase-4b.tfplan   # o plano salvo contém o origin_secret em claro
```

O `plan` deve mostrar **3 criações e 2 alterações, nada destruído**:

- criação de `vercel_project.admin`, `vercel_project_domain.admin` e `cloudflare_dns_record.admin` (o conteúdo do CNAME aparece como `(known after apply)`, porque o data source `vercel_domain_config` só é lido depois de o domínio entrar no projeto);
- alteração no lugar de `aws_lambda_function.api`: só o `CORS_ORIGINS`, que ganha `,https://admin.zerocast.dev`;
- alteração no lugar de `aws_iam_role_policy.deploy` (`lambda-code-deploy`), com a política como `(known after apply)`: o documento depende do ARN da Lambda da API, que tem alteração pendente, então o Terraform adia a leitura do data source para o `apply`. O ARN não muda, e a política sai igual (no máximo é regravada com o mesmo conteúdo). Se o `CORS_ORIGINS` já tiver sido aplicado numa tentativa anterior, as duas alterações somem do plano.

Se aparecer um `destroy` ou `replace`, não aplique: pare e revise o plano.

O aviso **"Configuration conflict detected"** do provedor da AWS continua aparecendo e é esperado (perfil explícito × credenciais do R2 na sessão; veja `docs/infra/fase-2.md`, passo 4.1).

**Se falhar** (com a sessão do passo 2 ainda aberta): se o CNAME recomendado vier vazio no primeiro `apply` (o registro `admin` sem conteúdo, ou o `apply` acusando valor vazio), rode de novo `terraform plan "-out=fase-4b.tfplan"`, `terraform apply fase-4b.tfplan` e `Remove-Item fase-4b.tfplan`, já com o domínio no projeto; se o domínio pedir verificação por TXT, siga o que o painel da Vercel indicar em **zerocast-admin → Settings → Domains**.

Depois do `apply`:

1. Na Vercel, abra **zerocast-admin → Settings → Domains**: `admin.zerocast.dev` deve aparecer como **Valid Configuration** (a emissão do certificado leva alguns minutos). Confira que o valor do CNAME mostrado lá é o mesmo do registro `admin` no Cloudflare (**DNS → Records**, *DNS only*).
2. Criar o projeto pela API não dispara deploy. Em **zerocast-admin → Deployments**, crie o primeiro deploy a partir da `main` (**Create Deployment**, branch `main`); daí em diante, cada push na `main` publica sozinho. O build deve terminar com `pnpm nx build admin` e a saída em `apps/admin/dist/browser`.
3. Limpe a sessão: `Remove-Item Env:VERCEL_API_TOKEN, Env:CLOUDFLARE_API_TOKEN, Env:AWS_ACCESS_KEY_ID, Env:AWS_SECRET_ACCESS_KEY, Env:TF_VAR_origin_secret` (ou feche o terminal). Se não for mais usar o token da Vercel, revogue-o na mesma página em que o criou.

### Passo 4. Conferir `https://admin.zerocast.dev`

1. Cabeçalhos:

```powershell
curl.exe -I https://admin.zerocast.dev/
curl.exe -I https://admin.zerocast.dev/fila   # rota interna da SPA: 200 pelo rewrite para /index.html
```

   Esperado nos dois: `200`, `content-security-policy` igual à do `apps/admin/vercel.json` (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; ... connect-src https://api.zerocast.dev; ... frame-ancestors 'none'; ...`), `referrer-policy: strict-origin-when-cross-origin` e `x-content-type-options: nosniff`.

2. CORS da API para o admin:

```powershell
curl.exe -s -o NUL -D - -X OPTIONS https://api.zerocast.dev/me -H "Origin: https://admin.zerocast.dev" -H "Access-Control-Request-Method: GET"
```

   Esperado: `access-control-allow-origin: https://admin.zerocast.dev` e `access-control-allow-credentials: true`.

3. Login pelo Next: numa janela anônima, abra `https://admin.zerocast.dev`. Sem sessão, ele redireciona para `https://zerocast.dev/entrar?next=https%3A%2F%2Fadmin.zerocast.dev%2F`; depois de entrar, volta para o admin. Um link direto (ex.: `https://admin.zerocast.dev/fila`) leva o caminho no `next` e volta para a mesma tela.
4. Modo demonstração: com uma conta de papel `user` e e-mail confirmado, o admin mostra a tela que explica como ativar, com link para a `/conta`. Na `/conta`, clique em **Ver painel admin (modo demonstração)** e depois em **Abrir o painel admin**. Esperado: a faixa "Modo demonstração: você vê tudo, mas não pode alterar nada.", o consumo do mês e a trava na Visão geral, e o botão **Salvar** do Catálogo (e o **Liberar trava**, que só aparece com a trava ligada) desabilitado com a dica "Ação disponível apenas para o administrador. Este é um modo demonstração.".
5. Ao vivo: em outra aba, dispare uma conversão em `https://zerocast.dev/pipeline` e veja o run aparecer (em até 30 s) e avançar na aba **Fila** do admin. Na fila, o e-mail das outras contas aparece mascarado (`r*****@gmail.com`) e o próprio, inteiro.
6. Com a conta do `admin` (`ADMIN_EMAIL`), os botões de escrita ficam habilitados. Ao editar um título no **Catálogo**, o site mostra o valor novo já na primeira visita depois de salvar (revalidação sob demanda, [ADR 0020](../adr/0020-revalidacao-sob-demanda-do-catalogo.md)). Se o aviso da API ao site falhar, vale o ISR (até ~11 min: a página e o cache de dados do `fetch` têm 300 s cada um) e o motivo fica no log da API.

### Passo 5. `zc_session` só em `api.zerocast.dev`

O painel **Application → Cookies** do DevTools (Chrome, Brave) lista os cookies que a página usou, inclusive os das requisições a outros hosts: na aba de `https://zerocast.dev`, o `zc_session` aparece ali porque o site chama `api.zerocast.dev/me`, e isso não indica falha. O que decide é a coluna **Domain** e a requisição que leva o cookie. Depois de um login novo (saia e entre de novo, para a API regravar os cookies), confira:

1. **API:** em **Network**, a requisição `/me` → aba **Cookies** mostra o `zc_session` enviado, com **Domain** `api.zerocast.dev` (sem ponto na frente), `HttpOnly`, `Secure` e `SameSite=Lax`, e um só `zc_session` (o antigo, com Domain `.zerocast.dev`, não está mais lá).
2. **Site:** em **Network**, uma requisição ao próprio site (o documento `zerocast.dev` ou uma `…?_rsc=…` do Next) → aba **Cookies**: em **Request cookies** aparece só o `zc_logged`, sem o `zc_session`.
3. O `zc_logged` vai nas requisições ao site, à API e ao admin, com Domain `.zerocast.dev` (domínio pai).

Se ainda aparecer um `zc_session` com Domain `.zerocast.dev`, ele é o antigo: a API o apaga no próximo login ou renovação de sessão, e o logout apaga os dois.

### Custo do polling (spec §5.4)

O admin é estático (sem função da Vercel); o custo cai nas requisições da Lambda da API e do CloudFront Free, ambos com 1 milhão por mês. Com a aba visível, a Fila e a Visão geral (bloco "Fila agora", que consulta `/admin/overview` no mesmo ciclo) buscam a cada 1,5 s enquanto há run ativo (40 requisições por minuto) e a cada 30 s sem run ativo (2 por minuto). O raio-x de um run busca a cada 1,5 s enquanto o run está ativo e encerra o ciclo quando ele termina ou não existe (404); qualquer outro erro (rede, 5xx) o reagenda em 30 s. Nas três telas, 401 e 403 encerram o ciclo: 401 leva ao login do site, que volta para a mesma tela, e 403 (ex.: a pessoa saiu do modo demonstração na `/conta`) leva a `/ativar`, que busca a sessão de novo. Com a aba oculta, nada é buscado.

- **Pior caso com run ativo:** 20 runs por dia (a cota diária) × ~3 min ativos × 40 req/min ≈ 2.400 req/dia ≈ 72 mil por mês, por aba do admin aberta acompanhando cada run.
- **Pior caso de um run travado:** um run que falha por tempo fica ativo até 15 min em `queued` (~600 req); uma montagem caída, até a guard horária, cerca de 75 min (~3.000 req). Mesmo com um run assim por dia, são ~90 mil por mês a mais por aba aberta acompanhando.
- **Ocioso:** 2 req/min por aba aberta e visível sem run ativo, ou ~2.880 por dia (~86 mil por mês) se ficasse aberta e visível o mês inteiro.
- Somados, e mesmo com algumas abas, ficam bem abaixo de 1 milhão por mês. O raio-x da `/pipeline` do Next, que existe desde a fase 3, faz o mesmo ciclo de 1,5 s para quem disparou o run.

### Conferência manual (checklist do PR)

- **Header sem salto no navegador:** com sessão, recarregue `https://zerocast.dev`; o menu da conta mostra o skeleton e troca para "e-mail · Minha conta · Sair" sem passar por "Entrar". Sem sessão, mostra "Entrar" direto, sem piscar.
- **Admin visualmente:** as quatro abas (Visão geral, Fila, Consumo, Catálogo), no desktop e no celular, com o tema dos tokens do Design System e o spinner nos carregamentos.
- **Tempo do job e2e no CI:** o job `e2e` tem `timeout-minutes: 15`; com o admin servido e o spec novo, confira em **Actions** quanto ele leva e se sobra margem.

## Revalidação sob demanda do catálogo (ADR 0020)

Depois de gravar um filme (`PATCH /films/:slug` ou `POST /films`), a API chama `POST https://zerocast.dev/api/revalidate` com o cabeçalho `x-revalidate-secret`, e o site expira o cache do catálogo: a primeira visita seguinte já mostra o valor novo. O segredo `REVALIDATE_SECRET` fica em dois lugares, no SSM da API e na Vercel. Não há Terraform: a API já lê tudo em `/zerocast/api/` (e a política IAM cobre o caminho).

> **Ordem:** o segredo vai para o SSM e para a Vercel **antes** do merge. Em produção a API não sobe sem o parâmetro (`REVALIDATE_SECRET: obrigatória em produção`), e o site só lê a variável nova num deploy feito depois de ela existir.

Um comando por vez, no Windows PowerShell 5.1:

1. Gere o segredo sem mostrá-lo (gerador criptográfico pela instância, que existe no 5.1):

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $s = -join ($b | ForEach-Object { '{0:x2}' -f $_ })
```

2. Grave no SSM:

```powershell
aws sso login --profile zerocast
```

```powershell
aws ssm put-parameter --profile zerocast --region sa-east-1 --name /zerocast/api/REVALIDATE_SECRET --type SecureString --value $s
```

3. Na Vercel, projeto `zerocast` → **Settings → Environment Variables**: crie `REVALIDATE_SECRET` marcando só **Production** (os previews nunca recebem a chamada da API). Para colar o valor, copie-o para a área de transferência:

```powershell
$s | Set-Clipboard
```

   Depois de salvar na Vercel, limpe a área de transferência e a variável:

```powershell
Set-Clipboard -Value ' '; Remove-Variable s, b
```

4. Faça o merge. O workflow **Deploy da API** publica a API (que lê o parâmetro na partida a frio) e a Vercel publica o site com a variável.

5. Conferência:
   - `curl.exe -s -o NUL -w "%{http_code}" -X POST https://zerocast.dev/api/revalidate` responde `401` (sem o segredo);
   - edite um título no **Catálogo** do admin, recarregue `https://zerocast.dev` uma vez e veja o valor novo; volte o título;
   - se não aparecer, o log da API mostra o motivo, numa linha `SiteRevalidator` (`Aviso de revalidação ao site respondeu 401.` indica segredos diferentes nos dois lugares). No Git Bash: `MSYS_NO_PATHCONV=1 aws logs tail /aws/lambda/zerocast-api --profile zerocast --region sa-east-1 --since 10m`.

**Rotação:** repita os passos 1 a 3 com um valor novo (no passo 2, acrescente `--overwrite`), depois force uma partida a frio da API (um novo deploy pelo workflow **Deploy da API**, via **Run workflow**) e um redeploy do site na Vercel. Entre os dois, os avisos falham com 401 e o site segue o ISR.

