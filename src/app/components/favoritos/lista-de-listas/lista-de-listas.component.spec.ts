import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { ListaDeListasComponent } from './lista-de-listas.component';
import { UsuariosService } from '../../../core/service/usuarios.service';
import { IdUsuarioService } from '../../../core/service/id-usuario.service';
import { PaisesService } from '../../../core/service/paises.service';
import { ValoracionesService } from '../../../core/service/valoraciones.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ListaDeListasComponent - video decorativo', () => {
  let fixture: ComponentFixture<ListaDeListasComponent>;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ListaDeListasComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: IdUsuarioService, useValue: { id$: of('usuario') } },
        { provide: UsuariosService, useValue: {
          obtenerListasFav: () => of([{ idLista: 'viaje', nombreLista: 'Viaje', listaCiudades: [] }])
        } },
        { provide: PaisesService, useValue: { getPaises: () => of([]) } },
        // "Te puede gustar" (debajo de las listas) pide las valoraciones.
        { provide: ValoracionesService, useValue: { getMias: () => of([]) } }
      ]
    }).compileComponents();
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(ListaDeListasComponent);
  });

  afterEach(() => fixture.destroy());

  function comprobarContenidoVisible(): void {
    const main: HTMLElement = fixture.nativeElement.querySelector('main');
    expect(main).not.toBeNull();
    expect(getComputedStyle(main).opacity).toBe('1');
    expect(getComputedStyle(main).visibility).toBe('visible');
    expect(main.textContent).toContain('Mis listas favoritas');
    expect(main.querySelector('app-card')).not.toBeNull();
    expect(main.classList.contains('opacity-0')).toBeFalse();
  }

  it('muestra el contenido en el primer render sin esperar eventos del video', () => {
    fixture.detectChanges();
    comprobarContenidoVisible();
    expect(fixture.nativeElement.querySelector('video')).toBeNull();
  });

  it('mantiene las listas y los controles interactivos sin video local', () => {
    fixture.detectChanges();
    comprobarContenidoVisible();
    expect(fixture.nativeElement.querySelector('video')).toBeNull();
    const card: HTMLElement = fixture.nativeElement.querySelector('app-card');
    card.click();
    expect(router.navigate).toHaveBeenCalledWith(['/listaCiudadesComp', 'viaje']);
    card.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    expect(router.navigate).toHaveBeenCalledTimes(2);
  });
});

describe('ListaDeListasComponent - suscripción a la sesión', () => {
  it('al salir de la página deja de escuchar la sesión: un cambio de sesión ya no vuelve a pedir las listas', () => {
    const sesion$ = new BehaviorSubject<string | null>('usuario');
    const obtenerListasFav = jasmine.createSpy('obtenerListasFav').and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [ListaDeListasComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: IdUsuarioService, useValue: { id$: sesion$ } },
        { provide: UsuariosService, useValue: { obtenerListasFav } },
        { provide: PaisesService, useValue: { getPaises: () => of([]) } },
        { provide: ValoracionesService, useValue: { getMias: () => of([]) } }]
    });
    const fixture = TestBed.createComponent(ListaDeListasComponent);
    fixture.detectChanges();
    expect(obtenerListasFav).toHaveBeenCalledTimes(1);
    fixture.destroy();
    sesion$.next('usuario');
    expect(obtenerListasFav).toHaveBeenCalledTimes(1);
    expect(sesion$.observed).toBeFalse();
  });
});

describe('ListaDeListasComponent - sin botón Volver', () => {
  it('no tiene botón "Volver": se llega a otras secciones desde el navbar', async () => {
    await TestBed.configureTestingModule({
      imports: [ListaDeListasComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: IdUsuarioService, useValue: { id$: of('usuario') } },
        { provide: UsuariosService, useValue: { obtenerListasFav: () => of([]) } },
        { provide: PaisesService, useValue: { getPaises: () => of([]) } },
        { provide: ValoracionesService, useValue: { getMias: () => of([]) } }]
    }).compileComponents();
    const fixture = TestBed.createComponent(ListaDeListasComponent);
    fixture.detectChanges();
    const textos = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('main button')).map(b => b.textContent?.trim());
    expect(textos).not.toContain('Volver');
  });
});
