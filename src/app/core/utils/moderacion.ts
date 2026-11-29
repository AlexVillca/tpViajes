// ============================================================
// moderacion.ts
// Revisa el texto de un comentario ANTES de enviarlo:
//   - rechaza links, emails y spam
//   - cambia las malas palabras por ****
// ============================================================

export const COMENTARIO_MIN = 3;   // mínimo de caracteres
export const COMENTARIO_MAX = 500; // máximo de caracteres

/**
 * Resultado del filtro. Puede ser de dos formas:
 *  - { ok: true, mensaje }  -> se puede enviar, "mensaje" ya viene censurado
 *  - { ok: false, code }    -> hay que rechazarlo, "code" dice el motivo
 */
export type ResultadoModeracion =
  | { ok: true; mensaje: string }
  | { ok: false; code: string };

// Lista de palabras a censurar. En minúscula y SIN tildes.
// Para agregar más, sumá otra palabra a la lista.
const PALABRAS = new Set([
  // Español
  'puta', 'puto', 'mierda', 'carajo', 'pelotudo', 'pelotuda', 'forro', 'forra',
  'verga', 'pija', 'cagon', 'imbecil', 'idiota', 'estupido', 'estupida',
  'gilipollas', 'cabron', 'malparido', 'hdp',
  // Español: derivados
  'putita', 'putito', 'putazo', 'putisima', 'puton', 'putona', 'hijueputa', 'hijoputa',
  'mierdoso', 'mierdero', 'pelotudez', 'pendejo', 'pendeja', 'malparida', 'cabrona', 'gilipolla',
  // Inglés
  'fuck', 'fucker', 'fucking', 'fucked', 'motherfucker', 'shit', 'shitty', 'bullshit',
  'bitch', 'bitches', 'asshole', 'bastard', 'cunt', 'slut', 'whore', 'dickhead',
  'wanker', 'twat', 'retard', 'idiot'
]);

// Letras que se usan para disfrazar palabras: "pelotud0" -> "pelotudo"
const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's'
};

// Una "palabra" es una secuencia de letras, números, @ o $
const PALABRA = /[\p{L}\p{N}@$]+/gu;

/**
 * Deja una palabra en su forma "base" para compararla con la lista.
 * Cómo: pasa a minúscula, quita tildes (conserva la ñ) y cambia
 * los números/símbolos por letras. Ej: "PelotÚd0" -> "pelotudo".
 */
function normalizarPalabra(palabra: string): string {
  return palabra
    .toLowerCase()
    .replace(/ñ/g, '\u0001')            // protege la ñ para que no pierda la tilde
    .normalize('NFD')                   // separa cada letra de su tilde
    .replace(/[\u0300-\u036f]/g, '')    // borra las tildes
    .replace(/\u0001/g, 'ñ')            // devuelve la ñ
    .split('')
    .map(letra => LEET[letra] ?? letra) // cambia 0->o, 4->a, etc.
    .join('');
}

/**
 * Genera las formas posibles de una palabra para detectar trucos.
 * Cómo: colapsa letras repetidas 3 o más veces ("mierrrda" -> "mierda")
 * y quita la "s" final ("putas" -> "puta").
 * Solo colapsa repeticiones de 3+, así "foro" nunca se confunde con "forro".
 */
function variantes(base: string): Set<string> {
  const formas = new Set<string>([
    base,
    base.replace(/(.)\1{2,}/g, '$1'),
    base.replace(/(.)\1{2,}/g, '$1$1')
  ]);
  for (const forma of [...formas]) {
    if (forma.endsWith('s')) formas.add(forma.slice(0, -1));
  }
  return formas;
}

/** Devuelve true si la palabra está en la lista de malas palabras. */
function esOfensiva(palabra: string): boolean {
  return [...variantes(normalizarPalabra(palabra))].some(v => PALABRAS.has(v));
}

/**
 * Detecta malas palabras escritas con letras sueltas: "p.u.t.a", "p u t a", "p-u-t-a".
 * Cómo: busca tramos de 3 o más caracteres sueltos separados por puntos, guiones,
 * asteriscos o espacios; prueba juntar las letras de a grupos (de más largo a más
 * corto) y, si el grupo forma una mala palabra de la lista, lo cambia por ****.
 * Si no forma ninguna, el texto queda igual (así "a y o" no se toca).
 */
