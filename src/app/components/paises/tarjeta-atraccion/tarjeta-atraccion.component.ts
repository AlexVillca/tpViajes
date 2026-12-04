import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { Atraccion } from '../../../models/interface/pais.interface';
import { DatoPipe, NumeroPipe } from '../../../core/i18n/idioma.pipes';
import { imagenPorDefecto } from '../../../core/utils/imagen.util';

/**
 * Contenido de la tarjeta de una atracción (número, nombre, descripción, foto y datos). Lo usan la ficha
 * pública de la ciudad y la vista previa del panel de administración, así que las dos se ven igual.
 * La caja que la rodea (borde, sombra, id para enfocarla) la pone quien la usa.
 */
@Component({
  selector: 'app-tarjeta-atraccion',
  standalone: true,
  imports: [CommonModule, TranslatePipe, DatoPipe, NumeroPipe],
  templateUrl: './tarjeta-atraccion.component.html',
  host: { class: 'block' }
})
export class TarjetaAtraccionComponent {
  @Input({ required: true }) atraccion!: Atraccion;
  /** Posición de la atracción en la ciudad, desde 0: se muestra como número desde 1. */
  @Input() indice = 0;

  setImagenError = imagenPorDefecto;
}
