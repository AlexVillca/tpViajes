import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import * as L from 'leaflet';
import { MiMapaComponent } from './mi-mapa.component';
import { proveerTraducciones } from '../../core/i18n/traducciones.providers';

describe('MiMapaComponent - límites del planisferio', () => {
  let mapa: L.Map;
  let contenedor: HTMLDivElement;
  let destruir: () => void;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MiMapaComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), proveerTraducciones()]
    });
    const fixture = TestBed.createComponent(MiMapaComponent);
    contenedor = document.createElement('div');
    contenedor.style.cssText = 'width:800px;height:400px';
    document.body.appendChild(contenedor);
    const componente = fixture.componentInstance as unknown as {
      contenedorMapa: { nativeElement: HTMLDivElement }; mapa: L.Map; crearMapa: (c: unknown) => void;
    };
    componente.contenedorMapa = { nativeElement: contenedor };
    componente.crearMapa({ type: 'FeatureCollection', features: [] });
    mapa = componente.mapa;
    destruir = () => { fixture.destroy(); contenedor.remove(); };   // el componente quita el mapa al destruirse
  });

  afterEach(() => destruir());

  it('no deja arrastrar el mapa fuera del planisferio (queda contra el borde, sin zonas negras)', () => {
    mapa.setView([0, 400], 3, { animate: false });
    expect(mapa.getCenter().lng).toBeLessThan(180);
    mapa.setView([0, -400], 3, { animate: false });
    expect(mapa.getCenter().lng).toBeGreaterThan(-180);
    mapa.setView([89, 0], 3, { animate: false });
    expect(mapa.getCenter().lat).toBeLessThan(85.1);
  });

  it('al entrar y al alejar al máximo se ve el planisferio completo, sin recortar', () => {
    mapa.setZoom(1, { animate: false });
    expect(mapa.getZoom()).toBe(mapa.getMinZoom());
    const visible = mapa.getBounds();
    expect(visible.getWest()).toBeLessThanOrEqual(-180);
    expect(visible.getEast()).toBeGreaterThanOrEqual(180);
    expect(visible.getNorth()).toBeGreaterThanOrEqual(75);
    expect(visible.getSouth()).toBeLessThanOrEqual(-55);
  });

  it('la vista inicial muestra todo el planisferio', () => {
    const visible = mapa.getBounds();
    expect(visible.getWest()).toBeLessThanOrEqual(-168);
    expect(visible.getEast()).toBeGreaterThanOrEqual(180);
  });

  it('en una pantalla ancha (escritorio) y en una angosta (celular) se ve el planisferio completo al entrar', () => {
    for (const [ancho, alto] of [[1280, 430], [390, 320]]) {
      contenedor.style.width = `${ancho}px`;
      contenedor.style.height = `${alto}px`;
      mapa.invalidateSize({ animate: false });
      mapa.fitBounds([[-55, -168], [75, 180]], { animate: false });
      const visible = mapa.getBounds();
      expect(visible.getWest()).withContext(`${ancho}px oeste`).toBeLessThanOrEqual(-168);
      expect(visible.getEast()).withContext(`${ancho}px este`).toBeGreaterThanOrEqual(180);
      expect(visible.getNorth()).withContext(`${ancho}px norte`).toBeGreaterThanOrEqual(75);
    }
  });
});
