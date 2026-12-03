/** Reemplaza una imagen que no cargó por la imagen "no disponible". Usar en el evento (error) de un <img>. */
export function imagenPorDefecto(event: Event): void {
  (event.target as HTMLImageElement).src = 'assets/imagennodisponible.png';
}

/** Resultado de probar una imagen: carga bien, está rota o todavía no hay (o no es un link válido). */
export type EstadoImagen = 'ok' | 'rota' | 'sin';

/** Prueba si una imagen carga en el navegador (con tiempo máximo), igual que la vería un visitante. */
export function probarImagen(url: string | undefined, tiempoMs = 15000): Promise<EstadoImagen> {
  if (!url || (!url.includes('://') && !url.startsWith('assets/'))) return Promise.resolve('sin');
  return new Promise(resolver => {
    const img = new Image();
    const reloj = setTimeout(() => { img.src = ''; resolver('rota'); }, tiempoMs);
    img.onload = () => { clearTimeout(reloj); resolver(img.naturalWidth > 1 ? 'ok' : 'rota'); };
    img.onerror = () => { clearTimeout(reloj); resolver('rota'); };
    img.src = url;
  });
}
