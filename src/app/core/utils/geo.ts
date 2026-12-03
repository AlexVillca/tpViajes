/** Un punto del mapa: [latitud, longitud] en grados. */
export type Punto = [number, number];

const RADIO_TIERRA_KM = 6371;
const aRadianes = (grados: number): number => (grados * Math.PI) / 180;

/**
 * Distancia en kilómetros, en línea recta sobre la superficie de la Tierra, entre dos puntos.
 * Cómo: fórmula de haversine, que usa la latitud y la longitud de cada punto en radianes.
 */
export function distanciaKm(a: Punto, b: Punto): number {
  const dLat = aRadianes(b[0] - a[0]);
  const dLon = aRadianes(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aRadianes(a[0])) * Math.cos(aRadianes(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Mediana de una lista de números (el valor del medio): un dato muy fuera de lugar no la corre. */
export function mediana(numeros: number[]): number {
  const orden = [...numeros].sort((x, y) => x - y);
  const medio = Math.floor(orden.length / 2);
  return orden.length % 2 ? orden[medio] : (orden[medio - 1] + orden[medio]) / 2;
}

/**
 * Dice si dos números son una coordenada que se puede usar: latitud entre -90 y 90, longitud entre
 * -180 y 180, y no justo en (0, 0), que es lo que quedaba guardado cuando el campo estaba vacío.
 */
export function esCoordenadaValida(latitud: unknown, longitud: unknown): boolean {
  if (typeof latitud !== 'number' || typeof longitud !== 'number') return false;
  if (!Number.isFinite(latitud) || !Number.isFinite(longitud)) return false;
  if (Math.abs(latitud) > 90 || Math.abs(longitud) > 180) return false;
  return !(latitud === 0 && longitud === 0);
}

/**
 * Punto donde ubicar una ciudad en un mapa. Si la ciudad tiene sus coordenadas válidas, esas; si no (las
 * ciudades cargadas antes no las tienen), el punto medio de las coordenadas válidas de sus atracciones.
 * Devuelve null si no hay de dónde sacarlas: esa ciudad simplemente no se dibuja en el mapa.
 */
export function puntoDeCiudad(ciudad: { latitud?: number | null; longitud?: number | null; atracciones?: { ubicacion?: { latitud?: number | null; longitud?: number | null } }[] }): Punto | null {
  if (esCoordenadaValida(ciudad.latitud, ciudad.longitud)) return [ciudad.latitud as number, ciudad.longitud as number];
  const puntos = (ciudad.atracciones ?? [])
    .map(a => a.ubicacion)
    .filter(u => esCoordenadaValida(u?.latitud, u?.longitud))
    .map(u => [u!.latitud as number, u!.longitud as number] as Punto);
  if (!puntos.length) return null;
  return [mediana(puntos.map(p => p[0])), mediana(puntos.map(p => p[1]))];
}
