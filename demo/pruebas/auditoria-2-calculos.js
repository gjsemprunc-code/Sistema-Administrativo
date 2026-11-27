// Auditoría parte 2: cálculos, devoluciones, turnos, compras, importación, precios, reportes, CSV, teléfono
const {chromium}=require('playwright');const fs=require('fs');
const URL='file:///home/user/caja-clara-pro/caja-clara.html';const KEY='cajaclara-pro-v2';
const R=[];const ok=(n,c,d='')=>R.push([c?'OK ':'FALLA',n,String(d)]);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1280,height:860},acceptDownloads:true});const p=await ctx.newPage();const errs=[];
p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
const db=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);
const login=async(u,pw)=>{await p.fill('#lu',u);await p.fill('#lp',pw);await p.click('#loginForm button[type=submit]');await p.waitForTimeout(150)};
const out=async()=>{await p.click('[data-act=logout]');await p.waitForTimeout(80);if(await p.$('[data-act=forceOut]'))await p.click('[data-act=forceOut]');await p.waitForTimeout(60)};
const toast=()=>p.textContent('#toast');const close=()=>p.click('[data-close]');
const shift=async()=>{await p.click('[data-go=vender]');if(await p.$('[data-act=openShift]'))await p.click('[data-act=openShift]')};
const tile=n=>p.locator('.tile',{hasText:n}).first().click();
const lastSale=async()=>{const d=await db();return d.sales[d.sales.length-1]};
const prodBy=async n=>(await db()).products.find(x=>x.name===n);
await p.goto(URL);await p.waitForTimeout(400);

// datos de ejemplo coherentes
let d=await db();ok('Ninguna venta de ejemplo con fecha futura',d.sales.every(s=>s.t<=Date.now()));
ok('Numeración de ventas en orden cronológico',d.companies.every(c=>{const l=d.sales.filter(s=>s.cid===c.id).sort((a,b)=>a.t-b.t).map(s=>+s.num.split('-')[1]);return l.every((v,i)=>!i||v>l[i-1])}));

// A) venta exacta en Bs sin IGTF (Bodega)
await login('esquina.caja','1111');await shift();
const ace0=await prodBy('Aceite 1 L');await tile('Aceite');await tile('Aceite');
await p.click('[data-act=pay]');await p.click('[data-k=ves]');ok('Monto sugerido en Bs correcto',(await p.inputValue('#pamt'))==='1855.00',await p.inputValue('#pamt'));
await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');let s=await lastSale();
ok('Subtotal, IVA y total correctos (2 × $3.20 + 16%)',s.sub===640&&s.iva===102&&s.total===742,JSON.stringify([s.sub,s.iva,s.total]));
ok('Sin IGTF en comercio que no lo cobra',!s.igtf);ok('Existencia descontada',(await prodBy('Aceite 1 L')).stock===ace0.stock-2);
ok('Comprobante muestra total en Bs',(await p.textContent('.inv-doc')).includes('Bs 1.855,00'));await close();
// B) pago de más en Bs con vuelto en Bs y caja esperada
await tile('Harina');await p.click('[data-act=pay]');await p.click('[data-k=ves]');await p.fill('#pamt','500');await p.click('[data-act=padd]');await p.click('[data-act=vc][data-c=VES]');
ok('Vuelto en Bs calculado',(await p.textContent('.pstat')).includes('Bs 200,00'),await p.textContent('.pstat'));await p.click('[data-act=confirmSale]');await close();
await p.click('[data-go=caja]');ok('Caja esperada en Bs = fondo + ventas − vuelto (Bs 2.655,00)',(await p.textContent('.kpis')).includes('Bs 2.655,00'),await p.textContent('.kpis'));
// C) crédito exige cliente
await p.click('[data-go=vender]');await tile('Harina');await p.click('[data-act=pay]');await p.click('[data-k=credito]');ok('Crédito sin cliente bloqueado',!(await p.isEnabled('[data-act=padd]')));await close();
await p.fill('#pcq','José Pérez');await p.dispatchEvent('#pcq','input');await p.locator('[data-act=pickCust]').first().click();d=await db();const jose=d.customers.find(k=>k.name==='José Pérez');
await p.click('[data-act=pay]');await p.click('[data-k=credito]');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');const credSale=await lastSale();await close();
// D) cierre de turno exacto
await p.click('[data-go=caja]');await p.fill('[data-in=den][data-c=ves][data-d="500"]','5');await p.dispatchEvent('[data-in=den][data-c=ves][data-d="500"]','input');
await p.fill('[data-in=den][data-c=ves][data-d="100"]','1');await p.dispatchEvent('[data-in=den][data-c=ves][data-d="100"]','input');
await p.fill('[data-in=den][data-c=ves][data-d="50"]','1');await p.dispatchEvent('[data-in=den][data-c=ves][data-d="50"]','input');
await p.fill('[data-in=den][data-c=ves][data-d="5"]','1');await p.dispatchEvent('[data-in=den][data-c=ves][data-d="5"]','input');
await p.fill('[data-in=den][data-c=usd][data-d="20"]','1');await p.dispatchEvent('[data-in=den][data-c=usd][data-d="20"]','input');
await p.fill('[data-in=den][data-c=usd][data-d="5"]','-3');await p.dispatchEvent('[data-in=den][data-c=usd][data-d="5"]','input');
ok('Billetes negativos no restan',(await p.textContent('#den-usd'))==='$20.00',await p.textContent('#den-usd'));
await p.click('[data-act=closeShift]');ok('Turno cuadrado al contar exacto',(await toast()).includes('cuadra'),await toast());await out();

