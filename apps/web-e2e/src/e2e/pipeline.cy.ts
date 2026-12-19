export {}; // módulo próprio: evita colidir com constantes de outros specs

const PASSWORD = 'senha-e2e-12345';

describe('Demonstração do pipeline', () => {
  it('visitante vê o link para entrar', () => {
    cy.visit('/pipeline');
    cy.contains('a', 'Entre na sua conta').should('have.attr', 'href', '/entrar?next=/pipeline');
    cy.contains('button', 'Converter').should('not.exist');
    cy.injectAxe();
    cy.checkA11y();
  });

  it('usuário confirmado converte um clipe e vê o raio-x pronto', () => {
    const email = `e2e+pipeline${Date.now()}@example.com`;

    // Cadastro e confirmação pelo link do e-mail
    cy.visit('/cadastro');
    cy.get('#register-email').type(email);
    cy.get('#register-password').type(PASSWORD);
    cy.get('#register-privacy').check();
    cy.contains('button', 'Criar conta').click();
    cy.contains('[role=status]', `Enviamos uma mensagem para ${email}`);
    cy.task<{ confirmUrl: string } | null>('lastEmail', email).then((mail) => {
      expect(mail, 'e-mail de confirmação').to.not.equal(null);
      cy.visit(mail!.confirmUrl);
    });
    cy.contains('E-mail confirmado!').should('be.visible');

    // Estado inicial: 3 clipes com o botão Converter
    cy.visit('/pipeline');
    cy.get('button[aria-label^="Converter "]').should('have.length', 3);
    cy.injectAxe();
    cy.checkA11y();

    // Converte o primeiro clipe
    cy.get('button[aria-label^="Converter "]').first().click();

    // O worker falso conclui as 4 qualidades com métricas sintéticas
    cy.contains('[role=status]', 'Estado da conversão: Pronto', { timeout: 30000 }).should(
      'exist',
    );
    for (const quality of ['360p', '480p', '720p', '1080p']) {
      cy.contains('table th', quality).should('be.visible');
    }
    // A URL do master é sintética: basta o player existir, sem tocar
    cy.get('[data-testid=player]').should('exist');
    cy.checkA11y();
  });
});
