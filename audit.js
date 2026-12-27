(function () {
  const campos = {
    nombre: ['Nombre', 'texto'], stock: ['Stock', 'numero'], proximo: ['Próximo stock', 'numero'],
    costeFabricacion: ['Coste de fabricación', 'dinero'],
    yoel: ['Importe para Yoel', 'dinero'], laura: ['Precio de venta', 'dinero'],
    porEncargo: ['Disponible por encargo', 'booleano'], ocultoIndex: ['Oculto del inventario', 'booleano'],
    imagen: ['Fotografía', 'imagen'], reservados: ['Reservados', 'numero'], vendidos: ['Vendidos', 'numero'],
    vyoel: ['Ventas para Yoel', 'dinero'], vLaura: ['Ventas cobradas', 'dinero'],
    concepto: ['Concepto', 'texto'], importe: ['Importe del gasto', 'dinero'], categoria: ['Categoría', 'texto'],
    fecha: ['Fecha del gasto', 'texto'], proveedor: ['Proveedor', 'texto'], metodoPago: ['Método de pago', 'texto'],
    notas: ['Notas', 'texto'], recurrente: ['Gasto mensual', 'booleano'], frecuencia: ['Frecuencia', 'texto'], fechaFin: ['Fecha de finalización', 'texto']
  };
  function valor(objeto, campo) {
    if (objeto == null) return null;
    const tipo = campos[campo]?.[1];
    if (tipo === 'numero' || tipo === 'dinero') return Number(objeto[campo] || 0);
    if (tipo === 'booleano') return objeto[campo] === true;
    return String(objeto[campo] || '');
  }
  function comparar(antes, despues, seleccion = Object.keys(campos)) {
    const cambios = {};
    for (const campo of seleccion) {
      if (!campos[campo]) continue;
      const previo = valor(antes, campo), nuevo = valor(despues, campo);
      if (previo !== nuevo) cambios[campo] = { antes: previo, despues: nuevo };
    }
    return cambios;
  }
  function formatear(campo, valor) {
    if (valor == null) return 'No existe';
    const tipo = campos[campo]?.[1];
    if (tipo === 'booleano') return valor ? 'Sí' : 'No';
    if (tipo === 'dinero') return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(valor));
    if (tipo === 'numero') return new Intl.NumberFormat('es-ES').format(Number(valor));
    if (tipo === 'imagen') return valor ? 'Con fotografía' : 'Sin fotografía';
    return String(valor || 'Sin indicar');
  }
  function entradas(log) {
    return Object.entries(log?.cambios || {}).filter(([campo, cambio]) => campos[campo] && cambio && typeof cambio === 'object');
  }
  function texto(log) {
    return entradas(log).map(([campo, cambio]) => `${campos[campo][0]}: ${formatear(campo, cambio.antes)} → ${formatear(campo, cambio.despues)}`).join(' | ');
  }
  window.INVENTARIO_AUDIT = Object.freeze({ campos, comparar, formatear, entradas, texto });
})();
