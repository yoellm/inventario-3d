// Run with the Playwright browser_run_code_unsafe tool (filename), with a local
// HTTP server on 127.0.0.1:8765. All Firebase calls use an isolated in-memory fixture.
async (page) => {
  const base = 'http://127.0.0.1:8765';
  const mock = await (await fetch(`${base}/tests/firebase-market-mock.js`)).text();
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.unroute('**/app-bootstrap.js');
  await page.route('**/app-bootstrap.js', route => route.fulfill({ contentType: 'application/javascript', body: mock }));
  await page.route('**/pwa-register.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/ventas-propias.html`);
  await page.locator('.product-choice').first().waitFor();
  check(await page.locator('.product-choice').count() === 2, 'Only stocked products should appear');
  await page.locator('#buscarProductoVentaPropia').fill('azul dragon');
  check(await page.locator('.product-choice').count() === 1, 'Search must ignore accents and word order');
  await page.locator('#ventaPropiaMercado').fill('Navidad');
  await page.locator('#mercadoReparto').selectOption('vendedora');
  await page.goto(`${base}/index.html`);
  await page.locator('#tabla tr').first().waitFor();
  await page.goto(`${base}/ventas-propias.html`);
  await page.locator('.product-choice').first().waitFor();
  check(await page.locator('#ventaPropiaMercado').inputValue() === 'Navidad', 'Market name must survive navigation');
  check(await page.locator('#mercadoReparto').inputValue() === 'vendedora', 'Sharing mode must survive navigation');
  await page.locator('#buscarProductoVentaPropia').fill('azul dragon');
  await page.locator('.product-choice').click();
  await page.locator('#ventaPropiaCantidad').fill('2');
  check((await page.locator('#ventaPropiaRepartoResumen').innerText()).includes('10,00'), 'Preview should show own share');
  await page.locator('#guardarVentaPropiaBtn').click();
  await page.locator('#ventaMercadoDialog').waitFor({ state: 'hidden' });
  const first = await page.evaluate(() => Object.values(__testDB.logs)[0]);
  check(first.totalVentaPropia === 10 && first.totalCobrado === 16 && first.totalVendedora === 6, 'Saved shares must be 10 / 6 from 16');
  check(await page.evaluate(() => __testDB.productos.dragon.stock) === 10, 'Sale should subtract stock');
  await page.evaluate(() => { __testDB.productos.dragon.yoel = 6; __testNotify(); });
  check(await page.evaluate(() => Object.values(__testDB.logs)[0].totalVentaPropia) === 10, 'Old sales must retain original prices');
  await page.locator('#filtrarMercado').fill('otro');
  check((await page.locator('#ventasPropiasIngresos').innerText()).startsWith('0,00'), 'Market filter should filter totals');
  await page.locator('#filtrarMercado').fill('navidad');
  await page.getByRole('button', { name: 'Marcar entregado' }).click();
  await page.locator('#marketConfirmAccept').click();
  check((await page.locator('#ventasPropiasPendiente').innerText()).startsWith('0,00'), 'Payment should clear pending share');
  await page.getByRole('button', { name: 'Corregir', exact: true }).click();
  await page.locator('#marketConfirmAccept').click();
  await page.getByText('Corregida', { exact: true }).waitFor();
  check(await page.evaluate(() => __testDB.productos.dragon.stock) === 12, 'Correction should restore stock');
  check((await page.locator('#ventasPropiasIngresos').innerText()).startsWith('0,00'), 'Correction should remove shares from totals');

  await page.locator('#mercadoReparto').selectOption('solo');
  await page.locator('.product-choice').click();
  await page.locator('#ventaPropiaCantidad').fill('99');
  await page.locator('#guardarVentaPropiaBtn').click();
  check(await page.evaluate(() => __testDB.productos.dragon.stock) === 12, 'Overselling must not change stock');
  await page.locator('#ventaPropiaCantidad').fill('1');
  await page.evaluate(() => { __testFailUpdate = true; });
  await page.locator('#guardarVentaPropiaBtn').click();
  check(await page.evaluate(() => __testDB.productos.dragon.stock) === 12, 'Failed log write must roll back stock');
  await page.locator('#guardarVentaPropiaBtn').click();
  await page.locator('#ventaMercadoDialog').waitFor({ state: 'hidden' });
  check((await page.locator('#ventasPropiasIngresos').innerText()).startsWith('8,00'), 'Solo sale should keep full retail price');
  await page.getByRole('button', { name: 'Venta fuera del inventario', exact: true }).click();
  await page.locator('#ventaPropiaNombreLibre').fill('Encargo de Navidad');
  await page.locator('#ventaPropiaReparto').selectOption('vendedora');
  await page.locator('#ventaPropiaPrecio').fill('15');
  await page.locator('#ventaPropiaBase').fill('10');
  await page.locator('#guardarVentaPropiaBtn').click();
  await page.locator('#ventaMercadoDialog').waitFor({ state: 'hidden' });
  check(await page.evaluate(() => Object.keys(__testDB.productos).length) === 3, 'Custom sale must not create products');
  check(await page.evaluate(() => __testDB.productos.dragon.stock) === 11, 'Custom sale must not change stock');
  const sales = await page.evaluate(() => __testDB.logs);
  await page.goto(`${base}/gastos.html`);
  await page.locator('#financeApp').waitFor({ state: 'visible' });
  await page.evaluate(logs => { Object.assign(__testDB.logs, logs); __testNotify(); }, sales);
  check((await page.locator('#kpiIngresosYoel').innerText()).startsWith('18,00'), 'Finance must count own share, net of correction');
  check((await page.locator('#kpiCobrado').innerText()).startsWith('23,00'), 'Finance should distinguish total paid');

  const layouts = [];
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ['index', 'ventas-propias']) {
      await page.goto(`${base}/${name}.html`);
      await page.locator(name === 'index' ? '#tabla tr' : '.product-choice').first().waitFor();
      check(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), `${name} overflows at ${width}px`);
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: `C:/Users/yoelm/Desktop/inventario-3d-main/tests/${name}-${width}.png`, fullPage: true });
      layouts.push(`${name}:${width}`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/index.html`);
  await page.locator('#tabla tr').first().waitFor();
  await page.locator('#buscar').fill('azul dragon');
  await page.waitForTimeout(250);
  check(await page.locator('#tabla tr').count() === 1, 'Inventory search must match words and accents');
  await page.getByRole('button', { name: 'Gestionar producto', exact: true }).click();
  check(await page.locator('#tabla td:nth-child(10)').isVisible(), 'Administration must remain accessible');
  await page.locator('#consultaRapida').check();
  check(!await page.locator('#tabla td:nth-child(8)').isVisible(), 'Quick prices should hide sale controls');
  check(await page.locator('#tabla td:nth-child(7)').isVisible(), 'Quick prices must show retail price');
  await page.locator('#buscar').fill('no existe');
  await page.waitForTimeout(250);
  check(await page.locator('#inventoryEmpty').isVisible(), 'Empty search must provide feedback');
  check(errors.length === 0, `Unexpected browser errors: ${errors.join('; ')}`);
  return { passed: true, checked: ['split sale', 'payment', 'correction', 'snapshot prices', 'solo sale', 'custom sale', 'oversell', 'failed-write rollback', 'finance', 'search', 'mobile management', 'quick prices'], layouts };
}
