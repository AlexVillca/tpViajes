import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminCatalogoComponent } from './admin-catalogo.component';
import { AdminService } from '../../../core/service/admin.service';
import { PaisesService } from '../../../core/service/paises.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { Pais } from '../../../models/interface/pais.interface';
import { IdiomaService } from '../../../core/i18n/idioma.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('AdminCatalogoComponent - edición bilingüe y ciudades nuevas', () => {
  const italia = (): Pais => ({
    id: 'it', nombre: 'Italia', visible: true, capital: 'Roma', visa: { necesaria: false, descripcion: 'No hace falta.' },
    en: { nombre: 'Italy', capital: 'Rome' },
    ciudades: [{
      nombre: 'Roma', actividades: 'Caminar.', consejos: '', comentarios: '', en: { nombre: 'Rome' },
      atracciones: [{ nombre: 'Coliseo', tipo: 'Monumento', ubicacion: { direccion: 'Piazza', latitud: 41.89, longitud: 12.49 } }]
    }]
  });

  function crear() {
    const admin = jasmine.createSpyObj('AdminService', ['actualizarPais']);
    admin.actualizarPais.and.callFake((_id: string, cambios: Partial<Pais>) => of({ ...italia(), ...cambios }));
    TestBed.configureTestingModule({
      imports: [AdminCatalogoComponent],
      providers: [proveerTraducciones(),
        { provide: PaisesService, useValue: { getPaises: () => of([italia()]) } },
        { provide: AdminService, useValue: admin },
        { provide: FeedbackService, useValue: jasmine.createSpyObj('FeedbackService', ['success', 'error']) }]
    });
    const fixture = TestBed.createComponent(AdminCatalogoComponent);
    fixture.detectChanges();
    fixture.componentInstance.abrir(fixture.componentInstance.paises[0]);
    fixture.detectChanges();
    return { fixture, componente: fixture.componentInstance, admin };
  }

  it('muestra cada texto en español y en inglés, uno al lado del otro', () => {
    const { fixture } = crear();
    const capital = Array.from(fixture.nativeElement.querySelectorAll('fieldset') as NodeListOf<HTMLElement>)
      .find(f => f.querySelector('legend')?.textContent?.trim() === 'Capital')!;
    const campos = capital.querySelectorAll('input');
    expect(campos.length).toBe(2);
    expect(capital.textContent).toContain('Español');
    expect(capital.textContent).toContain('Inglés');
    expect(campos[1].getAttribute('lang')).toBe('en');
  });

  it('guardar manda los textos en inglés y la visa, pero no el nombre en español del país', () => {
    const { componente, admin } = crear();
    componente.setTextoEn(componente.borrador, 'clima', 'Mild.');
    componente.setVisaNecesaria(true);
    componente.setVisaDescripcionEn('E-visa.');
    componente.setTextoPais('nombre', 'Otro nombre');
    componente.guardar();
    const cambios = admin.actualizarPais.calls.mostRecent().args[1];
    expect(cambios.en).toEqual({ nombre: 'Italy', capital: 'Rome', clima: 'Mild.', visa: { descripcion: 'E-visa.' } });
    expect(cambios.visa).toEqual({ necesaria: true, descripcion: 'No hace falta.' });
    expect('nombre' in cambios).toBeFalse();
  });

  it('edita en los dos idiomas los textos de la ciudad y de las atracciones, incluida la dirección', () => {
    const { componente } = crear();
    const ciudad = componente.ciudad!;
    componente.setTextoCiudad(ciudad, 'consejos', 'Reservar.');
    componente.setTextoEn(ciudad, 'consejos', 'Book ahead.');
    const coliseo = ciudad.atracciones![0];
    componente.setTextoEn(coliseo, 'tipo', 'Monument');
    componente.setDireccionEn(coliseo, 'Piazza del Colosseo');
    expect(ciudad.consejos).toBe('Reservar.');
    expect(ciudad.en).toEqual({ nombre: 'Rome', consejos: 'Book ahead.' });
    expect(coliseo.en).toEqual({ tipo: 'Monument', ubicacion: { direccion: 'Piazza del Colosseo' } });
    expect(coliseo.ubicacion?.latitud).toBe(41.89, 'cambiar la dirección en inglés no toca las coordenadas');
  });

  it('agregar una ciudad la deja elegida, con el nombre editable; el de las ciudades guardadas no se puede cambiar', async () => {
    const { fixture, componente } = crear();
    const nombre = () => fixture.nativeElement.querySelector('#ciudad-nombre') as HTMLInputElement;
    componente.pestana = 'ciudad'; // los datos de la ciudad están en su pestaña
    fixture.detectChanges();
    // ngModel aplica "disabled" un instante después de dibujar: se espera a que termine.
    await fixture.whenStable();
    fixture.detectChanges();
    expect(nombre().disabled).toBeTrue();

    componente.agregarCiudad();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(componente.ciudadIndice).toBe(1);
    expect(componente.esNueva(componente.ciudad!)).toBeTrue();
    expect(nombre().disabled).toBeFalse();
  });

  it('la ciudad nueva viaja al guardar y, ya guardada, su nombre queda fijo', () => {
    const { componente, admin } = crear();
    componente.agregarCiudad();
    componente.ciudad!.nombre = 'Florencia';
    componente.setTextoEn(componente.ciudad, 'nombre', 'Florence');
    componente.setCoordenadaCiudad(componente.ciudad!, 'latitud', '43.7696');
    componente.setCoordenadaCiudad(componente.ciudad!, 'longitud', '11.2558');
    componente.guardar();
    const enviadas = admin.actualizarPais.calls.mostRecent().args[1].ciudades;
    expect(enviadas.map((c: { nombre: string }) => c.nombre)).toEqual(['Roma', 'Florencia']);
    expect(componente.esNueva(componente.ciudad!)).toBeFalse();
  });

  it('descartar saca la ciudad sin guardar y vuelve a una que existe', () => {
    const { componente } = crear();
    componente.agregarCiudad();
    componente.descartar();
    expect(componente.borrador!.ciudades!.length).toBe(1);
    expect(componente.ciudad?.nombre).toBe('Roma');
  });

  it('al cambiar el link de una foto se borra el crédito de la foto anterior', async () => {
    const { fixture, componente } = crear();
    const coliseo = componente.ciudad!.atracciones![0];
    componente.atraccionAbierta = 0; // el formulario de la atracción solo se ve desplegado
    Object.assign(coliseo, { imagen: 'assets/atracciones/coliseo.jpg', fuenteImagen: 'https://commons.wikimedia.org/wiki/File:Coliseo.jpg', creditoImagen: 'Autora · CC BY-SA 4.0' });
    fixture.detectChanges();
    await fixture.whenStable();
    // El campo del link de la foto es el que muestra la imagen actual (hay otros links, como el de Wikipedia).
    const campo = (Array.from(fixture.nativeElement.querySelectorAll('input[type="url"]')) as HTMLInputElement[])
      .find(input => input.value === 'assets/atracciones/coliseo.jpg')!;
    campo.value = 'https://otra-foto.ejemplo/coliseo.jpg';
    campo.dispatchEvent(new Event('input'));
    expect(coliseo.imagen).toBe('https://otra-foto.ejemplo/coliseo.jpg');
    expect(coliseo.fuenteImagen).toBeUndefined();
    expect(coliseo.creditoImagen).toBeUndefined();
  });

  it('las coordenadas aceptan coma decimal y, si se borran, quedan vacías (no en 0)', () => {
    const { componente } = crear();
    const coliseo = componente.ciudad!.atracciones![0];
    componente.setCoordenada(coliseo, 'latitud', '41,8902');
    expect(coliseo.ubicacion!.latitud).toBe(41.8902);
    componente.setCoordenada(coliseo, 'latitud', '');
    componente.setCoordenada(coliseo, 'longitud', '   ');
    expect(coliseo.ubicacion).toEqual({ direccion: 'Piazza', latitud: null, longitud: null });
    componente.setCoordenada(coliseo, 'longitud', 'no es un número');
    expect(coliseo.ubicacion!.longitud).toBeNull();
  });

  // --- Validación de datos obligatorios al guardar ---

  /** Agrega una atracción nueva vacía a la ciudad abierta y la devuelve. */
  function atraccionNueva(componente: AdminCatalogoComponent) {
    componente.agregarAtraccion();
    const c = componente.ciudad!;
    return { c, a: c.atracciones![c.atracciones!.length - 1] };
  }

  it('no guarda una atracción nueva incompleta: avisa, marca los campos y no llama al servidor', () => {
    const { fixture, componente, admin } = crear();
    const feedback = TestBed.inject(FeedbackService) as jasmine.SpyObj<FeedbackService>;
    const { c, a } = atraccionNueva(componente);
    componente.guardar();
    fixture.detectChanges();
    expect(admin.actualizarPais).not.toHaveBeenCalled();
    expect(feedback.error).toHaveBeenCalledWith('admin.catalogo.faltanDatos');
    for (const campo of ['nombre', 'tipo', 'descripcion', 'imagen', 'latitud', 'longitud'] as const) {
      expect(componente.falta(c, a, campo)).withContext(campo).toBeTrue();
    }
    expect(fixture.nativeElement.querySelectorAll('.campo-faltante').length).toBeGreaterThanOrEqual(6);
  });

  it('antes de apretar guardar no marca nada en rojo', () => {
    const { fixture, componente } = crear();
    atraccionNueva(componente);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.campo-faltante').length).toBe(0);
  });

  it('con todo completo la atracción nueva se guarda', () => {
    const { componente, admin } = crear();
    const { a } = atraccionNueva(componente);
    Object.assign(a, { nombre: 'Foro', tipo: 'Ruinas', descripcion: 'Antiguo.', imagen: 'https://x.com/f.jpg' });
    componente.setCoordenada(a, 'latitud', '41.8925');
    componente.setCoordenada(a, 'longitud', '12.4853');
    componente.guardar();
    expect(admin.actualizarPais).toHaveBeenCalled();
  });

  it('las coordenadas 0 y 0 cuentan como vacías', () => {
    const { componente } = crear();
    const { c, a } = atraccionNueva(componente);
    componente.setCoordenada(a, 'latitud', '0');
    componente.setCoordenada(a, 'longitud', '0');
    componente.guardar();
    expect(componente.falta(c, a, 'latitud')).toBeTrue();
    expect(componente.falta(c, a, 'longitud')).toBeTrue();
  });

  it('una ciudad nueva sin coordenadas no se guarda; las guardadas no lo exigen', () => {
    const { componente, admin } = crear();
    expect(componente.faltaCiudad(componente.borrador!.ciudades![0], 'latitud')).toBeFalse();
    componente.agregarCiudad();
    componente.ciudad!.nombre = 'Florencia';
    componente.guardar();
    expect(admin.actualizarPais).not.toHaveBeenCalled();
    expect(componente.faltaCiudad(componente.ciudad!, 'latitud')).toBeTrue();
  });

  it('no guarda una ciudad nueva con el mismo nombre que otra (sin tildes ni mayúsculas) y recorta los espacios', () => {
    const { componente, admin } = crear();
    const feedback = TestBed.inject(FeedbackService) as jasmine.SpyObj<FeedbackService>;
    const existente = componente.borrador!.ciudades![0].nombre as string;
    componente.agregarCiudad();
    componente.ciudad!.nombre = `  ${existente.toUpperCase()}  `;
    componente.ciudad!.latitud = 41.9; componente.ciudad!.longitud = 12.5;
    componente.guardar();
    expect(admin.actualizarPais).not.toHaveBeenCalled();
    expect(feedback.error).toHaveBeenCalledWith('admin.catalogo.ciudadRepetida');
    componente.ciudad!.nombre = '  Florencia  ';
    componente.guardar();
    expect(admin.actualizarPais).toHaveBeenCalled();
    expect(admin.actualizarPais.calls.mostRecent().args[1].ciudades!.some((c: { nombre?: string }) => c.nombre === 'Florencia')).toBeTrue();
  });

  it('no guarda una atracción nueva con el nombre de otra de la misma ciudad', () => {
    const { componente, admin } = crear();
    const feedback = TestBed.inject(FeedbackService) as jasmine.SpyObj<FeedbackService>;
    const { c, a } = atraccionNueva(componente);
    const otra = c.atracciones![0].nombre as string;
    Object.assign(a, { nombre: ` ${otra.toLowerCase()} `, tipo: 'Ruinas', descripcion: 'Antiguo.', imagen: 'https://x.com/f.jpg' });
    componente.setCoordenada(a, 'latitud', '41.8925');
    componente.setCoordenada(a, 'longitud', '12.4853');
    componente.guardar();
    expect(admin.actualizarPais).not.toHaveBeenCalled();
    expect(feedback.error).toHaveBeenCalledWith('admin.catalogo.atraccionRepetida');
  });

  it('la vista previa de una atracción se abre con sus datos y lo que le falta, y "Guardar" valida igual que siempre', () => {
    const { fixture, componente, admin } = crear();
    const { c, a } = atraccionNueva(componente);
    a.nombre = 'Foro';
    c.latitud = 41.9; c.longitud = 12.5;
    componente.abrirVistaPrevia(c.atracciones!.length - 1);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-vista-previa-catalogo')).not.toBeNull();
    expect(componente.vistaPrevia!.incompletos).toEqual(['tipo', 'descripcion', 'imagen', 'latitud', 'longitud']);
    componente.guardarDesdeVista();
    fixture.detectChanges();
    expect(componente.vistaPrevia).toBeNull();
    expect(fixture.nativeElement.querySelector('app-vista-previa-catalogo')).toBeNull();
    expect(admin.actualizarPais).not.toHaveBeenCalled();
    expect(componente.falta(c, a, 'tipo')).toBeTrue();
  });

  it('cada atracción y la ciudad tienen su botón de vista previa; la de una ciudad nueva pide nombre y coordenadas', () => {
    const { fixture, componente } = crear();
    atraccionNueva(componente);
    fixture.detectChanges();
    const textos = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('button')).map(b => b.textContent!.trim());
    expect(textos.filter(t => t === 'Vista previa').length).toBe(componente.ciudad!.atracciones!.length);
    componente.pestana = 'ciudad';
    fixture.detectChanges();
    expect(Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('button')).map(b => b.textContent!.trim())).toContain('Vista previa de la ciudad');
    componente.agregarCiudad();
    componente.abrirVistaPrevia(null);
    expect(componente.vistaPrevia!.requeridos).toEqual(['nombre', 'latitud', 'longitud', 'atracciones']);
    expect(componente.vistaPrevia!.incompletos).toEqual(['nombre', 'latitud', 'longitud']);
    componente.cerrarVistaPrevia();
    expect(componente.vistaPrevia).toBeNull();
  });

  it('avisa cuando la atracción queda a más de 50 km del centro de la ciudad', () => {
    const { componente } = crear();
    const { c, a } = atraccionNueva(componente);
    c.latitud = 41.9; c.longitud = 12.5;
    componente.setCoordenada(a, 'latitud', '41.91');
    componente.setCoordenada(a, 'longitud', '12.51');
    expect(componente.kmLejosDeCiudad(c, a)).toBeNull();
    componente.setCoordenada(a, 'latitud', '-41.91'); // signo invertido: cae en otro hemisferio
    expect(componente.kmLejosDeCiudad(c, a)).toBeGreaterThan(50);
  });

  it('la lista de países del admin cambia de idioma, y el buscador entiende los dos nombres', () => {
    const { fixture, componente } = crear();
    const idioma = TestBed.inject(IdiomaService);
    const nombres = () => Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('aside li button span.truncate')).map(e => e.textContent!.trim());
    idioma.cambiar('es');
    fixture.detectChanges();
    expect(nombres()).toEqual(['Italia']);
    idioma.cambiar('en');
    fixture.detectChanges();
    expect(nombres()).toEqual(['Italy']);
    componente.busqueda = 'ital';
    expect(componente.paisesFiltrados.length).toBe(1);
    componente.busqueda = 'italy';
    expect(componente.paisesFiltrados.length).toBe(1);
    idioma.cambiar('es');
  });
});

