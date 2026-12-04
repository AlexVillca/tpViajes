// ============================================================
// Tests del filtro de moderación de comentarios (db/moderacion.js).
// Prueban la función sola, sin servidor ni base: qué se rechaza, qué se censura y qué se deja igual.
// ============================================================
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { validarMensaje } = require('../moderacion');

/** Atajo: devuelve el texto ya moderado, o el motivo del rechazo si no se puede publicar. */
const moderar = (texto, maximo) => {
  const r = validarMensaje(texto, maximo);
  return r.ok ? r.mensaje : r.code;
};

describe('moderación: censura de malas palabras', () => {
  test('cambia por **** solo las palabras completas, aunque estén disfrazadas', () => {
    assert.equal(moderar('sos un pelotud0 de mierrrda'), 'sos un **** de ****');
    assert.equal(moderar('puta'), '****');
    assert.equal(moderar('hijo de puta'), 'hijo de ****');
    assert.equal(moderar('sos una putita'), 'sos una ****');
  });

  test('detecta las letras sueltas (p.u.t.a, p u t a, P-U-T-A, h.d.p)', () => {
    assert.equal(moderar('sos p.u.t.a'), 'sos ****');
    assert.equal(moderar('sos p u t a de mierda'), 'sos **** de ****');
    assert.equal(moderar('sos P-U-T-A'), 'sos ****');
    assert.equal(moderar('hola y p u t a'), 'hola y ****');
    assert.equal(moderar('sos h.d.p'), 'sos ****');
  });

  test('también censura insultos en inglés', () => {
    assert.equal(moderar('fuck you asshole'), '**** you ****');
    assert.equal(moderar('sh1t and f.u.c.k'), '**** and ****');
    assert.equal(moderar('what a bitch, FUCKING bad'), 'what a ****, **** bad');
  });

  test('no toca las palabras normales que contienen o se parecen a una mala palabra', () => {
    for (const texto of ['Fui al foro de la computadora', 'class assume Scunthorpe', 'Fui a Morón y a Rosario',
      'voy a a y o mañana', 'Plan A B C D para el viaje', 'hola, me encantó este lugar']) {
      assert.equal(moderar(texto), texto);
    }
  });
});

describe('moderación: más palabras y trucos para esquivar el filtro', () => {
  test('censura insultos que no estaban antes, también discriminatorios', () => {
    assert.equal(moderar('sos un sorete'), 'sos un ****');
    assert.equal(moderar('andá a la puta que te parió ctm'), 'andá a la **** que te parió ****');
    assert.equal(moderar('what a dumbass'), 'what a ****');
  });

  test('no censura críticas sobre un lugar (porquería, basura): son opiniones, no insultos', () => {
    assert.equal(moderar('la comida era una porquería'), 'la comida era una porquería');
    assert.equal(moderar('el hotel es una basura'), 'el hotel es una basura');
  });

  test('un carácter invisible o una letra de ancho completo no esquivan el filtro', () => {
    assert.equal(moderar('sos pu\u200Bta'), 'sos ****');
    assert.equal(moderar('sos ｐｕｔａ'), 'sos ****');
  });
});

describe('moderación: insultos argentinos (informe de evaluación del 03/12/2026)', () => {
  test('censura los insultos de uso común en Argentina que se publicaban tal cual', () => {
    assert.equal(moderar('sos un boludo'), 'sos un ****');
    assert.equal(moderar('qué boludazo, sos un garca'), 'qué ****, sos un ****');
    assert.equal(moderar('tarado, forrazo y soreta'), '****, **** y ****');
    assert.equal(moderar('andate a la mierda culeado'), 'andate a la **** ****');
    assert.equal(moderar('me rompe el orto este cornudo'), 'me rompe el **** este ****');
    assert.equal(moderar('sos un mogólico'), 'sos un ****');
    assert.equal(moderar('conchatumadre'), '****');
  });

  test('"concha" se censura solo como insulto, no cuando es una concha de verdad', () => {
    assert.equal(moderar('la concha de tu madre'), 'la **** de tu madre');
    assert.equal(moderar('la concha de la lora'), 'la **** de la lora');
    assert.equal(moderar('Concha tuya'), '**** tuya');
    for (const texto of ['Junté conchas y caracoles en la playa', 'La Concha Acústica de Mar del Plata está buenísima',
      'Una concha de mar enorme en el museo', 'Probamos el vino Concha y Toro']) {
      assert.equal(moderar(texto), texto);
    }
  });

  test('no toca palabras normales que contienen alguno de esos insultos', () => {
    for (const texto of ['Fui al cine a ver una película', 'La ortografía del cartel estaba mal', 'Comimos en lo de García',
      'Había mucha gente en la plaza', 'El chofer fue muy amable', 'La catedral ortodoxa es hermosa', 'Fui a Tarragona en tren']) {
      assert.equal(moderar(texto), texto);
    }
  });
});

