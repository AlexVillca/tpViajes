import { IdUsuarioService } from './../../../../core/service/id-usuario.service';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, HostListener, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, combineLatest, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { Comentario } from '../../../../models/interface/pais.interface';
import { ComentariosService } from '../../../../core/service/comentarios.service';
import { ComentariosComponent } from '../../comentarios/comentarios.component';
import { CiudadDataService } from '../../../../core/service/ciudad-data.service';
import { PaisDataService } from '../../../../core/service/pais-data.service';
import { FeedbackService } from '../../../../core/service/feedback.service';
import { PopUpConfirmarComponent } from '../../../utils/pop-up-confirmar/pop-up-confirmar.component';
import { TranslatePipe } from '@ngx-translate/core';
import { HttpErrorResponse } from '@angular/common/http';
import {validarComentario, COMENTARIO_MAX} from '../../../../core/utils/moderacion';
import { IdiomaService } from '../../../../core/i18n/idioma.service';
import { AutoajustarDirective } from '../../../utils/autoajustar/autoajustar.directive';
@Component({
  selector: 'app-comentarios-list',
  standalone: true,
  imports: [CommonModule, FormsModule, ComentariosComponent, PopUpConfirmarComponent, TranslatePipe, AutoajustarDirective],
  templateUrl: './comentarios-list.component.html'
})
export class ComentariosListComponent implements OnInit {
  listaComentarios: Comentario[] = [];

  flag = false;
  currentUserId = '';

  cargando = false;
  errorCarga = '';

  comentarioEnEdicionId: string | null = null;
  mensajeEditado = '';
  errorEdicion = '';

    /** Límite de caracteres, para usarlo también en el HTML (maxlength y contador). */
  readonly maxCaracteres = COMENTARIO_MAX;

  /** true mientras se guarda la edición: evita apretar el botón dos veces. */
  guardandoEdicion = false;

  /**
   * Traduce el motivo de rechazo (code) a la clave del mensaje que ve el usuario.
   */
  private readonly ERRORES: Record<string, string> = {
    COMMENT_TOO_SHORT: 'mensajes.comentarioMinimo',
    COMMENT_TOO_LONG: 'mensajes.comentarioLargo',
    COMMENT_URL: 'mensajes.comentarioSinLinks',
    COMMENT_EMAIL: 'mensajes.comentarioSinEmail',
    COMMENT_PHONE: 'mensajes.comentarioSinTelefono',
    COMMENT_SPAM: 'mensajes.comentarioSpam',
    COMMENT_CONTACT: 'mensajes.comentarioSinContacto'
  };

  private readonly idioma = inject(IdiomaService);

  /**
   * Muestra la fecha de publicación como día, mes y año ("29 de noviembre de 2026").
   * Cómo: usa Intl con el idioma de la página; si la fecha no llega o no es válida, no muestra nada.
   */
  formatearFecha(fecha?: string): string {
    const f = fecha ? new Date(fecha) : null;
    if (!f || isNaN(f.getTime())) return '';
    return new Intl.DateTimeFormat(this.idioma.esIngles ? 'en' : 'es-AR', { day: 'numeric', month: 'long', year: 'numeric' }).format(f);
  }

  comentarioAEliminar: Comentario | null = null;

  /** Id del comentario que tiene abierto el menú de los tres puntos (null = ninguno abierto). */
  menuAbiertoId: string | null = null;

  /** Comentario ajeno que el usuario quiere reportar (espera la confirmación). */
  comentarioAReportar: Comentario | null = null;
  /** Ids de los comentarios que ya reportó en esta visita: el botón pasa a decir "Reportado". */
  reportados = new Set<string>();

  /** Paginación local: se muestran primero los comentarios más nuevos. */
  readonly comentariosPorPagina = 5;
  paginaActual = 1;

