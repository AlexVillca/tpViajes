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
  'gilipollas', 'cabron', 'malparido', 'hdp', 'fck', 'fvck',
  // Español: derivados
  'putita', 'putito', 'putazo', 'putisima', 'puton', 'putona', 'hijueputa', 'hijoputa',
  'mierdoso', 'mierdero', 'pelotudez', 'pendejo', 'pendeja', 'malparida', 'cabrona', 'gilipolla',
  // Español: más insultos y groserías
  'sorete', 'pajero', 'pajera', 'conchudo', 'conchuda', 'culiado', 'culiao', 'conchetumare',
  'ctm', 'lpm', 'lcdtm', 'capullo', 'cojones', 'coño', 'gonorrea', 'chupapija',
  // Español: insultos de uso común en Argentina
  'boludo', 'boluda', 'boludazo', 'boludaza', 'boludito', 'boludita', 'forrazo', 'forrito', 'forrita',
  'garca', 'soreta', 'choto', 'chota', 'culo', 'orto', 'cornudo', 'cornuda', 'tarado', 'tarada',
  'culeado', 'culeada', 'culiada', 'cagona', 'trola', 'conchatumadre', 'conchadetumadre', 'conchesumadre',
  // Español: insultos discriminatorios
  'maricon', 'marica', 'sudaca', 'trolo', 'mongolico', 'mongolica', 'mogolico', 'mogolica', 'subnormal',
  // Inglés
  'fuck', 'fucker', 'fucking', 'fucked', 'motherfucker', 'shit', 'shitty', 'bullshit',
  'bitch', 'bitches', 'asshole', 'bastard', 'cunt', 'slut', 'whore', 'dickhead',
  'wanker', 'twat', 'retard', 'idiot', 'pussy', 'dumbass', 'douchebag', 'cocksucker',
  // Inglés: insultos discriminatorios
  'nigger', 'nigga', 'faggot'
]);

// Letras que se usan para disfrazar palabras: "pelotud0" -> "pelotudo"
const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's'
};

// Letras cirílicas y griegas que se ven igual que una latina ("putа" con una "а" cirílica): se pasan a la latina
// parecida solo para comparar con la lista de malas palabras.
const HOMOGLIFOS: Record<string, string> = {
  '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y', '\u0445': 'x',
  '\u0456': 'i', '\u0455': 's', '\u0458': 'j', '\u043a': 'k', '\u043c': 'm', '\u043d': 'h', '\u0442': 't',
  '\u0432': 'b', '\u03b1': 'a', '\u03bf': 'o', '\u03b5': 'e', '\u03bd': 'v', '\u03c1': 'p', '\u03b9': 'i',
  '\u03ba': 'k', '\u03c4': 't', '\u03c5': 'u', '\u03c7': 'x'
};

// Insultos tan largos y específicos que se censuran aunque vengan pegados a otras palabras ("tehijueputa").
const FRAGMENTOS_GRAVES = ['hijueputa', 'hijoputa', 'hijodeputa', 'motherfucker', 'conchetumare', 'conchatumadre', 'conchadetumadre', 'cocksucker', 'chupapija'];

// "Concha" sola no se censura: también es un lugar (la playa de La Concha, en San Sebastián). Se censura cuando
// forma el insulto: "la concha de tu madre", "concha de su hermana", "la concha tuya", "la concha de la lora".
const CONCHA_INSULTO = /\bconcha(?=\s+(?:(?:de|e)\s+(?:tu|tus|su|sus|mi)\b|tuya\b|de\s+la\s+(?:lora|madre|puta|vaca)\b))/giu;

// Una "palabra" es una secuencia de letras, números, @ o $
const PALABRA = /[\p{L}\p{N}\p{M}@$]+/gu;

/**
 * Deja una palabra en su forma "base" para compararla con la lista.
 * Cómo: pasa a minúscula, quita tildes (conserva la ñ) y cambia
 * los números/símbolos por letras. Ej: "PelotÚd0" -> "pelotudo".
 */