describe('AdminCatalogoComponent - acordeón de atracciones y pestañas', () => {
  const pais = (): Pais => ({
    id: 'it', nombre: 'Italia', visible: true,
    ciudades: [{
      nombre: 'Roma', actividades: '', consejos: '', comentarios: '',
      atracciones: [
        { nombre: 'Coliseo', tipo: 'Monumento', descripcion: 'Anfiteatro.', imagen: 'https://x.test/a.jpg', ubicacion: { direccion: '', latitud: 41.89, longitud: 12.49 } },
        { nombre: 'Foro', tipo: 'Ruinas', ubicacion: { direccion: '', latitud: null, longitud: null } }
      ]
    }]
  });

  function crear() {
    const admin = jasmine.createSpyObj('AdminService', ['actualizarPais']);
    TestBed.configureTestingModule({
      imports: [AdminCatalogoComponent],
      providers: [proveerTraducciones(),
        { provide: PaisesService, useValue: { getPaises: () => of([pais()]) } },
        { provide: AdminService, useValue: admin },
        { provide: FeedbackService, useValue: jasmine.createSpyObj('FeedbackService', ['success', 'error']) }]
    });
    const fixture = TestBed.createComponent(AdminCatalogoComponent);
    fixture.detectChanges();
    fixture.componentInstance.abrir(fixture.componentInstance.paises[0]);
    fixture.detectChanges();
    return { fixture, componente: fixture.componentInstance };
  }
  const el = (f: { nativeElement: HTMLElement }, css: string) => f.nativeElement.querySelector(css);

  it('una ciudad existente abre en sus atracciones, todas plegadas: no hay formularios a la vista', () => {
    const { fixture, componente } = crear();
    expect(componente.pestana).toBe('atracciones');
    expect(componente.atraccionAbierta).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('#panel-atracciones li').length).toBe(2);
    expect(el(fixture, '#atraccion-panel-0')).toBeNull();
    expect(el(fixture, '#ciudad-nombre')).toBeNull();
  });

  it('cada fila muestra si la atracción está completa o cuántos datos le faltan', () => {
    const { fixture } = crear();
    const filas = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#panel-atracciones li'));
    expect(filas[0].textContent).toContain('Completa');
    expect(filas[1].textContent).toContain('Faltan 4');
  });

  it('solo una atracción está desplegada a la vez; tocar la abierta la pliega', () => {
    const { fixture, componente } = crear();
    componente.alternarAtraccion(0);
    fixture.detectChanges();
    expect(el(fixture, '#atraccion-panel-0')).not.toBeNull();
    componente.alternarAtraccion(1);
    fixture.detectChanges();
    expect(el(fixture, '#atraccion-panel-0')).toBeNull();
    expect(el(fixture, '#atraccion-panel-1')).not.toBeNull();
    (fixture.nativeElement.querySelector('[aria-controls="atraccion-panel-1"]') as HTMLElement).click();
    fixture.detectChanges();
    expect(el(fixture, '#atraccion-panel-1')).toBeNull();
  });

  it('agregar una atracción la deja desplegada y pliega las otras', () => {
    const { fixture, componente } = crear();
    componente.alternarAtraccion(0);
    componente.agregarAtraccion();
    fixture.detectChanges();
    expect(componente.atraccionAbierta).toBe(2);
    expect(el(fixture, '#atraccion-panel-2')).not.toBeNull();
    expect(el(fixture, '#atraccion-panel-0')).toBeNull();
  });

  it('una ciudad nueva abre en sus datos; al volver a una existente, en sus atracciones', () => {
    const { fixture, componente } = crear();
    componente.agregarCiudad();
    fixture.detectChanges();
    expect(componente.pestana).toBe('ciudad');
    expect(el(fixture, '#ciudad-nombre')).not.toBeNull();
    componente.ciudadIndice = 0;
    fixture.detectChanges();
    expect(componente.pestana).toBe('atracciones');
  });

  it('las pestañas cambian entre los datos de la ciudad y sus atracciones', () => {
    const { fixture } = crear();
    (fixture.nativeElement.querySelector('#pestana-ciudad') as HTMLElement).click();
    fixture.detectChanges();
    expect(el(fixture, '#panel-ciudad')).not.toBeNull();
    expect(el(fixture, '#panel-atracciones')).toBeNull();
    (fixture.nativeElement.querySelector('#pestana-atracciones') as HTMLElement).click();
    fixture.detectChanges();
    expect(el(fixture, '#panel-atracciones')).not.toBeNull();
  });

  it('al guardar con una atracción incompleta, la despliega para mostrar el campo a completar', () => {
    const { fixture, componente } = crear();
    componente.agregarAtraccion();
    componente.pestana = 'ciudad';
    componente.alternarAtraccion(0); // mira otra cosa: guardar tiene que llevarlo a la atracción incompleta
    componente.guardar();
    fixture.detectChanges();
    expect(componente.pestana).toBe('atracciones');
    expect(componente.atraccionAbierta).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('#atraccion-panel-2 .campo-faltante').length).toBeGreaterThan(0);
  });

  it('quitar una atracción pliega todo (las posiciones se corren)', () => {
    const { componente } = crear();
    componente.alternarAtraccion(1);
    componente.atraccionABorrar = 0;
    componente.borrarAtraccion();
    expect(componente.atraccionAbierta).toBeNull();
    expect(componente.ciudad!.atracciones!.length).toBe(1);
  });

  it('no deja acumular atracciones vacías: con una nueva incompleta, "Agregar atracción" queda bloqueado', () => {
    const { fixture, componente } = crear();
    expect(componente.puedeAgregarAtraccion).toBeTrue(); // "Foro" está incompleta pero ya estaba guardada: no cuenta
    componente.agregarAtraccion();
    fixture.detectChanges();
    expect(componente.puedeAgregarAtraccion).toBeFalse();
    componente.agregarAtraccion();
    componente.agregarAtraccion();
    expect(componente.ciudad!.atracciones!.length).toBe(3);
    const boton = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button')).find(b => b.textContent!.trim() === 'Agregar atracción')!;
    expect(boton.disabled).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Completá la atracción actual antes de agregar otra.');
  });

  it('al completar la atracción nueva se puede agregar otra', () => {
    const { componente } = crear();
    componente.agregarAtraccion();
    const nueva = componente.ciudad!.atracciones![2];
    Object.assign(nueva, { nombre: 'Panteón', tipo: 'Templo', descripcion: 'Antiguo templo.', imagen: 'https://x.test/p.jpg', ubicacion: { direccion: '', latitud: 41.89, longitud: 12.47 } });
    expect(componente.puedeAgregarAtraccion).toBeTrue();
    componente.agregarAtraccion();
    expect(componente.ciudad!.atracciones!.length).toBe(4);
  });

  it('mientras la ciudad es nueva, la pestaña de atracciones está inhabilitada y no se pueden agregar atracciones ni otra ciudad', () => {
    const { fixture, componente } = crear();
    componente.agregarCiudad();
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#pestana-atracciones') as HTMLButtonElement).disabled).toBeTrue();
    expect(componente.puedeAgregarAtraccion).toBeFalse();
    componente.agregarAtraccion();
    expect(componente.ciudad!.atracciones!.length).toBe(0);
    const total = componente.borrador!.ciudades!.length;
    componente.agregarCiudad();
    expect(componente.borrador!.ciudades!.length).toBe(total);
    const botonCiudad = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button')).find(b => b.textContent!.trim() === 'Agregar ciudad')!;
    expect(botonCiudad.disabled).toBeTrue();
  });

  it('con la ciudad ya guardada, la pestaña de atracciones se habilita', () => {
    const { fixture } = crear();
    expect((fixture.nativeElement.querySelector('#pestana-atracciones') as HTMLButtonElement).disabled).toBeFalse();
  });

  it('la lista de atracciones tiene alto máximo y barra de desplazamiento', () => {
    const { fixture } = crear();
    const lista = fixture.nativeElement.querySelector('#panel-atracciones ul') as HTMLElement;
    expect(lista.classList).toContain('overflow-y-auto');
    expect(lista.className).toContain('max-h-');
  });

  it('si se deja una ciudad nueva sin cargar nada para elegir otra, se descarta', () => {
    const { fixture, componente } = crear();
    componente.agregarCiudad();
    fixture.detectChanges();
    expect(componente.borrador!.ciudades!.length).toBe(2);
    componente.ciudadIndice = 0;
    fixture.detectChanges();
    expect(componente.borrador!.ciudades!.length).toBe(1);
    expect(componente.ciudad!.nombre).toBe('Roma');
    expect(componente.hayCambios).toBeFalse();
    expect(componente.puedeAgregarCiudad).toBeTrue();
  });

  it('si la ciudad nueva tiene aunque sea un dato, se mantiene y al guardar avisa lo que falta', () => {
    const { componente } = crear();
    componente.agregarCiudad();
    componente.ciudad!.nombre = 'Milán';
    componente.ciudadIndice = 0;
    expect(componente.borrador!.ciudades!.length).toBe(2);
    expect(componente.borrador!.ciudades![1].nombre).toBe('Milán');
    componente.guardar();
    expect(componente.ciudadIndice).toBe(1); // lo lleva a la ciudad con datos faltantes (las coordenadas)
    expect(componente.pestana).toBe('ciudad');
  });

  it('el botón de vista previa de la ciudad está dentro del formulario de datos de la ciudad, a la derecha', () => {
    const { fixture, componente } = crear();
    componente.pestana = 'ciudad';
    fixture.detectChanges();
    const boton = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button')).find(b => b.textContent!.trim() === 'Vista previa de la ciudad')!;
    expect(fixture.nativeElement.querySelector('#panel-ciudad').contains(boton)).toBeTrue();
    expect(boton.parentElement!.classList).toContain('justify-end');
    expect(fixture.nativeElement.querySelector('[role="tablist"]').contains(boton)).toBeFalse();
    componente.pestana = 'atracciones';
    fixture.detectChanges();
    expect(Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button')).some(b => b.textContent!.trim() === 'Vista previa de la ciudad')).toBeFalse();
  });

  it('los campos de texto de la ciudad muestran un ejemplo en su idioma', () => {
    const { fixture, componente } = crear();
    componente.pestana = 'ciudad';
    fixture.detectChanges();
    const ph = (css: string) => (fixture.nativeElement.querySelector(css) as HTMLInputElement).placeholder;
    expect(ph('#ciudad-nombre')).toBe('Ej.: Florencia');
    expect(ph('#panel-ciudad input[lang="en"]')).toBe('e.g. Florence');
    const textareas = Array.from<HTMLTextAreaElement>(fixture.nativeElement.querySelectorAll('#panel-ciudad textarea'));
    expect(textareas.length).toBe(6);
    expect(textareas.every(t => t.placeholder.length > 10)).toBeTrue();
    expect(textareas[0].placeholder.startsWith('Ej.:')).toBeTrue();
    expect(textareas[1].placeholder.startsWith('e.g.')).toBeTrue();
  });

  it('los campos de la atracción desplegada muestran ejemplos (nombre, tipo, descripción, horario y dirección)', () => {
    const { fixture, componente } = crear();
    componente.alternarAtraccion(0);
    fixture.detectChanges();
    const campos = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('#atraccion-panel-0 input:not([type="url"]):not([inputmode])'));
    const textareas = Array.from<HTMLTextAreaElement>(fixture.nativeElement.querySelectorAll('#atraccion-panel-0 textarea'));
    const todos = [...campos, ...textareas];
    expect(todos.length).toBeGreaterThanOrEqual(10); // nombre, tipo, horario y dirección (x2) + descripción (x2)
    expect(todos.every(c => c.placeholder.length > 5)).toBeTrue();
    expect(fixture.nativeElement.querySelector('#atraccion-nombre-0').placeholder).toBe('Ej.: Catedral de Santa María del Fiore');
  });
});
