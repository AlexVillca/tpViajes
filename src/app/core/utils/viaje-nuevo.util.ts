// ============================================================
// viaje-nuevo.util.ts
// Recuerda qué viaje se acaba de crear desde "Mis viajes", para ofrecer
// "Cancelar" solo mientras se lo está armando por primera vez.
// Se guarda en sessionStorage (una marca por pestaña) y se borra al
// apretar "Listo"/"Cancelar" o al salir de la pantalla, así no reaparece
// con el botón "Atrás" del navegador.
// ============================================================

const CLAVE = 'viajeNuevo';

/** Marca el viaje como recién creado. Si el navegador no deja guardar, simplemente no se ofrece "Cancelar". */
export function marcarViajeNuevo(id: string): void {
  try { sessionStorage.setItem(CLAVE, id); } catch { /* storage bloqueado: se ignora */ }
}

/** true si el viaje con ese id es el que se acaba de crear en esta pestaña. */
export function esViajeNuevo(id: string): boolean {
  try { return sessionStorage.getItem(CLAVE) === id; } catch { return false; }
}

/** Quita la marca: a partir de acá el viaje ya es uno "normal". */
export function olvidarViajeNuevo(): void {
  try { sessionStorage.removeItem(CLAVE); } catch { /* storage bloqueado: se ignora */ }
}
