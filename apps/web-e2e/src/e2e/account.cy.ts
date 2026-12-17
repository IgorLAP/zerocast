export {}; // módulo próprio: evita colidir com o FILM de film.cy.ts

const FILM = '/filmes/big-buck-bunny';
const PASSWORD = 'senha-e2e-12345';

function video() {
  return cy.get('[data-testid=player] video').should('exist');
}

describe('Conta, progresso e minha lista', () => {
  const email = `e2e+${Date.now()}@example.com`;

  it('percorre o ciclo completo contra a API real', () => {
    // Cadastro
    cy.visit('/cadastro');
    cy.get('#register-email').type(email);
    cy.get('#register-password').type(PASSWORD);
    cy.get('#register-privacy').check();
    cy.contains('button', 'Criar conta').click();
    cy.contains('[role=status]', `Enviamos uma mensagem para ${email}`);

    // Confirmação pelo link do e-mail
    cy.task<{ confirmUrl: string } | null>('lastEmail', email).then((mail) => {
      expect(mail, 'e-mail de confirmação').to.not.equal(null);
      cy.visit(mail!.confirmUrl);
    });
    cy.contains('E-mail confirmado!').should('be.visible');
    cy.contains('.account-menu', email).should('be.visible');

    // Progresso: toca mudo, avança até o meio e pausa (o clipe de fixture dura ~8 s, então 4 s e não 2:00)
    cy.intercept('PUT', '**/me/progress/big-buck-bunny').as('saveProgress');
    cy.visit(FILM);
    cy.contains('label', 'Qualidade').find('option').should('contain.text', '480p');
    video().then(($video) => {
      const el = $video[0] as HTMLVideoElement;
      el.muted = true;
      void el.play();
    });
    video().should(($video) =>
      expect(($video[0] as HTMLVideoElement).currentTime).to.be.greaterThan(0),
    );
    video().then(($video) => {
      ($video[0] as HTMLVideoElement).currentTime = 4;
    });
    video().should(($video) => expect(($video[0] as HTMLVideoElement).currentTime).to.be.gte(4));
    video().then(($video) => ($video[0] as HTMLVideoElement).pause());

    // Retomada após recarregar
    cy.wait('@saveProgress');
    cy.reload();
    // A reprodução segue por instantes entre o avanço e a pausa, então aceita 0:04 a 0:06.
    cy.contains(/Continuando de 0:0[4-6]/).should('be.visible');

    // Minha lista
    cy.contains('button', 'Adicionar à minha lista').click();
    cy.contains('button', 'Remover da minha lista').should('be.visible');

    // Home com as fileiras
    cy.visit('/');
    cy.get('section[aria-label="Continuar assistindo"]').contains('Big Buck Bunny');
    cy.get('section[aria-label="Minha lista"]').contains('Big Buck Bunny');

    // Sair
    cy.contains('button', 'Sair').click();
    cy.contains('a', 'Entrar').should('be.visible');

    // Entrar de novo
    cy.visit('/entrar');
    cy.get('#login-email').type(email);
    cy.get('#login-password').type(PASSWORD);
    cy.contains('button', 'Entrar').click();
    cy.contains('a', 'Minha conta').should('be.visible').click();
    cy.location('pathname').should('eq', '/conta');
    cy.contains('dd', email).should('be.visible');
    cy.injectAxe();
    cy.checkA11y();

    // Excluir a conta
    cy.contains('button', 'Excluir minha conta').click();
    cy.get('#delete-password').type(PASSWORD);
    cy.contains('button', 'Excluir definitivamente').click();
    cy.location('pathname').should('eq', '/');
    cy.contains('a', 'Entrar').should('be.visible');

    // A conta não existe mais
    cy.visit('/entrar');
    cy.get('#login-email').type(email);
    cy.get('#login-password').type(PASSWORD);
    cy.contains('button', 'Entrar').click();
    cy.contains('[role=alert]', 'E-mail ou senha incorretos.').should('be.visible');
  });
});

describe('Redefinição de senha', () => {
  const email = `e2e+reset${Date.now()}@example.com`;
  const NEW_PASSWORD = 'outra-senha-e2e-67890';

  it('redefine a senha pelo link do e-mail', () => {
    // Cadastro (sem confirmar o e-mail)
    cy.visit('/cadastro');
    cy.get('#register-email').type(email);
    cy.get('#register-password').type(PASSWORD);
    cy.get('#register-privacy').check();
    cy.contains('button', 'Criar conta').click();
    cy.contains('[role=status]', `Enviamos uma mensagem para ${email}`);

    // Esqueci minha senha
    cy.visit('/entrar');
    cy.contains('a', 'Esqueci minha senha').click();
    cy.location('pathname').should('eq', '/esqueci-senha');
    cy.injectAxe();
    cy.checkA11y();
    cy.get('#forgot-email').type(email);
    cy.contains('button', 'Enviar link').click();
    cy.contains('[role=status]', `Se houver uma conta com ${email}`).should('be.visible');

    // Link do e-mail e nova senha
    cy.task<{ resetUrl: string } | null>('lastResetEmail', email).then((mail) => {
      expect(mail, 'e-mail de redefinição').to.not.equal(null);
      cy.visit(mail!.resetUrl);
    });
    cy.get('#reset-password').should('be.visible');
    cy.injectAxe();
    cy.checkA11y();
    cy.get('#reset-password').type(NEW_PASSWORD);
    cy.contains('button', 'Redefinir senha').click();
    cy.contains('.account-menu', email).should('be.visible');

    // Sair e entrar com a senha nova
    cy.contains('button', 'Sair').click();
    cy.contains('a', 'Entrar').should('be.visible');
    cy.visit('/entrar');
    cy.get('#login-email').type(email);
    cy.get('#login-password').type(NEW_PASSWORD);
    cy.contains('button', 'Entrar').click();
    cy.contains('.account-menu', email).should('be.visible');
  });
});

describe('Acessibilidade das páginas públicas de conta', () => {
  for (const path of ['/cadastro', '/entrar', '/privacidade']) {
    it(`${path} não tem violações`, () => {
      cy.visit(path);
      cy.injectAxe();
      cy.checkA11y();
    });
  }
});
