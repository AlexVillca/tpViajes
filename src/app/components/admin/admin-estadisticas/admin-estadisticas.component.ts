import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminService, CantidadPorMes, EstadisticasAdmin } from '../../../core/service/admin.service';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { NumeroPipe } from '../../../core/i18n/idioma.pipes';

/** Las valoraciones van de 1 a 5: la barra de un promedio se mide contra 5, no contra el mayor. */
const MAXIMO_VALORACION = 5;

/**
 * Gráficos del panel, dibujados con HTML y CSS (sin librería): las ciudades más guardadas en favoritos,
 * las mejor valoradas, y los comentarios y registros de cada uno de los últimos 12 meses.
 * Cada gráfico tiene también su tabla, para leer los números exactos o usarlo con lector de pantalla.
 */
@Component({
  selector: 'app-admin-estadisticas',
  standalone: true,
  imports: [CommonModule, TranslatePipe, NumeroPipe],
  templateUrl: './admin-estadisticas.component.html'
})
export class AdminEstadisticasComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly idioma = inject(IdiomaService);

  readonly maximoValoracion = MAXIMO_VALORACION;
  datos: EstadisticasAdmin | null = null;
  cargando = true;
  error = '';

  ngOnInit(): void {
    this.admin.getEstadisticas().subscribe({
      next: datos => { this.datos = datos; this.cargando = false; },
      error: (e: Error) => { this.error = e.message; this.cargando = false; }
    });
  }

  maximo(valores: number[]): number {
    return Math.max(0, ...valores);
  }

  /** La ciudad más guardada marca el largo completo de las barras. */
  maximoCuentas(): number {
    return this.maximo((this.datos?.ciudadesMasGuardadas ?? []).map(c => c.cuentas));
  }

  /** El mes con más movimiento marca el alto completo de las columnas. */
  maximoMes(lista: CantidadPorMes[]): number {
    return this.maximo(lista.map(m => m.cantidad));
  }

  /**
   * El número se escribe solo sobre la columna más alta, y si hay empate, sobre la más reciente:
   * un número en cada columna recarga el gráfico (el detalle de cada mes está en el foco y en la tabla).
   */
  llevaNumero(lista: CantidadPorMes[], indice: number): boolean {
    const maximo = this.maximoMes(lista);
    if (maximo === 0 || lista[indice].cantidad !== maximo) return false;
    return lista.slice(indice + 1).every(m => m.cantidad !== maximo);
  }

  total(lista: CantidadPorMes[]): number {
    return lista.reduce((suma, m) => suma + m.cantidad, 0);
  }

  /** Alto de una columna en %, relativo a la más alta. */
  porcentaje(valor: number, maximo: number): number {
    return maximo > 0 ? Math.round((valor / maximo) * 1000) / 10 : 0;
  }

  /**
   * Ancho de una barra horizontal: la parte que le toca del espacio que queda después de reservar
   * lugar para el número que va en la punta. Una barra con valor nunca queda invisible (mínimo 4px).
   */
  ancho(valor: number, maximo: number, reservaRem = 3): string {
    if (maximo <= 0 || valor <= 0) return '0px';
    return `max(4px, calc((100% - ${reservaRem}rem) * ${(valor / maximo).toFixed(4)}))`;
  }

  /** "2026-11" en el idioma actual: corto para el eje ("nov") o largo para el detalle ("noviembre de 2026"). */
  mes(clave: string, largo = false): string {
    const [anio, numero] = clave.split('-').map(Number);
    const opciones: Intl.DateTimeFormatOptions = largo ? { month: 'long', year: 'numeric' } : { month: 'short' };
    return new Intl.DateTimeFormat(this.idioma.locale, opciones).format(new Date(anio, numero - 1, 1)).replace('.', '');
  }
}
