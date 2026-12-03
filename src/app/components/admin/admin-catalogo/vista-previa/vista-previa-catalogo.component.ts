import { Component, EventEmitter, inject, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Atraccion, Ciudad } from '../../../../models/interface/pais.interface';
import { DialogoDirective } from '../../../utils/dialogo/dialogo.directive';
import { TarjetaAtraccionComponent } from '../../../paises/tarjeta-atraccion/tarjeta-atraccion.component';
import { MapaAtraccionesComponent } from '../../../paises/mapa-atracciones/mapa-atracciones.component';
import { IdiomaService } from '../../../../core/i18n/idioma.service';
import { esCoordenadaValida, Punto } from '../../../../core/utils/geo';
import { EstadoImagen, probarImagen } from '../../../../core/utils/imagen.util';
import { enIdioma, IdiomaVista } from '../../../../core/utils/vista-idioma.util';

/**
 * Vista previa de una atracción o de una ciudad antes de guardarla: muestra cómo la va a ver un visitante
 * (con la misma tarjeta y el mismo mapa que la página pública), en español o en inglés, más una lista de
 * chequeo con los datos obligatorios y algunos avisos que no impiden guardar.
 * No cambia nada por sí sola: el panel le pasa los datos ya calculados y recibe "cerrar" o "guardar".
 */
@Component({
  selector: 'app-vista-previa-catalogo',
  standalone: true,
  imports: [CommonModule, TranslatePipe, DialogoDirective, TarjetaAtraccionComponent, MapaAtraccionesComponent],
  templateUrl: './vista-previa-catalogo.component.html'
})
export class VistaPreviaCatalogoComponent implements OnInit {
  /** Ciudad que se está editando (si no hay atracción elegida, es la que se muestra). */
  @Input({ required: true }) ciudad!: Ciudad;
  /** Atracción a mostrar; null para mostrar la ciudad. */
  @Input() atraccion: Atraccion | null = null;
  /** Posición de la atracción dentro de la ciudad (desde 0). */
  @Input() indice = 0;
  /** Centro de la ciudad, o el punto medio de sus atracciones si no tiene (null si no hay referencia). */
  @Input() centro: Punto | null = null;
  /** Si la atracción queda a más de 50 km del centro, cuántos km. */
  @Input() km: number | null = null;
  /** Qué datos obligatorios se chequean (claves de admin.catalogo.vp.campos) y cuáles todavía faltan. */
  @Input() requeridos: string[] = [];
  @Input() incompletos: string[] = [];
  @Output() cerrar = new EventEmitter<void>();
  @Output() guardar = new EventEmitter<void>();

  private readonly traductor = inject(TranslateService);

  /** Idioma en el que se muestra la vista previa (arranca en el de la app). */
  idioma: IdiomaVista = inject(IdiomaService).esIngles ? 'en' : 'es';
  estadoImagen: EstadoImagen | 'probando' = 'sin';
  avisos: string[] = [];

  // Copias ya traducidas, armadas una sola vez por idioma (no en un getter: cambiarían en cada chequeo).
  vistaAtraccion: Atraccion | null = null;
  vistaCiudad: Ciudad | null = null;
  atraccionesMapa: Atraccion[] = [];

  ngOnInit(): void {
    this.armar();
    if (this.atraccion) {
      this.estadoImagen = 'probando';
      probarImagen(this.atraccion.imagen).then(estado => (this.estadoImagen = estado));
    }
  }

  cambiarIdioma(idioma: IdiomaVista): void {
    this.idioma = idioma;
    this.armar();
  }

  /** Todos los datos obligatorios están completos. */
  get listo(): boolean {
    return this.incompletos.length === 0;
  }

  /** Dice si un dato obligatorio ya está completo. */
  completo(campo: string): boolean {
    return !this.incompletos.includes(campo);
  }

  /** La atracción tiene coordenadas válidas para ponerla en el mapa. */
  get tieneCoordenadas(): boolean {
    return esCoordenadaValida(this.atraccion?.ubicacion?.latitud, this.atraccion?.ubicacion?.longitud);
  }

  /** Para el mapa de la ciudad: hay algo que mostrar (el centro o alguna atracción con coordenadas). */
  get hayMapaCiudad(): boolean {
    return !!this.centro || this.atraccionesMapa.some(a => esCoordenadaValida(a.ubicacion?.latitud, a.ubicacion?.longitud));
  }

  private armar(): void {
    if (this.atraccion) {
      this.vistaAtraccion = enIdioma(this.atraccion, this.idioma);
      this.atraccionesMapa = [this.vistaAtraccion];
    } else {
      this.vistaCiudad = enIdioma(this.ciudad, this.idioma);
      this.atraccionesMapa = (this.ciudad.atracciones ?? []).map(a => enIdioma(a, this.idioma));
    }
    this.avisos = this.calcularAvisos();
  }

  /** Avisos que no impiden guardar pero conviene mirar (ya traducidos al idioma de la app). */
  private calcularAvisos(): string[] {
    const t = (clave: string, params?: object) => this.traductor.instant(`admin.catalogo.${clave}`, params);
    const nombres = (claves: string[]) => claves.map(c => t(`vp.campos.${c}`)).join(', ');
    const avisos: string[] = [];
    if (this.atraccion) {
      const a = this.atraccion;
      const sinIngles = ['nombre', 'tipo', 'descripcion'].filter(c => !((a.en as Record<string, string> | undefined)?.[c] ?? '').trim());
      if (sinIngles.length) avisos.push(t('vp.avisoIngles', { campos: nombres(sinIngles) }));
      if (!(a.ubicacion?.direccion ?? '').trim()) avisos.push(t('vp.avisoDireccion'));
      if (this.km !== null) avisos.push(t('lejosDeCiudad', { km: this.km }));
    } else {
      const c = this.ciudad;
      const sinTextos = ['actividades', 'consejos', 'comentarios'].filter(k => !((c as unknown as Record<string, string>)[k] ?? '').trim());
      if (sinTextos.length) avisos.push(t('vp.avisoSinTextos', { campos: nombres(sinTextos) }));
      if (!(c.atracciones ?? []).length) avisos.push(t('vp.avisoSinAtracciones'));
      const sinIngles = ['nombre', 'actividades', 'consejos', 'comentarios'].filter(k => !((c.en as Record<string, string> | undefined)?.[k] ?? '').trim());
      if (sinIngles.length) avisos.push(t('vp.avisoIngles', { campos: nombres(sinIngles) }));
    }
    return avisos;
  }
}
