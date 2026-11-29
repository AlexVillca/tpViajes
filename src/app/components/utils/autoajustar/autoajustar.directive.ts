import { limitarSaltos, COMENTARIO_MAX_SALTOS } from '../../../core/utils/moderacion';
import { AfterViewInit, Directive, ElementRef, DoCheck, HostListener, inject } from '@angular/core';

/**
 * Hace que un <textarea> crezca solo a medida que se escribe (como los comentarios de YouTube).
 * Cómo: cada vez que cambia el contenido pone la altura en "auto" para que el navegador calcule
 * cuánto mide el texto (scrollHeight) y después fija esa altura. El tope (max-h) y el scroll
 * se definen con clases en el propio textarea. Se usa así: <textarea appAutoajustar></textarea>
 * Los saltos de línea con Enter se permiten, pero con control (así no se puede agrandar el recuadro
 * apretando Enter mil veces): como mucho una línea en blanco seguida y un máximo de saltos en total.
 */
@Directive({
  selector: 'textarea[appAutoajustar]',
  standalone: true
})
export class AutoajustarDirective implements AfterViewInit, DoCheck {
  private readonly area: HTMLTextAreaElement = inject(ElementRef<HTMLTextAreaElement>).nativeElement;
  private ultimoValor: string | null = null;

  // Enter: se bloquea si formaría una segunda línea en blanco seguida o si ya se llegó al máximo de saltos
  @HostListener('keydown.enter', ['$event'])
  controlarEnter(evento: Event): void {
    const antes = this.area.value.slice(0, this.area.selectionStart);
    const saltos = (this.area.value.match(/\n/g) ?? []).length;
    if (antes.endsWith('\n\n') || saltos >= COMENTARIO_MAX_SALTOS) evento.preventDefault();
  }

  // Mientras el usuario escribe o pega
  @HostListener('input')
  alEscribir(): void {
    // Si se pegó un texto con demasiados saltos, aplica el mismo límite y avisa al formulario del cambio
    const limpio = limitarSaltos(this.area.value);
    if (limpio !== this.area.value) {
      this.area.value = limpio;
      this.area.dispatchEvent(new Event('input'));   // vuelve a entrar acá, ya con el texto limpio
      return;
    }
    this.ajustar();
  }

  /** Mide el texto y deja el recuadro con la altura justa. */
  ajustar(): void {
    // Si todavía no se dibujó (altura 0), no hay nada que medir
    if (this.area.scrollHeight === 0) return;
    // Recuerda el texto medido, así ngDoCheck solo reajusta cuando el valor cambia por código
    this.ultimoValor = this.area.value;
    this.area.style.height = 'auto';
    // offsetHeight - clientHeight = bordes: se suman para que no aparezca un scroll de más
    this.area.style.height = `${this.area.scrollHeight + (this.area.offsetHeight - this.area.clientHeight)}px`;
  }

  ngAfterViewInit(): void {
    this.ajustar();
  }

  // Cubre los cambios que no disparan "input", como vaciar el campo después de enviar
  ngDoCheck(): void {
    if (this.area.value !== this.ultimoValor) {
      this.ultimoValor = this.area.value;
      this.ajustar();
    }
  }
}
