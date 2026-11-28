import { CanDeactivateFn } from '@angular/router';

/** Una pantalla que puede tener cambios sin guardar y sabe preguntar antes de que se pierdan. */
export interface ConCambiosSinGuardar {
  /** true si se puede salir; si hay cambios, una promesa que se resuelve con lo que elige la persona. */
  puedeSalir(): boolean | Promise<boolean>;
}

/** Antes de salir de la pantalla (por un link, "Atrás" o el menú), le pregunta si hay cambios sin guardar. */
export const cambiosSinGuardarGuard: CanDeactivateFn<ConCambiosSinGuardar> = (pantalla) => pantalla?.puedeSalir() ?? true;
