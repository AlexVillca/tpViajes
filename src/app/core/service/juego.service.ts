import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';

/** Una opción de la pregunta: el país, con su nombre en inglés si lo tiene. */
export interface OpcionJuego {
  id: string;
  nombre: string;
  en?: { nombre?: string } | null;
}

/** Lo que el servidor muestra de una pregunta: la bandera y las opciones (nunca cuál es la correcta). */
export interface PreguntaJuego {
  bandera: string;
  opciones: OpcionJuego[];
}

export interface PartidaNueva {
  id: string;
  puntaje: number;
  pregunta: PreguntaJuego;
}

/**
 * Resultado de una respuesta. "respuesta" (la correcta) llega cuando la pregunta se resolvió: al acertar
 * o al segundo error. "siguiente" es la próxima pregunta. Al terminar una racha llegan el puntaje de esa
 * racha (puntajeFinal) y, con sesión, el récord guardado en la cuenta (mejorPuntaje).
 */
export interface ResultadoRespuesta {
  correcta: boolean;
  terminada: boolean;
  puntaje: number;
  respuesta?: string;
  puntajeFinal?: number;
  mejorPuntaje?: number | null;
  siguiente?: PreguntaJuego | null;
}

/**
 * Partidas del minijuego. El servidor elige las banderas, sabe cuál es la respuesta correcta y lleva el
 * puntaje: el navegador solo manda la opción elegida. Si hay sesión, la cookie viaja sola (interceptor).
 */
@Injectable({ providedIn: 'root' })
export class JuegoService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/juego/partidas`;

  nuevaPartida(): Observable<PartidaNueva> {
    return this.http.post<PartidaNueva>(this.base, {}).pipe(
      catchError((error: HttpErrorResponse) => error.status === 503
        ? throwError(() => new Error('mensajes.juegoSinPaises'))
        : buildHttpError(error, 'mensajes.juegoPartida'))
    );
  }

  responder(partidaId: string, paisId: string): Observable<ResultadoRespuesta> {
    return this.http.post<ResultadoRespuesta>(`${this.base}/${encodeURIComponent(partidaId)}/respuestas`, { paisId }).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 404) return throwError(() => new Error('mensajes.juegoPartidaVencida'));
        // 429: contestó antes de que se pudiera ver la bandera (el servidor frena así a los programas que juegan solos).
        if (error.status === 429) return throwError(() => new Error('mensajes.juegoMuyRapido'));
        return buildHttpError(error, 'mensajes.juegoRespuesta');
      })
    );
  }
}
