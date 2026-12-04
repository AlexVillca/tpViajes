// ============================================================
// Tests de la API: cada ruta que usa la app, con pedidos HTTP reales a la app y la base en memoria
// (db/test/base-en-memoria.js) en lugar de MySQL. Prueban respuestas, códigos de estado y lo que queda
// guardado. Los marcados "(arreglo de la Fase 2)" fallaban antes de los arreglos de esa fase.
// ============================================================
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { levantar, apagar, baseNueva, pedir, tokenDe, cookieDe, conTope, pool, internas } = require('./ayudantes');

let base;
let ana;
let beto;

before(levantar);
after(apagar);
beforeEach(() => {
  base = baseNueva();
  ana = base.agregarUsuario({ username: 'anabel', email: 'ana@mail.com', password: 'clave-de-ana' });
  beto = base.agregarUsuario({ username: 'beto', email: 'beto@mail.com', password: 'clave-de-beto' });
  base.agregarPais({ id: 'ar', nombre: 'Argentina', codigo: 'AR', latitud: '-34.600000', longitud: '-58.380000', ciudades: [{ nombre: 'Córdoba' }, { nombre: 'Rosario' }] });
  base.agregarPais({ id: 'es', nombre: 'España', codigo: 'ES', ciudades: [{ nombre: 'Córdoba' }] });
  base.agregarPais({ id: 'zz', nombre: 'Atlántida', codigo: 'ZZ', visible: false });
});

/** Hace que la próxima consulta que coincida devuelva "no hay nada", como si otro pedido todavía no hubiera guardado. */
function simularCarrera(patron) {
  const original = pool.query;
  let usada = false;
  pool.query = async (sql, params) => {
    if (!usada && patron.test(sql)) { usada = true; return [[]]; }
    return original(sql, params);
  };
}

describe('salud y errores generales', () => {
  test('GET /health responde que el servidor está vivo', async () => {
    const r = await pedir('GET', '/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo, { ok: true });
  });

  test('un JSON mal formado es un error del pedido (400), no del servidor', async () => {
    const r = await pedir('POST', '/login', { crudo: '{"usuario": "ana",' });
    assert.equal(r.status, 400);
    assert.equal(r.cuerpo.error, 'El cuerpo del pedido no es un JSON válido.');
  });

  test('un pedido de más de 100 kB se rechaza con 413', async () => {
    const r = await pedir('POST', '/comentarios', { crudo: JSON.stringify({ mensaje: 'x'.repeat(110 * 1024) }), token: tokenDe(ana) });
    assert.equal(r.status, 413);
    assert.equal(r.cuerpo.error, 'El pedido es demasiado grande.');
  });

  test('si falla la base, responde 500 con un mensaje general y no muestra detalles internos', async (t) => {
    const registro = t.mock.method(console, 'error', () => {});
    base.fallarEn(/FROM paises/);
    const r = await pedir('GET', '/paises');
    assert.equal(r.status, 500);
    assert.deepEqual(r.cuerpo, { error: 'Error interno del servidor.' });
    assert.equal(registro.mock.callCount(), 1, 'el error queda escrito en la consola del servidor');
  });

  test('una ruta que no existe responde 404 en JSON, como el resto de la API (antes era una página HTML de Express)', async () => {
    for (const [metodo, ruta] of [['GET', '/no-existe'], ['POST', '/usuarios/x/y'], ['DELETE', '/paises']]) {
      const r = await pedir(metodo, ruta);
      assert.equal(r.status, 404, ruta);
      assert.match(r.headers.get('content-type'), /^application\/json/, ruta);
      assert.deepEqual(r.cuerpo, { error: 'No existe esa dirección en la API.' }, ruta);
    }
  });

  test('una dirección mal codificada responde 400 (arreglo de la Fase 2: antes daba 500; lo encontró el test con datos al azar)', async () => {
    const r = await pedir('POST', '/comentarios/%zz/reportes', { token: tokenDe(ana) });
    assert.equal(r.status, 400);
    assert.deepEqual(r.cuerpo, { error: 'El pedido no es válido.' });
  });
});

describe('registro (POST /usuarios)', () => {
  test('crea la cuenta y responde sus datos públicos, sin la contraseña', async () => {
    const r = await pedir('POST', '/usuarios', { cuerpo: { username: '  carla  ', email: 'carla@mail.com', password: 'clave-de-carla' } });
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.cuerpo).sort(), ['email', 'id', 'listasFavs', 'mejorPuntaje', 'username']);
    assert.equal(r.cuerpo.username, 'carla', 'el nombre se guarda sin los espacios de los costados');
    assert.equal(r.cuerpo.mejorPuntaje, 0);
    const guardada = base.tablas.usuarios.find(u => u.username === 'carla');
    assert.notEqual(guardada.password, 'clave-de-carla', 'la contraseña no se guarda tal cual');
    assert.ok(bcrypt.compareSync('clave-de-carla', guardada.password), 'se guarda su hash de bcrypt');
    assert.equal(guardada.rol, 'usuario');
  });

  test('guarda las listas de favoritos que vengan, con la forma limpia', async () => {
    const listasFavs = [{ idLista: 1, nombreLista: 'Verano', listaCiudades: [{ codigoPais: 'AR', nombre: 'Córdoba', foto: 'x' }] }];
    const r = await pedir('POST', '/usuarios', { cuerpo: { username: 'carla', email: 'carla@mail.com', password: 'clave-de-carla', listasFavs } });
    assert.equal(r.status, 201);
    assert.deepEqual(r.cuerpo.listasFavs, [{ idLista: '1', nombreLista: 'Verano', listaCiudades: [{ codigoPais: 'AR', nombre: 'Córdoba' }] }]);
  });

  test('al registrarse, las listas tampoco pueden traer ciudades que no estén en el catálogo (informe de evaluación del 03/12/2026)', async () => {
    const listasFavs = [{ idLista: 1, nombreLista: 'Verano', listaCiudades: [{ codigoPais: 'AR', nombre: 'Ciudad Inventada' }] }];
    const r = await pedir('POST', '/usuarios', { cuerpo: { username: 'carla', email: 'carla@mail.com', password: 'clave-de-carla', listasFavs } });
    assert.equal(r.status, 400);
    assert.equal(r.cuerpo.error, 'Las listas tienen ciudades que no están en el catálogo.');
    assert.equal(base.tablas.usuarios.some(u => u.username === 'carla'), false, 'la cuenta no se crea');
  });

  test('valida cada dato y explica cuál está mal', async () => {
    const casos = [
      [{ username: 'ab', email: 'a@b.co', password: 'clave-segura' }, 'El nombre de usuario debe tener entre 4 y 20 caracteres.'],
      [{ username: 'carla', email: 'sin-arroba', password: 'clave-segura' }, 'El email no es válido.'],
      [{ username: 'carla', email: 'carla@mail.com', password: 'corta' }, 'La contraseña debe tener al menos 8 caracteres.'],
      [{ username: 'carla', email: 'carla@mail.com', password: 'clave-segura', listasFavs: 'no' }, 'Las listas de favoritos no tienen el formato esperado.']
    ];
    for (const [cuerpo, error] of casos) {
      const r = await pedir('POST', '/usuarios', { cuerpo });
      assert.equal(r.status, 400);
      assert.equal(r.cuerpo.error, error);
    }
    assert.equal(base.tablas.usuarios.length, 2, 'no se creó ninguna cuenta');
  });

  test('con un nombre o un email en uso responde 409 e indica el campo, sin importar las mayúsculas', async () => {
    const nombre = await pedir('POST', '/usuarios', { cuerpo: { username: 'ANABEL', email: 'otra@mail.com', password: 'clave-segura' } });
    assert.equal(nombre.status, 409);
    assert.deepEqual(nombre.cuerpo, { error: 'El nombre de usuario ya está en uso.', campo: 'username' });
    const email = await pedir('POST', '/usuarios', { cuerpo: { username: 'otra', email: 'Ana@Mail.com', password: 'clave-segura' } });
    assert.equal(email.status, 409);
    assert.deepEqual(email.cuerpo, { error: 'El email ya está en uso.', campo: 'email' });
  });
});

