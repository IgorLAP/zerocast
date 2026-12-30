import { environment as production } from './environment';
import { environment as development } from './environment.development';
import { environment as e2e } from './environment.e2e';

describe('environments', () => {
  it('produção', () => {
    expect(production).toEqual({
      apiUrl: 'https://api.zerocast.dev',
      webUrl: 'https://zerocast.dev',
      adminUrl: 'https://admin.zerocast.dev',
    });
  });

  it('development', () => {
    expect(development).toEqual({
      apiUrl: 'http://localhost:3333',
      webUrl: 'http://localhost:3000',
      adminUrl: 'http://localhost:4300',
    });
  });

  it('e2e', () => {
    expect(e2e).toEqual({
      apiUrl: 'http://localhost:3333',
      webUrl: 'http://localhost:3100',
      adminUrl: 'http://localhost:4300',
    });
  });
});
