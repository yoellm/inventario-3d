// Playwright browser_run_code_unsafe filename. Serve the workspace at :8765.
async (page) => {
  const base = 'http://127.0.0.1:8765';
  const mock = await (await fetch(`${base}/tests/firebase-market-mock.js`)).text();
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.unroute('**/app-bootstrap.js*');
  await page.route('**/app-bootstrap.js*', r => r.fulfill({ contentType: 'application/javascript', body: mock }));
  await page.route('**/pwa-register.js', r => r.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.addInitScript(() => sessionStorage.setItem('inventario_ip', '127.0.0.1'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/index.html`);
  await page.locator('#tabla tr').first().waitFor();

  // Deliberately leave the form's cached product stale: previous value comes from DB.
  await page.evaluate(() => { __testDB.productos.dragon.stock = 20; modificarStock('dragon'); });
  await page.locator('#modal-field-stock').fill('0');
  await page.locator('#modalConfirmBtn').click();
  await page.locator('#appModal').waitFor({ state: 'hidden' });
  let logs = await page.evaluate(() => Object.values(__testDB.logs));
  check(logs[0].cambios.stock.antes === 20 && logs[0].cambios.stock.despues === 0, 'Must preserve real previous stock and zero');

  await page.evaluate(() => { modificarStock('dragon'); __testFailUpdate = true; });
  await page.locator('#modal-field-stock').fill('8');
  await page.locator('#modalConfirmBtn').click();
  check(await page.evaluate(() => __testDB.productos.dragon.stock) === 0, 'Failed atomic write must not change product');
  check(await page.evaluate(() => Object.keys(__testDB.logs).length) === 1, 'Failed write must not leave a misleading log');
  await page.locator('#modalCancelBtn').click();

  await page.evaluate(() => editar('dragon'));
  await page.locator('#nombre').fill('Dragón rojo');
  await page.locator('#yoel').fill('6');
  await page.locator('#laura').fill('10');
  await page.locator('#porEncargo').check();
  await page.locator('#guardarBtn').click();
  await page.locator('#productEditorModal').waitFor({ state: 'hidden' });
  logs = await page.evaluate(() => Object.values(__testDB.logs));
  const edit = logs.find(log => log.tipo === 'producto-editado');
  check(Object.keys(edit.cambios).length === 4 && edit.cambios.porEncargo.antes === false, 'Only changed fields; preserve false');
  check(!edit.cambios.stock, 'Unchanged stock must not be presented as a change');

  await page.evaluate(() => updateProxInput('dragon', '5'));
  await page.waitForFunction(() => Object.values(__testDB.logs).some(log => log.tipo === 'proximo-modificado'));
  await page.locator('#tabla tr').filter({ hasText: 'Dragón rojo' }).getByRole('button', { name: 'Gestionar producto', exact: true }).click();
  await page.locator('input[data-producto="dragon"]').fill('5');
  await page.evaluate(() => anadirProximoStock('dragon'));
  const addition = await page.evaluate(() => Object.values(__testDB.logs).find(log => log.tipo === 'stock-anadido'));
  check(addition.cambios.stock.antes === 0 && addition.cambios.stock.despues === 5, 'Stock addition must show both values');
  check(addition.cambios.proximo.antes === 5 && addition.cambios.proximo.despues === 0, 'Consumed incoming stock must be audited');

  await page.evaluate(() => modificarPrecioLauraGlobal());
  await page.locator('#modal-field-precio').fill('11');
  await page.locator('#modalConfirmBtn').click();
  await page.locator('#appModal').waitFor({ state: 'hidden' });
  const global = await page.evaluate(() => Object.values(__testDB.logs).filter(log => log.tipo === 'precio-laura-global'));
  check(global.find(log => log.productoId === 'dragon').cambios.laura.antes === 10, 'Global price must retain first original price');
  check(global.find(log => log.productoId === 'llavero').cambios.laura.antes === 3.5, 'Global price must retain each original price');
  await page.evaluate(() => toggleOcultoIndex('llavero', true));
  await page.evaluate(() => borrar('llavero'));
  await page.locator('#modalConfirmBtn').click();
  await page.locator('#appModal').waitFor({ state: 'hidden' });
  const deleted = await page.evaluate(() => Object.values(__testDB.logs).find(log => log.tipo === 'producto-borrado'));
  check(deleted.cambios.nombre.antes.includes('Llavero'), 'Deletion must retain product information');

  const records = await page.evaluate(() => __testDB.logs);
  await page.goto(`${base}/gastos.html`);
  await page.locator('#financeApp').waitFor({ state: 'visible' });
  await page.evaluate(() => {
    __testDB.gastos.fixture = { fecha: new Date().toISOString().slice(0, 10), concepto: 'Bobinas', importe: 12, categoria: 'materiales', proveedor: 'Tienda A', metodoPago: 'efectivo', recurrente: false };
    __testNotify(); editarGasto('fixture');
  });
  await page.locator('#gastoImporte').fill('15');
  await page.locator('#gastoProveedor').fill('Tienda B');
  await page.locator('#guardarGastoBtn').click();
  const expense = await page.evaluate(() => Object.values(__testDB.logs).find(log => log.tipo === 'gasto-editado'));
  check(expense.cambios.importe.antes === 12 && expense.cambios.proveedor.despues === 'Tienda B', 'Expense fields must retain old and new values');
  records.expense = expense;
  records.legacy = { timestamp: Date.now() - 1000, tipo: 'stock-modificado', productoNombre: 'Registro antiguo', cantidad: 7 };
  await page.goto(`${base}/logs.html`);
  await page.locator('#mainApp').waitFor({ state: 'visible' });
  await page.evaluate(records => { Object.assign(__testDB.logs, records); __testNotify(); }, records);
  check(!await page.locator('#tablaLogs').getByText(/CORREGIDA/).count(), 'Non-sale edits must never be labelled corrected');
  check(await page.locator('.audit-unavailable').count() === 1, 'Legacy record must state that comparison was not stored');
  await page.evaluate(() => {
    __testDB.logs.sale = { timestamp: Date.now(), tipo: 'venta', cantidad: 1, productoNombre: 'Venta sin cambios', totalyoel: 5, totalLaura: 8 };
    __testNotify();
  });
  await page.getByRole('button', { name: 'Cambios', exact: true }).click();
  check(!(await page.locator('#tablaLogs').innerText()).includes('Venta sin cambios'), 'Changes filter must exclude sales');
  await page.getByRole('button', { name: 'Todos', exact: true }).click();
  await page.locator('#logBuscar').fill('azul');
  check(await page.locator('#tablaLogs tr').count() === 2, 'Search must include previous names in audit changes');
  await page.locator('#logBuscar').fill('');

  await page.evaluate(() => { const original = URL.createObjectURL; URL.createObjectURL = blob => { window.__csvBlob = blob; return original(blob); }; });
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  const csv = await page.evaluate(() => __csvBlob.text());
  check(csv.includes('20 → 0') && csv.includes('Dragón articulado azul → Dragón rojo'), 'CSV must contain previous and new values');
  check(csv.split('\n').length > 2, 'CSV must use real line breaks');

  const layouts = [];
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    check(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), `Logs page overflows at ${width}`);
    await page.locator('#tablaLogs').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `C:/Users/yoelm/Desktop/inventario-3d-main/tests/audit-${width}.png`, fullPage: true });
    layouts.push(width);
  }
  check(errors.length === 0, `Unexpected errors: ${errors.join('; ')}`);
  return { passed: true, checked: ['database previous values', 'zero and false', 'atomic failure', 'product fields', 'incoming stock', 'global prices', 'visibility and deletion', 'expenses', 'old records', 'correction labels', 'search previous values', 'CSV'], layouts };
}
