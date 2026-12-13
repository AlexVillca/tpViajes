// ============================================================
// deRuta — Backend propio (Express + MySQL)
// API REST propia contra MySQL. Mismas rutas y respuestas que consume el Angular.
// Seguridad: sesión con JWT en cookie httpOnly, contraseñas con bcrypt, permisos por dueño.
// Los secretos (DB, JWT) salen del entorno (.env); nada hardcodeado.
// ============================================================

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');
const { asegurarEsquema } = require('./esquema');
const { validarMensaje: moderarMensaje } = require('./moderacion'); // filtro de moderación de comentarios (aquí se importa con otro nombre porque server.js ya tiene su propia validarMensaje)

// ---------- Configuración ----------
const PORT = Number(process.env.PORT) || 3000;
// Por defecto solo escucha en la propia máquina; con HOST=0.0.0.0 acepta conexiones de otras.
const HOST = process.env.HOST || '127.0.0.1';
const SALT_ROUNDS = 10;

// Sin un secreto propio cualquiera podría firmar tokens válidos, así que el servidor no arranca.
const SECRETOS_DE_EJEMPLO = ['cambiar_por_un_secreto_largo_y_aleatorio', 'deruta-dev-secret-cambiar-en-produccion'];
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || SECRETOS_DE_EJEMPLO.includes(JWT_SECRET)) {
  console.error('Falta JWT_SECRET en el .env (o tiene el valor de ejemplo). Generá uno con:');
  console.error("  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"");
  process.exit(1);
}
if (JWT_SECRET.length < 32) {
  console.warn('Aviso: JWT_SECRET tiene menos de 32 caracteres; conviene uno más largo.');
}
const JWT_EXPIRES_IN = '7d';
const SIETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

// El token viaja en una cookie httpOnly: el JavaScript de la página no puede leerlo.
const COOKIE_NOMBRE = 'deruta_token';
// En producción (frontend y backend en dominios distintos) la cookie necesita SameSite=None y Secure.
// Además va "Partitioned" (CHIPS): los navegadores que bloquean las cookies de otros sitios, como el modo
// incógnito de Chrome, igual la aceptan, guardada solo para la página que la pidió.
const COOKIE_CROSS_SITE = process.env.COOKIE_CROSS_SITE === 'true';
const OPCIONES_COOKIE = {
  httpOnly: true,
  sameSite: COOKIE_CROSS_SITE ? 'none' : 'lax',
  secure: COOKIE_CROSS_SITE,
  partitioned: COOKIE_CROSS_SITE,
  path: '/'
};
// Orígenes del frontend que pueden usar la API con la sesión (separados por coma).
// Sin FRONTEND_URL solo se aceptan los de desarrollo local. Nunca se acepta cualquier origen.
const ORIGENES_PERMITIDOS = (process.env.FRONTEND_URL || 'http://localhost:4200,http://127.0.0.1:4200')
  .split(',')
  .map(origen => origen.trim().replace(/\/+$/, ''))
  .filter(Boolean);
// Si entre los permitidos hay una dirección local (localhost o 127.0.0.1), se acepta la app local en cualquier
// puerto y con cualquiera de las dos formas: Angular ofrece otro puerto cuando el 4200 está ocupado, y "localhost"
// y "127.0.0.1" son la misma computadora. Una página de internet no puede mandar un origen local: el navegador
// solo lo pone en las páginas que se abren desde la propia computadora.
const ORIGEN_LOCAL = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;
const ACEPTA_LOCALES = ORIGENES_PERMITIDOS.some(origen => ORIGEN_LOCAL.test(origen));
const origenPermitido = (origen) => ORIGENES_PERMITIDOS.includes(origen) || (ACEPTA_LOCALES && ORIGEN_LOCAL.test(origen));

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'tpviajes',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'tpviajes',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4'
});

const app = express();
app.disable('x-powered-by');
// Encabezados de seguridad en todas las respuestas. La API solo devuelve JSON, así que se puede ser estricto:
// - nosniff: el navegador no intenta adivinar otro tipo de contenido;
// - DENY y frame-ancestors 'none': ninguna página puede mostrar la API adentro de un marco;
// - default-src 'none': si una respuesta se abriera como página, no carga ni ejecuta nada;
// - no-referrer: no se manda la dirección de origen a otros sitios;
// - HSTS: el navegador usa siempre HTTPS con este dominio (por HTTP, como en la computadora local, lo ignora).
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=15552000'
  });
  next();
});
// La API corre detrás de un proxy en la misma máquina, que agrega la IP del visitante en X-Forwarded-For.
// Ese dato solo se cree cuando el pedido llega desde la propia máquina (el proxy): alguien de afuera no
// puede inventarse una IP mandando el encabezado, porque su pedido no llega desde ahí.
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '100kb' }));
app.use(cors({
  // Pedidos sin Origin (curl, el propio servidor) no son de un navegador y no llevan CORS.
  origin: (origen, responder) => responder(null, !origen || origenPermitido(origen)),
  credentials: true
}));
// Defensa extra contra CSRF: un navegador en otro sitio no puede cambiar datos aunque mande la cookie.
app.use((req, res, next) => {
  const soloLectura = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  const origen = req.headers.origin;
  if (!soloLectura && origen && !origenPermitido(origen)) {
    return res.status(403).json({ error: 'Origen no permitido.' });
  }
  return next();
});

// ---------- Utilidades ----------
const mismoId = (a, b) => String(a) === String(b);
const normalizar = (texto) => String(texto || '').trim().toLowerCase();
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nuevoId = () => crypto.randomUUID();

function parseJson(v, fallback = null) {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v; // mysql2 ya puede devolver JSON parseado
  try { return JSON.parse(v); } catch { return fallback; }
}

// Contraseñas muy comunes que se rechazan aunque tengan el largo (en minúscula y sin tildes). Es la misma lista
// que usa el formulario (src/app/validators/credenciales.validator.ts): el servidor no depende del front.
const CONTRASENAS_COMUNES = new Set([
  '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', '12341234', '123123123',
  'password', 'password1', 'password123', 'qwertyui', 'qwerty123', 'qwertyuiop', 'abcdefgh', 'abcd1234',
  'contrasena', 'contrasena1', 'contrasena123', 'iloveyou', 'admin123', 'administrador'
]);
const sinTildes = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// bcrypt solo usa los primeros 72 bytes; el front valida lo mismo (de 8 caracteres a 72 bytes). Además se rechazan las contraseñas
// triviales: el mismo carácter repetido (también ocho espacios), una de las más comunes o igual al usuario.
function validarPassword(password, username = '') {
  if (typeof password !== 'string' || password.length < 8) {
    return 'La contraseña debe tener al menos 8 caracteres.';
  }
  // bcrypt usa solo los primeros 72 bytes (una letra con tilde ocupa 2): lo que siguiera no contaría.
  if (Buffer.byteLength(password) > 72) {
    return 'La contraseña puede tener hasta 72 caracteres.';
  }
  const limpia = sinTildes(password).toLowerCase();
  const igualAlUsuario = typeof username === 'string' && username.trim() !== '' && username.trim().toLowerCase() === password.trim().toLowerCase();
  if (password.trim() === '' || new Set([...password]).size === 1 || CONTRASENAS_COMUNES.has(limpia) || igualAlUsuario) {
    return 'La contraseña es demasiado fácil de adivinar.';
  }
  return null;
}

// Se guarda solo la forma esperada de las listas, con topes, para no aceptar cualquier JSON.
const MAX_LISTAS = 20;
const MAX_CIUDADES_POR_LISTA = 500;
const textoCorto = (valor, maximo) => typeof valor === 'string' && valor.trim().length > 0 && valor.length <= maximo;

function limpiarListasFavs(listas) {
  if (!Array.isArray(listas) || listas.length > MAX_LISTAS) return null;
  const limpias = [];
  for (const lista of listas) {
    const idLista = typeof lista?.idLista === 'number' ? String(lista.idLista) : lista?.idLista;
    if (!lista || !textoCorto(idLista, 40) || !textoCorto(lista.nombreLista, 40)) return null;
    if (!Array.isArray(lista.listaCiudades) || lista.listaCiudades.length > MAX_CIUDADES_POR_LISTA) return null;
    const ciudades = [];
    for (const ciudad of lista.listaCiudades) {
      if (!ciudad || typeof ciudad.codigoPais !== 'string' || ciudad.codigoPais.length > 10 || !textoCorto(ciudad.nombre, 120)) {
        return null;
      }
      ciudades.push({ codigoPais: ciudad.codigoPais, nombre: ciudad.nombre });
    }
    limpias.push({ idLista, nombreLista: lista.nombreLista.trim(), listaCiudades: ciudades });
  }
  return limpias;
}

// Además del largo y la arroba, frena los nombres con trucos (las mismas reglas que el formulario):
// - caracteres invisibles, de control o que cambian el sentido de lectura (ancho cero, RTL, NUL...);
// - marcas combinadas apiladas (texto "Zalgo") y espacios dobles;
// - letras de dos alfabetos mezcladas: "аdmin" con una "а" cirílica se ve igual que "admin".
function validarUsername(username) {
  if (typeof username !== 'string' || username.trim().length < 4 || username.trim().length > 20) {
    return 'El nombre de usuario debe tener entre 4 y 20 caracteres.';
  }
  if (username.includes('@')) {
    return 'El nombre de usuario no puede contener "@".';
  }
  const nombre = username.trim();
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(nombre) || /\p{M}{2,}/u.test(nombre) || /\s{2,}/.test(nombre)) {
    return 'El nombre de usuario tiene caracteres no permitidos.';
  }
  const alfabetos = ['Latin', 'Cyrillic', 'Greek'].filter(alfabeto => new RegExp(`\\p{Script=${alfabeto}}`, 'u').test(nombre));
  if (alfabetos.length > 1) return 'El nombre de usuario no puede mezclar letras de distintos alfabetos.';
  return null;
}

// El email entra en la columna de la base (hasta 254 caracteres, el máximo que permite el estándar).
const emailValido = (email) => typeof email === 'string' && email.length <= 254 && EMAIL_VALIDO.test(email);

// Un comentario tiene que ser texto: el mínimo y el máximo son los mismos que piden el formulario y el filtro
// de moderación (db/moderacion.js). Antes el servidor aceptaba hasta 1000 y el formulario 500: un comentario
// largo hecho por fuera de la app después no se podía editar desde la app.
const MAX_COMENTARIO = 500;
// Un mensaje del formulario de contacto: más largo que un comentario, pero con tope.
const MAX_MENSAJE_CONTACTO = 2000;
function validarMensaje(mensaje) {
  if (typeof mensaje !== 'string') return 'El comentario tiene que ser un texto.';
  const largo = mensaje.trim().length;
  if (largo < 3 || largo > MAX_COMENTARIO) return `El comentario tiene que tener entre 3 y ${MAX_COMENTARIO} caracteres.`;
  return null;
}

// La ciudad y el país de un comentario o una valoración: textos que entran en sus columnas de la base.
const ciudadYPaisValidos = (ciudad, paisId) => textoCorto(ciudad, 160) && textoCorto(paisId, 36);

/** true si la ciudad es del catálogo: el país existe, está visible y tiene una ciudad con ese nombre. */
async function ciudadDelCatalogo(paisId, ciudad) {
  const [paises] = await pool.query('SELECT * FROM paises WHERE id = ? LIMIT 1', [paisId]);
  const pais = paises[0];
  return !!pais && !!Number(pais.visible) && (parseJson(pais.ciudades, []) || []).some(c => c.nombre === ciudad);
}

/**
 * Las ciudades de las listas de favoritos que no están en el catálogo (un país visible con una ciudad de ese
 * nombre). Las que la cuenta ya tenía guardadas no se revisan: si el catálogo cambió, la persona igual puede
 * seguir editando sus listas. Antes se aceptaba cualquier nombre y aparecía en las estadísticas del panel.
 */
async function ciudadesFueraDelCatalogo(listas, guardadas = []) {
  const claveCiudad = (ciudad) => `${ciudad.codigoPais}|${ciudad.nombre}`;
  const yaEstaban = new Set((guardadas || []).flatMap(lista => (lista?.listaCiudades || []).map(claveCiudad)));
  const nuevas = listas.flatMap(lista => lista.listaCiudades).filter(ciudad => !yaEstaban.has(claveCiudad(ciudad)));
  if (nuevas.length === 0) return [];
  const [paises] = await pool.query('SELECT codigo, visible, ciudades FROM paises');
  const delCatalogo = new Set(paises.filter(p => Number(p.visible))
    .flatMap(p => (parseJson(p.ciudades, []) || []).map(c => `${p.codigo}|${c.nombre}`)));
  return nuevas.filter(ciudad => !delCatalogo.has(claveCiudad(ciudad)));
}
const ERROR_CIUDAD_FAVORITA = 'Las listas tienen ciudades que no están en el catálogo.';

/** Tope de publicaciones (comentarios, ediciones y valoraciones) por cuenta y por hora. */
const frenarPublicaciones = (req, res) => frenarSiPasa(res, `publicaciones:cuenta:${req.usuario.id}`,
  LIMITES.publicacionesPorCuenta, LIMITES.ventanaPublicacionesMs, 'Publicaste mucho en poco tiempo. Probá de nuevo más tarde.');

// Los filtros que llegan por la URL (?ciudad=...) tienen que ser un texto: con ?ciudad=a&ciudad=b llegaría una lista.
const filtroValido = (valor) => valor === undefined || typeof valor === 'string';

/** Los últimos n meses como "AAAA-MM", del más viejo al actual (para los gráficos del panel). */
function ultimosMeses(n, hoy = new Date()) {
  return Array.from({ length: n }, (_, i) => {
    const fecha = new Date(hoy.getFullYear(), hoy.getMonth() - (n - 1 - i), 1);
    return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
  });
}

// Lee una cookie del encabezado sin dependencias extra.
function leerCookies(req) {
  const cookies = {};
  for (const parte of (req.headers.cookie || '').split(';')) {
    const indice = parte.indexOf('=');
    if (indice > 0) {
      cookies[parte.slice(0, indice).trim()] = decodeURIComponent(parte.slice(indice + 1).trim());
    }
  }
  return cookies;
}

