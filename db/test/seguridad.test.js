// ============================================================
// Tests de seguridad: cada uno intenta un ataque concreto y comprueba que la API lo frena.
// Tokens falsificados o vencidos, cambio de rol, campos de más en el pedido, datos sensibles en las
// respuestas, cookies, CORS, pedidos desde otro sitio (CSRF), inyección SQL y límite de intentos.
// ============================================================
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { levantar, apagar, baseNueva, pedir, tokenDe, cookieDe, internas, ORIGEN_PERMITIDO } = require('./ayudantes');

let base;
let ana;
let beto;
let admin;

before(levantar);
after(apagar);
beforeEach(() => {
  base = baseNueva();
  ana = base.agregarUsuario({ username: 'anabel', email: 'ana@mail.com', password: 'clave-de-ana' });
  beto = base.agregarUsuario({ username: 'beto', email: 'beto@mail.com', password: 'clave-de-beto' });
  admin = base.agregarUsuario({ username: 'admin', email: 'admin@mail.com', rol: 'admin' });
  base.agregarPais({ id: 'ar', nombre: 'Argentina', codigo: 'AR', ciudades: [{ nombre: 'Córdoba' }, { nombre: 'Rosario' }] });
});

describe('tokens de sesión', () => {
  const datosDeAna = () => ({ id: ana.id, username: 'anabel', email: 'ana@mail.com', rol: 'usuario' });

  test('un token firmado con otro secreto no sirve', async () => {
    const falso = jwt.sign(datosDeAna(), 'otro-secreto-que-no-es-el-del-servidor');
    assert.equal((await pedir('GET', `/usuarios/${ana.id}`, { token: falso })).status, 401);
  });

  test('un token vencido no sirve', async () => {
    const vencido = tokenDe(ana, { expiresIn: -10 });
    const r = await pedir('GET', `/usuarios/${ana.id}`, { token: vencido });
    assert.equal(r.status, 401);
    assert.equal(r.cuerpo.error, 'Token inválido o expirado.');
  });

  test('un token sin firma (algoritmo "none") no sirve', async () => {
    const sinFirma = jwt.sign(datosDeAna(), null, { algorithm: 'none' });
    assert.equal((await pedir('GET', `/usuarios/${ana.id}`, { token: sinFirma })).status, 401);
  });

  test('cambiar los datos de un token válido invalida la firma', async () => {
    const [cabecera, , firma] = tokenDe(ana).split('.');
    const datosCambiados = Buffer.from(JSON.stringify({ ...datosDeAna(), id: beto.id })).toString('base64url');
    assert.equal((await pedir('GET', `/usuarios/${beto.id}`, { token: `${cabecera}.${datosCambiados}.${firma}` })).status, 401);
  });
});

describe('roles y permisos', () => {
  test('un token que dice "admin" no abre el panel si en la base la cuenta es usuario común', async () => {
    const falsoAdmin = tokenDe({ ...ana, rol: 'admin' });
    assert.equal((await pedir('GET', '/admin/resumen', { token: falsoAdmin })).status, 403);
  });

  test('nadie puede elegir su rol al registrarse', async () => {
    const r = await pedir('POST', '/usuarios', { cuerpo: { username: 'intrusa', email: 'intrusa@mail.com', password: 'clave-segura', rol: 'admin' } });
    assert.equal(r.status, 201);
    assert.equal(base.tablas.usuarios.find(u => u.username === 'intrusa').rol, 'usuario');
  });

  test('ni cambiarlo editando su cuenta o su perfil', async () => {
    await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { rol: 'admin', mejorPuntaje: 5 } });
    await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { rol: 'admin' } });
    assert.equal(base.tablas.usuarios.find(u => u.id === ana.id).rol, 'usuario');
  });

  test('un "__proto__" en el pedido no le agrega permisos a nadie', async () => {
    const crudo = '{"username":"proto","email":"proto@mail.com","password":"clave-segura","__proto__":{"rol":"admin"}}';
    assert.equal((await pedir('POST', '/usuarios', { crudo })).status, 201);
    const creada = base.tablas.usuarios.find(u => u.username === 'proto');
    assert.equal(creada.rol, 'usuario');
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'proto', password: 'clave-segura' } });
    assert.equal(login.cuerpo.user.rol, 'usuario');
    assert.equal({}.rol, undefined, 'no se contaminó el prototipo de los objetos');
  });

  test('no se puede comentar ni valorar en nombre de otra persona', async () => {
    await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Hola', ciudad: 'Córdoba', paisId: 'ar', usuarioId: beto.id } });
    await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 5, usuarioId: beto.id } });
    assert.equal(base.tablas.comentarios[0].usuario_id, ana.id);
    assert.equal(base.tablas.valoraciones[0].usuario_id, ana.id);
  });
});

