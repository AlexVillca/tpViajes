import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { FeedbackService } from '../../../../core/service/feedback.service';
import { ComentariosListComponent } from './comentarios-list.component';
import { ComentariosService } from '../../../../core/service/comentarios.service';
import { CiudadDataService } from '../../../../core/service/ciudad-data.service';
import { PaisDataService } from '../../../../core/service/pais-data.service';
import { IdUsuarioService } from '../../../../core/service/id-usuario.service';
import { Comentario } from '../../../../models/interface/pais.interface';
import { proveerTraducciones } from '../../../../core/i18n/traducciones.providers';

describe('ComentariosListComponent - paginación', () => {
  const comentarios: Comentario[] = Array.from({ length: 12 }, (_, i) => ({
    id: String(i + 1), mensaje: `Comentario ${i + 1}`, ciudad: 'Fez', paisId: 'ma', usuarioId: '9', usuario: 'otra'
  }));

  function crear(lista: Comentario[] = comentarios) {
    TestBed.configureTestingModule({
      imports: [ComentariosListComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { getComentarios: () => of(lista) } },
        { provide: CiudadDataService, useValue: { ciudad$: new BehaviorSubject({ nombre: 'Fez' }) } },
        { provide: PaisDataService, useValue: { pais$: new BehaviorSubject({ id: 'ma', nombre: 'Marruecos' }) } },
        { provide: IdUsuarioService, useValue: { id$: of(null) } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosListComponent);
    fixture.detectChanges();
    return fixture;
  }

  const textos = (el: HTMLElement) => Array.from(el.querySelectorAll('li')).map(li => li.textContent?.trim());

  it('muestra 5 comentarios por página, del más nuevo al más viejo', () => {
    const fixture = crear();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelectorAll('li').length).toBe(5);
    expect(textos(el)[0]).toContain('Comentario 12');
    expect(el.querySelector('nav')?.textContent).toContain('Página 1 de 3');

    fixture.componentInstance.paginaSiguiente();
    fixture.componentInstance.paginaSiguiente();
    fixture.detectChanges();
    expect(el.querySelectorAll('li').length).toBe(2);
    expect(textos(el)).toEqual([jasmine.stringContaining('Comentario 2'), jasmine.stringContaining('Comentario 1')]);
  });

  it('vuelve a la primera página al publicar un comentario nuevo', () => {
    const fixture = crear();
    const componente = fixture.componentInstance;
    componente.paginaSiguiente();

    componente.agregarComentarioDb({ id: '13', mensaje: 'Recién publicado', ciudad: 'Fez', usuarioId: '9', usuario: 'otra' });
    fixture.detectChanges();

    expect(componente.paginaActual).toBe(1);
    expect(textos(fixture.nativeElement)[0]).toContain('Recién publicado');
  });

  it('no muestra la paginación cuando entran en una sola página', () => {
    const fixture = crear(comentarios.slice(0, 5));
    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
  });
});

describe('ComentariosListComponent - comentarios por país', () => {
  it('pide los comentarios del país y la ciudad que se ven, y los vuelve a pedir al cambiar de ciudad', () => {
    const ciudad$ = new BehaviorSubject({ nombre: 'Córdoba' });
    const pais$ = new BehaviorSubject({ id: 'ar', nombre: 'Argentina' });
    const getComentarios = jasmine.createSpy('getComentarios').and.callFake((paisId: string, ciudad: string) =>
      of([{ id: '1', mensaje: `De ${ciudad} (${paisId})`, ciudad, paisId, usuarioId: '9', usuario: 'otra' }]));

    TestBed.configureTestingModule({
      imports: [ComentariosListComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { getComentarios } },
        { provide: CiudadDataService, useValue: { ciudad$ } },
        { provide: PaisDataService, useValue: { pais$ } },
        { provide: IdUsuarioService, useValue: { id$: of(null) } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosListComponent);
    fixture.detectChanges();

    expect(getComentarios).toHaveBeenCalledOnceWith('ar', 'Córdoba');
    expect(fixture.nativeElement.textContent).toContain('De Córdoba (ar)');

    // Otra Córdoba, en otro país: se piden los comentarios de esa, no se mezclan con los anteriores.
    pais$.next({ id: 'es', nombre: 'España' });
    fixture.detectChanges();

    expect(getComentarios).toHaveBeenCalledWith('es', 'Córdoba');
    expect(fixture.nativeElement.textContent).toContain('De Córdoba (es)');
    expect(fixture.nativeElement.textContent).not.toContain('De Córdoba (ar)');
  });
});

describe('ComentariosListComponent - reportar comentarios', () => {
  const comentarios: Comentario[] = [
    { id: 'propio', mensaje: 'Mi comentario', ciudad: 'Fez', paisId: 'ma', usuarioId: '1', usuario: 'yo' },
    { id: 'ajeno', mensaje: 'Comentario de otra persona', ciudad: 'Fez', paisId: 'ma', usuarioId: '9', usuario: 'otra' }
  ];

  function crear(reportarComentario: jasmine.Spy, id: string | null = '1') {
    const feedback = jasmine.createSpyObj('FeedbackService', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [ComentariosListComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { getComentarios: () => of(comentarios), reportarComentario } },
        { provide: CiudadDataService, useValue: { ciudad$: new BehaviorSubject({ nombre: 'Fez' }) } },
        { provide: PaisDataService, useValue: { pais$: new BehaviorSubject({ id: 'ma', nombre: 'Marruecos' }) } },
        { provide: IdUsuarioService, useValue: { id$: of(id) } },
        { provide: FeedbackService, useValue: feedback },
        // Con la sesión iniciada también se dibuja el formulario para comentar, que usa HttpClient.
        provideHttpClient(), provideHttpClientTesting()
      ]
    });
    const fixture = TestBed.createComponent(ComentariosListComponent);
    fixture.detectChanges();
    return { fixture, feedback };
  }

  /** Los botones de los tres puntos: hay uno por cada comentario ajeno (con la sesión iniciada). */
  const botonesMenu = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]'));

  /** Los tres puntos del comentario de otra persona (el de tu comentario también tiene menú, pero con Editar y Eliminar). */
  const menuAjeno = (el: HTMLElement) => botonesMenu(el).find(b => b.getAttribute('aria-label')!.includes('otra'))!;

  /** La opción "Reportar" del menú que está abierto (null si no hay ninguno abierto). */
  const opcionReportar = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('[role="menuitem"]');

  it('los tres puntos aparecen con la sesión iniciada: uno por comentario ajeno (Reportar) y uno en el tuyo (Editar y Eliminar)', () => {
    const { fixture } = crear(jasmine.createSpy());
    const botones = botonesMenu(fixture.nativeElement);
    expect(botones.map(x => x.getAttribute('aria-label'))).toEqual(['Opciones del comentario de yo', 'Opciones del comentario de otra']);
    expect(opcionReportar(fixture.nativeElement)).toBeNull('el menú empieza cerrado');

    TestBed.resetTestingModule();
    const sinSesion = crear(jasmine.createSpy(), null);
    expect(botonesMenu(sinSesion.fixture.nativeElement).length).toBe(0);
  });

  it('desde el menú pide confirmación, manda el reporte y la opción pasa a "Reportado"', () => {
    const reportar = jasmine.createSpy('reportarComentario').and.returnValue(of(undefined));
    const { fixture, feedback } = crear(reportar);
    menuAjeno(fixture.nativeElement).click();
    fixture.detectChanges();
    const opcion = opcionReportar(fixture.nativeElement)!;
    expect(opcion.getAttribute('aria-label')).toBe('Reportar el comentario de otra');
    opcion.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.comentarioAReportar?.id).toBe('ajeno');
    expect(opcionReportar(fixture.nativeElement)).toBeNull('el menú se cierra al elegir la opción');
    expect(reportar).not.toHaveBeenCalled();

    fixture.componentInstance.confirmarReportar();
    fixture.detectChanges();
    expect(reportar).toHaveBeenCalledWith('ajeno');
    expect(feedback.success).toHaveBeenCalledWith('comentarios.reportado');

    menuAjeno(fixture.nativeElement).click();
    fixture.detectChanges();
    const reportada = opcionReportar(fixture.nativeElement)!;
    expect(reportada.textContent?.trim()).toBe('Reportado');
    expect(reportada.disabled).toBeTrue();
  });

  it('el menú de los tres puntos se cierra al hacer clic afuera', () => {
    const { fixture } = crear(jasmine.createSpy());
    menuAjeno(fixture.nativeElement).click();
    fixture.detectChanges();
    expect(opcionReportar(fixture.nativeElement)).not.toBeNull();

    document.body.click();
    fixture.detectChanges();
    expect(opcionReportar(fixture.nativeElement)).toBeNull();
  });

  it('si ya lo había reportado antes, avisa y también lo marca como reportado', () => {
    const reportar = jasmine.createSpy('reportarComentario').and.returnValue(throwError(() => new Error('comentarios.yaReportado')));
    const { fixture, feedback } = crear(reportar);
    fixture.componentInstance.pedirReportar(comentarios[1]);
    fixture.componentInstance.confirmarReportar();
    expect(feedback.error).toHaveBeenCalledWith('comentarios.yaReportado');
    expect(fixture.componentInstance.reportados.has('ajeno')).toBeTrue();
  });

  it('no deja reportar el comentario propio', () => {
    const { fixture } = crear(jasmine.createSpy());
    fixture.componentInstance.pedirReportar(comentarios[0]);
    expect(fixture.componentInstance.comentarioAReportar).toBeNull();
  });
});

