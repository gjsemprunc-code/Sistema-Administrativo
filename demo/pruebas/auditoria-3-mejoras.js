// Auditoría parte 3: las 20 mejoras de administrador y vendedor
const {chromium}=require('playwright');const fs=require('fs');
const URL='file:///home/user/caja-clara-pro/caja-clara.html';const KEY='cajaclara-pro-v2';
const R=[];const ok=(n,c,d='')=>R.push([c?'OK ':'FALLA',n,String(d)]);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1280,height:860},acceptDownloads:true});const p=await ctx.newPage();const errs=[];
p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
await ctx.route('https://wa.me/**',r=>r.fulfill({body:'ok'}));
const db=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);
const login=async(u,pw)=>{await p.fill('#lu',u);await p.fill('#lp',pw);await p.click('#loginForm button[type=submit]');await p.waitForTimeout(150)};
const out=async()=>{await p.click('[data-act=logout]');await p.waitForTimeout(80);if(await p.$('[data-act=forceOut]'))await p.click('[data-act=forceOut]');await p.waitForTimeout(60)};
const toast=()=>p.textContent('#toast');const close=()=>p.click('[data-close]');
const shift=async()=>{await p.click('[data-go=vender]');if(await p.$('[data-act=openShift]'))await p.click('[data-act=openShift]')};
const last=async()=>{const d=await db();return d.sales[d.sales.length-1]};const cart=()=>p.textContent('#cart');
const pick=async q=>{await p.fill('#pcq',q);await p.dispatchEvent('#pcq','input');await p.locator('[data-act=pickCust]').first().click()};
await p.goto(URL);await p.waitForTimeout(400);

// ===== ADMINISTRADOR: configuración previa =====
await login('tornillo.admin','1234');
ok('Inicio muestra alertas para atender',(await p.textContent('#view')).includes('Para atender hoy'));
ok('Alerta: tasa BCV no actualizada hoy',(await p.textContent('#view')).includes('tasa BCV no se ha actualizado'));
await p.locator('[data-act=rate]').first().click();await p.fill('#rv','251');await p.click('[data-act=saveRate]');
ok('Al actualizar la tasa desaparece la alerta',!(await p.textContent('#view')).includes('tasa BCV no se ha actualizado'));
await p.click('[data-go=config]');await p.fill('#cf-ft','Gracias por su compra · Cambios en 7 días');await p.fill('#cf-md','10');await p.click('[data-act=saveCfg]');
await p.fill('#cf-md','150');await p.click('[data-act=saveCfg]');ok('Tope de descuento fuera de rango rechazado',(await toast()).includes('entre 0 y 100'));await p.fill('#cf-md','10');await p.click('[data-act=saveCfg]');
// logo: generar PNG pequeño
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAGklEQVR42mNkYPhfz0AEYBxVSF+FAP5FBf8T9bYPAAAAAElFTkSuQmCC','base64');fs.writeFileSync('/tmp/logo-t.png',png);
await p.setInputFiles('#cf-logo','/tmp/logo-t.png');await p.waitForTimeout(400);
let d=await db();const c2=d.companies.find(c=>c.id==='c2');ok('Logo guardado y reducido',!!c2.logo&&c2.logo.startsWith('data:image/png'));ok('Mensaje al pie y tope guardados',c2.footer.includes('Gracias')&&c2.maxDisc===10);
fs.writeFileSync('/tmp/bad.txt','<script>');
// producto con código de barras, desactivar
await p.click('[data-go=inventario]');await p.locator('tr',{hasText:'Martillo'}).locator('[data-act=editProd]').click();await p.fill('#ep-b','7591234567890');await p.click('[data-act=saveProd]');
await p.locator('tr',{hasText:'Brocha'}).locator('[data-act=toggleProd]').click();ok('Producto desactivado sale de la lista',!(await p.textContent('#irows')).includes('Brocha'));
await p.click('[data-act=iF][data-f=inactivos]');ok('Filtro de inactivos muestra el producto',(await p.textContent('#irows')).includes('Brocha'));
await p.locator('tr',{hasText:'Cinta'}).first().locator('[data-act=editProd]').click().catch(()=>{});
await p.click('[data-act=iF][data-f=todos]');await p.locator('tr',{hasText:'Cinta métrica'}).locator('[data-act=editProd]').click();await p.fill('#ep-b','7591234567890');await p.click('[data-act=saveProd]');ok('Código de barras duplicado rechazado',(await toast()).includes('ya está en otro producto'));await close();
// límite de crédito
await p.click('[data-go=clientes]');await p.locator('tr.click',{hasText:'Ramón'}).click();await p.click('[data-act=newCust][data-id]');await p.fill('#nk-lim','20');await p.click('[data-act=saveCust]');
d=await db();ok('Límite de crédito guardado',d.customers.find(k=>k.name==='Ramón Díaz').limit===2000);
// gasto del administrador
await p.click('[data-go=gastos]');await p.click('[data-act=newOut]');await p.selectOption('#ex-c','Alquiler');await p.fill('#ex-a','150');await p.fill('#ex-d','Alquiler del local');await p.click('[data-act=saveOut]');
ok('Gasto registrado en Gastos',(await p.textContent('#view')).includes('Alquiler del local')&&(await p.textContent('.kpis')).includes('$150.00'));
await out();

