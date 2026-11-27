// ===== turnos, conciliación, devoluciones, auditoría y modo sin conexión =====
M.nc={k:'nc',n:'Nota de crédito',cur:'USD'};
const DEN={usd:[100,50,20,10,5,1],ves:[500,200,100,50,20,10,5]};
const myShift=()=>DB.shifts.find(s=>s.uid===S.uid&&s.cid===co().id&&s.status==='abierto');
function shiftExp(sh){const exp={};METHODS.forEach(m=>{if(m.k!=='credito')exp[m.k]=0});exp.usd+=sh.fund.usd;exp.ves+=sh.fund.ves;
 DB.sales.filter(s=>s.shiftId===sh.id&&s.status!=='anulada').forEach(s=>{s.pays.forEach(p=>{if(exp[p.m]!=null)exp[p.m]+=p.native});if(s.change>0){if(s.vcur==='USD')exp.usd-=s.change/100;else exp.ves-=s.change/100*s.rate}});
 DB.credits.filter(n=>n.shiftId===sh.id&&exp[n.refund.m]!=null).forEach(n=>exp[n.refund.m]-=n.refund.native);
 DB.receipts.filter(r=>r.shiftId===sh.id&&exp[r.m]!=null).forEach(r=>exp[r.m]+=r.native);DB.expenses.filter(x=>x.shiftId===sh.id&&exp[x.m]!=null).forEach(x=>exp[x.m]-=x.native);return exp}
function openShiftHTML(){return `<div class="panel" style="max-width:520px"><h3>Abre tu turno para empezar a vender</h3><p class="note">Cuenta el fondo de caja con el que empiezas. Al cerrar, el sistema te dirá cuánto debería haber en cada método de pago.</p>
 <div class="fgrid" style="margin-top:10px"><div class="field"><label for="sf-u">Fondo en dólares</label><input id="sf-u" type="number" step="0.01" inputmode="decimal" value="20"></div><div class="field"><label for="sf-v">Fondo en bolívares</label><input id="sf-v" type="number" step="0.01" inputmode="decimal" value="500"></div></div>
 <button class="btn big" style="margin-top:12px" data-act="openShift">Abrir turno</button></div>`}
ACT.openShift=()=>{if(myShift())return;DB.shifts.push({id:uid(),cid:co().id,uid:S.uid,open:Date.now(),fund:{usd:parseFloat(val('sf-u'))||0,ves:parseFloat(val('sf-v'))||0},status:'abierto'});log('Abrió turno de caja');save();render();toast('Turno abierto')};

