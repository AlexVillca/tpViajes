import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { IdUsuarioService } from '../service/id-usuario.service';
import { environment } from '../../../environments/environment';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let idUs: IdUsuarioService;
  let router: { navigate: jasmine.Spy; url: string };

  beforeEach(() => {
    localStorage.clear();
    router = { navigate: jasmine.createSpy('navigate'), url: '/ciudad/ar/C%C3%B3rdoba' };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: router }
      ]
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    idUs = TestBed.inject(IdUsuarioService);
    idUs.setSession({ id: '1', username: 'u', email: 'e' });
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('envía la cookie de sesión (withCredentials) a la API propia, sin encabezado Authorization', () => {
    http.get(`${environment.apiBaseUrl}/usuarios/1`).subscribe();

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/usuarios/1`);
    expect(req.request.withCredentials).toBeTrue();
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });

  it('NO envía credenciales a APIs externas', () => {
    http.get(`${environment.currencyApiUrl}/ARS`).subscribe();

    const req = httpMock.expectOne(`${environment.currencyApiUrl}/ARS`);
    expect(req.request.withCredentials).toBeFalse();
    req.flush({});
  });

  it('ante un 401 limpia la sesión y va al login con el aviso de sesión vencida y la página donde estaba', () => {
    http.get(`${environment.apiBaseUrl}/usuarios/1`).subscribe({ error: () => {} });

    httpMock
      .expectOne(`${environment.apiBaseUrl}/usuarios/1`)
      .flush('no', { status: 401, statusText: 'Unauthorized' });

    expect(idUs.isLoggedIn).toBeFalse();
    expect(router.navigate).toHaveBeenCalledOnceWith(['/ingresar'], {
      queryParams: { motivo: 'sesion-vencida', returnUrl: '/ciudad/ar/C%C3%B3rdoba' }
    });
  });

  it('si varios pedidos dan 401 a la vez, va al login una sola vez', () => {
    http.get(`${environment.apiBaseUrl}/usuarios/1`).subscribe({ error: () => {} });
    http.get(`${environment.apiBaseUrl}/viajes`).subscribe({ error: () => {} });

    httpMock.expectOne(`${environment.apiBaseUrl}/usuarios/1`).flush('no', { status: 401, statusText: 'Unauthorized' });
    httpMock.expectOne(`${environment.apiBaseUrl}/viajes`).flush('no', { status: 401, statusText: 'Unauthorized' });

    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it('si ya estaba en el login, no se pone a sí mismo como página de vuelta', () => {
    router.url = '/ingresar?returnUrl=%2Ffavoritos';
    http.get(`${environment.apiBaseUrl}/usuarios/1`).subscribe({ error: () => {} });
    httpMock.expectOne(`${environment.apiBaseUrl}/usuarios/1`).flush('no', { status: 401, statusText: 'Unauthorized' });

    expect(router.navigate).toHaveBeenCalledOnceWith(['/ingresar'], { queryParams: { motivo: 'sesion-vencida' } });
  });

  it('un 403 (sin permiso) no cierra la sesión', () => {
    http.patch(`${environment.apiBaseUrl}/usuarios/2`, {}).subscribe({ error: () => {} });

    httpMock
      .expectOne(`${environment.apiBaseUrl}/usuarios/2`)
      .flush('no', { status: 403, statusText: 'Forbidden' });

    expect(idUs.isLoggedIn).toBeTrue();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('un 401 del login o de la verificación de sesión no redirige', () => {
    for (const ruta of ['login', 'sesion']) {
      http.get(`${environment.apiBaseUrl}/${ruta}`).subscribe({ error: () => {} });
      httpMock
        .expectOne(`${environment.apiBaseUrl}/${ruta}`)
        .flush('no', { status: 401, statusText: 'Unauthorized' });
    }

    expect(router.navigate).not.toHaveBeenCalled();
  });
});
