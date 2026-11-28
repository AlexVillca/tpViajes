// ============================================================
// Tests unitarios: prueban de a una las funciones del backend que no dependen de la base ni de la red
// (validaciones, conversiones y el contador del límite de intentos).
// ============================================================
const { describe, test, after } = require('node:test');
const assert = require('node:assert/strict');
const { internas, pool } = require('./ayudantes');

const {
  normalizar, parseJson, validarPassword, validarUsername, emailValido, validarMensaje, ciudadYPaisValidos, filtroValido,
  limpiarListasFavs, leerCookies, leerToken, campoDuplicado, puntajeValido, urlSegura, objetoSimple, visaValida, enValido,
  validarCiudades, ultimosMeses, datosSesion, usuarioPublico, comentarioPublico, valoracionPublica, paisPublico,
  segundosDeBloqueo, registrarFallo, intentosFallidos, MAX_FALLOS, VENTANA_MS, MAX_COMENTARIO, COOKIE_NOMBRE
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
    assert.equal(validarPassword('12345678'), null);
    assert.ok(validarPassword(12345678), 'un número no es una contraseña');
    // bcrypt solo usa 72 bytes: 37 eñes son 74 bytes.
    assert.ok(validarPassword('ñ'.repeat(37)));
    assert.equal(validarPassword('a'.repeat(72)), null);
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
  test('un comentario tiene entre 3 y 1000 caracteres, sin contar los espacios de los costados', () => {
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
      [[ciudad({ atracciones: [atraccion({ ubicacion: { latitud: 91, longitud: 0 } })] })], 'Las coordenadas de "Coliseo" no son válidas.'],
      [[ciudad({ atracciones: [atraccion({ ubicacion: 'en el centro' })] })], 'La ubicación de "Coliseo" no es válida.'],
      [[ciudad({ atracciones: [atraccion({ en: { precio: 'x' } })] })], 'La traducción de "Coliseo" no tiene el formato esperado.']
    ];
    for (const [ciudades, mensaje] of casos) assert.equal(validarCiudades(ciudades), mensaje);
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
      { id: 'c1', mensaje: 'Hola', ciudad: 'Roma', paisId: 'it', usuarioId: 'u1', usuario: 'ana' });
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

describe('contador del límite de intentos', () => {
  test(`después de ${MAX_FALLOS} fallos la cuenta queda frenada y se informa cuánto falta`, () => {
    intentosFallidos.clear();
    for (let i = 0; i < MAX_FALLOS - 1; i++) registrarFallo('cuenta:1');
    assert.equal(segundosDeBloqueo('cuenta:1'), 0, `con ${MAX_FALLOS - 1} fallos todavía puede probar`);
    registrarFallo('cuenta:1');
    const espera = segundosDeBloqueo('cuenta:1');
    assert.ok(espera > 0 && espera <= VENTANA_MS / 1000, `espera ${espera} s`);
    assert.equal(segundosDeBloqueo('cuenta:2'), 0, 'otra cuenta no se ve afectada');
  });

  test('pasada la ventana de 15 minutos, el contador se borra solo', () => {
    intentosFallidos.clear();
    for (let i = 0; i < MAX_FALLOS; i++) registrarFallo('cuenta:1');
    intentosFallidos.get('cuenta:1').desde -= VENTANA_MS; // como si hubieran pasado 15 minutos
    assert.equal(segundosDeBloqueo('cuenta:1'), 0);
    assert.equal(intentosFallidos.has('cuenta:1'), false);
    registrarFallo('cuenta:1');
    assert.equal(intentosFallidos.get('cuenta:1').fallos, 1, 'un fallo nuevo arranca la cuenta de cero');
  });
});
