import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminReportesComponent } from './admin-reportes.component';
import { AdminService, ComentarioReportado } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('AdminReportesComponent', () => {
  const reportado = (id: string, reportes: number): ComentarioReportado => ({
    id, mensaje: `Comentario ${id}`, ciudad: 'Roma', usuario: 'anabel', usuarioId: 'u1', paisId: 'it', pais: 'Italia',
    fecha: '2026-11-20T10:00:00Z', reportes, ultimoReporte: '2026-11-27T10:00:00Z'
  });

  function crear(lista: ComentarioReportado[]) {
    const admin = jasmine.createSpyObj('AdminService', ['getReportes', 'borrarComentario', 'descartarReportes']);
    admin.getReportes.and.returnValue(of(lista));
    admin.borrarComentario.and.returnValue(of(undefined));
    admin.descartarReportes.and.returnValue(of(undefined));
    const feedback = jasmine.createSpyObj('FeedbackService', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [AdminReportesComponent],
      providers: [proveerTraducciones(), { provide: AdminService, useValue: admin }, { provide: FeedbackService, useValue: feedback }]
    });
    const fixture = TestBed.createComponent(AdminReportesComponent);
    fixture.detectChanges();
    return { fixture, admin, feedback };
  }

  it('muestra cada comentario reportado con cuántos reportes tiene', () => {
    const { fixture } = crear([reportado('c1', 2), reportado('c2', 1)]);
    const items: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('li'));
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Comentario c1');
    expect(items[0].textContent).toContain('Reportes: 2');
    expect(items[0].textContent).toContain('Italia');
  });

  it('descartar los reportes pide confirmación y saca el comentario de la lista', () => {
    const { fixture, admin, feedback } = crear([reportado('c1', 2)]);
    let cambios = 0;
    fixture.componentInstance.cambio.subscribe(() => cambios++);
    const descartar = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(b => b.textContent?.includes('Descartar reportes'))!;
    descartar.click();
    expect(admin.descartarReportes).not.toHaveBeenCalled();

    fixture.componentInstance.confirmar();
    fixture.detectChanges();
    expect(admin.descartarReportes).toHaveBeenCalledWith('c1');
    expect(fixture.componentInstance.reportados.length).toBe(0);
    expect(feedback.success).toHaveBeenCalledWith('admin.reportes.descartado');
    expect(cambios).toBe(1, 'avisa al panel para actualizar el resumen');
  });

  it('borrar usa la misma ruta de moderación que la pestaña de comentarios', () => {
    const { fixture, admin } = crear([reportado('c1', 2)]);
    fixture.componentInstance.decision = { comentario: fixture.componentInstance.reportados[0], accion: 'borrar' };
    fixture.componentInstance.confirmar();
    expect(admin.borrarComentario).toHaveBeenCalledWith('c1');
    expect(admin.descartarReportes).not.toHaveBeenCalled();
  });

  it('sin reportes muestra un aviso', () => {
    const { fixture } = crear([]);
    expect(fixture.nativeElement.textContent).toContain('No hay comentarios reportados.');
  });
});