describe('inicio de sesión (POST /login)', () => {
  test('se puede entrar con el nombre de usuario o con el email, sin importar las mayúsculas', async () => {
    for (const usuario of ['anabel', 'ANA@mail.com']) {
      const r = await pedir('POST', '/login', { cuerpo: { usuario, password: 'clave-de-ana' } });
      assert.equal(r.status, 200);
      assert.deepEqual(r.cuerpo.user, { id: ana.id, username: 'anabel', email: 'ana@mail.com', rol: 'usuario' });
      assert.match(cookieDe(r), /^deruta_token=.+/);
    }
  });

  test('sigue aceptando el campo "email" de versiones anteriores del front', async () => {
    const r = await pedir('POST', '/login', { cuerpo: { email: 'ana@mail.com', password: 'clave-de-ana' } });
    assert.equal(r.status, 200);
  });

  test('con la contraseña mal o una cuenta que no existe responde lo mismo, para no revelar qué cuentas hay', async () => {
    const mal = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'otra-clave' } });
    const nadie = await pedir('POST', '/login', { cuerpo: { usuario: 'nadie', password: 'otra-clave' } });
    assert.equal(mal.status, 401);
    assert.deepEqual(mal.cuerpo, nadie.cuerpo);
    assert.equal(nadie.status, 401);
    assert.equal(cookieDe(mal), '', 'no se entrega cookie de sesión');
  });

  test('sin usuario o sin contraseña responde 400', async () => {
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel' } })).status, 400);
    assert.equal((await pedir('POST', '/login', { cuerpo: { password: 'clave-de-ana' } })).status, 400);
    assert.equal((await pedir('POST', '/login')).status, 400);
  });
});

