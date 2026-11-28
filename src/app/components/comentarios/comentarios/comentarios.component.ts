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
import { take } from 'rxjs';
import { FeedbackService } from '../../../core/service/feedback.service';
import { TranslatePipe } from '@ngx-translate/core';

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

  formulario = this.fb.nonNullable.group({
    comentario: ['', [Validators.minLength(3)]]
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

  agregarComentarioDb() {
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
  }
}
