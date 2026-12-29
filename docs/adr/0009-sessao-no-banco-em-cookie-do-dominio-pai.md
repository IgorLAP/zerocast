# 0009. Sessão no banco com cookie do domínio pai

Status: aceita (fase 2); parcialmente substituído por [0019](0019-cookie-de-sessao-so-no-host-da-api.md) (fase 4): o `zc_session` passou a ser criado sem `Domain`, só no host da API; o `zc_logged` continua no domínio pai.

## Contexto

O login precisa valer no site (`zerocast.dev`), na API (`api.zerocast.dev`) e no futuro `admin.zerocast.dev` (spec da fase 2, seções 5.5 e 8). O encerramento de sessão deve ser real, e o cookie não pode ser lido por scripts.

## Decisão

- **Sessão no banco, token opaco em cookie.** O cookie `zc_session` guarda 32 bytes aleatórios em base64url; no banco fica só o **hash SHA-256**. Atributos: `HttpOnly; Secure; SameSite=Lax; Path=/` e `Domain=.zerocast.dev` em produção (sem `Domain` em desenvolvimento). Validade de 30 dias com **renovação deslizante**. JWT em cookie foi descartado: não é revogável sem lista de bloqueio e não traz ganho aqui.
- Um segundo cookie, `zc_logged=1`, sem `HttpOnly`, só dá à interface a dica de que existe sessão (a UI limpa a dica ao receber 401 `unauthenticated`).
- **CSRF:** `SameSite=Lax` não protege entre subdomínios do mesmo site, então POST, PUT, PATCH e DELETE exigem `Origin` na lista `CORS_ORIGINS` e, quando há corpo, `Content-Type: application/json`; senão, 403. O CORS é restrito às mesmas origens, com `credentials: true`.
- **Senha:** argon2id com **`hash-wasm`** (19456 KiB, 2 iterações, paralelismo 1, sal de 16 bytes), no lugar de argon2 nativo, para ter um único bundle da Lambda, sem binário por arquitetura.
- **Cadastro e login:** e-mail normalizado com `trim().toLowerCase()`; o cadastro responde 202 idêntico se o e-mail já existir, com piso de 1000 ms em toda resposta para não revelar a existência da conta pelo tempo; erro de login genérico. Rate limits no Postgres (cadastro 5/IP/hora, login 10/IP/15 min e 5/e-mail/15 min, reenvio 3/usuário/hora), porque a Lambda não tem memória compartilhada. O IP vem de `cloudfront-viewer-address`.
- Token de confirmação de e-mail: uso único, 24 h, só o hash no banco. Papéis `user`, `demo_admin` e `admin`; rotas de escrita administrativas exigem `admin` na API.

## Consequências

- Logout e exclusão de conta encerram as sessões de verdade; cada requisição autenticada consulta o banco.
- Os limites de login contam toda tentativa, então um terceiro pode bloquear por 15 min o login de um e-mail alheio; aceito em um projeto de portfólio.
- O piso de 1 s deixa o cadastro mais lento.
- Nos previews da Vercel o login não funciona (domínio diferente).
