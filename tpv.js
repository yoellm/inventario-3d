// Importes en céntimos hasta el momento de guardar.
window.TPV = (() => {
  const $ = id=>document.getElementById(id);
  const cents = n=>Math.round((Number(n)+Number.EPSILON)*100);
  const euro = Negocio.money;
  function repartir(items, descuento=0) {
    const lines=items.map(item=>{
      if(!Number.isSafeInteger(item.qty)||item.qty<1) throw Error('Revisa las cantidades.');
      const price=cents(item.price), base=item.share?cents(item.base):0;
      const discount=cents(item.discount||0);
      const gross=price*item.qty-discount;
      const floor=base*item.qty;
      if(![price,base,discount,gross,floor].every(n=>Number.isSafeInteger(n)&&n>=0)||gross<floor)
        throw Error('El descuento no puede superar el precio ni dejar tu parte por debajo de la base.');
      return {...item,gross,floor,discount};
    });
    let pending=cents(descuento);
    let margin=lines.reduce((n,l)=>n+l.gross-l.floor,0);
    if(!Number.isSafeInteger(pending)||pending<0||pending>margin) throw Error('El descuento máximo adicional es '+euro(margin/100)+'.');
    return lines.map(l=>{
      const available=l.gross-l.floor;
      const reduction=margin?Math.round(pending*available/margin):0;
      pending-=reduction;
      margin-=available;
      const total=l.gross-reduction;
      const own=l.share?l.floor:total;
      return {...l,total:total/100,own:own/100,seller:(total-own)/100,discount:(l.discount+reduction)/100};
    });
  }

  function cambio(method,amount,total) {
    if(method!=='efectivo'||amount==='') return '';
    const delta=cents(amount)-cents(total);
    if(delta<0) throw Error('Faltan '+euro(-delta/100)+' en efectivo.');
    return 'Cambio '+euro(delta/100);
  }

  // Los informes financieros suman el movimiento original y sus correcciones.
  // El mercado utiliza únicamente lo que queda de esa línea.
  function saldo(sale) { return sale?.restante ? {...sale,...sale.restante} : sale; }
  function dividir(sale,n) {
    const amount=cents(sale.totalCobrado ?? sale.totalVentaPropia ?? sale.totalyoel ?? sale.totalLaura ?? 0);
    const own=cents(sale.totalVentaPropia ?? sale.totalyoel ?? sale.totalLaura ?? 0);
    const part=Math.round(own*n/sale.cantidad);
    const seller=Math.round((amount-own)*n/sale.cantidad);
    const row=(cantidad,base,margin)=>({cantidad,totalVentaPropia:base/100,totalyoel:base/100,
      totalCobrado:(base+margin)/100,totalVendedora:margin/100});
    return [row(n,part,seller),row(sale.cantidad-n,own-part,amount-own-seller)];
  }

  function analisis(sales,expenses,config,metodos) {
    const payments=new Map(), people=new Map(), margins=new Map(), hours=new Map();
    const add=(map,key,n)=>map.set(key,(map.get(key)||0)+n);
    let income=0;
    for(const s of sales){
      const own=Number(s.totalVentaPropia ?? s.totalyoel ?? s.totalLaura ?? 0);
      const gross=Number(s.totalCobrado ?? own);
      income+=own;
      add(payments,s.metodoCobro||'otro',gross);
      add(people,s.usuario||'Sin identificar',gross);
      const h=new Date(s.registradaEn || s.timestamp).getHours();
      add(hours,h,gross);
      const id=s.productoId||s.productoNombre;
      const p=margins.get(id)||{name:s.productoNombre,total:0};
      if(s.costeFabricacion==null) p.missing=true;
      else p.total+=own-Number(s.costeFabricacion)*s.cantidad;
      margins.set(id,p);
    }
    const outgoing=expenses.filter(g=>g.deCaja).reduce((sum,g)=>sum+Number(g.importe),0);
    const expected=(payments.get('efectivo')||0)+Number(config.fondo||0)-outgoing;
    const net=income-expenses.reduce((sum,g)=>sum+Number(g.importe),0);
    const goal=Number(config.meta||0);
    $('avanceFeria').textContent='Neto '+euro(net)+(goal?' de '+euro(goal)+' · '+Math.round(net/goal*100)+' %':'');
    $('barraFeria').hidden=!goal;
    $('barraFeria').value=goal?Math.max(0,net/goal):0;
    Negocio.lista('desglose',[['Efectivo esperado antes del reparto',euro(expected)],['Salidas de caja',euro(outgoing)],
      ...Object.entries(metodos).map(([k,label])=>[label,euro(payments.get(k)||0)])]);
    Negocio.lista('personas',[...people].map(([k,n])=>[k,euro(n)]));
    Negocio.lista('margenes',[...margins.values()].sort((a,b)=>b.total-a.total).map(p=>[p.name,p.missing?'Falta coste':euro(p.total)]));
    const max=Math.max(1,...hours.values());
    $('horas').replaceChildren(...[...hours].sort(([a],[b])=>a-b).map(([h,n])=>{
      const row=document.createElement('div'), bar=document.createElement('progress');
      bar.max=max; bar.value=n;
      row.append(String(h).padStart(2,'0')+':00',bar,euro(n));
      return row;
    }));
    if(!hours.size) $('horas').textContent='Sin ventas';
    return cents(expected)/100;
  }
  return {repartir,cambio,saldo,dividir,analisis};
})();
