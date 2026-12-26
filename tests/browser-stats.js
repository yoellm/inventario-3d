async page => {
 const base = 'http://127.0.0.1:8765';
 const mock = 'window.series={};window.Chart=class {static defaults={};constructor(ctx,c){series[ctx.id]=c.data.datasets[0].data} destroy(){}}' + ';' + await (await fetch(base+'/tests/firebase-market-mock.js')).text();
 const errors = [];
 page.on('pageerror', e => errors.push(e.message));
 await page.route('https://**', route => route.fulfill({contentType:'application/javascript',body:''}));
 await page.route('**/pwa-register.js', route => route.fulfill({body:''}));
 await page.unroute('**/app-bootstrap.js*');
 let seller = false;
 await page.route('**/app-bootstrap.js*', route => route.fulfill({contentType:'application/javascript',body:seller ? mock.replace('yoelmejias@outlook.es','djsubixj@gmail.com') : mock}));
 const results = [];
 for(const width of [390,1440]) {
  await page.setViewportSize({width,height:850});
  for (const role of ['admin','seller']) {
   seller = role === 'seller';
   await page.goto(base+'/estadisticas.html');
   await page.waitForTimeout(300);
   results.push(await page.evaluate(seller => {
    const timestamp = Date.now();
    const sale = {timestamp, usuario:'djsubixj@gmail.com', tipo:'venta', cantidad:1, productoId:'dragon', totalyoel:5,totalLaura:8};
    __testDB.logs = {a:sale,b:{...sale,tipo:'venta-propia',productoId:'',totalVentaPropia:10,totalCobrado:16},c:{...sale,tipo:'eliminacion-venta'},d:{...sale,tipo:'venta-desde-reserva'}};
    __testDB.estadisticasVendedora = {'djsubixj@gmail,com':{a:{timestamp,unidades:1,parte:3}}};
    __testNotify();
    const values = (seller ? ['parteMes','unidadesMes'] : ['kpiyoel','kpiLaura','kpiDiferencia']).map(id=>document.getElementById(id)?.textContent);
    if (!seller && (series.chartIngresosPorDia[0] !== 15 || series.chartBeneficioMeses.at(-1) !== 15)) throw Error('Wrong chart totals');
    return {values,overflow:document.documentElement.scrollWidth>innerWidth};
   },seller));
   await page.screenshot({path:'C:/Users/yoelm/Desktop/inventario-3d-main/tests/stats-'+role+width+'.png'});
  }
 }
 if(errors.length || results.some((r,i)=>r.overflow || r.values.join() !== (i%2 ? '€3.00,1':'€15.00,€24.00,€9.00'))) throw Error(JSON.stringify({errors,results}));
 return results;
}