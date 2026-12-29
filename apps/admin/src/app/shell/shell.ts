import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { environment } from '../../environments/environment';
import { SessionService } from '../core/session';

/** Casca do painel: topo, faixa do modo demonstração, abas e a tela da aba ativa. */
@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell {
  protected readonly session = inject(SessionService);
  protected readonly webUrl = environment.webUrl;
  protected readonly tabs = [
    { path: '/', label: 'Visão geral', exact: true },
    { path: '/fila', label: 'Fila', exact: false },
    { path: '/consumo', label: 'Consumo', exact: false },
    { path: '/catalogo', label: 'Catálogo', exact: false },
  ];
}