function normalizarPalabra(palabra: string): string {
  return palabra
    .toLowerCase()
    .replace(/ñ/g, '\u0001')            // protege la ñ para que no pierda la tilde
    .normalize('NFKD')                  // separa cada letra de su tilde (y pasa letras raras, como las de ancho completo, a normales)
    .replace(/\p{M}/gu, '')    // borra las tildes
    .replace(/\u0001/g, 'ñ')            // devuelve la ñ
    .split('')
    .map(letra => LEET[letra] ?? HOMOGLIFOS[letra] ?? letra) // cambia 0->o, 4->a, etc.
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

/** Devuelve true si la palabra contiene alguno de los insultos largos de FRAGMENTOS_GRAVES. */
function contieneFragmentoGrave(palabra: string): boolean {
  return FRAGMENTOS_GRAVES.some(f => normalizarPalabra(palabra).includes(f));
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
// Dos o más palabras pegadas por un símbolo suelto: "pu_ta", "f*ck", "mier.da".
const PALABRAS_UNIDAS = /[\p{L}\p{N}@$]+(?:[_*.\-][\p{L}\p{N}@$]+)+/gu;

export function censurar(texto: string): string {
  const sinSueltas = censurarLetrasSueltas(texto).replace(CONCHA_INSULTO, '****');
  
  // Palabras partidas con un solo símbolo ("pu_ta", "pu.ta", "f*ck"): se juntan y se comparan.
  const unidas = sinSueltas.replace(PALABRAS_UNIDAS, (tramo: string) => (esOfensiva(tramo.replace(/[_*.\-]/g, '')) ? '****' : tramo));
  return unidas.replace(PALABRA, (palabra: string) => (esOfensiva(palabra) || contieneFragmentoGrave(palabra) ? '****' : palabra));
}

// Detecta links: http://, www., acortadores y "punto com" (con mayúsculas o minúsculas).
const REGEX_URL = /(https?:\/\/|ftp:\/\/|www\.|\b(?:bit\.ly|t\.co|tinyurl\.com)\b|\bpunto\s+(?:com|net|org|ar)\b)/i;

// Dominios escritos sin "www" ("estafa.com", "sitio.com.ar"). La terminación tiene que ir en minúscula, o toda en
// mayúscula si tiene 3 letras o más ("ESTAFA.COM"): así un punto sin espacio antes de una oración nueva
// ("Hermoso lugar.Me encantó", "Fuimos en 2019.Tv no había") no se confunde con un link. Las terminaciones que
// también son palabras (me, co, tv) cuentan solo si después viene una barra ("sitio.me/promo"), porque
// "estuvo lindo.me encantó" es un comentario normal.
const REGEX_DOMINIO = /\b[A-Za-z0-9-]+\.(?:com|net|org|ar|io|xyz|xxx|ru|info|link|cc|site|online|app|dev|COM|NET|ORG|XYZ|XXX|INFO|LINK|SITE|ONLINE|APP|DEV)\b|\b[A-Za-z0-9-]+\.(?:me|co|tv)\//;

/**
 * Deshace los disfraces comunes de un link: "malo dot com", "malo[.]com", "malo(punto)com" y el punto de otros
 * alfabetos ("。"). Se usa solo para buscar links; el comentario que se guarda no se modifica.
 */
function normalizarEnlaces(texto: string): string {
  return texto
    .replace(/[\u3002\uFF61\uFF0E\u2024]/g, '.')
    .replace(/\s*[\[({]\s*(?:\.|dot|punto)\s*[\])}]\s*/gi, '.')
    .replace(/\s+dot\s+(?=(?:com|net|org|ar|io|xyz|xxx|ru|info|link|cc|site|online|app|dev)\b)/gi, '.');
}

// Detecta emails: algo@algo.algo
const REGEX_EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;

// Detecta teléfonos: 8 o más dígitos seguidos, aunque estén separados por espacios, guiones o paréntesis
// ("11 5555 6666", "(011) 4555-1234", "+54 9 11 5555-6666"). Los puntos y las comas no cuentan como
// separador, así que un precio como "10.000.000" no se confunde con un teléfono.
const REGEX_TELEFONO = /(?<!\d)(?:\d[\s()-]*){8,}(?!\d)/;

// Números que juntan 8 dígitos o más pero no son un teléfono. Se sacan del texto antes de buscar el teléfono:
// - fechas con guiones ("12-05-2024", "2024-05-12");
const REGEX_FECHA_CON_GUIONES = /\b(?:\d{1,2}-\d{1,2}-\d{2,4}|\d{4}-\d{1,2}-\d{1,2})\b/g;
// - años seguidos ("temporadas 2018-2019", "en 2018 2019"): solo si van en orden y entran en un siglo;
const REGEX_ANIOS = /\b(?:1[89]|20)\d\d(?:\s*[-\u2013\u2014\/,]\s*(?:1[89]|20)\d\d|\s+(?:1[89]|20)\d\d)+\b/g;
// - horarios ("de 0900-1800", "09:00 - 18:00"): cada hora con 4 cifras o con separador ("9.30"), así un
//   teléfono como "0800-333-1234" no se confunde con un horario;
const REGEX_HORARIO = /\b(?:(?:[01]\d|2[0-3])[0-5]\d|(?:[01]?\d|2[0-3])[:.h][0-5]\d)\s*[-\u2013\u2014]\s*(?:(?:[01]\d|2[0-3])[0-5]\d|(?:[01]?\d|2[0-3])[:.h][0-5]\d)\b/g;
// - importes con su moneda ("10 000 000 pesos", "1500 4500 pesos", "$ 1500", "USD 200");
const REGEX_IMPORTE = /(?:[$\u20ac\u00a3]|\b(?:usd|ars|eur|u\$s|us\$))\s*\d[\d\s.,]*|\d[\d\s.,]*\s*(?:de\s+)?(?:pesos?|d[oó]lares?|euros?|reales?|soles?|yenes?|libras?|usd|ars|eur)\b/gi;
// - cantidades con su unidad ("10 000 000 habitantes", "2 500 km").
const REGEX_CANTIDAD = /\d[\d\s.,]*\s*(?:de\s+)?(?:habitantes|personas|visitantes|turistas|km|kil[oó]metros|metros|hect[aá]reas)\b/gi;

/** El texto sin los números que no son teléfonos (ver arriba), para buscar el teléfono en lo que queda. */
function sinNumerosQueNoSonTelefonos(texto: string): string {
  return texto
    .replace(REGEX_FECHA_CON_GUIONES, ' ')
    .replace(REGEX_ANIOS, tramo => {
      const anios = (tramo.match(/\d{4}/g) ?? []).map(Number);
      const enOrden = anios.every((anio, i) => i === 0 || anio >= anios[i - 1]);
      return enOrden && anios[anios.length - 1] - anios[0] <= 100 ? ' ' : tramo;
    })
    .replace(REGEX_HORARIO, ' ')
    .replace(REGEX_IMPORTE, ' ')
    .replace(REGEX_CANTIDAD, ' ');
}

// Caracteres invisibles (ancho cero, guion blando) que alguien puede meter dentro de una palabra
// para esquivar el filtro: "pu[ancho cero]ta" parece una palabra rota pero se lee igual.
// Incluye los que cambian el sentido de lectura (RTL: \u202A-\u202E, \u2066-\u2069), los de control (NUL...) y otros invisibles.
// Se conservan el salto de línea y el tab.
const REGEX_INVISIBLES = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u034F\u061C\u180E]/g;

// ------------------------------------------------------------
// Datos de contacto SIN número: "escribime por whatsapp", "@usuario" de Instagram, etc.
// ------------------------------------------------------------

// "@usuario": una arroba pegada a 3 o más letras/números. No toma "10@20" (la arroba va después de una letra/número).
const REGEX_ARROBA_USUARIO = /(?<![\p{L}\p{N}_])@[\p{L}\p{N}_.]{3,}/u;

// Apps de mensajería: con solo nombrarlas ya se está ofreciendo un contacto.
const REGEX_APP_MENSAJERIA = /\b(whats\s?app|whatsap|whatapp|wasap|wassap|guasap|wsp|wpp|telegram|snapchat)\b/;

// Redes sociales: solo molestan si además piden/ofrecen contacto ("escribime por insta"),
// así "las fotos en instagram quedaron lindas" sigue pasando.
const REGEX_RED_SOCIAL = /\b(instagram|insta|ig|tiktok|facebook|face|fb|twitter|onlyfans|discord)\b/;
const REGEX_PEDIDO_CONTACTO =
  /\b(escribime|escribinos|escribeme|contactame|contactanos|hablame|mandame|mensajeame|agregame|seguime|buscame|llamame|pasame|dm|md)\b/;

/**
 * Dice si el texto ofrece una forma de contacto sin usar número, link ni email.
 * Cómo: busca "@usuario" en el texto ya censurado (así "@sshole" se censura en vez de rechazarse) y
 * revisa el texto "plano" (minúsculas, sin tildes, sin letras repetidas) buscando apps de mensajería
 * o una red social junto con un verbo de contacto.
 */
function tieneContacto(texto: string, censurado: string): boolean {
  if (REGEX_ARROBA_USUARIO.test(censurado)) return true;
  const plano = normalizarPalabra(texto).replace(/(.)\1{2,}/g, '$1');
  if (REGEX_APP_MENSAJERIA.test(plano)) return true;
  return REGEX_RED_SOCIAL.test(plano) && REGEX_PEDIDO_CONTACTO.test(plano);
}

// Saltos de línea permitidos: se puede escribir en varios renglones, pero con control.
// Máximo de saltos en total y, como mucho, UNA línea en blanco seguida (como hacen YouTube y las redes).
export const COMENTARIO_MAX_SALTOS = 10;

/**
 * Aplica solo las reglas de los saltos de línea al texto.
 * Cómo: unifica los saltos (\\r\\n -> \\n), junta 3 o más seguidos en 2 (una línea en blanco)
 * y los que pasan del máximo total los cambia por un espacio. Sirve tanto al escribir como al guardar.
 */
export function limitarSaltos(texto: string): string {
  let saltos = 0;
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n/g, () => (++saltos > COMENTARIO_MAX_SALTOS ? ' ' : '\n'));
}

