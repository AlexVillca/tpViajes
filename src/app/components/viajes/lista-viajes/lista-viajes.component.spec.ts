import { esViajeNuevo, olvidarViajeNuevo } from '../../../core/utils/viaje-nuevo.util';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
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
});
