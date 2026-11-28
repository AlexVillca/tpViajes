import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminUsuariosComponent } from './admin-usuarios.component';
import { AdminService, UsuarioAdmin } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('AdminUsuariosComponent', () => {
  const usuario = (username: string, bloqueoSegundos = 0, rol: 'admin' | 'usuario' = 'usuario'): UsuarioAdmin => ({
    id: `id-${username}`, username, rol, alta: '2026-11-01T10:00:00Z', mejorPuntaje: 10, comentarios: 2, valoraciones: 1, bloqueoSegundos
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

  it('lista las cuentas con su rol y actividad, y las frenadas primero', () => {
    const { fixture } = crear([usuario('admin', 0, 'admin'), usuario('anabel', 600)]);
    const [primera, segunda] = filas(fixture.nativeElement);
    expect(primera).toContain('anabel');
    expect(primera).toContain('Frenada (quedan 10 min)');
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

  it('busca por nombre de usuario', () => {
    const { fixture } = crear([usuario('anabel'), usuario('beto')]);
    fixture.componentInstance.filtro = 'BET';
    fixture.detectChanges();
    expect(filas(fixture.nativeElement).length).toBe(1);
    expect(filas(fixture.nativeElement)[0]).toContain('beto');
  });

  it('a una cuenta frenada nunca le muestra menos de 1 minuto', () => {
    const { fixture } = crear([]);
    expect(fixture.componentInstance.minutos(usuario('x', 5))).toBe(1);
    expect(fixture.componentInstance.minutos(usuario('x', 61))).toBe(2);
  });
});
