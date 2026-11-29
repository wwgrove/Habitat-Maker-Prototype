const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
function setup(saved, {rowRings=false,view=false,configure,capturePanels}={}) {
  const dom = new JSDOM(fs.readFileSync(path.join(root, "index.html"), "utf8"), {
    url: "http://localhost/", runScripts: "outside-only"
  });
  const { window } = dom;
  const downloads = [], filenames = [];
  window.structuredClone = structuredClone;
  window.Blob = Blob;
  window.ResizeObserver = class { observe() {} };
  let frame=[];
  const context=new Proxy({}, {get(target,key) {
    if(key==="clearRect") return ()=>{frame=[];};
    if(key==="moveTo" || key==="lineTo") return (x,y)=>frame.push([x,y]);
    return target[key] || (()=>{});
  }});
  window.HTMLCanvasElement.prototype.getContext = () => view?context:{};
  window.HTMLCanvasElement.prototype.getBoundingClientRect = () => view?{width:500,height:400,left:0,top:0}:{width:0,height:0};
  window.HTMLCanvasElement.prototype.setPointerCapture = () => {};
  window.HTMLAnchorElement.prototype.click = function () { filenames.push(this.download); };
  window.URL.createObjectURL = blob => { downloads.push(blob); return "blob:test"; };
  window.URL.revokeObjectURL = () => {};
  window.earcut = require("earcut");
  if(configure) configure(window);
  if(saved) window.localStorage.setItem("basket-studio-v1",JSON.stringify(saved));
  let source=fs.readFileSync(path.join(root, "app.js"), "utf8");
  if(capturePanels) {
    window.capturePanels=capturePanels;
    source=source.replace('function poly(points,fill,stroke,width=1,holes=[],holesValid=true,clipHoles=false) {',
      'function poly(points,fill,stroke,width=1,holes=[],holesValid=true,clipHoles=false) { if(typeof fill==="string" && fill.startsWith("rgb(")) window.capturePanels(points);');
  }
  window.eval(source);
  function set(id, value) {
    const el = window.document.getElementById(id);
    el.value = String(value);
    el.dispatchEvent(new window.Event("input", { bubbles:true }));
  }
  function click(id) {
    window.document.getElementById(id).click();
    if(id==="reset" && !rowRings) window.document.getElementById("autoRowRings").click();
  }
  if(!saved && !rowRings) click("autoRowRings");
  return { window, downloads, filenames, set, click, frame:()=>frame.slice() };
}

test("assembly overview reports scaled row and stacked ring/support positions", () => {
  const {window,set,click}=setup(null,{rowRings:true});
  const doc=window.document;
  doc.getElementById("specOverview").open=true;
  click("weavingSupports");
  set("exportScale",200);
  const sections=[...doc.querySelectorAll("#specTables section")];
  const rows=title=>[...sections.find(section=>section.querySelector("h3").textContent===title).querySelectorAll("tbody tr")]
    .map(row=>[...row.cells].map(cell=>cell.textContent));
  assert.deepEqual(rows("Panel row spacing")[0],["1","9 mm","228 mm","24 mm"]);
  assert.deepEqual(rows("Ring positions and runner spacing")[2].slice(0,3),["Between rows 1 and 2 (polygon)","234 mm","717.5 mm"]);
  assert.deepEqual(rows("Temporary support positions")[0],["Between rows 1 and 2","246 mm","709.1667 mm"]);
  assert.deepEqual(rows("Vertical spacing between levels")[1],["Between rows 1 and 2 · ring","Between rows 1 and 2 · support","12 mm"]);
  assert.match(doc.getElementById("specScale").textContent,/200% export scale/);
  assert.equal(doc.querySelectorAll("#specTop .spec-runner-dot").length,8);
  set("exportScale",0);
  assert.match(doc.getElementById("specScale").textContent,/Enter a valid export scale/);
  assert.equal(doc.querySelectorAll("#specTables table").length,0);
});

test("assembly overview reports actual circular extra-hole spacing and updates units", () => {
  const {window,set}=setup(null,{rowRings:true});
  const doc=window.document, change=(id,value)=>{
    const el=doc.getElementById(id);el.value=value;el.dispatchEvent(new window.Event("change",{bubbles:true}));
  };
  doc.getElementById("specOverview").open=true;
  change("topRing","circle");
  set("ringExtraHoles",2);
  set("ringHoleSpacing",20);
  change("units","cm");
  const section=[...doc.querySelectorAll("#specTables section")].find(el=>el.querySelector("h3").textContent.startsWith("Extra ring holes"));
  const row=[...section.querySelector("tbody tr").cells].map(cell=>cell.textContent);
  assert.equal(row[0],"Top ring");
  assert.equal(row[1],"2");
  assert.equal(row[3],"2 cm");
  assert.match(doc.getElementById("specScale").textContent,/cm/);
});

test("SpaceMouse selects its multi-axis interface and stops stale movement", async () => {
  const frames=new Map();
  let nextFrame=1, clock=0;
  const wrongInterface={
    vendorId:0x256f,productName:"Non-axis interface",collections:[{usagePage:1,usage:2}],
    opened:false,async open(){this.opened=true;},async close(){this.opened=false;},
    addEventListener(){},removeEventListener(){}
  };
  const listeners=new Map();
  const device={
    vendorId:0x256f,productName:"Test SpaceMouse",collections:[{usagePage:1,usage:8}],
    opened:false,async open(){this.opened=true;},async close(){this.opened=false;},
    addEventListener(type,listener){listeners.set(type,listener);},
    removeEventListener(type){listeners.delete(type);}
  };
  const hid=new EventTarget();
  hid.requestDevice=async({filters})=>{
    assert.ok(filters.some(filter=>filter.vendorId===0x256f));
    assert.ok(filters.some(filter=>filter.vendorId===0x046d && filter.usage===8));
    return [wrongInterface,device];
  };
  const configure=window=>{
    Object.defineProperty(window.navigator,"hid",{value:hid,configurable:true});
    Object.defineProperty(window.performance,"now",{value:()=>clock});
    window.requestAnimationFrame=callback=>{const id=nextFrame++;frames.set(id,callback);return id;};
    window.cancelAnimationFrame=id=>frames.delete(id);
  };
  const {window}=setup(null,{configure});
  window.document.getElementById("spaceMouse").click();
  await new Promise(resolve=>window.setTimeout(resolve,0));
  assert.equal(device.opened,true);
  assert.equal(wrongInterface.opened,false);

  const report=new DataView(new Uint8Array([0x2c,1,0,0,0,0]).buffer);
  listeners.get("inputreport")({reportId:1,data:report});
  const runFrame=time=>{
    const [id,callback]=frames.entries().next().value;
    frames.delete(id);
    clock=time;
    callback(time);
  };
  runFrame(0);
  runFrame(16);
  assert.ok(frames.size>0,"active movement should keep requesting frames");
  let time=300;
  while(frames.size && time<1000) {runFrame(time);time+=16;}
  assert.equal(frames.size,0,"stale HID input should ease to rest and stop movement");
});

async function mesh(blob) {
  const view = new DataView(await blob.arrayBuffer());
  const count = view.getUint32(80, true);
  assert.equal(view.byteLength, 84+count*50);
  const edges = new Map(), vertices = [], z = new Set(), parent = new Map();
  function find(key) {
    if(!parent.has(key)) parent.set(key,key);
    if(parent.get(key)!==key) parent.set(key,find(parent.get(key)));
    return parent.get(key);
  }
  for (let i=0;i<count;i++) {
    const base=84+i*50, triangle=[];
    for(let j=0;j<3;j++) {
      const p=[0,1,2].map(k=>view.getFloat32(base+12+j*12+k*4,true));
      assert.ok(p.every(Number.isFinite));
      vertices.push(p);z.add(p[2]);triangle.push(p.join(","));
    }
    for(let j=0;j<3;j++) {
      const a=triangle[j], b=triangle[(j+1)%3], key=[a,b].sort().join("|");
      parent.set(find(a),find(b));
      const edge=edges.get(key) || {count:0,direction:0};
      edge.count++;edge.direction+=a<b?1:-1;edges.set(key,edge);
    }
  }
  for(const edge of edges.values()) {
    assert.equal(edge.count,2,"every edge should join exactly two triangles");
    assert.equal(edge.direction,0,"adjacent triangles should have opposite edge directions");
  }
  const groups=new Map();
  for(const key of parent.keys()){
    const root=find(key), p=key.split(",").map(Number);
    if(!groups.has(root)) groups.set(root,{minX:p[0],maxX:p[0],minY:p[1],maxY:p[1]});
    const g=groups.get(root);g.minX=Math.min(g.minX,p[0]);g.maxX=Math.max(g.maxX,p[0]);g.minY=Math.min(g.minY,p[1]);g.maxY=Math.max(g.maxY,p[1]);
  }
  return {vertices,z:[...z].sort((a,b)=>a-b),count,groups:[...groups.values()],euler:parent.size-edges.size+count};
}

