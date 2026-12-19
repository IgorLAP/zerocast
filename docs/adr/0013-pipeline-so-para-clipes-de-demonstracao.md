# 0013. Pipeline só para clipes de demonstração

Status: aceita (fase 3). Emenda o [ADR 0003](0003-r2-com-cache-e-master-em-prefixo-proprio.md).

## Contexto

A spec da fase 2 (§1, item 3 da nova ordem) previa que o pipeline de conversão também servisse ao admin para adicionar filmes ao catálogo. Um filme inteiro em 1080p não converte de forma confiável dentro do limite de 15 minutos de uma execução da Lambda, e catálogo novo é raro. O que o pipeline precisa provar é o caminho "vídeo → fila → processamento assíncrono → pronto" ao vivo, para o recrutador, dentro da cota gratuita (spec da fase 3, §1 e §2).

O ADR 0003 deixou duas pontas soltas para a fase 3: o prefixo `users/` reservado para uploads e o CORS aberto, "a rever na fase 3".

## Decisão

- **O pipeline converte só os 3 clipes de demonstração** (~30 s cada, um por filme da Blender do catálogo), já armazenados no R2 em `demo/sources/{clipSlug}.mp4`. Os clipes são recortados localmente por `pnpm media:clip` (MP4 H.264/AAC sempre escalado para 1080p) e a lista é estática, em `demoClips` de `@zerocast/catalog`.
- **A ingestão de filmes do catálogo continua pela CLI local** (`pnpm media:encode` + `pnpm media:upload`), sem passar pela Lambda.
- **Resultado no R2:** as qualidades ficam em `demo/runs/{runId}/{qualidade}/…`; o master segue o ADR 0003 e fica em `m/demo-{runId}/master.m3u8`, referenciando as qualidades por caminho relativo (`../../demo/runs/{runId}/{qualidade}/index.m3u8`). Assim a futura trava nível 2 (Worker em `media.<dominio>/m/*`) cobre também a demonstração. Cabeçalhos de cache iguais aos do catálogo.
- **Expiração:** uma regra de ciclo de vida do R2 apaga em 1 dia (o menor prazo da regra) os objetos em `demo/runs/` e `m/demo-`. O registro do run continua no banco, e a API marca o resultado como expirado pela idade.
- **Emendas ao ADR 0003:**
  - o prefixo reservado `users/` deixa de existir, porque não há upload de usuários (ADR 0012);
  - o CORS `Access-Control-Allow-Origin: *` continua: os resultados da demonstração são tão públicos quanto o catálogo (quem tem o `runId` vê o vídeo de um clipe da Blender; não há dado pessoal).

## Consequências

- Um erro no pipeline nunca afeta a reprodução dos filmes: catálogo e demonstração ficam em prefixos distintos, e o catálogo não depende da Lambda.
- Adicionar um filme continua exigindo o computador do Igor com FFmpeg; aceito, porque catálogo novo é raro.
- A regra de ciclo de vida é gerenciada pelo Terraform (`cloudflare_r2_bucket_lifecycle`) e substitui todas as regras do bucket `zerocast-media`; a regra padrão de abortar uploads multipart é declarada de novo junto.
- Cópias em cache podem sobreviver ao objeto apagado até o TTL do cache (60 s para manifestos, um ano para segmentos); aceitável, porque a página esconde o player de um run expirado (o "raio-x" continua visível).
