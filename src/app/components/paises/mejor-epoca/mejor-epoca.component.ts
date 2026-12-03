import { Component, DestroyRef, inject, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, switchMap, catchError, of, map } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { NumeroPipe } from '../../../core/i18n/idioma.pipes';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { ClimaDeMes, ClimaMensual, ClimaMensualService } from '../../../core/service/clima-mensual.service';

/** Una línea de la grilla de un gráfico: el valor y a qué altura va (de 0 a 100 %). */
interface LineaGrilla { valor: number; altura: number; }

/** Temperatura "ideal" para pasear, en °C: los mejores meses son los que tienen la máxima más cerca de este valor. */
const TEMPERATURA_IDEAL = 23;
/** Cuántos °C "pesa" cada día de lluvia al elegir los mejores meses (2 días de lluvia ≈ 1 °C de diferencia). */
const PESO_DIA_DE_LLUVIA = 0.5;

/**
 * "Mejor época para viajar": temperatura y lluvia promedio de cada mes, con varios años de datos históricos.
 * Son dos gráficos separados, cada uno con su propio eje (mezclar °C y mm en un mismo gráfico con dos escalas
 * confunde), dibujados con HTML y CSS: se adaptan solos al tamaño de la pantalla y al modo oscuro.
 * Debajo, la tabla con los mismos datos (para lectores de pantalla o para ver los números exactos).
 */
@Component({
  selector: 'app-mejor-epoca',
  standalone: true,
  imports: [CommonModule, TranslatePipe, NumeroPipe],
  templateUrl: './mejor-epoca.component.html'
})
export class MejorEpocaComponent implements OnChanges {
  @Input() paisId = '';
  @Input() ciudad = '';

  private readonly servicio = inject(ClimaMensualService);
  private readonly idioma = inject(IdiomaService);
  private readonly pedidos = new Subject<{ paisId: string; ciudad: string }>();

  cargando = false;
  error = '';
  clima: ClimaMensual | null = null;

  // Escalas de los dos gráficos (se calculan cuando llegan los datos).
  temperaturaMinima = 0;
  temperaturaMaxima = 30;
  lineasTemperatura: LineaGrilla[] = [];
  lluviaMaxima = 100;
  lineasLluvia: LineaGrilla[] = [];
  mejoresMeses: number[] = [];
  mesesMasSecos: number[] = [];

  constructor() {
    // switchMap: si se cambia de ciudad antes de que llegue la respuesta, la anterior se descarta.
    this.pedidos.pipe(
      switchMap(({ paisId, ciudad }) => this.servicio.getClimaMensual(paisId, ciudad).pipe(
        map(clima => ({ clima, error: '' })),
        catchError((e: Error) => of({ clima: null, error: e.message }))
      )),
      takeUntilDestroyed(inject(DestroyRef))
    ).subscribe(({ clima, error }) => {
      this.cargando = false;
      this.error = error;
      this.clima = clima;
      if (clima) this.prepararGraficos(clima);
    });
  }

  ngOnChanges(): void {
    this.cargar();
  }

  cargar(): void {
    if (!this.paisId || !this.ciudad) return;
    this.cargando = true;
    this.error = '';
    this.clima = null;
    this.pedidos.next({ paisId: this.paisId, ciudad: this.ciudad });
  }

  /** Nombre del mes en el idioma de la página ("ene", "Jan"; o "enero", "January" con largo). */
  nombreMes(mes: number, largo = false): string {
    const nombre = new Intl.DateTimeFormat(this.idioma.locale, { month: largo ? 'long' : 'short' }).format(new Date(2000, mes - 1, 1));
    return (nombre.charAt(0).toUpperCase() + nombre.slice(1)).replace('.', '');
  }

  listaDeMeses(meses: number[]): string {
    return meses.map(m => this.nombreMes(m, true)).join(', ');
  }

  /** Posición (en %) de una temperatura en el gráfico, desde abajo. */
  alturaTemperatura(valor: number | null): number {
    if (valor === null) return 0;
    return ((valor - this.temperaturaMinima) / (this.temperaturaMaxima - this.temperaturaMinima)) * 100;
  }

  alturaLluvia(valor: number): number {
    return (valor / this.lluviaMaxima) * 100;
  }

  private prepararGraficos(clima: ClimaMensual): void {
    const meses = clima.meses;
    const minimas = meses.map(m => m.minima).filter((v): v is number => v !== null);
    const maximas = meses.map(m => m.maxima).filter((v): v is number => v !== null);

    // Temperatura: la escala va de un poco menos que la mínima más baja a un poco más que la máxima más alta,
    // redondeada a múltiplos de 5 para que la grilla quede en números redondos.
    this.temperaturaMinima = Math.floor((Math.min(...minimas) - 2) / 5) * 5;
    this.temperaturaMaxima = Math.ceil((Math.max(...maximas) + 2) / 5) * 5;
    const paso = this.temperaturaMaxima - this.temperaturaMinima > 30 ? 10 : 5;
    this.lineasTemperatura = [];
    for (let v = Math.ceil(this.temperaturaMinima / paso) * paso; v <= this.temperaturaMaxima; v += paso) {
      this.lineasTemperatura.push({ valor: v, altura: this.alturaTemperatura(v) });
    }

    // Lluvia: empieza en 0 (las barras tienen que arrancar de la base) y llega a un número redondo.
    const lluviaMasAlta = Math.max(...meses.map(m => m.lluvia), 1);
    const pasoLluvia = lluviaMasAlta > 200 ? 100 : lluviaMasAlta > 50 ? 50 : 10;
    this.lluviaMaxima = Math.ceil(lluviaMasAlta / pasoLluvia) * pasoLluvia;
    this.lineasLluvia = [];
    for (let v = 0; v <= this.lluviaMaxima; v += pasoLluvia) this.lineasLluvia.push({ valor: v, altura: this.alturaLluvia(v) });

    this.mejoresMeses = [...meses]
      .filter(m => m.maxima !== null)
      .sort((a, b) => puntajeMes(a) - puntajeMes(b))
      .slice(0, 3).map(m => m.mes).sort((a, b) => a - b);
    this.mesesMasSecos = [...meses]
      .sort((a, b) => a.lluvia - b.lluvia || a.diasDeLluvia - b.diasDeLluvia)
      .slice(0, 3).map(m => m.mes).sort((a, b) => a - b);
  }
}

/** Cuánto se aleja un mes del ideal (menos es mejor): distancia a la temperatura ideal más los días de lluvia. */
function puntajeMes(m: ClimaDeMes): number {
  return Math.abs((m.maxima ?? 0) - TEMPERATURA_IDEAL) + PESO_DIA_DE_LLUVIA * m.diasDeLluvia;
}
