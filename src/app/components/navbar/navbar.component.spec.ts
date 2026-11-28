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
    expect(seccion('/home')).toBe('inicio');
    expect(seccion('/listaCiudadesComp/3')).toBe('favoritos');
    expect(seccion('/admin')).toBe('');
  });
});
