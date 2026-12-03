import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';

/** Una atracción del catálogo dentro de un viaje: se guarda por su país, su ciudad y su nombre. */
export interface AtraccionEnViaje {
  paisId: string;
  ciudad: string;
  nombre: string;
}

/** Un día del viaje: las atracciones en el orden en que se van a visitar. */
export interface DiaDeViaje {
  atracciones: AtraccionEnViaje[];
}

export interface Viaje {
  id: string;
  nombre: string;
  dias: DiaDeViaje[];
  /** Cuándo se guardó por última vez (lo manda el servidor). */
  actualizado?: string;
}

/** Límites del servidor (los mismos que valida db/server.js). */
export const MAX_VIAJES = 20;
export const MAX_DIAS = 30;
export const MAX_ATRACCIONES_POR_DIA = 25;

/** Viajes del planificador de la cuenta de la sesión. */
@Injectable({ providedIn: 'root' })
export class ViajesService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/viajes`;

  getViajes(): Observable<Viaje[]> {
    return this.http.get<Viaje[]>(this.apiUrl).pipe(
      catchError(error => buildHttpError(error, 'mensajes.cargarViajes'))
    );
  }

  getViaje(id: string): Observable<Viaje> {
    return this.http.get<Viaje>(`${this.apiUrl}/${encodeURIComponent(id)}`).pipe(
      catchError(error => buildHttpError(error, 'mensajes.cargarViaje'))
    );
  }

  /** Crea un viaje con un día vacío. */
  crearViaje(nombre: string): Observable<Viaje> {
    return this.http.post<Viaje>(this.apiUrl, { nombre }).pipe(
      catchError(error => buildHttpError(error, 'mensajes.crearViaje'))
    );
  }

  /** Guarda el nombre, los días o las dos cosas. */
  guardarViaje(id: string, cambios: Partial<Pick<Viaje, 'nombre' | 'dias'>>): Observable<Viaje> {
    return this.http.patch<Viaje>(`${this.apiUrl}/${encodeURIComponent(id)}`, cambios).pipe(
      catchError(error => buildHttpError(error, 'mensajes.guardarViaje'))
    );
  }

  borrarViaje(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${encodeURIComponent(id)}`).pipe(
      catchError(error => buildHttpError(error, 'mensajes.borrarViaje'))
    );
  }
}
