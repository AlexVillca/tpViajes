import { Component, EventEmitter, inject, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIf } from '@angular/common';
import { PopUpConfirmarComponent } from '../../../utils/pop-up-confirmar/pop-up-confirmar.component';
import { UsuariosService } from '../../../../core/service/usuarios.service';
import { FeedbackService } from '../../../../core/service/feedback.service';
import { TranslatePipe } from '@ngx-translate/core';

/** Título editable de una lista de favoritos: permite renombrarla (avisando si el nombre ya existe) y pedir su borrado. */
@Component({
  selector: 'app-titulo-lista',
  standalone: true,
  imports: [FormsModule, NgIf,PopUpConfirmarComponent, TranslatePipe],
  templateUrl: './titulo-lista.component.html'
})
export class TituloListaComponent{

  @Output() eliminarLista = new EventEmitter<void>();
  @Output() nuevoTitulo = new EventEmitter<string>();
  @Input() nombreOriginal = "";
  @Input() idUser = "";
  usuarioService = inject(UsuariosService);
  feedback = inject(FeedbackService);

  tituloInput = "";

  editarTitulo:boolean = false;

  cambiarEditarTitulo():void{
    if(!this.editarTitulo) this.tituloInput = this.nombreOriginal;
    this.editarTitulo = !this.editarTitulo;
  }

  cancelarNuevoTitulo():void{
    this.tituloInput = this.nombreOriginal;
    this.cambiarEditarTitulo();
  }

  mostrarPopUp:boolean = false;


  guardarNuevoTitulo():void{
    // Un nombre vacío o con solo espacios no se guarda: se avisa y se sigue editando.
    if(this.tituloInput.trim() === ""){
      this.tituloInput = "";
      this.mostrarErrorTemporal('favoritos.nombreVacio');
      return;
    }
    this.tituloInput = this.tituloInput.trim();
    if(this.tituloInput === this.nombreOriginal){
      this.cancelarNuevoTitulo();
      return;
    }

    this.usuarioService.comprobarNombreExistenteDeLista(this.idUser,this.tituloInput).subscribe(
      {
       next: (response:boolean) => {
            if(response){
              this.mostrarErrorTemporal('favoritos.nombreExistente');
            }else{
              this.nombreOriginal = this.tituloInput;
              this.cambiarEditarTitulo();
              this.nuevoTitulo.emit(this.tituloInput);
            }
        },
        error:(error) => {
          this.feedback.error(error.message);
        }
      });

  }

  private errorTimeout?: ReturnType<typeof setTimeout>;
  mensajeNombreRepetido:boolean = false;
  /** Clave del aviso que se muestra debajo del nombre (repetido o vacío). */
  mensajeError = 'favoritos.nombreExistente';

  mostrarErrorTemporal(clave: string) {
    this.mensajeError = clave;
    this.mensajeNombreRepetido= true;
    clearTimeout(this.errorTimeout);

    this.errorTimeout = setTimeout(() => {
      this.mensajeNombreRepetido = false;
    }, 3000);
  }

  onTituloChange() {
    if (this.mensajeNombreRepetido) {
      this.mensajeNombreRepetido= false;
    }

    if (this.errorTimeout) {
      clearTimeout(this.errorTimeout);
    }
  }

}
