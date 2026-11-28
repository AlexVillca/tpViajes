// ============================================================
// Base de datos en memoria para los tests del backend.
// Responde las mismas consultas SQL que hace db/server.js, con las tablas guardadas en listas de JS,
// y aplica las reglas de MySQL que importan para la API:
//   - índices únicos (email, usuario, una valoración y un reporte por persona);
//   - comparaciones de texto sin distinguir mayúsculas ni acentos, como la colación utf8mb4_unicode_ci;
//   - claves foráneas: no se puede comentar con una cuenta que no existe y, al borrar un comentario,
//     se borran sus reportes (ON DELETE CASCADE);
//   - la restricción de la valoración (de 1 a 5) y el orden por fecha.
// Si el servidor hace una consulta que esta base no conoce, el test falla con "Consulta no prevista":
// así se nota enseguida cuando cambia el SQL del servidor.
// ============================================================
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

/** Compara textos como la colación de la base: sin mayúsculas, sin acentos y sin espacios al final. */
const clave = (valor) => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ +$/, '');
const iguales = (a, b) => clave(a) === clave(b);

function errorMysql(code, sqlMessage) {
  const error = new Error(sqlMessage);
  error.code = code;
  error.sqlMessage = sqlMessage;
  return error;
}
const duplicado = (valor, indice) => errorMysql('ER_DUP_ENTRY', `Duplicate entry '${valor}' for key '${indice}'`);
const sinReferencia = (restriccion) => errorMysql('ER_NO_REFERENCED_ROW_2',
  `Cannot add or update a child row: a foreign key constraint fails (${restriccion})`);

/** Mes "AAAA-MM" de una fecha en la hora local, como DATE_FORMAT(fecha, '%Y-%m'). */
const mesDe = (fecha) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;

class BaseEnMemoria {
  constructor() {
    this.vaciar();
  }

  /** Deja todas las tablas vacías. Las fechas arrancan el 1/1/2026 y avanzan un segundo por fila. */
  vaciar() {
    this.tablas = { usuarios: [], paises: [], comentarios: [], valoraciones: [], reportes: [], admin_registro: [] };
    this.consultas = [];
    this.reloj = new Date(2026, 0, 1).getTime();
    this.fallas = [];
  }

  ahora() {
    this.reloj += 1000;
    return new Date(this.reloj);
  }

  /** Reemplaza las consultas del pool del servidor por esta base. */
  conectar(pool) {
    pool.query = (sql, params) => this.query(sql, params);
    return this;
  }

  /** Hace fallar la próxima consulta que coincida con el patrón (para probar errores de la base). */
  fallarEn(patron, error = errorMysql('PROTOCOL_CONNECTION_LOST', 'Connection lost: The server closed the connection.')) {
    this.fallas.push({ patron, error });
  }

  // ---------- Datos de prueba ----------

  agregarUsuario({ id = crypto.randomUUID(), username, email, password = 'clave-segura', rol = 'usuario', mejorPuntaje = 0, listasFavs = [], creado } = {}) {
    const fila = {
      id, username, email, password: bcrypt.hashSync(password, 4), mejor_puntaje: mejorPuntaje,
      listas_favs: JSON.stringify(listasFavs), rol, created_at: creado ?? this.ahora()
    };
    this.tablas.usuarios.push(fila);
    return fila;
  }

  agregarPais({ id, nombre, codigo, visible = true, ciudades = [], en = null, visa = null, ...otros } = {}) {
    const fila = {
      id, nombre, nombre_oficial: otros.nombreOficial ?? null, capital: otros.capital ?? null, codigo: codigo ?? null,
      latitud: otros.latitud ?? null, longitud: otros.longitud ?? null, bandera: null, idioma_oficial: null,
      moneda: otros.moneda ?? null, continente: otros.continente ?? null, clima: null, gastronomia: null, cultura: null,
      seguridad: null, transporte: null, visible: visible ? 1 : 0, visa: visa && JSON.stringify(visa),
      ciudades: JSON.stringify(ciudades), en: en && JSON.stringify(en)
    };
    this.tablas.paises.push(fila);
    return fila;
  }