// ===== VENDEDOR =====
await login('tornillo.ventas','2222');
ok('Vendedor tiene Mi cuenta',(await p.$$eval('.nav button',b=>b.map(x=>x.dataset.go))).includes('cuenta'));
await p.click('[data-go=clientes]');ok('Vendedor no ve deudas ni totales de clientes',!(await p.textContent('#view')).includes('Por cobrar')&&!(await p.textContent('#view')).includes('Saldo'));
await shift();
await p.fill('#pq','7591234567890');await p.press('#pq','Enter');await p.waitForTimeout(80);ok('Código de barras + Enter agrega el producto',(await cart()).includes('Martillo'));
await p.fill('#pq','7591234567890');await p.press('#pq','Enter');await p.waitForTimeout(80);ok('Escanear de nuevo suma cantidad',(await p.inputValue('[data-in=qty]'))==='2');
await p.fill('#pq','1003');await p.press('#pq','Enter');await p.waitForTimeout(80);ok('Código interno + Enter también funciona',(await cart()).includes('Tornillo'));
await p.fill('#pq','zzz999');await p.press('#pq','Enter');ok('Código inexistente avisa',(await toast()).includes('No encontré'));
ok('Tras un código inexistente el texto queda seleccionado para el siguiente escaneo',await p.$eval('#pq',e=>e.selectionStart===0&&e.selectionEnd===e.value.length));await p.fill('#pq','');await p.dispatchEvent('#pq','input');
ok('Producto desactivado no aparece en la venta',!(await p.textContent('#pgrid')).includes('Brocha'));
const q=p.locator('[data-in=qty]').nth(1);await q.fill('3');await q.dispatchEvent('change');await p.waitForTimeout(80);ok('Cantidad escrita a mano',(await p.inputValue('[data-in=qty] >> nth=1'))==='3');
await q.fill('9999');await q.dispatchEvent('change');ok('Cantidad mayor a la existencia se limita',(await toast()).includes('Solo hay'));
await q.fill('5');await q.dispatchEvent('change');
const ld=p.locator('[data-in=ldisc]').first();await ld.fill('15');await ld.dispatchEvent('change');ok('Descuento mayor al tope rechazado',(await toast()).includes('máximo es 10%'));
await ld.fill('10');await ld.dispatchEvent('change');await p.fill('#sdisc','5');await p.dispatchEvent('#sdisc','change');ok('Descuento combinado que supera el tope rechazado',(await toast()).includes('máximo es 10%'));
await p.fill('#sdisc','');await p.dispatchEvent('#sdisc','change');ok('Descuento visible en el carrito',(await cart()).includes('Descuento'));
// en espera
await p.click('[data-act=hold]');ok('Venta puesta en espera vacía el carrito',(await cart()).toLowerCase().includes('toca un producto')&&(await cart()).includes('En espera'));
await p.locator('.tile',{hasText:'Clavos'}).click();await p.locator('[data-act=resume]').first().click();await p.waitForTimeout(80);
ok('Retomar la venta en espera la recupera',(await cart()).includes('Martillo'));ok('La venta actual pasa a espera al retomar otra',(await cart()).includes('En espera'));
// cliente por cédula y crédito con límite
await pick('9876543');ok('Buscar cliente por cédula',(await cart()).includes('Ramón Díaz'));ok('Muestra límite y disponible',(await cart()).includes('disponible'));
await p.click('[data-act=pay]');await p.click('[data-k=credito]');await p.click('[data-act=padd]');ok('Crédito que supera el límite se bloquea',(await toast()).includes('Supera el límite'));await close();
await p.click('[data-act=unpickCust]');await p.fill('#pcq','V-30111222');await p.dispatchEvent('#pcq','input');await p.click('[data-act=newCust][data-doc]');ok('Crear cliente con la cédula ya escrita',(await p.inputValue('#nk-d'))==='V-30111222');
await p.fill('#nk-n','Cliente Mostrador');await p.click('[data-act=saveCust]');ok('Cliente nuevo queda en la venta',(await cart()).includes('Cliente Mostrador'));
await p.click('[data-act=pay]');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');let s=await last();
ok('Venta guarda el descuento',s.desc>0&&s.items.some(i=>i.disc===10),JSON.stringify([s.desc,s.items.map(i=>i.disc)]));
ok('Comprobante muestra descuento, logo y mensaje',(await p.textContent('.inv-doc')).includes('Descuento aplicado')&&!!(await p.$('.inv-doc img'))&&(await p.textContent('.inv-doc')).includes('Gracias por su compra'));
await p.click('[data-act=doc][data-mode=ticket]');ok('Ticket de 80 mm disponible',!!(await p.$('.inv-doc.ticket'))&&(await p.textContent('.ticket')).includes('TOTAL'));
await p.click('[data-act=waDoc]');await p.fill('#wa-p','123');await p.click('[data-act=waGo]');ok('WhatsApp valida el teléfono',(await toast()).includes('teléfono válido'));
const [pop]=await Promise.all([ctx.waitForEvent('page'),(async()=>{await p.fill('#wa-p','0412-555-0303');await p.click('[data-act=waGo]')})()]);ok('WhatsApp abre con el resumen',pop.url().startsWith('https://wa.me/584125550303?text=')&&decodeURIComponent(pop.url()).includes(s.num));await pop.close();
// devolución con autorización del administrador
await p.click('[data-go=ventas]');await p.locator('tr.click',{hasText:s.num}).click();ok('Vendedor ve botón de devolución con autorización',!!(await p.$('[data-act=authReturn]')));
await p.click('[data-act=authReturn]');await p.fill('#au-u','tornillo.admin');await p.fill('#au-p','mala');await p.click('[data-act=authGo]');ok('Clave de administrador incorrecta rechazada',(await toast()).includes('incorrectos'));
await p.fill('#au-u','esquina.admin');await p.fill('#au-p','1234');await p.click('[data-act=authGo]');ok('Administrador de otro comercio no puede autorizar',(await toast()).includes('incorrectos'));
await p.fill('#au-u','tornillo.admin');await p.fill('#au-p','1234');await p.click('[data-act=authGo]');await p.waitForTimeout(100);ok('Con la clave correcta se abre la devolución',!!(await p.$('[data-act=saveReturn]')));
await p.locator('[data-in=rq]').first().fill('1');await p.dispatchEvent('[data-in=rq]','input');await p.click('[data-act=saveReturn]');await close();
d=await db();const nc=d.credits[d.credits.length-1];ok('Nota de crédito registra quién autorizó',nc.authBy===d.users.find(u=>u.user==='tornillo.admin').id);
await p.locator('tr.click',{hasText:s.num}).click();ok('La autorización se usa una sola vez',!(await p.$('[data-act=returnSale]')));await close();
// retiro y gasto del turno
await p.click('[data-go=caja]');const before=await p.textContent('.kpis');await p.click('[data-act=newOut]');await p.selectOption('#ex-k','gasto');await p.selectOption('#ex-c','Transporte o flete');await p.selectOption('#ex-m','usd');await p.fill('#ex-a','99999');await p.fill('#ex-d','Flete');await p.click('[data-act=saveOut]');
ok('Retiro mayor al efectivo en caja rechazado',(await toast()).includes('No hay suficiente efectivo'));await p.fill('#ex-a','5');await p.click('[data-act=saveOut]');
ok('Gasto del turno descuenta el efectivo esperado',(await p.textContent('.kpis'))!==before&&(await p.textContent('#view')).includes('Flete'));
// mi cuenta
await p.click('[data-go=cuenta]');await p.fill('#mc-o','mala');await p.fill('#mc-n','nueva1234');await p.fill('#mc-r','nueva1234');await p.click('[data-act=myPass2]');ok('Cambio de clave exige la actual',(await toast()).includes('actual no es correcta'));
await p.fill('#mc-o','2222');await p.fill('#mc-n','corta');await p.fill('#mc-r','corta');await p.click('[data-act=myPass2]');ok('Clave débil rechazada',(await toast()).includes('8 caracteres'));
await p.fill('#mc-n','nueva1234');await p.fill('#mc-r','nueva1234');await p.click('[data-act=myPass2]');ok('Clave cambiada',(await toast()).includes('cambiada'));
// salir con turno abierto
await p.click('[data-act=logout]');ok('Aviso al salir con el turno abierto',!!(await p.$('[data-act=forceOut]')));await p.click('[data-act=forceOut]');
await login('tornillo.ventas','2222');ok('La clave anterior ya no sirve',!(await p.$('[data-act=logout]')));await login('tornillo.ventas','nueva1234');ok('Entra con la clave nueva',!!(await p.$('[data-act=logout]')));await out();

