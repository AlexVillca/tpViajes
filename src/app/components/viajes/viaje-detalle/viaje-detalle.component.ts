import { esViajeNuevo, olvidarViajeNuevo } from '../../../core/utils/viaje-nuevo.util';
import { Component, DestroyRef, HostListener, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, concatMap, debounceTime, forkJoin, map, of, Subject } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { DatoPipe } from '../../../core/i18n/idioma.pipes';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { PaisesService } from '../../../core/service/paises.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { TituloPaginaService } from '../../../core/service/titulo-pagina.service';
import { AtraccionEnViaje, DiaDeViaje, MAX_ATRACCIONES_POR_DIA, MAX_DIAS, Viaje, ViajesService } from '../../../core/service/viajes.service';
import { distanciaKm, distanciaTotalKm, ordenPorCercania, Punto } from '../../../core/utils/distancia.util';
import { normalizarTexto } from '../../../core/utils/texto.util';
import { Atraccion, Ciudad, Pais } from '../../../models/interface/pais.interface';
import { MapaRecorridoComponent, Parada } from '../mapa-recorrido/mapa-recorrido.component';
import { PopUpConfirmarComponent } from '../../utils/pop-up-confirmar/pop-up-confirmar.component';
import { ConCambiosSinGuardar } from '../../../core/auth/cambios-sin-guardar.guard';

/** Una atracción del catálogo con su ciudad, su país y dónde está (si tiene coordenadas). */
export interface AtraccionDelCatalogo {
  pais: Pais;
  ciudad: Ciudad;
  atraccion: Atraccion;
  punto: Punto | null;
  /** Nombres de la atracción, la ciudad y el país en los dos idiomas, sin tildes: para el buscador. */
  texto: string;
}

/** Una parada del día en pantalla: lo guardado en el viaje y lo que se encontró en el catálogo. */
interface ParadaEnPantalla {
  ref: AtraccionEnViaje;
  /** null si la atracción ya no está en el catálogo (un admin la borró o le cambió el nombre). */
  datos: AtraccionDelCatalogo | null;
  /** Distancia en línea recta desde la parada anterior que tiene ubicación, en km. */
  desdeAnterior: number | null;
}

type EstadoGuardado = 'guardado' | 'pendiente' | 'guardando' | 'error';

const MAXIMO_RESULTADOS = 8;
/** Espera sin cambios antes de guardar solo (así varios cambios seguidos van en un solo pedido). */
const ESPERA_GUARDADO_MS = 700;

const claveDe = (paisId: string, ciudad: string, atraccion: string): string => `${paisId}|${ciudad}|${atraccion}`;

/**
 * Planificador de un viaje: días con atracciones del catálogo en orden, un mapa con el recorrido de cada
 * día y la distancia en línea recta entre paradas. "Ordenar por cercanía" reordena el día con el método
 * del vecino más cercano. Cada cambio se guarda solo en la cuenta.
 */
@Component({
  selector: 'app-viaje-detalle',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, DatoPipe, MapaRecorridoComponent, PopUpConfirmarComponent],
  templateUrl: './viaje-detalle.component.html'
})
export class ViajeDetalleComponent implements OnInit, OnDestroy, ConCambiosSinGuardar {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly viajesService = inject(ViajesService);
  private readonly paisesService = inject(PaisesService);
  private readonly feedback = inject(FeedbackService);
  private readonly titulo = inject(TituloPaginaService);
  private readonly idioma = inject(IdiomaService);
  private readonly destroyRef = inject(DestroyRef);

  readonly maxDias = MAX_DIAS;
  readonly maxPorDia = MAX_ATRACCIONES_POR_DIA;

