import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';

/** Promedios de un mes (1 = enero). */
export interface ClimaDeMes {
  mes: number;
  /** Temperatura máxima promedio, en °C. */
  maxima: number | null;
  /** Temperatura mínima promedio, en °C. */
  minima: number | null;
  /** Lluvia total promedio del mes, en mm. */
  lluvia: number;
  /** Días del mes con 1 mm de lluvia o más, en promedio. */
  diasDeLluvia: number;
}

/** Clima promedio de cada mes de una ciudad, calculado con varios años de datos históricos. */
export interface ClimaMensual {
  desde: number;
  hasta: number;
  latitud: number;
  longitud: number;
  meses: ClimaDeMes[];
}

/**
 * Clima de cada mes ("mejor época para viajar"). Lo calcula el servidor la primera vez que alguien abre
 * la ciudad (puede tardar unos segundos) y después lo devuelve guardado.
 */
@Injectable({ providedIn: 'root' })
export class ClimaMensualService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/clima-mensual`;

  getClimaMensual(paisId: string, ciudad: string): Observable<ClimaMensual> {
    return this.http.get<ClimaMensual>(this.apiUrl, { params: { paisId, ciudad } }).pipe(
      catchError((error: HttpErrorResponse) => error.status === 502
        ? throwError(() => new Error('mensajes.cargarClimaMensual'))
        : buildHttpError(error, 'mensajes.cargarClimaMensual'))
    );
  }
}