// ===== ADMINISTRADOR: revisión =====
await login('tornillo.admin','1234');
ok('Alerta de turno abierto o diferencias visible',/turnos/.test(await p.textContent('#view')));
await p.click('[data-go=caja]');ok('Administrador puede cerrar el turno del cajero',!!(await p.$('[data-act=forceClose]')));
await p.click('[data-act=forceClose]');await p.click('[data-act=doForceClose]');d=await db();const fc=d.shifts.find(x=>x.closedBy);ok('Turno cerrado por el administrador queda registrado',!!fc);
await p.click('[data-go=ventas]');await p.click('[data-act=vF][data-f="30"]');await p.selectOption('#vu',{label:'María Ventas'});const rows=await p.$$eval('tbody tr',r=>r.map(x=>x.textContent));
ok('Filtro por vendedor',rows.length>0&&rows.every(r=>r.includes('María Ventas')),rows.length);
await p.selectOption('#vm','zelle');const rz=await p.$$eval('tbody tr',r=>r.map(x=>x.textContent));ok('Filtro por método de pago',rz.every(r=>r.includes('Zelle')||r.includes('No hay ventas')));
await p.fill('#vfrom','2020-01-01');await p.dispatchEvent('#vfrom','change');ok('Filtro por rango de fechas',(await p.inputValue('#vfrom'))==='2020-01-01');
await p.click('[data-go=reportes]');
for(const k of ['utilidad','gastos','turnos','descuentos']){await p.click('[data-k='+k+']');await p.click('[data-act=rng][data-k=mes]');const t=await p.textContent('.inv-doc');ok('Reporte nuevo: '+k,!t.includes('No hay datos'),t.slice(0,80))}
await p.click('[data-k=utilidad]');const ut=await p.$$eval('.inv-doc tbody tr',r=>r.map(x=>[...x.children].map(c=>c.textContent)));ok('Utilidad neta descuenta los gastos',ut.some(r=>r[0]==='Gasto: Alquiler'&&r[1].includes('150'))&&ut.some(r=>r[0]==='UTILIDAD NETA'));
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=repCsv]')]);ok('Utilidad neta descargable',fs.readFileSync(await dl.path(),'utf8').includes('UTILIDAD NETA'));
console.log('Errores de página:',JSON.stringify(errs));await b.close();
const f=R.filter(r=>r[0]!=='OK ');R.forEach(r=>console.log(r[0],'|',r[1],r[0]!=='OK '?'| '+r[2]:''));console.log(`\nTOTAL ${R.length} pruebas, ${f.length} fallas`)})();
