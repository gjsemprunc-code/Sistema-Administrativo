// ===== super admin =====
const genPass=()=>{const a='abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<10;i++)s+=a[rndInt(a.length)];return s};
const slug=t=>t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ')[0]||'comercio';
const compById=id=>DB.companies.find(c=>c.id===id);
const canManage=u=>!!u&&u.role!=='super'&&u.id!==S.uid&&(role()==='super'||(role()==='admin'&&u.role==='empleado'&&u.cid===co().id));
const monthSales=cid=>{const d=new Date();return DB.sales.filter(s=>s.cid===cid&&s.status!=='anulada'&&new Date(s.t).getMonth()===d.getMonth()&&new Date(s.t).getFullYear()===d.getFullYear())};
const lastAct=cid=>{const l=DB.log.filter(x=>x.cid===cid).concat(DB.sales.filter(s=>s.cid===cid)).sort((a,b)=>b.t-a.t)[0];return l?l.t:0};
const stBadge=c=>c.status==='activo'?'<span class="badge ok">Activo</span>':'<span class="badge red">Suspendido</span>';
const planBadge=c=>`<span class="badge ${c.plan==='pro'?'pri':c.plan==='prueba'?'tag':''}">${PLANS[c.plan].n}</span>`;

VIEWS['sa-panel']={t:'Panel de la plataforma',r(){
 const act=DB.companies.filter(c=>c.status==='activo');
 const mrr=act.reduce((a,c)=>a+PLANS[c.plan].fee,0);
 const users=DB.users.filter(u=>u.cid&&u.active).length;
 const ms=DB.companies.map(c=>({c,s:monthSales(c.id)}));
 const tot=ms.reduce((a,x)=>a+x.s.reduce((b,s)=>b+s.total,0),0);
 const max=Math.max(1,...ms.map(x=>x.s.reduce((b,s)=>b+s.total,0)));
 return `<div class="kpis"><div class="kpi hi"><small>Comercios activos</small><span class="num">${act.length}</span><em>de ${DB.companies.length} registrados</em></div>
 <div class="kpi"><small>Ingreso mensual estimado</small><span class="num">${f$(mrr)}</span><em>según el plan de cada comercio</em></div>
 <div class="kpi"><small>Usuarios activos</small><span class="num">${users}</span><em>administradores y empleados</em></div>
 <div class="kpi"><small>Ventas de tus clientes este mes</small><span class="num">${f$(tot)}</span><em>${ms.reduce((a,x)=>a+x.s.length,0)} documentos</em></div></div>
 <div class="cols"><div class="panel"><h3>Ventas del mes por comercio</h3><div class="blist">${ms.map(x=>{const v=x.s.reduce((b,s)=>b+s.total,0);return`<div class="brow"><span>${esc(x.c.name)} ${planBadge(x.c)}</span><b class="r">${f$(v)}</b><i><b style="width:${v/max*100}%"></b></i></div>`}).join('')}</div>
 <p class="note" style="margin-top:12px">Te sirve para ver qué clientes usan el sistema a diario y cuáles necesitan apoyo.</p></div>
 <div class="panel"><h3>Actividad reciente</h3>${actList(DB.log.slice().sort((a,b)=>b.t-a.t).slice(0,7))}<button class="link" data-go="sa-actividad">Ver toda la actividad</button></div></div>
 <button class="btn" data-act="newComp">+ Nuevo comercio</button>`}};

const actList=l=>l.length?`<table><tbody>${l.map(x=>`<tr><td><span class="sub">${fdate(x.t)} ${ftime(x.t)}</span><br>${esc(x.action)}</td><td class="sub">${esc(x.who)}${x.cid?'<br>'+esc(compById(x.cid)?.name):''}</td></tr>`).join('')}</tbody></table>`:'<p class="empty">Sin actividad todavía.</p>';

VIEWS['sa-comercios']={t:'Comercios',r(){
 return `<div class="tools"><input class="search" id="saq" placeholder="Buscar comercio o RIF…" value="${esc(S.q)}"><button class="btn" data-act="newComp">+ Nuevo comercio</button></div>
 <div class="scroll"><table><thead><tr><th>Comercio</th><th>Plan</th><th>Estado</th><th class="r">Usuarios</th><th class="r">Ventas del mes</th><th>Última actividad</th><th></th></tr></thead><tbody id="saRows">${compRows()}</tbody></table></div>`}};
function compRows(){const q=S.q.toLowerCase();return DB.companies.filter(c=>!q||(c.name+c.rif).toLowerCase().includes(q)).map(c=>{const n=DB.users.filter(u=>u.cid===c.id).length;const l=lastAct(c.id);
 return `<tr><td><b>${esc(c.name)}</b><br><span class="sub">${esc(c.type)} · ${esc(c.rif)}</span></td><td>${planBadge(c)}</td><td>${stBadge(c)}</td><td class="r">${n}</td><td class="r">${f$(monthSales(c.id).reduce((a,s)=>a+s.total,0))}</td><td class="sub">${l?fdate(l):'—'}</td>
 <td class="r"><button class="btn sm ghost" data-act="compView" data-id="${c.id}">Gestionar</button> <button class="btn sm" data-act="imp" data-id="${c.id}" ${c.status!=='activo'?'disabled':''}>Entrar</button></td></tr>`}).join('')||'<tr><td colspan="7" class="empty">No hay comercios con ese nombre.</td></tr>'}
INPUT.saq=e=>{S.q=e.value;$('#saRows').innerHTML=compRows()};

ACT.newComp=()=>openM(mh('Nuevo comercio')+`<div class="fgrid">
 <div class="field"><label for="cn">Nombre del comercio</label><input id="cn" placeholder="Ej.: Farmacia San José"></div>
 <div class="field"><label for="ct">Tipo de negocio</label><input id="ct" placeholder="Farmacia, ferretería, tienda…"></div>
 <div class="field"><label for="cr">RIF</label><input id="cr" placeholder="J-00000000-0"></div>
 <div class="field"><label for="cph">Teléfono</label><input id="cph" type="tel"></div>
 <div class="field"><label for="cpl">Plan</label><select id="cpl">${Object.entries(PLANS).map(([k,p])=>`<option value="${k}">${p.n}${p.fee?' · '+f$(p.fee)+'/mes':' · gratis'}</option>`).join('')}</select></div>
 <div class="field"><label for="cpx">Prefijo de documentos</label><input id="cpx" maxlength="4" placeholder="FSJ"></div></div>
 <h3 style="margin:6px 0 0">Administrador del comercio</h3>
 <div class="fgrid"><div class="field"><label for="an">Nombre</label><input id="an"></div><div class="field"><label for="au">Usuario</label><input id="au" autocapitalize="none" placeholder="Se sugiere solo"></div></div>
 <p class="note">La contraseña se genera automáticamente y te la muestro al guardar para que se la entregues.</p>
 <button class="btn big" data-act="saveComp">Crear comercio y accesos</button>`);
INPUT.cn=e=>{const u=$('#au');if(u&&!u.dataset.touched)u.value=slug(e.value)+'.admin';const p=$('#cpx');if(p&&!p.dataset.touched)p.value=e.value.split(/\s+/).filter(Boolean).map(w=>w[0]).join('').slice(0,3).toUpperCase()};
INPUT.au=e=>e.dataset.touched=1;INPUT.cpx=e=>e.dataset.touched=1;
ACT.saveComp=()=>{if(!need('super'))return;
 const name=val('cn'),an=val('an'),au=val('au').toLowerCase();
 if(!name||!an||!au)return toast('Completa nombre del comercio, administrador y usuario');
 if(DB.users.some(u=>u.user===au))return toast('Ese usuario ya existe, elige otro');
 const id='c'+uid();const pass=genPass();
 DB.companies.push({id,name,type:val('ct')||'Comercio',rif:val('cr')||'—',plan:val('cpl'),status:'activo',rate:DB.companies[0]?.rate||250,iva:16,phone:val('cph'),address:'',prefix:(val('cpx')||'DOC').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4)||'DOC',next:1,ncNext:1,contrib:'ordinario',igtf:false,createdAt:Date.now(),lists:['Detal','Mayor']});
 DB.users.push({id:'u'+uid(),cid:id,role:'admin',name:an,user:au,pass,active:true});
 DB.log.push({id:uid(),t:Date.now(),cid:id,uid:S.uid,who:me().name,action:'Creó el comercio y el usuario administrador '+au});
 save();render();credCard(name,[{name:an,role:'admin',user:au,pass}]);
};
function credCard(cname,list){
 const txt=`Accesos a Caja Clara · ${cname}\n`+list.map(c=>`${ROLES[c.role]}: ${c.name}\nUsuario: ${c.user}\nContraseña: ${c.pass}`).join('\n\n');
 openM(mh('Accesos generados')+`<p style="margin:0">Entrega estos datos a <b>${esc(cname)}</b>. Por seguridad, pídeles cambiar la contraseña al entrar (versión final).</p>
 ${list.map(c=>`<div class="cred"><b>${esc(c.name)}</b> · ${ROLES[c.role]}<br>Usuario: <code>${esc(c.user)}</code><br>Contraseña: <code>${esc(c.pass)}</code></div>`).join('')}
 <textarea id="credTxt" hidden>${esc(txt)}</textarea><div class="tools"><button class="btn" data-act="copyCred">Copiar accesos</button><button class="btn ghost" data-close>Listo</button></div>`)}
