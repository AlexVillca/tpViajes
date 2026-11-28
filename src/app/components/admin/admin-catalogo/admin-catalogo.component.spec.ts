import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminCatalogoComponent } from './admin-catalogo.component';
import { AdminService } from '../../../core/service/admin.service';
import { PaisesService } from '../../../core/service/paises.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { Pais } from '../../../models/interface/pais.interface';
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
});
