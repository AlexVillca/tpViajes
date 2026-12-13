import { normalizarTexto } from '../../../core/utils/texto.util';
import { desplazamiento } from '../../../core/utils/movimiento.util';
import { Component, EventEmitter, inject, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Atraccion, Ciudad, Pais } from '../../../models/interface/pais.interface';
import { PaisesService } from '../../../core/service/paises.service';
import { AdminService, CambiosPais } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';
import { distanciaKm, esCoordenadaValida, mediana, Punto } from '../../../core/utils/geo';
import { EstadoImagen, probarImagen } from '../../../core/utils/imagen.util';
import { VistaPreviaCatalogoComponent } from './vista-previa/vista-previa-catalogo.component';
import { ejemploDe, IdiomaEjemplo } from './admin-ejemplos.util';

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
/** Datos obligatorios de cada atracción nueva o modificada (la dirección y el horario son opcionales). */
type CampoObligatorio = 'nombre' | 'tipo' | 'descripcion' | 'imagen' | 'latitud' | 'longitud';
const CAMPOS_OBLIGATORIOS: CampoObligatorio[] = ['nombre', 'tipo', 'descripcion', 'imagen', 'latitud', 'longitud'];
/** Datos de la vista previa: lo que se muestra y la lista de chequeo, calculados al abrirla (el formulario no se puede tocar mientras está abierta). */
interface VistaPrevia {
  ciudad: Ciudad;
  atraccion: Atraccion | null;
  indice: number;
  centro: Punto | null;
  km: number | null;
  requeridos: string[];
  incompletos: string[];
}
/** Cuántos km puede quedar una atracción lejos del centro de su ciudad antes de mostrar el aviso. */
const DISTANCIA_MAXIMA_KM = 50;
/** Máximo de caracteres de cada texto, igual que valida el backend. */
const LARGOS: Record<string, number> = { nombre: 160, tipo: 300, horario: 300, direccion: 300 };

/**
 * Catálogo: lista de países (con buscador y estado oculto/visible) y editor del país elegido.
 * Se edita un borrador; "Guardar" manda el país completo y "Descartar" vuelve a lo guardado.
 * Cada texto se carga a mano en español y en inglés (si el inglés queda vacío, la app muestra el español).
 * El nombre de una ciudad ya guardada no se edita porque comentarios, valoraciones y favoritos se enlazan
 * por él; el de una ciudad recién agregada sí, hasta que se guarda. Una ciudad se puede quitar mientras nadie la use.
 */
@Component({
  selector: 'app-admin-catalogo',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, PopUpConfirmarComponent, VistaPreviaCatalogoComponent],
  templateUrl: './admin-catalogo.component.html'
})
export class AdminCatalogoComponent implements OnInit {
  private readonly paisesService = inject(PaisesService);
  private readonly admin = inject(AdminService);
  private readonly feedback = inject(FeedbackService);
  private readonly idioma = inject(IdiomaService);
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
  private _ciudadIndice = 0;
  /** Pestaña de la ciudad abierta: sus datos o su lista de atracciones. */
  pestana: 'ciudad' | 'atracciones' = 'atracciones';
  /** Posición de la atracción desplegada en la lista (solo una a la vez); null si todas están plegadas. */
  atraccionAbierta: number | null = null;

  get ciudadIndice(): number { return this._ciudadIndice; }
  /**
   * Elegir una ciudad (por el selector o desde el código) deja todo plegado: ninguna atracción abierta y, según
   * la ciudad, la pestaña que más se necesita: los datos si es nueva (hay que completarlos), las atracciones si ya existía.
   */
  set ciudadIndice(indice: number) {
    // Si se deja una ciudad nueva en la que no se cargó ningún dato, se descarta: no tiene sentido guardarla.
    // Se quita de la lista, y si la ciudad elegida estaba después, su posición corre un lugar.
    const actual = this.borrador?.ciudades?.[this._ciudadIndice];
    if (this.borrador?.ciudades && actual && indice !== this._ciudadIndice && this.esNueva(actual) && this.ciudadVacia(actual)) {
      this.borrador.ciudades = this.borrador.ciudades.filter(c => c !== actual);
      if (indice > this._ciudadIndice) indice--;
    }
    this._ciudadIndice = indice;
    this.atraccionAbierta = null;
    const c = this.borrador?.ciudades?.[indice];
    this.pestana = c && this.esNueva(c) ? 'ciudad' : 'atracciones';
  }
  guardando = false;
  /** País al que se quiere pasar cuando hay cambios sin guardar (pide confirmación). */
  paisPendiente: Pais | null = null;
  /** La imagen rota que se quería abrir cuando apareció la confirmación de cambio de país. */
  rotaPendiente: ImagenRota | null = null;
  atraccionABorrar: number | null = null;
  /** Ciudad que se quiere quitar (pide confirmación). */
  ciudadABorrar: Ciudad | null = null;
  /** Pasa a true cuando se intenta guardar con datos obligatorios sin completar: recién ahí se marcan en rojo. */
  intentoGuardar = false;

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

