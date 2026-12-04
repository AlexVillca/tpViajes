import { Routes } from '@angular/router';
import { HomeComponent } from './components/home/home.component';
import { authGuard } from './core/auth/auth.guard';
import { adminGuard } from './core/auth/admin.guard';
import { cambiosSinGuardarGuard } from './core/auth/cambios-sin-guardar.guard';

// El inicio se carga con la app; el resto de las páginas se descarga recién cuando se visita
// (carga diferida), así el paquete inicial es más liviano. Leaflet, por ejemplo, llega recién con las páginas que
// tienen mapa (países, fichas, planificador y Mi mapa).
// Las direcciones van en español y en minúscula. "title" es la clave de traducción del título de la pestaña
// (lo arma core/service/titulo-pagina.service.ts).
export const routes: Routes = [

  { path: '', component: HomeComponent, title: 'titulos.inicio' },
  { path: 'ingresar', title: 'titulos.ingresar', loadComponent: () => import('./core/auth/login-form/login-form.component').then(m => m.LoginFormComponent) },
  { path: 'registro', title: 'titulos.registro', loadComponent: () => import('./core/auth/register/register.component').then(m => m.RegisterComponent) },
  { path: 'paises', title: 'titulos.paises', loadComponent: () => import('./components/paises/explorar/explorar.component').then(m => m.ExplorarComponent) },
  { path: 'pais/:id', title: 'titulos.pais', loadComponent: () => import('./components/paises/pais-detail/pais-detail.component').then(m => m.PaisDetailComponent) },
  { path: 'ciudad/:paisId/:ciudad', title: 'titulos.ciudad', loadComponent: () => import('./components/paises/ciudad-detail/ciudad-detail.component').then(m => m.CiudadDetailComponent) },
  { path: 'juego', title: 'titulos.juego', loadComponent: () => import('./game/game.component').then(m => m.GameComponent) },
  { path: 'ranking', title: 'titulos.ranking', loadComponent: () => import('./components/ranking/ranking.component').then(m => m.RankingComponent) },
  { path: 'favoritos', title: 'titulos.favoritos', canActivate: [authGuard], loadComponent: () => import('./components/favoritos/lista-de-listas/lista-de-listas.component').then(m => m.ListaDeListasComponent) },
  { path: 'favoritos/:idLista', title: 'titulos.lista', canActivate: [authGuard], loadComponent: () => import('./components/favoritos/lista/lista.component').then(m => m.ListaComponent) },
  // Fase 3: planificador de viajes y mapa de países visitados (con sesión).
  { path: 'viajes', title: 'titulos.viajes', canActivate: [authGuard], loadComponent: () => import('./components/viajes/lista-viajes/lista-viajes.component').then(m => m.ListaViajesComponent) },
  { path: 'viajes/:id', title: 'titulos.viaje', canActivate: [authGuard], canDeactivate: [cambiosSinGuardarGuard], loadComponent: () => import('./components/viajes/viaje-detalle/viaje-detalle.component').then(m => m.ViajeDetalleComponent) },
  { path: 'mi-mapa', title: 'titulos.miMapa', canActivate: [authGuard], loadComponent: () => import('./components/mi-mapa/mi-mapa.component').then(m => m.MiMapaComponent) },
  { path: 'contacto', title: 'titulos.contacto', loadComponent: () => import('./components/home/contact-us/contact-us.component').then(m => m.ContactUsComponent) },
  { path: 'nosotros', title: 'titulos.nosotros', loadComponent: () => import('./components/home/about-us/about-us.component').then(m => m.AboutUsComponent) },
  { path: 'perfil', title: 'titulos.perfil', canActivate: [authGuard], loadComponent: () => import('./core/auth/ficha-user/ficha-user.component').then(m => m.FichaUserComponent) },
  { path: 'perfil/editar', title: 'titulos.editarPerfil', canActivate: [authGuard], loadComponent: () => import('./core/auth/editar-perfil/editar-perfil.component').then(m => m.EditarPerfilComponent) },
  { path: 'perfil/contrasena', title: 'titulos.cambiarContrasena', canActivate: [authGuard], loadComponent: () => import('./core/auth/update-password/update-password.component').then(m => m.UpdatePasswordComponent) },
  { path: 'admin', title: 'titulos.admin', canActivate: [adminGuard], canDeactivate: [cambiosSinGuardarGuard], loadComponent: () => import('./components/admin/admin.component').then(m => m.AdminComponent) },

  // Direcciones viejas (links guardados o compartidos antes del cambio de nombres): llevan a la nueva.
  { path: 'home', pathMatch: 'full', redirectTo: '' },
  { path: 'login', pathMatch: 'full', redirectTo: 'ingresar' },
  { path: 'register', pathMatch: 'full', redirectTo: 'registro' },
  { path: 'Juego', pathMatch: 'full', redirectTo: 'juego' },
  { path: 'listaCiudadesComp/:idLista', pathMatch: 'full', redirectTo: 'favoritos/:idLista' },
  { path: 'contact', pathMatch: 'full', redirectTo: 'contacto' },
  { path: 'about', pathMatch: 'full', redirectTo: 'nosotros' },
  { path: 'fichaUser', pathMatch: 'full', redirectTo: 'perfil' },
  { path: 'editarPerfil', pathMatch: 'full', redirectTo: 'perfil/editar' },
  { path: 'updateP', pathMatch: 'full', redirectTo: 'perfil/contrasena' },
  // Links sin id: mandan a explorar en vez de dejar la pantalla en blanco.
  { path: 'pais', pathMatch: 'full', redirectTo: 'paises' },
  { path: 'ciudad', pathMatch: 'full', redirectTo: 'paises' },

  // Cualquier otra dirección: página "no encontrada" (antes mandaba al inicio sin avisar).
  { path: '**', title: 'titulos.noEncontrada', loadComponent: () => import('./components/no-encontrada/no-encontrada.component').then(m => m.NoEncontradaComponent) }

];