// E) devoluciones (administrador)
await login('esquina.admin','1234');await p.click('[data-go=ventas]');
const bal0=await p.evaluate(([k,id])=>{const d=JSON.parse(localStorage.getItem(k));return d},[KEY,jose.id]);
await p.locator('tr.click',{hasText:credSale.num}).click();await p.click('[data-act=returnSale]');
const opts=await p.$$eval('#rt-m option',o=>o.map(x=>x.value));ok('Venta a crédito: solo se descuenta de la deuda',opts.join()==='nc',opts.join());
await p.locator('[data-in=rq]').first().fill('1');await p.dispatchEvent('[data-in=rq]','input');await p.click('[data-act=saveReturn]');await close();
d=await db();const ncr=d.credits[d.credits.length-1];ok('Nota de crédito numerada',ncr.num==='NC-BLE-00001',ncr.num);
ok('Estado de la venta: devuelta',d.sales.find(x=>x.id===credSale.id).status==='devuelta');
await p.click('[data-go=clientes]');await p.locator('tr.click',{hasText:'José Pérez'}).click();ok('Deuda del cliente vuelve a $0.00 tras devolver todo',(await p.textContent('.kpis')).includes('$0.00'),await p.textContent('.kpis'));await close();
// reembolso en efectivo exige turno
await p.click('[data-go=ventas]');const cashSale=d.sales.filter(x=>x.cid==='c1'&&x.status==='ok'&&x.pays[0].m==='usd').pop();
await p.click('[data-act=vF][data-f="30"]');await p.locator('tr.click',{hasText:cashSale.num}).click();await p.click('[data-act=returnSale]');await p.locator('[data-in=rq]').first().fill('1');await p.dispatchEvent('[data-in=rq]','input');
await p.click('[data-act=saveReturn]');ok('Reembolso en efectivo exige turno abierto',(await toast()).includes('Abre tu turno'));
// sin reponer al inventario
const it=cashSale.items[0];const st0=(await db()).products.find(x=>x.id===it.pid).stock;await p.selectOption('#rt-m','pm');await p.uncheck('#rt-s');await p.click('[data-act=saveReturn]');await close();
ok('Devolución sin reponer no cambia existencia',(await db()).products.find(x=>x.id===it.pid).stock===st0);

