import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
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
    history.replaceState(nuevo ? { nuevo: true } : {}, '');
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

  afterEach(() => history.replaceState({}, ''));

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
});