  /** Nombre del país en el idioma actual (si no tiene traducción, queda el español). */
  nombrePais(pais: Pais): string {
    return this.idioma.dato(pais, 'nombre');
  }

  /**
   * Lista de la izquierda: los países ordenados por su nombre en el idioma actual y filtrados por lo que se
   * escribe en el buscador (que encuentra el país tanto por el nombre en español como por el de inglés).
   * Como se recalcula en cada chequeo, al cambiar de idioma la lista se actualiza sola.
   */
  get paisesFiltrados(): Pais[] {
    const b = this.busqueda.trim().toLowerCase();
    const lista = b
      ? this.paises.filter(p => [p.nombre, p.en?.nombre].some(n => n?.toLowerCase().includes(b)))
      : this.paises;
    return [...lista].sort((x, y) => this.nombrePais(x).localeCompare(this.nombrePais(y), this.idioma.actual));
  }

  get ciudad(): Ciudad | null {
    return this.borrador?.ciudades?.[this.ciudadIndice] ?? null;
  }

  get hayCambios(): boolean {
    return !!this.borrador && JSON.stringify(this.borrador) !== JSON.stringify(this.original);
  }

  /** Ejemplo en gris para un campo de texto vacío (ver admin-ejemplos.util.ts), en el idioma del cuadro. */
  ejemplo(clave: string, idioma: IdiomaEjemplo): string {
    return ejemploDe(clave, idioma);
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
    // Si todavía no hay coordenadas quedan en null (antes se guardaba 0 y el pin terminaba en el océano).
    a.ubicacion = { direccion: valor, latitud: a.ubicacion?.latitud ?? null, longitud: a.ubicacion?.longitud ?? null };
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
    if (!this.borrador || !this.puedeAgregarCiudad) return;
    const ciudad: Ciudad = { nombre: '', latitud: null, longitud: null, infoWikipedia: '', actividades: '', consejos: '', comentarios: '', atracciones: [], en: {} };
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

  /** La persona confirmó cambiar de país: si venía de una imagen rota, se abre su ciudad y su atracción. */
  confirmarCambioDePais(): void {
    const pais = this.paisPendiente;
    const rota = this.rotaPendiente;
    this.rotaPendiente = null;
    if (!pais) return;
    this.abrir(pais);
    if (rota && rota.pais.id === pais.id) this.irA(rota);
  }

  abrir(pais: Pais): void {
    this.paisPendiente = null;
    this.intentoGuardar = false;
    this.original = pais;
    this.borrador = structuredClone(pais);
    this.ciudadIndice = 0;
  }

  descartar(): void {
    if (!this.original) return;
    this.intentoGuardar = false;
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
    this.recortarNombres(borrador);
    // Antes de mandar nada se revisan los datos obligatorios: si falta alguno no se guarda y se marcan en rojo.
    this.intentoGuardar = true;
    const primero = this.primerProblema();
    if (primero) {
      this.feedback.error('admin.catalogo.faltanDatos');
      this.ciudadIndice = primero.ciudad;
      // Se muestra el lugar del problema: la pestaña de datos de la ciudad o la atracción incompleta, desplegada.
      this.pestana = primero.atraccion === null ? 'ciudad' : 'atracciones';
      this.atraccionAbierta = primero.atraccion;
      // Espera a que Angular dibuje la ciudad y lleva el foco al primer campo marcado.
      setTimeout(() => {
        const campo = document.querySelector<HTMLElement>('#editor-pais .campo-faltante');
        campo?.scrollIntoView({ behavior: desplazamiento(), block: 'center' });
        campo?.focus({ preventScroll: true });
      });
      return;
    }
    // Tampoco se guarda una ciudad o atracción repetida (se comparan sin tildes ni mayúsculas): "Córdoba" y "Cordoba" son la misma.
    const repetido = this.primerRepetido();
    if (repetido) {
      this.feedback.error(repetido.atraccion === null ? 'admin.catalogo.ciudadRepetida' : 'admin.catalogo.atraccionRepetida');
      this.ciudadIndice = repetido.ciudad;
      this.pestana = repetido.atraccion === null ? 'ciudad' : 'atracciones';
      this.atraccionAbierta = repetido.atraccion;
      return;
    }
    const cambios: CambiosPais = { ciudades: borrador.ciudades ?? [] };
    // El nombre en español no se manda: no se edita desde el panel.
    for (const campo of CAMPOS_PAIS.filter(c => c !== 'nombre')) (cambios as Record<string, unknown>)[campo] = borrador[campo] ?? '';
    if (borrador.en) cambios.en = borrador.en;
    if (borrador.visa) cambios.visa = borrador.visa;
    this.guardando = true;
    this.admin.actualizarPais(borrador.id, cambios).subscribe({
      next: guardado => {
        this.guardando = false;
        this.intentoGuardar = false;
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

  /**
   * Dice si se puede agregar otra atracción: la ciudad tiene que estar guardada (una ciudad nueva primero se
   * completa y se guarda) y no puede haber otra atracción nueva o modificada que todavía esté incompleta.
   * Así no se acumulan atracciones vacías.
   */
  get puedeAgregarAtraccion(): boolean {
    const c = this.ciudad;
    if (!c || this.esNueva(c)) return false;
    return !(c.atracciones ?? []).some(a => this.hayQueRevisar(c, a) && this.datosFaltantes(a) > 0);
  }

  /** Dice si una ciudad no tiene cargado ningún dato (ni nombre, ni coordenadas, ni textos, ni atracciones, ni inglés). */
  ciudadVacia(c: Ciudad): boolean {
    const vacio = (v: unknown): boolean => v === null || v === undefined || String(v).trim() === '';
    const textosEn = Object.values(c.en ?? {}).every(v => vacio(v));
    return vacio(c.nombre) && vacio(c.latitud) && vacio(c.longitud) && vacio(c.infoWikipedia)
      && vacio(c.actividades) && vacio(c.consejos) && vacio(c.comentarios)
      && (c.atracciones?.length ?? 0) === 0 && textosEn;
  }

  /** Dice si se puede agregar otra ciudad: no puede haber ya una ciudad nueva sin guardar. */
  get puedeAgregarCiudad(): boolean {
    return !(this.borrador?.ciudades ?? []).some(c => this.esNueva(c));
  }

  agregarAtraccion(): void {
    const ciudad = this.ciudad;
    if (!ciudad || !this.puedeAgregarAtraccion) return;
    ciudad.atracciones = [...(ciudad.atracciones ?? []), {
      nombre: '', tipo: '', descripcion: '', imagen: '', ubicacion: { direccion: '', latitud: null, longitud: null }
    } as Atraccion];
    // La nueva queda desplegada (las demás, plegadas), a la vista y con el foco en su nombre.
    const indice = ciudad.atracciones.length - 1;
    this.pestana = 'atracciones';
    this.atraccionAbierta = indice;
    setTimeout(() => {
      const nombre = document.getElementById(`atraccion-nombre-${indice}`);
      nombre?.scrollIntoView({ behavior: desplazamiento(), block: 'center' });
      nombre?.focus({ preventScroll: true });
    });
  }

  borrarAtraccion(): void {
    const ciudad = this.ciudad;
    if (ciudad?.atracciones && this.atraccionABorrar !== null) {
      ciudad.atracciones = ciudad.atracciones.filter((_, i) => i !== this.atraccionABorrar);
    }
    this.atraccionABorrar = null;
    // Las posiciones se corrieron: se pliega todo para no dejar abierta otra atracción por error.
    this.atraccionAbierta = null;
  }

  /**
   * Quita la ciudad del borrador; se borra al guardar. La API solo lo acepta si nadie la usa: comentarios,
   * valoraciones, favoritos y viajes la encuentran por el nombre. Si la usan, avisa y con "Descartar" vuelve.
   */
  quitarCiudad(): void {
    const ciudad = this.ciudadABorrar;
    this.ciudadABorrar = null;
    if (!this.borrador?.ciudades || !ciudad) return;
    this.borrador.ciudades = this.borrador.ciudades.filter(c => c !== ciudad);
    // Queda elegida la ciudad que pasó a ocupar su lugar (o la última), con todo plegado.
    this._ciudadIndice = Math.max(0, Math.min(this._ciudadIndice, this.borrador.ciudades.length - 1));
    this.atraccionAbierta = null;
    const elegida = this.borrador.ciudades[this._ciudadIndice];
    this.pestana = elegida && this.esNueva(elegida) ? 'ciudad' : 'atracciones';
  }

  /**
   * Las coordenadas se editan como texto y se guardan como número; se acepta la coma decimal ("41,89").
   * Si un campo queda vacío (o no es un número) queda sin valor: con las dos vacías, la atracción no
   * aparece en el mapa. Antes se guardaba 0, y el pin terminaba en el océano, frente a África.
   */
  setCoordenada(a: Atraccion, campo: 'latitud' | 'longitud', valor: string | number | null): void {
    a.ubicacion = { direccion: a.ubicacion?.direccion ?? '', latitud: a.ubicacion?.latitud ?? null, longitud: a.ubicacion?.longitud ?? null };
    a.ubicacion[campo] = this.aNumero(valor);
  }

  /** Igual que setCoordenada, pero para el centro de la ciudad. */
  setCoordenadaCiudad(ciudad: Ciudad, campo: 'latitud' | 'longitud', valor: string | number | null): void {
    ciudad[campo] = this.aNumero(valor);
  }

  /** Convierte lo escrito en un número (acepta coma decimal); si está vacío o no es un número, devuelve null. */
  private aNumero(valor: string | number | null): number | null {
    const texto = String(valor ?? '').trim().replace(',', '.');
    const numero = texto === '' ? NaN : Number(texto);
    return Number.isFinite(numero) ? numero : null;
  }

  // ---------- Datos obligatorios ----------

  /** Cuáles datos son obligatorios en los textos de las atracciones (los de CAMPOS_ATRACCION). */
  esObligatorio(campo: string): boolean {
    return campo === 'nombre' || campo === 'tipo' || campo === 'descripcion';
  }

  /**
   * Dice si una atracción hay que revisarla: es nueva o el administrador la modificó en este borrador.
   * Cómo: se la compara con la que había guardada; si es idéntica, no se toca (así las atracciones viejas
   * que quedaron incompletas no impiden guardar el resto).
   */
  private hayQueRevisar(ciudad: Ciudad, a: Atraccion): boolean {
    const guardada = this.original?.ciudades?.find(c => c.nombre === ciudad.nombre);
    if (!guardada || this.esNueva(ciudad)) return true;
    const texto = JSON.stringify(a);
    return !(guardada.atracciones ?? []).some(g => JSON.stringify(g) === texto);
  }

  /** Dice si un dato obligatorio de la atracción está completo y bien escrito. */
  private cumple(a: Atraccion, campo: CampoObligatorio): boolean {
    switch (campo) {
      case 'imagen': {
        const url = (a.imagen ?? '').trim();
        return /^https?:\/\//i.test(url) || url.startsWith('assets/');
      }
      case 'latitud':
      case 'longitud':
        return esCoordenadaValida(a.ubicacion?.latitud, a.ubicacion?.longitud);
      default:
        return (a[campo] ?? '').trim() !== '';
    }
  }

  /** Despliega la atracción (y pliega la que estaba abierta); si ya estaba desplegada, la pliega. */
  alternarAtraccion(indice: number): void {
    this.atraccionAbierta = this.atraccionAbierta === indice ? null : indice;
  }

  /** Cuántos de los datos obligatorios le faltan a una atracción (para la etiqueta de su fila plegada). */
  datosFaltantes(a: Atraccion): number {
    return CAMPOS_OBLIGATORIOS.filter(campo => !this.cumple(a, campo)).length;
  }

  /** Para el formulario: true si ese dato es obligatorio, ya se intentó guardar y todavía no está completo. */
  falta(ciudad: Ciudad, a: Atraccion, campo: CampoObligatorio): boolean {
    return this.intentoGuardar && this.hayQueRevisar(ciudad, a) && !this.cumple(a, campo);
  }

  /** Igual que falta(), pero para el nombre y el centro de una ciudad nueva (en las ya guardadas no son obligatorios). */
  faltaCiudad(ciudad: Ciudad, campo: 'nombre' | 'latitud' | 'longitud'): boolean {
    if (!this.intentoGuardar || !this.esNueva(ciudad)) return false;
    if (campo === 'nombre') return (ciudad.nombre ?? '').trim() === '';
    return !esCoordenadaValida(ciudad.latitud, ciudad.longitud);
  }

  /** Saca los espacios de los costados de los nombres de las ciudades nuevas y de las atracciones nuevas o modificadas. */
  private recortarNombres(pais: Pais): void {
    for (const c of pais.ciudades ?? []) {
      if (this.esNueva(c) && typeof c.nombre === 'string') c.nombre = c.nombre.trim();
      for (const a of c.atracciones ?? []) if (this.hayQueRevisar(c, a) && typeof a.nombre === 'string') a.nombre = a.nombre.trim();
    }
  }

  /**
   * Busca un nombre repetido que esté por guardarse: una ciudad NUEVA igual a otra del país, o una atracción
   * nueva o modificada igual a otra de su ciudad. Devuelve dónde está (ciudad y, si es una atracción, su posición).
   * Los repetidos que ya estaban guardados no bloquean nada.
   */
  private primerRepetido(): { ciudad: number; atraccion: number | null } | null {
    const ciudades = this.borrador?.ciudades ?? [];
    const clave = (n: unknown): string => normalizarTexto(typeof n === 'string' ? n : '');
    for (let ci = 0; ci < ciudades.length; ci++) {
      const c = ciudades[ci];
      if (this.esNueva(c) && ciudades.some((otra, oi) => oi !== ci && clave(otra.nombre) === clave(c.nombre))) return { ciudad: ci, atraccion: null };
      const atracciones = c.atracciones ?? [];
      const ai = atracciones.findIndex((a, i) => this.hayQueRevisar(c, a) && atracciones.some((otra, oi) => oi !== i && clave(otra.nombre) === clave(a.nombre)));
      if (ai >= 0) return { ciudad: ci, atraccion: ai };
    }
    return null;
  }

  /** Primer lugar con datos sin completar (para llevar al administrador hasta ahí), o null si está todo bien. */
  private primerProblema(): { ciudad: number; atraccion: number | null } | null {
    const ciudades = this.borrador?.ciudades ?? [];
    for (let ci = 0; ci < ciudades.length; ci++) {
      const c = ciudades[ci];
      if (this.faltaCiudad(c, 'nombre') || this.faltaCiudad(c, 'latitud')) return { ciudad: ci, atraccion: null };
      const ai = (c.atracciones ?? []).findIndex(a => this.hayQueRevisar(c, a) && CAMPOS_OBLIGATORIOS.some(campo => !this.cumple(a, campo)));
      if (ai >= 0) return { ciudad: ci, atraccion: ai };
    }
    return null;
  }

  // ---------- Vista previa ----------

  /** Vista previa abierta (null si está cerrada). */
  vistaPrevia: VistaPrevia | null = null;

  /**
   * Abre la vista previa de una atracción (por su posición en la ciudad) o, con null, de la ciudad.
   * Cómo: calcula una sola vez qué datos obligatorios faltan, el centro de referencia y la distancia, y se
   * los entrega a la ventana; ahí se ve como lo vería un visitante y se puede guardar o volver a editar.
   */
  abrirVistaPrevia(indice: number | null): void {
    const c = this.ciudad;
    if (!c) return;
    const a = indice === null ? null : c.atracciones?.[indice] ?? null;
    if (a) {
      this.vistaPrevia = {
        ciudad: c, atraccion: a, indice: indice as number, centro: this.centroDe(c, a), km: this.kmLejosDeCiudad(c, a),
        requeridos: [...CAMPOS_OBLIGATORIOS], incompletos: CAMPOS_OBLIGATORIOS.filter(campo => !this.cumple(a, campo))
      };
      return;
    }
    const incompletos: string[] = [];
    if (this.esNueva(c)) {
      if (!(c.nombre ?? '').trim()) incompletos.push('nombre');
      if (!esCoordenadaValida(c.latitud, c.longitud)) incompletos.push('latitud', 'longitud');
    }
    if ((c.atracciones ?? []).some(x => this.hayQueRevisar(c, x) && CAMPOS_OBLIGATORIOS.some(campo => !this.cumple(x, campo)))) incompletos.push('atracciones');
    this.vistaPrevia = {
      ciudad: c, atraccion: null, indice: 0,
      centro: esCoordenadaValida(c.latitud, c.longitud) ? [c.latitud as number, c.longitud as number] : null, km: null,
      requeridos: this.esNueva(c) ? ['nombre', 'latitud', 'longitud', 'atracciones'] : ['atracciones'], incompletos
    };
  }

  cerrarVistaPrevia(): void {
    this.vistaPrevia = null;
  }

  /** "Guardar" desde la vista previa: la cierra y guarda igual que el botón de la barra (con las mismas validaciones). */
  guardarDesdeVista(): void {
    this.vistaPrevia = null;
    this.guardar();
  }

  // ---------- Aviso de coordenadas lejos de la ciudad ----------

  /** Coordenadas de una atracción como punto del mapa, o null si no tiene (o no son válidas). */
  private punto(a: Atraccion): Punto | null {
    const u = a.ubicacion;
    return esCoordenadaValida(u?.latitud, u?.longitud) ? [u!.latitud as number, u!.longitud as number] : null;
  }

  /**
   * Centro de referencia de la ciudad. Si la ciudad tiene sus coordenadas, esas; si no (las ciudades
   * viejas no las tienen), el punto medio de las demás atracciones. Con menos de 2 de ellas no hay
   * referencia confiable y no se avisa nada.
   */
  private centroDe(ciudad: Ciudad, excluir: Atraccion): Punto | null {
    if (esCoordenadaValida(ciudad.latitud, ciudad.longitud)) return [ciudad.latitud as number, ciudad.longitud as number];
    const otros = (ciudad.atracciones ?? []).filter(x => x !== excluir).map(x => this.punto(x)).filter((p): p is Punto => p !== null);
    if (otros.length < 2) return null;
    return [mediana(otros.map(p => p[0])), mediana(otros.map(p => p[1]))];
  }

  /** Si la atracción queda a más de DISTANCIA_MAXIMA_KM del centro de su ciudad, devuelve los km (redondeados). */
  kmLejosDeCiudad(ciudad: Ciudad, a: Atraccion): number | null {
    const p = this.punto(a);
    const centro = p ? this.centroDe(ciudad, a) : null;
    if (!p || !centro) return null;
    const km = distanciaKm(p, centro);
    return km > DISTANCIA_MAXIMA_KM ? Math.round(km) : null;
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
    this.imagenesRotas = rotas.sort((x, y) => this.nombrePais(x.pais).localeCompare(this.nombrePais(y.pais), this.idioma.actual));
    this.revisando = false;
    this.feedback.success('admin.catalogo.revisionLista');
  }

  /** Desde la lista de imágenes rotas, abre ese país en esa ciudad. */
  irA(rota: ImagenRota): void {
    if (this.hayCambios && rota.pais.id !== this.original?.id) { this.paisPendiente = rota.pais; this.rotaPendiente = rota; return; }
    if (rota.pais.id !== this.original?.id) this.abrir(rota.pais);
    this.ciudadIndice = Math.max(0, this.borrador?.ciudades?.findIndex(c => c.nombre === rota.ciudad) ?? 0);
    // Deja desplegada la atracción con la imagen rota.
    const indice = this.ciudad?.atracciones?.findIndex(a => a.nombre === rota.atraccion) ?? -1;
    this.atraccionAbierta = indice >= 0 ? indice : null;
    setTimeout(() => document.getElementById('editor-pais')?.scrollIntoView({ behavior: desplazamiento(), block: 'start' }));
  }

  /** Cuando se cambia el link de una imagen, se vuelve a probar sola. */
  async reprobar(a: Atraccion, i: number): Promise<void> {
    if (!this.borrador || !this.ciudad) return;
    this.estadoImagenes[this.claveImagen(this.borrador.id, this.ciudad.nombre, i)] = await probarImagen(a.imagen);
  }
}
