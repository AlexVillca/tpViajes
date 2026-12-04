import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { ClimaCiudadComponent } from './clima-ciudad.component';
import { ClimaActual, ClimaService } from '../../../core/service/clima.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ClimaCiudadComponent - cambio de ciudad', () => {
  const clima = (ciudad: string): ClimaActual => ({
    ciudad, temperatura: 20, humedad: 50, viento: 10, claveDescripcion: 'c0', emoji: '☀️', pronostico: []
  });

  it('si cambia la ciudad sin salir de la página, pide el clima de la nueva y descarta la respuesta de la anterior', () => {
    const tardio = new Subject<ClimaActual>();
    const servicio = jasmine.createSpyObj('ClimaService', ['getClima']);
    servicio.getClima.and.returnValues(tardio, of(clima('Rosario')));
    TestBed.configureTestingModule({
      imports: [ClimaCiudadComponent],
      providers: [proveerTraducciones(), { provide: ClimaService, useValue: servicio }]
    });
    const fixture = TestBed.createComponent(ClimaCiudadComponent);
    fixture.componentRef.setInput('ciudad', 'Córdoba');
    fixture.componentRef.setInput('codigoPais', 'AR');
    fixture.detectChanges();

    fixture.componentRef.setInput('ciudad', 'Rosario');
    fixture.detectChanges();

    expect(servicio.getClima.calls.allArgs()).toEqual([['Córdoba', 'AR'], ['Rosario', 'AR']]);
    tardio.next(clima('Córdoba'));
    expect(fixture.componentInstance.clima?.ciudad).toBe('Rosario');
    fixture.destroy();
  });

  it('si el clima no se puede consultar, avisa con un mensaje en lugar de quedar cargando', () => {
    const servicio = jasmine.createSpyObj('ClimaService', ['getClima']);
    servicio.getClima.and.returnValue(throwError(() => new Error('mensajes.sinConexion')));
    TestBed.configureTestingModule({
      imports: [ClimaCiudadComponent],
      providers: [proveerTraducciones(), { provide: ClimaService, useValue: servicio }]
    });
    const fixture = TestBed.createComponent(ClimaCiudadComponent);
    fixture.componentRef.setInput('ciudad', 'Córdoba');
    fixture.componentRef.setInput('codigoPais', 'AR');
    fixture.detectChanges();

    const aviso: HTMLElement | null = fixture.nativeElement.querySelector('[role="alert"]');
    expect(aviso).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role="status"]')).toBeNull();
    expect(fixture.componentInstance.clima).toBeFalsy();
  });
});
