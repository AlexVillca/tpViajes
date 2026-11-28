import { Component, EventEmitter, inject, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Atraccion, Ciudad, Pais } from '../../../models/interface/pais.interface';
import { PaisesService } from '../../../core/service/paises.service';
import { AdminService, CambiosPais } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';

type EstadoImagen = 'ok' | 'rota' | 'sin';
interface ImagenRota { pais: Pais; ciudad: string; atraccion: string; }

/**
 * Textos del país, en el orden en que se muestran. Cada uno se edita en español y en inglés, uno al lado
 * del otro. El nombre en español no se edita (se muestra como referencia); su versión en inglés sí.
 */
const CAMPOS_PAIS = ['nombre', 'nombreOficial', 'capital', 'moneda', 'idiomaOficial', 'continente', 'clima', 'gastronomia', 'cultura', 'seguridad', 'transporte'] as const;
type CampoPais = typeof CAMPOS_PAIS[number];
/** Textos de cada ciudad que se editan en los dos idiomas (el nombre va aparte). */
const CAMPOS_CIUDAD = ['actividades', 'consejos', 'comentarios'] as const;
type CampoCiudad = typeof CAMPOS_CIUDAD[number];
/** Textos de cada atracción que se editan en los dos idiomas (la dirección va aparte, porque está dentro de "ubicacion"). */
const CAMPOS_ATRACCION = ['nombre', 'tipo', 'descripcion', 'horario'] as const;
type CampoAtraccion = typeof CAMPOS_ATRACCION[number];
/** Máximo de caracteres de cada texto, igual que valida el backend. */
const LARGOS: Record<string, number> = { nombre: 160, tipo: 300, horario: 300, direccion: 300 };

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

/**
 * Catálogo: lista de países (con buscador y estado oculto/visible) y editor del país elegido.
 * Se edita un borrador; "Guardar" manda el país completo y "Descartar" vuelve a lo guardado.
 * Cada texto se carga a mano en español y en inglés (si el inglés queda vacío, la app muestra el español).
 * El nombre de una ciudad ya guardada no se edita porque comentarios, valoraciones y favoritos se enlazan
 * por él; el de una ciudad recién agregada sí, hasta que se guarda.
 */
@Component({
  selector: 'app-admin-catalogo',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, PopUpConfirmarComponent],
  templateUrl: './admin-catalogo.component.html'
})
export class AdminCatalogoComponent implements OnInit {
  private readonly paisesService = inject(PaisesService);
  private readonly admin = inject(AdminService);
  private readonly feedback = inject(FeedbackService);
  @Output() cambio = new EventEmitter<void>();

  readonly camposPais = CAMPOS_PAIS;
  readonly camposCiudad = CAMPOS_CIUDAD;
  readonly camposAtraccion = CAMPOS_ATRACCION;
  readonly camposLargos: string[] = ['clima', 'gastronomia', 'cultura', 'seguridad', 'transporte', 'actividades', 'consejos', 'comentarios', 'descripcion'];
  /** Ciudades agregadas en este borrador y todavía sin guardar: son las únicas cuyo nombre se puede escribir. */
  private ciudadesNuevas = new WeakSet<Ciudad>();

  paises: Pais[] = [];
  cargando = true;
  error = '';
  busqueda = '';

  original: Pais | null = null;
  borrador: Pais | null = null;
  ciudadIndice = 0;
  guardando = false;
  /** País al que se quiere pasar cuando hay cambios sin guardar (pide confirmación). */
  paisPendiente: Pais | null = null;
  atraccionABorrar: number | null = null;

  estadoImagenes: Record<string, EstadoImagen> = {};
  revisando = false;
  progresoRevision = 0;
  totalRevision = 0;
  imagenesRotas: ImagenRota[] | null = null;

