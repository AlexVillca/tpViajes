// ============================================================
// Tests del panel de administración (/admin/...): permisos, catálogo, moderación, reportes, usuarios,
// estadísticas, mensajes de contacto y registro de acciones. Usan la base en memoria (db/test/base-en-memoria.js).
// ============================================================
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { levantar, apagar, baseNueva, pedir, tokenDe, internas } = require('./ayudantes');

let base;
let admin;
let ana;
let beto;
const tokenAdmin = () => tokenDe(admin);

const coliseo = { nombre: 'Coliseo', descripcion: 'Anfiteatro.', tipo: 'Monumento', en: { nombre: 'Colosseum' } };
const roma = { nombre: 'Roma', actividades: 'Caminar.', consejos: 'Reservar.', comentarios: 'Linda.', atracciones: [coliseo], en: { nombre: 'Rome' } };

before(levantar);
after(apagar);
beforeEach(() => {
  base = baseNueva();
  admin = base.agregarUsuario({ username: 'admin', email: 'admin@mail.com', rol: 'admin' });
  ana = base.agregarUsuario({ username: 'anabel', email: 'ana@mail.com' });
  beto = base.agregarUsuario({ username: 'beto', email: 'beto@mail.com' });
  base.agregarPais({ id: 'it', nombre: 'Italia', codigo: 'IT', ciudades: [roma], visa: { necesaria: false, descripcion: 'No hace falta.' } });
  base.agregarPais({ id: 'zz', nombre: 'Atlántida', codigo: 'ZZ', visible: false });
});

const ultimaAccion = () => base.tablas.admin_registro.at(-1);

describe('permisos', () => {
  const rutas = [
    ['GET', '/admin/resumen'], ['GET', '/admin/paises'], ['PATCH', '/admin/paises/it'], ['GET', '/admin/comentarios'],
    ['DELETE', '/admin/comentarios/x'], ['GET', '/admin/reportes'], ['DELETE', '/admin/reportes/x'], ['GET', '/admin/usuarios'],
    ['DELETE', '/admin/usuarios/x/bloqueo'], ['GET', '/admin/estadisticas'], ['GET', '/admin/registro'],
    ['GET', '/admin/mensajes'], ['DELETE', '/admin/mensajes/x']
  ];

  test('todas las rutas del panel piden sesión (401) y rol de admin (403)', async () => {
    for (const [metodo, ruta] of rutas) {
      assert.equal((await pedir(metodo, ruta)).status, 401, `${metodo} ${ruta} sin sesión`);
      const comoUsuario = await pedir(metodo, ruta, { token: tokenDe(ana) });
      assert.equal(comoUsuario.status, 403, `${metodo} ${ruta} como usuario`);
      assert.equal(comoUsuario.cuerpo.error, 'Solo para administradores.');
    }
  });

  test('si a alguien le sacan el rol, deja de entrar al instante aunque su token diga "admin"', async () => {
    const token = tokenDe(admin);
    base.tablas.usuarios.find(u => u.id === admin.id).rol = 'usuario';
    assert.equal((await pedir('GET', '/admin/resumen', { token })).status, 403);
  });
});

