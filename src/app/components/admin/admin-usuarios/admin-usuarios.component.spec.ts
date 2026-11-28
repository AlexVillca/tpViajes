import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminUsuariosComponent } from './admin-usuarios.component';
import { AdminService, UsuarioAdmin } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('AdminUsuariosComponent', () => {
  const usuario = (username: string, bloqueoSegundos = 0, rol: 'admin' | 'usuario' = 'usuario', id = `id-${username}`): UsuarioAdmin => ({
    id, username, rol, alta: '2026-11-01T10:00:00Z', mejorPuntaje: 10, comentarios: 2, valoraciones: 1, bloqueoSegundos
  });

  function crear(lista: UsuarioAdmin[]) {
    const admin = jasmine.createSpyObj('AdminService', ['getUsuarios', 'desbloquearUsuario']);
    admin.getUsuarios.and.returnValue(of(lista));
    admin.desbloquearUsuario.and.returnValue(of(undefined));
    const feedback = jasmine.createSpyObj('FeedbackService', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [AdminUsuariosComponent],
      providers: [proveerTraducciones(), { provide: AdminService, useValue: admin }, { provide: FeedbackService, useValue: feedback }]
    });
    const fixture = TestBed.createComponent(AdminUsuariosComponent);
    fixture.detectChanges();
    return { fixture, admin, feedback };
  }

  const filas = (el: HTMLElement) => Array.from(el.querySelectorAll('tbody tr')).map(tr => tr.textContent?.replace(/\s+/g, ' ').trim());

  it('lista las cuentas en el orden que manda el servidor (las frenadas primero), con su rol y actividad', () => {
    const { fixture, admin } = crear([usuario('anabel', 600), usuario('admin', 0, 'admin')]);
    expect(admin.getUsuarios).toHaveBeenCalledOnceWith({ desde: 0, q: '' });
    const [primera, segunda] = filas(fixture.nativeElement);
    expect(primera).toContain('anabel');
    expect(primera).toContain('Intentos frenados (quedan 10 min)');
    expect(segunda).toContain('admin');
    expect(segunda).toContain('Admin');
    expect(segunda).toContain('Activa');
  });

  it('desbloquear borra el bloqueo y la cuenta pasa a "Activa"', () => {
    const { fixture, admin, feedback } = crear([usuario('anabel', 600)]);
    const boton: HTMLButtonElement = fixture.nativeElement.querySelector('tbody button');
    expect(boton.getAttribute('aria-label')).toBe('Desbloquear a anabel');
    boton.click();
    fixture.detectChanges();
    expect(admin.desbloquearUsuario).toHaveBeenCalledWith('id-anabel');
    expect(feedback.success).toHaveBeenCalledWith('admin.usuarios.desbloqueado');
    expect(filas(fixture.nativeElement)[0]).toContain('Activa');
  });

  it('la búsqueda la hace el servidor, cuando se deja de escribir un momento', fakeAsync(() => {
    const { fixture, admin } = crear([usuario('anabel'), usuario('beto')]);
    admin.getUsuarios.and.returnValue(of([usuario('beto')]));
    const campo: HTMLInputElement = fixture.nativeElement.querySelector('#filtro-usuarios');
    for (const texto of ['B', 'BE', 'BET']) {
      campo.value = texto;
      campo.dispatchEvent(new Event('input'));
      tick(100);
    }
    expect(admin.getUsuarios).toHaveBeenCalledTimes(1);
    tick(300);
    expect(admin.getUsuarios).toHaveBeenCalledTimes(2);
    expect(admin.getUsuarios.calls.mostRecent().args[0]).toEqual({ desde: 0, q: 'BET' });
    fixture.detectChanges();
    expect(filas(fixture.nativeElement).length).toBe(1);
    expect(filas(fixture.nativeElement)[0]).toContain('beto');
  }));

  it('con una página completa ofrece "Ver más" y suma la siguiente sin repetir cuentas', () => {
    const pagina = Array.from({ length: 50 }, (_, i) => usuario(`viajero${i}`));
    const { fixture, admin } = crear(pagina);
    const verMas = () => Array.from(fixture.nativeElement.querySelectorAll('button')).find(b => (b as HTMLElement).textContent?.includes('Ver más')) as HTMLButtonElement | undefined;
    expect(verMas()).toBeTruthy();
    admin.getUsuarios.and.returnValue(of([usuario('viajero49'), usuario('otra')]));
    verMas()!.click();
    fixture.detectChanges();
    expect(admin.getUsuarios.calls.mostRecent().args[0]).toEqual({ desde: 50, q: '' });
    expect(fixture.componentInstance.usuarios.length).toBe(51);
    expect(verMas()).toBeUndefined();
  });

  it('a una cuenta frenada nunca le muestra menos de 1 minuto', () => {
    const { fixture } = crear([]);
    expect(fixture.componentInstance.minutos(usuario('x', 5))).toBe(1);
    expect(fixture.componentInstance.minutos(usuario('x', 61))).toBe(2);
  });
});
