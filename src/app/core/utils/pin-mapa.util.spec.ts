import { CLASES_PIN_ATRACCION, htmlPinAtraccion } from './pin-mapa.util';

describe('pin-mapa.util', () => {
  it('el pin lleva la etiqueta "pin-atraccion" y muestra el número', () => {
    expect(CLASES_PIN_ATRACCION.split(' ')).toContain('pin-atraccion');
    const caja = document.createElement('div');
    caja.innerHTML = htmlPinAtraccion(7);
    expect(caja.querySelector('span')!.textContent).toBe('7');
    expect(caja.querySelector('span')!.className).toContain('rounded-full');
  });
});
