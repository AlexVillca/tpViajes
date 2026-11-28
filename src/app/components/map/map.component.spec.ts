import { TestBed } from '@angular/core/testing';
import * as L from 'leaflet';
import { MapComponent } from './map.component';

describe('MapComponent', () => {
  it('al salir de la página destruye el mapa de Leaflet', () => {
    TestBed.configureTestingModule({ imports: [MapComponent] });
    const fixture = TestBed.createComponent(MapComponent);
    fixture.componentRef.setInput('lat', -34.6);
    fixture.componentRef.setInput('lon', -58.4);
    fixture.componentRef.setInput('nombre', 'Argentina');
    fixture.componentRef.setInput('flagUrl', '');
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const quitar = spyOn(L.Map.prototype, 'remove').and.callThrough();

    fixture.destroy();
    fixture.nativeElement.remove();

    expect(quitar).toHaveBeenCalledTimes(1);
  });
});