function checkLayoutClearance(svg,clearance=1) {
  const doc=new JSDOM(svg,{contentType:"image/svg+xml"}).window.document;
  const width=Number.parseFloat(doc.documentElement.getAttribute("width"));
  const height=Number.parseFloat(doc.documentElement.getAttribute("height"));
  function path(element) {
    return [...element.getAttribute("d").matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)]
      .map(match=>[Number(match[1]),Number(match[2])]);
  }
  function circle(element) {
    return {x:Number(element.getAttribute("cx")),y:Number(element.getAttribute("cy")),r:Number(element.getAttribute("r"))};
  }
  const parts=[...doc.documentElement.children].map(element=>{
    const kind=element.getAttribute("data-kind"),paths=[...element.querySelectorAll("path")].map(path);
    const circles=[...element.querySelectorAll("circle")].map(circle);
    const outer=kind==="circularRing"?circles[0]:paths[0];
    const inner=kind==="circularRing"?circles[1]:kind==="polygonRing"?paths[1]:null;
    const bounds=Array.isArray(outer)?{
      minX:Math.min(...outer.map(p=>p[0])),maxX:Math.max(...outer.map(p=>p[0])),
      minY:Math.min(...outer.map(p=>p[1])),maxY:Math.max(...outer.map(p=>p[1]))
    }:{minX:outer.x-outer.r,maxX:outer.x+outer.r,minY:outer.y-outer.r,maxY:outer.y+outer.r};
    assert.ok(bounds.minX>=clearance-0.0001 && bounds.minY>=clearance-0.0001 &&
      bounds.maxX<=width-clearance+0.0001 && bounds.maxY<=height-clearance+0.0001,"part clears sheet edge");
    return {kind,outer,inner,bounds};
  });
  const pointDistance=(p,a,b)=>{
    const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
    const t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;
    return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
  };
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function segmentDistance(a,b,c,d) {
    const ab=cross(a,b,c)*cross(a,b,d),cd=cross(c,d,a)*cross(c,d,b);
    if(ab<=0 && cd<=0 && Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0]))<=Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0])) &&
      Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1]))<=Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]))) return 0;
    return Math.min(pointDistance(a,c,d),pointDistance(b,c,d),pointDistance(c,a,b),pointDistance(d,a,b));
  }
  function boundaryDistance(a,b) {
    if(!Array.isArray(a) && !Array.isArray(b)) {
      const d=Math.hypot(a.x-b.x,a.y-b.y);
      return d>a.r+b.r?d-a.r-b.r:d<Math.abs(a.r-b.r)?Math.abs(a.r-b.r)-d:0;
    }
    if(!Array.isArray(a)) [a,b]=[b,a];
    if(!Array.isArray(b)) {
      let minimum=Infinity,maximum=0;
      for(let i=0;i<a.length;i++) {
        minimum=Math.min(minimum,pointDistance([b.x,b.y],a[i],a[(i+1)%a.length]));
        maximum=Math.max(maximum,Math.hypot(a[i][0]-b.x,a[i][1]-b.y));
      }
      return minimum>b.r?minimum-b.r:maximum<b.r?b.r-maximum:0;
    }
    let min=Infinity;
    for(let i=0;i<a.length;i++) for(let j=0;j<b.length;j++)
      min=Math.min(min,segmentDistance(a[i],a[(i+1)%a.length],b[j],b[(j+1)%b.length]));
    return min;
  }
  function inside(p,shape) {
    if(!Array.isArray(shape)) return Math.hypot(p[0]-shape.x,p[1]-shape.y)<shape.r;
    let result=false;
    for(let i=0,j=shape.length-1;i<shape.length;j=i++) {
      const a=shape[i],b=shape[j];
      if((a[1]>p[1])!==(b[1]>p[1]) && p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) result=!result;
    }
    return result;
  }
  const sample=shape=>Array.isArray(shape)?shape[0]:[shape.x+shape.r,shape.y];
  const material=(p,part)=>inside(p,part.outer) && (!part.inner || !inside(p,part.inner));
  for(let i=0;i<parts.length;i++) for(let j=0;j<i;j++) {
    const a=parts[i],b=parts[j],x=a.bounds,y=b.bounds;
    if(x.maxX+clearance<=y.minX || y.maxX+clearance<=x.minX || x.maxY+clearance<=y.minY || y.maxY+clearance<=x.minY) continue;
    for(const c of [a.outer,a.inner].filter(Boolean)) for(const d of [b.outer,b.inner].filter(Boolean))
      assert.ok(boundaryDistance(c,d)>=clearance-0.0002,`${a.kind} and ${b.kind} contours need ${clearance} mm clearance`);
    assert.equal(material(sample(a.outer),b),false,`${a.kind} must not overlap ${b.kind}`);
    assert.equal(material(sample(b.outer),a),false,`${b.kind} must not overlap ${a.kind}`);
  }
  return parts;
}

test("STL contains watertight flat parts with matching ring and panel holes", async () => {
  const app=setup();
  app.click("reset");
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  saved.holes=[[.5,.5]];
  saved.topRing="circle";
  app.window.close();
  const { window, downloads, click }=setup(saved);
  click("exportStl");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  assert.equal(downloads[0].type,"model/stl");
  const model=await mesh(downloads[0]);
  assert.deepEqual(model.z,[0,6]);
  assert.ok(model.vertices.every(p=>p[0]>=1 && p[0]<=1199 && p[1]>=1 && p[1]<=1599));
  assert.equal(model.groups.length,26);
  assert.equal(model.euler,-32,"24 panel holes plus two ring openings and 16 ring holes must remain open");
  window.close();
});

test("sheet dimensions, physical scale, ring holes and fit blocking apply to all exports", async () => {
  const { window, downloads, set, click }=setup();
  click("exportSvg");
  const svg=await downloads[0].text();
  assert.match(svg,/width="1200mm" height="1600mm"/);
  assert.equal((svg.match(/<circle /g)||[]).length,16);
  set("exportScale",50);
  click("exportSvg");
  const scaledSvg=await downloads[1].text();
  assert.match(scaledSvg,/width="1200mm" height="1600mm"/);
  assert.equal((scaledSvg.match(/r="1\.5"/g)||[]).length,16);
  click("exportEps");
  const eps=await downloads[2].text();
  assert.equal((eps.match(/ 0 360 arc/g)||[]).length,16);
  assert.match(eps,/%%BoundingBox: 0 0 3402 4536/);
  click("exportStl");
  const model=await mesh(downloads[3]);
  assert.deepEqual(model.z,[0,3]);
  set("bedWidth",220);set("bedHeight",220);
  for(const id of ["exportSvg","exportAi","exportEps","exportStl"]) click(id);
  assert.equal(downloads.length,4);
  assert.match(window.document.getElementById("notice").textContent,/Could not fit/);
  window.close();
});

test("bed dimensions convert with units and survive design reload", () => {
  const app=setup();
  const units=app.window.document.getElementById("units");
  units.value="in";
  units.dispatchEvent(new app.window.Event("change",{bubbles:true}));
  app.set("bedWidth",20);
  app.set("bedHeight",30);
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  assert.equal(saved.bedWidth,508);
  assert.equal(saved.bedHeight,762);
  app.window.close();
  const loaded=setup(saved);
  assert.equal(loaded.window.document.getElementById("bedWidth").value,"20");
  assert.equal(loaded.window.document.getElementById("bedHeight").value,"30");
  loaded.window.close();
});

test("nested layouts keep one millimetre between actual outlines and sheet edges", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{sides:6,rows:3,top:320,middle:245,bottom:175,height:640,shape:"scallop",
    points:[[.15,0],[.85,0],[1,.22],[.88,.5],[1,.78],[.85,1],[.15,1],[0,.78],[.12,.5],[0,.22]],
    cornerRadius:11,ringWidth:20,topRing:"circle",bottomRing:"circle",rowRingShape:"circle",
    autoRowRings:true,weavingSupports:true,bedWidth:700,bedHeight:1200,bedSpacing:1,layoutSpacingVersion:1});
  for(const options of [
    {topRing:"circle",bottomRing:"circle",rowRingShape:"circle",scale:100},
    {topRing:"polygon",bottomRing:"circle",rowRingShape:"polygon",scale:50}
  ]) {
    const app=setup({...saved,...options},{rowRings:true});
    app.set("exportScale",options.scale);app.click("exportSvg");
    assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
    const parts=checkLayoutClearance(await app.downloads[0].text());
    const rings=parts.filter(p=>p.kind==="circularRing" || p.kind==="polygonRing");
    assert.equal(rings.length,4);
    assert.ok(rings.some((ring,i)=>rings.slice(0,i).some(other=>
      ring.bounds.minX>other.bounds.minX && ring.bounds.maxX<other.bounds.maxX &&
      ring.bounds.minY>other.bounds.minY && ring.bounds.maxY<other.bounds.maxY)),
      "at least one ring is nested in another");
    app.window.close();
  }
});

test("spacing defaults to one millimetre and larger requested spacing remains safe", async () => {
  const app=setup(undefined,{rowRings:true});
  assert.equal(app.window.document.getElementById("bedSpacing").value,"1");
  app.set("bedSpacing",5);app.click("exportSvg");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  checkLayoutClearance(await app.downloads[0].text(),5);
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  app.window.close();
  const reloaded=setup(saved,{rowRings:true});
  assert.equal(reloaded.window.document.getElementById("bedSpacing").value,"5");
  reloaded.window.close();
  delete saved.layoutSpacingVersion;
  const migrated=setup(saved,{rowRings:true});
  assert.equal(migrated.window.document.getElementById("bedSpacing").value,"1");
  migrated.window.close();
});

test("panels can be packed safely inside ring openings", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:1,height:100,top:600,middle:600,bottom:600,ringWidth:15,
    topRing:"circle",bottomRing:"circle",autoRowRings:false,bedWidth:1600,bedHeight:1200});
  const app=setup(saved);
  app.click("exportSvg");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  const parts=checkLayoutClearance(await app.downloads[0].text());
  const rings=parts.filter(p=>p.kind==="circularRing"),panels=parts.filter(p=>p.kind==="panel");
  assert.ok(panels.some(panel=>rings.some(ring=>panel.outer.every(([x,y])=>
    Math.hypot(x-ring.inner.x,y-ring.inner.y)<ring.inner.r-1))),"a panel is inside a ring opening");
  app.window.close();
});

test("locked basket dimensions resize together without changing rope holes", async () => {
  const {window,downloads,set,click}=setup();
  const lock=window.document.getElementById("lockProportions");
  lock.checked=true;
  lock.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("heightInput",450);
  let state=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  assert.deepEqual([state.height,state.top,state.middle,state.bottom],[450,550,393.75,237.5]);
  assert.deepEqual([state.holeDiameter,state.ringWidth,state.thickness,state.gap],[6,10,6,9]);
  click("exportSvg");
  assert.equal((await downloads[0].text()).match(/r="3"/g).length,16);
  set("heightInput",800);
  const field=window.document.getElementById("heightInput");
  assert.equal(field.validity.customError,true);
  field.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.equal(field.value,"450");
  assert.equal(JSON.parse(window.localStorage.getItem("basket-studio-v1")).height,450);
  lock.checked=false;
  lock.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("height",500);
  state=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  assert.equal(state.height,500);
  assert.equal(state.top,550);
  window.close();
});

test("small-scale basket keeps the requested hole diameter in STL and SVG", async () => {
  const {window,downloads,set,click}=setup();
  const lock=window.document.getElementById("lockProportions");
  lock.checked=true;
  lock.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("heightInput",90);
  let state=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  assert.deepEqual([state.height,state.top,state.middle,state.bottom],[90,110,78.75,47.5]);
  assert.equal(state.holeDiameter,6);
  click("exportSvg");
  click("exportStl");
  assert.equal(downloads.length,2,window.document.getElementById("notice").textContent);
  assert.equal(((await downloads[0].text()).match(/r="3"/g)||[]).length,16);
  const model=await mesh(downloads[1]);
  assert.deepEqual(model.z,[0,6]);
  set("holeDiameter",0.5);
  set("ringHoleDiameter",0.5);
  set("thickness",0.6);
  set("ringWidth",1.5);
  set("ropeWidth",0.4);
  state=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  assert.deepEqual([state.holeDiameter,state.thickness,state.ringWidth,state.ropeWidth],[0.5,0.6,1.5,0.4]);
  window.close();
});

