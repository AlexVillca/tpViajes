import { ComentariosListComponent } from '../../comentarios/comentarios-list.component';
import { desplazamiento } from '../../../core/utils/movimiento.util';
import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { CiudadDataService } from '../../../core/service/ciudad-data.service';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest, map, take } from 'rxjs';

import { PaisDataService } from '../../../core/service/pais-data.service';
import { PaisesService } from '../../../core/service/paises.service';
import { PopUpGuardarFavoritosComponent } from '../../favoritos/pop-up-guardar-favoritos/pop-up-guardar-favoritos.component';
import { ClimaCiudadComponent } from '../clima-ciudad/clima-ciudad.component';
import { ValoracionCiudadComponent } from '../valoracion-ciudad/valoracion-ciudad.component';
import { MapaAtraccionesComponent } from '../mapa-atracciones/mapa-atracciones.component';
import { MejorEpocaComponent } from '../mejor-epoca/mejor-epoca.component';
import { TarjetaAtraccionComponent } from '../tarjeta-atraccion/tarjeta-atraccion.component';
import { TranslatePipe } from '@ngx-translate/core';
import { DatoPipe } from '../../../core/i18n/idioma.pipes';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { TituloPaginaService } from '../../../core/service/titulo-pagina.service';

@Component({
  selector: 'app-ciudad-detail',
  standalone: true,
  imports: [ComentariosListComponent
    ,CommonModule
    ,PopUpGuardarFavoritosComponent
    ,ClimaCiudadComponent, ValoracionCiudadComponent, MapaAtraccionesComponent, MejorEpocaComponent, TarjetaAtraccionComponent, RouterLink, TranslatePipe, DatoPipe],
  templateUrl: './ciudad-detail.component.html'
})
export class CiudadDetailComponent implements OnInit{
  paisDataService = inject(PaisDataService);
  ciudad$ = this.ciudadDataService.ciudad$;
  pais$ = this.paisDataService.pais$;
  destinoRegreso$ = combineLatest([this.pais$, this.ciudad$]).pipe(
    map(([pais, ciudad]) => pais && ciudad && pais.ciudades?.some(item => item.nombre === ciudad.nombre)
      ? '/pais' : '/paises')
  );
  private route = inject(ActivatedRoute);
  private paisesService = inject(PaisesService);
  private idioma = inject(IdiomaService);
  private feedback = inject(FeedbackService);
  private titulo = inject(TituloPaginaService);
  private destroyRef = inject(DestroyRef);
  cargando = false;

  ngOnInit(){
    window.scrollTo(0, 0);
    // La pestaña dice "Ciudad, País" (en el idioma de la interfaz).
    combineLatest([this.pais$, this.ciudad$]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(([pais, ciudad]) => {
      if (pais && ciudad) this.titulo.establecer(this.route, () => `${this.idioma.dato(ciudad, 'nombre')}, ${this.idioma.dato(pais, 'nombre')}`);
    });
    this.cargarDesdeRuta();
  }
  constructor(private ciudadDataService: CiudadDataService, private router: Router) { }

  /** Rearma país + ciudad desde la URL (/ciudad/:paisId/:ciudad) cuando la caja en memoria está vacía. */
  private cargarDesdeRuta(): void {
    const paisId = this.route.snapshot.paramMap.get('paisId');
    const nombreCiudad = this.route.snapshot.paramMap.get('ciudad');
    combineLatest([this.pais$, this.ciudad$]).pipe(take(1)).subscribe(([pais, ciudad]) => {
      // Camino rápido: ya tengo en memoria el país y la ciudad que pide la URL.
      if (pais && ciudad && pais.id === paisId && ciudad.nombre === nombreCiudad) return;
      if (!paisId || !nombreCiudad) { this.router.navigate(['/paises']); return; }
      this.cargando = true;
      this.paisesService.getPaisPorId(paisId).subscribe({
        next: paisEncontrado => {
          const ciudadEncontrada = paisEncontrado?.ciudades?.find(c => c.nombre === nombreCiudad);
          this.cargando = false;
          if (paisEncontrado && ciudadEncontrada) {
            this.paisDataService.setPais(paisEncontrado);
            this.ciudadDataService.setCiudad(ciudadEncontrada);
          } else if (paisEncontrado) {
            // El país existe pero la ciudad no: se avisa y se abre el país, para elegir otra de sus ciudades.
            this.paisDataService.setPais(paisEncontrado);
            this.feedback.error('mensajes.ciudadInexistente');
            this.router.navigate(['/pais', paisEncontrado.id], { replaceUrl: true });
          } else {
            this.feedback.error('mensajes.paisInexistente');
            this.router.navigate(['/paises'], { replaceUrl: true });
          }
        },
        error: (error: Error) => {
          this.cargando = false;
          this.feedback.error(error?.message || 'mensajes.cargarPaises');
          this.router.navigate(['/paises'], { replaceUrl: true });
        }
      });
    });
  }

  volver() {
    combineLatest([this.pais$, this.ciudad$]).pipe(take(1)).subscribe(([pais, ciudad]) => {
      if (pais && ciudad && pais.ciudades?.some(item => item.nombre === ciudad.nombre)) {
        this.router.navigate(['/pais', pais.id]);
      } else {
        this.router.navigate(['/paises']);
      }
    });
  }

  /** Al tocar un pin del mapa, lleva el foco a la tarjeta de esa atracción. */
  irATarjeta(indice: number): void {
    const el = document.getElementById(`atraccion-${indice}`);
    if (el) {
      el.scrollIntoView({ behavior: desplazamiento(), block: 'center' });
      el.focus({ preventScroll: true });
    }
  }

}