// F) IVA configurable
await p.click('[data-go=config]');await p.fill('#cf-i','0');await p.click('[data-act=saveCfg]');await shift();await tile('Aceite');await p.click('[data-act=pay]');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');s=await lastSale();
ok('IVA 0% se aplica a nuevas ventas',s.iva===0,s.iva);await close();await p.click('[data-go=config]');await p.fill('#cf-i','16');await p.click('[data-act=saveCfg]');
await p.fill('#cf-i','150');await p.click('[data-act=saveCfg]');ok('IVA fuera de rango rechazado',(await toast()).includes('entre 0 y 100'));
// G) abonos y edición de cliente con lista personalizada
await shift();await p.fill('#pcq','José Pérez');await p.dispatchEvent('#pcq','input');await p.locator('[data-act=pickCust]').first().click();await tile('Harina');await p.click('[data-act=pay]');await p.click('[data-k=credito]');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');await close();
 await p.click('[data-go=clientes]');await p.locator('tr.click',{hasText:'José Pérez'}).click();ok('Venta a crédito genera deuda de $1.20',(await p.textContent('.kpis')).includes('$1.20'),await p.textContent('.kpis'));await p.fill('#rc-a','9999');await p.click('[data-act=saveRc]');ok('Abono mayor que la deuda rechazado',(await toast()).includes('supera'));
 await p.fill('#rc-a','1.20');await p.click('[data-act=saveRc]');ok('Abono exacto salda la deuda',(await p.textContent('.kpis')).includes('$0.00'));await close();
await p.click('[data-go=precios]');await p.click('[data-act=newList]');await p.fill('#nl-n','Distribuidor VIP');await p.fill('#nl-p','10');await p.click('[data-act=saveList]');
await p.click('[data-go=clientes]');await p.locator('tr.click',{hasText:'Luisa'}).click();await p.click('[data-act=newCust][data-id]');await p.selectOption('#nk-l','distribuidor-vip');await p.click('[data-act=saveCust]');
ok('Cliente editado con lista personalizada',(await p.textContent('#view')).includes('Distribuidor VIP'));
await shift();await p.fill('#pcq','Luisa Mendoza');await p.dispatchEvent('#pcq','input');await p.locator('[data-act=pickCust]').first().click();await tile('Harina');await p.click('[data-act=pay]');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');s=await lastSale();
ok('Venta usa el precio de la lista del cliente ($1.08)',s.items[0].price===108,s.items[0].price);ok('Comprobante muestra el nombre de la lista',(await p.textContent('.inv-doc')).includes('Lista: Distribuidor VIP'));await close();
// H) productos, compras e importación
await p.click('[data-go=inventario]');await p.click('.tools [data-act=editProd]');await p.fill('#ep-c','1000');await p.fill('#ep-n','Duplicado');await p.fill('#ep-l-detal','1');await p.click('[data-act=saveProd]');ok('Código de producto duplicado rechazado',(await toast()).includes('Ya existe'));
await p.fill('#ep-c','7777');await p.fill('#ep-n','=HYPERLINK("http://x","clic")');await p.fill('#ep-co','1');await p.fill('#ep-l-detal','2');await p.click('[data-act=saveProd]');
await p.click('[data-go=compras]');await p.click('.tools [data-act=newPurchase]');await p.fill('#pl-q','10');await p.fill('#pl-c','-1');await p.click('[data-act=addPl]');ok('Costo negativo rechazado en compras',(await toast()).includes('negativo'));
const h0=await prodBy('Harina de maíz 1 kg');await p.selectOption('#pl-p',h0.id);await p.fill('#pl-q','10');await p.fill('#pl-c','1.00');await p.click('[data-act=addPl]');await p.click('[data-act=savePurchase]');
const h1=await prodBy('Harina de maíz 1 kg');ok('Compra suma existencia y actualiza costo',h1.stock===h0.stock+10&&h1.cost===100,[h0.stock,h1.stock,h1.cost]);
await p.click('[data-go=inventario]');await p.click('[data-act=importProds]');await p.fill('#imp-t','9001;Galletas;Víveres;0,80;1.234,56;5\n9001;Repetido;Víveres;1;2;3\n9002;Malo;X;1;abc;3');await p.click('[data-act=doImport]');
const g=await prodBy('Galletas');ok('Importación lee 1.234,56 correctamente',g&&g.prices.detal===123456,g&&g.prices.detal);ok('Importación omite repetidos e inválidos',(await toast()).includes('2 filas omitidas'),await toast());
await p.click('[data-act=kardex]');ok('Movimientos incluyen devoluciones',(await p.textContent('.sheet')).includes('Devolución NC-BLE'));await close();
// I) reportes y CSV
await p.click('[data-go=reportes]');
for(const k of ['dia','producto','metodo','vendedor','libro','compras','inventario','cobrar']){await p.click('[data-k='+k+']');const rows=await p.$$eval('.inv-doc tbody tr',r=>r.length);ok('Reporte con datos: '+k,rows>1||(k==='cobrar'&&rows===1),rows)}
await p.click('[data-k=inventario]');const totRow=await p.$$eval('.inv-doc tbody tr:last-child td',t=>t.map(x=>x.textContent));ok('Totales sin sumar precios unitarios',totRow[4]===''&&totRow[6]==='',totRow.join('|'));
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=repCsv]')]);const csv=fs.readFileSync(await dl.path(),'utf8');
ok('CSV descargado con encabezados',csv.includes('Código;Producto'));ok('CSV neutraliza fórmulas de Excel',csv.includes(`'=HYPERLINK`)&&!/;=HYPERLINK/.test(csv));
await p.click('[data-k=libro]');const lb=await p.$$eval('.inv-doc tbody tr',r=>r.map(x=>[...x.children].map(c=>c.textContent)));ok('Libro de ventas incluye notas de crédito en negativo',lb.some(r=>r[1]==='Nota de crédito'&&r[9].startsWith('-$')));
await p.fill('#rf','');await p.dispatchEvent('#rf','change');ok('Fecha vacía no rompe el reporte',(await p.$$eval('.inv-doc tbody tr',r=>r.length))>0);
await out();
// J) IGTF (Ferretería)
await login('tornillo.ventas','2222');await shift();await tile('Martillo');await p.click('[data-act=pay]');await p.fill('#pamt','20');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');s=await lastSale();
ok('IGTF solo sobre lo cobrado, no sobre el vuelto',s.igtf===30&&s.change===984,JSON.stringify([s.igtf,s.change]));await close();
ok('Empleado no puede cambiar la lista de precios',await p.$eval('#plist',e=>e.disabled));await out();
console.log('Errores de página:',JSON.stringify(errs));await ctx.close();

