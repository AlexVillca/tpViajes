import { PaisesService } from './../../../core/service/paises.service';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, EventEmitter, inject, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ComentariosService } from '../../../core/service/comentarios.service';
import { Comentario } from '../../../models/interface/pais.interface';
import { CiudadDataService } from '../../../core/service/ciudad-data.service';
import { PaisDataService } from '../../../core/service/pais-data.service';
import { IdUsuarioService } from '../../../core/service/id-usuario.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { TranslatePipe } from '@ngx-translate/core';
import { HttpErrorResponse } from '@angular/common/http';
import {finalize, take} from 'rxjs';
import {validarComentario, COMENTARIO_MAX} from '../../../core/utils/moderacion'

@Component({
  selector: 'app-comentarios',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, TranslatePipe],
  templateUrl: './comentarios.component.html'
})
export class ComentariosComponent {

  @Output()
  emitirComentario: EventEmitter<Comentario> = new EventEmitter();

  fb = inject(FormBuilder);
  cs = inject(ComentariosService);
  cds = inject(CiudadDataService);
  paisesService = inject(PaisesService);

  /** Límite de caracteres, para usarlo también en el HTML (maxlength y contador). */
readonly maxCaracteres = COMENTARIO_MAX;

/** true mientras se envía el comentario: evita que apreten el botón dos veces. */
enviando = false;

/**
 * Traduce el motivo de rechazo (code) a la clave del mensaje que ve el usuario.
 * COMMENT_EMPTY y COMMENT_TOO_SHORT no están a propósito: con el campo vacío
 * o muy corto no se muestra ningún aviso.
 */
private readonly ERRORES: Record<string, string> = {
  COMMENT_TOO_LONG: 'mensajes.comentarioLargo',
  COMMENT_URL: 'mensajes.comentarioSinLinks',
  COMMENT_EMAIL: 'mensajes.comentarioSinEmail',
  COMMENT_SPAM: 'mensajes.comentarioSpam',
  COMMENT_DUPLICATE: 'mensajes.comentarioDuplicado',
  COMMENT_RATE_LIMIT_HOUR: 'mensajes.comentarioLimiteHora',
  COMMENT_RATE_LIMIT_DAY: 'mensajes.comentarioLimiteDia'
};

  formulario = this.fb.nonNullable.group({
    comentario: ['', [Validators.minLength(3), Validators.maxLength(COMENTARIO_MAX)]]
  });

  /** Comentar es opcional: el botón se habilita solo con 3 o más caracteres. */
  get comentarioCorto(): boolean {
    return this.formulario.controls.comentario.value.trim().length < 3;
  }

  paisDataService = inject(PaisDataService);
  pais$ = this.paisDataService.pais$;
  nombreCiudad = '';
  idPais = '';
  feedback = inject(FeedbackService);
  private destroyRef = inject(DestroyRef);

  ngOnInit() {
    // Sigue al país mientras el formulario está en pantalla, y se corta solo al salir.
    this.pais$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(pais => {
      if (pais) {
        this.idPais = pais.id || '';
      }
    });
  }

  idUser = inject(IdUsuarioService);

 /**  agregarComentarioDb() {
    if (this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      return;
    }

    const comentarioString = this.formulario.getRawValue().comentario.trim();

    if (comentarioString.length < 3) {
      return;
    }

    // Lee la ciudad de ese momento y corta (take(1)): no deja una suscripción abierta por cada publicación.
    this.cds.ciudad$.pipe(take(1)).subscribe(ciudad => {
      if (ciudad) {
        this.nombreCiudad = ciudad.nombre;
      }
    });

    if (!this.idPais || !this.nombreCiudad) {
      this.feedback.error('mensajes.obtenerPaisCiudad');
      return;
    }

    // El autor lo pone el backend con el usuario de la sesión; acá se leen los datos que ya tiene la app,
    // sin pedirlos de nuevo al servidor y sin quedarse escuchando la sesión.
    const sesion = this.idUser.currentSession;
    if (!sesion) {
      this.feedback.error('mensajes.usuarioActual');
      return;
    }

    const nuevoComentario: Comentario = {
      mensaje: comentarioString,
      ciudad: this.nombreCiudad,
      paisId: this.idPais,
      usuarioId: sesion.id,
      usuario: sesion.username
    };

    this.cs.postComentario(nuevoComentario).subscribe({
      next: (comentario) => {
        this.emitirComentario.emit(comentario);
        this.formulario.reset({ comentario: '' });
        this.feedback.success('mensajes.comentarioPublicado');
      },
      error: (error) => {
        this.feedback.error(error.message);
      }
    });
  }*/

  /**
 * Publica el comentario.
 * Cómo: 1) si está vacío o muy corto, no hace nada (sin mensajes),
 * 2) lo pasa por el filtro: si hay link/email/spam muestra el aviso y corta,
 * 3) si tiene malas palabras, las cambia por **** y envía el texto ya censurado,
 * 4) si el servidor rechaza el comentario, muestra el motivo que mande.
 */
agregarComentarioDb() {
  if (this.enviando) return;

  const textoEscrito = this.formulario.getRawValue().comentario;

  // Vacío o menos de 3 caracteres: se ignora en silencio
  if (textoEscrito.trim().length < 3) return;

  // Filtro: rechaza links, emails y spam, y censura malas palabras
  const resultado = validarComentario(textoEscrito);
  if (!resultado.ok) {
    const clave = this.ERRORES[resultado.code];
    if (clave) this.feedback.error(clave);
    return;
  }
  const comentarioString = resultado.mensaje; // ya viene censurado

  // take(1): toma el valor actual de la ciudad y se desuscribe (antes quedaba abierta)
  this.cds.ciudad$.pipe(take(1)).subscribe(ciudad => {
    if (ciudad) {
      this.nombreCiudad = ciudad.nombre;
    }
  });

  if (!this.idPais || !this.nombreCiudad) {
    this.feedback.error('mensajes.obtenerPaisCiudad');
    return;
  }

  // El autor lo pone el backend con el usuario de la sesión; acá se leen los datos que ya tiene la app.
  const sesion = this.idUser.currentSession;
  if (!sesion) {
    this.feedback.error('mensajes.usuarioActual');
    return;
  }

  const nuevoComentario: Comentario = {
    mensaje: comentarioString,
    ciudad: this.nombreCiudad,
    paisId: this.idPais,
    usuarioId: sesion.id,
    usuario: sesion.username
  };

  this.enviando = true;

  this.cs.postComentario(nuevoComentario).pipe(
    finalize(() => (this.enviando = false)) // pase lo que pase, vuelve a habilitar el botón
  ).subscribe({
    next: (comentario) => {
      this.emitirComentario.emit(comentario);
      this.formulario.reset({ comentario: '' });
      this.feedback.success('mensajes.comentarioPublicado');
    },
    error: (error: HttpErrorResponse) => {
      // El servidor manda un "code" cuando rechaza un comentario
      const clave = this.ERRORES[error.error?.code];
      this.feedback.error(clave ?? 'mensajes.errorComentario');
    }
  });
}
}
