/** @type {import('tailwindcss').Config} */
module.exports = {
  // Modo oscuro: las clases "dark:" se aplican cuando <html> tiene la clase "oscuro" (la pone TemaService).
  darkMode: ['selector', '.oscuro'],
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Roboto', 'sans-serif']
      },
      // Cada color lee una variable CSS con sus tres canales (R G B), definida en src/styles.css: así siguen
      // funcionando las opacidades ("bg-marca/50") y el modo oscuro solo cambia el valor de la variable.
      colors: {
        // Fondo de paneles, tarjetas, campos y ventanas (blanco en el modo claro).
        fondo: 'rgb(var(--fondo) / <alpha-value>)',
        // Textos
        tinta: {
          DEFAULT: 'rgb(var(--tinta) / <alpha-value>)',
          media: 'rgb(var(--tinta-media) / <alpha-value>)',
          suave: 'rgb(var(--tinta-suave) / <alpha-value>)',
          tenue: 'rgb(var(--tinta-tenue) / <alpha-value>)',
          placeholder: 'rgb(var(--tinta-placeholder) / <alpha-value>)'
        },
        // Azul principal de la marca
        marca: {
          DEFAULT: 'rgb(var(--marca) / <alpha-value>)',
          oscuro: 'rgb(var(--marca-oscuro) / <alpha-value>)',
          profundo: 'rgb(var(--marca-profundo) / <alpha-value>)',
          foco: 'rgb(var(--marca-foco) / <alpha-value>)',
          texto: 'rgb(var(--marca-texto) / <alpha-value>)',
          logo: 'rgb(var(--marca-logo) / <alpha-value>)'
        },
        // Turquesa de acento
        acento: {
          DEFAULT: 'rgb(var(--acento) / <alpha-value>)',
          medio: 'rgb(var(--acento-medio) / <alpha-value>)',
          claro: 'rgb(var(--acento-claro) / <alpha-value>)',
          // Para fondos con letra blanca encima (el botón "¡Empecemos!" del inicio)
          oscuro: 'rgb(var(--acento-oscuro) / <alpha-value>)'
        },
        // Fondos y bordes claros de paneles, tarjetas y campos
        superficie: {
          DEFAULT: 'rgb(var(--superficie) / <alpha-value>)',
          clara: 'rgb(var(--superficie-clara) / <alpha-value>)',
          turquesa: 'rgb(var(--superficie-turquesa) / <alpha-value>)',
          hover: 'rgb(var(--superficie-hover) / <alpha-value>)',
          spinner: 'rgb(var(--superficie-spinner) / <alpha-value>)',
          linea: 'rgb(var(--superficie-linea) / <alpha-value>)',
          borde: 'rgb(var(--superficie-borde) / <alpha-value>)',
          resalte: 'rgb(var(--superficie-resalte) / <alpha-value>)'
        },
        // Degradado del fondo general cuando no hay video
        cielo: {
          DEFAULT: 'rgb(var(--cielo) / <alpha-value>)',
          claro: 'rgb(var(--cielo-claro) / <alpha-value>)',
          oscuro: 'rgb(var(--cielo-oscuro) / <alpha-value>)'
        },
        exito: {
          DEFAULT: 'rgb(var(--exito) / <alpha-value>)',
          vivo: 'rgb(var(--exito-vivo) / <alpha-value>)'
        },
        peligro: {
          DEFAULT: 'rgb(var(--peligro) / <alpha-value>)',
          oscuro: 'rgb(var(--peligro-oscuro) / <alpha-value>)',
          vivo: 'rgb(var(--peligro-vivo) / <alpha-value>)',
          fondo: 'rgb(var(--peligro-fondo) / <alpha-value>)',
          borde: 'rgb(var(--peligro-borde) / <alpha-value>)'
        }
      },
      keyframes: {
        aparecer: {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          // Termina sin transform para no alterar elementos fijos internos (modales).
          '100%': { opacity: '1', transform: 'none' }
        }
      },
      animation: {
        aparecer: 'aparecer 0.6s ease-out both'
      }
    }
  },
  plugins: []
};
