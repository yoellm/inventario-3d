(function () {
  let paso = 'pantalla';
  function fallo(error) {
    console.error('Mis ventas · '+paso, error);
    const status = document.getElementById('ventasPropiasStatus');
    const code = String(error?.code || error?.name || 'Error').slice(0,60);
    status.className = 'page-status error';
    status.textContent = 'Mis ventas no pudo iniciar · '+paso+' ('+code+') · v54';
    const retry = document.getElementById('reintentarVentas');
    if (retry) retry.hidden = false;
  }
  async function iniciar() {
  // Una pestaña con el HTML anterior puede recibir ya el nuevo script.
  if (!document.getElementById('crearMercado')) {
    const url = new URL(location.href);
    if (url.searchParams.get('v') === '54') throw new Error('Versión de Mis ventas incompatible');
    url.searchParams.set('v','54');
    location.replace(url.href);
    return;
  }
  paso = 'módulos de Firebase';
  const [firebaseApp, firebaseDatabase, firebaseAuth] = await window.INVENTARIO_BOOT.loadFirebase('ventas');
  paso = 'configuración';
  const { initializeApp } = firebaseApp;
  const { getDatabase, ref, onValue, push, update, runTransaction } = firebaseDatabase;
  const { getAuth, onAuthStateChanged } = firebaseAuth;
  const { firebaseConfig, ADMIN_EMAILS } = window.INVENTARIO_CONFIG;

  const app = initializeApp(firebaseConfig);
  const db = getDatabase(app);
  paso = 'autenticación';
  const auth = getAuth(app);
  paso = 'controles de la pantalla';
  const productosRef = ref(db, 'productos');
  const logsRef = ref(db, 'logs');

  let productos = {};
  let ventas = [], favoritos, costes = {};
  let currentUser = null;
  let listenersStarted = false;
  let saving = false;
  const round = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const $ = id => document.getElementById(id);

  function confirmar(message, entrega = false, accion = 'Confirmar') {
    $('entregaMercado').hidden = !entrega;
    $('recibeMercado').value = '';
    $('marketConfirmAccept').textContent = entrega ? 'Confirmar entrega' : accion;
    const dialog = $('marketConfirmDialog');
    $('marketConfirmText').textContent = message;
    return new Promise(resolve => {
      const finish = answer => { dialog.close(); resolve(answer); };
      $('marketConfirmAccept').onclick = () => finish(true);
      $('marketConfirmCancel').onclick = () => finish(false);
      dialog.oncancel = event => { event.preventDefault(); finish(false); };
      dialog.showModal();
    });
  }

  window.cerrarVentaMercado = () => { if (!saving) $('ventaMercadoDialog').close(); };
  $('ventaMercadoDialog').addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  window.abrirVentaMercado = (custom = false) => {
    $('ventaPropiaSinInventario').checked = custom;
    $('ventaPropiaReparto').value = $('mercadoReparto').value;
    $('ventaPropiaCantidad').value = 1;
    $('ventaPropiaNombreLibre').value = '';
    $('ventaPropiaNotas').value = '';
    $('ventaPropiaPrecio').value = '';
    $('ventaPropiaBase').value = '';
    actualizarModoVentaPropia();
    if (!custom) actualizarProductoSeleccionado(true);
    actualizarTotal();
    $('ventaMercadoTitle').textContent = custom ? 'Venta fuera del inventario' : (productoSeleccionado()?.nombre || 'Registrar venta');
    $('ventaMercadoDialog').showModal();
    (custom ? $('ventaPropiaNombreLibre') : $('ventaPropiaCantidad')).focus();
  };

  function cobradoVenta(sale) { return Number(sale.totalCobrado ?? importeTotalVentaPropia(sale)); }
  function parteVendedora(sale) { return round(cobradoVenta(sale) - importeTotalVentaPropia(sale)); }
  const money = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
  const metodos = { efectivo: 'Efectivo', bizum: 'Bizum', tarjeta: 'Tarjeta', transferencia: 'Transferencia', otro: 'Otro' };

  function localYmd(date = new Date()) {
    const value = new Date(date);
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }

  let abiertos = new Map(), cargado = false, guardandoMercado = false;
  const contextKey = () => 'mercado-activo:' + (currentUser.uid || currentUser.email);
  const contexto = () => ({
    nombre: mercado(), reparto: $('mercadoReparto').value
  });

  function guardarContextoMercado() {
    if (!currentUser) return;
    try {
      localStorage.setItem(contextKey(), JSON.stringify({...contexto(), abierto: abiertos.has(clave(mercado()))}));
    } catch { /* La selección compartida también se recupera desde Firebase. */ }
  }

  function restaurarSeleccion() {
    let saved;
    try {
      const legacy = 'mundo-azul-mercado:' + (currentUser.uid || currentUser.email) + ':' + localYmd();
      saved = JSON.parse(localStorage.getItem(contextKey()) || sessionStorage.getItem(legacy) || 'null');
    } catch { /* Sin almacenamiento local. */ }
    const match = abiertos.get(clave(saved?.nombre));
    if (match) seleccionarMercado(match);
    else if (abiertos.size === 1) seleccionarMercado(abiertos.values().next().value);
    else if (!abiertos.size && saved && !saved.abierto) seleccionarMercado(saved);
    else seleccionarMercado({});
  }

  function seleccionarMercado(info) {
    nombreActivo = String(info.nombre || '').trim().slice(0,100);
    $('mercadoReparto').value = info.reparto === 'vendedora' ? 'vendedora' : 'solo';
    $('costSession').value = '';
    $('periodoMercado').value = '';
    guardarContextoMercado();
    renderProductos();
    renderVentas();
  }

  function sincronizarMercados(datos) {
    const next = new Map();
    const records = Object.entries(datos).filter(([,s]) => s && abiertas(s) &&
      (s.tipo === 'mercado-abierto' || s.tipo === 'venta-propia'))
      .sort(([,a],[,b])=>Number(b.registradaEn || b.timestamp)-Number(a.registradaEn || a.timestamp));
    for (const [id,s] of records) {
      const key = clave(s.mercado);
      if (!next.has(key)) next.set(key,{
        nombre: s.mercado || '', reparto: s.modoMercado || s.reparto,
        ventas: 0, apertura: ''
      });
      const group = next.get(key);
      if (s.tipo === 'venta-propia') group.ventas++;
      else if (!group.apertura) {
        group.apertura = id;
        group.reparto = s.reparto;
      }
    }
    const key = clave(mercado());
    const previo = abiertos.get(key);
    abiertos = next;
    const select = $('abiertosMercado');
    select.replaceChildren(new Option('Sin mercado · venta suelta',''),new Option('＋ Crear mercado','nuevo'));
    const anteriores = new Map();
    for (const sale of ventas) {
      const id = clave(sale.mercado);
      if (id && !abiertos.has(id)) anteriores.set(id,sale.mercado);
    }
    const group = (label, options) => {
      if (!options.length) return;
      const section = document.createElement('optgroup');
      section.label = label;
      section.append(...options);
      select.append(section);
    };
    group('Abiertos',Array.from(abiertos,([id,m])=>id ? new Option(m.nombre+' · '+m.ventas+(m.ventas===1?' venta':' ventas'),'m:'+id) : null).filter(Boolean));
    group('Anteriores · ver cierres o volver a vender',Array.from(anteriores,([id,name])=>new Option(name,'m:'+id)));
    if (!cargado) {
      cargado = true;
      restaurarSeleccion();
    } else {
      const actual = abiertos.get(key);
      if (previo && !actual && !cerrando && !saving) {
        if ($('ventaMercadoDialog').open) $('ventaMercadoDialog').close();
        toast('El mercado ya no tiene ventas abiertas. Revisa el saldo antes de continuar.');
      }
      if (actual && (actual.apertura !== previo?.apertura || actual.reparto !== previo?.reparto)) {
        $('mercadoReparto').value = actual.reparto === 'vendedora' ? 'vendedora':'solo';
        guardarContextoMercado();
        renderProductos();
      }
      renderVentas();
    }
  }

  function estadoCompartido() {
    const select = $('abiertosMercado');
    const value = nombreActivo ? 'm:'+clave(nombreActivo) : '';
    if (value && !Array.from(select.options).some(o=>o.value===value)) {
      select.add(new Option(nombreActivo,value));
    }
    select.value = value;
    select.disabled = $('mercadoReparto').disabled = guardandoMercado || !cargado;
  }

  $('abiertosMercado').onchange = e => {
    const {value,selectedOptions} = e.target;
    if (value === 'nuevo') {
      estadoCompartido();
      $('nombreNuevo').value = '';
      $('repartoNuevo').value = 'solo';
      $('avisoNuevo').textContent = 'Los dos administradores podréis seleccionarlo al crearlo.';
      $('nuevoMercado').showModal();
      return;
    }
    const info = abiertos.get(value.slice(2));
    seleccionarMercado(info || {nombre:value ? selectedOptions[0].text : ''});
    $('ajustesMercado').open = !!value && !info;
    if ($('ajustesMercado').open && $('periodoMercado').options.length>1) {
      $('periodoMercado').selectedIndex=1;
      renderVentas();
    }
  };

  function apertura(nombre,reparto) {
    return {tipo:'mercado-abierto',mercado:nombre,productoNombre:nombre,
      timestamp:Date.now(),usuario:currentUser.email,reparto,detalles:'Apertura de mercado'};
  }

  $('cancelarNuevo').onclick = () => $('nuevoMercado').close();
  $('nuevoMercado').oncancel = event => { if (guardandoMercado) event.preventDefault(); };
  $('crearMercado').onsubmit = async event => {
    event.preventDefault();
    if (guardandoMercado) return;
    const nombre = $('nombreNuevo').value.trim();
    const reparto = $('repartoNuevo').value;
    if (!nombre) return $('avisoNuevo').textContent='Escribe un nombre.';
    const active = abiertos.get(clave(nombre));
    if (active) {
      $('nuevoMercado').close();
      seleccionarMercado(active);
      return toast('Ya estaba abierto. Se ha seleccionado el mercado existente.');
    }
    if (!navigator.onLine) return $('avisoNuevo').textContent='Necesitas conexión para crear el mercado.';
    guardandoMercado = $('guardarNuevo').disabled = $('cancelarNuevo').disabled = true;
    try {
      await update(ref(db), {['logs/'+push(logsRef).key]:apertura(nombre,reparto)});
      $('nuevoMercado').close();
      seleccionarMercado(abiertos.get(clave(nombre)) || {nombre,reparto});
      $('ajustesMercado').open = false;
    } catch { $('avisoNuevo').textContent='No se pudo crear el mercado. Inténtalo de nuevo.'; }
    finally {
      guardandoMercado = $('guardarNuevo').disabled = $('cancelarNuevo').disabled = false;
      estadoCompartido();
    }
  };

  $('mercadoReparto').onchange = async () => {
    const {nombre,reparto} = contexto();
    const active = abiertos.get(clave(nombre));
    if (!active || !nombre) {
      guardarContextoMercado();
      renderProductos();
      return;
    }
    guardandoMercado = true;
    estadoCompartido();
    try {
      if (!navigator.onLine) throw new Error();
      if (active.apertura) {
        const result = await runTransaction(ref(db,'logs/'+active.apertura), item => {
          if (!item || item.cierreMercado || item.tipo !== 'mercado-abierto') return;
          return {...item,reparto,actualizadoPor:currentUser.email,actualizadoEn:Date.now()};
        },{applyLocally:false});
        if (!result.committed) throw new Error();
      } else {
        await update(ref(db), {['logs/'+push(logsRef).key]:apertura(nombre,reparto)});
      }
      toast('Reparto actualizado para las próximas ventas.');
    } catch {
      $('mercadoReparto').value = abiertos.get(clave(nombre))?.reparto || active.reparto || 'solo';
      toast('No se pudo guardar el reparto. Revisa la conexión y el mercado.','error');
    } finally {
      guardandoMercado = false;
      estadoCompartido();
      guardarContextoMercado();
      renderProductos();
    }
  };

  function normalizar(value = '') {
    return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function timestampFecha(value) {
    const today = localYmd();
    const date = new Date(`${value}T12:00:00`);
    if (value === today) {
      const now = new Date();
      date.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
    }
    return date.getTime();
  }

  function toast(message, type = 'success') {
    const element = document.getElementById('ventasPropiasToast');
    element.textContent = message;
    element.className = `operations-toast show ${type}`;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => element.classList.remove('show'), 3200);
  }

  function productoSeleccionado() {
    return productos[document.getElementById('ventaPropiaProducto').value] || null;
  }

  function ventaFueraInventarioActiva() {
    return document.getElementById('ventaPropiaSinInventario').checked;
  }

  window.actualizarModoVentaPropia = function () {
    const fueraInventario = ventaFueraInventarioActiva();

    document.getElementById('ventaPropiaStockInfo').classList.toggle('hidden', fueraInventario);
    document.getElementById('ventaPropiaNombreLibreField').classList.toggle('hidden', !fueraInventario);
    const button = document.getElementById('guardarVentaPropiaBtn');
    button.textContent = fueraInventario ? 'Registrar venta sin modificar stock' : 'Registrar venta y descontar stock';
    if (fueraInventario) {
      setTimeout(() => document.getElementById('ventaPropiaNombreLibre').focus(), 0);
    }
  };

  function importeTotalVentaPropia(sale) {
    return Math.max(0, Number(sale?.totalVentaPropia ?? sale?.totalyoel ?? sale?.totalLaura ?? 0));
  }

  function actualizarProductoSeleccionado(actualizarPrecio = false) {
    const product = productoSeleccionado();
    const info = document.getElementById('ventaPropiaStockInfo');
    if (!product) {
      info.textContent = 'Selecciona un producto para consultar el stock.';
      return;
    }
    const stock = Math.max(0, Number(product.stock || 0));
    info.textContent = `${product.nombre || 'Producto'} seleccionado · ${stock} unidad${stock === 1 ? '' : 'es'} disponible${stock === 1 ? '' : 's'}`;
    document.getElementById('ventaPropiaCantidad').max = Math.max(1, stock);
    if (actualizarPrecio) {
      $('ventaPropiaPrecio').value = Number(product.laura ?? product.yoel ?? 0).toFixed(2);
      $('ventaPropiaBase').value = Number(product.yoel || 0).toFixed(2);
    }
    actualizarTotal();
  }

  function actualizarTotal() {
    const quantity = Math.max(0, Number(document.getElementById('ventaPropiaCantidad').value || 0));
    const unitPrice = Math.max(0, Number(document.getElementById('ventaPropiaPrecio').value || 0));
    const sharing = $('ventaPropiaReparto').value === 'vendedora';
    const base = sharing ? Number($('ventaPropiaBase').value) : unitPrice;
    $('ventaPropiaBaseField').classList.toggle('hidden', !sharing);
    document.getElementById('ventaPropiaTotal').textContent = money.format(round(quantity * unitPrice));
    $('ventaPropiaRepartoResumen').textContent = base > unitPrice
      ? 'El importe para ti no puede superar el precio de venta.'
      : `Para ti: ${money.format(round(quantity * base))} · Vendedora: ${money.format(round(quantity * (unitPrice - base)))}`;
  }

  let vendidosMercado = new Map();

  function actualizarVendidos(active) {
    const next = new Map();
    for (const sale of active) {
      if (!sale.productoId || sale.ventaSinInventario) continue;
      next.set(sale.productoId, (next.get(sale.productoId) || 0) + Number(sale.cantidad || 0));
    }
    const changed = next.size !== vendidosMercado.size ||
      [...next].some(([id, n]) => vendidosMercado.get(id) !== n);
    vendidosMercado = next;
    if (changed) renderProductos();
  }

  function renderProductos() {
    const selectedInput = document.getElementById('ventaPropiaProducto');
    const selected = selectedInput.value;
    const search = normalizar(document.getElementById('buscarProductoVentaPropia').value);
    if (selected && !productos[selected]) selectedInput.value = '';

    const entries = Object.entries(productos)
      .filter(([, product]) => String(product?.nombre || '').trim())
      .filter(([id, product]) => !search || search.split(/\s+/).every(term => normalizar(`${product.nombre} ${id} ${product.codigo || ''} ${product.referencia || ''}`).includes(term)))
      .filter(([id, product]) => $('soloVendidosMercado').checked
        ? vendidosMercado.has(id)
        : !$('mercadoSoloStock').checked || Number(product.stock || 0) > 0)
      .filter(([id]) => !$('favMarket').checked || favoritos.has(id))
      .sort((a, b) => Number(favoritos.has(b[0]))-Number(favoritos.has(a[0])) || String(a[1].nombre).localeCompare(String(b[1].nombre), 'es', { sensitivity: 'base' }));

    const cards = entries.map(([id, product]) => {
      const stock = Math.max(0, Number(product.stock || 0));
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `product-choice${id === selectedInput.value ? ' selected' : ''}${stock <= 0 ? ' out-of-stock' : ''}`;
      card.disabled = stock <= 0;
      card.setAttribute('aria-pressed', id === selectedInput.value ? 'true' : 'false');
      card.addEventListener('click', () => {
        selectedInput.value = id;
        actualizarProductoSeleccionado(true);
        renderProductos();
        abrirVentaMercado();
      });

      const imageWrap = document.createElement('span');
      imageWrap.className = 'product-choice-image';
      const fallback = document.createElement('span');
      fallback.className = 'product-choice-fallback';
      fallback.textContent = String(product.nombre || '?').trim().charAt(0).toUpperCase() || '?';
      imageWrap.appendChild(fallback);
      if (product.imagen) {
        const image = document.createElement('img');
        image.src = product.imagen;
        image.alt = '';
        image.loading = 'lazy';
        image.addEventListener('load', () => fallback.classList.add('hidden'));
        image.addEventListener('error', () => image.remove());
        imageWrap.appendChild(image);
      }

      const info = document.createElement('span');
      info.className = 'product-choice-info';
      const name = document.createElement('strong');
      name.textContent = product.nombre;
      const meta = document.createElement('span');
      meta.textContent = `Venta: ${money.format(Number(product.laura ?? product.yoel ?? 0))}`;
      const split = document.createElement('small');
      split.textContent = `Para ti: ${money.format(Number(product.yoel || 0))} · Vendedora: ${money.format(round(Number(product.laura ?? product.yoel ?? 0) - Number(product.yoel || 0)))}`;
      if ($('mercadoReparto').value === 'vendedora') info.appendChild(split);
      info.prepend(name, meta);

      const availability = document.createElement('span');
      availability.className = `product-choice-stock ${stock <= 0 ? 'out' : stock <= 3 ? 'low' : 'available'}`;
      availability.textContent = stock <= 0 ? 'Agotado' : `${stock} en stock`;
      const units = vendidosMercado.get(id) || 0;
      const counters = document.createElement('span');
      counters.className = 'market-counters';
      const sold = document.createElement('span');
      sold.className = 'market-sold';
      sold.textContent = 'Vendidas ' + units;
      card.classList.toggle('has-sales', units > 0);
      counters.append(sold, availability);
      card.append(imageWrap, info, counters);
      const wrap = document.createElement('div');
      wrap.className = 'market-item';
      const star = document.createElement('button');
      star.className = 'biz-star';
      star.setAttribute('aria-label','Favorito · '+product.nombre);
      star.setAttribute('aria-pressed',String(favoritos.has(id)));
      star.textContent = favoritos.has(id)?'★':'☆';
      star.onclick = ()=>{favoritos.toggle(id);renderProductos();};
      wrap.append(card,star);
      if (units && $('elegirVenta')) {
        const correct = document.createElement('button');
        correct.type = 'button';
        correct.className = 'sale-correct';
        correct.textContent = '↶ Corregir';
        correct.setAttribute('aria-label','Corregir venta de '+product.nombre);
        correct.onclick = () => elegirVenta(id,correct);
        wrap.append(correct);
      }
      return wrap;
    });

    $('mercadoProductCount').textContent = `${cards.length} ${cards.length===1?'producto':'productos'}`;
    document.getElementById('ventaPropiaProductosGrid').replaceChildren(...cards);
    document.getElementById('ventaPropiaProductosEmpty').classList.toggle('hidden', cards.length > 0);
    actualizarProductoSeleccionado();
  }

  let nombreActivo = '';
  const mercado = () => nombreActivo;
  const clave = nombre => String(nombre || '').trim().toLocaleLowerCase('es');
  const abiertas = sale => !sale.anulada && !sale.cierreMercado && !sale.vendedoraPagada;
  const delMercado = sale => clave(sale.mercado) === clave(mercado());
  const sumar = (list, fn) => round(list.reduce((sum, item) => sum + fn(item), 0));
  let cerrando = false;

  // Un gasto sigue a la venta de referencia cuando la sesión pasa a cerrada.
  function compararMercados() {
    const groups = new Map(), bySale = new Map();
    for (const sale of ventas) {
      const key = JSON.stringify([clave(sale.mercado),sale.cierreMercado || (sale.vendedoraPagada?'anterior':'abierto')]);
      if (!groups.has(key)) groups.set(key,{sales:[], anchor:sale, costs:[], own:0, payments:new Map(), sellers:new Map()});
      const g = groups.get(key);
      bySale.set(sale.id,g);
      if (sale.anulada) continue;
      g.sales.push(sale);
      g.own += importeTotalVentaPropia(sale);
      const method = metodos[sale.metodoCobro] || 'Otro';
      g.payments.set(method,(g.payments.get(method)||0)+cobradoVenta(sale));
      const seller = sale.vendedoraPagada ? (sale.entregadoA || 'Entregado sin nombre') : 'Por entregar';
      if (parteVendedora(sale)>0) g.sellers.set(seller,(g.sellers.get(seller)||0)+parteVendedora(sale));
    }
    for (const cost of Object.values(costes)) bySale.get(cost?.ventaMercadoId)?.costs.push(cost);
    const select = $('costSession'), previous = select.value;
    select.replaceChildren();
    const history = $('marketHistory');
    history.replaceChildren();
    const rows = [...groups.values()].filter(g=>g.sales.length || g.costs.length);
    for (const g of rows) {
      g.anchor = g.sales[0] || g.anchor;
      g.expense = sumar(g.costs,c=>Number(c.importe));
      g.net = round(g.own-g.expense);
    }
    const breakdown = map => [...map].map(([name,value])=> name+' '+money.format(value)).join(' · ');
    for (const g of rows.sort((a,b)=>b.net-a.net)) {
      const sale = g.anchor;
      const label = (sale.mercado || 'Sin mercado')+' · '+(sale.cierreMercado ?
        new Date(sale.cierreMercadoEn).toLocaleString('es-ES') : sale.vendedoraPagada?'Entregas anteriores':'Abierto');
      select.add(new Option(label,sale.id));
      const article = document.createElement('article');
      const line = (tag,text)=>{const el=document.createElement(tag);el.textContent=text;article.append(el);};
      line('b',label);
      line('strong','Neto '+money.format(g.net));
      line('p','Cobrado '+money.format(sumar(g.sales,cobradoVenta))+' · Para ti '+money.format(g.own)+' · Gastos '+money.format(g.expense));
      if(g.payments.size) line('p',breakdown(g.payments));
      if(g.sellers.size) line('p','Reparto · '+breakdown(g.sellers));
      for(const cost of g.costs) line('small',cost.concepto+' · '+money.format(cost.importe)+' ');
      history.append(article);
    }
    if (!rows.length) history.textContent='Registra una venta para iniciar el historial.';
    const current = rows.find(g=>delMercado(g.anchor)&&abiertas(g.anchor));
    select.value = bySale.get(previous)?.anchor.id || current?.anchor.id || rows[0]?.anchor.id || '';
    $('costForm').querySelector('button').disabled = !rows.length;
  }

  $('costForm').onsubmit = async event => {
    event.preventDefault();
    const sale = ventas.find(s=>s.id===$('costSession').value);
    const amount = round($('costValue').value);
    const label = $('costLabel').value.trim();
    if (!navigator.onLine || !sale || !label || !(amount>0)) return toast('Revisa la conexión y los datos del gasto.','error');
    const button = event.currentTarget.querySelector('button');
    if(button.disabled) return;
    button.disabled=true;
    const id = push(ref(db,'gastos')).key;
    const concepto = label+' · '+(sale.mercado||'Sin mercado');
    const timestamp=Date.now();
    try {
      await update(ref(db),{
        ['gastos/'+id]: {concepto,fecha:$('costDate').value,importe:amount,categoria:'otros',metodoPago:'otro',
          ventaMercadoId:sale.id,recurrente:false,creadoEn:timestamp,creadoPor:currentUser.email},
        ['logs/'+push(logsRef).key]: {tipo:'gasto-creado',productoId:id,productoNombre:concepto,importeGasto:amount,
          usuario:currentUser.email,timestamp,detalles:'Gasto del mercado · '+money.format(amount)}
      });
      $('costLabel').value=''; $('costValue').value='';
      toast('Gasto guardado en Finanzas.');
    } catch {toast('No se pudo guardar el gasto.','error');}
    finally {button.disabled=false;}
  };

  function resumenOperacion(sale) {
    const fecha = new Date(Number(sale.registradaEn || sale.timestamp));
    return fecha.toLocaleString('es-ES',{dateStyle:'short',timeStyle:'medium'})+' · '+
      sale.cantidad+' × '+sale.productoNombre+' · '+money.format(cobradoVenta(sale))+' · '+(metodos[sale.metodoCobro] || 'Otro');
  }

  const porRegistro = (a,b) => Number(b.registradaEn || b.timestamp)-Number(a.registradaEn || a.timestamp);

  function elegirVenta(id,button) {
    const opciones = ventas.filter(s=>delMercado(s) && abiertas(s) && s.productoId===id && !s.correccionEnCurso).sort(porRegistro);
    if (!opciones.length) return toast('Esta venta ya se está corrigiendo.','error');
    if (opciones.length===1) return window.corregirVentaPropia(opciones[0].id,button);
    const dialog = $('elegirVenta');
    $('opcionesVenta').replaceChildren(...opciones.map(sale=>{
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'sale-correct';
      option.textContent = resumenOperacion(sale);
      option.onclick = () => {
        dialog.close();
        window.corregirVentaPropia(sale.id,button);
      };
      return option;
    }));
    dialog.showModal();
  }

  function renderVentas() {
    estadoCompartido();
    compararMercados();
    const actuales = ventas.filter(delMercado);
    const active = actuales.filter(abiertas);
    actualizarVendidos(active);
    const latest = $('ultimaVenta');
    if (latest) {
      const last = active.filter(s=>!s.correccionEnCurso).sort(porRegistro)[0];
      latest.hidden = !last;
      latest.textContent = last ? '↶ Corregir última venta · '+last.cantidad+' × '+last.productoNombre+' · '+money.format(cobradoVenta(last)) : '';
      latest.onclick = last ? ()=>window.corregirVentaPropia(last.id,latest) : null;
      latest.disabled = !last;
    }
    const pending = sumar(active, parteVendedora);
    $('tituloMercado').textContent = 'Saldo abierto · ' + (mercado() || 'Sin mercado');
    $('ventasPropiasIngresos').textContent = money.format(sumar(active, importeTotalVentaPropia));
    $('ventasPropiasCobrado').textContent = money.format(sumar(active, cobradoVenta));
    $('ventasPropiasPendiente').textContent = money.format(pending);
    $('ventasPropiasUnidades').textContent = sumar(active, sale => Number(sale.cantidad || 0));
    $('cerrarMercado').disabled = cerrando || (!active.length && !abiertos.get(clave(mercado()))?.apertura);
    $('cerrarMercado').textContent = pending > 0 ? 'Confirmar entrega de ' + money.format(pending) + ' y cerrar' : 'Cerrar mercado';
    const period = $('periodoMercado');
    const previous = period.value;
    const groups = new Map([['', 'Saldo abierto']]);
    for (const sale of actuales) {
      if (sale.cierreMercado) groups.set(sale.cierreMercado, 'Cierre · ' + new Date(sale.cierreMercadoEn).toLocaleString('es-ES'));
      else if (sale.vendedoraPagada) groups.set('anteriores', 'Entregas anteriores');
    }
    period.replaceChildren(...Array.from(groups, ([id, label]) => new Option(label, id)));
    if (groups.has(previous)) period.value = previous;
    const list = period.value ? actuales.filter(s => !s.anulada && (s.cierreMercado || (s.vendedoraPagada && 'anteriores')) === period.value) : active;
    $('resumenCierre').textContent = 'Cobrado ' + money.format(sumar(list, cobradoVenta)) + ' · Para ti ' + money.format(sumar(list, importeTotalVentaPropia)) + ' · Vendedora ' + money.format(sumar(list, parteVendedora));
    const recipient = list.find(s=>s.entregadoA)?.entregadoA;
    if (recipient) $('resumenCierre').textContent += ' · Entregado a '+recipient;
    const select = $('ventaCorregir');
    const selected = select.value;
    select.replaceChildren(...list.map(s => new Option(new Date(s.timestamp).toLocaleString('es-ES') + ' · ' + s.cantidad + ' × ' + s.productoNombre + ' · ' + money.format(cobradoVenta(s)), s.id)));
    if (list.some(s => s.id === selected)) select.value = selected;
    if (!list.length) select.add(new Option('Sin ventas', ''));
    $('corregirMercado').disabled = select.disabled = !list.length;
  }

  $('periodoMercado').onchange = renderVentas;
  $('corregirMercado').onclick = event => window.corregirVentaPropia($('ventaCorregir').value, event.currentTarget);
  $('cerrarMercado').onclick = async () => {
    if (!navigator.onLine) return toast('Necesitas conexión para cerrar el mercado.', 'error');
    const name = mercado();
    const list = ventas.filter(s => delMercado(s) && abiertas(s));
    const opening = abiertos.get(clave(name))?.apertura;
    if (cerrando || (!list.length && !opening)) return;
    const amount = sumar(list, parteVendedora);
    const payment = amount > 0 ? ' Confirma que has entregado '+money.format(amount)+' del reparto.' : '';
    if (!await confirmar('¿Cerrar «' + (name || 'Sin mercado') + '» con ' + list.length + (list.length===1?' venta':' ventas') + '? Para ti quedan ' + money.format(sumar(list, importeTotalVentaPropia)) + '.' + payment + ' Los contadores volverán a cero y se conservarán las ventas.', amount > 0)) return;
    const entregadoA = $('recibeMercado').value.trim();
    cerrando = true;
    renderVentas();
    try {
      const cierreMercado = push(logsRef).key;
      const cierreMercadoEn = Date.now();
      const email = currentUser.email;
      // Revalidar el conjunto completo antes de liquidar para evitar cierres parciales.
      const result = await runTransaction(logsRef, logs => {
        if (!logs) return;
        const open = Object.entries(logs).filter(([, s]) => s?.tipo === 'venta-propia' && clave(s.mercado) === clave(name) && abiertas(s));
        if (open.length !== list.length) return;
        if (opening && (!logs[opening] || logs[opening].cierreMercado)) return;
        const updated = { ...logs };
        for (const [id,item] of Object.entries(logs)) {
          if (item?.tipo==='mercado-abierto' && !item.cierreMercado && clave(item.mercado)===clave(name)) {
            updated[id] = {...item,cierreMercado,cierreMercadoEn,cierreMercadoPor:email};
          }
        }
        for (const sale of list) {
          const s = logs[sale.id];
          if (!s || s.tipo !== 'venta-propia' || clave(s.mercado) !== clave(name) || !abiertas(s) || s.correccionEnCurso ||
              cobradoVenta(s) !== cobradoVenta(sale) || parteVendedora(s) !== parteVendedora(sale)) return;
          updated[sale.id] = { ...s, cierreMercado, cierreMercadoEn, cierreMercadoPor: email };
          if (parteVendedora(s) > 0) Object.assign(updated[sale.id], { entregadoA, vendedoraPagada: true, vendedoraPagadaEn: cierreMercadoEn, vendedoraPagadaPor: email });
        }
        // Una referencia de gasto puede apuntar a una venta ya corregida.
        for (const cost of Object.values(costes)) {
          const id = cost.ventaMercadoId;
          const original = logs[id];
          if (original?.tipo==='venta-propia' && original.anulada && !original.cierreMercado &&
              !original.vendedoraPagada && clave(original.mercado)===clave(name)) {
            updated[id] = {...original, cierreMercado, cierreMercadoEn, cierreMercadoPor:email};
          }
        }
        return updated;
      }, { applyLocally: false });
      if (!result.committed) throw new Error('Las ventas han cambiado. Revisa el saldo antes de cerrar.');
      toast('Mercado cerrado. Puedes consultar el cierre en esta pantalla.');
    } catch (error) { toast(error.message || 'No se pudo cerrar el mercado.', 'error'); }
    finally { cerrando = false; renderVentas(); }
  };

  async function syncPublicStock(productId, stock) {
    try {
      await update(ref(db, `productos_publicos/${productId}`), { stock: Math.max(0, Number(stock || 0)) });
    } catch (error) {
      console.warn('No se pudo sincronizar el stock público:', error);
    }
  }

  window.registrarVentaPropia = async function () {
    if (saving) return;
    if (!navigator.onLine) return toast('Necesitas conexión para registrar ventas.', 'error');
    const fueraInventario = ventaFueraInventarioActiva();
    const productId = document.getElementById('ventaPropiaProducto').value;
    const product = productos[productId];
    const customName = document.getElementById('ventaPropiaNombreLibre').value.trim();
    const quantity = Number(document.getElementById('ventaPropiaCantidad').value);
    const unitPrice = Number(document.getElementById('ventaPropiaPrecio').value);
    const sharing = $('ventaPropiaReparto').value === 'vendedora';
    const base = sharing ? Number($('ventaPropiaBase').value) : unitPrice;
    const dateValue = document.getElementById('ventaPropiaFecha').value;
    const paymentMethod = document.getElementById('ventaPropiaMetodo').value;
    const notes = document.getElementById('ventaPropiaNotas').value.trim();
    if (fueraInventario && !customName) return toast('Escribe el nombre o concepto de la venta.', 'error');
    if (!fueraInventario && !product) return toast('Selecciona un producto.', 'error');
    if (!Number.isInteger(quantity) || quantity <= 0) return toast('La cantidad no es válida.', 'error');
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return toast('El precio no es válido.', 'error');
    if ($('ventaPropiaPrecio').value.trim() === '' || !Number.isFinite(base) || base < 0 || base > unitPrice || (sharing && $('ventaPropiaBase').value.trim() === '')) return toast('Revisa el precio y tu importe: tu parte debe estar entre cero y el precio de venta.', 'error');
    if (!dateValue || !Number.isFinite(timestampFecha(dateValue))) return toast('Selecciona la fecha de la venta.', 'error');

    const button = document.getElementById('guardarVentaPropiaBtn');
    button.disabled = true;
    saving = true;
    button.textContent = 'Registrando…';
    const saleRef = push(logsRef);
    let updatedProduct = null;
    let stockChanged = false;
    try {
      if (!fueraInventario) {
        const result = await runTransaction(ref(db, `productos/${productId}`), current => {
          if (!current || Number(current.stock || 0) < quantity) return;
          return { ...current, stock: Number(current.stock || 0) - quantity, ventasMercadoPendientes: { ...(current.ventasMercadoPendientes || {}), [saleRef.key]: quantity } };
        });
        if (!result.committed) throw new Error('No hay stock suficiente para registrar esta venta.');

        stockChanged = true;
        updatedProduct = result.snapshot.val() || {};
        productos[productId] = updatedProduct;

      }

      const timestamp = timestampFecha(dateValue);
      const total = round(quantity * unitPrice);
      const own = round(quantity * base);
      const sale = {
        timestamp,
        fecha: new Date(timestamp).toLocaleString('es-ES'),
        tipo: 'venta-propia',
        productoId: fueraInventario ? '' : productId,
        productoNombre: fueraInventario ? customName : (product.nombre || 'Producto'),
        productoImagen: fueraInventario ? '' : (product.imagen || ''),
        cantidad: quantity,
        precioVentaPropia: unitPrice,
        precioyoel: base,
        precioBaseProducto: fueraInventario ? 0 : Number(product.yoel || 0),
        totalVentaPropia: own,
        totalyoel: own,
        totalCobrado: total,
        totalVendedora: round(total - own),
        reparto: sharing ? 'vendedora' : 'solo',
        mercado: mercado(),
        registradaEn: Date.now(),
        modoMercado: $('mercadoReparto').value,
        vendedoraPagada: false,
        metodoCobro: paymentMethod,
        ventaSinInventario: fueraInventario,
        porEncargo: fueraInventario,
        stockModificado: !fueraInventario,
        usuario: currentUser?.email || '',
        detalles: notes || `${fueraInventario ? 'Venta propia por encargo fuera de inventario' : 'Venta propia'} · ${metodos[paymentMethod] || paymentMethod}`
      };
      const changes = { [`logs/${saleRef.key}`]: sale };
      if (!fueraInventario) {
        changes[`productos/${productId}/ventasMercadoPendientes/${saleRef.key}`] = null;
        changes[`productos_publicos/${productId}/stock`] = updatedProduct.stock;
      }
      await update(ref(db), changes);
      stockChanged = false;
      guardarContextoMercado();
      $('ventaMercadoDialog').close();

      document.getElementById('ventaPropiaCantidad').value = 1;
      document.getElementById('ventaPropiaNotas').value = '';
      document.getElementById('ventaPropiaNombreLibre').value = '';
      document.getElementById('ventaPropiaSinInventario').checked = false;
      actualizarModoVentaPropia();
      renderProductos();
      actualizarTotal();
      toast(fueraInventario
        ? 'Venta por encargo registrada. El inventario no se ha modificado.'
        : `Venta registrada. Stock restante: ${Number(updatedProduct.stock || 0)}.`);
    } catch (error) {
      if (stockChanged) {
        try {
          await runTransaction(ref(db, `productos/${productId}`), current => {
            const pending = current?.ventasMercadoPendientes?.[saleRef.key];
            if (!pending) return;
            const markers = { ...current.ventasMercadoPendientes }; delete markers[saleRef.key];
            return { ...current, stock: Number(current.stock || 0) + pending, ventasMercadoPendientes: markers };
          });
        } catch (rollbackError) { console.error(rollbackError); toast('No se pudo restaurar el stock. Revisa el producto antes de repetir la venta.', 'error'); return; }
      }
      console.error(error);
      toast(error.message || 'No se pudo registrar la venta.', 'error');
    } finally {
      saving = false;
      button.disabled = false;
      actualizarModoVentaPropia();
    }
  };

  window.corregirVentaPropia = async function (saleId, button) {
    if (!navigator.onLine) return toast('Necesitas conexión para corregir ventas.', 'error');
    const sale = ventas.find(item => item.id === saleId);
    if (!sale || sale.anulada || sale.correccionEnCurso || !delMercado(sale)) return toast('La venta ya no está disponible.','error');
    const fueraInventario = sale.ventaSinInventario === true || !sale.productoId;
    const correctionEffect = fueraInventario
      ? 'Se anulará el ingreso. El stock no se modificará.'
      : 'El stock volverá a sumarse.';
    const aviso = sale.vendedoraPagada ? ' Ya entregaste la parte de la vendedora. Acordad su devolución.' : '';
    if (!await confirmar('¿Anular esta venta completa? '+resumenOperacion(sale)+'. '+correctionEffect+aviso,false,'Anular venta')) return;
    button.disabled = true;
    let restoredStock = false;
    let claimed = false;
    try {
      const claim = await runTransaction(ref(db, `logs/${saleId}`), current => {
        if (!current || current.anulada || current.correccionEnCurso ||
            current.cierreMercado !== sale.cierreMercado || current.vendedoraPagada !== sale.vendedoraPagada ||
            current.cantidad !== sale.cantidad || cobradoVenta(current) !== cobradoVenta(sale)) return;
        return { ...current, correccionEnCurso: true };
      });
      if (!claim.committed) throw new Error('La venta ha cambiado. Revisa el mercado antes de corregirla.');
      claimed = true;
      sale.anulada = true;
      if (!fueraInventario) {
        const result = await runTransaction(ref(db, `productos/${sale.productoId}`), current => {
          if (!current) return;
          return { ...current, stock: Number(current.stock || 0) + Number(sale.cantidad || 0), emailAgotadoEnviado: false };
        });
        if (!result.committed) throw new Error('El producto ya no existe.');
        restoredStock = true;
        const updatedProduct = result.snapshot.val() || {};
        productos[sale.productoId] = updatedProduct;
        await syncPublicStock(sale.productoId, updatedProduct.stock);
      }

      const correctionRef = push(logsRef);
      const total = importeTotalVentaPropia(sale);
      const changes = {};
      changes[`logs/${saleId}/anulada`] = true;
      changes[`logs/${saleId}/correccionEnCurso`] = null;
      changes[`logs/${saleId}/anuladaEn`] = Date.now();
      changes[`logs/${saleId}/anuladaPor`] = currentUser?.email || '';
      changes[`logs/${correctionRef.key}`] = {
        timestamp: Date.now(),
        fecha: new Date().toLocaleString('es-ES'),
        tipo: 'eliminacion-venta-propia',
        ventaOriginalId: saleId,
        productoId: sale.productoId,
        productoNombre: sale.productoNombre,
        productoImagen: sale.productoImagen || productos[sale.productoId]?.imagen || '',
        cantidad: Number(sale.cantidad || 0),
        precioVentaPropia: Number(sale.precioVentaPropia || 0),
        precioyoel: Number(sale.precioyoel ?? (Number(sale.cantidad || 0) ? total / Number(sale.cantidad || 0) : 0)),
        totalVentaPropia: total,
        totalyoel: total,
        totalCobrado: cobradoVenta(sale),
        totalVendedora: parteVendedora(sale),
        mercado: sale.mercado || '',
        ventaSinInventario: fueraInventario,
        stockModificado: !fueraInventario,
        usuario: currentUser?.email || '',
        detalles: fueraInventario
          ? 'Corrección de venta propia fuera de inventario; ingreso anulado sin modificar stock'
          : 'Corrección de venta propia; stock devuelto'
      };
      if (INVENTARIO_CONFIG.USER_EMAILS.includes(sale.cuentaVendedora)) {
        changes['estadisticasVendedora/'+sale.cuentaVendedora.replaceAll('.',',')+'/'+correctionRef.key] =
          {timestamp: Date.now(), unidades: -sale.cantidad, parte: -parteVendedora(sale)};
      }
      await update(ref(db), changes);
      renderProductos();
      renderVentas();
      toast(fueraInventario
        ? 'Venta corregida. El ingreso se ha anulado sin modificar el stock.'
        : 'Venta corregida y stock restaurado.');
    } catch (error) {
      if (claimed) {
        try {
          if (restoredStock) {
            const reverted = await runTransaction(ref(db, `productos/${sale.productoId}`), current => {
              if (!current) return;
              return { ...current, stock: Number(current.stock || 0) - Number(sale.cantidad || 0) };
            });
            if (!reverted.committed) throw new Error('No se pudo revertir el stock');
            await syncPublicStock(sale.productoId, reverted.snapshot.val().stock);
          }
          await update(ref(db, `logs/${saleId}`), { correccionEnCurso: null });
        } catch (rollbackError) { console.error(rollbackError); toast('Corrección incompleta. Revisa el stock antes de repetirla.', 'error'); return; }
      }
      sale.anulada = false;
      button.disabled = false;
      console.error(error);
      toast(error.message || 'No se pudo corregir la venta.', 'error');
    }
  };

  function startListeners() {
    if (listenersStarted) return;
    listenersStarted = true;
    onValue(productosRef, snapshot => {
      productos = snapshot.val() || {};
      renderProductos();
    });
    onValue(ref(db,'gastos'), snapshot => {costes=snapshot.val() || {}; compararMercados();});
    onValue(logsRef, snapshot => {
      try {
        const datos = snapshot.val() || {};
        ventas = Object.entries(datos)
          .filter(([, log]) => log?.tipo === 'venta-propia')
          .map(([id, log]) => ({ id, ...(log || {}) }))
          .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
        sincronizarMercados(datos);
        $('ventasPropiasApp').classList.remove('hidden');
        $('ventasPropiasStatus').classList.add('hidden');
        $('reintentarVentas').hidden = true;
      } catch (error) {
        console.error('Error al recuperar mercados',error);
        $('ventasPropiasStatus').className='page-status error';
        $('ventasPropiasStatus').textContent='No se pudo mostrar el saldo del mercado. Vuelve a cargar los datos.';
        $('reintentarVentas').hidden = false;
      }
    }, () => {
      $('reintentarVentas').hidden = false;
      $('ventasPropiasStatus').className='page-status error';
      $('ventasPropiasStatus').textContent='No se pudieron cargar los mercados. Comprueba tu conexión y tu cuenta de administrador.';
    });
  }

  document.getElementById('buscarProductoVentaPropia').addEventListener('input', renderProductos);
  document.getElementById('ventaPropiaCantidad').addEventListener('input', actualizarTotal);
  document.getElementById('ventaPropiaPrecio').addEventListener('input', actualizarTotal);
  for (const [id, other] of [['mercadoSoloStock','soloVendidosMercado'],['soloVendidosMercado','mercadoSoloStock']]) {
    $(id).onchange = () => {
      if ($(id).checked) $(other).checked = false;
      renderProductos();
    };
  }
  $('ventaPropiaBase').addEventListener('input', actualizarTotal);
  $('ventaPropiaReparto').addEventListener('change', actualizarTotal);
  $('ventaPropiaFecha').value = localYmd();
  actualizarTotal();
  actualizarModoVentaPropia();

  paso = 'comprobación de sesión';
  onAuthStateChanged(auth, user => {
    try {
      prepararSesion(user);
    } catch (error) { fallo(error); }
  }, fallo);

  function prepararSesion(user) {
    paso = 'preferencias de usuario';
    const status = document.getElementById('ventasPropiasStatus');
    if (!user || !ADMIN_EMAILS.includes(user.email || '')) {
      document.body.classList.remove('auth-nav-visible');
      status.className = 'page-status error';
      status.textContent = 'Comprobando sesión…';
      window.INVENTARIO_BOOT.redirectToLogin();
      return;
    }
    currentUser = user;
    favoritos = Negocio.favoritos(user);
    $('favMarket').onchange = renderProductos;
    $('largeCards').onchange = () => $('ventaPropiaProductosGrid').classList.toggle('large',$('largeCards').checked);
    $('largeCards').checked = new URLSearchParams(location.search).get('modo')==='mercado';
    $('largeCards').onchange();
    $('costDate').value = localYmd();

    document.body.classList.add('es-admin');
    document.body.classList.add('auth-nav-visible');
    status.textContent='Recuperando mercados y saldos…';
    paso = 'lectura de mercados';
    startListeners();
  }
  }
  iniciar().catch(fallo);
})();
