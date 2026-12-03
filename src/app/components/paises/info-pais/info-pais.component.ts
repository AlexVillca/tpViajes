import { Component, Input, OnChanges, OnInit, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { catchError, of, Subscription } from 'rxjs';
import { RestCountriesService, PaisInfo } from '../../../core/service/rest-countries.service';
import { ClimaService } from '../../../core/service/clima.service';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { TranslatePipe } from '@ngx-translate/core';
import { NumeroPipe } from '../../../core/i18n/idioma.pipes';

/** REST Countries devuelve regiones y subregiones en inglés; acá están en español. */
const REGIONES_ES: Record<string, string> = {
  'Africa': 'África',
  'Americas': 'América',
  'Antarctic': 'Antártida',
  'Asia': 'Asia',
  'Europe': 'Europa',
  'Oceania': 'Oceanía',
  'Northern Africa': 'Norte de África',
  'Eastern Africa': 'África Oriental',
  'Middle Africa': 'África Central',
  'Southern Africa': 'África Austral',
  'Western Africa': 'África Occidental',
  'Caribbean': 'Caribe',
  'Central America': 'América Central',
  'North America': 'América del Norte',
  'South America': 'América del Sur',
  'Central Asia': 'Asia Central',
  'Eastern Asia': 'Asia Oriental',
  'South-Eastern Asia': 'Sudeste Asiático',
  'Southern Asia': 'Asia del Sur',
  'Western Asia': 'Asia Occidental',
  'Central Europe': 'Europa Central',
  'Eastern Europe': 'Europa del Este',
  'Northern Europe': 'Europa del Norte',
  'Southeast Europe': 'Europa del Sudeste',
  'Southern Europe': 'Europa del Sur',
  'Western Europe': 'Europa Occidental',
  'Australia and New Zealand': 'Australia y Nueva Zelanda',
  'Melanesia': 'Melanesia',
  'Micronesia': 'Micronesia',
  'Polynesia': 'Polinesia'
};

/**
 * Minutos de desfase con UTC que tiene una zona horaria en una fecha (con horario de verano incluido), o null
 * si el navegador no conoce la zona. Lee la fecha en esa zona y la compara con la misma fecha en UTC.
 */
export function desfaseEn(zona: string, fecha: Date): number | null {
  try {
    const partes = new Intl.DateTimeFormat('en-US', {
      timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
    }).formatToParts(fecha);
    const valor = (tipo: string) => Number(partes.find(p => p.type === tipo)?.value);
    const enLaZona = Date.UTC(valor('year'), valor('month') - 1, valor('day'), valor('hour'), valor('minute'));
    const enUtc = Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate(), fecha.getUTCHours(), fecha.getUTCMinutes());
    return Math.round((enLaZona - enUtc) / 60000);
  } catch {
    return null;
  }
}

