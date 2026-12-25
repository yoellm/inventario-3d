const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const peer = path.resolve(__dirname, '../catalogodev3d-github/database.rules.json');
if (!fs.existsSync(peer)) {
  console.warn('Sin copia local del otro proyecto. Verifica las reglas compartidas antes de publicar.');
} else if (!isDeepStrictEqual(require('./database.rules.json'), require(peer))) {
  throw new Error('Las reglas compartidas de Inventario y DEV3D difieren. Integra los cambios y prueba ambos proyectos antes de desplegar.');
}
