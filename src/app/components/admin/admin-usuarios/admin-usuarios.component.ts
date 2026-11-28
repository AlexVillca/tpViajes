import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminService, UsuarioAdmin } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { FechaPipe, NumeroPipe } from '../../../core/i18n/idioma.pipes';

/**
 * Cuentas de la app, sin datos sensibles (ni email ni contraseña): rol, alta, actividad y estado.
 * Si una cuenta quedó frenada por el límite de intentos de login, el admin la puede desbloquear.
 * El rol no se cambia desde acá: se asigna solo con el script db/hacer-admin.js.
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

  usuarios: UsuarioAdmin[] = [];
  cargando = true;
  error = '';
  filtro = '';
  desbloqueando: string | null = null;

  ngOnInit(): void {
    this.admin.getUsuarios().subscribe({
      next: lista => { this.usuarios = lista; this.cargando = false; },
      error: (e: Error) => { this.error = e.message; this.cargando = false; }
    });
  }

  /** Las cuentas frenadas van primero; el resto, en el orden que llega (las más nuevas primero). */
  get visibles(): UsuarioAdmin[] {
    const f = this.filtro.trim().toLowerCase();
    const filtrados = f ? this.usuarios.filter(u => u.username.toLowerCase().includes(f)) : this.usuarios;
    return [...filtrados].sort((a, b) => Number(b.bloqueoSegundos > 0) - Number(a.bloqueoSegundos > 0));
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