function leerToken(req) {
  const cookie = leerCookies(req)[COOKIE_NOMBRE];
  if (cookie) return cookie;
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

const datosSesion = (u) => ({ id: u.id, username: u.username, email: u.email, rol: u.rol === 'admin' ? 'admin' : 'usuario' });

// ---------- Sesiones ----------
// Cada inicio de sesión queda anotado en la tabla "sesiones" con el id del token (jti). Un token sirve solo mientras
// su sesión siga ahí: cerrar sesión la borra, y cambiar la contraseña borra las demás sesiones de la cuenta. Antes el
// token seguía sirviendo los 7 días aunque la persona hubiera cerrado la sesión o cambiado la contraseña.

/**
 * Firma el token, lo manda en la cookie y devuelve los datos de la sesión para el navegador.
 * Con "jtiActual" renueva la sesión que ya existe (por ejemplo, al editar el perfil) en vez de abrir otra.
 */
async function iniciarSesion(res, usuario, jtiActual = null) {
  const sesion = datosSesion(usuario);
  const vence = new Date(Date.now() + SIETE_DIAS_MS);
  const jti = jtiActual || nuevoId();
  if (jtiActual) {
    await pool.query('UPDATE sesiones SET vence = ? WHERE id = ?', [vence, jti]);
  } else {
    await pool.query('INSERT INTO sesiones (id, usuario_id, vence) VALUES (?, ?, ?)', [jti, usuario.id, vence]);
  }
  const token = jwt.sign(sesion, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN, jwtid: jti });
  res.cookie(COOKIE_NOMBRE, token, { ...OPCIONES_COOKIE, maxAge: SIETE_DIAS_MS });
  return sesion;
}

/** Los datos del token si es válido y su sesión sigue abierta; si no, null. */
async function sesionDelToken(token) {
  let datos;
  try {
    datos = jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
  // Los tokens firmados antes de que existiera la tabla no tienen jti: no hay sesión que los respalde.
  if (typeof datos.jti !== 'string') return null;
  const [filas] = await pool.query(
    'SELECT 1 FROM sesiones WHERE id = ? AND usuario_id = ? AND vence > ? LIMIT 1',
    [datos.jti, datos.id, new Date()]
  );
  return filas.length > 0 ? datos : null;
}

// ---------- Mapeos fila -> forma que espera el Angular ----------
const usuarioPublico = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  mejorPuntaje: row.mejor_puntaje,
  listasFavs: parseJson(row.listas_favs, [])
});

const comentarioPublico = (row) => ({
  id: row.id,
  mensaje: row.mensaje,
  ciudad: row.ciudad,
  paisId: row.pais_id,
  usuarioId: row.usuario_id,
  usuario: row.usuario,
  fecha: row.created_at   // cuándo se publicó: Angular lo muestra junto al nombre
});

const valoracionPublica = (row) => ({
  id: row.id,
  ciudad: row.ciudad,
  paisId: row.pais_id,
  usuarioId: row.usuario_id,
  puntaje: row.puntaje
});

const paisPublico = (row) => ({
  id: row.id,
  nombre: row.nombre,
  nombreOficial: row.nombre_oficial,
  capital: row.capital,
  codigo: row.codigo,
  latitud: row.latitud === null ? null : Number(row.latitud),
  longitud: row.longitud === null ? null : Number(row.longitud),
  bandera: row.bandera,
  idiomaOficial: row.idioma_oficial,
  moneda: row.moneda,
  continente: row.continente,
  clima: row.clima,
  gastronomia: row.gastronomia,
  cultura: row.cultura,
  seguridad: row.seguridad,
  transporte: row.transporte,
  visible: !!row.visible,
  visa: parseJson(row.visa),
  ciudades: parseJson(row.ciudades, []),
  en: parseJson(row.en)
});

// ---------- Acceso a datos ----------
async function buscarUsuarioPorIdentificador(identificador) {
  const buscado = normalizar(identificador);
  const [filas] = await pool.query(
    'SELECT * FROM usuarios WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1',
    [buscado, buscado]
  );
  return filas[0] || null;
}

async function usuarioPorId(id) {
  const [filas] = await pool.query('SELECT * FROM usuarios WHERE id = ? LIMIT 1', [id]);
  return filas[0] || null;
}

// column está en una lista blanca; nunca viene del usuario.
async function datoEnUso(column, valor, idExcluido = null) {
  const [filas] = await pool.query(
    `SELECT id FROM usuarios WHERE LOWER(${column}) = ? AND id <> ? LIMIT 1`,
    [normalizar(valor), idExcluido ?? '']
  );
  return filas.length > 0;
}

// Si llegan dos registros con el mismo dato a la vez (por ejemplo, un doble clic), los dos pasan el
// control de datoEnUso y el segundo choca con el índice único de la base. Devuelve qué dato se repitió,
// o null si el error es otro.
function campoDuplicado(error) {
  if (error?.code !== 'ER_DUP_ENTRY') return null;
  if (/uq_usuarios_email/.test(error.sqlMessage || '')) return 'email';
  if (/uq_usuarios_username/.test(error.sqlMessage || '')) return 'username';
  return null;
}
const MENSAJE_EN_USO = { email: 'El email ya está en uso.', username: 'El nombre de usuario ya está en uso.' };

// ---------- Middleware de autenticación ----------
function requiereAuth(req, res, next) {
  const token = leerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Falta el token de autenticación.' });
  }
  // Además de la firma, la sesión tiene que seguir abierta (ver "Sesiones").
  sesionDelToken(token)
    .then(sesion => {
      if (!sesion) return res.status(401).json({ error: 'Token inválido o expirado.' });
      req.usuario = sesion;
      return next();
    })
    .catch(next);
}

// ---------- Límites de intentos (login y formulario de contacto) ----------
// Los contadores se guardan en la tabla "limites": no se borran al reiniciar el backend y valen igual si
// hay más de una copia corriendo. Cada contador tiene un tope y vence: cuando vence, vuelve a empezar.
//
// Login: se cuenta por cuenta y por IP. Diez intentos fallidos desde una IP frenan esa cuenta quince
// minutos, pero solo para esa IP: quien se equivoca se frena a sí mismo y el dueño puede seguir entrando
// desde la suya. Para que un ataque repartido entre muchas IP tampoco pueda probar sin fin, cada cuenta
// tiene además un tope de cien fallos en quince minutos, sumando todas las IP. Los intentos con el nombre
// de usuario y con el email suman a los mismos contadores, porque se cuentan con el id de la cuenta.
const MAX_FALLOS = 10;
const MAX_FALLOS_CUENTA = 100;
const VENTANA_MS = 15 * 60 * 1000;
// Contacto: hasta veinte mensajes por hora desde la misma IP (holgado por la misma razón que los topes de abajo).
const MAX_MENSAJES = 20;
const VENTANA_MENSAJES_MS = 60 * 60 * 1000;

// Topes contra el abuso, con los mismos contadores de la tabla limites. Están juntos en un objeto para que los tests
// puedan subirlos: varios registran muchas cuentas o publican mucho desde la misma IP.
// Los topes por IP son holgados a propósito: en una facultad o una oficina, decenas de personas salen a internet con
// la misma IP. Con 5 cuentas por hora, la sexta persona del aula ya no podía registrarse.
const LIMITES = {
  registrosPorIp: 40, ventanaRegistrosMs: 60 * 60 * 1000,            // cuentas nuevas por IP y por hora
  partidasPorIp: 150, ventanaPartidasMs: 10 * 60 * 1000,             // partidas del juego por IP cada 10 minutos
  publicacionesPorCuenta: 60, ventanaPublicacionesMs: 60 * 60 * 1000, // comentarios y valoraciones por cuenta y por hora
  climaPorIp: 100, ventanaClimaMs: 10 * 60 * 1000,                   // cálculos nuevos del clima por IP cada 10 minutos
  respuestaMinimaMs: 250                                             // tiempo mínimo entre ver una bandera y contestarla
};
const HASH_DE_RELLENO = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), SALT_ROUNDS);

/** Resumen corto de un texto: sirve para comparar sin guardar el texto (y con largo fijo). */
const resumen = (texto) => crypto.createHmac('sha256', JWT_SECRET).update(String(texto)).digest('hex').slice(0, 32);

/** Red /64 de una dirección IPv6: sus primeros cuatro bloques, completos y sin ceros a la izquierda. */
function redIpv6(ip) {
  const sinZona = ip.split('%')[0];
  const [izquierda, derecha = ''] = sinZona.split('::');
  const antes = izquierda ? izquierda.split(':') : [];
  const despues = sinZona.includes('::') && derecha ? derecha.split(':') : [];
  const relleno = sinZona.includes('::') ? Array(Math.max(0, 8 - antes.length - despues.length)).fill('0') : [];
  return [...antes, ...relleno, ...despues].slice(0, 4).map(bloque => bloque.replace(/^0+(?=.)/, '')).join(':');
}

/**
 * La IP del visitante, lista para un contador. Las IPv6 se agrupan por su red /64, porque una misma
 * conexión puede ir cambiando los últimos bloques. La IP no se guarda tal cual: se guarda su resumen.
 */
function claveDeIp(ip) {
  let texto = String(ip || '').trim().toLowerCase();
  if (texto.startsWith('::ffff:') && texto.includes('.')) texto = texto.slice(7); // IPv4 escrita como IPv6
  if (texto.includes(':')) texto = redIpv6(texto);
  return resumen(texto);
}

/** Segundos que faltan para que se libere un contador que llegó a su tope (0 si no está frenado). */
function segundosDeBloqueo(contador, ahora = Date.now()) {
  if (!contador || Number(contador.cantidad) < Number(contador.tope)) return 0;
  const restante = new Date(contador.vence).getTime() - ahora;
  return restante > 0 ? Math.ceil(restante / 1000) : 0;
}

async function leerContador(clave) {
  const [filas] = await pool.query('SELECT cantidad, tope, vence FROM limites WHERE clave = ?', [clave]);
  return filas[0] || null;
}

/**
 * Suma uno al contador y devuelve cómo quedó; si ya había vencido, vuelve a empezar en 1. La suma la hace
 * la base en una sola operación, así que aunque lleguen muchos pedidos a la vez ninguno se pierde.
 */
/** Suma un intento al contador y, si pasó el tope, responde 429 con la espera. Devuelve true si frenó el pedido. */
async function frenarSiPasa(res, clave, tope, ventanaMs, mensaje) {
  const contador = await sumarAlContador(clave, null, tope, ventanaMs);
  if (contador.cantidad <= tope) return false;
  res.set('Retry-After', String(segundosDeBloqueo(contador)));
  res.status(429).json({ error: mensaje });
  return true;
}

async function sumarAlContador(clave, cuentaId, tope, ventanaMs) {
  const ahora = new Date();
  const vence = new Date(ahora.getTime() + ventanaMs);
  // "cantidad" se calcula antes que "vence": así las dos comparan contra el vencimiento que tenía la fila.
  await pool.query(
    `INSERT INTO limites (clave, cuenta_id, cantidad, tope, vence) VALUES (?, ?, 1, ?, ?)
     ON DUPLICATE KEY UPDATE cantidad = IF(vence <= ?, 1, cantidad + 1), vence = IF(vence <= ?, ?, vence), tope = ?`,
    [clave, cuentaId, tope, vence, ahora, ahora, vence, tope]
  );
  return leerContador(clave);
}

// Envuelve un handler async y manda los errores al manejador global.
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ============================================================
// Sesión
// ============================================================

// Acepta email o nombre de usuario en "usuario". Se mantiene "email" por compatibilidad.
app.post('/login', h(async (req, res) => {
  const { usuario, email, password } = req.body || {};
  // Cada dato tiene que ser un texto: con {"email": ["ana@mail.com"]} la lista se convertía en su contenido.
  if ((usuario !== undefined && typeof usuario !== 'string') || (email !== undefined && typeof email !== 'string') || typeof password !== 'string') {
    return res.status(400).json({ error: 'Usuario y contraseña son requeridos.' });
  }
  const identificador = usuario || email;

  if (!identificador || !password) {
    return res.status(400).json({ error: 'Usuario y contraseña son requeridos.' });
  }

  const encontrado = await buscarUsuarioPorIdentificador(identificador);
  // Si la cuenta no existe, se cuenta por el texto escrito: igual se frena a quien prueba nombres al azar.
  const deLaCuenta = encontrado ? `login:cuenta:${encontrado.id}` : `login:texto:${resumen(normalizar(identificador))}`;
  const cuentaId = encontrado ? encontrado.id : null;
  const deEstaIp = `${deLaCuenta}:ip:${claveDeIp(req.ip)}`;

  // El intento de esta IP se suma antes de mirar la contraseña, y después se lee cómo quedó el contador:
  // aunque lleguen muchos pedidos a la vez, nunca más de MAX_FALLOS llegan a comparar la contraseña.
  // Si llegan juntos, puede que se rechacen más de la cuenta (el contador ya sumó a los otros), nunca menos.
  const intentos = await sumarAlContador(deEstaIp, cuentaId, MAX_FALLOS, VENTANA_MS);
  const espera = Math.max(
    intentos.cantidad > MAX_FALLOS ? segundosDeBloqueo(intentos) : 0,
    segundosDeBloqueo(await leerContador(deLaCuenta))
  );
  if (espera > 0) {
    res.set('Retry-After', String(espera));
    return res.status(429).json({ error: 'Demasiados intentos. Probá de nuevo en unos minutos.' });
  }

  // Si la cuenta no existe se compara igual contra un hash cualquiera, para que la demora
  // no delate qué cuentas existen. Mismo 401 para los dos casos.
  const passwordValida = await bcrypt.compare(password, encontrado?.password || HASH_DE_RELLENO);
  if (!encontrado || !passwordValida) {
    await sumarAlContador(deLaCuenta, cuentaId, MAX_FALLOS_CUENTA, VENTANA_MS);
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  }
  // Entró bien: esta IP vuelve a empezar de cero. El tope de la cuenta sigue contando hasta que vence.
  await pool.query('DELETE FROM limites WHERE clave = ?', [deEstaIp]);
  return res.json({ user: await iniciarSesion(res, encontrado) });
}));

// Cierra la sesión: borra la cookie y también la sesión guardada, así una copia del token deja de servir.
// Solo se cierra la sesión de este navegador; las de otros dispositivos de la misma cuenta siguen abiertas.
app.post('/logout', h(async (req, res) => {
  const token = leerToken(req);
  if (token) {
    let datos = null;
    try { datos = jwt.verify(token, JWT_SECRET, { ignoreExpiration: true }); } catch { /* firma inválida: no hay sesión */ }
    if (typeof datos?.jti === 'string') await pool.query('DELETE FROM sesiones WHERE id = ?', [datos.jti]);
  }
  res.clearCookie(COOKIE_NOMBRE, OPCIONES_COOKIE);
  res.status(204).end();
}));

