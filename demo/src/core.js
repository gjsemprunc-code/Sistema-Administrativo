// ===== core: utilidades, datos, sesión, roles =====
const KEY='cajaclara-pro-v2';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rndInt=n=>{try{const a=new Uint32Array(1);crypto.getRandomValues(a);return a[0]%n}catch(e){return Math.floor(Math.random()*n)}};
const uid=()=>{const a='abcdefghijklmnopqrstuvwxyz0123456789';let s='';for(let i=0;i<10;i++)s+=a[rndInt(36)];return s};
const lkey=l=>String(l).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const num=n=>Number(n).toLocaleString('es-VE',{minimumFractionDigits:2,maximumFractionDigits:2});
const f$=c=>(c<0?'-$':'$')+(Math.abs(c)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const fBs=c=>'Bs '+num(c/100*co().rate);
const fdate=t=>new Date(t).toLocaleDateString('es-VE',{day:'2-digit',month:'2-digit',year:'numeric'});
const ftime=t=>new Date(t).toLocaleTimeString('es-VE',{hour:'numeric',minute:'2-digit'});
const dayKey=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const isToday=t=>dayKey(t)===dayKey(Date.now());
const METHODS=[{k:'usd',n:'Efectivo $',cur:'USD'},{k:'ves',n:'Efectivo Bs',cur:'VES'},{k:'pm',n:'Pago Móvil',cur:'VES'},{k:'pos',n:'Punto de venta',cur:'VES'},{k:'zelle',n:'Zelle',cur:'USD'},{k:'credito',n:'Crédito',cur:'USD'}];
const M=Object.fromEntries(METHODS.map(m=>[m.k,m]));
const ROLES={super:'Super administrador',admin:'Administrador',empleado:'Empleado'};
const PLANS={basico:{n:'Básico',fee:800},pro:{n:'Pro',fee:1500},prueba:{n:'Prueba',fee:0}};

let DB=null;
const S={uid:null,imp:null,view:'',q:'',f:'todos',cart:[],list:'detal',cust:'',pays:[],payM:'usd',vcur:'USD',from:'',to:''};
function resetWork(){Object.assign(S,{q:'',f:'todos',cart:[],list:'detal',cust:'',pays:[],payM:'usd',vcur:'USD',pl:[],ps:'',pd:'',ppaid:false,rep:'dia',from:'',to:''})}
const taxRate=p=>p.tax?co().iva:0;

function save(){try{localStorage.setItem(KEY,JSON.stringify(DB))}catch(e){}}
function load(){try{const v=JSON.parse(localStorage.getItem(KEY));return v&&v.companies?v:null}catch(e){return null}}
function toast(t){const el=$('#toast');el.textContent=t;el.classList.add('on');clearTimeout(toast.h);toast.h=setTimeout(()=>el.classList.remove('on'),2400)}
function openM(html,wide){const s=$('#sheet');s.className='sheet'+(wide?' wide':'');s.innerHTML=html;$('#ov').hidden=false}
function closeM(){$('#ov').hidden=true;$('#sheet').innerHTML=''}
const mh=t=>`<div class="mh"><h2>${t}</h2><button class="x" data-close aria-label="Cerrar">×</button></div>`;
const val=id=>{const e=document.getElementById(id);return e?e.value.trim():''};
const cents=id=>Math.round((parseFloat(val(id))||0)*100);

// sesión y permisos
const me=()=>DB.users.find(u=>u.id===S.uid);
const co=()=>DB.companies.find(c=>c.id===me()?.cid)||DB.companies[0];
const role=()=>me()?.role;
const mine=k=>DB[k].filter(x=>x.cid===co().id);
function log(action){const u=me();const e={id:uid(),t:Date.now(),cid:u.cid||null,uid:u.id,who:u.name+(S.imp?' (vía super admin)':''),action};DB.log.push(e);if(!online()&&u.cid){DB.pending.push(e);setTimeout(netBar,0)}}
const online=()=>navigator.onLine&&!S.simOff;
const NAV={
 super:[['sa-panel','Panel'],['sa-comercios','Comercios'],['sa-usuarios','Usuarios'],['sa-actividad','Actividad']],
 admin:[['dash','Inicio'],['vender','Vender'],['ventas','Ventas'],['caja','Caja y turnos'],['compras','Compras'],['inventario','Inventario'],['precios','Listas de precios'],['clientes','Clientes'],['proveedores','Proveedores'],['reportes','Reportes'],['usuarios','Usuarios'],['auditoria','Registro de actividad'],['config','Configuración']],
 empleado:[['vender','Vender'],['ventas','Mis ventas'],['caja','Mi turno'],['inventario','Consultar inventario'],['clientes','Clientes']]
};
const can=v=>(NAV[role()]||[]).some(n=>n[0]===v);
const isAdmin=()=>role()==='admin';

// ===== datos de ejemplo =====
function seed(){
 let s=7;const rnd=()=>(s=s*16807%2147483647)/2147483647;const pick=a=>a[Math.floor(rnd()*a.length)];
 const day=(d,h,m)=>{const x=new Date();x.setDate(x.getDate()-d);x.setHours(h,m,0,0);return x.getTime()};
 const db={companies:[],users:[],products:[],customers:[],suppliers:[],sales:[],purchases:[],moves:[],log:[],credits:[],shifts:[],receipts:[],pending:[],session:null};
 db.users.push({id:'u-super',cid:null,role:'super',name:'Tú (super admin)',user:'superadmin',pass:'admin123',active:true});
 const defs=[
  {name:'Bodega La Esquina',type:'Bodega / abasto',rif:'J-50123456-7',plan:'basico',status:'activo',rate:250,admin:['Rosa Martínez','esquina.admin','1234'],emps:[['Luis Caja','esquina.caja','1111']],
   cats:['Víveres','Lácteos','Bebidas','Limpieza'],prods:[['Harina de maíz 1 kg',0,92,120,0],['Arroz 1 kg',0,98,130,0],['Pasta 1 kg',0,105,140,0],['Aceite 1 L',0,255,320,16],['Café 250 g',0,270,350,16],['Leche en polvo 400 g',1,470,580,0],['Queso blanco 500 g',1,280,360,0],['Refresco 2 L',2,160,220,16],['Malta 355 ml',2,62,90,16],['Detergente 1 kg',3,262,340,16],['Papel higiénico x4',3,198,260,16],['Cloro 1 L',3,85,120,16]],
   sup:[['Distribuidora Central','J-30111222-3'],['Lácteos del Valle','J-30999888-1']],cust:[['Carmen Rodríguez','V-12345678'],['José Pérez','V-14567890'],['Luisa Mendoza','V-18765432']]},
  {name:'Ferretería El Tornillo',type:'Ferretería',rif:'J-40987654-3',plan:'pro',status:'activo',rate:250,admin:['Andrés Silva','tornillo.admin','1234'],emps:[['María Ventas','tornillo.ventas','2222'],['Pedro Almacén','tornillo.almacen','3333']],
   cats:['Herramientas','Tornillería','Electricidad','Pinturas'],prods:[['Martillo 16 oz',0,520,850,16],['Destornillador plano',0,180,320,16],['Cinta métrica 5 m',0,240,420,16],['Tornillo 1/4 x 100',1,150,280,16],['Clavos 2" 1 kg',1,190,310,16],['Taco plástico x50',1,90,170,16],['Cable 12 AWG metro',2,65,110,16],['Bombillo LED 9 W',2,110,200,16],['Tomacorriente doble',2,160,290,16],['Pintura blanca galón',3,1450,2200,16],['Brocha 3"',3,140,260,16],['Rodillo 9"',3,280,480,16]],
   sup:[['Importadora Hierros CA','J-29555111-0'],['Eléctricos Unidos','J-31444777-2']],cust:[['Constructora Ávila','J-41222333-4'],['Ramón Díaz','V-9876543']]},
  {name:'Boutique Valentina',type:'Tienda de ropa',rif:'J-41555666-9',plan:'prueba',status:'activo',rate:250,admin:['Valentina Ruiz','valentina.admin','1234'],emps:[],
   cats:['Damas','Caballeros','Accesorios'],prods:[['Blusa básica',0,700,1500,16],['Jean dama',0,1300,2800,16],['Vestido casual',0,1600,3500,16],['Franela caballero',1,550,1200,16],['Pantalón caballero',1,1400,2900,16],['Correa de cuero',2,450,1000,16],['Cartera',2,1500,3200,16]],
   sup:[['Textiles Margarita','J-30777000-5']],cust:[['Andrea López','V-20111222']]}
 ];
 defs.forEach((d,ci)=>{
  const cid='c'+(ci+1);
  db.companies.push({id:cid,name:d.name,type:d.type,rif:d.rif,plan:d.plan,status:d.status,rate:d.rate,iva:16,phone:'0212-555-01'+(10+ci),address:'Caracas',prefix:['BLE','FET','BVA'][ci],next:1,ncNext:1,contrib:ci===1?'especial':'ordinario',igtf:ci===1,createdAt:day(120-ci*45,9,0),lists:['Detal','Mayor']});
  const aid='u-'+cid+'-a';db.users.push({id:aid,cid,role:'admin',name:d.admin[0],user:d.admin[1],pass:d.admin[2],active:true});
  const staff=[aid];d.emps.forEach((e,k)=>{const id='u-'+cid+'-e'+k;staff.push(id);db.users.push({id,cid,role:'empleado',name:e[0],user:e[1],pass:e[2],active:true})});
  const P=d.prods.map((p,k)=>({id:cid+'-p'+k,cid,code:String(1000+k),name:p[0],cat:d.cats[p[1]],unit:'und',cost:p[2],prices:{detal:p[3],mayor:Math.round(p[3]*.88)},tax:p[4],stock:k%4===1?1+Math.floor(rnd()*4):12+Math.floor(rnd()*40),min:6}));
  db.products.push(...P);
  const sups=d.sup.map((x,k)=>({id:cid+'-s'+k,cid,name:x[0],rif:x[1],phone:'0414-555-02'+k+ci}));db.suppliers.push(...sups);
  const custs=d.cust.map((x,k)=>({id:cid+'-k'+k,cid,name:x[0],doc:x[1],phone:'0412-555-03'+k+ci,list:k===0&&ci===1?'mayor':'detal'}));db.customers.push(...custs);
  const comp=db.companies[ci];
  for(let dd=29;dd>=0;dd--){const n=3+Math.floor(rnd()*(ci===2?3:7));const times=Array.from({length:n},()=>day(dd,8+Math.floor(rnd()*10),Math.floor(rnd()*60))).sort((a,b)=>a-b).map((t,j)=>dd?t:Date.now()-(n-j)*15e5);for(let j=0;j<n;j++){
   const items=[];const k=1+Math.floor(rnd()*3);for(let z=0;z<k;z++){const p=pick(P);if(items.find(i=>i.pid===p.id))continue;items.push({pid:p.id,name:p.name,qty:1+Math.floor(rnd()*3),price:p.prices.detal,cost:p.cost,tax:p.tax})}
   const sub=items.reduce((a,i)=>a+i.qty*i.price,0),iva=items.reduce((a,i)=>a+Math.round(i.qty*i.price*i.tax/100),0),total=sub+iva;
   const m=pick(['usd','usd','pm','pm','pos','ves','zelle']);const cur=M[m].cur;
   db.sales.push({id:uid(),cid,num:comp.prefix+'-'+String(comp.next++).padStart(6,'0'),t:times[j],uid:pick(staff),custId:'',list:'detal',items,sub,iva,total,pays:[{m,usd:total,native:cur==='USD'?total/100:total/100*comp.rate,ref:['pm','zelle','pos'].includes(m)?String(100000+Math.floor(rnd()*899999)):'',ok:dd>0}],change:0,vcur:'USD',rate:comp.rate,status:'ok'});
  }}
  [[20,0],[9,1]].forEach(([dd,si],k)=>{const sup=sups[si%sups.length];const items=P.slice(k*3,k*3+4).map(p=>({pid:p.id,name:p.name,qty:12,cost:p.cost}));db.purchases.push({id:uid(),cid,num:'C-'+String(k+1).padStart(5,'0'),doc:'F-00'+(4410+k),t:day(dd,10,30),supId:sup.id,uid:aid,items,total:items.reduce((a,i)=>a+i.qty*i.cost,0),status:k?'pendiente':'pagada'})});
  for(let dd=6;dd>=1;dd--){staff.forEach(u=>{const ss=db.sales.filter(s=>s.cid===cid&&s.uid===u&&Math.floor((Date.now()-s.t)/864e5)===dd);if(!ss.length)return;
   const exp={};METHODS.forEach(m=>{if(m.k!=='credito')exp[m.k]=0});exp.usd+=20;exp.ves+=500;ss.forEach(s=>s.pays.forEach(p=>{if(exp[p.m]!=null)exp[p.m]+=p.native}));
   const cnt={...exp};const r=rnd();if(r<.25)cnt.usd=Math.max(0,cnt.usd-[1,2,5][Math.floor(rnd()*3)]);else if(r<.35)cnt.ves=cnt.ves+[20,50][Math.floor(rnd()*2)];
   const t0=ss[0].t;db.shifts.push({id:uid(),cid,uid:u,open:t0-36e5,close:ss[ss.length-1].t+18e5,fund:{usd:20,ves:500},exp,cnt,status:'cerrado'})})}
  db.log.push({id:uid(),t:comp.createdAt,cid,uid:'u-super',who:'Tú (super admin)',action:'Creó el comercio y el usuario administrador'});
 });
 db.sales.sort((a,b)=>a.t-b.t);
 return db;
}