test("ring holes have independent diameter and evenly spaced extras in all exports", async () => {
  const app=setup();
  app.click("reset");
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  saved.holes=[[.5,.5]];
  saved.topRing="circle";
  app.window.close();
  const {window,downloads,set,click}=setup(saved);
  set("holeDiameter",2);
  set("ringHoleDiameter",4);
  set("ringExtraHoles",2);
  click("exportSvg");
  const svg=await downloads[0].text();
  assert.equal((svg.match(/r="1"/g)||[]).length,24);
  assert.equal((svg.match(/r="2"/g)||[]).length,48);
  const circles=[...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/g)]
    .map(match=>({x:Number(match[1]),y:Number(match[2]),r:Number(match[3])}));
  const topCenter=circles.find(circle=>circle.r===225);
  const ringHoles=circles.filter(circle=>circle.r===2);
  const topHoles=ringHoles.filter(hole=>Math.abs(Math.hypot(hole.x-topCenter.x,hole.y-topCenter.y)-220)<.001);
  const bottomHoles=ringHoles.filter(hole=>!topHoles.includes(hole));
  assert.equal(topHoles.length,24);
  assert.equal(bottomHoles.length,24);
  for(const [holes,spacing] of [[topHoles,440*Math.sin(Math.PI/24)],[bottomHoles,190*Math.sin(Math.PI/8)/3]]) {
    for(const hole of holes) {
      const neighbors=holes.filter(other=>other!==hole && Math.abs(Math.hypot(hole.x-other.x,hole.y-other.y)-spacing)<.001);
      assert.equal(neighbors.length,2,"each hole should have two equally spaced neighbors");
    }
  }
  click("exportEps");
  assert.equal((await downloads[1].text()).match(/ 0 360 arc/g).length,74);
  click("exportStl");
  const model=await mesh(downloads[2]);
  assert.equal(model.euler,-96,"24 panel holes plus two openings and 48 ring holes");
  const stored=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  assert.equal(stored.holeDiameter,2);
  assert.equal(stored.ringHoleDiameter,4);
  assert.equal(stored.ringExtraHoles,2);
  window.close();
  const loaded=setup(stored);
  assert.equal(loaded.window.document.getElementById("ringHoleDiameter").value,"4");
  assert.equal(loaded.window.document.getElementById("ringExtraHoles").value,"2");
  loaded.window.close();
});

test("legacy designs migrate ring diameter and ring overlap blocks export independently", () => {
  const app=setup();
  app.click("reset");
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  saved.holeDiameter=3;
  delete saved.ringHoleDiameter;
  delete saved.ringExtraHoles;
  delete saved.extraRing;
  delete saved.extraRingShape;
  delete saved.extraRingPosition;
  delete saved.weavingSupports;
  delete saved.supportHoleDiameter;
  delete saved.supportClearance;
  delete saved.supportExtras;
  app.window.close();
  const {window,downloads,set,click}=setup(saved);
  assert.equal(window.document.getElementById("ringHoleDiameter").value,"3");
  assert.equal(window.document.getElementById("ringExtraHoles").value,"0");
  assert.equal(window.document.getElementById("extraRing").checked,false);
  assert.equal(window.document.getElementById("weavingSupports").checked,false);
  const units=window.document.getElementById("units");
  units.value="cm";
  units.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.equal(window.document.getElementById("ringHoleDiameter").value,"0.3");
  set("ringHoleDiameter",0.4);
  assert.equal(JSON.parse(window.localStorage.getItem("basket-studio-v1")).ringHoleDiameter,4);
  units.value="mm";
  units.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("holeDiameter",30);
  click("exportSvg");
  assert.equal(downloads.length,1,"panel diameter alone must not invalidate ring holes");
  set("ringHoleDiameter",9);
  set("ringExtraHoles",20);
  assert.match(window.document.getElementById("exportWarning").textContent,/Ring holes touch or overlap/);
  click("exportSvg");
  assert.equal(downloads.length,1);
  set("ringExtraHoles",0);
  set("ringHoleDiameter",10);
  assert.match(window.document.getElementById("exportWarning").textContent,/Ring holes touch or cross/);
  click("exportStl");
  assert.equal(downloads.length,1);
  window.close();
});

test("manual spacing centers extra holes on circular and polygon rings", async () => {
  const {window,downloads,set,click}=setup();
  const top=window.document.getElementById("topRing");
  top.value="circle";top.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("ringHoleDiameter",4);set("ringExtraHoles",3);set("ringHoleSpacing",20);
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  const circles=[...(await downloads[0].text()).matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/g)]
    .map(m=>({x:Number(m[1]),y:Number(m[2]),r:Number(m[3])}));
  const center=circles.find(c=>c.r===225);
  const holes=circles.filter(c=>c.r===2);
  const circular=holes.filter(c=>Math.abs(Math.hypot(c.x-center.x,c.y-center.y)-220)<.002);
  const polygon=holes.filter(c=>!circular.includes(c));
  assert.equal(circular.length,32);assert.equal(polygon.length,32);
  const angles=circular.map(c=>Math.atan2(c.y-center.y,c.x-center.x)).sort((a,b)=>a-b);
  const differences=angles.map((a,i)=>((angles[(i+1)%angles.length]-a+2*Math.PI)%(2*Math.PI)));
  const step=2*Math.asin(20/440), margin=(Math.PI/4-2*step)/2;
  assert.equal(differences.filter(d=>Math.abs(d-step)<.00001).length,16);
  assert.equal(differences.filter(d=>Math.abs(d-margin)<.00001).length,16);
  const middle={x:(Math.min(...polygon.map(p=>p.x))+Math.max(...polygon.map(p=>p.x)))/2,
    y:(Math.min(...polygon.map(p=>p.y))+Math.max(...polygon.map(p=>p.y)))/2};
  const runners=polygon.filter(p=>Math.abs(Math.hypot(p.x-middle.x,p.y-middle.y)-95)<.002);
  assert.equal(runners.length,8);
  const a=runners[0], b=runners.find(p=>Math.abs(Math.hypot(p.x-a.x,p.y-a.y)-190*Math.sin(Math.PI/8))<.002);
  assert.ok(b);
  const along=polygon.filter(p=>{
    const dx=b.x-a.x,dy=b.y-a.y, f=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy);
    return f>=-.00001 && f<=1.00001 && Math.abs((p.x-a.x)*dy-(p.y-a.y)*dx)/Math.hypot(dx,dy)<.002;
  }).sort((p,q)=>Math.hypot(p.x-a.x,p.y-a.y)-Math.hypot(q.x-a.x,q.y-a.y));
  assert.equal(along.length,5);
  assert.ok(Math.hypot(along[2].x-(a.x+b.x)/2,along[2].y-(a.y+b.y)/2)<.002);
  for(const [i,j] of [[1,2],[2,3]]) assert.ok(Math.abs(Math.hypot(along[i].x-along[j].x,along[i].y-along[j].y)-20)<.002);
  window.close();
});

test("extra holes can be selected independently for each ring and exported", async () => {
  const {window,downloads,set,click}=setup(undefined,{rowRings:true});
  set("rows",4);set("bedWidth",3000);set("bedHeight",3000);
  window.document.querySelector('#rowRingChoices input[data-position="gap:1"]').click();
  click("extraRing");set("extraRingPosition",25);
  set("ringExtraHoles",2);set("ringHoleSpacing",15);
  const choice=key=>window.document.querySelector(`#ringHoleChoices input[data-position="${key}"]`);
  assert.equal(window.document.querySelectorAll("#ringHoleChoices input").length,5);
  for(const key of ["bottom","gap:3","intermediate"]) choice(key).click();
  click("exportSvg");click("exportEps");click("exportStl");
  assert.equal(downloads.length,3,window.document.getElementById("notice").textContent);
  assert.equal(((await downloads[0].text()).match(/r="3"/g)||[]).length,72);
  assert.equal(((await downloads[1].text()).match(/ 0 360 arc/g)||[]).length,72);
  assert.equal((await mesh(downloads[2])).euler,-80);
  window.document.querySelector('#rowRingChoices input[data-position="gap:3"]').click();
  assert.equal(choice("gap:3"),null);
  window.document.querySelector('#rowRingChoices input[data-position="gap:3"]').click();
  assert.equal(choice("gap:3").checked,false);
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  window.close();
  const loaded=setup(saved,{rowRings:true});
  assert.equal(loaded.window.document.querySelector('#ringHoleChoices input[data-position="bottom"]').checked,false);
  assert.equal(loaded.window.document.querySelector('#ringHoleChoices input[data-position="gap:2"]').checked,true);
  assert.equal(loaded.window.document.getElementById("ringHoleSpacing").value,"15");
  loaded.window.close();
});

test("hole count is not capped at twenty and invalid spacing blocks every export", async () => {
  const {window,downloads,set,click}=setup();
  set("ringHoleDiameter",1);set("ringExtraHoles",21);
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  assert.equal(((await downloads[0].text()).match(/r="0\.5"/g)||[]).length,352);
  set("ringExtraHoles",3);set("ringHoleSpacing",100);
  assert.match(window.document.getElementById("exportWarning").textContent,/spacing extends beyond a bay/i);
  for(const id of ["exportSvg","exportAi","exportEps","exportStl"]) click(id);
  assert.equal(downloads.length,1);
  set("ringHoleSpacing",0.5);
  assert.match(window.document.getElementById("exportWarning").textContent,/ring holes touch or overlap/i);
  set("ringHoleSpacing",0);
  assert.doesNotMatch(window.document.getElementById("exportWarning").textContent,/ring holes touch or overlap/i);
  const units=window.document.getElementById("units");
  units.value="cm";units.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("ringHoleSpacing",1.5);
  assert.equal(JSON.parse(window.localStorage.getItem("basket-studio-v1")).ringHoleSpacing,15);
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  delete saved.ringHoleSpacing;delete saved.disabledExtraHoleRings;
  window.close();
  const loaded=setup(saved);
  assert.equal(loaded.window.document.getElementById("ringHoleSpacing").value,"0");
  assert.ok([...loaded.window.document.querySelectorAll("#ringHoleChoices input")].every(input=>input.checked));
  loaded.window.close();
});

test("large valid hole patterns retain every hole in the export", async () => {
  const {window,downloads,set,click}=setup();
  set("sides",3);set("ringHoleDiameter",0.1);set("ringExtraHoles",1000);
  assert.match(window.document.getElementById("ringHolePreviewNote").textContent,/simplified in the preview/i);
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  assert.equal(((await downloads[0].text()).match(/r="0\.05"/g)||[]).length,6006);
  window.close();
});

test("optional intermediate ring follows the profile and is exported and saved", async () => {
  const {window,downloads,set,click}=setup();
  set("rows",4);
  assert.equal(window.document.getElementById("extraRingPosition").disabled,true);
  click("extraRing");
  assert.equal(window.document.getElementById("extraRingPosition").disabled,false);
  assert.equal(window.document.getElementById("detailRings").textContent,"03");
  set("extraRingPosition",25);
  set("ringExtraHoles",1);
  const shape=window.document.getElementById("extraRingShape");
  shape.value="circle";
  shape.dispatchEvent(new window.Event("change",{bubbles:true}));
  click("exportSvg");
  const svg=await downloads[0].text();
  assert.equal((svg.match(/r="3"/g)||[]).length,48);
  assert.match(svg,/r="193\.75"/,"outer radius follows the 377.5 mm diameter at 25% plus ring width");
  assert.match(svg,/r="183\.75"/);
  click("exportEps");
  assert.equal((await downloads[1].text()).match(/ 0 360 arc/g).length,50);
  click("exportStl");
  assert.equal(downloads.length,3,window.document.getElementById("notice").textContent);
  const model=await mesh(downloads[2]);
  assert.equal(model.groups.length,35);
  assert.equal(model.euler,-32);
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  window.close();
  const loaded=setup(saved);
  assert.equal(loaded.window.document.getElementById("extraRing").checked,true);
  assert.equal(loaded.window.document.getElementById("extraRingShape").value,"circle");
  assert.equal(loaded.window.document.getElementById("extraRingPosition").value,"25");
  loaded.click("extraRing");
  assert.equal(loaded.window.document.getElementById("detailRings").textContent,"02");
  loaded.click("exportSvg");
  assert.equal(((await loaded.downloads[0].text()).match(/r="3"/g)||[]).length,32);
  loaded.window.close();
});

