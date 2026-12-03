import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of } from 'rxjs';
import { PaisDetailComponent } from './pais-detail.component';
import { PaisDataService } from '../../../core/service/pais-data.service';
import { CiudadDataService } from '../../../core/service/ciudad-data.service';
import { PaisesService } from '../../../core/service/paises.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';
import { Pais } from '../../../models/interface/pais.interface';

describe('PaisDetailComponent - regreso', () => {
  it('regresa siempre al listado de países', () => {
    const router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    TestBed.configureTestingModule({ providers: [
      proveerTraducciones(),
      { provide: Router, useValue: router },
      { provide: PaisDataService, useValue: { pais$: of(null) } },
      { provide: CiudadDataService, useValue: {} },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
      { provide: PaisesService, useValue: { getPaisPorId: () => of(undefined) } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PaisDetailComponent());
    component.volver();
    expect(router.navigate).toHaveBeenCalledOnceWith(['/paises']);
  });
});

describe('PaisDetailComponent - mapa de ciudades', () => {
  const pais = {
    id: 'it', nombre: 'Italia', visible: true,
    ciudades: [
      { nombre: 'Roma', latitud: 41.9, longitud: 12.5, en: { nombre: 'Rome' }, atracciones: [] },
      { nombre: 'Milán', atracciones: [{ nombre: 'Duomo', ubicacion: { direccion: '', latitud: 45.46, longitud: 9.19 } }] },
      { nombre: 'Sin datos', atracciones: [{ nombre: 'X', ubicacion: { direccion: '', latitud: null, longitud: null } }] }
    ]
  } as Pais;

  function crear() {
    const router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    const ciudadData = jasmine.createSpyObj('CiudadDataService', ['setCiudad']);
    TestBed.configureTestingModule({ providers: [
      proveerTraducciones(),
      { provide: Router, useValue: router },
      { provide: PaisDataService, useValue: { pais$: of(pais) } },
      { provide: CiudadDataService, useValue: ciudadData },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'it' }) } } },
      { provide: PaisesService, useValue: { getPaisPorId: () => of(pais) } }
    ] });
    return { componente: TestBed.runInInjectionContext(() => new PaisDetailComponent()), router, ciudadData };
  }

  it('pone en el mapa las ciudades que se pueden ubicar (propias o por sus atracciones) y deja afuera las demás', () => {
    const { componente } = crear();
    const puntos = componente.puntosDe(pais);
    expect(puntos.map(p => [p.nombre, p.etiqueta])).toEqual([['Roma', 'Roma'], ['Milán', 'Milán']]);
    expect(puntos[1].lat).toBeCloseTo(45.46, 5);
  });

  it('devuelve la misma lista mientras no cambien el país ni el idioma (el mapa no se redibuja de más)', () => {
    const { componente } = crear();
    expect(componente.puntosDe(pais)).toBe(componente.puntosDe(pais));
  });

  it('un clic en un punto del mapa abre esa ciudad', () => {
    const { componente, router, ciudadData } = crear();
    componente.pais$.subscribe();
    componente.elegirCiudadDelMapa(pais, 'Roma');
    expect(ciudadData.setCiudad).toHaveBeenCalledWith(pais.ciudades![0]);
    expect(router.navigate).toHaveBeenCalledWith(['/ciudad', 'it', 'Roma']);
    componente.elegirCiudadDelMapa(pais, 'No existe');
    expect(router.navigate).toHaveBeenCalledTimes(1);
  });
});
