// ============================================================
// Tests unitarios: prueban de a una las funciones del backend que no dependen de la base ni de la red
// (validaciones, conversiones, el cálculo de los límites de intentos y el sorteo del minijuego).
// ============================================================
const { describe, test, after } = require('node:test');
const assert = require('node:assert/strict');
const { internas, pool } = require('./ayudantes');

const {
  normalizar, parseJson, validarPassword, validarUsername, emailValido, validarMensaje, ciudadYPaisValidos, filtroValido,
  limpiarListasFavs, leerCookies, leerToken, campoDuplicado, puntajeValido, urlSegura, objetoSimple, visaValida, enValido,
  validarCiudades, ultimosMeses, datosSesion, usuarioPublico, comentarioPublico, valoracionPublica, paisPublico,
  segundosDeBloqueo, claveDeIp, redIpv6, resumen, paginaDe, escaparLike, elegirOpciones, nombreParaJuego, variarBandera, crc32,
  preguntaPublica, limpiarPartidas,
  partidas, VIDA_PARTIDA_MS, MAX_PARTIDAS, MAX_COMENTARIO, COOKIE_NOMBRE
} = internas;

// El pool de MySQL se crea al cargar el servidor; acá no se usa, así que se cierra al terminar.
after(() => pool.end());

describe('textos y formatos', () => {
  test('normalizar saca los espacios de los costados y pasa a minúsculas', () => {
    assert.equal(normalizar('  Viajera@Mail.COM '), 'viajera@mail.com');
    assert.equal(normalizar(undefined), '');
    assert.equal(normalizar(null), '');
  });

  test('parseJson acepta texto JSON u objetos ya leídos, y si falla devuelve el valor por defecto', () => {
    assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
    assert.deepEqual(parseJson({ a: 1 }), { a: 1 });
    assert.deepEqual(parseJson('no es json', []), []);
    assert.equal(parseJson(null, 'vacío'), 'vacío');
    assert.equal(parseJson(undefined), null);
  });

  test('leerCookies separa las cookies del encabezado y decodifica los valores', () => {
    const cookies = leerCookies({ headers: { cookie: 'a=1; deruta_token=abc%20def; mal' } });
    assert.equal(cookies.a, '1');
    assert.equal(cookies.deruta_token, 'abc def');
    assert.equal('mal' in cookies, false, 'una parte sin "=" se ignora');
    assert.deepEqual(leerCookies({ headers: {} }), {});
  });

  test('leerToken prefiere la cookie de sesión y si no hay, usa el encabezado Bearer', () => {
    assert.equal(leerToken({ headers: { cookie: `${COOKIE_NOMBRE}=de-la-cookie`, authorization: 'Bearer del-header' } }), 'de-la-cookie');
    assert.equal(leerToken({ headers: { authorization: 'Bearer del-header' } }), 'del-header');
    assert.equal(leerToken({ headers: { authorization: 'Basic otra-cosa' } }), null);
    assert.equal(leerToken({ headers: {} }), null);
  });

  test('ultimosMeses devuelve los n meses que terminan en el actual, del más viejo al más nuevo', () => {
    assert.deepEqual(ultimosMeses(3, new Date(2026, 10, 28)), ['2026-09', '2026-10', '2026-11']);
    // Cruza el cambio de año.
    assert.deepEqual(ultimosMeses(4, new Date(2026, 1, 15)), ['2025-11', '2025-12', '2026-01', '2026-02']);
    assert.equal(ultimosMeses(12).length, 12);
  });
});

