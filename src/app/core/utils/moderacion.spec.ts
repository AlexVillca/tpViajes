import { validarComentario } from './moderacion';

/** Devuelve el texto publicado (ya censurado) o el código de rechazo, para comparar fácil. */
const resultado = (texto: string): string => {
  const r = validarComentario(texto);
  return r.ok ? r.mensaje : r.code;
};

describe('moderacion - trucos para esquivar el filtro', () => {
  it('censura letras de otro alfabeto que se ven iguales (a cirílica)', () => {
    expect(resultado('eres una putа')).toBe('eres una ****');
  });
  it('censura con marcas combinadas, guiones bajos, asteriscos y palabras pegadas', () => {
    expect(resultado('pú̂ta')).toBe('****');
    expect(resultado('pu_ta')).toBe('****');
    expect(resultado('f*ck you')).toBe('**** you');
    expect(resultado('tehijueputa')).toBe('****');
  });
  it('ignora los caracteres RTL y de control escondidos', () => {
    expect(resultado('eres un‮ pelotudo')).toBe('eres un ****');
    expect(resultado('no\u0000 mierda')).toBe('no ****');
  });
  it('rechaza links disfrazados', () => {
    ['mira malo dot com', 'malo[.]com', 'malo。com', 'visita malo(punto)com'].forEach(t => expect(resultado(t)).toBe('COMMENT_URL'));
  });
  it('no toca comentarios normales', () => {
    ['La computadora es linda', 'Fuimos a Roma.Me encantó', 'hola, el polka dot es lindo', 'Visité Córdoba y Cancún, ñandú', 'moscú и москва']
      .forEach(t => expect(resultado(t)).toBe(t));
  });
});
