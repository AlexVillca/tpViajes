import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged, Subject, Subscription } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminService, TAMANIO_PAGINA_ADMIN, UsuarioAdmin } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { FechaPipe, NumeroPipe } from '../../../core/i18n/idioma.pipes';

/**
 * Cuentas de la app, sin datos sensibles (ni email ni contraseña): rol, alta, actividad y estado. Llegan de a
 * páginas y la búsqueda la hace el servidor; las cuentas con intentos de login frenados vienen primero.
 * El admin las puede desbloquear. El rol no se cambia desde acá: se asigna solo con el script db/hacer-admin.js.
 */
@Component({
  selector: 'app-admin-usuarios',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, FechaPipe, NumeroPipe],
  templateUrl: './admin-usuarios.component.html'
})
export class AdminUsuariosComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly feedback = inject(FeedbackService);
  private readonly destroyRef = inject(DestroyRef);

  usuarios: UsuarioAdmin[] = [];
  cargando = true;
  cargandoMas = false;
  /** La última página llegó completa: puede haber más en el servidor. */
  hayMas = false;
  error = '';
  filtro = '';
  desbloqueando: string | null = null;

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
    const desde = mas ? this.usuarios.length : 0;
    this.pedido = this.admin.getUsuarios({ desde, q: this.filtro }).subscribe({
      next: lista => {
        const yaEstan = new Set(this.usuarios.map(u => u.id));
        this.usuarios = mas ? [...this.usuarios, ...lista.filter(u => !yaEstan.has(u.id))] : lista;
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

  get frenados(): number {
    return this.usuarios.filter(u => u.bloqueoSegundos > 0).length;
  }

  /** Minutos que le faltan a una cuenta frenada (redondeado para arriba, nunca menos de 1). */
  minutos(usuario: UsuarioAdmin): number {
    return Math.max(1, Math.ceil(usuario.bloqueoSegundos / 60));
  }

  desbloquear(usuario: UsuarioAdmin): void {
    if (this.desbloqueando) return;
    this.desbloqueando = usuario.id;
    this.admin.desbloquearUsuario(usuario.id).subscribe({
      next: () => {
        usuario.bloqueoSegundos = 0;
        this.desbloqueando = null;
        this.feedback.success('admin.usuarios.desbloqueado');
      },
      error: (e: Error) => { this.desbloqueando = null; this.feedback.error(e.message); }
    });
  }
}
