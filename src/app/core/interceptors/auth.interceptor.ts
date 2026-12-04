import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { IdUsuarioService } from '../service/id-usuario.service';
import { environment } from '../../../environments/environment';

/**
 * Las peticiones a la API propia viajan con credenciales para que el navegador
 * envíe la cookie httpOnly de la sesión. Ante un 401 (sesión vencida o cerrada desde otro lado)
 * se cierra la sesión local y se va al login con un aviso y con la página donde estaba (returnUrl),
 * para volver ahí después de entrar. Antes mandaba al login sin explicar nada y después al inicio.
 * Un 403 solo significa falta de permiso y no cierra la sesión.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const idUs = inject(IdUsuarioService);
  const router = inject(Router);

  const esApiPropia = req.url.startsWith(environment.apiBaseUrl);
  const esLogin = req.url === `${environment.apiBaseUrl}/login`;
  const esVerificacionSesion = req.url === `${environment.apiBaseUrl}/sesion`;

  const peticion = esApiPropia ? req.clone({ withCredentials: true }) : req;

  return next(peticion).pipe(
    catchError((error: HttpErrorResponse) => {
      // Solo el primer 401 lleva al login: si varios pedidos fallan juntos, los demás encuentran la sesión ya cerrada.
      if (esApiPropia && !esLogin && !esVerificacionSesion && error.status === 401 && idUs.isLoggedIn) {
        idUs.clearUserId();
        const actual = router.url || '/';
        const queryParams = actual.startsWith('/ingresar') ? { motivo: 'sesion-vencida' } : { motivo: 'sesion-vencida', returnUrl: actual };
        router.navigate(['/ingresar'], { queryParams });
      }
      return throwError(() => error);
    })
  );
};
