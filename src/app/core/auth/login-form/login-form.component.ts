import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { UsuariosService } from '../../service/usuarios.service';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Formulario de inicio de sesión. Ante credenciales inválidas muestra un mensaje genérico (no revela
 * si la cuenta existe) y, al entrar, respeta el returnUrl para volver a donde se quería ir.
 * Si llegó acá porque la sesión venció (motivo=sesion-vencida), lo avisa arriba del formulario.
 */
@Component({
  selector: 'app-login-form',
  standalone: true,
  imports: [ReactiveFormsModule,CommonModule,RouterModule, TranslatePipe],
  templateUrl: './login-form.component.html'
})
export class LoginFormComponent {
  usuarioService = inject(UsuariosService);
  routerService = inject(Router);
  route = inject(ActivatedRoute);
  fb = inject(FormBuilder);
  formulario = this.fb.nonNullable.group({
    usuario: ['',[Validators.required]],
    password: ['',[Validators.required]]
  })

  credencialesInvalidas = false;
  serverError = '';
  /** La sesión venció o se cerró desde otro lado (lo marca el interceptor al recibir un 401). */
  readonly sesionVencida = this.route.snapshot.queryParamMap.get('motivo') === 'sesion-vencida';
  loguearse(){
    this.credencialesInvalidas = false;
    this.serverError = '';
    if(this.formulario.invalid){
      this.formulario.markAllAsTouched();
      return;
    }
    this.usuarioService.login(this.formulario.get("usuario")?.value ?? "", this.formulario.get("password")?.value ?? "").subscribe(
      {
        next:(ok)=>{
          if(ok){
            this.routerService.navigateByUrl(paginaDeVuelta(this.route.snapshot.queryParamMap.get('returnUrl')));
          }else{
            this.credencialesInvalidas = true;
          }
        },
        error:(e)=>{
          this.serverError = e.message;
        }
      }
  )
  }

}

/**
 * La página a la que se vuelve después de entrar: solo direcciones de la propia app ("/algo"), nunca el login o el
 * registro (volvería a pedir los datos) ni direcciones de otro sitio ("//sitio.com").
 */
export function paginaDeVuelta(returnUrl: string | null): string {
  if (!returnUrl || !returnUrl.startsWith('/') || returnUrl.startsWith('//')) return '/';
  if (/^\/(ingresar|registro|login|register)(?=$|[/?#])/.test(returnUrl)) return '/';
  return returnUrl;
}