// Devuelve el usuario de la cookie si sigue siendo válida (la usa el frontend al abrir la app).
app.get('/sesion', h(async (req, res) => {
  const token = leerToken(req);
  if (!token) return res.status(401).json({ error: 'No hay sesión activa.' });
  const sesion = await sesionDelToken(token);
  if (!sesion) return res.status(401).json({ error: 'Token inválido o expirado.' });
  const usuario = await usuarioPorId(sesion.id);
  if (!usuario) return res.status(401).json({ error: 'La cuenta ya no existe.' });
  return res.json({ user: datosSesion(usuario) });
}));

// Editar perfil: cambia nombre de usuario y/o email y renueva la sesión con los datos nuevos.
app.patch('/perfil', requiereAuth, h(async (req, res) => {
  const { username, email } = req.body || {};
  const usuario = await usuarioPorId(req.usuario.id);
  if (!usuario) return res.status(404).json({ error: 'Usuario no encontrado.' });

  const cambios = {};

  if (username !== undefined) {
    const errorUsername = validarUsername(username);
    if (errorUsername) return res.status(400).json({ error: errorUsername });
    if (await datoEnUso('username', username, req.usuario.id)) {
      return res.status(409).json({ error: 'El nombre de usuario ya está en uso.', campo: 'username' });
    }
    cambios.username = username.trim();
  }

  if (email !== undefined) {
    if (!emailValido(email)) return res.status(400).json({ error: 'El email no es válido.' });
    if (await datoEnUso('email', email, req.usuario.id)) {
      return res.status(409).json({ error: 'El email ya está en uso.', campo: 'email' });
    }
    cambios.email = email.trim();
  }

  if (Object.keys(cambios).length === 0) {
    return res.json({ user: await iniciarSesion(res, usuario, req.usuario.jti) });
  }

  const nombreAnterior = usuario.username;
  const sets = Object.keys(cambios).map(c => `${c} = ?`).join(', ');
  try {
    await pool.query(`UPDATE usuarios SET ${sets} WHERE id = ?`, [...Object.values(cambios), usuario.id]);
  } catch (error) {
    // Dos personas eligieron el mismo dato a la vez: los dos pasaron el control y el índice único frenó al segundo.
    const campo = campoDuplicado(error);
    if (!campo) throw error;
    return res.status(409).json({ error: MENSAJE_EN_USO[campo], campo });
  }

  // Los comentarios guardan el nombre del autor: se actualizan para que no quede el nombre viejo.
  if (cambios.username && cambios.username !== nombreAnterior) {
    await pool.query('UPDATE comentarios SET usuario = ? WHERE usuario_id = ?', [cambios.username, usuario.id]);
  }

  const actualizado = await usuarioPorId(usuario.id);
  return res.json({ user: await iniciarSesion(res, actualizado, req.usuario.jti) });
}));

// ============================================================
// Usuarios
// ============================================================

// No hay listado de usuarios: exponía los emails de todas las cuentas. La unicidad la valida
// el backend al registrar (409) y el ranking solo muestra nombre y puntaje.

// Ranking público del minijuego: top por mejor puntaje. Solo username y puntaje (sin email).
app.get('/ranking', h(async (req, res) => {
  const limite = Math.min(Math.max(Number(req.query.limite) || 10, 1), 50);
  const [filas] = await pool.query(
    'SELECT username, mejor_puntaje FROM usuarios WHERE mejor_puntaje > 0 ORDER BY mejor_puntaje DESC, username ASC LIMIT ?',
    [limite]
  );
  return res.json(filas.map(f => ({ username: f.username, mejorPuntaje: f.mejor_puntaje })));
}));

// Cada usuario solo puede ver su propia cuenta (tiene el email y las listas de favoritos).
app.get('/usuarios/:id', requiereAuth, h(async (req, res) => {
  if (!mismoId(req.params.id, req.usuario.id)) {
    return res.status(403).json({ error: 'No podés ver otra cuenta.' });
  }
  const usuario = await usuarioPorId(req.params.id);
  if (!usuario) return res.status(404).json({ error: 'Usuario no encontrado.' });
  return res.json(usuarioPublico(usuario));
}));

// Registro: valida el nombre de usuario y que el nombre y el email no estén en uso.
app.post('/usuarios', h(async (req, res) => {
  const { username, email, password, listasFavs } = req.body || {};

  const errorUsername = validarUsername(username);
  if (errorUsername) return res.status(400).json({ error: errorUsername });
  if (!emailValido(email)) {
    return res.status(400).json({ error: 'El email no es válido.' });
  }
  const errorPassword = validarPassword(password, username);
  if (errorPassword) return res.status(400).json({ error: errorPassword });
  const listas = listasFavs === undefined ? [] : limpiarListasFavs(listasFavs);
  if (!listas) return res.status(400).json({ error: 'Las listas de favoritos no tienen el formato esperado.' });
  if ((await ciudadesFueraDelCatalogo(listas)).length > 0) return res.status(400).json({ error: ERROR_CIUDAD_FAVORITA });
  // Contra el abuso: un tope de cuentas por hora desde la misma conexión (ver LIMITES). Se cuenta después de validar
  // los datos (un pedido mal armado no gasta cupo) y antes de cifrar la contraseña, que es lo que más trabajo le da
  // al servidor.
  if (await frenarSiPasa(res, `registro:ip:${claveDeIp(req.ip)}`, LIMITES.registrosPorIp, LIMITES.ventanaRegistrosMs,
    'Se crearon muchas cuentas desde esta conexión. Probá de nuevo más tarde.')) return;
  if (await datoEnUso('username', username)) return res.status(409).json({ error: 'El nombre de usuario ya está en uso.', campo: 'username' });
  if (await datoEnUso('email', email)) return res.status(409).json({ error: 'El email ya está en uso.', campo: 'email' });

  // Siempre se hashea acá: no se acepta un hash armado por el cliente.
  const id = nuevoId();
  const hash = await bcrypt.hash(password, SALT_ROUNDS);
  try {
    await pool.query(
      'INSERT INTO usuarios (id, username, email, password, mejor_puntaje, listas_favs) VALUES (?, ?, ?, ?, 0, ?)',
      [id, username.trim(), email.trim(), hash, JSON.stringify(listas)]
    );
  } catch (error) {
    const campo = campoDuplicado(error);
    if (!campo) throw error;
    return res.status(409).json({ error: MENSAJE_EN_USO[campo], campo });
  }
  const creado = await usuarioPorId(id);
  return res.status(201).json(usuarioPublico(creado));
}));

// Cada usuario solo puede modificar su propia cuenta; el nombre/email se cambian por /perfil.
app.patch('/usuarios/:id', requiereAuth, h(async (req, res) => {
  if (!mismoId(req.params.id, req.usuario.id)) {
    return res.status(403).json({ error: 'No podés modificar otra cuenta.' });
  }
  const body = req.body || {};
  if ('username' in body || 'email' in body) {
    return res.status(400).json({ error: 'El nombre de usuario y el email se cambian desde /perfil.' });
  }

  const usuario = await usuarioPorId(req.params.id);
  if (!usuario) return res.status(404).json({ error: 'Usuario no encontrado.' });

  const cambios = {};
  if (body.listasFavs !== undefined) {
    const listas = limpiarListasFavs(body.listasFavs ?? []);
    if (!listas) return res.status(400).json({ error: 'Las listas de favoritos no tienen el formato esperado.' });
    if ((await ciudadesFueraDelCatalogo(listas, parseJson(usuario.listas_favs, []))).length > 0) {
      return res.status(400).json({ error: ERROR_CIUDAD_FAVORITA });
    }
    cambios.listas_favs = JSON.stringify(listas);
  }
  // El mejor puntaje lo guarda el propio servidor al terminar cada racha del minijuego (ver /juego):
  // si se aceptara acá, cualquiera podría mandar el número que quisiera.
  if (body.mejorPuntaje !== undefined) {
    return res.status(400).json({ error: 'El puntaje se guarda jugando: no se puede cambiar a mano.' });
  }
  if (body.password !== undefined) {
    const errorPassword = validarPassword(body.password, usuario.username);
    if (errorPassword) return res.status(400).json({ error: errorPassword });
    // Para cambiar la contraseña hay que acreditar la actual (aunque la sesión sea válida).
    const actual = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    // 400 y no 401: la sesión sigue siendo válida, solo está mal el dato. Con 401 el front
    // entendería "sesión vencida" y cerraría la sesión sin mostrar el aviso.
    if (!(await bcrypt.compare(actual, usuario.password || HASH_DE_RELLENO))) {
      return res.status(400).json({ error: 'La contraseña actual no es correcta.', campo: 'currentPassword' });
    }
    cambios.password = await bcrypt.hash(body.password, SALT_ROUNDS);
  }

  if (Object.keys(cambios).length > 0) {
    const sets = Object.keys(cambios).map(c => `${c} = ?`).join(', ');
    await pool.query(`UPDATE usuarios SET ${sets} WHERE id = ?`, [...Object.values(cambios), req.params.id]);
  }
  // Con la contraseña nueva se cierran las demás sesiones de la cuenta (si alguien más tenía la clave vieja, queda
  // afuera). La de este navegador sigue abierta.
  if (cambios.password) {
    await pool.query('DELETE FROM sesiones WHERE usuario_id = ? AND id <> ?', [req.params.id, req.usuario.jti]);
  }

  const actualizado = await usuarioPorId(req.params.id);
  return res.json(usuarioPublico(actualizado));
}));

// ============================================================
// Minijuego de banderas
// El servidor elige la bandera y las cuatro opciones, guarda cuál es la correcta y lleva el puntaje.
// El navegador solo muestra la pregunta y manda la opción elegida, así que no puede inventar puntos.
// Cada pregunta tiene dos intentos: al segundo error termina la racha y, si hay sesión y la racha
// superó el récord de la cuenta, se guarda como mejor puntaje.
// Las partidas en curso viven en la memoria del proceso: si el backend se reinicia, la partida en
// curso se corta (el récord ya guardado no se pierde).
// ============================================================
const partidas = new Map();
const MAX_PARTIDAS = 10000;
const VIDA_PARTIDA_MS = 2 * 60 * 60 * 1000;
const INTENTOS_POR_PREGUNTA = 2;

/** El usuario de la sesión si hay una abierta, o null. A diferencia de requiereAuth, no exige sesión. */
async function sesionOpcional(req) {
  const token = leerToken(req);
  return token ? sesionDelToken(token) : null;
}

/** Borra las partidas abandonadas y, si igual hay demasiadas, las que hace más tiempo que no se usan. */
function limpiarPartidas(ahora = Date.now()) {
  for (const [id, partida] of partidas) {
    if (partida.usada + VIDA_PARTIDA_MS <= ahora) partidas.delete(id);
  }
  if (partidas.size < MAX_PARTIDAS) return;
  // Se van primero las menos usadas: la de alguien que está jugando se usó hace poco y queda.
  for (const [id] of [...partidas].sort((a, b) => a[1].usada - b[1].usada)) {
    if (partidas.size < MAX_PARTIDAS) break;
    partidas.delete(id);
  }
}

// ---------- 12. Banderas sin el código del país ----------
// La dirección de cada bandera dice qué país es (".../w320/de.png"): mandada así, la respuesta se veía en el
// navegador. El servidor baja cada bandera una vez, la guarda en memoria y la manda embebida ("data:image/...").
const banderasEmbebidas = new Map();
const MAX_BYTES_BANDERA = 300 * 1024;

async function bajarBandera(url) {
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(5000) });
  const tipo = (respuesta.headers.get('content-type') || '').split(';')[0].trim();
  if (!respuesta.ok || !tipo.startsWith('image/')) throw new Error(`la bandera respondió ${respuesta.status} (${tipo || 'sin tipo'})`);
  const bytes = Buffer.from(await respuesta.arrayBuffer());
  if (bytes.length > MAX_BYTES_BANDERA) throw new Error('la bandera es demasiado grande');
  return `data:${tipo};base64,${bytes.toString('base64')}`;
}

// Lo que el servidor baja de afuera pasa por acá: los tests lo reemplazan para no depender de la red.
const descargas = { bandera: bajarBandera, restCountries: pedirRestCountries };

/** La bandera embebida (de memoria, o bajándola una vez). Si no se puede bajar, queda la dirección original. */
async function banderaEmbebida(url) {
  if (!banderasEmbebidas.has(url)) {
    // La promesa se guarda enseguida: dos partidas a la vez con la misma bandera la bajan una sola vez.
    banderasEmbebidas.set(url, descargas.bandera(url).catch(error => { banderasEmbebidas.delete(url); throw error; }));
  }
  try {
    return await banderasEmbebidas.get(url);
  } catch (error) {
    console.error(`No se pudo bajar la bandera ${url}:`, error.message);
    return url;
  }
}

/**
 * Cuatro países al azar con banderas distintas, con la mezcla de Fisher-Yates (todas las combinaciones igual de
 * probables). Las banderas distintas importan porque hay países cargados en dos partes con la misma bandera
 * (Egipto y Turquía, una parte por continente): si salían las dos, una respuesta correcta contaba como error.
 */
function elegirOpciones(paises) {
  const mezclados = [...paises];
  for (let i = mezclados.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [mezclados[i], mezclados[j]] = [mezclados[j], mezclados[i]];
  }
  const elegidos = [];
  const banderas = new Set();
  for (const pais of mezclados) {
    const bandera = pais.bandera || pais.id;
    if (banderas.has(bandera)) continue;
    banderas.add(bandera);
    elegidos.push(pais);
    if (elegidos.length === 4) break;
  }
  return elegidos;
}

/** El nombre del país sin la aclaración entre paréntesis: en el juego "Egipto (parte asiática)" se ve "Egipto". */
const nombreParaJuego = (nombre) => String(nombre ?? '').replace(/\s*\([^)]*\)\s*$/, '');

