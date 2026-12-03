/**
 * Pin numerado de una atracción en los mapas (el de la ciudad y el del recorrido del planificador).
 * El estilo está hecho con clases de Tailwind y vive acá, en un solo lugar, para que los dos mapas se vean iguales.
 * La clase "pin-atraccion" se conserva solo como etiqueta para encontrar los pines (por ejemplo, en los tests).
 */
export const CLASES_PIN_ATRACCION = 'pin-atraccion group';

const CLASES_NUMERO_PIN = 'flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-2 border-solid border-white '
  + 'bg-[#0e7490] text-[0.9rem] font-bold text-white shadow-[0_2px_6px_rgba(15,76,92,0.5)] '
  + 'transition-colors duration-[120ms] group-hover:bg-[#0891b2] motion-reduce:transition-none';

/** HTML del círculo con el número del pin. El número viene de la app (nunca de un usuario), por eso no hace falta escaparlo. */
export function htmlPinAtraccion(numero: number): string {
  return `<span class="${CLASES_NUMERO_PIN}">${numero}</span>`;
}
