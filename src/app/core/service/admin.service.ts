import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { catchError, Observable, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';
import { Pais } from '../../models/interface/pais.interface';

export interface ResumenAdmin {
  usuarios: number;
  comentarios: number;
  valoraciones: number;
  paises: number;
  paisesOcultos: number;
  /** Comentarios con al menos un reporte sin revisar. */
  reportes: number;
}

export interface ComentarioAdmin {
  id: string;
  mensaje: string;
  ciudad: string;
  usuario: string;
  usuarioId: string;
  paisId: string | null;
  pais: string | null;
  fecha: string;
}

export interface AccionRegistro {
  id: string;
  usuario: string;
  accion: string;
  objetivo: string;
  detalle: unknown;
  fecha: string;
}

/** Un comentario con reportes pendientes: cuántos tiene y cuándo llegó el último. */
export interface ComentarioReportado extends ComentarioAdmin {
  reportes: number;
  ultimoReporte: string;
}

/** Una cuenta vista desde el panel: sin email ni contraseña. */
export interface UsuarioAdmin {
  id: string;
  username: string;
  rol: 'admin' | 'usuario';
  alta: string;
  mejorPuntaje: number;
  comentarios: number;
  valoraciones: number;
  /** Segundos que le faltan para poder volver a intentar entrar (0 si no está frenada). */
  bloqueoSegundos: number;
}

/** Un mensaje que llegó desde la página de Contacto. */
export interface MensajeContacto {
  id: string;
  nombre: string;
  email: string;
  mensaje: string;
  fecha: string;
}

/** Cuántos elementos trae cada página de las listas largas del panel. */
export const TAMANIO_PAGINA_ADMIN = 50;

/** Qué página pedir de una lista del panel: desde qué posición y, si hay, qué buscar. */
export interface PaginaAdmin {
  desde?: number;
  q?: string;
}

const parametrosDe = ({ desde = 0, q = '' }: PaginaAdmin): HttpParams => {
  let params = new HttpParams().set('limite', TAMANIO_PAGINA_ADMIN);
  if (desde > 0) params = params.set('desde', desde);
  if (q.trim()) params = params.set('q', q.trim());
  return params;
};

export interface CiudadGuardada { ciudad: string; paisId: string | null; pais: string; cuentas: number; }
export interface CiudadValorada { ciudad: string; paisId: string; pais: string; promedio: number; votos: number; }
export interface CantidadPorMes { mes: string; cantidad: number; }

/** Datos de los gráficos del panel. */
export interface EstadisticasAdmin {
  ciudadesMasGuardadas: CiudadGuardada[];
  ciudadesMejorValoradas: CiudadValorada[];
  comentariosPorMes: CantidadPorMes[];
  registrosPorMes: CantidadPorMes[];
}

/** Cambios que acepta el backend para un país (todos opcionales). */
export type CambiosPais = Partial<Pick<Pais, 'nombre' | 'nombreOficial' | 'capital' | 'idiomaOficial' | 'moneda' | 'continente' |
  'clima' | 'gastronomia' | 'cultura' | 'seguridad' | 'transporte' | 'visible' | 'ciudades' | 'en' | 'visa'>>;

// Un 400 del backend trae un texto que dice qué dato no es válido: se muestra ese texto.
function errorAdmin(error: HttpErrorResponse, clave: string) {
  const detalle = error.error?.error;
  if (error.status === 400 && typeof detalle === 'string') {
    return throwError(() => new Error(detalle));
  }
  return buildHttpError(error, clave);
}

/**
 * Pedidos del panel de administración. El backend responde 403 si la cuenta no es admin; el
 * mensaje de error del servidor se muestra tal cual porque explica qué dato no es válido.
 */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly base = `${environment.apiBaseUrl}/admin`;

  constructor(private http: HttpClient) { }

  getResumen(): Observable<ResumenAdmin> {
    return this.http.get<ResumenAdmin>(`${this.base}/resumen`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.cargar'))
    );
  }

  actualizarPais(id: string, cambios: CambiosPais): Observable<Pais> {
    return this.http.patch<Pais>(`${this.base}/paises/${encodeURIComponent(id)}`, cambios).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.guardar'))
    );
  }

  /** Una página de comentarios, los más nuevos primero. La búsqueda mira el texto, el autor, la ciudad y el país. */
  getComentarios(pagina: PaginaAdmin = {}): Observable<ComentarioAdmin[]> {
    return this.http.get<ComentarioAdmin[]>(`${this.base}/comentarios`, { params: parametrosDe(pagina) }).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.cargar'))
    );
  }

  borrarComentario(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/comentarios/${encodeURIComponent(id)}`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.borrar'))
    );
  }

  getRegistro(): Observable<AccionRegistro[]> {
    return this.http.get<AccionRegistro[]>(`${this.base}/registro`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.cargar'))
    );
  }

  getReportes(): Observable<ComentarioReportado[]> {
    return this.http.get<ComentarioReportado[]>(`${this.base}/reportes`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.cargar'))
    );
  }

  /** Descarta los reportes de un comentario: el comentario sigue publicado. */
  descartarReportes(comentarioId: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/reportes/${encodeURIComponent(comentarioId)}`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.guardar'))
    );
  }

  /** Una página de cuentas: primero las que tienen intentos frenados. La búsqueda mira el nombre de usuario. */
  getUsuarios(pagina: PaginaAdmin = {}): Observable<UsuarioAdmin[]> {
    return this.http.get<UsuarioAdmin[]>(`${this.base}/usuarios`, { params: parametrosDe(pagina) }).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.cargar'))
    );
  }

  /** Borra los contadores de intentos de una cuenta (de cada conexión y de la cuenta entera) para que pueda volver a entrar. */
  desbloquearUsuario(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/usuarios/${encodeURIComponent(id)}/bloqueo`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.guardar'))
    );
  }

  /** Una página de mensajes de contacto, los más nuevos primero. */
  getMensajes(pagina: PaginaAdmin = {}): Observable<MensajeContacto[]> {
    return this.http.get<MensajeContacto[]>(`${this.base}/mensajes`, { params: parametrosDe(pagina) }).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.cargar'))
    );
  }

  borrarMensaje(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/mensajes/${encodeURIComponent(id)}`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.borrar'))
    );
  }

  getEstadisticas(): Observable<EstadisticasAdmin> {
    return this.http.get<EstadisticasAdmin>(`${this.base}/estadisticas`).pipe(
      catchError((error: HttpErrorResponse) => errorAdmin(error, 'admin.errores.cargar'))
    );
  }
}