VIEWS.caja={get t(){return isAdmin()?'Caja y turnos':'Mi turno'},r(){
 const sh=myShift();let h='';
 if(!sh)h+=openShiftHTML();
 else{const exp=shiftExp(sh);const n=DB.sales.filter(s=>s.shiftId===sh.id).length;
  h+=`<div class="kpis"><div class="kpi hi"><small>Turno abierto desde</small><span class="num">${ftime(sh.open)}</span><em>${esc(uName(sh.uid))} · ${n} ventas</em></div><div class="kpi"><small>Efectivo $ esperado</small><span class="num">${f$(Math.round(exp.usd*100))}</span><em>incluye fondo ${f$(sh.fund.usd*100)}</em></div><div class="kpi"><small>Efectivo Bs esperado</small><span class="num">Bs ${num(exp.ves)}</span><em>incluye fondo Bs ${num(sh.fund.ves)}</em></div></div>
  <div class="cols"><div class="panel"><h3>Cuenta los billetes</h3><div class="fgrid">${['usd','ves'].map(c=>`<div><p class="fl" style="margin:0 0 6px">${c==='usd'?'Dólares':'Bolívares'}</p>${DEN[c].map(d=>`<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><span style="width:64px" class="r">${c==='usd'?'$'+d:'Bs '+d}</span><span>×</span><input class="inp" style="width:80px" type="number" min="0" step="1" inputmode="numeric" data-in="den" data-c="${c}" data-d="${d}" aria-label="Billetes de ${d}"></div>`).join('')}<p style="margin:6px 0 0">Total: <b id="den-${c}">${c==='usd'?'$0.00':'Bs 0,00'}</b></p></div>`).join('')}</div></div>
  <div class="panel"><h3>Cierre del turno</h3><table><thead><tr><th>Método</th><th class="r">Debería haber</th><th class="r">Contado</th><th class="r">Diferencia</th></tr></thead><tbody>${Object.keys(exp).map(k=>{const cur=M[k].cur;return `<tr><td>${M[k].n}</td><td class="r">${fN(exp[k],cur)}</td><td class="r"><input class="inp" style="width:100px;text-align:right" type="number" step="0.01" inputmode="decimal" id="ct-${k}" data-in="ct" ${k==='usd'||k==='ves'?'readonly placeholder="cuenta billetes"':`value="${exp[k].toFixed(2)}"`}></td><td class="r" id="df-${k}">—</td></tr>`}).join('')}</tbody></table>
  <p class="note" style="margin-top:8px">Pago Móvil, Zelle y punto se cuadran con el banco en la conciliación.</p><button class="btn big" style="margin-top:10px" data-act="closeShift">Cerrar turno</button></div></div>
  <div class="panel" style="margin-top:16px"><div class="mh"><h3 style="margin:0">Retiros y gastos del turno</h3><button class="btn sm" data-act="newOut">+ Retiro o gasto</button></div>${(()=>{const l=DB.expenses.filter(x=>x.shiftId===sh.id);return l.length?`<table><tbody>${l.map(x=>`<tr><td>${x.kind==='retiro'?'Retiro':'Gasto'} · ${esc(x.cat)}<br><span class="sub">${esc(x.desc)} · ${ftime(x.t)}</span></td><td class="r">−${fN(x.native,M[x.m].cur)}</td></tr>`).join('')}</tbody></table>`:'<p class="empty">Si sacas efectivo de la caja (flete, compra menor o retiro del dueño), regístralo aquí para que la caja cuadre.</p>'})()}</div>`}
 if(isAdmin()){const shs=mine('shifts').filter(s=>s.status==='cerrado').sort((a,b)=>b.close-a.close).slice(0,20);
  const pays=[];mine('sales').filter(s=>Date.now()-s.t<7*864e5).forEach(s=>s.pays.forEach((p,i)=>{if(NEEDREF.includes(p.m))pays.push({s,p,i})}));pays.sort((a,b)=>b.s.t-a.s.t);const pend=pays.filter(x=>!x.p.ok);
  h+=`<div class="cols" style="margin-top:16px"><div class="panel"><h3>Turnos</h3>${mine('shifts').filter(x=>x.status==='abierto').map(x=>`<div class="mh" style="margin:0 0 8px"><span><span class="badge tag">En curso</span> ${esc(uName(x.uid))} desde ${fdate(x.open)} ${ftime(x.open)}</span>${x.uid!==S.uid?`<button class="btn sm ghost" data-act="forceClose" data-id="${x.id}">Cerrar turno</button>`:''}</div>`).join('')}<div class="scroll"><table><thead><tr><th>Cajero</th><th>Fecha</th><th class="r">Efectivo $</th><th class="r">Efectivo Bs</th></tr></thead><tbody>${shs.map(s=>{const du=s.cnt.usd-s.exp.usd,dv=s.cnt.ves-s.exp.ves;const d=(x,c)=>Math.abs(x)<.01?'<span class="badge ok">Cuadra</span>':`<span class="badge red">${x>0?'+':''}${fN(x,c)}</span>`;return `<tr><td>${esc(uName(s.uid))}</td><td class="sub">${fdate(s.close)} ${ftime(s.open)}–${ftime(s.close)}</td><td class="r">${d(du,'USD')}</td><td class="r">${d(dv,'VES')}</td></tr>`}).join('')||'<tr><td class="empty">Aún no hay turnos cerrados.</td></tr>'}</tbody></table></div></div>
  <div class="panel"><h3>Conciliación de pagos (7 días)</h3><p class="note" style="margin-bottom:8px">${pend.length} pagos por verificar contra el banco. Marca cada referencia cuando la veas en tu estado de cuenta.</p><div class="scroll" style="max-height:420px;overflow-y:auto"><table><tbody>${pays.slice(0,60).map(x=>`<tr><td><b>${M[x.p.m].n}</b> · ref. ${esc(x.p.ref||'—')}<br><span class="sub">${fdate(x.s.t)} · ${esc(x.s.num)}</span></td><td class="r">${fN(x.p.native,M[x.p.m].cur)}</td><td class="r">${x.p.ok?'<span class="badge ok">Verificado</span>':`<button class="btn sm" data-act="verify" data-id="${x.s.id}" data-i="${x.i}">Verificar</button>`}</td></tr>`).join('')||'<tr><td class="empty">Sin pagos con referencia.</td></tr>'}</tbody></table></div></div></div>`}
 return h}};