describe('moderación: lo que se rechaza', () => {
  test('teléfonos, con o sin separadores', () => {
    for (const telefono of ['1155556666', '11 5555 6666', '(011) 4555-1234', '+54 9 11 5555-6666', 'llamame al 4555 1234', '0800-333-1234']) {
      assert.equal(moderar(`escribime al ${telefono}`), 'COMMENT_PHONE', telefono);
    }
  });

  test('los números normales (precios, años, fechas) no se confunden con un teléfono', () => {
    for (const texto of ['costó 1500 pesos la entrada', 'fui en 2019 y volví en 2024', 'el viaje fue el 12-05-2024',
      'salió el 12/05/2024 a las 10:30', 'pagamos 10.000.000 de pesos', 'el 2024-05-12 estuvo lindo']) {
      assert.equal(moderar(texto), texto, texto);
    }
  });

  test('años seguidos, horarios, importes con moneda y cantidades tampoco son teléfonos (revisión del 02/12/2026)', () => {
    for (const texto of ['Fui en las temporadas 2018-2019 y estuvo genial', 'fuimos en 2018 2019 y 2020',
      'Abierto de 0900-1800 todos los dias', 'abre de 09:00 - 18:00', 'Cuesta 10 000 000 pesos',
      'Precio: 1500 4500 pesos por persona', 'pagamos 12000000 pesos', 'la ciudad tiene 10 000 000 habitantes']) {
      assert.equal(moderar(texto), texto, texto);
    }
  });

  test('links y emails', () => {
    assert.equal(moderar('www.xvideos.com'), 'COMMENT_URL');
    assert.equal(moderar('mirá https://estafa.ru ahora'), 'COMMENT_URL');
    assert.equal(moderar('entrá a xvideos punto com'), 'COMMENT_URL');
    assert.equal(moderar('escribime a a@b.com'), 'COMMENT_EMAIL');
    // Dominios escritos sin "www"
    for (const link of ['visitá estafa.com ya', 'GANÁ PLATA EN ESTAFA.COM', 'comprá en tienda.co/oferta', 'mirá sitio.com.ar']) {
      assert.equal(moderar(link), 'COMMENT_URL', link);
    }
  });

  test('un punto sin espacio antes de una oración no es un link (revisión del 02/12/2026)', () => {
    for (const texto of ['Hermoso lugar.Me encanto todo', 'Fuimos en 2019.Tv no habia', 'hay que ir.Co mucha gente', 'estuvo lindo.me encanto']) {
      assert.equal(moderar(texto), texto, texto);
    }
  });

  test('spam: caracteres repetidos y la misma palabra una y otra vez', () => {
    assert.equal(moderar('aaaaaaaaaaaa'), 'COMMENT_SPAM');
    assert.equal(moderar('hola hola hola hola hola hola'), 'COMMENT_SPAM');
  });

  test('contacto sin número: apps de mensajería, @usuario y redes con pedido de contacto', () => {
    assert.equal(moderar('escribime por whatsapp'), 'COMMENT_CONTACT');
    assert.equal(moderar('agregame a insta'), 'COMMENT_CONTACT');
    assert.equal(moderar('mi @juanperez es lindo'), 'COMMENT_CONTACT');
    // Nombrar una red sin pedir contacto es un comentario normal
    assert.equal(moderar('las fotos en instagram quedaron lindas'), 'las fotos en instagram quedaron lindas');
    // Una mala palabra con arroba se censura, no se confunde con un usuario
    assert.equal(moderar('sos un @sshole'), 'sos un ****');
  });

  test('saltos de línea: se respetan, con una sola línea en blanco seguida y un máximo en total', () => {
    assert.equal(moderar('hola\nmundo lindo'), 'hola\nmundo lindo');
    assert.equal(moderar('hola\n\n\n\n\nmundo'), 'hola\n\nmundo');
    assert.equal(moderar('  hola   \n   mundo  '), 'hola\nmundo');
    assert.equal(moderar('hola\r\nmundo'), 'hola\nmundo');
    // 15 renglones: pasados los 10 saltos, el resto se junta con espacios
    const quince = Array.from({ length: 15 }, (_, i) => `linea${i}`).join('\n');
    assert.equal((moderar(quince).match(/\n/g) ?? []).length, 10);
    // la censura también funciona entre renglones
    assert.equal(moderar('sos\nuna puta'), 'sos\nuna ****');
  });

  test('vacío, muy corto o demasiado largo', () => {
    assert.equal(moderar('   '), 'COMMENT_EMPTY');
    assert.equal(moderar('ab'), 'COMMENT_TOO_SHORT');
    assert.equal(moderar('a b '.repeat(200)), 'COMMENT_TOO_LONG');
    assert.equal(moderar(12345), 'COMMENT_EMPTY');
  });

  test('el largo máximo se puede cambiar (por defecto 500, el mismo que usan el servidor y el formulario)', () => {
    // Palabras distintas, para que no salte la regla de spam por repetición: unos 800 caracteres.
    const texto = Array.from({ length: 100 }, (_, i) => `lugar${i}`).join(' ');
    assert.equal(moderar(texto), 'COMMENT_TOO_LONG');
    assert.equal(moderar(texto, 1000), texto.trim());
  });
});

// Trucos para esquivar el filtro (informe de Alex del 03/12/2026): letras de otro alfabeto, símbolos, caracteres
// invisibles y links disfrazados. El front tiene el mismo cambio.
describe('moderación: trucos para esquivar el filtro', () => {
  test('censura homoglifos, marcas combinadas, símbolos y palabras pegadas', () => {
    assert.equal(moderar('eres una put\u0430'), 'eres una ****');
    assert.equal(moderar('pu\u0301\u0302ta'), '****');
    assert.equal(moderar('pu_ta'), '****');
    assert.equal(moderar('f*ck you'), '**** you');
    assert.equal(moderar('tehijueputa'), '****');
  });

  test('ignora los caracteres que cambian el sentido de lectura y los de control', () => {
    assert.equal(moderar('eres un\u202E pelotudo'), 'eres un ****');
    assert.equal(moderar('no\u0000 mierda'), 'no ****');
  });

  test('rechaza links disfrazados y no toca comentarios normales', () => {
    for (const t of ['mira malo dot com', 'malo[.]com', 'malo\u3002com', 'visita malo(punto)com']) assert.equal(moderar(t), 'COMMENT_URL', t);
    for (const t of ['La computadora es linda', 'Fuimos a Roma.Me encantó', 'hola, el polka dot es lindo', 'moscú и москва']) assert.equal(moderar(t), t, t);
  });
});
