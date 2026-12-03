import { ApplicationConfig, inject } from '@angular/core';

import { routes } from './app.routes';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, Router, withNavigationErrorHandler } from '@angular/router';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { proveerTraducciones } from './core/i18n/traducciones.providers';

export const appConfig: ApplicationConfig = {
  providers: [provideRouter(routes,
                // Si una URL no se puede interpretar (por ejemplo, con paréntesis), se vuelve al inicio sin ensuciar la consola.
                withNavigationErrorHandler(() => { inject(Router).navigateByUrl('/'); })),
              provideHttpClient(withInterceptors([authInterceptor])),
              proveerTraducciones()]
};
