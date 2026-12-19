import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => ({ get: () => null }),
}));

import RegisterRoute from './cadastro/page';
import AccountRoute from './conta/page';
import ConfirmRoute from './confirmar/page';
import LoginRoute from './entrar/page';
import ForgotRoute from './esqueci-senha/page';
import PipelineRoute from './pipeline/page';
import ResetRoute from './redefinir-senha/page';

describe('páginas de conta', () => {
  it.each([
    ['cadastro', RegisterRoute, 'Criar conta'],
    ['confirmar', ConfirmRoute, 'Confirmar e-mail'],
    ['entrar', LoginRoute, 'Entrar'],
    ['esqueci-senha', ForgotRoute, 'Esqueci minha senha'],
    ['redefinir-senha', ResetRoute, 'Nova senha'],
    ['conta', AccountRoute, 'Minha conta'],
    ['pipeline', PipelineRoute, 'Pipeline em ação'],
  ])('%s renderiza o título', (_name, Page, title) => {
    expect(renderToStaticMarkup(<Page />)).toContain(`>${title}</h1>`);
  });
});
