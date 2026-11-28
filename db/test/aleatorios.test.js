// ============================================================
// Tests con datos al azar ("fuzzing"): mandan cientos de pedidos con valores inesperados (tipos
// cambiados, textos enormes, emojis, objetos anidados, "__proto__", rutas mal codificadas) y comprueban
// que el servidor nunca responda 500. Un 500 significa un caso que el código no contempló.
// El azar usa una semilla fija: si un test falla, vuelve a fallar igual y se puede investigar.
// ============================================================
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { levantar, apagar, baseNueva, pedir, tokenDe, internas } = require('./ayudantes');

const SEMILLA = 20261128;

/** Generador de números al azar con semilla (algoritmo mulberry32): misma semilla, misma secuencia. */
function azarConSemilla(semilla) {
  let estado = semilla >>> 0;
  const azar = () => {
    estado = (estado + 0x6D2B79F5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entero = (min, max) => min + Math.floor(azar() * (max - min + 1));
  const elegir = (lista) => lista[entero(0, lista.length - 1)];
  return { azar, entero, elegir };
}

const TEXTOS = ['', ' ', 'a', 'abc', 'Córdoba', 'ar', 'ñandú 🧉', '<script>alert(1)</script>', "' OR '1'='1", '__proto__',
  'x'.repeat(161), 'y'.repeat(1001), '\u0000', '😀'.repeat(50), 'admin', 'null', 'clave-segura', 'a@b.co', '%zz', '\n\t'];
const NUMEROS = [0, -1, 1, 3, 5, 6, 2.5, 1e9, Number.MAX_SAFE_INTEGER, -0.0001];
const CLAVES = ['username', 'email', 'password', 'usuario', 'mensaje', 'ciudad', 'paisId', 'puntaje', 'listasFavs', 'mejorPuntaje',
  'currentPassword', 'nombre', 'visible', 'ciudades', 'en', 'visa', 'capital', 'idLista', 'nombreLista', 'listaCiudades',
  'codigoPais', 'atracciones', 'ubicacion', 'latitud', 'longitud', 'rol', '__proto__', 'constructor', 'necesaria', 'descripcion'];

function generador(semilla) {
  const { azar, entero, elegir } = azarConSemilla(semilla);
  function valor(profundidad = 0) {
    switch (entero(0, profundidad > 2 ? 4 : 7)) {
      case 0: return elegir(TEXTOS);
      case 1: return elegir(NUMEROS);
      case 2: return azar() < 0.5;
      case 3: return null;
      case 4: return elegir(TEXTOS) + elegir(TEXTOS);
      case 5: return Array.from({ length: entero(0, 4) }, () => valor(profundidad + 1));
      default: return objeto(CLAVES, profundidad + 1);
    }
  }
  function objeto(claves, profundidad = 0) {
    const o = {};
    // defineProperty y no "o[clave] = ...": así "__proto__" queda como un campo más del JSON, como lo mandaría un atacante.
    for (let i = entero(0, 5); i > 0; i--) {
      Object.defineProperty(o, elegir(claves), { value: valor(profundidad), enumerable: true, writable: true, configurable: true });
    }
    return o;
  }
  /** Un cuerpo de pedido: casi siempre un objeto con los campos de la ruta, a veces cualquier cosa. */
  const cuerpo = (campos) => (azar() < 0.8 ? objeto([...campos, ...CLAVES.slice(0, 6)]) : valor());
  return { azar, entero, elegir, valor, cuerpo };
}

let base;
let ana;
let beto;
let admin;
let comentarioDeBeto;
let valoracionDeAna;

before(levantar);
after(apagar);
beforeEach(() => {
  base = baseNueva();
  ana = base.agregarUsuario({ username: 'anabel', email: 'ana@mail.com' });
  beto = base.agregarUsuario({ username: 'beto', email: 'beto@mail.com' });
  admin = base.agregarUsuario({ username: 'admin', email: 'admin@mail.com', rol: 'admin' });
  base.agregarPais({ id: 'ar', nombre: 'Argentina', codigo: 'AR', ciudades: [{ nombre: 'Córdoba', atracciones: [] }] });
  comentarioDeBeto = base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: beto, mensaje: 'Hola' });
  valoracionDeAna = base.agregarValoracion({ paisId: 'ar', ciudad: 'Córdoba', usuario: ana, puntaje: 4 });
  // Países con bandera para el minijuego, y una partida ya empezada para responderle cualquier cosa.
  for (const id of ['br', 'cl', 'uy', 'py']) base.agregarPais({ id, nombre: id.toUpperCase(), codigo: id.toUpperCase(), bandera: `https://banderas.ejemplo/${id}.svg` });
  const opciones = ['br', 'cl', 'uy', 'py'].map(id => ({ id, nombre: id.toUpperCase(), en: null }));
  internas.partidas.set('partida-al-azar', { usuarioId: null, puntaje: 0, pregunta: { correcta: 'br', bandera: 'https://banderas.ejemplo/br.svg', opciones, errores: 0 }, usada: Date.now() });
});