describe('validaciones de la cuenta', () => {
  test('la contraseña tiene que tener al menos 8 caracteres y no pasar de 72 bytes', () => {
    assert.equal(validarPassword('1234567'), 'La contraseña debe tener al menos 8 caracteres.');
    assert.equal(validarPassword('mate-y-facturas'), null);
    assert.ok(validarPassword(12345678), 'un número no es una contraseña');
    // bcrypt solo usa 72 bytes: 37 eñes son 74 bytes.
    assert.equal(validarPassword('ñ'.repeat(37)), 'La contraseña puede tener hasta 72 caracteres.', 'antes decía "al menos 8" (informe de evaluación del 03/12/2026)');
    assert.equal(validarPassword('abc-'.repeat(18)), null, '72 bytes justos');
  });

  test('la contraseña no puede ser trivial: repetida, de las más comunes o igual al usuario (informe del 03/12/2026)', () => {
    const facil = 'La contraseña es demasiado fácil de adivinar.';
    for (const clave of ['12345678', 'password', 'Contraseña', 'QWERTYUIOP', 'aaaaaaaa', '        ']) assert.equal(validarPassword(clave), facil, clave);
    assert.equal(validarPassword('Viajero2024', 'viajero2024'), facil, 'igual al usuario');
    assert.equal(validarPassword('Viajero2024', 'otro'), null);
  });

  test('el nombre de usuario no puede tener caracteres invisibles, marcas apiladas ni alfabetos mezclados (informe del 03/12/2026)', () => {
    assert.equal(validarUsername('\u0430dmin'), 'El nombre de usuario no puede mezclar letras de distintos alfabetos.', '"а" cirílica');
    for (const nombre of ['ab\u200B\u200Bcd', 'ana\u202Etext', 'ana\u0000xyz', 'ana  maria', 'za\u0301\u0302\u0303lgo']) {
      assert.equal(validarUsername(nombre), 'El nombre de usuario tiene caracteres no permitidos.', JSON.stringify(nombre));
    }
    for (const nombre of ['viajero', 'Ana María', 'москва', 'juan_2024']) assert.equal(validarUsername(nombre), null, nombre);
  });

  test('el nombre de usuario tiene entre 4 y 20 caracteres y no puede tener "@"', () => {
    assert.equal(validarUsername('viajero'), null);
    assert.ok(validarUsername('abc'));
    assert.ok(validarUsername('  abc  '), 'se cuentan los caracteres sin los espacios de los costados');
    assert.ok(validarUsername('a'.repeat(21)));
    assert.equal(validarUsername('a@bcd'), 'El nombre de usuario no puede contener "@".');
    assert.ok(validarUsername(['lista']));
  });

  test('el email tiene que tener la forma nombre@dominio y entrar en la columna de la base', () => {
    assert.equal(emailValido('viajera@mail.com'), true);
    assert.equal(emailValido('sin-arroba.com'), false);
    assert.equal(emailValido('con espacio@mail.com'), false);
    assert.equal(emailValido(`${'a'.repeat(250)}@m.co`), false, 'más de 254 caracteres');
    assert.equal(emailValido({ email: 'a@b.c' }), false);
  });

  test('campoDuplicado reconoce qué dato se repitió en un error de índice único de MySQL', () => {
    const error = (sqlMessage) => Object.assign(new Error(), { code: 'ER_DUP_ENTRY', sqlMessage });
    assert.equal(campoDuplicado(error("Duplicate entry 'a@b.c' for key 'usuarios.uq_usuarios_email'")), 'email');
    assert.equal(campoDuplicado(error("Duplicate entry 'ana' for key 'usuarios.uq_usuarios_username'")), 'username');
    assert.equal(campoDuplicado(error("Duplicate entry 'x' for key 'otra.tabla'")), null);
    assert.equal(campoDuplicado(Object.assign(new Error(), { code: 'ER_PARSE_ERROR' })), null);
    assert.equal(campoDuplicado(undefined), null);
  });
});

