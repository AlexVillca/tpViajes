import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { CardComponent } from './card.component';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('CardComponent - carrusel de imágenes', () => {
  let fixture: ComponentFixture<CardComponent>;

  function crear(imagenes: string[]) {
    TestBed.configureTestingModule({ imports: [CardComponent], providers: [proveerTraducciones()] });
    fixture = TestBed.createComponent(CardComponent);
    fixture.componentRef.setInput('arregloImagenes', imagenes);
    fixture.componentRef.setInput('titulo', 'Roma');
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('si la tarjeta desaparece con el mouse encima, el carrusel se frena', fakeAsync(() => {
    const tarjeta = crear(['a.jpg', 'b.jpg']);
    tarjeta.iniciarCarrusel();
    tick(1400);
    expect(tarjeta.imagenActual).toBe('b.jpg');
    fixture.destroy();
    // Si el intervalo siguiera vivo, fakeAsync fallaría al terminar con "1 periodic timer(s) still in the queue".
    tick(5000);
  }));

  it('sin imágenes no arranca el carrusel y sigue mostrando la imagen por defecto', fakeAsync(() => {
    const tarjeta = crear([]);
    tarjeta.iniciarCarrusel();
    tick(3000);
    tarjeta.detenerCarrusel();
    expect(tarjeta.girando).toBeFalse();
    expect(tarjeta.imagenActual).toBe('assets/imagennodisponible.png');
  }));
});
