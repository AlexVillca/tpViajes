import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { ContactUsComponent } from './contact-us.component';
import { ContactoService } from '../../../core/service/contacto.service';
import { FeedbackService } from '../../../core/service/feedback.service';
import { proveerTraducciones } from '../../../core/i18n/traducciones.providers';

describe('ContactUsComponent - el mensaje se manda de verdad', () => {
  let fixture: ComponentFixture<ContactUsComponent>;
  let contacto: jasmine.SpyObj<ContactoService>;
  let feedback: jasmine.SpyObj<FeedbackService>;

  beforeEach(() => {
    contacto = jasmine.createSpyObj('ContactoService', ['enviar']);
    feedback = jasmine.createSpyObj('FeedbackService', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [ContactUsComponent],
      providers: [proveerTraducciones(), { provide: ContactoService, useValue: contacto }, { provide: FeedbackService, useValue: feedback }]
    });
    fixture = TestBed.createComponent(ContactUsComponent);
    fixture.detectChanges();
  });

  // El nombre y el mensaje llevan espacios de más (el email con espacios ya no pasaría la validación).
  const completar = () => fixture.componentInstance.formulario.setValue({
    name: '  Lucía  ', email: 'lucia@mail.com', message: '  Quería saber si van a sumar más países.  '
  });
  const enviar = () => (fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).click();

  it('manda los datos sin espacios de más, agradece y limpia el formulario', () => {
    contacto.enviar.and.returnValue(of(undefined));
    completar();
    enviar();
    expect(contacto.enviar).toHaveBeenCalledOnceWith({ nombre: 'Lucía', email: 'lucia@mail.com', mensaje: 'Quería saber si van a sumar más países.' });
    expect(feedback.success).toHaveBeenCalledWith('mensajes.graciasContacto');
    expect(fixture.componentInstance.formulario.getRawValue()).toEqual({ name: '', email: '', message: '' });
  });

  it('con un doble clic manda el mensaje una sola vez: el botón queda desactivado mientras se envía', () => {
    contacto.enviar.and.returnValue(new Subject<void>());
    completar();
    enviar();
    fixture.detectChanges();
    const boton: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
    expect(boton.disabled).toBeTrue();
    expect(boton.textContent?.trim()).toBe('Enviando…');
    fixture.componentInstance.onSubmit();
    expect(contacto.enviar).toHaveBeenCalledTimes(1);
  });

  it('si no se pudo mandar, avisa y deja lo escrito para probar de nuevo', () => {
    contacto.enviar.and.returnValue(throwError(() => new Error('mensajes.demasiadosMensajes')));
    completar();
    enviar();
    expect(feedback.error).toHaveBeenCalledWith('mensajes.demasiadosMensajes');
    expect(fixture.componentInstance.formulario.controls.name.value).toBe('  Lucía  ');
    expect(fixture.componentInstance.enviando).toBeFalse();
  });

  it('con datos inválidos no manda nada', () => {
    fixture.componentInstance.formulario.setValue({ name: 'Lu', email: 'no-es-email', message: 'corto' });
    enviar();
    expect(contacto.enviar).not.toHaveBeenCalled();
  });
});
