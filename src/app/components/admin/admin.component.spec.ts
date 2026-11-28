import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminComponent } from './admin.component';
import { AdminCatalogoComponent } from './admin-catalogo/admin-catalogo.component';
import { AdminService } from '../../core/service/admin.service';
import { PaisesService } from '../../core/service/paises.service';
import { FeedbackService } from '../../core/service/feedback.service';
import { Pais } from '../../models/interface/pais.interface';
import { proveerTraducciones } from '../../core/i18n/traducciones.providers';

describe('AdminComponent - cambios sin guardar del catálogo', () => {
  const italia: Pais = { id: 'it', nombre: 'Italia', visible: true, capital: 'Roma', ciudades: [{ nombre: 'Roma', atracciones: [] }] };
  let fixture: ComponentFixture<AdminComponent>;
  let panel: AdminComponent;

  beforeEach(() => {
    const admin = jasmine.createSpyObj('AdminService', ['getResumen', 'getComentarios', 'getMensajes']);
    admin.getResumen.and.returnValue(of({ usuarios: 1, comentarios: 0, valoraciones: 0, paises: 1, paisesOcultos: 0, reportes: 0 }));
    admin.getComentarios.and.returnValue(of([]));
    admin.getMensajes.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [AdminComponent],
      providers: [proveerTraducciones(),
        { provide: AdminService, useValue: admin },
        { provide: PaisesService, useValue: { getPaises: () => of([italia]) } },
        { provide: FeedbackService, useValue: jasmine.createSpyObj('FeedbackService', ['success', 'error']) }]
    });
    fixture = TestBed.createComponent(AdminComponent);
    panel = fixture.componentInstance;
    fixture.detectChanges();
  });

  /** Abre Italia en el catálogo y le cambia la capital sin guardar. */
  function editarSinGuardar(): void {
    const catalogo: AdminCatalogoComponent = fixture.debugElement.query(d => d.componentInstance instanceof AdminCatalogoComponent).componentInstance;
    catalogo.abrir(catalogo.paises[0]);
    catalogo.borrador!.capital = 'Milán';
    fixture.detectChanges();
  }

  const pestania = (nombre: string): HTMLButtonElement => fixture.nativeElement.querySelector(`#pestania-${nombre}`);
  const confirmacion = (): HTMLElement | null => fixture.nativeElement.querySelector('app-pop-up-confirmar');

  it('sin cambios, cambiar de pestaña no pregunta nada', () => {
    pestania('mensajes').click();
    fixture.detectChanges();
    expect(panel.pestania).toBe('mensajes');
    expect(confirmacion()).toBeNull();
  });

  it('con cambios, pregunta antes de cambiar de pestaña; "quedarse" no pierde nada', () => {
    editarSinGuardar();
    pestania('comentarios').click();
    fixture.detectChanges();
    expect(panel.pestania).toBe('catalogo');
    expect(confirmacion()?.textContent).toContain('Hay cambios sin guardar en Italia');
    panel.quedarse();
    fixture.detectChanges();
    expect(panel.pestania).toBe('catalogo');
    expect(panel.hayCambiosSinGuardar).toBeTrue();
  });

  it('con cambios, confirmar los descarta y va a la pestaña elegida', () => {
    editarSinGuardar();
    pestania('comentarios').click();
    panel.descartarYSeguir();
    fixture.detectChanges();
    expect(panel.pestania).toBe('comentarios');
    expect(confirmacion()).toBeNull();
  });

  it('al salir de /admin con cambios, la guarda de la ruta espera lo que elija la persona', async () => {
    expect(panel.puedeSalir()).toBeTrue();
    editarSinGuardar();
    const salida = panel.puedeSalir() as Promise<boolean>;
    fixture.detectChanges();
    expect(confirmacion()).not.toBeNull();
    panel.quedarse();
    expect(await salida).toBeFalse();
    const otraSalida = panel.puedeSalir() as Promise<boolean>;
    panel.descartarYSeguir();
    expect(await otraSalida).toBeTrue();
  });

  it('al cerrar o recargar la pestaña del navegador con cambios, pide el aviso del navegador', () => {
    // Se llama a la función directo: un "beforeunload" de verdad lo tomaría el corredor de tests como una recarga.
    const evento = () => jasmine.createSpyObj<BeforeUnloadEvent>('BeforeUnloadEvent', ['preventDefault']);
    const sinCambios = evento();
    panel.avisarAntesDeCerrar(sinCambios);
    expect(sinCambios.preventDefault).not.toHaveBeenCalled();
    editarSinGuardar();
    const conCambios = evento();
    panel.avisarAntesDeCerrar(conCambios);
    expect(conCambios.preventDefault).toHaveBeenCalled();
  });
});
