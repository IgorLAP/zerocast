# 0019. Cookie de sessão só no host da API

Status: aceita (fase 4). Substitui a parte de cookie do [ADR 0009](0009-sessao-no-banco-em-cookie-do-dominio-pai.md).

## Contexto

Desde a fase 2, o `zc_session` é criado com `Domain=.zerocast.dev` (ADR 0009) e vai em toda requisição para qualquer subdomínio: o site, `media.` e, na fase 4, `admin.zerocast.dev`, embora só a API o leia. Com um segundo front no ar, cada subdomínio a mais é um lugar a mais por onde o token de sessão trafega sem necessidade (spec da fase 4, §6 item 2).

O site e o admin chamam a API com `credentials: 'include'`, e `zerocast.dev`, `admin.zerocast.dev` e `api.zerocast.dev` são o mesmo site para o `SameSite=Lax`. Então o cookie só precisa existir no host da API.

## Decisão

- **`zc_session` sem `Domain`:** vale só para `api.zerocast.dev`. Continuam `HttpOnly; Secure; SameSite=Lax; Path=/`, o token opaco, o hash no banco e a renovação deslizante do ADR 0009.
- **`zc_logged` continua no domínio pai** (`COOKIE_DOMAIN=.zerocast.dev`), porque é a dica legível por JS que o site e o admin usam para decidir o que mostrar antes do `GET /me`. O `COOKIE_DOMAIN` passa a valer só para o `zc_logged` e para apagar o cookie antigo.
- **Transição sem logout em massa:**
  - ao criar ou renovar a sessão, a API grava o `zc_session` novo do host e apaga o antigo do domínio pai (mesmo nome, `Domain=.zerocast.dev`, validade zero);
  - enquanto o navegador ainda tiver os dois, ele manda dois `zc_session` na mesma requisição; a API lê todos do cabeçalho `Cookie` (o `cookie-parser` guardaria só o primeiro) e tenta cada valor até um resolver, então um cookie antigo de sessão revogada não faz a pessoa parecer deslogada;
  - o logout revoga todas as sessões cujo token veio na requisição e apaga os dois cookies.
- **CSRF e CORS** seguem o ADR 0009: `https://admin.zerocast.dev` entra em `CORS_ORIGINS` (Terraform, `lambda.tf`).

## Consequências

- O token de sessão deixa de ir para o site, para `media.` e para o admin; só a API o recebe.
- No pior caso da transição, alguém precisa entrar de novo.
- **Risco aceito, cookie tossing:** quem controlar um subdomínio de `zerocast.dev` pode plantar um `zc_session` com `Domain=.zerocast.dev` e `Path` mais longo, que o navegador manda antes do legítimo; como a API tenta cada valor e a renovação reemite o que resolveu, um cookie plantado de uma sessão válida do atacante pode ficar fixado (fixação de sessão). Exige controlar um subdomínio, o que hoje só o Igor faz (o DNS é do Terraform, e o admin nasce e morre junto com o seu registro, ADR 0018). A evolução possível é o prefixo `__Host-` no nome do cookie (`__Host-zc_session`), que o navegador só aceita sem `Domain` e com `Path=/`; está no backlog.
- O comportamento do ADR 0009 nos previews da Vercel não muda: o login continua não funcionando neles.
