(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const shapes = {
    rectangle: [[.1,0],[.9,0],[1,.1],[1,.9],[.9,1],[.1,1],[0,.9],[0,.1]],
    hexagon: [[.2,0],[.8,0],[1,.5],[.8,1],[.2,1],[0,.5]],
    diamond: [[.5,0],[1,.5],[.5,1],[0,.5]],
    scallop: [[.15,0],[.85,0],[1,.22],[.88,.5],[1,.78],[.85,1],[.15,1],[0,.78],[.12,.5],[0,.22]]
  };
  const defaults = {preset:"cone", sides:8, rows:3, height:360, top:440, middle:315, bottom:190, shape:"rectangle", gap:9, rowGap:9, thickness:6, layers:1, cornerRadius:0, ringWidth:10, ropeWidth:5, holeDiameter:6, ringHoleDiameter:6, ringExtraHoles:0, extraRing:false, extraRingShape:"polygon", extraRingPosition:50, bedWidth:1200, bedHeight:1600, bedSpacing:5, holes:[], topRing:"polygon", bottomRing:"polygon", units:"mm", stagger:false, showRunners:true, lockProportions:false, points:shapes.rectangle};
  const presets = {
    cone: {sides:8, top:440, middle:315, bottom:190},
    hex: {sides:6, top:440, middle:350, bottom:230},
    straight: {sides:8, top:400, middle:400, bottom:400},
    bulb: {sides:10, top:380, middle:460, bottom:190}
  };
  const numeric = ["sides","rows","height","top","middle","bottom","gap","rowGap","thickness","layers","cornerRadius","ringWidth","ropeWidth","holeDiameter","ringHoleDiameter","ringExtraHoles","extraRingPosition","bedWidth","bedHeight","bedSpacing"];
  const dimensions = ["height","top","middle","bottom","gap","rowGap","thickness","cornerRadius","ringWidth","ropeWidth","holeDiameter","ringHoleDiameter","bedWidth","bedHeight","bedSpacing"];
  const sliderDimensions = ["height","top","middle","bottom"];
  const factors = {mm:1, cm:10, in:25.4};
  const limits = Object.fromEntries(numeric.map(id => [id, {min:Number($(id).min), max:Number($(id).max)}]));
  const checks = ["stagger","showRunners","lockProportions","extraRing"];
  const storageKey = "basket-studio-v1";
  let state = structuredClone(defaults), yaw = .42, pitch = .42, zoom = 1;
  let drawing = false, placingHoles = false, draft = [], dragPoint = -1, dragHole = -1, selectedHole = -1, previousPoints = null, pointerMoved = false, canvasDrag = null, contextId = "", holeUndo = null;
  let noticeTimer;

  function notice(message) {
    $("notice").textContent = message;
    $("notice").classList.add("visible");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => $("notice").classList.remove("visible"), 3000);
  }
  function validPolygon(points) {
    if (!Array.isArray(points) || points.length < 3 || points.length > 40 ||
        points.some(p => !Array.isArray(p) || p.length !== 2 || p.some(v => typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1))) return false;
    const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    const onSegment = (a,b,p) => Math.abs(cross(a,b,p)) < 1e-8 && p[0] >= Math.min(a[0],b[0])-1e-8 && p[0] <= Math.max(a[0],b[0])+1e-8 && p[1] >= Math.min(a[1],b[1])-1e-8 && p[1] <= Math.max(a[1],b[1])+1e-8;
    const intersects = (a,b,c,d) => {
      const x = cross(a,b,c), y = cross(a,b,d), z = cross(c,d,a), w = cross(c,d,b);
      return (x*y < 0 && z*w < 0) || onSegment(a,b,c) || onSegment(a,b,d) || onSegment(c,d,a) || onSegment(c,d,b);
    };
    let area = 0;
    for (let i=0; i<points.length; i++) {
      const a=points[i], b=points[(i+1)%points.length];
      if (Math.hypot(a[0]-b[0],a[1]-b[1]) < .01) return false;
      area += a[0]*b[1]-b[0]*a[1];
      for (let j=i+1; j<points.length; j++) {
        if (j === i+1 || (i === 0 && j === points.length-1)) continue;
        if (intersects(a,b,points[j],points[(j+1)%points.length])) return false;
      }
    }
    return Math.abs(area) > .02;
  }
  function validate(candidate) {
    if (!candidate || typeof candidate !== "object" || !Object.hasOwn(presets,candidate.preset) ||
        !(candidate.shape === "custom" || Object.hasOwn(shapes,candidate.shape)) || !validPolygon(candidate.points) ||
        !Object.hasOwn(factors,candidate.units) || !["polygon","circle"].includes(candidate.topRing) || !["polygon","circle"].includes(candidate.bottomRing) || !["polygon","circle"].includes(candidate.extraRingShape) ||
        !Array.isArray(candidate.holes) || candidate.holes.length > 40 ||
        candidate.holes.some(p=>!Array.isArray(p) || p.length!==2 || p.some(v=>typeof v!=="number" || !Number.isFinite(v) || v<0 || v>1))) return false;
    for (const id of numeric) {
      const value = candidate[id], bounds=limits[id];
      if (typeof value !== "number" || !Number.isFinite(value) || (!dimensions.includes(id) && !Number.isInteger(value)) || value < bounds.min-1e-8 || value > bounds.max+1e-8) return false;
    }
    return checks.every(id => typeof candidate[id] === "boolean");
  }
  function migrate(candidate) {
    if (!candidate || typeof candidate !== "object") return candidate;
    for (const id of ["cornerRadius","holeDiameter","holes","topRing","bottomRing","units","bedWidth","bedHeight","bedSpacing","lockProportions"])
      if (candidate[id] === undefined) candidate[id]=structuredClone(defaults[id]);
    if (candidate.ringHoleDiameter === undefined) candidate.ringHoleDiameter=candidate.holeDiameter;
    if (candidate.ringExtraHoles === undefined) candidate.ringExtraHoles=defaults.ringExtraHoles;
    for (const id of ["extraRing","extraRingShape","extraRingPosition"])
      if (candidate[id] === undefined) candidate[id]=defaults[id];
    return candidate;
  }
  function displayDimension(value) {
    return Number((value/factors[state.units]).toPrecision(12));
  }
  function dimensionText(value) { return `${displayDimension(value)} ${state.units}`; }
  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch (error) { notice("Could not save in this browser. Download your design to keep it."); }
  }
  function sync(editingInput=null) {
    for (const id of numeric) {
      const el=$(id), isDimension=dimensions.includes(id), factor=isDimension?factors[state.units]:1;
      el.min=limits[id].min/factor; el.max=limits[id].max/factor;
      if(isDimension) el.step="any";
      if(el!==editingInput) el.value=isDimension?displayDimension(state[id]):state[id];
      if(isDimension && el.type==="number") {
        const label=el.closest("label").querySelector("small");
        label.textContent=id==="cornerRadius" ? `${state.units} · 0 = sharp` : state.units;
      }
    }
    for (const id of checks) $(id).checked = state[id];
    $("preset").value = state.preset;
    $("shape").value = state.shape;
    $("units").value=state.units; $("topRing").value=state.topRing; $("bottomRing").value=state.bottomRing; $("extraRingShape").value=state.extraRingShape;
    $("extraRingShape").disabled=!state.extraRing; $("extraRingPosition").disabled=!state.extraRing;
    $("unitLabel").textContent="ALL DIMENSIONS IN "+state.units.toUpperCase();
    for (const id of sliderDimensions) {
      const el=$(id+"Input");
      el.min=limits[id].min/factors[state.units];el.max=limits[id].max/factors[state.units];
      if(el!==editingInput) el.value=displayDimension(state[id]);
      el.nextElementSibling.textContent=state.units;
    }
    const pieces = state.sides*state.rows*state.layers;
    $("frameSummary").textContent = state.sides+" sides · "+state.rows+" rows";
    $("panelSummary").textContent = pieces+" pieces";
    $("detailHeight").textContent = dimensionText(state.height);
    $("detailTop").textContent = "Ø "+dimensionText(state.top);
    $("detailBottom").textContent = "Ø "+dimensionText(state.bottom);
    $("detailSides").textContent = state.sides;
    $("detailPanels").textContent = pieces;
    $("detailThickness").textContent = dimensionText(state.thickness*state.layers);
    $("detailRunners").textContent = String(state.sides).padStart(2,"0");
    $("detailRings").textContent = state.extraRing?"03":"02";
    $("ringDescription").textContent = state.extraRing?"Openings + intermediate ring":"One at each opening";
    $("partPanels").textContent = String(pieces).padStart(2,"0");
    const warnings = exportWarnings();
    $("exportWarning").textContent = warnings.length ? warnings.join(" ") : "No kerf allowance or material checks. Test the scale, hole positions and fit before cutting.";
    renderSketch();
    renderModel();
  }
  function update(editingInput=null) { sync(editingInput); persist(); }
  function sketchCoordinates(event) {
    const point = $("sketch").createSVGPoint();
    point.x = event.clientX; point.y = event.clientY;
    const local = point.matrixTransform($("sketch").getScreenCTM().inverse());
    return [Math.max(0,Math.min(1,(local.x-20)/180)), Math.max(0,Math.min(1,(local.y-12)/136))];
  }
  function renderSketch() {
    const points = drawing ? draft : state.points;
    const coords = points.map(p => [20+p[0]*180,12+p[1]*136]);
    $("sketchPath").setAttribute("d", coords.map((p,i) => (i ? "L" : "M")+p.join(" ")).join(" ")+(drawing ? "" : " Z"));
    $("sketchPath").style.fill = drawing ? "none" : "#c8ddca";
    $("sketchPoints").innerHTML = coords.map((p,i) => `<circle cx="${p[0]}" cy="${p[1]}" r="5" data-index="${i}"></circle>`).join("");
    $("sketchHoles").innerHTML = drawing ? "" : state.holes.map((p,i)=>`<circle cx="${20+p[0]*180}" cy="${12+p[1]*136}" r="5" data-hole="${i}" class="${i===selectedHole?"selected":""}"></circle>`).join("");
    $("sketchStatus").textContent = drawing ? "PLACE POINTS AROUND EDGE" : placingHoles ? "CLICK TO PLACE HOLES" : "DRAG POINTS TO EDIT";
    $("sketchHelp").textContent = drawing ? "Click around the edge in order, then choose Finish. Shapes cannot cross themselves." : placingHoles ? "Click on the sketch to add a hole, or drag an existing hole." : "Drag a point to customize. To sketch a new shape, place at least 3 points around its edge.";
    $("drawShape").textContent = drawing ? "Cancel drawing" : "＋ Draw new shape";
    $("undoPoint").disabled = !drawing || !draft.length;
    $("finishShape").disabled = !drawing || draft.length < 3;
    $("placeHoles").textContent=placingHoles ? "Done placing holes" : "＋ Place holes";
    $("placeHoles").disabled=drawing;
    $("removeHole").disabled=drawing || selectedHole<0;
    for (const id of ["mirrorHorizontal","mirrorVertical"]) $(id).disabled=drawing || selectedHole<0;
    for (const id of ["alignHorizontal","alignVertical"]) $(id).disabled=drawing || selectedHole<0 || state.holes.length<2;
    $("undoHoleEdit").disabled=drawing || !holeUndo;
  }
  $("drawShape").addEventListener("click", () => { drawing = !drawing; placingHoles=false; draft = []; renderSketch(); });
  $("placeHoles").addEventListener("click", () => { placingHoles=!placingHoles; renderSketch(); });
  function removeSelectedHole() {
    if(drawing || selectedHole<0) return;
    holeUndo=null;state.holes.splice(selectedHole,1);selectedHole=-1;update();
  }
  $("removeHole").addEventListener("click",removeSelectedHole);
  document.addEventListener("keydown",event=>{
    if(event.key!=="Delete" || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || drawing || selectedHole<0) return;
    if(event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    event.preventDefault();removeSelectedHole();
  });
  function rememberHoles() { holeUndo={holes:state.holes.map(hole=>[...hole]),selected:selectedHole}; }
  function alignHoles(axis) {
    if(selectedHole<0 || state.holes.length<2) return;
    rememberHoles();
    const coordinate=state.holes[selectedHole][axis];
    state.holes=state.holes.map(hole=>hole.map((value,i)=>i===axis?coordinate:value));
    update();
  }
  function mirrorHole(axis) {
    if(selectedHole<0) return;
    const mirrored=[...state.holes[selectedHole]];
    mirrored[axis]=1-mirrored[axis];
    if(state.holes.some(hole=>Math.hypot(hole[0]-mirrored[0],hole[1]-mirrored[1])<1e-6)){
      notice("A hole already exists at the mirrored position."); return;
    }
    if(state.holes.length>=40){notice("A panel can have up to 40 holes.");return;}
    rememberHoles();
    state.holes.push(mirrored);selectedHole=state.holes.length-1;update();
  }
  $("alignHorizontal").addEventListener("click",()=>alignHoles(1));
  $("alignVertical").addEventListener("click",()=>alignHoles(0));
  $("mirrorHorizontal").addEventListener("click",()=>mirrorHole(0));
  $("mirrorVertical").addEventListener("click",()=>mirrorHole(1));
  $("undoHoleEdit").addEventListener("click",()=>{if(holeUndo){state.holes=holeUndo.holes;selectedHole=holeUndo.selected;holeUndo=null;update();}});
  $("undoPoint").addEventListener("click", () => { draft.pop(); renderSketch(); });
  $("finishShape").addEventListener("click", () => {
    if (!validPolygon(draft)) { notice("Use a non-crossing shape with at least three distinct points."); return; }
    state.points = draft.map(p => [...p]); state.shape = "custom"; drawing = false; update();
  });
  $("sketch").addEventListener("pointerdown", event => {
    event.preventDefault();
    if (drawing) {
      if (draft.length >= 40) { notice("A sketch can have up to 40 points."); return; }
      draft.push(sketchCoordinates(event)); renderSketch(); return;
    }
    if(event.target.dataset.hole !== undefined) {
      selectedHole=Number(event.target.dataset.hole); dragHole=selectedHole;
      $("sketch").focus({preventScroll:true}); $("sketch").setPointerCapture(event.pointerId); renderSketch(); return;
    }
    if(placingHoles) {
      if(state.holes.length>=40){notice("A panel can have up to 40 holes.");return;}
      holeUndo=null; state.holes.push(sketchCoordinates(event)); selectedHole=state.holes.length-1; $("sketch").focus({preventScroll:true}); update(); return;
    }
    const index = event.target.dataset.index;
    if (index === undefined) return;
    dragPoint = Number(index); previousPoints = state.points.map(p => [...p]); pointerMoved = false;
    $("sketch").setPointerCapture(event.pointerId);
  });
  $("sketch").addEventListener("pointermove", event => {
    if(dragHole>=0){ holeUndo=null; state.holes[dragHole]=sketchCoordinates(event); renderSketch(); renderModel(); return; }
    if (dragPoint < 0) return;
    state.points[dragPoint] = sketchCoordinates(event); pointerMoved = true; renderSketch(); renderModel();
  });
  function finishPoint() {
    if(dragHole>=0){dragHole=-1;update();return;}
    if (dragPoint < 0) return;
    if (!validPolygon(state.points)) { state.points = previousPoints; notice("Points cannot cross or collapse the panel."); }
    else if (pointerMoved) state.shape = "custom";
    dragPoint = -1; previousPoints = null; update();
  }
  $("sketch").addEventListener("pointerup", finishPoint);
  $("sketch").addEventListener("pointercancel", finishPoint);

  function bindNumeric(el,id) {
    el.addEventListener("input", () => {
      el.setCustomValidity("");
      if (!el.value || !el.validity.valid) return;
      const value=Number(el.value)*(dimensions.includes(id)?factors[state.units]:1);
      if(state.lockProportions && sliderDimensions.includes(id)) {
        const ratio=value/state[id];
        const next=Object.fromEntries(sliderDimensions.map(key=>[key,key===id?value:state[key]*ratio]));
        if(sliderDimensions.some(key=>next[key]<limits[key].min-1e-8 || next[key]>limits[key].max+1e-8)) {
          const message="Locked proportions would exceed a basket dimension limit. Use a smaller change or unlock proportions.";
          if(el.type==="range") {el.value=displayDimension(state[id]);notice(message);}
          else el.setCustomValidity(message);
          return;
        }
        Object.assign(state,next);
      } else state[id]=value;
      update(el);
    });
    el.addEventListener("change", () => {
      if (!el.value || !el.validity.valid) {
        notice(el.validity.customError?el.validationMessage:"Enter a value between "+el.min+" and "+el.max+".");
        el.setCustomValidity("");el.value = dimensions.includes(id)?displayDimension(state[id]):state[id];
      }
    });
  }
  for (const id of numeric) bindNumeric($(id),id);
  for (const id of sliderDimensions) bindNumeric($(id+"Input"),id);
  $("units").addEventListener("change",()=>{state.units=$("units").value;update();});
  for(const id of ["topRing","bottomRing","extraRingShape"]) $(id).addEventListener("change",()=>{state[id]=$(id).value;update();});
  for (const id of checks) $(id).addEventListener("change", () => { state[id] = $(id).checked; update(); });
  $("preset").addEventListener("change", () => { state.preset = $("preset").value; Object.assign(state,presets[state.preset]); update(); });
  $("shape").addEventListener("change", () => {
    const shape = $("shape").value;
    if (shape === "custom" && state.shape !== "custom") {
      $("shape").value = state.shape; drawing = true; placingHoles=false; draft = []; renderSketch(); return;
    }
    state.shape = shape;
    if (shapes[shape]) state.points = structuredClone(shapes[shape]);
    drawing = false; update();
  });
  $("reset").addEventListener("click", () => { state = structuredClone(defaults); drawing = false; placingHoles=false; selectedHole=-1; holeUndo=null; yaw=.42; pitch=.42; zoom=1; update(); notice("Design reset."); });
  $("resetView").addEventListener("click", () => { yaw=.42; pitch=.42; zoom=1; renderModel(); });
  $("topView").addEventListener("click", () => { pitch=Math.PI/2; renderModel(); });
  $("bottomView").addEventListener("click", () => { pitch=-Math.PI/2; renderModel(); });
  $("saveDesign").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({format:"basket-studio-v1", design:state},null,2)], {type:"application/json"});
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "basket-design.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),1000);
    notice("Design downloaded.");
  });
  $("loadDesign").addEventListener("change", async event => {
    const file = event.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.format === "basket-studio-v1") migrate(data.design);
      if (data.format !== "basket-studio-v1" || !validate(data.design)) throw new Error("Invalid design");
      state = data.design; drawing = false; placingHoles=false; selectedHole=-1; holeUndo=null; update(); notice("Design loaded.");
    } catch (error) { notice("Could not load this file. Choose a valid Basket Studio design."); }
    event.target.value = "";
  });

  function ringSpecs() {
    const rings=[{t:0,shape:state.topRing},{t:1,shape:state.bottomRing}];
    if(state.extraRing) rings.push({t:state.extraRingPosition/100,shape:state.extraRingShape});
    return rings.map(ring=>({...ring,diameter:2*radius(ring.t)}));
  }
  function exportWarnings() {
    const warnings=[];
    if (state.stagger) warnings.push("Staggered panels cross frame corners. Turn staggering off to export flat panels.");
    if (state.rows % 2 && Math.abs(state.top + state.bottom - 2*state.middle) > .001)
      warnings.push("A panel row crosses the profile bend. Use an even number of rows or a straight taper to export flat panels.");
    if (state.rowGap >= state.height/state.rows*.9 ||
        state.gap >= 1.8*Math.min(state.top,state.middle,state.bottom)*Math.sin(Math.PI/state.sides)/2)
      warnings.push("The gap is too large for the smallest panel bay. Reduce the gap before exporting.");
    if (ringSpecs().some(ring => state.ringWidth >= ring.diameter*(ring.shape==="circle"?1:Math.cos(Math.PI/state.sides))))
      warnings.push("The ring width would close an opening. Reduce ring width before exporting.");
    if (state.extraRing && Math.min(state.extraRingPosition,100-state.extraRingPosition)*state.height/100<=state.thickness+1e-6)
      warnings.push("The intermediate ring touches an end ring. Move it farther from the opening or reduce material thickness before exporting.");
    if (state.ringHoleDiameter >= state.ringWidth-1e-6)
      warnings.push("Ring holes touch or cross the ring edges. Increase ring width or reduce the ring hole diameter before exporting.");
    if (ringSpecs().some(ring=>ringHolesOverlap(ring.diameter,ring.shape)))
      warnings.push("Ring holes touch or overlap. Reduce the ring hole diameter or extra holes, reduce the side count, or enlarge the rings before exporting.");
    if (state.holes.length && Array.from({length:state.rows},(_,i)=>flatPanel(i)).some(panel=>!holesFit(panel)))
      warnings.push("A hole crosses a panel edge or another hole in at least one row. Move it or reduce its diameter before exporting.");
    return warnings;
  }
  function roundCorners(points,radius) {
    if (!radius) return points;
    const result=[];
    for(let i=0;i<points.length;i++){
      const a=points[(i+points.length-1)%points.length], b=points[i], c=points[(i+1)%points.length];
      const lenA=Math.hypot(a[0]-b[0],a[1]-b[1]), lenC=Math.hypot(c[0]-b[0],c[1]-b[1]);
      if(lenA<1e-8 || lenC<1e-8){result.push(b);continue;}
      const u=[(a[0]-b[0])/lenA,(a[1]-b[1])/lenA], v=[(c[0]-b[0])/lenC,(c[1]-b[1])/lenC];
      const angle=Math.acos(Math.max(-1,Math.min(1,u[0]*v[0]+u[1]*v[1])));
      const cross=u[0]*v[1]-u[1]*v[0];
      if(angle<.01 || Math.PI-angle<.01 || Math.abs(cross)<1e-8){result.push(b);continue;}
      const cut=Math.min(radius/Math.tan(angle/2),lenA*.45,lenC*.45);
      const actualRadius=cut*Math.tan(angle/2);
      const bisector=[u[0]+v[0],u[1]+v[1]], bl=Math.hypot(...bisector);
      const center=[b[0]+bisector[0]/bl*actualRadius/Math.sin(angle/2),b[1]+bisector[1]/bl*actualRadius/Math.sin(angle/2)];
      const start=[b[0]+u[0]*cut,b[1]+u[1]*cut], end=[b[0]+v[0]*cut,b[1]+v[1]*cut];
      const startAngle=Math.atan2(start[1]-center[1],start[0]-center[0]), endAngle=Math.atan2(end[1]-center[1],end[0]-center[0]);
      let sweep=endAngle-startAngle;
      if(cross<0 && sweep<0) sweep+=2*Math.PI;
      if(cross>0 && sweep>0) sweep-=2*Math.PI;
      for(let j=0;j<=8;j++){
        const theta=startAngle+sweep*j/8;
        result.push([center[0]+actualRadius*Math.cos(theta),center[1]+actualRadius*Math.sin(theta)]);
      }
    }
    return result;
  }
  function flatPanel(row) {
    const rowInset=Math.min(state.rowGap/2,state.height/state.rows*.45)/state.height;
    const t0=row/state.rows+rowInset, t1=(row+1)/state.rows-rowInset;
    const mid=(t0+t1)/2;
    const slope=mid<=.5 ? state.middle-state.top : state.bottom-state.middle;
    const slantPerT=Math.hypot(state.height,slope*Math.cos(Math.PI/state.sides));
    function mapPoint([u,v]) {
      const t=t0+(t1-t0)*v, width=2*radius(t)*Math.sin(Math.PI/state.sides);
      return [(u-.5)*Math.max(width-state.gap,width*.1),(t-t0)*slantPerT];
    }
    const outline=state.points.map(mapPoint);
    return {points:roundCorners(outline,state.cornerRadius),holes:state.holes.map(mapPoint),t0,slantPerT};
  }
  function holesFit(panel) {
    const r=state.holeDiameter/2, points=panel.points;
    for(let i=0;i<panel.holes.length;i++) {
      const [x,y]=panel.holes[i];
      let inside=false;
      for(let j=0,k=points.length-1;j<points.length;k=j++){
        const [ax,ay]=points[k], [bx,by]=points[j], dx=bx-ax, dy=by-ay;
        if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) inside=!inside;
        const len2=dx*dx+dy*dy;
        const t=len2?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/len2)):0;
        if(Math.hypot(x-(ax+t*dx),y-(ay+t*dy)) <= r+1e-6) return false;
      }
      if(!inside) return false;
      for(let j=0;j<i;j++) if(Math.hypot(x-panel.holes[j][0],y-panel.holes[j][1])<=2*r+1e-6) return false;
    }
    return true;
  }
  function ringCenter(diameter,shape,side,fraction) {
    const r=diameter/2, angle=2*Math.PI*side/state.sides, next=2*Math.PI*(side+1)/state.sides;
    if(shape==="circle") {
      const a=angle+(next-angle)*fraction;
      return [r*Math.sin(a),r*Math.cos(a)];
    }
    return [r*(Math.sin(angle)*(1-fraction)+Math.sin(next)*fraction),
      r*(Math.cos(angle)*(1-fraction)+Math.cos(next)*fraction)];
  }
  function ringHoleCenters(diameter,shape) {
    const perBay=state.ringExtraHoles+1;
    return Array.from({length:state.sides*perBay},(_,i)=>
      ringCenter(diameter,shape,Math.floor(i/perBay),(i%perBay)/perBay));
  }
  function ringHolesOverlap(diameter,shape) {
    const centers=ringHoleCenters(diameter,shape);
    return centers.some((a,i)=>centers.slice(0,i).some(b=>Math.hypot(a[0]-b[0],a[1]-b[1])<=state.ringHoleDiameter+1e-6));
  }
  function makeLayout(factor) {
    const parts=[], spacing=state.bedSpacing;
    const apothemFactor=Math.cos(Math.PI/state.sides);
    function ring(diameter,shape) {
      const holes=ringHoleCenters(diameter,shape).map(([x,y])=>({x,y:-y,r:state.ringHoleDiameter/2}));
      if(shape==="circle") return {kind:"circularRing",paths:[],circles:[{x:0,y:0,r:(diameter+state.ringWidth)/2},{x:0,y:0,r:(diameter-state.ringWidth)/2},...holes]};
      const r=diameter/2, delta=state.ringWidth/(2*apothemFactor);
      return {kind:"polygonRing",circles:holes,paths:[r+delta,r-delta].map(radius=>Array.from({length:state.sides},(_,i)=>{
        const angle=2*Math.PI*i/state.sides-Math.PI/2;
        return [radius*Math.cos(angle),radius*Math.sin(angle)];
      }))};
    }
    for(let row=0; row<state.rows; row++) {
      const panel=flatPanel(row);
      for(let i=0;i<state.sides*state.layers;i++) parts.push({kind:"panel",paths:[panel.points],circles:panel.holes.map(([x,y])=>({x,y,r:state.holeDiameter/2}))});
    }
    parts.push(...ringSpecs().map(spec=>ring(spec.diameter,spec.shape)));
    const normalized=parts.map(part=>{
      const all=part.paths.flat().concat(part.circles.flatMap(c=>[[c.x-c.r,c.y-c.r],[c.x+c.r,c.y+c.r]]));
      const minX=Math.min(...all.map(p=>p[0])), maxX=Math.max(...all.map(p=>p[0]));
      const minY=Math.min(...all.map(p=>p[1])), maxY=Math.max(...all.map(p=>p[1]));
      return {kind:part.kind,width:(maxX-minX)*factor,height:(maxY-minY)*factor,paths:part.paths.map(path=>path.map(p=>[(p[0]-minX)*factor,(p[1]-minY)*factor])),circles:part.circles.map(c=>({x:(c.x-minX)*factor,y:(c.y-minY)*factor,r:c.r*factor}))};
    });
    const width=state.bedWidth,height=state.bedHeight, usableWidth=width-2*spacing, usableHeight=height-2*spacing;
    if(usableWidth<=0 || usableHeight<=0) return null;
    function pack(order) {
      let free=[{x:spacing,y:spacing,w:usableWidth+spacing,h:usableHeight+spacing}], placed=[];
      for(const part of order) {
        let best=null;
        for(const rect of free) for(const rotate of [false,true]) {
          const w=(rotate?part.height:part.width)+spacing, h=(rotate?part.width:part.height)+spacing;
          if(w>rect.w+1e-8 || h>rect.h+1e-8) continue;
          const short=Math.min(rect.w-w,rect.h-h), long=Math.max(rect.w-w,rect.h-h);
          if(!best || short<best.short-1e-8 || (Math.abs(short-best.short)<1e-8 && long<best.long))
            best={x:rect.x,y:rect.y,w,h,rotate,short,long};
        }
        if(!best) return null;
        const next=[];
        for(const rect of free) {
          if(best.x>=rect.x+rect.w || best.x+best.w<=rect.x || best.y>=rect.y+rect.h || best.y+best.h<=rect.y) {next.push(rect);continue;}
          if(best.x>rect.x) next.push({x:rect.x,y:rect.y,w:best.x-rect.x,h:rect.h});
          if(best.x+best.w<rect.x+rect.w) next.push({x:best.x+best.w,y:rect.y,w:rect.x+rect.w-best.x-best.w,h:rect.h});
          if(best.y>rect.y) next.push({x:rect.x,y:rect.y,w:rect.w,h:best.y-rect.y});
          if(best.y+best.h<rect.y+rect.h) next.push({x:rect.x,y:best.y+best.h,w:rect.w,h:rect.y+rect.h-best.y-best.h});
        }
        free=next.filter((a,i)=>!next.some((b,j)=>i!==j && a.x>=b.x-1e-8 && a.y>=b.y-1e-8 && a.x+a.w<=b.x+b.w+1e-8 && a.y+a.h<=b.y+b.h+1e-8 && (a.w*a.h<b.w*b.h-1e-8 || j<i)));
        const transform=p=>best.rotate?[best.x+part.height-p[1],best.y+p[0]]:[best.x+p[0],best.y+p[1]];
        placed.push({kind:part.kind,maxX:best.x+best.w-spacing,maxY:best.y+best.h-spacing,paths:part.paths.map(path=>path.map(transform)),circles:part.circles.map(c=>{const [x,y]=transform([c.x,c.y]);return {x,y,r:c.r};})});
      }
      return {parts:placed,area:placed.reduce((max,p)=>Math.max(max,p.maxX),0)*placed.reduce((max,p)=>Math.max(max,p.maxY),0)};
    }
    const sorts=[
      (a,b)=>Math.max(b.width,b.height)-Math.max(a.width,a.height) || b.width*b.height-a.width*a.height,
      (a,b)=>b.width*b.height-a.width*a.height || Math.max(b.width,b.height)-Math.max(a.width,a.height),
      (a,b)=>Math.min(b.width,b.height)-Math.min(a.width,a.height) || b.width*b.height-a.width*a.height
    ];
    let best=null;
    for(const sort of sorts) {
      const candidate=pack([...normalized].sort(sort));
      if(candidate && (!best || candidate.area<best.area)) best=candidate;
    }
    if(!best) return null;
    const placed=best.parts;
    return {width,height,parts:placed,paths:placed.flatMap(p=>p.paths),circles:placed.flatMap(p=>p.circles)};
  }
  function makeStl(layout,thickness) {
    function circle(c,segments,phase=0) {
      return Array.from({length:segments},(_,i)=>{
        const angle=2*Math.PI*i/segments+phase;
        return [c.x+c.r*Math.cos(angle),c.y+c.r*Math.sin(angle)];
      });
    }
    // Vary the sampling phase so aligned holes do not produce collinear triangulation bridges.
    function holeContours(circles) {
      return circles.map((c,i)=>circle(c,48,i*Math.PI/(48*Math.max(1,circles.length))));
    }
    function area(points) {
      return points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p[0]*q[1]-q[0]*p[1];},0)/2;
    }
    function clean(points) {
      const result=points.map(p=>[...p]);
      let changed=true;
      while(changed && result.length>3) {
        changed=false;
        for(let i=0;i<result.length;i++) {
          const a=result[(i+result.length-1)%result.length], b=result[i], c=result[(i+1)%result.length];
          const cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
          const dot=(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1]);
          if(Math.abs(cross)<1e-9 && dot>=0){result.splice(i,1);changed=true;break;}
        }
      }
      return result;
    }
    const meshes=[];
    let triangleCount=0;
    for(const part of layout.parts) {
      let contours;
      if(part.kind==="circularRing") contours=[circle(part.circles[0],96),circle(part.circles[1],96),...holeContours(part.circles.slice(2))];
      else if(part.kind==="polygonRing") contours=[...part.paths,...holeContours(part.circles)];
      else contours=[part.paths[0],...holeContours(part.circles)];
      contours=contours.map((path,i)=>{
        const points=clean(path);
        if(points.length<3 || Math.abs(area(points))<1e-8) throw new Error("A part has a degenerate outline.");
        if((area(points)>0)!==(i===0)) points.reverse();
        return points;
      });
      const flattened=[], holes=[];
      for(let i=0;i<contours.length;i++) {
        if(i) holes.push(flattened.length/2);
        for(const point of contours[i]) flattened.push(...point);
      }
      const triangles=earcut(flattened,holes,2);
      if(!triangles.length || earcut.deviation(flattened,holes,2,triangles)>1e-6) throw new Error("Could not triangulate a part. Check its outline and holes.");
      meshes.push({contours,flattened,triangles});
      triangleCount+=triangles.length/3*2+contours.reduce((n,p)=>n+p.length*2,0);
    }
    const buffer=new ArrayBuffer(84+triangleCount*50), view=new DataView(buffer);
    view.setUint32(80,triangleCount,true);
    let offset=84;
    function facet(a,b,c) {
      const u=b.map((v,i)=>v-a[i]),v=c.map((n,i)=>n-a[i]);
      const normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      const length=Math.hypot(...normal);
      if(!Number.isFinite(length) || length<1e-12) throw new Error("A part produced a degenerate triangle.");
      for(const value of [...normal.map(n=>n/length),...a,...b,...c]){view.setFloat32(offset,value,true);offset+=4;}
      view.setUint16(offset,0,true);offset+=2;
    }
    for(const mesh of meshes) {
      const {flattened,triangles,contours}=mesh;
      for(let i=0;i<triangles.length;i+=3) {
        const points=triangles.slice(i,i+3).map(index=>[flattened[index*2],flattened[index*2+1]]);
        const cross=(points[1][0]-points[0][0])*(points[2][1]-points[0][1])-(points[1][1]-points[0][1])*(points[2][0]-points[0][0]);
        if(cross<0) [points[1],points[2]]=[points[2],points[1]];
        const [a,b,c]=points;
        facet([a[0],a[1],thickness],[b[0],b[1],thickness],[c[0],c[1],thickness]);
        facet([c[0],c[1],0],[b[0],b[1],0],[a[0],a[1],0]);
      }
      for(const contour of contours) for(let i=0;i<contour.length;i++) {
        const a=contour[i],b=contour[(i+1)%contour.length];
        facet([a[0],a[1],0],[b[0],b[1],0],[b[0],b[1],thickness]);
        facet([a[0],a[1],0],[b[0],b[1],thickness],[a[0],a[1],thickness]);
      }
    }
    return buffer;
  }
  function exportCut(format) {
    const scaleInput=$("exportScale");
    if (!scaleInput.value || !scaleInput.validity.valid) { notice("Enter an export scale between 10% and 500%."); return; }
    if (["bedWidth","bedHeight","bedSpacing"].some(id=>!$(id).value || !$(id).validity.valid)) { notice("Enter valid bed or sheet dimensions and spacing."); return; }
    const warnings=exportWarnings();
    if(warnings.length){ notice(warnings[0]); return; }
    const factor=Number(scaleInput.value)/100, layout=makeLayout(factor);
    if(!layout){notice("Could not fit all parts on one bed or sheet. Increase its size or reduce the scale or spacing.");return;}
    const round=n=>Number(n.toFixed(4));
    const width=round(layout.width), height=round(layout.height);
    let contents, type, filename;
    if(format==="stl"){
      if(typeof earcut!=="function"){notice("STL triangulation is unavailable. Run npm install and reload the page.");return;}
      const circleError=Math.max(...ringSpecs().filter(ring=>ring.shape==="circle").map(ring=>(ring.diameter+state.ringWidth)/2*(1-Math.cos(Math.PI/96))),0);
      if((state.ringWidth-state.ringHoleDiameter)/2<=circleError+1e-6) {
        notice("Ring holes are too close to the edge for the STL circle approximation. Increase ring width or reduce the hole diameter.");return;
      }
      try { contents=makeStl(layout,state.thickness*factor); }
      catch(error) { notice("STL export failed: "+error.message); return; }
      type="model/stl";filename="basket-print-layout.stl";
    }else if(format==="eps"){
      const pt=72/25.4;
      const paths=layout.paths.map(path=>path.map((p,i)=>`${round(p[0]*pt)} ${round((layout.height-p[1])*pt)} ${i?"lineto":"moveto"}`).join("\n")+"\nclosepath stroke").join("\n");
      const circles=layout.circles.map(c=>`newpath ${round(c.x*pt)} ${round((layout.height-c.y)*pt)} ${round(c.r*pt)} 0 360 arc closepath stroke`).join("\n");
      contents=`%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 ${Math.ceil(width*pt)} ${Math.ceil(height*pt)}\n%%HiResBoundingBox: 0 0 ${round(width*pt)} ${round(height*pt)}\n%%Creator: Basket Studio\n%%EndComments\n0 setgray\n0.25 setlinewidth\n${paths}\n${circles}\nshowpage\n%%EOF\n`;
      type="application/postscript"; filename="basket-cut-layout.eps";
    }else{
      const paths=layout.paths.map(path=>`<path d="${path.map((p,i)=>`${i?"L":"M"}${round(p[0])} ${round(p[1])}`).join(" ")} Z"/>`).join("\n");
      const circles=layout.circles.map(c=>`<circle cx="${round(c.x)}" cy="${round(c.y)}" r="${round(c.r)}"/>`).join("\n");
      contents=`<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">\n<g fill="none" stroke="#000000" stroke-width="0.1">\n${paths}\n${circles}\n</g>\n</svg>\n`;
      type="image/svg+xml"; filename=format==="ai"?"basket-illustrator-compatible.svg":"basket-cut-layout.svg";
    }
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([contents],{type}));link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    notice(format==="ai"?"Illustrator-compatible SVG downloaded.":"Cut layout downloaded.");
  }
  $("exportSvg").addEventListener("click",()=>exportCut("svg"));
  $("exportAi").addEventListener("click",()=>exportCut("ai"));
  $("exportEps").addEventListener("click",()=>exportCut("eps"));
  $("exportStl").addEventListener("click",()=>exportCut("stl"));

  const canvas = $("model"), ctx = canvas.getContext("2d");
  const contextLabels = {
    preset:"Basket silhouette", sides:"Frame sides", rows:"Panel rows",
    height:"Basket height", top:"Top ring diameter", middle:"Middle diameter", bottom:"Bottom ring diameter",
    shape:"Panel shape", sketch:"Panel shape & holes", placeHoles:"Hole placement", removeHole:"Hole placement",
    alignHorizontal:"Hole alignment", alignVertical:"Hole alignment", mirrorHorizontal:"Hole mirroring", mirrorVertical:"Hole mirroring", undoHoleEdit:"Hole layout",
    holeDiameter:"Panel hole diameter", ringHoleDiameter:"Ring hole diameter", ringExtraHoles:"Extra ring holes per bay", gap:"Gap between panels", rowGap:"Gap between rows",
    thickness:"Panel & ring material thickness", layers:"Panel stack layers", cornerRadius:"Panel corner radius", stagger:"Row staggering",
    topRing:"Top ring shape", bottomRing:"Bottom ring shape", extraRing:"Intermediate ring", extraRingShape:"Intermediate ring shape", extraRingPosition:"Intermediate ring position", ringWidth:"Ring width", ropeWidth:"Runner rope thickness", showRunners:"Rope runners"
  };
  const controls=document.querySelector(".controls");
  function contextControl(target) {
    const element=target instanceof Element ? target.closest("input,select,button,#sketch") : null;
    const id=element && (element.dataset.dimension || element.id);
    return element && controls.contains(element) && contextLabels[id] ? id : "";
  }
  function setContext(id) { if(contextId!==id){contextId=id;renderModel();} }
  controls.addEventListener("pointerover",event=>setContext(contextControl(event.target)));
  controls.addEventListener("pointerout",event=>{
    const next=contextControl(event.relatedTarget);
    if(next!==contextControl(event.target)) setContext(next || contextControl(document.activeElement));
  });
  controls.addEventListener("focusin",event=>setContext(contextControl(event.target)));
  controls.addEventListener("focusout",event=>setContext(contextControl(event.relatedTarget)));
  function radius(t) {
    return (t <= .5 ? state.top + (state.middle-state.top)*t*2 : state.middle + (state.bottom-state.middle)*(t-.5)*2)/2;
  }
  function vertex(i,t) {
    const angle = 2*Math.PI*i/state.sides;
    return [Math.sin(angle)*radius(t), state.height*(.5-t), Math.cos(angle)*radius(t)];
  }
  function surface(side,u,t,offset=0) {
    const a=vertex(side,t), b=vertex(side+1,t), angle=2*Math.PI*(side+.5)/state.sides;
    return [a[0]+(b[0]-a[0])*u+Math.sin(angle)*offset, a[1], a[2]+(b[2]-a[2])*u+Math.cos(angle)*offset];
  }
  function project(p,scale,w,h) {
    const x=p[0]*Math.cos(yaw)+p[2]*Math.sin(yaw), z=-p[0]*Math.sin(yaw)+p[2]*Math.cos(yaw);
    return {x:w/2+x*scale, y:h*.51-(p[1]*Math.cos(pitch)-z*Math.sin(pitch))*scale, z:p[1]*Math.sin(pitch)+z*Math.cos(pitch)};
  }
  function renderModel() {
    const rect=canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    const dpr=window.devicePixelRatio || 1, w=rect.width, h=rect.height;
    canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr); ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    const scale=Math.min(w/(Math.max(state.top,state.middle,state.bottom)*1.45),h/(state.height+Math.max(state.top,state.middle,state.bottom)*.75))*zoom;
    const projection=p => project(p,scale,w,h), objects=[];
    function poly(points,fill,stroke,width=1,holes=[],holesValid=true,clipHoles=false) {
      const p=points.map(projection);
      const projectedHoles=holes.map(hole=>hole.map(projection));
      objects.push({depth:p.reduce((sum,v)=>sum+v.z,0)/p.length, draw() {
        ctx.beginPath(); p.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y)); ctx.closePath();
        if(clipHoles){ctx.save();ctx.clip();}
        if(holesValid) for(const hole of projectedHoles){
          hole.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();
        }
        ctx.fillStyle=fill; ctx.fill("evenodd"); if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
        if(!holesValid) {
          ctx.save();ctx.clip();
          for(const hole of projectedHoles){
            ctx.beginPath();hole.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();
            ctx.fillStyle="#bd604b";ctx.fill();
          }
          ctx.restore();
        }
        if(clipHoles){
          if(holesValid){
            for(const hole of projectedHoles){
              ctx.beginPath();hole.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();
              ctx.strokeStyle="#46674c";ctx.lineWidth=.8;ctx.stroke();
            }
          }
          ctx.restore();
        }
      }});
    }
    function line(points,color,width) {
      const p=points.map(projection);
      objects.push({depth:p.reduce((sum,v)=>sum+v.z,0)/p.length,draw() {
        ctx.beginPath(); p.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));
        ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap="round";ctx.lineJoin="round";ctx.stroke();
      }});
    }
    const rings=ringSpecs().map(ring=>({...ring,holesFit:state.ringHoleDiameter<state.ringWidth-1e-6 &&
      !ringHolesOverlap(ring.diameter,ring.shape)}));
    // Each panel is parameterized within a frame bay; physical gaps are applied at its local width.
    for(let side=0; side<state.sides; side++) {
      for(let row=0; row<state.rows; row++) {
        const panel=flatPanel(row);
        const stagger=state.stagger && row%2 ? .5 : 0;
        function position(point,offset) {
          const t=panel.t0+point[1]/panel.slantPerT;
          const chord=2*radius(t)*Math.sin(Math.PI/state.sides);
          let u=.5+point[0]/chord+stagger, s=side;
          if(u>1){u-=1;s=(s+1)%state.sides;}
          return surface(s,u,t,offset);
        }
        for(let layer=0;layer<state.layers;layer++){
          const inner=layer*state.thickness, outer=(layer+1)*state.thickness;
          const back=panel.points.map(p=>position(p,inner)), front=panel.points.map(p=>position(p,outer));
          for(let k=0;k<front.length;k++) {
            const j=(k+1)%front.length;
            poly([back[k],back[j],front[j],front[k]],"#77977c","#66856d",.6);
          }
          const light=Math.round(185+17*Math.cos(2*Math.PI*(side+.5)/state.sides+yaw));
          const markers=panel.holes.map(([x,y])=>Array.from({length:24},(_,i)=>{
            const angle=2*Math.PI*i/24;
            return position([x+state.holeDiameter/2*Math.cos(angle),y+state.holeDiameter/2*Math.sin(angle)],outer+.01);
          }));
          poly(front,`rgb(${light-36},${light},${light-32})`,"#62876b",1,markers,holesFit(panel));
        }
      }
      if(state.showRunners) line([vertex(side,0),vertex(side,.5),vertex(side,1)],"#526e56",Math.max(1.5,state.ropeWidth*scale));
      for(const ring of rings) {
        const {t,shape}=ring;
        const segments=shape==="circle"?12:1;
        const delta=state.ringWidth/(2*(shape==="circle"?1:Math.cos(Math.PI/state.sides)));
        const ringPoint=(fraction,r,y)=>{
          const angle=2*Math.PI*(side+fraction)/state.sides;
          return [Math.sin(angle)*r,y,Math.cos(angle)*r];
        };
        const centerY=state.height*(.5-t), upper=centerY+state.thickness/2, lower=centerY-state.thickness/2;
        const ringHolesFit=ring.holesFit;
        function ringHole(fraction,y) {
          const center=ringCenter(2*radius(t),shape,side,fraction);
          return Array.from({length:24},(_,i)=>{
            const angle=2*Math.PI*i/24;
            return [center[0]+state.ringHoleDiameter/2*Math.cos(angle),y,center[1]+state.ringHoleDiameter/2*Math.sin(angle)];
          });
        }
        const fractions=Array.from({length:state.ringExtraHoles+2},(_,i)=>i/(state.ringExtraHoles+1));
        const upperHoles=fractions.map(fraction=>ringHole(fraction,upper));
        const lowerHoles=fractions.map(fraction=>ringHole(fraction,lower));
        for(let segment=0;segment<segments;segment++){
          const a=segment/segments,b=(segment+1)/segments, outer=radius(t)+delta, inner=radius(t)-delta;
          const oa=ringPoint(a,outer,upper), ob=ringPoint(b,outer,upper);
          const ia=ringPoint(a,inner,upper), ib=ringPoint(b,inner,upper);
          const oal=ringPoint(a,outer,lower), obl=ringPoint(b,outer,lower);
          const ial=ringPoint(a,inner,lower), ibl=ringPoint(b,inner,lower);
          poly([oal,obl,ibl,ial],"#77977c",null,1,lowerHoles,ringHolesFit,true);
          poly([oa,ob,obl,oal],"#52765b",null);
          poly([ia,ib,ibl,ial],"#688a6d",null);
          poly([oa,ob,ib,ia],"#aac3a4",null,1,upperHoles,ringHolesFit,true);
          line([oa,ob],"#46674c",1);
          line([ia,ib],"#46674c",1);
        }
      }
    }
    objects.sort((a,b)=>a.depth-b.depth).forEach(o=>o.draw());
    const badge=$("contextBadge");
    if(!contextId || !contextLabels[contextId]) { badge.hidden=true; return; }
    const isDimension=dimensions.includes(contextId);
    badge.textContent="EDITING · "+contextLabels[contextId]+(isDimension?" · "+dimensionText(state[contextId]):"");
    badge.hidden=false;
    let side=0;
    for(let i=1;i<state.sides;i++) if(projection(surface(i,.5,.5)).z>projection(surface(side,.5,.5)).z) side=i;
    const middlePoint=surface(side,.5,.5), screenPoint=p=>projection(p);
    function dot(point) {
      ctx.beginPath();ctx.arc(point.x,point.y,5,0,Math.PI*2);ctx.fillStyle="#d66e49";ctx.fill();
      ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.stroke();
    }
    function arrow(a,b) {
      ctx.save();ctx.strokeStyle="#d66e49";ctx.fillStyle="#d66e49";ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      const angle=Math.atan2(b.y-a.y,b.x-a.x);
      for(const [p,dir] of [[a,angle],[b,angle+Math.PI]]) {
        ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+8*Math.cos(dir+.4),p.y+8*Math.sin(dir+.4));ctx.lineTo(p.x+8*Math.cos(dir-.4),p.y+8*Math.sin(dir-.4));ctx.closePath();ctx.fill();
      }
      ctx.restore();
    }
    if(["top","middle","bottom"].includes(contextId)) {
      const t=contextId==="top"?0:contextId==="bottom"?1:.5;
      const a=vertex(0,t), b=[-a[0],a[1],-a[2]];
      arrow(screenPoint(a),screenPoint(b));
    } else if(contextId==="height") {
      const a=screenPoint([0,state.height/2,0]), b=screenPoint([0,-state.height/2,0]);
      const x=Math.min(w-16,w/2+Math.max(state.top,state.middle,state.bottom)*scale*.62);
      arrow({x,y:a.y},{x,y:b.y});
    } else if(contextId==="gap") {
      const chord=2*radius(.5)*Math.sin(Math.PI/state.sides), inset=Math.min(state.gap/(2*chord),.45);
      arrow(screenPoint(surface(side,1-inset,.5)),screenPoint(surface((side+1)%state.sides,inset,.5)));
    } else if(contextId==="rowGap" && state.rows>1) {
      const t=1/state.rows, d=Math.min(state.rowGap/2,state.height/state.rows*.45)/state.height;
      arrow(screenPoint(surface(side,.5,t-d)),screenPoint(surface(side,.5,t+d)));
    } else if(contextId==="thickness" || contextId==="layers") {
      arrow(screenPoint(surface(side,.5,.5)),screenPoint(surface(side,.5,.5,state.thickness*state.layers)));
      if(contextId==="thickness") {
        const p=vertex(side,0);
        arrow(screenPoint([p[0],p[1]+state.thickness/2,p[2]]),screenPoint([p[0],p[1]-state.thickness/2,p[2]]));
      }
    } else if(contextId==="ringWidth") {
      const angle=2*Math.PI*(side+.5)/state.sides;
      const r=radius(0)*(state.topRing==="circle"?1:Math.cos(Math.PI/state.sides));
      const y=state.height/2+state.thickness/2;
      arrow(screenPoint([Math.sin(angle)*(r-state.ringWidth/2),y,Math.cos(angle)*(r-state.ringWidth/2)]),
        screenPoint([Math.sin(angle)*(r+state.ringWidth/2),y,Math.cos(angle)*(r+state.ringWidth/2)]));
    } else {
      let point=middlePoint;
      if(contextId==="topRing") point=vertex(side,0);
      else if(contextId==="bottomRing") point=vertex(side,1);
      else if(["extraRing","extraRingShape","extraRingPosition"].includes(contextId)) point=vertex(side,state.extraRingPosition/100);
      else if(["ringHoleDiameter","ringExtraHoles"].includes(contextId)) point=vertex(side,0);
      else if(["ropeWidth","showRunners","sides"].includes(contextId)) point=vertex(side,.5);
      else if(["holeDiameter","placeHoles","removeHole","alignHorizontal","alignVertical","mirrorHorizontal","mirrorVertical","undoHoleEdit"].includes(contextId) && state.holes.length) {
        const row=Math.floor(state.rows/2), panel=flatPanel(row), hole=panel.holes[selectedHole>=0?selectedHole:0];
        const t=panel.t0+hole[1]/panel.slantPerT, chord=2*radius(t)*Math.sin(Math.PI/state.sides);
        point=surface(side,.5+hole[0]/chord,t,state.thickness*state.layers);
      }
      dot(screenPoint(point));
    }
  }
  canvas.addEventListener("pointerdown", event => {canvasDrag={x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);});
  canvas.addEventListener("pointermove", event => {
    if(!canvasDrag) return;
    yaw+=(event.clientX-canvasDrag.x)*.01; pitch=Math.max(-1.35,Math.min(1.35,pitch+(event.clientY-canvasDrag.y)*.01));
    canvasDrag={x:event.clientX,y:event.clientY};renderModel();
  });
  canvas.addEventListener("pointerup",()=>{canvasDrag=null;});
  canvas.addEventListener("pointercancel",()=>{canvasDrag=null;});
  canvas.addEventListener("wheel", event=>{event.preventDefault();zoom=Math.max(.5,Math.min(2,zoom*Math.exp(-event.deltaY*.001)));renderModel();},{passive:false});
  new ResizeObserver(renderModel).observe(canvas);
  try {
    const stored=localStorage.getItem(storageKey);
    if(stored) {
      const parsed=migrate(JSON.parse(stored));
      if(validate(parsed)) state=parsed;
      else notice("Saved design was invalid; defaults were loaded.");
    }
  } catch(error) { notice("Could not read the saved design; defaults were loaded."); }
  sync();
})();
