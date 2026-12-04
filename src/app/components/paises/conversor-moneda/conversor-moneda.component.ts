import { Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { CurrencyService } from '../../../core/service/currency.service';
import { TranslatePipe } from '@ngx-translate/core';
import { NumeroPipe, FechaPipe } from '../../../core/i18n/idioma.pipes';

/**
 * Conversor de moneda: convierte un monto desde una moneda base (ARS, USD, EUR…) a la moneda del
 * país, usando cotizaciones traídas de una API pública. Muestra la tasa y la fecha de actualización.
 */
@Component({
  selector: 'app-conversor-moneda',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, NumeroPipe, FechaPipe],
  templateUrl: './conversor-moneda.component.html'
})
export class ConversorMonedaComponent implements OnInit, OnChanges, OnDestroy {
  @Input() monedaPais?: string;

  private currencyService = inject(CurrencyService);

  monedasBase = ['ARS', 'USD', 'EUR', 'BRL', 'CLP', 'MXN', 'GBP'];

  /**
   * Las monedas que se pueden elegir como origen: todas menos la del país. Antes, en Argentina, la cuenta
   * era de pesos a pesos (1000 ARS = 1000 ARS).
   */
  get opcionesBase(): string[] {
    return this.monedasBase.filter(moneda => moneda !== this.monedaDestino);
  }

  monedaDestino: string | null = null;
  baseSeleccionada = 'ARS';
  monto = 1000;

  private tasas: Record<string, number> = {};
  ultimaActualizacion = '';

  cargando = false;
  error: string | null = null;
  private pedido?: Subscription;

  ngOnInit(): void {
    this.elegirMoneda();
  }

  // Si cambia el país sin salir de la página (por ejemplo, con "Atrás"), cambia la moneda: se vuelve a cargar.
  ngOnChanges(cambios: SimpleChanges): void {
    if (cambios['monedaPais'] && !cambios['monedaPais'].firstChange) this.elegirMoneda();
  }

  ngOnDestroy(): void {
    this.pedido?.unsubscribe();
  }

  private elegirMoneda(): void {
    this.pedido?.unsubscribe();
    this.tasas = {};
    this.ultimaActualizacion = '';
    this.error = null;
    this.cargando = false;
    this.monedaDestino = this.currencyService.extraerCodigoIso(this.monedaPais);
    if (this.baseSeleccionada === this.monedaDestino) this.baseSeleccionada = this.opcionesBase[0];
    if (this.monedaDestino) {
      this.cargarTasas();
    }
  }

  cargarTasas(): void {
    // Un pedido anterior que todavía no llegó se cancela, para que no pise al nuevo.
    this.pedido?.unsubscribe();
    this.cargando = true;
    this.error = null;
    this.pedido = this.currencyService.getTasas(this.baseSeleccionada).subscribe({
      next: (data) => {
        this.tasas = data.rates;
        this.ultimaActualizacion = data.ultimaActualizacion;
        this.cargando = false;
      },
      error: (err) => {
        this.error = err?.message ?? 'mensajes.cotizaciones';
        this.cargando = false;
      }
    });
  }

  get tasa(): number | null {
    if (!this.monedaDestino) {
      return null;
    }
    return this.tasas[this.monedaDestino] ?? null;
  }

  /** El monto está vacío (se borró el número). */
  get sinMonto(): boolean {
    return this.monto === null || this.monto === undefined || Number.isNaN(Number(this.monto));
  }

  get resultado(): number | null {
    const tasa = this.tasa;
    if (tasa === null || this.monto === null || this.monto === undefined) {
      return null;
    }
    return this.monto * tasa;
  }
}
