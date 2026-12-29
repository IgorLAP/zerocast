# Infraestrutura da fase 4: guia passo a passo

Este guia reúne o que precisa ser feito à mão na fase 4. Por enquanto só tem a seção da 4a (clipes novos da demonstração); as seções da 4b entram depois, quando a 4b for planejada.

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
