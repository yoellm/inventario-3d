(async function () {
  const [firebaseApp, firebaseDatabase, firebaseAuth] = await window.INVENTARIO_BOOT.loadFirebase();
  const { initializeApp } = firebaseApp;
  const { getDatabase, ref, onValue, push, update, runTransaction } = firebaseDatabase;
  const { getAuth, onAuthStateChanged } = firebaseAuth;
  const { firebaseConfig, ADMIN_EMAILS } = window.INVENTARIO_CONFIG;

  const app = initializeApp(firebaseConfig);
  const db = getDatabase(app);
  const auth = getAuth(app);
  const productosRef = ref(db, 'productos');
  const logsRef = ref(db, 'logs');

  let productos = {};
  let ventas = [];
  let currentUser = null;
  let listenersStarted = false;
  let saving = false;
  const round = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const $ = id => document.getElementById(id);

  function confirmar(message) {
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

  function mercadoSessionKey() {
    return `mundo-azul-mercado:${currentUser?.uid || currentUser?.email}:${localYmd()}`;
  }

  function guardarContextoMercado() {
    if (!currentUser) return;
    try {
      sessionStorage.setItem(mercadoSessionKey(), JSON.stringify({
        nombre: $('ventaPropiaMercado').value.trim(), reparto: $('mercadoReparto').value
      }));
    } catch { /* Selling remains available when browser storage is disabled. */ }
  }

  function recuperarContextoMercado() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(mercadoSessionKey()) || 'null');
      if (!saved) return;
      $('ventaPropiaMercado').value = typeof saved.nombre === 'string' ? saved.nombre.slice(0, 100) : '';
      $('mercadoReparto').value = saved.reparto === 'vendedora' ? 'vendedora' : 'solo';
    } catch { /* Ignore incomplete stored preferences. */ }
  }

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

  function renderProductos() {
    const selectedInput = document.getElementById('ventaPropiaProducto');
    const selected = selectedInput.value;
    const search = normalizar(document.getElementById('buscarProductoVentaPropia').value);
    if (selected && !productos[selected]) selectedInput.value = '';

    const entries = Object.entries(productos)
      .filter(([, product]) => String(product?.nombre || '').trim())
      .filter(([id, product]) => !search || search.split(/\s+/).every(term => normalizar(`${product.nombre} ${id} ${product.codigo || ''} ${product.referencia || ''}`).includes(term)))
      .filter(([, product]) => !$('mercadoSoloStock').checked || Number(product.stock || 0) > 0)
      .sort((a, b) => String(a[1].nombre).localeCompare(String(b[1].nombre), 'es', { sensitivity: 'base' }));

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
      card.append(imageWrap, info, availability);
      return card;
    });

    $('mercadoProductCount').textContent = `${cards.length} productos`;
    document.getElementById('ventaPropiaProductosGrid').replaceChildren(...cards);
    document.getElementById('ventaPropiaProductosEmpty').classList.toggle('hidden', cards.length > 0);
    actualizarProductoSeleccionado();
  }

  const mercado = () => $('ventaPropiaMercado').value.trim();
  const clave = nombre => (nombre || '').trim().toLocaleLowerCase('es');
  const abiertas = sale => !sale.anulada && !sale.cierreMercado && !sale.vendedoraPagada;
  const delMercado = sale => clave(sale.mercado) === clave(mercado());
  const sumar = (list, fn) => round(list.reduce((sum, item) => sum + fn(item), 0));
  let cerrando = false;

  function renderVentas() {
    const actuales = ventas.filter(delMercado);
    const active = actuales.filter(abiertas);
    const pending = sumar(active, parteVendedora);
    $('tituloMercado').textContent = 'Saldo abierto · ' + (mercado() || 'Sin mercado');
    $('ventasPropiasIngresos').textContent = money.format(sumar(active, importeTotalVentaPropia));
    $('ventasPropiasCobrado').textContent = money.format(sumar(active, cobradoVenta));
    $('ventasPropiasPendiente').textContent = money.format(pending);
    $('ventasPropiasUnidades').textContent = sumar(active, sale => Number(sale.cantidad || 0));
    $('cerrarMercado').disabled = cerrando || !active.length;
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
    if (cerrando || !list.length) return;
    const amount = sumar(list, parteVendedora);
    const payment = amount > 0 ? ' Confirma que ya has entregado ' + money.format(amount) + ' a la vendedora.' : '';
    if (!await confirmar('¿Cerrar «' + (name || 'Sin mercado') + '» con ' + list.length + ' ventas? Para ti quedan ' + money.format(sumar(list, importeTotalVentaPropia)) + '.' + payment + ' Los contadores volverán a cero y se conservarán las ventas.')) return;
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
        const updated = { ...logs };
        for (const sale of list) {
          const s = logs[sale.id];
          if (!s || s.tipo !== 'venta-propia' || clave(s.mercado) !== clave(name) || !abiertas(s) || s.correccionEnCurso ||
              cobradoVenta(s) !== cobradoVenta(sale) || parteVendedora(s) !== parteVendedora(sale)) return;
          updated[sale.id] = { ...s, cierreMercado, cierreMercadoEn, cierreMercadoPor: email };
          if (parteVendedora(s) > 0) Object.assign(updated[sale.id], { vendedoraPagada: true, vendedoraPagadaEn: cierreMercadoEn, vendedoraPagadaPor: email });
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
        mercado: $('ventaPropiaMercado').value.trim(),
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
    if (!sale || sale.anulada) return;
    const fueraInventario = sale.ventaSinInventario === true || !sale.productoId;
    const correctionEffect = fueraInventario
      ? 'Se anulará el ingreso. El stock no se modificará.'
      : 'El stock volverá a sumarse.';
    if (!await confirmar(`¿Corregir la venta de ${sale.cantidad} unidad(es) de "${sale.productoNombre}"? ${correctionEffect}${sale.vendedoraPagada ? " Ya entregaste la parte de la vendedora: acordad su devolución." : ""}`)) return;
    button.disabled = true;
    let restoredStock = false;
    let claimed = false;
    try {
      const claim = await runTransaction(ref(db, `logs/${saleId}`), current => {
        if (!current || current.anulada || current.correccionEnCurso) return;
        return { ...current, correccionEnCurso: true };
      });
      if (!claim.committed) throw new Error('Esta venta ya está corregida o se está corrigiendo.');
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
    onValue(logsRef, snapshot => {
      ventas = Object.entries(snapshot.val() || {})
        .filter(([, log]) => log?.tipo === 'venta-propia')
        .map(([id, log]) => ({ id, ...(log || {}) }))
        .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
      $('mercadosDisponibles').replaceChildren(...Array.from(new Set(ventas.map(s => s.mercado).filter(Boolean)), name => new Option(name, name)));
      renderVentas();
    });
  }

  document.getElementById('buscarProductoVentaPropia').addEventListener('input', renderProductos);
  document.getElementById('ventaPropiaCantidad').addEventListener('input', actualizarTotal);
  document.getElementById('ventaPropiaPrecio').addEventListener('input', actualizarTotal);
  $('mercadoSoloStock').addEventListener('change', renderProductos);
  $('mercadoReparto').addEventListener('change', () => { guardarContextoMercado(); renderProductos(); });
  $('ventaPropiaMercado').addEventListener('input', () => { guardarContextoMercado(); $('periodoMercado').value = ''; renderVentas(); });
  $('ventaPropiaBase').addEventListener('input', actualizarTotal);
  $('ventaPropiaReparto').addEventListener('change', actualizarTotal);
  $('ventaPropiaFecha').value = localYmd();
  actualizarTotal();
  actualizarModoVentaPropia();

  onAuthStateChanged(auth, user => {
    const status = document.getElementById('ventasPropiasStatus');
    if (!user || !ADMIN_EMAILS.includes(user.email || '')) {
      document.body.classList.remove('auth-nav-visible');
      status.className = 'page-status error';
      status.textContent = 'Comprobando sesión…';
      window.INVENTARIO_BOOT.redirectToLogin();
      return;
    }
    currentUser = user;
    recuperarContextoMercado();
    document.body.classList.add('es-admin');
    document.body.classList.add('auth-nav-visible');
    status.classList.add('hidden');
    document.getElementById('ventasPropiasApp').classList.remove('hidden');
    startListeners();
  });
})().catch(window.INVENTARIO_BOOT.showBootError);
