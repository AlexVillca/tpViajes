// ============================================================
// Tests de arranque: corren db/server.js y db/hacer-admin.js como procesos de verdad (como cuando se
// publican) y revisan que se nieguen a arrancar si falta configuración o la base no responde.
// Corren en una carpeta temporal para no leer el .env de quien corre los tests.
// ============================================================
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVIDOR = path.join(__dirname, '..', 'server.js');
const HACER_ADMIN = path.join(__dirname, '..', 'hacer-admin.js');
const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'tpviajes-arranque-'));
after(() => fs.rmSync(carpeta, { recursive: true, force: true }));

const SECRETO = 'secreto-de-prueba-para-el-arranque-' + 'x'.repeat(30);
// Una base que no existe: nadie escucha en el puerto 1 de la propia máquina.
const BASE_INACCESIBLE = { DB_HOST: '127.0.0.1', DB_PORT: '1', DB_USER: 'nadie', DB_PASSWORD: 'nada', DB_NAME: 'nada' };

/** Corre un script de Node con estas variables de entorno y devuelve el código de salida y lo que escribió. */
function correr(args, variables = {}, tiempoMaximo = 30000) {
  const entorno = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(JWT_SECRET|DB_|FRONTEND_URL|COOKIE_|PORT|HOST)/.test(k)));
  return new Promise((resolver, rechazar) => {
    const hijo = spawn(process.execPath, args, { cwd: carpeta, env: { ...entorno, ...variables } });
    let salida = '';
    hijo.stdout.on('data', d => { salida += d; });
    hijo.stderr.on('data', d => { salida += d; });
    const reloj = setTimeout(() => { hijo.kill(); rechazar(new Error(`No terminó en ${tiempoMaximo} ms. Salida: ${salida}`)); }, tiempoMaximo);
    hijo.on('close', codigo => { clearTimeout(reloj); resolver({ codigo, salida }); });
  });
}

test('sin JWT_SECRET el servidor no arranca y explica cómo generar uno', async () => {
  const r = await correr([SERVIDOR], BASE_INACCESIBLE);
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /Falta JWT_SECRET/);
  assert.match(r.salida, /randomBytes/);
});

test('con el secreto de ejemplo del .env.example tampoco arranca', async () => {
  const r = await correr([SERVIDOR], { ...BASE_INACCESIBLE, JWT_SECRET: 'cambiar_por_un_secreto_largo_y_aleatorio' });
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /Falta JWT_SECRET/);
});

test('con un secreto corto avisa que conviene uno más largo', async () => {
  const r = await correr([SERVIDOR], { ...BASE_INACCESIBLE, JWT_SECRET: 'corto-pero-propio' });
  assert.match(r.salida, /menos de 32 caracteres/);
});

test('si la base no responde, no se queda prendido a medias: sale con error', async () => {
  const r = await correr([SERVIDOR], { ...BASE_INACCESIBLE, JWT_SECRET: SECRETO });
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /No se pudo preparar la base de datos/);
});

test('importar el servidor (como hacen los tests) no lo pone a escuchar ni se conecta a la base', async () => {
  const codigo = `require(${JSON.stringify(SERVIDOR)}); console.log('cargado sin arrancar');`;
  const r = await correr(['-e', codigo], { ...BASE_INACCESIBLE, JWT_SECRET: SECRETO }, 10000);
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /cargado sin arrancar/);
  assert.doesNotMatch(r.salida, /corriendo en/);
});

test('hacer-admin.js sin la cuenta muestra cómo se usa', async () => {
  const r = await correr([HACER_ADMIN], BASE_INACCESIBLE);
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /Uso: node db\/hacer-admin\.js <usuario o email>/);
});

test('hacer-admin.js sin base disponible avisa que no pudo cambiar el rol', async () => {
  const r = await correr([HACER_ADMIN, 'admin'], BASE_INACCESIBLE);
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /No se pudo cambiar el rol/);
});
