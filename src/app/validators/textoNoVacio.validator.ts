import { AbstractControl, ValidationErrors } from '@angular/forms';

/**
 * Falla si el texto tiene solo espacios. Validators.required deja pasar "   ", y una lista llamada así
 * después no se podía guardar (el servidor la rechaza). El campo vacío lo sigue marcando required.
 */
export function textoNoVacio(control: AbstractControl): ValidationErrors | null {
  const valor = control.value;
  return typeof valor === 'string' && valor !== '' && valor.trim() === '' ? { soloEspacios: true } : null;
}
