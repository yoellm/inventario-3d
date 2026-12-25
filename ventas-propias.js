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
  window.entregarParteVendedora = async saleId => {
    if (!navigator.onLine) return toast('Necesitas conexión para registrar la entrega.', 'error');
    const sale = ventas.find(item => item.id === saleId);
    if (!sale || sale.anulada || sale.vendedoraPagada || parteVendedora(sale) <= 0) return;
    if (!await confirmar(`¿Confirmas que has entregado ${money.format(parteVendedora(sale))} a la vendedora por ${sale.productoNombre}?`)) return;
    try {
      const result = await runTransaction(ref(db, `logs/${saleId}`), current => {
        if (!current || current.anulada || current.correccionEnCurso || current.vendedoraPagada) return;
        return { ...current, vendedoraPagada: true, vendedoraPagadaEn: Date.now(), vendedoraPagadaPor: currentUser.email };
      });
      if (!result.committed) throw new Error('Esta venta ya se ha actualizado. Revisa el historial.');
      toast('Entrega registrada.');
    } catch (error) { toast(error.message || 'No se pudo registrar la entrega.', 'error'); }
  };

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

  function fechaLog(log) {
    return localYmd(Number(log?.timestamp || Date.now()));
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

  function createProductCell(sale) {
    const cell = document.createElement('td');
    const wrap = document.createElement('div');
    wrap.className = 'direct-sale-product-cell';
    const imageWrap = document.createElement('span');
    imageWrap.className = 'direct-sale-history-image';
    const fallback = document.createElement('span');
    fallback.textContent = String(sale.productoNombre || '?').trim().charAt(0).toUpperCase() || '?';
    imageWrap.appendChild(fallback);
    const imageUrl = sale.productoImagen || productos[sale.productoId]?.imagen || '';
    if (imageUrl) {
      const image = document.createElement('img');
      image.src = imageUrl;
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('load', () => fallback.classList.add('hidden'));
      image.addEventListener('error', () => image.remove());
      imageWrap.appendChild(image);
    }
    const name = document.createElement('span');
    name.textContent = sale.productoNombre || 'Producto';
    wrap.append(imageWrap, name);
    if (sale.ventaSinInventario) {
      const badge = document.createElement('span');
      badge.className = 'direct-sale-custom-badge';
      badge.textContent = 'Fuera de inventario';
      wrap.appendChild(badge);
    }
    cell.appendChild(wrap);
    return cell;
  }

  function ventasFiltradas() {
    const search = normalizar(document.getElementById('buscarVentaPropia').value);
    const market = normalizar($('filtrarMercado').value);
    const from = document.getElementById('ventasPropiasDesde').value;
    const to = document.getElementById('ventasPropiasHasta').value;
    return ventas.filter(sale => {
      const date = fechaLog(sale);
      return (!market || normalizar(sale.mercado).includes(market)) && (!search || normalizar(sale.productoNombre).includes(search)) && (!from || date >= from) && (!to || date <= to);
    });
  }

  function createCell(text, className = '') {
    const cell = document.createElement('td');
    cell.textContent = text;
    if (className) cell.className = className;
    return cell;
  }

  function renderVentas() {
    const list = ventasFiltradas();
    const body = document.getElementById('ventasPropiasTabla');
    const rows = list.map(sale => {
      const row = document.createElement('tr');
      if (sale.anulada) row.className = 'direct-sale-cancelled';
      const date = new Date(Number(sale.timestamp || Date.now())).toLocaleDateString('es-ES');
      const quantity = Math.max(0, Number(sale.cantidad || 0));
      const total = importeTotalVentaPropia(sale);
      const unitPrice = Number(sale.precioVentaPropia ?? (quantity ? total / quantity : 0));
      const statusCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `direct-sale-status ${sale.anulada ? 'cancelled' : 'active'}`;
      badge.textContent = sale.anulada ? 'Corregida' : 'Registrada';
      statusCell.appendChild(badge);
      const action = document.createElement('td');
      if (!sale.anulada) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'material-outlined direct-sale-undo';
        button.textContent = 'Corregir';
        button.addEventListener('click', () => window.corregirVentaPropia(sale.id, button));
        action.appendChild(button);
      } else {
        action.textContent = '—';
      }
      row.append(
        createCell(date),
        createProductCell(sale),
        createCell(quantity),
        createCell(money.format(unitPrice)),
        createCell(money.format(cobradoVenta(sale)), 'direct-sale-money'),
        createCell(money.format(total)),
        createCell(money.format(parteVendedora(sale))),
        createCell(sale.mercado || 'Sin mercado'),
        (() => {
          const cell = createCell(sale.anulada ? (sale.vendedoraPagada ? 'Revisar devolución' : 'Anulada') : sale.vendedoraPagada ? 'Entregado' : parteVendedora(sale) > 0 ? 'Pendiente' : 'Sin reparto');
          if (!sale.anulada && !sale.vendedoraPagada && parteVendedora(sale) > 0) {
            const pay = document.createElement('button'); pay.type = 'button'; pay.textContent = 'Marcar entregado';
            pay.addEventListener('click', () => entregarParteVendedora(sale.id)); cell.appendChild(pay);
          }
          return cell;
        })(),
        createCell(metodos[sale.metodoCobro] || sale.metodoCobro || '—'),
        statusCell,
        action
      );
      const labels = ['Fecha', 'Producto', 'Cantidad', 'Precio unidad', 'Cobrado', 'Para ti', 'Vendedora', 'Mercado', 'Entrega', 'Cobro', 'Estado', 'Acción'];
      [...row.cells].forEach((cell, index) => cell.dataset.label = labels[index]);
      return row;
    });
    body.replaceChildren(...rows);
    document.getElementById('ventasPropiasTableWrap').classList.toggle('hidden', list.length === 0);
    document.getElementById('ventasPropiasEmpty').classList.toggle('hidden', list.length > 0);
    $('ventasPropiasEmpty').querySelector('h2').textContent = ventas.length ? 'No hay ventas con estos filtros' : 'Todavía no hay ventas propias';

    const active = list.filter(sale => !sale.anulada);
    document.getElementById('ventasPropiasIngresos').textContent = money.format(active.reduce((sum, sale) => sum + importeTotalVentaPropia(sale), 0));
    $('ventasPropiasCobrado').textContent = money.format(active.reduce((sum, sale) => sum + cobradoVenta(sale), 0));
    $('ventasPropiasVendedora').textContent = money.format(active.reduce((sum, sale) => sum + parteVendedora(sale), 0));
    $('ventasPropiasPendiente').textContent = money.format(active.filter(sale => !sale.vendedoraPagada).reduce((sum, sale) => sum + parteVendedora(sale), 0));
    document.getElementById('ventasPropiasUnidades').textContent = active.reduce((sum, sale) => sum + Number(sale.cantidad || 0), 0);
    document.getElementById('ventasPropiasOperaciones').textContent = active.length;
  }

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

  window.limpiarFiltrosVentasPropias = function () {
    document.getElementById('buscarVentaPropia').value = '';
    $('filtrarMercado').value = '';
    document.getElementById('ventasPropiasDesde').value = `${new Date().getFullYear()}-01-01`;
    document.getElementById('ventasPropiasHasta').value = localYmd();
    renderVentas();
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
      renderVentas();
    });
  }

  document.getElementById('buscarProductoVentaPropia').addEventListener('input', renderProductos);
  document.getElementById('ventaPropiaCantidad').addEventListener('input', actualizarTotal);
  document.getElementById('ventaPropiaPrecio').addEventListener('input', actualizarTotal);
  $('mercadoSoloStock').addEventListener('change', renderProductos);
  $('mercadoReparto').addEventListener('change', () => { guardarContextoMercado(); renderProductos(); });
  $('ventaPropiaMercado').addEventListener('input', guardarContextoMercado);
  $('ventaPropiaBase').addEventListener('input', actualizarTotal);
  $('ventaPropiaReparto').addEventListener('change', actualizarTotal);
  ['buscarVentaPropia', 'filtrarMercado', 'ventasPropiasDesde', 'ventasPropiasHasta'].forEach(id => {
    document.getElementById(id).addEventListener(['buscarVentaPropia', 'filtrarMercado'].includes(id) ? 'input' : 'change', renderVentas);
  });

  document.getElementById('ventaPropiaFecha').value = localYmd();
  document.getElementById('ventasPropiasDesde').value = `${new Date().getFullYear()}-01-01`;
  document.getElementById('ventasPropiasHasta').value = localYmd();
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
