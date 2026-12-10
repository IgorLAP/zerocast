/* global URL, console */
// Prepara o ambiente do E2E: garante o banco zerocast_e2e (vazio) e limpa a caixa de saída de e-mails.
import { mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';

// `pg` é dependência da API; resolve a partir dela (pnpm não expõe no web-e2e).
const require = createRequire(new URL('../../api/package.json', import.meta.url));
const pg = require('pg');

const ADMIN_URL = 'postgres://zerocast:zerocast@localhost:5432/postgres';
const DB = 'zerocast_e2e';

const client = new pg.Client({ connectionString: ADMIN_URL });
await client.connect();
try {
  // Recria o banco a cada execução para o estado inicial ser sempre o mesmo.
  await client.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${DB}`);
} finally {
  await client.end();
}

mkdirSync(new URL('../tmp/', import.meta.url), { recursive: true });
rmSync(new URL('../tmp/outbox.jsonl', import.meta.url), { force: true });
console.log(`Banco ${DB} recriado e caixa de e-mails limpa.`);