/** Ningún pedido puede terminar en 500, y toda respuesta con cuerpo tiene que ser JSON. */
function comprobar(r, descripcion) {
  assert.ok(r.status < 500, `${descripcion} respondió ${r.status}: ${JSON.stringify(r.cuerpo)}`);
  if (r.status !== 204 && r.status !== 404) assert.equal(typeof r.cuerpo, 'object', `${descripcion} no respondió JSON`);
}

describe(`pedidos con datos al azar (semilla ${SEMILLA}): nunca un 500`, () => {
  // [método, nombre del test, ruta, campos que usa, token, cantidad de pedidos]
  const rutas = [
    ['POST', '/usuarios', () => '/usuarios', ['username', 'email', 'password', 'listasFavs'], null, 40],
    ['POST', '/login', () => '/login', ['usuario', 'email', 'password'], null, 40],
    ['PATCH', '/perfil', () => '/perfil', ['username', 'email'], () => tokenDe(ana), 80],
    ['PATCH', '/usuarios/:id', () => `/usuarios/${ana.id}`, ['listasFavs', 'mejorPuntaje', 'password', 'currentPassword'], () => tokenDe(ana), 80],
    ['POST', '/comentarios', () => '/comentarios', ['mensaje', 'ciudad', 'paisId'], () => tokenDe(ana), 80],
    ['PATCH', '/comentarios/:id', () => `/comentarios/${comentarioDeBeto.id}`, ['mensaje'], () => tokenDe(beto), 80],
    ['POST', '/valoraciones', () => '/valoraciones', ['ciudad', 'paisId', 'puntaje'], () => tokenDe(beto), 80],
    ['PATCH', '/valoraciones/:id', () => `/valoraciones/${valoracionDeAna.id}`, ['puntaje'], () => tokenDe(ana), 80],
    ['PATCH', '/admin/paises/:id', () => '/admin/paises/ar', ['nombre', 'capital', 'visible', 'en', 'visa', 'ciudades'], () => tokenDe(admin), 120],
    ['POST', '/contacto', () => '/contacto', ['nombre', 'email', 'mensaje'], null, 60],
    ['POST', '/juego/partidas/:id/respuestas', () => '/juego/partidas/partida-al-azar/respuestas', ['paisId'], null, 60]
  ];

  for (const [metodo, nombre, ruta, campos, token, vueltas] of rutas) {
    test(`${metodo} ${nombre}`, async () => {
      const g = generador(SEMILLA);
      for (let i = 0; i < vueltas; i++) {
        const cuerpo = g.cuerpo(campos);
        comprobar(await pedir(metodo, ruta(), { cuerpo, token: token?.() }), `${metodo} ${ruta()} con ${JSON.stringify(cuerpo)?.slice(0, 120)}`);
      }
    });
  }

  test('ids raros en la ruta, incluso mal codificados', async () => {
    const ids = ['no-existe', '%zz', '%E0%A4%A', '..%2F..%2Fetc', "' OR '1'='1", '😀', 'a'.repeat(300), '%00'];
    for (const id of ids) {
      for (const [metodo, ruta, token] of [
        ['POST', `/comentarios/${id}/reportes`, tokenDe(ana)], ['PATCH', `/comentarios/${id}`, tokenDe(ana)],
        ['DELETE', `/comentarios/${id}`, tokenDe(ana)], ['GET', `/usuarios/${id}`, tokenDe(ana)],
        ['DELETE', `/admin/usuarios/${id}/bloqueo`, tokenDe(admin)], ['DELETE', `/admin/reportes/${id}`, tokenDe(admin)],
        ['DELETE', `/admin/mensajes/${id}`, tokenDe(admin)], ['POST', `/juego/partidas/${id}/respuestas`, null]
      ]) {
        const cuerpo = metodo === 'GET' ? undefined : { mensaje: 'Hola que tal' };
        comprobar(await pedir(metodo, ruta, { token, cuerpo }), `${metodo} ${ruta}`);
      }
    }
  });

  test('filtros de la URL al azar, repetidos o mal codificados', async () => {
    const g = generador(SEMILLA);
    const parametro = () => encodeURIComponent(JSON.stringify(g.valor()) ?? '').slice(0, 300);
    for (let i = 0; i < 80; i++) {
      const consulta = `ciudad=${parametro()}&paisId=${parametro()}${g.azar() < 0.3 ? `&ciudad=${parametro()}` : ''}${g.azar() < 0.2 ? '&paisId=%zz' : ''}`;
      comprobar(await pedir('GET', `/comentarios?${consulta}`), `GET /comentarios?${consulta}`);
      comprobar(await pedir('GET', `/valoraciones?${consulta}`), `GET /valoraciones?${consulta}`);
      comprobar(await pedir('GET', `/ranking?limite=${parametro()}`), 'GET /ranking');
      const pagina = `q=${parametro()}&limite=${parametro()}&desde=${parametro()}${g.azar() < 0.3 ? `&q=${parametro()}` : ''}`;
      for (const lista of ['comentarios', 'usuarios', 'mensajes']) {
        comprobar(await pedir('GET', `/admin/${lista}?${pagina}`, { token: tokenDe(admin) }), `GET /admin/${lista}?${pagina}`);
      }
    }
  });

  test('cuerpos que no son JSON o JSON que no es un objeto', async () => {
    const crudos = ['', '{', 'null', '[]', '"texto"', '123', 'true', '{"a":}', '\u0000', '[[[[[]]]]]', '{"mensaje":{"$gt":""}}'];
    for (const crudo of crudos) {
      comprobar(await pedir('POST', '/login', { crudo }), `POST /login con ${crudo}`);
      comprobar(await pedir('POST', '/comentarios', { crudo, token: tokenDe(ana) }), `POST /comentarios con ${crudo}`);
      comprobar(await pedir('PATCH', '/admin/paises/ar', { crudo, token: tokenDe(admin) }), `PATCH /admin/paises con ${crudo}`);
      comprobar(await pedir('POST', '/contacto', { crudo }), `POST /contacto con ${crudo}`);
      comprobar(await pedir('POST', '/juego/partidas/partida-al-azar/respuestas', { crudo }), `POST /juego/.../respuestas con ${crudo}`);
    }
  });
});

