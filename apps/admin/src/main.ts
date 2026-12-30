import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';

// Web Components do Design System (<zc-toaster>, <zc-confirm>, …), fora do bundle inicial.
void import('@zerocast/design-system/elements');

bootstrapApplication(App, appConfig).catch((error: unknown) => console.error(error));
