async page=>{
 const base='http://127.0.0.1:8765/';
 const mock=await (await fetch(base+'tests/firebase-market-mock.js')).text();
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/app-bootstrap.js*',r=>r.fulfill({contentType:'application/javascript',body:mock}));
 await page.route('**/pwa-register.js',r=>r.fulfill({body:''}));
 const check=(v,msg)=>{if(!v)throw Error(msg+JSON.stringify(errors))};
 const shot=async label=>{
  for(const width of [390,1440,320]){
   await page.setViewportSize({width,height:880});
   await page.waitForTimeout(200);
   check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+width);
   if(width!==320)await page.screenshot({path:'C:/Users/yoelm/Desktop/inventario-3d-main/tests/'+label+width+'.png'});
  }
 };
 await page.goto(base+'ventas-propias.html?modo=mercado');
 await page.evaluate(()=>localStorage.removeItem('favoritos:test-admin'));
 await page.reload();
 await page.locator('.market-item .biz-star').first().click({timeout:3000});
 await page.check('#favMarket');
 check(await page.locator('.product-choice').count()===1,'Favorites');
 await page.selectOption('#abiertosMercado','nuevo');
 await page.fill('#nombreNuevo','Feria');
 await page.click('#guardarNuevo');
 await page.selectOption('#mercadoReparto','vendedora');
 await page.click('.product-choice');
 await page.fill('#ventaPropiaCantidad','2');
 await page.selectOption('#ventaPropiaMetodo','bizum');
 await page.click('#guardarVentaPropiaBtn');
 await page.click('.biz-market:has(#costForm) summary');
 await page.fill('#costLabel','Gasolina');
 await page.fill('#costValue','4');
 await page.click('#costForm button');
 await page.click('#cerrarMercado');
 await page.click('#marketConfirmAccept');
 const text=await page.innerText('#marketHistory');
 check(text.includes('Neto 6,00')&&text.includes('Bizum 16,00'),text);
 const state=await page.evaluate(()=>__testDB);
 check(!state.estadisticasVendedora,'no account assigned');
 await page.locator('#marketHistory').scrollIntoViewIfNeeded();
 await shot('feria');
 await page.locator('.product-choice').scrollIntoViewIfNeeded();
 await shot('foto');
 for(const name of ['inicio','estadisticas','index']){
  await page.goto(base+name+'.html');
  await page.evaluate(data=>{Object.assign(__testDB,data);__testNotify()},state);
  await page.waitForTimeout(250);
  if(name==='inicio')check((await page.innerText('#mes')).includes('6,00'),'home');
  if(name==='estadisticas'){
   check((await page.innerText('#netoPeriodo')).includes('6,00'),'stats');
   await page.fill('#objetivo','12');
   await page.click('#metaForm button');
   check((await page.innerText('#avance')).includes('50 %'),'goal');
   await page.locator('#avance').scrollIntoViewIfNeeded();
  }
  if(name==='index'){
   await page.check('#soloFavoritos');
   await page.waitForTimeout(500);
   check(await page.locator('#tabla .biz-star').count()===1,'inventory');
   await page.locator('#tabla').scrollIntoViewIfNeeded();
  }
  await shot('new'+name);
 }
 check(!errors.length,'errors');
 return 'OK';
}