  ngOnInit(): void {
    // Con los ocultos incluidos, así se pueden volver a mostrar.
    this.paisesService.getPaises({ incluirOcultos: true }).subscribe({
      next: paises => {
        this.paises = [...paises].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        this.cargando = false;
      },
      error: (e: Error) => { this.error = e.message; this.cargando = false; }
    });
  }

  get paisesFiltrados(): Pais[] {
    const b = this.busqueda.trim().toLowerCase();
    return b ? this.paises.filter(p => p.nombre.toLowerCase().includes(b)) : this.paises;
  }

  get ciudad(): Ciudad | null {
    return this.borrador?.ciudades?.[this.ciudadIndice] ?? null;
  }

  get hayCambios(): boolean {
    return !!this.borrador && JSON.stringify(this.borrador) !== JSON.stringify(this.original);
  }

  esLargo(campo: string): boolean {
    return this.camposLargos.includes(campo);
  }

  largoMaximo(campo: string): number {
    return LARGOS[campo] ?? (this.esLargo(campo) ? 3000 : 300);
  }

  /** Acceso tipado a un texto del país para el formulario. */
  textoPais(campo: CampoPais): string {
    return (this.borrador?.[campo] as string | undefined) ?? '';
  }

  setTextoPais(campo: CampoPais, valor: string): void {
    if (this.borrador && campo !== 'nombre') (this.borrador as unknown as Record<string, unknown>)[campo] = valor;
  }

  /** Texto en inglés de un país, una ciudad o una atracción (vacío si todavía no tiene). */
  textoEn(objeto: { en?: object } | null | undefined, campo: string): string {
    const valor = (objeto?.en as Record<string, unknown> | undefined)?.[campo];
    return typeof valor === 'string' ? valor : '';
  }

  /** Guarda un texto en inglés; si el objeto todavía no tenía la parte "en", se la crea. */
  setTextoEn(objeto: { en?: object } | null | undefined, campo: string, valor: string): void {
    if (objeto) objeto.en = { ...(objeto.en ?? {}), [campo]: valor };
  }

  textoCiudad(ciudad: Ciudad, campo: CampoCiudad): string {
    return ciudad[campo] ?? '';
  }

  setTextoCiudad(ciudad: Ciudad, campo: CampoCiudad, valor: string): void {
    ciudad[campo] = valor;
  }

  textoAtraccion(a: Atraccion, campo: CampoAtraccion): string {
    return a[campo] ?? '';
  }

  setTextoAtraccion(a: Atraccion, campo: CampoAtraccion, valor: string): void {
    a[campo] = valor;
  }

  /** La dirección vive dentro de "ubicacion", junto con las coordenadas. */
  setDireccion(a: Atraccion, valor: string): void {
    a.ubicacion = { direccion: valor, latitud: a.ubicacion?.latitud ?? 0, longitud: a.ubicacion?.longitud ?? 0 };
  }

  direccionEn(a: Atraccion): string {
    return a.en?.ubicacion?.direccion ?? '';
  }

  setDireccionEn(a: Atraccion, valor: string): void {
    a.en = { ...(a.en ?? {}), ubicacion: { ...(a.en?.ubicacion ?? {}), direccion: valor } };
  }

  /** Visa: si hace falta (sí/no) y su descripción en los dos idiomas. Se conservan los otros datos que tenga. */
  setVisaNecesaria(necesaria: boolean): void {
    if (this.borrador) this.borrador.visa = { descripcion: '', ...(this.borrador.visa ?? {}), necesaria };
  }

  setVisaDescripcion(descripcion: string): void {
    if (this.borrador) this.borrador.visa = { necesaria: false, ...(this.borrador.visa ?? {}), descripcion };
  }

  setVisaDescripcionEn(descripcion: string): void {
    if (this.borrador) this.borrador.en = { ...(this.borrador.en ?? {}), visa: { ...(this.borrador.en?.visa ?? {}), descripcion } };
  }

  esNueva(ciudad: Ciudad): boolean {
    return this.ciudadesNuevas.has(ciudad);
  }