// K) teléfono: todas las pantallas de los tres roles sin desbordar
const m=await b.newContext({viewport:{width:390,height:844}});const q=await m.newPage();const e2=[];q.on('pageerror',e=>e2.push(e.message));q.on('console',x=>x.type()==='error'&&e2.push(x.text()));
await q.goto(URL);await q.waitForTimeout(300);let worst=[];
for(const [u,pw] of [['superadmin','admin123'],['tornillo.admin','1234'],['tornillo.ventas','2222']]){await q.fill('#lu',u);await q.fill('#lp',pw);await q.click('#loginForm button[type=submit]');await q.waitForTimeout(150);
 const views=await q.$$eval('.nav button',b=>b.map(x=>x.dataset.go));for(const v of views){await q.click('[data-go='+v+']');await q.waitForTimeout(80);const w=await q.evaluate(()=>document.documentElement.scrollWidth);if(w>390)worst.push(u+':'+v+'='+w)}
 await q.click('[data-act=logout]');await q.waitForTimeout(80);if(await q.$('[data-act=forceOut]'))await q.click('[data-act=forceOut]')}
ok('Teléfono: ninguna pantalla se desborda',!worst.length,worst.join(' '));ok('Teléfono: sin errores de página',!e2.length,e2.join(' '));await b.close();
const f=R.filter(r=>r[0]!=='OK ');R.forEach(r=>console.log(r[0],'|',r[1],r[0]!=='OK '?'| '+r[2]:''));console.log(`\nTOTAL ${R.length} pruebas, ${f.length} fallas`)})();
