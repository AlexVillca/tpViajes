import { Routes } from '@angular/router';
import { HomeComponent } from './components/home/home.component';
import { authGuard } from './core/auth/auth.guard';
import { adminGuard } from './core/auth/admin.guard';
import { cambiosSinGuardarGuard } from './core/auth/cambios-sin-guardar.guard';

// El inicio se carga con la app; el resto de las páginas se descarga recién cuando se visita
// (carga diferida), así el paquete inicial es más liviano. Leaflet, por ejemplo, llega recién con las páginas que
// tienen mapa (países, fichas, planificador y Mi mapa).
export const routes: Routes = [

  { path: '', component: HomeComponent },
  { path: 'home', component: HomeComponent },
  { path: 'login', loadComponent: () => import('./core/auth/login-form/login-form.component').then(m => m.LoginFormComponent) },
  { path: 'register', loadComponent: () => import('./core/auth/register/register.component').then(m => m.RegisterComponent) },
  { path: 'paises', loadComponent: () => import('./components/paises/explorar/explorar.component').then(m => m.ExplorarComponent) },
  { path: 'pais/:id', loadComponent: () => import('./components/paises/pais-detail/pais-detail.component').then(m => m.PaisDetailComponent) },
  { path: 'ciudad/:paisId/:ciudad', loadComponent: () => import('./components/paises/ciudad-detail/ciudad-detail.component').then(m => m.CiudadDetailComponent) },
  // Links antiguos sin id (bookmarks viejos): mandan a explorar en vez de dejar la pantalla en blanco.
  { path: 'pais', pathMatch: 'full', redirectTo: 'paises' },
  { path: 'ciudad', pathMatch: 'full', redirectTo: 'paises' },
  { path: 'Juego', loadComponent: () => import('./game/game.component').then(m => m.GameComponent) },
  { path: 'ranking', loadComponent: () => import('./components/ranking/ranking.component').then(m => m.RankingComponent) },
  { path: 'favoritos', canActivate: [authGuard], loadComponent: () => import('./components/favoritos/lista-de-listas/lista-de-listas.component').then(m => m.ListaDeListasComponent) },
  // Fase 3: planificador de viajes y mapa de países visitados (con sesión).
  { path: 'viajes', canActivate: [authGuard], loadComponent: () => import('./components/viajes/lista-viajes/lista-viajes.component').then(m => m.ListaViajesComponent) },
  { path: 'viajes/:id', canActivate: [authGuard], canDeactivate: [cambiosSinGuardarGuard], loadComponent: () => import('./components/viajes/viaje-detalle/viaje-detalle.component').then(m => m.ViajeDetalleComponent) },
  { path: 'mi-mapa', canActivate: [authGuard], loadComponent: () => import('./components/mi-mapa/mi-mapa.component').then(m => m.MiMapaComponent) },
  { path: 'listaCiudadesComp/:idLista', canActivate: [authGuard], loadComponent: () => import('./components/favoritos/lista/lista.component').then(m => m.ListaComponent) },
  { path: 'contact', loadComponent: () => import('./components/home/contact-us/contact-us.component').then(m => m.ContactUsComponent) },
  { path: 'about', loadComponent: () => import('./components/home/about-us/about-us.component').then(m => m.AboutUsComponent) },
  { path: 'updateP', canActivate: [authGuard], loadComponent: () => import('./core/auth/update-password/update-password.component').then(m => m.UpdatePasswordComponent) },
  { path: 'fichaUser', canActivate: [authGuard], loadComponent: () => import('./core/auth/ficha-user/ficha-user.component').then(m => m.FichaUserComponent) },
  { path: 'editarPerfil', canActivate: [authGuard], loadComponent: () => import('./core/auth/editar-perfil/editar-perfil.component').then(m => m.EditarPerfilComponent) },
  { path: 'admin', canActivate: [adminGuard], canDeactivate: [cambiosSinGuardarGuard], loadComponent: () => import('./components/admin/admin.component').then(m => m.AdminComponent) },
  { path: '**', redirectTo: '' }

];