// ---------- Bandera con una variación al azar ----------
// Cada pregunta manda la bandera con un dato invisible al azar adentro (un bloque de texto del PNG), así la imagen
// nunca es igual byte a byte. Sin esto, un programa podía anotar "estos bytes = este país" la primera vez que veía
// cada bandera y después contestar todo bien para inflar el ranking. La imagen se ve exactamente igual.
const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/** El código de control (CRC-32) que lleva cada bloque de un PNG. */
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function variarBandera(bandera) {
  const PREFIJO = 'data:image/png;base64,';
  if (typeof bandera !== 'string' || !bandera.startsWith(PREFIJO)) return bandera;
  const png = Buffer.from(bandera.slice(PREFIJO.length), 'base64');
  const fin = png.length - 12; // el archivo siempre termina con el bloque IEND, de 12 bytes
  if (fin < 8 || png.toString('latin1', fin + 4, fin + 8) !== 'IEND') return bandera;
  const tipoYDatos = Buffer.from(`tEXtv\0${crypto.randomBytes(8).toString('hex')}`, 'latin1');
  const bloque = Buffer.alloc(tipoYDatos.length + 8);
  bloque.writeUInt32BE(tipoYDatos.length - 4, 0);
  tipoYDatos.copy(bloque, 4);
  bloque.writeUInt32BE(crc32(tipoYDatos), tipoYDatos.length + 4);
  return PREFIJO + Buffer.concat([png.subarray(0, fin), bloque, png.subarray(fin)]).toString('base64');
}

/** Arma una pregunta con los países visibles que tienen bandera, o null si no alcanzan. */
async function nuevaPregunta() {
  const [paises] = await pool.query("SELECT id, nombre, bandera, en FROM paises WHERE visible = 1 AND bandera IS NOT NULL AND bandera <> ''");
  const opciones = elegirOpciones(paises);
  if (opciones.length < 4) return null;
  const correcta = opciones[crypto.randomInt(opciones.length)];
  return {
    correcta: correcta.id,
    bandera: variarBandera(await banderaEmbebida(correcta.bandera)),
    opciones: opciones.map(p => ({
      id: p.id,
      nombre: nombreParaJuego(p.nombre),
      en: parseJson(p.en)?.nombre ? { nombre: nombreParaJuego(parseJson(p.en).nombre) } : null
    })),
    errores: 0,
    desde: Date.now()
  };
}

/** Arma la pregunta siguiente de una partida. Si la base falla, la partida se cierra y el navegador empieza otra. */
async function siguientePregunta(id, partida) {
  try {
    partida.pregunta = await nuevaPregunta();
  } catch (error) {
    partidas.delete(id);
    throw error;
  }
}

/** Lo que ve el navegador de una pregunta: la bandera y las opciones, nunca cuál es la correcta. */
const preguntaPublica = (pregunta) => pregunta && { bandera: pregunta.bandera, opciones: pregunta.opciones };

// Empieza una partida. Se puede jugar sin sesión; con sesión, los récords quedan en la cuenta.
app.post('/juego/partidas', h(async (req, res) => {
  // Contra el abuso: un tope de partidas cada 10 minutos desde la misma conexión (ver LIMITES). Antes se podían crear
  // miles en segundos y desalojaban las partidas de los jugadores de verdad.
  if (await frenarSiPasa(res, `partidas:ip:${claveDeIp(req.ip)}`, LIMITES.partidasPorIp, LIMITES.ventanaPartidasMs,
    'Empezaste muchas partidas seguidas. Esperá unos minutos.')) return;
  limpiarPartidas();
  const pregunta = await nuevaPregunta();
  if (!pregunta) return res.status(503).json({ error: 'No hay suficientes países con bandera para jugar.' });
  const id = nuevoId();
  const sesion = await sesionOpcional(req);
  partidas.set(id, { usuarioId: sesion?.id ?? null, puntaje: 0, pregunta, usada: Date.now() });
  return res.status(201).json({ id, puntaje: 0, pregunta: preguntaPublica(pregunta) });
}));

// Responde la pregunta actual de una partida.
app.post('/juego/partidas/:id/respuestas', h(async (req, res) => {
  const partida = partidas.get(req.params.id);
  if (!partida) return res.status(404).json({ error: 'La partida no existe o venció. Empezá otra.' });
  const pregunta = partida.pregunta;
  // Entre que se resuelve una pregunta y llega la siguiente no hay nada para responder: así, mandar la
  // misma respuesta correcta varias veces a la vez no suma más de un punto.
  if (!pregunta) return res.status(409).json({ error: 'Esperá la próxima pregunta.' });
  // Nadie ve una bandera y la contesta en menos de un cuarto de segundo: eso solo lo hace un programa.
  if (Date.now() - pregunta.desde < LIMITES.respuestaMinimaMs) {
    return res.status(429).json({ error: 'Respondiste demasiado rápido. Mirá la bandera y volvé a probar.' });
  }
  const { paisId } = req.body || {};
  if (typeof paisId !== 'string' || !pregunta.opciones.some(o => o.id === paisId)) {
    return res.status(400).json({ error: 'Esa opción no es de esta pregunta.' });
  }
  partida.usada = Date.now();

  if (paisId === pregunta.correcta) {
    partida.pregunta = null;
    partida.puntaje += 1;
    await siguientePregunta(req.params.id, partida);
    return res.json({ correcta: true, terminada: false, respuesta: pregunta.correcta, puntaje: partida.puntaje, siguiente: preguntaPublica(partida.pregunta) });
  }

  pregunta.errores += 1;
  if (pregunta.errores < INTENTOS_POR_PREGUNTA) {
    return res.json({ correcta: false, terminada: false, puntaje: partida.puntaje });
  }

  // Segundo error: termina la racha y empieza otra desde cero en la misma partida.
  partida.pregunta = null;
  const puntajeFinal = partida.puntaje;
  partida.puntaje = 0;
  let mejorPuntaje = null;
  if (partida.usuarioId) {
    // Solo sube: GREATEST deja el mayor entre el récord guardado y esta racha.
    await pool.query('UPDATE usuarios SET mejor_puntaje = GREATEST(mejor_puntaje, ?) WHERE id = ?', [puntajeFinal, partida.usuarioId]);
    mejorPuntaje = (await usuarioPorId(partida.usuarioId))?.mejor_puntaje ?? null;
  }
  await siguientePregunta(req.params.id, partida);
  return res.json({
    correcta: false, terminada: true, respuesta: pregunta.correcta, puntaje: 0, puntajeFinal, mejorPuntaje,
    siguiente: preguntaPublica(partida.pregunta)
  });
}));

// ============================================================
// Formulario de contacto
// Los mensajes se guardan en la base y los leen los admins desde el panel (pestaña Mensajes).
// ============================================================
app.post('/contacto', h(async (req, res) => {
  const { nombre, email, mensaje } = req.body || {};
  if (typeof nombre !== 'string' || nombre.trim().length < 3 || nombre.trim().length > 80) {
    return res.status(400).json({ error: 'El nombre tiene que tener entre 3 y 80 caracteres.' });
  }
  if (typeof email !== 'string' || !emailValido(email.trim())) return res.status(400).json({ error: 'El email no es válido.' });
  if (typeof mensaje !== 'string' || mensaje.trim().length < 10 || mensaje.trim().length > MAX_MENSAJE_CONTACTO) {
    return res.status(400).json({ error: `El mensaje tiene que tener entre 10 y ${MAX_MENSAJE_CONTACTO} caracteres.` });
  }
  // Contra el spam: cinco mensajes por hora desde la misma IP.
  const contador = await sumarAlContador(`contacto:ip:${claveDeIp(req.ip)}`, null, MAX_MENSAJES, VENTANA_MENSAJES_MS);
  if (contador.cantidad > MAX_MENSAJES) {
    res.set('Retry-After', String(segundosDeBloqueo(contador)));
    return res.status(429).json({ error: 'Mandaste muchos mensajes seguidos. Probá de nuevo más tarde.' });
  }
  await pool.query('INSERT INTO mensajes_contacto (id, nombre, email, mensaje) VALUES (?, ?, ?, ?)',
    [nuevoId(), nombre.trim(), email.trim(), mensaje.trim()]);
  return res.status(201).json({ ok: true });
}));

// ============================================================
// Países (catálogo de referencia, solo lectura)
// ============================================================
// Solo los países visibles: los que un admin ocultó no aparecen en ninguna parte de la app.
app.get('/paises', h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM paises WHERE visible = 1 ORDER BY nombre');
  return res.json(filas.map(paisPublico));
}));

// ============================================================
// Comentarios
// ============================================================
// Los comentarios son de una ciudad de un país. Se filtra por los dos porque puede haber ciudades
// con el mismo nombre en países distintos.
app.get('/comentarios', h(async (req, res) => {
  const { ciudad, paisId } = req.query;
  if (!filtroValido(ciudad) || !filtroValido(paisId)) {
    return res.status(400).json({ error: 'La ciudad y el país tienen que ser un texto.' });
  }
  // Se piden siempre los de una ciudad (es lo único que usa la app). Antes, sin filtros, venían todos los
  // comentarios de todas las ciudades de una vez y sin tope; para verlos todos está el panel de administración.
  if (!ciudad || !paisId) {
    return res.status(400).json({ error: 'Faltan la ciudad y el país.' });
  }
  const [filas] = await pool.query(
    'SELECT * FROM comentarios WHERE pais_id = ? AND ciudad = ? ORDER BY created_at ASC',
    [paisId, ciudad]
  );
  return res.json(filas.map(comentarioPublico));
}));

// ---------- Mensajes de error de la moderación de comentarios ----------
// Texto que ve el usuario según el motivo del rechazo. Además del texto, la respuesta lleva un "code":
// Angular lo usa para mostrar su propio mensaje, ya traducido al idioma de la página.
const MENSAJES_COMENTARIO = {
  COMMENT_EMPTY: 'El comentario está vacío.',
  COMMENT_TOO_SHORT: 'El comentario es demasiado corto.',
  COMMENT_TOO_LONG: 'El comentario es demasiado largo.',
  COMMENT_URL: 'No se permiten links en los comentarios.',
  COMMENT_EMAIL: 'No se permiten correos electrónicos en los comentarios.',
  COMMENT_PHONE: 'No se permiten números de teléfono en los comentarios.',
  COMMENT_CONTACT: 'No se permiten datos de contacto (WhatsApp, @usuario, redes) en los comentarios.',
  COMMENT_SPAM: 'El comentario parece spam.',
  COMMENT_ONE_PER_CITY: 'Ya comentaste en esta ciudad. Podés editar o borrar tu comentario.'
};

/**
 * Responde con un error de comentario.
 * Cómo: manda el texto en "error" (como el resto del servidor) y un "code" con el motivo,
 * para que Angular sepa cuál fue y muestre el mensaje que corresponde.
 */
function errorComentario(res, status, code) {
  return res.status(status).json({ error: MENSAJES_COMENTARIO[code], code });
}

// El autor es siempre el usuario de la sesión.
/**
 * Publica un comentario nuevo. Cada usuario puede dejar un solo comentario por ciudad.
 * Cómo: 1) valida que lleguen el mensaje, la ciudad y el país, y su largo (validaciones de Facundo),
 * 2) pasa el texto por el filtro de moderación: rechaza links, emails y spam, y cambia las malas
 *    palabras por ****,
 * 3) revisa que el usuario no tenga ya un comentario en esa ciudad de ese país (si lo tiene, 409),
 * 4) guarda el texto ya censurado.
 * El autor sale siempre de la sesión (JWT), nunca de lo que mande el cliente.
 */
app.post('/comentarios', requiereAuth, h(async (req, res) => {
  const { mensaje, ciudad, paisId } = req.body || {};
  if (!mensaje || !ciudad || !paisId) {
    return res.status(400).json({ error: 'Faltan el mensaje, la ciudad o el país.' });
  }
  if (!ciudadYPaisValidos(ciudad, paisId)) return res.status(400).json({ error: 'La ciudad o el país no son válidos.' });
  const errorMensaje = validarMensaje(mensaje);
  if (errorMensaje) return res.status(400).json({ error: errorMensaje });
  // Antes solo se revisaba el formato: se podía comentar en un país o una ciudad que no existen.
  if (!(await ciudadDelCatalogo(paisId, ciudad))) return res.status(400).json({ error: 'La ciudad o el país no son válidos.' });
  if (await frenarPublicaciones(req, res)) return;

  // Filtro de moderación (db/moderacion.js). Devuelve el texto ya limpio y censurado, o el motivo del rechazo.
  const moderado = moderarMensaje(mensaje, MAX_COMENTARIO);
  if (!moderado.ok) return errorComentario(res, 400, moderado.code);

  // Un comentario por usuario en cada ciudad (la ciudad se identifica con el país y su nombre).
  const [yaComento] = await pool.query(
    'SELECT 1 FROM comentarios WHERE usuario_id = ? AND pais_id = ? AND ciudad = ? LIMIT 1',
    [req.usuario.id, paisId, ciudad]
  );
  if (yaComento.length > 0) return errorComentario(res, 409, 'COMMENT_ONE_PER_CITY');

  const id = nuevoId();
  try {
    await pool.query(
      'INSERT INTO comentarios (id, pais_id, ciudad, usuario_id, usuario, mensaje) VALUES (?, ?, ?, ?, ?, ?)',
      [id, paisId, ciudad, req.usuario.id, req.usuario.username, moderado.mensaje]
    );
  } catch (error) {
    // Dos pedidos a la vez pasaron el control de arriba: el índice único de la base deja guardar uno solo.
    if (error?.code === 'ER_DUP_ENTRY') return errorComentario(res, 409, 'COMMENT_ONE_PER_CITY');
    throw error;
  }
  const [filas] = await pool.query('SELECT * FROM comentarios WHERE id = ?', [id]);
  return res.status(201).json(comentarioPublico(filas[0]));
}));

// Reportar un comentario ajeno para que lo revise un admin. Cada usuario lo puede reportar una sola vez.
app.post('/comentarios/:id/reportes', requiereAuth, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM comentarios WHERE id = ?', [req.params.id]);
  const comentario = filas[0];
  if (!comentario) return res.status(404).json({ error: 'Comentario no encontrado.' });
  if (mismoId(comentario.usuario_id, req.usuario.id)) {
    return res.status(400).json({ error: 'No podés reportar tu propio comentario.' });
  }
  try {
    await pool.query('INSERT INTO reportes (id, comentario_id, usuario_id) VALUES (?, ?, ?)', [nuevoId(), comentario.id, req.usuario.id]);
  } catch (error) {
    // Ya lo había reportado (o llegaron dos pedidos a la vez): el índice único deja uno solo.
    if (error?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya reportaste este comentario.' });
    // El comentario se borró entre la consulta y el reporte.
    if (error?.code === 'ER_NO_REFERENCED_ROW_2') return res.status(404).json({ error: 'Comentario no encontrado.' });
    throw error;
  }
  return res.status(201).json({ ok: true });
}));

