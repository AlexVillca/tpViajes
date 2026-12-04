import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NoEncontradaComponent } from './no-encontrada.component';
import { proveerTraducciones } from '../../core/i18n/traducciones.providers';

@Component({ standalone: true, template: '<p>página</p>' })
class Pagina {}

describe('NoEncontradaComponent', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [proveerTraducciones(),
        provideRouter([
          { path: 'paises', component: Pagina },
          { path: 'pais/:id', component: Pagina },
          { path: '**', component: NoEncontradaComponent }
        ])]
    });
    harness = await RouterTestingHarness.create();
  });

  it('una dirección que no existe muestra la página 404 con la dirección y los caminos para seguir', async () => {
    await harness.navigateByUrl('/no-existe/%C3%B1and%C3%BA');
    const texto: string = harness.routeNativeElement?.textContent ?? '';
    expect(texto).toContain('No encontramos esta página');
    expect(texto).toContain('/no-existe/ñandú');
    const links = Array.from(harness.routeNativeElement!.querySelectorAll('a')).map(a => a.getAttribute('href'));
    expect(links).toEqual(['/', '/paises']);
  });

  it('si solo cambian las mayúsculas del nombre de la página, lleva a la página y deja el resto como vino', async () => {
    await harness.navigateByUrl('/PAISES');
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/paises');

    await harness.navigateByUrl('/Pais/AR');
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/pais/AR');
  });
});
