import { Component, DestroyRef, ElementRef, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, merge, Observable } from 'rxjs';
import * as L from 'leaflet';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PaisesService } from '../../core/service/paises.service';
import { EstadoPais, MisPaisesService } from '../../core/service/mis-paises.service';
import { FeedbackService } from '../../core/service/feedback.service';
import { IdiomaService } from '../../core/i18n/idioma.service';
import { TemaService } from '../../core/service/tema.service';
import { escaparHtml } from '../../core/utils/html.util';
import { normalizarTexto } from '../../core/utils/texto.util';
import { Pais } from '../../models/interface/pais.interface';

/** Recuadro del planisferio (de la costa de la Antártida hasta el Ártico). El mapa no se puede mover fuera de él. */
const LIMITES_MAPA = L.latLngBounds([-60, -180], [85, 180]);

/** Propiedades de cada país del archivo del mapa (src/assets/mapa/paises.json, de Natural Earth). */
interface PropiedadesPais { c: string | null; es: string; en: string; }

/** Un país del catálogo en el mapa (sin repetir: Egipto y Turquía están dos veces en el catálogo, una por continente). */
interface PaisDelMapa {
  codigo: string;
  pais: Pais;
  /** Los países chicos (Malta, Singapur...) no tienen contorno en el mapa del mundo: van como un punto. */
  conContorno: boolean;
}

/**
 * Colores del mapa en cada modo. Verde y ámbar se eligieron para que se distingan también con daltonismo
 * (se probaron con un simulador de visión de colores); igual, cada país dice su estado al pasar el mouse
 * y la lista de abajo muestra lo mismo en texto.
 */
const COLORES = {
  claro: { agua: '#e7f6f8', fuera: '#d3dee3', sinMarcar: '#9fbfcc', visitado: '#16691c', pendiente: '#d08a12', borde: '#ffffff' },
  oscuro: { agua: '#162935', fuera: '#24394a', sinMarcar: '#3d5d6e', visitado: '#1f8a43', pendiente: '#c98f26', borde: '#0f1e28' }
};

/** Orden al tocar un país en el mapa: sin marcar → visitado → pendiente → sin marcar. */
const SIGUIENTE: Record<string, EstadoPais | null> = { ninguno: 'visitado', visitado: 'pendiente', pendiente: null };

/**
 * Mapa de "dónde estuve": los países del catálogo que la persona marcó como visitados o pendientes,
 * pintados en el mapa del mundo, con un contador. Se marcan tocando el país o desde la lista.
 */