ACT.copyCred=()=>{const t=$('#credTxt').value;const fb=()=>{const x=document.createElement('textarea');x.value=t;x.style.position='fixed';x.style.opacity='0';document.body.appendChild(x);x.select();let ok=false;try{ok=document.execCommand('copy')}catch(e){}x.remove();toast(ok?'Accesos copiados':'No se pudo copiar; anótalos')};if(navigator.clipboard?.writeText)navigator.clipboard.writeText(t).then(()=>toast('Accesos copiados'),fb);else fb()};

ACT.compView=ds=>{if(!need('super'))return;const c=compById(ds.id);const us=DB.users.filter(u=>u.cid===c.id);
 openM(mh(esc(c.name))+`<div class="tools">${stBadge(c)} ${planBadge(c)}<span class="sub">Cliente desde ${fdate(c.createdAt)}</span></div>
 <div class="fgrid"><div class="field"><label for="ec-n">Nombre</label><input id="ec-n" value="${esc(c.name)}"></div><div class="field"><label for="ec-r">RIF</label><input id="ec-r" value="${esc(c.rif)}"></div>
 <div class="field"><label for="ec-p">Plan</label><select id="ec-p">${Object.entries(PLANS).map(([k,p])=>`<option value="${k}" ${k===c.plan?'selected':''}>${p.n}</option>`).join('')}</select></div><div class="field"><label for="ec-t">Tipo</label><input id="ec-t" value="${esc(c.type)}"></div></div>
 <div class="tools"><button class="btn" data-act="saveCompEdit" data-id="${c.id}">Guardar cambios</button><button class="btn ${c.status==='activo'?'red':''}" data-act="toggleComp" data-id="${c.id}">${c.status==='activo'?'Suspender acceso':'Reactivar acceso'}</button></div>
 <h3 style="margin:4px 0 0">Usuarios (${us.length})</h3>${userTable(us,true)}
 <button class="btn ghost" data-act="newUser" data-cid="${c.id}">+ Agregar usuario</button>`,true)};
