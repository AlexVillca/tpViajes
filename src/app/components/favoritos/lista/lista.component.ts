import { CiudadEnLista, ListaFav } from './../../../models/interface/usuario.interface';
import { Component, DestroyRef, inject, OnDestroy, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { switchMap } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UsuariosService } from '../../../core/service/usuarios.service';
import { IdUsuarioService } from '../../../core/service/id-usuario.service';
import { CiudadDataService } from '../../../core/service/ciudad-data.service';
import { Pais } from '../../../models/interface/pais.interface';
import { PaisDataService } from '../../../core/service/pais-data.service';
import { PaisesService } from '../../../core/service/paises.service';
import { CommonModule } from '@angular/common';
import { Location } from '@angular/common';
import { ImagenesCiudad } from '../../../models/interface/imagenesLista.interface';

import { CardComponent } from '../../utils/card/card.component';
import { FormsModule } from '@angular/forms';
import { FeedbackService } from '../../../core/service/feedback.service';
import { TituloPaginaService } from '../../../core/service/titulo-pagina.service';

import { TituloListaComponent } from './titulo-lista/titulo-lista.component';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-lista',
  standalone: true,
  imports: [CommonModule,CardComponent, FormsModule,TituloListaComponent, TranslatePipe, RouterLink, PopUpConfirmarComponent],
  templateUrl: './lista.component.html'
})
export class ListaComponent implements OnInit,OnDestroy{
  activatedRoute = inject(ActivatedRoute);
  idioma = inject(IdiomaService);
  usuariosService = inject(UsuariosService);
  idUsuarioService = inject(IdUsuarioService);
  ciudadDataService = inject(CiudadDataService);
  paisDataService = inject(PaisDataService);
  router = inject(Router);
  paisesService = inject(PaisesService);
  locationService = inject(Location);
  feedback = inject(FeedbackService);
  private titulo = inject(TituloPaginaService);
  private destroyRef = inject(DestroyRef);

  lista:ListaFav | undefined;
  listaImagenes:ImagenesCiudad[] = [];
  cargando = false;
  errorCarga = '';
  private cambiosPendientes = false;
  private listaEliminada = false;

  private idLista:string = "";
  idUsuario:string = "";

  guardarNuevoTitulo(titulo:string):void{
    if(this.lista == null) return;
    const tituloAnterior = this.lista.nombreLista;
    this.lista.nombreLista = titulo;
    this.ponerTituloDePestania();

    this.usuariosService.actualizarListaFavoritos(this.idUsuario,this.lista).subscribe(
      {
        next:()=>{
          this.feedback.success('mensajes.nombreListaActualizado');
        },
        error:(error)=>{
          if (this.lista) {
            this.lista.nombreLista = tituloAnterior;
            this.ponerTituloDePestania();
          }
          this.feedback.error(error.message);
        }
      }
    )

  }

  /** La pestaña lleva el nombre de la lista. */
  private ponerTituloDePestania(): void {
    this.titulo.establecer(this.activatedRoute, () => this.lista?.nombreLista ?? '');
  }

