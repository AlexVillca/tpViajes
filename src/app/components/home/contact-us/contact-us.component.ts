import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { emailComoElServidor } from '../../../validators/credenciales.validator';
import { FeedbackService } from '../../../core/service/feedback.service';
import { ContactoService } from '../../../core/service/contacto.service';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Formulario de contacto. Valida nombre, email y mensaje y los manda al backend, que los guarda para
 * que los lean los admins desde el panel (pestaña Mensajes). Mientras se envía, el botón queda
 * desactivado, así un doble clic no manda el mensaje dos veces.
 */
@Component({
  selector: 'app-contact-us',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslatePipe],
  templateUrl: './contact-us.component.html'
})
export class ContactUsComponent {
  feedback = inject(FeedbackService);
  fb = inject(FormBuilder);
  private contacto = inject(ContactoService);
  enviando = false;

  formulario = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(3)]],
    email: ['', [Validators.required, emailComoElServidor]],
    message: ['', [Validators.required, Validators.minLength(10)]]
  });

  onSubmit() {
    if (this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      return;
    }
    if (this.enviando) return;

    const { name, email, message } = this.formulario.getRawValue();
    this.enviando = true;
    this.contacto.enviar({ nombre: name.trim(), email: email.trim(), mensaje: message.trim() }).subscribe({
      next: () => {
        this.enviando = false;
        this.feedback.success('mensajes.graciasContacto');
        this.formulario.reset({
          name: '',
          email: '',
          message: ''
        });
      },
      error: (e: Error) => {
        this.enviando = false;
        this.feedback.error(e.message);
      }
    });
  }
}
