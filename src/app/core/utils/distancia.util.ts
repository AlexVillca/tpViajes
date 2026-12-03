/** Un punto en el mapa, en grados. */
export interface Punto {
  latitud: number;
  longitud: number;
}

/** Radio medio de la Tierra, en kilómetros. */
const RADIO_TIERRA_KM = 6371;

const aRadianes = (grados: number): number => (grados * Math.PI) / 180;

/**
 * Distancia en línea recta entre dos puntos, en kilómetros, con la fórmula del semiverseno (haversine):
 * tiene en cuenta que la Tierra es redonda, así que sirve igual para dos cuadras que para dos países.
 * No es la distancia caminando ni en auto, que siempre es un poco más larga.
 */
export function distanciaKm(a: Punto, b: Punto): number {
  const dLat = aRadianes(b.latitud - a.latitud);
  const dLon = aRadianes(b.longitud - a.longitud);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aRadianes(a.latitud)) * Math.cos(aRadianes(b.latitud)) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Suma de las distancias entre puntos consecutivos (el recorrido en el orden dado). */
export function distanciaTotalKm(puntos: Punto[]): number {
  let total = 0;
  for (let i = 1; i < puntos.length; i++) total += distanciaKm(puntos[i - 1], puntos[i]);
  return total;
}

/**
 * Ordena por cercanía con el método del vecino más cercano: arranca en el primero y, cada vez, va al
 * más cercano de los que faltan. No siempre da el recorrido más corto posible (ese problema es muy caro
 * de resolver), pero da uno razonable al instante. Devuelve los índices en el nuevo orden.
 */
export function ordenPorCercania(puntos: Punto[]): number[] {
  if (puntos.length < 3) return puntos.map((_, i) => i);
  const orden = [0];
  const faltan = new Set(puntos.map((_, i) => i).slice(1));
  while (faltan.size) {
    const actual = puntos[orden[orden.length - 1]];
    let elegido = -1;
    let menor = Infinity;
    for (const i of faltan) {
      const d = distanciaKm(actual, puntos[i]);
      if (d < menor) { menor = d; elegido = i; }
    }
    orden.push(elegido);
    faltan.delete(elegido);
  }
  return orden;
}