describe('datos sensibles en las respuestas', () => {
  const HASH_BCRYPT = /\$2[aby]\$\d\d\$/;

  test('ninguna respuesta incluye la contraseña ni su hash', async () => {
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const respuestas = [
      await pedir('POST', '/usuarios', { cuerpo: { username: 'nueva', email: 'nueva@mail.com', password: 'clave-segura' } }),
      login,
      await pedir('GET', '/sesion', { cookie: cookieDe(login) }),
      await pedir('GET', `/usuarios/${ana.id}`, { token: tokenDe(ana) }),
      await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { username: 'anabela' } }),
      await pedir('GET', '/ranking'),
      await pedir('GET', '/admin/usuarios', { token: tokenDe(admin) })
    ];
    for (const r of respuestas) {
      const texto = JSON.stringify(r.cuerpo);
      assert.doesNotMatch(texto, /"password"/);
      assert.doesNotMatch(texto, HASH_BCRYPT);
    }
  });

  test('las rutas públicas no muestran emails', async () => {
    base.tablas.usuarios.find(u => u.id === ana.id).mejor_puntaje = 10;
    base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Hola' });
    for (const ruta of ['/ranking', `/comentarios?paisId=ar&ciudad=${encodeURIComponent('Córdoba')}`, '/valoraciones', '/paises']) {
      assert.doesNotMatch(JSON.stringify((await pedir('GET', ruta)).cuerpo), /@mail\.com/, ruta);
    }
  });

  test('las respuestas son JSON, nunca HTML: un "<script>" guardado no se ejecuta al pedirlo', async () => {
    await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: '<script>alert(1)</script>', ciudad: 'Córdoba', paisId: 'ar' } });
    const r = await pedir('GET', `/comentarios?paisId=ar&ciudad=${encodeURIComponent('Córdoba')}`);
    assert.match(r.headers.get('content-type'), /^application\/json/);
    assert.equal(r.cuerpo[0].mensaje, '<script>alert(1)</script>', 'se guarda como texto; el front lo muestra escapado');
  });

  test('el servidor no anuncia con qué está hecho (sin X-Powered-By)', async () => {
    assert.equal((await pedir('GET', '/health')).headers.get('x-powered-by'), null);
  });

  test('todas las respuestas traen las cabeceras de seguridad, también los errores (informe de evaluación del 03/12/2026)', async () => {
    for (const [metodo, ruta] of [['GET', '/health'], ['GET', '/no-existe'], ['POST', '/login']]) {
      const h = (await pedir(metodo, ruta, metodo === 'POST' ? { cuerpo: {} } : {})).headers;
      assert.equal(h.get('x-content-type-options'), 'nosniff', ruta);
      assert.equal(h.get('x-frame-options'), 'DENY', ruta);
      assert.equal(h.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'", ruta);
      assert.equal(h.get('referrer-policy'), 'no-referrer', ruta);
      assert.match(h.get('strict-transport-security'), /^max-age=\d+/, ruta);
    }
  });
});

describe('cookie de sesión', () => {
  test('es httpOnly, SameSite=Lax, para todo el sitio y dura 7 días', async () => {
    const r = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const cookie = r.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/, 'el JavaScript de la página no la puede leer');
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /Max-Age=604800/);
    assert.doesNotMatch(cookie, /Secure/, 'en desarrollo (http) no puede ser Secure; en producción sí, ver seguridad-produccion.test.js');
  });
});

