// ===== cobro con IGTF y referencias, comprobante en Bs =====
const FX=['usd','zelle'];                       // pagos en divisas (sujetos a IGTF si aplica)
const NEEDREF=['pm','zelle','pos'];
const igtfOn=()=>!!co().igtf;
const paidBase=()=>S.pays.reduce((a,p)=>a+p.base,0);
function payHTML(){const tot=cartCalc().total,rem=tot-paidBase(),m=M[S.payM];const fx=igtfOn()&&FX.includes(S.payM);
 const sug=rem>0?(fx?Math.round(rem*1.03):rem):0;const igtf=S.pays.reduce((a,p)=>a+p.igtf,0);
 return mh('Cobrar')+`<div class="kpi hi"><small>Total a pagar</small><span class="num">${fBs(tot)}</span><em>${f$(tot)} · tasa BCV ${num(co().rate)}${igtf?' · IGTF cobrado '+f$(igtf):''}</em></div>
 <div class="pms">${METHODS.map(x=>`<button class="pm ${x.k===S.payM?'on':''}" data-act="pm" data-k="${x.k}">${x.n}</button>`).join('')}</div>
 ${S.payM==='credito'&&!S.cust?'<p class="note" style="color:var(--red)">Para vender a crédito selecciona un cliente en la venta.</p>':''}
 ${fx?'<p class="note">Pago en divisas: se suma el IGTF de 3% sobre este monto (el comercio es contribuyente especial).</p>':''}
 <div class="fgrid" style="align-items:end"><div class="field"><label for="pamt">Monto en ${m.cur==='USD'?'dólares':'bolívares'}${fx?' (incluye IGTF)':''}</label><input id="pamt" type="number" step="0.01" inputmode="decimal" value="${sug?toN(sug,m.cur).toFixed(2):''}"></div>
 ${NEEDREF.includes(S.payM)?`<div class="field"><label for="pref">Referencia ${S.payM==='pos'?'(lote o aprobación)':'(últimos 6 dígitos)'}</label><input id="pref" inputmode="numeric" maxlength="12"></div>`:''}
 <button class="btn" data-act="padd" ${S.payM==='credito'&&!S.cust?'disabled':''}>Agregar pago</button></div>
 <table><tbody>${S.pays.map((p,i)=>`<tr><td>${M[p.m].n}${p.ref?`<br><span class="sub">Ref. ${esc(p.ref)}</span>`:''}${p.igtf?`<br><span class="sub">incluye IGTF ${f$(p.igtf)}</span>`:''}</td><td class="r"><b>${fN(p.native,M[p.m].cur)}</b></td><td class="r"><button class="x" style="width:30px;height:30px;font-size:16px" data-act="prm" data-i="${i}" aria-label="Quitar">×</button></td></tr>`).join('')||'<tr><td class="empty">Puedes combinar varios métodos de pago.</td></tr>'}</tbody></table>
 <div class="pstat ${rem>0?'due':'okk'}">${rem>0?`Falta <b>${fBs(rem)}</b> · ${f$(rem)}`:rem<0?`Vuelto <b>${S.vcur==='USD'?f$(-rem):fBs(-rem)}</b> <button class="chip ${S.vcur==='USD'?'on':''}" data-act="vc" data-c="USD">En $</button><button class="chip ${S.vcur==='VES'?'on':''}" data-act="vc" data-c="VES">En Bs</button>`:'Pago completo'}</div>
 <button class="btn big" data-act="confirmSale" ${rem>0?'disabled':''}>Registrar venta</button>`}
