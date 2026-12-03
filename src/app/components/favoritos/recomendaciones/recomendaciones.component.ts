import { Component, inject, Input, OnChanges, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { take } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { DatoPipe } from '../../../core/i18n/idioma.pipes';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { IdUsuarioService } from '../../../core/service/id-usuario.service';
import { ValoracionesService } from '../../../core/service/valoraciones.service';
import { PaisDataService } from '../../../core/service/pais-data.service';
import { CiudadDataService } from '../../../core/service/ciudad-data.service';
import { normalizarTexto } from '../../../core/utils/texto.util';
import { imagenPorDefecto } from '../../../core/utils/imagen.util';
import { Ciudad, Pais } from '../../../models/interface/pais.interface';
import { ListaFav } from '../../../models/interface/usuario.interface';
import { Valoracion } from '../../../models/interface/valoracion.interface';

/** Cuántas ciudades se recomiendan como máximo. */
const CANTIDAD = 6;
/** Desde cuántas estrellas una valoración cuenta como "me gustó". */
const VALORACION_QUE_GUSTA = 4;

/** Una ciudad recomendada y por qué. */
export interface Recomendacion {
  pais: Pais;
  ciudad: Ciudad;
  imagen?: string;
  /** Parecido con lo que le gusta a la persona, de 0 a 1. */
  parecido: number;
  /** Los tipos de atracción que tiene en común con lo que le gusta (para mostrar el motivo). */
  motivos: string[];
}

const clave = (paisId: string, ciudad: string): string => `${paisId}|${ciudad}`;

/** Palabras clave de un tipo de atracción: "Palacio, museo" cuenta como "palacio" y como "museo". */
function partesDeTipo(tipo: string, ingles = false): string[] {
  return tipo.split(ingles ? /,|\sand\s/ : /,|\sy\s/).map(p => p.trim()).filter(Boolean);
}

/**
 * "Te puede gustar": recomienda ciudades del catálogo parecidas a las que la persona guardó en sus listas
 * o valoró con 4 o 5 estrellas. El parecido se mide por los tipos de atracciones (museos, playas,
 * castillos...): con lo que le gusta se arma un perfil que cuenta cuántas de esas ciudades tienen cada tipo,
 * y cada ciudad candidata se compara con ese perfil con la similitud del coseno (cuánto apuntan para el mismo
 * lado los dos conjuntos de tipos, sin que gane una ciudad solo por tener muchas atracciones).
 * Deja afuera las ciudades que ya guardó o valoró. Todo se calcula en el navegador.
 */
@Component({
  selector: 'app-recomendaciones',
  standalone: true,
  imports: [CommonModule, TranslatePipe, DatoPipe],
  templateUrl: './recomendaciones.component.html'
})
export class RecomendacionesComponent implements OnInit, OnChanges {
  @Input() listas: ListaFav[] = [];
  @Input() paises: Pais[] = [];

  private readonly ids = inject(IdUsuarioService);
  private readonly valoracionesService = inject(ValoracionesService);
  private readonly idioma = inject(IdiomaService);
  private readonly router = inject(Router);
  private readonly paisData = inject(PaisDataService);
  private readonly ciudadData = inject(CiudadDataService);

  readonly imagenPorDefecto = imagenPorDefecto;
  recomendaciones: Recomendacion[] = [];
  /** No hay nada guardado ni bien valorado: todavía no se puede recomendar. */
  sinGustos = false;
  cargando = true;

  private misValoraciones: Valoracion[] | null = null;
  /** Nombre en inglés de cada tipo (sale de los textos en inglés del catálogo). */
  private tiposEnIngles = new Map<string, string>();
  /** Cómo se escribe cada tipo en español (la primera vez que aparece en el catálogo). */
  private tiposEnEspanol = new Map<string, string>();

  ngOnInit(): void {
    this.ids.id$.pipe(take(1)).subscribe(id => {
      // Sin valoraciones (o si no cargan) igual se recomienda con los favoritos.
      this.valoracionesService.getTodas().subscribe({
        next: todas => { this.misValoraciones = todas.filter(v => v.usuarioId === id); this.calcular(); },
        error: () => { this.misValoraciones = []; this.calcular(); }
      });
    });
  }

  ngOnChanges(): void {
    this.calcular();
  }

  /** Nombre de un tipo en el idioma de la página. */
  nombreTipo(tipo: string): string {
    return (this.idioma.esIngles ? this.tiposEnIngles.get(tipo) : this.tiposEnEspanol.get(tipo)) ?? tipo;
  }

  abrir(r: Recomendacion): void {
    this.paisData.setPais(r.pais);
    this.ciudadData.setCiudad(r.ciudad);
    this.router.navigate(['/ciudad', r.pais.id, r.ciudad.nombre]);
  }

  private calcular(): void {
    if (this.misValoraciones === null || !this.paises.length) return;
    this.cargando = false;
    this.aprenderNombresDeTipos();

    // Ciudades guardadas en alguna lista (los favoritos guardan el código del país, no su id).
    const guardadas = new Set<string>();
    for (const lista of this.listas) {
      for (const enLista of lista.listaCiudades) {
        for (const pais of this.paises.filter(p => p.codigo === enLista.codigoPais)) {
          if (pais.ciudades?.some(c => c.nombre === enLista.nombre)) guardadas.add(clave(pais.id, enLista.nombre));
        }
      }
    }
    const valoradas = new Map(this.misValoraciones.map(v => [clave(v.paisId, v.ciudad), v.puntaje]));
    const gustan = new Set(guardadas);
    valoradas.forEach((puntaje, k) => { if (puntaje >= VALORACION_QUE_GUSTA) gustan.add(k); });

    // Perfil: cuántas de las ciudades que le gustan tienen cada tipo de atracción.
    const perfil = new Map<string, number>();
    for (const { pais, ciudad } of this.todasLasCiudades()) {
      if (!gustan.has(clave(pais.id, ciudad.nombre))) continue;
      for (const tipo of this.tiposDe(ciudad)) perfil.set(tipo, (perfil.get(tipo) ?? 0) + 1);
    }
    this.sinGustos = perfil.size === 0;
    if (this.sinGustos) { this.recomendaciones = []; return; }
    const largoPerfil = Math.sqrt([...perfil.values()].reduce((suma, n) => suma + n * n, 0));

    const candidatas: Recomendacion[] = [];
    for (const { pais, ciudad } of this.todasLasCiudades()) {
      const k = clave(pais.id, ciudad.nombre);
      if (guardadas.has(k) || valoradas.has(k)) continue;
      const tipos = this.tiposDe(ciudad);
      if (!tipos.size) continue;
      let enComun = 0;
      tipos.forEach(t => { enComun += perfil.get(t) ?? 0; });
      if (enComun === 0) continue;
      const motivos = [...tipos].filter(t => perfil.has(t)).sort((a, b) => (perfil.get(b) ?? 0) - (perfil.get(a) ?? 0)).slice(0, 2);
      candidatas.push({
        pais, ciudad, motivos,
        parecido: enComun / (largoPerfil * Math.sqrt(tipos.size)),
        imagen: ciudad.atracciones?.find(a => a.imagen?.startsWith('assets/'))?.imagen ?? ciudad.atracciones?.find(a => a.imagen)?.imagen
      });
    }
    this.recomendaciones = candidatas
      .sort((a, b) => b.parecido - a.parecido || a.ciudad.nombre.localeCompare(b.ciudad.nombre))
      .slice(0, CANTIDAD);
  }

  private *todasLasCiudades(): Generator<{ pais: Pais; ciudad: Ciudad }> {
    for (const pais of this.paises) for (const ciudad of pais.ciudades ?? []) yield { pais, ciudad };
  }

  /** Tipos distintos de las atracciones de una ciudad, normalizados ("museo", "palacio"...). */
  private tiposDe(ciudad: Ciudad): Set<string> {
    const tipos = new Set<string>();
    for (const a of ciudad.atracciones ?? []) for (const parte of partesDeTipo(a.tipo ?? '')) tipos.add(normalizarTexto(parte));
    return tipos;
  }

  private aprenderNombresDeTipos(): void {
    for (const { ciudad } of this.todasLasCiudades()) {
      for (const a of ciudad.atracciones ?? []) {
        const es = partesDeTipo(a.tipo ?? '');
        const en = partesDeTipo(a.en?.tipo ?? '', true);
        es.forEach((parte, i) => {
          const k = normalizarTexto(parte);
          if (!this.tiposEnEspanol.has(k)) this.tiposEnEspanol.set(k, mayuscula(parte));
          // Solo si el tipo en inglés tiene las mismas partes se sabe cuál corresponde a cuál.
          if (en.length === es.length && !this.tiposEnIngles.has(k)) this.tiposEnIngles.set(k, mayuscula(en[i]));
        });
      }
    }
  }
}

const mayuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);
