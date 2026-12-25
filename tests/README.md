# Comprobación de mercados y móvil

La prueba `browser-market.js` se ejecuta con el tool de Playwright `browser_run_code_unsafe`, pasando su ruta como `filename`. Requiere servir esta carpeta en `http://127.0.0.1:8765`, por ejemplo con `python -m http.server 8765 --bind 127.0.0.1`.

El navegador intercepta `app-bootstrap.js` y utiliza `firebase-market-mock.js`. No inicia sesión en Firebase ni escribe datos reales. Las capturas muestran productos ficticios; no representan ventas reales.

Verificado:

- Venta con reparto de 16 €: 10 € para Yoel y 6 € para la vendedora.
- Importes históricos conservados tras cambiar el precio del producto.
- Entrega de la parte de la vendedora, corrección y restauración del stock.
- Venta individual sin reparto al precio final, encargo sin crear productos ni modificar stock.
- Rechazo de cantidades superiores al stock y recuperación del stock si falla la escritura del historial.
- Filtros de mercado y total financiero separado del cobro completo.
- Búsqueda sin tildes y con palabras en cualquier orden, estado sin resultados, gestión móvil y consulta rápida.
- Ausencia de desbordamiento de página en inventario y ventas a 320, 390, 768 y 1440 px; capturas guardadas en esta carpeta e inspeccionadas.

Los errores de consola «No hay stock suficiente» y «Fallo simulado de escritura» son intencionados durante los casos de error. No hubo excepciones de página inesperadas. Esta prueba no valida permisos ni disponibilidad de un Firebase desplegado.

El validador genérico de la habilidad de diseño se ejecutó sobre `index.html`, sin autenticación. Su resultado fue `GATE: FAIL 18 (round 1 of 3)`. Analizó la pantalla de acceso y exigió estructuras de una web comercial ajenas a esta aplicación existente: hero-fill, flush, text-only, cta, copy-headline, copy-fact, heading-scale, focus-visible, moment-none, hero-screen, section-height, container-edges y container (algunos se repiten por elemento). Su informe queda en `.taste-skill/gate/`. No certifica la interfaz privada. La validación funcional y adaptable de los cambios se realizó con Playwright y autenticación simulada.

Se conservó la paleta, tipografía, fotografías y navegación de la aplicación; no se añadieron recursos visuales externos, cifras de negocio inventadas ni animaciones promocionales.

## Auditoría de modificaciones

`browser-audit.js` usa el mismo servidor y fixture y verifica los flujos reales de edición del inventario y los gastos. Comprueba el valor anterior leído de la base de datos aun cuando el formulario esté desactualizado, ceros y booleanos, guardado atómico de cambio e historial y fallo simulado sin cambios parciales, edición de varios campos, stock próximo, incorporación de stock, precios globales con precios iniciales distintos, ocultación, borrado y gastos. También comprueba la búsqueda por valores anteriores, la advertencia de registros antiguos, el CSV y que las ediciones sin ventas no aparezcan como corregidas.

Pasó en 320, 390 y 1440 px, sin desbordamiento de la página. Las capturas `audit-*.png` se inspeccionaron. La tabla de escritorio conserva desplazamiento horizontal para los metadatos; en móvil cada movimiento es una tarjeta con la comparación al principio. Los casos de error provocados no generan excepciones de página inesperadas. Son pruebas simuladas; no se han realizado modificaciones de productos o gastos reales.