describe('sesión (GET /sesion y POST /logout)', () => {
  test('con la cookie del login devuelve el usuario de la sesión', async () => {
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const r = await pedir('GET', '/sesion', { cookie: cookieDe(login) });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.user.username, 'anabel');
  });

  test('también acepta el token en el encabezado Authorization', async () => {
    const r = await pedir('GET', '/sesion', { token: tokenDe(ana) });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.user.id, ana.id);
  });

  test('devuelve el rol que dice la base, aunque el token diga otro', async () => {
    base.tablas.usuarios.find(u => u.id === ana.id).rol = 'admin';
    const r = await pedir('GET', '/sesion', { token: tokenDe(ana) });
    assert.equal(r.cuerpo.user.rol, 'admin');
  });

  test('sin sesión, con un token inválido o de una cuenta borrada responde 401', async () => {
    assert.deepEqual((await pedir('GET', '/sesion')).cuerpo, { error: 'No hay sesión activa.' });
    assert.equal((await pedir('GET', '/sesion', { token: 'no-es-un-token' })).status, 401);
    base.tablas.usuarios = base.tablas.usuarios.filter(u => u.id !== beto.id);
    const borrada = await pedir('GET', '/sesion', { token: tokenDe(beto) });
    assert.equal(borrada.status, 401);
    assert.equal(borrada.cuerpo.error, 'La cuenta ya no existe.');
  });

  test('cerrar sesión responde 204 y borra la cookie', async () => {
    const r = await pedir('POST', '/logout');
    assert.equal(r.status, 204);
    assert.match(r.headers.get('set-cookie'), /^deruta_token=;.*Expires=Thu, 01 Jan 1970/);
  });

  test('cerrar sesión invalida el token: aunque alguien lo haya copiado, ya no sirve (informe de evaluación del 03/12/2026)', async () => {
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(login) })).status, 200);
    assert.equal((await pedir('POST', '/logout', { cookie: cookieDe(login) })).status, 204);
    const despues = await pedir('GET', '/sesion', { cookie: cookieDe(login) });
    assert.equal(despues.status, 401);
    assert.equal((await pedir('GET', `/usuarios/${ana.id}`, { cookie: cookieDe(login) })).status, 401);
  });

  test('cerrar sesión en un navegador no cierra la del otro', async () => {
    const enLaCompu = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const enElCelular = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    await pedir('POST', '/logout', { cookie: cookieDe(enLaCompu) });
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(enLaCompu) })).status, 401);
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(enElCelular) })).status, 200);
  });

  test('un token bien firmado pero sin sesión abierta (sin id, o de una sesión borrada o vencida) no sirve', async () => {
    const sinId = jwt.sign({ id: ana.id, username: 'anabel', email: 'ana@mail.com', rol: 'usuario' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    assert.equal((await pedir('GET', '/sesion', { token: sinId })).status, 401);
    const deSesionBorrada = jwt.sign({ id: ana.id, username: 'anabel', rol: 'usuario' }, process.env.JWT_SECRET, { expiresIn: '1h', jwtid: 'no-existe' });
    assert.equal((await pedir('GET', `/usuarios/${ana.id}`, { token: deSesionBorrada })).status, 401);
    const token = tokenDe(ana);
    base.tablas.sesiones.at(-1).vence = new Date(Date.now() - 1000);
    assert.equal((await pedir('GET', '/sesion', { token })).status, 401);
  });

  test('editar el perfil mantiene la misma sesión: no abre una nueva por cada cambio', async () => {
    const login = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const r = await pedir('PATCH', '/perfil', { cookie: cookieDe(login), cuerpo: { username: 'anabela' } });
    assert.equal(r.status, 200);
    assert.equal(base.tablas.sesiones.length, 1);
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(r) })).cuerpo.user.username, 'anabela');
  });
});

describe('editar el perfil (PATCH /perfil)', () => {
  test('sin sesión responde 401', async () => {
    assert.equal((await pedir('PATCH', '/perfil', { cuerpo: { username: 'nueva' } })).status, 401);
  });

  test('cambiar el nombre actualiza también el autor de sus comentarios y renueva la sesión', async () => {
    base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Hermosa' });
    const r = await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { username: 'anita' } });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.user.username, 'anita');
    assert.equal(base.tablas.comentarios[0].usuario, 'anita');
    assert.match(cookieDe(r), /^deruta_token=.+/, 'se entrega una cookie nueva con el nombre nuevo');
  });

  test('cambia el email', async () => {
    const r = await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { email: 'ana.nueva@mail.com' } });
    assert.equal(r.status, 200);
    assert.equal(base.tablas.usuarios.find(u => u.id === ana.id).email, 'ana.nueva@mail.com');
  });

  test('valida el nombre y el email', async () => {
    assert.equal((await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { username: 'a@b' } })).status, 400);
    assert.equal((await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { email: 'sin-arroba' } })).status, 400);
  });

  test('un email de más de 254 caracteres se rechaza con 400 (arreglo de la Fase 2: antes fallaba la base y daba 500)', async () => {
    const r = await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { email: `${'a'.repeat(250)}@mail.com` } });
    assert.equal(r.status, 400);
    assert.equal(r.cuerpo.error, 'El email no es válido.');
  });

  test('con un nombre o email de otra cuenta responde 409; repetir los propios no es problema', async () => {
    const nombre = await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { username: 'Beto' } });
    assert.equal(nombre.status, 409);
    assert.equal(nombre.cuerpo.campo, 'username');
    const email = await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { email: 'beto@mail.com' } });
    assert.equal(email.status, 409);
    assert.equal(email.cuerpo.campo, 'email');
    assert.equal((await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: { username: 'anabel', email: 'ana@mail.com' } })).status, 200);
  });

  test('si dos cuentas eligen el mismo nombre a la vez, la segunda recibe 409 (arreglo de la Fase 2: antes daba 500)', async () => {
    // Las dos pasan el control de "nombre libre" antes de que la primera guarde: el índice único frena a la segunda.
    simularCarrera(/^SELECT id FROM usuarios WHERE LOWER\(username\)/);
    const r = await pedir('PATCH', '/perfil', { token: tokenDe(beto), cuerpo: { username: 'anabel' } });
    assert.equal(r.status, 409);
    assert.deepEqual(r.cuerpo, { error: 'El nombre de usuario ya está en uso.', campo: 'username' });
    assert.equal(base.tablas.usuarios.find(u => u.id === beto.id).username, 'beto', 'no se cambió nada');
  });

  test('sin cambios devuelve la sesión como está', async () => {
    const r = await pedir('PATCH', '/perfil', { token: tokenDe(ana), cuerpo: {} });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.user.username, 'anabel');
  });
});

