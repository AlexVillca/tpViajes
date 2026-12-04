import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { NavbarComponent } from './navbar.component';
import { IdUsuarioService } from '../../core/service/id-usuario.service';
import { UsuariosService } from '../../core/service/usuarios.service';
import { proveerTraducciones } from '../../core/i18n/traducciones.providers';

describe('NavbarComponent - sección resaltada', () => {
  it('"Países" queda resaltado en la exploración y también dentro de las fichas de país y de ciudad', () => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: IdUsuarioService, useValue: { session$: new BehaviorSubject(null) } },
        { provide: UsuariosService, useValue: { logout: () => of(undefined) } }]
    });
    const navbar = TestBed.createComponent(NavbarComponent).componentInstance;
    const url = spyOnProperty(TestBed.inject(Router), 'url');
    const seccion = (direccion: string) => { url.and.returnValue(direccion); return navbar.seccionActiva; };

    expect(seccion('/paises')).toBe('paises');
    expect(seccion('/pais/ar')).toBe('paises');
    expect(seccion('/ciudad/ar/C%C3%B3rdoba')).toBe('paises');
    expect(seccion('/')).toBe('inicio');
    expect(seccion('/juego')).toBe('minijuego');
    expect(seccion('/mi-mapa')).toBe('mi-mapa');
    expect(seccion('/viajes/abc')).toBe('viajes');
    expect(seccion('/favoritos')).toBe('favoritos');
    expect(seccion('/favoritos/3')).toBe('favoritos');
    expect(seccion('/admin')).toBe('');
  });
});

describe('NavbarComponent - accesos a la cuenta', () => {
  const crear = (sesion: unknown): HTMLElement => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: IdUsuarioService, useValue: { session$: new BehaviorSubject(sesion) } },
        { provide: UsuariosService, useValue: { logout: () => of(undefined) } }]
    });
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
    return fixture.nativeElement;
  };
  const destinos = (contenedor: Element) => Array.from(contenedor.querySelectorAll('a')).map(a => a.getAttribute('href'));

  it('sin sesión, para los celulares angostos hay un ícono de cuenta y el menú suma "Iniciar sesión" y "Registro"', () => {
    const nav = crear(null);
    const icono = nav.querySelector<HTMLAnchorElement>('a[aria-label="Iniciar sesión o crear una cuenta"]');
    expect(icono?.getAttribute('href')).toBe('/ingresar');
    expect(destinos(nav.querySelector('#navbar-menu')!)).toEqual(['/', '/paises', '/juego', '/ranking', '/ingresar', '/registro']);
  });

  it('con sesión no aparecen esos accesos y sí el menú de la cuenta', () => {
    const nav = crear({ id: '1', username: 'viajera', email: 'v@mail.com', rol: 'usuario' });
    expect(nav.querySelector('a[aria-label="Iniciar sesión o crear una cuenta"]')).toBeNull();
    expect(nav.querySelector('a[href="/registro"]')).toBeNull();
    expect(destinos(nav.querySelector('#navbar-menu')!)).toEqual(['/', '/paises', '/juego', '/ranking']);
    expect(nav.querySelector('[aria-controls="navbar-user-menu"]')).not.toBeNull();
  });
});
