import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AdminMensajesComponent } from './admin-mensajes.component';
import { AdminService, MensajeContacto } from '../../../core/service/admin.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('AdminMensajesComponent', () => {
  const mensaje = (id: string, nombre: string): MensajeContacto => ({
    id, nombre, email: `${nombre.toLowerCase()}@mail.com`, mensaje: `Hola, soy ${nombre}.`, fecha: '2026-11-28T10:00:00Z'
  });
  let fixture: ComponentFixture<AdminMensajesComponent>;
  let admin: jasmine.SpyObj<AdminService>;
  let feedback: jasmine.SpyObj<FeedbackService>;

  beforeEach(() => {
    admin = jasmine.createSpyObj('AdminService', ['getMensajes', 'borrarMensaje']);
    admin.getMensajes.and.returnValue(of([mensaje('m2', 'Tomás'), mensaje('m1', 'Lucía')]));
    admin.borrarMensaje.and.returnValue(of(undefined));
    feedback = jasmine.createSpyObj('FeedbackService', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [AdminMensajesComponent],
      providers: [proveerTraducciones(), { provide: AdminService, useValue: admin }, { provide: FeedbackService, useValue: feedback }]
    });
    fixture = TestBed.createComponent(AdminMensajesComponent);
    fixture.detectChanges();
  });

  it('muestra cada mensaje con quién lo mandó, su email para responder y el texto', () => {
    const items: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('li'));
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Tomás');
    expect(items[0].textContent).toContain('Hola, soy Tomás.');
    const email: HTMLAnchorElement = items[0].querySelector('a')!;
    // Responder abre la página de redactar de Gmail en otra pestaña (un "mailto:" sin programa de correo no hacía nada).
    expect(email.getAttribute('href')).toBe('https://mail.google.com/mail/?view=cm&fs=1&to=tom%C3%A1s%40mail.com');
    expect(email.getAttribute('target')).toBe('_blank');
    expect(email.getAttribute('rel')).toContain('noopener');
    expect(fixture.nativeElement.textContent).toContain('Mensajes: 2');
  });

  it('borrar pide confirmación y saca el mensaje de la lista', () => {
    const boton: HTMLButtonElement = fixture.nativeElement.querySelector('li button');
    expect(boton.getAttribute('aria-label')).toBe('Borrar el mensaje de Tomás');
    boton.click();
    fixture.detectChanges();
    expect(admin.borrarMensaje).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-pop-up-confirmar')).not.toBeNull();
    fixture.componentInstance.borrar();
    fixture.detectChanges();
    expect(admin.borrarMensaje).toHaveBeenCalledOnceWith('m2');
    expect(feedback.success).toHaveBeenCalledWith('admin.mensajes.borrado');
    expect(fixture.nativeElement.querySelectorAll('li').length).toBe(1);
  });
});
