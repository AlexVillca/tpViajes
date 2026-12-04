import { ComponentFixture, TestBed } from '@angular/core/testing';
import * as L from 'leaflet';
import { MapaRecorridoComponent } from './mapa-recorrido.component';

describe('MapaRecorridoComponent', () => {
  let fixture: ComponentFixture<MapaRecorridoComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MapaRecorridoComponent] });
    fixture = TestBed.createComponent(MapaRecorridoComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('la rueda del mouse hace zoom, igual que en los otros mapas', () => {
    const mapa = (fixture.componentInstance as unknown as { map: L.Map }).map;
    expect(mapa.scrollWheelZoom.enabled()).toBeTrue();
  });

  it('al dar la vuelta al planisferio vuelve a la copia donde están los pines (worldCopyJump)', () => {
    const mapa = (fixture.componentInstance as unknown as { map: L.Map }).map;
    expect(mapa.options.worldCopyJump).toBeTrue();
  });

  it('pone un pin numerado por parada, en orden, y una línea que las une; al cambiar el día se redibuja', () => {
    const pines = () => Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.pin-atraccion')).map(p => p.textContent?.trim());
    // Como en la página: las paradas llegan antes de que se dibuje el mapa.
    fixture.destroy();
    fixture.nativeElement.remove();
    fixture = TestBed.createComponent(MapaRecorridoComponent);
    fixture.componentRef.setInput('paradas', [
      { numero: 1, nombre: 'Obelisco', latitud: -34.6037, longitud: -58.3816 },
      { numero: 2, nombre: 'Caminito', latitud: -34.6394, longitud: -58.3627 },
      { numero: 3, nombre: 'Recoleta', latitud: -34.5875, longitud: -58.3936 }
    ]);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    expect(pines()).toEqual(['1', '2', '3']);
    expect(fixture.nativeElement.querySelectorAll('.leaflet-overlay-pane path').length).toBe(2);

    fixture.componentRef.setInput('paradas', [{ numero: 1, nombre: 'Cabildo', latitud: -34.6088, longitud: -58.3740 }]);
    fixture.detectChanges();
    expect(pines()).toEqual(['1']);
    expect(fixture.nativeElement.querySelectorAll('.leaflet-overlay-pane path').length).toBe(0);
  });
});
