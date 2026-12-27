(async function () {
    const [firebaseApp, firebaseDatabase, firebaseAuth] = await window.INVENTARIO_BOOT.loadFirebase();
    const { initializeApp } = firebaseApp;
    const { getDatabase, ref, get, onValue, remove, push, update } = firebaseDatabase;
    const { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } = firebaseAuth;
    const { firebaseConfig, ADMIN_EMAILS } = window.INVENTARIO_CONFIG;

    const app = initializeApp(firebaseConfig);
    const db = getDatabase(app);
    const auth = getAuth(app);

    const logsRef = ref(db, 'logs');

    let todosLogs = [];
    let logsFiltradosActuales = [];
    let currentUser = null;
    let ordenActual = { campo: 'fecha', dir: 'desc' };
    let quickFilterActual = 'todos';
    const TIPOS_VENTA = new Set(['venta', 'venta-desde-reserva', 'venta-propia', 'eliminacion-venta', 'eliminacion-venta-propia']);
    const TIPOS_VENTA_POSITIVA = new Set(['venta', 'venta-desde-reserva', 'venta-propia']);
    const TIPOS_CORRECCION_VENTA = new Set(['eliminacion-venta', 'eliminacion-venta-propia']);
    const TIPOS_SIN_ENLACE_PRODUCTO = new Set([
      'gasto-creado', 'gasto-editado', 'gasto-borrado',
      'backup-creado', 'backup-restaurado',
      'liquidacion-cerrada', 'reset-completo', 'usuario-conectado'
    ]);
    const TIPOS_EDICION = new Set(['stock-anadido', 'stock-modificado', 'proximo-modificado',
      'precio-laura', 'precio-laura-global', 'producto-editado', 'producto-creado', 'producto-borrado',
      'producto-oculto-index', 'producto-visible-index', 'foto-subida', 'foto-borrada', 'gasto-editado']);
    const audit = window.INVENTARIO_AUDIT;

    function cambiosHtml(log) {
      const entries = audit.entradas(log);
      if (!entries.length) return TIPOS_EDICION.has(log.tipo)
        ? '<p class="audit-unavailable">Este registro antiguo no incluye una comparación de campos. Consulta sus detalles; si no indican el valor anterior, no se puede recuperar.</p>' : '';
      const valueHtml = (campo, value) => {
        const text = escaparHtml(audit.formatear(campo, value));
        if (campo === 'imagen' && /^https?:\/\//i.test(String(value || ''))) {
          return `<a href="${escaparHtml(value)}" target="_blank" rel="noopener noreferrer">${text}: ver foto</a>`;
        }
        return text;
      };
      return `<div class="audit-changes" aria-label="Valores anteriores y nuevos">${entries.map(([campo, cambio]) => `
        <div class="audit-change"><strong>${escaparHtml(audit.campos[campo][0])}</strong>
          <span class="audit-before"><small>Antes</small>${valueHtml(campo, cambio.antes)}</span>
          <span class="audit-after"><small>Después</small>${valueHtml(campo, cambio.despues)}</span>
        </div>`).join('')}</div>`;
    }

function tipoClase(tipo){
  switch(tipo){
    case 'venta':
    case 'venta-desde-reserva': return ['tipo-venta','log-venta'];
    case 'venta-propia': return ['tipo-venta','log-venta'];
    case 'reserva': return ['tipo-reserva','log-reserva'];
    case 'cancelacion-reserva': return ['tipo-cancel-reserva','log-cancelacion'];
    case 'eliminacion-venta':
    case 'eliminacion-venta-propia': return ['tipo-elim-venta','log-eliminacion'];
    case 'usuario-conectado': return ['tipo-backup','log-tipico'];
    case 'consulta-producto': return ['tipo-stock','log-tipico'];
    case 'backup-creado':
    case 'backup-restaurado': return ['tipo-backup','log-tipico'];
    case 'stock-anadido':
    case 'stock-modificado':
    case 'proximo-modificado': return ['tipo-stock','log-tipico'];
    case 'precio-laura':
    case 'precio-laura-global':
    case 'producto-creado':
    case 'producto-editado':
    case 'producto-borrado':
    case 'producto-oculto-index':
    case 'producto-visible-index':
    case 'foto-subida':
    case 'foto-borrada': return ['tipo-precio','log-tipico'];
    case 'gasto-creado':
    case 'gasto-editado':
    case 'gasto-borrado': return ['tipo-stock','log-tipico'];
    case 'liquidacion-cerrada':
    case 'reset-completo': return ['tipo-reset','log-tipico'];
    default: return ['',''];
  }
}

    function safeLower(v){ return String(v || '').toLowerCase().trim(); }

    function escaparHtml(valor = '') {
      return String(valor)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    function euro(valor) {
      return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(valor || 0));
    }

    function numero(valor) {
      return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(Number(valor || 0));
    }

    function extraerImportes(log){
      const detalles = String(log?.detalles || '');
      const cantidad = Number(log?.cantidad || 0);

      if (['venta-propia', 'eliminacion-venta-propia'].includes(log?.tipo)) {
        const precioPropio = Number(log?.precioVentaPropia ?? log?.precioyoel ?? 0);
        const totalPropio = Number(log?.totalVentaPropia ?? log?.totalyoel ?? log?.totalLaura ?? (precioPropio * cantidad));
        const cobrado = Number(log?.totalCobrado ?? totalPropio);
        return { bea: totalPropio, laura: cobrado, margen: cobrado - totalPropio };
      }

      const beaDirect = Number(log?.precioyoel ?? log?.totalyoel ?? log?.precioBea ?? log?.totalBea ?? 0);
      const lauraDirect = Number(log?.precioLaura ?? log?.totalLaura ?? 0);

      const beaMatch = detalles.match(/(?:yoel|Bea):€\s*([0-9]+(?:\.[0-9]+)?)/i);
      const lauraMatch = detalles.match(/Laura:€([0-9]+(?:\.[0-9]+)?)/);

      const beaUnit = beaDirect || (beaMatch ? Number(beaMatch[1]) : 0);
      const lauraUnit = lauraDirect || (lauraMatch ? Number(lauraMatch[1]) : 0);
      const bea = log?.totalyoel != null ? Number(log.totalyoel) : log?.totalBea != null ? Number(log.totalBea) : beaUnit * cantidad;
      const laura = log?.totalLaura != null ? Number(log.totalLaura) : lauraUnit * cantidad;
      const margen = laura - bea;
      return { bea, laura, margen };
    }

    function ventaFirmada(log) {
      if (!TIPOS_VENTA.has(log?.tipo)) return null;
      const signo = TIPOS_CORRECCION_VENTA.has(log.tipo) ? -1 : 1;
      return {
        unidades: signo * Number(log.cantidad || 0),
        paraYoel: signo * Number(log.beaCalc || 0),
        cobrado: signo * Number(log.lauraCalc || 0),
        margen: signo * Number(log.margenCalc || 0)
      };
    }

    function describirMovimiento(log) {
      if (audit.entradas(log).length) return audit.texto(log);
      const valor = Number(log?.cantidad || 0);
      switch (log?.tipo) {
        case 'venta':
        case 'venta-desde-reserva':
        case 'venta-propia':
        case 'reserva':
          return `${numero(valor)} ud${Math.abs(valor) === 1 ? '.' : 's.'}`;
        case 'eliminacion-venta':
        case 'eliminacion-venta-propia':
        case 'cancelacion-reserva':
          return `−${numero(Math.abs(valor))} ud${Math.abs(valor) === 1 ? '.' : 's.'}`;
        case 'stock-anadido':
          return `+${numero(valor)} ud${Math.abs(valor) === 1 ? '.' : 's.'}`;
        case 'stock-modificado':
          return `Stock final: ${numero(valor)}`;
        case 'proximo-modificado':
          return `Próximo: ${numero(valor)}`;
        case 'precio-laura':
        case 'precio-laura-global':
          return `Nuevo precio: ${euro(valor)}`;
        case 'gasto-creado':
        case 'gasto-editado':
        case 'gasto-borrado':
          return `Gasto: ${euro(log.importeGasto || 0)}`;
        case 'liquidacion-cerrada':
        case 'reset-completo':
          return valor ? `${numero(valor)} uds. liquidadas` : 'Cierre de periodo';
        default:
          return valor ? numero(valor) : '—';
      }
    }

    function permiteEnlaceProducto(log) {
      return !!log?.productoId && !TIPOS_SIN_ENLACE_PRODUCTO.has(log.tipo);
    }

    function resumirDispositivo(userAgent){
      const ua = String(userAgent || '');
      const navegador = /Edg/i.test(ua) ? 'Edge' : /OPR|Opera/i.test(ua) ? 'Opera' : /Chrome/i.test(ua) ? 'Chrome' : /Firefox/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Navegador';
      const sistema = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iOS/i.test(ua) ? 'iPhone/iPad' : /Mac OS|Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'SO';
      return `${navegador} / ${sistema}`;
    }

    function detectarAlertas(logs){
      let correcciones = 0;
      let cambiosPrecio = 0;
      let ventasGrandes = 0;
      const ips = new Set();

      logs.forEach(log => {
        if (['eliminacion-venta', 'eliminacion-venta-propia'].includes(log.tipo)) correcciones++;
        if (log.tipo === 'precio-laura' || log.tipo === 'precio-laura-global') cambiosPrecio++;
        if (['venta', 'venta-desde-reserva', 'venta-propia'].includes(log.tipo) && Number(log.cantidad || 0) >= 10) ventasGrandes++;
        if (log.ip && log.ip !== 'IP desconocida') ips.add(log.ip);
      });

      return {
        correcciones,
        cambiosPrecio,
        ventasGrandes,
        ipsDistintas: ips.size
      };
    }

    function actualizarAlertas(logs){
      const alertas = detectarAlertas(logs);
      document.getElementById('alertasInteligentes').innerHTML = `
          <div style="font-weight:bold;font-size:16px;margin-bottom:8px">Alertas inteligentes</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <span class="mini-counter reset">Correcciones de venta: ${alertas.correcciones}</span>
          <span class="mini-counter backup">IPs distintas: ${alertas.ipsDistintas}</span>
          <span class="mini-counter precio">Cambios de precio: ${alertas.cambiosPrecio}</span>
          <span class="mini-counter venta">Ventas grandes (10+): ${alertas.ventasGrandes}</span>
        </div>
      `;
    }

    function actualizarContadores(logs){
      const resumenVentas = logs.reduce((total, log) => {
        const venta = ventaFirmada(log);
        if (!venta) return total;
        total.unidades += venta.unidades;
        total.paraYoel += venta.paraYoel;
        total.cobrado += venta.cobrado;
        total.margen += venta.margen;
        return total;
      }, { unidades: 0, paraYoel: 0, cobrado: 0, margen: 0 });

      const ventas = logs.filter(l => TIPOS_VENTA_POSITIVA.has(l.tipo)).length;
      const reservas = logs.filter(l => l.tipo === 'reserva' || l.tipo === 'cancelacion-reserva').length;
      const stock = logs.filter(l => ['stock-anadido','stock-modificado','proximo-modificado'].includes(l.tipo)).length;
      const precios = logs.filter(l => ['precio-laura','precio-laura-global','producto-creado','producto-editado','producto-borrado','foto-subida','foto-borrada','producto-oculto-index','producto-visible-index'].includes(l.tipo)).length;
      const backups = logs.filter(l => ['backup-creado','backup-restaurado'].includes(l.tipo)).length;
      const gastos = logs.filter(l => ['gasto-creado','gasto-editado','gasto-borrado'].includes(l.tipo)).length;
      const resets = logs.filter(l => ['liquidacion-cerrada','reset-completo'].includes(l.tipo)).length;

      document.getElementById('totalBeaIndex').textContent = euro(resumenVentas.paraYoel);
      document.getElementById('totalCantidadLogs').textContent = numero(resumenVentas.unidades);
      document.getElementById('totalLauraLogs').textContent = euro(resumenVentas.cobrado);
      document.getElementById('totalMargenLogs').textContent = euro(resumenVentas.margen);
      document.getElementById('countVentas').textContent = ventas;
      document.getElementById('countReservas').textContent = reservas;
      document.getElementById('countStock').textContent = stock;
      document.getElementById('countPrecios').textContent = precios;
      document.getElementById('countBackups').textContent = backups;
      document.getElementById('countGastos').textContent = gastos;
      document.getElementById('countResets').textContent = resets;
    }

    function coincideQuickFilter(log){
      if (quickFilterActual === 'todos') return true;
      if (quickFilterActual === 'cambios-group') return audit.entradas(log).length > 0 || TIPOS_EDICION.has(log.tipo);
      if (quickFilterActual === 'venta') return ['venta','venta-desde-reserva'].includes(log.tipo);
      if (quickFilterActual === 'ventas-propias-group') return ['venta-propia','eliminacion-venta-propia'].includes(log.tipo);
      if (quickFilterActual === 'stock-group') return ['stock-anadido','stock-modificado','proximo-modificado'].includes(log.tipo);
      if (quickFilterActual === 'precio-group') return ['precio-laura','precio-laura-global','producto-creado','producto-editado','producto-borrado','foto-subida','foto-borrada','producto-oculto-index','producto-visible-index'].includes(log.tipo);
      if (quickFilterActual === 'backup-group') return ['backup-creado','backup-restaurado'].includes(log.tipo);
      if (quickFilterActual === 'gastos-group') return ['gasto-creado','gasto-editado','gasto-borrado'].includes(log.tipo);
      return log.tipo === quickFilterActual;
    }

    function ordenarLogs(logs){
      const arr = [...logs];
      arr.sort((a,b) => {
        let va, vb;
        switch(ordenActual.campo){
          case 'fecha': va = Number(a.timestamp || 0); vb = Number(b.timestamp || 0); break;
          case 'tipo': va = safeLower(a.tipo); vb = safeLower(b.tipo); break;
          case 'producto': va = safeLower(a.productoNombre); vb = safeLower(b.productoNombre); break;
          case 'cantidad': va = Number(a.cantidad || 0); vb = Number(b.cantidad || 0); break;
          case 'usuario': va = safeLower(a.usuario); vb = safeLower(b.usuario); break;
          case 'bea': va = Number(a.beaCalc || 0); vb = Number(b.beaCalc || 0); break;
          case 'laura': va = Number(a.lauraCalc || 0); vb = Number(b.lauraCalc || 0); break;
          case 'margen': va = Number(a.margenCalc || 0); vb = Number(b.margenCalc || 0); break;
          case 'ip': va = safeLower(a.ip); vb = safeLower(b.ip); break;
          case 'dispositivo': va = safeLower(a.dispositivoResumen); vb = safeLower(b.dispositivoResumen); break;
          default: va = Number(a.timestamp || 0); vb = Number(b.timestamp || 0);
        }

        if (typeof va === 'string') {
          return ordenActual.dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        return ordenActual.dir === 'asc' ? va - vb : vb - va;
      });
      return arr;
    }

    function cantidadRectificadaDeVenta(log) {
      const enlazadas = todosLogs
        .filter(item => ['eliminacion-venta','eliminacion-venta-propia'].includes(item.tipo) && item.ventaOriginalId === log?.key)
        .reduce((total, item) => total + Number(item.cantidad || 0), 0);
      return Math.max(Number(log?.cantidadRectificada || 0), enlazadas);
    }

    function esVentaAntiguaCerrada(log) {
      if (!['venta', 'venta-desde-reserva'].includes(log?.tipo) || (!log?.productoId && !log?.productoNombre)) return false;
      const disponibles = Number(log.cantidad || 0) - cantidadRectificadaDeVenta(log);
      if (log.anulada || disponibles <= 0) return false;
      return todosLogs.some(item => item.tipo === 'reset-completo' && Number(item.timestamp || 0) > Number(log.timestamp || 0));
    }

    function normalizarNombreProducto(valor = '') {
      return String(valor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    }

    async function resolverProductoActual(log) {
      if (log?.productoId) {
        const directo = await get(ref(db, `productos/${log.productoId}`));
        if (directo.exists()) return { id: log.productoId, producto: directo.val() || {} };
      }

      const snapshot = await get(ref(db, 'productos'));
      const productosActuales = Object.entries(snapshot.val() || {});
      const buscado = normalizarNombreProducto(log?.productoNombre || '');
      const exactos = productosActuales.filter(([, producto]) => normalizarNombreProducto(producto?.nombre || '') === buscado);
      if (exactos.length === 1) return { id: exactos[0][0], producto: exactos[0][1] || {} };

      const parecidos = productosActuales.filter(([, producto]) => {
        const nombre = normalizarNombreProducto(producto?.nombre || '');
        return buscado && (nombre.includes(buscado) || buscado.includes(nombre));
      });
      if (parecidos.length === 1) return { id: parecidos[0][0], producto: parecidos[0][1] || {} };

      throw new Error(`No se encontró el producto actual correspondiente a "${log?.productoNombre || 'esta venta'}".`);
    }

    function accionesLog(log, productoUrl) {
      const acciones = [];
      if (productoUrl) {
        acciones.push(`<button class="product-link-btn" onclick="verProducto('${productoUrl}')" title="Ver producto">🔍</button>`);
      }
      if (esVentaAntiguaCerrada(log)) {
        acciones.push(`<button class="legacy-sale-correction-btn" onclick="rectificarVentaAntigua('${log.key}')">Rectificar</button>`);
      }
      return acciones.length ? `<div class="log-actions">${acciones.join('')}</div>` : '-';
    }

    function renderLogs(logs){
      const tabla = document.getElementById('tablaLogs');
      const count = document.getElementById('logCount');
      actualizarContadores(logs);
      actualizarAlertas(logs);

      if (!logs.length){
        tabla.innerHTML = '<tr><td colspan="12" class="empty-state">No hay logs con esos filtros</td></tr>';
        count.textContent = '0 movimientos encontrados';
        return;
      }

      let html = '';
      for (const log of logs){
        const [claseTipo, claseFila] = tipoClase(log.tipo || '');
        const productoUrl = permiteEnlaceProducto(log) ? `index.html?editId=${encodeURIComponent(log.productoId)}` : '';
        const venta = ventaFirmada(log);
        const cantidadRectificada = ['venta', 'venta-desde-reserva'].includes(log.tipo) ? cantidadRectificadaDeVenta(log) : 0;
        const estadoCorreccion = TIPOS_VENTA_POSITIVA.has(log.tipo) && (log.anulada || cantidadRectificada >= Number(log.cantidad || 0))
          ? ' · CORREGIDA'
          : cantidadRectificada > 0 ? ' · CORREGIDA PARCIAL' : '';
        const tipoTexto = `${String(log.tipo || '').replace(/-/g,' ').toUpperCase()}${estadoCorreccion}`;

        html += `
          <tr class="${claseFila}">
            <td>${escaparHtml(log.fecha || '')}</td>
            <td><span class="log-tipo ${claseTipo}">${escaparHtml(tipoTexto)}</span></td>
            <td style="text-align:left">${escaparHtml(log.productoNombre || '')}</td>
            <td class="movement-value">${escaparHtml(audit.entradas(log).length ? `${audit.entradas(log).length} ${audit.entradas(log).length === 1 ? 'campo registrado' : 'campos registrados'}` : describirMovimiento(log))}</td>
            <td class="audit-details">${cambiosHtml(log)}${log.detalles ? `<p>${escaparHtml(log.detalles)}</p>` : ''}</td>
            <td>${escaparHtml(log.usuario || '')}</td>
            <td class="money-bea${venta ? '' : ' audit-not-money'}">${venta ? euro(venta.paraYoel) : '—'}</td>
            <td class="money-laura${venta ? '' : ' audit-not-money'}">${venta ? euro(venta.cobrado) : '—'}</td>
            <td class="money-margin${venta ? '' : ' audit-not-money'}">${venta ? euro(venta.margen) : '—'}</td>
            <td>${escaparHtml(log.ip || '—')}</td>
            <td>${escaparHtml(log.dispositivoResumen || '—')}</td>
            <td>${accionesLog(log, productoUrl)}</td>
          </tr>
        `;
      }

      tabla.innerHTML = html;
      const labels = ['Fecha', 'Tipo', 'Producto / concepto', 'Movimiento', 'Cambios y detalles', 'Usuario', 'Yoel', 'Cobrado', 'Margen', 'IP', 'Dispositivo', 'Acción'];
      tabla.querySelectorAll('tr').forEach(row => [...row.cells].forEach((cell, index) => cell.dataset.label = labels[index]));
      count.textContent = `${logs.length} movimientos encontrados`;
    }

    function refrescarQuickButtons(btnActivo){
      document.querySelectorAll('.quick-filters button').forEach(btn => btn.classList.remove('active-filter'));
      if (btnActivo) btnActivo.classList.add('active-filter');
    }

    window.setQuickFilter = (tipo, btn) => {
      quickFilterActual = tipo;
      refrescarQuickButtons(btn);
if (['usuario-conectado','consulta-producto','venta','venta-desde-reserva','reserva','cancelacion-reserva','eliminacion-venta','venta-propia','eliminacion-venta-propia','backup-creado','backup-restaurado','stock-anadido','stock-modificado','proximo-modificado','precio-laura','precio-laura-global','producto-creado','producto-editado','producto-borrado','foto-subida','foto-borrada','producto-oculto-index','producto-visible-index','gasto-creado','gasto-editado','gasto-borrado','liquidacion-cerrada','reset-completo','todos'].includes(tipo)) {
        document.getElementById('logTipo').value = tipo === 'todos' ? 'todos' : tipo;
      } else {
        document.getElementById('logTipo').value = 'todos';
      }
      aplicarFiltros();
    };

    window.ordenarPor = (campo) => {
      if (ordenActual.campo === campo) {
        ordenActual.dir = ordenActual.dir === 'asc' ? 'desc' : 'asc';
      } else {
        ordenActual.campo = campo;
        ordenActual.dir = campo === 'fecha' ? 'desc' : 'asc';
      }
      aplicarFiltros();
    };

    window.aplicarFiltros = () => {
      const texto = safeLower(document.getElementById('logBuscar').value);
      const tipo = document.getElementById('logTipo').value;
      const desde = document.getElementById('logFechaDesde').value;
      const hasta = document.getElementById('logFechaHasta').value;

      let filtrados = todosLogs.filter(log => {
        const fecha = String(log.fechaYmd || '');
        const coincideFecha = (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
        const coincideTexto =
          safeLower(log.productoNombre).includes(texto) ||
          safeLower(log.usuario).includes(texto) ||
          safeLower(log.detalles).includes(texto) ||
          safeLower(audit.texto(log)).includes(texto) ||
          safeLower(log.tipo).includes(texto) ||
          safeLower(log.ip).includes(texto) ||
          safeLower(log.dispositivoResumen).includes(texto);
        const coincideTipo = tipo === 'todos' || log.tipo === tipo;
        return coincideFecha && coincideTexto && coincideTipo && coincideQuickFilter(log);
      });

      filtrados = ordenarLogs(filtrados);
      logsFiltradosActuales = filtrados;
      renderLogs(filtrados);
    };

    window.recargarRangoRapido = (dias) => {
      const hoy = new Date();
      const desde = new Date(Date.now() - (dias - 1) * 24 * 60 * 60 * 1000);
      document.getElementById('logFechaDesde').value = desde.toISOString().split('T')[0];
      document.getElementById('logFechaHasta').value = hoy.toISOString().split('T')[0];
      aplicarFiltros();
    };

    window.limpiarFiltros = () => {
      document.getElementById('logBuscar').value = '';
      document.getElementById('logTipo').value = 'todos';
      quickFilterActual = 'todos';
      ordenActual = { campo: 'fecha', dir: 'desc' };
      document.getElementById('logFechaDesde').value = '';
      document.getElementById('logFechaHasta').value = '';
      aplicarFiltros();
      const btn = document.getElementById('quick-all');
      refrescarQuickButtons(btn);
    };

    window.rectificarVentaAntigua = async (logId) => {
      const log = todosLogs.find(item => item.key === logId);
      if (!log || !esVentaAntiguaCerrada(log)) {
        return alert('Esta venta ya no se puede rectificar o ya fue corregida.');
      }

      const disponibles = Number(log.cantidad || 0) - cantidadRectificadaDeVenta(log);
      let cantidad = 1;
      if (disponibles > 1) {
        const respuesta = prompt(`¿Cuántas unidades de "${log.productoNombre}" quieres rectificar?\n\nDisponibles en este movimiento: ${disponibles}`, String(disponibles));
        if (respuesta === null) return;
        cantidad = Number(respuesta);
      }
      if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > disponibles) {
        return alert(`Introduce una cantidad entre 1 y ${disponibles}.`);
      }
      if (!confirm(`¿Rectificar ${cantidad} unidad${cantidad === 1 ? '' : 'es'} de "${log.productoNombre}"?\n\nSe anulará la venta antigua y el stock volverá a sumarse. No se creará una venta propia automáticamente.`)) return;

      try {
        const productoResuelto = await resolverProductoActual(log);
        const productoIdActual = productoResuelto.id;
        const productoActual = productoResuelto.producto || {};
        const stockActual = Number(productoActual.stock || 0);
        const cantidadOriginal = Math.max(1, Number(log.cantidad || 0));
        const factor = cantidad / cantidadOriginal;
        const redondear = valor => Math.round((Number(valor || 0) + Number.EPSILON) * 100) / 100;
        const totalYoel = redondear(Number(log.beaCalc || 0) * factor);
        const totalCobrado = redondear(Number(log.lauraCalc || 0) * factor);
        const correccionRef = push(logsRef);
        const timestampHistorico = Number(log.timestamp || Date.now()) + 1;
        const usuario = currentUser?.email || '';
        const changes = {};

        changes[`logs/${correccionRef.key}`] = {
          timestamp: timestampHistorico,
          fecha: new Date(timestampHistorico).toLocaleString('es-ES'),
          tipo: 'eliminacion-venta',
          ventaOriginalId: logId, costeFabricacion: log.costeFabricacion ?? null,
          productoId: productoIdActual,
          productoIdOriginal: log.productoId || '',
          productoNombre: log.productoNombre || productoActual.nombre || 'Producto',
          productoImagen: log.productoImagen || productoActual.imagen || '',
          cantidad,
          precioyoel: cantidad ? totalYoel / cantidad : 0,
          precioLaura: cantidad ? totalCobrado / cantidad : 0,
          totalyoel: totalYoel,
          totalLaura: totalCobrado,
          usuario,
          registradaEn: Date.now(),
          stockDevuelto: cantidad,
          origenVentaAntigua: true,
          detalles: 'Rectificación de una venta cerrada con la web antigua; stock devuelto'
        };

        changes[`productos/${productoIdActual}/stock`] = stockActual + cantidad;
        changes[`productos/${productoIdActual}/emailAgotadoEnviado`] = false;
        changes[`productos/${productoIdActual}/correccionesVentasAntiguas/${logId}`] = {
          timestamp: Date.now(),
          cantidad,
          correccionLogId: correccionRef.key,
          usuario
        };
        await update(ref(db), changes);

        const stockFinal = stockActual + cantidad;
        try {
          await update(ref(db, `productos_publicos/${productoIdActual}`), { stock: stockFinal });
        } catch (errorPublico) {
          console.warn('La venta se rectificó, pero no se pudo sincronizar el catálogo público:', errorPublico);
        }

        alert(`Venta rectificada correctamente. Se han devuelto ${cantidad} unidad${cantidad === 1 ? '' : 'es'} al stock.\n\nSi era una venta tuya, regístrala ahora manualmente en Mis ventas.`);
      } catch (error) {
        console.error(error);
        const codigo = error?.code ? ` [${error.code}]` : '';
        alert(`No se pudo rectificar la venta${codigo}: ${error.message || 'error desconocido'}`);
      }
    };

    window.verProducto = (url) => {
      window.open(url, '_blank');
    };

    window.exportarCSV = () => {
      const filas = [["Fecha","Tipo","Producto o concepto","Movimiento","Usuario","Para Yoel","Cobrado","Ganancia vendedora","IP","Dispositivo","Detalles"]];
      logsFiltradosActuales.forEach(log => {
        const venta = ventaFirmada(log);
        filas.push([
          log.fecha || '',
          log.tipo || '',
          log.productoNombre || '',
          describirMovimiento(log),
          log.usuario || '',
          venta ? venta.paraYoel.toFixed(2) : '',
          venta ? venta.cobrado.toFixed(2) : '',
          venta ? venta.margen.toFixed(2) : '',
          log.ip || '',
          log.dispositivoResumen || '',
          log.detalles || ''
        ]);
      });

      const csv = filas.map(f => f.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'logs-inventario-laura.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };

    window.login = () => {
      const email = document.getElementById('userEmail').value.trim();
      const pass = document.getElementById('userPass').value;
      if (!email || !pass) return alert('Email y contraseña requeridos');
      signInWithEmailAndPassword(auth, email, pass).catch(e => alert('Error: ' + e.message));
    };

    window.logout = () => {
      signOut(auth).catch(e => alert('Error: ' + e.message));
    };

    window.resetLogin = () => {
      document.getElementById('userEmail').value = '';
      document.getElementById('userPass').value = '';
    };

    window.irDebug = () => {
      window.open('https://nilose2014.github.io/inventario-laura/debug.html', '_blank');
    };

    window.limpiarTodosLogs = async () => {
      if (!confirm('⚠️ ¿BORRAR TODOS los logs permanentemente?\n\nEsta acción NO se puede deshacer.')) return;
      try {
        await remove(logsRef);
        todosLogs = [];
        logsFiltradosActuales = [];
        renderLogs([]);
        alert('✅ TODOS los logs han sido eliminados');
      } catch (error) {
        alert('❌ Error al limpiar logs: ' + error.message);
      }
    };

    onValue(logsRef, (snap) => {
      const nuevosLogs = [];
      snap.forEach(child => {
        const raw = child.val() || {};
        const timestamp = Number(raw.timestamp || 0);
        if (!timestamp) return;
        const fechaObj = new Date(timestamp);
        const fechaYmd = `${fechaObj.getFullYear()}-${String(fechaObj.getMonth() + 1).padStart(2, '0')}-${String(fechaObj.getDate()).padStart(2, '0')}`;
        const importes = extraerImportes(raw);

        nuevosLogs.push({
          key: child.key,
          ...raw,
          timestamp,
          fechaYmd,
          fecha: raw.fecha || fechaObj.toLocaleString('es-ES'),
          productoNombre: raw.productoNombre || '',
          usuario: raw.usuario || '',
          detalles: [raw.detalles, ...(['venta-propia', 'eliminacion-venta-propia'].includes(raw.tipo) ? [
            raw.mercado || 'Sin mercado',
            raw.cierreMercadoEn && ('Cierre ' + new Date(raw.cierreMercadoEn).toLocaleString('es-ES')),
            raw.vendedoraPagada && (raw.anulada ? 'Revisar devolución' : raw.entregadoA ? 'Entregado a '+raw.entregadoA : 'Vendedora pagada')
          ] : [])].filter(Boolean).join(' · '),
          cantidad: Number(raw.cantidad || 0),
          tipo: raw.tipo || '',
          beaCalc: Number(importes.bea || 0),
          lauraCalc: Number(importes.laura || 0),
          margenCalc: Number(importes.margen || 0),
          ip: raw.ip || 'IP desconocida',
          dispositivo: raw.dispositivo || '',
          dispositivoResumen: resumirDispositivo(raw.dispositivo || '')
        });
      });

      todosLogs = nuevosLogs;
      aplicarFiltros();
    }, (error) => {
      const status = document.getElementById('status');
      status.className = 'error';
        status.textContent = 'Error cargando movimientos: ' + error.message;
    });

    onAuthStateChanged(auth, (user) => {
      const loginDiv = document.getElementById('loginDiv');
      const mainApp = document.getElementById('mainApp');
      const status = document.getElementById('status');

      if (user && ADMIN_EMAILS.includes(user.email)) {
        currentUser = user;
        document.body.classList.add('auth-nav-visible');
        loginDiv.classList.add('hidden');
        mainApp.classList.remove('hidden');
        status.className = 'admin';
        status.innerHTML = `<strong>Administrador</strong><span>${user.email} · Movimientos actualizados</span>`;
      } else {
        currentUser = null;
        document.body.classList.remove('auth-nav-visible');
        mainApp.classList.add('hidden');
        window.INVENTARIO_BOOT.redirectToLogin();
      }
    });

    window.onload = () => {
      recargarRangoRapido(7);
      refrescarQuickButtons(document.getElementById('quick-all'));
    };
})().catch(window.INVENTARIO_BOOT.showBootError);
