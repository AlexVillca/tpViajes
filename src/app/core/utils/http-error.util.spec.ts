import { HttpErrorResponse } from '@angular/common/http';
import { mensajeDeError } from './http-error.util';

describe('mensajeDeError', () => {
  const error = (status: number, cuerpo: unknown = null) => new HttpErrorResponse({ status, error: cuerpo });
  const idioma = document.documentElement.lang;
  afterEach(() => (document.documentElement.lang = idioma));

  it('da un mensaje general para la falta de conexión, la sesión vencida, lo que no existe, el exceso de pedidos y las fallas del servidor', () => {
    expect(mensajeDeError(error(0), 'respaldo')).toBe('mensajes.sinConexion');
    expect(mensajeDeError(error(401), 'respaldo')).toBe('mensajes.sesionVencida');
    expect(mensajeDeError(error(404), 'respaldo')).toBe('mensajes.recursoNoEncontrado');
    expect(mensajeDeError(error(429, { error: 'Demasiados intentos.' }), 'respaldo')).toBe('mensajes.demasiadosPedidos');
    expect(mensajeDeError(error(500), 'respaldo')).toBe('mensajes.errorServidor');
    expect(mensajeDeError(error(503), 'respaldo')).toBe('mensajes.errorServidor');
  });

  it('ante un 400 con la interfaz en español muestra el motivo que explica el servidor', () => {
    document.documentElement.lang = 'es';
    expect(mensajeDeError(error(400, { error: 'El email no es válido.' }), 'registro.error')).toBe('El email no es válido.');
  });

  it('ante un 400 con la interfaz en inglés usa el mensaje de la pantalla (el del servidor está en español)', () => {
    document.documentElement.lang = 'en';
    expect(mensajeDeError(error(400, { error: 'El email no es válido.' }), 'registro.error')).toBe('registro.error');
  });

  it('si el 400 no trae explicación, o es otro error, usa el mensaje de la pantalla', () => {
    document.documentElement.lang = 'es';
    expect(mensajeDeError(error(400), 'registro.error')).toBe('registro.error');
    expect(mensajeDeError(error(400, { error: '   ' }), 'registro.error')).toBe('registro.error');
    expect(mensajeDeError(error(400, '<html>Bad Request</html>'), 'registro.error')).toBe('registro.error');
    expect(mensajeDeError(error(403, { error: 'Sin permiso.' }), 'registro.error')).toBe('registro.error');
  });
});