describe('resumen (GET /admin/resumen)', () => {
  test('cuenta usuarios, comentarios, valoraciones, países, ocultos y comentarios reportados', async () => {
    const c1 = base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Uno' });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: beto, mensaje: 'Dos' });
    base.agregarValoracion({ paisId: 'it', ciudad: 'Roma', usuario: ana, puntaje: 5 });
    base.agregarReporte({ comentario: c1, usuario: beto });
    base.agregarReporte({ comentario: c1, usuario: admin });
    const r = await pedir('GET', '/admin/resumen', { token: tokenAdmin() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo, { usuarios: 3, comentarios: 2, valoraciones: 1, paises: 2, paisesOcultos: 1, reportes: 1 });
  });
});

describe('catálogo (GET y PATCH /admin/paises)', () => {
  test('el panel ve también los países ocultos', async () => {
    const r = await pedir('GET', '/admin/paises', { token: tokenAdmin() });
    assert.deepEqual(r.cuerpo.map(p => p.nombre), ['Atlántida', 'Italia']);
  });

  test('ocultar y mostrar un país queda en el registro con su propia acción', async () => {
    assert.equal((await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { visible: false } })).cuerpo.visible, false);
    assert.equal(ultimaAccion().accion, 'ocultar_pais');
    await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { visible: true } });
    assert.equal(ultimaAccion().accion, 'mostrar_pais');
    assert.equal(ultimaAccion().objetivo, 'Italia');
    assert.equal(ultimaAccion().usuario, 'admin');
  });

  test('edita los textos en español y en inglés (edición bilingüe)', async () => {
    const r = await pedir('PATCH', '/admin/paises/it', {
      token: tokenAdmin(), cuerpo: { capital: 'Roma', clima: 'Templado.', en: { capital: 'Rome', clima: 'Mild.' } }
    });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.capital, 'Roma');
    assert.deepEqual(r.cuerpo.en, { capital: 'Rome', clima: 'Mild.' });
    assert.equal(ultimaAccion().accion, 'editar_pais');
  });

  test('edita la visa: si hace falta y su descripción, sin perder otros datos como el costo', async () => {
    const visa = { necesaria: true, descripcion: 'Visa electrónica.', costo: 'USD 50' };
    const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { visa, en: { visa: { descripcion: 'E-visa.' } } } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.visa, visa);
    assert.equal(r.cuerpo.en.visa.descripcion, 'E-visa.');
    const mala = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { visa: { descripcion: 'Sin decir si hace falta.' } } });
    assert.equal(mala.status, 400);
    assert.equal(mala.cuerpo.error, 'La visa tiene que indicar si es necesaria (sí/no) y una descripción.');
  });

  test('edita los textos de las ciudades en los dos idiomas', async () => {
    const ciudades = [{ ...roma, consejos: 'Reservar con tiempo.', en: { nombre: 'Rome', consejos: 'Book ahead.', actividades: 'Walk.', comentarios: 'Lovely.' } }];
    const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades } });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.ciudades[0].consejos, 'Reservar con tiempo.');
    assert.equal(r.cuerpo.ciudades[0].en.consejos, 'Book ahead.');
  });

  test('agregar una ciudad la guarda y la anota en el registro como "agregar_ciudad"', async () => {
    const florencia = { nombre: 'Florencia', latitud: 43.7696, longitud: 11.2558, actividades: 'Museos.', consejos: '', comentarios: '', atracciones: [], en: { nombre: 'Florence' } };
    const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [roma, florencia] } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.ciudades.map(c => c.nombre), ['Roma', 'Florencia']);
    assert.equal(r.cuerpo.ciudades[1].latitud, 43.7696, 'el centro de la ciudad se guarda');
    const acciones = base.tablas.admin_registro.map(a => [a.accion, a.objetivo]);
    assert.deepEqual(acciones, [['editar_pais', 'Italia'], ['agregar_ciudad', 'Florencia (Italia)']]);
  });

  test('una ciudad nueva tiene que traer sus coordenadas válidas (no vacías, no fuera de rango, no 0 y 0)', async () => {
    const florencia = { nombre: 'Florencia', actividades: 'Museos.', consejos: '', comentarios: '', atracciones: [] };
    const mensaje = 'Las coordenadas de la ciudad "Florencia" no son válidas: completá la latitud (-90 a 90) y la longitud (-180 a 180).';
    for (const coordenadas of [{}, { latitud: 43.7 }, { latitud: 0, longitud: 0 }, { latitud: 143.7, longitud: 11.2 }, { latitud: '43.7', longitud: '11.2' }]) {
      const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [roma, { ...florencia, ...coordenadas }] } });
      assert.equal(r.status, 400, JSON.stringify(coordenadas));
      assert.equal(r.cuerpo.error, mensaje);
    }
  });

  test('una atracción nueva tiene que venir completa; una que ya existía puede seguir incompleta', async () => {
    const completa = { nombre: 'Foro Romano', tipo: 'Ruinas', descripcion: 'El centro de la Roma antigua.', imagen: 'https://ejemplo.com/foro.jpg', ubicacion: { direccion: '', latitud: 41.8925, longitud: 12.4853 } };
    const casos = [
      [{ descripcion: '  ' }, 'La atracción "Foro Romano" necesita una descripción.'],
      [{ tipo: undefined }, 'La atracción "Foro Romano" necesita un tipo.'],
      [{ imagen: '' }, 'La atracción "Foro Romano" necesita una imagen (link http o https).'],
      [{ ubicacion: { direccion: 'Via', latitud: null, longitud: null } }, 'La atracción "Foro Romano" necesita su latitud y su longitud.'],
      [{ ubicacion: { direccion: 'Via', latitud: 0, longitud: 0 } }, 'La atracción "Foro Romano" necesita su latitud y su longitud.']
    ];
    for (const [cambio, error] of casos) {
      const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [{ ...roma, atracciones: [...roma.atracciones, { ...completa, ...cambio }] }] } });
      assert.equal(r.status, 400, error);
      assert.equal(r.cuerpo.error, error);
    }
    const ok = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [{ ...roma, atracciones: [...roma.atracciones, completa] }] } });
    assert.equal(ok.status, 200);
    // El Coliseo ya estaba guardado: cambiarle un texto no obliga a completar lo que le faltaba.
    base.tablas.paises.find(p => p.id === 'it').ciudades = JSON.stringify([{ ...roma, atracciones: [{ nombre: 'Coliseo' }] }]);
    const viejo = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [{ ...roma, atracciones: [{ nombre: 'Coliseo', horario: '9 a 19' }] }] } });
    assert.equal(viejo.status, 200);
  });

  test('no acepta ciudades ni atracciones repetidas sin importar mayúsculas ni tildes, ni nombres nuevos con espacios en los costados (informe del 03/12/2026)', async () => {
    const florencia = { nombre: 'Florencia', latitud: 43.7696, longitud: 11.2558, actividades: '', consejos: '', comentarios: '', atracciones: [] };
    const casos = [
      [[roma, florencia, { ...florencia, nombre: 'FLORENCIA' }], 'La ciudad "FLORENCIA" está repetida.'],
      [[roma, { ...florencia, nombre: '  Florencia  ' }], 'El nombre de la ciudad "Florencia" no puede empezar ni terminar con espacios.'],
      [[{ ...roma, atracciones: [...roma.atracciones, { ...roma.atracciones[0], nombre: roma.atracciones[0].nombre.toUpperCase() }] }],
        `La atracción "${roma.atracciones[0].nombre.toUpperCase()}" está repetida en Roma.`]
    ];
    for (const [ciudades, error] of casos) {
      const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades } });
      assert.equal(r.status, 400, error);
      assert.equal(r.cuerpo.error, error);
    }
  });

  test('rechaza datos inválidos con un mensaje que dice cuál es', async () => {
    const casos = [
      [{ capital: 42 }, 'El campo capital no es válido.'],
      [{ nombre: '   ' }, 'El país necesita un nombre.'],
      [{ visible: 'sí' }, 'visible tiene que ser verdadero o falso.'],
      [{ en: { apodo: 'x' } }, 'La traducción del país no tiene el formato esperado.'],
      [{ ciudades: [roma, roma] }, 'La ciudad "Roma" está repetida.'],
      [{ ciudades: [{ ...roma, atracciones: [{ ...coliseo, imagen: 'javascript:alert(1)' }] }] }, 'La imagen de "Coliseo" tiene que ser un link http(s).'],
      [{}, 'No hay cambios para guardar.']
    ];
    for (const [cuerpo, error] of casos) {
      const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo });
      assert.equal(r.status, 400, JSON.stringify(cuerpo).slice(0, 60));
      assert.equal(r.cuerpo.error, error);
    }
    assert.equal(base.tablas.admin_registro.length, 0, 'lo rechazado no queda en el registro');
  });

  test('deja quitar una ciudad que nadie usa y la anota en el registro como "quitar_ciudad"', async () => {
    base.tablas.paises.find(p => p.id === 'it').ciudades = JSON.stringify([roma, { nombre: 'Milán' }]);
    const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [roma] } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.ciudades.map(c => c.nombre), ['Roma']);
    const acciones = base.tablas.admin_registro.map(a => [a.accion, a.objetivo]);
    assert.deepEqual(acciones, [['editar_pais', 'Italia'], ['quitar_ciudad', 'Milán (Italia)']]);
  });

  test('no deja quitar una ciudad que se usa: comentarios, valoraciones, favoritos y viajes la buscan por el nombre', async () => {
    const usos = [
      ['tiene comentarios', () => base.agregarComentario({ paisId: 'it', ciudad: 'Milán', usuario: ana, mensaje: 'Linda.' })],
      ['tiene valoraciones', () => base.agregarValoracion({ paisId: 'it', ciudad: 'Milán', usuario: ana, puntaje: 4 })],
      ['está en listas de favoritos', () => { ana.listas_favs = JSON.stringify([{ idLista: 1, nombreLista: 'Italia', listaCiudades: [{ codigoPais: 'IT', nombre: 'Milán' }] }]); }],
      ['está en viajes', () => base.tablas.viajes.push({ id: 'v1', usuario_id: ana.id, nombre: 'Italia', dias: JSON.stringify([{ atracciones: [{ paisId: 'it', ciudad: 'Milán', nombre: 'Duomo' }] }]) })]
    ];
    base.tablas.paises.find(p => p.id === 'it').ciudades = JSON.stringify([roma, { nombre: 'Milán' }]);
    for (const [motivo, usar] of usos) {
      Object.assign(base.tablas, { comentarios: [], valoraciones: [], viajes: [] });
      ana.listas_favs = '[]';
      usar();
      const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [roma] } });
      assert.equal(r.status, 400, motivo);
      assert.equal(r.cuerpo.error, `La ciudad "Milán" no se puede quitar porque ${motivo}: esos datos la encuentran por el nombre.`);
      assert.equal(JSON.parse(base.tablas.paises.find(p => p.id === 'it').ciudades).length, 2, 'no se guardó nada');
    }
    assert.equal(base.tablas.admin_registro.length, 0);
  });

  test('una atracción puede quedar sin coordenadas (las dos vacías), pero no con una sola', async () => {
    const sinCoordenadas = { ...coliseo, ubicacion: { direccion: 'Piazza del Colosseo', latitud: null, longitud: null } };
    const r = await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [{ ...roma, atracciones: [sinCoordenadas] }] } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.ciudades[0].atracciones[0].ubicacion, { direccion: 'Piazza del Colosseo', latitud: null, longitud: null });
    const unaSola = { ...coliseo, ubicacion: { direccion: '', latitud: 41.89, longitud: null } };
    assert.equal((await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { ciudades: [{ ...roma, atracciones: [unaSola] }] } })).status, 400);
  });

  test('un país que no existe responde 404', async () => {
    assert.equal((await pedir('PATCH', '/admin/paises/no-existe', { token: tokenAdmin(), cuerpo: { capital: 'X' } })).status, 404);
  });
});

