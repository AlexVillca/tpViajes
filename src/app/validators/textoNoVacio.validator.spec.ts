import { FormControl } from '@angular/forms';
import { textoNoVacio } from './textoNoVacio.validator';

describe('textoNoVacio', () => {
  it('marca un nombre de solo espacios, que Validators.required deja pasar', () => {
    expect(textoNoVacio(new FormControl('   '))).toEqual({ soloEspacios: true });
    expect(textoNoVacio(new FormControl('\t \n'))).toEqual({ soloEspacios: true });
  });
  it('acepta un nombre con letras (aunque tenga espacios) y deja el vacío para Validators.required', () => {
    expect(textoNoVacio(new FormControl(' Vacaciones '))).toBeNull();
    expect(textoNoVacio(new FormControl(''))).toBeNull();
    expect(textoNoVacio(new FormControl(null))).toBeNull();
  });
});
