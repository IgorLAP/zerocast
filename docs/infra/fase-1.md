# Infraestrutura da fase 1: guia passo a passo

Este guia reúne tudo o que precisa ser feito nos painéis (domínio, Cloudflare, R2, Vercel) para publicar o zerocast da fase 1. Os passos numerados seguem a Task 8 do plano. Onde aparece `<dominio>`, use o domínio que você escolher (ex.: `meudominio.com.br`).

Regra de ouro da fase: **custo zero**. Só cotas gratuitas permanentes; a única despesa aceita é o registro anual do domínio.

Resumo do que já está pronto e do que falta:

| Passo | Quem | Estado |
|---|---|---|
| 1. Domínio e Cloudflare | Igor | feito |
| 2. R2, bucket, CORS, cache, WAF, token | Igor | feito |
| 3. Download dos filmes e legendas | automático | feito (seção 1 abaixo) |
| 4. Conversão para HLS | automático | feito (seção 2 abaixo) |
| 5. Envio ao R2 | Igor | feito |
| 6. Verificação de cache e cabeçalhos | Igor | feito |
| 7. Vercel | Igor | feito |
| 8. Linha de base de uso do R2 | Igor | feito (linha de base do envio; confirmar no painel) |

---

## Parte A. Registro do que foi feito automaticamente (passos 3 e 4)

### A.1 Fontes oficiais usadas (passo 3)

Os arquivos ficam fora do repositório (em `tools/media/out/tmp/sources/`, ignorado pelo git) e são apagados depois da conversão.

| Filme | Arquivo | URL | Tamanho do download |
|---|---|---|---|
| Big Buck Bunny | `bbb_sunflower_1080p_30fps_normal.mp4` (dentro de um .zip) | https://download.blender.org/demo/movies/BBB/bbb_sunflower_1080p_30fps_normal.mp4.zip | 275.524.128 bytes (263 MiB) |
| Sintel | `Sintel.2010.1080p.mkv` | https://download.blender.org/durian/movies/Sintel.2010.1080p.mkv | 1.180.090.590 bytes (1,10 GiB) |
| Tears of Steel | `tears_of_steel_1080p.mov` (dentro de um .zip) | https://download.blender.org/demo/movies/ToS/tears_of_steel_1080p.mov.zip | 583.774.281 bytes (557 MiB) |

Páginas oficiais de referência: https://peach.blender.org, https://durian.blender.org, https://mango.blender.org. Os três são CC BY 3.0.

Legendas oficiais:

| Filme | Idioma | URL | Observação |
|---|---|---|---|
| Big Buck Bunny | nenhuma | n/a | o curta não tem diálogos |
| Sintel | en | https://durian.blender.org/wp-content/content/subtitles/sintel_en.srt | |
| Sintel | pt | https://durian.blender.org/wp-content/content/subtitles/sintel_pt.srt | codificado em ISO-8859-1; convertido para UTF-8 com `iconv -f ISO-8859-1 -t UTF-8` antes do `media:encode` |
| Tears of Steel | en | https://download.blender.org/demo/movies/ToS/subtitles/TOS-en.srt | |
| Tears of Steel | pt (PT-BR) | https://download.blender.org/demo/movies/ToS/subtitles/TOS-PT-BR.srt | usa `->` em vez de `-->` nos tempos; corrigido com `sed 's/ -> / --> /'` antes do `media:encode` |

Nos filmes com legenda em português, `pt` ("Português") é a legenda `default`; `en` ("English") não é.

### A.2 Conversão (passo 4)

Comandos usados (Git Bash, na raiz do repositório; `S=tools/media/out/tmp/sources`):

```bash
pnpm media:encode --input $S/bbb_sunflower_1080p_30fps_normal.mp4 --slug big-buck-bunny
pnpm media:encode --input $S/Sintel.2010.1080p.mkv --slug sintel --subs pt=$S/sintel_pt.utf8.srt --subs en=$S/sintel_en.srt
pnpm media:encode --input $S/tears_of_steel_1080p.mov --slug tears-of-steel --subs pt=$S/TOS-PT-BR.fixed.srt --subs en=$S/TOS-en.srt
```