describe('moderación de comentarios', () => {
  test('GET /admin/comentarios lista todos, los más nuevos primero, con el nombre del país', async () => {
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Viejo' });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: beto, mensaje: 'Nuevo' });
    const r = await pedir('GET', '/admin/comentarios', { token: tokenAdmin() });
    assert.deepEqual(r.cuerpo.map(c => c.mensaje), ['Nuevo', 'Viejo']);
    assert.equal(r.cuerpo[0].pais, 'Italia');
    assert.ok(r.cuerpo[0].fecha);
  });

  test('trae de a páginas con ?limite y ?desde, sin repetir ni saltear comentarios', async () => {
    for (let i = 0; i < 60; i++) base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: `Comentario ${i}` });
    const primera = await pedir('GET', '/admin/comentarios?limite=50', { token: tokenAdmin() });
    const segunda = await pedir('GET', '/admin/comentarios?limite=50&desde=50', { token: tokenAdmin() });
    assert.equal(primera.cuerpo.length, 50);
    assert.equal(segunda.cuerpo.length, 10);
    assert.equal(primera.cuerpo[0].mensaje, 'Comentario 59', 'los más nuevos primero');
    assert.equal(new Set([...primera.cuerpo, ...segunda.cuerpo].map(c => c.id)).size, 60);
    assert.equal((await pedir('GET', '/admin/comentarios', { token: tokenAdmin() })).cuerpo.length, 50, 'sin ?limite trae 50');
  });

  test('busca en el texto, el autor, la ciudad y el país, sin distinguir mayúsculas ni acentos', async () => {
    base.agregarPais({ id: 'ar', nombre: 'Argentina', codigo: 'AR', ciudades: [{ nombre: 'Córdoba' }] });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Pasta riquísima' });
    base.agregarComentario({ paisId: 'ar', ciudad: 'Córdoba', usuario: beto, mensaje: 'Sierras lindas' });
    const buscar = async (q) => (await pedir('GET', `/admin/comentarios?q=${encodeURIComponent(q)}`, { token: tokenAdmin() })).cuerpo.map(c => c.mensaje);
    assert.deepEqual(await buscar('RIQUISIMA'), ['Pasta riquísima'], 'por el texto');
    assert.deepEqual(await buscar('beto'), ['Sierras lindas'], 'por el autor');
    assert.deepEqual(await buscar('cordoba'), ['Sierras lindas'], 'por la ciudad');
    assert.deepEqual(await buscar('ital'), ['Pasta riquísima'], 'por el país');
    assert.deepEqual(await buscar('zzz'), []);
  });

  test('en la búsqueda, % y _ son texto común y no comodines', async () => {
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Descuento del 50% en museos' });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Sin descuento' });
    const buscar = async (q) => (await pedir('GET', `/admin/comentarios?q=${encodeURIComponent(q)}`, { token: tokenAdmin() })).cuerpo.map(c => c.mensaje);
    assert.deepEqual(await buscar('50%'), ['Descuento del 50% en museos']);
    assert.deepEqual(await buscar('%'), ['Descuento del 50% en museos'], 'un % solo encuentra los que tienen un %');
    assert.deepEqual(await buscar('_'), [], 'un _ no es "cualquier letra"');
  });

  test('una búsqueda o una página repetidas en la URL se rechazan', async () => {
    assert.equal((await pedir('GET', '/admin/comentarios?q=a&q=b', { token: tokenAdmin() })).status, 400);
    assert.equal((await pedir('GET', '/admin/usuarios?desde=0&desde=5', { token: tokenAdmin() })).status, 400);
    assert.equal((await pedir('GET', '/admin/mensajes?limite=1&limite=2', { token: tokenAdmin() })).status, 400);
  });

  test('borrar un comentario lo saca, borra sus reportes y queda en el registro con el texto', async () => {
    const c = base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Ofensivo' });
    base.agregarReporte({ comentario: c, usuario: beto });
    assert.equal((await pedir('DELETE', `/admin/comentarios/${c.id}`, { token: tokenAdmin() })).status, 204);
    assert.equal(base.tablas.comentarios.length, 0);
    assert.equal(base.tablas.reportes.length, 0);
    assert.equal(ultimaAccion().accion, 'borrar_comentario');
    assert.equal(ultimaAccion().objetivo, 'anabel en Roma');
    assert.equal((await pedir('DELETE', `/admin/comentarios/${c.id}`, { token: tokenAdmin() })).status, 404);
  });
});

