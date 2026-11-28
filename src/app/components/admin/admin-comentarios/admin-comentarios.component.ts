import { Component, DestroyRef, EventEmitter, inject, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged, Subject, Subscription } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminService, ComentarioAdmin, TAMANIO_PAGINA_ADMIN } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { FechaPipe } from '../../../core/i18n/idioma.pipes';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';

/**
 * Moderación: los comentarios de a páginas (los más nuevos primero), con búsqueda y borrado con
 * confirmación. La búsqueda la hace el servidor, así encuentra también los que todavía no se cargaron.
 */
@Component({
  selector: 'app-admin-comentarios',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, FechaPipe, PopUpConfirmarComponent],
  templateUrl: './admin-comentarios.component.html'
})
export class AdminComentariosComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly feedback = inject(FeedbackService);
  private readonly destroyRef = inject(DestroyRef);
  @Output() cambio = new EventEmitter<void>();

  comentarios: ComentarioAdmin[] = [];
  cargando = true;
  cargandoMas = false;
  /** La última página llegó completa: puede haber más en el servidor. */
  hayMas = false;
  error = '';
  filtro = '';
  aBorrar: ComentarioAdmin | null = null;

  /** Cada tecla en el buscador pasa por acá; se busca cuando se deja de escribir un momento. */
  readonly busqueda = new Subject<string>();
  private pedido?: Subscription;

  ngOnInit(): void {
    this.busqueda.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cargar());
    this.cargar();
  }

  /** Pide la primera página con la búsqueda actual o, con "mas", la siguiente. */
  cargar(mas = false): void {
    this.pedido?.unsubscribe();
    if (mas) {
      this.cargandoMas = true;
    } else {
      this.cargando = true;
      this.error = '';
    }
    const desde = mas ? this.comentarios.length : 0;
    this.pedido = this.admin.getComentarios({ desde, q: this.filtro }).subscribe({
      next: lista => {
        // Si mientras tanto llegó un comentario nuevo, la página puede repetir alguno: se saltean los repetidos.
        const yaEstan = new Set(this.comentarios.map(c => c.id));
        this.comentarios = mas ? [...this.comentarios, ...lista.filter(c => !yaEstan.has(c.id))] : lista;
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
    const comentario = this.aBorrar;
    this.aBorrar = null;
    if (!comentario) return;
    this.admin.borrarComentario(comentario.id).subscribe({
      next: () => {
        this.comentarios = this.comentarios.filter(c => c.id !== comentario.id);
        this.feedback.success('admin.comentarios.borrado');
        this.cambio.emit();
      },
      error: (e: Error) => this.feedback.error(e.message)
    });
  }
}