Resultado (ladder de 4 qualidades em todos: 1080p, 720p, 480p, 360p):

| Filme | Duração real (ffprobe) | Em `durationSeconds` | Tempo de conversão | Tamanho | Arquivos (incl. master) | Legendas |
|---|---|---|---|---|---|---|
| Big Buck Bunny | 634,6 s | 635 | ~7 min | 770 MB | 434 | nenhuma |
| Sintel | 888,03 s | 888 | ~9 min | 1,1 GB | 604 | pt (padrão), en |
| Tears of Steel | 734,17 s | 734 | ~7 min | 902 MB | 504 | pt (padrão), en |

Total: 2,7 GB em `tools/media/out/` (`du -sch tools/media/out/catalog tools/media/out/m`), dentro do limite de 4 GB; o `--dry-run` do envio soma 1.542 arquivos (a quantidade de operações classe A do primeiro envio, longe do 1 milhão mensal).

Observação: o master oficial do Big Buck Bunny dura 634,6 s (o valor 596 usado antes era uma estimativa do curta original e foi corrigido no catálogo).

---

## Parte B. Passos do Igor

### Passo 1. Domínio e Cloudflare

1. Escolha e compre o domínio (registro anual; é o único custo permitido na fase).
2. Crie ou acesse sua conta no Cloudflare e clique em **Add a domain** (Onboard a domain).
3. Escolha o plano **Free**.
4. No registrador, troque os servidores de nomes (nameservers) pelos dois que o Cloudflare indicar.
5. Aguarde o status do domínio ficar **Active** no Cloudflare (pode levar de minutos a algumas horas).
6. Em **SSL/TLS**, deixe o modo em **Full (strict)**. Como os registros da Vercel ficam em *DNS only* (proxy desligado), esse modo na prática só importa para `media.<dominio>`, que passa pelo proxy do Cloudflare.

O redirecionamento de `www.<dominio>` para `<dominio>` não é feito no Cloudflare: como os registros da Vercel ficam em *DNS only*, o tráfego não passa pelo proxy e uma Redirect Rule do Cloudflare nunca seria executada. Quem faz o redirecionamento (308) é a Vercel; veja o passo 7.

### Passo 2. R2, bucket, domínio, CORS, cache, WAF e token

**Aviso:** o R2 pode pedir uma forma de pagamento (cartão) mesmo dentro do free tier. O uso planejado cabe no free tier (10 GB-mês de armazenamento, 1 milhão de operações classe A e 10 milhões de classe B por mês). Mesmo assim, **ative as notificações de faturamento do Cloudflare** (Manage Account → Notifications → Billing → crie um alerta de uso/cobrança com envio para o seu e-mail) para saber de imediato se alguma cobrança surgir.

#### 2.1 Ativar o R2 e criar o bucket

1. No painel do Cloudflare, abra **R2 Object Storage** e conclua a ativação (pode pedir forma de pagamento).
2. **Create bucket**:
   - Nome: `zerocast-media`.
   - Localização: automática.
   - Classe de armazenamento padrão: **Standard**.
3. Dentro do bucket, em **Settings**:
   - **Public access → R2.dev subdomain**: deixe **desativado** (Disabled). O acesso público só pode ser pelo domínio customizado, para passar pelo cache e pelo WAF.

#### 2.2 Domínio customizado do bucket

1. Em **Settings → Custom Domains → Add**, informe `media.<dominio>`.
2. Confirme a criação do registro DNS (o Cloudflare cria automaticamente, em modo *Proxied*).
3. Aguarde o status ficar **Active**.

#### 2.3 CORS do bucket

1. Em **Settings → CORS Policy → Add CORS policy**, abra a aba **JSON** e cole exatamente:

```json
[{"AllowedOrigins":["*"],"AllowedMethods":["GET","HEAD"],"AllowedHeaders":["*"],"MaxAgeSeconds":86400}]
```