INPUT.den=()=>{['usd','ves'].forEach(c=>{let t=0;document.querySelectorAll(`[data-in=den][data-c=${c}]`).forEach(i=>t+=Math.max(0,parseInt(i.value)||0)*+i.dataset.d);const o=$('#den-'+c);if(o)o.textContent=c==='usd'?f$(t*100):'Bs '+num(t);const ct=$('#ct-'+c);if(ct){ct.value=t.toFixed(2)}});INPUT.ct()};
INPUT.ct=()=>{const sh=myShift();if(!sh)return;const exp=shiftExp(sh);Object.keys(exp).forEach(k=>{const i=$('#ct-'+k),o=$('#df-'+k);if(!i||!o)return;if(i.value===''){o.textContent='—';return}const d=parseFloat(i.value)-exp[k];o.innerHTML=Math.abs(d)<.01?'<span class="badge ok">Cuadra</span>':`<span class="badge red">${d>0?'+':''}${fN(d,M[k].cur)}</span>`})};
ACT.closeShift=()=>{const sh=myShift();const exp=shiftExp(sh),cnt={};Object.keys(exp).forEach(k=>cnt[k]=parseFloat(val('ct-'+k))||0);
 if(!$('#ct-usd').value&&!$('#ct-ves').value)return toast('Cuenta los billetes antes de cerrar');Object.assign(sh,{exp,cnt,close:Date.now(),status:'cerrado'});
 const du=cnt.usd-exp.usd,dv=cnt.ves-exp.ves;log('Cerró turno · diferencia efectivo '+fN(du,'USD')+' / '+fN(dv,'VES'));save();render();
 toast(Math.abs(du)<.01&&Math.abs(dv)<.01?'Turno cerrado: la caja cuadra':'Turno cerrado con diferencia; el administrador la verá')};
ACT.verify=ds=>{if(!need('admin'))return;const s=DB.sales.find(x=>x.id===ds.id);s.pays[+ds.i].ok=true;log('Verificó el pago ref. '+s.pays[+ds.i].ref+' de '+s.num);save();render()};