describe('validaciones de comentarios y valoraciones', () => {
  test('un comentario tiene entre 3 y 500 caracteres, sin contar los espacios de los costados', () => {
    assert.equal(validarMensaje('Linda'), null);
    assert.equal(validarMensaje('abc'), null);
    assert.ok(validarMensaje('  ab  '));
    assert.equal(validarMensaje('x'.repeat(MAX_COMENTARIO)), null);
    assert.ok(validarMensaje('x'.repeat(MAX_COMENTARIO + 1)));
    assert.equal(validarMensaje(12345), 'El comentario tiene que ser un texto.');
    assert.equal(validarMensaje({ mensaje: 'hola' }), 'El comentario tiene que ser un texto.');
  });

  test('la ciudad y el país entran en sus columnas (160 y 36 caracteres)', () => {
    assert.equal(ciudadYPaisValidos('Córdoba', 'ar'), true);
    assert.equal(ciudadYPaisValidos('x'.repeat(160), 'y'.repeat(36)), true);
    assert.equal(ciudadYPaisValidos('x'.repeat(161), 'ar'), false);
    assert.equal(ciudadYPaisValidos('Córdoba', 'y'.repeat(37)), false);
    assert.equal(ciudadYPaisValidos('   ', 'ar'), false);
    assert.equal(ciudadYPaisValidos(['Córdoba'], 'ar'), false);
  });

  test('los filtros de la URL tienen que ser un texto (o no venir)', () => {
    assert.equal(filtroValido(undefined), true);
    assert.equal(filtroValido('Córdoba'), true);
    assert.equal(filtroValido(['a', 'b']), false);
    assert.equal(filtroValido({ $ne: '' }), false);
  });

  test('la valoración es un entero de 1 a 5 (acepta el número como texto)', () => {
    assert.equal(puntajeValido(1), 1);
    assert.equal(puntajeValido('5'), 5);
    for (const malo of [0, 6, 2.5, 'tres', null, undefined, NaN]) assert.equal(puntajeValido(malo), null, `rechaza ${malo}`);
  });
});

describe('listas de favoritos', () => {
  test('se guarda solo la forma esperada: id y nombre de la lista y país y nombre de cada ciudad', () => {
    const limpias = limpiarListasFavs([
      { idLista: 7, nombreLista: '  Verano  ', listaCiudades: [{ codigoPais: 'AR', nombre: 'Córdoba', extra: 'se descarta' }], otro: 1 }
    ]);
    assert.deepEqual(limpias, [{ idLista: '7', nombreLista: 'Verano', listaCiudades: [{ codigoPais: 'AR', nombre: 'Córdoba' }] }]);
  });

  test('rechaza listas con otra forma o demasiado grandes', () => {
    const ciudad = { codigoPais: 'AR', nombre: 'Córdoba' };
    const lista = (cambios = {}) => ({ idLista: '1', nombreLista: 'Verano', listaCiudades: [ciudad], ...cambios });
    assert.equal(limpiarListasFavs('no es lista'), null);
    assert.equal(limpiarListasFavs(Array.from({ length: 21 }, (_, i) => lista({ idLista: String(i) }))), null, 'más de 20 listas');
    assert.equal(limpiarListasFavs([lista({ nombreLista: '' })]), null);
    assert.equal(limpiarListasFavs([lista({ nombreLista: 'x'.repeat(41) })]), null);
    assert.equal(limpiarListasFavs([lista({ listaCiudades: 'Córdoba' })]), null);
    assert.equal(limpiarListasFavs([lista({ listaCiudades: Array(501).fill(ciudad) })]), null, 'más de 500 ciudades');
    assert.equal(limpiarListasFavs([lista({ listaCiudades: [{ codigoPais: 'X'.repeat(11), nombre: 'Córdoba' }] })]), null);
    assert.equal(limpiarListasFavs([lista({ listaCiudades: [{ codigoPais: 'AR' }] })]), null);
    assert.deepEqual(limpiarListasFavs([]), []);
  });
});

