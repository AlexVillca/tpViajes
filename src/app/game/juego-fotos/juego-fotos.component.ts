import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { PaisesService } from '../../core/service/paises.service';
import { DatoPipe } from '../../core/i18n/idioma.pipes';
import { Atraccion, Ciudad, Pais } from '../../models/interface/pais.interface';
import { normalizarTexto } from '../../core/utils/texto.util';

/** Una ciudad del catálogo con su país (para las opciones). */
interface CiudadDePais { pais: Pais; ciudad: Ciudad; }
/** Una foto del juego: la atracción y dónde está. */
interface Foto extends CiudadDePais { atraccion: Atraccion; }

const INTENTOS_POR_FOTO = 2;

/**
 * Modo "¿Dónde es esta foto?" del minijuego: muestra la foto de una atracción y hay que elegir en qué ciudad
 * está, entre 4 opciones. Usa solo las fotos guardadas en la app (las 458 con licencia libre). Tiene las mismas
 * reglas que el de banderas (dos intentos por foto y racha de aciertos), pero no tiene ranking: todo pasa en el
 * navegador y la mejor racha vale para esta visita.
 */
@Component({
  selector: 'app-juego-fotos',
  standalone: true,
  imports: [CommonModule, TranslatePipe, DatoPipe],
  templateUrl: './juego-fotos.component.html'
})
export class JuegoFotosComponent implements OnInit, OnDestroy {
  private readonly paisesService = inject(PaisesService);

  cargando = true;
  error = '';
  foto: Foto | null = null;
  opciones: CiudadDePais[] = [];
  /** La pregunta ya se resolvió (acertó o se le acabaron los intentos): se muestra la respuesta. */
  resuelta = false;
  elegidas = new Set<CiudadDePais>();
  mensaje = '';
  acerto = false;
  racha = 0;
  mejorRacha = 0;

  private fotos: Foto[] = [];
  private ciudades: CiudadDePais[] = [];
  private recientes: Foto[] = [];
  private errores = 0;
  private temporizador?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.paisesService.getPaises().subscribe({
      next: paises => {
        for (const pais of paises) {
          for (const ciudad of pais.ciudades ?? []) {
            this.ciudades.push({ pais, ciudad });
            for (const atraccion of ciudad.atracciones ?? []) {
              // Solo las fotos guardadas en la app: los links externos pueden estar rotos.
              if (atraccion.imagen?.startsWith('assets/')) this.fotos.push({ pais, ciudad, atraccion });
            }
          }
        }
        this.cargando = false;
        if (this.fotos.length === 0 || this.ciudades.length < 4) {
          this.error = 'juego.fotos.sinFotos';
          return;
        }
        this.siguiente();
      },
      error: (e: Error) => { this.cargando = false; this.error = e.message; }
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.temporizador);
  }

  /** Elige una foto al azar (que no haya salido hace poco) y arma cuatro opciones de ciudades distintas. */
  siguiente(): void {
    clearTimeout(this.temporizador);
    const noRecientes = this.fotos.filter(f => !this.recientes.includes(f));
    const disponibles = noRecientes.length ? noRecientes : this.fotos;
    const foto = disponibles[Math.floor(Math.random() * disponibles.length)];
    this.recientes = [...this.recientes, foto].slice(-20);
    // Las opciones incorrectas no pueden ser la misma ciudad con otro nombre (Estambul está dos veces en el
    // catálogo: "parte europea" y "parte asiática"), ni repetirse entre sí.
    const vistas = new Set([nombreBase(foto.ciudad.nombre)]);
    const otras: CiudadDePais[] = [];
    for (const c of mezclar(this.ciudades)) {
      const nombre = nombreBase(c.ciudad.nombre);
      if (vistas.has(nombre)) continue;
      vistas.add(nombre);
      otras.push(c);
      if (otras.length === 3) break;
    }
    this.foto = foto;
    this.opciones = mezclar([{ pais: foto.pais, ciudad: foto.ciudad }, ...otras]);
    this.resuelta = false;
    this.elegidas = new Set();
    this.mensaje = '';
    this.acerto = false;
    this.errores = 0;
  }

  esCorrecta(opcion: CiudadDePais): boolean {
    return !!this.foto && opcion.pais.id === this.foto.pais.id && opcion.ciudad.nombre === this.foto.ciudad.nombre;
  }

  /** Verde la correcta (cuando ya se resolvió) y rojo las elegidas que no eran. */
  claseOpcion(opcion: CiudadDePais): string {
    if (this.resuelta && this.esCorrecta(opcion)) return '!border-exito-vivo !bg-exito-vivo !text-white';
    if (this.elegidas.has(opcion) && !this.esCorrecta(opcion)) return '!border-peligro-vivo !bg-peligro-vivo !text-white';
    return '';
  }

  elegir(opcion: CiudadDePais): void {
    if (this.resuelta || this.elegidas.has(opcion)) return;
    this.elegidas.add(opcion);
    if (this.esCorrecta(opcion)) {
      this.racha++;
      this.mejorRacha = Math.max(this.mejorRacha, this.racha);
      this.terminar(true);
      return;
    }
    this.errores++;
    if (this.errores < INTENTOS_POR_FOTO) {
      this.mensaje = 'juego.fotos.incorrecto';
      return;
    }
    this.racha = 0;
    this.terminar(false);
  }

  private terminar(acerto: boolean): void {
    this.resuelta = true;
    this.acerto = acerto;
    this.mensaje = acerto ? 'juego.fotos.correcto' : 'juego.fotos.agotados';
    this.temporizador = setTimeout(() => this.siguiente(), 3500);
  }
}

/** Nombre de una ciudad sin la aclaración final entre paréntesis ni tildes: "Estambul (parte europea)" -> "estambul". */
function nombreBase(nombre: string): string {
  return normalizarTexto(nombre.replace(/\s*\([^)]*\)\s*$/, ''));
}

/** Copia mezclada con Fisher-Yates: todos los órdenes son igual de probables. */
function mezclar<T>(lista: T[]): T[] {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}
