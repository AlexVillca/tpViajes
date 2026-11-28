import { Component, EventEmitter, inject, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminService, ComentarioReportado } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { FechaPipe } from '../../../core/i18n/idioma.pipes';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';

type Decision = { comentario: ComentarioReportado; accion: 'borrar' | 'descartar' };

/**
 * Comentarios reportados por los usuarios, los más reportados primero. Para cada uno, el admin decide:
 * borrar el comentario o descartar los reportes (el comentario sigue publicado). Las dos cosas piden confirmación.
 */
@Component({
  selector: 'app-admin-reportes',
  standalone: true,
  imports: [CommonModule, TranslatePipe, FechaPipe, PopUpConfirmarComponent],
  templateUrl: './admin-reportes.component.html'
})
export class AdminReportesComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly feedback = inject(FeedbackService);
  @Output() cambio = new EventEmitter<void>();

  reportados: ComentarioReportado[] = [];
  cargando = true;
  error = '';
  decision: Decision | null = null;

  ngOnInit(): void {
    this.admin.getReportes().subscribe({
      next: lista => { this.reportados = lista; this.cargando = false; },
      error: (e: Error) => { this.error = e.message; this.cargando = false; }
    });
  }

  confirmar(): void {
    const decision = this.decision;
    this.decision = null;
    if (!decision) return;
    const { comentario, accion } = decision;
    const pedido = accion === 'borrar' ? this.admin.borrarComentario(comentario.id) : this.admin.descartarReportes(comentario.id);
    pedido.subscribe({
      next: () => {
        this.reportados = this.reportados.filter(c => c.id !== comentario.id);
        this.feedback.success(accion === 'borrar' ? 'admin.reportes.borrado' : 'admin.reportes.descartado');
        this.cambio.emit();
      },
      error: (e: Error) => this.feedback.error(e.message)
    });
  }
}
