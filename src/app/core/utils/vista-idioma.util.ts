/** Idioma en el que el administrador quiere ver la vista previa. */
export type IdiomaVista = 'es' | 'en';

/**
 * Copia de una ciudad o atracción tal como la vería un visitante en ese idioma.
 * Cómo: en español queda tal cual está. En inglés, cada texto que tenga traducción (guardada en "en")
 * reemplaza al del español; los que no tienen traducción quedan en español, igual que en la página pública.
 * La copia ya no lleva "en", así que sirve para mostrarla sin importar el idioma de la app.
 */
export function enIdioma<T extends object>(objeto: T, idioma: IdiomaVista): T {
  const copia = structuredClone(objeto) as T & { en?: Record<string, unknown> };
  const traducciones = copia.en;
  delete copia.en;
  if (idioma === 'en' && traducciones) pisar(copia as Record<string, unknown>, traducciones);
  return copia;
}

/** Copia los textos no vacíos de "origen" sobre "destino", entrando en los objetos anidados (como ubicacion). */
function pisar(destino: Record<string, unknown>, origen: Record<string, unknown>): void {
  for (const [clave, valor] of Object.entries(origen)) {
    if (typeof valor === 'string') {
      if (valor.trim()) destino[clave] = valor;
    } else if (valor && typeof valor === 'object') {
      const hijo = (destino[clave] && typeof destino[clave] === 'object' ? destino[clave] : (destino[clave] = {})) as Record<string, unknown>;
      pisar(hijo, valor as Record<string, unknown>);
    }
  }
}
