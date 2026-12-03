import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { catchError, forkJoin, map, Observable, of, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHttpError } from '../utils/http-error.util';

interface ApiErrorItem {
  message?: string;
}

interface ApiListResponse<T> {
  data?: {
    objects?: T[];
  } | null;
  errors?: ApiErrorItem[];
  success?: boolean;
}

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

interface RespuestaLimitrofeV5 {
  names?: {
    common?: string;
    translations?: {
      spa?: {
        common?: string;
      };
    };
  };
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
  private apiUrl = environment.restCountriesApiUrl;
  private apiKey = environment.restCountriesApiKey;

  constructor(private http: HttpClient) { }

  getInfoPais(codigo: string): Observable<PaisInfo> {
    if (!this.apiKey) {
      return throwError(() => new Error(
        'mensajes.sinApiKey'
      ));
    }

    const fields = [
      'flag.url_png',
      'flag.description',
      'capitals.name',
      'population',
      'region',
      'subregion',
      'area.kilometers',
      'languages.name',
      'currencies.name',
      'timezones',
      'borders',
      // Datos prácticos (Fase 3)
      'cars.driving_side',
      'calling_codes',
      'tlds',
      'units.measurement_system',
      'date.start_of_week',
      'memberships.schengen',
      'memberships.eurozone',
      'memberships.eu'
    ].join(',');

    return this.http
      .get<ApiListResponse<RespuestaPaisV5>>(
        `${this.apiUrl}/codes.alpha_2/${codigo}?response_fields=${fields}`,
        { headers: this.buildHeaders() }
      )
      .pipe(
        map(resp => this.requireFirstObject(resp)),
        switchMap(resp => this.agregarLimitrofes(resp)),
        catchError(error => this.normalizeApiError(error, 'mensajes.infoPais'))
      );
  }

  private agregarLimitrofes(resp: RespuestaPaisV5): Observable<PaisInfo> {
    const base: PaisInfo = {
      banderaUrl: resp.flag?.url_png ?? '',
      banderaAlt: resp.flag?.description ?? '',
      capital: resp.capitals?.map(c => c.name).filter(Boolean).join(', ') || '—',
      poblacion: resp.population ?? 0,
      region: resp.region ?? '—',
      subregion: resp.subregion ?? '—',
      area: resp.area?.kilometers ?? 0,
      idiomas: resp.languages
        ? resp.languages
            .map(l => l.name)
            .filter((nombre): nombre is string => Boolean(nombre))
        : [],
      monedas: resp.currencies
        ? resp.currencies
            .map(m => m.name)
            .filter((nombre): nombre is string => Boolean(nombre))
        : [],
      zonasHorarias: resp.timezones ?? [],
      limitrofes: [],
      limitrofesEn: [],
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

    if (!resp.borders || resp.borders.length === 0) {
      return of(base);
    }

    const requests = resp.borders.map(code =>
      this.http
        .get<ApiListResponse<RespuestaLimitrofeV5>>(
          `${this.apiUrl}/codes.alpha_3/${code}?response_fields=names.common,names.translations.spa.common`,
          { headers: this.buildHeaders() }
        )
        .pipe(
          map(response => this.requireFirstObject(response)),
          map(limitrofe => ({
            es: limitrofe.names?.translations?.spa?.common ?? limitrofe.names?.common ?? code,
            en: limitrofe.names?.common ?? code
          })),
          catchError(() => of({ es: code, en: code }))
        )
    );

    return forkJoin(requests).pipe(
      map(limitrofes => ({
        ...base,
        limitrofes: limitrofes.map(l => l.es),
        limitrofesEn: limitrofes.map(l => l.en)
      }))
    );
  }

  private buildHeaders(): HttpHeaders {
    return new HttpHeaders({
      Authorization: `Bearer ${this.apiKey}`
    });
  }

  private requireFirstObject<T>(resp: ApiListResponse<T>): T {
    if (resp.success === false) {
      const message = resp.errors?.[0]?.message ?? 'mensajes.errorRestCountries';
      throw new Error(message);
    }

    const first = resp.data?.objects?.[0];

    if (!first) {
      throw new Error('mensajes.sinInfoPais');
    }

    return first;
  }

  private normalizeApiError(error: unknown, fallbackMessage: string) {
    if (error instanceof Error) {
      return throwError(() => error);
    }

    return buildHttpError(error as HttpErrorResponse, fallbackMessage);
  }
}
