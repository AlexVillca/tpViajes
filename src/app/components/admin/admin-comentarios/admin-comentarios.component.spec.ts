import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminComentariosComponent } from './admin-comentarios.component';
import { AdminService, ComentarioAdmin } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('AdminComentariosComponent - búsqueda y páginas', () => {
  const comentario = (i: number): ComentarioAdmin => ({
    id: `c${i}`, mensaje: `Comentario ${i}`, ciudad: 'Roma', usuario: 'anabel', usuarioId: 'u1', paisId: 'it', pais: 'Italia', fecha: '2026-11-20T10:00:00Z'
  });
  let fixture: ComponentFixture<AdminComentariosComponent>;
  let admin: jasmine.SpyObj<AdminService>;

  function crear(primeraPagina: ComentarioAdmin[]) {
    admin = jasmine.createSpyObj('AdminService', ['getComentarios', 'borrarComentario']);
    admin.getComentarios.and.returnValue(of(primeraPagina));
    TestBed.configureTestingModule({
      imports: [AdminComentariosComponent],
      providers: [proveerTraducciones(), { provide: AdminService, useValue: admin },
        { provide: FeedbackService, useValue: jasmine.createSpyObj('FeedbackService', ['success', 'error']) }]
    });
    fixture = TestBed.createComponent(AdminComentariosComponent);
    fixture.detectChanges();
  }

  const verMas = (): HTMLButtonElement | undefined =>
    Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(b => b.textContent?.includes('Ver más'));

  it('con una página completa avisa que hay más y "Ver más" pide la siguiente', () => {
    crear(Array.from({ length: 50 }, (_, i) => comentario(i)));
    expect(admin.getComentarios).toHaveBeenCalledOnceWith({ desde: 0, q: '' });
    expect(fixture.nativeElement.textContent).toContain('Mostrando 50 (hay más)');
    admin.getComentarios.and.returnValue(of([comentario(50)]));
    verMas()!.click();
    fixture.detectChanges();
    expect(admin.getComentarios.calls.mostRecent().args[0]).toEqual({ desde: 50, q: '' });
    expect(fixture.componentInstance.comentarios.length).toBe(51);
    expect(verMas()).toBeUndefined();
    expect(fixture.nativeElement.textContent).toContain('Comentarios: 51');
  });

  it('busca en el servidor cuando se deja de escribir, y empieza de nuevo desde la primera página', fakeAsync(() => {
    crear([comentario(1), comentario(2)]);
    admin.getComentarios.and.returnValue(of([comentario(2)]));
    const campo: HTMLInputElement = fixture.nativeElement.querySelector('#filtro-comentarios');
    campo.value = 'roma';
    campo.dispatchEvent(new Event('input'));
    tick(299);
    expect(admin.getComentarios).toHaveBeenCalledTimes(1);
    tick(1);
    expect(admin.getComentarios.calls.mostRecent().args[0]).toEqual({ desde: 0, q: 'roma' });
    fixture.detectChanges();
    expect(fixture.componentInstance.comentarios.map(c => c.id)).toEqual(['c2']);
  }));
});
