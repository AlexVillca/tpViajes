import { Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { TemaService } from '../../../core/service/tema.service';

/** Interruptor de modo claro / oscuro, igual al de ES / EN: la perilla se desliza hacia el modo activo. */
@Component({
  selector: 'app-selector-tema',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './selector-tema.component.html'
})
export class SelectorTemaComponent {
  readonly tema = inject(TemaService);
}
