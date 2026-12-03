/** true si la persona pidió al sistema operativo reducir el movimiento (animaciones y desplazamientos suaves). */
export function prefiereMenosMovimiento(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Desplazamiento suave, salvo que la persona haya pedido reducir el movimiento. */
export function desplazamiento(): ScrollBehavior {
  return prefiereMenosMovimiento() ? 'auto' : 'smooth';
}
