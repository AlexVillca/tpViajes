import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

const CLAVE = 'deruta_tema';

/**
 * Modo claro u oscuro de la app. La primera vez sigue la preferencia del sistema operativo (y la sigue
 * mientras la persona no elija); cuando elige con el botón, se recuerda en este navegador.
 * El modo oscuro es la clase "oscuro" en <html>: los colores de src/styles.css cambian solos.
 * index.html aplica lo mismo antes de que arranque Angular, para que la página no se vea clara un instante.
 */
@Injectable({ providedIn: 'root' })
export class TemaService {
  private readonly sistema = window.matchMedia('(prefers-color-scheme: dark)');
  private readonly oscuro = new BehaviorSubject(false);
  /** Avisa cada cambio de modo (lo usan los mapas, que pintan con colores propios). */
  readonly oscuro$ = this.oscuro.asObservable();
  esOscuro = false;

  constructor() {
    this.aplicar(this.elegido() ?? this.sistema.matches);
    // Si la persona no eligió, acompaña los cambios del sistema (por ejemplo, el modo oscuro automático de noche).
    this.sistema.addEventListener?.('change', (evento: MediaQueryListEvent) => {
      if (this.elegido() === null) this.aplicar(evento.matches);
    });
  }

  alternar(): void {
    const oscuro = !this.esOscuro;
    try { localStorage.setItem(CLAVE, oscuro ? 'oscuro' : 'claro'); } catch { /* sin almacenamiento: vale para esta visita */ }
    this.aplicar(oscuro);
  }

  /** Lo que eligió la persona, o null si todavía no eligió. */
  private elegido(): boolean | null {
    try {
      const valor = localStorage.getItem(CLAVE);
      return valor === 'oscuro' ? true : valor === 'claro' ? false : null;
    } catch {
      return null;
    }
  }

  private aplicar(oscuro: boolean): void {
    this.esOscuro = oscuro;
    document.documentElement.classList.toggle('oscuro', oscuro);
    this.oscuro.next(oscuro);
  }
}