ACT.pay=()=>{S.pays=[];S.payM='usd';S.vcur='USD';openM(payHTML())};
ACT.pm=ds=>{S.payM=ds.k;openM(payHTML())};
ACT.prm=ds=>{S.pays.splice(+ds.i,1);openM(payHTML())};
ACT.vc=ds=>{S.vcur=ds.c;openM(payHTML())};
ACT.padd=()=>{const v=parseFloat(val('pamt'));if(!(v>0))return toast('Escribe un monto');const ref=val('pref');
 if((S.payM==='pm'||S.payM==='zelle')&&ref.length<4)return toast('Escribe la referencia del pago (mínimo 4 dígitos)');
 const tot=cartCalc().total,rem=tot-paidBase(),cur=M[S.payM].cur;let usd=fromN(v,cur),native=v,igtf=0,base=usd;
 if(S.payM==='credito'){usd=base=Math.min(usd,rem);native=usd/100;const k=DB.customers.find(x=>x.id===S.cust);if(k&&k.limit){const disp=k.limit-custBal(k)-S.pays.filter(p=>p.m==='credito').reduce((a,p)=>a+p.base,0);if(usd>disp)return toast('Supera el límite de crédito de '+k.name+'. Disponible: '+f$(Math.max(0,disp)))}}
 else{if(igtfOn()&&FX.includes(S.payM)){const applied=Math.max(0,Math.min(rem,Math.round(usd/1.03)));igtf=Math.round(applied*0.03);base=usd-igtf}if(rem>0&&Math.abs(base-rem)<=1)base=rem}
 S.pays.push({m:S.payM,usd,native,base,igtf,ref,ok:false});openM(payHTML())};
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='pamt')ACT.padd()});
ACT.confirmSale=()=>{const c=cartCalc(),paid=paidBase();if(paid<c.total||!S.cart.length)return;const comp=co();const sh=myShift();if(!sh)return toast('Abre tu turno para vender');
 const bad=S.cart.find(x=>{const p=prod(x.pid);return !p||p.cid!==comp.id||!active(p)||x.qty>p.stock||x.qty<1});if(bad){S.cart=S.cart.filter(x=>x!==bad);closeM();render();return toast('Un producto de la venta ya no está disponible o no tiene existencia suficiente; revisa la venta')}
 if(S.cart.some(x=>combDisc(x.disc,S.sdisc)>maxDisc()+1e-9))return toast('El descuento supera tu máximo permitido');
 if(S.cust&&!DB.customers.some(k=>k.id===S.cust&&k.cid===comp.id))S.cust='';if(S.pays.some(p=>p.m==='credito')&&!S.cust)return toast('Para vender a crédito selecciona un cliente');
 const items=S.cart.map(x=>{const p=prod(x.pid);p.stock-=x.qty;return{pid:p.id,name:p.name,qty:x.qty,price:lineNet(x),list:priceOf(p,S.list),disc:+combDisc(x.disc,S.sdisc).toFixed(2),cost:p.cost,tax:taxRate(p)}});
 const igtf=S.pays.reduce((a,p)=>a+p.igtf,0);const {gross,...cc}=c;
 const sale={id:uid(),cid:comp.id,num:comp.prefix+'-'+String(comp.next++).padStart(6,'0'),t:Date.now(),uid:S.uid,shiftId:sh.id,custId:S.cust,list:S.list,items,...cc,igtf,pays:S.pays.map(p=>({...p,usd:p.base})),change:paid-c.total,vcur:S.vcur,rate:comp.rate,status:'ok'};
 DB.sales.push(sale);log('Registró la venta '+sale.num+' por '+f$(sale.total)+(sale.desc?' con descuento de '+f$(sale.desc):''));save();S.cart=[];S.pays=[];S.cust='';S.list='detal';S.sdisc=0;render();showDoc(sale.id);toast(online()?'Venta '+sale.num+' registrada':'Venta guardada sin conexión; se sincroniza al volver internet')};

