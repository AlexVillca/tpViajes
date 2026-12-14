import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminService, MensajeContacto, TAMANIO_PAGINA_ADMIN } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { FechaPipe } from '../../../core/i18n/idioma.pipes';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';

/**
 * Mensajes que llegan desde la página de Contacto, los más nuevos primero y de a páginas. Para responder,
 * el email abre Gmail en otra pestaña. Borrar un mensaje pide confirmación y no se puede deshacer.
 */
@Component({
  selector: 'app-admin-mensajes',
  standalone: true,
  imports: [CommonModule, TranslatePipe, FechaPipe, PopUpConfirmarComponent],
  templateUrl: './admin-mensajes.component.html'
})
export class AdminMensajesComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly feedback = inject(FeedbackService);

  mensajes: MensajeContacto[] = [];
  cargando = true;
  cargandoMas = false;
  /** La última página llegó completa: puede haber más en el servidor. */
  hayMas = false;
  error = '';
  aBorrar: MensajeContacto | null = null;
  private pedido?: Subscription;

  ngOnInit(): void {
    this.cargar();
  }

  /**
   * Link para responder: la página de redactar de Gmail con el destinatario puesto. Un link "mailto:" depende de
   * que la compu tenga un programa de correo asignado; sin eso, tocarlo no hacía nada.
   */
  linkResponder(email: string): string {
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}`;
  }

  /** Pide la primera página o, con "mas", la siguiente. */
  cargar(mas = false): void {
    this.pedido?.unsubscribe();
    if (mas) {
      this.cargandoMas = true;
    } else {
      this.cargando = true;
      this.error = '';
    }
    const desde = mas ? this.mensajes.length : 0;
    this.pedido = this.admin.getMensajes({ desde }).subscribe({
      next: lista => {
        const yaEstan = new Set(this.mensajes.map(m => m.id));
        this.mensajes = mas ? [...this.mensajes, ...lista.filter(m => !yaEstan.has(m.id))] : lista;
        this.hayMas = lista.length === TAMANIO_PAGINA_ADMIN;
        this.cargando = false;
        this.cargandoMas = false;
      },
      error: (e: Error) => {
        if (mas) this.feedback.error(e.message);
        else this.error = e.message;
        this.cargando = false;
        this.cargandoMas = false;
      }
    });
  }

  borrar(): void {
    const mensaje = this.aBorrar;
    this.aBorrar = null;
    if (!mensaje) return;
    this.admin.borrarMensaje(mensaje.id).subscribe({
      next: () => {
        this.mensajes = this.mensajes.filter(m => m.id !== mensaje.id);
        this.feedback.success('admin.mensajes.borrado');
      },
      error: (e: Error) => this.feedback.error(e.message)
    });
  }
}