test("intermediate ring validation covers its opening and proximity to end rings", () => {
  const {window,downloads,set,click}=setup();
  set("rows",2);
  set("top",200);set("bottom",200);set("middle",30);
  set("ringWidth",35);
  click("extraRing");
  assert.match(window.document.getElementById("exportWarning").textContent,/ring width would close an opening/i);
  click("exportSvg");
  assert.equal(downloads.length,0);
  set("ringWidth",10);
  set("extraRingPosition",1);
  assert.match(window.document.getElementById("exportWarning").textContent,/intermediate ring touches an end ring/i);
  click("exportStl");
  assert.equal(downloads.length,0);
  click("extraRing");
  assert.doesNotMatch(window.document.getElementById("exportWarning").textContent,/intermediate ring touches an end ring/i);
  window.close();
});

test("STL circular edge safety includes the intermediate ring", () => {
  const {window,downloads,set,click}=setup();
  set("rows",2);
  set("top",100);set("bottom",100);set("middle",800);
  set("bedWidth",5000);set("bedHeight",5000);
  set("ringHoleDiameter",9.8);
  click("extraRing");
  const shape=window.document.getElementById("extraRingShape");
  shape.value="circle";
  shape.dispatchEvent(new window.Event("change",{bubbles:true}));
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  click("exportStl");
  assert.equal(downloads.length,1);
  assert.match(window.document.getElementById("notice").textContent,/STL circle approximation/);
  window.close();
});

test("weaving supports follow row boundaries, support extra pieces, units and saved designs", () => {
  const {window,set,click}=setup();
  assert.equal(window.document.getElementById("detailSupports").textContent,"00");
  click("weavingSupports");
  for(const [rows,count] of [[1,"00"],[2,"01"],[3,"02"],[4,"03"]]) {
    set("rows",rows);
    assert.equal(window.document.getElementById("detailSupports").textContent,count);
  }
  set("supportExtras",1);
  assert.equal(window.document.getElementById("detailSupports").textContent,"07");
  set("layers",3);
  assert.equal(window.document.getElementById("detailSupports").textContent,"07","panel stacking must not change row supports");
  const units=window.document.getElementById("units");
  units.value="cm";
  units.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("supportHoleDiameter",3);
  set("supportClearance",0.1);
  set("supportSpokeWidth",4);
  set("supportProngWidth",0.8);
  set("supportForkLength",1.2);
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  assert.equal(saved.supportHoleDiameter,30);
  assert.equal(saved.supportClearance,1);
  assert.deepEqual([saved.supportSpokeWidth,saved.supportProngWidth,saved.supportForkLength],[40,8,12]);
  window.close();
  const loaded=setup(saved);
  assert.equal(loaded.window.document.getElementById("weavingSupports").checked,true);
  assert.equal(loaded.window.document.getElementById("supportHoleDiameter").value,"3");
  assert.equal(loaded.window.document.getElementById("supportExtras").value,"1");
  assert.equal(loaded.window.document.getElementById("supportSpokeWidth").value,"4");
  assert.equal(loaded.window.document.getElementById("supportProngWidth").value,"0.8");
  assert.equal(loaded.window.document.getElementById("supportForkLength").value,"1.2");
  loaded.window.close();
});