  /** Agrega una ciudad vacía al borrador, la deja elegida y lleva el foco a su nombre. */
  agregarCiudad(): void {
    if (!this.borrador) return;
    const ciudad: Ciudad = { nombre: '', infoWikipedia: '', actividades: '', consejos: '', comentarios: '', atracciones: [], en: {} };
    this.ciudadesNuevas.add(ciudad);
    this.borrador.ciudades = [...(this.borrador.ciudades ?? []), ciudad];
    this.ciudadIndice = this.borrador.ciudades.length - 1;
    setTimeout(() => document.getElementById('ciudad-nombre')?.focus());
  }

  elegir(pais: Pais): void {
    if (this.hayCambios && pais.id !== this.original?.id) {
      this.paisPendiente = pais;
      return;
    }
    this.abrir(pais);
  }

  abrir(pais: Pais): void {
    this.paisPendiente = null;
    this.original = pais;
    this.borrador = structuredClone(pais);
    this.ciudadIndice = 0;
  }

  descartar(): void {
    if (!this.original) return;
    this.borrador = structuredClone(this.original);
    // Si se descartó una ciudad recién agregada, se vuelve a una que exista.
    this.ciudadIndice = Math.min(this.ciudadIndice, Math.max(0, (this.borrador.ciudades?.length ?? 1) - 1));
  }

  /** Ocultar o mostrar se guarda en el momento (no depende de "Guardar"). */
  cambiarVisible(pais: Pais): void {
    const visible = !pais.visible;
    this.admin.actualizarPais(pais.id!, { visible }).subscribe({
      next: () => {
        pais.visible = visible;
        if (this.borrador && this.original?.id === pais.id) this.borrador.visible = visible;
        this.feedback.success(visible ? 'admin.catalogo.mostrado' : 'admin.catalogo.ocultado');
        this.cambio.emit();
      },
      error: (e: Error) => this.feedback.error(e.message)
    });
  }

  guardar(): void {
    const borrador = this.borrador;
    if (!borrador?.id || !this.hayCambios || this.guardando) return;
    const cambios: CambiosPais = { ciudades: borrador.ciudades ?? [] };
    // El nombre en español no se manda: no se edita desde el panel.
    for (const campo of CAMPOS_PAIS.filter(c => c !== 'nombre')) (cambios as Record<string, unknown>)[campo] = borrador[campo] ?? '';
    if (borrador.en) cambios.en = borrador.en;
    if (borrador.visa) cambios.visa = borrador.visa;
    this.guardando = true;
    this.admin.actualizarPais(borrador.id, cambios).subscribe({
      next: guardado => {
        this.guardando = false;
        const indice = this.paises.findIndex(p => p.id === guardado.id);
        // Lo que devuelve el backend ya viene limpio (por ejemplo, sin textos de relleno en las imágenes).
        const actualizado = { ...borrador, ...guardado, ciudades: guardado.ciudades };
        if (indice >= 0) this.paises[indice] = actualizado;
        this.original = actualizado;
        this.borrador = structuredClone(actualizado);
        this.feedback.success('admin.catalogo.guardado');
        this.cambio.emit();
      },
      error: (e: Error) => { this.guardando = false; this.feedback.error(e.message); }
    });
  }

  agregarAtraccion(): void {
    const ciudad = this.ciudad;
    if (!ciudad) return;
    ciudad.atracciones = [...(ciudad.atracciones ?? []), { nombre: '', descripcion: '', imagen: '' } as Atraccion];
    setTimeout(() => document.getElementById(`atraccion-nombre-${(ciudad.atracciones?.length ?? 1) - 1}`)?.focus());
  }

  borrarAtraccion(): void {
    const ciudad = this.ciudad;
    if (ciudad?.atracciones && this.atraccionABorrar !== null) {
      ciudad.atracciones = ciudad.atracciones.filter((_, i) => i !== this.atraccionABorrar);
    }
    this.atraccionABorrar = null;
  }

