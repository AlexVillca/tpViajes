import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { ListaComponent } from './lista.component';
import { UsuariosService } from '../../../core/service/usuarios.service';
import { IdUsuarioService } from '../../../core/service/id-usuario.service';
import { PaisesService } from '../../../core/service/paises.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { Pais } from '../../../models/interface/pais.interface';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ListaComponent - una lista de favoritos', () => {
  const argentina: Pais = { id: 'ar', nombre: 'Argentina', codigo: 'AR', visible: true, ciudades: [{ nombre: 'Córdoba', atracciones: [] }] };
  let fixture: ComponentFixture<ListaComponent>;
  let router: Router;
  let usuarios: jasmine.SpyObj<UsuariosService>;
  let sesion$: BehaviorSubject<string | null>;
  let parametros$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    sesion$ = new BehaviorSubject<string | null>('cuenta-1');
    parametros$ = new BehaviorSubject(convertToParamMap({ idLista: 'l1' }));
    usuarios = jasmine.createSpyObj('UsuariosService', ['obtenerListaFav', 'obtenerListasFav', 'actualizarListasFavoritos']);
    usuarios.obtenerListaFav.and.returnValue(of({ idLista: 'l1', nombreLista: 'Verano', listaCiudades: [{ codigoPais: 'AR', nombre: 'Córdoba' }] }));
    TestBed.configureTestingModule({
      imports: [ListaComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: parametros$ } },
        { provide: UsuariosService, useValue: usuarios },
        { provide: IdUsuarioService, useValue: { id$: sesion$ } },
        { provide: PaisesService, useValue: { getPaises: () => of([argentina]) } },
        { provide: FeedbackService, useValue: jasmine.createSpyObj('FeedbackService', ['success', 'error']) }]
    });
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(ListaComponent);
    fixture.detectChanges();
  });

  const tarjeta = (): HTMLElement => fixture.nativeElement.querySelector('app-card');

  it('la tarjeta de una ciudad se puede abrir con el teclado (Enter o Espacio)', () => {
    expect(tarjeta().getAttribute('role')).toBe('button');
    expect(tarjeta().getAttribute('tabindex')).toBe('0');
    expect(tarjeta().getAttribute('aria-label')).toBe('Abrir Córdoba');
    tarjeta().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    tarjeta().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(router.navigate).toHaveBeenCalledWith(['/ciudad', 'ar', 'Córdoba']);
    expect(router.navigate).toHaveBeenCalledTimes(2);
  });

  it('Enter sobre el botón de borrar no abre la ciudad', () => {
    const borrar: HTMLButtonElement = tarjeta().querySelector('button')!;
    borrar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('arriba tiene la flecha "Mis listas" que lleva siempre a /favoritos y ya no hay botón Volver abajo', () => {
    const enlace: HTMLAnchorElement = fixture.nativeElement.querySelector('main a[href="/favoritos"]');
    expect(enlace?.textContent).toContain('Mis listas');
    const textos = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('main button')).map(b => b.textContent?.trim());
    expect(textos).not.toContain('Volver');
  });

  it('quitar una ciudad pide confirmación y dice cuál es; cancelar no cambia nada', () => {
    const borrar: HTMLButtonElement = tarjeta().querySelector('button')!;
    expect(borrar.getAttribute('aria-label')).toBe('Quitar Córdoba de la lista');

    borrar.click();
    fixture.detectChanges();
    const dialogo: HTMLElement = fixture.nativeElement.querySelector('[role="alertdialog"]');
    expect(dialogo?.textContent).toContain('¿Querés quitar Córdoba de la lista Verano?');

    const cancelar = Array.from<HTMLButtonElement>(dialogo.querySelectorAll('button')).find(b => b.textContent?.includes('Cancelar'))!;
    cancelar.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alertdialog"]')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('app-card').length).toBe(1);
    expect(usuarios.obtenerListasFav).not.toHaveBeenCalled();
  });

  it('al confirmar, la ciudad sale de la lista y se guarda', () => {
    usuarios.obtenerListasFav.and.returnValue(of([{ idLista: 'l1', nombreLista: 'Verano', listaCiudades: [{ codigoPais: 'AR', nombre: 'Córdoba' }] }]));
    usuarios.actualizarListasFavoritos.and.callFake((_id, listas) => of(listas));
    tarjeta().querySelector('button')!.click();
    fixture.detectChanges();

    const dialogo: HTMLElement = fixture.nativeElement.querySelector('[role="alertdialog"]');
    Array.from<HTMLButtonElement>(dialogo.querySelectorAll('button')).find(b => b.textContent?.includes('Confirmar'))!.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('app-card').length).toBe(0);
    expect(usuarios.actualizarListasFavoritos).toHaveBeenCalledTimes(1);
    const [, listas] = usuarios.actualizarListasFavoritos.calls.mostRecent().args;
    expect(listas[0].listaCiudades).toEqual([]);
  });

  it('deja de escuchar la sesión de la lista anterior y de todas al salir', () => {
    parametros$.next(convertToParamMap({ idLista: 'l2' }));
    expect(usuarios.obtenerListaFav.calls.allArgs()).toEqual([['cuenta-1', 'l1'], ['cuenta-1', 'l2']]);
    sesion$.next('cuenta-1');
    expect(usuarios.obtenerListaFav).toHaveBeenCalledTimes(3);
    fixture.destroy();
    sesion$.next('cuenta-1');
    expect(usuarios.obtenerListaFav).toHaveBeenCalledTimes(3);
    expect(sesion$.observed).toBeFalse();
  });
});
