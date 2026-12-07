import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import NotFound from './not-found';

describe('404', () => {
  it('mostra a mensagem e o link de volta ao catálogo', () => {
    render(<NotFound />);
    expect(screen.getByText('Filme não encontrado')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Voltar ao catálogo' }).getAttribute('href')).toBe('/');
  });
});
