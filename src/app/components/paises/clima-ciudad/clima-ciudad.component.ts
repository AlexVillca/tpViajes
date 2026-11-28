import { Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { ClimaService, ClimaActual } from '../../../core/service/clima.service';
import { TranslatePipe } from '@ngx-translate/core';
import { NumeroPipe } from '../../../core/i18n/idioma.pipes';
import { IdiomaService } from '../../../core/i18n/idioma.service';

@Component({
  selector: 'app-clima-ciudad',
  standalone: true,
  imports: [CommonModule, TranslatePipe, NumeroPipe],
  templateUrl: './clima-ciudad.component.html'
})
export class ClimaCiudadComponent implements OnInit, OnChanges, OnDestroy {
  @Input() ciudad?: string;
  @Input() codigoPais?: string | null;

  private climaService = inject(ClimaService);
  private idioma = inject(IdiomaService);

  clima: ClimaActual | null = null;
  cargando = false;
  error: string | null = null;
  private pedido?: Subscription;

  /** Día de la semana abreviado en el idioma actual (lun / Mon). */
  diaCorto(fecha: string): string {
    const d = new Date(`${fecha}T00:00:00`);
    const texto = new Intl.DateTimeFormat(this.idioma.locale, { weekday: 'short' }).format(d);
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  ngOnInit(): void {
    this.cargar();
  }

  // Si cambia la ciudad sin salir de la página (por ejemplo, con "Atrás"), se vuelve a pedir el clima.
  ngOnChanges(cambios: SimpleChanges): void {
    const cambio = cambios['ciudad'] ?? cambios['codigoPais'];
    if (cambio && !cambio.firstChange) this.cargar();
  }

  ngOnDestroy(): void {
    this.pedido?.unsubscribe();
  }

  private cargar(): void {
    // El pedido de la ciudad anterior se cancela, para que una respuesta tardía no la pise.
    this.pedido?.unsubscribe();
    this.clima = null;
    this.error = null;
    if (!this.ciudad) {
      this.cargando = false;
      this.error = 'mensajes.sinCiudadClima';
      return;
    }

    this.cargando = true;
    this.pedido = this.climaService.getClima(this.ciudad, this.codigoPais).subscribe({
      next: (data) => {
        this.clima = data;
        this.cargando = false;
      },
      error: (err) => {
        this.error = err?.message ?? 'mensajes.obtenerClima';
        this.cargando = false;
      }
    });
  }
}
