import { MapComponent, PuntoCiudad } from './../../map/map.component';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { take } from 'rxjs';
import { PaisDataService } from '../../../core/service/pais-data.service';
import { CiudadDataService } from '../../../core/service/ciudad-data.service';
import { PaisesService } from '../../../core/service/paises.service';
import { Ciudad, Pais } from '../../../models/interface/pais.interface';
import { ConversorMonedaComponent } from '../conversor-moneda/conversor-moneda.component';
import { InfoPaisComponent } from '../info-pais/info-pais.component';
import { TranslatePipe } from '@ngx-translate/core';
import { DatoPipe } from '../../../core/i18n/idioma.pipes';
import { imagenPorDefecto } from '../../../core/utils/imagen.util';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { puntoDeCiudad } from '../../../core/utils/geo';
import { FeedbackService } from '../../../core/service/feedback.service';
import { TituloPaginaService } from '../../../core/service/titulo-pagina.service';

/**
 * Página de detalle de un país. Usa el país que está en memoria o, si se recargó o se abrió un link
 * compartido (ruta /pais/:id), lo vuelve a cargar desde el servidor por su id. Muestra los datos del
 * país, el conversor de moneda, el mapa y la lista de ciudades.
 */
@Component({
  selector: 'app-pais-detail',
  standalone: true,
  imports: [MapComponent, CommonModule, ConversorMonedaComponent, InfoPaisComponent, RouterLink, TranslatePipe, DatoPipe],
  templateUrl: './pais-detail.component.html'
})
export class PaisDetailComponent implements OnInit {
  paisDataService = inject(PaisDataService);
  ciudadDataService = inject(CiudadDataService);
  router = inject(Router);
  private route = inject(ActivatedRoute);
  private paisesService = inject(PaisesService);
  pais$ = this.paisDataService.pais$;
  cargando = false;
  private idioma = inject(IdiomaService);
  private feedback = inject(FeedbackService);
  private titulo = inject(TituloPaginaService);
  private destroyRef = inject(DestroyRef);
  /** Ciudad señalada con el mouse o el foco, en el mapa o en la lista: se resalta en los dos lados. */
  ciudadResaltada: string | null = null;
  private memoPuntos?: { pais: Pais; idioma: string; puntos: PuntoCiudad[] };

  ngOnInit(): void {
    window.scrollTo(0, 0);
    // La pestaña lleva el nombre del país (en el idioma de la interfaz).
    this.pais$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(pais => {
      if (pais) this.titulo.establecer(this.route, () => this.idioma.dato(pais, 'nombre'));
    });
    const id = this.route.snapshot.paramMap.get('id');
    this.pais$.pipe(take(1)).subscribe(actual => {
      // Camino rápido: ya tengo en memoria el país que pide la URL (llegué con un click).
      if (actual && actual.id === id) return;
      // Recarga o link compartido: rearmo el país desde el servidor a partir del id de la URL.
      if (!id) { this.router.navigate(['/paises']); return; }
      this.cargando = true;
      // Si el país no existe (o está oculto), se avisa y se vuelve a la lista; antes volvía sin decir nada.
      this.paisesService.getPaisPorId(id).subscribe({
        next: pais => {
          this.cargando = false;
          if (pais) this.paisDataService.setPais(pais);
          else this.volverConAviso('mensajes.paisInexistente');
        },
        error: (error: Error) => { this.cargando = false; this.volverConAviso(error?.message || 'mensajes.cargarPaises'); }
      });
    });
  }

  /** Al abrir una ciudad desde la lista (es un link), deja la ciudad en memoria para no volver a pedirla. */
  recordarCiudad(ciudad: Ciudad): void {
    this.ciudadDataService.setCiudad(ciudad);
  }

  seleccionarCiudad(ciudad: Ciudad) {
    this.ciudadDataService.setCiudad(ciudad);
    this.pais$.pipe(take(1)).subscribe(pais => {
      if (pais) this.router.navigate(['/ciudad', pais.id, ciudad.nombre]);
    });
  }

  /**
   * Las ciudades del país como puntos del mapa (solo las que tienen dónde ubicarse), con el nombre en el
   * idioma actual. Se guarda el resultado mientras no cambien el país ni el idioma: el mapa solo se
   * redibuja cuando la lista es realmente otra, y no en cada chequeo de la pantalla.
   */
  puntosDe(pais: Pais): PuntoCiudad[] {
    const idioma = this.idioma.actual;
    if (this.memoPuntos?.pais === pais && this.memoPuntos.idioma === idioma) return this.memoPuntos.puntos;
    const puntos: PuntoCiudad[] = [];
    for (const ciudad of pais.ciudades ?? []) {
      const punto = puntoDeCiudad(ciudad);
      if (punto) puntos.push({ nombre: ciudad.nombre, etiqueta: this.idioma.dato(ciudad, 'nombre'), lat: punto[0], lon: punto[1] });
    }
    this.memoPuntos = { pais, idioma, puntos };
    return puntos;
  }

  /** Clic en un punto del mapa: abre esa ciudad, igual que desde la lista. */
  elegirCiudadDelMapa(pais: Pais, nombre: string): void {
    const ciudad = pais.ciudades?.find(c => c.nombre === nombre);
    if (ciudad) this.seleccionarCiudad(ciudad);
  }

  volver() {
    this.router.navigate(['/paises']);
  }

  private volverConAviso(mensaje: string): void {
    this.feedback.error(mensaje);
    this.router.navigate(['/paises'], { replaceUrl: true });
  }

  setImagenError = imagenPorDefecto;
}
