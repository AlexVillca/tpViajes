import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { Comentario } from '../../models/interface/pais.interface';
import { catchError, Observable, throwError } from 'rxjs';
import { buildHttpError } from '../utils/http-error.util';

/** Acceso a la API de comentarios: listar, crear, editar y borrar comentarios de una ciudad. */
@Injectable({
  providedIn: 'root'
})
export class ComentariosService {

  constructor(private http: HttpClient) { }

  private apiUrl = `${environment.apiBaseUrl}/comentarios`;

  /** Comentarios de una ciudad de un país (puede haber ciudades con el mismo nombre en países distintos). */
  getComentarios(paisId: string, ciudad: string): Observable<Comentario[]> {
    const params = new HttpParams().set('paisId', paisId).set('ciudad', ciudad);
    return this.http.get<Comentario[]>(this.apiUrl, { params }).pipe(
      catchError(error => buildHttpError(error, 'mensajes.cargarComentarios'))
    );
  }

  postComentario(comentario : Comentario): Observable<Comentario>{
    return this.http.post<Comentario>(this.apiUrl, comentario).pipe(
      catchError(error => this.errorDeComentario(error, 'mensajes.publicarComentario'))
    );
  }

  updateComentario(id: string, comentario: Partial<Comentario>): Observable<Comentario> {
    return this.http.patch<Comentario>(`${this.apiUrl}/${id}`, comentario).pipe(
      catchError(error => this.errorDeComentario(error, 'mensajes.editarComentario'))
    );
  }

  /**
   * Arma el error que recibe el componente cuando falla publicar o editar un comentario.
   * Cómo: si el servidor rechazó el comentario por la moderación, manda un "code" en la respuesta
   * (COMMENT_URL, COMMENT_SPAM, COMMENT_ONE_PER_CITY, etc.); en ese caso deja pasar el error tal
   * cual para que el componente lea el code y muestre el aviso que corresponde. Antes este paso
   * lo descartaba y siempre salía el mensaje genérico. Con cualquier otro error (sin conexión,
   * servidor caído, etc.) se usa el mensaje de siempre.
   */
  private errorDeComentario(error: HttpErrorResponse, mensajeGenerico: string) {
    return error.error?.code ? throwError(() => error) : buildHttpError(error, mensajeGenerico);
  }

  deleteComentario(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`).pipe(
      catchError(error => buildHttpError(error, 'mensajes.eliminarComentario'))
    );
  }

  /** Reporta un comentario ajeno para que lo revise un admin. Si ya lo había reportado, el error lo dice. */
  reportarComentario(id: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/${encodeURIComponent(id)}/reportes`, {}).pipe(
      catchError((error: HttpErrorResponse) => error.status === 409
        ? throwError(() => new Error('comentarios.yaReportado'))
        : buildHttpError(error, 'comentarios.errorReportar'))
    );
  }
}