// ---- devoluciones y notas de crédito ----
const returnedQty=(sid,pid)=>DB.credits.filter(n=>n.saleId===sid).reduce((a,n)=>a+n.items.filter(i=>i.pid===pid).reduce((b,i)=>b+i.qty,0),0);
ACT.returnSale=ds=>{if(!canReturn())return toast('No tienes permiso para esta acción');const s=DB.sales.find(x=>x.id===ds.id&&x.cid===co().id);if(!s)return;const cred=s.pays.some(p=>p.m==='credito');
 openM(mh('Devolución · '+esc(s.num))+`<p class="note">Elige qué se devuelve. Se emite una nota de crédito: la venta original no se borra ni se modifica.</p>
 <table><thead><tr><th>Producto</th><th class="r">Vendido</th><th class="r">Devolver</th></tr></thead><tbody>${s.items.map((i,k)=>{const left=i.qty-returnedQty(s.id,i.pid);return `<tr><td>${esc(i.name)}<br><span class="sub">${f$(i.price)} c/u${i.tax?' + IVA':''}</span></td><td class="r">${i.qty}${left<i.qty?`<br><span class="sub">ya devueltos ${i.qty-left}</span>`:''}</td><td class="r"><input class="inp" style="width:70px;text-align:right" type="number" min="0" max="${left}" step="1" value="0" data-in="rq" data-k="${k}" ${left?'':'disabled'} aria-label="Cantidad a devolver"></td></tr>`}).join('')}</tbody></table>
 <div class="fgrid"><div class="field"><label for="rt-r">Motivo</label><select id="rt-r"><option>Producto defectuoso</option><option>Cambio por otro producto</option><option>Error en la venta</option><option>Cliente se arrepintió</option></select></div>
 <div class="field"><label for="rt-m">Reintegro</label><select id="rt-m">${cred?'<option value="nc">Descontar de la deuda del cliente</option>':`<option value="usd">Efectivo $</option><option value="ves">Efectivo Bs</option><option value="pm">Pago Móvil</option>${s.custId?'<option value="nc">Saldo a favor del cliente</option>':''}`}</select>${cred?'<span class="note">Esta venta fue a crédito: la devolución se descuenta de lo que debe el cliente.</span>':''}</div></div>
 <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="rt-s" checked> Regresar los productos al inventario (desmarcar si están dañados)</label>
 <div class="pstat okk">Total a reintegrar: <b id="rt-t">$0.00</b></div><button class="btn big" data-act="saveReturn" data-id="${s.id}">Emitir nota de crédito</button>`,true)};
const rtItems=s=>[...document.querySelectorAll('[data-in=rq]')].map(i=>({it:s.items[+i.dataset.k],q:Math.min(parseInt(i.value)||0,+i.max)})).filter(x=>x.q>0);
const rtCalc=l=>{let sub=0,iva=0;l.forEach(x=>{const v=x.it.price*x.q;sub+=v;iva+=Math.round(v*x.it.tax/100)});return{sub,iva,total:sub+iva}};
INPUT.rq=e=>{const sid=$('[data-act=saveReturn]').dataset.id;const c=rtCalc(rtItems(DB.sales.find(x=>x.id===sid)));$('#rt-t').textContent=f$(c.total)+' · '+fBs(c.total)};
ACT.saveReturn=ds=>{if(!canReturn())return toast('La autorización venció; pídela de nuevo');const s=DB.sales.find(x=>x.id===ds.id&&x.cid===co().id);if(!s)return;const l=rtItems(s);if(!l.length)return toast('Indica cuántas unidades se devuelven');const c=rtCalc(l),m=val('rt-m'),comp=co(),restock=$('#rt-s').checked;
 if((m==='usd'||m==='ves')&&!myShift())return toast('Abre tu turno de caja para devolver efectivo');if(m==='nc'&&!s.custId)return toast('Esta venta no tiene cliente');
 if(restock)l.forEach(x=>{const p=prod(x.it.pid);if(p)p.stock+=x.q});
 const n={id:uid(),cid:comp.id,num:'NC-'+comp.prefix+'-'+String(comp.ncNext++).padStart(5,'0'),t:Date.now(),saleId:s.id,custId:s.custId,uid:S.uid,shiftId:myShift()?.id||'',items:l.map(x=>({pid:x.it.pid,name:x.it.name,qty:x.q,price:x.it.price,cost:x.it.cost,tax:x.it.tax})),...c,reason:val('rt-r'),restock,authBy:isAdmin()?'':(S.auth?.by||''),refund:{m,native:M[m].cur==='USD'?c.total/100:c.total/100*comp.rate}};
 DB.credits.push(n);if(m==='nc')DB.receipts.push({id:uid(),cid:comp.id,custId:s.custId,t:n.t,m:'nc',native:c.total/100,usd:c.total,uid:S.uid});
 s.status=s.items.every(i=>returnedQty(s.id,i.pid)>=i.qty)?'devuelta':'parcial';S.auth=null;log('Emitió la nota de crédito '+n.num+' por '+f$(n.total)+' ('+n.reason+') sobre '+s.num);save();render();showDoc(s.id);toast('Nota de crédito '+n.num+' emitida')};

