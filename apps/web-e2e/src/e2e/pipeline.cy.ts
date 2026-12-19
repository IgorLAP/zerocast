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

    // Estado inicial: 3 clipes, cada um com o pôster e o botão Converter
    cy.visit('/pipeline');
    cy.get('button[aria-label^="Converter "]').should('have.length', 3);
    cy.contains('Você ainda tem 3 conversões hoje.').should('exist');
    cy.get('.clip-list img')
      .should('have.length', 3)
      .first()
      .should('have.attr', 'src', 'http://localhost:4400/catalog/big-buck-bunny/poster.jpg');
    cy.injectAxe();
    cy.checkA11y();

    // Converte o primeiro clipe
    cy.get('button[aria-label^="Converter "]').first().click();

    // O worker falso conclui as 4 qualidades com métricas sintéticas
    cy.contains('[role=status]', 'Estado da conversão: Pronto', { timeout: 30000 }).should('exist');
    for (const quality of ['360p', '480p', '720p', '1080p']) {
      cy.contains('table th', quality).should('be.visible');
    }
    // Linha do tempo do job, com todas as etapas preenchidas
    cy.get('ol[aria-label="Linha do tempo"] li').should('have.length', 4);
    for (const step of ['Criado', 'Primeira qualidade iniciada', 'Última qualidade concluída']) {
      cy.contains('ol[aria-label="Linha do tempo"] li', step).should('not.contain', '—');
    }
    cy.contains('ol[aria-label="Linha do tempo"] li', /^Pronto: \d/).should('exist');
    cy.contains('Tempo total:').should('exist');
    // Run concluído: a escolha volta, com o clipe convertido travado até amanhã e uma conversão a menos
    cy.get('button[aria-label^="Converter "]').should('have.length', 2);
    cy.contains('button', 'Convertido hoje')
      .should('be.disabled')
      .and('have.attr', 'aria-label', 'Big Buck Bunny (clipe): convertido hoje');
    cy.contains('Você ainda tem 2 conversões hoje.').should('exist');
    // A URL do master é sintética: basta o player existir, sem tocar
    cy.get('[data-testid=player]').should('exist');
    // O histórico lista a conversão, marcada como a escolhida
    cy.get('section[aria-labelledby=run-history-title] button')
      .should('have.length', 1)
      .first()
      .should('have.attr', 'aria-current', 'true')
      .and('contain', 'Big Buck Bunny (clipe)')
      .and('contain', 'Pronto');
    cy.checkA11y();

    // Segunda conversão: entra no topo do histórico, já escolhida
    cy.get('button[aria-label="Converter Sintel (clipe)"]').click();
    // O raio-x troca para a nova antes de esperar o "Pronto" (o da anterior ainda está na tela)
    cy.get('#xray-title').should('have.text', 'Sintel (clipe)');
    cy.contains('[role=status]', 'Estado da conversão: Pronto', { timeout: 30000 }).should('exist');
    cy.get('section[aria-labelledby=run-history-title] button').as('history');
    cy.get('@history').should('have.length', 2);
    cy.get('@history').eq(0).should('contain', 'Sintel (clipe)').and('have.attr', 'aria-current');
    cy.get('@history').eq(1).should('not.have.attr', 'aria-current');

    // Escolher a anterior leva o raio-x e o player de volta para ela
    cy.get('@history').eq(1).click();
    cy.get('#xray-title').should('have.text', 'Big Buck Bunny (clipe)');
    cy.get('@history').eq(1).should('have.attr', 'aria-current', 'true');
    cy.get('@history').eq(0).should('not.have.attr', 'aria-current');
    cy.get('[data-testid=player]').should('exist');
    cy.contains('Você ainda tem 1 conversão hoje.').should('exist');
    cy.checkA11y();
  });
});