test("support exports have symmetric outward-open forks and watertight center holes", async () => {
  const {window,downloads,set,click}=setup();
  click("weavingSupports");
  set("supportHoleDiameter",30);
  set("supportSpokeWidth",38);
  set("supportProngWidth",10);
  set("supportForkLength",12);
  set("supportForkDiameter",9);
  set("bedWidth",2000);set("bedHeight",2000);
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  const svg=await downloads[0].text();
  const paths=[...svg.matchAll(/<path d="([^"]+)"/g)].map(match=>
    [...match[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(point=>[Number(point[1]),Number(point[2])]));
  const supports=paths.filter(points=>points.length>100);
  assert.equal(supports.length,2);
  assert.equal((svg.match(/r="15"/g)||[]).length,2);
  const inside=(points,x,y)=>points.reduce((hit,p,i)=>{
    const q=points[(i+points.length-1)%points.length];
    return (p[1]>y)!==(q[1]>y) && x<(q[0]-p[0])*(y-p[1])/(q[1]-p[1])+p[0]?!hit:hit;
  },false);
  const expected=[(440+(315-440)*2/3)/2,(315+(190-315)/3)/2];
  const found=[];
  for(const points of supports) {
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    const x=(Math.min(...xs)+Math.max(...xs))/2, y=(Math.min(...ys)+Math.max(...ys))/2;
    const notch=9/2/Math.cos(Math.PI/32), radius=(Math.max(...xs)-Math.min(...xs))/2-12;
    found.push(radius);
    const hasPoint=(point)=>points.some(p=>Math.hypot(p[0]-point[0],p[1]-point[1])<.001);
    const hub=Math.max(15+6,19/Math.sin(Math.PI/8)*1.1);
    const root=Math.sqrt(hub*hub-19*19);
    for(let i=0;i<8;i++) {
      const a=i*Math.PI/4, c=Math.cos(a),s=Math.sin(a);
      const at=(radial,tangent)=>[x+radial*c-tangent*s,y+radial*s+tangent*c];
      assert.equal(inside(points,...at(radius,0)),false,"runner center lies in open fork");
      assert.equal(inside(points,...at(radius+6,0)),false,"fork opens to the outside");
      assert.equal(inside(points,...at(radius+6,notch+5)),true,"fork has material on either side");
      assert.equal(inside(points,...at(radius-notch-2,0)),true,"rope seats against the fork back");
      assert.ok(hasPoint(at(radius+12,notch+10)),"fork tip matches requested length and prong width");
      assert.ok(hasPoint(at(root,19)),"spoke matches requested width at the hub");
    }
  }
  found.sort((a,b)=>a-b); expected.sort((a,b)=>a-b);
  for(let i=0;i<2;i++) assert.ok(Math.abs(found[i]-expected[i])<.001,"support size follows its row boundary");
  click("exportEps");
  assert.equal((await downloads[1].text()).match(/ 0 360 arc/g).length,18);
  click("exportStl");
  assert.equal(downloads.length,3,window.document.getElementById("notice").textContent);
  const model=await mesh(downloads[2]);
  assert.equal(model.groups.length,28);
  assert.deepEqual(model.z,[0,6]);
  assert.equal(model.euler,16);
  window.close();
});

test("legacy support designs keep their original fork and spoke sizes", () => {
  const app=setup();
  app.click("weavingSupports");
  app.set("ropeWidth",8);
  app.set("thickness",4);
  app.set("supportClearance",1);
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  delete saved.supportSpokeWidth;
  delete saved.supportProngWidth;
  delete saved.supportForkLength;
  delete saved.supportHubDiameter;
  app.window.close();
  const loaded=setup(saved);
  const notch=4.5/Math.cos(Math.PI/32);
  assert.ok(Math.abs(Number(loaded.window.document.getElementById("supportSpokeWidth").value)-2*(notch+4))<1e-9);
  assert.equal(Number(loaded.window.document.getElementById("supportProngWidth").value),4);
  assert.equal(Number(loaded.window.document.getElementById("supportHubDiameter").value),0);
  assert.ok(Math.abs(Number(loaded.window.document.getElementById("supportForkLength").value)-notch/2)<1e-9);
  loaded.window.close();
});

test("center reinforcement fills between spokes while preserving the hole and open forks", async () => {
  const {window,downloads,set,click}=setup();
  assert.equal(window.document.getElementById("supportHubDiameter").disabled,true);
  click("weavingSupports");
  set("bedWidth",2000);set("bedHeight",2000);
  click("exportSvg");
  set("supportHubDiameter",160);
  click("exportSvg");
  assert.equal(downloads.length,2,window.document.getElementById("notice").textContent);
  const supports=async blob=>[...(await blob.text()).matchAll(/<path d="([^"]+)"/g)].map(match=>
    [...match[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(p=>[Number(p[1]),Number(p[2])]))
    .filter(points=>points.length>100);
  const before=await supports(downloads[0]), after=await supports(downloads[1]);
  assert.equal(before.length,2);assert.equal(after.length,2);
  const contains=(points,dx,dy)=>{
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    const x=(Math.min(...xs)+Math.max(...xs))/2+dx,y=(Math.min(...ys)+Math.max(...ys))/2+dy;
    return points.reduce((inside,p,i)=>{
      const q=points[(i+points.length-1)%points.length];
      return (p[1]>y)!==(q[1]>y) && x<(q[0]-p[0])*(y-p[1])/(q[1]-p[1])+p[0]?!inside:inside;
    },false);
  };
  for(let i=0;i<2;i++) {
    const x=60*Math.cos(Math.PI/8), y=60*Math.sin(Math.PI/8);
    assert.equal(contains(before[i],x,y),false);
    assert.equal(contains(after[i],x,y),true,"added hub fills the space between spokes");
    const radius=(Math.max(...after[i].map(p=>p[0]))-Math.min(...after[i].map(p=>p[0])))/2-8;
    assert.equal(contains(after[i],radius,0),false,"runner remains in an open fork");
  }
  assert.equal(((await downloads[1].text()).match(/r="12\.5"/g)||[]).length,2);
  click("exportStl");
  assert.equal(downloads.length,3,window.document.getElementById("notice").textContent);
  assert.equal((await mesh(downloads[2])).groups.length,28);
  const units=window.document.getElementById("units");
  units.value="cm";units.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.equal(window.document.getElementById("supportHubDiameter").value,"16");
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  window.close();
  const loaded=setup(saved);
  assert.equal(loaded.window.document.getElementById("supportHubDiameter").value,"16");
  loaded.set("supportHubDiameter",30);
  assert.match(loaded.window.document.getElementById("exportWarning").textContent,/reduce the center reinforcement/i);
  loaded.click("exportSvg");
  assert.equal(loaded.downloads.length,0);
  loaded.window.close();
});

test("fork opening diameter stays linked to rope size and clearance", () => {
  const {window,set,click}=setup();
  click("weavingSupports");
  set("supportForkDiameter",9);
  assert.equal(window.document.getElementById("supportClearance").value,"4");
  set("supportClearance",2);
  assert.equal(window.document.getElementById("supportForkDiameter").value,"7");
  set("ropeWidth",6);
  assert.equal(window.document.getElementById("supportForkDiameter").value,"8");
  set("supportForkDiameter",5);
  const input=window.document.getElementById("supportForkDiameter");
  input.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.equal(input.value,"8");
  assert.match(window.document.getElementById("notice").textContent,/cannot be smaller than the runner rope/);
  const units=window.document.getElementById("units");
  units.value="cm";
  units.dispatchEvent(new window.Event("change",{bubbles:true}));
  set("supportForkDiameter",1);
  assert.equal(window.document.getElementById("supportClearance").value,"0.4");
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  assert.equal(saved.supportClearance,4);
  window.close();
});

test("support geometry rejects a center hole too large for the smallest support", () => {
  const {window,downloads,set,click}=setup();
  click("weavingSupports");
  set("supportHoleDiameter",300);
  assert.match(window.document.getElementById("exportWarning").textContent,/weaving support does not fit/i);
  for(const id of ["exportSvg","exportAi","exportEps","exportStl"]) click(id);
  assert.equal(downloads.length,0);
  click("weavingSupports");
  click("exportSvg");
  assert.equal(downloads.length,1);
  window.close();
});

test("oversized spoke or fork widths block invalid support exports", () => {
  const {window,downloads,set,click}=setup();
  click("weavingSupports");
  set("supportSpokeWidth",200);
  assert.match(window.document.getElementById("exportWarning").textContent,/weaving support does not fit/i);
  click("exportSvg");
  assert.equal(downloads.length,0);
  set("supportSpokeWidth",30);
  set("supportProngWidth",100);
  assert.match(window.document.getElementById("exportWarning").textContent,/weaving support does not fit/i);
  click("exportStl");
  assert.equal(downloads.length,0);
  window.close();
});

test("supports export as scaled solids for odd and high runner counts", async () => {
  for(const sides of [3,5,16]) {
    const {window,downloads,set,click}=setup();
    set("sides",sides);
    set("rows",2);
    set("bedWidth",3000);set("bedHeight",3000);
    set("exportScale",50);
    click("showRunners");
    click("weavingSupports");
    click("exportSvg");
    assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
    assert.equal(((await downloads[0].text()).match(/r="6\.25"/g)||[]).length,1);
    click("exportStl");
    assert.equal(downloads.length,2,window.document.getElementById("notice").textContent);
    const model=await mesh(downloads[1]);
    assert.equal(model.groups.length,sides*2+3);
    assert.deepEqual(model.z,[0,3]);
    window.close();
  }
});

test("frame rings automatically follow panel-row gaps and export at profile diameters", async () => {
  const {window,downloads,set,click}=setup(undefined,{rowRings:true});
  assert.equal(window.document.getElementById("autoRowRings").checked,true);
  for(const [rows,count] of [[1,"02"],[2,"03"],[3,"04"],[4,"05"]]) {
    set("rows",rows);
    assert.equal(window.document.getElementById("detailRings").textContent,count);
  }
  set("rows",3);
  set("bedWidth",2000);set("bedHeight",2000);
  const shape=window.document.getElementById("rowRingShape");
  shape.value="circle";
  shape.dispatchEvent(new window.Event("change",{bubbles:true}));
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  const svg=await downloads[0].text();
  assert.equal((svg.match(/r="3"/g)||[]).length,32);
  assert.match(svg,/r="183\.3333"/);
  assert.match(svg,/r="141\.6667"/);
  click("exportEps");
  assert.equal((await downloads[1].text()).match(/ 0 360 arc/g).length,36);
  click("exportStl");
  assert.equal(downloads.length,3,window.document.getElementById("notice").textContent);
  const model=await mesh(downloads[2]);
  assert.equal(model.groups.length,28);
  assert.equal(model.euler,-16);
  set("top",500);
  set("middle",345);
  click("exportSvg");
  assert.equal(downloads.length,4,window.document.getElementById("notice").textContent);
  assert.match(await downloads[3].text(),/r="203\.3333"/);
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  window.close();
  const loaded=setup(saved,{rowRings:true});
  assert.equal(loaded.window.document.getElementById("autoRowRings").checked,true);
  assert.equal(loaded.window.document.getElementById("rowRingShape").value,"circle");
  assert.equal(loaded.window.document.getElementById("detailRings").textContent,"04");
  loaded.click("autoRowRings");
  assert.equal(loaded.window.document.getElementById("detailRings").textContent,"02");
  loaded.window.close();
});

test("row-gap rings detect insufficient gap and overlapping manual rings", () => {
  const {window,downloads,set,click}=setup(undefined,{rowRings:true});
  set("rows",2);
  set("rowGap",5);
  assert.match(window.document.getElementById("exportWarning").textContent,/row-gap rings are thicker/i);
  click("exportSvg");
  assert.equal(downloads.length,0);
  set("rowGap",6);
  assert.doesNotMatch(window.document.getElementById("exportWarning").textContent,/row-gap rings are thicker/i);
  click("extraRing");
  assert.match(window.document.getElementById("exportWarning").textContent,/frame rings touch or overlap/i);
  click("exportStl");
  assert.equal(downloads.length,0);
  set("extraRingPosition",25);
  assert.doesNotMatch(window.document.getElementById("exportWarning").textContent,/frame rings touch or overlap/i);
  assert.match(window.document.getElementById("exportWarning").textContent,/frame ring intersects a panel/i);
  click("extraRing");
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  window.close();
});

test("older designs gain automatic row-gap rings without changing other settings", () => {
  const app=setup();
  app.set("rows",3);
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  delete saved.autoRowRings;
  delete saved.rowRingShape;
  app.window.close();
  const loaded=setup(saved,{rowRings:true});
  assert.equal(loaded.window.document.getElementById("autoRowRings").checked,true);
  assert.equal(loaded.window.document.getElementById("rowRingShape").value,"polygon");
  assert.equal(loaded.window.document.getElementById("detailRings").textContent,"04");
  loaded.window.close();
});

test("row-gap ring opening and STL edge checks use the local profile", () => {
  const {window,downloads,set,click}=setup(undefined,{rowRings:true});
  set("rows",2);
  set("top",200);set("bottom",200);set("middle",30);
  set("ringWidth",35);
  assert.match(window.document.getElementById("exportWarning").textContent,/ring width would close an opening/i);
  click("exportSvg");
  assert.equal(downloads.length,0);
  set("ringWidth",10);
  set("top",100);set("bottom",100);set("middle",800);
  set("bedWidth",5000);set("bedHeight",5000);
  set("ringHoleDiameter",9.8);
  const shape=window.document.getElementById("rowRingShape");
  shape.value="circle";
  shape.dispatchEvent(new window.Event("change",{bubbles:true}));
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  click("exportStl");
  assert.equal(downloads.length,1);
  assert.match(window.document.getElementById("notice").textContent,/STL circle approximation/);
  window.close();
});

test("frame rings that intersect panels are blocked until moved into a row gap", () => {
  const {window,downloads,set,click}=setup();
  set("rows",4);
  click("extraRing");
  set("extraRingPosition",35);
  assert.match(window.document.getElementById("frameCollisionWarning").textContent,/frame ring intersects a panel/i);
  for(const id of ["exportSvg","exportAi","exportEps","exportStl"]) click(id);
  assert.equal(downloads.length,0);
  set("extraRingPosition",25);
  assert.equal(window.document.getElementById("frameCollisionWarning").textContent,"");
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  set("rowGap",0);
  assert.match(window.document.getElementById("frameCollisionWarning").textContent,/frame ring intersects a panel/i);
  window.close();
});

test("extra weaving supports are blocked only when they cannot clear the panels", () => {
  const {window,downloads,set,click}=setup();
  set("rows",2);
  set("top",400);set("middle",400);set("bottom",400);
  click("weavingSupports");
  set("supportExtras",1);
  assert.match(window.document.getElementById("supportCollisionWarning").textContent,/support intersects a panel/i);
  for(const id of ["exportSvg","exportAi","exportEps","exportStl"]) click(id);
  assert.equal(downloads.length,0);
  set("gap",60);
  assert.equal(window.document.getElementById("supportCollisionWarning").textContent,"");
  set("bedWidth",3000);set("bedHeight",3000);
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  set("supportProngWidth",30);
  assert.match(window.document.getElementById("supportCollisionWarning").textContent,/support intersects a panel/i);
  window.close();
});

test("boundary supports are blocked if their thickness crosses a panel row", () => {
  const initial=setup();
  initial.set("rows",2);
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  saved.shape="custom";saved.points=[[0,0],[1,0],[1,1],[0,1]];
  initial.window.close();
  const {window,downloads,set,click}=setup(saved);
  set("rows",2);
  click("weavingSupports");
  assert.equal(window.document.getElementById("supportCollisionWarning").textContent,"");
  set("rowGap",5);
  assert.match(window.document.getElementById("supportCollisionWarning").textContent,/support intersects a panel/i);
  click("exportSvg");
  assert.equal(downloads.length,0);
  set("rowGap",6);
  assert.equal(window.document.getElementById("supportCollisionWarning").textContent,"");
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  window.close();
});

test("frame rings and supports stack in a widened row gap and follow the profile", async () => {
  const {window,downloads,set,click}=setup(undefined,{rowRings:true});
  set("rows",2);set("bedWidth",3000);set("bedHeight",3000);
  const shape=window.document.getElementById("rowRingShape");
  shape.value="circle";shape.dispatchEvent(new window.Event("change",{bubbles:true}));
  click("weavingSupports");
  assert.match(window.document.getElementById("stackedGapNote").textContent,/12 mm/);
  assert.equal(window.document.getElementById("supportRingCollisionWarning").textContent,"");
  click("exportSvg");click("exportStl");
  assert.equal(downloads.length,2,window.document.getElementById("notice").textContent);
  const svg=await downloads[0].text();
  const ringRadius=(440+(315-440)*2*(.5-3/360))/2;
  assert.ok(svg.includes(`r="${Number((ringRadius+5).toFixed(4))}"`),"ring follows the upper stacked height");
  const paths=[...svg.matchAll(/<path d="([^"]+)"/g)].map(match=>
    [...match[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(p=>[Number(p[1]),Number(p[2])]));
  const support=paths.find(points=>points.length>100);
  const supportRadius=(315+(190-315)*2*(3/360))/2;
  assert.ok(Math.abs((Math.max(...support.map(p=>p[0]))-Math.min(...support.map(p=>p[0])))/2-8-supportRadius)<.001,
    "support follows the lower stacked height");
  assert.equal((await mesh(downloads[1])).groups.length,20);
  set("top",400);set("middle",400);set("bottom",400);
  click("exportSvg");
  const flatPaths=[...(await downloads[2].text()).matchAll(/<path d="([^"]+)"/g)].map(match=>
    [...match[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(p=>[Number(p[1]),Number(p[2])]));
  const panelSizes=flatPaths.filter(points=>points.length===8).map(points=>{
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    return [Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)].sort((a,b)=>a-b);
  }).filter(([width,height])=>width<155 && height<200);
  assert.equal(panelSizes.length,16);
  assert.ok(panelSizes.every(([,height])=>Math.abs(height-169.5)<.001),"panel cuts include half of the 12 mm stack gap");
  click("weavingSupports");
  assert.equal(window.document.getElementById("stackedGapNote").textContent,"");
  click("exportSvg");
  const unstacked=[...(await downloads[3].text()).matchAll(/<path d="([^"]+)"/g)].map(match=>
    [...match[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(p=>[Number(p[1]),Number(p[2])]))
    .filter(points=>points.length===8).map(points=>{
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      return [Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)].sort((a,b)=>a-b);
    }).filter(([width,height])=>width<155 && height<200);
  assert.equal(unstacked.length,16);
  assert.ok(unstacked.every(([,height])=>Math.abs(height-171)<.001));
  window.close();
});

test("nearby unstacked rings and supports block export, as do oversized stacks", () => {
  const {window,downloads,set,click}=setup(undefined,{rowRings:true});
  set("rows",2);set("rowGap",20);click("weavingSupports");
  click("extraRing");set("extraRingPosition",51);
  assert.match(window.document.getElementById("supportRingCollisionWarning").textContent,/overlaps a frame ring/i);
  click("exportSvg");
  assert.equal(downloads.length,0);
  click("extraRing");
  assert.equal(window.document.getElementById("supportRingCollisionWarning").textContent,"");
  set("height",25);
  assert.match(window.document.getElementById("exportWarning").textContent,/gap needed.*too large/i);
  click("exportSvg");
  assert.equal(downloads.length,0);
  window.close();
});

test("manual rings at a row boundary stack and widen only their shared gap", async () => {
  const {window,downloads,set,click}=setup();
  set("rows",2);click("weavingSupports");click("extraRing");
  assert.match(window.document.getElementById("stackedGapNote").textContent,/12 mm/);
  assert.equal(window.document.getElementById("supportRingCollisionWarning").textContent,"");
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  window.document.querySelector('#supportChoices input[data-position="gap:1"]').click();
  assert.equal(window.document.getElementById("stackedGapNote").textContent,"");
  click("exportSvg");
  assert.equal(downloads.length,2,window.document.getElementById("notice").textContent);
  window.close();

  const app=setup(undefined,{rowRings:true});
  app.set("rows",3);app.set("top",400);app.set("middle",400);app.set("bottom",400);
  app.set("bedWidth",3000);app.set("bedHeight",3000);app.click("weavingSupports");
  app.window.document.querySelector('#supportChoices input[data-position="gap:2"]').click();
  app.click("exportSvg");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  const sizes=[...(await app.downloads[0].text()).matchAll(/<path d="([^"]+)"/g)].map(match=>
    [...match[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(p=>[Number(p[1]),Number(p[2])]))
    .filter(points=>points.length===8).map(points=>{
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      return [Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)].sort((a,b)=>a-b);
    }).filter(([height,width])=>height<120 && width<155).map(([height])=>Number(height.toFixed(1)));
  assert.equal(sizes.filter(height=>height===109.5).length,16);
  assert.equal(sizes.filter(height=>height===111).length,8);
  app.window.close();
});

test("individual row-gap frame rings can be selected, saved, and exported", async () => {
  const {window,downloads,set,click}=setup(undefined,{rowRings:true});
  set("rows",4);
  set("bedWidth",3000);set("bedHeight",3000);
  const choice=key=>window.document.querySelector(`#rowRingChoices input[data-position="${key}"]`);
  assert.equal(window.document.querySelectorAll("#rowRingChoices input").length,3);
  choice("gap:2").click();
  assert.equal(window.document.getElementById("detailRings").textContent,"04");
  set("rows",5);
  assert.equal(window.document.querySelectorAll("#rowRingChoices input").length,4);
  assert.equal(choice("gap:2").checked,false);
  set("rows",2);set("rows",4);
  assert.equal(choice("gap:2").checked,false);
  click("exportSvg");click("exportEps");click("exportStl");
  assert.equal(downloads.length,3,window.document.getElementById("notice").textContent);
  assert.equal(((await downloads[0].text()).match(/r="3"/g)||[]).length,32);
  assert.equal(((await downloads[1].text()).match(/ 0 360 arc/g)||[]).length,32);
  assert.equal((await mesh(downloads[2])).groups.length,36);
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  window.close();
  const loaded=setup(saved,{rowRings:true});
  assert.equal(loaded.window.document.querySelector('#rowRingChoices input[data-position="gap:2"]').checked,false);
  loaded.click("autoRowRings");
  assert.equal(loaded.window.document.getElementById("detailRings").textContent,"02");
  loaded.click("autoRowRings");
  assert.equal(loaded.window.document.getElementById("detailRings").textContent,"04");
  loaded.click("reset");
  assert.ok([...loaded.window.document.querySelectorAll("#rowRingChoices input")].every(input=>input.checked));
  loaded.window.close();
});

test("individual support positions can be disabled to avoid panel collisions", async () => {
  const {window,downloads,set,click}=setup();
  set("rows",2);
  set("top",400);set("middle",400);set("bottom",400);
  set("bedWidth",3000);set("bedHeight",3000);
  click("weavingSupports");
  set("supportExtras",1);
  const choice=key=>window.document.querySelector(`#supportChoices input[data-position="${key}"]`);
  assert.equal(window.document.querySelectorAll("#supportChoices input").length,3);
  assert.match(window.document.getElementById("supportCollisionWarning").textContent,/support intersects a panel/i);
  choice("row:1:1:2").click();choice("row:2:1:2").click();
  assert.equal(window.document.getElementById("detailSupports").textContent,"01");
  assert.equal(window.document.getElementById("supportCollisionWarning").textContent,"");
  click("exportSvg");
  assert.equal(downloads.length,1,window.document.getElementById("notice").textContent);
  assert.equal(((await downloads[0].text()).match(/r="12\.5"/g)||[]).length,1);
  set("supportExtras",2);
  assert.ok([...window.document.querySelectorAll("#supportChoices input")].every(input=>input.checked));
  set("supportExtras",1);
  assert.equal(choice("row:1:1:2").checked,false);
  const saved=JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  window.close();
  const loaded=setup(saved);
  assert.equal(loaded.window.document.querySelector('#supportChoices input[data-position="row:2:1:2"]').checked,false);
  loaded.click("weavingSupports");loaded.click("weavingSupports");
  assert.equal(loaded.window.document.getElementById("detailSupports").textContent,"01");
  loaded.window.close();
});

test("older designs enable all newly selectable positions", () => {
  const app=setup();
  app.set("rows",4);app.click("weavingSupports");
  const saved=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  delete saved.disabledRowRings;delete saved.disabledSupports;
  app.window.close();
  const loaded=setup(saved);
  assert.ok([...loaded.window.document.querySelectorAll("#rowRingChoices input, #supportChoices input")].every(input=>input.checked));
  assert.equal(loaded.window.document.getElementById("detailSupports").textContent,"03");
  loaded.window.close();
});

test("preview rotates past the poles, zooms toward the pointer, pans and resets", () => {
  const {window,click,frame}=setup(undefined,{view:true});
  const canvas=window.document.getElementById("model");
  function pointer(type,x,y,options={}) {
    const event=new window.MouseEvent(type,{bubbles:true,clientX:x,clientY:y,button:options.button || 0,
      shiftKey:!!options.shiftKey,altKey:!!options.altKey});
    Object.defineProperties(event,{pointerId:{value:options.id || 1},pointerType:{value:options.type || "mouse"}});
    canvas.dispatchEvent(event);
  }
  const initial=frame();
  canvas.dispatchEvent(new window.WheelEvent("wheel",{bubbles:true,cancelable:true,clientX:200,clientY:180,deltaY:-1000}));
  const zoomed=frame(), ratio=Math.exp(1.5);
  assert.ok(Math.abs(zoomed[0][0]-(200+(initial[0][0]-200)*ratio))<1e-6);
  assert.ok(Math.abs(zoomed[0][1]-(180+(initial[0][1]-180)*ratio))<1e-6);
  pointer("pointerdown",100,100,{button:2});
  pointer("pointermove",140,120,{button:2});
  pointer("pointerup",140,120,{button:2});
  const panned=frame();
  assert.ok(Math.abs(panned[0][0]-zoomed[0][0]-40)<1e-6);
  assert.ok(Math.abs(panned[0][1]-zoomed[0][1]-20)<1e-6);
  click("resetView");
  assert.deepEqual(frame(),initial);
  pointer("pointerdown",100,100);pointer("pointermove",100,300);pointer("pointerup",100,300);
  const pastPole=frame();
  click("resetView");
  pointer("pointerdown",100,100);pointer("pointermove",100,500);pointer("pointerup",100,500);
  assert.notDeepEqual(frame(),pastPole,"tilt must continue beyond the old pitch limit");
  click("resetView");
  pointer("pointerdown",100,100);pointer("pointermove",100,100+2*Math.PI/.01);pointer("pointerup",100,100+2*Math.PI/.01);
  assert.ok(Math.abs(frame()[0][0]-initial[0][0])<1e-6 && Math.abs(frame()[0][1]-initial[0][1])<1e-6);
  click("resetView");
  pointer("pointerdown",100,100,{altKey:true});pointer("pointermove",160,100,{altKey:true});pointer("pointerup",160,100,{altKey:true});
  assert.notDeepEqual(frame(),initial,"Alt-drag rolls the view");
  click("resetView");
  pointer("pointerdown",200,200,{id:1,type:"touch"});pointer("pointerdown",300,200,{id:2,type:"touch"});
  pointer("pointermove",400,200,{id:2,type:"touch"});
  const pinched=frame();
  assert.ok(Math.abs((pinched[0][0]-initial[0][0])-(initial[0][0]-250+50))<1e-6);
  pointer("pointerup",200,200,{id:1,type:"touch"});pointer("pointerup",400,200,{id:2,type:"touch"});
  click("resetView");click("zoomIn");
  assert.notDeepEqual(frame(),initial);
  canvas.dispatchEvent(new window.KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));
  assert.notDeepEqual(frame(),initial);
  window.close();
});

test("SpaceMouse connects on request and applies motion until released or disconnected", async () => {
  let device,hid,advance,requestOptions,closed=0;
  const app=setup(undefined,{view:true,configure(window){
    let next=0, callbacks=new Map();
    window.requestAnimationFrame=callback=>{const id=++next;callbacks.set(id,callback);return id;};
    window.cancelAnimationFrame=id=>callbacks.delete(id);
    advance=time=>{const pending=[...callbacks.values()];callbacks.clear();for(const callback of pending) callback(time);return callbacks.size;};
    device=new window.EventTarget();
    device.productName="Test SpaceMouse";
    device.collections=[{usagePage:1,usage:8}];
    device.open=async()=>{};
    device.close=async()=>{closed++;};
    hid=new window.EventTarget();
    hid.requestDevice=async options=>{requestOptions=options;return [device];};
    Object.defineProperty(window.navigator,"hid",{value:hid,configurable:true});
  }});
  const {window,frame,click}=app;
  click("spaceMouse");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requestOptions.filters[0].vendorId,0x256f);
  assert.match(window.document.getElementById("spaceMouseStatus").textContent,/connected to Test SpaceMouse/i);
  const initial=frame();
  function report(id,values) {
    const data=new DataView(new ArrayBuffer(values.length*2));
    values.forEach((value,i)=>data.setInt16(i*2,value,true));
    const event=new window.Event("inputreport");
    Object.defineProperties(event,{reportId:{value:id},data:{value:data}});
    device.dispatchEvent(event);
  }
  report(1,[350,0,0]);advance(0);advance(16);
  const firstMotion=frame();
  advance(32);
  const panned=frame();
  assert.ok(firstMotion[0][0]>initial[0][0],"translation pans the view");
  assert.ok(panned[0][0]-firstMotion[0][0]>firstMotion[0][0]-initial[0][0],"motion eases in instead of jumping to full speed");
  report(2,[350,0,350]);advance(48);
  assert.notDeepEqual(frame(),panned,"rotation updates the view");
  report(1,[0,0,0]);report(2,[0,0,0]);
  let time=64,pending=advance(time);
  while(pending && time<1000) {time+=16;pending=advance(time);}
  assert.equal(pending,0,"released axes ease to rest and stop the animation");
  const beforeWheel=frame();
  window.document.getElementById("model").dispatchEvent(new window.WheelEvent("wheel",{deltaY:-300,bubbles:true,cancelable:true}));
  assert.deepEqual(frame(),beforeWheel,"mouse wheel does not zoom while a SpaceMouse is connected");
  report(1,[18,0,0]);
  assert.equal(advance(time+16),0,"small resting-axis values do not move the preview");
  Object.defineProperty(window.performance,"now",{value:()=>time,configurable:true});
  const settle=()=>{let t=time+16,p=advance(t);while(p&&t<time+2000){t+=16;p=advance(t);}time=t+16;};
  const frameSpan=()=>{const f=frame();return Math.max(...f.map(p=>p[0]))-Math.min(...f.map(p=>p[0]));};
  const baseline=frameSpan();
  report(1,[0,-350,0]);for(let i=0;i<12;i++) advance(time+=16);report(1,[0,0,0]);settle();
  assert.ok(frameSpan()<baseline,"pushing the cap forward moves the model away (zoom out)");
  click("resetView");
  const reference=frameSpan();
  report(1,[0,350,0]);for(let i=0;i<12;i++) advance(time+=16);report(1,[0,0,0]);settle();
  assert.ok(frameSpan()>reference,"pulling the cap back brings the model closer (zoom in)");
  click("resetView");
  const centered=frame();
  report(1,[0,0,350]);for(let i=0;i<6;i++) advance(time+=16);report(1,[0,0,0]);settle();
  assert.ok(frame()[0][1]>centered[0][1],"pushing the cap down moves the model down");
  click("resetView");
  window.document.getElementById("spaceMouseDominant").checked=true;
  const before=frame();
  report(1,[350,0,60,0,0,0]);for(let i=0;i<6;i++) advance(time+=16);report(1,[0,0,0]);settle();
  const after=frame();
  assert.ok(after[0][0]>before[0][0] && Math.abs(after[0][1]-before[0][1])<1e-6,"dominant mode keeps only the strongest axis");
  window.document.getElementById("spaceMouseDominant").checked=false;
  report(1,[0,0,0]);
  const buttonEvent=new window.Event("inputreport");
  Object.defineProperties(buttonEvent,{reportId:{value:3},data:{value:new DataView(new Uint8Array([2]).buffer)}});
  report(1,[350,0,0]);advance(time+=16);settle();
  device.dispatchEvent(buttonEvent);
  assert.deepEqual(frame(),initial,"the right button fits the view");
  click("spaceMouse");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(closed,1);
  assert.match(window.document.getElementById("spaceMouseStatus").textContent,/disconnected/i);
  window.close();
});

test("SpaceMouse connection failures are visible and do not leave the button locked", async () => {
  const app=setup(undefined,{configure(window){
    const hid=new window.EventTarget();
    hid.requestDevice=async()=>{throw new Error("Permission denied");};
    Object.defineProperty(window.navigator,"hid",{value:hid,configurable:true});
  }});
  app.click("spaceMouse");
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(app.window.document.getElementById("spaceMouseStatus").textContent,/permission denied/i);
  assert.equal(app.window.document.getElementById("spaceMouse").disabled,false);
  app.window.close();
});

test("odd rows export one flat panel per row with the straight bridging slant", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{top:380,middle:460,bottom:190,shape:"custom",
    points:[[0,0],[1,0],[1,1],[0,1]],cornerRadius:0,bedWidth:3000,bedHeight:3000,autoRowRings:false});
  for(const rows of [1,3,5]) {
    const app=setup({...saved,rows},{view:true});
    const expected=saved.sides*rows;
    assert.equal(app.window.document.getElementById("panelSummary").textContent,`${expected} pieces`);
    assert.match(app.window.document.getElementById("panelBendNote").textContent,/flat panel bridges/i);
    for(const id of ["exportSvg","exportAi","exportEps","exportStl"]) app.click(id);
    assert.equal(app.downloads.length,4,app.window.document.getElementById("notice").textContent);
    const svg=await app.downloads[0].text(), eps=await app.downloads[2].text();
    assert.equal((svg.match(/<path /g)||[]).length,expected+4);
    assert.equal((eps.match(/closepath stroke/g)||[]).length,expected+4+2*saved.sides);
    const model=await mesh(app.downloads[3]);
    assert.equal(model.groups.length,expected+2);
    if(rows===1) {
      const t0=saved.rowGap/(2*saved.height), t1=1-t0;
      const r0=(saved.top+(saved.middle-saved.top)*2*t0)/2;
      const r1=(saved.middle+(saved.bottom-saved.middle)*2*(t1-.5))/2;
      const height=Math.hypot(saved.height*(t1-t0),(r1-r0)*Math.cos(Math.PI/saved.sides));
      const matching=model.groups.filter(g=>[g.maxX-g.minX,g.maxY-g.minY].some(n=>Math.abs(n-height)<.001));
      assert.equal(matching.length,saved.sides,"each panel spans the row as one flat piece");
    }
    app.window.close();
  }
});

