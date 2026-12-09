# API (NestJS)

## Como testar o bundle

O bundle da Lambda sai em `dist/lambda/index.mjs` (e `api.zip`). Para exercitá-lo localmente,
com o Postgres no ar (`docker compose up -d postgres`), migrado e populado (`pnpm nx run api:db:migrate`
e `pnpm nx run api:db:seed`) e um `.env.local` copiado de `.env.example`:

```bash
pnpm nx run api:build
node --env-file=.env.local -e "import('./dist/lambda/index.mjs').then(async ({ handler }) => {
  const res = await handler({
    version: '2.0', routeKey: '\$default', rawPath: '/films', rawQueryString: '',
    headers: { host: 'localhost' }, isBase64Encoded: false,
    requestContext: { http: { method: 'GET', path: '/films', protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'smoke' } },
  }, {}, () => {});
  console.log(res.statusCode, JSON.parse(res.body).length, 'filmes');
  process.exit(0);
})"
```

Esperado: `200 3 filmes`. Sem `SSM_PREFIX` no ambiente, nenhum segredo é buscado no SSM.

Se o build falhar dizendo que o bundle contém código da extensão Console Ninja, a extensão do
editor injetou um hook no `node_modules` (por exemplo em `@nestjs/core/index.js`). Desative o hook
de Node da extensão e rode `pnpm install --force` na raiz antes de `pnpm nx run api:build`.