  viaje: Viaje | null = null;
  cargando = true;
  error = '';
  diaElegido = 0;
  paradas: ParadaEnPantalla[] = [];
  paradasMapa: Parada[] = [];
  distanciaDelDia = 0;
  busqueda = '';
  resultados: AtraccionDelCatalogo[] = [];
  estadoGuardado: EstadoGuardado = 'guardado';
  errorGuardado = '';
  nombreEditado = '';
  /** El día que se está por quitar (mientras se muestra la confirmación). */
  diaABorrar: number | null = null;
  /** Mientras se pregunta si salir sin guardar: la respuesta que espera la guarda de la ruta. */
  salidaPendiente: ((salir: boolean) => void) | null = null;
  /** true si el viaje se acaba de crear desde "Mis viajes": solo entonces se ofrece "Cancelar" (descartarlo). */
  esNuevo = false;
  /** true mientras se pregunta si descartar un viaje que ya tiene atracciones. */
  confirmandoDescartar = false;
  /** true cuando el viaje se descartó: ya no hay que guardar nada (se acaba de borrar). */
  private descartado = false;
  /** true si el servidor dice que el viaje ya no existe (se borró desde otro lado): no tiene sentido reintentar ni guardar. */
  viajeBorrado = false;

  private catalogo: AtraccionDelCatalogo[] = [];
  private porClave = new Map<string, AtraccionDelCatalogo>();
  private readonly cambios = new Subject<void>();

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    // "Mis viajes" deja una marca en sessionStorage cuando recién crea el viaje (sobrevive a recargar, pero se borra al salir).
    this.esNuevo = esViajeNuevo(id);
    forkJoin([this.viajesService.getViaje(id), this.paisesService.getPaises()]).subscribe({
      next: ([viaje, paises]) => {
        this.armarCatalogo(paises);
        this.viaje = viaje;
        this.nombreEditado = viaje.nombre;
        this.titulo.establecer(this.route, () => this.viaje?.nombre ?? '');
        this.cargando = false;
        this.actualizarDia();
      },
      error: (e: Error) => { this.cargando = false; this.error = e.message; }
    });

