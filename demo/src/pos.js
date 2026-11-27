// ===== punto de venta, ventas y comprobante =====
const prod=id=>DB.products.find(p=>p.id===id);
const priceOf=(p,l)=>p.prices[l]??p.prices.detal;
const listName=k=>{const l=(co().lists||[]).find(x=>lkey(x)===k);return l||'Detal'};
const uName=id=>DB.users.find(u=>u.id===id)?.name||'—';
const custName=id=>DB.customers.find(c=>c.id===id)?.name||'Cliente general';
const toN=(c,cur)=>cur==='USD'?c/100:c/100*co().rate;
const fromN=(n,cur)=>cur==='USD'?Math.round(n*100):Math.round(n/co().rate*100);
const fN=(n,cur)=>cur==='USD'?f$(Math.round(n*100)):'Bs '+num(n);
const active=p=>p.active!==false;
const maxDisc=()=>isAdmin()?100:(co().maxDisc??5);
const combDisc=(a,b)=>100-(100-(a||0))*(100-(b||0))/100;
const lineNet=x=>{const p=prod(x.pid),lp=priceOf(p,S.list);return Math.round(lp*(100-(x.disc||0))/100*(100-(S.sdisc||0))/100)};
function cartCalc(){let sub=0,iva=0,gross=0;S.cart.forEach(c=>{const p=prod(c.pid);const v=lineNet(c)*c.qty;gross+=priceOf(p,S.list)*c.qty;sub+=v;iva+=Math.round(v*taxRate(p)/100)});return{sub,iva,total:sub+iva,gross,desc:gross-sub}}
const myHeld=()=>DB.held.filter(h=>h.uid===S.uid&&h.cid===co().id);

VIEWS.vender={t:'Vender',r(){
 if(!myShift())return openShiftHTML();
 const cats=[...new Set(mine('products').filter(active).map(p=>p.cat))];
 return `<div class="sell"><div><div class="tools"><input class="search" id="pq" placeholder="Escanea o escribe el código o nombre y presiona Enter…" value="${esc(S.q)}" autocomplete="off"></div>
 <div class="chips" style="margin-bottom:12px">${['todos',...cats].map(c=>`<button class="chip ${S.f===c?'on':''}" data-act="posCat" data-c="${esc(c)}">${c==='todos'?'Todos':esc(c)}</button>`).join('')}</div>
 <div class="grid" id="pgrid">${posGrid()}</div></div><aside class="cart" id="cart">${cartHTML()}</aside></div>`}};
const posList=()=>{const q=S.q.toLowerCase().trim();return mine('products').filter(p=>active(p)&&(S.f==='todos'||p.cat===S.f)&&(!q||(p.name+' '+p.code+' '+(p.bar||'')).toLowerCase().includes(q)))};
function posGrid(){return posList().map(p=>{const inC=(S.cart.find(c=>c.pid===p.id)||{}).qty||0,left=p.stock-inC,pr=priceOf(p,S.list);
 return `<button class="tile ${p.stock<=p.min?'low':''}" data-act="add" data-id="${p.id}" ${left<=0?'disabled':''}><span class="n">${esc(p.name)}</span><span class="p">${f$(pr)}</span><span class="s">${fBs(pr)}${p.tax?' + IVA':''}</span><span class="s">${left<=0?'Agotado':left+' disp. · '+esc(p.code)}</span></button>`}).join('')||`<p class="empty">${mine('products').length?'No hay productos que coincidan.':'Aún no hay productos. El administrador los agrega en Inventario.'}</p>`}
function custBox(){const k=DB.customers.find(x=>x.id===S.cust&&x.cid===co().id);
 if(k){const b=custBal(k);return `<div class="cred" style="padding:10px 12px"><div class="mh"><b>${esc(k.name)}</b><button class="x" style="width:28px;height:28px;font-size:15px" data-act="unpickCust" aria-label="Quitar cliente">×</button></div><span class="sub">${esc(k.doc)} · lista ${esc(listName(k.list))}</span>${b>0||k.limit?`<br><span class="sub">Debe ${f$(Math.max(0,b))}${k.limit?' · límite '+f$(k.limit)+' · disponible '+f$(Math.max(0,k.limit-b)):''}</span>`:''}</div>`}
 return `<div class="field"><label for="pcq" style="display:flex;justify-content:space-between">Cliente <button type="button" class="link" style="padding:0;font-size:12.5px" data-act="newCust" data-from="pos">+ Nuevo cliente</button></label><input id="pcq" placeholder="Cédula, RIF o nombre (opcional)" autocomplete="off"><div id="pcr"></div></div>`}
