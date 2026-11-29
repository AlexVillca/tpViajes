import { AfterViewInit, Directive, ElementRef, DoCheck, HostListener, inject } from '@angular/core';

/**
 * Hace que un <textarea> crezca solo a medida que se escribe (como los comentarios de YouTube).
 * Cómo: cada vez que cambia el contenido pone la altura en "auto" para que el navegador calcule
 * cuánto mide el texto (scrollHeight) y después fija esa altura. El tope (max-h) y el scroll
 * se definen con clases en el propio textarea. Se usa así: <textarea appAutoajustar></textarea>
 */
@Directive({
  selector: 'textarea[appAutoajustar]',
  standalone: true
})
export class AutoajustarDirective implements AfterViewInit, DoCheck {
  private readonly area: HTMLTextAreaElement = inject(ElementRef<HTMLTextAreaElement>).nativeElement;
  private ultimoValor: string | null = null;

  // Mientras el usuario escribe o pega
  @HostListener('input')
  ajustar(): void {
    // Si todavía no se dibujó (altura 0), no hay nada que medir
    if (this.area.scrollHeight === 0) return;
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
