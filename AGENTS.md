# Inventario Mundo Azul

Responde en español, breve. Busca con rg y lee solo las funciones relevantes. Evita volcar archivos, credenciales, historiales o resultados extensos. Consulta README.md y tests/README.md por sección cuando haga falta.

- PWA estática. index gestiona inventario, ventas-propias los mercados, logs y audit los cambios antes/después, estadisticas los ingresos y gastos las finanzas.
- Yoel recibe la base con vendedora o todo si vende solo. La diferencia es de la vendedora. Conserva los importes originales y resta correcciones una sola vez. Cerrar mercado reinicia solo su saldo abierto. Estadísticas muestra la parte de Yoel antes de gastos. Cada vendedora ve solo sus propias operaciones identificadas.
- Firebase comparte la misma base con el catálogo DEV3D. Antes de desplegar compara ambas copias actuales de database.rules.json y ejecuta node check-shared-rules.cjs. Si falta el otro proyecto, contrasta su versión remota. Conserva permisos y validaciones de ambos. Prueba presupuestos privados y vinculados con las reglas combinadas en el emulador.
- Prueba los JS tocados con node --check y el flujo afectado con tests/browser-{market,audit,stats}.js en Playwright contra localhost:8765 con Firebase simulado. Revisa cambios visuales en móvil y escritorio. Para cambios de la PWA actualiza sw.js. Al publicar comprueba git diff, la rama y la web real.
