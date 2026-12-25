(async function () {
  const [firebaseApp, firebaseDatabase, firebaseAuth, firebaseStorage] = await window.INVENTARIO_BOOT.loadFirebase();
  const { initializeApp, deleteApp } = firebaseApp;
  const { getDatabase, ref, get, onValue, push, set, update, runTransaction } = firebaseDatabase;
  const { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut } = firebaseAuth;
  const { getStorage, ref: storageRef, uploadBytes, getDownloadURL } = firebaseStorage;
  const { firebaseConfig, ADMIN_EMAILS } = window.INVENTARIO_CONFIG;

  const primaryApp = initializeApp(firebaseConfig);
  const db = getDatabase(primaryApp);
  const auth = getAuth(primaryApp);
  const storage = getStorage(primaryApp);
  const productsRef = ref(db, 'productos');
  const productConfigsRef = ref(db, 'dev3dProductos');
  const sellersRef = ref(db, 'dev3dVendedores');
  const salesRef = ref(db, 'dev3dVentas');
  const settlementsRef = ref(db, 'dev3dLiquidaciones');
  const movementsRef = ref(db, 'dev3dMovimientos');
  const adminEmails = new Set(ADMIN_EMAILS.map(email => String(email).toLowerCase()));
  const money = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
  const paymentNames = { efectivo: 'Efectivo', bizum: 'Bizum', tarjeta: 'Tarjeta', transferencia: 'Transferencia', otro: 'Otro' };

  let currentUser = null;
  let currentProfile = null;
  let isAdmin = false;
  let products = {};
  let productConfigs = {};
  let ownPrices = {};
  let ownSales = {};
  let ownSettlements = {};
  let sellers = {};
  let allSales = {};
  let allSettlements = {};
  let selectedAdminSeller = '';
  let selectedPriceProduct = '';
  let managedProductId = '';
  let modalAction = null;
  let unsubscribe = [];

  function normalize(value = '') {
    return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function toast(message, type = '') {
    const element = document.getElementById('toast');
    element.textContent = message;
    element.className = `toast show ${type}`.trim();
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => element.classList.remove('show'), 3600);
  }

  function showView(viewId) {
    const target = document.getElementById(viewId);
    if (!target || (viewId === 'teamView' && !isAdmin)) return;
    document.querySelectorAll('.app-view').forEach(view => {
      const active = view.id === viewId;
      view.classList.toggle('hidden', !active);
      view.classList.toggle('active', active);
    });
    document.querySelectorAll('[data-view-target]').forEach(button => button.classList.toggle('active', button.dataset.viewTarget === viewId));
    if (viewId === 'statisticsView') renderStatistics();
    if (viewId === 'inventoryView') renderInventoryManager();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function allSalesFlat() {
    if (!isAdmin) return salesList(ownSales).map(sale => ({ ...sale, ownerUid: currentUser?.uid || '' }));
    return Object.entries(allSales || {}).flatMap(([uid, values]) => salesList(values).map(sale => ({ ...sale, ownerUid: uid })));
  }

  function isPermissionError(error) {
    return String(error?.code || '').includes('permission-denied') || String(error?.message || '').toLowerCase().includes('permission_denied');
  }

  function showDataAccessError(error) {
    console.error('No se pudo acceder a los datos de DEV3D:', error);
    const notice = document.getElementById('accessNotice');
    if (notice && isPermissionError(error)) notice.classList.remove('hidden');
    else toast(error?.message || 'No se pudieron cargar los datos.', 'error');
  }

  function listen(reference, callback) {
    unsubscribe.push(onValue(reference, callback, showDataAccessError));
  }

  function profileName(uid) {
    if (uid === currentUser?.uid && currentProfile?.nombre) return currentProfile.nombre;
    return sellers[uid]?.nombre || sellers[uid]?.email || 'Vendedor';
  }

  function productBasePrice(productId, product) {
    const value = productConfigs[productId]?.precioBase;
    return Math.max(0, Number(value ?? product?.yoel ?? 0));
  }

  function productDefaultPrice(productId, product) {
    const value = productConfigs[productId]?.precioPredeterminado;
    return Math.max(0, Number(value ?? product?.laura ?? 0));
  }

  function salePrice(productId, product) {
    const stored = ownPrices[productId];
    const value = stored && typeof stored === 'object' ? stored.precio : stored;
    return Number(value ?? productDefaultPrice(productId, product));
  }

  function salesList(source = ownSales) {
    return Object.entries(source || {})
      .map(([id, sale]) => ({ id, ...(sale || {}) }))
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
  }

  function pendingSummary(source = ownSales) {
    return Object.values(source || {}).reduce((total, sale) => {
      if (!sale || sale.anulada === true || sale.liquidada === true) return total;
      total.units += Number(sale.cantidad || 0);
      total.revenue += Number(sale.totalCobrado || 0);
      total.company += Number(sale.totalBase || 0);
      total.profit += Number(sale.gananciaVendedor || 0);
      return total;
    }, { units: 0, revenue: 0, company: 0, profit: 0 });
  }

  function setConnectionState() {
    const online = navigator.onLine;
    const badge = document.getElementById('connectionBadge');
    badge.textContent = online ? 'En línea' : 'Sin conexión';
    badge.className = `connection ${online ? 'online' : 'offline'}`;
    renderProducts();
  }

  function productImage(product, className) {
    const wrap = document.createElement('span');
    wrap.className = className;
    const fallback = document.createElement('span');
    fallback.className = 'fallback';
    fallback.textContent = String(product?.nombre || '?').trim().charAt(0).toUpperCase() || '?';
    wrap.appendChild(fallback);
    if (product?.imagen) {
      const image = document.createElement('img');
      image.src = product.imagen;
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('load', () => fallback.classList.add('hidden'));
      image.addEventListener('error', () => image.remove());
      wrap.appendChild(image);
    }
    return wrap;
  }

  function publicProductData(product) {
    return {
      nombre: String(product?.nombre || ''),
      laura: Math.max(0, Number(product?.laura || 0)),
      stock: Math.max(0, Number(product?.stock || 0)),
      imagen: String(product?.imagen || ''),
      porEncargo: product?.porEncargo === true
    };
  }

  async function uploadProductImage(file, productName) {
    if (!file) return '';
    if (!file.type?.startsWith('image/')) throw new Error('El archivo seleccionado no es una imagen.');
    if (file.size >= 8 * 1024 * 1024) throw new Error('La imagen debe ocupar menos de 8 MB.');
    const safeName = String(productName || 'producto').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase();
    const fileRef = storageRef(storage, `productos/${Date.now()}_${safeName}`);
    await uploadBytes(fileRef, file, { contentType: file.type });
    return getDownloadURL(fileRef);
  }

  async function recordMovement(type, productId, productName, details = {}) {
    if (!isAdmin) return;
    await set(push(movementsRef), {
      tipo: type,
      productoId: productId || '',
      productoNombre: productName || '',
      timestamp: Date.now(),
      usuario: currentUser?.email || '',
      ...details
    }).catch(error => console.warn('No se pudo registrar el movimiento:', error));
  }

  function inventorySummary() {
    return Object.values(products || {}).reduce((summary, product) => {
      if (!product || !String(product.nombre || '').trim()) return summary;
      const stock = Math.max(0, Number(product.stock || 0));
      summary.products += 1;
      summary.stock += stock;
      if (stock === 0) summary.out += 1;
      else if (stock <= 2) summary.low += 1;
      return summary;
    }, { products: 0, stock: 0, low: 0, out: 0 });
  }

  function renderManagementOverview() {
    const summary = inventorySummary();
    ['overviewProducts', 'inventoryProducts'].forEach(id => { document.getElementById(id).textContent = summary.products; });
    ['overviewStock', 'inventoryStock'].forEach(id => { document.getElementById(id).textContent = summary.stock; });
    ['overviewLowStock', 'inventoryLow'].forEach(id => { document.getElementById(id).textContent = summary.low; });
    ['overviewOutStock', 'inventoryOut'].forEach(id => { document.getElementById(id).textContent = summary.out; });
  }

  function inventoryState(stock) {
    if (stock <= 0) return { label: 'Agotado', className: 'cancelled' };
    if (stock <= 2) return { label: 'Stock bajo', className: 'warning' };
    return { label: 'Disponible', className: 'active' };
  }

  function renderInventoryManager() {
    if (!currentUser) return;
    renderManagementOverview();
    const search = normalize(document.getElementById('inventorySearch').value);
    const filter = document.getElementById('inventoryFilter').value;
    const order = document.getElementById('inventoryOrder').value;
    const entries = Object.entries(products || {}).filter(([, product]) => {
      if (!product || !String(product.nombre || '').trim() || (search && !normalize(product.nombre).includes(search))) return false;
      const stock = Math.max(0, Number(product.stock || 0));
      if (filter === 'disponibles') return stock > 0;
      if (filter === 'bajo') return stock > 0 && stock <= 2;
      if (filter === 'agotados') return stock === 0;
      if (filter === 'encargo') return product.porEncargo === true;
      return true;
    });
    entries.sort((a, b) => {
      if (order === 'stock-asc') return Number(a[1].stock || 0) - Number(b[1].stock || 0);
      if (order === 'stock-desc') return Number(b[1].stock || 0) - Number(a[1].stock || 0);
      if (order === 'precio-asc') return productBasePrice(a[0], a[1]) - productBasePrice(b[0], b[1]);
      if (order === 'precio-desc') return productBasePrice(b[0], b[1]) - productBasePrice(a[0], a[1]);
      return String(a[1].nombre || '').localeCompare(String(b[1].nombre || ''), 'es', { sensitivity: 'base' });
    });
    const rows = entries.map(([id, product]) => {
      const stock = Math.max(0, Number(product.stock || 0));
      const row = document.createElement('tr');
      const productCell = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'table-product';
      wrap.append(productImage(product, 'table-product-image'));
      const name = document.createElement('span');
      name.textContent = product.nombre;
      wrap.appendChild(name);
      productCell.appendChild(wrap);
      const stateCell = document.createElement('td');
      const stateData = inventoryState(stock);
      const state = document.createElement('span');
      state.className = `state-badge ${stateData.className}`;
      state.textContent = stateData.label;
      stateCell.appendChild(state);
      row.append(
        productCell,
        stateCell,
        createCell(stock),
        createCell(Math.max(0, Number(product.proximo || 0))),
        createCell(money.format(productBasePrice(id, product))),
        createCell(money.format(productDefaultPrice(id, product))),
        createCell(product.porEncargo ? 'Por encargo' : 'Stock')
      );
      if (isAdmin) {
        const action = document.createElement('td');
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'secondary table-action';
        edit.textContent = 'Editar';
        edit.addEventListener('click', () => openProductModal(id));
        action.appendChild(edit);
        row.appendChild(action);
      }
      return row;
    });
    document.getElementById('inventoryTable').replaceChildren(...rows);
    document.getElementById('inventoryTableWrap').classList.toggle('hidden', rows.length === 0);
    document.getElementById('inventoryEmpty').classList.toggle('hidden', rows.length > 0);
  }

  function openProductModal(productId = '') {
    if (!isAdmin) return toast('Solo un administrador puede crear o editar productos.', 'error');
    managedProductId = productId;
    const product = productId ? products[productId] : null;
    document.getElementById('productModalTitle').textContent = product ? 'Editar producto' : 'Nuevo producto';
    document.getElementById('manageProductName').value = product?.nombre || '';
    document.getElementById('manageProductStock').value = Math.max(0, Number(product?.stock || 0));
    document.getElementById('manageProductUpcoming').value = Math.max(0, Number(product?.proximo || 0));
    document.getElementById('manageProductBase').value = product ? productBasePrice(productId, product).toFixed(2) : '0.00';
    document.getElementById('manageProductDefault').value = product ? productDefaultPrice(productId, product).toFixed(2) : '0.00';
    document.getElementById('manageProductOrder').checked = product?.porEncargo === true;
    document.getElementById('manageProductImage').value = '';
    document.getElementById('manageProductImageHelp').textContent = product?.imagen ? 'Ya tiene fotografía. Elige otra solo si quieres sustituirla.' : 'Opcional. Puedes añadirla también más tarde.';
    document.getElementById('saveProductButton').textContent = product ? 'Guardar cambios' : 'Crear producto';
    document.getElementById('productModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('manageProductName').focus(), 0);
  }

  function closeProductModal() {
    managedProductId = '';
    document.getElementById('productModal').classList.add('hidden');
  }

  async function saveManagedProduct() {
    if (!isAdmin) throw new Error('Solo un administrador puede gestionar productos.');
    const wasEditing = Boolean(managedProductId);
    const name = document.getElementById('manageProductName').value.trim();
    const stock = Math.max(0, Math.floor(Number(document.getElementById('manageProductStock').value || 0)));
    const upcoming = Math.max(0, Math.floor(Number(document.getElementById('manageProductUpcoming').value || 0)));
    const basePrice = Math.max(0, Number(document.getElementById('manageProductBase').value || 0));
    const defaultPrice = Math.max(0, Number(document.getElementById('manageProductDefault').value || 0));
    if (!name) throw new Error('El nombre del producto es obligatorio.');
    if (![stock, upcoming, basePrice, defaultPrice].every(Number.isFinite)) throw new Error('Revisa las cantidades y los precios.');
    if (defaultPrice < basePrice) throw new Error('El precio predeterminado no puede ser inferior al precio base de DEV3D.');
    if (Object.entries(products).some(([id, product]) => id !== managedProductId && normalize(product?.nombre) === normalize(name))) throw new Error('Ya existe un producto con ese nombre.');
    const button = document.getElementById('saveProductButton');
    button.disabled = true;
    button.textContent = 'Guardando…';
    try {
      const current = managedProductId ? products[managedProductId] : null;
      const file = document.getElementById('manageProductImage').files[0];
      const image = file ? await uploadProductImage(file, name) : String(current?.imagen || '');
      const editable = { nombre: name, stock, proximo: upcoming, porEncargo: document.getElementById('manageProductOrder').checked, imagen: image };
      const dev3dConfig = { precioBase: basePrice, precioPredeterminado: defaultPrice, actualizadoEn: Date.now(), actualizadoPor: currentUser.email || '' };
      let productId = managedProductId;
      if (productId) {
        const beforeStock = Math.max(0, Number(current?.stock || 0));
        const complete = { ...current, ...editable };
        const updates = { [`dev3dProductos/${productId}`]: dev3dConfig, [`productos_publicos/${productId}`]: publicProductData(complete) };
        Object.entries(editable).forEach(([key, value]) => { updates[`productos/${productId}/${key}`] = value; });
        await update(ref(db), updates);
        await recordMovement('producto-editado', productId, name, { stockAnterior: beforeStock, stockNuevo: stock });
      } else {
        const complete = { ...editable, yoel: 0, laura: 0, vendidos: 0, reservados: 0, vyoel: 0, vLaura: 0, reservasDetalle: [], emailAgotadoEnviado: false, ocultoIndex: false, historialNovedades: {} };
        const createdRef = push(productsRef);
        productId = createdRef.key;
        await update(ref(db), { [`productos/${productId}`]: complete, [`productos_publicos/${productId}`]: publicProductData(complete), [`dev3dProductos/${productId}`]: dev3dConfig });
        await recordMovement('producto-creado', productId, name, { stockNuevo: stock });
      }
      closeProductModal();
      toast(wasEditing ? 'Producto actualizado.' : 'Producto creado.');
    } finally {
      button.disabled = false;
      button.textContent = wasEditing ? 'Guardar cambios' : 'Crear producto';
    }
  }

  function pendingSoldByProduct() {
    return Object.values(ownSales).reduce((totals, sale) => {
      if (sale?.anulada || sale?.liquidada || !sale?.productoId) return totals;
      totals[sale.productoId] = Number(totals[sale.productoId] || 0) + Number(sale.cantidad || 0);
      return totals;
    }, {});
  }

  function renderProducts() {
    const grid = document.getElementById('productGrid');
    if (!grid || !currentUser) return;
    const search = normalize(document.getElementById('productSearch').value);
    const sold = pendingSoldByProduct();
    const entries = Object.entries(products)
      .filter(([, product]) => String(product?.nombre || '').trim())
      .filter(([, product]) => !search || normalize(product.nombre).includes(search))
      .sort((a, b) => String(a[1].nombre).localeCompare(String(b[1].nombre), 'es', { sensitivity: 'base' }));

    const cards = entries.map(([id, product]) => {
      const stock = Math.max(0, Number(product.stock || 0));
      const basePrice = productBasePrice(id, product);
      const ownPrice = salePrice(id, product);
      const validPrice = ownPrice >= basePrice && ownPrice > 0;
      const card = document.createElement('article');
      card.className = `product-card${stock <= 0 ? ' sold-out' : ''}`;
      card.appendChild(productImage(product, 'product-image'));

      const info = document.createElement('div');
      info.className = 'product-info';
      const title = document.createElement('h3');
      title.textContent = product.nombre;
      const priceRow = document.createElement('div');
      priceRow.className = 'product-price-row';
      const price = document.createElement('span');
      price.className = 'product-price';
      price.textContent = validPrice ? money.format(ownPrice) : 'Configura tu precio';
      const editPrice = document.createElement('button');
      editPrice.type = 'button';
      editPrice.className = 'edit-price-button';
      editPrice.textContent = 'Editar';
      editPrice.addEventListener('click', () => openPriceModal(id));
      priceRow.append(price, editPrice);
      const base = document.createElement('span');
      base.className = 'product-base';
      base.textContent = `Para DEV3D: ${money.format(basePrice)} · Tu ganancia: ${money.format(Math.max(0, ownPrice - basePrice))}`;
      const badges = document.createElement('div');
      badges.className = 'product-badges';
      const stockBadge = document.createElement('span');
      stockBadge.className = `badge ${stock <= 0 ? 'out' : stock <= 3 ? 'low' : 'stock'}`;
      stockBadge.textContent = stock <= 0 ? 'Agotado' : `${stock} en stock`;
      badges.appendChild(stockBadge);
      if (sold[id]) {
        const soldBadge = document.createElement('span');
        soldBadge.className = 'badge sold';
        soldBadge.textContent = `${sold[id]} vendido${sold[id] === 1 ? '' : 's'} por ti`;
        badges.appendChild(soldBadge);
      }
      info.append(title, priceRow, base, badges);
      card.appendChild(info);

      const controls = document.createElement('div');
      controls.className = 'product-sale-controls';
      const quantity = document.createElement('input');
      quantity.type = 'number';
      quantity.min = '1';
      quantity.max = String(Math.max(1, stock));
      quantity.step = '1';
      quantity.value = '1';
      quantity.inputMode = 'numeric';
      quantity.setAttribute('aria-label', `Cantidad de ${product.nombre}`);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = validPrice ? 'Vender' : 'Falta precio';
      button.disabled = stock <= 0 || !validPrice || !navigator.onLine;
      button.addEventListener('click', () => registerSale(id, Number(quantity.value), button));
      controls.append(quantity, button);
      card.appendChild(controls);
      return card;
    });

    grid.replaceChildren(...cards);
    document.getElementById('productCount').textContent = `${entries.length} producto${entries.length === 1 ? '' : 's'}`;
    document.getElementById('productEmpty').classList.toggle('hidden', entries.length > 0);
  }

  function createCell(text, className = '') {
    const cell = document.createElement('td');
    cell.textContent = text;
    if (className) cell.className = className;
    return cell;
  }

  function renderSalesTable(source, bodyId, ownerUid, adminView = false) {
    const rows = salesList(source).map(sale => {
      const row = document.createElement('tr');
      if (sale.anulada) row.className = 'cancelled';
      const productCell = document.createElement('td');
      const productWrap = document.createElement('div');
      productWrap.className = 'table-product';
      productWrap.append(productImage({ nombre: sale.productoNombre, imagen: sale.productoImagen }, 'table-product-image'));
      const productName = document.createElement('span');
      productName.textContent = sale.productoNombre || 'Producto';
      productWrap.appendChild(productName);
      productCell.appendChild(productWrap);

      const stateCell = document.createElement('td');
      const state = document.createElement('span');
      state.className = `state-badge ${sale.anulada ? 'cancelled' : 'active'}`;
      state.textContent = sale.anulada ? 'Corregida' : sale.liquidada ? 'Liquidada' : 'Pendiente';
      stateCell.appendChild(state);

      const actionCell = document.createElement('td');
      const canCorrect = !sale.anulada && (adminView || !sale.liquidada);
      if (canCorrect) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'correct-button';
        button.textContent = 'Corregir';
        button.addEventListener('click', () => requestCorrection(ownerUid, sale.id));
        actionCell.appendChild(button);
      } else {
        actionCell.textContent = sale.motivoCorreccion || '—';
      }

      row.append(
        createCell(new Date(Number(sale.timestamp || Date.now())).toLocaleString('es-ES')),
        productCell,
        createCell(Number(sale.cantidad || 0)),
        createCell(money.format(Number(sale.precioVenta || 0))),
        createCell(money.format(Number(sale.totalCobrado || 0))),
        createCell(money.format(Number(sale.gananciaVendedor || 0)), 'profit-value'),
        createCell(paymentNames[sale.metodoCobro] || sale.metodoCobro || '—'),
        stateCell,
        actionCell
      );
      return row;
    });
    document.getElementById(bodyId).replaceChildren(...rows);
    return rows.length;
  }

  function renderOwnDashboard() {
    const summary = pendingSummary(isAdmin ? allSalesFlat() : ownSales);
    document.getElementById('unitsKpiLabel').textContent = isAdmin ? 'Unidades pendientes del equipo' : 'Unidades pendientes';
    document.getElementById('profitKpiLabel').textContent = isAdmin ? 'Ganancia de vendedores' : 'Tu ganancia';
    document.getElementById('ownUnits').textContent = summary.units;
    document.getElementById('ownRevenue').textContent = money.format(summary.revenue);
    document.getElementById('ownCompany').textContent = money.format(summary.company);
    document.getElementById('ownProfit').textContent = money.format(summary.profit);
    const count = renderSalesTable(ownSales, 'ownSalesTable', currentUser.uid, isAdmin);
    document.getElementById('ownSalesTableWrap').classList.toggle('hidden', count === 0);
    document.getElementById('ownSalesEmpty').classList.toggle('hidden', count > 0);
    renderOwnSettlements();
    renderProducts();
    renderStatistics();
  }

  function settlementList(source) {
    return Object.entries(source || {})
      .map(([id, item]) => ({ id, ...(item || {}) }))
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
  }

  function renderOwnSettlements() {
    const items = settlementList(ownSettlements);
    const rows = items.map(item => {
      const row = document.createElement('tr');
      row.append(
        createCell(new Date(Number(item.timestamp || Date.now())).toLocaleString('es-ES')),
        createCell(Number(item.unidades || 0)),
        createCell(money.format(Number(item.totalCobrado || 0))),
        createCell(money.format(Number(item.paraDev3d || 0))),
        createCell(money.format(Number(item.gananciaVendedor || 0)), 'profit-value')
      );
      return row;
    });
    document.getElementById('ownSettlementsTable').replaceChildren(...rows);
    document.getElementById('ownSettlementsTableWrap').classList.toggle('hidden', items.length === 0);
    document.getElementById('ownSettlementsEmpty').classList.toggle('hidden', items.length > 0);
  }

  async function syncPublicStock(productId) {
    try {
      const latest = await get(ref(db, `productos/${productId}`));
      if (latest.exists()) await set(ref(db, `productos_publicos/${productId}/stock`), Math.max(0, Number(latest.val()?.stock || 0)));
    } catch (error) {
      console.warn('No se pudo sincronizar el stock público:', error);
    }
  }

  async function restoreStock(productId, quantity) {
    const result = await runTransaction(ref(db, `productos/${productId}/stock`), current => {
      if (!Number.isFinite(Number(current))) return;
      return Number(current) + quantity;
    });
    if (!result.committed) throw new Error('No se pudo restaurar el stock del producto.');
    await set(ref(db, `productos/${productId}/emailAgotadoEnviado`), false).catch(() => {});
    await syncPublicStock(productId);
  }

  async function registerSale(productId, quantity, button) {
    if (!navigator.onLine) return toast('Necesitas conexión para vender.', 'error');
    if (!Number.isInteger(quantity) || quantity <= 0) return toast('La cantidad no es válida.', 'error');
    const productRef = ref(db, `productos/${productId}`);
    const stockRef = ref(db, `productos/${productId}/stock`);
    button.disabled = true;
    button.textContent = 'Registrando…';
    let stockReserved = false;
    try {
      const stockResult = await runTransaction(stockRef, current => {
        const available = Number(current);
        if (!Number.isFinite(available) || available < quantity) return;
        return available - quantity;
      });
      if (!stockResult.committed) throw new Error('No hay stock suficiente. Puede haberse vendido desde otro dispositivo.');
      stockReserved = true;
      const productSnapshot = await get(productRef);
      if (!productSnapshot.exists()) throw new Error('El producto ya no existe en el inventario.');
      const product = productSnapshot.val() || {};
      const basePrice = productBasePrice(productId, product);
      const price = salePrice(productId, product);
      if (price <= 0 || price < basePrice) throw new Error('Tu precio debe ser igual o superior al importe para DEV3D.');
      const timestamp = Date.now();
      const sale = {
        timestamp,
        vendedorUid: currentUser.uid,
        vendedorNombre: currentProfile.nombre,
        vendedorEmail: currentUser.email || '',
        productoId: productId,
        productoNombre: product.nombre || 'Producto',
        productoImagen: product.imagen || '',
        cantidad: quantity,
        precioBase: basePrice,
        precioVenta: price,
        totalBase: basePrice * quantity,
        totalCobrado: price * quantity,
        gananciaVendedor: (price - basePrice) * quantity,
        metodoCobro: document.getElementById('paymentMethod').value,
        anulada: false,
        liquidada: false,
        stockModificado: true
      };
      await set(push(ref(db, `dev3dVentas/${currentUser.uid}`)), sale);
      stockReserved = false;
      await syncPublicStock(productId);
      toast(`${quantity} unidad${quantity === 1 ? '' : 'es'} registrada${quantity === 1 ? '' : 's'} a tu nombre.`);
    } catch (error) {
      if (stockReserved) await restoreStock(productId, quantity).catch(restoreError => console.error('Error restaurando stock:', restoreError));
      console.error(error);
      toast(error.message || 'No se pudo registrar la venta.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Vender';
    }
  }

  function openPriceModal(productId) {
    const product = products[productId];
    if (!product) return;
    selectedPriceProduct = productId;
    const base = productBasePrice(productId, product);
    document.getElementById('priceModalMessage').textContent = `${product.nombre} · Para DEV3D ${money.format(base)}. Tu precio no puede ser inferior.`;
    const input = document.getElementById('sellerPriceInput');
    input.min = String(base);
    input.value = salePrice(productId, product).toFixed(2);
    document.getElementById('priceModal').classList.remove('hidden');
    setTimeout(() => input.focus(), 0);
  }

  async function savePrice() {
    const product = products[selectedPriceProduct];
    const price = Number(document.getElementById('sellerPriceInput').value);
    const base = productBasePrice(selectedPriceProduct, product);
    if (!product || !Number.isFinite(price) || price <= 0 || price < base) return toast(`El precio debe ser al menos ${money.format(base)}.`, 'error');
    await set(ref(db, `dev3dPrecios/${currentUser.uid}/${selectedPriceProduct}`), { precio: price, actualizadoEn: Date.now() });
    closeModals();
    toast('Tu precio se ha guardado.');
  }

  function openConfirm({ title, message, reason = false, confirmText = 'Confirmar', action }) {
    modalAction = action;
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    document.getElementById('reasonField').classList.toggle('hidden', !reason);
    const reasonInput = document.getElementById('correctionReason');
    reasonInput.value = '';
    const button = document.getElementById('confirmButton');
    button.textContent = confirmText;
    button.dataset.reason = reason ? 'true' : 'false';
    button.disabled = reason;
    document.getElementById('confirmModal').classList.remove('hidden');
    setTimeout(() => (reason ? reasonInput : button).focus(), 0);
  }

  function closeModals() {
    modalAction = null;
    selectedPriceProduct = '';
    document.getElementById('priceModal').classList.add('hidden');
    document.getElementById('confirmModal').classList.add('hidden');
  }

  function requestCorrection(ownerUid, saleId) {
    const source = ownerUid === currentUser.uid ? ownSales : (allSales[ownerUid] || {});
    const sale = source[saleId];
    if (!sale || sale.anulada || (sale.liquidada && !isAdmin)) return;
    openConfirm({
      title: 'Corregir venta',
      message: `Se anularán ${sale.cantidad} unidad(es) de “${sale.productoNombre}” y se devolverán al inventario común.`,
      reason: true,
      confirmText: 'Corregir y devolver stock',
      action: enteredReason => correctSale(ownerUid, saleId, enteredReason)
    });
  }

  async function correctSale(ownerUid, saleId, reason) {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) throw new Error('El motivo es obligatorio.');
    if (!isAdmin && ownerUid !== currentUser.uid) throw new Error('No tienes permiso para corregir esta venta.');
    const saleRef = ref(db, `dev3dVentas/${ownerUid}/${saleId}`);
    const token = `${Date.now()}-${currentUser.uid}`;
    const reserve = await runTransaction(saleRef, current => {
      if (!current || current.anulada || current.correccionEnCurso || (current.liquidada && !isAdmin)) return;
      return { ...current, anulada: true, correccionEnCurso: token, motivoCorreccion: cleanReason, anuladaEn: Date.now(), anuladaPor: currentUser.email || '', stockRestaurado: false };
    });
    if (!reserve.committed) throw new Error('La venta ya fue corregida o no se puede modificar.');
    const sale = reserve.snapshot.val() || {};
    let stockRestored = false;
    try {
      await restoreStock(sale.productoId, Number(sale.cantidad || 0));
      stockRestored = true;
      await update(saleRef, { stockRestaurado: true, correccionEnCurso: null });
      if (sale.liquidada && sale.liquidacionId && isAdmin) {
        await runTransaction(ref(db, `dev3dLiquidaciones/${ownerUid}/${sale.liquidacionId}`), current => {
          if (!current) return;
          const corrections = { ...(current.correcciones || {}), [saleId]: { motivo: cleanReason, timestamp: Date.now(), usuario: currentUser.email || '' } };
          return {
            ...current,
            unidades: Math.max(0, Number(current.unidades || 0) - Number(sale.cantidad || 0)),
            totalCobrado: Math.max(0, Number(current.totalCobrado || 0) - Number(sale.totalCobrado || 0)),
            paraDev3d: Math.max(0, Number(current.paraDev3d || 0) - Number(sale.totalBase || 0)),
            gananciaVendedor: Math.max(0, Number(current.gananciaVendedor || 0) - Number(sale.gananciaVendedor || 0)),
            correcciones: corrections
          };
        });
      }
      toast('Venta corregida. El stock ha vuelto al inventario común.');
    } catch (error) {
      if (!stockRestored) {
        await runTransaction(saleRef, current => {
          if (!current || current.correccionEnCurso !== token || current.stockRestaurado) return current;
          const restored = { ...current, anulada: false };
          delete restored.correccionEnCurso;
          delete restored.motivoCorreccion;
          delete restored.anuladaEn;
          delete restored.anuladaPor;
          delete restored.stockRestaurado;
          return restored;
        }).catch(() => {});
      } else {
        await update(saleRef, { stockRestaurado: true, correccionEnCurso: null, liquidacionCorreccionPendiente: true }).catch(() => {});
      }
      throw error;
    }
  }

  function allSellerProfiles() {
    const result = { ...sellers };
    if (isAdmin && currentUser) result[currentUser.uid] = { ...(result[currentUser.uid] || {}), nombre: result[currentUser.uid]?.nombre || currentProfile.nombre, email: currentUser.email || '', activo: true, rol: 'admin' };
    return result;
  }

  function renderSellerAdmin() {
    if (!isAdmin) return;
    const profiles = allSellerProfiles();
    const cards = Object.entries(profiles)
      .sort((a, b) => String(a[1].nombre || '').localeCompare(String(b[1].nombre || ''), 'es'))
      .map(([uid, profile]) => {
        const summary = pendingSummary(allSales[uid] || {});
        const card = document.createElement('article');
        card.className = `seller-card${profile.activo === false ? ' inactive' : ''}`;
        const head = document.createElement('div');
        head.className = 'seller-card-head';
        const identity = document.createElement('div');
        const name = document.createElement('h3');
        name.textContent = profile.nombre || 'Vendedor';
        const email = document.createElement('p');
        email.textContent = profile.email || uid;
        identity.append(name, email);
        const state = document.createElement('span');
        state.className = `state-badge ${profile.activo === false ? 'cancelled' : 'active'}`;
        state.textContent = profile.activo === false ? 'Inactivo' : profile.rol === 'admin' ? 'Administrador' : 'Activo';
        head.append(identity, state);

        const totals = document.createElement('div');
        totals.className = 'seller-totals';
        [['Pendientes', summary.units], ['Cobrado', money.format(summary.revenue)], ['Su ganancia', money.format(summary.profit)]].forEach(([label, value]) => {
          const item = document.createElement('span');
          item.textContent = label;
          const strong = document.createElement('strong');
          strong.textContent = value;
          item.appendChild(strong);
          totals.appendChild(item);
        });

        const actions = document.createElement('div');
        actions.className = 'seller-actions';
        const detail = document.createElement('button');
        detail.type = 'button';
        detail.className = 'secondary';
        detail.textContent = 'Ver ventas';
        detail.addEventListener('click', () => showSellerDetail(uid));
        const settle = document.createElement('button');
        settle.type = 'button';
        settle.textContent = 'Liquidar';
        settle.disabled = summary.units <= 0;
        settle.addEventListener('click', () => requestSettlement(uid));
        actions.append(detail, settle);
        if (uid !== currentUser.uid) {
          const toggle = document.createElement('button');
          toggle.type = 'button';
          toggle.className = 'toggle-user';
          toggle.textContent = profile.activo === false ? 'Activar' : 'Desactivar';
          toggle.addEventListener('click', () => toggleSeller(uid, profile.activo === false));
          actions.appendChild(toggle);
        }
        card.append(head, totals, actions);
        return card;
      });
    document.getElementById('sellerGrid').replaceChildren(...cards);
    renderAdminSellerDetail();
    renderAllSettlements();
  }

  function showSellerDetail(uid) {
    selectedAdminSeller = uid;
    renderAdminSellerDetail();
    document.getElementById('adminSellerDetail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderAdminSellerDetail() {
    const panel = document.getElementById('adminSellerDetail');
    if (!isAdmin || !selectedAdminSeller) return panel.classList.add('hidden');
    panel.classList.remove('hidden');
    document.getElementById('adminSellerTitle').textContent = profileName(selectedAdminSeller);
    const count = renderSalesTable(allSales[selectedAdminSeller] || {}, 'adminSalesTable', selectedAdminSeller, true);
    document.getElementById('adminSalesTableWrap').classList.toggle('hidden', count === 0);
    document.getElementById('adminSalesEmpty').classList.toggle('hidden', count > 0);
  }

  function renderAllSettlements() {
    const items = Object.entries(allSettlements).flatMap(([uid, values]) => settlementList(values).map(item => ({ ...item, uid })));
    items.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
    const rows = items.map(item => {
      const row = document.createElement('tr');
      row.append(
        createCell(new Date(Number(item.timestamp || Date.now())).toLocaleString('es-ES')),
        createCell(item.vendedorNombre || profileName(item.uid)),
        createCell(Number(item.unidades || 0)),
        createCell(money.format(Number(item.totalCobrado || 0))),
        createCell(money.format(Number(item.paraDev3d || 0))),
        createCell(money.format(Number(item.gananciaVendedor || 0)), 'profit-value')
      );
      return row;
    });
    document.getElementById('settlementsTable').replaceChildren(...rows);
    document.getElementById('settlementsTableWrap').classList.toggle('hidden', items.length === 0);
    document.getElementById('settlementsEmpty').classList.toggle('hidden', items.length > 0);
  }

  function statsSales() {
    const fromValue = document.getElementById('statsFrom').value;
    const toValue = document.getElementById('statsTo').value;
    const sellerValue = isAdmin ? document.getElementById('statsSeller').value : currentUser?.uid;
    const from = fromValue ? new Date(`${fromValue}T00:00:00`).getTime() : 0;
    const to = toValue ? new Date(`${toValue}T23:59:59.999`).getTime() : Number.POSITIVE_INFINITY;
    return allSalesFlat().filter(sale => {
      const timestamp = Number(sale.timestamp || 0);
      return sale.anulada !== true && timestamp >= from && timestamp <= to && (!isAdmin || sellerValue === 'todos' || sale.ownerUid === sellerValue);
    });
  }

  function saleTotals(list) {
    return list.reduce((result, sale) => {
      result.units += Number(sale.cantidad || 0);
      result.revenue += Number(sale.totalCobrado || 0);
      result.company += Number(sale.totalBase || 0);
      result.profit += Number(sale.gananciaVendedor || 0);
      return result;
    }, { units: 0, revenue: 0, company: 0, profit: 0 });
  }

  function refreshStatsSellerOptions() {
    if (!isAdmin) return;
    const select = document.getElementById('statsSeller');
    const selected = select.value || 'todos';
    const profiles = allSellerProfiles();
    Object.keys(allSales || {}).forEach(uid => {
      if (!profiles[uid]) profiles[uid] = { nombre: profileName(uid), email: '' };
    });
    const options = [new Option('Todos los vendedores', 'todos')];
    Object.entries(profiles)
      .sort((a, b) => String(a[1].nombre || '').localeCompare(String(b[1].nombre || ''), 'es'))
      .forEach(([uid, profile]) => options.push(new Option(profile.nombre || profile.email || 'Vendedor', uid)));
    select.replaceChildren(...options);
    select.value = options.some(option => option.value === selected) ? selected : 'todos';
  }

  function renderDailySales(list) {
    const grouped = {};
    list.forEach(sale => {
      const date = new Date(Number(sale.timestamp || 0));
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      grouped[key] = (grouped[key] || 0) + Number(sale.totalCobrado || 0);
    });
    const entries = Object.entries(grouped).sort((a, b) => a[0].localeCompare(b[0])).slice(-31);
    const maximum = Math.max(1, ...entries.map(([, value]) => value));
    const bars = entries.map(([date, value]) => {
      const item = document.createElement('div');
      item.className = 'bar-item';
      item.title = `${new Date(`${date}T12:00:00`).toLocaleDateString('es-ES')}: ${money.format(value)}`;
      const valueLabel = document.createElement('strong');
      valueLabel.textContent = money.format(value);
      const track = document.createElement('span');
      track.className = 'bar-track';
      const bar = document.createElement('i');
      bar.style.height = `${Math.max(7, (value / maximum) * 100)}%`;
      track.appendChild(bar);
      const label = document.createElement('small');
      label.textContent = new Date(`${date}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
      item.append(valueLabel, track, label);
      return item;
    });
    document.getElementById('dailySalesChart').replaceChildren(...bars);
    document.getElementById('dailySalesChart').classList.toggle('hidden', bars.length === 0);
    document.getElementById('dailySalesEmpty').classList.toggle('hidden', bars.length > 0);
  }

  function renderPaymentStats(list) {
    const grouped = {};
    list.forEach(sale => { grouped[sale.metodoCobro || 'otro'] = (grouped[sale.metodoCobro || 'otro'] || 0) + Number(sale.totalCobrado || 0); });
    const total = Object.values(grouped).reduce((sum, value) => sum + value, 0);
    const items = Object.entries(grouped).sort((a, b) => b[1] - a[1]).map(([method, value]) => {
      const item = document.createElement('div');
      item.className = 'distribution-item';
      const head = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = paymentNames[method] || method;
      const amount = document.createElement('strong');
      amount.textContent = money.format(value);
      head.append(label, amount);
      const track = document.createElement('span');
      const fill = document.createElement('i');
      fill.style.width = `${total ? (value / total) * 100 : 0}%`;
      track.appendChild(fill);
      item.append(head, track);
      return item;
    });
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty compact';
      empty.textContent = 'No hay cobros en este periodo.';
      items.push(empty);
    }
    document.getElementById('paymentStats').replaceChildren(...items);
  }

  function renderProductRanking(list) {
    const grouped = {};
    list.forEach(sale => {
      const key = sale.productoId || sale.productoNombre || 'sin-producto';
      const item = grouped[key] || { name: sale.productoNombre || 'Producto', units: 0, revenue: 0, company: 0, profit: 0 };
      item.units += Number(sale.cantidad || 0);
      item.revenue += Number(sale.totalCobrado || 0);
      item.company += Number(sale.totalBase || 0);
      item.profit += Number(sale.gananciaVendedor || 0);
      grouped[key] = item;
    });
    const values = Object.values(grouped).sort((a, b) => b.units - a.units || b.revenue - a.revenue);
    const rows = values.map((item, index) => {
      const row = document.createElement('tr');
      row.append(createCell(index + 1), createCell(item.name), createCell(item.units), createCell(money.format(item.revenue)), createCell(money.format(item.company)), createCell(money.format(item.profit), 'profit-value'));
      return row;
    });
    document.getElementById('productRanking').replaceChildren(...rows);
    document.getElementById('productRankingWrap').classList.toggle('hidden', rows.length === 0);
    document.getElementById('productRankingEmpty').classList.toggle('hidden', rows.length > 0);
  }

  function renderSellerRanking(list) {
    if (!isAdmin) return;
    const grouped = {};
    list.forEach(sale => {
      const uid = sale.ownerUid || sale.vendedorUid || 'sin-vendedor';
      const item = grouped[uid] || { uid, units: 0, revenue: 0, company: 0, profit: 0 };
      item.units += Number(sale.cantidad || 0);
      item.revenue += Number(sale.totalCobrado || 0);
      item.company += Number(sale.totalBase || 0);
      item.profit += Number(sale.gananciaVendedor || 0);
      grouped[uid] = item;
    });
    const values = Object.values(grouped).sort((a, b) => b.revenue - a.revenue);
    const rows = values.map(item => {
      const row = document.createElement('tr');
      row.append(createCell(profileName(item.uid)), createCell(item.units), createCell(money.format(item.revenue)), createCell(money.format(item.company)), createCell(money.format(item.profit), 'profit-value'));
      return row;
    });
    document.getElementById('sellerRanking').replaceChildren(...rows);
    document.getElementById('sellerRankingWrap').classList.toggle('hidden', rows.length === 0);
    document.getElementById('sellerRankingEmpty').classList.toggle('hidden', rows.length > 0);
  }

  function renderStatistics() {
    if (!currentUser) return;
    refreshStatsSellerOptions();
    const list = statsSales();
    const totals = saleTotals(list);
    document.getElementById('statsUnits').textContent = totals.units;
    document.getElementById('statsRevenue').textContent = money.format(totals.revenue);
    document.getElementById('statsCompany').textContent = money.format(totals.company);
    document.getElementById('statsProfit').textContent = money.format(totals.profit);
    document.getElementById('statsAverage').textContent = money.format(list.length ? totals.revenue / list.length : 0);
    renderDailySales(list);
    renderPaymentStats(list);
    renderProductRanking(list);
    renderSellerRanking(list);
  }

  function requestSettlement(uid) {
    const summary = pendingSummary(allSales[uid] || {});
    if (summary.units <= 0) return;
    openConfirm({
      title: `Liquidar a ${profileName(uid)}`,
      message: `${summary.units} unidades · Cobrado ${money.format(summary.revenue)} · Para DEV3D ${money.format(summary.company)} · Ganancia del vendedor ${money.format(summary.profit)}.`,
      confirmText: 'Confirmar liquidación',
      action: () => settleSeller(uid)
    });
  }

  async function settleSeller(uid) {
    if (!isAdmin) throw new Error('Solo un administrador puede liquidar ventas.');
    const liquidationRef = push(ref(db, `dev3dLiquidaciones/${uid}`));
    const timestamp = Date.now();
    const salesBranchRef = ref(db, `dev3dVentas/${uid}`);
    const result = await runTransaction(salesBranchRef, current => {
      if (!current) return;
      let found = false;
      const next = {};
      Object.entries(current).forEach(([id, sale]) => {
        if (sale && !sale.anulada && !sale.liquidada && !sale.correccionEnCurso) {
          found = true;
          next[id] = { ...sale, liquidada: true, liquidacionId: liquidationRef.key, liquidadaEn: timestamp };
        } else {
          next[id] = sale;
        }
      });
      return found ? next : undefined;
    });
    if (!result.committed) throw new Error('Este vendedor ya no tiene ventas pendientes.');
    const settled = salesList(result.snapshot.val() || {}).filter(sale => sale.liquidacionId === liquidationRef.key);
    const summary = pendingSummary(Object.fromEntries(settled.map(sale => [sale.id, { ...sale, liquidada: false }])));
    const saleIds = Object.fromEntries(settled.map(sale => [sale.id, true]));
    try {
      await set(liquidationRef, {
        timestamp,
        vendedorUid: uid,
        vendedorNombre: profileName(uid),
        vendedorEmail: sellers[uid]?.email || '',
        unidades: summary.units,
        totalCobrado: summary.revenue,
        paraDev3d: summary.company,
        gananciaVendedor: summary.profit,
        estado: 'pagada',
        creadaPor: currentUser.email || '',
        ventas: saleIds
      });
      toast(`Liquidación de ${profileName(uid)} guardada.`);
    } catch (error) {
      await runTransaction(salesBranchRef, current => {
        if (!current) return current;
        const restored = {};
        Object.entries(current).forEach(([id, sale]) => {
          if (sale?.liquidacionId === liquidationRef.key) {
            const value = { ...sale, liquidada: false };
            delete value.liquidacionId;
            delete value.liquidadaEn;
            restored[id] = value;
          } else {
            restored[id] = sale;
          }
        });
        return restored;
      }).catch(() => {});
      throw error;
    }
  }

  async function createSeller() {
    const name = document.getElementById('sellerName').value.trim();
    const email = document.getElementById('sellerEmail').value.trim().toLowerCase();
    const password = document.getElementById('sellerPassword').value;
    if (!name || !email || password.length < 6) return toast('Completa nombre, correo y una contraseña de al menos 6 caracteres.', 'error');
    const button = document.getElementById('createSellerButton');
    button.disabled = true;
    button.textContent = 'Creando…';
    const creatorApp = initializeApp(firebaseConfig, `dev3d-seller-${Date.now()}`);
    const creatorAuth = getAuth(creatorApp);
    try {
      const credential = await createUserWithEmailAndPassword(creatorAuth, email, password);
      await set(ref(db, `dev3dVendedores/${credential.user.uid}`), { nombre: name, email, activo: true, rol: 'vendedor', creadoEn: Date.now(), creadoPor: currentUser.email || '' });
      await signOut(creatorAuth);
      document.getElementById('sellerName').value = '';
      document.getElementById('sellerEmail').value = '';
      document.getElementById('sellerPassword').value = '';
      toast(`Usuario de ${name} creado.`);
    } catch (error) {
      console.error(error);
      toast(error.code === 'auth/email-already-in-use' ? 'Ese correo ya existe. Vincúlalo usando su UID.' : (error.message || 'No se pudo crear el vendedor.'), 'error');
    } finally {
      await deleteApp(creatorApp).catch(() => {});
      button.disabled = false;
      button.textContent = 'Crear vendedor';
    }
  }

  async function linkSeller() {
    const uid = document.getElementById('existingSellerUid').value.trim();
    const name = document.getElementById('existingSellerName').value.trim();
    const email = document.getElementById('existingSellerEmail').value.trim().toLowerCase();
    if (!uid || !name || !email) return toast('Completa UID, nombre y correo.', 'error');
    await set(ref(db, `dev3dVendedores/${uid}`), { nombre: name, email, activo: true, rol: 'vendedor', creadoEn: Date.now(), creadoPor: currentUser.email || '' });
    document.getElementById('existingSellerUid').value = '';
    document.getElementById('existingSellerName').value = '';
    document.getElementById('existingSellerEmail').value = '';
    toast(`${name} ya puede entrar en DEV3D Studio.`);
  }

  async function toggleSeller(uid, activate) {
    await update(ref(db, `dev3dVendedores/${uid}`), { activo: activate, actualizadoEn: Date.now(), actualizadoPor: currentUser.email || '' });
    toast(activate ? 'Vendedor activado.' : 'Vendedor desactivado.');
  }

  function stopListeners() {
    unsubscribe.forEach(stop => typeof stop === 'function' && stop());
    unsubscribe = [];
  }

  function startListeners() {
    stopListeners();
    document.getElementById('accessNotice').classList.add('hidden');
    listen(productsRef, snapshot => { products = snapshot.val() || {}; renderProducts(); renderInventoryManager(); });
    listen(productConfigsRef, snapshot => { productConfigs = snapshot.val() || {}; renderProducts(); renderInventoryManager(); });
    listen(ref(db, `dev3dPrecios/${currentUser.uid}`), snapshot => { ownPrices = snapshot.val() || {}; renderProducts(); });
    listen(ref(db, `dev3dVentas/${currentUser.uid}`), snapshot => { ownSales = snapshot.val() || {}; renderOwnDashboard(); });
    listen(ref(db, `dev3dLiquidaciones/${currentUser.uid}`), snapshot => { ownSettlements = snapshot.val() || {}; renderOwnSettlements(); });
    if (isAdmin) {
      listen(sellersRef, snapshot => { sellers = snapshot.val() || {}; renderSellerAdmin(); renderStatistics(); });
      listen(salesRef, snapshot => { allSales = snapshot.val() || {}; renderSellerAdmin(); renderOwnDashboard(); });
      listen(settlementsRef, snapshot => { allSettlements = snapshot.val() || {}; renderSellerAdmin(); });
    }
  }

  async function showAuthenticated(user) {
    const admin = adminEmails.has(String(user.email || '').toLowerCase());
    let profile = null;
    if (admin) {
      profile = { nombre: user.email?.split('@')[0] || 'Administrador', email: user.email || '', activo: true, rol: 'admin' };
    } else {
      const snapshot = await get(ref(db, `dev3dVendedores/${user.uid}`));
      profile = snapshot.val();
      if (!profile || profile.activo !== true) throw new Error('Este usuario no está autorizado o está desactivado.');
    }
    currentUser = user;
    currentProfile = profile;
    isAdmin = admin;
    document.getElementById('loginPanel').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    document.getElementById('headerActions').classList.remove('hidden');
    document.getElementById('headerUser').textContent = profile.nombre || user.email || '';
    document.getElementById('welcomeTitle').textContent = admin ? 'Panel de gestión' : `Panel de ${profile.nombre}`;
    document.getElementById('roleEyebrow').textContent = admin ? 'ADMINISTRADOR' : 'VENDEDOR';
    document.querySelectorAll('.admin-only').forEach(element => element.classList.toggle('hidden', !admin));
    setConnectionState();
    startListeners();
    showView('dashboardView');
  }

  function showLoggedOut(message = '') {
    stopListeners();
    currentUser = null;
    currentProfile = null;
    isAdmin = false;
    document.getElementById('app').classList.add('hidden');
    document.getElementById('headerActions').classList.add('hidden');
    document.getElementById('loginPanel').classList.remove('hidden');
    document.getElementById('loginMessage').textContent = message;
  }

  document.getElementById('loginButton').addEventListener('click', async event => {
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const button = event.currentTarget;
    if (!email || !password) return document.getElementById('loginMessage').textContent = 'Escribe el correo y la contraseña.';
    button.disabled = true;
    button.textContent = 'Entrando…';
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      document.getElementById('loginMessage').textContent = 'No se pudo iniciar sesión. Comprueba los datos.';
    } finally {
      button.disabled = false;
      button.textContent = 'Entrar';
    }
  });
  document.getElementById('loginPassword').addEventListener('keydown', event => { if (event.key === 'Enter') document.getElementById('loginButton').click(); });
  document.getElementById('logoutButton').addEventListener('click', () => signOut(auth));
  document.getElementById('productSearch').addEventListener('input', renderProducts);
  document.querySelectorAll('[data-view-target]').forEach(button => button.addEventListener('click', () => showView(button.dataset.viewTarget)));
  document.querySelectorAll('[data-open-view]').forEach(button => button.addEventListener('click', () => {
    if (button.dataset.stockFilter) document.getElementById('inventoryFilter').value = button.dataset.stockFilter;
    showView(button.dataset.openView);
  }));
  document.getElementById('newProductButton').addEventListener('click', () => openProductModal());
  document.getElementById('quickNewProduct').addEventListener('click', () => openProductModal());
  ['inventorySearch', 'inventoryFilter', 'inventoryOrder'].forEach(id => document.getElementById(id).addEventListener(id === 'inventorySearch' ? 'input' : 'change', renderInventoryManager));
  ['statsFrom', 'statsTo', 'statsSeller'].forEach(id => document.getElementById(id).addEventListener('change', renderStatistics));
  document.getElementById('clearStatsFilters').addEventListener('click', () => {
    document.getElementById('statsFrom').value = '';
    document.getElementById('statsTo').value = '';
    document.getElementById('statsSeller').value = 'todos';
    renderStatistics();
  });
  document.getElementById('saveProductButton').addEventListener('click', () => saveManagedProduct().catch(error => {
    console.error(error);
    toast(error.message || 'No se pudo guardar el producto.', 'error');
  }));
  document.querySelectorAll('.product-modal-cancel').forEach(button => button.addEventListener('click', closeProductModal));
  document.getElementById('productModal').addEventListener('click', event => { if (event.target.id === 'productModal') closeProductModal(); });
  document.getElementById('savePriceButton').addEventListener('click', savePrice);
  document.getElementById('createSellerButton').addEventListener('click', createSeller);
  document.getElementById('linkSellerButton').addEventListener('click', linkSeller);
  document.getElementById('hideSellerDetailButton').addEventListener('click', () => { selectedAdminSeller = ''; renderAdminSellerDetail(); });
  document.querySelectorAll('.modal-cancel').forEach(button => button.addEventListener('click', closeModals));
  document.querySelectorAll('.modal-backdrop').forEach(modal => modal.addEventListener('click', event => { if (event.target === modal) closeModals(); }));
  document.getElementById('correctionReason').addEventListener('input', event => {
    if (document.getElementById('confirmButton').dataset.reason === 'true') document.getElementById('confirmButton').disabled = !event.target.value.trim();
  });
  document.getElementById('confirmButton').addEventListener('click', async event => {
    if (!modalAction) return;
    const button = event.currentTarget;
    const needsReason = button.dataset.reason === 'true';
    const reason = document.getElementById('correctionReason').value.trim();
    if (needsReason && !reason) return;
    const action = modalAction;
    const original = button.textContent;
    button.disabled = true;
    button.textContent = 'Guardando…';
    try {
      await action(reason);
      closeModals();
    } catch (error) {
      console.error(error);
      toast(error.message || 'No se pudo completar la operación.', 'error');
      button.disabled = needsReason && !reason;
      button.textContent = original;
    }
  });
  window.addEventListener('online', setConnectionState);
  window.addEventListener('offline', setConnectionState);

  onAuthStateChanged(auth, user => {
    if (!user) return showLoggedOut();
    showAuthenticated(user).catch(async error => {
      console.error(error);
      await signOut(auth).catch(() => {});
      showLoggedOut(isPermissionError(error)
        ? 'La contraseña es correcta, pero todavía no están publicadas las reglas de acceso de DEV3D.'
        : (error.message || 'No tienes acceso a DEV3D Studio.'));
    });
  });
})().catch(window.INVENTARIO_BOOT.showBootError);
