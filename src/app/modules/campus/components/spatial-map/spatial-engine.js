
export function mountSpatial(root,model,hooks){

const $=s=>root.querySelector('#'+s), view=$('view'), reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??true;
const CAMPUS=model.CAMPUS;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const GATES=model.GATES, ROAD=model.ROAD;
const FLOORS=model.FLOORS;
let reports=[];
const colors={old:[.56,.47,.71],a1:[.41,.70,.53],a2:[.31,.66,.77],bed:[.83,.58,.56],mar:[.63,.44,.70],nsa:[.76,.61,.40],biz:[.74,.35,.31],shop:[.79,.49,.55],me1:[.86,.60,.65],me2:[.86,.60,.65],pool:[.30,.71,.84],court:[.65,.72,.68],court1:[.38,.58,.52],court2:[.38,.58,.52]};
const ALIGN=model.ALIGN;
const xy=p=>{
 const x=p[0]-ALIGN.ac[0],y=p[1]-ALIGN.ac[1],a=ALIGN.a[0],b=ALIGN.a[1];
 return [(ALIGN.bc[0]+a*x-b*y-ALIGN.mid[0])*ALIGN.k,(ALIGN.bc[1]+b*x+a*y-ALIGN.mid[1])*ALIGN.k];
};
// The saved Basic Ed coordinate polygon is broader than its drawn frontage.
 // Keep the saved coordinates in CAMPUS, but show the plan footprint in this preview.
 const footprint=b=>b===CAMPUS.bed?b.p:(b.coord??b.p);
const verifiedRooms=f=>f?.traceKind==='manual'&&!!f.spaces?.length;
const selectedFloor=()=>floorSet(state.key).find(f=>String(f.i)===state.floor);
const ANNEX1_POSTED=model.ANNEX1_POSTED;
const floorView=()=>{
 const f=FLOORS.find(f=>String(f.i)===state.floor&&CAMPUS[state.key]?.floors===f.group);
 return f?.group==='ANNEX_1'&&state.planVersion==='posted'&&ANNEX1_POSTED[f.i]?ANNEX1_POSTED[f.i]:f;
};
function floorXYZ(f,p){
 const w=f.width,h=f.height,k=390/Math.max(w,h),x=(p[0]/100-.5)*w*k,y=(p[1]/100-.5)*h*k;
 return h>w*1.45?[y,-x]:[x,y];
}
const fitsCampus=verifiedRooms;
const registerCache=new Map();
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const mul=(a,t)=>[a[0]*t,a[1]*t];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function inside(p,poly){
 let yes=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const [x,y]=poly[i],[X,Y]=poly[j];
  if((y>p[1])!==(Y>p[1])&&p[0]<(X-x)*(p[1]-y)/(Y-y)+x)yes=!yes;
 }
 return yes;
}
function readableRegistration(f,key,poly,local){
 const outlines=[local,...f.spaces.slice(0,f.registrationRoomCount??f.spaces.length).map(room=>room.p.map(p=>floorXYZ(f,p)))], vertices=outlines.flat();
 const bounds=pts=>[Math.min(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[0])),Math.min(...pts.map(p=>p[1])),Math.max(...pts.map(p=>p[1]))];
 const [lx,hx,ly,hy]=bounds(vertices), center=[(lx+hx)/2,(ly+hy)/2], width=hx-lx,height=hy-ly;
 const spans=bounds(poly), span=Math.max(spans[1]-spans[0],spans[3]-spans[2]);
 const probes=outlines.flatMap(p=>p.flatMap((a,i)=>[a,mul(add(a,p[(i+1)%p.length]),.5)]));
 const centroids=outlines.slice(1).map(arr=>mul(arr.reduce((a,p)=>add(a,p),[0,0]),1/arr.length));
 const gateSpace=key==='a1'&&f.level===0?f.spaces.find(r=>r.name.startsWith('Gate 2')):null;
 const anchor=gateSpace?floorXYZ(f,mul(gateSpace.p.reduce((a,p)=>add(a,p),[0,0]),1/gateSpace.p.length)):null;
 const gate=anchor?xy(GATES.find(g=>g[0]===2).slice(1)):null;
 // Fit rotation and a uniform scale, not an axis stretch. The selected plan is
 // approximate where the physical plan and campus outline were not surveyed.
 const angles=new Set();
 for(let j=0;j<poly.length;j++){
  const p=poly[j],q=poly[(j+1)%poly.length]; if(distance(p,q)<span*.13)continue;
  const a=Math.atan2(q[1]-p[1],q[0]-p[0]);
  for(let k=0;k<4;k++)angles.add(Math.round((a+k*Math.PI/2)*1e4)/1e4);
 }
 let best;
 for(const a of angles){
  const u=[Math.cos(a),Math.sin(a)],v=[-u[1],u[0]];
  const [l,r,t,b]=bounds(poly.map(p=>[dot(p,u),dot(p,v)])), w=r-l,h=b-t;
  const k0=Math.min(w/width,h/height);
  for(const scale of [.79,.9,1])for(const fx of [-.08,0,.08])for(const fy of [-.08,0,.08]){
   const origin=add(mul(u,(l+r)/2+fx*w),mul(v,(b+t)/2+fy*h)),k=k0*scale;
   const map=p=>add(origin,add(mul(u,(p[0]-center[0])*k),mul(v,(p[1]-center[1])*k)));
   const contained=probes.reduce((n,p)=>n+Number(inside(map(p),poly)),0)/probes.length;
   const rooms=centroids.reduce((n,p)=>n+Number(inside(map(p),poly)),0)/centroids.length;
   const landmark=gate?Math.min(1,distance(gate,map(anchor))/span):0;
   const score=contained*.8+rooms*.52+k*Math.max(width,height)/span*.46-landmark*.65;
   if(!best||score>best.score)best={map,k,score,center:origin,poly,span,contained,rooms};
  }
 }
 if(!best)throw Error('Missing floor placement: '+f.i);
 return best;
}
function registration(f){
 if(registerCache.has(f))return registerCache.get(f);
 const key=Object.keys(CAMPUS).find(k=>CAMPUS[k].floors===f.group), b=CAMPUS[key], poly=footprint(b).map(xy);
 const local=f.outline.map(p=>floorXYZ(f,p));
 if(f.approximateOverlay){
  const fit=readableRegistration(f,key,poly,local);
  registerCache.set(f,fit); return fit;
 }
 const lo=[Math.min(...local.map(p=>p[0])),Math.min(...local.map(p=>p[1]))],hi=[Math.max(...local.map(p=>p[0])),Math.max(...local.map(p=>p[1]))];
 const center=mul(add(lo,hi),.5), width=hi[0]-lo[0],height=hi[1]-lo[1];
 const shapes=[local,...f.spaces.map(room=>room.p.map(p=>floorXYZ(f,p)))];const checked=shapes.flatMap(loop=>loop.flatMap((a,i)=>{const z=loop[(i+1)%loop.length];return [a,add(mul(a,.75),mul(z,.25)),mul(add(a,z),.5),add(mul(a,.25),mul(z,.75))];}));
 const gate=key==='a2'?xy(GATES.find(g=>g[0]===4).slice(1)):null;
 // Use the side of the Gate 4 landmark to resolve the Annex 2 floor-image orientation.
 const gateLocal=f.anchor?floorXYZ(f,f.anchor):f.i===8?floorXYZ(f,[86,55]):floorXYZ(f,[98,50]);
 let best=null;
 for(let i=0;i<poly.length;i++){
  const a=poly[i], z=poly[(i+1)%poly.length], len=distance(a,z);if(len<1)continue;
  const d=[(z[0]-a[0])/len,(z[1]-a[1])/len];
  for(const u of [d,mul(d,-1),[-d[1],d[0]],[d[1],-d[0]]]){
   const v=[-u[1],u[0]], ps=poly.map(p=>[dot(p,u),dot(p,v)]), lx=Math.min(...ps.map(p=>p[0])),hx=Math.max(...ps.map(p=>p[0])),ly=Math.min(...ps.map(p=>p[1])),hy=Math.max(...ps.map(p=>p[1]));
   const maxScale=Math.min((hx-lx)/width,(hy-ly)/height)*.95;
   for(const fx of [-.25,-.12,0,.12,.25])for(const fy of [-.25,-.12,0,.12,.25]){
    const origin=add(mul(u,(lx+hx)/2+fx*(hx-lx)),mul(v,(ly+hy)/2+fy*(hy-ly)));
    if(!inside(origin,poly))continue;
    const make=k=>p=>add(origin,add(mul(u,(p[0]-center[0])*k),mul(v,(p[1]-center[1])*k)));
    let lower=0,upper=maxScale;
    for(let step=0;step<14;step++){
     const mid=(lower+upper)/2,map=make(mid);
     if(checked.every(p=>inside(map(p),poly)))lower=mid;else upper=mid;
    }
    const map=make(lower);
    const alignment=gate?1/(1+distance(map(gateLocal),gate)/Math.max(hx-lx,hy-ly)*.52):1;
    const score=lower*alignment*(1-.035*(Math.abs(fx)+Math.abs(fy)));
    if(!best||score>best.score)best={map,k:lower,score,center:origin,poly,span:Math.max(hx-lx,hy-ly)};
   }
  }
 }
 if(!best||best.k<.0001)throw Error('Unable to fit floor '+f.i);
 registerCache.set(f,best);
 return best;
}
const floorWorld=(f,p)=>registration(f).map(floorXYZ(f,p));
const floorZ=f=>f.level*10+.15;
const enclosedSpace=sp=>['room','cr','hall','unlabeled'].includes(sp.kind);
function partitionLines(f){
 // Reuse authored doorway gaps, then include enclosed halls that were formerly styled as open areas.
 const src=[...f.walls];
 for(const sp of f.spaces.filter(r=>r.kind==='hall')){
  for(let j=0;j<sp.p.length;j++){
   const a=sp.p[j],b=sp.p[(j+1)%sp.p.length];
   if(f.i===8&&sp.name==='Social Hall'&&j===2){
     // Leave the circulation opening along the hall edge instead of closing it with a wall.
     const edge=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
     src.push([...a,...edge(.53)],[...edge(.68),...b]);
   }else src.push([...a,...b]);
  }
 }
 const uniq=new Map();
 for(const a of src){
  const p=a.slice(0,2),q=a.slice(2,4);if(Math.hypot(p[0]-q[0],p[1]-q[1])<.4)continue;
  const k=[p.join(','),q.join(',')].sort().join('|');
  if(!uniq.has(k))uniq.set(k,a);
 }
 return [...uniq.values()];
}
function exteriorLines(b,f){
 const poly=footprint(b).map(xy), result=[];
 const opening=f?.i===8?floorWorld(f,f.anchor??[50,0]):null;
 let skip=-1,best=Infinity,at=0;
 if(opening){
  for(let i=0;i<poly.length;i++){
   const a=poly[i],q=poly[(i+1)%poly.length],dx=q[0]-a[0],dy=q[1]-a[1],len2=dx*dx+dy*dy;
   const t=Math.max(.08,Math.min(.92,((opening[0]-a[0])*dx+(opening[1]-a[1])*dy)/(len2||1)));
   const e=Math.hypot(opening[0]-a[0]-t*dx,opening[1]-a[1]-t*dy);
   if(e<best){best=e;skip=i;at=t;}
  }
 }
 for(let i=0;i<poly.length;i++){
  const a=poly[i],q=poly[(i+1)%poly.length],len=Math.hypot(q[0]-a[0],q[1]-a[1]);if(len<1)continue;
  if(i!==skip){result.push([a,q]);continue;}
  const ts=Math.min(.22,4.4/len),mid=t=>[a[0]+(q[0]-a[0])*t,a[1]+(q[1]-a[1])*t];
  if(at-ts>.01)result.push([a,mid(at-ts)]);
  if(at+ts<.99)result.push([mid(at+ts),q]);
 }
 return result;
}
const spaceAnchor=(f,space)=>floorWorld(f,[space.p.reduce((s,p)=>s+p[0],0)/space.p.length,space.p.reduce((s,p)=>s+p[1],0)/space.p.length]);
function pickSpace(name){
 const f=floorView();if(!f?.spaces.some(x=>x.name===name))return;
 Object.assign(state,{room:name,report:null});if(fitsCampus(f))transition();else{labels();draw();}
}
const floorSet=key=>{
const b=CAMPUS[key]; if(!b||b.zone)return [];
const refs=FLOORS.filter(f=>f.group===b.floors).sort((a,b)=>a.level-b.level);
return refs.length?refs:[{i:'ground',label:'Ground Floor',level:0,placeholder:true}];
};
const DEFAULT_3D_PITCH=Math.PI*50/180, DEFAULT_3D_YAW=Math.PI*20/180;
let state={planVersion:null,key:'',annex:false,floor:'',filter:'all',room:null,report:null,mode:'3d',pitch:DEFAULT_3D_PITCH,yaw:DEFAULT_3D_YAW},cam={dist:1030,angle:DEFAULT_3D_PITCH,yaw:DEFAULT_3D_YAW,height:0,x:0,y:0},raf=0;
const slabCache=new Map();
function slabInfo(key){
 if(slabCache.has(key))return slabCache.get(key);
 const b=CAMPUS[key],p=footprint(b).map(xy),xlo=Math.min(...p.map(a=>a[0])),xhi=Math.max(...p.map(a=>a[0])),ylo=Math.min(...p.map(a=>a[1])),yhi=Math.max(...p.map(a=>a[1]));
 const cx=(xlo+xhi)/2,cy=(ylo+yhi)/2;
 let at=[cx,cy], best=-1;
 for(let i=0;i<=18;i++)for(let j=0;j<=18;j++){
  const a=[xlo+(xhi-xlo)*i/18,ylo+(yhi-ylo)*j/18];
  if(!inside(a,p))continue;
  const clearance=Math.min(...p.map((u,k)=>{
   const v=p[(k+1)%p.length],w=[v[0]-u[0],v[1]-u[1]];
   const t=Math.max(0,Math.min(1,((a[0]-u[0])*w[0]+(a[1]-u[1])*w[1])/(w[0]**2+w[1]**2||1)));
   return Math.hypot(a[0]-u[0]-t*w[0],a[1]-u[1]-t*w[1]);
  }));
  if(clearance>best){best=clearance;at=a;}
 }
 const z={at,center:[cx,cy],width:xhi-xlo,height:yhi-ylo};
 slabCache.set(key,z);return z;
}
function target(){
 const f=floorView(), sf=selectedFloor();
 if(sf&&!fitsCampus(f)){
  const model=slabInfo(state.key),[x,y]=model.center;
  return {dist:Math.max(205,model.width*1.78,model.height*2.25),angle:state.pitch,yaw:state.yaw,height:floorZ(sf)+2,x,y};
 }
 if(verifiedRooms(f)){
  const r=f.spaces.find(x=>x.name===state.room), reg=registration(f),[x,y]=r?spaceAnchor(f,r):reg.center;
  const frame={dist:f.approximateOverlay?Math.max(110,reg.span*1.95):Math.max(220,reg.span*2.9),angle:state.pitch,yaw:state.yaw,height:floorZ(f),x,y};
  if(r){
   frame.height+=wallHeight(f)*.37;
   frame.dist=Math.min(cam.dist,fitRoom(f,r,frame));
  }
  return frame;
 }
 const b=CAMPUS[state.key], floors=floorSet(state.key), selected=floors.find(f=>String(f.i)===state.floor);
 if(!b)return {dist:1030,angle:state.pitch,yaw:state.yaw,height:0,x:0,y:0};
 const pts=footprint(b).map(xy), span=Math.max(Math.max(...pts.map(p=>p[0]))-Math.min(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[1]))-Math.min(...pts.map(p=>p[1])));
 const [x,y]=b.coord?[pts.reduce((q,p)=>q+p[0],0)/pts.length,pts.reduce((q,p)=>q+p[1],0)/pts.length]:xy(b.a),h=selected?selected.level*10+3:floors.length?Math.max(...floors.map(f=>f.level))*5+8:8;
 return {dist:Math.max(200,span*1.42),angle:state.pitch,yaw:state.yaw,height:b.zone?0:h,x,y};
}
function selectMode(mode){
 if(mode===state.mode)return;
 const three=mode==='3d';
 Object.assign(state,{mode,pitch:three?DEFAULT_3D_PITCH:0,yaw:three?DEFAULT_3D_YAW:0});
 transition({...cam,dist:Math.max(minZoom(three?state.pitch:0),cam.dist),angle:state.pitch,yaw:state.yaw});
}
function visible(r){return(state.filter==='all'||state.filter===r.status)&&(!state.key||(state.key===r.building&&(state.floor===''||state.floor===r.floor)))}
const canvas=$('scene'), fallback=$('fallback');
const gl=canvas.getContext('webgl',{alpha:false,antialias:true,depth:true});
function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
let program,buffer;
if(gl){try{program=gl.createProgram();
gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec4 p; attribute vec3 c; varying vec3 v; void main(){gl_Position=p;v=c;}'));
gl.attachShader(program,shader(gl.FRAGMENT_SHADER,'precision mediump float; varying vec3 v; uniform float a; void main(){gl_FragColor=vec4(v,a);}'));
gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));buffer=gl.createBuffer();}catch(e){program=null;console.error(e);}}
const palette={ground:[.83,.90,.86],path:[.97,.98,.94],neighbor:[.62,.72,.72],upper:[.31,.68,.56],upper2:[.53,.78,.69],wall:[.27,.43,.42],room:[.83,.93,.9],selected:[.25,.76,.51]};
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
function clip(x,y,z){
const p=cam.angle,yaw=cam.yaw,si=Math.sin(p),co=Math.cos(p),sy=Math.sin(yaw),cy=Math.cos(yaw);
const axis=[sy*si,cy*si,co],r=[cy,-sy,0],u=[sy*co*-1,cy*co*-1,si];
const center=[cam.x,cam.y,cam.height], world=[x-center[0],y-center[1],z-center[2]];
const depth=cam.dist-dot(world,axis), aspect=canvas.width/canvas.height;
return [dot(world,r)*1.95/aspect,dot(world,u)*1.95,depth-4,depth];
}
function triangulate(p){
 const area=p.reduce((a,w,i)=>{const q=p[(i+1)%p.length];return a+w[0]*q[1]-w[1]*q[0];},0);
 const ids=Array.from(p,(_,i)=>i);if(area<0)ids.reverse();const out=[];
 const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 for(let loop=0;ids.length>3&&loop<p.length*p.length;loop++){
 let found=false;
 for(let i=0;i<ids.length;i++){
  const k=[ids[(i+ids.length-1)%ids.length],ids[i],ids[(i+1)%ids.length]], [a,b,c]=k.map(j=>p[j]);
  if(side(a,b,c)<=.0001)continue;
  if(ids.some(j=>!k.includes(j)&&side(a,b,p[j])>=0&&side(b,c,p[j])>=0&&side(c,a,p[j])>=0))continue;
  out.push([a,b,c]);ids.splice(i,1);found=true;break;
 }
 if(!found)break;
 }
 if(ids.length===3)out.push(ids.map(i=>p[i]));
 return out;
}
const meshCache=new Map();
const FRONTAGE=model.FRONTAGE;
const SETBACKS=model.SETBACKS;
function boundaryParts(line){
 const parts=[];
 for(let i=1;i<line.length;i++){
  const a=line[i-1],b=line[i],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);if(!len)continue;
  const from=a[2]?Math.min(.83,9/len):0,to=b[2]?1-Math.min(.83,9/len):1;
  const p=[a[0]+dx*from,a[1]+dy*from],q=[a[0]+dx*to,a[1]+dy*to];
  if(to>from)parts.push([p,q]);
 }
 return parts;
}
function floorFaces(f){
 const tris=triangulate(f.floorShell??f.outline);
 if(!f.atriumRect)return tris;
 const [l,t,r,b]=f.atriumRect, guides=[[0,l,1],[0,r,-1],[1,t,1],[1,b,-1]];
 const split=(poly,axis,edge,dir,keep)=>{
  const out=[];
  for(let i=0;i<poly.length;i++){
   const p=poly[i],q=poly[(i+1)%poly.length],dp=(p[axis]-edge)*dir*keep,dq=(q[axis]-edge)*dir*keep;
   if(dp>=0)out.push(p);
   if((dp>0&&dq<0)||(dp<0&&dq>0)){const z=dp/(dp-dq);out.push([p[0]+z*(q[0]-p[0]),p[1]+z*(q[1]-p[1])]);}
  }
  return out;
 };
 return tris.flatMap(tri=>{
  let inside=tri;const kept=[];
  for(const [a,e,d] of guides){
   const outside=split(inside,a,e,d,-1);
   if(outside.length>2)kept.push(...triangulate(outside));
   inside=split(inside,a,e,d,1);
   if(inside.length<3)break;
  }
  return kept;
 });
}
function currentMesh(){
 const out=[];
 const face=(verts,color,shade=1)=>{const c=color.map(v=>v*shade);for(const p of verts)out.push(...clip(...p),...c);};
 function solid(p,z0,z1,color){
  for(const t of triangulate(p))face(t.map(x=>[...x,z1]),color);
  if(z0===z1)return;
  for(let i=0;i<p.length;i++){const l=p[i],r=p[(i+1)%p.length];const a=[...l,z0],b=[...r,z0],c=[...r,z1],d=[...l,z1];face([a,b,c,a,c,d],color,.54+.22*Math.abs((r[0]-l[0])/(Math.hypot(r[0]-l[0],r[1]-l[1])||1)));}
 }
 function extrude(points,z0,z1,color){solid(points.map(xy),z0,z1,color);}

 extrude([[ -800,-600],[2400,-600],[2400,1800],[-800,1800]],-5,-5,[.83,.89,.85]);
 function wallSegment(a,b,base,top,radius,color){
 const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
 if(len<.38||top<=base)return;
 const x=-dy/len*radius,y=dx/len*radius;
 solid([[a[0]+x,a[1]+y],[b[0]+x,b[1]+y],[b[0]-x,b[1]-y],[a[0]-x,a[1]-y]],base,top,color);
 }
 for(const road of ROAD)extrude(road.p,road.z,road.z,road.z===-3?[.96,.97,.94]:[.74,.83,.77]);
 for(const strip of SETBACKS)extrude(strip,-2.95,-2.95,[.88,.88,.82]);
 for(const segment of FRONTAGE.flatMap(boundaryParts)){
  const [a,b]=segment,dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),w=.78,
    nx=-dy/len*w,ny=dx/len*w;
  extrude([[a[0]+nx,a[1]+ny],[b[0]+nx,b[1]+ny],[b[0]-nx,b[1]-ny],[a[0]-nx,a[1]-ny]],-.23,-.23,[.48,.53,.48]);
 }
 for(const [id,b] of Object.entries(CAMPUS)){
  const floors=floorSet(id), selected=id===state.key?(floorView()??floors.find(f=>String(f.i)===state.floor)):null;
  const tint=colors[id]??[.57,.72,.66];
  if(b.zone){extrude(b.p,b.n==='Covered Court'?-1:-.4,b.n==='Covered Court'?-1:-.4,tint);continue;}
  const top=floors.length?Math.max(...floors.map(f=>f.level))*10+10:17;
  if(selected){
    const level=selected.level*10, detailed=fitsCampus(selected);
    if(level>0){
     if(detailed&&selected.atriumRect){
      const shell=selected.floorShell.map(p=>floorWorld(selected,p));
      for(const p of floorFaces(selected)) face(p.map(q=>[...floorWorld(selected,q),level-.1]),tint.map(c=>c*.76));
      for(let k=0;k<shell.length;k++){const a=shell[k],b=shell[(k+1)%shell.length];face([[...a,0],[...b,0],[...b,level-.1],[...a,0],[...b,level-.1],[...a,level-.1]],tint,.72);}
     }else if(detailed&&(selected.floorShell||selected.approximateOverlay))solid((selected.floorShell??selected.outline).map(p=>floorWorld(selected,p)),0,level-.1,tint.map(c=>c*.76));
     else extrude(footprint(b),0,level,tint.map(c=>c*.76));
    }
    if(!detailed||(!selected.floorShell&&!selected.approximateOverlay)){
     extrude(footprint(b),level,level+.14,detailed?[.82,.9,.86]:[.54,.75,.66]);
     for(const [a,q] of exteriorLines(b,detailed?selected:null))
      wallSegment(a,q,level+.14,level+(detailed?4.8:3.8),.78,[.27,.42,.38]);
    }
  }else if(id===state.key&&floors.length){
    let base=0;for(const f of floors){const top=Math.max(base+1,f.level*10+6);extrude(footprint(b),base,top-1,tint);extrude(footprint(b),top-1,top,[.62,.74,.73]);base=top;}
  }else extrude(footprint(b),0,top,tint);
 }
 const f=floorView();
 if(fitsCampus(f)){
  const z=floorZ(f), scale=registration(f).k, outline=(f.floorShell??f.outline).map(p=>floorWorld(f,p));
  if(f.atriumRect){for(const p of floorFaces(f))face(p.map(q=>[...floorWorld(f,q),z+.03]),[.88,.93,.91]);}
  else solid(outline,z-.15,z+.03,[.88,.93,.91]);
  for(const area of f.walkwayPolygons??[])solid(area.map(p=>floorWorld(f,p)),z+.03,z+.09,[.69,.81,.77]);
  if(f.floorShell||f.approximateOverlay){
   const shell=f.floorShell??f.outline;
   const exterior=f.architecturalWallLines??shell.map((p,i)=>[...p,...shell[(i+1)%shell.length]]);
   for(const [x0,y0,x1,y1] of exterior)wallSegment(floorWorld(f,[x0,y0]),floorWorld(f,[x1,y1]),z+.12,z+Math.max(3.7,wallHeight(f)),.6,[.27,.42,.38]);
  }
  if(f.level===0)for(const roof of f.canopyPolygons??[]){
   const p=roof.map(q=>floorWorld(f,q)),top=z+Math.max(3.6,wallHeight(f)*.9);
   solid(p,top-.28,top,[.35,.58,.71]);
  }
  for(const roof of f.roofAreas??[])solid(roof.map(p=>floorWorld(f,p)),z+.036,z+.036,[.56,.64,.65]);
  for(const room of f.spaces){
   if(f.atriumRect&&/open ground/i.test(room.name))continue;
   const selected=room.name===state.room;
   const tint=selected?[.23,.78,.51]:room.kind==='cr'?[.71,.84,.92]:room.kind==='open'?[.79,.91,.85]:[.98,.98,.94];
   solid(room.p.map(p=>floorWorld(f,p)),z+.04,z+(selected?.16:.1),tint);
  }
  for(const [x0,y0,x1,y1] of f.shortPartitions??[]){
   wallSegment(floorWorld(f,[x0,y0]),floorWorld(f,[x1,y1]),z+.10,z+1.35,.43,[.44,.62,.56]);
  }
  for(const [x0,y0,x1,y1] of partitionLines(f)){
   const a=floorWorld(f,[x0,y0]),b=floorWorld(f,[x1,y1]);
   wallSegment(a,b,z+.16,z+wallHeight(f),Math.max(.45,.88*scale),[.31,.46,.41]);
  }
 }
 return new Float32Array(out);
}
let labelRects=[];
function marker(text,x,y,z,kind='',value='',className=''){
const [a,b,,w]=clip(x,y,z);
if(w<=2||Math.abs(a/w)>1.02||Math.abs(b/w)>1.02)return '';
const u=(a/w+1)*50,v=(1-b/w)*50;
if(selectedFloor()){
 const width=canvas.clientWidth||780,height=canvas.clientHeight||490;
 const halfW=(text.length*5.5+12)*.5*100/width,halfH=9*100/height;
 const rect=[u-halfW,v-halfH,u+halfW,v+halfH];
 if(rect[0]<0||rect[2]>100||rect[1]<0||rect[3]>100)return '';
 if(labelRects.some(r=>r[0]<rect[2]&&r[2]>rect[0]&&r[1]<rect[3]&&r[3]>rect[1]))return '';
 labelRects.push(rect);
}
const style='left:'+u+'%;top:'+v+'%';
return kind?'<button class="marker '+className+'" data-'+kind+'="'+value+'" style="'+style+'">'+esc(text)+'</button>':'<span class="marker caption '+className+'" style="'+style+'">'+esc(text)+'</span>';
}
const ROAD_NAMES=model.ROAD_NAMES;
function clipLabelSegment(a,b,w,h){
 const pad=13, dx=b[0]-a[0], dy=b[1]-a[1];
 let near=0,far=1;
 for(const [p,q] of [[-dx,a[0]-pad],[dx,w-pad-a[0]],[-dy,a[1]-pad],[dy,h-pad-a[1]]]){
  if(Math.abs(p)<1e-9){if(q<0)return null;continue;}
  const r=q/p;if(p<0)near=Math.max(near,r);else far=Math.min(far,r);
  if(near>far)return null;
 }
 return [[a[0]+near*dx,a[1]+near*dy],[a[0]+far*dx,a[1]+far*dy]];
}
function roadLabelPath(line,w,h){
 const points=line.map(p=>{
  const [x,y,,z]=clip(...xy(p),-2.8);
  return z>2?[(x/z+1)*w/2,(1-y/z)*h/2]:null;
 });
 let current=[],length=0,best=[],bestLength=0;
 const keep=()=>{if(length>bestLength){best=current;bestLength=length;}current=[];length=0;};
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],seg=a&&b?clipLabelSegment(a,b,w,h):null;
  if(!seg){keep();continue;}
  const [start,end]=seg;
  if(!current.length||Math.hypot(current.at(-1)[0]-start[0],current.at(-1)[1]-start[1])>1){keep();current=[start];}
  current.push(end);length+=Math.hypot(end[0]-start[0],end[1]-start[1]);
 }
 keep();
 if(!best.length)return null;
 // Use the direction through the midpoint so a bend at either endpoint cannot flip the text.
 const from=best[0],to=best.at(-1),dx=to[0]-from[0],dy=to[1]-from[1];
 if((Math.abs(dx)>.14*Math.abs(dy)&&dx<0)||(Math.abs(dx)<=.14*Math.abs(dy)&&dy<0))best=[...best].reverse();
 return {length:bestLength,points:best,d:best.map((p,i)=>(i?'L':'M')+p.map(d=>d.toFixed(1)).join(' ')).join(' ')};
}
function drawRoadLabels(){
 const el=$('roadLabels'),w=canvas.clientWidth,h=canvas.clientHeight;
 if(!program||!w||!h){el.innerHTML='';return;}
 el.setAttribute('viewBox','0 0 '+w+' '+h);
 el.innerHTML=ROAD_NAMES.map((road,i)=>{
  const path=roadLabelPath(road.center,w,h);
  if(!path||path.length<road.name.length*6+15)return '';
  const id='road-line-'+i;
  return '<path id="'+id+'" d="'+path.d+'"/><text dy="3.5"><textPath href="#'+id+'" startOffset="50%" text-anchor="middle">'+road.name+'</textPath></text>';
 }).join('');
}
const GATE_STYLE=model.GATE_STYLE;
function gateLayer(activeFloor,mesh){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!program||!mesh||!w||!h)return '';
 function screen(p){const [x,y,,d]=clip(...xy(p),.3);return d>2?[(x/d+1)*w/2,(1-y/d)*h/2,d]:null;}
 function ndc(x,y){return {x:2*x/w-1,y:1-2*y/h};}
 const covered=(pixel,depth)=>nearestDepthAt(ndc(pixel[0],pixel[1]),mesh)<depth-.75;
 function clearLabel(pixel,gateDepth){
  if(pixel[0]<0||pixel[0]>w||pixel[1]<0||pixel[1]>h)return false;
  const p=ndc(pixel[0],pixel[1]),ray=viewRay(p);
  const d=(.3-ray.eye[2])/ray.dir[2];
  return !covered(pixel,Number.isFinite(d)&&d>2?d:gateDepth);
 }
 function geometry(g){
  const [n]=g;if(activeFloor&&(state.key!=='a2'||n!==4))return '';
  const [x,y,angle,side]=GATE_STYLE[n],r=angle*Math.PI/180;
  const t=[Math.cos(r),Math.sin(r)],normal=[-t[1]*side,t[0]*side];
  const center=screen([x,y]),a=screen([x-9*t[0],y-9*t[1]]),b=screen([x+9*t[0],y+9*t[1]]),
        inner=screen([x+10*normal[0],y+10*normal[1]]);
  if(!center||!a||!b||!inner||center[0]<4||center[0]>w-4||center[1]<4||center[1]>h-4)return '';
  // If frontage geometry is partly blocked, hide the symbol and hit area together.
  if(covered(center,center[2]))return '';
  const span=Math.max(.01,Math.hypot(b[0]-a[0],b[1]-a[1])),u=[(b[0]-a[0])/span,(b[1]-a[1])/span];
  const swing=Math.max(.01,Math.hypot(inner[0]-center[0],inner[1]-center[1])),v=[(inner[0]-center[0])/swing,(inner[1]-center[1])/swing];
  const half=Math.min(18,Math.max(3.4,span/2)),depth=Math.min(11,Math.max(2.2,swing*.62));
  function pixel(along,inward){return [center[0]+along*u[0]+inward*v[0],center[1]+along*u[1]+inward*v[1]];}
  function pt(along,inward){return pixel(along,inward).map(k=>k.toFixed(1)).join(' ');}
  const cropped=![-half-5,-half,0,half,half+5].every(i=>[0,depth].every(j=>clearLabel(pixel(i,j),center[2])));
  const clipId='gate-visibility-'+n;
  let mask='';
  if(cropped){
   const bounds=[pixel(-half-7,-2),pixel(half+7,-2),pixel(-half-7,depth+2),pixel(half+7,depth+2)];
   const left=Math.floor(Math.min(...bounds.map(p=>p[0]))),right=Math.ceil(Math.max(...bounds.map(p=>p[0]))),top=Math.floor(Math.min(...bounds.map(p=>p[1]))),bottom=Math.ceil(Math.max(...bounds.map(p=>p[1])));
   let rects='';
   const step=3;
   for(let y=top;y<bottom;y+=step)for(let x=left;x<right;x+=step){
    if(clearLabel([x+step/2,y+step/2],center[2]))rects+='<rect x="'+x+'" y="'+y+'" width="'+step+'" height="'+step+'"/>';
   }
   if(!rects)return '';
   mask='<clipPath id="'+clipId+'">'+rects+'</clipPath>';
  }
  const opening='M'+pt(-half-5,0)+' L'+pt(-half,0)+' L'+pt(-half,depth)
     +' M'+pt(-half,depth)+' Q'+pt(-half*.36,depth*.97)+' '+pt(0,0)
     +' Q'+pt(half*.36,depth*.97)+' '+pt(half,depth)
     +' M'+pt(half,depth)+' L'+pt(half,0)+' L'+pt(half+5,0);
  const forward=Math.abs(u[0])>.16*Math.abs(u[1])?u[0]>=0:u[1]>=0;
  const along=forward?[-29,29]:[29,-29], id='gate-label-line-'+n,
        label='M'+pt(along[0],-11)+' L'+pt(along[1],-11),
        click=activeFloor?'':' data-gate="'+n+'" role="button" tabindex="0" aria-label="Gate '+n+'"';
  const labelVisible=[-24,-12,0,12,24].every(i=>clearLabel(pixel(i,-11),center[2]));
  const text=labelVisible?'<path id="'+id+'" d="'+label+'" fill="none" stroke="none"/><text class="gate-text"><textPath href="#'+id+'" startOffset="50%" text-anchor="middle">Gate '+n+'</textPath></text>':'';
  const cl=cropped?' clip-path="url(#'+clipId+')"':'';
  const target=activeFloor?'':'<path class="gate-target"'+cl+' d="M'+pt(-half-5,0)+' L'+pt(half+5,0)+'"/>'+(labelVisible?'<path class="gate-target" d="M'+pt(-23,-10)+' L'+pt(23,-10)+'"/>':'');
  return '<g'+click+'>'+mask+'<path class="gate-symbol"'+cl+' d="'+opening+'"/>'+text+target+'</g>';
 }
 return '<svg class="gates-layer" viewBox="0 0 '+w+' '+h+'" '+(activeFloor?'aria-hidden="true"':'role="group" aria-label="Campus gates"')+'>'+GATES.map(geometry).join('')+'</svg>';
}
function reportMarkerAnchors(){
 const f=floorView(), by=new Map();
 for(const item of reports.filter(visible)){
  const b=CAMPUS[item.building];if(!b)continue;
  const sp=f&&f.group===b.floors?f.spaces.find(room=>room.name===item.room):null;
  const scope=sp?'room':'building', key=sp?item.building+'|'+f.i+'|'+sp.name:item.building+'|building';
  if(!by.has(key)){
   const z=sp?floorZ(f)+Math.max(4.4,wallHeight(f)+.4):f?floorZ(f)+7:Math.max(0,...floorSet(item.building).map(a=>a.level))*10+11;
   by.set(key,{building:item.building,scope,world:[...(sp?spaceAnchor(f,sp):xy(b.a)),z],items:[]});
  }
  by.get(key).items.push(item);
 }
 return [...by.values()];
}
function itemPin(kind,count){
 const body='M11 24C9.7 21.9 2 16.1 2 10.6A9 9 0 0 1 20 10.6C20 16.1 12.3 21.9 11 24Z';
 const icon=count>1?'<text x="11" y="13.6">'+count+'</text>':kind==='work'?
 '<path class="map-pin-glyph" d="m7.1 13.7 4.7-4.7m-.1-.1a2.4 2.4 0 0 1 2.8-2.8l-1.1 1.1 1.4 1.4 1.1-1.1a2.4 2.4 0 0 1-2.8 2.8m-5.7-3.3 6.4 6.5m-.4-.6 1 .9"/>' :
 '<path class="map-pin-glyph" d="M7.7 6.7h4.8l1.7 1.7v5.7H7.7Zm4.7.1v1.8h1.7M9.3 10.3h3.1m-3.1 1.9h3.1"/>';
 return '<svg aria-hidden="true" focusable="false" data-pin-icon="'+kind+'" viewBox="0 0 23 27"><path class="map-pin-drop" transform="translate(1 1.1)" d="'+body+'"/><path class="map-pin-face" d="'+body+'"/><path class="map-pin-glint" d="M5 7.9A6.4 6.4 0 0 1 9.6 4.4"/>'+icon+'</svg>';
}
function reportMarkers(){
 const f=floorView(), width=canvas.clientWidth||780,height=canvas.clientHeight||490;
 const html=s=>String(s).replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
 let out='';
 for(const mark of reportMarkerAnchors()){
  const [x,y,,w]=clip(...mark.world);if(w<=2||Math.abs(x/w)>1.02||Math.abs(y/w)>1.02)continue;
  const left=(x/w+1)*50,top=(1-y/w)*50-23/height*100;
  mark.items.forEach((item,i)=>{
   const kind=item.kind??'report',type=kind==='work'?'Work order':'Report';
   const detail=mark.scope==='room'?item.room:CAMPUS[mark.building].n+(item.floor==='unknown'?' (floor not recorded)':item.room?' · '+item.room:'');
   const name=type+' · '+item.name+' · '+detail;
   const active=item.id===state.report, x=left+(i-(mark.items.length-1)/2)*35/width*100;
   out+='<button type="button" class="map-item '+kind+(active?' picked':'')+'" data-map-item="'+esc(item.id)+'" data-marker-scope="'+mark.scope+'" style="left:'+x+'%;top:'+top+'%" aria-label="'+html(name)+'" title="'+html(name)+'"'+(active?' aria-current="true"':'')+'>'+itemPin(kind,1)+'</button>';
  });
 }
 return out;
}
function selectMapItem(id){
 if(!reports.some(r=>r.id===id&&visible(r)))return;
 openReport(id);$('mode').focus({preventScroll:true});
}
function canteenCoverMesh(){
 const f=floorView();
 if(!f?.previewCover||state.mode!=='3d')return new Float32Array(0);
 const top=floorZ(f)+Math.max(3.7,wallHeight(f))+.55;
 const out=[];
 const p=f.previewCover.map(v=>floorWorld(f,v));
 for(const tri of triangulate(p))for(const v of tri)out.push(...clip(...v,top),.33,.54,.61);
 return new Float32Array(out);
}
function draw(){
 let sceneMesh=null;
 const dpr=Math.min(devicePixelRatio||1,2), width=Math.max(1,Math.round(canvas.clientWidth*dpr)),height=Math.max(1,Math.round(canvas.clientHeight*dpr));
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
 if(program){
 gl.viewport(0,0,width,height);gl.clearColor(.83,.90,.86,1);gl.clearDepth(1);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);const data=currentMesh();sceneMesh=data;gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
 const pos=gl.getAttribLocation(program,'p'),col=gl.getAttribLocation(program,'c');
 gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,4,gl.FLOAT,false,28,0);
 gl.enableVertexAttribArray(col);gl.vertexAttribPointer(col,3,gl.FLOAT,false,28,16);
 const alpha=gl.getUniformLocation(program,'a');
 gl.uniform1f(alpha,1);
 gl.drawArrays(gl.TRIANGLES,0,data.length/7);
 const cover=canteenCoverMesh();
 if(cover.length){
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
  gl.uniform1f(alpha,.53);gl.bufferData(gl.ARRAY_BUFFER,cover,gl.DYNAMIC_DRAW);
  gl.drawArrays(gl.TRIANGLES,0,cover.length/7);
  gl.depthMask(true);gl.disable(gl.BLEND);gl.uniform1f(alpha,1);
 }
 }
 fallback.hidden=!!program;
 const scale=$('scaleReadout'), metresPerScreen=2*cam.dist/(Math.max(1,canvas.clientHeight)*1.95*ALIGN.k);
 scale.textContent=!floorView()&&state.mode==='2d'&&Math.abs(cam.angle)<.002?'North up · ~'+(metresPerScreen*100).toFixed(1)+' m per 100 px ·':'';

 let h='';labelRects=[];
 if(program){
 const f=floorView(), sf=selectedFloor();
 if(fitsCampus(f)){
  for(const room of [...f.spaces].sort((a,b)=>Number(b.name===state.room)-Number(a.name===state.room))){
   const name=room.name+(room.uncertain?'*':'');
   if(['Passage','Stair landing','Entry passage','Unlabeled enclosed area'].includes(room.name)&&state.room!==room.name)continue;
   h+=marker(name,...spaceAnchor(f,room),floorZ(f)+Math.max(4.4,wallHeight(f)+.4),'room',room.name,room.name===state.room?'pin focus':'poi focus');
  }
 }
 if(sf){
  const b=CAMPUS[state.key], model=slabInfo(state.key), z=floorZ(sf)+(fitsCampus(f)?wallHeight(f)+3:6);
  const name=marker(b.n,...model.at,z,'','','selected-building');
  h+=name||'<span class="selected-building corner">'+b.n+'</span>';
 }
 for(const [id,b] of Object.entries(CAMPUS)){
  const floors=floorSet(id), selected=id===state.key?floors.find(f=>String(f.i)===state.floor):null;
  if(sf&&id===state.key)continue;
  const z=b.zone?0:selected?selected.level*10+4:floors.length?Math.max(...floors.map(f=>f.level))*10+11:18;
  h+=sf?marker(b.n,...xy(b.a),z,'','','context poi'):marker(b.n,...xy(b.a),z,'building',id,(id===state.key?'pin ':b.zone?'zone ':'')+'poi');
 }
  
 }
 // Replacing DOM labels during flight can steal focus; restore the focused marker when possible.
 const oldFocus=view.contains(root.activeElement)?root.activeElement.dataset:null;
 const active=floorView();
 if(active?.level===0&&active.canopyPolygons?.length&&fitsCampus(active)){
  const roof=active.canopyPolygons[0],p=roof.reduce((a,v)=>[a[0]+v[0]/roof.length,a[1]+v[1]/roof.length],[0,0]);
  h+=marker('Media Agua',...floorWorld(active,p),floorZ(active)+Math.max(3.6,wallHeight(active)*.9)+.08,'','','context poi');
 }
 view.innerHTML=gateLayer(selectedFloor(),sceneMesh)+h+(program?reportMarkers():'');drawRoadLabels();
 if(oldFocus){const next=[...view.querySelectorAll('button,[data-gate]')].find(el=>['building','gate','room'].some(k=>oldFocus[k]&&el.dataset[k]===oldFocus[k]));next?.focus({preventScroll:true});}
}
function labels(){
 $('mode').textContent=state.mode==='3d'?'2D':'3D';
 $('mode').setAttribute('aria-label',state.mode==='3d'?'Switch to 2D map':'Switch to 3D map');
 $('mode').title=$('mode').getAttribute('aria-label');
 const b=CAMPUS[state.key], fl=floorSet(state.key), sourceFloor=floorView(), f=sourceFloor??fl.find(x=>String(x.i)===state.floor);
 const summary=(b?b.n:'UCLM campus')+(f?' · '+f.label:state.floor==='unknown'?' · Unknown floor':'')+(state.room?' · '+state.room:'');
 $('status').textContent=summary;
 hooks.view({
  key:state.key,floor:state.floor||null,room:state.room,report:state.report,summary,planVersion:state.planVersion??'digital',
  canSwitchPlan:!!(f?.group==='ANNEX_1'&&ANNEX1_POSTED[f.i]),
  floors:fl.map(x=>({value:String(x.i),label:x.label})).concat(fl.length?[{value:'unknown',label:'Unknown floor'}]:[]),
  rooms:(sourceFloor?.spaces??[]).map(sp=>({value:sp.name,label:sp.name+(sp.uncertain?' (unconfirmed)':'')})),
 });
}
function transition(destination=target()){labels();cancelAnimationFrame(raf);const from={...cam},to=destination;if(reduced){cam=to;draw();return;}let start=performance.now();function tick(now){let p=Math.min(1,(now-start)/720),smooth=t=>t*t*(3-2*t),q=smooth(p),tilt=to.angle>from.angle?smooth(Math.max(0,(p-.2)/.8)):q;cam={dist:from.dist+(to.dist-from.dist)*q,height:from.height+(to.height-from.height)*q,angle:from.angle+(to.angle-from.angle)*tilt,yaw:from.yaw+(to.yaw-from.yaw)*tilt,x:from.x+(to.x-from.x)*q,y:from.y+(to.y-from.y)*q};draw();if(p<1)raf=requestAnimationFrame(tick);}raf=requestAnimationFrame(tick);}
function openReport(id){const r=reports.find(a=>a.id===id);if(!r)return;Object.assign(state,{key:r.building,annex:true,floor:r.floor,room:r.room,report:id});transition();hooks.selected(id);}
function chooseBuilding(key){if(key&&!CAMPUS[key])return;Object.assign(state,{key,annex:!!key,floor:'',room:null,report:null,planVersion:null});transition();}
function activate(el){if(selectedFloor()&&!el.dataset.room)return;if(el.dataset.room){pickSpace(el.dataset.room);}else if(el.dataset.building){chooseBuilding(el.dataset.building);}else if(el.dataset.gate){const gate=GATES.find(g=>String(g[0])===el.dataset.gate);if(!gate)return;const [x,y]=xy(GATE_STYLE[gate[0]].slice(0,2));transition({...cam,x,y,dist:Math.max(220,cam.dist*.68)});$('status').textContent='Gate '+gate[0]+(gate[0]===5?' · approximate, from evacuation drawing':' · Gate Location Map');}}
view.addEventListener('click',e=>{const item=e.target.closest('[data-map-item]');if(item){selectMapItem(item.dataset.mapItem);return;}const el=e.target.closest('button[data-building],[data-gate],button[data-room]');if(el)activate(el);});
view.addEventListener('keydown',e=>{
 const el=e.target.closest?.('svg [data-gate]');
 if(el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();activate(el);}
});
const pointers=new Map(),clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const wallHeight=f=>Math.max(3.2,registration(f).k*(f.traceKind==='manual'?13:8));
function minZoom(angle=cam.angle){
 const f=floorView();
 return fitsCampus(f)?Math.max(8,wallHeight(f)*2.8+3.5):selectedFloor()?22:angle>.5?185:110;
}
function zoom(factor){cam.dist=clamp(cam.dist*factor,minZoom(),1500);}
function fitRoom(f,room,frame){
 const co=Math.cos(frame.angle),si=Math.sin(frame.angle),cy=Math.cos(frame.yaw),sy=Math.sin(frame.yaw);
 const axis=[sy*si,cy*si,co],right=[cy,-sy,0],up=[-sy*co,-cy*co,si];
 const sx=Math.max(1,canvas.clientWidth||canvas.width),syPx=Math.max(1,canvas.clientHeight||canvas.height),aspect=sx/syPx;
 let need=0;
 for(const point of room.p){
  const [x,y]=floorWorld(f,point);
  for(const z of [floorZ(f),floorZ(f)+wallHeight(f)]){
   const v=[x-frame.x,y-frame.y,z-frame.height];
   need=Math.max(need,dot(v,axis)+Math.max(3,Math.abs(dot(v,right))*1.95/(aspect*.72),Math.abs(dot(v,up))*1.95/.64));
  }
 }
 return Math.max(minZoom(frame.angle),need*1.03);
}
function contentPoint(e){const b=stage.getBoundingClientRect();return {x:2*(e.clientX-b.left)/Math.max(1,b.width)-1,y:1-2*(e.clientY-b.top)/Math.max(1,b.height)};}
function viewRay(p){
 const co=Math.cos(cam.angle),si=Math.sin(cam.angle),cy=Math.cos(cam.yaw),sy=Math.sin(cam.yaw);
 const axis=[sy*si,cy*si,co],r=[cy,-sy,0],u=[-sy*co,-cy*co,si];
 const horizontal=p.x*(canvas.width/canvas.height)/1.95,vertical=p.y/1.95;
 const eye=[cam.x+cam.dist*axis[0],cam.y+cam.dist*axis[1],cam.height+cam.dist*axis[2]];
 const dir=axis.map((v,i)=>-v+r[i]*horizontal+u[i]*vertical);
 return {eye,dir};
}
function pointAt(ray,d){return ray.eye.map((v,i)=>v+ray.dir[i]*d);}
function onPlane(p,z){
 const ray=viewRay(p);if(Math.abs(ray.dir[2])<.002)return null;
 const d=(z-ray.eye[2])/ray.dir[2];if(d<=2||d>Math.max(cam.dist*9,1700))return null;
 return pointAt(ray,d);
}
function nearestDepthAt(p,mesh){
 // Sample the front-most triangle using the same perspective coordinates sent to WebGL.
 let nearest=Infinity;
 for(let i=0;i+20<mesh.length;i+=21){
  const w0=mesh[i+3],w1=mesh[i+10],w2=mesh[i+17];
  if(w0<=2||w1<=2||w2<=2)continue;
  const ax=mesh[i]/w0,ay=mesh[i+1]/w0,bx=mesh[i+7]/w1,by=mesh[i+8]/w1,cx=mesh[i+14]/w2,cy=mesh[i+15]/w2;
  if(p.x<Math.min(ax,bx,cx)||p.x>Math.max(ax,bx,cx)||p.y<Math.min(ay,by,cy)||p.y>Math.max(ay,by,cy))continue;
  const den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);if(Math.abs(den)<1e-10)continue;
  const a=((by-cy)*(p.x-cx)+(cx-bx)*(p.y-cy))/den,
        b=((cy-ay)*(p.x-cx)+(ax-cx)*(p.y-cy))/den,c=1-a-b;
  if(Math.min(a,b,c)<-1e-7)continue;
  nearest=Math.min(nearest,1/(a/w0+b/w1+c/w2));
 }
 return nearest;
}
function surfaceUnder(p){
 const nearest=nearestDepthAt(p,currentMesh());
 return Number.isFinite(nearest)?pointAt(viewRay(p),nearest):onPlane(p,floorView()?floorZ(floorView()):0);
}
function anchorPointAt(world,p){
 if(!world)return false;
 const to=onPlane(p,world[2]);if(!to)return false;
 const x=world[0]-to[0],y=world[1]-to[1];
 if(!Number.isFinite(x+y)||Math.hypot(x,y)>1200)return false;
 cam.x+=x;cam.y+=y;return true;
}
function anchoredZoom(factor,p){
 const before=cam.dist,world=surfaceUnder(p);
 zoom(factor);
 if(cam.dist!==before)anchorPointAt(world,p);
}
function tilt(dx,dy){if(state.mode!=='3d')return;cam.yaw-=dx*.008;cam.angle=clamp(cam.angle-dy*.008,0,1.20);state.pitch=cam.angle;state.yaw=cam.yaw;}
function pan(dx,dy){
 const k=cam.dist/(Math.max(1,canvas.clientHeight)*.975), cy=Math.cos(cam.yaw),sy=Math.sin(cam.yaw), p=Math.max(.40,Math.cos(cam.angle));
 cam.x=clamp(cam.x-dx*k*cy-dy*k*sy/p,-530,530);cam.y=clamp(cam.y+dx*k*sy-dy*k*cy/p,-475,475);
}
const stage=$('mapStage');
let suppressPointerClick=false;
const point=e=>({x:e.clientX,y:e.clientY});
const orbitGesture=e=>state.mode==='3d'&&(e.shiftKey||e.button===1||(e.buttons&4)!==0);
function capture(id){if(!stage.hasPointerCapture(id))stage.setPointerCapture(id);}
function pointerStart(e){
 if(e.target.closest?.('.camera-keys'))return;
 if(e.pointerType==='mouse'&&(e.button!==0&&e.button!==1||e.button===1&&state.mode!=='3d'))return;
 if(!pointers.size)suppressPointerClick=false;
 if(e.button===1)e.preventDefault();
 const here=point(e), label=!!e.target.closest?.('button[data-building],[data-gate],button[data-room],[data-map-item]');
 pointers.set(e.pointerId,{...here,downX:here.x,downY:here.y,active:!label||e.button===1,orbit:orbitGesture(e),hold:null});
 if(pointers.get(e.pointerId).active){cancelAnimationFrame(raf);capture(e.pointerId);}
 if(pointers.size>1){
  suppressPointerClick=true;cancelAnimationFrame(raf);
  for(const [id,p] of pointers){p.active=true;capture(id);}
 }
}
function pointerMove(e){
 const a=pointers.get(e.pointerId);if(!a)return;
 const b=point(e);
 if(!a.active&&Math.hypot(b.x-a.downX,b.y-a.downY)<5)return;
 if(!a.active){a.active=true;cancelAnimationFrame(raf);capture(e.pointerId);}
 if(Math.hypot(b.x-a.downX,b.y-a.downY)>=5)suppressPointerClick=true;
 const other=[...pointers].find(([id])=>id!==e.pointerId)?.[1];
 const dx=b.x-a.x,dy=b.y-a.y;
 if(other){
  const prev=Math.hypot(a.x-other.x,a.y-other.y),next=Math.hypot(b.x-other.x,b.y-other.y);
  const previous=contentPoint({clientX:(a.x+other.x)/2,clientY:(a.y+other.y)/2});
  const middle=contentPoint({clientX:(b.x+other.x)/2,clientY:(b.y+other.y)/2});
  if(prev>10&&next>10&&(state.mode==='2d'||Math.abs(next-prev)>Math.hypot(dx,dy)*.4)){
   const anchor=surfaceUnder(previous);zoom(prev/next);anchorPointAt(anchor,middle);
  }else if(state.mode==='3d')tilt(dx*.45,dy*.45);
 }else if(a.orbit||orbitGesture(e))tilt(dx,dy);else{
  a.hold??=surfaceUnder(contentPoint({clientX:a.x,clientY:a.y}));
  if(!anchorPointAt(a.hold,contentPoint(e)))pan(dx,dy);
 }
 a.x=b.x;a.y=b.y;
 draw();
}
stage.addEventListener('pointerdown',pointerStart);
stage.addEventListener('pointermove',pointerMove);
for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,e=>pointers.delete(e.pointerId));
stage.addEventListener('pointerleave',e=>{if(!pointers.get(e.pointerId)?.active)pointers.delete(e.pointerId);});
stage.addEventListener('click',e=>{
 if(suppressPointerClick&&e.detail>0){suppressPointerClick=false;e.preventDefault();e.stopPropagation();}
},true);
function roomAt(point){
 const f=floorView();if(!program||!fitsCampus(f))return null;
 const floorHit=onPlane(point,floorZ(f)+.10);if(!floorHit)return null;
 const room=f.spaces.find(sp=>inside(floorHit,sp.p.map(p=>floorWorld(f,p))));
 if(!room)return null;
 const front=nearestDepthAt(point,currentMesh()), depth=clip(...floorHit)[3];
 return front+.75>=depth?room.name:null;
}
stage.addEventListener('click',e=>{
 if(e.defaultPrevented||e.detail!==1||e.target.closest?.('button,[data-gate],.camera-keys'))return;
 const room=roomAt(contentPoint(e));if(room)pickSpace(room);
});
stage.addEventListener('auxclick' ,e=>{if(e.button===1)e.preventDefault();});
stage.addEventListener('wheel',e=>{
 e.preventDefault();cancelAnimationFrame(raf);
 anchoredZoom(Math.exp(clamp(e.deltaY*(e.deltaMode===1?14:e.deltaMode===2?80:1),-180,180)*.0017),contentPoint(e));draw();
},{passive:false});
stage.addEventListener('dblclick',e=>{
 if(e.target.closest?.('button'))return;
 e.preventDefault();cancelAnimationFrame(raf);anchoredZoom(.73,contentPoint(e));draw();
});
function cameraButton(f){cancelAnimationFrame(raf);f();draw();}
$('plus').onclick=()=>cameraButton(()=>zoom(.78));$('minus').onclick=()=>cameraButton(()=>zoom(1.28));
$('mode').onclick=()=>selectMode(state.mode==='3d'?'2d':'3d');
$('back').onclick=()=>chooseBuilding('');
const ro=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>draw());
ro?.observe(canvas);
window.addEventListener('resize',draw);
const normalized=v=>String(v??'').normalize('NFKD').toLowerCase().replace(/[’']/g,'').replace(/\b(bldg|building|bld|department)\b/g,'').replace(/[^a-z0-9]/g,'');
const floorToken=v=>{const t=normalized(v).replace(/floor/g,'');if(/^(ground|grond|gf|g|0)$/.test(t))return 'ground';if(/^(roof|roofdeck|rooftop)$/.test(t))return 'roof';return t.replace(/(st|nd|rd|th|f|d)$/, '');};
const campusKey=b=>{
 const tokens=[normalized(b?.code),normalized(b?.name)].filter(Boolean);
 const aliases={old:['old','oldbldg'],a1:['a1','annex1'],a2:['a2','annex2'],bed:['bed','basiced','basiceducation'],nsa:['nsa'],mar:['mar','maritime'],biz:['cbe','businesseconomics','business'],shop:['machineshop'],me1:['me1','meroom1'],me2:['me2','meroom2']};
 return Object.keys(CAMPUS).find(k=>tokens.some(t=>t===normalized(CAMPUS[k].n)||(aliases[k]??[]).includes(t)));
};
function toItem(record){
 const areaKey=record.campusArea?Object.keys(CAMPUS).find(k=>CAMPUS[k].zone&&normalized(CAMPUS[k].n)===normalized(record.campusArea)):null;
 const building=areaKey??campusKey({name:record.buildingName,code:record.buildingCode});if(!building)return null;
 const floors=floorSet(building).filter(f=>!f.placeholder), hint=floorToken(record.floor);
 const roomToken=normalized(record.room);
 const exactMatches=floors.filter(f=>f.spaces.some(sp=>roomToken&&normalized(sp.name)===roomToken));
 const onFloor=hint?floors.filter(f=>floorToken(f.label)===hint):[];
 const linked=floors.filter(f=>'SPATIAL-'+f.i===record.floorCode);
 const candidates=linked.length?linked:onFloor.length?onFloor:(!hint||hint==='1')&&exactMatches.length===1?exactMatches:[];
 const floor=candidates.length===1?candidates[0]:null;
 const roomCandidates=floor?.spaces.filter(sp=>roomToken&&normalized(sp.name)===roomToken)??[];
 return {id:record.key,name:record.no,status:record.status,building,floor:floor?String(floor.i):areaKey?'':'unknown',room:roomCandidates.length===1?roomCandidates[0].name:null,kind:record.kind==='WORK_ORDER'?'work':'report'};
}

const api={
 keyOf:campusKey,
 update(records){
  reports=records.slice(0,2500).map(toItem).filter(Boolean);
  if(state.report&&!reports.some(r=>r.id===state.report)){state.report=null;state.room=null;labels();}
  draw();
 },
 focus(key){if(key===''||CAMPUS[key])chooseBuilding(key);},
 select(id){if(id&&state.report!==id)openReport(id);else if(!id&&state.report){state.report=null;draw();}},
 floor(id){
  if(id&&id!=='unknown'&&!floorSet(state.key).some(f=>String(f.i)===id))return;
  Object.assign(state,{floor:id??'',room:null,report:null,planVersion:null});transition();
 },
 room(name){if(name){pickSpace(name);return;}Object.assign(state,{room:null,report:null});transition();},
 plan(value){if(value!=='digital'&&value!=='posted')return;Object.assign(state,{planVersion:value,room:null,report:null});transition();},
 destroy(){cancelAnimationFrame(raf);ro?.disconnect();window.removeEventListener('resize',draw);if(gl&&program){gl.deleteBuffer(buffer);gl.deleteProgram(program);}root.replaceChildren();},
};
if(!program){hooks.failure();}
labels();draw();
return api;
}
