import { HttpErrorResponse } from '@angular/common/http';
import { throwError } from 'rxjs';

/**
 * Convierte un error HTTP en un Error cuyo mensaje es una clave de traducción, o el texto del servidor
 * (ver mensajeDeError). Los servicios lo usan en catchError y los componentes muestran error.message.
 */
export function buildHttpError(
  error: HttpErrorResponse,
  fallbackMessage: string
) {
  return throwError(() => new Error(mensajeDeError(error, fallbackMessage)));
}

/**
 * El mensaje para mostrar según el error:
 * - sin conexión, sesión vencida (401), no encontrado (404), demasiados pedidos (429) o falla del servidor (5xx):
 *   un mensaje general traducido;
 * - un 400 trae en "error" el texto del servidor que explica qué dato no es válido ("El email no es válido.").
 *   Ese texto está en español: se muestra tal cual con la interfaz en español, y en inglés queda el mensaje
 *   general de cada pantalla. Antes cualquier 400 o 429 mostraba solo el mensaje general.
 */
export function mensajeDeError(error: HttpErrorResponse, fallbackMessage: string): string {
  if (error.status === 0) return 'mensajes.sinConexion';
  if (error.status === 401) return 'mensajes.sesionVencida';
  if (error.status === 404) return 'mensajes.recursoNoEncontrado';
  if (error.status === 429) return 'mensajes.demasiadosPedidos';
  if (error.status >= 500) return 'mensajes.errorServidor';
  const detalle = error.error?.error;
  if (error.status === 400 && typeof detalle === 'string' && detalle.trim() && interfazEnEspanol()) return detalle;
  return fallbackMessage;
}

/** El idioma de la interfaz lo marca IdiomaService en el atributo lang del documento. */
function interfazEnEspanol(): boolean {
  return (globalThis.document?.documentElement.lang || 'es').startsWith('es');
}
