import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { UpdatePasswordComponent } from './update-password.component';
import { UsuariosService } from '../../service/usuarios.service';
import { IdUsuarioService } from '../../service/id-usuario.service';
import { of } from 'rxjs';
import { proveerTraducciones } from '../../i18n/traducciones.providers';

describe('UpdatePasswordComponent - regreso', () => {
  it('vuelve a Perfil sin enviar el formulario ni cambiar la contraseña', () => {
    const usuarios = jasmine.createSpyObj<UsuariosService>('UsuariosService', ['cambiarContrasena']);
    TestBed.configureTestingModule({ providers: [provideRouter([]),
      { provide: UsuariosService, useValue: usuarios },
      { provide: IdUsuarioService, useValue: { id$: of('cuenta') } }
    ] });
    const router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    const component = TestBed.runInInjectionContext(() => new UpdatePasswordComponent());
    component.volver();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/perfil');
    expect(usuarios.cambiarContrasena).not.toHaveBeenCalled();
    expect(component.formularioUpdate.invalid).toBeTrue();
  });
});
describe('UpdatePasswordComponent - contraseña nueva', () => {
  const frase = 'una frase larga y fácil de recordar';
  let usuarios: jasmine.SpyObj<UsuariosService>;

  const crear = () => {
    usuarios = jasmine.createSpyObj<UsuariosService>('UsuariosService', ['cambiarContrasena']);
    usuarios.cambiarContrasena.and.returnValue(of({}));
    TestBed.configureTestingModule({
      imports: [UpdatePasswordComponent],
      providers: [proveerTraducciones(), provideRouter([]),
        { provide: UsuariosService, useValue: usuarios },
        { provide: IdUsuarioService, useValue: { id$: of('cuenta') } }]
    });
    const fixture = TestBed.createComponent(UpdatePasswordComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('acepta una frase de más de 20 caracteres (antes el formulario la cortaba) y avisa recién pasados los 72', () => {
    const fixture = crear();
    const formulario = fixture.componentInstance.formularioUpdate;
    formulario.setValue({ currentPassword: 'la clave de antes', password: frase, confirmPassword: frase });
    expect(formulario.valid).toBeTrue();

    formulario.controls['password'].setValue('viaje'.repeat(14) + 'mar');
    formulario.controls['password'].markAsTouched();
    fixture.detectChanges();
    expect(formulario.controls['password'].errors?.['maxlength']).toEqual({ requiredLength: 72, actualLength: 73 });
    expect(fixture.nativeElement.textContent).toContain('La contraseña puede tener hasta 72 caracteres');
  });

  it('al cambiarla avisa que se cerraron las otras sesiones y después vuelve al inicio', fakeAsync(() => {
    const fixture = crear();
    const router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    fixture.componentInstance.formularioUpdate.setValue({ currentPassword: 'la clave de antes', password: frase, confirmPassword: frase });

    fixture.componentInstance.update();
    fixture.detectChanges();
    expect(usuarios.cambiarContrasena).toHaveBeenCalledOnceWith('cuenta', frase, 'la clave de antes');
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Las otras sesiones abiertas de tu cuenta se cerraron');

    tick(1500);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
  }));
});
