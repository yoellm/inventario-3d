async page=>{
 const base='http://127.0.0.1:8765/';
 const mock=await (await fetch(base+'tests/firebase-market-mock.js')).text();
 const ctx=await page.context().browser().newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 const other=await ctx.newPage();
 const errors=[];
 const check=(v,msg)=>{if(!v)throw Error(msg+' '+errors.join());};
 const path='C:/Users/yoelm/Desktop/inventario-3d-main/tests/';
 const setup=async (tab,second)=>{
   tab.on('pageerror',err=>errors.push(err.message));
   tab.setDefaultTimeout(4000);
   await tab.route('**/pwa-register.js',r=>r.fulfill({body:''}));
   await tab.route('**/app-bootstrap.js*',r=>r.fulfill({contentType:'application/javascript',body:
    (second?mock.replace('test-admin','second').replace('yoelmejias@outlook.es','irelandmorcillo@gmail.com').replace('counter = 0','counter = 100'):mock)
    .replace('window.__testDB = db;', "Object.assign(db,JSON.parse(sessionStorage.getItem('mockDB')||'{}'));counter+=Object.keys(db.logs).length;window.__testDB=db;")}));
   await tab.goto(base+'ventas-propias.html');
   await tab.locator('#abiertosMercado').waitFor();
 };
 const sync=async (from,to)=>to.evaluate(state=>{Object.assign(__testDB,state);__testNotify();},await from.evaluate(()=>__testDB));
 const sell=async tab=>{
   await tab.locator('.product-choice').first().click();
   await tab.click('#guardarVentaPropiaBtn');
   await tab.locator('#ventaMercadoDialog').waitFor({state:'hidden'});
 };
 try {
   await page.setViewportSize({width:1440,height:900});
   await setup(page,false);
   await page.selectOption('#abiertosMercado','nuevo');
   await page.fill('#nombreNuevo','Feria');
   await page.selectOption('#repartoNuevo','vendedora');
   await page.click('#guardarNuevo');
   await setup(other,true);
   await sync(page,other);
   await other.selectOption('#abiertosMercado','m:feria');
   check(await other.inputValue('#mercadoReparto')==='vendedora','reparto');
   await sell(other);
   await sync(other,page);
   await page.selectOption('#mercadoReparto','solo');
   await sync(page,other);
   check(await other.inputValue('#mercadoReparto')==='solo','automatic sync');
   check((await other.innerText('#ventasPropiasPendiente')).includes('3,00'),'preserve previous payout');
   await other.selectOption('#mercadoReparto','vendedora');
   await sync(other,page);
   check(await page.inputValue('#mercadoReparto')==='vendedora','reverse sync');
   await sell(page);
   await sync(page,other);
   for(const tab of [other,page]) {
     check(await tab.locator('.market-sold').first().innerText()==='Vendidas 2','shared unit count');
     await tab.locator('.market-sold').first().scrollIntoViewIfNeeded();
     await tab.screenshot({path:path+'sold'+tab.viewportSize().width+'.png'});
   }
   check(await other.innerText('#ventasPropiasUnidades')==='2','total');
   check(await other.evaluate(()=>__testDB.productos.dragon.stock)===10,'stock');
   await other.evaluate(()=>{localStorage.clear();sessionStorage.setItem('mockDB',JSON.stringify(__testDB));});
   await other.reload();
   check(await other.inputValue('#abiertosMercado')==='m:feria','restored without local data');
   check((await other.innerText('#ventasPropiasCobrado')).includes('16,00'),'balance');
   for(const tab of [other,page]) await tab.evaluate(()=>scrollTo(0,0));
   await other.waitForTimeout(500);
   await other.screenshot({path:path+'shared390.png'});
   await page.screenshot({path:path+'shared1440.png'});
   await other.selectOption('#abiertosMercado','nuevo');
   await other.fill('#nombreNuevo','Feria Norte');
   await other.screenshot({path:path+'crear390.png'});
   await other.click('#guardarNuevo');
   await sync(other,page);
   check(await page.inputValue('#abiertosMercado')==='m:feria','no automatic switch');
   await other.selectOption('#abiertosMercado','m:feria');
   await other.evaluate(()=>sessionStorage.setItem('mockDB',JSON.stringify(__testDB)));
   await other.reload();
   check(await other.inputValue('#abiertosMercado')==='m:feria','remember chosen among several');
   await other.click('#cerrarMercado');
   check((await other.innerText('#marketConfirmText')).includes('6,00'),'both sales paid');
   await other.fill('#recibeMercado','Ana');
   await other.screenshot({path:path+'entrega390.png'});
   await other.click('#marketConfirmAccept');
   await sync(other,page);
   check(await page.locator('.market-sold').first().innerText()==='Vendidas 0','reset on close');
   check(await page.innerText('#ventasPropiasUnidades')==='0','closed');
   check(await page.evaluate(()=>Object.values(__testDB.logs).filter(l=>l.tipo==='venta-propia').every(l=>l.entregadoA==='Ana'&&!l.cuentaVendedora)),'independent recipient');
   await page.click('#ajustesMercado summary');
   await page.selectOption('#periodoMercado',{index:1});
   check((await page.innerText('#resumenCierre')).includes('Ana'),'receipt');
   await page.screenshot({path:path+'entrega1440.png'});
   check(await page.locator('#abiertosMercado optgroup').first().locator('option').count()===1,'second still open');
   check(!errors.length,'page errors');
   return 'OK';
 }finally{await ctx.close();page.setDefaultTimeout(30000);}
}