// ---- registro de actividad del comercio ----
VIEWS.auditoria={t:'Registro de actividad',r(){const f=S.f;const us=DB.users.filter(u=>u.cid===co().id);const l=DB.log.filter(x=>x.cid===co().id&&(f==='todos'||x.uid===f)).sort((a,b)=>b.t-a.t).slice(0,200);
 return `<p class="note" style="margin-bottom:10px">Cada venta, devolución, cambio de precio, ajuste de inventario y cierre de caja queda registrado con fecha, hora y usuario. Nada se puede borrar.</p>
 <div class="chips" style="margin-bottom:12px"><button class="chip ${f==='todos'?'on':''}" data-act="saF" data-f="todos">Todos</button>${us.map(u=>`<button class="chip ${f===u.id?'on':''}" data-act="saF" data-f="${u.id}">${esc(u.name)}</button>`).join('')}</div><div class="panel">${actList(l)}</div>`}};

// ---- modo sin conexión (simulado en el demo) ----
function netBar(){const el=$('#net');if(!el)return;const n=DB.pending.filter(p=>p.cid===co().id).length;
 if(!online())el.innerHTML=`<span class="net off"><i></i>Sin internet · ${n} ${n===1?'operación':'operaciones'} por sincronizar</span>${S.simOff?'<button class="btn sm" data-act="netOn">Restablecer internet</button>':''}`;
 else if(S.syncing)el.innerHTML=`<span class="net sync"><i></i>Sincronizando ${n} ${n===1?'operación':'operaciones'}…</span>`;
 else el.innerHTML=`<span class="net"><i></i>En línea · sincronizado</span><button class="btn sm ghost" data-act="netOff" title="Para demostrar que el sistema sigue funcionando sin internet">Simular corte</button>`}
function trySync(){if(!online()||S.syncing||!DB.pending.length)return netBar();S.syncing=true;netBar();setTimeout(()=>{const n=DB.pending.length;DB.pending=[];S.syncing=false;save();netBar();toast(n+' '+(n===1?'operación sincronizada':'operaciones sincronizadas')+' con la nube')},1800)}
ACT.netOff=()=>{S.simOff=true;netBar();toast('Simulación: sin internet. Sigue vendiendo normalmente.')};
ACT.netOn=()=>{S.simOff=false;trySync()};
addEventListener('online',trySync);addEventListener('offline',netBar);

// ---- retiros y gastos durante el turno ----
const EXCAT=['Alquiler','Servicios (luz, agua, internet)','Nómina','Transporte o flete','Mantenimiento','Impuestos','Compras menores','Otros'];
ACT.newOut=ds=>{const fromShift=!!myShift()&&!ds?.admin;openM(mh(ds?.admin?'Registrar gasto':'Retiro o gasto del turno')+`<div class="fgrid">
 ${fromShift?`<div class="field"><label for="ex-k">Tipo</label><select id="ex-k"><option value="gasto">Gasto del negocio</option><option value="retiro">Retiro de efectivo (dueño o depósito)</option></select></div>`:''}
 <div class="field"><label for="ex-c">Categoría</label><select id="ex-c">${EXCAT.map(c=>`<option>${c}</option>`).join('')}</select></div>
 <div class="field"><label for="ex-m">Pagado con</label><select id="ex-m">${METHODS.filter(m=>m.k!=='credito').map(m=>`<option value="${m.k}">${m.n}</option>`).join('')}</select></div>
 <div class="field"><label for="ex-a">Monto (moneda del método)</label><input id="ex-a" type="number" min="0" step="0.01" inputmode="decimal"></div>
 <div class="field" style="grid-column:1/-1"><label for="ex-d">Descripción</label><input id="ex-d" maxlength="80" placeholder="Ej.: flete de mercancía"></div></div>
 <button class="btn big" data-act="saveOut" data-admin="${ds?.admin?1:''}">Guardar</button>`)};
