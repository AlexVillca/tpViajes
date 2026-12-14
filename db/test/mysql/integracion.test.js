// ============================================================
// Tests de integración con un MySQL de verdad: el mismo servidor, pero con su SQL ejecutado por MySQL.
// Prueban lo que la base en memoria solo imita: la sintaxis real de cada consulta, los índices únicos,
// las claves foráneas, la colación, los emojis, la concurrencia real, el LIKE de las búsquedas, los contadores
// de intentos (INSERT ... ON DUPLICATE KEY UPDATE) y el script db/hacer-admin.js.
//
// No corren en el CI, porque la estructura de la base no está en el repositorio. Se corren a mano con
// "npm run test:backend:mysql" y estas variables de entorno:
//   TEST_DB_HOST, TEST_DB_PORT, TEST_DB_USER, TEST_DB_PASSWORD y TEST_DB_NAME: una base local de prueba.
//   TEST_DB_ESTRUCTURA: el archivo .sql con las tablas base (los CREATE TABLE).
// Borran y vuelven a crear todas las tablas de esa base. Por eso solo aceptan una base de la propia
// máquina cuyo nombre termine en _test o _prueba: nunca pueden tocar la base publicada.
// ============================================================
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const config = {
  host: process.env.TEST_DB_HOST || '127.0.0.1',
  port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER || 'root',
  password: process.env.TEST_DB_PASSWORD || '',
  database: process.env.TEST_DB_NAME
};
const estructura = process.env.TEST_DB_ESTRUCTURA;