describe('validaciones del catálogo', () => {
  test('solo se aceptan links http(s) o imágenes de la propia app', () => {
    for (const bueno of [undefined, null, '', 'https://commons.wikimedia.org/x.jpg', 'http://a.b', 'assets/img/foto-1.jpg']) {
      assert.equal(urlSegura(bueno), true, `acepta ${bueno}`);
    }
    for (const malo of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,hola', 'ftp://a.b', 'assets/foto con espacio.jpg', `https://${'a'.repeat(1000)}`, 42]) {
      assert.equal(urlSegura(malo), false, `rechaza ${malo}`);
    }
  });

  test('un objeto simple es de un solo nivel, con textos cortos, números o sí/no', () => {
    assert.equal(objetoSimple({ a: 'texto', b: 1, c: true, d: null }), true);
    assert.equal(objetoSimple({ a: { anidado: 1 } }), false);
    assert.equal(objetoSimple(['lista']), false);
    assert.equal(objetoSimple({ a: 'x'.repeat(1001) }), false);
    assert.equal(objetoSimple(null), false);
  });

  test('la visa indica si es necesaria y una descripción, y puede traer otros datos simples', () => {
    assert.equal(visaValida(null), true);
    assert.equal(visaValida({ necesaria: false, descripcion: 'No hace falta para estadías cortas.' }), true);
    assert.equal(visaValida({ necesaria: true, descripcion: 'Visa electrónica.', costo: 'USD 50' }), true);
    assert.equal(visaValida({ descripcion: 'Falta si es necesaria.' }), false);
    assert.equal(visaValida({ necesaria: 'sí', descripcion: 'x' }), false);
    assert.equal(visaValida({ necesaria: true, descripcion: { anidado: 1 } }), false);
    assert.equal(visaValida('texto'), false);
  });

  test('la traducción al inglés solo puede tener los campos conocidos', () => {
    assert.equal(enValido(undefined, ['nombre'], 100), true);
    assert.equal(enValido({ nombre: 'Rome' }, ['nombre'], 100), true);
    assert.equal(enValido({ apodo: 'x' }, ['nombre'], 100), false);
    assert.equal(enValido({ nombre: 'x'.repeat(101) }, ['nombre'], 100), false);
    assert.equal(enValido({ visa: { descripcion: 'Not needed.' } }, ['visa'], 100), true);
    assert.equal(enValido({ visa: { descripcion: { a: 1 } } }, ['visa'], 100), false);
    assert.equal(enValido(['nombre'], ['nombre'], 100), false);
  });

  const atraccion = (cambios = {}) => ({
    nombre: 'Coliseo', descripcion: 'Anfiteatro romano.', horario: '9 a 19 h', tipo: 'Monumento',
    imagen: 'https://commons.wikimedia.org/coliseo.jpg', paginaWeb: 'https://parcocolosseo.it',
    ubicacion: { direccion: 'Piazza del Colosseo', latitud: 41.89, longitud: 12.49 }, valoracion: 4.8, ...cambios
  });
  const ciudad = (cambios = {}) => ({
    nombre: 'Roma', actividades: 'Caminar.', consejos: 'Reservar.', comentarios: 'Muy linda.',
    infoWikipedia: 'https://es.wikipedia.org/wiki/Roma', atracciones: [atraccion()], en: { nombre: 'Rome' }, ...cambios
  });

  test('validarCiudades acepta una ciudad completa', () => {
    assert.equal(validarCiudades([ciudad()]), null);
    assert.equal(validarCiudades([]), null);
  });

  test('validarCiudades rechaza cada dato inválido con un mensaje que dice cuál es', () => {
    const casos = [
      ['no es lista', 'Las ciudades tienen que ser una lista (máximo 60).'],
      [Array.from({ length: 61 }, (_, i) => ciudad({ nombre: `C${i}` })), 'Las ciudades tienen que ser una lista (máximo 60).'],
      [[null], 'Hay una ciudad vacía.'],
      [[ciudad({ nombre: '  ' })], 'Cada ciudad necesita un nombre (hasta 120 caracteres).'],
      [[ciudad(), ciudad()], 'La ciudad "Roma" está repetida.'],
      [[ciudad({ consejos: 'x'.repeat(3001) })], 'Un texto de Roma es demasiado largo.'],
      [[ciudad({ infoWikipedia: 'javascript:alert(1)' })], 'El link de Wikipedia de Roma no es válido.'],
      [[ciudad({ en: { apodo: 'x' } })], 'La traducción de Roma no tiene el formato esperado.'],
      [[ciudad({ atracciones: Array(31).fill(atraccion()) })], 'Las atracciones de Roma tienen que ser una lista (máximo 30).'],
      [[ciudad({ atracciones: [atraccion({ nombre: '' })] })], 'Cada atracción de Roma necesita un nombre.'],
      [[ciudad({ atracciones: [atraccion({ horario: 'x'.repeat(301) })] })], 'Un texto de "Coliseo" es demasiado largo.'],
      [[ciudad({ atracciones: [atraccion({ imagen: 'javascript:alert(1)' })] })], 'La imagen de "Coliseo" tiene que ser un link http(s).'],
      [[ciudad({ atracciones: [atraccion({ paginaWeb: 'javascript:alert(1)' })] })], 'La página web de "Coliseo" tiene que ser un link http(s).'],
      [[ciudad({ atracciones: [atraccion({ valoracion: 7 })] })], 'La valoración de "Coliseo" tiene que ir de 0 a 5.'],
      [[ciudad({ atracciones: [atraccion({ ubicacion: { latitud: 91, longitud: 0 } })] })], 'Las coordenadas de "Coliseo" no son válidas: completá la latitud y la longitud, o dejá las dos vacías.'],
      [[ciudad({ atracciones: [atraccion({ ubicacion: { latitud: 41.89, longitud: null } })] })], 'Las coordenadas de "Coliseo" no son válidas: completá la latitud y la longitud, o dejá las dos vacías.'],
      [[ciudad({ atracciones: [atraccion({ ubicacion: 'en el centro' })] })], 'La ubicación de "Coliseo" no es válida.'],
      [[ciudad({ atracciones: [atraccion({ en: { precio: 'x' } })] })], 'La traducción de "Coliseo" no tiene el formato esperado.']
    ];
    for (const [ciudades, mensaje] of casos) assert.equal(validarCiudades(ciudades), mensaje);
  });

  test('validarCiudades acepta una atracción sin coordenadas (las dos vacías): no aparece en el mapa', () => {
    assert.equal(validarCiudades([ciudad({ atracciones: [atraccion({ ubicacion: { direccion: 'Piazza del Colosseo', latitud: null, longitud: null } })] })]), null);
    assert.equal(validarCiudades([ciudad({ atracciones: [atraccion({ ubicacion: { direccion: 'Piazza del Colosseo' } })] })]), null);
  });

  test('validarCiudades descarta los textos de relleno de la carga inicial en vez de rechazar el país', () => {
    const ciudades = [ciudad({ atracciones: [atraccion({ imagen: 'url_imagen_1.jpg', paginaWeb: 'No disponible' })] })];
    assert.equal(validarCiudades(ciudades), null);
    assert.equal('imagen' in ciudades[0].atracciones[0], false);
    assert.equal('paginaWeb' in ciudades[0].atracciones[0], false);
  });
});

