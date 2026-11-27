// ===== reportes =====
const iso=d=>dayKey(d);let CRS=[];
const REPORTS={
 dia:{n:'Ventas por día',f(l){const g={};l.forEach(s=>{const k=dayKey(s.t);g[k]=g[k]||{n:0,sub:0,iva:0,t:0,gan:0};const x=g[k];x.n++;x.sub+=s.sub;x.iva+=s.iva;x.t+=s.total;x.gan+=gainOf(s)});
  CRS.forEach(n=>{const k=dayKey(n.t);g[k]=g[k]||{n:0,sub:0,iva:0,t:0,gan:0};const x=g[k];x.sub-=n.sub;x.iva-=n.iva;x.t-=n.total;x.gan-=n.items.reduce((a,i)=>a+(i.price-i.cost)*i.qty,0)});
  return{cols:['Fecha','Ventas','Subtotal','IVA','Total neto','Ganancia'],money:[2,3,4,5],sum:[1,2,3,4,5],rows:Object.keys(g).sort().reverse().map(k=>[k.split('-').reverse().join('/'),g[k].n,g[k].sub,g[k].iva,g[k].t,g[k].gan])}}},
 producto:{n:'Por producto',f(l){const g={};l.forEach(s=>s.items.forEach(i=>{g[i.name]=g[i.name]||{q:0,t:0,c:0};g[i.name].q+=i.qty;g[i.name].t+=i.qty*i.price;g[i.name].c+=i.qty*i.cost}));
  CRS.forEach(n=>n.items.forEach(i=>{g[i.name]=g[i.name]||{q:0,t:0,c:0};g[i.name].q-=i.qty;g[i.name].t-=i.qty*i.price;g[i.name].c-=i.qty*i.cost}));
  return{cols:['Producto','Unidades netas','Vendido (sin IVA)','Costo','Ganancia'],money:[2,3,4],sum:[1,2,3,4],rows:Object.entries(g).sort((a,b)=>b[1].t-a[1].t).map(([n,x])=>[n,x.q,x.t,x.c,x.t-x.c])}}},
 metodo:{n:'Por método de pago',f(l){const g={};l.forEach(s=>s.pays.forEach(p=>{g[p.m]=g[p.m]||{n:0,usd:0,nat:0};g[p.m].n++;g[p.m].usd+=p.usd;g[p.m].nat+=p.native}));
  const rows=Object.entries(g).map(([k,x])=>[M[k].n,x.n,M[k].cur==='USD'?f$(Math.round(x.nat*100)):'Bs '+num(x.nat),x.usd]);const rf=CRS.reduce((a,n)=>a+n.total,0);if(rf)rows.push(['Reintegros por devoluciones',CRS.length,'',-rf]);
  return{cols:['Método','Pagos','Monto en moneda original','Equivalente $'],money:[3],sum:[1,3],rows}}},
 vendedor:{n:'Por vendedor',f(l){const g={};l.forEach(s=>{g[s.uid]=g[s.uid]||{n:0,t:0};g[s.uid].n++;g[s.uid].t+=s.total});
  return{cols:['Vendedor','Ventas','Total','Ticket promedio'],money:[2,3],sum:[1,2],rows:Object.entries(g).sort((a,b)=>b[1].t-a[1].t).map(([u,x])=>[uName(u),x.n,x.t,Math.round(x.t/x.n)])}}},
 libro:{n:'Libro de ventas',f(l){const docs=l.map(s=>({t:s.t,tipo:'Venta',x:s,sg:1})).concat(CRS.map(n=>({t:n.t,tipo:'Nota de crédito',x:n,sg:-1}))).sort((a,b)=>a.t-b.t);
  return{cols:['Fecha','Tipo','Documento','Cliente','Cédula/RIF','Exento','Base imponible','IVA','IGTF','Total'],money:[5,6,7,8,9],sum:[5,6,7,8,9],rows:docs.map(({t,tipo,x,sg})=>{const k=DB.customers.find(c=>c.id===x.custId);const ex=x.items.filter(i=>!i.tax).reduce((a,i)=>a+i.qty*i.price,0);return[fdate(t),tipo,x.num,k?k.name:'Cliente general',k?k.doc:'—',sg*ex,sg*(x.sub-ex),sg*x.iva,sg*(x.igtf||0),sg*(x.total+(x.igtf||0))]})}}},
 compras:{n:'Compras',range:true,f(_,a,b){const l=mine('purchases').filter(p=>p.t>=a&&p.t<b).sort((x,y)=>x.t-y.t);return{cols:['Fecha','Número','Proveedor','Factura','Estado','Total'],money:[5],sum:[5],rows:l.map(p=>[fdate(p.t),p.num,supName(p.supId),p.doc,p.status==='pagada'?'Pagada':'Pendiente',p.total])}}},
 inventario:{n:'Inventario valorizado',norange:true,f(){return{cols:['Código','Producto','Categoría','Existencia','Costo','Valor a costo','Precio detal','Valor a venta'],money:[4,5,6,7],sum:[3,5,7],rows:mine('products').map(p=>[p.code,p.name,p.cat,p.stock,p.cost,p.stock*p.cost,p.prices.detal,p.stock*p.prices.detal])}}},
 cobrar:{n:'Cuentas por cobrar',norange:true,f(){return{cols:['Cliente','Cédula/RIF','Teléfono','Saldo $','Saldo Bs'],money:[3],sum:[3],rows:mine('customers').map(k=>[k.name,k.doc,k.phone,custBal(k),'Bs '+num(custBal(k)/100*co().rate)]).filter(r=>r[3]>0)}}}
};
function repData(){const r=REPORTS[S.rep||'dia'];const a=new Date(S.from+'T00:00').getTime(),b=new Date(S.to+'T00:00').getTime()+864e5;
 const l=okSales().filter(s=>s.t>=a&&s.t<b);CRS=mine('credits').filter(n=>n.t>=a&&n.t<b);const d=r.f(l,a,b);
 const tot=d.cols.map((c,i)=>i===0?'Total':(d.sum||[]).includes(i)?d.rows.reduce((s,x)=>s+(typeof x[i]==='number'?x[i]:0),0):'');
 return{...d,tot,r}}
