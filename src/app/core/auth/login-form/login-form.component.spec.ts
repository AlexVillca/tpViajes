import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { LoginFormComponent, paginaDeVuelta } from './login-form.component';
import { UsuariosService } from '../../service/usuarios.service';
import { proveerTraducciones } from '../../i18n/traducciones.providers';

describe('paginaDeVuelta', () => {
  it('vuelve a la página de la app donde estaba la persona', () => {
    expect(paginaDeVuelta('/ciudad/ar/C%C3%B3rdoba')).toBe('/ciudad/ar/C%C3%B3rdoba');
    expect(paginaDeVuelta('/favoritos/3?orden=nombre')).toBe('/favoritos/3?orden=nombre');
  });
  it('sin página, o con una de otro sitio, va al inicio', () => {
    [null, '', 'https://otro.sitio', '//otro.sitio/robar', 'javascript:alert(1)'].forEach(url => expect(paginaDeVuelta(url)).toBe('/'));
  });
  it('nunca vuelve al login ni al registro (pediría los datos otra vez)', () => {
    ['/ingresar', '/ingresar?motivo=sesion-vencida', '/registro', '/login', '/register/'].forEach(url => expect(paginaDeVuelta(url)).toBe('/'));
    expect(paginaDeVuelta('/ingresarlo')).toBe('/ingresarlo');
  });
});

describe('LoginFormComponent', () => {
  const crear = (parametros: Record<string, string>, login = jasmine.createSpy('login').and.returnValue(of(true))) => {
    TestBed.configureTestingModule({
      imports: [LoginFormComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(parametros) } } },
        { provide: UsuariosService, useValue: { login } }]
    });
    const fixture = TestBed.createComponent(LoginFormComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('si la sesión venció, lo avisa arriba del formulario', () => {
    const fixture = crear({ motivo: 'sesion-vencida', returnUrl: '/favoritos' });
    const aviso: HTMLElement | null = fixture.nativeElement.querySelector('[role="status"]');
    expect(aviso?.textContent).toContain('Tu sesión venció');
  });

  it('sin motivo no muestra el aviso', () => {
    const fixture = crear({});
    expect(fixture.nativeElement.querySelector('[role="status"]')).toBeNull();
  });

  it('al entrar vuelve a la página donde estaba', () => {
    const fixture = crear({ motivo: 'sesion-vencida', returnUrl: '/ciudad/ar/Salta' });
    const navegar = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    fixture.componentInstance.formulario.setValue({ usuario: 'viajera', password: 'una clave larga' });
    fixture.componentInstance.loguearse();
    expect(navegar).toHaveBeenCalledOnceWith('/ciudad/ar/Salta');
  });
});