/**
 * Función principal. Recibe lo que escribió el usuario y decide qué hacer.
 * Cómo: limpia espacios, revisa largo, email, link y spam en ese orden,
 * y recién al final censura las malas palabras (esas NO se rechazan,
 * el comentario se publica con ****).
 */
export function validarComentario(textoOriginal: string): ResultadoModeracion {
  // Saca espacios de los costados y junta espacios dobles
  // Deja los saltos de línea (con límite), junta los demás espacios y saca los de los costados
  const texto = limitarSaltos(
    textoOriginal
      .replace(REGEX_INVISIBLES, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[^\S\n]+/g, ' ')   // espacios y tabs repetidos -> uno solo (no toca los saltos)
      .replace(/ ?\n ?/g, '\n')    // sin espacios pegados a un salto
  ).trim().replace(/ {2,}/g, ' ');

  if (texto.length === 0) return { ok: false, code: 'COMMENT_EMPTY' };
  if (texto.length < COMENTARIO_MIN) return { ok: false, code: 'COMMENT_TOO_SHORT' };
  if (texto.length > COMENTARIO_MAX) return { ok: false, code: 'COMMENT_TOO_LONG' };

  if (REGEX_EMAIL.test(normalizarEnlaces(texto))) return { ok: false, code: 'COMMENT_EMAIL' };
  const paraLinks = normalizarEnlaces(texto);
  if (REGEX_URL.test(paraLinks) || REGEX_DOMINIO.test(paraLinks)) return { ok: false, code: 'COMMENT_URL' };
  if (REGEX_TELEFONO.test(sinNumerosQueNoSonTelefonos(texto))) return { ok: false, code: 'COMMENT_PHONE' };

  // Se censura una sola vez: sirve para buscar "@usuario" y es el texto que se guarda si todo está bien
  const censurado = censurar(texto);
  if (tieneContacto(texto, censurado)) return { ok: false, code: 'COMMENT_CONTACT' };

  // Spam 1: el mismo caracter 10 o más veces seguidas ("aaaaaaaaaa")
  if (/(.)\1{9,}/u.test(texto)) return { ok: false, code: 'COMMENT_SPAM' };

  // Spam 2: 6 o más palabras y menos del 40% distintas ("hola hola hola hola hola hola")
  const palabras = texto.toLowerCase().split(/\s+/);
  if (palabras.length >= 6 && new Set(palabras).size / palabras.length < 0.4) {
    return { ok: false, code: 'COMMENT_SPAM' };
  }

  return { ok: true, mensaje: censurado };
}