describe('ComentariosListComponent - fecha del comentario', () => {
  it('muestra la fecha de publicación (día, mes y año) al lado del nombre', () => {
    const getComentarios = jasmine.createSpy('getComentarios').and.returnValue(
      of([{ id: '1', mensaje: 'Linda ciudad', ciudad: 'Córdoba', paisId: 'ar', usuarioId: '9', usuario: 'otra', fecha: '2026-11-29T15:00:00.000Z' }]));

    TestBed.configureTestingModule({
      imports: [ComentariosListComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { getComentarios } },
        { provide: CiudadDataService, useValue: { ciudad$: new BehaviorSubject({ nombre: 'Córdoba' }) } },
        { provide: PaisDataService, useValue: { pais$: new BehaviorSubject({ id: 'ar', nombre: 'Argentina' }) } },
        { provide: IdUsuarioService, useValue: { id$: of(null) } }
      ]
    });
    const fixture = TestBed.createComponent(ComentariosListComponent);
    fixture.detectChanges();

    const texto = fixture.nativeElement.textContent;
    expect(texto).toContain('otra');
    expect(texto).toContain('29 de noviembre de 2026');
  });
});

describe('ComentariosListComponent - un comentario por ciudad', () => {
  const comentarios: Comentario[] = [
    { id: 'ajeno', mensaje: 'Comentario de otra persona', ciudad: 'Fez', paisId: 'ma', usuarioId: '9', usuario: 'otra' },
    { id: 'propio', mensaje: 'Mi comentario', ciudad: 'Fez', paisId: 'ma', usuarioId: '1', usuario: 'yo' }
  ];

  function crear(lista: Comentario[], deleteComentario = jasmine.createSpy('deleteComentario').and.returnValue(of(void 0))) {
    TestBed.configureTestingModule({
      imports: [ComentariosListComponent],
      providers: [proveerTraducciones(),
        { provide: ComentariosService, useValue: { getComentarios: () => of(lista), deleteComentario } },
        { provide: CiudadDataService, useValue: { ciudad$: new BehaviorSubject({ nombre: 'Fez' }) } },
        { provide: PaisDataService, useValue: { pais$: new BehaviorSubject({ id: 'ma', nombre: 'Marruecos' }) } },
        { provide: IdUsuarioService, useValue: { id$: of('1') } },
        { provide: FeedbackService, useValue: jasmine.createSpyObj('FeedbackService', ['success', 'error']) },
        provideHttpClient(), provideHttpClientTesting()
      ]
    });
    const fixture = TestBed.createComponent(ComentariosListComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('si ya comentaste, en lugar del formulario aparece tu comentario arriba y los de los demás debajo', () => {
    const fixture = crear(comentarios);
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('app-comentarios')).toBeNull();
    expect(el.textContent).toContain('Tu comentario');

    const textos = el.textContent ?? '';
    expect(textos.indexOf('Mi comentario')).toBeGreaterThan(-1);
    expect(textos.indexOf('Mi comentario')).toBeLessThan(textos.indexOf('Comentario de otra persona'));
  });

  it('si todavía no comentaste, se ve el formulario y no aparece "Tu comentario"', () => {
    const fixture = crear([comentarios[0]]);
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('app-comentarios')).not.toBeNull();
    expect(el.textContent).not.toContain('Tu comentario');
  });

  it('al eliminar tu comentario vuelve a aparecer el formulario', () => {
    const fixture = crear(comentarios);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('app-comentarios')).toBeNull();

    fixture.componentInstance.pedirEliminar(comentarios[1]);
    fixture.componentInstance.confirmarEliminar();
    fixture.detectChanges();

    expect(el.querySelector('app-comentarios')).not.toBeNull();
    expect(el.textContent).not.toContain('Mi comentario');
  });

  it('Editar y Eliminar están en el menú de los tres puntos de tu comentario, no como botones sueltos', () => {
    const fixture = crear(comentarios);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.justify-end')).toBeNull('sin editar no hay botones sueltos');
    const propio = el.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    expect(propio).not.toBeNull();
    propio.click();
    fixture.detectChanges();
    const opciones = Array.from(el.querySelectorAll('[role="menuitem"]')).map(o => o.textContent!.trim());
    expect(opciones).toEqual(['Editar', 'Eliminar']);
  });

  it('"Editar" del menú pasa a edición (y esconde los tres puntos) y "Eliminar" pide confirmar', () => {
    const fixture = crear(comentarios);
    const c = fixture.componentInstance;
    c.editarDesdeMenu(comentarios[1]);
    fixture.detectChanges();
    expect(c.comentarioEnEdicionId).toBe(comentarios[1].id!);
    expect(c.tieneMenu(comentarios[1])).toBeFalse();
    c.cancelarEdicion();
    c.eliminarDesdeMenu(comentarios[1]);
    expect(c.comentarioAEliminar).toBeTruthy();
  });

  it('los botones Guardar y Cancelar de la edición quedan a la derecha', () => {
    const fixture = crear(comentarios);
    fixture.componentInstance.iniciarEdicion(comentarios[1]);
    fixture.detectChanges();

    const botones = fixture.nativeElement.querySelector('.justify-end');
    expect(botones).not.toBeNull();
    expect(botones.textContent).toContain('Guardar');
    expect(botones.textContent).toContain('Cancelar');
  });
});
