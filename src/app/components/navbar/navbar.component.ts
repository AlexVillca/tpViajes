import { Component,HostListener, inject, OnInit } from '@angular/core';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { filter } from 'rxjs';

import { IdUsuarioService } from '../../core/service/id-usuario.service';
import { UsuariosService } from '../../core/service/usuarios.service';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { SelectorIdiomaComponent } from '../utils/selector-idioma/selector-idioma.component';
import { SelectorTemaComponent } from '../utils/selector-tema/selector-tema.component';

/**
 * Barra de navegación superior: enlaces a las secciones, selector de idioma y menú de usuario
 * (iniciar/cerrar sesión, perfil). Resalta la sección activa según la URL y cierra los menús al
 * navegar o al hacer clic afuera.
 */
@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterModule,CommonModule, TranslatePipe, SelectorIdiomaComponent, SelectorTemaComponent],
  templateUrl: './navbar.component.html'
})
export class NavbarComponent implements OnInit{

  idUsuarioService = inject(IdUsuarioService);
  usuariosService = inject(UsuariosService);
  routerService = inject(Router);
  flag:boolean = false;
  esAdmin = false;
  username: string | null = null;
  menuOpen: boolean = false;
  dropdownOpen: boolean = false;

  get seccionActiva(): string {
    const segmentos = this.routerService.parseUrl(this.routerService.url)
      .root.children['primary']?.segments.map(segmento => segmento.path) ?? [];

    if (segmentos.length === 0 || (segmentos.length === 1 && segmentos[0] === 'home')) {
      return 'inicio';
    }

    // La exploración y las fichas de país y de ciudad son de la misma sección, tengan los segmentos que tengan.
    if (['paises', 'pais', 'ciudad'].includes(segmentos[0])) return 'paises';
    if (segmentos.length === 1) {
      if (segmentos[0] === 'favoritos') return 'favoritos';
      if (segmentos[0] === 'Juego') return 'minijuego';
      if (segmentos[0] === 'ranking') return 'ranking';
      if (segmentos[0] === 'mi-mapa') return 'mi-mapa';
    }
    if (segmentos[0] === 'viajes') return 'viajes';

    if (segmentos.length === 2 && segmentos[0] === 'listaCiudadesComp') {
      return 'favoritos';
    }

    return '';
  }

  ngOnInit() {
    this.idUsuarioService.session$.subscribe((session) => {
      this.flag = !!session;
      this.esAdmin = session?.rol === 'admin';
      this.username = session?.username || null;
    });

    this.routerService.events
      .pipe(filter(evento => evento instanceof NavigationEnd))
      .subscribe(() => {
        this.menuOpen = false;
        this.dropdownOpen = false;
      });
  }

  cerrarMenus() {
    this.menuOpen = false;
    this.dropdownOpen = false;
  }

  toggleMenu() {
    this.menuOpen = !this.menuOpen;
  }

  toggleDropdown() {
    this.dropdownOpen = !this.dropdownOpen;
  }

  logOut(){
    this.cerrarMenus();
    this.usuariosService.logout().subscribe(() => this.routerService.navigate(['home']));
  }

  @HostListener('document:click', ['$event'])
  handleClickOutside(event: Event) {
    const target = event.target as HTMLElement;
    const isInsideMenu = target.closest('.navbar-container');
    const isInsideDropdown = target.closest('.user-dropdown') || target.closest('.user-image');

    if (!isInsideMenu && !isInsideDropdown && this.dropdownOpen) {
      this.dropdownOpen = false;
    }

    if (!isInsideMenu && this.menuOpen) {
      this.menuOpen = false;
    }
  }

}
