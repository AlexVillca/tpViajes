import { enIdioma } from './vista-idioma.util';

describe('enIdioma', () => {
  const atraccion = {
    nombre: 'Coliseo', tipo: 'Monumento', descripcion: 'Anfiteatro.',
    ubicacion: { direccion: 'Piazza del Colosseo', latitud: 41.89, longitud: 12.49 },
    en: { nombre: 'Colosseum', descripcion: '   ', ubicacion: { direccion: 'Colosseum Square' } }
  };

  it('en español deja los textos como están y saca las traducciones', () => {
    const vista = enIdioma(atraccion, 'es');
    expect(vista.nombre).toBe('Coliseo');
    expect('en' in vista).toBeFalse();
  });

  it('en inglés usa lo traducido (también la dirección) y deja en español lo que no tiene traducción', () => {
    const vista = enIdioma(atraccion, 'en');
    expect(vista.nombre).toBe('Colosseum');
    expect(vista.ubicacion.direccion).toBe('Colosseum Square');
    expect(vista.ubicacion.latitud).toBe(41.89);
    expect(vista.tipo).toBe('Monumento');
    expect(vista.descripcion).toBe('Anfiteatro.');
  });

  it('no modifica el objeto original', () => {
    enIdioma(atraccion, 'en');
    expect(atraccion.nombre).toBe('Coliseo');
    expect(atraccion.en.nombre).toBe('Colosseum');
  });
});
