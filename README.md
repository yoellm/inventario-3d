# Mundo Azul · Inventario 3D

Aplicación web para gestionar el stock cedido a la persona que realiza las ventas, registrar reservas y calcular cuánto dinero corresponde a Yoel y cuánto conserva la vendedora.

## Flujo de trabajo

1. El administrador crea los productos e indica el stock, el importe para Yoel y el precio final de venta.
   Si un artículo no está fabricado pero puede realizarse bajo pedido, puede marcarlo como **Disponible por encargo**; aparecerá así en el catálogo aunque tenga stock 0.
2. La vendedora registra ventas o reservas desde el inventario o mediante QR.
   En su vista del inventario puede comparar **Precio de Yoel** con **Tu precio**. El importe de Yoel es solo de consulta; la vendedora puede modificar su propio precio de venta desde cada producto antes de realizar la operación.
3. La cabecera muestra las cantidades todavía pendientes: total cobrado, importe para Yoel y ganancia de la vendedora.
4. Cuando se entrega el dinero, el administrador pulsa **Cerrar liquidación**.
5. La liquidación queda guardada y únicamente se ponen a cero los contadores de ventas del periodo. El stock, las reservas y el historial se conservan.
6. En **Finanzas** se registran materiales, maquinaria, embalaje, mantenimiento y otros gastos. El panel calcula el resultado de Yoel restando esos gastos al importe de ventas que le corresponde.
   Los servicios como Patreon, licencias o suscripciones pueden marcarse como **gasto mensual** indicando el primer cobro y una fecha de finalización opcional. Finanzas contabiliza automáticamente cada cuota vencida sin crear meses futuros por adelantado.
7. Si el administrador vende un artículo por su cuenta, lo registra en **Mis ventas**. Se descuenta el stock y se suma el ingreso a Finanzas, sin modificar la liquidación de la vendedora.
   Para un mercado, indica su nombre y selecciona **Solo** o **Con vendedora**. Las fichas muestran el precio final; al pulsarlas se abre una modal para confirmar cantidad, precio, fecha y cobro. Con vendedora, su parte es la diferencia entre el precio final y el importe para Yoel. Sin vendedora, todo el cobro corresponde a Yoel.
   El saldo abierto agrupa las ventas sin cerrar por nombre de mercado, incluso de días anteriores. Confirma la entrega y el cierre para poner los contadores a cero. Puedes consultar cierres o corregir ventas desde el desplegable y buscar el mercado en Movimientos.
   Para encargos o productos que no existen en el catálogo, se marca **Producto por encargo o fuera del inventario**. La venta se contabiliza en Finanzas con su nombre, cantidad, precio y fecha, pero no crea ningún producto ni modifica el stock.
   Si una unidad se registró por error como venta de la vendedora, el botón **Mía** de la columna Vendidos permite traspasarla a **Mis ventas**. El traspaso mantiene el stock, descuenta esa unidad de la liquidación pendiente y conserva ambos movimientos en el historial.
   Si la venta ya estaba incluida en una liquidación cerrada, se usa **Liquidaciones → Rectificar venta**. La liquidación histórica se recalcula y las unidades vuelven al stock. Si realmente era una venta propia, después se registra manualmente en **Mis ventas**, que volverá a descontar esas unidades.
   Para cierres realizados con la web antigua, que no generaban liquidaciones, la venta se localiza en **Movimientos** después de limpiar el filtro de fechas. El botón **Rectificar** de la propia venta la marca como corregida y devuelve sus unidades al stock.
8. En móvil, el inventario del administrador se presenta en tarjetas, con el precio de venta destacado. **Gestionar producto** despliega próximo stock, QR y administración. **Consulta rápida de precios** oculta controles para atender consultas. La búsqueda admite varias palabras en cualquier orden, tildes y códigos; **Solo con stock** reduce los resultados.
9. **Movimientos → Cambios y detalles** muestra el valor anterior y el nuevo de cada campo modificado: stock, stock próximo, precios, nombre, disponibilidad por encargo, visibilidad y fotografía. Los cambios de precio global guardan el precio previo de cada producto. Las ediciones de gastos incluyen sus campos modificados. Los valores se leen de Firebase antes de guardar y el cambio y su registro se escriben en una misma actualización. La búsqueda y el CSV incluyen los valores anteriores y nuevos. Esta información se registra desde esta versión; los movimientos antiguos conservan sus detalles originales y avisan cuando no tienen comparación de campos.
   El filtro **Cambios** permite revisar modificaciones sin ventas. Las fechas del historial siguen la fecha local. En **Mis ventas**, el selector **Mercado** permite crear un mercado, entrar en uno abierto o consultar los anteriores. El reparto de un mercado abierto se sincroniza automáticamente entre administradores para las ventas siguientes. Se recuerda la selección por cuenta en cada navegador y se recupera el único mercado abierto cuando no hay una selección vigente.