// Solo el autor puede editar o borrar su comentario.
/**
 * Edita un comentario propio.
 * Cómo: 1) verifica que exista y que sea del usuario de la sesión,
 * 2) valida el texto nuevo (que llegue y su largo) y lo pasa por el mismo filtro de moderación
 *    que al publicar (links, emails, spam y malas palabras),
 * 3) guarda el texto ya censurado.
 * Editar no cuenta como un comentario nuevo, así que no choca con la regla de uno por ciudad.
 */
app.patch('/comentarios/:id', requiereAuth, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM comentarios WHERE id = ?', [req.params.id]);
  const comentario = filas[0];
  if (!comentario) return res.status(404).json({ error: 'Comentario no encontrado.' });
  if (!mismoId(comentario.usuario_id, req.usuario.id)) {
    return res.status(403).json({ error: 'Solo podés modificar tus propios comentarios.' });
  }
  const { mensaje } = req.body || {};
  if (mensaje === undefined) return res.status(400).json({ error: 'Falta el mensaje.' });
  const errorMensaje = validarMensaje(mensaje);
  if (errorMensaje) return res.status(400).json({ error: errorMensaje });
  if (await frenarPublicaciones(req, res)) return;

  const moderado = moderarMensaje(mensaje, MAX_COMENTARIO);
  if (!moderado.ok) return errorComentario(res, 400, moderado.code);

  await pool.query('UPDATE comentarios SET mensaje = ? WHERE id = ?', [moderado.mensaje, req.params.id]);
  const [actualizado] = await pool.query('SELECT * FROM comentarios WHERE id = ?', [req.params.id]);
  return res.json(comentarioPublico(actualizado[0]));
}));

app.delete('/comentarios/:id', requiereAuth, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM comentarios WHERE id = ?', [req.params.id]);
  const comentario = filas[0];
  if (!comentario) return res.status(404).json({ error: 'Comentario no encontrado.' });
  if (!mismoId(comentario.usuario_id, req.usuario.id)) {
    return res.status(403).json({ error: 'Solo podés borrar tus propios comentarios.' });
  }
  await pool.query('DELETE FROM comentarios WHERE id = ?', [req.params.id]);
  return res.status(204).end();
}));

// ============================================================
// Valoraciones (una por usuario y ciudad, de 1 a 5)
// ============================================================
app.get('/valoraciones', h(async (req, res) => {
  const { ciudad, paisId } = req.query;
  if (!filtroValido(ciudad) || !filtroValido(paisId)) {
    return res.status(400).json({ error: 'La ciudad y el país tienen que ser un texto.' });
  }
  let sql = 'SELECT * FROM valoraciones';
  const cond = [];
  const params = [];
  if (ciudad) { cond.push('ciudad = ?'); params.push(ciudad); }
  if (paisId) { cond.push('pais_id = ?'); params.push(paisId); }
  if (cond.length) sql += ' WHERE ' + cond.join(' AND ');
  const [filas] = await pool.query(sql, params);
  return res.json(filas.map(valoracionPublica));
}));

// Las valoraciones de la cuenta de la sesión. Las usa "Te puede gustar", que antes bajaba las de todas las
// cuentas para quedarse con unas pocas.
app.get('/mis-valoraciones', requiereAuth, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM valoraciones WHERE usuario_id = ?', [req.usuario.id]);
  return res.json(filas.map(valoracionPublica));
}));

function puntajeValido(valor) {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

app.post('/valoraciones', requiereAuth, h(async (req, res) => {
  const { ciudad, paisId } = req.body || {};
  const puntaje = puntajeValido(req.body && req.body.puntaje);
  if (puntaje === null) {
    return res.status(400).json({ error: 'La valoración tiene que ser un número entero de 1 a 5.' });
  }
  if (!ciudad || !paisId) {
    return res.status(400).json({ error: 'Falta la ciudad o el país.' });
  }
  if (!ciudadYPaisValidos(ciudad, paisId)) return res.status(400).json({ error: 'La ciudad o el país no son válidos.' });
  if (!(await ciudadDelCatalogo(paisId, ciudad))) return res.status(400).json({ error: 'La ciudad o el país no son válidos.' });
  if (await frenarPublicaciones(req, res)) return;
  const buscarExistente = async () => (await pool.query(
    'SELECT id FROM valoraciones WHERE ciudad = ? AND pais_id = ? AND usuario_id = ? LIMIT 1',
    [ciudad, paisId, req.usuario.id]
  ))[0][0];
  const existente = await buscarExistente();
  if (existente) {
    return res.status(409).json({ error: 'Ya valoraste esta ciudad.', id: existente.id });
  }
  const id = nuevoId();
  try {
    await pool.query(
      'INSERT INTO valoraciones (id, pais_id, ciudad, usuario_id, puntaje) VALUES (?, ?, ?, ?, ?)',
      [id, paisId, ciudad, req.usuario.id, puntaje]
    );
  } catch (error) {
    // Doble clic: los dos pedidos pasaron el control y el índice único de la base frenó al segundo.
    if (error?.code !== 'ER_DUP_ENTRY') throw error;
    return res.status(409).json({ error: 'Ya valoraste esta ciudad.', id: (await buscarExistente())?.id });
  }
  const [filas] = await pool.query('SELECT * FROM valoraciones WHERE id = ?', [id]);
  return res.status(201).json(valoracionPublica(filas[0]));
}));

app.patch('/valoraciones/:id', requiereAuth, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM valoraciones WHERE id = ?', [req.params.id]);
  const valoracion = filas[0];
  if (!valoracion) return res.status(404).json({ error: 'Valoración no encontrada.' });
  if (!mismoId(valoracion.usuario_id, req.usuario.id)) {
    return res.status(403).json({ error: 'Solo podés modificar tu propia valoración.' });
  }
  const puntaje = puntajeValido(req.body && req.body.puntaje);
  if (puntaje === null) {
    return res.status(400).json({ error: 'La valoración tiene que ser un número entero de 1 a 5.' });
  }
  await pool.query('UPDATE valoraciones SET puntaje = ? WHERE id = ?', [puntaje, req.params.id]);
  const [actualizado] = await pool.query('SELECT * FROM valoraciones WHERE id = ?', [req.params.id]);
  return res.json(valoracionPublica(actualizado[0]));
}));

// ============================================================
// Administración
// El rol se vuelve a leer de la base en cada pedido: si a alguien le sacan el rol, deja de
// poder entrar al instante, aunque su token todavía diga "admin".
// ============================================================
const requiereAdmin = [requiereAuth, h(async (req, res, next) => {
  const usuario = await usuarioPorId(req.usuario.id);
  if (!usuario || usuario.rol !== 'admin') {
    return res.status(403).json({ error: 'Solo para administradores.' });
  }
  req.admin = usuario;
  return next();
})];

async function registrarAccion(req, accion, objetivo, detalle = null) {
  await pool.query(
    'INSERT INTO admin_registro (id, usuario_id, usuario, accion, objetivo, detalle) VALUES (?, ?, ?, ?, ?, ?)',
    [nuevoId(), req.admin.id, req.admin.username, accion, String(objetivo).slice(0, 255), detalle === null ? null : JSON.stringify(detalle)]
  );
}

// ---------- Validación del catálogo ----------
const TEXTOS_PAIS = {
  nombre: 'nombre', nombreOficial: 'nombre_oficial', capital: 'capital', idiomaOficial: 'idioma_oficial',
  moneda: 'moneda', continente: 'continente', clima: 'clima', gastronomia: 'gastronomia',
  cultura: 'cultura', seguridad: 'seguridad', transporte: 'transporte'
};
const textoOpcional = (valor, maximo) => valor === undefined || valor === null || (typeof valor === 'string' && valor.length <= maximo);
// Solo se aceptan links http(s) o imágenes guardadas en la propia app; nunca "javascript:" y similares.
const urlSegura = (valor) => valor === undefined || valor === null || valor === '' ||
  (typeof valor === 'string' && valor.length <= 1000 && (/^https?:\/\//i.test(valor) || /^assets\/[\w./-]+$/.test(valor)));

// Objeto chico de un nivel (la visa o la dirección traducida): solo textos, números o sí/no.
const objetoSimple = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor) &&
  Object.values(valor).every(v => v === null || ['boolean', 'number'].includes(typeof v) || (typeof v === 'string' && v.length <= 1000));

// La visa de un país: si hace falta (sí/no) y una descripción. Puede traer otros datos simples (por ejemplo, el costo).
const visaValida = (visa) => visa === null ||
  (objetoSimple(visa) && typeof visa.necesaria === 'boolean' && textoOpcional(visa.descripcion, 3000));

// Las traducciones al inglés (campo "en") solo pueden tener los campos conocidos, con textos acotados.
function enValido(en, campos, maximo) {
  if (en === undefined || en === null) return true;
  if (typeof en !== 'object' || Array.isArray(en)) return false;
  return Object.entries(en).every(([clave, valor]) => campos.includes(clave) &&
    (['visa', 'ubicacion'].includes(clave) ? valor === null || objetoSimple(valor) : textoOpcional(valor, maximo)));
}

// Una coordenada usable: latitud entre -90 y 90, longitud entre -180 y 180 y no justo (0, 0),
// que es lo que quedaba guardado cuando el campo se dejaba vacío.
const coordenadasUsables = (latitud, longitud) =>
  typeof latitud === 'number' && typeof longitud === 'number' && Number.isFinite(latitud) && Number.isFinite(longitud) &&
  Math.abs(latitud) <= 90 && Math.abs(longitud) <= 180 && !(latitud === 0 && longitud === 0);
const textoCompleto = (valor) => typeof valor === 'string' && valor.trim() !== '';

// Devuelve un mensaje de error o null. Revisa forma, largos, coordenadas y links de cada ciudad y atracción.
// Con "anteriores" (las ciudades que ya estaban guardadas) también exige que lo NUEVO venga completo:
// una ciudad nueva necesita sus coordenadas y una atracción nueva, descripción, tipo, imagen y coordenadas.
// Lo que ya existía no se obliga a completar, para no impedir guardar un país con datos viejos incompletos.
/** Un nombre para comparar: sin tildes, sin mayúsculas y sin espacios en los costados ("Córdoba" = "cordoba"). */
const claveNombre = (texto) => sinTildes(String(texto ?? '')).toLowerCase().trim();

/** Las claves que aparecen más de una vez en una lista de nombres. */
function nombresRepetidos(nombres) {
  const vistos = new Set();
  const repetidos = new Set();
  for (const nombre of nombres) {
    const clave = claveNombre(nombre);
    if (vistos.has(clave)) repetidos.add(clave);
    vistos.add(clave);
  }
  return repetidos;
}

function validarCiudades(ciudades, anteriores) {
  if (!Array.isArray(ciudades) || ciudades.length > 60) return 'Las ciudades tienen que ser una lista (máximo 60).';
  const controlaNuevas = Array.isArray(anteriores);
  const previas = new Map((controlaNuevas ? anteriores : []).map(c => [c.nombre, c]));
  // Si el catálogo ya tenía un repetido, no se impide guardar el país por eso: solo se frenan los nuevos.
  const ciudadesRepetidasAntes = nombresRepetidos((controlaNuevas ? anteriores : []).map(c => c?.nombre));
  const camposCiudad = ['nombre', 'consejos', 'actividades', 'comentarios'];
  const camposAtraccion = ['nombre', 'descripcion', 'horario', 'tipo', 'ubicacion'];
  const nombres = new Set();
  for (const ciudad of ciudades) {
    if (!ciudad || typeof ciudad !== 'object') return 'Hay una ciudad vacía.';
    if (typeof ciudad.nombre !== 'string' || !ciudad.nombre.trim() || ciudad.nombre.length > 120) return 'Cada ciudad necesita un nombre (hasta 120 caracteres).';
    const claveCiudad = claveNombre(ciudad.nombre);
    if (nombres.has(claveCiudad) && !ciudadesRepetidasAntes.has(claveCiudad)) return `La ciudad "${ciudad.nombre}" está repetida.`;
    nombres.add(claveCiudad);
    if (!['consejos', 'actividades', 'comentarios'].every(c => textoOpcional(ciudad[c], 3000))) return `Un texto de ${ciudad.nombre} es demasiado largo.`;
    if (!urlSegura(ciudad.infoWikipedia)) return `El link de Wikipedia de ${ciudad.nombre} no es válido.`;
    if (!enValido(ciudad.en, camposCiudad, 3000)) return `La traducción de ${ciudad.nombre} no tiene el formato esperado.`;
    // El centro de la ciudad (solo lo usa el panel): si viene tiene que ser válido, y en una ciudad nueva es obligatorio.
    const previa = previas.get(ciudad.nombre);
    const ciudadNueva = controlaNuevas && !previa;
    if (ciudadNueva && ciudad.nombre !== ciudad.nombre.trim()) return `El nombre de la ciudad "${ciudad.nombre.trim()}" no puede empezar ni terminar con espacios.`;
    const hayCentro = ciudad.latitud != null || ciudad.longitud != null;
    if ((hayCentro || ciudadNueva) && !coordenadasUsables(ciudad.latitud, ciudad.longitud)) {
      return `Las coordenadas de la ciudad "${ciudad.nombre}" no son válidas: completá la latitud (-90 a 90) y la longitud (-180 a 180).`;
    }
    const atracciones = ciudad.atracciones ?? [];
    if (!Array.isArray(atracciones) || atracciones.length > 30) return `Las atracciones de ${ciudad.nombre} tienen que ser una lista (máximo 30).`;
    const atraccionesRepetidasAntes = nombresRepetidos((previa?.atracciones ?? []).map(p => p?.nombre));
    const nombresAtracciones = new Set();
    for (const a of atracciones) {
      if (!a || typeof a.nombre !== 'string' || !a.nombre.trim() || a.nombre.length > 160) return `Cada atracción de ${ciudad.nombre} necesita un nombre.`;
      const claveAtraccion = claveNombre(a.nombre);
      if (nombresAtracciones.has(claveAtraccion) && !atraccionesRepetidasAntes.has(claveAtraccion)) return `La atracción "${a.nombre}" está repetida en ${ciudad.nombre}.`;
      nombresAtracciones.add(claveAtraccion);
      if (!['descripcion'].every(c => textoOpcional(a[c], 3000)) || !['horario', 'tipo'].every(c => textoOpcional(a[c], 300))) return `Un texto de "${a.nombre}" es demasiado largo.`;
      // Los textos de relleno que quedaron de la carga inicial ("url_imagen_x.jpg", "No disponible")
      // no son links: se descartan en vez de rechazar todo el país.
      for (const campo of ['imagen', 'paginaWeb']) {
        if (typeof a[campo] === 'string' && !a[campo].includes(':') && !a[campo].startsWith('assets/')) delete a[campo];
      }
      if (!urlSegura(a.imagen)) return `La imagen de "${a.nombre}" tiene que ser un link http(s).`;
      if (!urlSegura(a.paginaWeb)) return `La página web de "${a.nombre}" tiene que ser un link http(s).`;
      if (a.valoracion !== undefined && a.valoracion !== null && !(typeof a.valoracion === 'number' && a.valoracion >= 0 && a.valoracion <= 5)) return `La valoración de "${a.nombre}" tiene que ir de 0 a 5.`;
      const u = a.ubicacion;
      if (u !== undefined && u !== null) {
        if (typeof u !== 'object' || !textoOpcional(u.direccion, 300)) return `La ubicación de "${a.nombre}" no es válida.`;
        // Sin coordenadas (las dos vacías) la atracción no aparece en el mapa; si hay una, tienen que estar las dos.
        const sinCoordenadas = u.latitud == null && u.longitud == null;
        if (!sinCoordenadas && (typeof u.latitud !== 'number' || u.latitud < -90 || u.latitud > 90 || typeof u.longitud !== 'number' || u.longitud < -180 || u.longitud > 180)) {
          return `Las coordenadas de "${a.nombre}" no son válidas: completá la latitud y la longitud, o dejá las dos vacías.`;
        }
      }
      // Una atracción nueva (su nombre no estaba en esa ciudad) tiene que venir completa.
      const nueva = controlaNuevas && !(previa?.atracciones ?? []).some(p => p.nombre === a.nombre);
      if (nueva && a.nombre !== a.nombre.trim()) return `El nombre de la atracción "${a.nombre.trim()}" no puede empezar ni terminar con espacios.`;
      if (nueva) {
        if (!textoCompleto(a.descripcion)) return `La atracción "${a.nombre}" necesita una descripción.`;
        if (!textoCompleto(a.tipo)) return `La atracción "${a.nombre}" necesita un tipo.`;
        if (!textoCompleto(a.imagen)) return `La atracción "${a.nombre}" necesita una imagen (link http o https).`;
        if (!coordenadasUsables(a.ubicacion?.latitud, a.ubicacion?.longitud)) return `La atracción "${a.nombre}" necesita su latitud y su longitud.`;
      }
      if (!enValido(a.en, camposAtraccion, 3000)) return `La traducción de "${a.nombre}" no tiene el formato esperado.`;
    }
  }
  return null;
}

/**
 * Por qué no se puede quitar una ciudad del catálogo, o null si nadie la usa. Los comentarios, las valoraciones,
 * las listas de favoritos y los viajes la encuentran por el país y el nombre: si se quitara, quedarían sueltos.
 */
async function usoDeCiudad(pais, nombre) {
  const [comentarios] = await pool.query('SELECT 1 FROM comentarios WHERE pais_id = ? AND ciudad = ? LIMIT 1', [pais.id, nombre]);
  if (comentarios.length) return 'tiene comentarios';
  const [valoraciones] = await pool.query('SELECT 1 FROM valoraciones WHERE pais_id = ? AND ciudad = ? LIMIT 1', [pais.id, nombre]);
  if (valoraciones.length) return 'tiene valoraciones';
  // Las listas y los días de los viajes se guardan como JSON: se revisan acá.
  const [usuarios] = await pool.query('SELECT listas_favs FROM usuarios');
  const mismoPais = (codigo) => String(codigo || '').toUpperCase() === String(pais.codigo || '').toUpperCase();
  const enFavoritos = usuarios.some(u => (parseJson(u.listas_favs, []) || []).some(lista =>
    (lista?.listaCiudades || []).some(c => mismoPais(c?.codigoPais) && c?.nombre === nombre)));
  if (enFavoritos) return 'está en listas de favoritos';
  const [viajes] = await pool.query('SELECT dias FROM viajes');
  const enViajes = viajes.some(v => (parseJson(v.dias, []) || []).some(dia =>
    (dia?.atracciones || []).some(a => a?.paisId === pais.id && a?.ciudad === nombre)));
  return enViajes ? 'está en viajes' : null;
}

// Números generales para la portada del panel.
app.get('/admin/resumen', requiereAdmin, h(async (req, res) => {
  const contar = async (sql) => Number((await pool.query(sql))[0][0].n);
  return res.json({
    usuarios: await contar('SELECT COUNT(*) AS n FROM usuarios'),
    comentarios: await contar('SELECT COUNT(*) AS n FROM comentarios'),
    valoraciones: await contar('SELECT COUNT(*) AS n FROM valoraciones'),
    paises: await contar('SELECT COUNT(*) AS n FROM paises'),
    paisesOcultos: await contar('SELECT COUNT(*) AS n FROM paises WHERE visible = 0'),
    // Comentarios con al menos un reporte sin revisar.
    reportes: await contar('SELECT COUNT(DISTINCT comentario_id) AS n FROM reportes')
  });
}));

// Todos los países, incluidos los ocultos, para que el panel pueda volver a mostrarlos.
app.get('/admin/paises', requiereAdmin, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM paises ORDER BY nombre');
  return res.json(filas.map(paisPublico));
}));