ACT.saveCompEdit=ds=>{if(!need('super'))return;const c=compById(ds.id);c.name=val('ec-n')||c.name;c.rif=val('ec-r');c.plan=val('ec-p');c.type=val('ec-t');DB.log.push({id:uid(),t:Date.now(),cid:c.id,uid:S.uid,who:me().name,action:'Editó los datos del comercio'});save();render();ACT.compView(ds);toast('Comercio actualizado')};
ACT.toggleComp=ds=>{if(!need('super'))return;const c=compById(ds.id);c.status=c.status==='activo'?'suspendido':'activo';DB.log.push({id:uid(),t:Date.now(),cid:c.id,uid:S.uid,who:me().name,action:c.status==='activo'?'Reactivó el acceso':'Suspendió el acceso'});save();render();ACT.compView(ds);toast(c.status==='activo'?'Acceso reactivado':'Acceso suspendido: sus usuarios no podrán entrar')};
ACT.imp=ds=>{if(!need('super'))return;const a=DB.users.find(u=>u.cid===ds.id&&u.role==='admin'&&u.active);if(!a)return toast('Este comercio no tiene un administrador activo');resetWork();log('Entró como administrador de '+compById(ds.id).name+' para dar soporte');S.imp=S.uid;S.uid=a.id;S.view='dash';save();render();toast('Entraste como administrador de '+compById(ds.id).name)};

// usuarios: compartido por super admin (todos) y administrador (solo empleados de su comercio)
function userTable(us,showCo){
 return `<div class="scroll"><table><thead><tr><th>Nombre</th>${showCo?'':'<th>Comercio</th>'}<th>Rol</th><th>Usuario</th><th>Estado</th><th></th></tr></thead><tbody>${us.map(u=>{const mineU=u.id===S.uid;const editable=role()==='super'||(u.role==='empleado');
 return `<tr><td><b>${esc(u.name)}</b></td>${showCo?'':`<td class="sub">${esc(compById(u.cid)?.name||'Plataforma')}</td>`}<td>${ROLES[u.role]}</td><td><code>${esc(u.user)}</code></td><td>${u.active?'<span class="badge ok">Activo</span>':'<span class="badge red">Inactivo</span>'}</td>
 <td class="r">${editable&&!mineU&&u.role!=='super'?`<button class="btn sm ghost" data-act="resetPass" data-id="${u.id}">Nueva clave</button> <button class="btn sm ghost" data-act="toggleUser" data-id="${u.id}">${u.active?'Desactivar':'Activar'}</button>`:''}</td></tr>`}).join('')||'<tr><td colspan="6" class="empty">Sin usuarios.</td></tr>'}</tbody></table></div>`}