describe('comentarios reportados (/admin/reportes)', () => {
  test('lista solo los comentarios con reportes, los más reportados primero', async () => {
    const poco = base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Un reporte' });
    const mucho = base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Dos reportes' });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Sin reportes' });
    base.agregarReporte({ comentario: poco, usuario: beto });
    base.agregarReporte({ comentario: mucho, usuario: beto });
    base.agregarReporte({ comentario: mucho, usuario: admin });
    const r = await pedir('GET', '/admin/reportes', { token: tokenAdmin() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(c => [c.mensaje, c.reportes]), [['Dos reportes', 2], ['Un reporte', 1]]);
    assert.equal(r.cuerpo[0].pais, 'Italia');
    assert.equal(r.cuerpo[0].usuario, 'anabel');
    assert.ok(r.cuerpo[0].ultimoReporte);
  });

  test('descartar los reportes deja el comentario publicado y lo anota en el registro', async () => {
    const c = base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Está bien' });
    base.agregarReporte({ comentario: c, usuario: beto });
    assert.equal((await pedir('DELETE', `/admin/reportes/${c.id}`, { token: tokenAdmin() })).status, 204);
    assert.equal(base.tablas.comentarios.length, 1);
    assert.equal(base.tablas.reportes.length, 0);
    assert.equal(ultimaAccion().accion, 'descartar_reportes');
    assert.deepEqual(JSON.parse(ultimaAccion().detalle), { reportes: 1, mensaje: 'Está bien' });
  });

  test('descartar sin reportes o de un comentario que no existe responde 404', async () => {
    const c = base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Sin reportes' });
    assert.equal((await pedir('DELETE', `/admin/reportes/${c.id}`, { token: tokenAdmin() })).cuerpo.error, 'Ese comentario no tiene reportes.');
    assert.equal((await pedir('DELETE', '/admin/reportes/no-existe', { token: tokenAdmin() })).status, 404);
  });
});

