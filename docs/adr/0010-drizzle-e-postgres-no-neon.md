# 0010. Drizzle e Postgres no Neon

Status: aceita (fase 2)

## Contexto

A API precisa de um banco relacional gratuito, na mesma região da Lambda, com migrações versionadas e partida a frio leve (spec da fase 2, seções 5.6, 6 e 9).

## Decisão

- **Postgres no Neon** (plano Free, `sa-east-1`, sem cartão): o Free suspende o banco ocioso e para ao atingir a cota, em vez de cobrar excedente. A Lambda usa a connection string **pooled** (guardada no SSM); migrações e seed usam a **direta**.
- **Drizzle ORM** com migrações em SQL versionadas (`drizzle-kit`), mais leve que o Prisma no cenário Lambda.
- Driver **`pg`** em vez do driver serverless do Neon: um driver só para desenvolvimento local (Postgres em Docker) e produção, com as conexões pooled do Neon fazendo o papel de pooler. Em produção o pool usa `max: 1`, e `ssl` quando a URL pede `sslmode=require`.
- Postgres local em `docker compose` para desenvolvimento e testes de integração; o Neon só existe em produção.
- Seed: os três filmes atuais (a partir de `@zerocast/catalog`, que deixa de ser fonte do site) e o admin, criado só se `ADMIN_EMAIL` e `ADMIN_INITIAL_PASSWORD` estiverem definidos.

## Consequências

- Usuários, sessões, tokens de e-mail, filmes e legendas, progresso, lista e rate limits ficam no mesmo banco.
- A primeira requisição após ociosidade paga a retomada do Neon, somada à partida a frio da Lambda.
- As migrações rodam no deploy, a partir do CI (conexão direta), e no primeiro deploy, localmente.
