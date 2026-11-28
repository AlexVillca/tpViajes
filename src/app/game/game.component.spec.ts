import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { GameComponent } from './game.component';
import { JuegoService, PreguntaJuego, ResultadoRespuesta } from '../core/service/juego.service';
import { IdUsuarioService } from '../core/service/id-usuario.service';
import { UsuariosService } from '../core/service/usuarios.service';
import { FeedbackService } from '../core/service/feedback.service';
import { proveerTraducciones } from '../core/i18n/traducciones.providers';

describe('GameComponent - el servidor arma las preguntas y lleva el puntaje', () => {
  const pregunta = (bandera: string): PreguntaJuego => ({
    bandera,
    opciones: [
      { id: 'ar', nombre: 'Argentina' }, { id: 'br', nombre: 'Brasil' },
      { id: 'cl', nombre: 'Chile' }, { id: 'uy', nombre: 'Uruguay' }
    ]
  });

  let fixture: ComponentFixture<GameComponent>;
  let juego: jasmine.SpyObj<JuegoService>;
  let usuarios: jasmine.SpyObj<UsuariosService>;
  let feedback: jasmine.SpyObj<FeedbackService>;

  function crear(idSesion: string | null = 'cuenta-1') {
    juego = jasmine.createSpyObj('JuegoService', ['nuevaPartida', 'responder']);
    juego.nuevaPartida.and.returnValue(of({ id: 'p1', puntaje: 0, pregunta: pregunta('ar.svg') }));
    usuarios = jasmine.createSpyObj('UsuariosService', ['getRanking', 'getUsuarioById']);
    usuarios.getRanking.and.returnValue(of([]));
    usuarios.getUsuarioById.and.returnValue(of({ id: 'cuenta-1', username: 'viajera', email: 'v@mail.com', password: '', mejorPuntaje: 2, listasFavs: [] }));
    feedback = jasmine.createSpyObj('FeedbackService', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [GameComponent],
      providers: [proveerTraducciones(),
        { provide: JuegoService, useValue: juego },
        { provide: UsuariosService, useValue: usuarios },
        { provide: IdUsuarioService, useValue: { id$: new BehaviorSubject(idSesion) } },
        { provide: FeedbackService, useValue: feedback }]
    });
    fixture = TestBed.createComponent(GameComponent);
    fixture.detectChanges();
  }

  const botones = (): HTMLButtonElement[] => Array.from(fixture.nativeElement.querySelectorAll('.lista-opciones button'));
  const responderCon = (resultado: ResultadoRespuesta, indice = 0) => {
    juego.responder.and.returnValue(of(resultado));
    botones()[indice].click();
    fixture.detectChanges();
  };

  it('muestra la bandera y las cuatro opciones que manda el servidor', () => {
    crear();
    expect(juego.nuevaPartida).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('img').getAttribute('src')).toBe('ar.svg');
    expect(botones().map(b => b.textContent?.trim())).toEqual(['Argentina', 'Brasil', 'Chile', 'Uruguay']);
    expect(fixture.componentInstance.mejorPuntaje).toBe(2, 'el récord de la cuenta');
  });

  it('al acertar marca la correcta, suma el punto que dice el servidor y a los 2 segundos muestra la siguiente', fakeAsync(() => {
    crear();
    responderCon({ correcta: true, terminada: false, respuesta: 'ar', puntaje: 1, siguiente: pregunta('br.svg') });
    expect(juego.responder).toHaveBeenCalledOnceWith('p1', 'ar');
    expect(fixture.componentInstance.puntaje).toBe(1);
    expect(botones()[0].classList).toContain('correcto');
    expect(botones().every(b => b.disabled)).toBeTrue();
    tick(2000);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('img').getAttribute('src')).toBe('br.svg');
    expect(botones().some(b => b.disabled)).toBeFalse();
    tick(300);
  }));

  it('al segundo error muestra la correcta, toma el récord que guardó el servidor y refresca el ranking', fakeAsync(() => {
    crear();
    responderCon({ correcta: false, terminada: false, puntaje: 3 }, 1);
    expect(fixture.componentInstance.mensaje).toBe('mensajes.juegoIncorrecto');
    expect(botones().some(b => b.disabled)).toBeFalse();
    responderCon({ correcta: false, terminada: true, respuesta: 'ar', puntaje: 0, puntajeFinal: 3, mejorPuntaje: 3, siguiente: pregunta('cl.svg') }, 2);
    expect(fixture.componentInstance.mensaje).toBe('mensajes.juegoAgotados');
    expect(botones()[0].classList).toContain('correcto');
    expect(fixture.componentInstance.mejorPuntaje).toBe(3);
    expect(usuarios.getRanking).toHaveBeenCalledTimes(2);
    tick(2300);
  }));

  it('mientras espera la respuesta del servidor no manda otra', () => {
    crear();
    // Un Subject que nunca emite: el servidor todavía no contestó.
    juego.responder.and.returnValue(new Subject<ResultadoRespuesta>());
    const [primera, segunda] = botones();
    primera.click();
    segunda.click();
    expect(juego.responder).toHaveBeenCalledTimes(1);
  });

  it('si la partida venció en el servidor, avisa y empieza otra', () => {
    crear(null);
    juego.responder.and.returnValue(throwError(() => new Error('mensajes.juegoPartidaVencida')));
    botones()[0].click();
    expect(feedback.error).toHaveBeenCalledWith('mensajes.juegoPartidaVencida');
    expect(juego.nuevaPartida).toHaveBeenCalledTimes(2);
  });
});
