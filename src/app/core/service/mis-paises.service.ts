import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';

export type EstadoPais = 'visitado' | 'pendiente';

/** Un país del catálogo marcado por la cuenta (por su código de dos letras, como "AR"). */
export interface PaisMarcado {
  codigo: string;
  estado: EstadoPais;
}

/** Países que la cuenta de la sesión marcó como visitados o pendientes (el mapa de "dónde estuve"). */
@Injectable({ providedIn: 'root' })
export class MisPaisesService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/mis-paises`;

  getMisPaises(): Observable<PaisMarcado[]> {
    return this.http.get<PaisMarcado[]>(this.apiUrl).pipe(
      catchError(error => buildHttpError(error, 'mensajes.cargarMisPaises'))
    );
  }

  marcar(codigo: string, estado: EstadoPais): Observable<PaisMarcado> {
    return this.http.put<PaisMarcado>(`${this.apiUrl}/${encodeURIComponent(codigo)}`, { estado }).pipe(
      catchError(error => buildHttpError(error, 'mensajes.guardarMisPaises'))
    );
  }

  desmarcar(codigo: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${encodeURIComponent(codigo)}`).pipe(
      catchError(error => buildHttpError(error, 'mensajes.guardarMisPaises'))
    );
  }
}