describe('CORS y pedidos desde otros sitios (CSRF)', () => {
  test('el front permitido recibe permiso de CORS con credenciales', async () => {
    const r = await pedir('GET', '/paises', { origen: ORIGEN_PERMITIDO });
    assert.equal(r.headers.get('access-control-allow-origin'), ORIGEN_PERMITIDO);
    assert.equal(r.headers.get('access-control-allow-credentials'), 'true');
  });

  test('otro sitio no recibe permiso de CORS: el navegador no le deja leer la respuesta', async () => {
    const r = await pedir('GET', '/paises', { origen: 'https://sitio-malicioso.example' });
    assert.equal(r.headers.get('access-control-allow-origin'), null);
  });

  test('en desarrollo, la app local en otro puerto también puede usar la API (informe de evaluación del 03/12/2026)', async () => {
    for (const origen of ['http://localhost:4201', 'http://127.0.0.1:8080', 'http://localhost']) {
      assert.equal((await pedir('GET', '/paises', { origen })).headers.get('access-control-allow-origin'), origen, origen);
    }
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const r = await pedir('POST', '/comentarios', { cookie: cookieDe(login), origen: 'http://localhost:4201', cuerpo: { mensaje: 'Desde otro puerto', ciudad: 'Córdoba', paisId: 'ar' } });
    assert.equal(r.status, 201);
  });

  test('un dominio que solo empieza o termina parecido a localhost no pasa por local', async () => {
    for (const origen of ['http://localhost.sitio-malicioso.example', 'http://localhost:4200.sitio-malicioso.example', 'https://localhost:4200', 'http://mi-localhost:4200']) {
      assert.equal((await pedir('GET', '/paises', { origen })).headers.get('access-control-allow-origin'), null, origen);
    }
  });

  test('la consulta previa (OPTIONS) del front permitido se responde con los métodos aceptados', async () => {
    const r = await pedir('OPTIONS', '/comentarios', { origen: ORIGEN_PERMITIDO, encabezados: { 'Access-Control-Request-Method': 'POST' } });
    assert.equal(r.status, 204);
    assert.match(r.headers.get('access-control-allow-methods'), /POST/);
  });

  test('un pedido que cambia datos desde otro sitio se rechaza aunque traiga la cookie de sesión', async () => {
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const r = await pedir('POST', '/comentarios', {
      cookie: cookieDe(login), origen: 'https://sitio-malicioso.example', cuerpo: { mensaje: 'Spam', ciudad: 'Córdoba', paisId: 'ar' }
    });
    assert.equal(r.status, 403);
    assert.equal(r.cuerpo.error, 'Origen no permitido.');
    assert.equal(base.tablas.comentarios.length, 0);
  });

  test('desde el front permitido o sin Origin (como curl) sí se pueden cambiar datos', async () => {
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const desdeElFront = await pedir('POST', '/comentarios', { cookie: cookieDe(login), origen: ORIGEN_PERMITIDO, cuerpo: { mensaje: 'Desde el front', ciudad: 'Córdoba', paisId: 'ar' } });
    const sinOrigin = await pedir('POST', '/comentarios', { cookie: cookieDe(login), cuerpo: { mensaje: 'Sin Origin', ciudad: 'Rosario', paisId: 'ar' } }); // otra ciudad: solo se permite un comentario por ciudad
    assert.equal(desdeElFront.status, 201);
    assert.equal(sinOrigin.status, 201);
  });
});

describe('inyección SQL', () => {
  const ATAQUES = ["' OR '1'='1", "anabel' -- ", "x'; DROP TABLE usuarios; --", '" OR ""="'];

  test('los textos con SQL viajan como datos (parámetros "?") y nunca dentro de la consulta', async () => {
    for (const ataque of ATAQUES) {
      assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: ataque, password: ataque } })).status, 401);
      assert.equal((await pedir('GET', `/comentarios?ciudad=${encodeURIComponent(ataque)}&paisId=${encodeURIComponent(ataque)}`)).status, 200);
      await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: ataque, ciudad: 'Córdoba', paisId: 'ar' } });
      await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: ataque, paisId: 'ar', puntaje: 3 } });
      await pedir('PATCH', '/perfil', { token: tokenDe(beto), cuerpo: { email: ataque } });
    }
    for (const { sql } of base.consultas) {
      for (const ataque of ATAQUES) assert.ok(!sql.includes(ataque.trim()), `la consulta no tiene el texto del ataque: ${sql}`);
    }
    assert.ok(base.consultas.some(({ params }) => params.includes("' OR '1'='1")), 'el ataque llegó como parámetro');
    assert.equal(base.tablas.usuarios.length, 3, 'no se borró ni se creó ninguna cuenta');
  });
});