describe('usuarios (/admin/usuarios)', () => {
  test('lista las cuentas sin datos sensibles: ni email ni contraseña', async () => {
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: ana, mensaje: 'Hola' });
    base.agregarValoracion({ paisId: 'it', ciudad: 'Roma', usuario: ana, puntaje: 4 });
    const r = await pedir('GET', '/admin/usuarios', { token: tokenAdmin() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(u => u.username), ['beto', 'anabel', 'admin'], 'las más nuevas primero');
    const fila = r.cuerpo.find(u => u.username === 'anabel');
    assert.deepEqual(Object.keys(fila).sort(), ['alta', 'bloqueoSegundos', 'comentarios', 'id', 'mejorPuntaje', 'rol', 'username', 'valoraciones']);
    assert.deepEqual([fila.rol, fila.comentarios, fila.valoraciones, fila.bloqueoSegundos], ['usuario', 1, 1, 0]);
    assert.equal(r.cuerpo.find(u => u.username === 'admin').rol, 'admin');
    assert.doesNotMatch(JSON.stringify(r.cuerpo), /@mail\.com|\$2[aby]\$/, 'no aparece ningún email ni hash');
  });

  test('muestra quién está frenado y el admin lo puede desbloquear para que vuelva a entrar', async () => {
    for (let i = 0; i < internas.MAX_FALLOS; i++) await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'mala' } });
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-segura' } })).status, 429);
    const lista = await pedir('GET', '/admin/usuarios', { token: tokenAdmin() });
    assert.ok(lista.cuerpo.find(u => u.username === 'anabel').bloqueoSegundos > 0);

    assert.equal((await pedir('DELETE', `/admin/usuarios/${ana.id}/bloqueo`, { token: tokenAdmin() })).status, 204);
    assert.equal(base.tablas.limites.length, 0, 'se borran el contador de la IP y el de la cuenta');
    assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-segura' } })).status, 200);
    assert.equal(ultimaAccion().accion, 'desbloquear_usuario');
    assert.equal(ultimaAccion().objetivo, 'anabel');
  });

  test('las cuentas con intentos frenados aparecen primero, aunque sean las más viejas', async () => {
    for (let i = 0; i < internas.MAX_FALLOS; i++) {
      await pedir('POST', '/login', { cuerpo: { usuario: 'admin', password: 'mala' }, encabezados: { 'X-Forwarded-For': '203.0.113.5' } });
    }
    const r = await pedir('GET', '/admin/usuarios', { token: tokenAdmin() });
    assert.deepEqual(r.cuerpo.map(u => u.username), ['admin', 'beto', 'anabel']);
    assert.ok(r.cuerpo[0].bloqueoSegundos > 0 && r.cuerpo[0].bloqueoSegundos <= internas.VENTANA_MS / 1000);
    assert.equal(r.cuerpo[1].bloqueoSegundos, 0);
  });

  test('trae de a páginas y busca por nombre de usuario', async () => {
    const nombres = Array.from({ length: 55 }, (_, i) => `viajero${i}`);
    for (const nombre of nombres) base.agregarUsuario({ username: nombre, email: `${nombre}@mail.com` });
    const primera = await pedir('GET', '/admin/usuarios?limite=50', { token: tokenAdmin() });
    const segunda = await pedir('GET', '/admin/usuarios?limite=50&desde=50', { token: tokenAdmin() });
    assert.equal(primera.cuerpo.length, 50);
    assert.equal(segunda.cuerpo.length, 8, '55 nuevas más las 3 de siempre');
    const encontradas = (await pedir('GET', '/admin/usuarios?q=VIAJERO1', { token: tokenAdmin() })).cuerpo.map(u => u.username);
    assert.deepEqual(encontradas.sort(), nombres.filter(n => n.startsWith('viajero1')).sort());
  });

  test('desbloquear a alguien que no estaba frenado no hace nada ni lo anota; una cuenta inexistente da 404', async () => {
    assert.equal((await pedir('DELETE', `/admin/usuarios/${beto.id}/bloqueo`, { token: tokenAdmin() })).status, 204);
    assert.equal(base.tablas.admin_registro.length, 0);
    assert.equal((await pedir('DELETE', '/admin/usuarios/no-existe/bloqueo', { token: tokenAdmin() })).status, 404);
  });
});

