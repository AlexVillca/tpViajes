import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { desfaseEn, InfoPaisComponent, textoDesfase } from './info-pais.component';
import { PaisInfo, RestCountriesService } from '../../../core/service/rest-countries.service';
import { ClimaService } from '../../../core/service/clima.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('InfoPaisComponent - hora local y cambio de país', () => {
  describe('desfase de una zona horaria', () => {
    it('incluye el horario de verano: Madrid está a +1 en enero y a +2 en julio', () => {
      expect(desfaseEn('Europe/Madrid', new Date('2026-01-15T12:00:00Z'))).toBe(60);
      expect(desfaseEn('Europe/Madrid', new Date('2026-07-15T12:00:00Z'))).toBe(120);
    });

    it('respeta las medias horas y los cuartos de hora', () => {
      expect(desfaseEn('Asia/Kolkata', new Date('2026-07-15T12:00:00Z'))).toBe(330);
      expect(desfaseEn('Asia/Kathmandu', new Date('2026-07-15T12:00:00Z'))).toBe(345);
      expect(desfaseEn('America/Argentina/Buenos_Aires', new Date('2026-07-15T12:00:00Z'))).toBe(-180);
    });

    it('con una zona que el navegador no conoce devuelve null', () => {
      expect(desfaseEn('Marte/Olympus_Mons', new Date())).toBeNull();
    });

    it('arma el texto del desfase', () => {
      expect(textoDesfase(-180)).toBe('UTC-03:00');
      expect(textoDesfase(345)).toBe('UTC+05:45');
      expect(textoDesfase(0)).toBe('UTC');
    });
  });

  describe('componente', () => {
    let fixture: ComponentFixture<InfoPaisComponent>;
    let rest: jasmine.SpyObj<RestCountriesService>;
    let clima: jasmine.SpyObj<ClimaService>;
    const info = (capital: string, zonas: string[]): PaisInfo => ({
      banderaUrl: '', banderaAlt: '', capital, poblacion: 1, region: 'Americas', subregion: 'South America', area: 1,
      idiomas: [], monedas: [], zonasHorarias: zonas, limitrofes: [], limitrofesEn: []
    });

    beforeEach(() => {
      rest = jasmine.createSpyObj('RestCountriesService', ['getInfoPais']);
      clima = jasmine.createSpyObj('ClimaService', ['zonaHorariaDe']);
      TestBed.configureTestingModule({
        imports: [InfoPaisComponent],
        providers: [proveerTraducciones(), { provide: RestCountriesService, useValue: rest }, { provide: ClimaService, useValue: clima }]
      });
      fixture = TestBed.createComponent(InfoPaisComponent);
    });

    afterEach(() => fixture.destroy());

    it('usa la zona real de la capital y lo dice en el título', () => {
      rest.getInfoPais.and.returnValue(of(info('Washington, D.C.', ['UTC-12:00', 'UTC-05:00'])));
      clima.zonaHorariaDe.and.returnValue(of('America/New_York'));
      fixture.componentRef.setInput('codigo', 'US');
      fixture.detectChanges();
      expect(clima.zonaHorariaDe).toHaveBeenCalledOnceWith('Washington, D.C.', 'US');
      const esperado = textoDesfase(desfaseEn('America/New_York', new Date())!);
      expect(fixture.componentInstance.zonaActual).toBe(esperado, 'no la primera zona de la lista (UTC-12:00)');
      expect(fixture.nativeElement.textContent).toContain('Hora en Washington, D.C.');
    });

    it('si no encuentra la zona de la capital, usa el desfase fijo de REST Countries', () => {
      rest.getInfoPais.and.returnValue(of(info('Montevideo', ['UTC-03:00'])));
      clima.zonaHorariaDe.and.returnValue(of(null));
      fixture.componentRef.setInput('codigo', 'UY');
      fixture.detectChanges();
      expect(fixture.componentInstance.zonaActual).toBe('UTC-03:00');
      expect(fixture.nativeElement.textContent).toContain('Hora local');
    });

    it('si cambia el país sin salir de la página, vuelve a cargar y descarta el pedido anterior', () => {
      const tardio = new Subject<PaisInfo>();
      rest.getInfoPais.and.returnValues(tardio, of(info('Santiago', ['UTC-04:00'])));
      clima.zonaHorariaDe.and.returnValue(of('America/Santiago'));
      fixture.componentRef.setInput('codigo', 'AR');
      fixture.detectChanges();
      fixture.componentRef.setInput('codigo', 'CL');
      fixture.detectChanges();
      expect(rest.getInfoPais.calls.allArgs()).toEqual([['AR'], ['CL']]);
      tardio.next(info('Buenos Aires', ['UTC-03:00']));
      expect(fixture.componentInstance.info?.capital).toBe('Santiago', 'la respuesta tardía de Argentina no pisa a Chile');
    });
  });
});
