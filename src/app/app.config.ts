import { ApplicationConfig, inject } from '@angular/core';

import { routes } from './app.routes';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, Router, TitleStrategy, withNavigationErrorHandler } from '@angular/router';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { proveerTraducciones } from './core/i18n/traducciones.providers';
import { TituloPaginaService } from './core/service/titulo-pagina.service';

export const appConfig: ApplicationConfig = {
  providers: [provideRouter(routes,
                // Si una URL no se puede interpretar (por ejemplo, con paréntesis), se vuelve al inicio sin ensuciar la consola.
                withNavigationErrorHandler(() => { inject(Router).navigateByUrl('/'); })),
              provideHttpClient(withInterceptors([authInterceptor])),
              proveerTraducciones(),
              // Título de cada pestaña según la página y el idioma.
              { provide: TitleStrategy, useExisting: TituloPaginaService }]
};