// Edita un país: textos, visibilidad, traducción y la lista completa de ciudades con sus atracciones.
app.patch('/admin/paises/:id', requiereAdmin, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM paises WHERE id = ? LIMIT 1', [req.params.id]);
  const pais = filas[0];
  if (!pais) return res.status(404).json({ error: 'País no encontrado.' });

  const body = req.body || {};
  const cambios = {};
  for (const [campo, columna] of Object.entries(TEXTOS_PAIS)) {
    if (body[campo] === undefined) continue;
    if (!textoOpcional(body[campo], 3000)) return res.status(400).json({ error: `El campo ${campo} no es válido.` });
    if (campo === 'nombre' && !String(body.nombre || '').trim()) return res.status(400).json({ error: 'El país necesita un nombre.' });
    cambios[columna] = body[campo];
  }
  if (body.visible !== undefined) {
    if (typeof body.visible !== 'boolean') return res.status(400).json({ error: 'visible tiene que ser verdadero o falso.' });
    cambios.visible = body.visible ? 1 : 0;
  }
  if (body.en !== undefined) {
    if (!enValido(body.en, [...Object.keys(TEXTOS_PAIS), 'visa'], 3000)) return res.status(400).json({ error: 'La traducción del país no tiene el formato esperado.' });
    cambios.en = JSON.stringify(body.en);
  }
  if (body.visa !== undefined) {
    if (!visaValida(body.visa)) return res.status(400).json({ error: 'La visa tiene que indicar si es necesaria (sí/no) y una descripción.' });
    cambios.visa = body.visa === null ? null : JSON.stringify(body.visa);
  }
  let ciudadesNuevas = [];
  let ciudadesQuitadas = [];
  if (body.ciudades !== undefined) {
    const ciudadesGuardadas = parseJson(pais.ciudades, []) || [];
    const error = validarCiudades(body.ciudades, ciudadesGuardadas);
    if (error) return res.status(400).json({ error });
    const anteriores = new Set(ciudadesGuardadas.map(c => c.nombre));
    const enviadas = new Set(body.ciudades.map(c => c.nombre));
    // Una ciudad se puede quitar solo si nadie la usa (por ejemplo, una que se agregó por error).
    ciudadesQuitadas = [...anteriores].filter(nombre => !enviadas.has(nombre));
    for (const nombre of ciudadesQuitadas) {
      const uso = await usoDeCiudad(pais, nombre);
      if (uso) {
        return res.status(400).json({ error: `La ciudad "${nombre}" no se puede quitar porque ${uso}: esos datos la encuentran por el nombre.` });
      }
    }
    cambios.ciudades = JSON.stringify(body.ciudades);
    ciudadesNuevas = body.ciudades.map(c => c.nombre).filter(nombre => !anteriores.has(nombre));
  }
  if (Object.keys(cambios).length === 0) return res.status(400).json({ error: 'No hay cambios para guardar.' });

  const sets = Object.keys(cambios).map(c => `${c} = ?`).join(', ');
  await pool.query(`UPDATE paises SET ${sets} WHERE id = ?`, [...Object.values(cambios), req.params.id]);
  // En el registro se guardan los campos que cambiaron (las ciudades, solo cuántas quedaron).
  const detalle = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, k === 'ciudades' ? `${v.length} ciudades` : v]));
  await registrarAccion(req, body.visible !== undefined && Object.keys(body).length === 1 ? (body.visible ? 'mostrar_pais' : 'ocultar_pais') : 'editar_pais', pais.nombre, detalle);
  // Cada ciudad agregada o quitada queda además como una acción propia, para encontrarla fácil en el registro.
  for (const nombre of ciudadesNuevas) {
    await registrarAccion(req, 'agregar_ciudad', `${nombre} (${pais.nombre})`);
  }
  for (const nombre of ciudadesQuitadas) {
    await registrarAccion(req, 'quitar_ciudad', `${nombre} (${pais.nombre})`);
  }

  const [actualizado] = await pool.query('SELECT * FROM paises WHERE id = ?', [req.params.id]);
  return res.json(paisPublico(actualizado[0]));
}));

// Las listas largas del panel se piden de a páginas: ?limite=50&desde=0, y ?q=texto para buscar.
// Devuelve null si algún parámetro no es un texto (por ejemplo, ?q=a&q=b llega como una lista).
function paginaDe(query) {
  if (![query.q, query.limite, query.desde].every(filtroValido)) return null;
  const entero = (valor, porDefecto, minimo, maximo) => {
    const n = Number(valor);
    return valor === undefined || valor === '' || !Number.isInteger(n) ? porDefecto : Math.min(Math.max(n, minimo), maximo);
  };
  return { limite: entero(query.limite, 50, 1, 200), desde: entero(query.desde, 0, 0, 100000), q: (query.q || '').trim().slice(0, 100) };
}

// En un LIKE, "%" y "_" son comodines: se escapan para buscar el texto tal cual lo escribió el admin.
const escaparLike = (texto) => texto.replace(/[\\%_]/g, c => `\\${c}`);
const ERROR_PAGINA = 'La búsqueda y la página tienen que ser un texto.';

// Comentarios para moderar, los más nuevos primero. La búsqueda mira el texto, el autor, la ciudad y el país.
app.get('/admin/comentarios', requiereAdmin, h(async (req, res) => {
  const pagina = paginaDe(req.query);
  if (!pagina) return res.status(400).json({ error: ERROR_PAGINA });
  const busqueda = `%${escaparLike(pagina.q)}%`;
  const donde = pagina.q ? 'WHERE c.mensaje LIKE ? OR c.usuario LIKE ? OR c.ciudad LIKE ? OR p.nombre LIKE ?' : '';
  const [filas] = await pool.query(
    `SELECT c.*, p.nombre AS pais_nombre FROM comentarios c LEFT JOIN paises p ON p.id = c.pais_id ${donde}
     ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`,
    [...(pagina.q ? [busqueda, busqueda, busqueda, busqueda] : []), pagina.limite, pagina.desde]
  );
  return res.json(filas.map(f => ({ ...comentarioPublico(f), pais: f.pais_nombre, fecha: f.created_at })));
}));

app.delete('/admin/comentarios/:id', requiereAdmin, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM comentarios WHERE id = ?', [req.params.id]);
  const comentario = filas[0];
  if (!comentario) return res.status(404).json({ error: 'Comentario no encontrado.' });
  // Sus reportes se borran solos: la tabla de reportes tiene ON DELETE CASCADE.
  await pool.query('DELETE FROM comentarios WHERE id = ?', [req.params.id]);
  await registrarAccion(req, 'borrar_comentario', `${comentario.usuario} en ${comentario.ciudad}`, { mensaje: comentario.mensaje });
  return res.status(204).end();
}));

// Comentarios reportados por los usuarios: los más reportados primero.
app.get('/admin/reportes', requiereAdmin, h(async (req, res) => {
  const [filas] = await pool.query(
    `SELECT c.*, p.nombre AS pais_nombre, r.total, r.ultimo
       FROM (SELECT comentario_id, COUNT(*) AS total, MAX(created_at) AS ultimo FROM reportes GROUP BY comentario_id) r
       JOIN comentarios c ON c.id = r.comentario_id
       LEFT JOIN paises p ON p.id = c.pais_id
      ORDER BY r.total DESC, r.ultimo DESC`
  );
  return res.json(filas.map(f => ({
    ...comentarioPublico(f), pais: f.pais_nombre, fecha: f.created_at, reportes: Number(f.total), ultimoReporte: f.ultimo
  })));
}));

// Descartar los reportes de un comentario: el comentario sigue publicado y sus reportes se borran.
app.delete('/admin/reportes/:comentarioId', requiereAdmin, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM comentarios WHERE id = ?', [req.params.comentarioId]);
  const comentario = filas[0];
  if (!comentario) return res.status(404).json({ error: 'Comentario no encontrado.' });
  const [resultado] = await pool.query('DELETE FROM reportes WHERE comentario_id = ?', [comentario.id]);
  if (!resultado.affectedRows) return res.status(404).json({ error: 'Ese comentario no tiene reportes.' });
  await registrarAccion(req, 'descartar_reportes', `${comentario.usuario} en ${comentario.ciudad}`,
    { reportes: resultado.affectedRows, mensaje: comentario.mensaje });
  return res.status(204).end();
}));

