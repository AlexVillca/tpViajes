import { marcarViajeNuevo } from '../../../core/utils/viaje-nuevo.util';
import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FechaPipe } from '../../../core/i18n/idioma.pipes';
import { FeedbackService } from '../../../core/service/feedback.service';
import { MAX_VIAJES, Viaje, ViajesService } from '../../../core/service/viajes.service';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';

/** "Mis viajes": la lista de viajes del planificador, para crear uno nuevo, abrirlo o borrarlo. */
@Component({
  selector: 'app-lista-viajes',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslatePipe, FechaPipe, PopUpConfirmarComponent],
  templateUrl: './lista-viajes.component.html'
})
export class ListaViajesComponent implements OnInit {
  private readonly viajesService = inject(ViajesService);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);

  readonly maxViajes = MAX_VIAJES;
  viajes: Viaje[] = [];
  cargando = true;
  error = '';
  nombreNuevo = '';
  creando = false;
  /** El viaje que se está por borrar (mientras se muestra la confirmación). */
  aBorrar: Viaje | null = null;

  ngOnInit(): void {
    this.viajesService.getViajes().subscribe({
      next: viajes => { this.viajes = viajes; this.cargando = false; },
      error: (e: Error) => { this.error = e.message; this.cargando = false; }
    });
  }

  cantidadAtracciones(viaje: Viaje): number {
    return viaje.dias.reduce((suma, dia) => suma + dia.atracciones.length, 0);
  }

  /** Crea el viaje y lo abre para empezar a armarlo. */
  crear(): void {
    const nombre = this.nombreNuevo.trim();
    if (!nombre || this.creando || this.viajes.length >= MAX_VIAJES) return;
    this.creando = true;
    this.viajesService.crearViaje(nombre).subscribe({
      next: viaje => { marcarViajeNuevo(viaje.id); this.router.navigate(['/viajes', viaje.id]); },
      error: (e: Error) => { this.creando = false; this.feedback.error(e.message); }
    });
  }

  borrar(): void {
    const viaje = this.aBorrar;
    this.aBorrar = null;
    if (!viaje) return;
    this.viajesService.borrarViaje(viaje.id).subscribe({
      next: () => {
        this.viajes = this.viajes.filter(v => v.id !== viaje.id);
        this.feedback.success('viajes.borrado');
      },
      error: (e: Error) => this.feedback.error(e.message)
    });
  }
}
