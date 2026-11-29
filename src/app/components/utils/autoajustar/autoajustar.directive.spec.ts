import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AutoajustarDirective } from './autoajustar.directive';

@Component({
  standalone: true,
  imports: [AutoajustarDirective],
  template: `<textarea appAutoajustar rows="1" style="width: 200px; resize: none; overflow: hidden"></textarea>`
})
class AnfitrionComponent {}

describe('AutoajustarDirective', () => {
  function crear() {
    const fixture = TestBed.createComponent(AnfitrionComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const area: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    return { fixture, area };
  }

  it('crece cuando se escribe un texto largo', () => {
    const { fixture, area } = crear();
    const alturaInicial = area.offsetHeight;

    area.value = 'línea\n'.repeat(8);
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(area.offsetHeight).toBeGreaterThan(alturaInicial);
    fixture.nativeElement.remove();
  });

  it('vuelve a achicarse cuando se vacía el campo', () => {
    const { fixture, area } = crear();
    const alturaInicial = area.offsetHeight;

    area.value = 'línea\n'.repeat(8);
    area.dispatchEvent(new Event('input'));
    area.value = '';
    fixture.detectChanges();

    expect(area.offsetHeight).toBe(alturaInicial);
    fixture.nativeElement.remove();
  });
});
