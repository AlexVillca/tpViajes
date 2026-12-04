// ============================================================
// Seguridad con la configuración de producción: front y API en dominios distintos
// (COOKIE_CROSS_SITE=true y FRONTEND_URL con el dominio del front). Va en un archivo aparte porque
// esa configuración se lee una sola vez, al cargar el servidor.
// ============================================================
process.env.TEST_COOKIE_CROSS_SITE = 'true';
process.env.TEST_FRONTEND_URL = 'https://front.ejemplo.com/';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { levantar, apagar, baseNueva, pedir } = require('./ayudantes');

before(async () => {
  await levantar();
  baseNueva().agregarUsuario({ username: 'anabel', email: 'ana@mail.com', password: 'clave-de-ana' });
});
after(apagar);

test('la cookie de sesión es Secure y SameSite=None, para que el navegador la mande entre los dos dominios solo por https', async () => {
  const r = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=None/);
  assert.match(cookie, /HttpOnly/);
});

test('la cookie va particionada (Partitioned): así Safari y Chrome con las cookies de terceros bloqueadas la guardan igual (informe de evaluación del 03/12/2026)', async () => {
  const r = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
  assert.match(r.headers.get('set-cookie'), /Partitioned/);
  const salir = await pedir('POST', '/logout');
  assert.match(salir.headers.get('set-cookie'), /Partitioned/, 'para borrarla hay que nombrarla igual, con la partición');
});

test('CORS acepta solo el dominio del front configurado (la barra final del .env no importa)', async () => {
  const front = await pedir('GET', '/health', { origen: 'https://front.ejemplo.com' });
  assert.equal(front.headers.get('access-control-allow-origin'), 'https://front.ejemplo.com');
  for (const origen of ['http://localhost:4200', 'http://localhost:4201', 'http://127.0.0.1:3000']) {
    const local = await pedir('GET', '/health', { origen });
    assert.equal(local.headers.get('access-control-allow-origin'), null, `en producción no se acepta el front local (${origen})`);
  }
});

test('desde otro dominio no se pueden cambiar datos', async () => {
  const r = await pedir('POST', '/login', { origen: 'http://localhost:4200', cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
  assert.equal(r.status, 403);
});