  agregarComentario({ id = crypto.randomUUID(), paisId, ciudad, usuario, mensaje, creado } = {}) {
    const fila = { id, pais_id: paisId, ciudad, usuario_id: usuario.id, usuario: usuario.username, mensaje, created_at: creado ?? this.ahora() };
    this.tablas.comentarios.push(fila);
    return fila;
  }

  agregarValoracion({ id = crypto.randomUUID(), paisId, ciudad, usuario, puntaje } = {}) {
    const fila = { id, pais_id: paisId, ciudad, usuario_id: usuario.id, puntaje, created_at: this.ahora() };
    this.tablas.valoraciones.push(fila);
    return fila;
  }

  agregarReporte({ comentario, usuario } = {}) {
    const fila = { id: crypto.randomUUID(), comentario_id: comentario.id, usuario_id: usuario.id, created_at: this.ahora() };
    this.tablas.reportes.push(fila);
    return fila;
  }

  // ---------- Consultas ----------

  async query(sqlOriginal, params = []) {
    const sql = sqlOriginal.replace(/\s+/g, ' ').trim();
    this.consultas.push({ sql, params });
    const falla = this.fallas.findIndex(f => f.patron.test(sql));
    if (falla >= 0) throw this.fallas.splice(falla, 1)[0].error;
    for (const [patron, responder] of this.respuestas()) {
      const partes = sql.match(patron);
      if (partes) return responder(params, partes);
    }
    throw new Error(`Consulta no prevista por la base en memoria: ${sql}`);
  }

