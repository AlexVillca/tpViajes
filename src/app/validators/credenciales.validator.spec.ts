import { FormControl, FormGroup } from '@angular/forms';
import { contrasenaHasta72Bytes, contrasenaNoTrivial, emailComoElServidor, usuarioSinTrucos } from './credenciales.validator';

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

describe('emailComoElServidor', () => {
  const invalido = (v: string): boolean => !!emailComoElServidor(new FormControl(v));

  it('acepta los emails que acepta el servidor (también con espacios a los costados, que se recortan al enviar)', () => {
    ['ana@mail.com', 'jose.nunez@facultad.edu.ar', 'a+viajes@b.co', ' ana@mail.com '].forEach(v => expect(invalido(v)).toBeFalse());
  });
  it('rechaza "a@b" (sin punto en el dominio), que Validators.email dejaba pasar y el servidor rechazaba', () => {
    ['a@b', 'ana@', '@mail.com', 'ana mail@x.com', 'ana@@mail.com', `${'a'.repeat(250)}@b.com`].forEach(v => expect(invalido(v)).toBeTrue());
  });
  it('usa la misma clave de error que Validators.email y deja el vacío para Validators.required', () => {
    expect(emailComoElServidor(new FormControl('a@b'))).toEqual({ email: true });
    expect(emailComoElServidor(new FormControl(''))).toBeNull();
  });
});

describe('contrasenaHasta72Bytes', () => {
  const error = (v: string) => contrasenaHasta72Bytes(new FormControl(v));

  it('deja usar frases largas: hasta 72 caracteres (antes cortaba en 20)', () => {
    expect(error('una frase larga es una buena contraseña')).toBeNull();
    expect(error('a'.repeat(72))).toBeNull();
  });
  it('rechaza más de 72 bytes, como el servidor: una letra con tilde o una ñ ocupa 2', () => {
    expect(error('a'.repeat(73))).toEqual({ maxlength: { requiredLength: 72, actualLength: 73 } });
    expect(error('ñ'.repeat(37))).toEqual({ maxlength: { requiredLength: 72, actualLength: 74 } });
    expect(error('ñ'.repeat(36))).toBeNull();
  });
});