describe('conversión de filas de la base a la forma que usa el front', () => {
  const fila = { id: 'u1', username: 'ana', email: 'ana@mail.com', password: '$2b$10$hash', mejor_puntaje: 30, listas_favs: '[]', rol: 'admin' };

  test('los datos de sesión nunca llevan la contraseña y el rol solo puede ser admin o usuario', () => {
    assert.deepEqual(datosSesion(fila), { id: 'u1', username: 'ana', email: 'ana@mail.com', rol: 'admin' });
    assert.equal(datosSesion({ ...fila, rol: 'superadmin' }).rol, 'usuario');
    assert.equal(datosSesion({ ...fila, rol: undefined }).rol, 'usuario');
  });

  test('el usuario público trae sus listas leídas y no trae la contraseña ni el rol', () => {
    assert.deepEqual(usuarioPublico(fila), { id: 'u1', username: 'ana', email: 'ana@mail.com', mejorPuntaje: 30, listasFavs: [] });
  });

  test('comentarios y valoraciones pasan de nombres_con_guion a camelCase', () => {
    assert.deepEqual(comentarioPublico({ id: 'c1', mensaje: 'Hola', ciudad: 'Roma', pais_id: 'it', usuario_id: 'u1', usuario: 'ana', created_at: 'x' }),
      { id: 'c1', mensaje: 'Hola', ciudad: 'Roma', paisId: 'it', usuarioId: 'u1', usuario: 'ana', fecha: 'x' });
    assert.deepEqual(valoracionPublica({ id: 'v1', ciudad: 'Roma', pais_id: 'it', usuario_id: 'u1', puntaje: 4 }),
      { id: 'v1', ciudad: 'Roma', paisId: 'it', usuarioId: 'u1', puntaje: 4 });
  });

  test('el país convierte coordenadas a número, visible a sí/no y lee los campos JSON', () => {
    const pais = paisPublico({ id: 'it', nombre: 'Italia', latitud: '41.900000', longitud: null, visible: 1, visa: '{"necesaria":false}', ciudades: '[{"nombre":"Roma"}]', en: null });
    assert.equal(pais.latitud, 41.9);
    assert.equal(pais.longitud, null);
    assert.equal(pais.visible, true);
    assert.deepEqual(pais.visa, { necesaria: false });
    assert.deepEqual(pais.ciudades, [{ nombre: 'Roma' }]);
    assert.equal(pais.en, null);
    assert.deepEqual(paisPublico({ id: 'x', nombre: 'X', visible: 0, ciudades: null }).ciudades, []);
  });
});

