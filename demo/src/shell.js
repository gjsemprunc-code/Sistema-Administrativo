// ===== shell: login, layout, navegación, eventos =====
const VIEWS={};   // id -> {t:título, r:()=>html, after?:()=>void}
const ACT={};     // data-act -> (dataset, elemento)
const INPUT={};   // id del input -> handler

function loginHTML(){
 const demo=[['superadmin','admin123','Tú, super administrador','Crea comercios y genera los accesos'],['tornillo.admin','1234','Administrador · Ferretería El Tornillo','Reportes, compras, inventario y precios'],['tornillo.ventas','2222','Empleado · Ferretería El Tornillo','Solo vende y consulta'],['esquina.admin','1234','Administrador · Bodega La Esquina','Otro comercio, datos separados']];
 return `<div class="login"><div class="art"><div class="logo" style="width:56px;height:56px;border-radius:14px">${LOGO(32)}</div><h1>Caja Clara</h1><p>Sistema administrativo para cualquier comercio: ventas, compras, inventario, listas de precios, clientes, proveedores y reportes, en dólares y bolívares.</p><p class="note" style="color:#dfe6ff">Demo con datos de ejemplo. Todo se guarda solo en este navegador.</p></div>
 <form id="loginForm" autocomplete="off"><h2 style="margin:0;font-size:28px">Iniciar sesión</h2>
 <div class="field"><label for="lu">Usuario</label><input id="lu" autocapitalize="none"></div>
 <div class="field"><label for="lp">Contraseña</label><input id="lp" type="password"></div>
 <button class="btn big" type="submit">Entrar</button><p class="note" id="lerr" style="color:var(--red)"></p>
 <p class="fl" style="margin:8px 0 0">Usuarios de prueba (toca uno para entrar)</p>
 <div class="demo-users">${demo.map(d=>`<button type="button" data-act="quick" data-u="${d[0]}" data-p="${d[1]}"><b>${d[2]}</b><span class="sub">${d[0]} · ${d[1]} — ${d[3]}</span></button>`).join('')}</div>
 <button type="button" class="link" data-act="reset">Reiniciar datos de la demo</button></form></div>`;
}
const LOGO=sz=>`<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="#14120a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h18l-1.5 10.5a1 1 0 0 1-1 .5h-13a1 1 0 0 1-1-.5z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/></svg>`;

const FAIL={};
function doLogin(u,p){
 const k=String(u).toLowerCase(),f=FAIL[k]||{n:0,until:0};
 if(f.until>Date.now())return 'Demasiados intentos fallidos. Espera '+Math.ceil((f.until-Date.now())/1000)+' segundos.';
 const user=DB.users.find(x=>x.user.toLowerCase()===k&&x.pass===p);
 if(!user){f.n++;if(f.n>=5){f.until=Date.now()+60000;f.n=0}FAIL[k]=f;return 'Usuario o contraseña incorrectos.'}
 delete FAIL[k];
 if(!user.active)return 'Este usuario está desactivado. Habla con tu administrador.';
 if(user.cid){const c=DB.companies.find(c=>c.id===user.cid);if(c.status!=='activo')return 'El acceso de este comercio está suspendido. Contacta a soporte.'}
 resetWork();S.uid=user.id;S.imp=null;S.view=NAV[user.role][0][0];DB.session={uid:S.uid,t:Date.now()};log('Inició sesión');save();render();bump();return '';
}
function logout(why){if(S.imp){S.uid=S.imp;S.imp=null}if(me())log(why||'Cerró sesión');resetWork();S.uid=null;DB.session=null;closeM();save();render();if(why)toast(why)}
// cierre de sesión por inactividad (15 minutos)
let idleT;const IDLE=15*60*1000;const bump=()=>{clearTimeout(idleT);if(S.uid)idleT=setTimeout(()=>logout('Sesión cerrada por inactividad'),IDLE)};['click','keydown','touchstart'].forEach(e=>document.addEventListener(e,bump,{passive:true}));
function need(r){const ok=[].concat(r).includes(role());if(!ok)toast('No tienes permiso para esta acción');return ok}

