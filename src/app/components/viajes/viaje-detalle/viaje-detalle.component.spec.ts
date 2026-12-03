import { marcarViajeNuevo, olvidarViajeNuevo, esViajeNuevo } from '../../../core/utils/viaje-nuevo.util';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ViajeDetalleComponent } from './viaje-detalle.component';
import { ViajesService, Viaje } from '../../../core/service/viajes.service';
import { PaisesService } from '../../../core/service/paises.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ViajeDetalleComponent - Listo y Cancelar', () => {
  let fixture: ComponentFixture<ViajeDetalleComponent>;
  let viajes: jasmine.SpyObj<ViajesService>;
  let router: Router;
  let feedback: jasmine.SpyObj<FeedbackService>;

  const armar = (viaje: Viaje, nuevo: boolean): void => {
    if (nuevo) marcarViajeNuevo(viaje.id); else olvidarViajeNuevo();
    viajes.getViaje.and.returnValue(of(viaje));
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(ViajeDetalleComponent);
    fixture.detectChanges();
  };
  const botones = (): string[] => Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('button')).map(b => b.textContent?.trim() ?? '');
  const apretar = (texto: string): void => {
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('button')).find(b => b.textContent?.trim() === texto)?.click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    viajes = jasmine.createSpyObj<ViajesService>('ViajesService', ['getViaje', 'guardarViaje', 'borrarViaje']);
    viajes.borrarViaje.and.returnValue(of(undefined));
    viajes.guardarViaje.and.returnValue(of({ id: 'v1', nombre: 'x', dias: [] }));
    feedback = jasmine.createSpyObj<FeedbackService>('FeedbackService', ['error', 'success']);
    TestBed.configureTestingModule({
      imports: [ViajeDetalleComponent],
      providers: [
        proveerTraducciones(),
        { provide: ViajesService, useValue: viajes },
        { provide: PaisesService, useValue: { getPaises: () => of([]) } },
        provideRouter([]),
        { provide: FeedbackService, useValue: feedback },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'v1' } } } }
      ]
    });
  });

  afterEach(() => olvidarViajeNuevo());

  it('"Listo" vuelve a Mis viajes', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, false);
    apretar('Listo');
    expect(router.navigate).toHaveBeenCalledWith(['/viajes']);
  });

  it('"Cancelar" solo aparece en un viaje recién creado', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, false);
    expect(botones()).not.toContain('Cancelar');
  });

  it('"Cancelar" en un viaje nuevo vacío lo borra enseguida y vuelve a la lista', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, true);
    apretar('Cancelar');
    expect(viajes.borrarViaje).toHaveBeenCalledWith('v1');
    expect(router.navigate).toHaveBeenCalledWith(['/viajes']);
  });

  it('"Cancelar" con atracciones pregunta antes y no borra hasta confirmar', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [{ paisId: 'it', ciudad: 'Roma', nombre: 'Coliseo' }] }] }, true);
    apretar('Cancelar');
    expect(viajes.borrarViaje).not.toHaveBeenCalled();
    expect(fixture.componentInstance.confirmandoDescartar).toBeTrue();
    fixture.componentInstance.descartar();
    expect(viajes.borrarViaje).toHaveBeenCalledWith('v1');
  });

  it('si no se pudo borrar, avisa y se queda en el viaje', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, true);
    viajes.borrarViaje.and.returnValue(throwError(() => new Error('mensajes.borrarViaje')));
    fixture.componentInstance.descartar();
    expect(feedback.error).toHaveBeenCalledWith('mensajes.borrarViaje');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('un viaje descartado no se vuelve a guardar al destruir la página', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, true);
    fixture.componentInstance.estadoGuardado = 'pendiente';
    fixture.componentInstance.descartar();
    fixture.destroy();
    expect(viajes.guardarViaje).not.toHaveBeenCalled();
  });

  it('al salir de la pantalla se olvida la marca (con "Atrás" no vuelve "Cancelar")', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, true);
    expect(esViajeNuevo('v1')).toBeTrue();
    fixture.destroy();
    expect(esViajeNuevo('v1')).toBeFalse();
  });

  it('si el viaje ya no existe (404 al guardar) muestra un mensaje claro, sin "Reintentar", y deja salir', async () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, false);
    viajes.guardarViaje.and.returnValue(throwError(() => new Error('mensajes.recursoNoEncontrado')));
    fixture.componentInstance.reintentar();
    await new Promise(r => setTimeout(r, 1500));
    fixture.detectChanges();
    expect(fixture.componentInstance.viajeBorrado).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('ya no existe');
    expect(botones()).not.toContain('Reintentar');
    expect(await fixture.componentInstance.puedeSalir()).toBeTrue();
  });

  it('"Listo" con el nombre recién escrito lo guarda y espera la respuesta antes de volver a la lista', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, false);
    const componente = fixture.componentInstance;
    componente.nombreEditado = 'Europa 2027';
    viajes.guardarViaje.calls.reset();
    const respuesta = new Subject<Viaje>();
    viajes.guardarViaje.and.returnValue(respuesta);
    apretar('Listo');
    expect(viajes.guardarViaje).toHaveBeenCalledWith('v1', { nombre: 'Europa 2027', dias: [{ atracciones: [] }] });
    expect(router.navigate).not.toHaveBeenCalled();
    respuesta.next({ id: 'v1', nombre: 'Europa 2027', dias: [] });
    expect(router.navigate).toHaveBeenCalledWith(['/viajes']);
  });

  it('"Listo" si el guardado falla se queda en la pantalla y avisa', () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, false);
    fixture.componentInstance.nombreEditado = 'Otro';
    viajes.guardarViaje.and.returnValue(throwError(() => new Error('mensajes.errorServidor')));
    apretar('Listo');
    expect(router.navigate).not.toHaveBeenCalled();
    expect(feedback.error).toHaveBeenCalledWith('mensajes.errorServidor');
  });

  it('al salir por otro camino (menú, "Atrás") con cambios sin guardar, los guarda antes de dejar salir', async () => {
    armar({ id: 'v1', nombre: 'Europa', dias: [{ atracciones: [] }] }, false);
    const componente = fixture.componentInstance;
    componente.nombreEditado = 'Nuevo nombre';
    componente.guardarNombre();
    viajes.guardarViaje.calls.reset();
    expect(await componente.puedeSalir()).toBeTrue();
    expect(viajes.guardarViaje).toHaveBeenCalledWith('v1', { nombre: 'Nuevo nombre', dias: [{ atracciones: [] }] });
    expect(componente.estadoGuardado).toBe('guardado');
  });
});