describe('límites de intentos', () => {
  const ahora = Date.parse('2026-11-28T12:00:00Z');
  const contador = (cantidad, segundosQueFaltan, tope = 10) => ({ cantidad, tope, vence: new Date(ahora + segundosQueFaltan * 1000) });

  test('segundosDeBloqueo: frenado solo si llegó al tope y todavía no venció, y dice cuánto falta', () => {
    assert.equal(segundosDeBloqueo(null, ahora), 0, 'sin contador');
    assert.equal(segundosDeBloqueo(contador(9, 600), ahora), 0, 'todavía no llegó al tope');
    assert.equal(segundosDeBloqueo(contador(10, 600), ahora), 600, 'llegó al tope');
    assert.equal(segundosDeBloqueo(contador(25, 0.2), ahora), 1, 'redondea para arriba');
    assert.equal(segundosDeBloqueo(contador(25, -1), ahora), 0, 'ya venció');
  });

  test('claveDeIp no guarda la IP tal cual y da lo mismo con o sin prefijo IPv6', () => {
    const clave = claveDeIp('203.0.113.5');
    assert.match(clave, /^[0-9a-f]{32}$/);
    assert.ok(!clave.includes('203'));
    assert.equal(claveDeIp('::ffff:203.0.113.5'), clave, 'IPv4 escrita como IPv6');
    assert.equal(claveDeIp(' 203.0.113.5 '), clave);
    assert.notEqual(claveDeIp('203.0.113.6'), clave);
  });

  test('claveDeIp agrupa las IPv6 por su red /64', () => {
    assert.equal(claveDeIp('2001:db8:0:1::1'), claveDeIp('2001:0DB8:0000:0001:ffff:eeee:dddd:cccc'));
    assert.notEqual(claveDeIp('2001:db8:0:1::1'), claveDeIp('2001:db8:0:2::1'));
  });

  test('redIpv6 completa las abreviaturas y saca los ceros de adelante', () => {
    assert.equal(redIpv6('2001:db8::1'), '2001:db8:0:0');
    assert.equal(redIpv6('2001:0db8:0000:0042:abcd::1'), '2001:db8:0:42');
    assert.equal(redIpv6('::1'), '0:0:0:0');
    assert.equal(redIpv6('fe80::1%eth0'), 'fe80:0:0:0');
  });

  test('resumen da siempre lo mismo para el mismo texto, con largo fijo', () => {
    assert.equal(resumen('ana'), resumen('ana'));
    assert.notEqual(resumen('ana'), resumen('Ana'));
    assert.equal(resumen('x'.repeat(500)).length, 32);
  });
});