function cartHTML(){const c=cartCalc(),n=S.cart.reduce((a,x)=>a+x.qty,0),h=myHeld(),md=maxDisc();
 return `<div class="mh"><h3 style="margin:0">Venta actual</h3><span>${n?'<button class="link" data-act="hold">En espera</button> · <button class="link" data-act="clearCart">Vaciar</button>':''}</span></div>
 ${h.length?`<div class="chips" style="flex-wrap:wrap">${h.map(x=>`<button class="chip" data-act="resume" data-id="${x.id}" title="Retomar venta en espera">En espera: ${esc(x.cust?custName(x.cust):'venta')} · ${ftime(x.t)} · ${x.cart.reduce((a,y)=>a+y.qty,0)} art.</button>`).join('')}</div>`:''}
 ${custBox()}
 <div class="field"><label for="plist">Lista de precios</label><select id="plist" ${isAdmin()?'':'disabled title="La lista la define el cliente; solo el administrador puede cambiarla"'}>${co().lists.map(l=>`<option value="${lkey(l)}" ${S.list===lkey(l)?'selected':''}>${esc(l)}</option>`).join('')}</select></div>
 <ul>${S.cart.map(x=>{const p=prod(x.pid),lp=priceOf(p,S.list),net=lineNet(x);return `<li><b style="font-size:14px">${esc(p.name)}</b><span class="qty"><button data-act="dec" data-id="${p.id}" aria-label="Menos">−</button><input class="inp" style="width:58px;min-height:34px;text-align:center;padding:0 4px" type="number" min="1" max="${p.stock}" step="1" inputmode="numeric" data-in="qty" data-id="${p.id}" value="${x.qty}" aria-label="Cantidad de ${esc(p.name)}"><button data-act="add" data-id="${p.id}" aria-label="Más">+</button></span>
  <span class="sub">${net<lp?`<s>${f$(lp)}</s> `:''}${f$(net)} × ${x.qty} = <b>${f$(net*x.qty)}</b>${p.tax?' · IVA '+taxRate(p)+'%':' · exento'} · <label>desc. <input class="inp" style="width:52px;min-height:28px;font-size:13px;padding:0 4px;text-align:right" type="number" min="0" max="${md}" step="0.5" data-in="ldisc" data-id="${p.id}" value="${x.disc||''}" placeholder="0" aria-label="Descuento % de ${esc(p.name)}">%</label></span></li>`}).join('')||'<li class="empty" style="display:block;border:0">Escanea o toca un producto para agregarlo.</li>'}</ul>
 ${n?`<div class="mh"><label for="sdisc" class="sub">Descuento a toda la venta (máx. ${md}%)</label><span><input class="inp" id="sdisc" style="width:70px;min-height:34px;text-align:right" type="number" min="0" max="${md}" step="0.5" value="${S.sdisc||''}" placeholder="0"> %</span></div>`:''}
 <div class="sums"><span class="sub">Subtotal</span><span class="r">${f$(c.gross)}</span>${c.desc?`<span class="sub">Descuento</span><span class="r" style="color:var(--red)">−${f$(c.desc)}</span>`:''}<span class="sub">IVA</span><span class="r">${f$(c.iva)}</span><span class="t">${f$(c.total)}</span><span class="r sub" style="align-self:end">${fBs(c.total)}</span></div>
 <button class="btn big" data-act="pay" ${n?'':'disabled'}>Cobrar</button>`}
const refreshPos=()=>{const g=$('#pgrid'),c=$('#cart');if(g)g.innerHTML=posGrid();if(c)c.innerHTML=cartHTML()};
INPUT.pq=e=>{S.q=e.value;$('#pgrid').innerHTML=posGrid()};
document.addEventListener('keydown',e=>{if(e.key!=='Enter'||e.target.id!=='pq')return;e.preventDefault();const q=e.target.value.trim();if(!q)return;
 const ex=mine('products').find(p=>active(p)&&(p.code===q||(p.bar&&p.bar===q)));const l=posList();const hit=ex||(l.length===1?l[0]:null);
 if(!hit){e.target.select();return toast(l.length?'Hay varios productos; tócalo en la lista':'No encontré el código '+q)}S.q='';e.target.value='';ACT.add({id:hit.id});$('#pq').focus()});
