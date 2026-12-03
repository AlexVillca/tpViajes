// Pruebas del script que completa coordenadas: usa un buscador falso, no consulta internet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { completarPais, coordenadaValida } = require('../completar-coordenadas');

const buscador = async consulta => ({ 'Roma, Italia': [41.9, 12.5], 'Coliseo, Roma, Italia': [41.89, 12.49] }[consulta] ?? null);

test('completa el centro de la ciudad y las atracciones sin coordenadas', async () => {
  const ciudades = [{ nombre: 'Roma', atracciones: [{ nombre: 'Coliseo', ubicacion: { latitud: 0, longitud: 0 } }] }];
  const r = await completarPais({ nombre: 'Italia' }, ciudades, buscador);
  assert.deepEqual([r.ciudades[0].latitud, r.ciudades[0].longitud], [41.9, 12.5]);
  assert.deepEqual(r.ciudades[0].atracciones[0].ubicacion, { latitud: 41.89, longitud: 12.49 });
  assert.equal(r.revisar.length, 0);
});

test('no toca las que están bien y deja para revisar las que no encuentra', async () => {
  const ciudades = [{ nombre: 'Roma', latitud: 41.9, longitud: 12.5, atracciones: [
    { nombre: 'Bien', ubicacion: { latitud: 41.9, longitud: 12.51 } },
    { nombre: 'Lejos', ubicacion: { latitud: 10, longitud: 10 } }
  ] }];
  const r = await completarPais({ nombre: 'Italia' }, ciudades, buscador);
  assert.equal(r.cambios.length, 0);
  assert.equal(r.revisar.length, 1);
  assert.deepEqual(r.ciudades[0].atracciones[1].ubicacion, { latitud: 10, longitud: 10 });
});

test('coordenadaValida rechaza vacías, 0 y 0 y fuera de rango', () => {
  assert.equal(coordenadaValida(null, 5), false);
  assert.equal(coordenadaValida(0, 0), false);
  assert.equal(coordenadaValida(91, 5), false);
  assert.equal(coordenadaValida(-34.6, -58.4), true);
});