describe('límite de intentos de login', () => {
  test(`al fallo número ${internas.MAX_FALLOS} la cuenta queda frenada y la respuesta dice cuánto esperar`, async () => {
    for (let i = 0; i < internas.MAX_FALLOS; i++) {
      assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'mala' } })).status, 401);
    }
    const frenado = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    assert.equal(frenado.status, 429);
    const espera = Number(frenado.headers.get('retry-after'));
    assert.ok(espera > 0 && espera <= 15 * 60, `Retry-After: ${espera} segundos`);
  });

  test('entrar bien antes del límite borra los fallos anteriores', async () => {
    for (let i = 0; i < internas.MAX_FALLOS - 1; i++) await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'mala' } });
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } })).status, 200);
    for (let i = 0; i < internas.MAX_FALLOS - 1; i++) await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'mala' } });
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } })).status, 200, 'el contador había vuelto a cero');
  });

  test('pasados los 15 minutos la cuenta vuelve a poder entrar', async () => {
    for (let i = 0; i < internas.MAX_FALLOS; i++) await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'mala' } });
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } })).status, 429);
    for (const contador of base.tablas.limites) contador.vence = new Date(Date.now() - 1000); // como si hubieran pasado 15 minutos
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } })).status, 200);
  });

  // Los tests se conectan desde la propia máquina, así que la API cree el X-Forwarded-For, como
  // con el proxy de producción: sirve para simular visitantes con IP distintas.
  const desde = (ip) => ({ 'X-Forwarded-For': ip });
  const entrarDesde = (ip, password) => pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password }, encabezados: desde(ip) });

  test('quien se equivoca desde una IP se frena a sí mismo: el dueño sigue entrando desde la suya', async () => {
    for (let i = 0; i < internas.MAX_FALLOS; i++) assert.equal((await entrarDesde('203.0.113.5', 'mala')).status, 401);
    assert.equal((await entrarDesde('203.0.113.5', 'clave-de-ana')).status, 429, 'la IP que se equivocó queda frenada');
    assert.equal((await entrarDesde('198.51.100.7', 'clave-de-ana')).status, 200, 'desde otra IP la cuenta entra');
  });

  test('las IPv6 de una misma red /64 comparten el contador', async () => {
    for (let i = 0; i < internas.MAX_FALLOS; i++) await entrarDesde(`2001:db8:1:2::${(i + 1).toString(16)}`, 'mala');
    assert.equal((await entrarDesde('2001:db8:1:2:abcd::99', 'clave-de-ana')).status, 429, 'otra dirección de la misma red');
    assert.equal((await entrarDesde('2001:db8:1:3::1', 'clave-de-ana')).status, 200, 'otra red');
  });

  test(`con fallos desde muchas IP, la cuenta se frena entera al llegar a ${internas.MAX_FALLOS_CUENTA}`, async () => {
    const vueltas = internas.MAX_FALLOS_CUENTA / internas.MAX_FALLOS;
    for (let ip = 1; ip <= vueltas; ip++) {
      for (let i = 0; i < internas.MAX_FALLOS; i++) assert.equal((await entrarDesde(`192.0.2.${ip}`, 'mala')).status, 401);
    }
    const frenado = await entrarDesde('198.51.100.200', 'clave-de-ana');
    assert.equal(frenado.status, 429, 'una IP nueva tampoco entra');
    assert.ok(Number(frenado.headers.get('retry-after')) > 0);
  });

  test('muchos intentos a la vez desde una IP no pasan del tope', async () => {
    const respuestas = await Promise.all(Array.from({ length: internas.MAX_FALLOS + 5 }, () => entrarDesde('203.0.113.9', 'mala')));
    const comparados = respuestas.filter(r => r.status === 401).length;
    assert.ok(comparados >= 1 && comparados <= internas.MAX_FALLOS, `${comparados} llegaron a comparar la contraseña`);
    assert.ok(respuestas.every(r => [401, 429].includes(r.status)), 'el resto se frenó');
  });

  test('las IP no se guardan tal cual en la base', async () => {
    await entrarDesde('203.0.113.77', 'mala');
    assert.equal(base.tablas.limites.length, 2, 'un contador para la IP y otro para la cuenta');
    assert.ok(!JSON.stringify(base.tablas.limites).includes('203.0.113.77'));
  });

  test('el X-Forwarded-For solo se cree si el pedido llega desde la propia máquina', () => {
    const confiar = require('../server').app.get('trust proxy fn');
    assert.equal(confiar('127.0.0.1', 0), true, 'el proxy de la misma máquina');
    assert.equal(confiar('::1', 0), true);
    assert.equal(confiar('203.0.113.5', 0), false, 'alguien de afuera no puede inventarse una IP');
  });
});