function render(){
 const root=$('#root');
 if(!me()){root.innerHTML=loginHTML();return}
 if(!can(S.view))S.view=NAV[role()][0][0];
 const u=me(),v=VIEWS[S.view];const c=u.cid?co():null;
 root.innerHTML=`<div class="app"><aside class="side"><div class="brand"><div class="logo">${LOGO(22)}</div><div><b>Caja Clara</b><small>${c?esc(c.name):'Panel de la plataforma'}</small></div></div>
 <nav class="nav" aria-label="Secciones">${NAV[u.role].map(n=>`<button data-go="${n[0]}" class="${n[0]===S.view?'on':''}">${n[1]}</button>`).join('')}</nav>
 <div class="who"><span><b>${esc(u.name)}</b><span class="hide-s"> · ${ROLES[u.role]}</span></span><button data-act="logout">Salir</button></div></aside>
 <div>${S.imp?`<div class="imp">Estás viendo <b>${esc(c.name)}</b> como administrador. <button data-act="unimp">Volver a mi panel</button></div>`:''}
 <div class="topbar"><h1>${v.t}</h1>${c?'<span id="net" class="netwrap"></span>':''}${c?`<button class="rate" data-act="rate">Tasa: Bs ${num(c.rate)}</button>`:''}</div>
 <main class="main" id="view">${v.r()}</main></div></div>`;
 v.after&&v.after();if(c)netBar();
}
function go(v){S.view=v;S.q='';S.f='todos';closeM();render();scrollTo(0,0)}

// tasa (admin y empleado la ven; solo admin la cambia)
ACT.rate=()=>{const c=co();openM(mh('Tasa del día')+(isAdmin()?`<div class="field"><label for="rv">Bolívares por dólar</label><input id="rv" type="number" step="0.01" inputmode="decimal" value="${c.rate}"></div><p class="note">En la versión final la tasa oficial se carga sola varias veces al día y el administrador puede ajustarla.</p><button class="btn big" data-act="saveRate">Guardar tasa</button>`:`<p style="margin:0">La tasa de hoy es <b>Bs ${num(c.rate)}</b> por dólar.</p><p class="note">Solo el administrador puede cambiarla.</p>`))};
ACT.saveRate=()=>{const v=parseFloat(val('rv'));if(!(v>0))return toast('Escribe una tasa válida');co().rate=Math.round(v*100)/100;log('Cambió la tasa a Bs '+num(co().rate));save();closeM();render();toast('Tasa actualizada')};
ACT.logout=()=>logout();
ACT.quick=ds=>{const e=doLogin(ds.u,ds.p);if(e)toast(e)};
ACT.reset=()=>openM(mh('Reiniciar la demo')+'<p style="margin:0">Se borrarán todos los comercios, usuarios, ventas y cambios hechos en este navegador, y se cargarán los datos de ejemplo.</p><div class="tools"><button class="btn red" data-act="doReset">Sí, reiniciar</button><button class="btn ghost" data-close>Cancelar</button></div>');
ACT.doReset=()=>{try{localStorage.removeItem(KEY)}catch(e){}DB=seed();resetWork();S.uid=null;S.imp=null;closeM();save();render();toast('Datos de la demo reiniciados')};
ACT.unimp=()=>{if(!S.imp)return;log('Salió del comercio');resetWork();S.uid=S.imp;S.imp=null;S.view='sa-comercios';DB.session={uid:S.uid,t:Date.now()};save();render()};

// descarga CSV (funciona al abrir el archivo en el navegador)
function csv(name,rows){
 const safe=x=>{const s=String(x??'');return typeof x==='string'&&/^[=+\-@\t\r]/.test(s)&&!/^-?[\d.,]+$/.test(s)?"'"+s:s};
 const txt='﻿'+rows.map(r=>r.map(x=>{const s=safe(x);return /[;"\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}).join(';')).join('\n');
 try{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([txt],{type:'text/csv;charset=utf-8'}));a.download=name+'.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);toast('Descargando '+name+'.csv')}catch(e){toast('No se pudo descargar en este visor')}
}

document.addEventListener('click',e=>{
 if(e.target.id==='ov')return closeM();
 const t=e.target.closest('[data-close],[data-go],[data-act]');if(!t)return;
 if('close' in t.dataset)return closeM();
 if(t.dataset.go)return go(t.dataset.go);
 const f=ACT[t.dataset.act];if(f){e.preventDefault();f(t.dataset,t)}
});
document.addEventListener('input',e=>{const f=INPUT[e.target.id]||INPUT[e.target.dataset.in];if(f)f(e.target)});
document.addEventListener('change',e=>{const f=INPUT['ch:'+e.target.id]||INPUT['ch:'+e.target.dataset.in];if(f)f(e.target)});
document.addEventListener('submit',e=>{if(e.target.id==='loginForm'){e.preventDefault();$('#lerr').textContent=doLogin(val('lu'),$('#lp').value)}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#ov').hidden)closeM()});