  /** Cada consulta del servidor y cómo se responde. Las filas se devuelven copiadas, como hace MySQL. */
  respuestas() {
    const t = this.tablas;
    const filas = (lista) => [lista.map(f => ({ ...f }))];
    const hecho = (afectadas) => [{ affectedRows: afectadas }];
    const porId = (tabla, id) => t[tabla].find(f => iguales(f.id, id));
    const masNuevo = (a, b) => b.created_at - a.created_at;
    const masViejo = (a, b) => a.created_at - b.created_at;

    const verificarUsuarioUnico = (fila) => {
      for (const otro of t.usuarios) {
        if (otro === fila || otro.id === fila.id) continue;
        if (iguales(otro.username, fila.username)) throw duplicado(fila.username, 'usuarios.uq_usuarios_username');
        if (iguales(otro.email, fila.email)) throw duplicado(fila.email, 'usuarios.uq_usuarios_email');
      }
    };

    /** Aplica un "UPDATE tabla SET a = ?, b = ? WHERE id = ?". */
    const actualizar = (tabla, sets, params, verificar) => {
      const columnas = sets.split(', ').map(s => s.replace(' = ?', ''));
      const fila = porId(tabla, params[columnas.length]);
      if (!fila) return hecho(0);
      const nueva = { ...fila };
      columnas.forEach((columna, i) => { nueva[columna] = params[i]; });
      if (verificar) verificar(nueva);
      Object.assign(fila, nueva);
      return hecho(1);
    };

    /** Filtros "columna = ? AND columna = ?" en el orden en que llegan los parámetros. */
    const filtrar = (lista, condiciones, params) => {
      if (!condiciones) return lista;
      const columnas = condiciones.split(' AND ').map(c => c.replace(' = ?', ''));
      return lista.filter(f => columnas.every((columna, i) => iguales(f[columna], params[i])));
    };

    const porMes = (lista, desde) => {
      const [anio, mes] = desde.split('-').map(Number);
      const inicio = new Date(anio, mes - 1, 1);
      const cuenta = new Map();
      for (const f of lista.filter(f => f.created_at >= inicio)) cuenta.set(mesDe(f.created_at), (cuenta.get(mesDe(f.created_at)) || 0) + 1);
      return [[...cuenta].map(([m, n]) => ({ mes: m, n }))];
    };

    return [
      // ----- usuarios -----
      [/^SELECT \* FROM usuarios WHERE LOWER\(email\) = \? OR LOWER\(username\) = \? LIMIT 1$/, ([email, usuario]) =>
        filas(t.usuarios.filter(u => iguales(u.email, email) || iguales(u.username, usuario)).slice(0, 1))],
      [/^SELECT \* FROM usuarios WHERE id = \? LIMIT 1$/, ([id]) => filas([porId('usuarios', id)].filter(Boolean))],
      [/^SELECT id FROM usuarios WHERE LOWER\((username|email)\) = \? AND id <> \? LIMIT 1$/, ([valor, excluido], [, columna]) =>
        filas(t.usuarios.filter(u => iguales(u[columna], valor) && !iguales(u.id, excluido)).slice(0, 1).map(u => ({ id: u.id })))],
      [/^INSERT INTO usuarios \(id, username, email, password, mejor_puntaje, listas_favs\) VALUES \(\?, \?, \?, \?, 0, \?\)$/,
        ([id, username, email, password, listas]) => {
          const fila = { id, username, email, password, mejor_puntaje: 0, listas_favs: listas, rol: 'usuario', created_at: this.ahora() };
          verificarUsuarioUnico(fila);
          t.usuarios.push(fila);
          return hecho(1);
        }],
      [/^UPDATE usuarios SET (.+) WHERE id = \?$/, (params, [, sets]) => actualizar('usuarios', sets, params, verificarUsuarioUnico)],
      [/^UPDATE comentarios SET usuario = \? WHERE usuario_id = \?$/, ([nombre, usuarioId]) => {
        const propios = t.comentarios.filter(c => iguales(c.usuario_id, usuarioId));
        propios.forEach(c => { c.usuario = nombre; });
        return hecho(propios.length);
      }],
      [/^SELECT username, mejor_puntaje FROM usuarios WHERE mejor_puntaje > 0 ORDER BY mejor_puntaje DESC, username ASC LIMIT \?$/, ([limite]) =>
        filas(t.usuarios.filter(u => u.mejor_puntaje > 0)
          .sort((a, b) => b.mejor_puntaje - a.mejor_puntaje || a.username.localeCompare(b.username))
          .slice(0, limite).map(u => ({ username: u.username, mejor_puntaje: u.mejor_puntaje })))],
      [/^SELECT listas_favs FROM usuarios$/, () => filas(t.usuarios.map(u => ({ listas_favs: u.listas_favs })))],
      [/^SELECT u\.id, u\.username, u\.rol, u\.mejor_puntaje, u\.created_at, \(SELECT COUNT\(\*\) FROM comentarios c WHERE c\.usuario_id = u\.id\) AS comentarios, \(SELECT COUNT\(\*\) FROM valoraciones v WHERE v\.usuario_id = u\.id\) AS valoraciones FROM usuarios u ORDER BY u\.created_at DESC$/,
        () => filas([...t.usuarios].sort(masNuevo).map(u => ({
          id: u.id, username: u.username, rol: u.rol, mejor_puntaje: u.mejor_puntaje, created_at: u.created_at,
          comentarios: t.comentarios.filter(c => c.usuario_id === u.id).length,
          valoraciones: t.valoraciones.filter(v => v.usuario_id === u.id).length
        })))],

      // ----- conteos del resumen -----
      [/^SELECT COUNT\(\*\) AS n FROM (usuarios|comentarios|valoraciones|paises)$/, (_, [, tabla]) => [[{ n: t[tabla].length }]]],
      [/^SELECT COUNT\(\*\) AS n FROM paises WHERE visible = 0$/, () => [[{ n: t.paises.filter(p => !p.visible).length }]]],
      [/^SELECT COUNT\(DISTINCT comentario_id\) AS n FROM reportes$/, () => [[{ n: new Set(t.reportes.map(r => r.comentario_id)).size }]]],

      // ----- países -----
      [/^SELECT \* FROM paises WHERE visible = 1 ORDER BY nombre$/, () =>
        filas(t.paises.filter(p => p.visible).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))],
      [/^SELECT \* FROM paises ORDER BY nombre$/, () => filas([...t.paises].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))],
      [/^SELECT \* FROM paises WHERE id = \?(?: LIMIT 1)?$/, ([id]) => filas([porId('paises', id)].filter(Boolean))],
      [/^SELECT id, nombre, codigo FROM paises$/, () => filas(t.paises.map(p => ({ id: p.id, nombre: p.nombre, codigo: p.codigo })))],
      [/^UPDATE paises SET (.+) WHERE id = \?$/, (params, [, sets]) => actualizar('paises', sets, params)],