/** "UTC-03:00", "UTC+05:30" o "UTC" a partir de los minutos de desfase. */
export function textoDesfase(minutos: number): string {
  if (minutos === 0) return 'UTC';
  const abs = Math.abs(minutos);
  return `UTC${minutos < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

@Component({
  selector: 'app-info-pais',
  standalone: true,
  imports: [CommonModule, TranslatePipe, NumeroPipe],
  templateUrl: './info-pais.component.html'
})
export class InfoPaisComponent implements OnInit, OnChanges, OnDestroy {
  @Input() codigo?: string;

  private rest = inject(RestCountriesService);
  private clima = inject(ClimaService);
  private idioma = inject(IdiomaService);

  info: PaisInfo | null = null;
  cargando = false;
  error: string | null = null;

  /** Hora actual en el destino (HH:MM), su desfase ("UTC-03:00") y la diferencia en horas con la del usuario. */
  horaLocal = '';
  zonaActual = '';
  diferenciaHoras = 0;
  /** Zona horaria real de la capital (por ejemplo "Europe/Madrid"), con su horario de verano. */
  private zonaHoraria: string | null = null;
  private reloj?: ReturnType<typeof setInterval>;
  private pedido?: Subscription;

  ngOnInit(): void {
    this.cargar();
  }

  // La ficha no se vuelve a crear si cambia el país sin salir de la página (por ejemplo, con "Atrás"):
  // por eso, cuando cambia el código, se vuelve a cargar todo.
  ngOnChanges(cambios: SimpleChanges): void {
    if (cambios['codigo'] && !cambios['codigo'].firstChange) this.cargar();
  }

  ngOnDestroy(): void {
    this.pedido?.unsubscribe();
    if (this.reloj) clearInterval(this.reloj);
  }

  private cargar(): void {
    // Lo del país anterior se borra y su pedido se cancela, para que una respuesta tardía no lo pise.
    this.pedido?.unsubscribe();
    if (this.reloj) clearInterval(this.reloj);
    this.info = null;
    this.horaLocal = '';
    this.zonaHoraria = null;
    this.error = null;
    if (!this.codigo) {
      this.cargando = false;
      this.error = 'mensajes.sinCodigoPais';
      return;
    }
    const codigo = this.codigo;
    this.cargando = true;
    this.pedido = this.rest.getInfoPais(codigo).subscribe({
      next: (data) => {
        this.info = data;
        this.cargando = false;
        this.iniciarReloj();
        if (data) this.buscarZonaHoraria(data.capital, codigo);
      },
      error: (err) => {
        this.error = err?.message ?? 'mensajes.obtenerInformacion';
        this.cargando = false;
      }
    });
  }

  /**
   * Busca la zona horaria real de la capital, que sabe cuándo hay horario de verano. Mientras tanto (o si no
   * se encuentra) el reloj usa el desfase fijo que da REST Countries.
   */
  private buscarZonaHoraria(capital: string, codigo: string): void {
    if (!capital) return;
    this.pedido = this.clima.zonaHorariaDe(capital, codigo).pipe(catchError(() => of(null))).subscribe(zona => {
      if (!zona || desfaseEn(zona, new Date()) === null) return;
      this.zonaHoraria = zona;
      this.actualizarHora();
    });
  }

  private iniciarReloj(): void {
    this.actualizarHora();
    this.reloj = setInterval(() => this.actualizarHora(), 30000);
  }

  /** Nombre de la capital cuando la hora es la de su zona real (para el título "Hora en ..."). */
  get ciudadDeLaHora(): string {
    return this.zonaHoraria ? this.info?.capital ?? '' : '';
  }

  /** Minutos de desfase respecto a UTC de la primera zona horaria ("UTC+01:00" -> 60). */
  private offsetDestinoMin(): number | null {
    const tz = this.info?.zonasHorarias?.[0];
    if (!tz) return null;
    if (tz === 'UTC') return 0;
    const m = /^UTC([+-])(\d{2}):(\d{2})$/.exec(tz);
    if (!m) return null;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  }

  private actualizarHora(): void {
    const ahora = new Date();
    const off = (this.zonaHoraria ? desfaseEn(this.zonaHoraria, ahora) : null) ?? this.offsetDestinoMin();
    if (off === null) { this.horaLocal = ''; return; }
    // El epoch desplazado por el offset, leído en UTC, da la hora de pared del destino.
    const d = new Date(ahora.getTime() + off * 60000);
    this.horaLocal = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    this.zonaActual = textoDesfase(off);
    const offUsuario = -ahora.getTimezoneOffset();
    // En medias horas: India (+05:30) da 8,5 h de diferencia con Argentina, no 9.
    this.diferenciaHoras = Math.round((off - offUsuario) / 30) / 2;
  }

  region(nombre: string): string {
    return this.idioma.esIngles ? nombre : REGIONES_ES[nombre] ?? nombre;
  }

  /** Nombre del día con el que empieza la semana en el país, en el idioma de la página ("lunes", "Sunday"...). */
  diaDeInicio(dia: string): string {
    const numero = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(dia);
    if (numero < 0) return dia;
    // El 2 de enero de 2000 fue domingo: sumándole el número del día se llega a ese día de la semana.
    const fecha = new Date(2000, 0, 2 + numero);
    const nombre = new Intl.DateTimeFormat(this.idioma.locale, { weekday: 'long' }).format(fecha);
    return nombre.charAt(0).toUpperCase() + nombre.slice(1);
  }

  limitrofes(info: PaisInfo): string[] {
    return this.idioma.esIngles && info.limitrofesEn?.length ? info.limitrofesEn : info.limitrofes;
  }
}
