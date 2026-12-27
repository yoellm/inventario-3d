(async () => {
  const [app,dbApi,authApi] = await INVENTARIO_BOOT.loadFirebase();
  const instance = app.initializeApp(INVENTARIO_CONFIG.firebaseConfig);
  const db = dbApi.getDatabase(instance);
  const $ = id=>document.getElementById(id);
  const {ymd,money,historial,resumen,lista}=Negocio;
  const state={};
  function render(){
    const {productos,logs,gastos}=state;
    if(!productos || !logs || !gastos) return;
    const today=ymd();
    const ago=n=>{const d=new Date();d.setDate(d.getDate()-n);return ymd(d);};
    const hist=historial(logs,productos,ago(89),today);
    const recent=historial(logs,productos,ago(29),today).porProducto;
    $('hoy').textContent=money(resumen(hist,gastos,today,today).neto);
    $('mes').textContent=money(resumen(hist,gastos,today.slice(0,8)+'01',today).neto);
    $('pendiente').textContent=money(Object.values(productos).reduce((sum,p)=>sum+Number(p.vyoel||0),0));
    const events=Object.values(logs).sort((a,b)=>b.timestamp-a.timestamp);
    $('entregar').textContent=money(events.filter(l=>l.tipo==='venta-propia'&&!l.anulada&&!l.vendedoraPagada)
      .reduce((sum,l)=>sum+Number(l.restante?.totalVendedora ?? l.totalVendedora ?? 0),0));
    const items={fabricar:[],reponer:[],bajo:[],inactivos:[]};
    for(const [id,p] of Object.entries(productos)){
      const stock=Number(p.stock||0), next=Number(p.proximo||0);
      if(next>0) items.fabricar.push([p.nombre,next+' uds. previstas']);
      if(p.porEncargo || p.ocultoIndex) continue;
      const rate=(recent[id]?.vendidos||0)/30;
      if(rate>0 && stock<=7*rate) items.reponer.push([p.nombre,Math.floor(stock/rate)+' días · Añadir '+Math.max(0,Math.ceil(rate*14)-stock-next)]);
      if(stock<=5) items.bajo.push([p.nombre,stock+' uds.']);
      if(stock>0 && !(hist.porProducto[id]?.vendidos>0)) items.inactivos.push([p.nombre,stock+' uds.']);
    }
    for(const [id,rows] of Object.entries(items)) lista(id,rows,'Nada pendiente');
    lista('recientes',events.slice(0,6).map(l=>[l.productoNombre||l.usuario||'Movimiento',
      l.tipo+' · '+new Date(l.timestamp).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'})]));
    $('panel').hidden=false;
    $('carga').hidden=true;
  }
  authApi.onAuthStateChanged(authApi.getAuth(instance),user=>{
    if(!user || !INVENTARIO_CONFIG.ADMIN_EMAILS.includes(user.email)){
      $('panel').hidden=true;
      return INVENTARIO_BOOT.redirectToLogin();
    }
    document.body.classList.add('auth-nav-visible','es-admin');
    for(const path of ['productos','logs','gastos']){
      dbApi.onValue(dbApi.ref(db,path),snap=>{state[path]=snap.val()||{};render();},()=>{
        $('carga').hidden=false;
        $('carga').textContent='No se pudo cargar '+path+'.';
      });
    }
  });
})().catch(INVENTARIO_BOOT.showBootError);
