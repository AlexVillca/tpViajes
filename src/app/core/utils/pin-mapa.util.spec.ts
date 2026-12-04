import { CLASES_PIN_ATRACCION, htmlPinAtraccion } from './pin-mapa.util';

describe('pin-mapa.util', () => {
  it('el pin lleva la etiqueta "pin-atraccion" y muestra el número', () => {
    expect(CLASES_PIN_ATRACCION.split(' ')).toContain('pin-atraccion');
    const caja = document.createElement('div');
    caja.innerHTML = htmlPinAtraccion(7);
    expect(caja.querySelector('span')!.textContent).toBe('7');
    expect(caja.querySelector('span')!.className).toContain('rounded-full');
  });

  it('un número de dos cifras entra en el mismo círculo de tamaño fijo, y el pin no trae nada más que el número', () => {
    const caja = document.createElement('div');
    caja.innerHTML = htmlPinAtraccion(12);
    const circulo = caja.querySelector('span')!;
    expect(caja.children.length).toBe(1);
    expect(circulo.children.length).toBe(0);
    expect(circulo.textContent).toBe('12');
    expect(circulo.className.split(' ')).toEqual(jasmine.arrayContaining(['h-[30px]', 'w-[30px]']));
  });
});
