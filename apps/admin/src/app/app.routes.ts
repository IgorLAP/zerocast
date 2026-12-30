import type { Route } from '@angular/router';
import { Activate } from './activate/activate';
import { CatalogPage } from './catalog/catalog-page';
import { authGuard, sessionGuard } from './core/auth.guard';
import { OverviewPage } from './overview/overview-page';
import { QueuePage } from './queue/queue-page';
import { RunXrayPage } from './queue/run-xray-page';
import { Shell } from './shell/shell';
import { UsagePage } from './usage/usage-page';

const title = (section: string) => `${section} · zerocast admin`;

export const appRoutes: Route[] = [
  { path: 'ativar', component: Activate, canActivate: [sessionGuard], title: title('Acesso') },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: '', component: OverviewPage, title: title('Visão geral') },
      { path: 'fila', component: QueuePage, title: title('Fila') },
      { path: 'fila/:id', component: RunXrayPage, title: title('Fila') },
      { path: 'consumo', component: UsagePage, title: title('Consumo') },
      { path: 'catalogo', component: CatalogPage, title: title('Catálogo') },
    ],
  },
  { path: '**', redirectTo: '' },
];
