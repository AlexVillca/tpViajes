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

// Los mismos casos que en el backend (db/test/moderacion.test.js): el front avisa antes de enviar y el servidor
// vuelve a revisar, así que las dos listas tienen que coincidir.
describe('moderacion - insultos de uso común en Argentina', () => {
  it('censura los que antes se publicaban tal cual', () => {
    expect(resultado('sos un boludo')).toBe('sos un ****');
    expect(resultado('qué boludazo, sos un garca')).toBe('qué ****, sos un ****');
    expect(resultado('tarado, forrazo y soreta')).toBe('****, **** y ****');
    expect(resultado('B0LUD0')).toBe('****');
    expect(resultado('b o l u d o')).toBe('****');
    expect(resultado('sos un mogólico')).toBe('sos un ****');
    expect(resultado('conchatumadre')).toBe('****');
  });
  it('"concha" se censura solo como insulto, no cuando es una concha de verdad', () => {
    expect(resultado('la concha de tu madre')).toBe('la **** de tu madre');
    expect(resultado('la concha de la lora')).toBe('la **** de la lora');
    ['Junté conchas y caracoles en la playa', 'La Concha Acústica de Mar del Plata está buenísima', 'Probamos el vino Concha y Toro']
      .forEach(t => expect(resultado(t)).toBe(t));
  });
  it('no toca palabras normales que contienen alguno de esos insultos', () => {
    ['Fui al cine a ver una película', 'La ortografía del cartel estaba mal', 'Comimos en lo de García', 'Fui a Tarragona en tren']
      .forEach(t => expect(resultado(t)).toBe(t));
  });
});
