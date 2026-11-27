// ===== mejoras: alertas, gastos, mi cuenta, salida con turno abierto, reportes nuevos =====
NAV.admin.splice(NAV.admin.findIndex(n=>n[0]==='compras')+1,0,['gastos','Gastos']);
['super','admin','empleado'].forEach(r=>NAV[r].push(['cuenta','Mi cuenta']));

// ---- alertas en el inicio del administrador ----
function alertsHTML(){const c=co(),A=[];const wk=Date.now()-7*864e5;
 if(!c.rateAt||dayKey(c.rateAt)!==dayKey(Date.now()))A.push(['tag','La tasa BCV no se ha actualizado hoy','Actualizar tasa','rate','']);
 const unv=[];mine('sales').filter(s=>s.t>=wk).forEach(s=>s.pays.forEach(p=>{if(NEEDREF.includes(p.m)&&!p.ok)unv.push(p)}));if(unv.length)A.push(['pri',unv.length+' pagos con referencia por verificar contra el banco','Ir a conciliación','','caja']);
 const dif=mine('shifts').filter(s=>s.status==='cerrado'&&s.close>=wk&&(Math.abs(s.cnt.usd-s.exp.usd)>=.01||Math.abs(s.cnt.ves-s.exp.ves)>=.01));if(dif.length)A.push(['red',dif.length+' turnos cerraron con diferencia en los últimos 7 días','Ver turnos','','caja']);
 const old=mine('shifts').filter(s=>s.status==='abierto'&&Date.now()-s.open>12*36e5);if(old.length)A.push(['red',old.length+' turnos llevan más de 12 horas abiertos','Ver turnos','','caja']);
 const out=mine('products').filter(p=>active(p)&&p.stock<=0).length,low=mine('products').filter(p=>active(p)&&p.stock>0&&p.stock<=p.min).length;if(out||low)A.push(['red',(out?out+' agotados':'')+(out&&low?' y ':'')+(low?low+' por agotarse':''),'Ver inventario','','inventario']);
 const over=mine('customers').filter(k=>k.limit&&custBal(k)>k.limit);if(over.length)A.push(['red',over.length+' clientes pasaron su límite de crédito','Ver clientes','','clientes']);
 const pend=mine('purchases').filter(p=>p.status==='pendiente');if(pend.length)A.push(['tag',pend.length+' compras pendientes de pago a proveedores','Ver compras','','compras']);
 if(!A.length)return '<div class="pstat okk" style="margin-bottom:16px">Todo en orden: no hay pendientes que atender hoy.</div>';
 return `<div class="panel" style="margin-bottom:16px"><h3>Para atender hoy</h3><div class="blist">${A.map(a=>`<div class="mh" style="gap:10px;flex-wrap:wrap"><span><span class="badge ${a[0]}">!</span> ${a[1]}</span><button class="btn sm ghost" ${a[3]?`data-act="${a[3]}"`:`data-go="${a[4]}"`}>${a[2]}</button></div>`).join('')}</div></div>`}
const _dash=VIEWS.dash.r;VIEWS.dash.r=function(){return alertsHTML()+_dash.call(this)};
const _saveRate=ACT.saveRate;ACT.saveRate=ds=>{if(!need('admin'))return;co().rateAt=Date.now();_saveRate(ds)};

// ---- gastos ----
VIEWS.gastos={t:'Gastos',r(){const now=new Date();const l=mine('expenses').sort((a,b)=>b.t-a.t);const mo=l.filter(x=>new Date(x.t).getMonth()===now.getMonth()&&new Date(x.t).getFullYear()===now.getFullYear());
 const g=mo.filter(x=>x.kind!=='retiro'),r=mo.filter(x=>x.kind==='retiro');const tg=g.reduce((a,x)=>a+x.usd,0);const by={};g.forEach(x=>by[x.cat]=(by[x.cat]||0)+x.usd);const mx=Math.max(1,...Object.values(by));
 return `<div class="kpis"><div class="kpi hi"><small>Gastos del mes</small><span class="num">${f$(tg)}</span><em>${g.length} registros</em></div><div class="kpi"><small>Retiros del dueño este mes</small><span class="num">${f$(r.reduce((a,x)=>a+x.usd,0))}</span><em>no son gasto del negocio</em></div></div>
 <div class="cols"><div class="panel"><div class="mh"><h3 style="margin:0">Registro</h3><button class="btn sm" data-act="newOut" data-admin="1">+ Registrar gasto</button></div><div class="scroll"><table><thead><tr><th>Fecha</th><th>Concepto</th><th class="hide-s">Registró</th><th class="r">Monto</th></tr></thead><tbody>${l.slice(0,100).map(x=>`<tr><td class="sub">${fdate(x.t)}</td><td>${x.kind==='retiro'?'<span class="badge">Retiro</span> ':''}${esc(x.cat)}<br><span class="sub">${esc(x.desc)}${x.shiftId?' · desde caja':''}</span></td><td class="hide-s sub">${esc(uName(x.uid))}</td><td class="r">${fN(x.native,M[x.m].cur)}<br><span class="sub">${f$(x.usd)}</span></td></tr>`).join('')||'<tr><td colspan="4" class="empty">Aún no hay gastos registrados.</td></tr>'}</tbody></table></div></div>
 <div class="panel"><h3>Gastos del mes por categoría</h3><div class="blist">${Object.entries(by).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`<div class="brow"><span>${esc(c)}</span><b class="r">${f$(v)}</b><i><b style="width:${v/mx*100}%"></b></i></div>`).join('')||'<p class="empty">Sin gastos este mes.</p>'}</div><p class="note" style="margin-top:10px">El reporte de Utilidad neta descuenta estos gastos de la ganancia de las ventas.</p></div></div>`}};

