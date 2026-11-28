import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { AdminService } from './admin.service';
import { environment } from '../../../environments/environment';

describe('AdminService - pedidos de la Fase 2', () => {
  let service: AdminService;
  let http: HttpTestingController;
  const base = `${environment.apiBaseUrl}/admin`;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(AdminService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('pide los comentarios reportados y descarta los reportes de uno (con el id codificado)', () => {
    service.getReportes().subscribe();
    expect(http.expectOne(`${base}/reportes`).request.method).toBe('GET');
    service.descartarReportes('a/b').subscribe();
    expect(http.expectOne(`${base}/reportes/a%2Fb`).request.method).toBe('DELETE');
  });

  it('pide los usuarios y desbloquea una cuenta', () => {
    service.getUsuarios().subscribe();
    expect(http.expectOne(`${base}/usuarios`).request.method).toBe('GET');
    service.desbloquearUsuario('u1').subscribe();
    expect(http.expectOne(`${base}/usuarios/u1/bloqueo`).request.method).toBe('DELETE');
  });

  it('pide las estadísticas de los gráficos', () => {
    service.getEstadisticas().subscribe();
    expect(http.expectOne(`${base}/estadisticas`).request.method).toBe('GET');
  });

  it('con un 400 muestra el mensaje del backend, que dice qué dato está mal', () => {
    let mensaje = '';
    service.actualizarPais('it', { visa: { necesaria: true, descripcion: 'x' } }).subscribe({ error: (e: Error) => (mensaje = e.message) });
    http.expectOne(`${base}/paises/it`).flush({ error: 'La ciudad "Roma" está repetida.' }, { status: 400, statusText: 'Bad Request' });
    expect(mensaje).toBe('La ciudad "Roma" está repetida.');
  });

  it('con otros errores muestra un mensaje general', () => {
    let mensaje = '';
    service.desbloquearUsuario('u1').subscribe({ error: (e: Error) => (mensaje = e.message) });
    http.expectOne(`${base}/usuarios/u1/bloqueo`).flush({ error: 'Solo para administradores.' }, { status: 403, statusText: 'Forbidden' });
    expect(mensaje).toBe('admin.errores.guardar');
  });
});