2. Salve.

Por que `*`: o catálogo é público, sem credenciais, e uma origem específica quebra com o cache do plano Free (o cache não varia por `Origin`, então a primeira resposta valeria para todo mundo). Veja o [ADR 0003](../adr/0003-r2-com-cache-e-master-em-prefixo-proprio.md).

#### 2.4 Cache Rule

1. No domínio `<dominio>`, vá em **Caching → Cache Rules → Create rule**.
2. Nome: `media em cache`.
3. Quando: **Hostname equals** `media.<dominio>` (expressão: `(http.host eq "media.<dominio>")`).
4. Então:
   - **Cache eligibility**: **Eligible for cache**.
   - **Edge TTL**: **Use cache-control header if present, bypass cache if not**. Objetos sem `Cache-Control` (por exemplo, uma resposta 404) não entram no cache, e só o que a ferramenta de envio marcou com o cabeçalho é cacheado.
   - **Browser TTL**: **Respect origin**.
5. **Deploy**.

#### 2.5 Regra de WAF contra hotlink

Em **Security → WAF → Custom rules → Create rule** (o plano Free inclui algumas regras):

1. Nome: `bloquear hotlink da midia`.
2. Expressão (clique em **Edit expression** e cole, trocando `<dominio>` e `<conta-vercel>`, o sufixo da sua conta na Vercel que aparece no endereço dos previews, ex.: `igorlaps-projects`):

```
(http.host eq "media.<dominio>" and len(http.referer) > 0 and not (http.referer eq "https://<dominio>" or starts_with(http.referer, "https://<dominio>/") or starts_with(http.referer, "https://www.<dominio>/") or starts_with(http.referer, "http://localhost:") or (starts_with(http.referer, "https://zerocast-") and http.referer contains "-<conta-vercel>.vercel.app/")))
```

Atenção à sintaxe: `starts_with(...)` é função, mas `contains` é operador (`http.referer contains "..."`); escrever `contains(...)` dá erro "unknown identifier" no editor.

Em produção (2026-12-07) a regra está assim, validada com 11 casos (site, `www`, `localhost`, previews da conta e `Referer` vazio → 200; site externo, `localhost.evil.com`, outra conta da Vercel e `zerocast.dev.evil.com` → 403):

```
(http.host eq "media.zerocast.dev" and len(http.referer) > 0 and not (http.referer eq "https://zerocast.dev" or starts_with(http.referer, "https://zerocast.dev/") or starts_with(http.referer, "https://www.zerocast.dev/") or starts_with(http.referer, "http://localhost:") or (starts_with(http.referer, "https://zerocast-") and http.referer contains "-igorlaps-projects.vercel.app/")))
```

3. Ação: **Block**.
4. **Deploy**.

Efeito: requisições com `Referer` preenchido que não seja exatamente `https://<dominio>`, nem comece com `https://<dominio>/`, `https://www.<dominio>/` ou `http://localhost:`, nem seja de um preview da Vercel da própria conta (`https://zerocast-...-<conta-vercel>.vercel.app/`) recebem 403. A última cláusula mantém os deploys de preview (branches e PRs) com a mídia tocando. A regra é um controle brando, baseado em `Referer` (que pode ser forjado), coerente com o [ADR 0003](../adr/0003-r2-com-cache-e-master-em-prefixo-proprio.md). Para o domínio e o `localhost` usamos igualdade e prefixo (e não `contains`), para que `https://localhost.evil.com` ou `https://evil.com/?https://<dominio>/` não passem e para aceitar o `Referer` exato `https://<dominio>` sem barra. A cláusula dos previews precisa de `contains` (o meio do subdomínio da Vercel varia por deploy), mas exige o sufixo da conta, então só previews da própria conta passam; ainda assim é a parte mais frouxa da regra; um filtro exato exigiria expressões regulares, que não estão no plano gratuito. `Referer` vazio continua permitido (players nativos e `curl`).

