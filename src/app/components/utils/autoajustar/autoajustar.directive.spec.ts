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

    area.value = 'texto largo '.repeat(30);
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(area.offsetHeight).toBeGreaterThan(alturaInicial);
    fixture.nativeElement.remove();
  });

  it('vuelve a achicarse cuando se vacía el campo', () => {
    const { fixture, area } = crear();
    const alturaInicial = area.offsetHeight;

    area.value = 'texto largo '.repeat(30);
    area.dispatchEvent(new Event('input'));
    area.value = '';
    fixture.detectChanges();

    expect(area.offsetHeight).toBe(alturaInicial);
    fixture.nativeElement.remove();
  });

  function apretarEnter(area: HTMLTextAreaElement) {
    area.setSelectionRange(area.value.length, area.value.length);
    const evento = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    area.dispatchEvent(evento);
    return evento.defaultPrevented;
  }

  it('Enter permite un salto de línea y una línea en blanco, pero no más seguidas', () => {
    const { fixture, area } = crear();
    area.value = 'hola';
    expect(apretarEnter(area)).toBeFalse();
    area.value = 'hola\n';
    expect(apretarEnter(area)).toBeFalse();
    area.value = 'hola\n\n';
    expect(apretarEnter(area)).toBeTrue();
    fixture.nativeElement.remove();
  });

  it('Enter se bloquea al llegar al máximo de saltos de línea', () => {
    const { fixture, area } = crear();
    area.value = 'a\n'.repeat(10);
    expect(apretarEnter(area)).toBeTrue();
    fixture.nativeElement.remove();
  });

  it('un texto pegado con muchos saltos seguidos queda con una sola línea en blanco', () => {
    const { fixture, area } = crear();
    area.value = 'hola\n\n\n\n\nmundo';
    area.dispatchEvent(new Event('input'));
    expect(area.value).toBe('hola\n\nmundo');
    fixture.nativeElement.remove();
  });
});
