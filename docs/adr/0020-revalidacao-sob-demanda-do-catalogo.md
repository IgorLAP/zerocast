# 0020. Revalidação sob demanda do catálogo

Status: proposta (2026-12-30) · Atualiza o [ADR 0007](0007-isr-protege-o-site-da-queda-da-api.md)

## Contexto

O ADR 0007 pôs a home e `/filmes/[slug]` em ISR de 300 s para o site não depender da API ao vivo. Na época, o catálogo só mudava pelo seed. Com o Catálogo do admin (fase 4b), uma edição leva de ~6 a ~11 min para aparecer: o ISR da página e o cache de dados do `fetch` têm 300 s cada um, em sequência, e a conta do 0007 ("300 s mais o tempo de revalidação") não considerava o segundo. Quem edita espera ver a mudança ao recarregar o site.

## Decisão

- O `fetch` do catálogo no site leva a tag `catalog`. Uma rota `POST /api/revalidate` no site, protegida pelo segredo `REVALIDATE_SECRET` (cabeçalho `x-revalidate-secret`, comparação em tempo constante), chama `revalidateTag('catalog', { expire: 0 })`.
- A API chama essa rota depois de um `PATCH /films/:slug` ou `POST /films` bem-sucedido, esperando a resposta com timeout de 2 s. Uma falha só gera aviso no log: a edição continua salva e o site segue o ISR.
- `expire: 0` em vez do perfil `'max'`: a primeira visita depois da edição já vê o valor novo.
- O segredo fica no SSM da API (`/zerocast/api/REVALIDATE_SECRET`, obrigatório em produção) e na variável de Production do projeto `zerocast` na Vercel.
- O ISR de 300 s continua como rede de segurança.

Desenho: `docs/superpowers/specs/2026-12-30-zerocast-revalidacao-sob-demanda-design.md`.

## Consequências

- Uma edição aparece na primeira visita seguinte. Essa visita espera a API (~1 s, alguns segundos com partida a frio).
- Se a API cair entre a edição e a primeira visita, essa página dá erro em vez de servir a versão antiga. Fora dessa janela, vale o 0007 como antes.
- Salvar no admin fica ~100 a 300 ms mais lento (até 2 s no pior caso).
- Um segredo a mais para criar e rotacionar, em dois lugares. A rota não aceita tag ou caminho de fora: só revalida o catálogo.
- O seed não avisa o site: filmes novos pelo seed esperam o ISR.
