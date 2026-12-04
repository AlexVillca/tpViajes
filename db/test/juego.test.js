// ============================================================
// Tests del minijuego de banderas (/juego): el servidor arma cada pregunta, guarda cuál es la correcta
// y lleva el puntaje. Comprueban que el navegador no pueda ver la respuesta ni inventar puntos.
// Usan la base en memoria (db/test/base-en-memoria.js).
// ============================================================
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { levantar, apagar, baseNueva, pedir, tokenDe, internas, conTope } = require('./ayudantes');

const CON_BANDERA = ['ar', 'br', 'cl', 'uy', 'py'];
let base;
let ana;

before(levantar);
after(apagar);
beforeEach(() => {
  base = baseNueva();
  ana = base.agregarUsuario({ username: 'anabel', email: 'ana@mail.com', mejorPuntaje: 2 });
  const nombres = { ar: ['Argentina', 'Argentina'], br: ['Brasil', 'Brazil'], cl: ['Chile', 'Chile'], uy: ['Uruguay', 'Uruguay'], py: ['Paraguay', 'Paraguay'] };
  for (const id of CON_BANDERA) {
    base.agregarPais({ id, nombre: nombres[id][0], codigo: id.toUpperCase(), bandera: `https://banderas.ejemplo/${id}.svg`, en: { nombre: nombres[id][1] } });
  }
  base.agregarPais({ id: 'zz', nombre: 'Oculto', bandera: 'https://banderas.ejemplo/zz.svg', visible: false });
  base.agregarPais({ id: 'sb', nombre: 'Sin bandera' });
});

const empezar = (token) => pedir('POST', '/juego/partidas', { token });
const responder = (id, paisId) => pedir('POST', `/juego/partidas/${id}/respuestas`, { cuerpo: { paisId } });
// Los tests miran la respuesta correcta en la memoria del servidor; el navegador no tiene cómo verla.
const preguntaDe = (id) => internas.partidas.get(id).pregunta;
const correctaDe = (id) => preguntaDe(id).correcta;
const incorrectaDe = (id) => preguntaDe(id).opciones.find(o => o.id !== correctaDe(id)).id;

/** Juega una racha: acierta n veces y después se equivoca dos veces. Devuelve la respuesta del final. */
async function racha(aciertos, token) {
  const { cuerpo: { id } } = await empezar(token);
  for (let i = 0; i < aciertos; i++) await responder(id, correctaDe(id));
  await responder(id, incorrectaDe(id));
  return (await responder(id, incorrectaDe(id))).cuerpo;
}

describe('preguntas', () => {
  test('una partida nueva trae la bandera y cuatro opciones distintas, sin decir cuál es la correcta', async () => {
    const r = await empezar();
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.cuerpo).sort(), ['id', 'pregunta', 'puntaje']);
    assert.deepEqual(Object.keys(r.cuerpo.pregunta).sort(), ['bandera', 'opciones']);
    const ids = r.cuerpo.pregunta.opciones.map(o => o.id);
    assert.equal(new Set(ids).size, 4);
    assert.ok(ids.includes(correctaDe(r.cuerpo.id)), 'la correcta está entre las opciones');
    // La bandera va embebida: la dirección original (que dice el país) no aparece en la respuesta.
    const bandera = r.cuerpo.pregunta.bandera;
    assert.match(bandera, /^data:image\/svg\+xml;base64,/);
    assert.equal(Buffer.from(bandera.split(',')[1], 'base64').toString(), `https://banderas.ejemplo/${correctaDe(r.cuerpo.id)}.svg`);
    assert.doesNotMatch(JSON.stringify(r.cuerpo), /banderas\.ejemplo/);
    assert.doesNotMatch(JSON.stringify(r.cuerpo), /correcta|errores/);
  });

  test('solo usa países visibles y con bandera, y trae cada nombre también en inglés', async () => {
    for (let i = 0; i < 20; i++) {
      const { cuerpo } = await empezar();
      for (const opcion of cuerpo.pregunta.opciones) {
        assert.ok(CON_BANDERA.includes(opcion.id), `no tendría que salir ${opcion.id}`);
        assert.ok(opcion.en.nombre);
      }
    }
  });

  test('las dos partes de un país con la misma bandera nunca salen juntas, y se ven sin la aclaración entre paréntesis (informe de evaluación del 03/12/2026)', async () => {
    // Quedan Argentina, Brasil, Chile y las dos partes de Egipto: cuatro banderas distintas para cinco países.
    base.tablas.paises = base.tablas.paises.filter(p => ['ar', 'br', 'cl'].includes(p.id));
    for (const [id, nombre, en] of [['eg-af', 'Egipto (parte africana)', 'Egypt (African part)'], ['eg-as', 'Egipto (parte asiática)', 'Egypt (Asian part)']]) {
      base.agregarPais({ id, nombre, codigo: 'EG', bandera: 'https://banderas.ejemplo/eg.svg', en: { nombre: en } });
    }
    for (let i = 0; i < 30; i++) {
      const { cuerpo } = await empezar();
      const egipcios = cuerpo.pregunta.opciones.filter(o => o.id.startsWith('eg-'));
      assert.equal(egipcios.length, 1, 'sale una sola de las dos partes');
      assert.deepEqual([egipcios[0].nombre, egipcios[0].en.nombre], ['Egipto', 'Egypt']);
    }
  });

  test('con menos de cuatro países con bandera no se puede jugar', async () => {
    base.tablas.paises = base.tablas.paises.slice(0, 3);
    const r = await empezar();
    assert.equal(r.status, 503);
    assert.equal(r.cuerpo.error, 'No hay suficientes países con bandera para jugar.');
  });
});