## Archivos principales

- `index.html`: inventario, ventas, reservas y liquidaciones.
- `index.js`: lógica del inventario, ventas, reservas y liquidaciones.
- `catalogo.html`: catálogo público para clientes, accesible sin iniciar sesión.
- `catalogo.js` y `catalogo.css`: carga de productos públicos, búsqueda, filtros, ordenación y diseño adaptable del catálogo.
- `stock.html` y `stock.js`: consulta rápida del stock para usuarios autorizados, con búsqueda, filtros e impresión.
- `novedades.html` y `novedades.js`: historial de entradas de stock agrupado por fecha.
- `ventas-propias.html` y `ventas-propias.js`: registro privado de ventas del administrador, correcciones y actualización de stock.
- `dev3d-studio/`: PWA completa multi-vendedor de DEV3D Studio. Gestiona productos, inventario compartido, precios, ventas, ganancias, liquidaciones y estadísticas separadas por usuario.
- `operations-modern.css`: diseño Material compartido por Stock, Novedades y Mis ventas.
- `market-mobile.css`: tarjetas del inventario del administrador en móvil y ventas con reparto para mercados.
- `scanner.html`: consulta pública por QR y venta rápida para usuarios autenticados.
- `scanner.js`: lógica del lector QR y operaciones rápidas.
- `estadisticas.html`: informes históricos basados en movimientos.
- `estadisticas.js`: cálculos, gráficos y exportaciones de estadísticas.
- `logs.html`: auditoría de operaciones.
- `logs.js`: filtros, cálculos y exportación de movimientos.
- `audit.js` y `audit.css`: comparación de campos anteriores/nuevos y presentación del historial en móvil y escritorio.
- `gastos.html`: gastos, inversión, ingresos para Yoel y resultado neto por periodo.
- `gastos.js`: lógica financiera y gestión de gastos.
- `finanzas.css`: diseño específico del panel financiero.
- `pages-modern.css`: estilo común de las pantallas secundarias.
- `theme-dark.css`: tema oscuro plano común a toda la aplicación.
- `pwa-register.js`: registro de la aplicación instalable.
- `firebase-config.js`: configuración compartida de Firebase y usuarios autorizados.
- `app-bootstrap.js`: carga Firebase de forma compatible tanto con la web publicada como al abrir los HTML desde la carpeta local.
- `database.rules.json`: reglas recomendadas para Firebase Realtime Database.
- `storage.rules`: reglas recomendadas para imágenes en Firebase Storage.
- `manifest.webmanifest` y `sw.js`: instalación como aplicación web.
- `pwa-register.js`: botón de instalación, instrucciones para iPhone, control de actualizaciones y avisos de conexión.
- `offline.html`: pantalla segura cuando la aplicación se abre sin conexión.
- `app-icon-192.png`, `app-icon-512.png`, `app-icon-maskable-512.png` y `apple-touch-icon.png`: iconos para Android, iPhone y accesos directos.

## Seguridad

El inicio de sesión se realiza una sola vez en `index.html` y se conserva en el navegador. Las pantallas privadas reutilizan esa sesión; si ha caducado, vuelven al acceso principal y regresan automáticamente a la pantalla solicitada después de identificarse.

Las comprobaciones visuales del navegador no sustituyen las reglas de Firebase. Después de revisar los correos autorizados, las reglas incluidas deben publicarse en el proyecto `savvy-nature-200119` desde Firebase Console o Firebase CLI.

El catálogo de clientes usa únicamente la rama `productos_publicos`. Para abrirlo sin iniciar sesión es imprescindible publicar la versión incluida de `database.rules.json`; la aplicación mantiene esa rama sincronizada al crear, editar, vender o reponer productos. La dirección pública termina en `/catalogo.html`.