const CARACTER = '[\\p{L}\\p{N}@$]';
const LETRAS_SUELTAS = new RegExp(
  `(?<!${CARACTER})${CARACTER}(?:[.\\-_*\\s]+${CARACTER}){2,}(?!${CARACTER})`, 'gu'
);

function censurarLetrasSueltas(texto: string): string {
  return texto.replace(LETRAS_SUELTAS, (tramo: string) => {
    const letras = [...tramo.matchAll(new RegExp(CARACTER, 'gu'))];
    let resultado = '';
    let ultimo = 0; // hasta dónde del tramo ya copiamos
    let i = 0;
    while (i < letras.length) {
      let censurado = false;
      for (let j = letras.length; j >= i + 3; j--) {
        const junta = letras.slice(i, j).map(l => l[0]).join('');
        if (esOfensiva(junta)) {
          resultado += tramo.slice(ultimo, letras[i].index!) + '****';
          ultimo = letras[j - 1].index! + letras[j - 1][0].length;
          i = j;
          censurado = true;
          break;
        }
      }
      if (!censurado) i++;
    }
    return resultado + tramo.slice(ultimo);
  });
}

/**
 * Cambia cada mala palabra por ****, sin tocar el resto del texto.
 * Cómo: primero junta las letras sueltas ("p.u.t.a"), después recorre el texto
 * palabra por palabra y compara palabras COMPLETAS, por eso "computadora"
 * no se censura aunque contenga "puta".
 */
export function censurar(texto: string): string {
  const sinSueltas = censurarLetrasSueltas(texto);
  
  return sinSueltas.replace(PALABRA, palabra => (esOfensiva(palabra) ? '****' : palabra));
}

// Detecta links: http://, www., dominios (.com, .xxx, etc.), acortadores y "punto com"
const REGEX_URL = new RegExp(
  '(https?:\\/\\/|ftp:\\/\\/|www\\.|' +
  '\\b[a-z0-9-]+\\.(com|net|org|ar|io|xyz|xxx|ru|info|link|tv|me|co|cc|site|online|app|dev)\\b|' +
  '\\b(bit\\.ly|t\\.co|tinyurl\\.com)|' +
  '\\bpunto\\s+(com|net|org|ar)\\b)',
  'i'
);

// Detecta emails: algo@algo.algo
const REGEX_EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;

/**
 * Función principal. Recibe lo que escribió el usuario y decide qué hacer.
 * Cómo: limpia espacios, revisa largo, email, link y spam en ese orden,
 * y recién al final censura las malas palabras (esas NO se rechazan,
 * el comentario se publica con ****).
 */
export function validarComentario(textoOriginal: string): ResultadoModeracion {
  // Saca espacios de los costados y junta espacios dobles
  const texto = textoOriginal.trim().replace(/\s+/g, ' ');

  if (texto.length === 0) return { ok: false, code: 'COMMENT_EMPTY' };
  if (texto.length < COMENTARIO_MIN) return { ok: false, code: 'COMMENT_TOO_SHORT' };
  if (texto.length > COMENTARIO_MAX) return { ok: false, code: 'COMMENT_TOO_LONG' };

  if (REGEX_EMAIL.test(texto)) return { ok: false, code: 'COMMENT_EMAIL' };
  if (REGEX_URL.test(texto)) return { ok: false, code: 'COMMENT_URL' };

  // Spam 1: el mismo caracter 10 o más veces seguidas ("aaaaaaaaaa")
  if (/(.)\1{9,}/u.test(texto)) return { ok: false, code: 'COMMENT_SPAM' };

  // Spam 2: 6 o más palabras y menos del 40% distintas ("hola hola hola hola hola hola")
  const palabras = texto.toLowerCase().split(' ');
  if (palabras.length >= 6 && new Set(palabras).size / palabras.length < 0.4) {
    return { ok: false, code: 'COMMENT_SPAM' };
  }

  return { ok: true, mensaje: censurar(texto) };
}