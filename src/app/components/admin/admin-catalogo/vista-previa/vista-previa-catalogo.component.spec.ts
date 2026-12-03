import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VistaPreviaCatalogoComponent } from './vista-previa-catalogo.component';
import { Atraccion, Ciudad } from '../../../../models/interface/pais.interface';
import { proveerTraducciones } from '../../../../core/i18n/traducciones.providers';
import { IdiomaService } from '../../../../core/i18n/idioma.service';

describe('VistaPreviaCatalogoComponent', () => {
  let fixture: ComponentFixture<VistaPreviaCatalogoComponent>;
  const atraccion: Atraccion = {
    nombre: 'Foro', tipo: 'Ruinas', descripcion: 'Antiguo centro de Roma.', imagen: 'sin-link',
    ubicacion: { direccion: '', latitud: 41.89, longitud: 12.49 },
    en: { nombre: 'Forum' }
  };
  const ciudad: Ciudad = { nombre: 'Roma', latitud: 41.9, longitud: 12.5, actividades: 'Caminar.', consejos: '', comentarios: '', atracciones: [atraccion] };

  function crear(entradas: Partial<VistaPreviaCatalogoComponent>) {
    TestBed.configureTestingModule({ imports: [VistaPreviaCatalogoComponent], providers: [proveerTraducciones()] });
    TestBed.inject(IdiomaService).cambiar('es');
    fixture = TestBed.createComponent(VistaPreviaCatalogoComponent);
    fixture.componentRef.setInput('ciudad', ciudad);
    for (const [clave, valor] of Object.entries(entradas)) fixture.componentRef.setInput(clave, valor);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('muestra la tarjeta como la ve un visitante y la lista de chequeo con lo que falta', () => {
    const el = crear({ atraccion, indice: 0, centro: [41.9, 12.5], requeridos: ['nombre', 'imagen'], incompletos: ['imagen'] });
    expect(el.textContent).toContain('Foro');
    expect(el.textContent).toContain('Antiguo centro de Roma.');
    expect(el.textContent).toContain('Faltan datos obligatorios');
    const items = Array.from(el.querySelectorAll('ul li')).map(li => li.textContent!.replace(/\s+/g, ' ').trim());
    expect(items.some(t => t.includes('✓') && t.includes('Nombre'))).toBeTrue();
    expect(items.some(t => t.includes('✗') && t.includes('Imagen'))).toBeTrue();
  });

  it('con todo completo avisa que está listo', () => {
    const el = crear({ atraccion, requeridos: ['nombre'], incompletos: [] });
    expect(el.textContent).toContain('Todo listo');
  });

  it('cambia entre español e inglés, y marca el inglés que falta', () => {
    const el = crear({ atraccion, requeridos: [], incompletos: [] });
    expect(el.querySelector('h3')!.textContent).toContain('Foro');
    expect(el.textContent).toContain('Falta la traducción al inglés de: Tipo, Descripción');
    const botones = Array.from(el.querySelectorAll<HTMLButtonElement>('header button'));
    botones[1].click();
    fixture.detectChanges();
    expect(el.querySelector('h3')!.textContent).toContain('Forum');
    expect(botones[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('avisa la imagen que no carga y la distancia al centro', async () => {
    const el = crear({ atraccion, km: 120, requeridos: [], incompletos: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Todavía no hay una imagen válida.');
    expect(el.textContent).toContain('a 120 km del centro de la ciudad');
    expect(el.textContent).toContain('No tiene dirección');
  });

  it('sin coordenadas no muestra el mapa y lo explica', () => {
    const sinCoordenadas = { ...atraccion, ubicacion: { direccion: 'x', latitud: null, longitud: null } };
    const el = crear({ atraccion: sinCoordenadas, requeridos: [], incompletos: [] });
    expect(el.querySelector('app-mapa-atracciones')).toBeNull();
    expect(el.textContent).toContain('Sin coordenadas válidas');
  });

  it('la vista previa de una ciudad muestra su ficha, el mapa y los avisos', () => {
    const el = crear({ atraccion: null, centro: [41.9, 12.5], requeridos: ['atracciones'], incompletos: [] });
    expect(el.querySelector('h3')!.textContent).toContain('Roma');
    expect(el.textContent).toContain('Caminar.');
    expect(el.querySelector('app-mapa-atracciones')).not.toBeNull();
    expect(el.textContent).toContain('no tiene cargado: Consejos, Comentarios');
  });

  it('"Volver a editar", Escape y "Guardar" emiten sus eventos', () => {
    const el = crear({ atraccion, requeridos: [], incompletos: [] });
    const cerrar = jasmine.createSpy('cerrar');
    const guardar = jasmine.createSpy('guardar');
    fixture.componentInstance.cerrar.subscribe(cerrar);
    fixture.componentInstance.guardar.subscribe(guardar);
    const botones = Array.from(el.querySelectorAll<HTMLButtonElement>('.mt-5 button'));
    botones[0].click();
    botones[1].click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(cerrar).toHaveBeenCalledTimes(2);
    expect(guardar).toHaveBeenCalledTimes(1);
  });
});
