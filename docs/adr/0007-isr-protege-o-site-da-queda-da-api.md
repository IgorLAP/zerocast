# 0007. ISR protege o site da queda da API

Status: aceita (fase 2)

## Contexto

O catálogo passou a vir da API (spec da fase 2, seções 5.3 e 10), que tem partida a frio e pode ficar fora do ar. Um anti-objetivo da fase é o site cair ou ficar lento por causa disso. Um cache na frente da API (Cloudflare ou CloudFront) não basta: com pouco tráfego o objeto pode ser descartado a qualquer hora, e `stale-if-error` só vale enquanto ele ainda estiver guardado.

## Decisão

- A home e `/filmes/[slug]` buscam a API no servidor do Next com **`revalidate = 300`** (ISR). A Vercel guarda a página gerada de forma persistente: se a API falhar ao revalidar, continua servindo a última versão, e a API recebe no máximo uma chamada por intervalo.
- `dynamicParams = true` em `/filmes/[slug]`, para filmes novos aparecerem sem novo deploy; slug inexistente (404 da API) continua dando 404 em pt-BR.
- Só as partes de conta, lista e progresso chamam a API do navegador, com `credentials: 'include'`. Se a API falhar, as faixas "Continuar assistindo" e "Minha lista" simplesmente não aparecem.
- O build não pode depender da API de produção: com `CATALOG_BUILD_FALLBACK=1` (usado só no CI), uma falha ao listar o catálogo gera um catálogo vazio. Essa variável **não** é configurada na Vercel, onde o build deve falhar de forma visível se a API estiver fora (a Vercel mantém o deploy anterior no ar).

## Consequências

- O site continua no ar com a API fora; o conteúdo pode ficar defasado por alguns minutos (300 s mais o tempo de revalidação).
- O primeiro deploy na Vercel exige a API no ar, por isso o guia da fase 2 manda subir a infraestrutura antes do merge.
- Os previews da Vercel mostram o catálogo, mas o login não funciona neles: `*.vercel.app` é outro site e o cookie de `.zerocast.dev` não vai. Limitação aceita.