  cds = inject(CiudadDataService);
  pds = inject(PaisDataService);
  cs = inject(ComentariosService);
  idUsuarioService = inject(IdUsuarioService);
  feedback = inject(FeedbackService);
  private destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    // Sigue la sesión mientras la lista está en pantalla (para mostrar u ocultar editar y borrar) y se corta al salir.
    this.idUsuarioService.id$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => {
      this.currentUserId = id ?? '';
      this.flag = !!id;
    });

    this.cargarComentarios();
  }

  /**
   * Pide a la API solo los comentarios de la ciudad y el país que se están viendo, y los vuelve a pedir
   * cada vez que cambia alguno de los dos. switchMap descarta la respuesta de una ciudad anterior si
   * llega tarde, y takeUntilDestroyed corta todo al salir de la pantalla.
   */
  private cargarComentarios(): void {
    combineLatest([this.pds.pais$, this.cds.ciudad$]).pipe(
      map(([pais, ciudad]) => ({ paisId: pais?.id ?? '', ciudad: ciudad?.nombre ?? '' })),
      distinctUntilChanged((a, b) => a.paisId === b.paisId && a.ciudad === b.ciudad),
      tap(() => {
        this.listaComentarios = [];
        this.paginaActual = 1;
        this.errorCarga = '';
        this.cargando = true;
      }),
      switchMap(({ paisId, ciudad }) => !paisId || !ciudad ? of([]) :
        this.cs.getComentarios(paisId, ciudad).pipe(
          catchError(error => {
            this.errorCarga = error.message;
            return of([]);
          })
        )),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(comentarios => {
      this.listaComentarios = comentarios;
      this.cargando = false;
    });
  }

  agregarComentarioDb(comentario: Comentario): void {
    this.listaComentarios = [...this.listaComentarios, comentario];
    this.paginaActual = 1;
  }

  esComentarioPropio(comentario: Comentario): boolean {
    return !!this.currentUserId && comentario.usuarioId === this.currentUserId;
  }

  iniciarEdicion(comentario: Comentario): void {
    if (!this.esComentarioPropio(comentario) || !comentario.id) {
      return;
    }

    this.comentarioEnEdicionId = comentario.id;
    this.mensajeEditado = comentario.mensaje;
    this.errorEdicion = '';
  }

  cancelarEdicion(): void {
    this.comentarioEnEdicionId = null;
    this.mensajeEditado = '';
    this.errorEdicion = '';
  }

    /**
 * Guarda la edición de un comentario propio.
 * Cómo: 1) lo pasa por el filtro: si hay link/email/spam o es muy corto,
 * muestra el motivo en el recuadro de edición y no guarda,
 * 2) si tiene malas palabras, las cambia por ****,
 * 3) si el servidor rechaza el cambio, muestra el motivo que mande.
 */
guardarEdicion(comentario: Comentario): void {
  if (!comentario.id || this.guardandoEdicion) {
    return;
  }

  const resultado = validarComentario(this.mensajeEditado);

  if (!resultado.ok) {
    this.errorEdicion = this.ERRORES[resultado.code] ?? 'mensajes.comentarioMinimo';
    return;
  }

  this.errorEdicion = '';
  this.guardandoEdicion = true;

  this.cs.updateComentario(comentario.id, { mensaje: resultado.mensaje }).subscribe({
    next: (comentarioActualizado) => {
      this.listaComentarios = this.listaComentarios.map((item) =>
        item.id === comentarioActualizado.id ? comentarioActualizado : item
      );

      this.guardandoEdicion = false;
      this.cancelarEdicion();
      this.feedback.success('mensajes.comentarioEditado');
    },
    error: (error: HttpErrorResponse | Error) => {
      this.guardandoEdicion = false;
      // Si el servidor rechazó el cambio manda un "code"; si el error es otro, el servicio ya trae la clave del mensaje.
      const code = error instanceof HttpErrorResponse ? error.error?.code : undefined;
      const clave = code ? this.ERRORES[code] : undefined;
      this.feedback.error(clave ?? (error instanceof HttpErrorResponse ? 'mensajes.errorComentario' : error.message));
    }
  });
}

  pedirEliminar(comentario: Comentario): void {
    if (!this.esComentarioPropio(comentario) || !comentario.id) {
      return;
    }

    this.comentarioAEliminar = comentario;
  }

  cancelarEliminar(): void {
    this.comentarioAEliminar = null;
  }

  confirmarEliminar(): void {
    if (!this.comentarioAEliminar?.id) {
      return;
    }

    const comentarioId = this.comentarioAEliminar.id;

    this.cs.deleteComentario(comentarioId).subscribe({
      next: () => {
        this.listaComentarios = this.listaComentarios.filter(
          (item) => item.id !== comentarioId
        );

        this.cancelarEliminar();
        this.paginaActual = Math.min(this.paginaActual, this.totalPaginas);
        this.feedback.success('mensajes.comentarioEliminado');
      },
      error: (error) => {
        this.feedback.error(error.message);
      }
    });
  }

  /** Solo se pueden reportar comentarios ajenos y con la sesión iniciada. */
  puedeReportar(comentario: Comentario): boolean {
    return this.flag && !!comentario.id && !this.esComentarioPropio(comentario);
  }

  /**
   * Los tres puntos aparecen en los comentarios ajenos (opción Reportar) y en el propio (opciones Editar y
   * Eliminar). Mientras estás editando tu comentario se esconden: ahí se ven Guardar y Cancelar.
   */
  tieneMenu(comentario: Comentario): boolean {
    if (this.puedeReportar(comentario)) return true;
    return this.esComentarioPropio(comentario) && !!comentario.id && this.comentarioEnEdicionId !== comentario.id;
  }

  /** "Editar" del menú: cierra el menú y pasa el comentario a modo edición. */
  editarDesdeMenu(comentario: Comentario): void {
    this.menuAbiertoId = null;
    this.iniciarEdicion(comentario);
  }

  /** "Eliminar" del menú: cierra el menú y pide confirmar antes de borrar. */
  eliminarDesdeMenu(comentario: Comentario): void {
    this.menuAbiertoId = null;
    this.pedirEliminar(comentario);
  }

  /**
   * Abre o cierra el menú de los tres puntos de un comentario.
   * Cómo: si ya estaba abierto lo cierra; si no, lo abre (y cierra el de otro comentario, porque
   * hay uno solo abierto a la vez). stopPropagation evita que este mismo clic llegue al documento,
   * que es quien cierra los menús al hacer clic afuera.
   */
  alternarMenu(id: string | undefined, evento: Event): void {
    evento.stopPropagation();
    this.menuAbiertoId = !id || this.menuAbiertoId === id ? null : id;
  }

  /** Cierra el menú de los tres puntos al hacer clic en cualquier otro lado de la página o al apretar Escape. */
  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  cerrarMenu(): void {
    this.menuAbiertoId = null;
  }

  pedirReportar(comentario: Comentario): void {
    this.menuAbiertoId = null;
    if (this.puedeReportar(comentario) && !this.reportados.has(comentario.id!)) {
      this.comentarioAReportar = comentario;
    }
  }

  confirmarReportar(): void {
    const comentario = this.comentarioAReportar;
    this.comentarioAReportar = null;
    if (!comentario?.id) return;
    const id = comentario.id;

    this.cs.reportarComentario(id).subscribe({
      next: () => {
        this.reportados.add(id);
        this.feedback.success('comentarios.reportado');
      },
      error: (error: Error) => {
        // Si ya lo había reportado antes, el botón también queda como "Reportado".
        if (error.message === 'comentarios.yaReportado') this.reportados.add(id);
        this.feedback.error(error.message);
      }
    });
  }

  /**
   * Tu comentario en esta ciudad, si ya comentaste (solo se permite uno por ciudad).
   * Mientras exista, en lugar del formulario se muestra este comentario con editar y eliminar;
   * si lo eliminás, vuelve a aparecer el formulario como si fuera la primera vez.
   */
  get miComentario(): Comentario | undefined {
    return this.getComentariosDeCiudadActual().find(c => this.esComentarioPropio(c));
  }

  /** Todos tus comentarios en esta ciudad: normalmente uno, pero si quedara más de uno se muestran todos. */
  get misComentarios(): Comentario[] {
    return this.getComentariosDeCiudadActual().filter(c => this.esComentarioPropio(c));
  }

  /** Los comentarios de los demás usuarios: son los que se paginan (el tuyo va aparte, arriba de todo). */
  get otrosComentarios(): Comentario[] {
    return this.getComentariosDeCiudadActual().filter(c => !this.esComentarioPropio(c));
  }

  get totalPaginas(): number {
    return Math.max(1, Math.ceil(this.otrosComentarios.length / this.comentariosPorPagina));
  }

  /** Comentarios de los demás en la página actual, del más nuevo al más viejo. */
  get comentariosPagina(): Comentario[] {
    const pagina = Math.min(this.paginaActual, this.totalPaginas);
    const inicio = (pagina - 1) * this.comentariosPorPagina;
    return [...this.otrosComentarios].reverse().slice(inicio, inicio + this.comentariosPorPagina);
  }

  paginaAnterior(): void {
    this.paginaActual = Math.max(1, this.paginaActual - 1);
  }

  paginaSiguiente(): void {
    this.paginaActual = Math.min(this.totalPaginas, this.paginaActual + 1);
  }

  /** La lista ya viene filtrada por la API: son solo los comentarios de esta ciudad de este país. */
  getComentariosDeCiudadActual(): Comentario[] {
    return this.listaComentarios;
  }
}