@Component({
  selector: 'app-mi-mapa',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './mi-mapa.component.html'
})
export class MiMapaComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly paisesService = inject(PaisesService);
  private readonly misPaises = inject(MisPaisesService);
  private readonly feedback = inject(FeedbackService);
  private readonly idioma = inject(IdiomaService);
  private readonly traductor = inject(TranslateService);
  private readonly tema = inject(TemaService);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('contenedorMapa') contenedorMapa?: ElementRef<HTMLDivElement>;

  cargando = true;
  error = '';
  filtro = '';
  paises: PaisDelMapa[] = [];
  estados = new Map<string, EstadoPais>();
  /** Códigos que se están guardando (para no mandar dos cambios a la vez del mismo país). */
  guardando = new Set<string>();

  private mapa?: L.Map;
  private temporizador?: ReturnType<typeof setTimeout>;
  private capaContornos?: L.GeoJSON<PropiedadesPais>;
  private capaPuntos?: L.LayerGroup;
  private porCodigo = new Map<string, PaisDelMapa>();

  ngOnInit(): void {
    forkJoin([
      this.paisesService.getPaises(),
      this.misPaises.getMisPaises(),
      this.http.get<FeatureCollection<Geometry, PropiedadesPais>>('assets/mapa/paises.json')
    ]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ([catalogo, marcados, contornos]) => {
        const conContorno = new Set(contornos.features.map(f => f.properties.c).filter(Boolean));
        for (const pais of catalogo) {
          if (!pais.codigo || this.porCodigo.has(pais.codigo)) continue;
          this.porCodigo.set(pais.codigo, { codigo: pais.codigo, pais, conContorno: conContorno.has(pais.codigo) });
        }
        this.paises = [...this.porCodigo.values()];
        this.ordenarLista();
        // Solo cuentan los países que están en el catálogo. Si un administrador oculta un país, la marca queda
        // guardada (vuelve si lo muestra otra vez), pero mientras tanto no suma en los contadores.
        marcados.filter(m => this.porCodigo.has(m.codigo)).forEach(m => this.estados.set(m.codigo, m.estado));
        this.cargando = false;
        // El contenedor del mapa aparece cuando termina de cargar: se arma en el próximo ciclo (y no se arma si
        // la persona ya se fue de la página).
        this.temporizador = setTimeout(() => this.crearMapa(contornos));
      },
      error: (e: Error) => { this.cargando = false; this.error = e.message; }
    });

    // Al cambiar de idioma se reordena la lista y se rehacen los textos del mapa; al cambiar el modo, los colores.
    merge(this.idioma.idioma$, this.tema.oscuro$).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.ordenarLista();
      this.repintar();
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.temporizador);
    this.mapa?.remove();
  }

  get visitados(): number { return [...this.estados.values()].filter(e => e === 'visitado').length; }
  get pendientes(): number { return [...this.estados.values()].filter(e => e === 'pendiente').length; }
  get porcentaje(): number { return this.paises.length ? Math.round((this.visitados / this.paises.length) * 100) : 0; }

  get paisesFiltrados(): PaisDelMapa[] {
    const buscado = normalizarTexto(this.filtro);
    return buscado ? this.paises.filter(p => normalizarTexto(this.nombre(p)).includes(buscado)) : this.paises;
  }

  /** Nombre en el idioma de la página, sin la aclaración "(parte asiática)" de los países repetidos. */
  nombre(p: PaisDelMapa): string {
    return this.idioma.dato(p.pais, 'nombre').replace(/\s*\([^)]*\)\s*$/, '');
  }

  estado(codigo: string): EstadoPais | 'ninguno' {
    return this.estados.get(codigo) ?? 'ninguno';
  }

  /** Cambia el estado de un país (desde la lista o tocándolo en el mapa) y lo guarda en la cuenta. */
  cambiar(codigo: string, nuevo: EstadoPais | 'ninguno'): void {
    if (this.guardando.has(codigo)) return;
    const anterior = this.estados.get(codigo) ?? null;
    const estado = nuevo === 'ninguno' ? null : nuevo;
    if (estado === anterior) return;
    // Se pinta enseguida; si el servidor no lo guarda, vuelve a como estaba.
    this.aplicarEstado(codigo, estado);
    this.guardando.add(codigo);
    const pedido: Observable<unknown> = estado ? this.misPaises.marcar(codigo, estado) : this.misPaises.desmarcar(codigo);
    pedido.subscribe({
      next: () => this.guardando.delete(codigo),
      error: (e: Error) => {
        this.guardando.delete(codigo);
        this.aplicarEstado(codigo, anterior);
        this.feedback.error(e.message);
      }
    });
  }

  private aplicarEstado(codigo: string, estado: EstadoPais | null): void {
    if (estado) this.estados.set(codigo, estado); else this.estados.delete(codigo);
    this.repintar();
  }

  private ordenarLista(): void {
    this.paises = [...this.paises].sort((a, b) => this.nombre(a).localeCompare(this.nombre(b), this.idioma.locale));
  }

  private get colores() {
    return this.tema.esOscuro ? COLORES.oscuro : COLORES.claro;
  }

  private colorDe(codigo: string | null): string {
    if (!codigo || !this.porCodigo.has(codigo)) return this.colores.fuera;
    const estado = this.estados.get(codigo);
    return estado === 'visitado' ? this.colores.visitado : estado === 'pendiente' ? this.colores.pendiente : this.colores.sinMarcar;
  }

  /** Texto del país al pasar el mouse: nombre, estado y qué pasa al tocarlo. */
  private textoDe(p: PaisDelMapa): string {
    const estado = this.traductor.instant(`miMapa.estados.${this.estado(p.codigo)}`);
    return `${escaparHtml(this.nombre(p))} · ${escaparHtml(estado)}<br><small>${escaparHtml(this.traductor.instant('miMapa.tocarParaCambiar'))}</small>`;
  }

  private crearMapa(contornos: FeatureCollection<Geometry, PropiedadesPais>): void {
    const elemento = this.contenedorMapa?.nativeElement;
    if (!elemento || this.mapa) return;
    // Sin mapa de fondo: alcanza con los contornos de los países, y así se lee mejor qué está pintado.
    // El mapa se queda dentro del planisferio: maxBounds + maxBoundsViscosity 1 hacen de pared, así al arrastrar
    // más allá del borde no se ven zonas negras ni contornos repetidos.
    this.mapa = L.map(elemento, {
      minZoom: 0, maxZoom: 7, zoomSnap: 0.5,
      maxBounds: LIMITES_MAPA, maxBoundsViscosity: 1, worldCopyJump: false
    }).fitBounds([[-55, -168], [75, 180]]);
    // El zoom mínimo es el que muestra el planisferio completo (como al entrar): no se puede alejar más que eso.
    const ajustarZoomMinimo = (): void => {
      if (!this.mapa) return;
      this.mapa.setMinZoom(0);   // se libera primero: getBoundsZoom no devuelve nada por debajo del mínimo actual
      this.mapa.setMinZoom(this.mapa.getBoundsZoom(LIMITES_MAPA, false));
    };
    ajustarZoomMinimo();
    this.mapa.on('resize', ajustarZoomMinimo);
    this.mapa.attributionControl.addAttribution('Natural Earth');

    this.capaContornos = L.geoJSON<PropiedadesPais>(contornos, {
      style: (f?: Feature<Geometry, PropiedadesPais>) => this.estiloContorno(f?.properties.c ?? null),
      onEachFeature: (f, capa) => {
        const p = f.properties.c ? this.porCodigo.get(f.properties.c) : undefined;
        if (!p) return; // los países que no están en el catálogo no se pueden marcar
        capa.bindTooltip(() => this.textoDe(p), { sticky: true, className: 'tooltip-pais' });
        capa.on('click', () => this.cambiar(p.codigo, SIGUIENTE[this.estado(p.codigo)] ?? 'ninguno'));
      }
    }).addTo(this.mapa);

    this.capaPuntos = L.layerGroup().addTo(this.mapa);
    this.repintar();
  }

  private estiloContorno(codigo: string | null): L.PathOptions {
    const enCatalogo = !!codigo && this.porCodigo.has(codigo);
    return {
      fillColor: this.colorDe(codigo), fillOpacity: 1,
      color: this.colores.borde, weight: enCatalogo ? 0.8 : 0.4,
      // Solo los países del catálogo reaccionan al mouse.
      interactive: enCatalogo
    };
  }

  /** Vuelve a pintar todo con los estados, el idioma y el modo de ahora. */
  private repintar(): void {
    if (!this.mapa || !this.capaContornos || !this.capaPuntos) return;
    this.contenedorMapa!.nativeElement.style.background = this.colores.agua;
    this.capaContornos.setStyle(f => this.estiloContorno(f?.properties.c ?? null));

    // Los países chicos van como un punto: más grande que el país, para que se pueda tocar.
    this.capaPuntos.clearLayers();
    for (const p of this.paises) {
      if (p.conContorno || p.pais.latitud == null || p.pais.longitud == null) continue;
      L.circleMarker([p.pais.latitud, p.pais.longitud], {
        radius: 6, fillColor: this.colorDe(p.codigo), fillOpacity: 1, color: this.colores.borde, weight: 1.5
      })
        .bindTooltip(() => this.textoDe(p), { direction: 'top', className: 'tooltip-pais' })
        .on('click', () => this.cambiar(p.codigo, SIGUIENTE[this.estado(p.codigo)] ?? 'ninguno'))
        .addTo(this.capaPuntos);
    }
  }
}
