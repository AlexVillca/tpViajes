import { distanciaKm, esCoordenadaValida, mediana } from './geo';

describe('geo', () => {
  it('calcula la distancia entre dos ciudades conocidas', () => {
    const buenosAires: [number, number] = [-34.6037, -58.3816];
    const cordoba: [number, number] = [-31.4201, -64.1888];
    expect(Math.round(distanciaKm(buenosAires, cordoba))).toBeGreaterThan(640);
    expect(Math.round(distanciaKm(buenosAires, cordoba))).toBeLessThan(655);
    expect(distanciaKm(buenosAires, buenosAires)).toBe(0);
  });

  it('un pin de Buenos Aires con la latitud sin signo cae a miles de kilómetros', () => {
    expect(distanciaKm([-34.6037, -58.3816], [34.6037, -58.3816])).toBeGreaterThan(7000);
  });

  it('mediana de una lista par e impar', () => {
    expect(mediana([3, 1, 2])).toBe(2);
    expect(mediana([4, 1, 2, 3])).toBe(2.5);
  });

  it('esCoordenadaValida rechaza vacíos, fuera de rango y (0, 0)', () => {
    expect(esCoordenadaValida(-34.6, -58.4)).toBeTrue();
    expect(esCoordenadaValida(null, -58.4)).toBeFalse();
    expect(esCoordenadaValida(0, 0)).toBeFalse();
    expect(esCoordenadaValida(91, 10)).toBeFalse();
    expect(esCoordenadaValida(10, 181)).toBeFalse();
    expect(esCoordenadaValida(NaN, 10)).toBeFalse();
  });
});
