import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { JuegoService } from './juego.service';
import { environment } from '../../../environments/environment';

describe('JuegoService', () => {
  let service: JuegoService;
  let http: HttpTestingController;
  const base = `${environment.apiBaseUrl}/juego/partidas`;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(JuegoService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('empieza una partida y manda solo la opción elegida', () => {
    service.nuevaPartida().subscribe();
    expect(http.expectOne(base).request.method).toBe('POST');
    service.responder('p/1', 'ar').subscribe();
    const pedido = http.expectOne(`${base}/p%2F1/respuestas`);
    expect(pedido.request.body).toEqual({ paisId: 'ar' });
  });

  it('traduce los errores del servidor a mensajes del juego', () => {
    const errores: string[] = [];
    service.nuevaPartida().subscribe({ error: (e: Error) => errores.push(e.message) });
    http.expectOne(base).flush({}, { status: 503, statusText: 'Service Unavailable' });
    service.responder('p1', 'ar').subscribe({ error: (e: Error) => errores.push(e.message) });
    http.expectOne(`${base}/p1/respuestas`).flush({}, { status: 404, statusText: 'Not Found' });
    service.responder('p1', 'ar').subscribe({ error: (e: Error) => errores.push(e.message) });
    http.expectOne(`${base}/p1/respuestas`).flush({}, { status: 409, statusText: 'Conflict' });
    expect(errores).toEqual(['mensajes.juegoSinPaises', 'mensajes.juegoPartidaVencida', 'mensajes.juegoRespuesta']);
  });
});