test("concave panels remain single flat pieces across the profile midpoint", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:1,top:380,middle:460,bottom:190,shape:"custom",cornerRadius:0,
    points:[[0,0],[.3,0],[.3,.7],[.7,.7],[.7,0],[1,0],[1,1],[0,1]],
    bedWidth:3000,bedHeight:3000,autoRowRings:false});
  const app=setup(saved);
  assert.equal(app.window.document.getElementById("detailPanels").textContent,String(saved.sides));
  app.click("exportStl");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  assert.equal((await mesh(app.downloads[0])).groups.length,saved.sides+2);
  app.window.close();
});

test("holes at the profile midpoint remain in one flat panel in all exports", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:1,top:380,middle:460,bottom:190,shape:"custom",cornerRadius:0,
    points:[[0,0],[1,0],[1,1],[0,1]],holes:[[.5,.25],[.5,.5],[.5,.75]],
    bedWidth:3000,bedHeight:3000,autoRowRings:false});
  const app=setup(saved);
  for(const id of ["exportSvg","exportAi","exportEps","exportStl"]) app.click(id);
  assert.equal(app.downloads.length,4,app.window.document.getElementById("notice").textContent);
  assert.equal(((await app.downloads[0].text()).match(/<circle /g)||[]).length,5*saved.sides);
  assert.equal((await mesh(app.downloads[3])).euler,-8*saved.sides);
  app.window.close();
});

