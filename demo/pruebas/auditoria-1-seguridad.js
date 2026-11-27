// Auditoría parte 1: sesión, permisos, multi-comercio, XSS, sin conexión, inactividad
const {chromium}=require('playwright');
const URL='file:///home/user/caja-clara-pro/caja-clara.html';const KEY='cajaclara-pro-v2';
const R=[];const ok=(n,c,d='')=>{R.push([c?'OK ':'FALLA',n,d]);};
(async()=>{const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:1280,height:860}});const p=await ctx.newPage();const errs=[];
p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
p.on('dialog',d=>{errs.push('dialog:'+d.message());d.dismiss()});
const db=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);
const login=async(u,pw)=>{await p.fill('#lu',u);await p.fill('#lp',pw);await p.click('#loginForm button[type=submit]');await p.waitForTimeout(120)};
const quick=async u=>{await p.click(`[data-u="${u}"]`);await p.waitForTimeout(150)};
const out=async()=>{if(await p.$('[data-act=unimp]'))await p.click('[data-act=unimp]');if(await p.$('[data-act=logout]'))await p.click('[data-act=logout]');await p.waitForTimeout(100);if(await p.$('[data-act=forceOut]'))await p.click('[data-act=forceOut]');await p.waitForTimeout(80)};
const toast=()=>p.textContent('#toast');
const inject=async(html)=>{await p.evaluate(h=>{const d=document.createElement('div');d.innerHTML=h;document.body.appendChild(d);d.firstChild.click();d.remove()},html);await p.waitForTimeout(80);return toast()};
await p.goto(URL);await p.waitForTimeout(400);

// --- inicio de sesión
await login('tornillo.admin','mala');ok('Clave incorrecta rechazada',(await p.textContent('#lerr')).includes('incorrectos'));
for(let i=0;i<4;i++)await login('tornillo.admin','mala');await login('tornillo.admin','1234');
ok('Bloqueo tras 5 intentos fallidos',(await p.textContent('#lerr')).includes('Demasiados intentos'),await p.textContent('#lerr'));
await login('TORNILLO.VENTAS','2222');ok('Usuario sin distinguir mayúsculas',!!(await p.$('[data-act=logout]')));
await p.reload();await p.waitForTimeout(300);ok('La sesión se mantiene al recargar',!!(await p.$('[data-act=logout]')));
await out();

// --- separación entre comercios (carrito y cliente no pasan a otro comercio)
await quick('esquina.admin');await p.click('[data-go=vender]');if(await p.$('[data-act=openShift]'))await p.click('[data-act=openShift]');
await p.locator('.tile').nth(0).click();await p.fill('#pcq','a');await p.dispatchEvent('#pcq','input');await p.locator('[data-act=pickCust]').first().click();await out();
await quick('tornillo.admin');await p.click('[data-go=vender]');if(await p.$('[data-act=openShift]'))await p.click('[data-act=openShift]');
ok('El carrito no pasa a otro comercio',(await p.textContent('#cart')).toLowerCase().includes('toca un producto'));
ok('El cliente seleccionado no pasa a otro comercio',!(await p.$('[data-act=unpickCust]')));
await out();

