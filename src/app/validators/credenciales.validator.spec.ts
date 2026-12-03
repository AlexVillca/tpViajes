import { FormControl, FormGroup } from '@angular/forms';
import { contrasenaNoTrivial, usuarioSinTrucos } from './credenciales.validator';

describe('usuarioSinTrucos', () => {
  const raro = (v: string): boolean => !!usuarioSinTrucos(new FormControl(v));

  it('acepta nombres normales (con tildes, ñ, números y espacio simple)', () => {
    ['alex', 'José_Núñez', 'user123', 'Ana María'].forEach(v => expect(raro(v)).toBeFalse());
  });
  it('rechaza invisibles, RTL, NUL y control', () => {
    ['​​​​', 'ab‮cd', 'ab\u0000cd', 'ab‍cd'].forEach(v => expect(raro(v)).toBeTrue());
  });
  it('rechaza mezclar alfabetos (la "а" cirílica de "аdmin")', () => {
    expect(raro('аdmin')).toBeTrue();
  });
  it('rechaza espacios al borde o dobles y marcas apiladas', () => {
    [' alex', 'alex ', 'al  ex', 'á̂̃lex'].forEach(v => expect(raro(v)).toBeTrue());
  });
});

describe('contrasenaNoTrivial', () => {
  const debil = (v: string): boolean => !!contrasenaNoTrivial(new FormControl(v));

  it('acepta una contraseña razonable', () => {
    expect(debil('Mi-clave-2026')).toBeFalse();
  });
  it('rechaza espacios, repetidas y comunes', () => {
    ['        ', 'aaaaaaaa', '12345678', 'Password', 'CONTRASEÑA'].forEach(v => expect(debil(v)).toBeTrue());
  });
  it('rechaza una igual al usuario', () => {
    const grupo = new FormGroup({ username: new FormControl('Marcelo77'), password: new FormControl('marcelo77') });
    expect(contrasenaNoTrivial(grupo.controls.password)).toEqual({ contrasenaDebil: true });
  });
});
