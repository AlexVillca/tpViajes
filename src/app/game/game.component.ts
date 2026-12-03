import { Component, DestroyRef, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FeedbackService } from '../core/service/feedback.service';
import { IdUsuarioService } from '../core/service/id-usuario.service';
import { UsuariosService, RankingItem } from '../core/service/usuarios.service';
import { JuegoService, OpcionJuego, PreguntaJuego, ResultadoRespuesta } from '../core/service/juego.service';
import { TranslatePipe } from '@ngx-translate/core';
import { DatoPipe } from '../core/i18n/idioma.pipes';
import { JuegoFotosComponent } from './juego-fotos/juego-fotos.component';

/** Una opción en pantalla: el país y si ya terminó su animación de entrada. */
type OpcionEnPantalla = OpcionJuego & { visible: boolean };

/**
 * Minijuego "adiviná el país por la bandera". El servidor arma cada pregunta (una bandera y 4 opciones),
 * sabe cuál es la correcta y lleva el puntaje: acá solo se muestra la pregunta y se manda la opción
 * elegida. Hay 2 intentos por pregunta; al segundo error termina la racha y, si hay sesión y fue
 * récord, el servidor lo guarda. Después se refresca el top 3 del ranking.
 */
@Component({
  selector: 'app-game',
  standalone: true,
  imports: [CommonModule, TranslatePipe, DatoPipe, JuegoFotosComponent],
  templateUrl: './game.component.html'
})
export class GameComponent implements OnInit, OnDestroy {
  private readonly juego = inject(JuegoService);
  private readonly idUsuarioService = inject(IdUsuarioService);
  private readonly servicioUsuario = inject(UsuariosService);
  private readonly feedback = inject(FeedbackService);
  private readonly destroyRef = inject(DestroyRef);

  /** Modo de juego: banderas (corrige el servidor y tiene ranking) o fotos (sin ranking). */
  modo: 'banderas' | 'fotos' = 'banderas';
  topUsuarios: RankingItem[] = [];
  pregunta: PreguntaJuego | null = null;
  opciones: OpcionEnPantalla[] = [];
  /** Id del país correcto: el servidor lo dice recién cuando la pregunta se resolvió. */
  respuesta: string | null = null;
  mensaje = '';
  intentos = 0;
  opcionesDesHabilitadas = false;
  puntaje = 0;
  mejorPuntaje = 0;
  banderaVisible = false;
  flag = false;
  errorJuego = '';
  errorRanking = '';

  private partidaId: string | null = null;
  private enviando = false;
  private temporizadores: ReturnType<typeof setTimeout>[] = [];

  ngOnInit(): void {
    this.empezarPartida();
    this.cargarTop3();

    // Mientras se está en la página, el récord que se muestra es el de la cuenta de la sesión.
    this.idUsuarioService.id$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => {
      this.flag = id !== null;
      if (id === null) {
        this.mejorPuntaje = 0;
        return;
      }
      this.servicioUsuario.getUsuarioById(id).subscribe({
        next: (usuario) => { this.mejorPuntaje = usuario.mejorPuntaje || 0; },
        error: () => { this.mejorPuntaje = 0; }
      });
    });
  }

  ngOnDestroy(): void {
    this.temporizadores.forEach(clearTimeout);
  }

  cargarTop3() {
    this.servicioUsuario.getRanking(3).subscribe({
      next: (ranking) => {
        this.errorRanking = '';
        this.topUsuarios = ranking;
      },
      error: (e) => {
        this.errorRanking = e.message;
        this.topUsuarios = [];
      }
    });
  }

  /** Pide una partida nueva al servidor (la primera, o si la anterior venció). */
  empezarPartida(): void {
    this.juego.nuevaPartida().subscribe({
      next: (partida) => {
        this.partidaId = partida.id;
        this.puntaje = partida.puntaje;
        this.mostrarPregunta(partida.pregunta);
      },
      error: (e: Error) => this.mostrarError(e.message)
    });
  }

  verificarRespuesta(opcion: OpcionJuego) {
    if (!this.partidaId || this.opcionesDesHabilitadas || this.enviando) return;
    this.enviando = true;
    this.juego.responder(this.partidaId, opcion.id).subscribe({
      next: (resultado) => {
        this.enviando = false;
        this.procesar(resultado);
      },
      error: (e: Error) => {
        this.enviando = false;
        // Si el servidor se reinició o la partida quedó abandonada mucho tiempo, se empieza otra.
        if (e.message === 'mensajes.juegoPartidaVencida') {
          this.feedback.error(e.message);
          this.empezarPartida();
          return;
        }
        this.feedback.error(e.message);
      }
    });
  }

  private procesar(resultado: ResultadoRespuesta): void {
    this.puntaje = resultado.puntaje;

    if (resultado.correcta) {
      this.mensaje = 'mensajes.juegoCorrecto';
      this.respuesta = resultado.respuesta ?? null;
      this.opcionesDesHabilitadas = true;
      this.esperar(() => this.mostrarPregunta(resultado.siguiente ?? null), 2000);
      return;
    }

    this.intentos++;
    if (!resultado.terminada) {
      this.mensaje = 'mensajes.juegoIncorrecto';
      return;
    }

    // Segundo error: terminó la racha. Con sesión, el servidor ya guardó el récord si correspondía.
    this.mensaje = 'mensajes.juegoAgotados';
    this.respuesta = resultado.respuesta ?? null;
    this.opcionesDesHabilitadas = true;
    const recordAnterior = this.mejorPuntaje;
    this.mejorPuntaje = Math.max(this.mejorPuntaje, resultado.mejorPuntaje ?? resultado.puntajeFinal ?? 0);
    if (this.flag && this.mejorPuntaje > recordAnterior) this.cargarTop3();
    this.esperar(() => this.mostrarPregunta(resultado.siguiente ?? null), 2000);
  }

  private mostrarPregunta(pregunta: PreguntaJuego | null): void {
    if (!pregunta) {
      this.mostrarError('mensajes.juegoSinPaises');
      return;
    }
    this.errorJuego = '';
    this.pregunta = pregunta;
    this.opciones = pregunta.opciones.map(opcion => ({ ...opcion, visible: false }));
    this.respuesta = null;
    this.intentos = 0;
    this.mensaje = '';
    this.opcionesDesHabilitadas = false;

    // Pequeñas demoras para la animación de aparición de la bandera y las opciones.
    this.banderaVisible = false;
    this.esperar(() => { this.banderaVisible = true; }, 200);
    this.esperar(() => this.opciones.forEach(opcion => { opcion.visible = true; }), 100);
  }

  private mostrarError(mensaje: string): void {
    this.errorJuego = mensaje;
    this.pregunta = null;
    this.opciones = [];
    this.mensaje = '';
  }

  /** setTimeout que se cancela solo si se sale de la página antes de que se cumpla. */
  private esperar(accion: () => void, ms: number): void {
    const temporizador = setTimeout(() => {
      this.temporizadores = this.temporizadores.filter(t => t !== temporizador);
      accion();
    }, ms);
    this.temporizadores.push(temporizador);
  }
}