test("straight tapers and even rows remain unsplit", () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  for(const design of [{rows:3,top:400,middle:300,bottom:200},{rows:4,top:380,middle:460,bottom:190}]) {
    const app=setup({...saved,...design});
    assert.equal(app.window.document.getElementById("detailPanels").textContent,String(saved.sides*design.rows));
    assert.equal(app.window.document.getElementById("panelBendNote").textContent,"");
    app.click("exportSvg");
    assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
    app.window.close();
  }
});

test("flat odd-row panels respect stacked row gaps and update when the profile changes", async () => {
  const app=setup(undefined,{rowRings:true});
  app.set("rows",3);app.set("top",380);app.set("middle",460);app.set("bottom",190);
  app.set("bedWidth",3000);app.set("bedHeight",3000);
  app.click("weavingSupports");
  assert.match(app.window.document.getElementById("stackedGapNote").textContent,/12 mm/);
  assert.equal(app.window.document.getElementById("supportCollisionWarning").textContent,"");
  assert.equal(app.window.document.getElementById("frameCollisionWarning").textContent,"");
  app.click("exportStl");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  assert.equal((await mesh(app.downloads[0])).groups.length,24+4+2);
  app.set("middle",285);
  assert.equal(app.window.document.getElementById("detailPanels").textContent,"24");
  assert.equal(app.window.document.getElementById("panelBendNote").textContent,"");
  app.window.close();
});

test("ring collision checks use the flat panel rather than the bent frame profile", () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:1,top:400,middle:600,bottom:400,shape:"custom",
    points:[[0,0],[1,0],[1,1],[0,1]],extraRing:true,extraRingPosition:50,
    bedWidth:3000,bedHeight:3000,autoRowRings:false});
  const app=setup(saved,{view:true});
  assert.equal(app.window.document.getElementById("frameCollisionWarning").textContent,"");
  app.click("exportSvg");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  app.window.close();
});

test("the 3D preview keeps all vertices of a panel across the midpoint coplanar", () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:1,top:380,middle:460,bottom:190,shape:"custom",
    points:[[.2,0],[.8,0],[1,.5],[.8,1],[.2,1],[0,.5]],autoRowRings:false});
  const panels=[];
  const app=setup(saved,{view:true,capturePanels:points=>panels.push(points)});
  assert.ok(panels.length>=saved.sides);
  for(const points of panels) {
    const [a,b,c]=points, u=b.map((v,i)=>v-a[i]), v=c.map((n,i)=>n-a[i]);
    const normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const length=Math.hypot(...normal);
    assert.ok(length>0);
    for(const point of points)
      assert.ok(Math.abs(point.reduce((sum,n,i)=>sum+(n-a[i])*normal[i],0)/length)<1e-8,"panel vertices must lie in one plane");
  }
  app.window.close();
});

test("preview warns and remains usable when WebGL is unavailable", () => {
  const app=setup(undefined,{view:true});
  assert.match(app.window.document.getElementById("notice").textContent,/depth-correct preview unavailable/i);
  assert.ok(app.frame().length>0,"fallback renderer draws the model");
  app.window.close();
});

