import { GetParametersByPathCommand, SSMClient } from '@aws-sdk/client-ssm';

/** Lê todos os parâmetros sob `prefix` (decifrados) e devolve `{ NOME: valor }`. */
export async function loadSecretsFromSsm(
  prefix: string,
  client: SSMClient = new SSMClient({}),
): Promise<Record<string, string>> {
  const path = prefix.endsWith('/') ? prefix : `${prefix}/`;
  const secrets: Record<string, string> = {};
  let nextToken: string | undefined;
  do {
    const page = await client.send(
      new GetParametersByPathCommand({ Path: path, WithDecryption: true, NextToken: nextToken }),
    );
    for (const { Name, Value } of page.Parameters ?? []) {
      if (Name && Value !== undefined) secrets[Name.slice(path.length)] = Value;
    }
    nextToken = page.NextToken;
  } while (nextToken);
  return secrets;
}