describe(`funciones de validación con valores al azar (semilla ${SEMILLA}): nunca se rompen`, () => {
  const g = generador(SEMILLA);
  const valores = Array.from({ length: 3000 }, () => g.valor());

  test('las validaciones devuelven null o un mensaje, y las comprobaciones devuelven sí o no', () => {
    const { validarPassword, validarUsername, validarMensaje, validarCiudades, urlSegura, objetoSimple, visaValida, enValido, emailValido, campoDuplicado, parseJson } = internas;
    for (const v of valores) {
      for (const validar of [validarPassword, validarUsername, validarMensaje]) {
        const r = validar(v);
        assert.ok(r === null || typeof r === 'string');
      }
      const ciudades = validarCiudades(structuredClone(v));
      assert.ok(ciudades === null || typeof ciudades === 'string');
      for (const comprobacion of [urlSegura, objetoSimple, visaValida, emailValido, (x) => enValido(x, CLAVES, 100)]) {
        assert.equal(typeof comprobacion(v), 'boolean');
      }
      assert.ok([null, 'email', 'username'].includes(campoDuplicado(v)));
      parseJson(typeof v === 'string' ? v : JSON.stringify(v));
    }
  });

  test('si limpiarListasFavs acepta algo, el resultado tiene exactamente la forma esperada', () => {
    let aceptadas = 0;
    const listaPosible = () => ({ idLista: g.elegir(['1', 2, '']), nombreLista: g.elegir(['Verano', '', 'x'.repeat(41), 5]),
      listaCiudades: g.azar() < 0.8 ? [{ codigoPais: g.elegir(['AR', 'X'.repeat(11), 3]), nombre: g.elegir(['Córdoba', '', null]), extra: g.valor() }] : g.valor() });
    for (const v of [...valores, ...Array.from({ length: 2000 }, () => Array.from({ length: g.entero(0, 3) }, listaPosible))]) {
      const r = internas.limpiarListasFavs(v);
      if (r === null) continue;
      aceptadas++;
      assert.ok(Array.isArray(r));
      for (const lista of r) {
        assert.deepEqual(Object.keys(lista), ['idLista', 'nombreLista', 'listaCiudades']);
        assert.equal(typeof lista.idLista, 'string');
        for (const ciudad of lista.listaCiudades) assert.deepEqual(Object.keys(ciudad), ['codigoPais', 'nombre']);
      }
    }
    assert.ok(aceptadas > 0, 'el generador también produjo listas válidas');
  });
});
