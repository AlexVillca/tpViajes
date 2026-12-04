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

  it('no se puede alejar más de lo que hace falta para ver el planisferio completo', () => {
    mapa.setZoom(1, { animate: false });
    const visible = mapa.getBounds();
    expect(visible.getWest()).toBeGreaterThanOrEqual(-180.5);
    expect(visible.getEast()).toBeLessThanOrEqual(180.5);
    expect(mapa.getZoom()).toBe(mapa.getMinZoom());
  });
});