describe('mensajes de contacto (/admin/mensajes)', () => {
  test('lista los mensajes, los más nuevos primero, con nombre, email y fecha', async () => {
    base.agregarMensaje({ nombre: 'Lucía', mensaje: 'El primero de todos.' });
    base.agregarMensaje({ nombre: 'Tomás', email: 'tomas@mail.com', mensaje: 'El segundo mensaje.' });
    const r = await pedir('GET', '/admin/mensajes', { token: tokenAdmin() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(m => m.nombre), ['Tomás', 'Lucía']);
    assert.deepEqual(Object.keys(r.cuerpo[0]).sort(), ['email', 'fecha', 'id', 'mensaje', 'nombre']);
    assert.equal(r.cuerpo[0].email, 'tomas@mail.com');
  });

  test('trae de a páginas', async () => {
    for (let i = 0; i < 60; i++) base.agregarMensaje({ nombre: `Persona ${i}` });
    assert.equal((await pedir('GET', '/admin/mensajes', { token: tokenAdmin() })).cuerpo.length, 50);
    assert.equal((await pedir('GET', '/admin/mensajes?limite=50&desde=50', { token: tokenAdmin() })).cuerpo.length, 10);
  });

  test('borrar un mensaje lo saca de la base y en el registro queda solo el nombre', async () => {
    const m = base.agregarMensaje({ nombre: 'Lucía', mensaje: 'Algo privado que no tiene que quedar guardado.' });
    assert.equal((await pedir('DELETE', `/admin/mensajes/${m.id}`, { token: tokenAdmin() })).status, 204);
    assert.equal(base.tablas.mensajes_contacto.length, 0);
    assert.deepEqual([ultimaAccion().accion, ultimaAccion().objetivo, ultimaAccion().detalle], ['borrar_mensaje', 'Lucía', null]);
    assert.equal((await pedir('DELETE', `/admin/mensajes/${m.id}`, { token: tokenAdmin() })).status, 404);
  });

  test('lo que alguien manda desde la página de contacto aparece en el panel', async () => {
    await pedir('POST', '/contacto', { cuerpo: { nombre: 'Lucía', email: 'lucia@mail.com', mensaje: 'Me encantó la app, gracias.' } });
    const r = await pedir('GET', '/admin/mensajes', { token: tokenAdmin() });
    assert.equal(r.cuerpo[0].mensaje, 'Me encantó la app, gracias.');
  });
});

describe('estadísticas para los gráficos (GET /admin/estadisticas)', () => {
  const lista = (id, ...ciudades) => ({ idLista: id, nombreLista: id, listaCiudades: ciudades.map(([codigoPais, nombre]) => ({ codigoPais, nombre })) });

  test('las ciudades más guardadas cuentan cuentas, no listas: una ciudad en dos listas de la misma cuenta suma uno', async () => {
    base.tablas.paises.find(p => p.id === 'it').ciudades = JSON.stringify([roma, { ...roma, nombre: 'Florencia' }]);
    base.tablas.usuarios.find(u => u.id === ana.id).listas_favs = JSON.stringify([lista('a', ['IT', 'Roma']), lista('b', ['IT', 'Roma'], ['IT', 'Florencia'])]);
    base.tablas.usuarios.find(u => u.id === beto.id).listas_favs = JSON.stringify([lista('c', ['IT', 'Roma'])]);
    const r = await pedir('GET', '/admin/estadisticas', { token: tokenAdmin() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.ciudadesMasGuardadas, [
      { ciudad: 'Roma', paisId: 'it', pais: 'Italia', cuentas: 2 },
      { ciudad: 'Florencia', paisId: 'it', pais: 'Italia', cuentas: 1 }
    ]);
  });

  test('una ciudad que no está en el catálogo no aparece entre las más guardadas (informe de evaluación del 03/12/2026)', async () => {
    base.tablas.usuarios.find(u => u.id === ana.id).listas_favs = JSON.stringify([lista('a', ['IT', 'Roma'], ['IT', 'Ciudad Inventada'], ['XX', 'Roma'])]);
    const r = await pedir('GET', '/admin/estadisticas', { token: tokenAdmin() });
    assert.deepEqual(r.cuerpo.ciudadesMasGuardadas, [{ ciudad: 'Roma', paisId: 'it', pais: 'Italia', cuentas: 1 }]);
  });

  test('las mejor valoradas muestran el promedio con un decimal y cuántos votos tiene cada una', async () => {
    base.agregarValoracion({ paisId: 'it', ciudad: 'Roma', usuario: ana, puntaje: 5 });
    base.agregarValoracion({ paisId: 'it', ciudad: 'Roma', usuario: beto, puntaje: 4 });
    base.agregarValoracion({ paisId: 'it', ciudad: 'Florencia', usuario: ana, puntaje: 3 });
    const r = await pedir('GET', '/admin/estadisticas', { token: tokenAdmin() });
    assert.deepEqual(r.cuerpo.ciudadesMejorValoradas, [
      { ciudad: 'Roma', paisId: 'it', pais: 'Italia', promedio: 4.5, votos: 2 },
      { ciudad: 'Florencia', paisId: 'it', pais: 'Italia', promedio: 3, votos: 1 }
    ]);
  });

  test('los comentarios y registros por mes traen los últimos 12 meses, también los que tuvieron 0', async () => {
    const hoy = new Date();
    const esteMes = new Date(hoy.getFullYear(), hoy.getMonth(), 2);
    const haceDosMeses = new Date(hoy.getFullYear(), hoy.getMonth() - 2, 10);
    const haceDosAnios = new Date(hoy.getFullYear() - 2, hoy.getMonth(), 10);
    base.tablas.usuarios = [];
    base.agregarUsuario({ username: 'admin', email: 'admin@mail.com', rol: 'admin', id: admin.id, creado: haceDosAnios });
    const nueva = base.agregarUsuario({ username: 'nueva', email: 'nueva@mail.com', creado: esteMes });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: nueva, mensaje: 'A', creado: esteMes });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: nueva, mensaje: 'B', creado: esteMes });
    base.agregarComentario({ paisId: 'it', ciudad: 'Roma', usuario: nueva, mensaje: 'C', creado: haceDosMeses });
    const r = await pedir('GET', '/admin/estadisticas', { token: tokenAdmin() });
    const meses = internas.ultimosMeses(12);
    assert.deepEqual(r.cuerpo.comentariosPorMes.map(m => m.mes), meses);
    assert.equal(r.cuerpo.comentariosPorMes.at(-1).cantidad, 2);
    assert.equal(r.cuerpo.comentariosPorMes.at(-3).cantidad, 1);
    assert.equal(r.cuerpo.comentariosPorMes.reduce((suma, m) => suma + m.cantidad, 0), 3);
    assert.equal(r.cuerpo.registrosPorMes.at(-1).cantidad, 1);
    assert.equal(r.cuerpo.registrosPorMes.reduce((suma, m) => suma + m.cantidad, 0), 1, 'la cuenta de hace dos años no entra');
  });

  test('sin datos, las listas vienen vacías y los meses en 0', async () => {
    const r = await pedir('GET', '/admin/estadisticas', { token: tokenAdmin() });
    assert.deepEqual(r.cuerpo.ciudadesMasGuardadas, []);
    assert.deepEqual(r.cuerpo.ciudadesMejorValoradas, []);
    assert.ok(r.cuerpo.comentariosPorMes.every(m => m.cantidad === 0));
  });
});

describe('registro de acciones (GET /admin/registro)', () => {
  test('muestra las acciones de los admins, las más nuevas primero y con el detalle leído', async () => {
    await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { visible: false } });
    await pedir('PATCH', '/admin/paises/it', { token: tokenAdmin(), cuerpo: { capital: 'Roma' } });
    const r = await pedir('GET', '/admin/registro', { token: tokenAdmin() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map(a => a.accion), ['editar_pais', 'ocultar_pais']);
    assert.deepEqual(r.cuerpo[0].detalle, { capital: 'Roma' });
    assert.deepEqual(Object.keys(r.cuerpo[0]).sort(), ['accion', 'detalle', 'fecha', 'id', 'objetivo', 'usuario']);
  });
});