  ngOnInit(): void {
    this.cargando = true;
    this.errorCarga = '';

    // switchMap: si cambia la lista de la URL, deja de escuchar la sesión de la anterior; takeUntilDestroyed
    // corta todo al salir. Antes, cada cambio de lista dejaba otra suscripción a la sesión abierta para siempre.
    this.activatedRoute.paramMap.pipe(
      switchMap(param => {
        this.idLista = param.get('idLista') ?? "";
        return this.idUsuarioService.id$;
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(
      {
        next:(idUsuarioLogueado)=>{
          if(idUsuarioLogueado){
            this.idUsuario = idUsuarioLogueado;
            this.usuariosService.obtenerListaFav(this.idUsuario,this.idLista).subscribe(
              {
                next:(listaObtenida)=>{
                  if(listaObtenida != undefined){
                    this.lista = listaObtenida;
                    this.ponerTituloDePestania();

                    this.paisesService.getPaises().subscribe(
                      {
                        next:(listaPaises)=>{
                          this.obtenerImagenesCiudades(listaObtenida,listaPaises);
                          this.cargando = false;
                        },
                        error:(e)=>{
                          this.errorCarga = e?.message ?? 'mensajes.cargarCiudades';
                          this.cargando = false;
                        }

                      }
                    )
                  } else {
                    this.errorCarga = 'mensajes.obtenerLista';
                    this.cargando = false;
                  }
                },
                error:(error)=>{
                  this.errorCarga = error?.message ?? 'mensajes.obtenerLista';
                  this.cargando = false;
                }
              }
            )
          } else {
            this.errorCarga = 'mensajes.usuarioActual';
            this.cargando = false;
          }
        },
        error:(e)=>{
          this.errorCarga = e?.message ?? 'mensajes.usuarioActual';
          this.cargando = false;
        }
      }
    );
  }

  /** Abre la ciudad con Enter o Espacio sobre la tarjeta (no cuando el foco está en el botón de borrar). */
  abrirConTeclado(evento: Event, ciudad: CiudadEnLista): void {
    if (evento.target !== evento.currentTarget) return;
    evento.preventDefault();
    this.accederCiudad(ciudad);
  }

  obtenerImagenesCiudades(listaFav: ListaFav, paises: Pais[]): void {
    if(this.lista == null){return;}
    this.listaImagenes = this.lista.listaCiudades.map(ciudadEnListada => {

      const pais = paises.find(p => p.codigo === ciudadEnListada.codigoPais);
      if (!pais) return;

      const ciudad = pais.ciudades?.find(c => c.nombre === ciudadEnListada.nombre);
      if (!ciudad) return;

      const imagenes: string[] = [];

      if (ciudad.atracciones != undefined && ciudad.atracciones.length>0)
        if (ciudad.atracciones[0].imagen) imagenes.push(ciudad.atracciones[0].imagen);

        return {
          ciudad: {
            codigoPais: pais.codigo,
            nombre: ciudad.nombre},
          nombreEn: ciudad.en?.nombre,
          imagenes: imagenes
        } as ImagenesCiudad;

      }).filter((x): x is ImagenesCiudad => x != null);

  }

  accederCiudad(ciudadSelec:CiudadEnLista){
    this.paisesService.getPaises().subscribe(
      {
        next:(p)=>{
          const paisRequerido = p.find(pais => pais.codigo === ciudadSelec.codigoPais);

          if(paisRequerido === undefined){
            this.feedback.error('mensajes.paisNoEncontrado');
            return;
          }

          if(paisRequerido.ciudades === undefined){
            this.feedback.error('mensajes.paisSinCiudades');
            return;
          }

          const ciudadCargar = paisRequerido.ciudades.find(c => c.nombre === ciudadSelec.nombre);
          if(ciudadCargar){
            this.paisDataService.setPais(paisRequerido);
            this.ciudadDataService.setCiudad(ciudadCargar);
            this.router.navigate(['/ciudad', paisRequerido.id, ciudadCargar.nombre]);
          }else{
            this.feedback.error('mensajes.ciudadNoEncontrada');
          }

        },
        error:(e)=>{
          this.feedback.error(e.message);
        }
      }
    )
  }

  ngOnDestroy(): void {
    if (!this.listaEliminada && this.cambiosPendientes) {
      this.guardarCambios();
    }
  }

  guardarCambios(){
    if(this.lista === undefined){
      return;
    }
     this.usuariosService.obtenerListasFav(this.idUsuario).subscribe(
      {
        next:(listas)=>{
          for(let i = 0;i<listas.length;i++){
            if(listas[i].idLista === this.idLista){

              if(this.lista)

                listas[i].listaCiudades = this.lista.listaCiudades;
              }

          }
          this.usuariosService.actualizarListasFavoritos(this.idUsuario,listas).subscribe({
            next:()=>{
              this.cambiosPendientes = false;
            },
            error:(error)=>{
              this.feedback.error(error.message);
            }
          });
        },
        error:(error)=>{
          this.feedback.error(error.message);
        }
      }
    )
  }

  /** Ciudad que se pidió quitar: antes de sacarla de la lista se pide confirmación (antes se iba con un clic). */
  ciudadAQuitar: ImagenesCiudad | null = null;

  confirmarQuitarCiudad(): void {
    const item = this.ciudadAQuitar;
    this.ciudadAQuitar = null;
    if (item) this.eliminarDeLaLista(item.ciudad);
  }

  eliminarDeLaLista(ciudadEliminar:CiudadEnLista){

    if(!(this.lista && this.lista)){
      return;
    }

    let index = this.lista.listaCiudades.findIndex(c => c.codigoPais === ciudadEliminar.codigoPais && c.nombre === ciudadEliminar.nombre);

    if(index >= 0){

      this.lista.listaCiudades = this.lista.listaCiudades.filter(c => !(c.codigoPais == ciudadEliminar.codigoPais && c.nombre == ciudadEliminar.nombre));

      this.listaImagenes = this.listaImagenes.filter(c => !(c.ciudad.codigoPais == ciudadEliminar.codigoPais && c.ciudad.nombre == ciudadEliminar.nombre));
      this.cambiosPendientes = true;
      // Se guarda enseguida: si se cerraba la pestaña antes de salir de la página, el cambio se perdía.
      this.guardarCambios();

    }else{
      this.feedback.error('mensajes.quitarCiudad');
    }

  }

  eliminarLista(){
    if(this.lista == undefined) return;
    this.usuariosService.eliminarListaFavoritos(this.lista!.idLista,this.idUsuario).subscribe(
    {
      next:()=>{
        this.listaEliminada = true;
        this.cambiosPendientes = false;
        this.feedback.success('mensajes.listaEliminada');
        this.locationService.back();
      },
      error:(error)=>{
        this.feedback.error(error.message);
      }
    });
  }

  /** Nombre de la ciudad en el idioma de la interfaz. */
  tituloCiudad(item: ImagenesCiudad): string {
    return this.idioma.esIngles && item.nombreEn ? item.nombreEn : item.ciudad.nombre;
  }

}

