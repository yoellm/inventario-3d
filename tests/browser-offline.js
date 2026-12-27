async page=>{
 const base='http://127.0.0.1:8765/';
 const mock=await (await fetch(base+'tests/firebase-market-mock.js')).text();
 await page.route('**/app-bootstrap.js*',r=>r.fulfill({contentType:'application/javascript',body:mock
   .replace('window.__testDB = db;', "if(sessionStorage.simOff){db['.info'].connected=false;counter=900}window.__testDB=db;")
   .replace('queueMicrotask(() => fn(snap(r.path)))',"if(!sessionStorage.simOff||r.path==='.info/connected')queueMicrotask(() => fn(snap(r.path)))")}));
 await page.route('**/pwa-register.js',r=>r.fulfill({body:''}));
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 page.setDefaultTimeout(4500);
 try{
 await page.goto(base+'ventas-propias.html');
 await page.setViewportSize({width:390,height:844});
 await page.selectOption('#abiertosMercado','nuevo');
 await page.fill('#nombreNuevo','Mercado sin red');
 await page.click('#guardarNuevo');
 const state=await page.evaluate(()=>{
   for(let i=0;i<32;i++)__testDB.productos['p'+i]={nombre:'Producto '+i,stock:5,yoel:2,laura:5};
   __testNotify();sessionStorage.simOff=1;return __testDB;
 });
 await page.reload();
 await page.waitForSelector('.product-choice');
 check(await page.inputValue('#abiertosMercado')==='m:mercado sin red','recover');
 await page.locator('.product-choice').nth(20).scrollIntoViewIfNeeded();
 const top=await page.locator('#buscarProductoVentaPropia').boundingBox();
 check(top&&top.y>=0&&top.y<200,'sticky search '+top?.y);
 await page.fill('#buscarProductoVentaPropia','Producto 11');
 await page.click('.tpv-actions button:first-child');
 await page.click('#marketConfirmAccept');
 await page.reload();
 await page.waitForSelector('#pendientesTPV div');
 await page.evaluate(data=>{
   delete sessionStorage.simOff;
   Object.assign(__testDB,data);
   __testNotify();
 },state);
 await page.waitForFunction(()=>document.querySelector('#ventasPropiasUnidades').textContent==='1');
 check(await page.evaluate(()=>__testDB.productos.p11.stock===4),'stock');
 check(await page.evaluate(()=>JSON.parse(localStorage.getItem('tpv:test-admin:pendientes')).length===0),'pending');
 return 'OK';
 }finally{await page.evaluate(()=>delete sessionStorage.simOff);page.setDefaultTimeout(30000)}
}