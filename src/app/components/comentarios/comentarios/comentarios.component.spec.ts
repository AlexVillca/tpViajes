import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { ComentariosComponent } from './comentarios.component';
import { ComentariosService } from '../../../core/service/comentarios.service';
import { CiudadDataService } from '../../../core/service/ciudad-data.service';
import { PaisDataService } from '../../../core/service/pais-data.service';
import { PaisesService } from '../../../core/service/paises.service';
import { IdUsuarioService } from '../../../core/service/id-usuario.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { Comentario } from '../../../models/interface/pais.interface';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ComentariosComponent - publicar', () => {
  it('publica el comentario con el país de la ciudad', () => {
    const postComentario = jasmine.createSpy('postComentario').and.callFake((c: Comentario) => of({ ...c, id: '1' }));
    TestBed.configureTestingModule({
      imports: [ComentariosComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { postComentario } },
        { provide: CiudadDataService, useValue: { ciudad$: new BehaviorSubject({ nombre: 'Córdoba' }) } },
        { provide: PaisDataService, useValue: { pais$: new BehaviorSubject({ id: 'es', nombre: 'España' }) } },
        { provide: PaisesService, useValue: {} },
        { provide: IdUsuarioService, useValue: { currentSession: { id: 'cuenta-1', username: 'viajera', email: 'v@mail.com' } } },
        { provide: FeedbackService, useValue: { success: () => {}, error: () => {} } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosComponent);
    fixture.detectChanges();

    fixture.componentInstance.formulario.setValue({ comentario: 'Hermosa ciudad' });
    fixture.componentInstance.agregarComentarioDb();

    expect(postComentario).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      mensaje: 'Hermosa ciudad', ciudad: 'Córdoba', paisId: 'es', usuarioId: 'cuenta-1', usuario: 'viajera'
    }));
  });

  it('publica una sola vez aunque la sesión cambie después, y no deja suscripciones abiertas', () => {
    const postComentario = jasmine.createSpy('postComentario').and.callFake((c: Comentario) => of({ ...c, id: '1' }));
    // Como en la app: la sesión, el país y la ciudad son BehaviorSubject, que no terminan nunca.
    const sesion$ = new BehaviorSubject<{ id: string; username: string; email: string } | null>({ id: 'cuenta-1', username: 'viajera', email: 'v@mail.com' });
    const ciudad$ = new BehaviorSubject({ nombre: 'Córdoba' });
    const pais$ = new BehaviorSubject({ id: 'es', nombre: 'España' });
    TestBed.configureTestingModule({
      imports: [ComentariosComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { postComentario } },
        { provide: CiudadDataService, useValue: { ciudad$ } },
        { provide: PaisDataService, useValue: { pais$ } },
        { provide: PaisesService, useValue: {} },
        { provide: IdUsuarioService, useValue: { session$: sesion$, id$: sesion$, get currentSession() { return sesion$.value; } } },
        { provide: FeedbackService, useValue: { success: () => {}, error: () => {} } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosComponent);
    fixture.detectChanges();

    fixture.componentInstance.formulario.setValue({ comentario: 'Hermosa ciudad' });
    fixture.componentInstance.agregarComentarioDb();

    // Editar el perfil vuelve a emitir la sesión, y cerrar sesión emite null.
    sesion$.next({ id: 'cuenta-1', username: 'viajera2', email: 'v@mail.com' });
    sesion$.next(null);

    expect(postComentario).toHaveBeenCalledTimes(1);
    expect(sesion$.observed).toBeFalse();
    expect(ciudad$.observed).toBeFalse();
    expect(pais$.observed).toBeTrue();
    fixture.destroy();
    expect(pais$.observed).toBeFalse();
  });

  it('el botón Cancelar aparece con texto escrito y lo borra todo sin publicar', () => {
    const postComentario = jasmine.createSpy('postComentario');
    TestBed.configureTestingModule({
      imports: [ComentariosComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { postComentario } },
        { provide: CiudadDataService, useValue: { ciudad$: new BehaviorSubject({ nombre: 'Córdoba' }) } },
        { provide: PaisDataService, useValue: { pais$: new BehaviorSubject({ id: 'es', nombre: 'España' }) } },
        { provide: PaisesService, useValue: {} },
        { provide: IdUsuarioService, useValue: { currentSession: { id: 'cuenta-1', username: 'viajera', email: 'v@mail.com' } } },
        { provide: FeedbackService, useValue: { success: () => {}, error: () => {} } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosComponent);
    fixture.detectChanges();
    const botones = () => Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button[type="button"]'));

    // Sin texto no hay botón Cancelar
    expect(botones().length).toBe(0);

    fixture.componentInstance.formulario.setValue({ comentario: 'Hermosa ciudad' });
    fixture.detectChanges();
    expect(botones().length).toBe(1);

    botones()[0].click();
    fixture.detectChanges();

    expect(fixture.componentInstance.formulario.getRawValue().comentario).toBe('');
    expect(botones().length).toBe(0);
    expect(postComentario).not.toHaveBeenCalled();
  });
});