#### 2.6 Token da API do R2

1. Em **R2 Object Storage → Manage API tokens → Create API token** (token de conta ou de usuário).
2. Permissão: **Object Read & Write**.
3. Escopo: **Apply to specific buckets only** e escolha `zerocast-media`.
4. Crie o token e copie **Access Key ID**, **Secret Access Key** (aparece uma única vez) e o **Account ID** (aparece na página do R2).
5. Crie o arquivo `tools/media/.env.local` (modelo em `tools/media/.env.example`; é ignorado pelo git; nunca commite segredos). Essas credenciais ficam só na sua máquina: o site na Vercel não precisa delas.

```
R2_ACCOUNT_ID=<id da conta>
R2_ACCESS_KEY_ID=<access key id>
R2_SECRET_ACCESS_KEY=<secret access key>
R2_BUCKET=zerocast-media
```

### Passo 5. Envio dos filmes ao R2

Os arquivos convertidos estão em `tools/media/out/` (veja a Parte A). Se você estiver em outra máquina, refaça o passo 4 com os links da Parte A.

Para cada `<slug>` em `big-buck-bunny`, `sintel`, `tears-of-steel`:

1. Confira o que será enviado (não precisa de credenciais):

```bash
pnpm media:upload --slug <slug> --dry-run
```

2. Envie de verdade:

```bash
pnpm media:upload --slug <slug>
```

O `master.m3u8` é enviado por último. Cada objeto sobe com `Content-Type` e `Cache-Control` corretos. Há um limite de 1,5 GB por filme como proteção da cota.

3. Confirme no painel do R2 que os prefixos `m/<slug>/` e `catalog/<slug>/` existem.

#### Solução de problemas: erro de checksum/assinatura no envio

O envio real funcionou sem esse ajuste (o `upload.ts` não precisou ser alterado). Fica registrado apenas como solução de problemas. Versões recentes do SDK da AWS para JavaScript (`@aws-sdk/client-s3`) passaram a adicionar checksums por padrão, e o R2 pode rejeitar o envio com erros do tipo de checksum inválido, `x-amz-checksum` não suportado ou `SignatureDoesNotMatch`. A correção conhecida é criar o `S3Client` desativando o cálculo automático de checksum, em `tools/media/src/upload.ts`:

```ts
const client = new S3Client({
  region: 'auto',
  endpoint: `https://${requireEnv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
  credentials: { /* ... */ },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});