      // ----- comentarios -----
      [/^SELECT \* FROM comentarios(?: WHERE (.+))? ORDER BY created_at ASC$/, (params, [, condiciones]) =>
        filas(filtrar(t.comentarios, condiciones, params).sort(masViejo))],
      [/^SELECT \* FROM comentarios WHERE id = \?$/, ([id]) => filas([porId('comentarios', id)].filter(Boolean))],
      [/^INSERT INTO comentarios \(id, pais_id, ciudad, usuario_id, usuario, mensaje\) VALUES \(\?, \?, \?, \?, \?, \?\)$/,
        ([id, paisId, ciudad, usuarioId, usuario, mensaje]) => {
          if (!porId('usuarios', usuarioId)) throw sinReferencia('fk_comentarios_usuario');
          t.comentarios.push({ id, pais_id: paisId, ciudad, usuario_id: usuarioId, usuario, mensaje, created_at: this.ahora() });
          return hecho(1);
        }],
      [/^UPDATE comentarios SET mensaje = \? WHERE id = \?$/, ([mensaje, id]) => {
        const comentario = porId('comentarios', id);
        if (comentario) comentario.mensaje = mensaje;
        return hecho(comentario ? 1 : 0);
      }],
      [/^DELETE FROM comentarios WHERE id = \?$/, ([id]) => {
        const antes = t.comentarios.length;
        t.comentarios = t.comentarios.filter(c => !iguales(c.id, id));
        // ON DELETE CASCADE: los reportes del comentario se van con él.
        t.reportes = t.reportes.filter(r => !iguales(r.comentario_id, id));
        return hecho(antes - t.comentarios.length);
      }],
      [/^SELECT c\.\*, p\.nombre AS pais_nombre FROM comentarios c LEFT JOIN paises p ON p\.id = c\.pais_id ORDER BY c\.created_at DESC LIMIT \?$/, ([limite]) =>
        filas([...t.comentarios].sort(masNuevo).slice(0, limite)
          .map(c => ({ ...c, pais_nombre: t.paises.find(p => p.id === c.pais_id)?.nombre ?? null })))],

      // ----- reportes -----
      [/^INSERT INTO reportes \(id, comentario_id, usuario_id\) VALUES \(\?, \?, \?\)$/, ([id, comentarioId, usuarioId]) => {
        if (!porId('comentarios', comentarioId)) throw sinReferencia('fk_reportes_comentario');
        if (!porId('usuarios', usuarioId)) throw sinReferencia('fk_reportes_usuario');
        if (t.reportes.some(r => iguales(r.comentario_id, comentarioId) && iguales(r.usuario_id, usuarioId))) {
          throw duplicado(`${comentarioId}-${usuarioId}`, 'reportes.uq_reporte');
        }
        t.reportes.push({ id, comentario_id: comentarioId, usuario_id: usuarioId, created_at: this.ahora() });
        return hecho(1);
      }],
      [/^SELECT c\.\*, p\.nombre AS pais_nombre, r\.total, r\.ultimo FROM \(SELECT comentario_id, COUNT\(\*\) AS total, MAX\(created_at\) AS ultimo FROM reportes GROUP BY comentario_id\) r JOIN comentarios c ON c\.id = r\.comentario_id LEFT JOIN paises p ON p\.id = c\.pais_id ORDER BY r\.total DESC, r\.ultimo DESC$/,
        () => {
          const grupos = new Map();
          for (const r of t.reportes) {
            const g = grupos.get(r.comentario_id) || { total: 0, ultimo: r.created_at };
            g.total += 1;
            if (r.created_at > g.ultimo) g.ultimo = r.created_at;
            grupos.set(r.comentario_id, g);
          }
          return filas([...grupos].flatMap(([comentarioId, g]) => {
            const c = porId('comentarios', comentarioId);
            return c ? [{ ...c, pais_nombre: t.paises.find(p => p.id === c.pais_id)?.nombre ?? null, total: g.total, ultimo: g.ultimo }] : [];
          }).sort((a, b) => b.total - a.total || b.ultimo - a.ultimo));
        }],
      [/^DELETE FROM reportes WHERE comentario_id = \?$/, ([comentarioId]) => {
        const antes = t.reportes.length;
        t.reportes = t.reportes.filter(r => !iguales(r.comentario_id, comentarioId));
        return hecho(antes - t.reportes.length);
      }],

