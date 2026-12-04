import { ComponentFixture, TestBed } from '@angular/core/testing';
import * as L from 'leaflet';
import { MapaAtraccionesComponent } from './mapa-atracciones.component';
import { Atraccion } from '../../../models/interface/pais.interface';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('MapaAtraccionesComponent - teclado y nombres', () => {
  let fixture: ComponentFixture<MapaAtraccionesComponent>;
  const atracciones: Atraccion[] = [
    { nombre: 'Coliseo', ubicacion: { direccion: '', latitud: 41.89, longitud: 12.49 } },
    { nombre: '<img src=x onerror="window.hackeado=true">', ubicacion: { direccion: '', latitud: 41.9, longitud: 12.48 } },
    { nombre: 'Sin coordenadas', ubicacion: { direccion: 'Algún lado', latitud: null, longitud: null } }
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MapaAtraccionesComponent], providers: [proveerTraducciones()] });
    fixture = TestBed.createComponent(MapaAtraccionesComponent);
    fixture.componentRef.setInput('atracciones', atracciones);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  const pines = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('.pin-atraccion'));

  it('pone un pin por atracción con coordenadas (la que no tiene, no aparece)', () => {
    expect(pines().length).toBe(2);
  });

  it('la rueda del mouse hace zoom, igual que en los otros mapas', () => {
    const mapa = (fixture.componentInstance as unknown as { map: L.Map }).map;
    expect(mapa.scrollWheelZoom.enabled()).toBeTrue();
  });

  it('al dar la vuelta al planisferio vuelve a la copia donde están los pines (worldCopyJump)', () => {
    const mapa = (fixture.componentInstance as unknown as { map: L.Map }).map;
    expect(mapa.options.worldCopyJump).toBeTrue();
  });

  it('si recibe el centro de la ciudad, lo marca aparte de los pines de las atracciones', () => {
    fixture.componentRef.setInput('centro', [41.9, 12.5]);
    fixture.detectChanges();
    const capa = (fixture.componentInstance as unknown as { capa: L.LayerGroup }).capa;
    expect(capa.getLayers().filter(l => l instanceof L.CircleMarker).length).toBe(1);
    expect(pines().length).toBe(2);
  });

  it('Enter o Espacio sobre un pin llevan a su tarjeta, como el clic', () => {
    const elegidos: number[] = [];
    fixture.componentInstance.seleccionar.subscribe((i: number) => elegidos.push(i));
    pines()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    pines()[0].dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    pines()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(elegidos).toEqual([1, 0]);
  });

  it('el nombre del tooltip se muestra como texto, sin ejecutarse', () => {
    const capa = (fixture.componentInstance as unknown as { capa: L.LayerGroup }).capa;
    const marcador = capa.getLayers()[1] as L.Marker;
    marcador.openTooltip();
    const tooltip = document.querySelector('.leaflet-tooltip') as HTMLElement;
    expect(tooltip.querySelector('img')).toBeNull();
    expect(tooltip.textContent).toContain('<img src=x');
    expect((window as unknown as { hackeado?: boolean }).hackeado).toBeUndefined();
  });
});