```

O ajuste não foi aplicado, porque o envio teve sucesso. Se o erro aparecer em outra máquina ou versão do SDK, aplique-o e confira de novo com `--dry-run` e com o envio de um filme.

### Passo 6. Verificar cache e cabeçalhos

Rode no Git Bash, trocando `<dominio>`. Todos devem dar o resultado indicado. Os comandos usam GET e imprimem só os cabeçalhos (`-D -`, descartando o corpo), e não `curl -I`: o Cloudflare mostra requisições HEAD com `cf-cache-status: DYNAMIC`, o que atrapalha a leitura de HIT/MISS.

1. **Segmento em cache** (rode duas vezes; a segunda resposta deve ter `cf-cache-status: HIT` e `cache-control: public, max-age=31536000, immutable`):

```bash
curl -s -o /dev/null -D - https://media.<dominio>/catalog/sintel/720p/seg_00001.m4s
curl -s -o /dev/null -D - https://media.<dominio>/catalog/sintel/720p/seg_00001.m4s
```

2. **Manifesto** (deve ter `cache-control: public, max-age=60` e `content-type: application/vnd.apple.mpegurl`):

```bash
curl -s -o /dev/null -D - https://media.<dominio>/m/sintel/master.m3u8
```

3. **CORS depois do cache** (rode o item 2 primeiro, sem `Origin`; depois estes dois devem mostrar `access-control-allow-origin: *`, o que prova que o cache não "grudou" um cabeçalho errado):

```bash
curl -s -o /dev/null -D - -H "Origin: https://<dominio>" https://media.<dominio>/m/sintel/master.m3u8
curl -s -o /dev/null -D - -H "Origin: http://localhost:3000" https://media.<dominio>/m/sintel/master.m3u8
```

4. **Hotlink bloqueado** (deve responder `403`):

```bash
curl -s -o /dev/null -D - -H "Referer: https://exemplo.com/" https://media.<dominio>/catalog/sintel/poster.jpg
```

5. **Hotlink permitido para o próprio site** (deve responder `200`; as requisições do site passam):

```bash
curl -s -o /dev/null -D - -H "Referer: https://<dominio>/" https://media.<dominio>/catalog/sintel/poster.jpg
```

6. Se algo falhar: confira a Cache Rule (passo 2.4), os `Cache-Control` dos objetos (a ferramenta os grava no envio) e a regra de WAF (passo 2.5). Depois de mudar uma regra, aguarde um minuto e, se preciso, use **Caching → Configuration → Purge Cache** (Purge Everything) antes de repetir.

### Passo 7. Vercel (plano Hobby)

1. Crie ou acesse sua conta na Vercel (plano **Hobby**) e entre com o GitHub.
2. **Add New → Project** e importe o repositório `IgorLAP/zerocast` (Git integration).
3. Configure:
   - **Project Name**: `zerocast-web`.
   - **Root Directory**: `apps/web`.
   - **Framework Preset**: Next.js (detectado automaticamente).
   - **Build Command**: não altere. Ele vem de `apps/web/vercel.json` (`pnpm nx build web`), que compila antes as libs do monorepo; um `next build` puro falha num checkout limpo por não achar `@zerocast/catalog`. A saída continua sendo o `.next` padrão de `apps/web`.
   - **Environment Variables**: `NEXT_PUBLIC_MEDIA_BASE_URL` = `https://media.<dominio>` (sem barra final), para Production, Preview e Development.
4. **Deploy**. A partir daí, cada push na `main` publica automaticamente.
5. Em **Settings → Domains**, adicione `<dominio>` e `www.<dominio>`. A Vercel mostra os registros DNS necessários.
6. No Cloudflare, em **DNS → Records**, crie os registros que a Vercel pedir (normalmente um `A` para o apex e um `CNAME` para `www`) e deixe os dois em **DNS only** (nuvem cinza), conforme exigido pela Vercel. O `media` continua em *Proxied*.
7. `www`: na Vercel, configure `www.<dominio>` para **redirecionar (308) para `<dominio>`** (opção Redirect to na lista de domínios), de modo que o site tenha uma origem só. Como o registro está em *DNS only*, é a Vercel que faz esse redirecionamento (não há Redirect Rule no Cloudflare).
8. Teste: abra `https://<dominio>` no desktop e no celular. Os 3 filmes devem tocar, a qualidade deve trocar (menu de qualidade no desktop) e as legendas devem aparecer. Abra `https://www.<dominio>` e confirme o redirecionamento para o domínio sem `www`.
9. O README já aponta para o site (`https://zerocast.dev`).

### Passo 8. Linha de base de uso do R2

1. No painel do R2, abra **Overview** (ou **Metrics**) e anote o uso do mês: armazenamento (GB), operações classe A e operações classe B.
2. Preencha a tabela abaixo (data da leitura incluída):

| Data | Armazenamento (GB) | Operações classe A | Operações classe B | Observação |
|---|---|---|---|---|
| 2026-12-07 | ≈2,7 | ≈1.542 | n/d | valores do envio de 2026-12-07; confirmar no painel do R2 |

Limites do free tier para comparação: 10 GB-mês, 1 milhão de operações classe A e 10 milhões de classe B por mês. O envio inicial consome operações classe A (um `PutObject` por arquivo; 1.542 arquivos, ver a seção A.2). Na linha de base: 2,7 GB armazenados, 1.542 objetos (big-buck-bunny 434, sintel 604, tears-of-steel 504) e ≈1.542 operações classe A do envio.
