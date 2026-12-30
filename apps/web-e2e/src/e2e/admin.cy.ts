export {}; // módulo próprio: evita colidir com constantes de outros specs

const PASSWORD = 'senha-e2e-12345';
const ADMIN = 'http://localhost:4300';
// Relativo à raiz do projeto Cypress (apps/web-e2e); axe-core é dependência da raiz do monorepo.
const AXE_SOURCE = '../../node_modules/axe-core/axe.min.js';

describe('Painel admin', () => {
  it('sem sessão, manda para o login do site com volta à tela pedida do admin', () => {
    cy.origin(ADMIN, () => {
      cy.visit('/fila');
    });
    cy.location('href').should(
      'eq',
      `http://localhost:3100/entrar?next=${encodeURIComponent(`${ADMIN}/fila`)}`,
    );
  });

  it('modo demonstração: faixa, trava sem botão e a própria conversão na fila', () => {
    const email = `e2e+admin${Date.now()}@example.com`;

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

    // Ativa o modo demonstração na conta
    cy.visit('/conta');
    cy.contains('button', 'Ver painel admin (modo demonstração)').click();
    cy.contains('a', 'Abrir o painel admin').should('have.attr', 'href', ADMIN);
    cy.contains('button', 'Sair do modo demonstração').should('be.visible');

    // Uma conversão para aparecer na fila
    cy.visit('/pipeline');
    cy.get('button[aria-label="Converter Sprite Fright (clipe)"]').click();
    cy.contains('[role=status]', 'Estado da conversão: Pronto', { timeout: 30000 }).should('exist');

    // Dentro do cy.origin não há cy.readFile: o fonte do axe vai como argumento.
    cy.readFile<string>(AXE_SOURCE).then((axeSource) => {
      // No admin, com a sessão do site (no localhost os cookies não separam portas)
      cy.origin(ADMIN, { args: { email, axeSource } }, ({ email, axeSource }) => {
        Cypress.require('cypress-axe');

        cy.visit('/');
        cy.contains('[role=note]', 'Modo demonstração: você vê tudo, mas não pode alterar nada.');
        cy.contains('h1', 'Visão geral');
        // A trava começa desligada no e2e: sem botão para liberar
        cy.contains('h2', 'Trava de custo').should('be.visible');
        cy.contains('button', 'Liberar trava').should('not.exist');
        // Equivale ao cy.injectAxe(), que lê o arquivo e por isso não roda no cy.origin
        cy.window().then((win) => win.eval(axeSource));
        cy.checkA11y();

        // Fila: a própria conta aparece com o e-mail inteiro (sem máscara) e o título do clipe
        cy.contains('nav[aria-label="Seções"] a', 'Fila').click();
        cy.location('pathname').should('eq', '/fila');
        cy.contains('table td', email)
          .should('have.text', email)
          .parent('tr')
          .should('contain', 'Sprite Fright (clipe)');
      });
    });
  });
});