// --- super admin: crear comercio, accesos, suspender, entrar a dar soporte
await quick('superadmin');await p.click('[data-go=sa-comercios]');await p.click('[data-act=newComp]');
await p.fill('#cn','Farmacia <b>Prueba</b>');await p.dispatchEvent('#cn','input');await p.fill('#ct','Farmacia');await p.fill('#an','Ana Admin');await p.fill('#cpx','F@1!');
const au=await p.inputValue('#au');await p.click('[data-act=saveComp]');await p.waitForTimeout(150);
const pass=(await p.$$eval('.cred code',c=>c.map(x=>x.textContent)))[1];
ok('Contraseña generada fuerte (10 caracteres)',pass&&pass.length===10,pass);
let d=await db();const nc=d.companies[d.companies.length-1];
ok('Prefijo saneado',nc.prefix==='F1',nc.prefix);ok('Nuevo comercio con numeración de notas de crédito',nc.ncNext===1);
await p.click('[data-close]');
ok('Nombre con HTML se muestra como texto',(await p.textContent('#saRows')).includes('Farmacia <b>Prueba</b>'));
// suspender
await p.locator('tr',{hasText:'Farmacia'}).locator('[data-act=compView]').click();await p.click('[data-act=toggleComp]');await p.click('[data-close]');await out();
await login(au,pass);ok('Comercio suspendido no puede entrar',(await p.textContent('#lerr')).includes('suspendido'));
await quick('superadmin');await p.click('[data-go=sa-comercios]');await p.locator('tr',{hasText:'Farmacia'}).locator('[data-act=compView]').click();await p.click('[data-act=toggleComp]');await p.click('[data-close]');await out();
await login(au,pass);ok('Comercio reactivado sí puede entrar',!!(await p.$('[data-act=logout]')));
// suspender mientras hay sesión y recargar
await out();await login(au,pass);await p.evaluate(k=>{const d=JSON.parse(localStorage.getItem(k));d.companies[d.companies.length-1].status='suspendido';localStorage.setItem(k,JSON.stringify(d))},KEY);
await p.reload();await p.waitForTimeout(300);ok('Al suspender, la sesión abierta se cierra al recargar',!(await p.$('[data-act=logout]')));
await p.evaluate(k=>{const d=JSON.parse(localStorage.getItem(k));d.companies[d.companies.length-1].status='activo';localStorage.setItem(k,JSON.stringify(d))},KEY);await p.reload();await p.waitForTimeout(300);
// nueva clave invalida la anterior
await quick('superadmin');await p.click('[data-go=sa-usuarios]');await p.locator('tr',{hasText:'tornillo.ventas'}).locator('[data-act=resetPass]').click();
const np=(await p.$$eval('.cred code',c=>c.map(x=>x.textContent)))[1];await p.click('[data-close]');await out();
await login('tornillo.ventas','2222');ok('La clave anterior deja de funcionar',(await p.textContent('#lerr')).includes('incorrectos'));
await login('tornillo.ventas',np);ok('La clave nueva funciona',!!(await p.$('[data-act=logout]')));await out();
// entrar como administrador y volver
await quick('superadmin');await p.click('[data-go=sa-comercios]');await p.locator('tr',{hasText:'Ferretería'}).locator('[data-act=imp]').click();await p.waitForTimeout(150);
ok('Entrar como administrador muestra el aviso',!!(await p.$('[data-act=unimp]')));
d=await db();ok('Queda registrado que el super admin entró',d.log.some(l=>/Entró como administrador/.test(l.action)));
await p.click('[data-act=unimp]');ok('Vuelve al panel del super admin',(await p.textContent('h1'))==='Comercios');
await out();

// --- permisos: acciones forzadas desde la consola del navegador
await login('tornillo.ventas',np);
const nav=await p.$$eval('.nav button',b=>b.map(x=>x.dataset.go));ok('Empleado no ve secciones de administrador',!nav.some(v=>['dash','compras','precios','reportes','usuarios','config','auditoria','proveedores'].includes(v)),nav.join(','));
const tries=[['savePrices',''],['bulkPrice',''],['saveProd',''],['doImport',''],['returnSale','data-id="x"'],['verify','data-id="x" data-i="0"'],['saveCfg',''],['imp','data-id="c1"'],['toggleComp','data-id="c1"'],['kardex',''],['savePurchase',''],['newSup','']];
for(const [a,attr] of tries){const t=await inject(`<button data-act="${a}" ${attr}></button>`);ok('Empleado bloqueado: '+a,(t||'').includes('No tienes permiso'),t)}
d=await db();const adminT=d.users.find(u=>u.user==='tornillo.admin');
let t=await inject(`<button data-act="resetPass" data-id="${adminT.id}"></button>`);ok('Empleado no puede cambiar la clave del administrador',(t||'').includes('No tienes permiso'));
await out();await quick('tornillo.admin');
t=await inject(`<button data-act="resetPass" data-id="u-super"></button>`);ok('Administrador no puede cambiar la clave del super admin',(t||'').includes('No tienes permiso'));
const esqA=d.users.find(u=>u.user==='esquina.caja');t=await inject(`<button data-act="toggleUser" data-id="${esqA.id}"></button>`);ok('Administrador no puede tocar usuarios de otro comercio',(t||'').includes('No tienes permiso'));
t=await inject(`<button data-act="imp" data-id="c1"></button>`);ok('Administrador no puede entrar a otro comercio',(t||'').includes('No tienes permiso'));

