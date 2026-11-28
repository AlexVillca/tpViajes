// ============================================================
// Tests del formulario de contacto (POST /contacto): validación, límite contra el spam por IP y
// protección contra pedidos desde otro sitio. Usan la base en memoria (db/test/base-en-memoria.js).
// ============================================================
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { levantar, apagar, baseNueva, pedir, internas, ORIGEN_PERMITIDO } = require('./ayudantes');

let base;
const valido = { nombre: 'Lucía Pérez', email: 'lucia@mail.com', mensaje: 'Quería saber si van a sumar más países.' };
// Los tests se conectan desde la propia máquina, así que la API cree el X-Forwarded-For (como con el proxy).
const enviarDesde = (ip, cuerpo = valido) => pedir('POST', '/contacto', { cuerpo, encabezados: { 'X-Forwarded-For': ip } });

before(levantar);
after(apagar);
beforeEach(() => { base = baseNueva(); });

describe('mensajes', () => {
  test('guarda el mensaje sin los espacios de los costados y no pide sesión', async () => {
    const r = await pedir('POST', '/contacto', { cuerpo: { nombre: '  Lucía Pérez ', email: ' lucia@mail.com ', mensaje: `  ${valido.mensaje}  ` } });
    assert.equal(r.status, 201);
    assert.deepEqual(r.cuerpo, { ok: true });
    const [guardado] = base.tablas.mensajes_contacto;
    assert.deepEqual([guardado.nombre, guardado.email, guardado.mensaje], [valido.nombre, valido.email, valido.mensaje]);
  });

  test('rechaza cada dato inválido con un mensaje que dice cuál es, y no guarda nada', async () => {
    const casos = [
      [{ nombre: 'Lu' }, 'El nombre tiene que tener entre 3 y 80 caracteres.'],
      [{ nombre: 'x'.repeat(81) }, 'El nombre tiene que tener entre 3 y 80 caracteres.'],
      [{ nombre: ['Lucía'] }, 'El nombre tiene que tener entre 3 y 80 caracteres.'],
      [{ email: 'no-es-un-email' }, 'El email no es válido.'],
      [{ email: 5 }, 'El email no es válido.'],
      [{ mensaje: 'Hola' }, `El mensaje tiene que tener entre 10 y ${internas.MAX_MENSAJE_CONTACTO} caracteres.`],
      [{ mensaje: 'x'.repeat(internas.MAX_MENSAJE_CONTACTO + 1) }, `El mensaje tiene que tener entre 10 y ${internas.MAX_MENSAJE_CONTACTO} caracteres.`],
      [{ mensaje: { texto: 'un objeto' } }, `El mensaje tiene que tener entre 10 y ${internas.MAX_MENSAJE_CONTACTO} caracteres.`]
    ];
    for (const [cambio, error] of casos) {
      const r = await pedir('POST', '/contacto', { cuerpo: { ...valido, ...cambio } });
      assert.equal(r.status, 400, JSON.stringify(cambio).slice(0, 60));
      assert.equal(r.cuerpo.error, error);
    }
    assert.equal(base.tablas.mensajes_contacto.length, 0);
  });

  test('un sitio de otro origen no puede mandar mensajes (CSRF)', async () => {
    assert.equal((await pedir('POST', '/contacto', { cuerpo: valido, origen: 'https://otro-sitio.ejemplo' })).status, 403);
    assert.equal((await pedir('POST', '/contacto', { cuerpo: valido, origen: ORIGEN_PERMITIDO })).status, 201);
    assert.equal(base.tablas.mensajes_contacto.length, 1);
  });
});

describe('límite contra el spam', () => {
  test(`desde una IP entran ${internas.MAX_MENSAJES} mensajes por hora; el siguiente se frena y otra IP sigue pudiendo`, async () => {
    for (let i = 0; i < internas.MAX_MENSAJES; i++) assert.equal((await enviarDesde('203.0.113.5')).status, 201);
    const frenado = await enviarDesde('203.0.113.5');
    assert.equal(frenado.status, 429);
    assert.equal(frenado.cuerpo.error, 'Mandaste muchos mensajes seguidos. Probá de nuevo más tarde.');
    const espera = Number(frenado.headers.get('retry-after'));
    assert.ok(espera > 0 && espera <= internas.VENTANA_MENSAJES_MS / 1000, `Retry-After: ${espera}`);
    assert.equal((await enviarDesde('198.51.100.7')).status, 201);
    assert.equal(base.tablas.mensajes_contacto.length, internas.MAX_MENSAJES + 1);
  });

  test('pasada la hora, la IP vuelve a poder mandar', async () => {
    for (let i = 0; i < internas.MAX_MENSAJES; i++) await enviarDesde('203.0.113.5');
    assert.equal((await enviarDesde('203.0.113.5')).status, 429);
    for (const contador of base.tablas.limites) contador.vence = new Date(Date.now() - 1000);
    assert.equal((await enviarDesde('203.0.113.5')).status, 201);
  });

  test('los mensajes inválidos no gastan el cupo', async () => {
    for (let i = 0; i < internas.MAX_MENSAJES + 3; i++) await enviarDesde('203.0.113.5', { ...valido, email: 'malo' });
    assert.equal((await enviarDesde('203.0.113.5')).status, 201);
  });

  test('la IP no se guarda tal cual', async () => {
    await enviarDesde('203.0.113.88');
    assert.equal(base.tablas.limites.length, 1);
    assert.ok(!JSON.stringify(base.tablas.limites).includes('203.0.113.88'));
  });
});