INPUT['ch:plist']=e=>{if(!isAdmin())return;S.list=e.value;refreshPos()};
INPUT.pcq=e=>{const q=e.value.trim().toLowerCase(),qd=q.replace(/\W/g,'');const r=$('#pcr');if(!q){r.innerHTML='';return}
 const l=mine('customers').filter(k=>k.name.toLowerCase().includes(q)||(qd&&k.doc.replace(/\W/g,'').toLowerCase().includes(qd))).slice(0,6);
 r.innerHTML=`<div class="blist" style="margin-top:6px">${l.map(k=>`<button class="btn ghost sm" style="justify-content:flex-start;text-align:left" data-act="pickCust" data-id="${k.id}">${esc(k.name)} · ${esc(k.doc)}</button>`).join('')}${!l.length&&q.length>=3?`<button class="btn ghost sm" data-act="newCust" data-from="pos" data-doc="${esc(e.value.trim())}">Crear cliente «${esc(e.value.trim())}»</button>`:''}</div>`};
ACT.pickCust=ds=>{const k=DB.customers.find(x=>x.id===ds.id&&x.cid===co().id);if(!k)return;S.cust=k.id;S.list=k.list||'detal';refreshPos()};
ACT.unpickCust=()=>{S.cust='';S.list='detal';refreshPos()};
ACT.posCat=ds=>{S.f=ds.c;render()};
ACT.add=ds=>{const p=prod(ds.id);if(!p||p.cid!==co().id||!active(p))return;const c=S.cart.find(x=>x.pid===p.id);if((c?.qty||0)>=p.stock)return toast('No hay más existencia de '+p.name);c?c.qty++:S.cart.push({pid:p.id,qty:1,disc:0});refreshPos()};
ACT.dec=ds=>{const c=S.cart.find(x=>x.pid===ds.id);if(c&&--c.qty<=0)S.cart=S.cart.filter(x=>x!==c);refreshPos()};
ACT.clearCart=()=>{S.cart=[];S.sdisc=0;refreshPos()};
INPUT['ch:qty']=e=>{const c=S.cart.find(x=>x.pid===e.dataset.id),p=prod(e.dataset.id);if(!c)return;let v=parseInt(e.value);if(!(v>0))v=1;if(v>p.stock){v=p.stock;toast('Solo hay '+p.stock+' disponibles de '+p.name)}c.qty=v;refreshPos()};
const discOk=(l,s)=>{if(l<0||s<0||l>100||s>100)return toast('El descuento debe estar entre 0 y 100%'),false;if(combDisc(l,s)>maxDisc()+1e-9)return toast('Tu descuento máximo es '+maxDisc()+'%'),false;return true};
INPUT['ch:ldisc']=e=>{const c=S.cart.find(x=>x.pid===e.dataset.id);if(!c)return;const v=parseFloat(e.value)||0;if(discOk(v,S.sdisc||0))c.disc=v;refreshPos()};
INPUT['ch:sdisc']=e=>{const v=parseFloat(e.value)||0;if(S.cart.every(c=>discOk(c.disc||0,v)))S.sdisc=v;refreshPos()};
ACT.hold=()=>{if(!S.cart.length)return;DB.held.push({id:uid(),cid:co().id,uid:S.uid,t:Date.now(),cart:S.cart,cust:S.cust,list:S.list,sdisc:S.sdisc||0});S.cart=[];S.cust='';S.list='detal';S.sdisc=0;save();refreshPos();toast('Venta puesta en espera')};
ACT.resume=ds=>{const h=DB.held.find(x=>x.id===ds.id&&x.uid===S.uid);if(!h)return;DB.held=DB.held.filter(x=>x!==h);if(S.cart.length)DB.held.push({id:uid(),cid:co().id,uid:S.uid,t:Date.now(),cart:S.cart,cust:S.cust,list:S.list,sdisc:S.sdisc||0});
 S.cart=h.cart.filter(x=>{const p=prod(x.pid);return p&&active(p)&&p.stock>0}).map(x=>({...x,qty:Math.min(x.qty,prod(x.pid).stock)}));S.cust=h.cust;S.list=h.list;S.sdisc=h.sdisc;save();refreshPos();toast('Venta retomada')};

