const FILM = '/filmes/big-buck-bunny';

function getVideo() {
  return cy.get('[data-testid=player] video').should('exist');
}

describe('Página do filme', () => {
  it('reproduz o vídeo e oferece as qualidades do stream', () => {
    cy.visit(FILM);
    getVideo().then(($video) => {
      const video = $video[0] as HTMLVideoElement;
      video.muted = true;
      void video.play();
    });
    cy.get('[data-testid=player] video', { timeout: 10000 }).should(($video) => {
      const video = $video[0] as HTMLVideoElement;
      expect(video.readyState, 'readyState').to.be.gte(2);
      expect(video.currentTime, 'currentTime').to.be.greaterThan(0);
    });

    cy.contains('label', 'Qualidade')
      .find('option')
      .should(($options) => {
        expect([...$options].map((option) => option.textContent)).to.deep.equal([
          'Automática',
          '480p',
          '360p',
        ]);
      });
  });

  it('mostra alerta quando a playlist falha', () => {
    cy.intercept('GET', '**/master.m3u8', {
      statusCode: 404,
      headers: { 'access-control-allow-origin': '*' },
    });
    cy.visit(FILM);
    cy.get('[role=alert]', { timeout: 15000 })
      .should('be.visible')
      .and('contain.text', 'Não foi possível carregar o vídeo');
  });

  it('alterna o mudo com a tecla m', () => {
    cy.visit(FILM);
    getVideo().then(($video) => {
      ($video[0] as HTMLVideoElement).muted = true;
    });
    // As opções de qualidade só aparecem após a hidratação e o MANIFEST_PARSED.
    cy.contains('label', 'Qualidade').find('option').should('contain.text', '480p');
    cy.get('[data-testid=player]').focus().trigger('keydown', { key: 'm' });
    getVideo().should(($video) => expect(($video[0] as HTMLVideoElement).muted).to.eq(false));
    cy.get('[data-testid=player]').trigger('keydown', { key: 'm' });
    getVideo().should(($video) => expect(($video[0] as HTMLVideoElement).muted).to.eq(true));
  });

  it('não tem violações de acessibilidade', () => {
    cy.visit(FILM);
    cy.get('[data-testid=player]').should('be.visible');
    cy.injectAxe();
    cy.checkA11y();
  });
});