// --- XSS: datos maliciosos en todos los campos de texto
const X='<img src=x onerror="window.__xss=1">';
await p.click('[data-go=inventario]');await p.click('.tools [data-act=editProd]');await p.fill('#ep-c','X1');await p.fill('#ep-n',X);await p.fill('#ep-k',X);await p.fill('#ep-co','1');await p.fill('#ep-l-detal','2');await p.click('[data-act=saveProd]');
await p.click('[data-go=clientes]');await p.click('[data-act=newCust]');await p.fill('#nk-n',X);await p.fill('#nk-d','"><svg onload=window.__xss=2>');await p.fill('#nk-p','1');await p.click('[data-act=saveCust]');
await p.click('[data-go=proveedores]');await p.click('[data-act=newSup]');await p.fill('#ns-n',X);await p.click('[data-act=saveSup]');
await p.click('[data-go=precios]');await p.click('[data-act=newList]');await p.fill('#nl-n','Mayor"><img src=x onerror=window.__xss=3>');await p.click('[data-act=saveList]');
ok('Lista de precios con caracteres peligrosos rechazada',(await toast()).includes('Usa solo letras'));
await p.fill('#nl-n','Distribuidor VIP');await p.click('[data-act=saveList]');ok('Lista con espacios aceptada',(await toast()).includes('creada'));
await p.click('[data-go=config]');await p.fill('#cf-a',X);await p.click('[data-act=saveCfg]');
for(const v of ['dash','vender','ventas','caja','compras','inventario','precios','clientes','proveedores','reportes','usuarios','auditoria','config']){await p.click('[data-go='+v+']');await p.waitForTimeout(60)}
await p.click('[data-go=vender]');if(await p.$('[data-act=openShift]'))await p.click('[data-act=openShift]');await p.fill('#pq','X');await p.waitForTimeout(80);
await p.locator('.tile').first().click();await p.click('[data-act=pay]');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');await p.waitForTimeout(150);await p.click('[data-close]');
await p.click('[data-go=clientes]');await p.locator('tr.click').last().click();await p.click('[data-close]');
await p.click('[data-go=reportes]');for(const k of ['dia','producto','metodo','vendedor','libro','compras','inventario','cobrar'])await p.click('[data-k='+k+']');
await p.click('[data-go=auditoria]');
const xss=await p.evaluate(()=>window.__xss);ok('Ningún código inyectado se ejecutó (XSS)',xss===undefined,'window.__xss='+xss);
await out();

// --- sin conexión
await quick('tornillo.admin');await p.click('[data-go=vender]');if(await p.$('[data-act=openShift]'))await p.click('[data-act=openShift]');
await p.click('[data-act=netOff]');await p.locator('.tile:not([disabled])').first().click();await p.click('[data-act=pay]');await p.click('[data-act=padd]');await p.click('[data-act=confirmSale]');await p.click('[data-close]');
ok('Sin conexión: se cuentan operaciones pendientes',/por sincronizar/.test(await p.textContent('#net')),await p.textContent('#net'));
await p.click('[data-act=netOn]');await p.waitForTimeout(2300);d=await db();ok('Al volver la conexión se sincroniza',d.pending.length===0&&/sincronizado/.test(await p.textContent('#net')));
await ctx.setOffline(true);await p.waitForTimeout(200);ok('Detecta corte real de internet',/Sin internet/.test(await p.textContent('#net')));await ctx.setOffline(false);await p.waitForTimeout(2300);
await out();

// --- reinicio de la demo pide confirmación
await p.click('[data-act=reset]');ok('Reiniciar la demo pide confirmación',!(await p.$eval('#ov',e=>e.hidden)));await p.click('[data-close]');
console.log('Errores de página:',JSON.stringify(errs));await ctx.close();

// --- inactividad (reloj simulado)
const c2=await b.newContext();const q=await c2.newPage();await q.clock.install();await q.goto(URL);await q.waitForTimeout(300);
await q.fill('#lu','esquina.caja').catch(()=>{});await q.fill('#lp','1111').catch(()=>{});await q.click('#loginForm button[type=submit]').catch(()=>{});await q.waitForTimeout(200);
const inBefore=!!(await q.$('[data-act=logout]'));await q.clock.fastForward('16:00');await q.waitForTimeout(200);
ok('Cierra la sesión tras 15 minutos sin uso',inBefore&&!(await q.$('[data-act=logout]')));await c2.close();
await b.close();
const f=R.filter(r=>r[0]!=='OK ');R.forEach(r=>console.log(r[0],'|',r[1],r[2]&&r[0]!=='OK '?'| '+r[2]:''));console.log(`\nTOTAL ${R.length} pruebas, ${f.length} fallas`)})();
