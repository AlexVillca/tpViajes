import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminEstadisticasComponent } from './admin-estadisticas.component';
import { AdminService, EstadisticasAdmin } from '../../../core/service/admin.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('AdminEstadisticasComponent', () => {
  const meses = (cantidades: number[]) => cantidades.map((cantidad, i) => ({ mes: `2026-${String(i + 1).padStart(2, '0')}`, cantidad }));
  const datos: EstadisticasAdmin = {
    ciudadesMasGuardadas: [
      { ciudad: 'Roma', paisId: 'it', pais: 'Italia', cuentas: 4 },
      { ciudad: 'Fez', paisId: 'ma', pais: 'Marruecos', cuentas: 2 }
    ],
    ciudadesMejorValoradas: [{ ciudad: 'Roma', paisId: 'it', pais: 'Italia', promedio: 4.5, votos: 2 }],
    comentariosPorMes: meses([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3, 2]),
    registrosPorMes: meses(Array(12).fill(0))
  };

  function crear(respuesta: EstadisticasAdmin) {
    TestBed.configureTestingModule({
      imports: [AdminEstadisticasComponent],
      providers: [proveerTraducciones(), { provide: AdminService, useValue: { getEstadisticas: () => of(respuesta) } }]
    });
    const fixture = TestBed.createComponent(AdminEstadisticasComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('dibuja una barra por ciudad, proporcional a la más guardada, con el número en la punta', () => {
    const fixture = crear(datos);
    const figura: HTMLElement = fixture.nativeElement.querySelector('figure');
    const barras = Array.from(figura.querySelectorAll<HTMLElement>('ol li .bg-marca'));
    expect(barras.length).toBe(2);
    const [larga, corta] = barras.map(b => b.getBoundingClientRect().width);
    expect(larga).toBeGreaterThan(0);
    expect(corta * 2).toBeCloseTo(larga, 0);
    expect(figura.textContent).toContain('Roma');
    expect(figura.textContent).toContain('Italia');
    expect(figura.querySelector('table')).withContext('cada gráfico tiene su tabla').not.toBeNull();
  });

  it('la barra de una valoración se mide contra 5 y muestra el promedio y los votos', () => {
    const fixture = crear(datos);
    const figura: HTMLElement = fixture.nativeElement.querySelectorAll('figure')[1];
    expect(fixture.componentInstance.ancho(4.5, 5, 6.5)).toBe('max(4px, calc((100% - 6.5rem) * 0.9000))');
    expect(figura.querySelector<HTMLElement>('.bg-marca')!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(figura.textContent).toContain('4,5');
    expect(figura.textContent).toContain('2 votos');
  });

  it('las columnas por mes son 12, con el número del mes más alto y el detalle de cada una para el teclado', () => {
    const fixture = crear(datos);
    const figura: HTMLElement = fixture.nativeElement.querySelectorAll('figure')[2];
    const columnas = Array.from(figura.querySelectorAll<HTMLElement>('ol[aria-label] > li'));
    expect(columnas.length).toBe(12);
    expect(columnas[10].getAttribute('aria-label')).toBe('noviembre de 2026: 3');
    expect(columnas[10].getAttribute('tabindex')).toBe('0');
    expect(columnas[10].querySelector<HTMLElement>('.bg-marca')!.style.height).toBe('100%');
    expect(columnas[11].querySelector<HTMLElement>('.bg-marca')!.style.height).toBe('66.7%');
    expect(figura.textContent).toContain('6 en total');
  });

  it('si varios meses empatan en el máximo, el número va solo sobre el más reciente', () => {
    const componente = crear(datos).componentInstance;
    const empate = meses([1, 0, 1, 1]);
    expect([0, 1, 2, 3].map(i => componente.llevaNumero(empate, i))).toEqual([false, false, false, true]);
    expect(componente.llevaNumero(meses([0, 0]), 1)).toBeFalse();
  });

  it('un gráfico sin datos lo dice en vez de dibujar columnas vacías', () => {
    const fixture = crear(datos);
    const registros: HTMLElement = fixture.nativeElement.querySelectorAll('figure')[3];
    expect(registros.textContent).toContain('Todavía no hay datos.');
    expect(registros.querySelector('ol')).toBeNull();
  });

  it('una barra con valor nunca queda invisible y una sin valor no ocupa lugar', () => {
    const componente = crear(datos).componentInstance;
    expect(componente.ancho(0, 5)).toBe('0px');
    expect(componente.ancho(1, 1000)).toBe('max(4px, calc((100% - 3rem) * 0.0010))');
    expect(componente.mes('2026-01')).toBe('ene');
  });
});
