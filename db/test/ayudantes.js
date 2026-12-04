// ============================================================
// Ayudantes compartidos por los tests del backend (node:test).
// Cada archivo de tests corre en su propio proceso, así que cada uno levanta su propia copia de la app.
// ============================================================
const { once } = require('node:events');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

// La configuración se fija acá, antes de cargar el servidor, para que los tests den lo mismo en
// cualquier máquina: no dependen de un .env ni de variables del sistema (dotenv no pisa las que ya están).
process.env.JWT_SECRET = 'secreto-solo-para-los-tests-' + 'x'.repeat(40);
process.env.FRONTEND_URL = process.env.TEST_FRONTEND_URL || 'http://localhost:4200,http://127.0.0.1:4200';
process.env.COOKIE_CROSS_SITE = process.env.TEST_COOKIE_CROSS_SITE || 'false';

const { app, pool, internas } = require('../server');
const { BaseEnMemoria } = require('./base-en-memoria');

// Los topes contra el abuso se suben: varios tests registran muchas cuentas, empiezan muchas partidas o publican
// mucho desde la misma IP. Los tests de cada tope lo bajan a mano (con conTope) y después lo devuelven.
// El tiempo mínimo para contestar una bandera va en cero: los tests contestan apenas llega la pregunta.
const TOPES_DE_LOS_TESTS = { registrosPorIp: 1000, partidasPorIp: 1000, publicacionesPorCuenta: 1000, climaPorIp: 1000, respuestaMinimaMs: 0 };
Object.assign(internas.LIMITES, TOPES_DE_LOS_TESTS);

/** Corre la prueba con un tope más bajo y después vuelve al de los tests. */
async function conTope(nombre, valor, prueba) {
  internas.LIMITES[nombre] = valor;
  try { return await prueba(); } finally { internas.LIMITES[nombre] = TOPES_DE_LOS_TESTS[nombre]; }
}

// Sin red en los tests: las banderas del juego y REST Countries se simulan. La bandera "embebida" lleva la dirección
// original en base64, así un test puede comprobar de qué país es sin que se vea en el texto.
internas.descargas.bandera = async (url) => `data:image/svg+xml;base64,${Buffer.from(url).toString('base64')}`;
internas.descargas.restCountries = async () => { throw new Error('sin red en los tests'); };

const ORIGEN_PERMITIDO = 'http://localhost:4200';
let servidor;
let direccion;

/** Levanta la app en un puerto libre de la propia máquina. */
async function levantar() {
  servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  direccion = `http://127.0.0.1:${servidor.address().port}`;
}

async function apagar() {
  await new Promise(listo => servidor.close(listo));
  await pool.end();
}

/** Base en memoria nueva, conectada al pool del servidor. */
let baseActual = null;
function baseNueva() {
  internas.partidas.clear();
  internas.banderasEmbebidas.clear();
  internas.infoPaises.clear();
  internas.fallasClima.clear();
  baseActual = new BaseEnMemoria().conectar(pool);
  return baseActual;
}

/**
 * Hace un pedido a la app. Opciones: cuerpo (se manda como JSON), crudo (texto tal cual), token (Bearer),
 * cookie, origen (encabezado Origin) y encabezados extra. Devuelve el estado, el cuerpo y los encabezados.
 */
async function pedir(metodo, ruta, { cuerpo, crudo, token, cookie, origen, encabezados = {} } = {}) {
  const headers = { ...encabezados };
  if ((cuerpo !== undefined || crudo !== undefined) && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (origen) headers.Origin = origen;
  const respuesta = await fetch(direccion + ruta, {
    method: metodo, headers, body: crudo ?? (cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined)
  });
  const texto = await respuesta.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = texto; }
  return { status: respuesta.status, cuerpo: json, headers: respuesta.headers };
}

/**
 * Token de sesión como el que firma el servidor al iniciar sesión: con su id (jti) y la sesión anotada en la base
 * de la prueba, porque el servidor solo acepta tokens cuya sesión sigue abierta.
 */
function tokenDe(usuario, opciones = {}) {
  const datos = { id: usuario.id, username: usuario.username, email: usuario.email, rol: usuario.rol ?? 'usuario' };
  const jti = crypto.randomUUID();
  baseActual?.tablas.sesiones.push({ id: jti, usuario_id: usuario.id, vence: new Date(Date.now() + 60 * 60 * 1000) });
  return jwt.sign(datos, process.env.JWT_SECRET, { expiresIn: '1h', jwtid: jti, ...opciones });
}

/** La cookie de sesión que devolvió un login, lista para mandarla en el próximo pedido. */
const cookieDe = (respuesta) => (respuesta.headers.get('set-cookie') || '').split(';')[0];

module.exports = { app, pool, internas, levantar, apagar, baseNueva, pedir, tokenDe, cookieDe, conTope, ORIGEN_PERMITIDO };
