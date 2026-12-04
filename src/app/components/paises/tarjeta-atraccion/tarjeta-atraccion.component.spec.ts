import { TestBed } from '@angular/core/testing';
import { TarjetaAtraccionComponent } from './tarjeta-atraccion.component';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('TarjetaAtraccionComponent', () => {
  it('muestra el número, el nombre, la descripción, el tipo y la dirección', () => {
    TestBed.configureTestingModule({ imports: [TarjetaAtraccionComponent], providers: [proveerTraducciones()] });
    const fixture = TestBed.createComponent(TarjetaAtraccionComponent);
    fixture.componentRef.setInput('atraccion', { nombre: 'Coliseo', tipo: 'Monumento', descripcion: 'Anfiteatro.', imagen: 'assets/a.webp', ubicacion: { direccion: 'Piazza', latitud: 1, longitud: 1 } });
    fixture.componentRef.setInput('indice', 2);
    fixture.detectChanges();
    const texto = (fixture.nativeElement as HTMLElement).textContent!;
    expect(texto).toContain('3');
    for (const esperado of ['Coliseo', 'Anfiteatro.', 'Monumento', 'Piazza']) expect(texto).toContain(esperado);
    expect(fixture.nativeElement.querySelector('img')).not.toBeNull();
  });

  it('sin dirección no muestra "Ubicación:" vacío, y la valoración usa la coma decimal en español', () => {
    TestBed.configureTestingModule({ imports: [TarjetaAtraccionComponent], providers: [proveerTraducciones()] });
    const fixture = TestBed.createComponent(TarjetaAtraccionComponent);
    fixture.componentRef.setInput('atraccion', { nombre: 'Coliseo', tipo: 'Monumento', descripcion: 'Anfiteatro.', imagen: '', valoracion: 4.6, ubicacion: { direccion: '  ', latitud: 1, longitud: 1 } });
    fixture.componentRef.setInput('indice', 0);
    fixture.detectChanges();
    const texto = (fixture.nativeElement as HTMLElement).textContent!;
    expect(texto).not.toContain('Ubicación');
    expect(texto).toContain('4,6');
    expect(texto).not.toContain('4.6');
  });
});