const bs=(c,r)=>'Bs '+num(c/100*r);
const ncOf=id=>DB.credits.filter(n=>n.saleId===id);
const logoOf=c=>typeof c.logo==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(c.logo)?c.logo:'';
const authOk=()=>!!(S.auth&&S.auth.until>Date.now()&&S.auth.cid===co().id);
const canReturn=()=>isAdmin()||authOk();
function showDoc(id,mode){const s=DB.sales.find(x=>x.id===id&&x.cid===co().id);if(!s)return;const c=compById(s.cid),k=DB.customers.find(x=>x.id===s.custId),r=s.rate;const ncs=ncOf(s.id),lg=logoOf(c),grand=s.total+(s.igtf||0);
 const ivaP=(s.items.find(i=>i.tax)||{tax:c.iva}).tax;let body;
 if(mode==='ticket')body=`<div class="inv-doc ticket">${lg?`<img src="${esc(lg)}" alt="" style="max-width:40mm;max-height:20mm;display:block;margin:0 auto 4px">`:''}<div style="text-align:center"><b>${esc(c.name)}</b><br>RIF ${esc(c.rif)}<br>${esc(c.address||'')}</div><hr>
  NOTA DE ENTREGA ${esc(s.num)}<br>${fdate(s.t)} ${ftime(s.t)}<br>Cliente: ${esc(k?k.name+' '+k.doc:'Cliente general')}<br>Cajero: ${esc(uName(s.uid))}<hr>
  ${s.items.map(i=>`${i.qty} x ${esc(i.name)}${i.tax?'':' (E)'}<br><span style="display:flex;justify-content:space-between"><span>${bs(i.price,r)}${i.disc?' (-'+i.disc+'%)':''}</span><span>${bs(i.price*i.qty,r)}</span></span>`).join('')}<hr>
  <span style="display:flex;justify-content:space-between"><span>Subtotal</span><span>${bs(s.sub,r)}</span></span>${s.desc?`<span style="display:flex;justify-content:space-between"><span>Ahorro</span><span>${bs(s.desc,r)}</span></span>`:''}<span style="display:flex;justify-content:space-between"><span>IVA ${ivaP}%</span><span>${bs(s.iva,r)}</span></span>${s.igtf?`<span style="display:flex;justify-content:space-between"><span>IGTF 3%</span><span>${bs(s.igtf,r)}</span></span>`:''}
  <span style="display:flex;justify-content:space-between;font-size:14px"><b>TOTAL</b><b>${bs(grand,r)}</b></span>Ref. ${f$(grand)} · tasa ${num(r)}<hr>${s.pays.map(p=>`${M[p.m].n} ${fN(p.native,M[p.m].cur)}${p.ref?' ref '+esc(p.ref):''}`).join('<br>')}${s.change>0?`<br>Vuelto ${s.vcur==='USD'?f$(s.change):bs(s.change,r)}`:''}
  ${c.footer?`<hr><div style="text-align:center">${esc(c.footer)}</div>`:''}<div style="text-align:center;font-size:10px;margin-top:4px">Documento no fiscal</div></div>`;
 else body=`<div class="inv-doc"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div style="display:flex;gap:12px;align-items:center">${lg?`<img src="${esc(lg)}" alt="" style="max-height:56px;max-width:120px">`:''}<div><h2>${esc(c.name)}</h2><div>RIF ${esc(c.rif)}<br>${esc(c.address||'')} ${esc(c.phone||'')}</div></div></div>
 <div style="text-align:right"><b>NOTA DE ENTREGA</b><br>Nº ${esc(s.num)}<br>Nº de control: <i>asignado por la imprenta digital</i><br>${fdate(s.t)} ${ftime(s.t)}${s.status==='anulada'?'<br><b style="color:#c62828">ANULADA</b>':''}</div></div>
 <p style="margin:12px 0">Cliente: <b>${esc(k?k.name:'Cliente general')}</b>${k?' · '+esc(k.doc):''}<br>Atendido por: ${esc(uName(s.uid))} · Lista: ${esc(listName(s.list))} · Tasa BCV: ${num(r)}</p>
 <table><thead><tr><th>Cant.</th><th>Descripción</th><th class="r">Precio Bs</th><th class="r">Total Bs</th><th class="r">Ref. $</th></tr></thead><tbody>${s.items.map(i=>`<tr><td>${i.qty}</td><td>${esc(i.name)}${i.tax?'':' (E)'}${i.disc?` <span style="font-size:11px">(desc. ${i.disc}%)</span>`:''}</td><td class="r">${bs(i.price,r)}</td><td class="r">${bs(i.price*i.qty,r)}</td><td class="r">${f$(i.price*i.qty)}</td></tr>`).join('')}</tbody></table>
 <table style="margin-top:8px"><tbody>${s.desc?`<tr><td>Descuento aplicado</td><td class="r">−${bs(s.desc,r)}</td><td class="r">−${f$(s.desc)}</td></tr>`:''}<tr><td>Subtotal</td><td class="r">${bs(s.sub,r)}</td><td class="r">${f$(s.sub)}</td></tr><tr><td>IVA ${ivaP}%</td><td class="r">${bs(s.iva,r)}</td><td class="r">${f$(s.iva)}</td></tr>
 ${s.igtf?`<tr><td>IGTF 3% (pago en divisas)</td><td class="r">${bs(s.igtf,r)}</td><td class="r">${f$(s.igtf)}</td></tr>`:''}
 <tr><td><b>Total a pagar</b></td><td class="r"><b>${bs(grand,r)}</b></td><td class="r"><b>${f$(grand)}</b></td></tr>
 ${s.pays.map(p=>`<tr><td>Pago: ${M[p.m].n}${p.ref?' · ref. '+esc(p.ref):''}</td><td class="r" colspan="2">${fN(p.native,M[p.m].cur)}</td></tr>`).join('')}${s.change>0?`<tr><td>Vuelto</td><td class="r" colspan="2">${s.vcur==='USD'?f$(s.change):bs(s.change,r)}</td></tr>`:''}</tbody></table>
 ${ncs.length?`<p style="margin:10px 0 0"><b>Notas de crédito:</b> ${ncs.map(n=>esc(n.num)+' ('+f$(n.total)+')').join(', ')}</p>`:''}
 ${c.footer?`<p style="margin:10px 0 0;text-align:center">${esc(c.footer)}</p>`:''}
 <p style="font-size:11px;margin:10px 0 0">(E) Exento de IVA. Montos expresados en bolívares a la tasa BCV del día de la operación; el equivalente en dólares es referencial. Documento no fiscal en este demo: la factura fiscal la emite la imprenta digital autorizada.</p></div>`;
 const can=s.status!=='devuelta'&&s.status!=='anulada';
 openM(mh('Documento '+esc(s.num))+body+`<div class="tools"><button class="btn" data-act="print">Imprimir</button><button class="btn ghost" data-act="doc" data-id="${s.id}" data-mode="${mode==='ticket'?'':'ticket'}">${mode==='ticket'?'Formato carta':'Ticket 80 mm'}</button><button class="btn ghost" data-act="waDoc" data-id="${s.id}">Enviar por WhatsApp</button>
 ${can&&canReturn()?`<button class="btn ghost" data-act="returnSale" data-id="${s.id}">Devolución o nota de crédito</button>`:''}${can&&!canReturn()?`<button class="btn ghost" data-act="authReturn" data-id="${s.id}">Devolución (autoriza el administrador)</button>`:''}<button class="btn ghost" data-close>Cerrar</button></div>`,mode!=='ticket')}
