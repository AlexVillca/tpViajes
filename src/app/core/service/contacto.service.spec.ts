import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ContactoService } from './contacto.service';
import { environment } from '../../../environments/environment';

describe('ContactoService', () => {
  let service: ContactoService;
  let http: HttpTestingController;
  const url = `${environment.apiBaseUrl}/contacto`;
  const datos = { nombre: 'Lucía', email: 'lucia@mail.com', mensaje: 'Un mensaje de prueba.' };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(ContactoService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('manda el mensaje al backend', () => {
    service.enviar(datos).subscribe();
    const pedido = http.expectOne(url);
    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual(datos);
  });

  it('distingue el límite contra el spam de los demás errores', () => {
    const errores: string[] = [];
    service.enviar(datos).subscribe({ error: (e: Error) => errores.push(e.message) });
    http.expectOne(url).flush({}, { status: 429, statusText: 'Too Many Requests' });
    service.enviar(datos).subscribe({ error: (e: Error) => errores.push(e.message) });
    http.expectOne(url).flush({}, { status: 400, statusText: 'Bad Request' });
    expect(errores).toEqual(['mensajes.demasiadosMensajes', 'mensajes.enviarContacto']);
  });
});
