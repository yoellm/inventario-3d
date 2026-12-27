window.Negocio = (() => {
const $ = id => document.getElementById(id);
const money = n => Number(n).toLocaleString('es-ES',{style:'currency',currency:'EUR'});
const ymd = (date = new Date()) => {
  const d = new Date(date);
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
};
const localYmd = ymd;
const esFechaDentro = (date, start, end) => dentroPeriodo(date, start, end);
    function dentroPeriodo(fecha, desde, hasta) {
      return !!fecha && (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
    }

    function diasEnMes(anio, mesCero) {
      return new Date(anio, mesCero + 1, 0).getDate();
    }

    function expandirGasto(id, gasto, desde, hasta) {
      const base = { id, ...(gasto || {}) };
      if (gasto?.recurrente !== true) {
        return dentroPeriodo(String(base.fecha || ''), desde, hasta) ? [base] : [];
      }

      const inicioTexto = String(gasto.fecha || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(inicioTexto)) return [];
      const [anioInicio, mesInicio, diaInicio] = inicioTexto.split('-').map(Number);
      const hoy = localYmd();
      let limite = hasta && hasta < hoy ? hasta : hoy;
      const fechaFin = String(gasto.fechaFin || '');
      if (fechaFin && fechaFin < limite) limite = fechaFin;
      if (inicioTexto > limite) return [];

      const cuotas = [];
      let anio = anioInicio;
      let mesCero = mesInicio - 1;
      for (let guard = 0; guard < 1200; guard += 1) {
        const dia = Math.min(diaInicio, diasEnMes(anio, mesCero));
        const fechaCuota = `${anio}-${String(mesCero + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
        if (fechaCuota > limite) break;
        if (fechaCuota >= inicioTexto && dentroPeriodo(fechaCuota, desde, hasta)) {
          cuotas.push({
            ...base,
            fecha: fechaCuota,
            fechaSerie: inicioTexto,
            esCuotaRecurrente: true,
            claveCuota: fechaCuota.slice(0, 7)
          });
        }
        mesCero += 1;
        if (mesCero > 11) {
          mesCero = 0;
          anio += 1;
        }
      }
      return cuotas;
    }
function historial(logs, productos, desde = '', hasta = ''){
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
    const row = porProducto[id] ??= { nombre: log.productoNombre, vendidos: 0, yoelTotal: 0, lauraTotal: 0 };
    if(log.costeFabricacion==null) row.faltaCoste=true;
    else row.coste=(row.coste||0)+signo*cantidad*Number(log.costeFabricacion);
    row.vendidos += signo * cantidad;
    row.yoelTotal += signo * propio;
    row.lauraTotal += signo * cobrado;
    ventasPorDia[fecha] = (ventasPorDia[fecha] || 0) + signo * cantidad;
    ingresosPorDia[fecha] = (ingresosPorDia[fecha] || 0) + signo * propio;
    cobrosPorDia[fecha] = (cobrosPorDia[fecha] || 0) + signo * cobrado;
  }
  return { porProducto, ventasPorDia, ingresosPorDia, cobrosPorDia };
}


function resumen(hist, gastos, desde, hasta) {
  let propio = 0, costes = 0;
  for (const [dia, valor] of Object.entries(hist.ingresosPorDia)) {
    if (dentroPeriodo(dia, desde, hasta)) propio += valor;
  }
  for (const [id,gasto] of Object.entries(gastos)) {
    for (const cuota of expandirGasto(id,gasto,desde,hasta)) costes += Number(cuota.importe || 0);
  }
  return {propio, costes, neto: Math.round((propio-costes)*100)/100};
}
function lista(id, rows, empty='Sin datos') {
  const box = $(id);
  box.replaceChildren();
  if (!rows.length) box.textContent = empty;
  for (const [label,value] of rows) {
    const row = document.createElement('div');
    const title = document.createElement('span');
    const detail = document.createElement('strong');
    title.textContent = label;
    detail.textContent = value;
    row.append(title,detail);
    box.append(row);
  }
}
let chart, goalKey, mesNeto;
function mostrarObjetivo() {
  const goal = Number(localStorage.getItem(goalKey));
  $('progreso').hidden = !(goal>0);
  $('progreso').value = goal>0 ? Math.max(0,mesNeto/goal) : 0;
  $('avance').textContent = money(mesNeto) + (goal>0 ? ' · '+Math.round(100*mesNeto/goal)+' % de '+money(goal) : ' este mes');
}
function objetivo(uid) {
  goalKey = 'meta-mensual:'+uid;
  $('objetivo').value = localStorage.getItem(goalKey) || '';
  $('metaForm').onsubmit = e => {
    e.preventDefault();
    localStorage.setItem(goalKey,$('objetivo').value);
    mostrarObjetivo();
  };
}
function estadisticas(logs, productos, gastos, periodo) {
  const hist = historial(logs, productos);
  const desde = $('logFechaDesde').value, hasta = $('logFechaHasta').value;
  const total = resumen(hist,gastos,desde,hasta);
  $('netoPeriodo').textContent = money(total.neto);
  $('costePeriodo').textContent = money(total.costes);
  const top = Object.entries(periodo.porProducto).filter(([,p])=>p.yoelTotal>0)
    .sort((a,b)=>b[1].yoelTotal-a[1].yoelTotal).slice(0,10);
  lista('rentables',top.map(([id,p])=>[productos[id]?.nombre || (id ? p.nombre : 'Encargos sin ficha'),money(p.yoelTotal)]));
  if ($('margenPeriodo')) {
    const rows=Object.entries(periodo.porProducto).filter(([,p])=>p.vendidos>0);
    const margin=p=>p.yoelTotal-(p.coste||0);
    rows.sort((a,b)=>Number(!!a[1].faltaCoste)-Number(!!b[1].faltaCoste)||margin(b[1])-margin(a[1]));
    lista('margenPeriodo',rows.map(([id,p])=>[productos[id]?.nombre||p.nombre||'Encargo',p.faltaCoste?'Falta coste':money(margin(p))]));
  }
  const now = new Date(), year=now.getFullYear(), month=now.getMonth();
  function balance(m,day) {
    const end = new Date(year,m+1,0);
    if(day) end.setDate(Math.min(day,end.getDate()));
    return resumen(hist,gastos,ymd(new Date(year,m,1)),ymd(end)).neto;
  }
  mesNeto=balance(month,now.getDate());
  mostrarObjetivo();
  lista('comparativas',[[1,'Mes anterior'],[12,'Hace un año']].map(([offset,name])=>{
    const previo = balance(month-offset,now.getDate());
    const diff = mesNeto-previo;
    return [name+' · '+money(previo),(diff>0?'+':'')+money(diff)];
  }));
  if (!window.Chart) return;
  let acumulado=0;
  const labels=[], data=[];
  for(let m=0;m<=month;m++){
    labels.push(new Date(year,m,1).toLocaleString('es-ES',{month:'short'}));
    acumulado+=balance(m,m===month?now.getDate():null);
    data.push(Number(acumulado.toFixed(2)));
  }
  chart?.destroy();
  chart=new Chart($('acumulado'),{type:'line',data:{labels,datasets:[{label:'Neto acumulado · '+year,data,
    borderColor:'#008060',backgroundColor:'rgba(0,128,96,.12)',fill:true,tension:.2}]},
    options:{responsive:true,maintainAspectRatio:false,scales:{y:{beginAtZero:true}}}});
}
function favoritos(user) {
  const key = 'favoritos:'+user.uid;
  let set = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(saved)) set = new Set(saved);
  } catch { /* La venta sigue disponible sin almacenamiento local. */ }
  return { has:id=>set.has(id), toggle(id){
    if(set.has(id)) set.delete(id); else set.add(id);
    try { localStorage.setItem(key,JSON.stringify([...set])); } catch { /* Solo en esta pestaña. */ }
  }};
}
return {historial,resumen,ymd,money,lista,objetivo,estadisticas,favoritos,dentroPeriodo,expandirGasto};
})();