ACT.print=()=>{try{window.print()}catch(e){toast('La impresión no está disponible en este visor')}};
ACT.doc=ds=>showDoc(ds.id,ds.mode);
ACT.waDoc=ds=>{const s=DB.sales.find(x=>x.id===ds.id&&x.cid===co().id);if(!s)return;const k=DB.customers.find(x=>x.id===s.custId);
 openM(mh('Enviar por WhatsApp')+`<div class="field"><label for="wa-p">Teléfono del cliente</label><input id="wa-p" type="tel" value="${esc(k?.phone||'')}" placeholder="0412-555-0000"></div><button class="btn big" data-act="waGo" data-id="${s.id}">Abrir WhatsApp</button><p class="note">Se abre WhatsApp con el resumen de la compra listo para enviar.</p>`)};
ACT.waGo=ds=>{const s=DB.sales.find(x=>x.id===ds.id&&x.cid===co().id);const d=val('wa-p').replace(/\D/g,'');if(d.length<10)return toast('Escribe un teléfono válido');const ph=d.startsWith('58')?d:'58'+d.replace(/^0/,'');const c=co(),g=s.total+(s.igtf||0);
 const t=`${c.name}\nNota de entrega ${s.num} · ${fdate(s.t)}\n`+s.items.map(i=>`${i.qty} x ${i.name}: ${f$(i.price*i.qty)}`).join('\n')+`\nTotal: ${bs(g,s.rate)} (ref. ${f$(g)}, tasa ${num(s.rate)})`+(c.footer?`\n${c.footer}`:'');
 const a=document.createElement('a');a.href='https://wa.me/'+ph+'?text='+encodeURIComponent(t);a.target='_blank';a.rel='noopener';document.body.appendChild(a);a.click();a.remove();log('Envió por WhatsApp la venta '+s.num);save();closeM();toast('Abriendo WhatsApp')};
ACT.authReturn=ds=>openM(mh('Autorización del administrador')+`<p style="margin:0">Para hacer una devolución, el administrador debe escribir su usuario y contraseña en este equipo.</p><div class="fgrid"><div class="field"><label for="au-u">Usuario del administrador</label><input id="au-u" autocapitalize="none" autocomplete="off"></div><div class="field"><label for="au-p">Contraseña</label><input id="au-p" type="password" autocomplete="off"></div></div><button class="btn big" data-act="authGo" data-id="${ds.id}">Autorizar</button>`);
ACT.authGo=ds=>{const u=val('au-u').toLowerCase(),pw=$('#au-p').value;const k='auth:'+u,f=FAIL[k]||{n:0,until:0};if(f.until>Date.now())return toast('Demasiados intentos. Espera un minuto.');
 const a=DB.users.find(x=>x.user===u&&x.pass===pw&&x.role==='admin'&&x.active&&x.cid===co().id);if(!a){f.n++;if(f.n>=5){f.until=Date.now()+6e4;f.n=0}FAIL[k]=f;return toast('Usuario o contraseña de administrador incorrectos')}
 delete FAIL[k];S.auth={by:a.id,cid:co().id,until:Date.now()+3*6e4};log('Devolución autorizada por '+a.name);save();ACT.returnSale(ds)};
