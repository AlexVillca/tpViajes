/**
 * Ejemplos que se ven (en gris) dentro de los campos de texto vacíos del formulario del catálogo, para que quien
 * carga los datos sepa qué escribir. No se guardan: desaparecen apenas se escribe algo.
 * Cada campo tiene un ejemplo para el cuadro en español y otro para el cuadro en inglés. Son del idioma del
 * contenido (no de la interfaz): el cuadro en español siempre muestra un ejemplo en español.
 */
export type IdiomaEjemplo = 'es' | 'en';

const EJEMPLOS: Record<string, Record<IdiomaEjemplo, string>> = {
  'ciudad.nombre': { es: 'Ej.: Florencia', en: 'e.g. Florence' },
  'ciudad.actividades': {
    es: 'Ej.: Recorrer el centro histórico a pie, visitar los museos y probar la cocina típica en el mercado.',
    en: 'e.g. Walk around the historic centre, visit the museums and try the local food at the market.'
  },
  'ciudad.consejos': {
    es: 'Ej.: Reservar las entradas con anticipación y evitar los meses de más calor.',
    en: 'e.g. Book tickets in advance and avoid the hottest months.'
  },
  'ciudad.comentarios': {
    es: 'Ej.: Ciudad ideal para un fin de semana largo, con todo cerca del centro.',
    en: 'e.g. A great city for a long weekend, with everything close to the centre.'
  },
  'atraccion.nombre': { es: 'Ej.: Catedral de Santa María del Fiore', en: 'e.g. Florence Cathedral' },
  'atraccion.tipo': { es: 'Ej.: Iglesia, Museo, Parque, Mirador', en: 'e.g. Church, Museum, Park, Viewpoint' },
  'atraccion.descripcion': {
    es: 'Ej.: Catedral gótica famosa por su gran cúpula de ladrillo. Se puede subir para ver la ciudad desde arriba.',
    en: 'e.g. Gothic cathedral famous for its large brick dome. You can climb it to see the city from above.'
  },
  'atraccion.horario': { es: 'Ej.: Lunes a sábado de 10 a 17 h', en: 'e.g. Monday to Saturday, 10 am to 5 pm' },
  'atraccion.direccion': { es: 'Ej.: Piazza del Duomo, 50122 Florencia', en: 'e.g. Piazza del Duomo, 50122 Florence' }
};

/** El ejemplo de un campo (por ejemplo 'atraccion.tipo') en el idioma pedido; vacío si no hay uno para ese campo. */
export function ejemploDe(clave: string, idioma: IdiomaEjemplo): string {
  return EJEMPLOS[clave]?.[idioma] ?? '';
}
