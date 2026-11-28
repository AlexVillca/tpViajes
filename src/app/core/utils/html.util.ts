/**
 * Escapa un texto para meterlo en HTML armado a mano (por ejemplo, en un popup o un tooltip de Leaflet,
 * que interpretan el texto como HTML). Así un nombre con "<img onerror=...>" se muestra como texto y
 * no se ejecuta. El & va primero para no volver a escapar lo ya escapado.
 */
export const escaparHtml = (texto: string): string =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