// Cuentas, sin datos sensibles (ni email ni contraseña): rol, alta, actividad y si tienen intentos de
// login frenados (desde alguna IP o en toda la cuenta). Primero las frenadas y después las más nuevas.
// La búsqueda mira el nombre de usuario. El rol no se cambia desde acá: solo con db/hacer-admin.js.
app.get('/admin/usuarios', requiereAdmin, h(async (req, res) => {
  const pagina = paginaDe(req.query);
  if (!pagina) return res.status(400).json({ error: ERROR_PAGINA });
  const ahora = new Date();
  const [filas] = await pool.query(
    `SELECT u.id, u.username, u.rol, u.mejor_puntaje, u.created_at,
            (SELECT COUNT(*) FROM comentarios c WHERE c.usuario_id = u.id) AS comentarios,
            (SELECT COUNT(*) FROM valoraciones v WHERE v.usuario_id = u.id) AS valoraciones,
            (SELECT MAX(l.vence) FROM limites l WHERE l.cuenta_id = u.id AND l.cantidad >= l.tope AND l.vence > ?) AS frenada_hasta
       FROM usuarios u ${pagina.q ? 'WHERE u.username LIKE ?' : ''}
      ORDER BY frenada_hasta IS NULL, u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
    [ahora, ...(pagina.q ? [`%${escaparLike(pagina.q)}%`] : []), pagina.limite, pagina.desde]
  );
  return res.json(filas.map(f => ({
    id: f.id,
    username: f.username,
    rol: f.rol === 'admin' ? 'admin' : 'usuario',
    alta: f.created_at,
    mejorPuntaje: f.mejor_puntaje,
    comentarios: Number(f.comentarios),
    valoraciones: Number(f.valoraciones),
    bloqueoSegundos: f.frenada_hasta ? Math.max(0, Math.ceil((new Date(f.frenada_hasta).getTime() - ahora.getTime()) / 1000)) : 0
  })));
}));

// Desbloquea una cuenta: borra todos sus contadores de intentos (el de cada IP y el de la cuenta entera).
app.delete('/admin/usuarios/:id/bloqueo', requiereAdmin, h(async (req, res) => {
  const usuario = await usuarioPorId(req.params.id);
  if (!usuario) return res.status(404).json({ error: 'Usuario no encontrado.' });
  const [resultado] = await pool.query('DELETE FROM limites WHERE cuenta_id = ?', [usuario.id]);
  if (resultado.affectedRows) await registrarAccion(req, 'desbloquear_usuario', usuario.username);
  return res.status(204).end();
}));

// Mensajes del formulario de contacto, los más nuevos primero.
app.get('/admin/mensajes', requiereAdmin, h(async (req, res) => {
  const pagina = paginaDe(req.query);
  if (!pagina) return res.status(400).json({ error: ERROR_PAGINA });
  const [filas] = await pool.query('SELECT * FROM mensajes_contacto ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?',
    [pagina.limite, pagina.desde]);
  return res.json(filas.map(f => ({ id: f.id, nombre: f.nombre, email: f.email, mensaje: f.mensaje, fecha: f.created_at })));
}));

// En el registro queda solo el nombre de quien escribió: el mensaje es privado y se borra de verdad.
app.delete('/admin/mensajes/:id', requiereAdmin, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM mensajes_contacto WHERE id = ?', [req.params.id]);
  const mensaje = filas[0];
  if (!mensaje) return res.status(404).json({ error: 'Mensaje no encontrado.' });
  await pool.query('DELETE FROM mensajes_contacto WHERE id = ?', [mensaje.id]);
  await registrarAccion(req, 'borrar_mensaje', mensaje.nombre);
  return res.status(204).end();
}));

// Datos de los gráficos del panel.
app.get('/admin/estadisticas', requiereAdmin, h(async (req, res) => {
  const [paises] = await pool.query('SELECT id, nombre, codigo, ciudades FROM paises');
  const paisPorCodigo = new Map(paises.map(p => [p.codigo, p]));
  const paisPorId = new Map(paises.map(p => [p.id, p]));
  // Solo cuentan las ciudades del catálogo: una lista vieja con un nombre que no existe no aparece en el gráfico.
  const delCatalogo = (codigo, nombre) => (parseJson(paisPorCodigo.get(codigo)?.ciudades, []) || []).some(c => c.nombre === nombre);

  // Ciudades más guardadas: en cuántas cuentas aparece en al menos una lista (una vez por cuenta).
  const [cuentas] = await pool.query('SELECT listas_favs FROM usuarios');
  const guardadas = new Map();
  for (const cuenta of cuentas) {
    const ciudadesDeLaCuenta = new Set();
    for (const lista of parseJson(cuenta.listas_favs, []) || []) {
      for (const ciudad of lista?.listaCiudades || []) {
        if (typeof ciudad?.nombre === 'string' && delCatalogo(ciudad.codigoPais, ciudad.nombre)) {
          ciudadesDeLaCuenta.add(JSON.stringify([ciudad.codigoPais, ciudad.nombre]));
        }
      }
    }
    for (const clave of ciudadesDeLaCuenta) guardadas.set(clave, (guardadas.get(clave) || 0) + 1);
  }
  const ciudadesMasGuardadas = [...guardadas].map(([clave, total]) => {
    const [codigo, ciudad] = JSON.parse(clave);
    const pais = paisPorCodigo.get(codigo);
    return { ciudad, paisId: pais?.id ?? null, pais: pais?.nombre ?? codigo, cuentas: total };
  }).sort((a, b) => b.cuentas - a.cuentas || a.ciudad.localeCompare(b.ciudad, 'es')).slice(0, 10);

  // Mejor valoradas: promedio de puntaje y cuántos votos tiene cada una.
  const [valoradas] = await pool.query(
    `SELECT pais_id, ciudad, AVG(puntaje) AS promedio, COUNT(*) AS votos
       FROM valoraciones GROUP BY pais_id, ciudad
      ORDER BY promedio DESC, votos DESC, ciudad ASC LIMIT 10`
  );
  const ciudadesMejorValoradas = valoradas.map(f => ({
    ciudad: f.ciudad,
    paisId: f.pais_id,
    pais: paisPorId.get(f.pais_id)?.nombre ?? f.pais_id,
    promedio: Math.round(Number(f.promedio) * 10) / 10,
    votos: Number(f.votos)
  }));

  // Comentarios y registros de los últimos 12 meses, incluidos los meses sin movimiento.
  const meses = ultimosMeses(12);
  const porMes = async (tabla) => {
    // tabla sale de esta misma función (comentarios o usuarios); nunca viene del pedido.
    const [filas] = await pool.query(
      `SELECT DATE_FORMAT(created_at, '%Y-%m') AS mes, COUNT(*) AS n FROM ${tabla} WHERE created_at >= ? GROUP BY mes`,
      [`${meses[0]}-01`]
    );
    const cantidades = new Map(filas.map(f => [f.mes, Number(f.n)]));
    return meses.map(mes => ({ mes, cantidad: cantidades.get(mes) || 0 }));
  };

  return res.json({
    ciudadesMasGuardadas,
    ciudadesMejorValoradas,
    comentariosPorMes: await porMes('comentarios'),
    registrosPorMes: await porMes('usuarios')
  });
}));

// Últimas acciones de los admins.
app.get('/admin/registro', requiereAdmin, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM admin_registro ORDER BY fecha DESC LIMIT 100');
  return res.json(filas.map(f => ({
    id: f.id, usuario: f.usuario, accion: f.accion, objetivo: f.objetivo, detalle: parseJson(f.detalle), fecha: f.fecha
  })));
}));

// ============================================================
// Fase 3: planificador de viajes, países marcados ("dónde estuve") y clima de cada mes
// ============================================================

// ---------- Planificador de viajes ----------
// Cada viaje es de una cuenta y tiene días; cada día, una lista ordenada de atracciones del catálogo.
// Una atracción se guarda por su país, su ciudad y su nombre (como los favoritos): las coordenadas y la
// foto las saca el front del catálogo, así que si un admin las corrige, el viaje las toma solo.
const MAX_VIAJES = 20;
const MAX_DIAS = 30;
const MAX_ATRACCIONES_POR_DIA = 25;
const ERROR_NOMBRE_VIAJE = 'El viaje necesita un nombre (hasta 80 caracteres).';

/** Deja los días de un viaje solo con los datos esperados, o devuelve null si algo no tiene la forma correcta. */
function limpiarDias(dias) {
  if (!Array.isArray(dias) || dias.length < 1 || dias.length > MAX_DIAS) return null;
  const limpios = [];
  for (const dia of dias) {
    if (!dia || typeof dia !== 'object' || !Array.isArray(dia.atracciones) || dia.atracciones.length > MAX_ATRACCIONES_POR_DIA) return null;
    const atracciones = [];
    for (const a of dia.atracciones) {
      if (!a || !textoCorto(a.paisId, 36) || !textoCorto(a.ciudad, 160) || !textoCorto(a.nombre, 160)) return null;
      atracciones.push({ paisId: a.paisId, ciudad: a.ciudad, nombre: a.nombre });
    }
    limpios.push({ atracciones });
  }
  return limpios;
}

const viajePublico = (f) => ({ id: f.id, nombre: f.nombre, dias: parseJson(f.dias, []), actualizado: f.updated_at });

/**
 * El viaje del pedido, si es de la cuenta de la sesión. Si no, responde 404 y devuelve null: un viaje de otra cuenta
 * responde igual que uno que no existe, así no se confirma que ese id existe.
 */
async function viajePropio(req, res) {
  const [filas] = await pool.query('SELECT * FROM viajes WHERE id = ? AND usuario_id = ?', [req.params.id, req.usuario.id]);
  if (!filas[0]) { res.status(404).json({ error: 'Viaje no encontrado.' }); return null; }
  return filas[0];
}

app.get('/viajes', requiereAuth, h(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM viajes WHERE usuario_id = ? ORDER BY updated_at DESC', [req.usuario.id]);
  return res.json(filas.map(viajePublico));
}));

// Un viaje nuevo arranca con un día vacío.
app.post('/viajes', requiereAuth, h(async (req, res) => {
  const { nombre } = req.body || {};
  if (!textoCorto(nombre, 80)) return res.status(400).json({ error: ERROR_NOMBRE_VIAJE });
  const id = nuevoId();
  // El tope se controla dentro de una transacción que bloquea la fila de la cuenta (FOR UPDATE): si llegan muchos
  // pedidos a la vez, esperan su turno y el conteo nunca se pasa. Antes se contaba y después se insertaba, y con
  // 40 pedidos simultáneos se creaban 23 o 24 viajes.
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [cuenta] = await conexion.query('SELECT id FROM usuarios WHERE id = ? FOR UPDATE', [req.usuario.id]);
    if (!cuenta.length) {
      // La cuenta se borró, pero su sesión todavía era válida.
      await conexion.rollback();
      return res.status(401).json({ error: 'La cuenta ya no existe.' });
    }
    const [[{ n }]] = await conexion.query('SELECT COUNT(*) AS n FROM viajes WHERE usuario_id = ?', [req.usuario.id]);
    if (Number(n) >= MAX_VIAJES) {
      await conexion.rollback();
      return res.status(400).json({ error: `Podés tener hasta ${MAX_VIAJES} viajes.` });
    }
    await conexion.query('INSERT INTO viajes (id, usuario_id, nombre, dias) VALUES (?, ?, ?, ?)',
      [id, req.usuario.id, nombre.trim(), JSON.stringify([{ atracciones: [] }])]);
    await conexion.commit();
  } catch (error) {
    await conexion.rollback().catch(() => undefined);
    throw error;
  } finally {
    conexion.release();
  }
  const [filas] = await pool.query('SELECT * FROM viajes WHERE id = ?', [id]);
  return res.status(201).json(viajePublico(filas[0]));
}));

app.get('/viajes/:id', requiereAuth, h(async (req, res) => {
  const viaje = await viajePropio(req, res);
  if (viaje) return res.json(viajePublico(viaje));
}));

// Cambia el nombre, los días o las dos cosas.
app.patch('/viajes/:id', requiereAuth, h(async (req, res) => {
  const viaje = await viajePropio(req, res);
  if (!viaje) return;
  const { nombre, dias } = req.body || {};
  const cambios = {};
  if (nombre !== undefined) {
    if (!textoCorto(nombre, 80)) return res.status(400).json({ error: ERROR_NOMBRE_VIAJE });
    cambios.nombre = nombre.trim();
  }
  if (dias !== undefined) {
    const limpios = limpiarDias(dias);
    if (!limpios) {
      return res.status(400).json({ error: `Los días no tienen el formato esperado (de 1 a ${MAX_DIAS} días y hasta ${MAX_ATRACCIONES_POR_DIA} atracciones por día).` });
    }
    cambios.dias = JSON.stringify(limpios);
  }
  if (Object.keys(cambios).length === 0) return res.status(400).json({ error: 'No hay cambios para guardar.' });
  const sets = Object.keys(cambios).map(c => `${c} = ?`).join(', ');
  await pool.query(`UPDATE viajes SET ${sets} WHERE id = ?`, [...Object.values(cambios), viaje.id]);
  const [filas] = await pool.query('SELECT * FROM viajes WHERE id = ?', [viaje.id]);
  return res.json(viajePublico(filas[0]));
}));

app.delete('/viajes/:id', requiereAuth, h(async (req, res) => {
  const viaje = await viajePropio(req, res);
  if (!viaje) return;
  await pool.query('DELETE FROM viajes WHERE id = ?', [viaje.id]);
  return res.status(204).end();
}));

// ---------- Países marcados ("dónde estuve") ----------
// Cada cuenta marca países del catálogo como visitados o pendientes. Se identifican por su código (AR, ES...).
const ESTADOS_PAIS = ['visitado', 'pendiente'];
const codigoDe = (texto) => String(texto || '').trim().toUpperCase();

app.get('/mis-paises', requiereAuth, h(async (req, res) => {
  const [filas] = await pool.query('SELECT codigo, estado FROM paises_marcados WHERE usuario_id = ? ORDER BY codigo', [req.usuario.id]);
  return res.json(filas.map(f => ({ codigo: f.codigo, estado: f.estado })));
}));

app.put('/mis-paises/:codigo', requiereAuth, h(async (req, res) => {
  const codigo = codigoDe(req.params.codigo);
  const { estado } = req.body || {};
  if (!ESTADOS_PAIS.includes(estado)) return res.status(400).json({ error: 'El estado tiene que ser "visitado" o "pendiente".' });
  const [paises] = await pool.query('SELECT id FROM paises WHERE codigo = ? AND visible = 1 LIMIT 1', [codigo]);
  if (!paises.length) return res.status(404).json({ error: 'Ese país no está en el catálogo.' });
  try {
    await pool.query('INSERT INTO paises_marcados (usuario_id, codigo, estado) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE estado = ?',
      [req.usuario.id, codigo, estado, estado]);
  } catch (error) {
    if (error?.code === 'ER_NO_REFERENCED_ROW_2') return res.status(401).json({ error: 'La cuenta ya no existe.' });
    throw error;
  }
  return res.json({ codigo, estado });
}));

app.delete('/mis-paises/:codigo', requiereAuth, h(async (req, res) => {
  await pool.query('DELETE FROM paises_marcados WHERE usuario_id = ? AND codigo = ?', [req.usuario.id, codigoDe(req.params.codigo)]);
  return res.status(204).end();
}));

// ---------- Clima de cada mes ("mejor época para viajar") ----------
// Promedios de 10 años (2015 a 2024) del archivo histórico de Open-Meteo, que es gratuito. Se calculan una sola
// vez por ciudad y quedan en la tabla clima_mensual: las siguientes visitas los leen de ahí.
const CLIMA_DESDE = 2015;
const CLIMA_HASTA = 2024;
const URL_ARCHIVO_CLIMA = 'https://archive-api.open-meteo.com/v1/archive';
const URL_BUSCADOR_LUGARES = 'https://geocoding-api.open-meteo.com/v1/search';
// Si llegan dos pedidos de la misma ciudad mientras se calcula, los dos esperan el mismo cálculo.
const calculandoClima = new Map();
// Si el cálculo falla, esa ciudad no se vuelve a pedir afuera durante 10 minutos: si no, cada visita volvía a llamar
// al servicio externo y se podía gastar su cuota.
const fallasClima = new Map();
const ESPERA_TRAS_FALLA_MS = 10 * 60 * 1000;

const promedio = (valores) => (valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null);
const conDecimal = (valor) => (valor === null ? null : Math.round(valor * 10) / 10);

/**
 * Dónde está una ciudad del catálogo: el centro de sus atracciones (que tienen coordenadas cargadas) o, si
 * ninguna tiene, el resultado del buscador de lugares que corresponda a ese país.
 */
async function coordenadasDe(pais, ciudad) {
  const puntos = (ciudad.atracciones || []).map(a => a.ubicacion)
    .filter(u => u && typeof u.latitud === 'number' && typeof u.longitud === 'number' && !(u.latitud === 0 && u.longitud === 0));
  if (puntos.length) {
    const tresDecimales = (valor) => Math.round(valor * 1000) / 1000; // unos 100 metros: alcanza para el clima
    return { latitud: tresDecimales(promedio(puntos.map(p => p.latitud))), longitud: tresDecimales(promedio(puntos.map(p => p.longitud))) };
  }
  const respuesta = await fetch(`${URL_BUSCADOR_LUGARES}?name=${encodeURIComponent(ciudad.nombre)}&count=10&language=es&format=json`, { signal: AbortSignal.timeout(10000) });
  if (!respuesta.ok) return null;
  const lugar = ((await respuesta.json()).results || []).find(r => codigoDe(r.country_code) === codigoDe(pais.codigo));
  return lugar ? { latitud: lugar.latitude, longitud: lugar.longitude } : null;
}

/**
 * Promedios de cada mes a partir de los datos diarios: temperatura máxima y mínima, lluvia total del mes
 * y días con lluvia (1 mm o más). La lluvia y los días se suman por mes de cada año y después se promedian.
 */
function promediosPorMes(diario) {
  const meses = Array.from({ length: 12 }, () => ({ maximas: [], minimas: [], lluvia: new Map(), dias: new Map() }));
  diario.time.forEach((fecha, i) => {
    const [anio, numero] = fecha.split('-').map(Number);
    const mes = meses[numero - 1];
    if (typeof diario.temperature_2m_max[i] === 'number') mes.maximas.push(diario.temperature_2m_max[i]);
    if (typeof diario.temperature_2m_min[i] === 'number') mes.minimas.push(diario.temperature_2m_min[i]);
    const lluvia = diario.precipitation_sum[i];
    if (typeof lluvia === 'number') {
      mes.lluvia.set(anio, (mes.lluvia.get(anio) || 0) + lluvia);
      mes.dias.set(anio, (mes.dias.get(anio) || 0) + (lluvia >= 1 ? 1 : 0));
    }
  });
  return meses.map((mes, i) => ({
    mes: i + 1,
    maxima: conDecimal(promedio(mes.maximas)),
    minima: conDecimal(promedio(mes.minimas)),
    lluvia: Math.round(promedio([...mes.lluvia.values()]) ?? 0),
    diasDeLluvia: Math.round(promedio([...mes.dias.values()]) ?? 0)
  }));
}

/** Pide los 10 años de datos diarios, calcula los promedios y los guarda. */
async function calcularClima(pais, ciudad) {
  const lugar = await coordenadasDe(pais, ciudad);
  if (!lugar) throw new Error(`no se encontró dónde queda ${ciudad.nombre}`);
  const url = `${URL_ARCHIVO_CLIMA}?latitude=${lugar.latitud}&longitude=${lugar.longitud}` +
    `&start_date=${CLIMA_DESDE}-01-01&end_date=${CLIMA_HASTA}-12-31&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!respuesta.ok) throw new Error(`el archivo de clima respondió ${respuesta.status}`);
  const diario = (await respuesta.json()).daily;
  if (!diario?.time?.length) throw new Error('el archivo de clima no devolvió datos');
  const datos = { desde: CLIMA_DESDE, hasta: CLIMA_HASTA, ...lugar, meses: promediosPorMes(diario) };
  const json = JSON.stringify(datos);
  await pool.query('INSERT INTO clima_mensual (pais_id, ciudad, datos) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE datos = ?',
    [pais.id, ciudad.nombre, json, json]);
  return datos;
}

app.get('/clima-mensual', h(async (req, res) => {
  const { paisId, ciudad } = req.query;
  if (!filtroValido(paisId) || !filtroValido(ciudad) || !ciudadYPaisValidos(ciudad, paisId)) {
    return res.status(400).json({ error: 'Faltan la ciudad y el país.' });
  }
  const [guardado] = await pool.query('SELECT datos FROM clima_mensual WHERE pais_id = ? AND ciudad = ?', [paisId, ciudad]);
  if (guardado[0]) return res.json(parseJson(guardado[0].datos));

  // Solo se calcula para ciudades del catálogo: nadie puede hacer que el servidor pida datos de cualquier lugar.
  const [paises] = await pool.query('SELECT * FROM paises WHERE id = ? AND visible = 1 LIMIT 1', [paisId]);
  const pais = paises[0];
  const datosCiudad = pais && (parseJson(pais.ciudades, []) || []).find(c => c.nombre === ciudad);
  if (!datosCiudad) return res.status(404).json({ error: 'Esa ciudad no está en el catálogo.' });

  const clave = `${pais.id}|${datosCiudad.nombre}`;
  const errorClima = 'No se pudo calcular el clima de la ciudad. Probá de nuevo más tarde.';
  if ((fallasClima.get(clave) ?? 0) > Date.now()) return res.status(502).json({ error: errorClima });
  if (!calculandoClima.has(clave)) {
    // Contra el abuso: 30 cálculos nuevos cada 10 minutos por conexión (leer lo ya guardado no cuenta).
    if (await frenarSiPasa(res, `clima:ip:${claveDeIp(req.ip)}`, LIMITES.climaPorIp, LIMITES.ventanaClimaMs,
      'Pediste el clima de muchas ciudades seguidas. Esperá unos minutos.')) return;
    calculandoClima.set(clave, calcularClima(pais, datosCiudad).finally(() => calculandoClima.delete(clave)));
  }
  try {
    return res.json(await calculandoClima.get(clave));
  } catch (error) {
    console.error(`No se pudo calcular el clima de ${clave}:`, error.message);
    fallasClima.set(clave, Date.now() + ESPERA_TRAS_FALLA_MS);
    return res.status(502).json({ error: errorClima });
  }
}));

// ---------- Datos verificados del país (REST Countries) ----------
// La clave de REST Countries queda solo en el servidor (variable RESTCOUNTRIES_KEY del .env): en el front la veía
// cualquiera en el navegador. El servidor pide los datos solo para los países del catálogo, con sus limítrofes, y
// los guarda un día en memoria; si falla, no vuelve a pedir ese país durante 10 minutos.
const URL_REST_COUNTRIES = 'https://api.restcountries.com/countries/v5';
const CAMPOS_PAIS = [
  'flag.url_png', 'flag.description', 'capitals.name', 'population', 'region', 'subregion', 'area.kilometers',
  'languages.name', 'currencies.name', 'timezones', 'borders', 'cars.driving_side', 'calling_codes', 'tlds',
  'units.measurement_system', 'date.start_of_week', 'memberships.schengen', 'memberships.eurozone', 'memberships.eu'
].join(',');
const VIDA_INFO_PAIS_MS = 24 * 60 * 60 * 1000;
const infoPaises = new Map();

/** Un pedido a REST Countries con la clave del servidor. Devuelve el primer objeto de la respuesta. */
async function pedirRestCountries(ruta) {
  const respuesta = await fetch(`${URL_REST_COUNTRIES}${ruta}`, {
    headers: { Authorization: `Bearer ${process.env.RESTCOUNTRIES_KEY}` },
    signal: AbortSignal.timeout(10000)
  });
  if (!respuesta.ok) throw new Error(`REST Countries respondió ${respuesta.status}`);
  const json = await respuesta.json();
  const objeto = json?.data?.objects?.[0];
  if (json?.success === false || !objeto) throw new Error('REST Countries no devolvió el país');
  return objeto;
}

/** Los datos de un país y los nombres de sus limítrofes en español e inglés. */
async function buscarInfoPais(codigo) {
  const pais = await descargas.restCountries(`/codes.alpha_2/${codigo}?response_fields=${CAMPOS_PAIS}`);
  const codigos = (Array.isArray(pais.borders) ? pais.borders : []).filter(c => /^[A-Z]{3}$/.test(c)).slice(0, 20);
  const limitrofes = await Promise.all(codigos.map(async (c) => {
    try {
      const l = await descargas.restCountries(`/codes.alpha_3/${c}?response_fields=names.common,names.translations.spa.common`);
      return { codigo: c, es: l.names?.translations?.spa?.common ?? l.names?.common ?? c, en: l.names?.common ?? c };
    } catch {
      return { codigo: c, es: c, en: c };
    }
  }));
  return { pais, limitrofes };
}

app.get('/info-pais/:codigo', h(async (req, res) => {
  const codigo = codigoDe(req.params.codigo);
  if (!/^[A-Z]{2}$/.test(codigo)) return res.status(400).json({ error: 'El código del país tiene que tener dos letras.' });
  if (!process.env.RESTCOUNTRIES_KEY) return res.status(503).json({ error: 'Los datos verificados del país no están disponibles por ahora.' });
  const [paises] = await pool.query('SELECT id FROM paises WHERE codigo = ? AND visible = 1 LIMIT 1', [codigo]);
  if (!paises.length) return res.status(404).json({ error: 'Ese país no está en el catálogo.' });
  const ahora = Date.now();
  let guardado = infoPaises.get(codigo);
  if (!guardado || guardado.vence <= ahora) {
    guardado = { vence: ahora + VIDA_INFO_PAIS_MS, promesa: buscarInfoPais(codigo) };
    const este = guardado;
    este.promesa.catch(() => { este.vence = Date.now() + ESPERA_TRAS_FALLA_MS; });
    infoPaises.set(codigo, guardado);
  }
  try {
    return res.json(await guardado.promesa);
  } catch (error) {
    console.error(`No se pudieron traer los datos de ${codigo}:`, error.message);
    return res.status(502).json({ error: 'No se pudieron traer los datos verificados del país.' });
  }
}));

// ---------- Salud y errores ----------
app.get('/health', (req, res) => res.json({ ok: true }));

// Una dirección que no existe responde en JSON, como el resto de la API (antes salía la página HTML de Express).
app.use((req, res) => res.status(404).json({ error: 'No existe esa dirección en la API.' }));

app.use((err, req, res, next) => {
  // JSON mal formado o demasiado grande: es un error del pedido, no del servidor.
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'El cuerpo del pedido no es un JSON válido.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'El pedido es demasiado grande.' });
  // Otros errores del pedido que detecta Express, como una dirección mal codificada (/comentarios/%zz).
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'El pedido no es válido.' });
  console.error('Error no controlado:', err);
  res.status(500).json({ error: 'Error interno del servidor.' });
});