describe('páginas y búsquedas del panel', () => {
  test('paginaDe pone valores por defecto, respeta los topes y limpia la búsqueda', () => {
    assert.deepEqual(paginaDe({}), { limite: 50, desde: 0, q: '' });
    assert.deepEqual(paginaDe({ limite: '500', desde: '-3', q: '  roma  ' }), { limite: 200, desde: 0, q: 'roma' });
    assert.deepEqual(paginaDe({ limite: 'mucho', desde: '1.5' }), { limite: 50, desde: 0, q: '' });
    assert.equal(paginaDe({ q: 'x'.repeat(300) }).q.length, 100);
  });

  test('paginaDe rechaza parámetros repetidos (llegan como lista)', () => {
    assert.equal(paginaDe({ q: ['a', 'b'] }), null);
    assert.equal(paginaDe({ limite: ['1', '2'] }), null);
  });

  test('escaparLike hace que %, _ y la barra invertida se busquen como texto', () => {
    assert.equal(escaparLike('50%'), '50\\%');
    assert.equal(escaparLike('a_b'), 'a\\_b');
    assert.equal(escaparLike('c:\\x'), 'c:\\\\x');
    assert.equal(escaparLike('Córdoba'), 'Córdoba');
  });
});

/** Un PNG de 1x1 píxel, armado a mano (firma, IHDR, IDAT e IEND), embebido como lo manda el servidor. */
function pngDePrueba() {
  const zlib = require('node:zlib');
  const bloque = (tipo, datos) => {
    const tipoYDatos = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(tipoYDatos));
    return Buffer.concat([largo, tipoYDatos, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]); // 1x1, 8 bits, color RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloque('IHDR', ihdr), bloque('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0]))), bloque('IEND', Buffer.alloc(0))
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

/** Los bloques de un PNG, con su tipo y si el código de control coincide. */
function bloquesDePng(png) {
  const bloques = [];
  for (let i = 8; i < png.length;) {
    const largo = png.readUInt32BE(i);
    const tipoYDatos = png.subarray(i + 4, i + 8 + largo);
    bloques.push({ tipo: png.toString('latin1', i + 4, i + 8), crcBien: png.readUInt32BE(i + 8 + largo) === crc32(tipoYDatos) });
    i += 12 + largo;
  }
  return bloques;
}

describe('minijuego', () => {
  const paises = ['ar', 'br', 'cl', 'uy', 'py', 'bo'].map(id => ({ id, nombre: id.toUpperCase() }));

  test('elegirOpciones no pone juntos dos países con la misma bandera, como las dos partes de Egipto (informe de evaluación del 03/12/2026)', () => {
    const conRepetidas = [
      ...paises.map(p => ({ ...p, bandera: `${p.id}.png` })),
      { id: 'eg-af', nombre: 'Egipto (parte africana)', bandera: 'eg.png' },
      { id: 'eg-as', nombre: 'Egipto (parte asiática)', bandera: 'eg.png' }
    ];
    for (let i = 0; i < 300; i++) {
      const opciones = elegirOpciones(conRepetidas);
      assert.equal(opciones.length, 4);
      assert.equal(new Set(opciones.map(p => p.bandera)).size, 4);
    }
  });

  test('nombreParaJuego saca la aclaración entre paréntesis del final y deja el resto igual', () => {
    assert.equal(nombreParaJuego('Egipto (parte asiática)'), 'Egipto');
    assert.equal(nombreParaJuego('Turkey (European part)'), 'Turkey');
    assert.equal(nombreParaJuego('Myanmar (Birmania)'), 'Myanmar');
    assert.equal(nombreParaJuego('Argentina'), 'Argentina');
    assert.equal(nombreParaJuego(null), '');
  });

  test('crc32 da el código de control conocido de los PNG (el del bloque IEND)', () => {
    assert.equal(crc32(Buffer.from('IEND', 'latin1')), 0xae426082);
  });

  test('variarBandera cambia los bytes de un PNG en cada pregunta, pero sigue siendo un PNG válido (informe de evaluación del 03/12/2026)', () => {
    const png = pngDePrueba();
    const a = variarBandera(png);
    const b = variarBandera(png);
    assert.notEqual(a, png);
    assert.notEqual(a, b, 'dos preguntas con la misma bandera no mandan los mismos bytes');
    for (const variada of [a, b]) {
      const bloques = bloquesDePng(Buffer.from(variada.split(',')[1], 'base64'));
      assert.deepEqual(bloques.map(x => x.tipo), ['IHDR', 'IDAT', 'tEXt', 'IEND'], 'el dato nuevo va justo antes del final');
      for (const bloque of bloques) assert.ok(bloque.crcBien, `el código de control de ${bloque.tipo} es correcto`);
    }
    // Lo que no es un PNG embebido (un SVG, una dirección o un PNG cortado) vuelve sin cambios.
    for (const otra of ['data:image/svg+xml;base64,PHN2Zy8+', 'https://banderas.ejemplo/ar.png', 'data:image/png;base64,AAAA', null]) {
      assert.equal(variarBandera(otra), otra);
    }
  });

  test('elegirOpciones devuelve cuatro países distintos, sin repetir', () => {
    for (let i = 0; i < 200; i++) {
      const opciones = elegirOpciones(paises);
      assert.equal(opciones.length, 4);
      assert.equal(new Set(opciones.map(p => p.id)).size, 4);
    }
  });

  test('la mezcla es pareja: cada país sale primero más o menos la misma cantidad de veces', () => {
    const primeros = new Map();
    const vueltas = 6000;
    for (let i = 0; i < vueltas; i++) {
      const id = elegirOpciones(paises)[0].id;
      primeros.set(id, (primeros.get(id) || 0) + 1);
    }
    for (const pais of paises) {
      const veces = primeros.get(pais.id) || 0;
      // Lo esperado es 1000 por país. El margen (±150) es más de cinco veces el desvío normal del sorteo,
      // así que una mezcla pareja no falla por mala suerte; una despareja (como sort con Math.random) sí.
      assert.ok(veces > 850 && veces < 1150, `${pais.id} salió primero ${veces} veces`);
    }
  });

  test('preguntaPublica no deja ver cuál es la correcta', () => {
    const pregunta = { correcta: 'ar', bandera: 'https://banderas/ar.svg', opciones: paises.slice(0, 4), errores: 1 };
    assert.deepEqual(Object.keys(preguntaPublica(pregunta)).sort(), ['bandera', 'opciones']);
    assert.equal(preguntaPublica(null), null);
  });

  test('limpiarPartidas borra las abandonadas y, si igual sobran, las más viejas', () => {
    partidas.clear();
    const ahora = Date.now();
    partidas.set('vieja', { usada: ahora - VIDA_PARTIDA_MS - 1 });
    partidas.set('nueva', { usada: ahora });
    limpiarPartidas(ahora);
    assert.deepEqual([...partidas.keys()], ['nueva']);
    for (let i = 0; i < MAX_PARTIDAS + 5; i++) partidas.set(`p${i}`, { usada: ahora });
    limpiarPartidas(ahora);
    assert.ok(partidas.size < MAX_PARTIDAS);
    assert.ok(!partidas.has('nueva') && partidas.has(`p${MAX_PARTIDAS + 4}`), 'se van primero las más viejas');
    partidas.clear();
  });
});