      // ----- valoraciones -----
      [/^SELECT \* FROM valoraciones(?: WHERE (.+))?$/, (params, [, condiciones]) => filas(filtrar(t.valoraciones, condiciones, params))],
      [/^SELECT id FROM valoraciones WHERE ciudad = \? AND pais_id = \? AND usuario_id = \? LIMIT 1$/, ([ciudad, paisId, usuarioId]) =>
        filas(t.valoraciones.filter(v => iguales(v.ciudad, ciudad) && iguales(v.pais_id, paisId) && iguales(v.usuario_id, usuarioId))
          .slice(0, 1).map(v => ({ id: v.id })))],
      [/^SELECT \* FROM valoraciones WHERE id = \?$/, ([id]) => filas([porId('valoraciones', id)].filter(Boolean))],
      [/^INSERT INTO valoraciones \(id, pais_id, ciudad, usuario_id, puntaje\) VALUES \(\?, \?, \?, \?, \?\)$/,
        ([id, paisId, ciudad, usuarioId, puntaje]) => {
          if (!porId('usuarios', usuarioId)) throw sinReferencia('fk_valoraciones_usuario');
          if (!(puntaje >= 1 && puntaje <= 5)) throw errorMysql('ER_CHECK_CONSTRAINT_VIOLATED', "Check constraint 'chk_valoracion_rango' is violated.");
          if (t.valoraciones.some(v => iguales(v.pais_id, paisId) && iguales(v.ciudad, ciudad) && iguales(v.usuario_id, usuarioId))) {
            throw duplicado(`${paisId}-${ciudad}-${usuarioId}`, 'valoraciones.uq_valoracion');
          }
          t.valoraciones.push({ id, pais_id: paisId, ciudad, usuario_id: usuarioId, puntaje, created_at: this.ahora() });
          return hecho(1);
        }],
      [/^UPDATE valoraciones SET puntaje = \? WHERE id = \?$/, ([puntaje, id]) => {
        const valoracion = porId('valoraciones', id);
        if (valoracion) valoracion.puntaje = puntaje;
        return hecho(valoracion ? 1 : 0);
      }],
      [/^SELECT pais_id, ciudad, AVG\(puntaje\) AS promedio, COUNT\(\*\) AS votos FROM valoraciones GROUP BY pais_id, ciudad ORDER BY promedio DESC, votos DESC, ciudad ASC LIMIT 10$/,
        () => {
          const grupos = new Map();
          for (const v of t.valoraciones) {
            const k = `${clave(v.pais_id)}|${clave(v.ciudad)}`;
            const g = grupos.get(k) || { pais_id: v.pais_id, ciudad: v.ciudad, suma: 0, votos: 0 };
            g.suma += v.puntaje;
            g.votos += 1;
            grupos.set(k, g);
          }
          return filas([...grupos.values()].map(g => ({ pais_id: g.pais_id, ciudad: g.ciudad, promedio: (g.suma / g.votos).toFixed(4), votos: g.votos }))
            .sort((a, b) => b.promedio - a.promedio || b.votos - a.votos || a.ciudad.localeCompare(b.ciudad)).slice(0, 10));
        }],

      // ----- por mes (gráficos) -----
      [/^SELECT DATE_FORMAT\(created_at, '%Y-%m'\) AS mes, COUNT\(\*\) AS n FROM (comentarios|usuarios) WHERE created_at >= \? GROUP BY mes$/,
        ([desde], [, tabla]) => porMes(t[tabla], desde)],

      // ----- registro de acciones de los admins -----
      [/^INSERT INTO admin_registro \(id, usuario_id, usuario, accion, objetivo, detalle\) VALUES \(\?, \?, \?, \?, \?, \?\)$/,
        ([id, usuarioId, usuario, accion, objetivo, detalle]) => {
          t.admin_registro.push({ id, usuario_id: usuarioId, usuario, accion, objetivo, detalle, fecha: this.ahora() });
          return hecho(1);
        }],
      [/^SELECT \* FROM admin_registro ORDER BY fecha DESC LIMIT 100$/, () =>
        filas([...t.admin_registro].sort((a, b) => b.fecha - a.fecha).slice(0, 100))]
    ];
  }
}

module.exports = { BaseEnMemoria, iguales };
