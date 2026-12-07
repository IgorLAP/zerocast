describe('Catálogo', () => {
  beforeEach(() => cy.visit('/'));

  it('mostra os 3 filmes', () => {
    cy.get('.film-grid li').should('have.length', 3).and('be.visible');
  });

  it('navega para a página do filme', () => {
    cy.contains('a', 'Big Buck Bunny').click();
    cy.location('pathname').should('eq', '/filmes/big-buck-bunny');
  });

  it('não tem violações de acessibilidade', () => {
    cy.injectAxe();
    cy.checkA11y();
  });
});

describe('404', () => {
  it('mostra "Filme não encontrado" para slug desconhecido', () => {
    cy.visit('/filmes/nao-existe', { failOnStatusCode: false });
    cy.contains('Filme não encontrado').should('be.visible');
    cy.contains('a', 'Voltar ao catálogo').should('be.visible');
  });
});
