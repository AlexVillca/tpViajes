import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UsuariosService } from '../../../core/service/usuarios.service';
import { ListaFav } from '../../../models/interface/usuario.interface';
import { IdUsuarioService } from '../../../core/service/id-usuario.service';
import { Router, RouterModule } from '@angular/router';
import { Location } from '@angular/common';
import { ImagenesLista } from '../../../models/interface/imagenesLista.interface';
import { PaisesService } from '../../../core/service/paises.service';
import { Pais } from '../../../models/interface/pais.interface';
import { CardComponent } from "../../utils/card/card.component";
import { TranslatePipe } from '@ngx-translate/core';
import { RecomendacionesComponent } from '../recomendaciones/recomendaciones.component';

/**
 * Página de favoritos: muestra las listas de ciudades guardadas del usuario como tarjetas, cada una
 * con imágenes de muestra tomadas de las atracciones de sus ciudades.
 */
@Component({
  selector: 'app-lista-de-listas',
  standalone: true,
  imports: [CommonModule, RouterModule, CardComponent, TranslatePipe, RecomendacionesComponent],
  templateUrl: './lista-de-listas.component.html'
})
export class ListaDeListasComponent implements OnInit {
  us = inject(UsuariosService);
  ids = inject(IdUsuarioService);
  router = inject(Router);
  paisesService = inject(PaisesService);
  locationService = inject(Location);
  private destroyRef = inject(DestroyRef);

  listas: ImagenesLista[] = [];
  /** Las listas y los países tal como llegan: los usa "Te puede gustar". */
  listasFav: ListaFav[] = [];
  paises: Pais[] = [];
  cargando = false;
  errorCarga = '';

  ngOnInit(): void {
    this.cargando = true;
    this.errorCarga = '';

    // Se corta al salir de la página: si no, cada cambio de sesión volvía a pedir las listas y los países.
    this.ids.id$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(
      {
        next: (idObtenido) => {
          if (idObtenido) {
            this.us.obtenerListasFav(idObtenido).subscribe(
              {
                next: (lista) => {
                  this.paisesService.getPaises().subscribe({
                    next: (paises) => {
                      this.listasFav = lista;
                      this.paises = paises;
                      this.obtenerImagenesListas(lista, paises);
                      this.cargando = false;
                    },
                    error: (e) => {
                      this.errorCarga = e?.message ?? 'mensajes.cargarPaises';
                      this.cargando = false;
                    }
                  });
                },
                error: (e) => {
                  this.errorCarga = e?.message ?? 'mensajes.cargarListas';
                  this.cargando = false;
                }
              }
            );
          } else {
            this.errorCarga = 'mensajes.usuarioActual';
            this.cargando = false;
          }
        },
        error: (e) => {
          this.errorCarga = e?.message ?? 'mensajes.usuarioActual';
          this.cargando = false;
        }
      });
  }

  accederLista(idLista: string) {
    this.router.navigate(['/listaCiudadesComp',idLista]);
  }

  volver() {
    this.locationService.back();
  }

  obtenerImagenesListas(listasFav: ListaFav[], paises: Pais[]): void {
    this.listas = listasFav.map(lista => {
      const imagenes: string[] = [];

      lista.listaCiudades.forEach(ciudadEnLista => {

        const pais = paises.find(p => p.codigo === ciudadEnLista.codigoPais);
        if (!pais) return;

        const ciudad = pais.ciudades?.find(c => c.nombre === ciudadEnLista.nombre);
        if (!ciudad) return;

        const imagenAtr = ciudad.atracciones?.find(a => a.imagen)?.imagen;
        if (imagenAtr) { imagenes.push(imagenAtr); }
      });

      return {
        id: lista.idLista,
        nombre: lista.nombreLista,
        imagenes
      };
    });

  }

}
