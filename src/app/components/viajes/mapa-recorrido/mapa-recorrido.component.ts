import { AfterViewInit, Component, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import * as L from 'leaflet';
import { escaparHtml } from '../../../core/utils/html.util';
import { CLASES_PIN_ATRACCION, htmlPinAtraccion } from '../../../core/utils/pin-mapa.util';

/** Una parada del recorrido: su número en el día, su nombre y dónde está. */
export interface Parada {
  numero: number;
  nombre: string;
  latitud: number;
  longitud: number;
}

/**
 * Mapa del recorrido de un día del planificador: un pin numerado por parada y una línea punteada que las
 * une en orden. La línea es recta a propósito: la distancia que muestra la página es en línea recta,
 * no la del camino real.
 */
@Component({
  selector: 'app-mapa-recorrido',
  standalone: true,
  template: `<div [id]="idMapa" class="isolate h-[46vh] min-h-[300px] w-full overflow-hidden rounded-2xl border border-solid border-superficie-linea shadow-sm"></div>`
})
export class MapaRecorridoComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() paradas: Parada[] = [];

  /** Id único por si hay más de un mapa en la página. */
  readonly idMapa = `mapa-recorrido-${Math.random().toString(36).slice(2, 9)}`;

  private map?: L.Map;
  private capa?: L.LayerGroup;

  ngAfterViewInit(): void {
    this.map = L.map(this.idMapa, { scrollWheelZoom: true, worldCopyJump: true }).setView([20, 0], 2);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics'
    }).addTo(this.map);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19
    }).addTo(this.map);
    this.capa = L.layerGroup().addTo(this.map);
    this.pintar();
  }

  ngOnChanges(cambios: SimpleChanges): void {
    if (this.map && cambios['paradas'] && !cambios['paradas'].firstChange) this.pintar();
  }

  ngOnDestroy(): void {
    this.map?.remove();
  }

  private pintar(): void {
    if (!this.map || !this.capa) return;
    this.capa.clearLayers();
    const puntos = this.paradas.map(p => [p.latitud, p.longitud] as L.LatLngTuple);

    if (puntos.length > 1) {
      // Primero una línea blanca más ancha y encima la punteada: así se ve sobre la foto satelital.
      L.polyline(puntos, { color: '#ffffff', weight: 6, opacity: 0.85, interactive: false }).addTo(this.capa);
      L.polyline(puntos, { color: '#0e7490', weight: 3, dashArray: '8 6', interactive: false }).addTo(this.capa);
    }
    for (const p of this.paradas) {
      const icono = L.divIcon({ className: CLASES_PIN_ATRACCION, html: htmlPinAtraccion(p.numero), iconSize: [30, 30], iconAnchor: [15, 15] });
      // Los pines no hacen nada al tocarlos: no se agregan al recorrido con el teclado (la lista dice lo mismo).
      L.marker([p.latitud, p.longitud], { icon: icono, keyboard: false })
        // Leaflet arma el tooltip como HTML: el nombre se escapa para que se muestre como texto.
        .bindTooltip(escaparHtml(`${p.numero}. ${p.nombre}`), { direction: 'top', className: 'tooltip-pais', offset: [0, -12] })
        .addTo(this.capa);
    }

    if (puntos.length === 1) this.map.setView(puntos[0], 14);
    else if (puntos.length > 1) this.map.fitBounds(L.latLngBounds(puntos).pad(0.2), { maxZoom: 15 });
  }
}