describe('tope de partidas (informe del 03/12/2026)', () => {
  test('con el tope de partidas por conexión alcanzado responde 429, y una partida ya empezada sigue andando', async () => {
    await conTope('partidasPorIp', 3, async () => {
      const primera = await empezar();
      assert.equal(primera.status, 201);
      assert.equal((await empezar()).status, 201);
      assert.equal((await empezar()).status, 201);
      const cuarta = await empezar();
      assert.equal(cuarta.status, 429);
      assert.ok(Number(cuarta.headers.get('retry-after')) > 0);
      const respuesta = await pedir('POST', `/juego/partidas/${primera.cuerpo.id}/respuestas`, { cuerpo: { paisId: correctaDe(primera.cuerpo.id) } });
      assert.equal(respuesta.status, 200);
    });
  });
});

describe('respuestas y puntaje', () => {
  test('acertar suma un punto, muestra cuál era y trae la pregunta siguiente', async () => {
    const { cuerpo: { id } } = await empezar();
    const correcta = correctaDe(id);
    const r = await responder(id, correcta);
    assert.equal(r.status, 200);
    assert.deepEqual([r.cuerpo.correcta, r.cuerpo.terminada, r.cuerpo.puntaje, r.cuerpo.respuesta], [true, false, 1, correcta]);
    assert.equal(r.cuerpo.siguiente.opciones.length, 4);
  });

  test('contestar antes de poder mirar la bandera responde 429 y no cuenta ni como acierto ni como error (informe de evaluación del 03/12/2026)', async () => {
    await conTope('respuestaMinimaMs', 60 * 1000, async () => {
      const { cuerpo: { id } } = await empezar();
      const r = await responder(id, correctaDe(id));
      assert.equal(r.status, 429);
      assert.equal(r.cuerpo.error, 'Respondiste demasiado rápido. Mirá la bandera y volvé a probar.');
      assert.equal(internas.partidas.get(id).puntaje, 0);
      assert.equal(preguntaDe(id).errores, 0);
      // Pasado el tiempo mínimo, la misma respuesta vale.
      preguntaDe(id).desde -= 60 * 1000;
      assert.equal((await responder(id, correctaDe(id))).cuerpo.correcta, true);
    });
  });

  test('el primer error deja probar otra vez y no dice cuál era la correcta', async () => {
    const { cuerpo: { id } } = await empezar();
    const r = await responder(id, incorrectaDe(id));
    assert.deepEqual(r.cuerpo, { correcta: false, terminada: false, puntaje: 0 });
  });

  test('el segundo error termina la racha, muestra la correcta y el puntaje vuelve a cero', async () => {
    const { cuerpo: { id } } = await empezar();
    await responder(id, correctaDe(id));
    await responder(id, correctaDe(id));
    const correcta = correctaDe(id);
    await responder(id, incorrectaDe(id));
    const r = await responder(id, incorrectaDe(id));
    assert.deepEqual([r.cuerpo.terminada, r.cuerpo.respuesta, r.cuerpo.puntajeFinal, r.cuerpo.puntaje], [true, correcta, 2, 0]);
    assert.ok(r.cuerpo.siguiente, 'la partida sigue con una racha nueva');
  });

  test('sin sesión se puede jugar, pero no se guarda ningún récord', async () => {
    const final = await racha(5);
    assert.equal(final.puntajeFinal, 5);
    assert.equal(final.mejorPuntaje, null);
    assert.equal(base.tablas.usuarios.find(u => u.id === ana.id).mejor_puntaje, 2);
  });

  test('con sesión, la racha queda como récord solo si supera al anterior', async () => {
    assert.equal((await racha(1, tokenDe(ana))).mejorPuntaje, 2, 'una racha de 1 no baja el récord de 2');
    assert.equal((await racha(3, tokenDe(ana))).mejorPuntaje, 3);
    assert.equal(base.tablas.usuarios.find(u => u.id === ana.id).mejor_puntaje, 3);
  });

  test('una sesión falsificada no sirve para guardarle un récord a otra cuenta', async () => {
    const falso = jwt.sign({ id: ana.id, username: 'anabel', rol: 'usuario' }, 'otro-secreto-que-no-es-el-del-servidor');
    assert.equal((await racha(7, falso)).mejorPuntaje, null);
    assert.equal(base.tablas.usuarios.find(u => u.id === ana.id).mejor_puntaje, 2);
  });

  test('mandar la respuesta correcta muchas veces a la vez suma un solo punto', async () => {
    const { cuerpo: { id } } = await empezar();
    const correcta = correctaDe(id);
    // La pregunta siguiente tarda en armarse: los pedidos que llegan mientras tanto no tienen qué responder.
    base.demorarEn(/FROM paises WHERE visible = 1 AND bandera/, 150);
    const respuestas = await Promise.all(Array.from({ length: 8 }, () => responder(id, correcta)));
    assert.equal(respuestas.filter(r => r.status === 200).length, 1);
    assert.ok(respuestas.filter(r => r.status !== 200).every(r => r.status === 409 && r.cuerpo.error === 'Esperá la próxima pregunta.'));
    assert.equal(internas.partidas.get(id).puntaje, 1);
  });

  test('si la base falla al armar la pregunta siguiente, la partida se cierra y no queda trabada', async () => {
    const { cuerpo: { id } } = await empezar();
    base.fallarEn(/FROM paises WHERE visible = 1 AND bandera/);
    const r = await responder(id, correctaDe(id));
    assert.equal(r.status, 500);
    assert.equal(internas.partidas.has(id), false);
    assert.equal((await responder(id, 'ar')).status, 404, 'el navegador ve que venció y empieza otra');
  });

  test('una opción que no es de la pregunta o mal formada se rechaza, y una partida inexistente da 404', async () => {
    const { cuerpo: { id } } = await empezar();
    const fuera = CON_BANDERA.find(p => !preguntaDe(id).opciones.some(o => o.id === p));
    assert.equal((await responder(id, fuera)).status, 400);
    for (const malo of [undefined, 5, ['ar'], { id: 'ar' }]) assert.equal((await responder(id, malo)).status, 400);
    assert.equal(internas.partidas.get(id).puntaje, 0, 'nada de eso sumó');
    assert.equal((await responder('no-existe', 'ar')).status, 404);
  });

  test('el puntaje no se puede mandar a mano por la ruta de la cuenta', async () => {
    const r = await pedir('PATCH', `/usuarios/${ana.id}`, { token: tokenDe(ana), cuerpo: { mejorPuntaje: 999 } });
    assert.equal(r.status, 400);
    assert.equal(base.tablas.usuarios.find(u => u.id === ana.id).mejor_puntaje, 2);
  });
});
