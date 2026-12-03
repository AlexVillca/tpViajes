import { Component, HostListener, inject, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminService, ResumenAdmin } from '../../core/service/admin.service';
import { AdminCatalogoComponent } from './admin-catalogo/admin-catalogo.component';
import { AdminComentariosComponent } from './admin-comentarios/admin-comentarios.component';
import { AdminReportesComponent } from './admin-reportes/admin-reportes.component';
import { AdminUsuariosComponent } from './admin-usuarios/admin-usuarios.component';
import { AdminEstadisticasComponent } from './admin-estadisticas/admin-estadisticas.component';
import { AdminRegistroComponent } from './admin-registro/admin-registro.component';
import { AdminMensajesComponent } from './admin-mensajes/admin-mensajes.component';
import { PopUpConfirmarComponent } from '../utils/pop-up-confirmar/pop-up-confirmar.component';
import { NumeroPipe } from '../../core/i18n/idioma.pipes';
import { ConCambiosSinGuardar } from '../../core/auth/cambios-sin-guardar.guard';

type Pestania = 'catalogo' | 'comentarios' | 'reportes' | 'usuarios' | 'mensajes' | 'estadisticas' | 'registro';

/**
 * Panel de administración: números generales y una pestaña por tarea (catálogo, moderación, usuarios,
 * mensajes de contacto, gráficos y registro). Si el catálogo tiene cambios sin guardar, pregunta antes de
 * perderlos: al cambiar de pestaña, al salir de /admin (guarda de la ruta) y al cerrar o recargar la pestaña.
 */
@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, TranslatePipe, NumeroPipe, AdminCatalogoComponent, AdminComentariosComponent, AdminReportesComponent,
    AdminUsuariosComponent, AdminMensajesComponent, AdminEstadisticasComponent, AdminRegistroComponent, PopUpConfirmarComponent],
  templateUrl: './admin.component.html'
})
export class AdminComponent implements OnInit, ConCambiosSinGuardar {
  private readonly admin = inject(AdminService);
  @ViewChild(AdminCatalogoComponent) private catalogo?: AdminCatalogoComponent;

  resumen: ResumenAdmin | null = null;
  errorResumen = '';
  pestania: Pestania = 'catalogo';
  readonly pestanias: Pestania[] = ['catalogo', 'comentarios', 'reportes', 'usuarios', 'mensajes', 'estadisticas', 'registro'];
  /** Pestaña a la que se quiso ir con cambios sin guardar (espera la confirmación). */
  pestaniaPendiente: Pestania | null = null;
  /** Salida de /admin que espera la confirmación: se resuelve con lo que elija la persona. */
  private salidaPendiente: ((salir: boolean) => void) | null = null;

  /** Hay cambios del catálogo que se perderían. */
  get hayCambiosSinGuardar(): boolean {
    return this.pestania === 'catalogo' && !!this.catalogo?.hayCambios;
  }

  /** País con cambios sin guardar, para el texto de la confirmación. */
  get paisConCambios(): string {
    return this.catalogo?.original?.nombre ?? '';
  }

  get preguntando(): boolean {
    return this.pestaniaPendiente !== null || this.salidaPendiente !== null;
  }

  ngOnInit(): void {
    window.scrollTo(0, 0);
    this.cargarResumen();
  }

  cargarResumen(): void {
    this.admin.getResumen().subscribe({
      next: resumen => { this.resumen = resumen; this.errorResumen = ''; },
      error: (e: Error) => { this.errorResumen = e.message; }
    });
  }

  /** Cambia de pestaña; si el catálogo tiene cambios sin guardar, primero pregunta. */
  elegirPestania(destino: Pestania): void {
    if (destino === this.pestania) return;
    if (this.hayCambiosSinGuardar) {
      this.pestaniaPendiente = destino;
      return;
    }
    this.pestania = destino;
  }

  /** Flechas izquierda/derecha entre pestañas, e Inicio y Fin para la primera y la última (patrón de tabs accesibles). */
  moverPestania(evento: KeyboardEvent, actual: Pestania): void {
    const i = this.pestanias.indexOf(actual);
    const ultima = this.pestanias.length - 1;
    const siguiente = evento.key === 'ArrowRight' ? i + 1 : evento.key === 'ArrowLeft' ? i - 1
      : evento.key === 'Home' ? 0 : evento.key === 'End' ? ultima : null;
    if (siguiente === null) return;
    evento.preventDefault();
    const destino = this.pestanias[(siguiente + this.pestanias.length) % this.pestanias.length];
    this.elegirPestania(destino);
    if (this.pestania === destino) document.getElementById(`pestania-${destino}`)?.focus();
  }

  /** La persona eligió descartar los cambios: sigue adonde quería ir. */
  descartarYSeguir(): void {
    if (this.pestaniaPendiente) {
      this.pestania = this.pestaniaPendiente;
      this.pestaniaPendiente = null;
      setTimeout(() => document.getElementById(`pestania-${this.pestania}`)?.focus());
    }
    this.salidaPendiente?.(true);
    this.salidaPendiente = null;
  }

  /** La persona eligió quedarse: no se pierde nada. */
  quedarse(): void {
    this.pestaniaPendiente = null;
    this.salidaPendiente?.(false);
    this.salidaPendiente = null;
  }

  /** Lo consulta la guarda de la ruta antes de salir de /admin. */
  puedeSalir(): boolean | Promise<boolean> {
    if (!this.hayCambiosSinGuardar) return true;
    return new Promise(resolver => { this.salidaPendiente = resolver; });
  }

  /** Al cerrar o recargar la pestaña del navegador solo se puede mostrar el aviso propio del navegador. */
  @HostListener('window:beforeunload', ['$event'])
  avisarAntesDeCerrar(evento: BeforeUnloadEvent): void {
    if (!this.hayCambiosSinGuardar) return;
    evento.preventDefault();
    evento.returnValue = '';
  }
}