describe('cuenta propia (GET y PATCH /usuarios/:id)', () => {
  test('cada uno ve solo su cuenta', async () => {
    const propia = await pedir('GET', `/usuarios/${ana.id}`, { token: tokenDe(ana) });
    assert.equal(propia.status, 200);
    assert.equal(propia.cuerpo.email, 'ana@mail.com');
    assert.equal((await pedir('GET', `/usuarios/${beto.id}`, { token: tokenDe(ana) })).status, 403);
    assert.equal((await pedir('GET', `/usuarios/${ana.id}`)).status, 401);
  });

  test('si la cuenta del token ya no existe responde 404', async () => {
    base.tablas.usuarios = base.tablas.usuarios.filter(u => u.id !== ana.id);
    assert.equal((await pedir('GET', `/usuarios/${ana.id}`, { token: tokenDe(ana) })).status, 404);
  });

  test('guarda las listas de favoritos', async () => {
    const listasFavs = [{ idLista: 'l1', nombreLista: 'Pendientes', listaCiudades: [{ codigoPais: 'ES', nombre: 'Córdoba' }] }];
    const r = await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { listasFavs } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.listasFavs, listasFavs);
    assert.equal((await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { listasFavs: [{ idLista: 'l1' }] } })).status, 400);
  });

  test('el mejor puntaje no se puede mandar a mano: lo guarda el servidor al jugar', async () => {
    for (const puntaje of [40, 0, 999999, 'mucho']) {
      const r = await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { mejorPuntaje: puntaje } });
      assert.equal(r.status, 400);
      assert.equal(r.cuerpo.error, 'El puntaje se guarda jugando: no se puede cambiar a mano.');
    }
    assert.equal(base.tablas.usuarios.find(u => u.id === ana.id).mejor_puntaje, 0);
  });

  test('para cambiar la contraseña hay que dar la actual; después vale solo la nueva', async () => {
    const sinActual = await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { password: 'clave-nueva-1' } });
    assert.equal(sinActual.status, 400);
    assert.equal(sinActual.cuerpo.campo, 'currentPassword');
    const r = await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { password: 'clave-nueva-1', currentPassword: 'clave-de-ana' } });
    assert.equal(r.status, 200);
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-nueva-1' } })).status, 200);
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } })).status, 401);
  });

  test('cambiar la contraseña cierra las otras sesiones de la cuenta y deja abierta la de quien la cambió (informe de evaluación del 03/12/2026)', async () => {
    const propia = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const otra = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const deBeto = await pedir('POST', '/login', { cuerpo: { usuario: 'beto', password: 'clave-de-beto' } });
    const r = await pedir('PATCH', `/usuarios/${ana.id}`, { cookie: cookieDe(propia), cuerpo: { password: 'clave-nueva-1', currentPassword: 'clave-de-ana' } });
    assert.equal(r.status, 200);
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(propia) })).status, 200, 'quien la cambió sigue adentro');
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(otra) })).status, 401, 'la otra sesión con la clave vieja se cierra');
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(deBeto) })).status, 200, 'las sesiones de otras cuentas no se tocan');
  });

  test('editar las listas sin cambiar la contraseña no cierra ninguna sesión', async () => {
    const propia = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    const otra = await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } });
    assert.equal((await pedir('PATCH', `/usuarios/${ana.id}`, { cookie: cookieDe(propia), cuerpo: { listasFavs: [] } })).status, 200);
    assert.equal((await pedir('GET', '/sesion', { cookie: cookieDe(otra) })).status, 200);
  });

  test('las listas solo aceptan ciudades del catálogo: ni inventadas ni de países ocultos (informe de evaluación del 03/12/2026)', async () => {
    const conCiudad = (codigoPais, nombre) => [{ idLista: 'l1', nombreLista: 'Pendientes', listaCiudades: [{ codigoPais, nombre }] }];
    for (const [codigoPais, nombre] of [['AR', 'Ciudad Inventada'], ['ZZ', 'Atlántida'], ['XX', 'Córdoba'], ['ES', 'Rosario']]) {
      const r = await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { listasFavs: conCiudad(codigoPais, nombre) } });
      assert.equal(r.status, 400, `${nombre} (${codigoPais})`);
      assert.equal(r.cuerpo.error, 'Las listas tienen ciudades que no están en el catálogo.');
    }
    assert.equal((await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { listasFavs: conCiudad('AR', 'Rosario') } })).status, 200);
  });

  test('una ciudad que ya estaba guardada se puede conservar aunque el admin la saque del catálogo', async () => {
    const vieja = { codigoPais: 'AR', nombre: 'Mar de Ajó' };
    base.tablas.usuarios.find(u => u.id === ana.id).listas_favs = JSON.stringify([{ idLista: 'l1', nombreLista: 'Costa', listaCiudades: [vieja] }]);
    const listasFavs = [{ idLista: 'l1', nombreLista: 'Costa', listaCiudades: [vieja, { codigoPais: 'AR', nombre: 'Rosario' }] }];
    const r = await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { listasFavs } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.listasFavs, listasFavs);
  });

  test('el nombre y el email no se cambian por acá, y no se puede tocar otra cuenta', async () => {
    assert.equal((await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { username: 'otra' } })).status, 400);
    assert.equal((await pedir('PATCH', `/usuarios/${beto.id}`, { token: tokenDe(ana), cuerpo: { mejorPuntaje: 1 } })).status, 403);
  });
});

describe('ranking (GET /ranking)', () => {
  test('ordena por puntaje, deja afuera a quien tiene 0 y solo muestra nombre y puntaje', async () => {
    base.tablas.usuarios.find(u => u.id === ana.id).mejor_puntaje = 30;
    base.tablas.usuarios.find(u => u.id === beto.id).mejor_puntaje = 50;
    base.agregarUsuario({ username: 'cero', email: 'cero@mail.com' });
    const r = await pedir('GET', '/ranking');
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo, [{ username: 'beto', mejorPuntaje: 50 }, { username: 'anabel', mejorPuntaje: 30 }]);
  });

  test('el límite va de 1 a 50 y por defecto es 10', async () => {
    for (let i = 0; i < 60; i++) base.agregarUsuario({ username: `jugador${i}`, email: `j${i}@mail.com`, mejorPuntaje: i + 1 });
    assert.equal((await pedir('GET', '/ranking')).cuerpo.length, 10);
    assert.equal((await pedir('GET', '/ranking?limite=500')).cuerpo.length, 50);
    assert.equal((await pedir('GET', '/ranking?limite=-5')).cuerpo.length, 1);
    assert.equal((await pedir('GET', '/ranking?limite=abc')).cuerpo.length, 10);
  });
});

