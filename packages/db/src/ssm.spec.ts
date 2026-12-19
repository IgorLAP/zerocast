import type { SSMClient } from '@aws-sdk/client-ssm';
import { describe, expect, it, vi } from 'vitest';
import { loadSecretsFromSsm } from './ssm.js';

describe('loadSecretsFromSsm', () => {
  it('percorre as páginas e converte os nomes em chaves', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({
        Parameters: [
          { Name: '/zerocast/api/DATABASE_URL', Value: 'postgres://x' },
          { Name: '/zerocast/api/RESEND_API_KEY', Value: 're_1' },
        ],
        NextToken: 'p2',
      })
      .mockResolvedValueOnce({
        Parameters: [
          { Name: '/zerocast/api/ORIGIN_SECRET', Value: 'segredo' },
          { Name: '/zerocast/api/SEM_VALOR' },
        ],
      });
    const secrets = await loadSecretsFromSsm('/zerocast/api/', { send } as unknown as SSMClient);
    expect(secrets).toEqual({
      DATABASE_URL: 'postgres://x',
      RESEND_API_KEY: 're_1',
      ORIGIN_SECRET: 'segredo',
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]![0].input).toMatchObject({
      Path: '/zerocast/api/',
      WithDecryption: true,
    });
    expect(send.mock.calls[1]![0].input.NextToken).toBe('p2');
  });

  it('aceita prefixo sem barra final e resposta sem parâmetros', async () => {
    const send = vi.fn().mockResolvedValue({});
    expect(await loadSecretsFromSsm('/zerocast/api', { send } as unknown as SSMClient)).toEqual({});
    expect(send.mock.calls[0]![0].input.Path).toBe('/zerocast/api/');
  });
});
