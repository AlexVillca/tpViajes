// ============================================================
// Tests de integración con un MySQL de verdad: el mismo servidor, pero con su SQL ejecutado por MySQL.
// Prueban lo que la base en memoria solo imita: la sintaxis real de cada consulta, los índices únicos,
// las claves foráneas, la colación, los emojis, la concurrencia real y el script db/hacer-admin.js.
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
  const { levantar, apagar, pedir, tokenDe, cookieDe, pool, internas } = require('../ayudantes');
  const { asegurarEsquema } = require('../../esquema');

  let db;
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
    internas.intentosFallidos.clear();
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
      await db.query('DROP TABLE reportes');
      await db.query('DROP TABLE admin_registro');
      await db.query('ALTER TABLE usuarios DROP COLUMN rol');
      await asegurarEsquema(pool);
      await asegurarEsquema(pool);
      const columnas = await consultar("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios'");
      assert.ok(columnas.some(f => f.c === 'rol'));
      const tablas = (await consultar('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()')).map(f => f.t);
      assert.ok(tablas.includes('admin_registro') && tablas.includes('reportes'));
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
      const c2 = (await pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: 'Segundo', ciudad: 'Córdoba', paisId: 'ar' } })).cuerpo;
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

      // La fecha del registro guarda segundos enteros: dos acciones del mismo segundo pueden venir en cualquier orden.
      const registro = (await pedir('GET', '/admin/registro', { token })).cuerpo.map(a => a.accion);
      assert.deepEqual(registro.sort(), ['borrar_comentario', 'descartar_reportes']);
    });

    test('la edición bilingüe y agregar una ciudad se guardan en las columnas JSON y se leen igual', async () => {
      const token = tokenDe(admin);
      const nuevas = [...ciudades, { nombre: 'Mendoza', actividades: 'Bodegas.', consejos: '', comentarios: '', atracciones: [], en: { nombre: 'Mendoza', actividades: 'Wineries.' } }];
      const r = await pedir('PATCH', '/admin/paises/ar', {
        token, cuerpo: { capital: 'Buenos Aires', en: { capital: 'Buenos Aires' }, visa: { necesaria: false, descripcion: 'No hace falta.' }, ciudades: nuevas }
      });
      assert.equal(r.status, 200);
      const publico = (await pedir('GET', '/paises')).cuerpo.find(p => p.id === 'ar');
      assert.deepEqual(publico.ciudades.map(c => c.nombre), ['Córdoba', 'Rosario', 'Mendoza']);
      assert.equal(publico.ciudades[2].en.actividades, 'Wineries.');
      assert.deepEqual(publico.visa, { necesaria: false, descripcion: 'No hace falta.' });
      assert.ok((await pedir('GET', '/admin/registro', { token })).cuerpo.some(a => a.accion === 'agregar_ciudad' && a.objetivo === 'Mendoza (Argentina)'));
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

  describe('inyección SQL contra MySQL real', () => {
    test('los textos con SQL se guardan y se buscan como texto, sin efectos en la base', async () => {
      await registrar('anabel');
      assert.equal((await pedir('POST', '/login', { cuerpo: { usuario: "' OR '1'='1", password: "' OR '1'='1" } })).status, 401);
      assert.deepEqual((await pedir('GET', `/comentarios?ciudad=${encodeURIComponent("' OR '1'='1")}`)).cuerpo, []);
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

    test('40 comentarios publicados a la vez quedan todos guardados', async () => {
      const ana = (await registrar('anabel')).cuerpo;
      const respuestas = await Promise.all(Array.from({ length: 40 }, (_, i) =>
        pedir('POST', '/comentarios', { token: tokenDe(ana), cuerpo: { mensaje: `Comentario número ${i}`, ciudad: 'Córdoba', paisId: 'ar' } })));
      assert.ok(respuestas.every(r => r.status === 201));
      assert.equal(Number((await consultar('SELECT COUNT(*) AS n FROM comentarios'))[0].n), 40);
    });
  });
}
