import { ComponentFixture, TestBed } from '@angular/core/testing';
import * as L from 'leaflet';
import { MapaRecorridoComponent } from './mapa-recorrido.component';

describe('MapaRecorridoComponent', () => {
  let fixture: ComponentFixture<MapaRecorridoComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MapaRecorridoComponent] });
    fixture = TestBed.createComponent(MapaRecorridoComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('la rueda del mouse hace zoom, igual que en los otros mapas', () => {
    const mapa = (fixture.componentInstance as unknown as { map: L.Map }).map;
    expect(mapa.scrollWheelZoom.enabled()).toBeTrue();
  });
});
