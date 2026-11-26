const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
function setup(saved) {
  const dom = new JSDOM(fs.readFileSync(path.join(root, "index.html"), "utf8"), {
    url: "http://localhost/", runScripts: "outside-only"
  });
  const { window } = dom;
  const downloads = [];
  window.structuredClone = structuredClone;
  window.Blob = Blob;
  window.ResizeObserver = class { observe() {} };
  window.HTMLCanvasElement.prototype.getContext = () => ({});
  window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({width:0,height:0});
  window.HTMLAnchorElement.prototype.click = function () {};
  window.URL.createObjectURL = blob => { downloads.push(blob); return "blob:test"; };
  window.URL.revokeObjectURL = () => {};
  window.earcut = require("earcut");
  if(saved) window.localStorage.setItem("basket-studio-v1",JSON.stringify(saved));
  window.eval(fs.readFileSync(path.join(root, "app.js"), "utf8"));
  function set(id, value) {
    const el = window.document.getElementById(id);
    el.value = String(value);
    el.dispatchEvent(new window.Event("input", { bubbles:true }));
  }
  function click(id) { window.document.getElementById(id).click(); }
  return { window, downloads, set, click };
}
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
  assert.ok(model.vertices.every(p=>p[0]>=5 && p[0]<=1195 && p[1]>=5 && p[1]<=1595));
  assert.equal(model.groups.length,26);
  assert.equal(model.euler,-32,"24 panel holes plus two ring openings and 16 ring holes must remain open");
  for(let i=0;i<model.groups.length;i++) for(let j=0;j<i;j++){
    const a=model.groups[i],b=model.groups[j],gap=4.999;
    assert.ok(a.maxX+gap<=b.minX || b.maxX+gap<=a.minX || a.maxY+gap<=b.minY || b.maxY+gap<=a.minY,"parts must have the requested clearance");
  }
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
  app.window.close();
  const {window,downloads,set,click}=setup(saved);
  assert.equal(window.document.getElementById("ringHoleDiameter").value,"3");
  assert.equal(window.document.getElementById("ringExtraHoles").value,"0");
  assert.equal(window.document.getElementById("extraRing").checked,false);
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

test("optional intermediate ring follows the profile and is exported and saved", async () => {
  const {window,downloads,set,click}=setup();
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
  assert.equal(model.groups.length,27);
  assert.equal(model.euler,-48);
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