No se deben realizar ventas sin conexión: la aplicación necesita confirmar cada transacción con Firebase para evitar vender dos veces la misma unidad.

Los HTML pueden abrirse directamente desde la carpeta. La instalación PWA y su manifiesto solo se activan cuando la aplicación se sirve mediante HTTP/HTTPS.

## Aplicación móvil instalable

La web funciona como PWA cuando está publicada mediante HTTPS. En Android aparece el botón **Instalar aplicación** cuando el navegador confirma que puede instalarse. En iPhone el mismo botón explica cómo usar **Compartir → Añadir a pantalla de inicio**. Las actualizaciones nuevas muestran un aviso y solo recargan después de pulsar **Actualizar**, evitando interrumpir una operación en curso.

La interfaz básica puede abrirse sin conexión, pero las ventas, reservas y cambios de stock requieren internet para confirmarse en Firebase.

El resultado financiero mostrado es orientativo y anterior a impuestos. Las ventas se calculan a partir del historial disponible; por ello no conviene borrar los movimientos.

### Estadísticas
El administrador ve su parte antes de gastos, con las ventas de inventario y de mercados, descontando las correcciones en la fecha del movimiento. El resumen económico incluye encargos y productos retirados. Las cuentas de venta ven solo sus unidades y su parte por mes. Las ventas de Inventario se atribuyen a la cuenta que registra el movimiento. Al abrir el panel de administración de estadísticas se incorporan las operaciones antiguas que conservan ambos importes y la cuenta de venta. Los mercados sin vendedora identificada no se atribuyen a ninguna cuenta.

### Inicio, mercados y objetivos
- Inicio muestra el neto de hoy y del mes, importes pendientes, Próximo stock, últimas operaciones y productos con hasta cinco unidades. Las previsiones usan las unidades netas de 30 días para avisar con siete días de cobertura y proponen cubrir catorce descontando las entradas previstas. Sin ventas usa 90 días y puede incluir productos nuevos.
- En Mis ventas el reparto es independiente de las cuentas. En el cierre puedes indicar el nombre de quien recibe el dinero. Las nuevas ventas de mercados no se atribuyen a cuentas individuales. Tras la primera venta puedes registrar gastos en Rentabilidad. Se guardan en Finanzas y se vinculan a la sesión. La comparativa suma los cobros por método y ordena las sesiones por tu parte menos gastos asociados.
- Favoritos y objetivo mensual se guardan por usuario en el navegador. El neto de Estadísticas incluye gastos recurrentes devengados. Se compara el mes en curso con los mismos días del mes anterior y del año anterior. El ranking mide ingresos de Yoel antes de gastos.

### Venta en mercado
- Abre Mis ventas con conexión antes de ir al puesto en cada dispositivo. En Caja, objetivo y rendimiento guarda el fondo común y tu objetivo. Registra los gastos pagados con efectivo del puesto con la casilla de caja. Cuenta el efectivo **antes** de pagar el reparto. La diferencia es lo contado menos el fondo y los cobros en efectivo, sumando los gastos pagados desde caja.
- Vender 1 solicita confirmación en efectivo. Añade varios productos al carrito y ajusta unidades y descuentos en euros. El descuento general se reparte en céntimos según el margen disponible de cada línea, respetando la base de Yoel. El efectivo recibido se usa para calcular el cambio. Cada producto genera un movimiento con el mismo identificador de compra.
- Corregir permite elegir la cantidad a anular. El importe devuelto se calcula proporcionalmente al importe pagado, con ajuste de céntimos. La venta original conserva sus importes y se genera un movimiento negativo por las unidades devueltas.
- El coste unitario opcional de Inventario se guarda en cada venta nueva y sirve para estimar el margen. Finanzas sigue descontando únicamente los gastos registrados para evitar duplicidades.
- Sin cobertura se necesita una sesión guardada. Las compras pendientes se conservan en el navegador de esa cuenta. No borres sus datos. Los saldos compartidos solo reflejan las operaciones sincronizadas. Antes de cerrar, conecta ambos dispositivos y comprueba que no queden pendientes en ninguno. Si hay stock insuficiente o el mercado ya se cerró, revisa el aviso antes de reintentar o descartar. Las correcciones, gastos y cierres requieren conexión.
