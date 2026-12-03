// ============================================================
// credenciales.validator.ts
// Validadores extra para el nombre de usuario y la contraseña.
// Se suman a los que ya había (largo, sin "@", etc.) y frenan trucos
// como nombres invisibles o con letras de otro alfabeto que se ven iguales.
// ============================================================
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** Contraseñas muy comunes que se rechazan aunque cumplan el largo (en minúscula y sin tildes). */
const CONTRASENAS_COMUNES = new Set([
  '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', '12341234', '123123123',
  'password', 'password1', 'password123', 'qwertyui', 'qwerty123', 'qwertyuiop', 'abcdefgh', 'abcd1234',
  'contrasena', 'contrasena1', 'contrasena123', 'iloveyou', 'admin123', 'administrador'
]);

/**
 * Valida el nombre de usuario. Devuelve { usuarioRaro: true } si tiene:
 *  - caracteres invisibles, de control o que cambian el sentido de lectura (cero ancho, RTL, NUL...),
 *  - marcas combinadas apiladas (texto "Zalgo"),
 *  - letras de dos alfabetos mezcladas (ej. una "а" cirílica dentro de "admin"),
 *  - espacios al principio, al final o dobles.
 * Los campos vacíos los maneja Validators.required.
 */
export const usuarioSinTrucos: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const valor = typeof control.value === 'string' ? control.value : '';
  if (!valor) return null;
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(valor)) return { usuarioRaro: true };
  if (/\p{M}{2,}/u.test(valor)) return { usuarioRaro: true };
  if (valor !== valor.trim() || /\s{2,}/.test(valor)) return { usuarioRaro: true };
  const alfabetos = new Set<string>();
  if (/\p{Script=Latin}/u.test(valor)) alfabetos.add('latin');
  if (/\p{Script=Cyrillic}/u.test(valor)) alfabetos.add('cirilico');
  if (/\p{Script=Greek}/u.test(valor)) alfabetos.add('griego');
  return alfabetos.size > 1 ? { usuarioRaro: true } : null;
};

/**
 * Valida que la contraseña no sea trivial. Devuelve { contrasenaDebil: true } si es:
 *  - solo espacios, o el mismo carácter repetido ("aaaaaaaa"),
 *  - una contraseña muy común ("12345678", "password"...),
 *  - igual al nombre de usuario (se lee del control "username" del mismo formulario, si existe).
 */
export const contrasenaNoTrivial: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const valor = typeof control.value === 'string' ? control.value : '';
  if (!valor) return null;
  const limpia = valor.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const usuario = control.parent?.get('username')?.value;
  const igualAlUsuario = typeof usuario === 'string' && usuario.trim() !== '' && usuario.trim().toLowerCase() === valor.trim().toLowerCase();
  const soloEspacios = valor.trim() === '';
  const repetida = new Set([...valor]).size === 1;
  return soloEspacios || repetida || CONTRASENAS_COMUNES.has(limpia) || igualAlUsuario ? { contrasenaDebil: true } : null;
};