VIEWS.reportes={t:'Reportes',r(){
 if(!S.from){const d=new Date();S.to=iso(d);d.setDate(1);S.from=iso(d)}S.rep=S.rep||'dia';
 const d=repData();const cell=(v,i)=>d.money.includes(i)&&typeof v==='number'?f$(v):esc(v);
 return `<div class="chips" style="margin-bottom:12px;flex-wrap:wrap">${Object.entries(REPORTS).map(([k,r])=>`<button class="chip ${S.rep===k?'on':''}" data-act="rep" data-k="${k}">${r.n}</button>`).join('')}</div>
 <div class="tools">${d.r.norange?'<span class="note">Este reporte muestra la situación actual.</span>':`<div class="field"><label for="rf">Desde</label><input class="inp" id="rf" type="date" value="${S.from}"></div><div class="field"><label for="rt">Hasta</label><input class="inp" id="rt" type="date" value="${S.to}"></div>
 <div class="chips" style="align-self:end">${[['hoy','Hoy'],['mes','Este mes'],['30','30 días']].map(([k,n])=>`<button class="chip" data-act="rng" data-k="${k}">${n}</button>`).join('')}</div>`}
 <span style="margin-left:auto;align-self:end;display:flex;gap:8px"><button class="btn" data-act="repCsv">Descargar Excel (CSV)</button><button class="btn ghost" data-act="print">Imprimir</button></span></div>
 <div class="panel inv-doc" style="background:var(--card);color:var(--ink)"><h3>${d.r.n} · ${esc(co().name)}</h3><p class="note" style="margin-bottom:8px">${d.r.norange?'Al '+fdate(Date.now()):'Del '+S.from.split('-').reverse().join('/')+' al '+S.to.split('-').reverse().join('/')} · montos en dólares, tasa actual ${num(co().rate)}</p>
 <div class="scroll"><table><thead><tr>${d.cols.map((c,i)=>`<th class="${i?'r':''}">${c}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r=>`<tr>${r.map((v,i)=>`<td class="${i?'r':''}">${cell(v,i)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${d.cols.length}" class="empty">${d.r.norange?'No hay datos para mostrar.':'No hay datos en este periodo.'}</td></tr>`}
 ${d.rows.length&&(d.sum||[]).length?`<tr>${d.tot.map((v,i)=>`<td class="${i?'r':''}"><b>${typeof v==='number'?(d.money.includes(i)?f$(v):v):esc(v)}</b></td>`).join('')}</tr>`:''}</tbody></table></div></div>`}};
ACT.rep=ds=>{S.rep=ds.k;render()};
INPUT['ch:rf']=e=>{if(e.value)S.from=e.value;if(S.from>S.to)S.to=S.from;render()};INPUT['ch:rt']=e=>{if(e.value)S.to=e.value;if(S.to<S.from)S.from=S.to;render()};
ACT.rng=ds=>{const d=new Date();S.to=iso(d);if(ds.k==='hoy')S.from=S.to;else if(ds.k==='mes'){d.setDate(1);S.from=iso(d)}else{d.setDate(d.getDate()-29);S.from=iso(d)}render()};
ACT.repCsv=()=>{const d=repData();const fmt=(v,i)=>d.money.includes(i)&&typeof v==='number'?(v/100).toFixed(2).replace('.',','):v;
 csv((d.r.n+' '+co().name+' '+S.from+' a '+S.to).replace(/[^\wÁÉÍÓÚáéíóúñÑ -]/g,'').replace(/\s+/g,'_'),[d.cols,...d.rows.map(r=>r.map(fmt)),d.tot.map(fmt)]);log('Descargó el reporte '+d.r.n);save()};

// ===== arranque =====
function boot(){DB=load()||seed();['receipts','credits','shifts','pending','moves','log','held','expenses'].forEach(k=>DB[k]=DB[k]||[]);
 DB.companies.forEach(c=>{if(!c.ncNext)c.ncNext=1;if(!c.contrib)c.contrib='ordinario';if(c.igtf==null)c.igtf=false;if(!c.lists)c.lists=['Detal','Mayor']});
 const ss=DB.session,u=ss&&DB.users.find(x=>x.id===ss.uid&&x.active),c=u&&u.cid&&DB.companies.find(x=>x.id===u.cid);
 if(u&&(!u.cid||(c&&c.status==='activo'))&&Date.now()-(ss.t||0)<12*36e5)S.uid=u.id;else DB.session=null;save();render();bump()}