if (!config.database || !estructura) {
  test('tests con MySQL real', { skip: 'faltan TEST_DB_NAME y TEST_DB_ESTRUCTURA (ver el comentario al principio del archivo)' }, () => {});
} else {
  if (!/_(test|prueba)$/.test(config.database) || !['127.0.0.1', 'localhost', '::1'].includes(config.host)) {
    throw new Error('Por seguridad, estos tests solo corren contra una base de la propia máquina cuyo nombre termine en _test o _prueba: borran todas sus tablas.');
  }

  // El servidor se conecta a la base de prueba (las variables se fijan antes de cargarlo).
  Object.assign(process.env, { DB_HOST: config.host, DB_PORT: String(config.port), DB_USER: config.user, DB_PASSWORD: config.password, DB_NAME: config.database });
  const mysql = require('mysql2/promise');
  const jwt = require('jsonwebtoken');
  const ayudantes = require('../ayudantes');
  const { levantar, apagar, tokenDe, cookieDe, pool, internas } = ayudantes;
  const { asegurarEsquema } = require('../../esquema');

  let db;
  /**
   * El servidor acepta un token solo si su sesión sigue abierta en la tabla `sesiones`. tokenDe la anota en la
   * base en memoria; acá, antes de cada pedido con token, se anota también en MySQL (las cookies salen de un
   * login de verdad, que ya la guarda).
   */
  async function pedir(metodo, ruta, opciones = {}) {
    const datos = opciones.token ? jwt.decode(opciones.token) : null;
    if (datos?.jti && datos?.id) {
      await db.query('INSERT IGNORE INTO sesiones (id, usuario_id, vence) VALUES (?, ?, ?)', [datos.jti, datos.id, new Date(datos.exp ? datos.exp * 1000 : Date.now() + 60 * 60 * 1000)]);
    }
    return ayudantes.pedir(metodo, ruta, opciones);
  }
  const consultar = async (sql, params) => (await db.query(sql, params))[0];
  const registrar = (username, email = `${username}@mail.com`, password = 'clave-segura') =>
    pedir('POST', '/usuarios', { cuerpo: { username, email, password } });
  const entrar = async (usuario, password = 'clave-segura') => cookieDe(await pedir('POST', '/login', { cuerpo: { usuario, password } }));
  const ciudades = [{ nombre: 'Córdoba', atracciones: [] }, { nombre: 'Rosario', atracciones: [] }];

  /** Deja la base vacía, con las tablas base del archivo de estructura y lo que agrega db/esquema.js. */
  async function baseLimpia() {
    await db.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { t } of await consultar('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()')) {
      await db.query(`DROP TABLE \`${t}\``);
    }
    await db.query('SET FOREIGN_KEY_CHECKS = 1');
    await db.query(fs.readFileSync(estructura, 'utf8'));
    await asegurarEsquema(pool);
    await db.query("INSERT INTO paises (id, nombre, codigo, visible, ciudades) VALUES ('ar', 'Argentina', 'AR', 1, ?), ('es', 'España', 'ES', 1, ?)",
      [JSON.stringify(ciudades), JSON.stringify([{ nombre: 'Córdoba', atracciones: [] }])]);
    internas.partidas.clear();
  }

  /** Nombra admin a una cuenta con el script de verdad, como se hace en producción. */
  function correrHacerAdmin(...args) {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'tpviajes-admin-'));
    return new Promise(resolver => {
      const hijo = spawn(process.execPath, [path.join(__dirname, '..', '..', 'hacer-admin.js'), ...args], { cwd: carpeta, env: process.env });
      let salida = '';
      hijo.stdout.on('data', d => { salida += d; });
      hijo.stderr.on('data', d => { salida += d; });
      hijo.on('close', codigo => { fs.rmSync(carpeta, { recursive: true, force: true }); resolver({ codigo, salida }); });
    });
  }

  before(async () => {
    db = await mysql.createConnection({ ...config, multipleStatements: true, charset: 'utf8mb4' });
    await levantar();
  });
  after(async () => {
    await apagar();
    await db.end();
  });
  beforeEach(baseLimpia);

  describe('esquema de la base', () => {
    test('db/esquema.js agrega lo que falta y se puede correr muchas veces sin romper nada', async () => {
      for (const tabla of ['reportes', 'admin_registro', 'limites', 'mensajes_contacto']) await db.query(`DROP TABLE ${tabla}`);
      await db.query('ALTER TABLE usuarios DROP COLUMN rol');
      await asegurarEsquema(pool);
      await asegurarEsquema(pool);
      const columnas = await consultar("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios'");
      assert.ok(columnas.some(f => f.c === 'rol'));
      const tablas = (await consultar('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()')).map(f => f.t);
      for (const tabla of ['admin_registro', 'reportes', 'limites', 'mensajes_contacto']) assert.ok(tablas.includes(tabla), tabla);
    });

    test('el registro de una base vieja pasa a guardar microsegundos sin perder lo que tenía', async () => {
      await db.query('DROP TABLE admin_registro');
      await db.query(`CREATE TABLE admin_registro (id CHAR(36) NOT NULL PRIMARY KEY, usuario_id VARCHAR(64) NOT NULL, usuario VARCHAR(40) NOT NULL,
        accion VARCHAR(40) NOT NULL, objetivo VARCHAR(255) NOT NULL, detalle JSON NULL, fecha TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_admin_registro_fecha (fecha)) CHARACTER SET utf8mb4`);
      await db.query("INSERT INTO admin_registro (id, usuario_id, usuario, accion, objetivo, fecha) VALUES ('r1', 'u1', 'admin', 'editar_pais', 'Argentina', '2026-11-20 10:00:00')");
      const precision = async () => Number((await consultar(
        "SELECT DATETIME_PRECISION AS p FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'admin_registro' AND COLUMN_NAME = 'fecha'"))[0].p);
      assert.equal(await precision(), 0);
      await asegurarEsquema(pool);
      assert.equal(await precision(), 6);
      const [fila] = await consultar("SELECT accion, objetivo, DATE_FORMAT(fecha, '%Y-%m-%d %H:%i:%s') AS fecha FROM admin_registro");
      assert.deepEqual({ ...fila }, { accion: 'editar_pais', objetivo: 'Argentina', fecha: '2026-11-20 10:00:00' });
    });

    test('los contadores de intentos se borran con la cuenta (cascada)', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'mala' } });
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM limites WHERE cuenta_id = ?', [ana.id]))[0].n), 2);
      await db.query('DELETE FROM usuarios WHERE id = ?', [ana.id]);
      // Queda solo el contador de registros de la IP (informe del 03/12/2026), que no es de ninguna cuenta.
      assert.deepEqual((await consultar('SELECT clave FROM limites')).map(f => f.clave.split(':')[0]), ['registro']);
    });

    test('la tabla de reportes tiene un reporte por persona y comentario, y se borra en cascada', async () => {
      const claves = await consultar(
        "SELECT CONSTRAINT_NAME AS nombre, DELETE_RULE AS regla FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'reportes' ORDER BY nombre");
      assert.deepEqual(claves.map(c => [c.nombre, c.regla]), [['fk_reportes_comentario', 'CASCADE'], ['fk_reportes_usuario', 'CASCADE']]);
      const unico = await consultar("SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reportes' AND INDEX_NAME = 'uq_reporte' AND NON_UNIQUE = 0");
      assert.equal(Number(unico[0].n), 2, 'el índice único cubre comentario y usuario');
    });
  });

  describe('recorrido completo de una cuenta', () => {
    test('registro, login, perfil, favoritos, comentarios y valoraciones con el SQL real', async () => {
      const alta = await registrar('viajera');
      assert.equal(alta.status, 201);
      const cookie = await entrar('VIAJERA@mail.com');
      assert.equal((await pedir('GET', '/sesion', { cookie })).cuerpo.user.username, 'viajera');

      const listasFavs = [{ idLista: '1', nombreLista: 'Pendientes', listaCiudades: [{ codigoPais: 'AR', nombre: 'Córdoba' }] }];
      assert.deepEqual((await pedir('PATCH', `/usuarios/${alta.cuerpo.id}`, { cookie, cuerpo: { listasFavs } })).cuerpo.listasFavs, listasFavs);

      const comentario = await pedir('POST', '/comentarios', { cookie, cuerpo: { mensaje: '¡Qué lindo! 🧉😀', ciudad: 'Córdoba', paisId: 'ar' } });
      assert.equal(comentario.status, 201);
      await pedir('POST', '/comentarios', { cookie, cuerpo: { mensaje: 'La de España', ciudad: 'Córdoba', paisId: 'es' } });
      const deArgentina = await pedir('GET', `/comentarios?paisId=ar&ciudad=${encodeURIComponent('Córdoba')}`);
      assert.deepEqual(deArgentina.cuerpo.map(c => c.mensaje), ['¡Qué lindo! 🧉😀'], 'los emojis y acentos vuelven intactos (utf8mb4)');

      const perfil = await pedir('PATCH', '/perfil', { cookie, cuerpo: { username: 'viajera2' } });
      assert.equal(perfil.status, 200);
      assert.deepEqual((await consultar('SELECT DISTINCT usuario FROM comentarios')).map(f => f.usuario), ['viajera2']);

      const valoracion = await pedir('POST', '/valoraciones', { cookie: cookieDe(perfil), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 4 } });
      assert.equal(valoracion.status, 201);
      assert.equal((await pedir('PATCH', `/valoraciones/${valoracion.cuerpo.id}`, { cookie: cookieDe(perfil), cuerpo: { puntaje: 5 } })).cuerpo.puntaje, 5);
    });
  });

  describe('reglas que pone la base', () => {
    test('el email y el usuario únicos no distinguen mayúsculas ni acentos (colación utf8mb4_unicode_ci)', async () => {
      assert.equal((await registrar('jose', 'jose@mail.com')).status, 201);
      const r = await registrar('otrojose', 'JOSÉ@mail.com');
      assert.equal(r.status, 409);
      assert.equal(r.cuerpo.campo, 'email');
      assert.equal((await registrar('José', 'distinto@mail.com')).cuerpo.campo, 'username');
    });

    test('borrar una cuenta borra en cascada sus comentarios, valoraciones y reportes', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const beto = (await registrar('beto')).cuerpo;
      const comentario = (await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Hola a todos', ciudad: 'Córdoba', paisId: 'ar' } })).cuerpo;
      await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 3 } });
      await pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(beto) });
      await db.query('DELETE FROM usuarios WHERE id = ?', [ana.id]);
      for (const tabla of ['comentarios', 'valoraciones', 'reportes']) {
        assert.equal(Number((await consultar(`SELECT COUNT(*) AS n FROM ${tabla}`))[0].n), 0, tabla);
      }
    });

    test('la base rechaza una valoración fuera de 1 a 5 aunque alguien saltee la API', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      await assert.rejects(db.query("INSERT INTO valoraciones (id, pais_id, ciudad, usuario_id, puntaje) VALUES ('v1', 'ar', 'Córdoba', ?, 6)", [ana.id]),
        { code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
    });
  });

  describe('concurrencia real', () => {
    test('cinco registros a la vez con el mismo email: una cuenta y cuatro 409, ningún 500', async () => {
      const respuestas = await Promise.all([0, 1, 2, 3, 4].map(i => registrar(`rafaga${i}`, 'rafaga@mail.com')));
      assert.deepEqual(respuestas.map(r => r.status).sort(), [201, 409, 409, 409, 409]);
      assert.equal(Number((await consultar("SELECT COUNT(*) AS n FROM usuarios WHERE email = 'rafaga@mail.com'"))[0].n), 1);
    });

    test('doble clic al valorar y al reportar: queda uno solo de cada uno y el otro pedido recibe 409', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const beto = (await registrar('beto')).cuerpo;
      const valorar = () => pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Rosario', paisId: 'ar', puntaje: 5 } });
      assert.deepEqual((await Promise.all([valorar(), valorar()])).map(r => r.status).sort(), [201, 409]);
      const comentario = (await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Hola a todos', ciudad: 'Córdoba', paisId: 'ar' } })).cuerpo;
      const reportar = () => pedir('POST', `/comentarios/${comentario.id}/reportes`, { token: tokenDe(beto) });
      assert.deepEqual((await Promise.all([reportar(), reportar()])).map(r => r.status).sort(), [201, 409]);
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM valoraciones'))[0].n), 1);
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM reportes'))[0].n), 1);
    });

    test('dos cuentas que eligen el mismo nombre a la vez: una lo consigue y la otra recibe 409', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const beto = (await registrar('beto')).cuerpo;
      const respuestas = await Promise.all([ana, beto].map(u => pedir('PATCH', '/perfil', { token: tokenDe(u), cuerpo: { username: 'elegido' } })));
      assert.deepEqual(respuestas.map(r => r.status).sort(), [200, 409]);
    });
  });

  describe('panel de administración con el SQL real', () => {
    let admin;
    beforeEach(async () => {
      admin = (await registrar('admin', 'admin@mail.com')).cuerpo;
      const r = await correrHacerAdmin('admin');
      assert.equal(r.codigo, 0, r.salida);
    });

    test('db/hacer-admin.js da y saca el rol, y avisa si la cuenta no existe', async () => {
      assert.equal((await consultar('SELECT rol FROM usuarios WHERE id = ?', [admin.id]))[0].rol, 'admin');
      assert.equal((await pedir('GET', '/admin/resumen', { token: tokenDe(admin) })).status, 200);
      assert.equal((await correrHacerAdmin('admin', '--quitar')).codigo, 0);
      assert.equal((await pedir('GET', '/admin/resumen', { token: tokenDe(admin) })).status, 403, 'deja de entrar al instante');
      const inexistente = await correrHacerAdmin('nadie');
      assert.equal(inexistente.codigo, 1);
      assert.match(inexistente.salida, /No existe ninguna cuenta "nadie"/);
    });

    test('reportes, descartar, borrar y estadísticas funcionan con las consultas reales', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const beto = (await registrar('beto')).cuerpo;
      const c1 = (await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Primero', ciudad: 'Córdoba', paisId: 'ar' } })).cuerpo;
      // En otra ciudad: cada cuenta puede dejar un solo comentario por ciudad.
      const c2 = (await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Segundo', ciudad: 'Rosario', paisId: 'ar' } })).cuerpo;
      await pedir('POST', `/comentarios/${c1.id}/reportes`, { token: tokenDe(beto) });
      await pedir('POST', `/comentarios/${c2.id}/reportes`, { token: tokenDe(beto) });
      await pedir('POST', `/comentarios/${c2.id}/reportes`, { token: tokenDe(admin) });
      await pedir('POST', '/valoraciones', { token: tokenDe(ana), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 5 } });
      await pedir('POST', '/valoraciones', { token: tokenDe(beto), cuerpo: { ciudad: 'Córdoba', paisId: 'ar', puntaje: 4 } });
      await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { listasFavs: [{ idLista: '1', nombreLista: 'Ya', listaCiudades: [{ codigoPais: 'AR', nombre: 'Rosario' }] }] } });

      const token = tokenDe(admin);
      const reportes = await pedir('GET', '/admin/reportes', { token });
      assert.deepEqual(reportes.cuerpo.map(c => [c.mensaje, c.reportes]), [['Segundo', 2], ['Primero', 1]]);
      assert.equal(reportes.cuerpo[0].pais, 'Argentina');
      assert.equal((await pedir('GET', '/admin/resumen', { token })).cuerpo.reportes, 2);

      assert.equal((await pedir('DELETE', `/admin/reportes/${c1.id}`, { token })).status, 204);
      assert.equal((await pedir('DELETE', `/admin/comentarios/${c2.id}`, { token })).status, 204);
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM reportes'))[0].n), 0);
      assert.deepEqual((await consultar('SELECT mensaje FROM comentarios')).map(f => f.mensaje), ['Primero']);

      const estadisticas = (await pedir('GET', '/admin/estadisticas', { token })).cuerpo;
      assert.deepEqual(estadisticas.ciudadesMejorValoradas, [{ ciudad: 'Córdoba', paisId: 'ar', pais: 'Argentina', promedio: 4.5, votos: 2 }]);
      assert.deepEqual(estadisticas.ciudadesMasGuardadas, [{ ciudad: 'Rosario', paisId: 'ar', pais: 'Argentina', cuentas: 1 }]);
      assert.equal(estadisticas.registrosPorMes.at(-1).cantidad, 3, 'las tres cuentas se crearon este mes');
      assert.equal(estadisticas.comentariosPorMes.at(-1).cantidad, 1);

      // La fecha del registro guarda microsegundos: aunque las dos acciones sean del mismo segundo, salen en orden.
      const registro = (await pedir('GET', '/admin/registro', { token })).cuerpo.map(a => a.accion);
      assert.deepEqual(registro, ['borrar_comentario', 'descartar_reportes']);
    });

    test('la edición bilingüe y agregar una ciudad se guardan en las columnas JSON y se leen igual', async () => {
      const token = tokenDe(admin);
      // Una ciudad nueva tiene que traer sus coordenadas (validación del panel del 02/12/2026).
      const nuevas = [...ciudades, { nombre: 'Mendoza', latitud: -32.8895, longitud: -68.8458, actividades: 'Bodegas.', consejos: '', comentarios: '', atracciones: [], en: { nombre: 'Mendoza', actividades: 'Wineries.' } }];
      const r = await pedir('PATCH', '/admin/paises/ar', {
        token, cuerpo: { capital: 'Buenos Aires', en: { capital: 'Buenos Aires' }, visa: { necesaria: false, descripcion: 'No hace falta.' }, ciudades: nuevas }
      });
      assert.equal(r.status, 200);
      const publico = (await pedir('GET', '/paises')).cuerpo.find(p => p.id === 'ar');
      assert.deepEqual(publico.ciudades.map(c => c.nombre), ['Córdoba', 'Rosario', 'Mendoza']);
      assert.equal(publico.ciudades[2].en.actividades, 'Wineries.');
      assert.deepEqual(publico.visa, { necesaria: false, descripcion: 'No hace falta.' });
      const registro = (await pedir('GET', '/admin/registro', { token })).cuerpo;
      assert.deepEqual(registro.map(a => [a.accion, a.objetivo]), [['agregar_ciudad', 'Mendoza (Argentina)'], ['editar_pais', 'Argentina']],
        'las dos acciones del mismo guardado salen en el orden en que pasaron');
    });

    test('una ciudad con comentarios o en un viaje no se puede quitar; una que nadie usa sí, y queda en el registro', async () => {
      const token = tokenDe(admin);
      const ana = (await registrar('anabel')).cuerpo;
      const quitarRosario = () => pedir('PATCH', '/admin/paises/ar', { token, cuerpo: { ciudades: [ciudades[0]] } });
      const error = (motivo) => `La ciudad "Rosario" no se puede quitar porque ${motivo}: esos datos la encuentran por el nombre.`;
      assert.equal((await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Muy linda.', ciudad: 'Rosario', paisId: 'ar' } })).status, 201);
      assert.equal((await quitarRosario()).cuerpo.error, error('tiene comentarios'));
      await db.query('DELETE FROM comentarios');
      // Los días del viaje son una columna JSON: mysql2 la devuelve ya leída.
      await db.query('INSERT INTO viajes (id, usuario_id, nombre, dias) VALUES (?, ?, ?, ?)',
        ['v1', ana.id, 'Litoral', JSON.stringify([{ atracciones: [{ paisId: 'ar', ciudad: 'Rosario', nombre: 'Monumento a la Bandera' }] }])]);
      assert.equal((await quitarRosario()).cuerpo.error, error('está en viajes'));
      await db.query('DELETE FROM viajes');
      const r = await quitarRosario();
      assert.equal(r.status, 200);
      assert.deepEqual(r.cuerpo.ciudades.map(c => c.nombre), ['Córdoba']);
      const registro = (await pedir('GET', '/admin/registro', { token })).cuerpo;
      assert.deepEqual(registro.map(a => [a.accion, a.objetivo]), [['quitar_ciudad', 'Rosario (Argentina)'], ['editar_pais', 'Argentina']]);
    });

    test('una atracción nueva tiene que venir completa y una que ya existía puede quedar sin coordenadas', async () => {
      const token = tokenDe(admin);
      const cabildo = { nombre: 'Cabildo', tipo: 'Edificio histórico', descripcion: 'El cabildo de la ciudad.', imagen: 'https://ejemplo.com/cabildo.jpg', ubicacion: { direccion: 'Centro', latitud: -31.4167, longitud: -64.1833 } };
      const sinCoordenadas = { ...cabildo, ubicacion: { direccion: 'Centro', latitud: null, longitud: null } };
      const guardar = (atraccion) => pedir('PATCH', '/admin/paises/ar', { token, cuerpo: { ciudades: [{ ...ciudades[0], atracciones: [atraccion] }, ciudades[1]] } });
      assert.equal((await guardar(sinCoordenadas)).status, 400, 'una atracción nueva sin coordenadas se rechaza');
      assert.equal((await guardar(cabildo)).status, 200);
      const r = await guardar(sinCoordenadas);
      assert.equal(r.status, 200, 'a una atracción que ya existía se le pueden borrar las coordenadas');
      assert.deepEqual(r.cuerpo.ciudades[0].atracciones[0].ubicacion, { direccion: 'Centro', latitud: null, longitud: null });
    });

    test('las búsquedas del panel usan el LIKE real: sin mayúsculas ni acentos, y con % como texto', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const token = tokenDe(admin);
      // Cada uno en una ciudad distinta: cada cuenta puede dejar un solo comentario por ciudad.
      const publicados = [['Pasta riquísima', 'Córdoba', 'ar'], ['Descuento del 50% en museos', 'Rosario', 'ar'], ['Sin descuento', 'Córdoba', 'es']];
      for (const [mensaje, ciudad, paisId] of publicados) {
        assert.equal((await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje, ciudad, paisId } })).status, 201);
      }
      const buscar = async (q) => (await pedir('GET', `/admin/comentarios?q=${encodeURIComponent(q)}`, { token })).cuerpo.map(c => c.mensaje);
      assert.deepEqual(await buscar('RIQUISIMA'), ['Pasta riquísima']);
      assert.deepEqual(await buscar('50%'), ['Descuento del 50% en museos']);
      assert.deepEqual(await buscar('%'), ['Descuento del 50% en museos'], 'un % solo encuentra los que tienen un %');
      assert.deepEqual(await buscar('_'), []);
      assert.deepEqual((await buscar('cordoba')).sort(), ['Pasta riquísima', 'Sin descuento'], 'por la ciudad');
      assert.deepEqual((await buscar('argent')).sort(), ['Descuento del 50% en museos', 'Pasta riquísima'], 'por el país');
      // Los tres se publicaron en el mismo segundo (la tabla de comentarios guarda segundos enteros), así que
      // el orden entre ellos lo decide el id. Lo que importa es que las páginas no repitan ni salteen ninguno.
      const primera = (await pedir('GET', '/admin/comentarios?limite=2&desde=0', { token })).cuerpo;
      const segunda = (await pedir('GET', '/admin/comentarios?limite=2&desde=2', { token })).cuerpo;
      assert.deepEqual([primera.length, segunda.length], [2, 1]);
      assert.equal(new Set([...primera, ...segunda].map(c => c.id)).size, 3);
    });

    test('las cuentas frenadas salen primero y el desbloqueo borra todos sus contadores', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      for (let i = 0; i < internas.MAX_FALLOS; i++) {
        await pedir('POST', '/login', { cuerpo: { usuario: 'admin', password: 'mala' }, encabezados: { 'X-Forwarded-For': '203.0.113.5' } });
      }
      const lista = (await pedir('GET', '/admin/usuarios', { token: tokenDe(admin) })).cuerpo;
      assert.deepEqual(lista.map(u => u.username), ['admin', 'anabel'], 'admin es la más vieja, pero está frenada');
      assert.ok(lista[0].bloqueoSegundos > 0);
      assert.deepEqual((await pedir('GET', '/admin/usuarios?q=ANA', { token: tokenDe(admin) })).cuerpo.map(u => u.id), [ana.id]);
      await pedir('DELETE', `/admin/usuarios/${admin.id}/bloqueo`, { token: tokenDe(admin) });
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM limites WHERE cuenta_id = ?', [admin.id]))[0].n), 0);
    });

    test('los mensajes de contacto se guardan, se listan y se borran', async () => {
      const token = tokenDe(admin);
      assert.equal((await pedir('POST', '/contacto', { cuerpo: { nombre: 'Lucía 😀', email: 'lucia@mail.com', mensaje: 'Me encantó la app, gracias.' } })).status, 201);
      const [mensaje] = (await pedir('GET', '/admin/mensajes', { token })).cuerpo;
      assert.deepEqual([mensaje.nombre, mensaje.email, mensaje.mensaje], ['Lucía 😀', 'lucia@mail.com', 'Me encantó la app, gracias.']);
      assert.equal((await pedir('DELETE', `/admin/mensajes/${mensaje.id}`, { token })).status, 204);
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM mensajes_contacto'))[0].n), 0);
    });

    test('la lista de usuarios cuenta la actividad real y el desbloqueo devuelve el acceso', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Hola a todos', ciudad: 'Córdoba', paisId: 'ar' } });
      for (let i = 0; i < internas.MAX_FALLOS; i++) await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'mala' } });
      const fila = (await pedir('GET', '/admin/usuarios', { token: tokenDe(admin) })).cuerpo.find(u => u.username === 'anabel');
      assert.equal(fila.comentarios, 1);
      assert.ok(fila.bloqueoSegundos > 0);
      await pedir('DELETE', `/admin/usuarios/${ana.id}/bloqueo`, { token: tokenDe(admin) });
      assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password: 'clave-segura' } })).status, 200);
    });
  });

  describe('límites de intentos con el SQL real', () => {
    const entrarDesde = (ip, password) => pedir('POST', '/login', { cuerpo: { usuario: 'anabel', password }, encabezados: { 'X-Forwarded-For': ip } });

    test('quien se equivoca desde una IP se frena a sí mismo; el dueño entra desde la suya', async () => {
      await registrar('anabel');
      for (let i = 0; i < internas.MAX_FALLOS; i++) assert.equal((await entrarDesde('203.0.113.5', 'mala')).status, 401);
      assert.equal((await entrarDesde('203.0.113.5', 'clave-segura')).status, 429);
      assert.equal((await entrarDesde('198.51.100.7', 'clave-segura')).status, 200);
    });

    test('quince intentos a la vez desde una IP: nunca más de diez llegan a comparar la contraseña', async () => {
      await registrar('anabel');
      const estados = (await Promise.all(Array.from({ length: 15 }, () => entrarDesde('203.0.113.9', 'mala')))).map(r => r.status);
      const comparados = estados.filter(s => s === 401).length;
      assert.ok(comparados >= 1 && comparados <= internas.MAX_FALLOS, `${comparados} llegaron a comparar`);
      assert.ok(estados.every(s => [401, 429].includes(s)), estados.join(','));
      const [fila] = await consultar("SELECT cantidad FROM limites WHERE clave LIKE '%:ip:%'");
      assert.equal(Number(fila.cantidad), 15, 'la base contó los quince, sin perder ninguno');
    });

    test('cuando el contador vence, vuelve a empezar de cero', async () => {
      await registrar('anabel');
      for (let i = 0; i < internas.MAX_FALLOS; i++) await entrarDesde('203.0.113.5', 'mala');
      await db.query('UPDATE limites SET vence = ?', [new Date(Date.now() - 1000)]); // como si hubieran pasado 15 minutos
      assert.equal((await entrarDesde('203.0.113.5', 'mala')).status, 401, 'vuelve a dejar probar');
      const [fila] = await consultar("SELECT cantidad FROM limites WHERE clave LIKE '%:ip:%'");
      assert.equal(Number(fila.cantidad), 1);
    });

    test(`el formulario de contacto acepta ${internas.MAX_MENSAJES} mensajes por hora desde una IP`, async () => {
      const enviar = (ip) => pedir('POST', '/contacto', { cuerpo: { nombre: 'Lucía', email: 'lucia@mail.com', mensaje: 'Un mensaje de prueba.' }, encabezados: { 'X-Forwarded-For': ip } });
      for (let i = 0; i < internas.MAX_MENSAJES; i++) assert.equal((await enviar('203.0.113.5')).status, 201);
      assert.equal((await enviar('203.0.113.5')).status, 429);
      assert.equal((await enviar('198.51.100.7')).status, 201);
    });
  });

  describe('minijuego con el SQL real', () => {
    test('una racha con sesión queda como récord, y una racha menor no lo baja (GREATEST)', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      await db.query("UPDATE paises SET bandera = CONCAT('https://banderas.ejemplo/', id, '.svg')");
      await db.query("INSERT INTO paises (id, nombre, codigo, visible, bandera, ciudades) VALUES ('cl', 'Chile', 'CL', 1, 'https://banderas.ejemplo/cl.svg', '[]'), ('uy', 'Uruguay', 'UY', 1, 'https://banderas.ejemplo/uy.svg', '[]')");
      const jugar = async (aciertos) => {
        const { cuerpo: { id } } = await pedir('POST', '/juego/partidas', { token: tokenDe(ana) });
        const responder = (paisId) => pedir('POST', `/juego/partidas/${id}/respuestas`, { cuerpo: { paisId } });
        for (let i = 0; i < aciertos; i++) await responder(internas.partidas.get(id).pregunta.correcta);
        const mala = () => internas.partidas.get(id).pregunta.opciones.find(o => o.id !== internas.partidas.get(id).pregunta.correcta).id;
        await responder(mala());
        return (await responder(mala())).cuerpo;
      };
      assert.equal((await jugar(3)).mejorPuntaje, 3);
      assert.equal((await jugar(1)).mejorPuntaje, 3);
      assert.equal(Number((await consultar('SELECT mejor_puntaje AS p FROM usuarios WHERE id = ?', [ana.id]))[0].p), 3);
    });
  });

  describe('moderación de comentarios con el SQL real', () => {
    test('un comentario por ciudad: el segundo en la misma ciudad da 409; en otra ciudad se puede y el propio se edita', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const publicar = (ciudad, paisId, mensaje = 'Hermosa ciudad para recorrer') =>
        pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje, ciudad, paisId } });
      const primero = await publicar('Córdoba', 'ar');
      assert.equal(primero.status, 201);
      const repetido = await publicar('Córdoba', 'ar', 'Otro comentario más');
      assert.equal(repetido.status, 409);
      assert.equal(repetido.cuerpo.code, 'COMMENT_ONE_PER_CITY');
      assert.equal((await publicar('Córdoba', 'es')).status, 201, 'la Córdoba de España es otra ciudad');
      const editado = await pedir('PATCH', `/comentarios/${primero.cuerpo.id}`, { token: tokenDe(ana), cuerpo: { mensaje: 'Hermosa ciudad, volvería' } });
      assert.equal(editado.status, 200, 'editar no cuenta como un comentario nuevo');
      assert.equal(Number((await consultar("SELECT COUNT(*) AS n FROM comentarios WHERE pais_id = 'ar'"))[0].n), 1);
    });

    test('diez pedidos a la vez de la misma cuenta en la misma ciudad: se guarda uno solo y los demás dan 409 (revisión del 02/12/2026)', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const respuestas = await Promise.all(Array.from({ length: 10 }, (_, i) =>
        pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: `Comentario número ${i + 1} sobre la ciudad`, ciudad: 'Córdoba', paisId: 'ar' } })));
      assert.equal(respuestas.filter(r => r.status === 201).length, 1);
      assert.ok(respuestas.filter(r => r.status !== 201).every(r => r.status === 409 && r.cuerpo.code === 'COMMENT_ONE_PER_CITY'));
      assert.equal(Number((await consultar("SELECT COUNT(*) AS n FROM comentarios WHERE ciudad = 'Córdoba'"))[0].n), 1);
    });

    test('las malas palabras se guardan censuradas, los links se rechazan y la respuesta trae la fecha', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const censurado = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Qué tráfico de mierda, igual la recomiendo', ciudad: 'Córdoba', paisId: 'ar' } });
      assert.equal(censurado.status, 201);
      assert.equal(censurado.cuerpo.mensaje, 'Qué tráfico de ****, igual la recomiendo');
      assert.ok(censurado.cuerpo.fecha, 'trae la fecha de publicación');
      assert.deepEqual((await consultar('SELECT mensaje FROM comentarios')).map(f => f.mensaje), ['Qué tráfico de ****, igual la recomiendo'], 'en la base queda censurado');
      const link = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Miren las fotos en www.ejemplo.com', ciudad: 'Rosario', paisId: 'ar' } });
      assert.equal(link.status, 400);
      assert.equal(link.cuerpo.code, 'COMMENT_URL');
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM comentarios'))[0].n), 1, 'el comentario con link no se guardó');
    });
  });

  describe('viajes y catálogo con el SQL real (informe del 03/12/2026)', () => {
    test('40 viajes pedidos a la vez por la misma cuenta: se crean exactamente 20, el tope', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const respuestas = await Promise.all(Array.from({ length: 40 }, (_, i) =>
        pedir('POST', '/viajes', { token: tokenDe(ana), cuerpo: { nombre: `Viaje ${i}` } })));
      assert.equal(respuestas.filter(r => r.status === 201).length, 20);
      assert.ok(respuestas.filter(r => r.status !== 201).every(r => r.status === 400));
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM viajes WHERE usuario_id = ?', [ana.id]))[0].n), 20);
    });

    test('un viaje de otra cuenta responde 404, igual que uno que no existe', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const beto = (await registrar('betoviaja', 'beto@mail.com')).cuerpo;
      const viaje = (await pedir('POST', '/viajes', { token: tokenDe(ana), cuerpo: { nombre: 'Mío' } })).cuerpo;
      for (const metodo of ['GET', 'PATCH', 'DELETE']) {
        const r = await pedir(metodo, `/viajes/${viaje.id}`, { token: tokenDe(beto), cuerpo: metodo === 'PATCH' ? { nombre: 'Ajeno' } : undefined });
        assert.equal(r.status, 404, metodo);
      }
      assert.equal((await pedir('GET', `/viajes/${viaje.id}`, { token: tokenDe(ana) })).status, 200, 'la dueña lo sigue viendo');
    });

    test('comentar en una ciudad que no está en el catálogo se rechaza y no guarda nada', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const r = await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Hermoso lugar', ciudad: 'Narnia', paisId: 'ar' } });
      assert.equal(r.status, 400);
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM comentarios'))[0].n), 0);
    });
  });

  describe('inyección SQL contra MySQL real', () => {
    test('los textos con SQL se guardan y se buscan como texto, sin efectos en la base', async () => {
      await registrar('anabel');
      assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: "' OR '1'='1", password: "' OR '1'='1" } })).status, 401);
      const inyeccion = encodeURIComponent("' OR '1'='1");
      assert.deepEqual((await pedir('GET', `/comentarios?ciudad=${inyeccion}&paisId=${inyeccion}`)).cuerpo, []);
      const raro = await registrar("a' OR 1=1 #", 'raro@mail.com');
      assert.equal(raro.status, 201);
      assert.equal(raro.cuerpo.username, "a' OR 1=1 #", 'se guardó tal cual, como un nombre más');
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM usuarios'))[0].n), 2);
    });
  });

  describe('carga liviana', () => {
    test('100 pedidos de países a la vez: todos responden bien (el pool de 10 conexiones los encola)', async () => {
      const respuestas = await Promise.all(Array.from({ length: 100 }, () => pedir('GET', '/paises')));
      assert.ok(respuestas.every(r => r.status === 200));
    });

    test('40 comentarios publicados a la vez, cada uno en una ciudad distinta, quedan todos guardados', async () => {
      // Las ciudades tienen que estar en el catálogo (informe del 03/12/2026): se cargan las 40 en Argentina.
      await db.query("UPDATE paises SET ciudades = ? WHERE id = 'ar'", [JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ nombre: `Ciudad de prueba ${i}`, atracciones: [] })))]);
      const ana = (await registrar('anabel')).cuerpo;
      const respuestas = await Promise.all(Array.from({ length: 40 }, (_, i) =>
        pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: `Comentario número ${i}`, ciudad: `Ciudad de prueba ${i}`, paisId: 'ar' } })));
      assert.ok(respuestas.every(r => r.status === 201));
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM comentarios'))[0].n), 40);
    });
  });
}
