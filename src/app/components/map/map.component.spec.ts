import { TestBed } from '@angular/core/testing';
import * as L from 'leaflet';
import { MapComponent, PuntoCiudad } from './map.component';
import { proveerTraducciones } from '../../core/i18n/traducciones.providers';

describe('MapComponent', () => {
  it('usa el fondo satelital de Esri, igual que los otros mapas', () => {
    TestBed.configureTestingModule({ imports: [MapComponent], providers: [proveerTraducciones()] });
    const fixture = TestBed.createComponent(MapComponent);
    fixture.componentRef.setInput('lat', -34.6);
    fixture.componentRef.setInput('lon', -58.4);
    fixture.componentRef.setInput('nombre', 'Argentina');
    fixture.componentRef.setInput('flagUrl', '');
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const urls: string[] = [];
    (fixture.componentInstance as unknown as { map: L.Map }).map.eachLayer(capa => {
      const url = (capa as L.TileLayer & { _url?: string })._url;
      if (url) urls.push(url);
    });
    fixture.destroy();
    fixture.nativeElement.remove();
    expect(urls.length).toBe(2);
    expect(urls.every(u => u.includes('arcgisonline.com'))).toBeTrue();
  });

  it('al dar la vuelta al planisferio vuelve a la copia donde están los puntos (worldCopyJump)', () => {
    TestBed.configureTestingModule({ imports: [MapComponent], providers: [proveerTraducciones()] });
    const fixture = TestBed.createComponent(MapComponent);
    fixture.componentRef.setInput('lat', -34.6);
    fixture.componentRef.setInput('lon', -58.4);
    fixture.componentRef.setInput('nombre', 'Argentina');
    fixture.componentRef.setInput('flagUrl', '');
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const mapa = (fixture.componentInstance as unknown as { map: L.Map }).map;
    const activo = mapa.options.worldCopyJump;
    fixture.destroy();
    fixture.nativeElement.remove();
    expect(activo).toBeTrue();
  });

  it('al salir de la página destruye el mapa de Leaflet', () => {
    TestBed.configureTestingModule({ imports: [MapComponent], providers: [proveerTraducciones()] });
    const fixture = TestBed.createComponent(MapComponent);
    fixture.componentRef.setInput('lat', -34.6);
    fixture.componentRef.setInput('lon', -58.4);
    fixture.componentRef.setInput('nombre', 'Argentina');
    fixture.componentRef.setInput('flagUrl', '');
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const quitar = spyOn(L.Map.prototype, 'remove').and.callThrough();

    fixture.destroy();
    fixture.nativeElement.remove();

    expect(quitar).toHaveBeenCalledTimes(1);
  });

  // --- Puntos de las ciudades ---
  const ciudades: PuntoCiudad[] = [
    { nombre: 'Roma', etiqueta: 'Roma', lat: 41.9, lon: 12.5 },
    { nombre: 'Florencia', etiqueta: '<b>Florencia</b>', lat: 43.77, lon: 11.25 }
  ];

  function crearConCiudades(resaltada: string | null = null) {
    TestBed.configureTestingModule({ imports: [MapComponent], providers: [proveerTraducciones()] });
    const fixture = TestBed.createComponent(MapComponent);
    fixture.componentRef.setInput('lat', 42.5);
    fixture.componentRef.setInput('lon', 12.5);
    fixture.componentRef.setInput('nombre', 'Italia');
    fixture.componentRef.setInput('flagUrl', '');
    fixture.componentRef.setInput('ciudades', ciudades);
    fixture.componentRef.setInput('resaltada', resaltada);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const puntos = () => Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.pin-ciudad'));
    const limpiar = () => { fixture.destroy(); fixture.nativeElement.remove(); };
    return { fixture, puntos, limpiar };
  }

  it('dibuja un punto por ciudad, con el nombre como título', () => {
    const { puntos, limpiar } = crearConCiudades();
    expect(puntos().length).toBe(2);
    expect(puntos().map(p => p.getAttribute('title'))).toEqual(['Roma', '<b>Florencia</b>']);
    limpiar();
  });

  it('con mouse, un clic en el punto emite la ciudad; el nombre del tooltip se muestra como texto', () => {
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    const { fixture, puntos, limpiar } = crearConCiudades();
    const elegidas: string[] = [];
    fixture.componentInstance.elegirCiudad.subscribe((n: string) => elegidas.push(n));
    puntos()[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const tooltip = document.querySelector('.leaflet-tooltip') as HTMLElement | null;
    expect(tooltip?.querySelector('b')).toBeNull();
    puntos()[0].click();
    expect(elegidas).toEqual(['Roma']);
    limpiar();
  });

  it('en pantallas táctiles el primer toque abre el cartel con "Ver ciudad" y solo ese botón navega', () => {
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    const { fixture, puntos, limpiar } = crearConCiudades();
    const elegidas: string[] = [];
    fixture.componentInstance.elegirCiudad.subscribe((n: string) => elegidas.push(n));
    puntos()[0].click();
    expect(elegidas).toEqual([]);
    const boton = document.querySelector<HTMLButtonElement>('.leaflet-popup button');
    expect(boton?.textContent).toContain('Ver ciudad');
    boton!.click();
    expect(elegidas).toEqual(['Roma']);
    limpiar();
  });

  it('Enter o Espacio sobre un punto elige la ciudad; otras teclas no', () => {
    const { fixture, puntos, limpiar } = crearConCiudades();
    const elegidas: string[] = [];
    fixture.componentInstance.elegirCiudad.subscribe((n: string) => elegidas.push(n));
    puntos()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    puntos()[0].dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    puntos()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(elegidas).toEqual(['Florencia', 'Roma']);
    limpiar();
  });

  it('resalta el punto de la ciudad señalada y avisa cuándo el mouse entra y sale', () => {
    const { fixture, puntos, limpiar } = crearConCiudades('Roma');
    expect(puntos()[0].classList).toContain('pin-ciudad-resaltado');
    expect(puntos()[1].classList).not.toContain('pin-ciudad-resaltado');
    fixture.componentRef.setInput('resaltada', 'Florencia');
    fixture.detectChanges();
    expect(puntos()[0].classList).not.toContain('pin-ciudad-resaltado');
    expect(puntos()[1].classList).toContain('pin-ciudad-resaltado');
    const avisos: (string | null)[] = [];
    fixture.componentInstance.resaltar.subscribe((n: string | null) => avisos.push(n));
    puntos()[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    puntos()[0].dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect(avisos).toEqual(['Roma', null]);
    limpiar();
  });

  it('sin ciudades no dibuja puntos', () => {
    TestBed.configureTestingModule({ imports: [MapComponent], providers: [proveerTraducciones()] });
    const fixture = TestBed.createComponent(MapComponent);
    fixture.componentRef.setInput('lat', 1);
    fixture.componentRef.setInput('lon', 1);
    fixture.componentRef.setInput('nombre', 'X');
    fixture.componentRef.setInput('flagUrl', '');
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.pin-ciudad').length).toBe(0);
    fixture.destroy();
    fixture.nativeElement.remove();
  });
});
