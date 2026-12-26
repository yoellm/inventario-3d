async page=>{
  const base='http://127.0.0.1:8765/';
  const mock=await (await fetch(base+'tests/firebase-market-mock.js')).text();
  await page.route('**/app-bootstrap.js*',r=>r.fulfill({contentType:'application/javascript',body:mock}));
  await page.route('**/pwa-register.js',r=>r.fulfill({body:''}));
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  const shot=async name=>page.screenshot({path:'C:/Users/yoelm/Desktop/inventario-3d-main/tests/'+name+'.png'});
  await page.setViewportSize({width:390,height:840});
  await page.goto(base+'ventas-propias.html');
  for(const qty of [2,1]){
    await page.locator('.product-choice').first().click();
    await page.fill('#ventaPropiaCantidad',String(qty));
    await page.click('#guardarVentaPropiaBtn');
    await page.waitForSelector('#ventaMercadoDialog',{state:'hidden'});
  }
  await page.click('#ultimaVenta');
  await page.click('#marketConfirmCancel');
  check(await page.innerText('#ventasPropiasUnidades')==='3','cancel');
  await page.locator('.market-item .sale-correct').first().scrollIntoViewIfNeeded();
  await shot('corregir390');
  await page.click('.market-item .sale-correct');
  await shot('elegir390');
  await page.locator('#opcionesVenta button').filter({hasText:'2 ×'}).click();
  await page.click('#marketConfirmAccept');
  check(await page.evaluate(()=>__testDB.productos.dragon.stock)===11,'restored two');
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#ultimaVenta').scrollIntoViewIfNeeded();
  await shot('corregir1440');
  await page.click('#ultimaVenta');
  await page.click('#marketConfirmAccept');
  check(await page.evaluate(()=>__testDB.productos.dragon.stock)===12,'restored last');
  check(await page.locator('#ultimaVenta').isHidden(),'hide empty');
  return 'OK';
}