# deRuta

Aplicación web de turismo desarrollada en Angular 17 que permite explorar países y ciudades, guardar destinos favoritos, planificar viajes día por día, comentar, jugar un minijuego de banderas y de fotos y consultar datos en vivo (clima, cotizaciones y datos de país) a través de APIs externas.

Proyecto realizado como Trabajo Final Integrador (TFI) de la Tecnicatura Universitaria en Programación. La app se llama deRuta; el repositorio conserva el nombre con el que empezó el trabajo, tpViajes.

## Características

Núcleo
- Listado de países con filtro alfabético y búsqueda.
- Ficha de país y de ciudad con información detallada.
- Mapa interactivo (Leaflet / OpenStreetMap).
- Sistema de comentarios por ciudad (crear, editar y eliminar los propios).
- Favoritos: listas personalizadas de ciudades (crear, renombrar, eliminar).
- Minijuego de banderas con ranking histórico de puntajes: el servidor arma las preguntas y lleva el puntaje.
- Minijuego "¿Dónde es esta foto?": adivinar en qué ciudad está una atracción, entre 4 opciones (sin ranking).
- Planificador de viajes: días con atracciones del catálogo, mapa con el recorrido numerado, distancia en línea recta entre paradas y "Ordenar por cercanía". Se guarda solo en la cuenta.
- Mi mapa: los países visitados y los pendientes, pintados en el mapa del mundo, con contador.
- Te puede gustar: recomienda ciudades parecidas a las guardadas y a las valoradas con 4 o 5 estrellas, según sus tipos de atracciones.
- Modo oscuro: botón al lado del de idioma; mientras no se elija, sigue la preferencia del sistema.
- Formulario de contacto: los mensajes quedan guardados y se leen desde el panel.
- Panel de administración: editar el catálogo (países, atracciones e imágenes), ocultar países, revisar imágenes rotas, moderar comentarios, leer los mensajes de contacto y ver el registro de cambios.

Seguridad
- Autenticación con validación de contraseña en el backend (bcrypt).
- Contraseñas hasheadas, nunca en texto plano ni expuestas en las respuestas.
- Sesión con JWT en una cookie httpOnly (el JavaScript de la página no puede leer el token) e interceptor HTTP que manda la cookie y maneja los errores 401/403.
- Guards de ruta para las secciones privadas.
- Cada usuario solo puede ver y modificar su propia cuenta; no hay listados públicos con emails.
- CORS con lista de orígenes permitidos y límite de intentos de inicio de sesión por cuenta y por conexión, guardado en la base.
- Topes contra el abuso: cuentas nuevas, partidas del juego y cálculos del clima por conexión, y publicaciones por cuenta.
- El servidor rechaza nombres de usuario con caracteres invisibles o letras de alfabetos mezclados, y contraseñas triviales.
- La API escucha por defecto solo en la propia máquina.

Integraciones con APIs externas
- Conversor de moneda en vivo (ExchangeRate-API).
- Datos verificados del país: población, idiomas, monedas y países limítrofes (REST Countries). Los pide el backend, que es el único que tiene la clave (variable `RESTCOUNTRIES_KEY` del `.env`), y los guarda un día.
- Datos prácticos del país: lado de manejo, prefijo telefónico, dominio de internet, sistema de medidas, primer día de la semana, espacio Schengen y zona euro (REST Countries).
- Clima actual de la ciudad (Open-Meteo).
- Mejor época para viajar: temperatura y lluvia promedio de cada mes con 10 años de datos históricos (archivo de Open-Meteo). Se calcula una vez por ciudad y queda guardada.
- Contornos de los países del mapa "Mi mapa": Natural Earth (dominio público).

Calidad
- Manejo de errores HTTP unificado y estados de carga y vacío.
- Feedback al usuario y validaciones visibles en los formularios.
- Pruebas unitarias con Jasmine y Karma.

## Arquitectura

- Frontend: Angular 17 con componentes standalone, RxJS y Leaflet. Consume la API publicada del proyecto.
- Backend: Node.js con Express; API REST propia con autenticación bcrypt + JWT y persistencia en MySQL (db/server.js), publicada en internet.
- Base de datos: MySQL 8.

## Cómo usar la app

La app consume la API ya publicada del proyecto, así que **no hace falta instalar ni configurar ninguna base de datos**.

Requisitos: Node 22 (versión LTS). Node 20 dejó de tener soporte en abril de 2026.

1. Clonar el repositorio.
2. Instalar las dependencias:

   ```bash
   npm install
   ```

3. Levantar la app:

   ```bash
   npm start
   ```

Se abre en el navegador (http://localhost:4200) y consume la API publicada en `https://api-deviaje.facuramallo.com.ar`. No hay que levantar base de datos ni backend local.

Si el puerto 4200 está ocupado, Angular ofrece usar otro: la API acepta cualquier puerto de `localhost` y de `127.0.0.1`, así que la app funciona igual.

Cuenta de prueba: usuario **admin**, contraseña **admin**.

## Panel de administración

Las cuentas son de rol `usuario` por defecto. El rol `admin` no se puede pedir desde la app: se asigna con un script, usando la configuración de base de datos del `.env`:

```bash
node db/hacer-admin.js <usuario o email>            # la hace admin
node db/hacer-admin.js <usuario o email> --quitar   # la vuelve usuario común
```

Después de volver a iniciar sesión aparece "Administración" en el menú del usuario (ruta `/admin`). El backend controla el rol en cada pedido, así que sacarle el rol a alguien le quita el acceso en el momento. Cada cambio queda anotado en el registro (quién, qué y cuándo).

## Testing

Front: pruebas unitarias de los servicios y componentes, con Jasmine y Karma.

```bash
npm test          # abre Chrome y vuelve a correr las pruebas con cada cambio
npm run test:ci   # las corre una vez, sin abrir ventanas (es lo que usa el CI)
```

Backend: pruebas de la API con el runner de Node. Usan una base en memoria, así que no hace falta MySQL.

```bash
npm run test:backend
```

Hay además pruebas de integración contra un MySQL de verdad (`npm run test:backend:mysql`); al principio de `db/test/mysql/integracion.test.js` está explicado qué variables necesitan.

## Estructura del proyecto

```
src/app/
  components/     Interfaz (países, favoritos, comentarios, viajes, mi mapa, panel de administración, ...)
  core/
    auth/           login, registro, perfil y guards
    i18n/           textos en español y en inglés
    interceptors/   interceptor de autenticación
    service/        servicios de datos y de APIs externas
    utils/          manejo de errores HTTP y funciones comunes
  game/           minijuegos de banderas y de fotos
  models/         interfaces (Pais, Ciudad, Usuario, ...)
  validators/     validadores de los formularios
db/
  server.js       backend / API (Express + MySQL + bcrypt + JWT)
  esquema.js      cambios de estructura que el backend aplica al arrancar
  moderacion.js   filtro de los comentarios (insultos, links, emails y spam)
  hacer-admin.js  script para dar o quitar el rol admin
  test/           pruebas del backend
```

## Tecnologías

Angular 17, TypeScript, RxJS, Leaflet / OpenStreetMap, Node.js, Express, MySQL (mysql2), bcrypt, JSON Web Tokens, Docker, Jasmine y Karma.

## Equipo

- Facundo Ramallo
- Andrés Chávez
- Alex Villca
- Manuel Ruggeri
- Gustavo Iñegue
