import { Component, inject } from '@angular/core';
import { Router, RouterLink, UrlSegment } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Página para las direcciones que no existen. Antes cualquier dirección mal escrita mandaba al inicio
 * sin explicar nada, y parecía que el link andaba mal.
 * Si la dirección solo difiere en mayúsculas de una página que existe ("/Paises", "/JUEGO"), lleva a esa página.
 */
@Component({
  selector: 'app-no-encontrada',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  templateUrl: './no-encontrada.component.html'
})
export class NoEncontradaComponent {
  private readonly router = inject(Router);

  /** La dirección que se pidió, para mostrarla tal cual la escribió la persona. */
  readonly direccion = decodificar(this.router.url);

  constructor() {
    this.irALaDireccionEnMinuscula();
  }

  private irALaDireccionEnMinuscula(): void {
    const arbol = this.router.parseUrl(this.router.url);
    const segmentos = arbol.root.children['primary']?.segments;
    const primero = segmentos?.[0]?.path ?? '';
    const enMinuscula = primero.toLowerCase();
    const paginas = new Set(this.router.config.map(ruta => ruta.path?.split('/')[0]).filter(Boolean));
    if (!segmentos || enMinuscula === primero || !paginas.has(enMinuscula)) return;
    // Solo el nombre de la página va en minúscula: el resto (un país, una ciudad) queda como vino.
    segmentos[0] = new UrlSegment(enMinuscula, segmentos[0].parameters);
    this.router.navigateByUrl(arbol, { replaceUrl: true });
  }
}

function decodificar(texto: string): string {
  try {
    return decodeURIComponent(texto);
  } catch {
    return texto;
  }
}
