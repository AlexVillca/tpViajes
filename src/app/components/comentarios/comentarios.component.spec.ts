import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { ComentariosComponent } from './comentarios.component';
import { ComentariosService } from '../../core/service/comentarios.service';
import { CiudadDataService } from '../../core/service/ciudad-data.service';
import { PaisDataService } from '../../core/service/pais-data.service';
import { PaisesService } from '../../core/service/paises.service';
import { IdUsuarioService } from '../../core/service/id-usuario.service';
import { FeedbackService } from '../../core/service/feedback.service';
import { Comentario } from '../../models/interface/pais.interface';
import { proveerTraducciones } from '../../core/i18n/traducciones.providers';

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
    // Cuenta las suscripciones abiertas a la ciudad: el componente mira la ciudad todo el tiempo para saber qué
    // borrador mostrar, y publicar no tiene que dejar ninguna más.
    let suscripcionesACiudad = 0;
    const ciudadContada$ = new Observable<{ nombre: string }>(suscriptor => {
      suscripcionesACiudad++;
      const s = ciudad$.subscribe(suscriptor);
      return () => { suscripcionesACiudad--; s.unsubscribe(); };
    });
    TestBed.configureTestingModule({
      imports: [ComentariosComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { postComentario } },
        { provide: CiudadDataService, useValue: { ciudad$: ciudadContada$ } },
        { provide: PaisDataService, useValue: { pais$ } },
        { provide: PaisesService, useValue: {} },
        { provide: IdUsuarioService, useValue: { session$: sesion$, id$: sesion$, get currentSession() { return sesion$.value; } } },
        { provide: FeedbackService, useValue: { success: () => {}, error: () => {} } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosComponent);
    fixture.detectChanges();
    expect(suscripcionesACiudad).toBe(1);

    fixture.componentInstance.formulario.setValue({ comentario: 'Hermosa ciudad' });
    fixture.componentInstance.agregarComentarioDb();

    // Editar el perfil vuelve a emitir la sesión, y cerrar sesión emite null.
    sesion$.next({ id: 'cuenta-1', username: 'viajera2', email: 'v@mail.com' });
    sesion$.next(null);

    expect(postComentario).toHaveBeenCalledTimes(1);
    expect(sesion$.observed).toBeFalse();
    expect(suscripcionesACiudad).toBe(1);
    expect(pais$.observed).toBeTrue();
    fixture.destroy();
    expect(pais$.observed).toBeFalse();
    expect(suscripcionesACiudad).toBe(0);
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

describe('ComentariosComponent - borrador', () => {
  const clave = (pais: string, ciudad: string) => `deruta_borrador_comentario:${pais}|${ciudad}`;
  const limpiar = () => Object.keys(sessionStorage)
    .filter(k => k.startsWith('deruta_borrador_comentario:'))
    .forEach(k => sessionStorage.removeItem(k));
  beforeEach(limpiar);
  afterEach(limpiar);

  const crear = (ciudad$: BehaviorSubject<{ nombre: string }>) => {
    TestBed.configureTestingModule({
      imports: [ComentariosComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { postComentario: (c: Comentario) => of({ ...c, id: '1' }) } },
        { provide: CiudadDataService, useValue: { ciudad$ } },
        { provide: PaisDataService, useValue: { pais$: new BehaviorSubject({ id: 'ar', nombre: 'Argentina' }) } },
        { provide: PaisesService, useValue: {} },
        { provide: IdUsuarioService, useValue: { currentSession: { id: 'cuenta-1', username: 'viajera', email: 'v@mail.com' } } },
        { provide: FeedbackService, useValue: { success: () => {}, error: () => {} } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('lo escrito queda guardado y vuelve a aparecer si la página se abre de nuevo (por ejemplo, al volver del login)', () => {
    const ciudad$ = new BehaviorSubject({ nombre: 'Salta' });
    const primera = crear(ciudad$);
    primera.componentInstance.formulario.setValue({ comentario: 'Las empanadas, lo mejor' });
    expect(sessionStorage.getItem(clave('ar', 'Salta'))).toBe('Las empanadas, lo mejor');
    primera.destroy();

    const segunda = TestBed.createComponent(ComentariosComponent);
    segunda.detectChanges();
    expect(segunda.componentInstance.formulario.getRawValue().comentario).toBe('Las empanadas, lo mejor');
  });

  it('cada ciudad tiene su borrador: al cambiar de ciudad muestra el de la nueva', () => {
    const ciudad$ = new BehaviorSubject({ nombre: 'Salta' });
    const fixture = crear(ciudad$);
    fixture.componentInstance.formulario.setValue({ comentario: 'Texto de Salta' });

    ciudad$.next({ nombre: 'Jujuy' });
    expect(fixture.componentInstance.formulario.getRawValue().comentario).toBe('');
    ciudad$.next({ nombre: 'Salta' });
    expect(fixture.componentInstance.formulario.getRawValue().comentario).toBe('Texto de Salta');
  });

  it('al publicar o al cancelar, el borrador se borra', () => {
    const fixture = crear(new BehaviorSubject({ nombre: 'Salta' }));
    fixture.componentInstance.formulario.setValue({ comentario: 'Hermosa ciudad' });
    fixture.componentInstance.agregarComentarioDb();
    expect(sessionStorage.getItem(clave('ar', 'Salta'))).toBeNull();

    fixture.componentInstance.formulario.setValue({ comentario: 'Otro texto' });
    expect(sessionStorage.getItem(clave('ar', 'Salta'))).toBe('Otro texto');
    fixture.componentInstance.cancelar();
    expect(sessionStorage.getItem(clave('ar', 'Salta'))).toBeNull();
  });
});
