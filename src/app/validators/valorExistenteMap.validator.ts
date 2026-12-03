import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

export function valorExistenteMap(mapa: Map<string, string>): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {

    // Sin espacios en los costados y sin mayúsculas: "Europa " o "europa" son la misma lista que "Europa".
    const valorComprobar = typeof control.value === 'string' ? control.value.trim().toLowerCase() : '';

    if (!valorComprobar) {
      return null;
    }

    const yaExiste = Array.from(mapa.values()).some(nombre => String(nombre).trim().toLowerCase() === valorComprobar);

    return yaExiste ? { valorExistente: true } : null;
  };
}