VIEWS.ventas={t:'Ventas',r(){
 const today=dayKey(Date.now());if(!S.vfrom){S.vfrom=today;S.vto=today}
 const a=new Date(S.vfrom+'T00:00').getTime(),b=new Date(S.vto+'T00:00').getTime()+864e5;
 const q=S.q.toLowerCase();let l=mine('sales').filter(s=>s.t>=a&&s.t<b);if(!isAdmin())l=l.filter(s=>s.uid===S.uid);else{if(S.vu)l=l.filter(s=>s.uid===S.vu);if(S.vm)l=l.filter(s=>s.pays.some(p=>p.m===S.vm))}
 l=l.filter(s=>!q||(s.num+custName(s.custId)).toLowerCase().includes(q)).sort((x,y)=>y.t-x.t);const ids=new Set(l.map(s=>s.id));
 const ok=l.filter(s=>s.status!=='anulada');const nc=mine('credits').filter(n=>ids.has(n.saleId)).reduce((x,n)=>x+n.total,0);const tot=ok.reduce((x,s)=>x+s.total,0)-nc;const desc=ok.reduce((x,s)=>x+(s.desc||0),0);
 const rng=k=>{const d=new Date();const t=dayKey(d);if(k==='hoy')return[t,t];d.setDate(d.getDate()-(k==='7'?6:29));return[dayKey(d),t]};
 return `<div class="kpis"><div class="kpi hi"><small>Total vendido (neto)</small><span class="num">${f$(tot)}</span><em>${fBs(tot)}</em></div><div class="kpi"><small>Documentos</small><span class="num">${ok.length}</span><em>${nc?'devoluciones '+f$(nc):'sin devoluciones'}</em></div><div class="kpi"><small>Ticket promedio</small><span class="num">${f$(ok.length?Math.round(tot/ok.length):0)}</span><em>${desc?'descuentos '+f$(desc):'por venta'}</em></div></div>
 <div class="tools"><input class="search" id="vq" placeholder="Buscar por número o cliente…" value="${esc(S.q)}"><div class="chips">${[['hoy','Hoy'],['7','7 días'],['30','30 días']].map(([k,n])=>{const r=rng(k);return `<button class="chip ${S.vfrom===r[0]&&S.vto===r[1]?'on':''}" data-act="vF" data-f="${k}">${n}</button>`}).join('')}</div></div>
 <div class="tools"><div class="field"><label for="vfrom">Desde</label><input class="inp" type="date" id="vfrom" value="${S.vfrom}"></div><div class="field"><label for="vto">Hasta</label><input class="inp" type="date" id="vto" value="${S.vto}"></div>
 ${isAdmin()?`<div class="field"><label for="vu">Vendedor</label><select class="inp" id="vu"><option value="">Todos</option>${DB.users.filter(u=>u.cid===co().id).map(u=>`<option value="${u.id}" ${S.vu===u.id?'selected':''}>${esc(u.name)}</option>`).join('')}</select></div><div class="field"><label for="vm">Método de pago</label><select class="inp" id="vm"><option value="">Todos</option>${METHODS.map(m=>`<option value="${m.k}" ${S.vm===m.k?'selected':''}>${m.n}</option>`).join('')}</select></div>`:''}</div>
 <div class="scroll"><table><thead><tr><th>Número</th><th>Fecha</th><th>Cliente</th><th class="hide-s">Vendedor</th><th class="hide-s">Pago</th><th class="r">Total</th><th>Estado</th></tr></thead><tbody>${l.slice(0,200).map(s=>`<tr class="click" data-act="doc" data-id="${s.id}"><td><b>${esc(s.num)}</b></td><td class="sub">${fdate(s.t)} ${ftime(s.t)}</td><td>${esc(custName(s.custId))}</td><td class="hide-s sub">${esc(uName(s.uid))}</td><td class="hide-s sub">${s.pays.map(p=>M[p.m].n).join(' + ')}</td><td class="r"><b>${f$(s.total)}</b></td><td>${stSale(s)}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No hay ventas con estos filtros.</td></tr>'}</tbody></table></div>`}};
INPUT.vq=e=>{S.q=e.value;const p=e.selectionStart;render();const n=$('#vq');n.focus();n.setSelectionRange(p,p)};
ACT.vF=ds=>{const d=new Date(),t=dayKey(d);if(ds.f==='hoy'){S.vfrom=S.vto=t}else{d.setDate(d.getDate()-(ds.f==='7'?6:29));S.vfrom=dayKey(d);S.vto=t}render()};
INPUT['ch:vfrom']=e=>{if(e.value)S.vfrom=e.value;if(S.vfrom>S.vto)S.vto=S.vfrom;render()};
INPUT['ch:vto']=e=>{if(e.value)S.vto=e.value;if(S.vto<S.vfrom)S.vfrom=S.vto;render()};
INPUT['ch:vu']=e=>{S.vu=e.value;render()};INPUT['ch:vm']=e=>{S.vm=e.value;render()};

const stSale=s=>({ok:'<span class="badge ok">Pagada</span>',parcial:'<span class="badge tag">Devolución parcial</span>',devuelta:'<span class="badge red">Devuelta</span>',anulada:'<span class="badge red">Anulada</span>'})[s.status]||'';