// ---- mi cuenta (todos los roles) ----
VIEWS.cuenta={t:'Mi cuenta',r(){const u=me();return `<div class="panel" style="max-width:520px"><h3>${esc(u.name)}</h3><p class="note">Usuario <b>${esc(u.user)}</b> · ${ROLES[u.role]}${u.cid?' · '+esc(co().name):''}</p>
 <div class="field" style="margin-top:12px"><label for="mc-o">Contraseña actual</label><input id="mc-o" type="password" autocomplete="current-password"></div>
 <div class="field" style="margin-top:8px"><label for="mc-n">Nueva contraseña</label><input id="mc-n" type="password" autocomplete="new-password"></div>
 <div class="field" style="margin-top:8px"><label for="mc-r">Repite la nueva contraseña</label><input id="mc-r" type="password" autocomplete="new-password"></div>
 <p class="note" style="margin-top:6px">Mínimo 8 caracteres, con letras y números.</p><button class="btn" style="margin-top:10px" data-act="myPass2">Cambiar contraseña</button></div>`}};
ACT.myPass2=()=>{const u=me(),o=$('#mc-o').value,n=$('#mc-n').value,r=$('#mc-r').value;if(o!==u.pass)return toast('La contraseña actual no es correcta');if(n.length<8||!/\d/.test(n)||!/[a-zA-Z]/.test(n))return toast('Usa al menos 8 caracteres, con letras y números');if(n!==r)return toast('Las contraseñas nuevas no coinciden');if(n===o)return toast('La nueva contraseña debe ser distinta');u.pass=n;log('Cambió su contraseña');save();render();toast('Contraseña cambiada')};

// ---- aviso al salir con el turno abierto ----
ACT.logout=()=>{if(me()?.cid&&!S.imp&&myShift())return openM(mh('Tienes el turno abierto')+'<p style="margin:0">Lo correcto es cerrar el turno antes de salir, para que la caja quede cuadrada.</p><div class="tools"><button class="btn" data-act="goClose">Ir a cerrar el turno</button><button class="btn ghost" data-act="forceOut">Salir de todas formas</button></div>');logout()};
ACT.goClose=()=>go('caja');
ACT.forceOut=()=>{log('Salió dejando el turno abierto');logout()};

// ---- reportes nuevos ----
Object.assign(REPORTS,{
 utilidad:{n:'Utilidad neta',f(l,a,b){const nc=CRS;const ventas=l.reduce((x,s)=>x+s.sub,0)-nc.reduce((x,n)=>x+n.sub,0);const costo=l.reduce((x,s)=>x+s.items.reduce((y,i)=>y+i.cost*i.qty,0),0)-nc.reduce((x,n)=>x+n.items.reduce((y,i)=>y+i.cost*i.qty,0),0);
  const gs=mine('expenses').filter(x=>x.kind!=='retiro'&&x.t>=a&&x.t<b);const by={};gs.forEach(x=>by[x.cat]=(by[x.cat]||0)+x.usd);const tg=gs.reduce((x,e)=>x+e.usd,0);
  return{cols:['Concepto','Monto'],money:[1],sum:[],rows:[['Ventas netas (sin IVA ni IGTF)',ventas],['Costo de lo vendido',-costo],['Ganancia bruta',ventas-costo],...Object.entries(by).map(([c,v])=>['Gasto: '+c,-v]),['Total gastos',-tg],['UTILIDAD NETA',ventas-costo-tg]]}}},
 gastos:{n:'Gastos',f(_,a,b){return{cols:['Fecha','Tipo','Categoría','Descripción','Registró','Monto $'],money:[5],sum:[5],rows:mine('expenses').filter(x=>x.t>=a&&x.t<b).sort((x,y)=>x.t-y.t).map(x=>[fdate(x.t),x.kind==='retiro'?'Retiro':'Gasto',x.cat,x.desc,uName(x.uid),x.usd])}}},
 turnos:{n:'Turnos y diferencias',f(_,a,b){return{cols:['Cajero','Apertura','Cierre','Efectivo $ esperado','Contado $','Diferencia $','Efectivo Bs esperado','Contado Bs','Diferencia Bs','Cerrado por'],money:[3,4,5],sum:[5,8],rows:mine('shifts').filter(s=>s.status==='cerrado'&&s.close>=a&&s.close<b).sort((x,y)=>x.close-y.close).map(s=>[uName(s.uid),fdate(s.open)+' '+ftime(s.open),fdate(s.close)+' '+ftime(s.close),Math.round(s.exp.usd*100),Math.round(s.cnt.usd*100),Math.round((s.cnt.usd-s.exp.usd)*100),'Bs '+num(s.exp.ves),'Bs '+num(s.cnt.ves),+(s.cnt.ves-s.exp.ves).toFixed(2),s.closedBy?uName(s.closedBy):uName(s.uid)])}}},
 descuentos:{n:'Descuentos',f(l){return{cols:['Fecha','Documento','Vendedor','Cliente','Total sin descuento','Descuento'],money:[4,5],sum:[4,5],rows:l.filter(s=>s.desc>0).sort((x,y)=>x.t-y.t).map(s=>[fdate(s.t),s.num,uName(s.uid),custName(s.custId),s.sub+s.desc,s.desc])}}}
});