    // Guardado automático: espera un momento sin cambios y manda el viaje entero. Los guardados van de a uno
    // (concatMap): si llega otro cambio mientras se guarda, el nuevo espera a que termine el anterior. Así dos
    // pedidos nunca se cruzan en el camino y en la base siempre queda el último.
    this.cambios.pipe(
      debounceTime(ESPERA_GUARDADO_MS),
      concatMap(() => this.enviar()),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();

    // Al cambiar de idioma se rehacen los nombres de las paradas del mapa.
    this.idioma.idioma$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.actualizarDia());
  }

  ngOnDestroy(): void {
    // Al salir de la pantalla el viaje deja de ser "nuevo": con "Atrás" ya no se vuelve a ofrecer "Cancelar".
    olvidarViajeNuevo();
    // Si se fue de la página con un cambio sin guardar (pendiente, guardándose o que falló), se intenta una vez más.
    if (this.viaje && !this.descartado && !this.viajeBorrado && this.estadoGuardado !== 'guardado') {
      this.viajesService.guardarViaje(this.viaje.id, { nombre: this.viaje.nombre, dias: this.viaje.dias }).subscribe({ error: () => undefined });
    }
  }

  /** Lo consulta la guarda de la ruta antes de salir: si el último guardado falló, pregunta antes de perderlo. */
  puedeSalir(): boolean | Promise<boolean> {
    if (this.descartado || this.viajeBorrado || this.estadoGuardado === 'guardado' || !this.viaje) return true;
    const preguntar = () => new Promise<boolean>(resolver => { this.salidaPendiente = resolver; });
    if (this.estadoGuardado === 'error') return preguntar();
    // Hay cambios que todavía no se mandaron (o se están mandando): se guardan ahora y recién después se sale,
    // así la pantalla siguiente (por ejemplo "Mis viajes") ya muestra el cambio. Si falla, se pregunta qué hacer.
    const viaje = this.viaje;
    this.estadoGuardado = 'guardando';
    return new Promise<boolean>(resolver => {
      this.viajesService.guardarViaje(viaje.id, { nombre: viaje.nombre, dias: viaje.dias }).subscribe({
        next: () => { this.estadoGuardado = 'guardado'; resolver(true); },
        error: (e: Error) => { this.estadoGuardado = 'error'; this.errorGuardado = e.message; resolver(preguntar()); }
      });
    });
  }

  responderSalida(salir: boolean): void {
    this.salidaPendiente?.(salir);
    this.salidaPendiente = null;
  }

  /**
   * "Listo": guarda lo que falte y recién después vuelve a "Mis viajes".
   * Cómo: toma el nombre escrito (por si el cuadro todavía no soltó el foco), y si hay cambios sin guardar
   * los manda ahora mismo, sin esperar al guardado automático, y espera la respuesta. Así la lista ya
   * muestra el nombre nuevo. Si el guardado falla, se queda en la pantalla y avisa.
   */
  listo(): void {
    if (!this.viaje || this.viajeBorrado || this.descartado) {
      this.router.navigate(['/viajes']);
      return;
    }
    this.guardarNombre();
    if (this.estadoGuardado === 'guardado') {
      this.router.navigate(['/viajes']);
      return;
    }
    const viaje = this.viaje;
    this.estadoGuardado = 'guardando';
    this.viajesService.guardarViaje(viaje.id, { nombre: viaje.nombre, dias: viaje.dias }).subscribe({
      next: () => { this.estadoGuardado = 'guardado'; this.router.navigate(['/viajes']); },
      error: (e: Error) => { this.estadoGuardado = 'error'; this.errorGuardado = e.message; this.feedback.error(e.message); }
    });
  }

  /** "Cancelar": un viaje sin atracciones se descarta enseguida; si ya tiene, primero se pregunta. */
  pedirDescartar(): void {
    if (this.totalAtracciones > 0) this.confirmandoDescartar = true;
    else this.descartar();
  }

  /** Borra el viaje recién creado y vuelve a "Mis viajes" (así no quedan viajes vacíos en la lista). */
  descartar(): void {
    this.confirmandoDescartar = false;
    if (!this.viaje) return;
    // Se marca antes de borrar para que ni el guardado automático ni ngOnDestroy vuelvan a mandar el viaje.
    this.descartado = true;
    this.viajesService.borrarViaje(this.viaje.id).subscribe({
      next: () => this.router.navigate(['/viajes']),
      error: (e: Error) => { this.descartado = false; this.feedback.error(e.message); }
    });
  }

  /** Al cerrar o recargar la pestaña con cambios sin guardar, el navegador pregunta antes (con su propio aviso). */
  @HostListener('window:beforeunload', ['$event'])
  avisarAntesDeCerrar(evento: BeforeUnloadEvent): void {
    if (!this.viaje || this.descartado || this.viajeBorrado || this.estadoGuardado === 'guardado') return;
    evento.preventDefault();
    evento.returnValue = '';
  }

  get dia(): DiaDeViaje | null {
    return this.viaje?.dias[this.diaElegido] ?? null;
  }

  get diaLleno(): boolean {
    return (this.dia?.atracciones.length ?? 0) >= MAX_ATRACCIONES_POR_DIA;
  }

  /** Hacen falta al menos 3 paradas con ubicación para que reordenar cambie algo. */
  get puedeOrdenar(): boolean {
    return this.paradas.filter(p => p.datos?.punto).length >= 3;
  }

  get totalAtracciones(): number {
    return this.viaje?.dias.reduce((suma, d) => suma + d.atracciones.length, 0) ?? 0;
  }

  elegirDia(indice: number): void {
    this.diaElegido = indice;
    this.actualizarDia();
  }

  agregarDia(): void {
    if (!this.viaje || this.viaje.dias.length >= MAX_DIAS) return;
    this.viaje.dias.push({ atracciones: [] });
    this.diaElegido = this.viaje.dias.length - 1;
    this.huboCambios();
  }

  /** Un día vacío se quita enseguida; si tiene atracciones, primero se pregunta. */
  pedirQuitarDia(): void {
    if (!this.viaje || this.viaje.dias.length <= 1) return;
    if (this.dia?.atracciones.length) this.diaABorrar = this.diaElegido;
    else this.quitarDia(this.diaElegido);
  }

  quitarDia(indice: number): void {
    this.diaABorrar = null;
    if (!this.viaje || this.viaje.dias.length <= 1) return;
    this.viaje.dias.splice(indice, 1);
    this.diaElegido = Math.min(this.diaElegido, this.viaje.dias.length - 1);
    this.huboCambios();
  }

  agregar(a: AtraccionDelCatalogo): void {
    const dia = this.dia;
    if (!dia || this.diaLleno || this.estaEnElDia(a)) return;
    dia.atracciones.push({ paisId: a.pais.id, ciudad: a.ciudad.nombre, nombre: a.atraccion.nombre });
    this.huboCambios();
  }

  estaEnElDia(a: AtraccionDelCatalogo): boolean {
    const clave = claveDe(a.pais.id, a.ciudad.nombre, a.atraccion.nombre);
    return !!this.dia?.atracciones.some(r => claveDe(r.paisId, r.ciudad, r.nombre) === clave);
  }

  /** Sube (-1) o baja (+1) una parada un lugar. */
  mover(indice: number, delta: -1 | 1): void {
    const lista = this.dia?.atracciones;
    const destino = indice + delta;
    if (!lista || destino < 0 || destino >= lista.length) return;
    [lista[indice], lista[destino]] = [lista[destino], lista[indice]];
    this.huboCambios();
  }

  quitar(indice: number): void {
    this.dia?.atracciones.splice(indice, 1);
    this.huboCambios();
  }

  /**
   * Reordena el día para recorrerlo con menos distancia: arranca en la primera parada y va siempre a la más
   * cercana de las que faltan. Las que no tienen ubicación quedan al final, en el orden en que estaban.
   */
  ordenarPorCercania(): void {
    const dia = this.dia;
    if (!dia || !this.puedeOrdenar) return;
    const conUbicacion = this.paradas.filter(p => p.datos?.punto);
    const sinUbicacion = this.paradas.filter(p => !p.datos?.punto);
    const antes = this.distanciaDelDia;
    const orden = ordenPorCercania(conUbicacion.map(p => p.datos!.punto!));
    dia.atracciones = [...orden.map(i => conUbicacion[i].ref), ...sinUbicacion.map(p => p.ref)];
    this.huboCambios();
    this.feedback.success(this.distanciaDelDia < antes - 0.001 ? 'viajes.ordenado' : 'viajes.yaOrdenado');
  }

  guardarNombre(): void {
    const nombre = this.nombreEditado.trim().slice(0, 80);
    if (!this.viaje || !nombre || nombre === this.viaje.nombre) {
      this.nombreEditado = this.viaje?.nombre ?? '';
      return;
    }
    this.viaje.nombre = nombre;
    this.titulo.establecer(this.route, () => this.viaje?.nombre ?? '');
    this.huboCambios();
  }

  reintentar(): void {
    this.huboCambios();
  }

  /** Busca por el nombre de la atracción, de la ciudad o del país (en los dos idiomas y sin tildes). */
  buscar(): void {
    const palabras = normalizarTexto(this.busqueda).split(/\s+/).filter(Boolean);
    if (!palabras.length || palabras.join('').length < 2) { this.resultados = []; return; }
    this.resultados = this.catalogo.filter(a => palabras.every(p => a.texto.includes(p))).slice(0, MAXIMO_RESULTADOS);
  }

  /** Distancia en línea recta desde la última parada del día (para elegir algo cerca). */
  distanciaDesdeUltima(a: AtraccionDelCatalogo): number | null {
    const ultima = [...this.paradas].reverse().find(p => p.datos?.punto)?.datos?.punto;
    return ultima && a.punto && !this.estaEnElDia(a) ? distanciaKm(ultima, a.punto) : null;
  }

  /** "850 m", "1,2 km" o "35 km", con el formato del idioma de la página. */
  formatoDistancia(km: number): string {
    if (km < 1) {
      const metros = Math.round((km * 1000) / 10) * 10;
      return `${new Intl.NumberFormat(this.idioma.locale).format(metros)} m`;
    }
    return `${new Intl.NumberFormat(this.idioma.locale, { maximumFractionDigits: km < 10 ? 1 : 0 }).format(km)} km`;
  }

  nombreParada(p: ParadaEnPantalla): string {
    return p.datos ? this.idioma.dato(p.datos.atraccion, 'nombre') : p.ref.nombre;
  }

  private huboCambios(): void {
    this.actualizarDia();
    this.estadoGuardado = 'pendiente';
    this.cambios.next();
  }

  private enviar() {
    if (!this.viaje) return of(null);
    this.estadoGuardado = 'guardando';
    return this.viajesService.guardarViaje(this.viaje.id, { nombre: this.viaje.nombre, dias: this.viaje.dias }).pipe(
      // Si mientras tanto hubo otro cambio, queda "pendiente": lo guarda el próximo pedido.
      map(() => { if (this.estadoGuardado === 'guardando') this.estadoGuardado = 'guardado'; }),
      catchError((e: Error) => {
        this.estadoGuardado = 'error';
        // Un 404 al guardar significa que el viaje ya no existe: se avisa con un mensaje claro y se deja de intentar.
        this.viajeBorrado = e.message === 'mensajes.recursoNoEncontrado';
        this.errorGuardado = this.viajeBorrado ? 'viajes.viajeYaNoExiste' : e.message;
        return of(null);
      })
    );
  }

  /** Rearma las paradas del día elegido: datos del catálogo, distancias y puntos del mapa. */
  private actualizarDia(): void {
    const dia = this.dia;
    if (!dia) { this.paradas = []; this.paradasMapa = []; this.distanciaDelDia = 0; return; }
    let anterior: Punto | null = null;
    this.paradas = dia.atracciones.map(ref => {
      const datos = this.porClave.get(claveDe(ref.paisId, ref.ciudad, ref.nombre)) ?? null;
      let desdeAnterior: number | null = null;
      if (datos?.punto) {
        if (anterior) desdeAnterior = distanciaKm(anterior, datos.punto);
        anterior = datos.punto;
      }
      return { ref, datos, desdeAnterior };
    });
    const conUbicacion = this.paradas
      .map((p, i) => ({ punto: p.datos?.punto ?? null, numero: i + 1, nombre: this.nombreParada(p) }))
      .filter((x): x is { punto: Punto; numero: number; nombre: string } => x.punto !== null);
    this.paradasMapa = conUbicacion.map(x => ({ numero: x.numero, nombre: x.nombre, latitud: x.punto.latitud, longitud: x.punto.longitud }));
    this.distanciaDelDia = distanciaTotalKm(conUbicacion.map(x => x.punto));
  }

  private armarCatalogo(paises: Pais[]): void {
    for (const pais of paises) {
      for (const ciudad of pais.ciudades ?? []) {
        for (const atraccion of ciudad.atracciones ?? []) {
          const u = atraccion.ubicacion;
          // Las coordenadas 0,0 son un dato de relleno (es el medio del océano), no una ubicación real.
          const punto = u && typeof u.latitud === 'number' && typeof u.longitud === 'number' && !(u.latitud === 0 && u.longitud === 0)
            ? { latitud: u.latitud, longitud: u.longitud } : null;
          const texto = normalizarTexto([atraccion.nombre, atraccion.en?.nombre, ciudad.nombre, ciudad.en?.nombre, pais.nombre, pais.en?.nombre]
            .filter(Boolean).join(' '));
          const item: AtraccionDelCatalogo = { pais, ciudad, atraccion, punto, texto };
          this.catalogo.push(item);
          this.porClave.set(claveDe(pais.id, ciudad.nombre, atraccion.nombre), item);
        }
      }
    }
  }
}
