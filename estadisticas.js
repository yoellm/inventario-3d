(async function () {
const [firebaseApp, firebaseDatabase, firebaseAuth] = await window.INVENTARIO_BOOT.loadFirebase();
const { initializeApp } = firebaseApp;
const { getDatabase, ref, onValue } = firebaseDatabase;
const { getAuth, onAuthStateChanged } = firebaseAuth;
const { firebaseConfig, ADMIN_EMAILS, USER_EMAILS } = window.INVENTARIO_CONFIG;

if (window.Chart) {
  Chart.defaults.color = '#49454f';
  Chart.defaults.borderColor = '#e3dde6';
}

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);
const productosRef = ref(db, "productos");
const logsRef = ref(db, "logs");

let productos = {};
let logs = {};
let filasFiltradas = [];
let totalVendidosGlobalRef = 0;
let ventasChart = null;
let ingresosChart = null;
let mesesChart = null;
let beneficioMesesChart = null;
let historialGlobal = null;
let rankingMostrarTodos = false;
let rankingPagina = 1;
const rankingPorPagina = 15;

function formatEuro(n){ return '€' + Number(n || 0).toFixed(2); }
function ymd(date){
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function esFechaDentro(fechaYmd, desde, hasta){
  if (desde && fechaYmd < desde) return false;
  if (hasta && fechaYmd > hasta) return false;
  return true;
}
function normalizarNombre(s){ return String(s || '').toLowerCase().trim(); }

function renderMiniFoto(url, small = false){
  if (!url) {
    return small
      ? '<span class="no-foto-sm">Sin foto</span>'
      : '<span class="no-foto">Sin foto</span>';
  }
  const cls = small ? 'prod-thumb-sm' : 'prod-thumb';
  return `<img src="${url}" alt="Foto producto" class="${cls}" loading="lazy" referrerpolicy="no-referrer">`;
}

function renderFotoGrande(url){
  if (!url) return '<div class="destacado-no-foto">Sin foto</div>';
  return `<img src="${url}" alt="Foto producto" class="destacado-foto" loading="lazy" referrerpolicy="no-referrer">`;
}

function irEditarProducto(id){
  window.location.href = `index.html?editId=${encodeURIComponent(id)}`;
}
window.irEditarProducto = irEditarProducto;

// Compartir únicamente fecha, unidades y comisión. No compartir clientes ni notas.
async function completarHistorico(datos) {
  const { get, update } = firebaseDatabase;
  for (const email of USER_EMAILS) {
    const entries = Object.entries(datos).filter(([, log]) => log.usuario === email &&
      ['venta','venta-desde-reserva','eliminacion-venta'].includes(log.tipo) &&
      log.timestamp && log.totalLaura != null && (log.totalyoel ?? log.totalBea) != null);
    if (!entries.length) continue;
    const target = ref(db, 'estadisticasVendedora/' + email.replaceAll('.', ','));
    const existing = (await get(target)).val() || {};
    const cambios = {};
    for (const [id, log] of entries) {
      if (existing[id]) continue;
      const signo = log.tipo === 'eliminacion-venta' ? -1 : 1;
      cambios[id] = {
        timestamp: Number(log.timestamp),
        unidades: signo * Math.abs(Number(log.cantidad || 0)),
        parte: signo * Math.round((log.totalLaura - (log.totalyoel ?? log.totalBea)) * 100) / 100
      };
    }
    if (Object.keys(cambios).length) await update(target, cambios);
  }
}

function panelVendedora(user) {
  document.body.classList.add('auth-nav-visible');
  const nav = document.querySelector('nav');
  nav.querySelectorAll('.nav-admin-only, [href="logs.html"], [href="gastos.html"]').forEach(el => el.remove());
  const panel = document.createElement('main');
  panel.className = 'card';
  panel.innerHTML = `
    <h1>Mis estadísticas</h1>
    <p>Ventas y correcciones de Inventario registradas con tu cuenta. Tu parte es la diferencia entre el cobro y el importe para Yoel.</p>
    <label>Mes <input type="month" id="mesVendedora"></label>
    <div class="grid-top">
      <div class="kpi green"><div class="label">Tu parte del mes</div><div class="value" id="parteMes">…</div></div>
      <div class="kpi cyan"><div class="label">Unidades vendidas</div><div class="value" id="unidadesMes">…</div></div>
    </div>
    <h2>Historial mensual</h2>
    <div style="overflow:auto"><table style="min-width:0;width:100%"><thead><tr><th>Mes</th><th>Unidades</th><th>Tu parte</th></tr></thead><tbody></tbody></table></div>
    <p role="status">Cargando…</p>`;
  document.body.replaceChildren(document.querySelector('header'), nav, panel);
  const input = panel.querySelector('input');
  input.value = ymd(new Date()).slice(0,7);
  const status = panel.querySelector('[role=status]');
  onValue(ref(db, 'estadisticasVendedora/' + user.email.replaceAll('.', ',')), snap => {
    const meses = new Map();
    for (const item of Object.values(snap.val() || {})) {
      const mes = getClaveMes(ymd(item.timestamp));
      const total = meses.get(mes) || { unidades: 0, parte: 0 };
      total.unidades += item.unidades;
      total.parte += item.parte;
      meses.set(mes, total);
    }
    input.onchange = () => {
      const total = meses.get(input.value);
      panel.querySelector('#parteMes').textContent = formatEuro(total?.parte);
      panel.querySelector('#unidadesMes').textContent = total?.unidades || 0;
    };
    input.onchange();
    const tbody = panel.querySelector('tbody');
    tbody.replaceChildren();
    for (const mes of [...meses.keys()].sort().reverse()) {
      const total = meses.get(mes);
      const row = tbody.insertRow();
      for (const value of [nombreMesDesdeClave(mes), total.unidades, formatEuro(total.parte)]) row.insertCell().textContent = value;
    }
    status.textContent = meses.size ? 'Incluye operaciones liquidadas. No indica el saldo pendiente.' : 'Sin ventas registradas con tu cuenta.';
  }, () => { status.textContent = 'No se pudieron cargar tus estadísticas.'; });
}

onAuthStateChanged(auth, (user) => {
  const status = document.getElementById('status');
  if (user && USER_EMAILS.includes(user.email)) return panelVendedora(user);
  if (!user || !ADMIN_EMAILS.includes(user.email)) {
    document.body.classList.remove('auth-nav-visible');
    status.className = 'error';
    status.textContent = 'Comprobando sesión…';
    window.INVENTARIO_BOOT.redirectToLogin();
    return;
  }
  document.body.classList.add('auth-nav-visible');
  status.className = 'admin';
  status.textContent = `Administrador · ${user.email} · Estadísticas actualizadas`;
  prepararFechas();
  cargarDatos();
});

function prepararFechas(){
  const hoy = new Date();
  const inicioAnio = new Date(hoy.getFullYear(), 0, 1);
  document.getElementById('logFechaDesde').value = ymd(inicioAnio);
  document.getElementById('logFechaHasta').value = ymd(hoy);
}

function cargarDatos(){
  onValue(productosRef, snap => {
    productos = snap.val() || {};
    renderTodo();
  }, error => {
    const status = document.getElementById('status');
    status.className = 'error';
    status.textContent = 'Error cargando productos: ' + error.message;
  });

  onValue(logsRef, snap => {
    logs = snap.val() || {};
    completarHistorico(logs).catch(error => console.error("Histórico de vendedora", error));
    renderTodo();
  }, error => {
    const status = document.getElementById('status');
    status.className = 'error';
    status.textContent = 'Error cargando movimientos: ' + error.message;
  });
}

window.renderTodo = () => {
  const data = construirFilas();
  filasFiltradas = filtrarYOrdenar(data);
  totalVendidosGlobalRef = filasFiltradas.reduce((acc, p) => acc + p.vendidos, 0);
  renderResumenFechas();
  renderProductoDestacado(filasFiltradas);
  renderKPIs(filasFiltradas);
  renderTablaPrincipal(filasFiltradas);
  renderTopVendidos(filasFiltradas);
  renderTopReservados(filasFiltradas);
  renderAlertas(filasFiltradas);
  renderChartsYPeriodos();
  renderResumenMensual();
  renderRankingMeses();
};

window.aplicarFiltros = () => renderTodo();

window.limpiarFiltros = () => {
  document.getElementById('buscarProducto').value = '';
  document.getElementById('filtroEstado').value = 'todos';
  document.getElementById('ordenarPor').value = 'vendidos-desc';
  prepararFechas();
  renderTodo();
};

function construirFilas(){
  historialGlobal = calcularHistorialDesdeLogs(document.getElementById('logFechaDesde').value, document.getElementById('logFechaHasta').value);

  return Object.entries(productos).map(([id, p]) => {
    const stock = Number(p.stock || 0);
    const proximo = Number(p.proximo || 0);
    const reservados = Number(p.reservados || 0);
    const hist = historialGlobal.porProducto[id] || { vendidos: 0, yoelTotal: 0, lauraTotal: 0 };

    return {
      id,
      nombre: p.nombre || hist.nombre || '',
      imagen: p.imagen || '',
      stock,
      proximo,
      reservados,
      vendidos: Number(hist.vendidos || 0),
      yoelTotal: Number(hist.yoelTotal || 0),
      lauraTotal: Number(hist.lauraTotal || 0),
      porcentaje: 0
    };
  });
}

function calcularHistorialDesdeLogs(desde = '', hasta = ''){
  const porProducto = Object.create(null);
  const ventasPorDia = {}, ingresosPorDia = {}, cobrosPorDia = {};
  for (const log of Object.values(logs)) {
    if (!log?.timestamp || !['venta','venta-desde-reserva','venta-propia','eliminacion-venta','eliminacion-venta-propia'].includes(log.tipo)) continue;
    const fecha = ymd(log.timestamp);
    if (!esFechaDentro(fecha, desde, hasta)) continue;
    const id = log.productoId || '';
    const p = productos[id] || {};
    const directa = log.tipo.endsWith('-propia');
    const signo = log.tipo.startsWith('eliminacion') ? -1 : 1;
    const cantidad = Math.abs(Number(log.cantidad || 0));
    const detalles = String(log.detalles || '');
    const base = log.precioyoel ?? log.precioBea ?? detalles.match(/(?:yoel|Bea):?€?\s*([0-9.]+)/i)?.[1] ?? p.yoel ?? p.bea ?? 0;
    const precio = log.precioLaura ?? detalles.match(/Laura:?€?\s*([0-9.]+)/i)?.[1] ?? p.laura ?? 0;
    const propio = Number(directa
      ? log.totalVentaPropia ?? log.totalyoel ?? log.totalLaura ?? (log.precioVentaPropia ?? base) * cantidad
      : log.totalyoel ?? log.totalBea ?? base * cantidad);
    const cobrado = Number(directa ? log.totalCobrado ?? propio : log.totalLaura ?? precio * cantidad);
    const row = porProducto[id] ??= { vendidos: 0, yoelTotal: 0, lauraTotal: 0 };
    row.vendidos += signo * cantidad;
    row.yoelTotal += signo * propio;
    row.lauraTotal += signo * cobrado;
    ventasPorDia[fecha] = (ventasPorDia[fecha] || 0) + signo * cantidad;
    ingresosPorDia[fecha] = (ingresosPorDia[fecha] || 0) + signo * propio;
    cobrosPorDia[fecha] = (cobrosPorDia[fecha] || 0) + signo * cobrado;
  }
  return { porProducto, ventasPorDia, ingresosPorDia, cobrosPorDia };
}

function filtrarYOrdenar(data){
  const buscar = normalizarNombre(document.getElementById('buscarProducto').value);
  const estado = document.getElementById('filtroEstado').value;
  const orden = document.getElementById('ordenarPor').value;

  let rows = data.filter(p => {
    const coincideTexto = !buscar || normalizarNombre(p.nombre).includes(buscar);
    if (!coincideTexto) return false;

    switch (estado) {
      case 'agotados': return p.stock === 0;
      case 'stock-bajo': return p.stock > 0 && p.stock <= 5;
      case 'reservados': return p.reservados > 0;
      case 'proximo': return p.proximo > 0;
      case 'sin-ventas': return p.vendidos === 0;
      case 'con-ventas': return p.vendidos > 0;
      default: return true;
    }
  });

  const [campo, dir] = orden.split('-');
  rows.sort((a,b) => {
    let va, vb;
    switch (campo) {
      case 'nombre': va = a.nombre.toLowerCase(); vb = b.nombre.toLowerCase(); return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      case 'vendidos': va = a.vendidos; vb = b.vendidos; break;
      case 'laura': va = a.lauraTotal; vb = b.lauraTotal; break;
      case 'yoel': va = a.yoelTotal; vb = b.yoelTotal; break;
      case 'stock': va = a.stock; vb = b.stock; break;
      case 'reservados': va = a.reservados; vb = b.reservados; break;
      default: va = a.vendidos; vb = b.vendidos;
    }
    return dir === 'asc' ? va - vb : vb - va;
  });

  const totalVendidos = rows.reduce((acc,p) => acc + p.vendidos, 0);
  rows = rows.map(p => ({
    ...p,
    porcentaje: totalVendidos > 0 ? ((p.vendidos / totalVendidos) * 100) : 0
  }));

  return rows;
}

function renderResumenFechas(){
  const desde = document.getElementById('logFechaDesde').value;
  const hasta = document.getElementById('logFechaHasta').value;
  document.getElementById('resumenFechas').textContent = `Ingresos de todas las ventas del periodo. Los filtros de producto solo afectan al catálogo. ${desde || 'sin inicio'} → ${hasta || 'sin fin'}`;
}

function renderProductoDestacado(rows){
  const wrap = document.getElementById('productoDestacadoWrap');

  if (!rows.length) {
    wrap.innerHTML = '<div class="empty">No hay productos para destacar</div>';
    return;
  }

  const top = [...rows].sort((a,b) => {
    if (b.vendidos !== a.vendidos) return b.vendidos - a.vendidos;
    return b.yoelTotal - a.yoelTotal;
  })[0];

  let estadoTexto = 'OK';
  if (top.stock === 0) estadoTexto = 'AGOTADO';
  else if (top.stock <= 5) estadoTexto = 'STOCK BAJO';
  else if (top.proximo > 0) estadoTexto = 'CON PRÓXIMO STOCK';

  wrap.innerHTML = `
    <div class="destacado-wrap">
      <div class="destacado-foto-box">
        ${renderFotoGrande(top.imagen)}
      </div>

      <div class="destacado-info">
        <div class="destacado-titulo">Producto más vendido del filtro actual</div>
        <div class="destacado-nombre">${top.nombre}</div>

        <div class="destacado-kpis">
          <div class="destacado-kpi green">
            <div class="label">Unidades vendidas</div>
            <div class="value">${top.vendidos}</div>
          </div>
          <div class="destacado-kpi blue">
            <div class="label">Para Yoel</div>
            <div class="value">${formatEuro(top.yoelTotal)}</div>
          </div>
          <div class="destacado-kpi yellow">
            <div class="label">Stock actual</div>
            <div class="value">${top.stock}</div>
          </div>
          <div class="destacado-kpi cyan">
            <div class="label">Reservados / Próximo</div>
            <div class="value">${top.reservados} / ${top.proximo}</div>
          </div>
        </div>

        <div style="font-size:14px;font-weight:bold;color:#475569">
          Estado: ${estadoTexto} · Cobrado: ${formatEuro(top.lauraTotal)} · Cuota: ${top.porcentaje.toFixed(1)}%
        </div>

        <div class="destacado-acciones">
          <button class="orange" onclick="irEditarProducto('${top.id}')">Modificar producto</button>
          <button onclick="window.scrollTo({top: document.getElementById('tablaEstadisticas').offsetTop - 120, behavior:'smooth'})">Ver en ranking</button>
        </div>
      </div>
    </div>
  `;
}

function renderKPIs(rows){
  // Los ingresos incluyen encargos y productos retirados del catálogo.
  const desde = document.getElementById('logFechaDesde').value;
  const hasta = document.getElementById('logFechaHasta').value;
  document.getElementById('status').textContent = 'Todas las ventas · ' + (desde || 'Inicio') + ' → ' + (hasta || 'Hoy');
  const cuentas = Object.values(historialGlobal.porProducto);
  const totalyoel = cuentas.reduce((acc,p) => acc + p.yoelTotal, 0);
  const totalLaura = cuentas.reduce((acc,p) => acc + p.lauraTotal, 0);
  const totalVendidos = cuentas.reduce((acc,p) => acc + p.vendidos, 0);
  const totalReservados = rows.reduce((acc,p) => acc + p.reservados, 0);
  const agotados = rows.filter(p => p.stock === 0).length;
  const stockBajo = rows.filter(p => p.stock > 0 && p.stock <= 5).length;
  const stockActual = rows.reduce((acc,p) => acc + p.stock, 0);
  const diferencia = totalLaura - totalyoel;

  document.getElementById('kpiyoel').textContent = formatEuro(totalyoel);
  document.getElementById('kpiLaura').textContent = formatEuro(totalLaura);
  document.getElementById('kpiDiferencia').textContent = formatEuro(diferencia);
  document.getElementById('kpiVendidos').textContent = totalVendidos;
  document.getElementById('kpiReservados').textContent = totalReservados;
  document.getElementById('kpiAgotados').textContent = agotados;
  document.getElementById('kpiStockBajo').textContent = stockBajo;
  document.getElementById('kpiStockActual').textContent = stockActual;
}


window.filtrarRankingEnVivo = () => {
  rankingPagina = 1;
  renderTablaPrincipal(filasFiltradas);
};

window.toggleVerTodosRanking = () => {
  rankingMostrarTodos = !rankingMostrarTodos;
  rankingPagina = 1;
  const btn = document.getElementById('btnVerTodosRanking');
  if (btn) btn.textContent = rankingMostrarTodos ? 'Ver menos' : 'Ver todos';
  renderTablaPrincipal(filasFiltradas);
};

window.irPaginaRanking = (direccion) => {
  const texto = normalizarNombre(document.getElementById('buscarRanking')?.value || '');
  const base = (filasFiltradas || []).filter(p => !texto || normalizarNombre(p.nombre).includes(texto));
  const totalPaginas = Math.max(1, Math.ceil(base.length / rankingPorPagina));
  rankingPagina = Math.min(totalPaginas, Math.max(1, rankingPagina + Number(direccion || 0)));
  renderTablaPrincipal(filasFiltradas);
};

function renderTablaPrincipal(rows){
  const tabla = document.getElementById('tablaEstadisticas');
  const buscarRanking = normalizarNombre(document.getElementById('buscarRanking')?.value || '');
  const resumenInfo = document.getElementById('rankingResumenInfo');
  const pageInfo = document.getElementById('rankingPageInfo');
  const prevBtn = document.getElementById('btnRankingPrev');
  const nextBtn = document.getElementById('btnRankingNext');

  let ranking = [...rows];
  if (buscarRanking) {
    ranking = ranking.filter(p => normalizarNombre(p.nombre).includes(buscarRanking));
  }

  const totalProductos = ranking.length;
  const totalPaginas = rankingMostrarTodos ? Math.max(1, Math.ceil(totalProductos / rankingPorPagina)) : 1;
  if (rankingPagina > totalPaginas) rankingPagina = totalPaginas;
  if (rankingPagina < 1) rankingPagina = 1;

  let rankingPintar = ranking;
  if (!rankingMostrarTodos) {
    rankingPintar = ranking.slice(0, rankingPorPagina);
  } else {
    const inicio = (rankingPagina - 1) * rankingPorPagina;
    const fin = inicio + rankingPorPagina;
    rankingPintar = ranking.slice(inicio, fin);
  }

  if (resumenInfo) {
    const cantidadMostrada = rankingPintar.length;
    resumenInfo.textContent = `Mostrando ${cantidadMostrada} de ${totalProductos} productos`;
  }

  if (pageInfo) {
    pageInfo.textContent = rankingMostrarTodos
      ? `Página ${rankingPagina} de ${totalPaginas}`
      : `Vista rápida · Top ${Math.min(rankingPorPagina, totalProductos)}`;
  }

  if (prevBtn) prevBtn.style.display = rankingMostrarTodos ? 'inline-flex' : 'none';
  if (nextBtn) nextBtn.style.display = rankingMostrarTodos ? 'inline-flex' : 'none';
  if (prevBtn) prevBtn.disabled = rankingPagina <= 1;
  if (nextBtn) nextBtn.disabled = rankingPagina >= totalPaginas;

  if (!rankingPintar.length) {
    tabla.innerHTML = '<tr><td colspan="12" class="empty">No hay productos con ese filtro</td></tr>';
    return;
  }

  const startIndex = rankingMostrarTodos ? (rankingPagina - 1) * rankingPorPagina : 0;

  tabla.innerHTML = rankingPintar.map((p, i) => {
    const posicionReal = startIndex + i;
    const clasePos = posicionReal === 0 ? 'pos1' : posicionReal === 1 ? 'pos2' : posicionReal === 2 ? 'pos3' : '';
    let estado = '<span class="badge green">OK</span>';
    if (p.stock === 0) estado = '<span class="badge red">AGOTADO</span>';
    else if (p.stock <= 5) estado = '<span class="badge yellow">STOCK BAJO</span>';
    else if (p.proximo > 0) estado = '<span class="badge blue">PRÓXIMO</span>';

    return `
      <tr class="${clasePos}">
        <td style="font-weight:bold">${posicionReal + 1}</td>
        <td>${renderMiniFoto(p.imagen, false)}</td>
        <td style="text-align:left;font-weight:bold">${p.nombre}</td>
        <td>${p.stock}</td>
        <td>${p.proximo}</td>
        <td>${p.reservados}</td>
        <td style="font-size:17px;color:#28a745;font-weight:bold">${p.vendidos}</td>
        <td style="color:#28a745;font-weight:bold">${formatEuro(p.yoelTotal)}</td>
        <td style="color:#007bff;font-weight:bold">${formatEuro(p.lauraTotal)}</td>
        <td style="color:#f59e0b;font-weight:bold">${p.porcentaje.toFixed(1)}%</td>
        <td>${estado}</td>
      <td><button class="edit-btn" onclick="irEditarProducto('${p.id}')">Modificar</button></td>
      </tr>
    `;
  }).join('');
}

function renderTopVendidos(rows){
  const tbody = document.getElementById('tablaTopVendidos');
  const top = [...rows].filter(p => p.vendidos > 0).sort((a,b) => b.vendidos - a.vendidos).slice(0,10);
  tbody.innerHTML = top.length
    ? top.map((p,i) => `<tr><td>${i+1}</td><td>${renderMiniFoto(p.imagen, true)}</td><td style="text-align:left">${p.nombre}</td><td>${p.vendidos}</td><td><button class="edit-btn" onclick="irEditarProducto('${p.id}')">✏️</button></td></tr>`).join('')
    : '<tr><td colspan="5" class="empty">Sin ventas</td></tr>';
}

function renderTopReservados(rows){
  const tbody = document.getElementById('tablaTopReservados');
  const top = [...rows].filter(p => p.reservados > 0).sort((a,b) => b.reservados - a.reservados).slice(0,10);
  tbody.innerHTML = top.length
    ? top.map((p,i) => `<tr><td>${i+1}</td><td>${renderMiniFoto(p.imagen, true)}</td><td style="text-align:left">${p.nombre}</td><td>${p.reservados}</td><td><button class="edit-btn" onclick="irEditarProducto('${p.id}')">✏️</button></td></tr>`).join('')
    : '<tr><td colspan="5" class="empty">Sin reservas</td></tr>';
}

function renderAlertas(rows){
  const wrap = document.getElementById('alertasWrap');
  const agotados = rows.filter(p => p.stock === 0).map(p => `⛔ ${p.nombre}`);
  const stockBajo = rows.filter(p => p.stock > 0 && p.stock <= 5).map(p => `⚠️ ${p.nombre} (${p.stock})`);
  const conReservas = rows.filter(p => p.reservados > 0).map(p => `⏳ ${p.nombre} (${p.reservados})`);
  const conProximo = rows.filter(p => p.proximo > 0).map(p => `📦 ${p.nombre} (+${p.proximo})`);

  const bloques = [
    { titulo: 'Agotados', lista: agotados },
    { titulo: 'Stock bajo', lista: stockBajo },
    { titulo: 'Con reservas', lista: conReservas },
    { titulo: 'Con próximo stock', lista: conProximo }
  ];

  wrap.innerHTML = bloques.map(b => `
    <div style="margin-bottom:14px">
      <div style="font-weight:bold;margin-bottom:6px">${b.titulo}</div>
      <div style="font-size:13px;color:#475569">${b.lista.length ? b.lista.slice(0,8).join('<br>') : 'Ninguno'}</div>
    </div>
  `).join('');
}

function obtenerLogsFiltrados(){
  const desde = document.getElementById('logFechaDesde').value;
  const hasta = document.getElementById('logFechaHasta').value;
  return Object.values(logs || {}).filter(log => {
    if (!log || !log.timestamp) return false;
    const fecha = ymd(log.timestamp);
    return esFechaDentro(fecha, desde, hasta);
  });
}

function renderChartsYPeriodos(){
  const desde = document.getElementById('logFechaDesde').value;
  const hasta = document.getElementById('logFechaHasta').value;
  const historialRango = calcularHistorialDesdeLogs(desde, hasta);

  const ventasPorDia = historialRango.ventasPorDia;
  const ingresosPorDia = historialRango.ingresosPorDia;

  const etiquetas = Array.from(new Set([...Object.keys(ventasPorDia), ...Object.keys(ingresosPorDia)])).sort();
  const datosVentas = etiquetas.map(k => Number(ventasPorDia[k] || 0));
  const datosIngresos = etiquetas.map(k => Number((ingresosPorDia[k] || 0).toFixed(2)));

  dibujarChart('chartVentasPorDia', 'bar', etiquetas, datosVentas, 'Unidades vendidas netas', 'ventas');
  dibujarChart('chartIngresosPorDia', 'line', etiquetas, datosIngresos, 'Para Yoel €', 'ingresos');

  const resumenMeses = calcularResumenMensual(desde, hasta);
  dibujarChartMeses(resumenMeses);
  dibujarChartBeneficioMeses(resumenMeses);

  renderPeriodos(desde, hasta);
}

function getNetosEnPeriodo(desde, hasta){
  const hist = calcularHistorialDesdeLogs(desde, hasta);
  const ventas = Object.values(hist.ventasPorDia).reduce((acc, n) => acc + Number(n || 0), 0);
  const ingresosLaura = Object.values(hist.cobrosPorDia).reduce((acc, n) => acc + Number(n || 0), 0);
  const ingresosyoel = Object.values(hist.porProducto || {}).reduce((acc, p) => acc + Number(p?.yoelTotal || 0), 0);
  const diferencia = ingresosLaura - ingresosyoel;
  return {
    ventas,
    ingresosyoel,
    ingresosLaura,
    diferencia
  };
}

const colores = { parte: '#008060', cobrado: '#3267c8', unidades: '#7951bc' };

function estiloSerie(color) {
  return { borderColor: color, backgroundColor: color, pointBackgroundColor: color,
    pointBorderColor: '#ffffff', pointBorderWidth: 1, pointRadius: 3.5,
    pointHoverRadius: 6, borderRadius: 4 };
}

function dibujarChart(canvasId, type, labels, data, label, kind){
  if (!window.Chart) return;
  const ctx = document.getElementById(canvasId);
  if (kind === 'ventas' && ventasChart) ventasChart.destroy();
  if (kind === 'ingresos' && ingresosChart) ingresosChart.destroy();

  const chart = new Chart(ctx, {
    type,
    data: {
      labels,
      datasets: [{ label, data,
        ...estiloSerie(kind === 'ventas' ? colores.unidades : colores.parte),
        borderWidth: 2.5, fill: false, tension: 0.25 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: true }
      },
      scales: {
        y: { beginAtZero: true }
      }
    }
  });

  if (kind === 'ventas') ventasChart = chart;
  if (kind === 'ingresos') ingresosChart = chart;
}

function renderPeriodos(desdeFiltro, hastaFiltro){
  const tbody = document.getElementById('tablaPeriodos');
  const hoy = new Date();
  hoy.setHours(0,0,0,0);

  const formatFecha = (d) => d.toLocaleDateString('es-ES');
  const formatMes = (d) => d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

  const makeDate = (base) => {
    const d = new Date(base);
    d.setHours(0,0,0,0);
    return d;
  };

  const addDays = (base, days) => {
    const d = makeDate(base);
    d.setDate(d.getDate() + days);
    return d;
  };

  const periodosBase = [
    { desde: makeDate(hoy), hasta: makeDate(hoy), label: "Hoy" },
    { desde: addDays(hoy, -1), hasta: addDays(hoy, -1), label: "Ayer" },
    { desde: addDays(hoy, -2), hasta: addDays(hoy, -2), label: "Anteayer" },
    { desde: new Date(hoy.getFullYear(), hoy.getMonth(), 1), hasta: makeDate(hoy), label: formatMes(hoy) },
    { desde: new Date(hoy.getFullYear(), hoy.getMonth()-1, 1), hasta: new Date(hoy.getFullYear(), hoy.getMonth(), 0), label: formatMes(new Date(hoy.getFullYear(), hoy.getMonth()-1, 1)) },
    { desde: new Date(hoy.getFullYear(), hoy.getMonth()-2, 1), hasta: new Date(hoy.getFullYear(), hoy.getMonth()-1, 0), label: formatMes(new Date(hoy.getFullYear(), hoy.getMonth()-2, 1)) }
  ];

  const rows = periodosBase.map(p => {
    const desde = ymd(p.desde);
    const hasta = ymd(p.hasta);

    const neto = getNetosEnPeriodo(desde, hasta);
    const diffClass = neto.diferencia > 0 ? 'money-positive' : (neto.diferencia < 0 ? 'money-negative' : 'money-neutral');

    return `<tr>
      <td><strong>${p.label}</strong><br><small>${formatFecha(p.desde)} → ${formatFecha(p.hasta)}</small></td>
      <td>${neto.ventas}</td>
      <td>${formatEuro(neto.ingresosyoel)}</td>
      <td>${formatEuro(neto.ingresosLaura)}</td>
      <td><span class="${diffClass}">${formatEuro(neto.diferencia)}</span></td>
    </tr>`;
  }).join('');

  tbody.innerHTML = rows || '<tr><td colspan="5" class="empty">Sin movimientos</td></tr>';
}


function getClaveMes(fechaYmd){
  const [y, m] = String(fechaYmd).split('-');
  return `${y}-${m}`;
}

function nombreMesDesdeClave(clave){
  const [y, m] = clave.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
}

function calcularResumenMensual(desde = '', hasta = ''){
  const desdeBase = desde ? new Date(desde + 'T00:00:00') : new Date(new Date().getFullYear(), 0, 1);
  const hastaBase = hasta ? new Date(hasta + 'T00:00:00') : new Date();
  desdeBase.setHours(0,0,0,0);
  hastaBase.setHours(0,0,0,0);

  const mesesMap = {};
  const cursor = new Date(desdeBase.getFullYear(), desdeBase.getMonth(), 1);
  const ultimoMes = new Date(hastaBase.getFullYear(), hastaBase.getMonth(), 1);

  while (cursor <= ultimoMes) {
    const clave = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2,'0')}`;
    mesesMap[clave] = { ventas: 0, ingresosLaura: 0, ingresosyoel: 0 };
    cursor.setMonth(cursor.getMonth() + 1);
  }

  const hist = calcularHistorialDesdeLogs(desde, hasta);
  for (const [fecha, unidades] of Object.entries(hist.ventasPorDia)) {
    const mes = getClaveMes(fecha);
    const datos = mesesMap[mes] ??= { ventas: 0, ingresosLaura: 0, ingresosyoel: 0 };
    datos.ventas += unidades;
    datos.ingresosLaura += hist.cobrosPorDia[fecha];
    datos.ingresosyoel += hist.ingresosPorDia[fecha];
  }

  return Object.entries(mesesMap)
    .map(([clave, datos]) => ({
      clave,
      nombre: nombreMesDesdeClave(clave),
      ventas: Number(datos.ventas || 0),
      ingresosyoel: Number(datos.ingresosyoel || 0),
      ingresosLaura: Number(datos.ingresosLaura || 0),
      diferencia: Number(datos.ingresosLaura || 0) - Number(datos.ingresosyoel || 0)
    }))
    .sort((a,b) => a.clave.localeCompare(b.clave));
}

function dibujarChartMeses(resumenMeses){
  const ctx = document.getElementById('chartMeses');
  if (!ctx || !window.Chart) return;
  if (mesesChart) mesesChart.destroy();

  const labels = resumenMeses.map(m => m.nombre);
  const dataLaura = resumenMeses.map(m => Number(m.ingresosLaura.toFixed(2)));
  const datayoel = resumenMeses.map(m => Number(m.ingresosyoel.toFixed(2)));

  mesesChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Total cobrado €',
          data: dataLaura,
          ...estiloSerie(colores.cobrado),
          borderWidth: 1
        },
        {
          label: 'Para Yoel €',
          data: datayoel,
          ...estiloSerie(colores.parte),
          borderWidth: 1
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: true } },
      scales: { y: { beginAtZero: true } }
    }
  });
}

function dibujarChartBeneficioMeses(resumenMeses){
  const ctx = document.getElementById('chartBeneficioMeses');
  if (!ctx || !window.Chart) return;
  if (beneficioMesesChart) beneficioMesesChart.destroy();

  const labels = resumenMeses.map(m => m.nombre);
  const dataBeneficio = resumenMeses.map(m => Number(m.ingresosyoel.toFixed(2)));

  beneficioMesesChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Para Yoel antes de gastos €',
        data: dataBeneficio,
        ...estiloSerie(colores.parte),
        borderWidth: 2,
        fill: false,
        tension: 0.25
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: true } },
      scales: { y: { beginAtZero: true } }
    }
  });
}

function renderRankingMeses(){
  const desde = document.getElementById('logFechaDesde').value;
  const hasta = document.getElementById('logFechaHasta').value;
  const resumenMeses = calcularResumenMensual(desde, hasta);
  const tbody = document.getElementById('tablaRankingMeses');
  if (!tbody) return;

  const ranking = [...resumenMeses].sort((a,b) => b.ingresosyoel - a.ingresosyoel);

  if (!ranking.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">Sin meses con movimientos</td></tr>';
    return;
  }

  tbody.innerHTML = ranking.map((m, i) => {
    const clase = m.diferencia > 0 ? 'money-positive' : (m.diferencia < 0 ? 'money-negative' : 'money-neutral');
    return `<tr>
      <td>${i + 1}</td>
      <td style="text-align:left">${m.nombre}</td>
      <td>${formatEuro(m.ingresosLaura)}</td>
      <td>${formatEuro(m.ingresosyoel)}</td>
      <td><span class="${clase}">${formatEuro(m.diferencia)}</span></td>
      <td>${m.ventas}</td>
    </tr>`;
  }).join('');
}

function renderResumenMensual(){
  const desde = document.getElementById('logFechaDesde').value;
  const hasta = document.getElementById('logFechaHasta').value;
  const resumenMeses = calcularResumenMensual(desde, hasta);
  const wrap = document.getElementById('resumenMeses');
  if (!wrap) return;

  if (!resumenMeses.length) {
    wrap.innerHTML = 'Sin meses con movimientos en el rango actual.';
    return;
  }

  const mejorMes = [...resumenMeses].sort((a,b) => b.ingresosyoel - a.ingresosyoel)[0];
  const mesActual = resumenMeses[resumenMeses.length - 1];
  const mesPrevio = resumenMeses.length > 1 ? resumenMeses[resumenMeses.length - 2] : null;

  let crecimientoHtml = 'Crecimiento mensual: sin mes previo para comparar.';
  let alertaHtml = '📊 Alerta mensual: sin mes previo para comparar.';
  if (mesPrevio) {
    const base = Number(mesPrevio.ingresosyoel || 0);
    const actual = Number(mesActual.ingresosyoel || 0);
    let crecimiento = 0;
    if (base === 0) crecimiento = actual > 0 ? 100 : 0;
    else crecimiento = ((actual - base) / base) * 100;

    const clase = crecimiento > 0 ? 'money-positive' : (crecimiento < 0 ? 'money-negative' : 'money-neutral');
    const signo = crecimiento > 0 ? '+' : '';
    crecimientoHtml = `Crecimiento mensual: <span class="${clase}">${signo}${crecimiento.toFixed(1)}%</span> (${mesPrevio.nombre} → ${mesActual.nombre})`;

    if (actual < base) alertaHtml = `🚨 Alerta mensual: <span class="money-negative">${mesActual.nombre}</span> va peor que <strong>${mesPrevio.nombre}</strong>.`;
    else if (actual > base) alertaHtml = `✅ Alerta mensual: <span class="money-positive">${mesActual.nombre}</span> mejora frente a <strong>${mesPrevio.nombre}</strong>.`;
    else alertaHtml = `➖ Alerta mensual: ${mesActual.nombre} está igual que ${mesPrevio.nombre}.`;
  }

  const añoActual = new Date().getFullYear();
  const mesesAño = resumenMeses.filter(m => m.clave.startsWith(String(añoActual)));
  const totalAñoLaura = mesesAño.reduce((acc,m)=>acc+m.ingresosLaura,0);
  const totalAñoyoel = mesesAño.reduce((acc,m)=>acc+m.ingresosyoel,0);
  const totalAñoBeneficio = totalAñoLaura - totalAñoyoel;
  const claseBeneficio = totalAñoBeneficio > 0 ? 'money-positive' : (totalAñoBeneficio < 0 ? 'money-negative' : 'money-neutral');

  wrap.innerHTML = `
    <div>🏆 Mejor mes automático: <strong>${mejorMes.nombre}</strong> con <strong>${formatEuro(mejorMes.ingresosyoel)}</strong> para ti.</div>
    <div style="margin-top:6px">${crecimientoHtml}</div>
    <div style="margin-top:6px">${alertaHtml}</div>
    <div style="margin-top:6px">📅 Año en curso (${añoActual}): Cobrado ${formatEuro(totalAñoLaura)} · Para ti ${formatEuro(totalAñoyoel)} · Vendedora <span class="${claseBeneficio}">${formatEuro(totalAñoBeneficio)}</span></div>
  `;
}

window.volver = () => window.location.href = 'index.html';
window.imprimir = () => window.print();

window.descargarCSV = () => {
  const filas = [["Pos","Producto","Stock","Proximo","Reservados","Vendidos","Para Yoel","Total cobrado","Porcentaje","Imagen"]];
  filasFiltradas.forEach((p, i) => {
    filas.push([
      i + 1,
      p.nombre,
      p.stock,
      p.proximo,
      p.reservados,
      p.vendidos,
      p.yoelTotal.toFixed(2),
      p.lauraTotal.toFixed(2),
      p.porcentaje.toFixed(1) + '%',
      p.imagen || ''
    ]);
  });

  const csv = filas.map(f => f.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'estadisticas-inventario-yoel.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

window.descargarPDF = async () => {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF('p', 'mm', 'a4');
  const element = document.body;
  const canvas = await html2canvas(element, { scale: 1.5, useCORS: true, logging: false, windowWidth: document.body.scrollWidth, windowHeight: document.body.scrollHeight });
  const imgData = canvas.toDataURL('image/png');
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 8;
  const imgWidth = pageWidth - margin * 2;
  const imgHeight = canvas.height * imgWidth / canvas.width;

  let heightLeft = imgHeight;
  let position = margin;
  doc.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
  heightLeft -= (pageHeight - margin * 2);

  while (heightLeft > 0) {
    position = heightLeft - imgHeight + margin;
    doc.addPage();
    doc.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
    heightLeft -= (pageHeight - margin * 2);
  }

  doc.save('estadisticas-7-inventario-yoel.pdf');
};
})().catch(window.INVENTARIO_BOOT.showBootError);
