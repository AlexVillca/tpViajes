import { esViajeNuevo, olvidarViajeNuevo } from '../../../core/utils/viaje-nuevo.util';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { ListaViajesComponent } from './lista-viajes.component';
import { ViajesService } from '../../../core/service/viajes.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ListaViajesComponent', () => {
  it('al crear un viaje lo abre marcándolo como nuevo (para ofrecer "Cancelar")', () => {
    const router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    const viajes = jasmine.createSpyObj<ViajesService>('ViajesService', ['getViajes', 'crearViaje']);
    viajes.getViajes.and.returnValue(of([]));
    viajes.crearViaje.and.returnValue(of({ id: 'v9', nombre: 'Nuevo', dias: [{ atracciones: [] }] }));
    TestBed.configureTestingModule({
      imports: [ListaViajesComponent],
      providers: [proveerTraducciones(), { provide: ViajesService, useValue: viajes }, { provide: Router, useValue: router }]
    });
    const fixture = TestBed.createComponent(ListaViajesComponent);
    fixture.detectChanges();
    fixture.componentInstance.nombreNuevo = 'Nuevo';
    fixture.componentInstance.crear();
    expect(router.navigate).toHaveBeenCalledWith(['/viajes', 'v9']);
    expect(esViajeNuevo('v9')).toBeTrue();
    olvidarViajeNuevo();
  });

  it('borrar un viaje pide confirmación con su nombre y, al confirmar, lo saca de la lista', () => {
    const viajes = jasmine.createSpyObj<ViajesService>('ViajesService', ['getViajes', 'borrarViaje']);
    viajes.getViajes.and.returnValue(of([{ id: 'v1', nombre: 'Patagonia', dias: [] }, { id: 'v2', nombre: 'Norte', dias: [] }]));
    viajes.borrarViaje.and.returnValue(of(undefined));
    TestBed.configureTestingModule({
      imports: [ListaViajesComponent],
      providers: [proveerTraducciones(), provideRouter([]), { provide: ViajesService, useValue: viajes }]
    });
    const fixture = TestBed.createComponent(ListaViajesComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    el.querySelector<HTMLButtonElement>('button[aria-label="Eliminar el viaje Patagonia"]')!.click();
    fixture.detectChanges();
    const dialogo = el.querySelector('[role="alertdialog"]')!;
    expect(dialogo.textContent).toContain('¿Querés eliminar el viaje Patagonia?');
    expect(viajes.borrarViaje).not.toHaveBeenCalled();

    Array.from(dialogo.querySelectorAll('button')).find(b => b.textContent?.includes('Confirmar'))!.click();
    fixture.detectChanges();
    expect(viajes.borrarViaje).toHaveBeenCalledOnceWith('v1');
    expect(fixture.componentInstance.viajes.map(v => v.nombre)).toEqual(['Norte']);
    expect(el.querySelector('[role="alertdialog"]')).toBeNull();
  });
});
