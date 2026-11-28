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
      fecha TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_admin_registro_fecha (fecha)
    ) CHARACTER SET utf8mb4
  `);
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
}

module.exports = { asegurarEsquema };