ACT.newUser=ds=>{const cid=ds.cid||co().id;const roles=role()==='super'?['admin','empleado']:['empleado'];
 openM(mh('Nuevo usuario')+`<p class="sub" style="margin:0">${esc(compById(cid).name)}</p><div class="fgrid"><div class="field"><label for="nu-n">Nombre</label><input id="nu-n"></div><div class="field"><label for="nu-u">Usuario</label><input id="nu-u" autocapitalize="none" placeholder="${slug(compById(cid).name)}.nombre"></div>
 <div class="field"><label for="nu-r">Rol</label><select id="nu-r">${roles.map(r=>`<option value="${r}">${ROLES[r]}</option>`).join('')}</select></div></div>
 <p class="note">Administrador: ve todo el comercio, reportes, compras, precios y usuarios. Empleado: vende, consulta inventario y registra clientes; no ve costos ni reportes.</p>
 <button class="btn big" data-act="saveUser" data-cid="${cid}">Crear usuario</button>`)};
ACT.saveUser=ds=>{if(!canManage({cid:ds.cid,role:val('nu-r')}))return toast('No tienes permiso para esta acción');const n=val('nu-n'),u=val('nu-u').toLowerCase();if(!n||!u)return toast('Completa nombre y usuario');if(DB.users.some(x=>x.user===u))return toast('Ese usuario ya existe');
 const r=val('nu-r');if(role()!=='super'&&r!=='empleado')return;const pass=genPass();DB.users.push({id:'u'+uid(),cid:ds.cid,role:r,name:n,user:u,pass,active:true});
 DB.log.push({id:uid(),t:Date.now(),cid:ds.cid,uid:S.uid,who:me().name,action:'Creó el usuario '+u+' ('+ROLES[r]+')'});save();render();credCard(compById(ds.cid).name,[{name:n,role:r,user:u,pass}])};
ACT.resetPass=ds=>{const u=DB.users.find(x=>x.id===ds.id);if(!canManage(u))return toast('No tienes permiso para esta acción');u.pass=genPass();DB.log.push({id:uid(),t:Date.now(),cid:u.cid,uid:S.uid,who:me().name,action:'Generó nueva contraseña para '+u.user});save();render();credCard(compById(u.cid).name,[{name:u.name,role:u.role,user:u.user,pass:u.pass}])};
ACT.toggleUser=ds=>{const u=DB.users.find(x=>x.id===ds.id);if(!canManage(u))return toast('No tienes permiso para esta acción');u.active=!u.active;DB.log.push({id:uid(),t:Date.now(),cid:u.cid,uid:S.uid,who:me().name,action:(u.active?'Activó':'Desactivó')+' el usuario '+u.user});save();closeM();render();toast(u.active?'Usuario activado':'Usuario desactivado')};

VIEWS['sa-usuarios']={t:'Usuarios de todos los comercios',r(){
 const f=S.f;const us=DB.users.filter(u=>u.role!=='super'&&(f==='todos'||u.cid===f));
 return `<div class="tools"><div class="chips"><button class="chip ${f==='todos'?'on':''}" data-act="saF" data-f="todos">Todos</button>${DB.companies.map(c=>`<button class="chip ${f===c.id?'on':''}" data-act="saF" data-f="${c.id}">${esc(c.name)}</button>`).join('')}</div></div>${userTable(us,false)}`}};
ACT.saF=ds=>{S.f=ds.f;render()};
VIEWS['sa-actividad']={t:'Registro de actividad',r(){const f=S.f;const l=DB.log.filter(x=>f==='todos'||x.cid===f).sort((a,b)=>b.t-a.t).slice(0,200);
 return `<div class="tools"><div class="chips"><button class="chip ${f==='todos'?'on':''}" data-act="saF" data-f="todos">Todos</button>${DB.companies.map(c=>`<button class="chip ${f===c.id?'on':''}" data-act="saF" data-f="${c.id}">${esc(c.name)}</button>`).join('')}</div></div><div class="panel">${actList(l)}</div>`}};