ACT.saveOut=ds=>{const v=parseFloat(val('ex-a')),m=val('ex-m'),d=val('ex-d');if(!(v>0))return toast('Escribe el monto');if(!d)return toast('Escribe una descripción');
 const sh=ds.admin?null:myShift();if(!ds.admin&&!sh)return toast('Abre tu turno para registrar retiros');if(ds.admin&&!need('admin'))return;
 if(sh&&(m==='usd'||m==='ves')){const e=shiftExp(sh)[m];if(v>e+0.01)return toast('No hay suficiente efectivo en caja ('+fN(e,M[m].cur)+')')}
 const kind=val('ex-k')||'gasto';DB.expenses.push({id:uid(),cid:co().id,t:Date.now(),kind,cat:val('ex-c'),desc:d,m,native:v,usd:fromN(v,M[m].cur),uid:S.uid,shiftId:sh?.id||''});
 log('Registró '+(kind==='retiro'?'un retiro':'un gasto')+' de '+fN(v,M[m].cur)+': '+d);save();closeM();render();toast(kind==='retiro'?'Retiro registrado':'Gasto registrado')};

// ---- el administrador cierra el turno de otro cajero ----
ACT.forceClose=ds=>{if(!need('admin'))return;const sh=DB.shifts.find(x=>x.id===ds.id&&x.cid===co().id&&x.status==='abierto');if(!sh)return;const e=shiftExp(sh);
 openM(mh('Cerrar turno de '+esc(uName(sh.uid)))+`<p class="note">Cuenta el efectivo que dejó el cajero. Pago Móvil, punto y Zelle se toman como esperados.</p><table><tbody>
 <tr><td>Efectivo $ esperado</td><td class="r">${fN(e.usd,'USD')}</td><td class="r"><input class="inp" style="width:110px;text-align:right" id="fc-usd" type="number" min="0" step="0.01" value="${e.usd.toFixed(2)}" aria-label="Efectivo $ contado"></td></tr>
 <tr><td>Efectivo Bs esperado</td><td class="r">${fN(e.ves,'VES')}</td><td class="r"><input class="inp" style="width:110px;text-align:right" id="fc-ves" type="number" min="0" step="0.01" value="${e.ves.toFixed(2)}" aria-label="Efectivo Bs contado"></td></tr></tbody></table>
 <button class="btn big" data-act="doForceClose" data-id="${sh.id}">Cerrar turno</button>`)};
ACT.doForceClose=ds=>{if(!need('admin'))return;const sh=DB.shifts.find(x=>x.id===ds.id&&x.cid===co().id&&x.status==='abierto');if(!sh)return;const exp=shiftExp(sh),cnt={...exp};
 cnt.usd=Math.max(0,parseFloat(val('fc-usd'))||0);cnt.ves=Math.max(0,parseFloat(val('fc-ves'))||0);Object.assign(sh,{exp,cnt,close:Date.now(),status:'cerrado',closedBy:S.uid});
 log('Cerró el turno de '+uName(sh.uid)+' · diferencia efectivo '+fN(cnt.usd-exp.usd,'USD')+' / '+fN(cnt.ves-exp.ves,'VES'));save();closeM();render();toast('Turno cerrado')};
