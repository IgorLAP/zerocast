# Revalidação sob demanda do catálogo — desenho

Data: 2026-12-30 · Status: proposto · ADR: [0020](../../adr/0020-revalidacao-sob-demanda-do-catalogo.md) (atualiza o [0007](../../adr/0007-isr-protege-o-site-da-queda-da-api.md))

## Por quê

Uma edição no Catálogo do admin leva de ~6 a ~11 min para aparecer no site (medido em 2026-12-30: ~6 a 8 min). Quem edita espera ver a mudança na hora, e é exatamente o que alguém avaliando o portfólio vai testar: editar no admin, abrir o site, recarregar. O atraso vem de dois caches de 300 s em sequência no Next: o ISR da página (`revalidate = 300`) e o cache de dados do `fetch` em `apps/web/src/lib/api/films.ts` (`next: { revalidate: 300 }`), que a página regenerada reaproveita.

O CloudFront da API **não** entra na conta: a distribuição usa `Managed-CachingDisabled`, e o `Cache-Control: public, max-age=60` do `/films` só vale para o navegador, que nunca chama o `/films` pelo site. O admin, que chama, já usa `cache: 'no-cache'`.

## Objetivos

- Depois de um `PATCH /films/:slug` ou `POST /films` bem-sucedido, a **primeira** visita à home ou a `/filmes/[slug]` já mostra o valor novo.
- Manter o ADR 0007 no resto do tempo: o site continua servindo a última versão se a API cair, e o ISR de 300 s segue como rede de segurança.
- Custo zero: a revalidação sob demanda é gratuita no plano Hobby da Vercel.

## Fora do escopo

- O seed de cada deploy não avisa o site. Filmes novos pelo seed esperam o ISR; `/filmes/[slug]` de um slug novo já funciona na hora pelo `dynamicParams`.
- Nenhuma mensagem nova no admin: se o aviso falhar, a edição continua salva e o site segue o ISR.
- Sem mudança no `Cache-Control` do `/films` e sem Terraform.

## Antiobjetivos

- Segredo no navegador, ou rota de revalidação que qualquer um possa chamar: ela vira um vetor barato de carga na API (cada chamada força uma busca nova).
- Uma falha ao avisar o site fazer a edição falhar ou devolver erro ao admin.

## Abordagens consideradas

1. **A API avisa o site depois de salvar (escolhida).** Rota `POST /api/revalidate` no site, protegida por segredo compartilhado; a API a chama depois de gravar. Um só ponto de disparo (onde se grava), vale para qualquer cliente da API. Custo: um segredo novo (SSM da API + variável na Vercel).
2. **O admin avisa o site.** O site não vê o `zc_session` (host-only em `api.zerocast.dev`, ADR 0019), então precisaria de segredo no navegador ou de uma ida extra à API para validar a sessão. Descartada.
3. **ISR mais curto (~10 s).** Sem segredo, mas a primeira visita depois da edição ainda vê o valor antigo (stale-while-revalidate), o contrário do objetivo. Descartada.

Na abordagem 1, o Igor escolheu **expirar na hora** (`revalidateTag('catalog', { expire: 0 })`) em vez do perfil `'max'` recomendado pela documentação: com `'max'`, a primeira visita ainda recebe a versão antiga e só a seguinte vê a nova, o que parece bug no teste "editar e recarregar". Troca aceita: a primeira visita depois da edição espera a API (~1 s, alguns segundos com partida a frio) e, se a API cair exatamente entre a edição e essa visita, essa página dá erro em vez de mostrar a versão antiga. A janela é curta, porque a API acabou de responder ao `PATCH`.

## Desenho

### Site (`apps/web`)

- `films.ts`: os dois `fetch` (`/films` e `/films/:slug`) ganham `next: { revalidate: 300, tags: ['catalog'] }`. Uma tag só: o catálogo tem três filmes, e a home lista todos.
- `app/api/revalidate/route.ts`: só `POST`. Lê o cabeçalho `x-revalidate-secret` e compara com `REVALIDATE_SECRET` em tempo constante (`crypto.timingSafeEqual`, com tamanhos iguais antes). Sem a variável configurada ou com o segredo errado: `401`, sem detalhe. Certo: `revalidateTag('catalog', { expire: 0 })` e `204`. Sem corpo: a rota só sabe revalidar o catálogo (nada de tag ou caminho vindos de fora). `Cache-Control: no-store` na resposta.
- Variável `REVALIDATE_SECRET` no projeto `zerocast` da Vercel, só em **Production** (os previews não recebem a chamada da API). Entra no `apps/web/.env.example`.

### API (`apps/api`)

- `REVALIDATE_SECRET` no `env.ts`: opcional fora de produção e **obrigatória em produção**, como o `ORIGIN_SECRET` (configuração errada aparece na partida, não em silêncio). Vem do SSM em `/zerocast/api/REVALIDATE_SECRET`, que o `loadSecretsFromSsm` já lê (a permissão IAM cobre o caminho inteiro). Entra no `apps/api/.env.example`.
- Um serviço `SiteRevalidator` (no módulo de filmes) com `revalidateCatalog()`: `POST ${APP_BASE_URL}/api/revalidate` com o cabeçalho, `AbortSignal.timeout(2000)`. Nunca lança: qualquer falha (rede, timeout, status diferente de 204) vira um `warn` no log com o motivo, sem o segredo. Sem `REVALIDATE_SECRET` (desenvolvimento e testes), não chama nada.
- `FilmsController.update` e `create` chamam `await revalidator.revalidateCatalog()` depois de gravar com sucesso e antes de responder. O `await` é necessário: a Lambda congela assim que responde. Soma ~100 a 300 ms ao salvar; o pior caso é o timeout de 2 s.

### Segredo

64 caracteres hexadecimais, gerado no PowerShell do Igor e gravado nos dois lugares sem passar pelo chat. Ordem de implantação: SSM e Vercel **antes** do merge (com a variável obrigatória em produção, a API não sobe sem o parâmetro), depois o merge, que publica a API e o site.

### Testes

- Site: a rota responde 401 sem a variável, sem cabeçalho e com segredo errado (inclusive de tamanho diferente), e 204 com o certo, chamando `revalidateTag('catalog', { expire: 0 })` (mock de `next/cache`); `films.ts` envia a tag `catalog`.
- API: o `SiteRevalidator` chama a URL certa com o cabeçalho, não lança em erro de rede, timeout ou status inesperado (e loga), e não chama nada sem segredo; o e2e de filmes do admin confirma que `PATCH` e `POST` bem-sucedidos disparam o aviso e que uma falha do aviso não muda a resposta; o `env.ts` exige a variável em produção.
- Conferência em produção: editar um título no admin, recarregar o site uma vez e ver o valor novo; voltar o título.

## Docs

- ADR 0020 (atualiza o 0007).
- `docs/infra/fase-4.md`, passo 4.6: o valor novo aparece na primeira visita depois da edição. Guia curto da implantação (gerar o segredo, SSM, Vercel, merge, conferência) numa seção nova do mesmo guia.
- `docs/backlog.md`: o item sai do backlog; corrigir a menção ao `max-age=60` no CloudFront (que não guarda o `/films`).

## Decisões deixadas a quem implementa

- Nome e lugar exatos do serviço e da rota, desde que sigam os padrões do módulo de filmes e do App Router.
- Formato da mensagem de log do aviso que falhou.