describe('países (GET /paises)', () => {
  test('devuelve solo los visibles, ordenados y con la forma que usa el front', async () => {
    const r = await pedir('GET', '/paises');
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(p => p.nombre), ['Argentina', 'España']);
    const argentina = r.cuerpo[0];
    assert.equal(argentina.latitud, -34.6);
    assert.equal(argentina.visible, true);
    assert.deepEqual(argentina.ciudades.map(c => c.nombre), ['Córdoba', 'Rosario']);
  });
});

describe('comentarios', () => {
  test('se piden por país y ciudad: la Córdoba de España no mezcla los de la de Argentina', async () => {
    base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Primero' });
    base.agregarComentario({ paisId: 'es', ciudad: 'Córdoba', usuario: beto, mensaje: 'De España' });
    base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: beto, mensaje: 'Segundo' });
    const r = await pedir('GET', `/comentarios?paisId=ar&ciudad=${encodeURIComponent('Córdoba')}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(c => c.mensaje), ['Primero', 'Segundo'], 'del más viejo al más nuevo');
    assert.deepEqual(Object.keys(r.cuerpo[0]).sort(), ['ciudad', 'fecha', 'id', 'mensaje', 'paisId', 'usuario', 'usuarioId']);
  });

  test('sin la ciudad o sin el país responde 400: ya no se puede bajar todos los comentarios de una vez (informe de evaluación del 03/12/2026)', async () => {
    base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Primero' });
    for (const ruta of ['/comentarios', '/comentarios?paisId=ar', `/comentarios?ciudad=${encodeURIComponent('Córdoba')}`]) {
      const r = await pedir('GET', ruta);
      assert.equal(r.status, 400, ruta);
      assert.equal(r.cuerpo.error, 'Faltan la ciudad y el país.', ruta);
    }
  });

  test('un filtro repetido en la URL responde 400 (arreglo de la Fase 2: antes armaba un SQL inválido y daba 500)', async () => {
    const r = await pedir('GET', '/comentarios?ciudad=Roma&ciudad=Paris');
    assert.equal(r.status, 400);
    assert.equal(r.cuerpo.error, 'La ciudad y el país tienen que ser un texto.');
  });

  test('publicar exige sesión', async () => {
    assert.equal((await pedir('POST', '/comentarios', { cuerpo: { mensaje: 'Hola', ciudad: 'Córdoba', paisId: 'ar' } })).status, 401);
  });

  test('se guarda sin los espacios de los costados y con el autor de la sesión, aunque el pedido diga otro', async () => {
    const r = await pedir('POST', '/comentarios', {
      token: tokenDe(ana), cuerpo: { mensaje: '  Muy linda  ', ciudad: 'Córdoba', paisId: 'ar', usuarioId: beto.id, usuario: 'beto' }
    });
    assert.equal(r.status, 201);
    assert.equal(r.cuerpo.mensaje, 'Muy linda');
    assert.equal(r.cuerpo.usuarioId, ana.id);
    assert.equal(r.cuerpo.usuario, 'anabel');
  });

  test('el comentario tiene que ser un texto de 3 a 500 caracteres, como en el formulario (arreglo de la Fase 2; el máximo bajó de 1000 a 500 en la revisión del 02/12/2026)', async () => {
    const casos = [
      [{ mensaje: '  a  ' }, 'El comentario tiene que tener entre 3 y 500 caracteres.'],
      [{ mensaje: 'x'.repeat(501) }, 'El comentario tiene que tener entre 3 y 500 caracteres.'],
      [{ mensaje: 12345 }, 'El comentario tiene que ser un texto.'],
      [{ mensaje: ['a', 'b', 'c'] }, 'El comentario tiene que ser un texto.'],
      [{ mensaje: 'Hola', ciudad: 'x'.repeat(161) }, 'La ciudad o el país no son válidos.'],
      [{ mensaje: 'Hola', paisId: { id: 'ar' } }, 'La ciudad o el país no son válidos.']
    ];
    for (const [cambios, error] of casos) {
      const r = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Hola', ciudad: 'Córdoba', paisId: 'ar', ...cambios } });
      assert.equal(r.status, 400, JSON.stringify(cambios).slice(0, 60));
      assert.equal(r.cuerpo.error, error);
    }
    assert.equal(base.tablas.comentarios.length, 0);
  });

  test('cada uno edita solo sus comentarios, y el texto nuevo también se valida', async () => {
    const propio = base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Original' });
    const editado = await pedir('PATCH', `/comentarios/${propio.id}`, { token: tokenDe(ana), cuerpo: { mensaje: '  Editado  ' } });
    assert.equal(editado.status, 200);
    assert.equal(editado.cuerpo.mensaje, 'Editado');
    assert.equal((await pedir('PATCH', `/comentarios/${propio.id}`, { token: tokenDe(beto), cuerpo: { mensaje: 'Ajeno' } })).status, 403);
    assert.equal((await pedir('PATCH', '/comentarios/no-existe', { token: tokenDe(ana), cuerpo: { mensaje: 'Hola' } })).status, 404);
    assert.equal((await pedir('PATCH', `/comentarios/${propio.id}`, { token: tokenDe(ana), cuerpo: {} })).cuerpo.error, 'Falta el mensaje.');
  });

  test('editar un comentario dejándolo vacío responde 400 (arreglo de la Fase 2: antes se guardaba vacío)', async () => {
    const propio = base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Original' });
    const r = await pedir('PATCH', `/comentarios/${propio.id}`, { token: tokenDe(ana), cuerpo: { mensaje: '' } });
    assert.equal(r.status, 400);
    assert.equal(base.tablas.comentarios[0].mensaje, 'Original');
  });

  // ---------- Moderación: texto del comentario (db/moderacion.js) ----------
  test('las malas palabras se guardan censuradas con **** y el comentario se publica igual', async () => {
    const r = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'sos un pelotud0 de mierrrda', ciudad: 'Córdoba', paisId: 'ar' } });
    assert.equal(r.status, 201);
    assert.equal(r.cuerpo.mensaje, 'sos un **** de ****');
    assert.equal(base.tablas.comentarios[0].mensaje, 'sos un **** de ****', 'en la base queda ya censurado');
  });

  test('también se censuran las letras sueltas (p.u.t.a) y los insultos en inglés', async () => {
    const r = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'sos p.u.t.a y fuck you', ciudad: 'Córdoba', paisId: 'ar' } });
    assert.equal(r.status, 201);
    assert.equal(r.cuerpo.mensaje, 'sos **** y **** you');
  });

  test('las palabras normales no se tocan (computadora, foro, Morón)', async () => {
    const r = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Fui al foro de Morón con la computadora', ciudad: 'Córdoba', paisId: 'ar' } });
    assert.equal(r.status, 201);
    assert.equal(r.cuerpo.mensaje, 'Fui al foro de Morón con la computadora');
  });

  test('los links, los emails y el spam se rechazan con su motivo y no se guardan', async () => {
    const casos = [
      ['mirá www.estafa.com ahora', 'COMMENT_URL'],
      ['escribime a a@b.com', 'COMMENT_EMAIL'],
      ['aaaaaaaaaaaa', 'COMMENT_SPAM'],
      ['hola hola hola hola hola hola', 'COMMENT_SPAM']
    ];
    for (const [mensaje, code] of casos) {
      const r = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje, ciudad: 'Córdoba', paisId: 'ar' } });
      assert.equal(r.status, 400, mensaje);
      assert.equal(r.cuerpo.code, code, mensaje);
    }
    assert.equal(base.tablas.comentarios.length, 0);
  });

  test('al editar, el texto nuevo también se censura y se rechazan los links', async () => {
    const propio = base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Original' });
    const editado = await pedir('PATCH', `/comentarios/${propio.id}`, { token: tokenDe(ana), cuerpo: { mensaje: 'ahora sos un idiota' } });
    assert.equal(editado.status, 200);
    assert.equal(editado.cuerpo.mensaje, 'ahora sos un ****');
    const conLink = await pedir('PATCH', `/comentarios/${propio.id}`, { token: tokenDe(ana), cuerpo: { mensaje: 'visitá www.xvideos.com' } });
    assert.equal(conLink.status, 400);
    assert.equal(conLink.cuerpo.code, 'COMMENT_URL');
    assert.equal(base.tablas.comentarios[0].mensaje, 'ahora sos un ****', 'el rechazo no pisa el comentario');
  });

  // ---------- Un comentario por usuario en cada ciudad ----------
  test('un usuario solo puede dejar un comentario por ciudad: el segundo en la misma ciudad responde 409', async () => {
    const cuerpo = { mensaje: 'Primera visita', ciudad: 'Córdoba', paisId: 'ar' };
    assert.equal((await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo })).status, 201);
    const segundo = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { ...cuerpo, mensaje: 'Otro comentario distinto' } });
    assert.equal(segundo.status, 409);
    assert.equal(segundo.cuerpo.code, 'COMMENT_ONE_PER_CITY');
    assert.equal(base.tablas.comentarios.length, 1);
  });

  test('con dos pedidos a la vez, el índice único de la base deja guardar uno solo (revisión del 02/12/2026)', async () => {
    const cuerpo = { mensaje: 'Primera visita', ciudad: 'Córdoba', paisId: 'ar' };
    assert.equal((await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo })).status, 201);
    // El segundo pedido pasa el control "ya comentó" antes de que el primero guarde: lo frena el índice único.
    simularCarrera(/^SELECT 1 FROM comentarios WHERE usuario_id/);
    const segundo = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { ...cuerpo, mensaje: 'Otro comentario distinto' } });
    assert.equal(segundo.status, 409);
    assert.equal(segundo.cuerpo.code, 'COMMENT_ONE_PER_CITY');
    assert.equal(base.tablas.comentarios.length, 1);
  });

  test('la regla es por ciudad y por país: otra ciudad, la Córdoba de España u otro usuario sí pueden comentar', async () => {
    const pub = (token, ciudad, paisId) => pedir('POST', '/comentarios', { token, cuerpo: { mensaje: 'Me gustó mucho', ciudad, paisId } });
    assert.equal((await pub(tokenDe(ana), 'Córdoba', 'ar')).status, 201);
    assert.equal((await pub(tokenDe(ana), 'Rosario', 'ar')).status, 201, 'otra ciudad');
    assert.equal((await pub(tokenDe(ana), 'Córdoba', 'es')).status, 201, 'misma ciudad de otro país');
    assert.equal((await pub(tokenDe(beto), 'Córdoba', 'ar')).status, 201, 'otro usuario');
    assert.equal(base.tablas.comentarios.length, 4);
  });

  test('si borra su comentario de una ciudad, puede volver a comentar ahí', async () => {
    const cuerpo = { mensaje: 'Primera visita', ciudad: 'Córdoba', paisId: 'ar' };
    const primero = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo });
    await pedir('DELETE', `/comentarios/${primero.cuerpo.id}`, { token: tokenDe(ana) });
    assert.equal((await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo })).status, 201);
  });

  test('editar su comentario no cuenta como uno nuevo: no choca con la regla de una por ciudad', async () => {
    const primero = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Primera visita', ciudad: 'Córdoba', paisId: 'ar' } });
    const editado = await pedir('PATCH', `/comentarios/${primero.cuerpo.id}`, { token: tokenDe(ana), cuerpo: { mensaje: 'Primera visita, editado' } });
    assert.equal(editado.status, 200);
  });

  test('cada uno borra solo sus comentarios', async () => {
    const propio = base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Mío' });
    assert.equal((await pedir('DELETE', `/comentarios/${propio.id}`, { token: tokenDe(beto) })).status, 403);
    assert.equal((await pedir('DELETE', `/comentarios/${propio.id}`, { token: tokenDe(ana) })).status, 204);
    assert.equal(base.tablas.comentarios.length, 0);
    assert.equal((await pedir('DELETE', `/comentarios/${propio.id}`, { token: tokenDe(ana) })).status, 404);
  });
});

describe('reportar comentarios (POST /comentarios/:id/reportes)', () => {
  let comentario;
  beforeEach(() => {
    comentario = base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, mensaje: 'Comentario de Ana' });
  });

  test('exige sesión y que el comentario exista', async () => {
    assert.equal((await pedir('POST', `/comentarios/${comentario.id}/reportes`)).status, 401);
    assert.equal((await pedir('POST', '/comentarios/no-existe/reportes', { token: tokenDe(beto) })).status, 404);
  });

  test('nadie puede reportar su propio comentario', async () => {
    const r = await pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(ana) });
    assert.equal(r.status, 400);
    assert.equal(r.cuerpo.error, 'No podés reportar tu propio comentario.');
  });

  test('el primer reporte se guarda y un segundo de la misma persona responde 409', async () => {
    const primero = await pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(beto) });
    assert.equal(primero.status, 201);
    assert.equal(base.tablas.reportes.length, 1);
    assert.equal(base.tablas.reportes[0].usuario_id, beto.id);
    const segundo = await pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(beto) });
    assert.equal(segundo.status, 409);
    assert.equal(segundo.cuerpo.error, 'Ya reportaste este comentario.');
    assert.equal(base.tablas.reportes.length, 1);
  });

  test('con un doble clic queda un solo reporte y el segundo pedido recibe 409', async () => {
    const respuestas = await Promise.all([1, 2].map(() => pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(beto) })));
    assert.deepEqual(respuestas.map(r => r.status).sort(), [201, 409]);
    assert.equal(base.tablas.reportes.length, 1);
  });

  test('si el comentario se borra justo antes de guardar el reporte, responde 404 y no 500', async () => {
    // La clave foránea de la base rechaza el reporte porque el comentario ya no está.
    base.fallarEn(/^INSERT INTO reportes/, Object.assign(new Error('foreign key'), { code: 'ER_NO_REFERENCED_ROW_2' }));
    const r = await pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(beto) });
    assert.equal(r.status, 404);
    assert.equal(r.cuerpo.error, 'Comentario no encontrado.');
  });

  test('al borrar el comentario se borran sus reportes', async () => {
    await pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(beto) });
    await pedir('DELETE', `/comentarios/${comentario.id}`, { token: tokenDe(ana) });
    assert.equal(base.tablas.reportes.length, 0);
  });
});

describe('topes contra el abuso y datos que tienen que existir (informe del 03/12/2026)', () => {
  test('registro: con el tope de cuentas por conexión alcanzado responde 429 con la espera', async () => {
    await conTope('registrosPorIp', 2, async () => {
      const registrar = (n) => pedir('POST', '/usuarios', { cuerpo: { username: `nueva${n}`, email: `nueva${n}@mail.com`, password: `clave-segura-${n}` } });
      assert.equal((await registrar(1)).status, 201);
      assert.equal((await registrar(2)).status, 201);
      const tercera = await registrar(3);
      assert.equal(tercera.status, 429);
      assert.ok(Number(tercera.headers.get('retry-after')) > 0);
    });
    // Un pedido con datos inválidos responde 400 antes de contar.
    assert.equal((await pedir('POST', '/usuarios', { cuerpo: { username: 'x', email: 'mal', password: '1' } })).status, 400);
  });

  test('login: cada dato tiene que ser un texto (antes, el email en una lista iniciaba sesión)', async () => {
    for (const cuerpo of [{ email: ['ana@mail.com'], password: 'clave-de-ana' }, { usuario: { u: 'anabel' }, password: 'clave-de-ana' }, { usuario: 'anabel', password: ['clave-de-ana'] }]) {
      assert.equal((await pedir('POST', '/login', { cuerpo })).status, 400, JSON.stringify(cuerpo));
    }
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-de-ana' } })).status, 200);
  });

  test('comentarios y valoraciones solo sobre ciudades del catálogo (país visible y ciudad existente)', async () => {
    for (const [ciudad, paisId] of [['Narnia', 'ar'], ['Córdoba', 'xx'], ['Córdoba', 'zz'], ['Rosario', 'es']]) {
      const comentario = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Muy lindo lugar', ciudad, paisId } });
      assert.equal(comentario.status, 400, `${ciudad} (${paisId})`);
      const valoracion = await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad, paisId, puntaje: 5 } });
      assert.equal(valoracion.status, 400, `${ciudad} (${paisId})`);
    }
    assert.equal(base.tablas.comentarios.length + base.tablas.valoraciones.length, 0);
    assert.equal((await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Muy lindo lugar', ciudad: 'Córdoba', paisId: 'ar' } })).status, 201);
  });

  test('tope de publicaciones por cuenta: comentarios, ediciones y valoraciones', async () => {
    await conTope('publicacionesPorCuenta', 2, async () => {
      assert.equal((await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Primer comentario', ciudad: 'Córdoba', paisId: 'ar' } })).status, 201);
      assert.equal((await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 4 } })).status, 201);
      assert.equal((await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Rosario', paisId: 'ar', puntaje: 4 } })).status, 429);
      assert.equal((await pedir('POST', '/valoraciones', { token: tokenDe(beto), cuerpo: { ciudad: 'Rosario', paisId: 'ar', puntaje: 4 } })).status, 201, 'el tope es de cada cuenta');
    });
  });

  test('datos verificados del país: sin clave en el servidor responde 503; con clave, los pide una vez y los guarda', async () => {
    const claveAntes = process.env.RESTCOUNTRIES_KEY;
    const original = internas.descargas.restCountries;
    try {
      delete process.env.RESTCOUNTRIES_KEY;
      assert.equal((await pedir('GET', '/info-pais/AR')).status, 503);
      process.env.RESTCOUNTRIES_KEY = 'clave-de-prueba';
      const pedidos = [];
      internas.descargas.restCountries = async (ruta) => {
        pedidos.push(ruta);
        if (ruta.startsWith('/codes.alpha_2/AR')) return { population: 46000000, borders: ['CHL', 'BRA'] };
        return ruta.includes('CHL') ? { names: { common: 'Chile', translations: { spa: { common: 'Chile' } } } } : { names: { common: 'Brazil', translations: { spa: { common: 'Brasil' } } } };
      };
      const r = await pedir('GET', '/info-pais/ar');
      assert.equal(r.status, 200);
      assert.equal(r.cuerpo.pais.population, 46000000);
      assert.deepEqual(r.cuerpo.limitrofes.map(l => l.es), ['Chile', 'Brasil']);
      assert.equal((await pedir('GET', '/info-pais/AR')).status, 200);
      assert.equal(pedidos.length, 3, 'la segunda vez sale de memoria');
      assert.equal((await pedir('GET', '/info-pais/ZZ')).status, 404, 'un país oculto no se pide');
      assert.equal((await pedir('GET', '/info-pais/ARG')).status, 400);
    } finally {
      internas.descargas.restCountries = original;
      if (claveAntes === undefined) delete process.env.RESTCOUNTRIES_KEY; else process.env.RESTCOUNTRIES_KEY = claveAntes;
    }
  });
});

describe('valoraciones', () => {
  test('se piden por país y ciudad', async () => {
    base.agregarValoracion({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, puntaje: 5 });
    base.agregarValoracion({ paisId: 'es', ciudad: 'Córdoba', usuario: ana, puntaje: 2 });
    const r = await pedir('GET', `/valoraciones?paisId=ar&ciudad=${encodeURIComponent('Córdoba')}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(v => v.puntaje), [5]);
    assert.equal((await pedir('GET', '/valoraciones?paisId=ar&paisId=es')).status, 400, 'filtro repetido (arreglo de la Fase 2)');
  });

  test('cada usuario valora una ciudad una vez, con un entero de 1 a 5', async () => {
    const r = await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 4 } });
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.cuerpo).sort(), ['ciudad', 'id', 'paisId', 'puntaje', 'usuarioId']);
    const repetida = await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 1 } });
    assert.equal(repetida.status, 409);
    assert.equal(repetida.cuerpo.id, r.cuerpo.id, 'devuelve la valoración que ya existe para poder editarla');
    for (const puntaje of [0, 6, 3.5, 'tres']) {
      assert.equal((await pedir('POST', '/valoraciones', { token: tokenDe(beto), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje } })).status, 400);
    }
    assert.equal((await pedir('POST', '/valoraciones', { token: tokenDe(beto), cuerpo: { paisId: 'ar', puntaje: 3 } })).status, 400);
  });

  test('una ciudad o un país que no entran en la base se rechazan con 400 (arreglo de la Fase 2: antes daba 500)', async () => {
    const r = await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'x'.repeat(161), paisId: 'ar', puntaje: 4 } });
    assert.equal(r.status, 400);
    assert.equal(r.cuerpo.error, 'La ciudad o el país no son válidos.');
  });

  test('con un doble clic, el segundo pedido recibe 409 con la valoración existente (arreglo de la Fase 2: antes daba 500)', async () => {
    const existente = base.agregarValoracion({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, puntaje: 5 });
    // El segundo pedido pasa el control antes de que el primero guarde: lo frena el índice único de la base.
    simularCarrera(/^SELECT id FROM valoraciones/);
    const r = await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 3 } });
    assert.equal(r.status, 409);
    assert.deepEqual(r.cuerpo, { error: 'Ya valoraste esta ciudad.', id: existente.id });
    assert.equal(base.tablas.valoraciones.length, 1);
  });

  test('GET /mis-valoraciones pide sesión y devuelve solo las de la cuenta (revisión del 02/12/2026)', async () => {
    base.agregarValoracion({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, puntaje: 5 });
    base.agregarValoracion({ paisId: 'es', ciudad: 'Madrid', usuario: ana, puntaje: 3 });
    base.agregarValoracion({ paisId: 'ar', ciudad: 'Córdoba', usuario: beto, puntaje: 1 });
    assert.equal((await pedir('GET', '/mis-valoraciones')).status, 401);
    const r = await pedir('GET', '/mis-valoraciones', { token: tokenDe(ana) });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(v => v.puntaje).sort(), [3, 5]);
    assert.ok(r.cuerpo.every(v => v.usuarioId === ana.id));
  });

  test('cada uno cambia solo su valoración', async () => {
    const propia = base.agregarValoracion({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, puntaje: 2 });
    const r = await pedir('PATCH', `/valoraciones/${propia.id}`, { token: tokenDe(ana), cuerpo: { puntaje: 5 } });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.puntaje, 5);
    assert.equal((await pedir('PATCH', `/valoraciones/${propia.id}`, { token: tokenDe(beto), cuerpo: { puntaje: 1 } })).status, 403);
    assert.equal((await pedir('PATCH', `/valoraciones/${propia.id}`, { token: tokenDe(ana), cuerpo: { puntaje: 9 } })).status, 400);
    assert.equal((await pedir('PATCH', '/valoraciones/no-existe', { token: tokenDe(ana), cuerpo: { puntaje: 3 } })).status, 404);
  });
});
