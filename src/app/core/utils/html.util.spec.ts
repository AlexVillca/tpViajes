import { escaparHtml } from './html.util';

describe('escaparHtml', () => {
  it('convierte en texto lo que el navegador interpretaría como HTML', () => {
    expect(escaparHtml('<img src=x onerror="alert(1)">')).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(escaparHtml("Coliseo & Foro 'romano'")).toBe('Coliseo &amp; Foro &#39;romano&#39;');
    expect(escaparHtml('Córdoba')).toBe('Córdoba');
  });

  it('no vuelve a escapar lo ya escapado de otra forma: el & va primero', () => {
    expect(escaparHtml('&lt;')).toBe('&amp;lt;');
  });
});
