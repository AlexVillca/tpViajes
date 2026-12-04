import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, ActivatedRouteSnapshot, RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';

const NOMBRE_APP = 'deRuta';

/**
 * Título de la pestaña del navegador. Cada ruta dice en "title" la clave de traducción de su página
 * (app.routes.ts) y acá se arma "Países · deRuta". Las páginas que muestran un dato (un país, una ciudad,
 * un viaje) ponen su propio título con establecer(). Al cambiar el idioma, el título se traduce solo.
 * Antes la pestaña decía siempre "de Ruta", así que con varias abiertas no se distinguía ninguna.
 */
@Injectable({ providedIn: 'root' })
export class TituloPaginaService extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly translate = inject(TranslateService);

  private clave: string | undefined;
  private propio: { pagina: ActivatedRouteSnapshot; texto: () => string } | null = null;

  constructor() {
    super();
    this.translate.onLangChange.subscribe(() => this.aplicar());
  }

  override updateTitle(estado: RouterStateSnapshot): void {
    this.clave = this.buildTitle(estado);
    // Una página puede poner su título antes de que termine la navegación (si el dato ya estaba en memoria):
    // ese título se respeta solo si es de la página a la que se llegó.
    let pagina = estado.root;
    while (pagina.firstChild) pagina = pagina.firstChild;
    if (this.propio?.pagina !== pagina) this.propio = null;
    this.aplicar();
  }

  /**
   * Título propio de la página actual. Recibe una función para que, si cambia el idioma, el título se
   * vuelva a armar con el nombre en el idioma nuevo.
   */
  establecer(ruta: ActivatedRoute, texto: () => string): void {
    this.propio = { pagina: ruta.snapshot, texto };
    this.aplicar();
  }

  private aplicar(): void {
    const propio = this.propio?.texto().trim();
    const texto = propio || (this.clave ? this.translate.instant(this.clave) : '');
    this.title.setTitle(texto ? `${texto} · ${NOMBRE_APP}` : NOMBRE_APP);
  }
}
