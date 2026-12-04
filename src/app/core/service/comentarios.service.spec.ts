import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ComentariosService } from './comentarios.service';
import { environment } from '../../../environments/environment';

describe('ComentariosService - reportar', () => {
  let service: ComentariosService;
  let http: HttpTestingController;
  const url = `${environment.apiBaseUrl}/comentarios/c1/reportes`;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(ComentariosService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('manda el reporte con un POST a /comentarios/:id/reportes', () => {
    let listo = false;
    service.reportarComentario('c1').subscribe(() => (listo = true));
    const pedido = http.expectOne(url);
    expect(pedido.request.method).toBe('POST');
    pedido.flush({ ok: true }, { status: 201, statusText: 'Created' });
    expect(listo).toBeTrue();
  });

  it('si ya lo había reportado (409), el error lo dice', () => {
    let mensaje = '';
    service.reportarComentario('c1').subscribe({ error: (e: Error) => (mensaje = e.message) });
    http.expectOne(url).flush({ error: 'Ya reportaste este comentario.' }, { status: 409, statusText: 'Conflict' });
    expect(mensaje).toBe('comentarios.yaReportado');
  });

  describe('con un 400', () => {
    const idioma = document.documentElement.lang;
    afterEach(() => (document.documentElement.lang = idioma));

    it('con la interfaz en español muestra el motivo que manda el servidor', () => {
      document.documentElement.lang = 'es';
      let mensaje = '';
      service.reportarComentario('c1').subscribe({ error: (e: Error) => (mensaje = e.message) });
      http.expectOne(url).flush({ error: 'No podés reportar tu propio comentario.' }, { status: 400, statusText: 'Bad Request' });
      expect(mensaje).toBe('No podés reportar tu propio comentario.');
    });

    it('con la interfaz en inglés muestra que no se pudo reportar (el texto del servidor está en español)', () => {
      document.documentElement.lang = 'en';
      let mensaje = '';
      service.reportarComentario('c1').subscribe({ error: (e: Error) => (mensaje = e.message) });
      http.expectOne(url).flush({ error: 'No podés reportar tu propio comentario.' }, { status: 400, statusText: 'Bad Request' });
      expect(mensaje).toBe('comentarios.errorReportar');
    });
  });

  it('con otro error sin explicación muestra que no se pudo reportar', () => {
    let mensaje = '';
    service.reportarComentario('c1').subscribe({ error: (e: Error) => (mensaje = e.message) });
    http.expectOne(url).flush(null, { status: 403, statusText: 'Forbidden' });
    expect(mensaje).toBe('comentarios.errorReportar');
  });
});
