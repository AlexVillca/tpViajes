import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';

export interface MensajeNuevo {
  nombre: string;
  email: string;
  mensaje: string;
}

/** Manda el formulario de contacto. Los mensajes quedan guardados y los leen los admins desde el panel. */
@Injectable({ providedIn: 'root' })
export class ContactoService {
  private readonly http = inject(HttpClient);

  enviar(datos: MensajeNuevo): Observable<void> {
    return this.http.post<void>(`${environment.apiBaseUrl}/contacto`, datos).pipe(
      // 429: la misma conexión mandó muchos mensajes en la última hora (el límite contra el spam).
      catchError((error: HttpErrorResponse) => error.status === 429
        ? throwError(() => new Error('mensajes.demasiadosMensajes'))
        : buildHttpError(error, 'mensajes.enviarContacto'))
    );
  }
}
