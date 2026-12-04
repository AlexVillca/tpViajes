import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { catchError, map, Observable, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';

interface RespuestaPaisV5 {
  flag?: {
    url_png?: string;
    description?: string;
  };
  capitals?: Array<{
    name?: string;
  }>;
  population?: number;
  region?: string;
  subregion?: string;
  area?: {
    kilometers?: number;
  };
  languages?: Array<{
    name?: string;
  }>;
  currencies?: Array<{
    name?: string;
  }>;
  timezones?: string[];
  borders?: string[];
  cars?: { driving_side?: string };
  calling_codes?: string[];
  tlds?: string[];
  units?: { measurement_system?: string };
  date?: { start_of_week?: string };
  memberships?: { schengen?: boolean; eurozone?: boolean; eu?: boolean };
}

/** Lo que devuelve GET /info-pais/:codigo del servidor: el país de REST Countries y sus limítrofes con nombre. */
interface RespuestaInfoPais {
  pais: RespuestaPaisV5;
  limitrofes?: Array<{ codigo: string; es: string; en: string }>;
}

export interface PaisInfo {
  banderaUrl: string;
  banderaAlt: string;
  capital: string;
  poblacion: number;
  region: string;
  subregion: string;
  area: number;
  idiomas: string[];
  monedas: string[];
  zonasHorarias: string[];
  /** Nombres en español de los países limítrofes. */
  limitrofes: string[];
  /** Los mismos países con su nombre en inglés. */
  limitrofesEn: string[];
  /** Datos prácticos para el viaje. Cada uno puede faltar si REST Countries no lo tiene. */
  practicos?: DatosPracticos;
}

/** Datos prácticos de un país para quien viaja. */
export interface DatosPracticos {
  /** De qué lado se maneja: "right" o "left". */
  manejo: string | null;
  /** Prefijos telefónicos, sin el "+" (por ejemplo "54"). */
  prefijos: string[];
  /** Dominios de internet (por ejemplo ".ar"). */
  dominios: string[];
  /** Sistema de medidas: "metric" o "imperial". */
  medidas: string | null;
  /** Primer día de la semana: "monday", "sunday", "saturday"... */
  inicioSemana: string | null;
  schengen: boolean | null;
  zonaEuro: boolean | null;
  unionEuropea: boolean | null;
}

@Injectable({
  providedIn: 'root'
})
export class RestCountriesService {
  /**
   * Los datos los pide el servidor (GET /info-pais/:codigo), que es el único que tiene la clave de REST Countries:
   * si la clave estuviera acá, cualquiera la vería en el navegador. El servidor también trae los nombres de los
   * países limítrofes y guarda todo un día.
   */
  private readonly apiUrl = `${environment.apiBaseUrl}/info-pais`;

  constructor(private http: HttpClient) { }

  getInfoPais(codigo: string): Observable<PaisInfo> {
    return this.http.get<RespuestaInfoPais>(`${this.apiUrl}/${encodeURIComponent(codigo)}`).pipe(
      map(respuesta => this.armarInfo(respuesta)),
      catchError(error => this.normalizeApiError(error, 'mensajes.infoPais'))
    );
  }

  private armarInfo(respuesta: RespuestaInfoPais): PaisInfo {
    const resp = respuesta?.pais;
    if (!resp) throw new Error('mensajes.sinInfoPais');
    const limitrofes = respuesta.limitrofes ?? [];
    return {
      banderaUrl: resp.flag?.url_png ?? '',
      banderaAlt: resp.flag?.description ?? '',
      capital: resp.capitals?.map(c => c.name).filter(Boolean).join(', ') || '—',
      poblacion: resp.population ?? 0,
      region: resp.region ?? '—',
      subregion: resp.subregion ?? '—',
      area: resp.area?.kilometers ?? 0,
      idiomas: (resp.languages ?? []).map(l => l.name).filter((nombre): nombre is string => Boolean(nombre)),
      monedas: (resp.currencies ?? []).map(m => m.name).filter((nombre): nombre is string => Boolean(nombre)),
      zonasHorarias: resp.timezones ?? [],
      limitrofes: limitrofes.map(l => l.es),
      limitrofesEn: limitrofes.map(l => l.en),
      practicos: {
        manejo: resp.cars?.driving_side ?? null,
        prefijos: resp.calling_codes ?? [],
        dominios: resp.tlds ?? [],
        medidas: resp.units?.measurement_system ?? null,
        inicioSemana: resp.date?.start_of_week ?? null,
        schengen: resp.memberships?.schengen ?? null,
        zonaEuro: resp.memberships?.eurozone ?? null,
        unionEuropea: resp.memberships?.eu ?? null
      }
    };
  }

  private normalizeApiError(error: unknown, fallbackMessage: string) {
    if (error instanceof Error) {
      return throwError(() => error);
    }
    // 502/503/504: el servidor no tiene la clave o REST Countries no respondió. No es una falla de la ficha:
    // se avisa con un mensaje tranquilo y el resto de la página sigue andando.
    if (error instanceof HttpErrorResponse && [502, 503, 504].includes(error.status)) {
      return throwError(() => new Error('infoPais.noDisponible'));
    }
    if (error instanceof HttpErrorResponse && error.status === 404) {
      return throwError(() => new Error('mensajes.sinInfoPais'));
    }

    return buildHttpError(error as HttpErrorResponse, fallbackMessage);
  }
}
