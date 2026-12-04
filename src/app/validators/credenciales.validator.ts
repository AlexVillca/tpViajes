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

/** La misma regla que usa el servidor para el email: algo@algo.algo, sin espacios y hasta 254 caracteres. */
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Valida el email igual que el servidor. Validators.email de Angular acepta "a@b" (sin punto en el dominio),
 * que el servidor rechaza: el formulario parecía bien y al enviar volvía un error. Devuelve la misma clave
 * { email: true } que Validators.email, así los formularios muestran el mensaje que ya tenían.
 * Se valida el texto sin los espacios de los costados porque los formularios lo mandan recortado.
 */
export const emailComoElServidor: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const valor = typeof control.value === 'string' ? control.value.trim() : '';
  if (!valor) return null;
  return valor.length <= 254 && EMAIL_VALIDO.test(valor) ? null : { email: true };
};

/** bcrypt, con el que el servidor guarda la contraseña, usa solo los primeros 72 bytes. */
export const MAXIMO_BYTES_CONTRASENA = 72;

/**
 * Tope de la contraseña igual al del servidor: 72 bytes (una letra con tilde o una ñ ocupa 2). Antes el front
 * cortaba en 20 caracteres y no dejaba usar una frase larga, que es justamente una contraseña más segura.
 * Devuelve la clave "maxlength" con la misma forma que Validators.maxLength, así se muestra el mensaje que ya existía.
 */
export const contrasenaHasta72Bytes: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const valor = typeof control.value === 'string' ? control.value : '';
  const bytes = new TextEncoder().encode(valor).length;
  return bytes > MAXIMO_BYTES_CONTRASENA ? { maxlength: { requiredLength: MAXIMO_BYTES_CONTRASENA, actualLength: bytes } } : null;
};
