import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, provideRouter, TitleStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { TituloPaginaService } from './titulo-pagina.service';
import { proveerTraducciones } from '../i18n/traducciones.providers';

@Component({ standalone: true, template: '' })
class PaginaComun {}

/** Una página que muestra un dato (como la ficha de un país) y pone su propio título. */
@Component({ standalone: true, template: '' })
class PaginaConDato {
  constructor() {
    const idioma = inject(TranslateService);
    inject(TituloPaginaService).establecer(inject(ActivatedRoute), () => (idioma.currentLang === 'en' ? 'Spain' : 'España'));
  }
}

describe('TituloPaginaService', () => {
  let harness: RouterTestingHarness;
  const titulo = () => TestBed.inject(Title).getTitle();

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [proveerTraducciones(),
        provideRouter([
          { path: 'paises', component: PaginaComun, title: 'titulos.paises' },
          { path: 'pais/:id', component: PaginaConDato, title: 'titulos.pais' },
          { path: 'sin-titulo', component: PaginaComun }
        ]),
        { provide: TitleStrategy, useExisting: TituloPaginaService }]
    });
    TestBed.inject(TranslateService).use('es');
    harness = await RouterTestingHarness.create();
  });

  it('cada página tiene su título en la pestaña, con el nombre de la app', async () => {
    await harness.navigateByUrl('/paises');
    expect(titulo()).toBe('Países · deRuta');
  });

  it('una página sin título muestra solo el nombre de la app', async () => {
    await harness.navigateByUrl('/sin-titulo');
    expect(titulo()).toBe('deRuta');
  });

  it('una página con un dato pone el dato, y al irse vuelve el título de la página nueva', async () => {
    await harness.navigateByUrl('/pais/es');
    expect(titulo()).toBe('España · deRuta');
    await harness.navigateByUrl('/paises');
    expect(titulo()).toBe('Países · deRuta');
  });

  it('al cambiar el idioma, el título se traduce solo', async () => {
    await harness.navigateByUrl('/paises');
    TestBed.inject(TranslateService).use('en');
    expect(titulo()).toBe('Countries · deRuta');
    await harness.navigateByUrl('/pais/es');
    expect(titulo()).toBe('Spain · deRuta');
  });
});