test("optional SVG row numbers stay inside their panels, clear of holes, after packing", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:3,layers:2,shape:"custom",points:[[0,0],[1,0],[1,1],[0,1]],
    holes:[[.5,.5]],bedWidth:3000,bedHeight:3000,autoRowRings:false});
  const app=setup(saved);
  app.click("exportSvg");app.click("exportEps");app.click("exportStl");
  assert.equal(app.downloads.length,3,app.window.document.getElementById("notice").textContent);
  assert.doesNotMatch(await app.downloads[0].text(),/<text /);
  app.click("numberedPanels");
  app.click("exportSvg");app.click("exportAi");app.click("exportEps");app.click("exportStl");
  assert.equal(app.downloads.length,7,app.window.document.getElementById("notice").textContent);
  assert.equal(await app.downloads[1].text(),await app.downloads[5].text(),"EPS does not gain labels");
  assert.deepEqual(Buffer.from(await app.downloads[2].arrayBuffer()),Buffer.from(await app.downloads[6].arrayBuffer()),"STL does not gain labels");
  const svg=await app.downloads[3].text();
  const ai=await app.downloads[4].text();
  assert.equal(app.filenames[4],"basket-cut-layout.ai");
  assert.equal(app.downloads[4].type,"application/postscript");
  assert.match(ai,/^%!PS-Adobe-3\.0/);
  const doc=new JSDOM(svg,{contentType:"image/svg+xml"}).window.document;
  const parts=[...doc.documentElement.children];
  const groups=[...ai.matchAll(/^u\n([\s\S]*?)\nU$/gm)].map(match=>match[1]);
  assert.equal(groups.length,parts.length);
  assert.match(ai,/%AI5_ArtSize: 8503\.937 8503\.937/);
  parts.forEach((part,i)=>{
    assert.equal(part.localName,"g");
    assert.equal((groups[i].match(/^s$/gm)||[]).length,part.querySelectorAll("path, circle").length);
    const text=part.querySelector("text");
    if(text) assert.match(groups[i],new RegExp(`\\(${text.textContent}\\) Tx`));
    else assert.doesNotMatch(groups[i],/ Tx$/m);
  });
  const texts=[...doc.querySelectorAll("g[data-kind='panel'] text.row-label")];
  assert.equal(texts.length,saved.sides*saved.layers*saved.rows);
  assert.match(texts[0].getAttribute("font-family"),/^Helvetica/);
  for(let row=1;row<=saved.rows;row++)
    assert.equal(texts.filter(text=>text.textContent===String(row)).length,saved.sides*saved.layers);
  const paths=[...doc.querySelectorAll("path")].map(path=>
    [...path.getAttribute("d").matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(p=>[Number(p[1]),Number(p[2])]));
  const circles=[...doc.querySelectorAll("circle")].map(c=>[Number(c.getAttribute("cx")),Number(c.getAttribute("cy")),Number(c.getAttribute("r"))]);
  function clearance(x,y,points) {
    let inside=false, min=Infinity;
    for(let i=0,j=points.length-1;i<points.length;j=i++) {
      const a=points[j],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));
      min=Math.min(min,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy));
    }
    return inside?min:0;
  }
  for(const text of texts) {
    const size=Number(text.getAttribute("font-size")), x=Number(text.getAttribute("x"));
    const y=Number(text.getAttribute("y"))-.36*size;
    assert.ok(size>0 && size<=10);
    assert.ok(paths.some(points=>clearance(x,y,points)>size*.8),"label has padded clearance inside an outline");
    assert.ok(circles.every(([cx,cy,r])=>Math.hypot(cx-x,cy-y)-r>size*.8),"label clears every hole");
  }
  const persisted=JSON.parse(app.window.localStorage.getItem("basket-studio-v1"));
  assert.equal(persisted.numberedPanels,true);
  app.window.close();
  const reloaded=setup(persisted);
  assert.equal(reloaded.window.document.getElementById("numberedPanels").checked,true);
  reloaded.window.close();
});

test("numbers fit inside concave panels and older saved designs start unnumbered", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  delete saved.numberedPanels;
  Object.assign(saved,{rows:1,shape:"custom",points:[[0,0],[.3,0],[.3,.7],[.7,.7],[.7,0],[1,0],[1,1],[0,1]],
    bedWidth:3000,bedHeight:3000,autoRowRings:false});
  const app=setup(saved);
  assert.equal(app.window.document.getElementById("numberedPanels").checked,false);
  app.click("numberedPanels");app.click("exportSvg");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  const doc=new JSDOM(await app.downloads[0].text(),{contentType:"image/svg+xml"}).window.document;
  assert.equal(doc.querySelectorAll("g[data-kind='panel'] text.row-label").length,saved.sides);
  app.window.close();
});

test("Illustrator groups preserve scaled outlines and holes on a rectangular artboard", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:3,layers:2,shape:"custom",points:[[0,0],[1,0],[1,1],[0,1]],
    holes:[[.5,.5]],topRing:"circle",weavingSupports:true,numberedPanels:true,
    bedWidth:3000,bedHeight:2200,autoRowRings:true});
  const app=setup(saved,{rowRings:true});
  app.set("exportScale",50);
  app.click("exportSvg");app.click("exportAi");
  assert.equal(app.downloads.length,2,app.window.document.getElementById("notice").textContent);
  const svg=new JSDOM(await app.downloads[0].text(),{contentType:"image/svg+xml"}).window.document;
  const ai=await app.downloads[1].text();
  assert.match(ai,/%AI5_ArtSize: 8503\.937 6236\.2205/);
  const groups=[...ai.matchAll(/^u\n([\s\S]*?)\nU$/gm)].map(match=>match[1]);
  const parts=[...svg.documentElement.children];
  assert.equal(groups.length,parts.length);
  parts.forEach((part,index)=>{
    const aiPaths=[...groups[index].matchAll(/^(-?[\d.]+) (-?[\d.]+) m\n((?:-?[\d.]+ -?[\d.]+ L\n)+)s$/gm)];
    const svgPaths=[...part.querySelectorAll("path")];
    assert.equal(aiPaths.length,svgPaths.length);
    svgPaths.forEach((path,pathIndex)=>{
      const expected=[...path.getAttribute("d").matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)]
        .map(match=>[Number(match[1]),Number(match[2])]);
      const actual=aiPaths[pathIndex];
      const points=[[Number(actual[1]),Number(actual[2])],
        ...[...actual[3].matchAll(/(-?[\d.]+) (-?[\d.]+) L/g)].map(match=>[Number(match[1]),Number(match[2])])];
      assert.equal(points.length,expected.length+1,"explicit closure preserves the last polygon corner in Illustrator");
      assert.deepEqual(points[points.length-1],points[0]);
      expected.forEach(([x,y],i)=>{
        assert.ok(Math.abs(points[i][0]-x*72/25.4)<.001);
        assert.ok(Math.abs(points[i][1]-(2200-y)*72/25.4)<.001);
      });
    });
  });
  for(const kind of ["panel","circularRing","polygonRing","support"]) {
    const index=parts.findIndex(part=>part.getAttribute("data-kind")===kind);
    assert.ok(index>=0,`${kind} is exported`);
    const part=parts[index], group=groups[index];
    assert.equal((group.match(/^s$/gm)||[]).length,part.querySelectorAll("path, circle").length);
    if(kind==="panel") {
      assert.equal(part.querySelectorAll("circle").length,1);
      assert.match(group,/\(1\) Tx|\(2\) Tx|\(3\) Tx/);
      const svgPoint=part.querySelector("path").getAttribute("d").match(/^M(-?[\d.]+) (-?[\d.]+)/);
      const aiPoint=group.match(/^(-?[\d.]+) (-?[\d.]+) m$/m);
      assert.ok(Math.abs(Number(aiPoint[1])-Number(svgPoint[1])*72/25.4)<.001);
      assert.ok(Math.abs(Number(aiPoint[2])-(2200-Number(svgPoint[2]))*72/25.4)<.001);
    }
  }
  app.window.close();
});

test("two-digit row labels remain discreet and scale with the panel", async () => {
  const initial=setup();
  const saved=JSON.parse(initial.window.localStorage.getItem("basket-studio-v1"));
  initial.window.close();
  Object.assign(saved,{rows:10,top:400,middle:400,bottom:400,numberedPanels:true,shape:"custom",
    points:[[0,0],[1,0],[1,1],[0,1]],bedWidth:3000,bedHeight:3000,autoRowRings:false});
  const app=setup(saved);
  app.set("exportScale",50);app.click("exportSvg");
  assert.equal(app.downloads.length,1,app.window.document.getElementById("notice").textContent);
  const doc=new JSDOM(await app.downloads[0].text(),{contentType:"image/svg+xml"}).window.document;
  const tens=[...doc.querySelectorAll("g[data-kind='panel'] text.row-label")].filter(text=>text.textContent==="10");
  assert.equal(tens.length,saved.sides);
  const scaledPanelHeight=(saved.height/saved.rows-saved.rowGap)*.5;
  for(const label of tens) {
    const size=Number(label.getAttribute("font-size"));
    assert.ok(size*1.3<scaledPanelHeight*.25,"two-digit label width is below one quarter of the panel height");
    assert.ok(size<scaledPanelHeight*.25,"label height is below one quarter of the panel height");
  }
  app.window.close();
});

test("typed units convert to the selected unit and invalid text is rejected", () => {
  const {window,set}=setup();
  const saved=()=>JSON.parse(window.localStorage.getItem("basket-studio-v1"));
  const field=window.document.getElementById("gap");
  set("gap","1in");
  assert.equal(saved().gap,25.4);
  field.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.equal(field.value,"25.4");
  assert.match(window.document.getElementById("notice").textContent,/Converted 1in to 25.4 mm/);
  set("gap","1 1/2 in");
  assert.equal(saved().gap,38.1);
  set("gap","2.5cm");
  assert.equal(saved().gap,25);
  set("gap","12 parsecs");
  assert.equal(field.validity.valid,false);
  assert.equal(saved().gap,25);
  field.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.equal(field.value,"25");
  const units=window.document.getElementById("exportUnits");
  units.value="in";units.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.equal(window.document.getElementById("units").value,"in");
  set("heightInput","30cm");
  assert.ok(Math.abs(saved().height-300)<1e-9);
  set("heightInput","5000mm");
  assert.equal(window.document.getElementById("heightInput").validity.valid,false);
  assert.ok(Math.abs(saved().height-300)<1e-9);
  window.close();
});

test("export menu lists part dimensions in the chosen units and export scale", () => {
  const {window,set}=setup();
  const dims=()=>window.document.getElementById("exportDims").textContent;
  assert.match(dims(),/Row 1/);
  assert.match(dims(),/Height360 mm/);
  const units=window.document.getElementById("exportUnits");
  units.value="cm";units.dispatchEvent(new window.Event("change",{bubbles:true}));
  assert.match(dims(),/Height36 cm/);
  set("exportScale",50);
  assert.match(dims(),/Height18 cm/);
  window.close();
});

test("view buttons switch to a clean 3/4 view and an exploded view", () => {
  const {window,frame,click}=setup(null,{view:true});
  click("frontView");
  const compact=frame();
  click("explodedView");
  click("frontView");
  assert.notDeepEqual(frame(),compact,"exploded view moves the parts apart");
  const button=window.document.getElementById("explodedView");
  assert.equal(button.getAttribute("aria-pressed"),"true");
  const exploded=frame();
  click("threeQuarterView");
  assert.equal(button.getAttribute("aria-pressed"),"false","clean 3/4 turns the exploded view off");
  assert.notDeepEqual(frame(),exploded);
});