// Con "node db/server.js" arranca el servidor. Los tests importan este archivo para usar la app sin
// arrancarla ni conectarse a la base (ver db/test/server.test.js).
if (require.main === module) {
  // Antes de aceptar pedidos se asegura que la base tenga lo que necesita el panel de administración.
  asegurarEsquema(pool)
    .then(() => {
      // Borra los contadores de intentos y las sesiones vencidas para que las tablas no crezcan sin fin.
      setInterval(() => {
        pool.query('DELETE FROM limites WHERE vence < ?', [new Date()])
          .catch(error => console.error('No se pudieron borrar los contadores vencidos:', error.message));
        pool.query('DELETE FROM sesiones WHERE vence < ?', [new Date()])
          .catch(error => console.error('No se pudieron borrar las sesiones vencidas:', error.message));
      }, VENTANA_MS).unref();
      app.listen(PORT, HOST, () => {
        console.log(`Backend de deRuta corriendo en http://${HOST}:${PORT}`);
        console.log(`Orígenes permitidos: ${ORIGENES_PERMITIDOS.join(', ')}${ACEPTA_LOCALES ? ' (y la app local en cualquier puerto)' : ''}`);
      });
    })
    .catch(error => {
      console.error('No se pudo preparar la base de datos:', error.message);
      process.exit(1);
    });
}

module.exports = {
  app,
  pool,
  // Funciones que no dependen de la base ni de la red: se exportan para los tests unitarios.
  internas: {
    normalizar, parseJson, validarPassword, validarUsername, emailValido, validarMensaje, ciudadYPaisValidos,
    filtroValido, limpiarListasFavs, leerCookies, leerToken, campoDuplicado, puntajeValido, textoOpcional,
    urlSegura, objetoSimple, visaValida, enValido, validarCiudades, ultimosMeses, datosSesion, usuarioPublico,
    comentarioPublico, valoracionPublica, paisPublico, segundosDeBloqueo, claveDeIp, redIpv6, resumen, paginaDe,
    escaparLike, elegirOpciones, nombreParaJuego, variarBandera, crc32, preguntaPublica, limpiarPartidas, partidas, MAX_FALLOS, MAX_FALLOS_CUENTA,
    VENTANA_MS, MAX_MENSAJES, VENTANA_MENSAJES_MS, MAX_PARTIDAS, VIDA_PARTIDA_MS, MAX_COMENTARIO,
    MAX_MENSAJE_CONTACTO, COOKIE_NOMBRE, LIMITES, descargas, banderasEmbebidas, infoPaises, fallasClima
  }
};