  /**
   * Las coordenadas se editan como texto y se guardan como número; se acepta la coma decimal ("41,89").
   * Si un campo queda vacío (o no es un número) queda sin valor: con las dos vacías, la atracción no
   * aparece en el mapa. Antes se guardaba 0, y el pin terminaba en el océano, frente a África.
   */
  setCoordenada(a: Atraccion, campo: 'latitud' | 'longitud', valor: string | number | null): void {
    const texto = String(valor ?? '').trim().replace(',', '.');
    const numero = texto === '' ? NaN : Number(texto);
    a.ubicacion = { direccion: a.ubicacion?.direccion ?? '', latitud: a.ubicacion?.latitud ?? null, longitud: a.ubicacion?.longitud ?? null };
    a.ubicacion[campo] = Number.isFinite(numero) ? numero : null;
  }

  /**
   * Al cambiar el link de una foto, el crédito que tenía (autor, licencia y link al original) era de la foto
   * anterior: se borra para no atribuirle la nueva a otra persona.
   */
  quitarCredito(a: Atraccion): void {
    delete a.fuenteImagen;
    delete a.creditoImagen;
  }

  claveImagen(paisId: string | undefined, ciudad: string, atraccion: number): string {
    return `${paisId}|${ciudad}|${atraccion}`;
  }

  estadoDe(ciudad: string, indice: number): EstadoImagen | undefined {
    return this.estadoImagenes[this.claveImagen(this.borrador?.id, ciudad, indice)];
  }

  /** Revisa las imágenes de un país (o de todo el catálogo) cargándolas en el navegador, de a 6. */
  async revisarImagenes(soloEste: boolean): Promise<void> {
    if (this.revisando) return;
    const lista = (soloEste && this.borrador ? [this.borrador] : this.paises).flatMap(pais =>
      (pais.ciudades ?? []).flatMap(ciudad => (ciudad.atracciones ?? []).map((a, i) => ({ pais, ciudad: ciudad.nombre, i, a }))));
    this.revisando = true;
    this.progresoRevision = 0;
    this.totalRevision = lista.length;
    const rotas: ImagenRota[] = [];
    let siguiente = 0;
    const trabajador = async () => {
      while (siguiente < lista.length) {
        const item = lista[siguiente++];
        const estado = await probarImagen(item.a.imagen);
        this.estadoImagenes[this.claveImagen(item.pais.id, item.ciudad, item.i)] = estado;
        if (estado !== 'ok') rotas.push({ pais: item.pais, ciudad: item.ciudad, atraccion: item.a.nombre });
        this.progresoRevision++;
      }
    };
    await Promise.all(Array.from({ length: 6 }, trabajador));
    this.imagenesRotas = rotas.sort((x, y) => x.pais.nombre.localeCompare(y.pais.nombre, 'es'));
    this.revisando = false;
    this.feedback.success('admin.catalogo.revisionLista');
  }

  /** Desde la lista de imágenes rotas, abre ese país en esa ciudad. */
  irA(rota: ImagenRota): void {
    if (this.hayCambios && rota.pais.id !== this.original?.id) { this.paisPendiente = rota.pais; return; }
    if (rota.pais.id !== this.original?.id) this.abrir(rota.pais);
    this.ciudadIndice = Math.max(0, this.borrador?.ciudades?.findIndex(c => c.nombre === rota.ciudad) ?? 0);
    setTimeout(() => document.getElementById('editor-pais')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  /** Cuando se cambia el link de una imagen, se vuelve a probar sola. */
  async reprobar(a: Atraccion, i: number): Promise<void> {
    if (!this.borrador || !this.ciudad) return;
    this.estadoImagenes[this.claveImagen(this.borrador.id, this.ciudad.nombre, i)] = await probarImagen(a.imagen);
  }
}
