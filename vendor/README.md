Mis ventas usa una compilación local del SDK web oficial de Firebase 12.12.1 (Apache 2.0) para no depender de una descarga de gstatic al abrir la pantalla. No contiene configuración de la aplicación ni credenciales.

Para reproducir el archivo instala firebase@12.12.1 y esbuild@0.25.12 en un directorio temporal. Guarda estas exportaciones en ventas-sdk.js.

```js
export { initializeApp } from 'firebase/app';
export { getDatabase, get, ref, onValue, push, update, runTransaction } from 'firebase/database';
export { getAuth, onAuthStateChanged } from 'firebase/auth';
```

Ejecuta `npx esbuild ventas-sdk.js --bundle --format=esm --target=es2020 --minify --legal-comments=inline --outfile=ventas-sdk-12.12.1.js` y copia el resultado aquí. Si cambia la versión, actualiza app-bootstrap.js y sw.js.
