// ============================================================
// Cambios de esquema que necesita el panel de administración.
// Se aplican al arrancar y se pueden correr muchas veces: si ya están, no hacen nada.
// ============================================================

async function columnaExiste(pool, tabla, columna) {
  const [filas] = await pool.query(
    'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [tabla, columna]
  );
  return Number(filas[0].n) > 0;
}

async function indiceExiste(pool, tabla, indice) {
  const [filas] = await pool.query(
    'SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
    [tabla, indice]
  );
  return Number(filas[0].n) > 0;
}

/** Cuántos decimales de segundo guarda una columna de fecha (0 = segundos enteros). */
async function precisionDeFecha(pool, tabla, columna) {
  const [filas] = await pool.query(
    'SELECT DATETIME_PRECISION AS p FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [tabla, columna]
  );
  return Number(filas[0]?.p ?? 0);
}

async function asegurarEsquema(pool) {
  // Rol de cada cuenta. Todas arrancan como "usuario"; el admin se nombra con db/hacer-admin.js.
  if (!(await columnaExiste(pool, 'usuarios', 'rol'))) {
    await pool.query("ALTER TABLE usuarios ADD COLUMN rol VARCHAR(10) NOT NULL DEFAULT 'usuario'");
  }
  // Registro de lo que hace cada admin (qué cambió, sobre qué y cuándo).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_registro (
      id CHAR(36) NOT NULL PRIMARY KEY,
      usuario_id VARCHAR(64) NOT NULL,
      usuario VARCHAR(40) NOT NULL,
      accion VARCHAR(40) NOT NULL,
      objetivo VARCHAR(255) NOT NULL,
      detalle JSON NULL,
      fecha TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      INDEX idx_admin_registro_fecha (fecha)
    ) CHARACTER SET utf8mb4
  `);
  // La hora del registro va con microsegundos: con segundos enteros, dos acciones del mismo segundo (por
  // ejemplo, editar un país y agregarle una ciudad en el mismo guardado) podían aparecer en cualquier orden.
  if ((await precisionDeFecha(pool, 'admin_registro', 'fecha')) < 6) {
    await pool.query('ALTER TABLE admin_registro MODIFY fecha TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)');
  }
  // Reportes de comentarios: quién reportó qué comentario. El índice único deja un solo reporte por
  // usuario y comentario, y ON DELETE CASCADE borra los reportes cuando se borra el comentario o la cuenta.
  // Usa la misma colación que comentarios y usuarios, porque MySQL la exige igual en las claves foráneas.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS reportes (
      id CHAR(36) NOT NULL PRIMARY KEY,
      comentario_id CHAR(36) NOT NULL,
      usuario_id CHAR(36) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_reporte (comentario_id, usuario_id),
      INDEX idx_reportes_usuario (usuario_id),
      CONSTRAINT fk_reportes_comentario FOREIGN KEY (comentario_id) REFERENCES comentarios (id) ON DELETE CASCADE,
      CONSTRAINT fk_reportes_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  // Contadores de intentos (login por cuenta y por IP, y formulario de contacto por IP). La clave dice qué
  // se cuenta; las IP se guardan resumidas, nunca tal cual. cuenta_id sirve para desbloquear una cuenta
  // desde el panel y se borra con la cuenta. "vence" es DATETIME para que MySQL no la cambie solo.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS limites (
      clave VARCHAR(191) NOT NULL PRIMARY KEY,
      cuenta_id CHAR(36) NULL,
      cantidad INT NOT NULL,
      tope INT NOT NULL,
      vence DATETIME(3) NOT NULL,
      INDEX idx_limites_cuenta (cuenta_id),
      INDEX idx_limites_vence (vence),
      CONSTRAINT fk_limites_usuario FOREIGN KEY (cuenta_id) REFERENCES usuarios (id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  // Un comentario por cuenta en cada ciudad. El servidor ya lo controla antes de guardar, pero dos pedidos
  // simultáneos (un doble clic, dos pestañas) podían pasar los dos ese control: el índice único deja guardar uno
  // solo. Si la base ya tuviera comentarios repetidos de antes de la regla, el índice no se puede crear: se avisa
  // en el registro y el control del servidor sigue funcionando como antes.
  if (!(await indiceExiste(pool, 'comentarios', 'uq_comentario_por_ciudad'))) {
    const [[{ repetidos }]] = await pool.query(
      'SELECT COUNT(*) AS repetidos FROM (SELECT 1 FROM comentarios WHERE pais_id IS NOT NULL GROUP BY usuario_id, pais_id, ciudad HAVING COUNT(*) > 1) r'
    );
    if (Number(repetidos) === 0) {
      await pool.query('ALTER TABLE comentarios ADD UNIQUE KEY uq_comentario_por_ciudad (usuario_id, pais_id, ciudad)');
    } else {
      console.warn(`Hay ${repetidos} casos de una cuenta con más de un comentario en la misma ciudad: no se crea el índice único de comentarios.`);
    }
  }
  // Fase 3. Viajes del planificador: cada uno con sus días, y cada día con sus atracciones (en JSON).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS viajes (
      id CHAR(36) NOT NULL PRIMARY KEY,
      usuario_id CHAR(36) NOT NULL,
      nombre VARCHAR(80) NOT NULL,
      dias JSON NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      INDEX idx_viajes_usuario (usuario_id),
      CONSTRAINT fk_viajes_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  // Fase 3. Países que cada cuenta marcó como visitados o pendientes (el mapa de "dónde estuve").
  await pool.query(`
    CREATE TABLE IF NOT EXISTS paises_marcados (
      usuario_id CHAR(36) NOT NULL,
      codigo VARCHAR(8) NOT NULL,
      estado VARCHAR(10) NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (usuario_id, codigo),
      CONSTRAINT chk_paises_marcados_estado CHECK (estado IN ('visitado', 'pendiente')),
      CONSTRAINT fk_paises_marcados_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  // Fase 3. Clima promedio de cada mes por ciudad ("mejor época para viajar"): se calcula una sola vez con
  // 10 años de datos históricos y queda guardado acá, para no volver a pedirlos.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clima_mensual (
      pais_id VARCHAR(36) NOT NULL,
      ciudad VARCHAR(160) NOT NULL,
      datos JSON NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (pais_id, ciudad)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  // Sesiones abiertas: cada inicio de sesión guarda el id de su token (jti). Un token sirve solo mientras su sesión
  // siga acá: cerrar sesión la borra y cambiar la contraseña borra las demás de la cuenta. Se borran solas con la
  // cuenta (ON DELETE CASCADE) y el servidor limpia las vencidas cada 15 minutos.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sesiones (
      id CHAR(36) NOT NULL PRIMARY KEY,
      usuario_id CHAR(36) NOT NULL,
      vence DATETIME NOT NULL,
      INDEX idx_sesiones_usuario (usuario_id),
      INDEX idx_sesiones_vence (vence),
      CONSTRAINT fk_sesiones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  // Mensajes del formulario de contacto, para leerlos desde el panel.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mensajes_contacto (
      id CHAR(36) NOT NULL PRIMARY KEY,
      nombre VARCHAR(80) NOT NULL,
      email VARCHAR(254) NOT NULL,
      mensaje TEXT NOT NULL,
      created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      INDEX idx_mensajes_contacto_fecha (created_at)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
}

module.exports = { asegurarEsquema };
