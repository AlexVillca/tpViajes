import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ConversorMonedaComponent } from './conversor-moneda.component';
import { environment } from '../../../../environments/environment';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ConversorMonedaComponent', () => {
  let fixture: ComponentFixture<ConversorMonedaComponent>;
  let component: ConversorMonedaComponent;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ConversorMonedaComponent, HttpClientTestingModule],
      providers: [proveerTraducciones()]
    });
    fixture = TestBed.createComponent(ConversorMonedaComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('sin moneda no consulta la API y deja monedaDestino en null', () => {
    component.monedaPais = undefined;
    fixture.detectChanges();

    expect(component.monedaDestino).toBeNull();
  });

  it('con una moneda valida extrae el ISO y consulta las tasas', () => {
    component.monedaPais = 'Peso chileno (CLP)';
    fixture.detectChanges();

    const req = httpMock.expectOne(`${environment.currencyApiUrl}/ARS`);
    req.flush({ result: 'success', base_code: 'ARS', time_last_update_utc: 'hoy', rates: { ARS: 1, CLP: 1.05 } });

    expect(component.monedaDestino).toBe('CLP');
    expect(component.tasa).toBe(1.05);
  });

  it('en Argentina no convierte de pesos a pesos: el origen pasa a ser dólares y ARS no figura entre las opciones', () => {
    component.monedaPais = 'Peso argentino (ARS)';
    fixture.detectChanges();

    httpMock.expectOne(`${environment.currencyApiUrl}/USD`)
      .flush({ result: 'success', base_code: 'USD', time_last_update_utc: 'hoy', rates: { USD: 1, ARS: 1000 } });

    expect(component.baseSeleccionada).toBe('USD');
    expect(component.opcionesBase).not.toContain('ARS');
    expect(component.monedaDestino).toBe('ARS');
    expect(component.tasa).toBe(1000);
    const opciones = Array.from(fixture.nativeElement.querySelectorAll('option') as NodeListOf<HTMLOptionElement>).map(o => o.value);
    expect(opciones).not.toContain('ARS');
  });

  it('si cambia el país sin salir de la página, toma la moneda nueva y descarta el pedido anterior', () => {
    fixture.componentRef.setInput('monedaPais', 'Peso argentino (ARS)');
    fixture.detectChanges();
    const anterior = httpMock.expectOne(`${environment.currencyApiUrl}/USD`);

    fixture.componentRef.setInput('monedaPais', 'Peso chileno (CLP)');
    fixture.detectChanges();

    expect(anterior.cancelled).toBeTrue();
    // El origen que quedó elegido (dólares) se mantiene: no vuelve solo a pesos.
    httpMock.expectOne(`${environment.currencyApiUrl}/USD`)
      .flush({ result: 'success', base_code: 'USD', time_last_update_utc: 'hoy', rates: { USD: 1, CLP: 950 } });
    expect(component.monedaDestino).toBe('CLP');
    expect(component.tasa).toBe(950);
  });
});
