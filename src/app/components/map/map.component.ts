import { Component, AfterViewInit, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import * as L from 'leaflet';
import { escaparHtml } from '../../core/utils/html.util';

// El ícono por defecto de Leaflet busca sus imágenes (y la sombra) con una ruta que el build de Angular
// no incluye: se copian a assets/leaflet (angular.json) y se le indica dónde están.
L.Icon.Default.imagePath = '';
L.Icon.Default.mergeOptions({
  iconUrl: 'assets/leaflet/marker-icon.png',
  iconRetinaUrl: 'assets/leaflet/marker-icon-2x.png',
  shadowUrl: 'assets/leaflet/marker-shadow.png'
});

/** Mapa chico que ubica un único punto (el país) con su bandera en un popup. Se usa en el detalle del país. */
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

  private map?: L.Map;
  private marcador?: L.Marker;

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
      zoom: 6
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
      .bindPopup(this.contenidoPopup())
      .openPopup();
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
    } else if (changes['nombre'] || changes['flagUrl']) {
      // Por ejemplo, al cambiar de idioma: solo se actualiza el texto del marcador.
      this.marcador?.setPopupContent(this.contenidoPopup());
    }
  }
}
