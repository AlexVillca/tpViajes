import { Component, AfterViewInit, EventEmitter, inject, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import * as L from 'leaflet';
import { TranslateService } from '@ngx-translate/core';
import { escaparHtml } from '../../core/utils/html.util';
import { esCoordenadaValida } from '../../core/utils/geo';

// El ícono por defecto de Leaflet busca sus imágenes (y la sombra) con una ruta que el build de Angular
// no incluye: se copian a assets/leaflet (angular.json) y se le indica dónde están.
L.Icon.Default.imagePath = '';
L.Icon.Default.mergeOptions({
  iconUrl: 'assets/leaflet/marker-icon.png',
  iconRetinaUrl: 'assets/leaflet/marker-icon-2x.png',
  shadowUrl: 'assets/leaflet/marker-shadow.png'
});

/**
 * Estilo de los puntos de las ciudades, con clases de Tailwind. La caja de 28px es el área para tocar y el
 * punto visible es más chico (14px). Al pasar el mouse, al enfocarlo con Tab o cuando la ciudad está
 * señalada en la lista (clase "pin-ciudad-resaltado", que se pone desde aplicarResalte) el punto se agranda y se pone rojo.
 */
const CLASES_PUNTO_CIUDAD = 'pin-ciudad group flex cursor-pointer items-center justify-center focus-visible:outline-none';
const CLASES_PUNTO_VISIBLE = 'block h-3.5 w-3.5 rounded-full border-2 border-solid border-white bg-amber-500 shadow-[0_1px_4px_rgba(0,0,0,0.6)] '
  + 'transition-[transform,background-color] duration-100 motion-reduce:transition-none '
  + 'group-hover:scale-[1.6] group-hover:bg-red-500 '
  + 'group-focus-visible:scale-[1.6] group-focus-visible:bg-red-500 group-focus-visible:outline group-focus-visible:outline-[3px] group-focus-visible:outline-offset-2 group-focus-visible:outline-white '
  + 'group-[.pin-ciudad-resaltado]:scale-[1.6] group-[.pin-ciudad-resaltado]:bg-red-500';

/** Una ciudad para dibujar en el mapa: `nombre` es su identificador y `etiqueta` el texto que se muestra (ya en el idioma de la app). */
export interface PuntoCiudad {
  nombre: string;
  etiqueta: string;
  lat: number;
  lon: number;
}

/**
 * Mapa chico que ubica el país (con su bandera en un popup) y, opcionalmente, un punto por cada una de sus
 * ciudades. Al pasar el mouse por un punto se ve el nombre; al hacer clic (o Enter con el teclado) se emite
 * `elegirCiudad`. En pantallas táctiles, que no tienen "pasar el mouse", el primer toque abre un cartel con
 * el nombre y el botón "Ver ciudad". Se usa en el detalle del país.
 */
@Component({
  selector: 'app-map',

  standalone: true,
  templateUrl: './map.component.html'
})
export class MapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() lat!: number;
  @Input() lon!: number;
  @Input() nombre!: string;
  @Input() flagUrl!: string;
  /** Ciudades a marcar con un punto (opcional). */
  @Input() ciudades: PuntoCiudad[] = [];
  /** Nombre de la ciudad a resaltar (la que está señalada en la lista de al lado), o null. */
  @Input() resaltada: string | null = null;
  @Output() elegirCiudad = new EventEmitter<string>();
  /** Avisa qué ciudad está señalada con el mouse o el foco en el mapa (null cuando se deja de señalar). */
  @Output() resaltar = new EventEmitter<string | null>();

  private map?: L.Map;
  private marcador?: L.Marker;
  private capaCiudades?: L.LayerGroup;
  private readonly marcadoresCiudad = new Map<string, L.Marker>();
  private readonly traductor = inject(TranslateService);

  private contenidoPopup(): string {
    return `${escaparHtml(this.nombre ?? '')}
      <div class="text-center">
        <img src="${escaparHtml(this.flagUrl ?? '')}" alt="" class="mx-auto mt-1 block h-auto w-[30px] border border-solid border-superficie-borde" />
      </div>`;
  }

  private initMap(): void {
    this.map?.remove();
    this.map = L.map('map', {
      center: [this.lat, this.lon],
      zoom: 6,
      // Al dar la vuelta al planisferio el mapa vuelve a la copia donde están los puntos (igual que en Explorar).
      worldCopyJump: true
    });

    // Mismo fondo satelital de Esri (con nombres y fronteras encima) que los mapas de Explorar el mundo
    // y de las atracciones de cada ciudad, para que los tres mapas se vean iguales.
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics'
    }).addTo(this.map);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19
    }).addTo(this.map);

    this.marcador = L.marker([this.lat, this.lon]).addTo(this.map)
      .bindPopup(this.contenidoPopup());
    // Con ciudades dibujadas, el cartel del país abierto taparía puntos: se abre solo al tocar el pin.
    if (!this.ciudades.length) this.marcador.openPopup();
    this.capaCiudades = undefined;
    this.pintarCiudades();
  }

  /**
   * Dibuja un punto por ciudad y encuadra el mapa para que entren todas.
   * Cada punto es un marcador con ícono propio (así se puede enfocar con Tab): muestra el nombre al pasar el
   * mouse, y se abre con clic o con Enter/Espacio. Se vuelve a llamar si cambia la lista (por ejemplo, al
   * cambiar de idioma, porque cambia el texto).
   */
  private pintarCiudades(): void {
    if (!this.map) return;
    this.capaCiudades?.remove();
    this.capaCiudades = undefined;
    this.marcadoresCiudad.clear();
    if (!this.ciudades.length) return;
    const capa = L.layerGroup().addTo(this.map);
    for (const ciudad of this.ciudades) {
      const icono = L.divIcon({ className: CLASES_PUNTO_CIUDAD, html: `<span class="${CLASES_PUNTO_VISIBLE}"></span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
      const marcador: L.Marker = L.marker([ciudad.lat, ciudad.lon], { icon: icono, title: ciudad.etiqueta, keyboard: true })
        // Leaflet arma el tooltip como HTML: el nombre se escapa para que se muestre como texto.
        .bindTooltip(escaparHtml(ciudad.etiqueta), { direction: 'top', className: 'tooltip-pais', offset: [0, -10] })
        .on('click', () => this.alTocar(ciudad, marcador))
        // Con teclado, Leaflet no convierte Enter en un clic: avisa un "keydown" sobre el punto.
        .on('keydown', (evento: L.LeafletKeyboardEvent) => {
          if (evento.originalEvent.key !== 'Enter' && evento.originalEvent.key !== ' ') return;
          evento.originalEvent.preventDefault();
          this.elegirCiudad.emit(ciudad.nombre);
        })
        .on('mouseover', () => this.resaltar.emit(ciudad.nombre))
        .on('mouseout', () => this.resaltar.emit(null))
        .addTo(capa);
      marcador.getElement()?.addEventListener('focus', () => this.resaltar.emit(ciudad.nombre));
      marcador.getElement()?.addEventListener('blur', () => this.resaltar.emit(null));
      this.marcadoresCiudad.set(ciudad.nombre, marcador);
    }
    this.capaCiudades = capa;
    this.aplicarResalte();
    this.encuadrar();
  }

  /**
   * Clic o toque sobre un punto. Con mouse va directo a la ciudad. En pantallas sin "hover" (celulares) el
   * primer toque abre un cartel con el nombre y el botón "Ver ciudad", para no navegar por un toque sin querer.
   */
  private alTocar(ciudad: PuntoCiudad, marcador: L.Marker): void {
    const sinHover = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches;
    if (!sinHover) {
      this.elegirCiudad.emit(ciudad.nombre);
      return;
    }
    if (!marcador.getPopup()) marcador.bindPopup(this.cartelCiudad(ciudad), { offset: [0, -8] });
    marcador.openPopup();
  }

  /** Contenido del cartel de un toque en pantallas táctiles (se arma con textContent: el nombre nunca se interpreta como HTML). */
  private cartelCiudad(ciudad: PuntoCiudad): HTMLElement {
    const caja = document.createElement('div');
    caja.className = 'text-center';
    const nombre = document.createElement('strong');
    nombre.textContent = ciudad.etiqueta;
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'btn btn-primario mt-2 min-h-9 px-3 py-1.5 text-xs';
    boton.textContent = this.traductor.instant('pais.verCiudad');
    boton.addEventListener('click', () => this.elegirCiudad.emit(ciudad.nombre));
    caja.append(nombre, document.createElement('br'), boton);
    return caja;
  }

  /** Agranda el punto de la ciudad señalada en la lista (y le saca el resalte a los demás). */
  private aplicarResalte(): void {
    this.marcadoresCiudad.forEach((marcador, nombre) => {
      marcador.getElement()?.classList.toggle('pin-ciudad-resaltado', nombre === this.resaltada);
    });
  }

  /** Encuadra el mapa para que se vean todas las ciudades (y el país, si tiene coordenadas válidas). */
  private encuadrar(): void {
    if (!this.map || !this.ciudades.length) return;
    const puntos: L.LatLngTuple[] = this.ciudades.map(c => [c.lat, c.lon]);
    if (esCoordenadaValida(this.lat, this.lon)) puntos.push([this.lat, this.lon]);
    this.map.fitBounds(L.latLngBounds(puntos).pad(0.2), { maxZoom: 9 });
  }

  ngAfterViewInit(): void {
    this.initMap();
  }

  // Al salir de la página se destruye el mapa: libera sus capas y los eventos que Leaflet registró.
  ngOnDestroy(): void {
    this.map?.remove();
    this.map = undefined;
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Antes del primer render no existe el contenedor: el mapa se crea en ngAfterViewInit.
    if (!this.map) return;
    if (changes['lat'] || changes['lon']) {
      this.initMap();
      return;
    }
    if (changes['nombre'] || changes['flagUrl']) {
      // Por ejemplo, al cambiar de idioma: solo se actualiza el texto del marcador.
      this.marcador?.setPopupContent(this.contenidoPopup());
    }
    if (changes['ciudades']) this.pintarCiudades();
    if (changes['resaltada']) this.aplicarResalte();
  }
}
