export interface Pais {
  nombre: string;
  nombreOficial?: string;
  capital?: string;
  codigo?: string;
  latitud?: number;
  longitud?: number;
  bandera?: string;
  idiomaOficial?: string;
  moneda?: string;
  continente?: string;
  visa?: {
    necesaria: boolean;
    descripcion: string;
  };
  clima?: string;
  gastronomia?: string;
  cultura?: string;
  seguridad?: string;
  transporte?: string;
  ciudades?: Ciudad[];
  id: string;
  visible: boolean;
  /** Textos en inglés de los campos traducibles (mismos nombres que en español). */
  en?: TextosPaisEn;
}

export interface TextosPaisEn {
  nombre?: string;
  nombreOficial?: string;
  capital?: string;
  idiomaOficial?: string;
  moneda?: string;
  continente?: string;
  visa?: { descripcion?: string };
  clima?: string;
  gastronomia?: string;
  cultura?: string;
  seguridad?: string;
  transporte?: string;
}

export interface Ciudad {
  nombre: string;
  /** Centro de la ciudad. Solo lo usa el panel de administración (para avisar si una atracción queda lejos); no se muestra en la ficha. */
  latitud?: number | null;
  longitud?: number | null;
  infoWikipedia?: string;
  actividades?: string;
  consejos?: string;
  /** Texto del catálogo con lo que se suele decir de la ciudad (no son los comentarios de los usuarios). */
  comentarios?: string;
  atracciones?: Atraccion[];
  en?: TextosCiudadEn;
}

export interface TextosCiudadEn {
  nombre?: string;
  actividades?: string;
  consejos?: string;
  comentarios?: string;
}
export interface Comentario {
  id?: string;
  mensaje : string,
  ciudad : string,
  /** País de la ciudad: con el nombre solo no alcanza, porque dos países pueden tener una ciudad con el mismo nombre. */
  paisId?: string,
  usuarioId : string,
  usuario: string;
  /** Cuándo se publicó (lo manda el servidor). */
  fecha?: string;
}

export interface Atraccion {
  nombre: string;
  descripcion?: string;
  imagen?: string;
  /** Página del archivo en Wikimedia Commons, para dar crédito a la foto. */
  fuenteImagen?: string;
  /** Autor y licencia de la foto ("Autor · CC BY 2.0") cuando no es de Wikimedia Commons. */
  creditoImagen?: string;
  horario?: string;
  paginaWeb?: string;
  /** Sin coordenadas (las dos en null) la atracción no aparece en el mapa. */
  ubicacion?: {
    direccion: string;
    latitud: number | null;
    longitud: number | null;
  };
  tipo?: string;
  valoracion?: number;
  en?: TextosAtraccionEn;
}

export interface TextosAtraccionEn {
  nombre?: string;
  descripcion?: string;
  horario?: string;
  tipo?: string;
  ubicacion?: { direccion?: string };
}
