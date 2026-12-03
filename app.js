(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const shapes = {
    rectangle: [[.1,0],[.9,0],[1,.1],[1,.9],[.9,1],[.1,1],[0,.9],[0,.1]],
    hexagon: [[.2,0],[.8,0],[1,.5],[.8,1],[.2,1],[0,.5]],
    diamond: [[.5,0],[1,.5],[.5,1],[0,.5]],
    scallop: [[.15,0],[.85,0],[1,.22],[.88,.5],[1,.78],[.85,1],[.15,1],[0,.78],[.12,.5],[0,.22]]
  };
  const defaults = {preset:"cone", sides:8, rows:3, height:360, top:440, middle:315, bottom:190, shape:"rectangle", gap:9, rowGap:9, thickness:6, layers:1, cornerRadius:0, ringWidth:10, ropeWidth:5, holeDiameter:6, ringHoleDiameter:6, ringExtraHoles:0, ringHoleSpacing:0, disabledExtraHoleRings:[], autoRowRings:true, rowRingShape:"polygon", disabledRowRings:[], extraRing:false, extraRingShape:"polygon", extraRingPosition:50, weavingSupports:false, disabledSupports:[], supportHoleDiameter:25, supportHubDiameter:0, supportClearance:0.5, supportExtras:0, supportSpokeWidth:30, supportProngWidth:6, supportForkLength:8, bedWidth:1200, bedHeight:1600, bedSpacing:1, holes:[], topRing:"polygon", bottomRing:"polygon", units:"mm", stagger:false, showRunners:true, lockProportions:false, numberedPanels:false, points:shapes.rectangle};
  defaults.layoutSpacingVersion=1;
  const presets = {
    cone: {sides:8, top:440, middle:315, bottom:190},
    hex: {sides:6, top:440, middle:350, bottom:230},
    straight: {sides:8, top:400, middle:400, bottom:400},
    bulb: {sides:10, top:380, middle:460, bottom:190}
  };
  const numeric = ["sides","rows","height","top","middle","bottom","gap","rowGap","thickness","layers","cornerRadius","ringWidth","ropeWidth","holeDiameter","ringHoleDiameter","ringExtraHoles","ringHoleSpacing","extraRingPosition","supportHoleDiameter","supportHubDiameter","supportClearance","supportExtras","supportSpokeWidth","supportProngWidth","supportForkLength","bedWidth","bedHeight","bedSpacing"];
  const dimensions = ["height","top","middle","bottom","gap","rowGap","thickness","cornerRadius","ringWidth","ropeWidth","holeDiameter","ringHoleDiameter","ringHoleSpacing","supportHoleDiameter","supportHubDiameter","supportClearance","supportSpokeWidth","supportProngWidth","supportForkLength","bedWidth","bedHeight","bedSpacing"];
  const sliderDimensions = ["height","top","middle","bottom"];
  const factors = {mm:1, cm:10, in:25.4};
  const limits = Object.fromEntries(numeric.map(id => [id, {min:Number($(id).min), max:Number($(id).max)}]));
  // Dimension fields accept text such as "12in" or "1 1/2 in", so they cannot be type=number.
  const measureInputs = new Set();
  for(const id of [...dimensions.filter(key=>$(key).type==="number"),...sliderDimensions.map(key=>key+"Input"),"supportForkDiameter"]) {
    const el=$(id); el.type="text"; el.inputMode="decimal"; el.autocomplete="off"; el.spellcheck=false; measureInputs.add(el);
  }
  const unitNames = {mm:"mm",millimeter:"mm",millimeters:"mm",millimetre:"mm",millimetres:"mm",cm:"cm",centimeter:"cm",centimeters:"cm",centimetre:"cm",centimetres:"cm",
    m:"m",meter:"m",meters:"m",metre:"m",metres:"m",in:"in",inch:"in",inches:"in","\"":"in","″":"in","”":"in",ft:"ft",foot:"ft",feet:"ft","'":"ft","′":"ft"};
  const unitMm = {mm:1,cm:10,m:1000,in:25.4,ft:304.8};
  function parseMeasure(text) {
    const match=/^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:\s+(\d+)\/(\d+)|\/(\d+))?\s*([a-z"'″′”]*)$/i.exec(String(text).trim().replace(/,/g,"."));
    if(!match) return null;
    const unit=match[6]?unitNames[match[6].toLowerCase()]:null;
    if(match[6] && !unit) return null;
    let value=Number(match[2]);
    if(match[4]!==undefined) { if(!Number(match[4])) return null; value+=Number(match[3])/Number(match[4]); }
    else if(match[5]!==undefined) { if(!Number(match[5])) return null; value/=Number(match[5]); }
    return {value:(match[1]==="-"?-value:value),unit};
  }
  const checks = ["stagger","showRunners","lockProportions","extraRing","weavingSupports","autoRowRings","numberedPanels"];
  const storageKey = "basket-studio-v1";
  let state = structuredClone(defaults), yaw = .42, pitch = .42, roll = 0, zoom = 1, panX = 0, panY = 0;
  let drawing = false, placingHoles = false, draft = [], dragPoint = -1, dragHole = -1, selectedHole = -1, previousPoints = null, pointerMoved = false, contextId = "", holeUndo = null;
  let noticeTimer;

  function notice(message) {
    $("notice").textContent = message;
    $("notice").classList.add("visible");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => $("notice").classList.remove("visible"), 3000);
  }
  const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const onSegment = (a,b,p) => Math.abs(cross(a,b,p)) < 1e-8 && p[0] >= Math.min(a[0],b[0])-1e-8 && p[0] <= Math.max(a[0],b[0])+1e-8 && p[1] >= Math.min(a[1],b[1])-1e-8 && p[1] <= Math.max(a[1],b[1])+1e-8;
  const segmentsIntersect = (a,b,c,d) => {
    const x = cross(a,b,c), y = cross(a,b,d), z = cross(c,d,a), w = cross(c,d,b);
    return (x*y < 0 && z*w < 0) || onSegment(a,b,c) || onSegment(a,b,d) || onSegment(c,d,a) || onSegment(c,d,b);
  };
  function validPolygon(points) {
    if (!Array.isArray(points) || points.length < 3 || points.length > 40 ||
        points.some(p => !Array.isArray(p) || p.length !== 2 || p.some(v => typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1))) return false;
    let area = 0;
    for (let i=0; i<points.length; i++) {
      const a=points[i], b=points[(i+1)%points.length];
      if (Math.hypot(a[0]-b[0],a[1]-b[1]) < .01) return false;
      area += a[0]*b[1]-b[0]*a[1];
      for (let j=i+1; j<points.length; j++) {
        if (j === i+1 || (i === 0 && j === points.length-1)) continue;
        if (segmentsIntersect(a,b,points[j],points[(j+1)%points.length])) return false;
      }
    }
    return Math.abs(area) > .02;
  }
  function validate(candidate) {
    if (!candidate || typeof candidate !== "object" || !Object.hasOwn(presets,candidate.preset) ||
        !(candidate.shape === "custom" || Object.hasOwn(shapes,candidate.shape)) || !validPolygon(candidate.points) ||
        !Object.hasOwn(factors,candidate.units) || !["polygon","circle"].includes(candidate.topRing) || !["polygon","circle"].includes(candidate.bottomRing) || !["polygon","circle"].includes(candidate.extraRingShape) || !["polygon","circle"].includes(candidate.rowRingShape) ||
        !Array.isArray(candidate.holes) || candidate.holes.length > 40 ||
        candidate.holes.some(p=>!Array.isArray(p) || p.length!==2 || p.some(v=>typeof v!=="number" || !Number.isFinite(v) || v<0 || v>1))) return false;
    for (const id of numeric) {
      const value = candidate[id], bounds=limits[id];
      if (typeof value !== "number" || !Number.isFinite(value) || (!dimensions.includes(id) && !Number.isInteger(value)) || value < bounds.min-1e-8 || value > bounds.max+1e-8) return false;
    }
    const validGap=key=>typeof key==="string" && /^gap:[1-9]$/.test(key);
    const validSupport=key=>validGap(key) || (typeof key==="string" && /^row:(?:[1-9]|10):[1-3]:[2-4]$/.test(key) && Number(key.split(":")[2])<Number(key.split(":")[3]));
    return checks.every(id => typeof candidate[id] === "boolean") &&
      Array.isArray(candidate.disabledRowRings) && candidate.disabledRowRings.length<=9 && candidate.disabledRowRings.every(validGap) &&
      Array.isArray(candidate.disabledSupports) && candidate.disabledSupports.length<=69 && candidate.disabledSupports.every(validSupport) &&
      Array.isArray(candidate.disabledExtraHoleRings) && candidate.disabledExtraHoleRings.length<=12 &&
      candidate.disabledExtraHoleRings.every(key=>["top","bottom","intermediate"].includes(key) || validGap(key));
  }
  function migrate(candidate) {
    if (!candidate || typeof candidate !== "object") return candidate;
    const hadSupports=candidate.weavingSupports !== undefined;
    for (const id of ["cornerRadius","holeDiameter","holes","topRing","bottomRing","units","bedWidth","bedHeight","bedSpacing","lockProportions","numberedPanels"])
      if (candidate[id] === undefined) candidate[id]=structuredClone(defaults[id]);
    if(candidate.layoutSpacingVersion===undefined && candidate.bedSpacing===5) candidate.bedSpacing=1;
    if(candidate.bedSpacing<1) candidate.bedSpacing=1;
    candidate.layoutSpacingVersion=1;
    if (candidate.ringHoleDiameter === undefined) candidate.ringHoleDiameter=candidate.holeDiameter;
    if (candidate.ringExtraHoles === undefined) candidate.ringExtraHoles=defaults.ringExtraHoles;
    if (candidate.ringHoleSpacing === undefined) candidate.ringHoleSpacing=defaults.ringHoleSpacing;
    for (const id of ["disabledRowRings","disabledSupports","disabledExtraHoleRings"])
      if (candidate[id] === undefined) candidate[id]=[];
    for (const id of ["extraRing","extraRingShape","extraRingPosition","weavingSupports","supportHoleDiameter","supportHubDiameter","supportClearance","supportExtras","autoRowRings","rowRingShape"])
      if (candidate[id] === undefined) candidate[id]=defaults[id];
    const legacyNotch=(candidate.ropeWidth+candidate.supportClearance)/2/Math.cos(Math.PI/32);
    const legacyWeb=Math.max(candidate.thickness,candidate.ropeWidth*.25);
    const legacySupport={supportSpokeWidth:2*(legacyNotch+legacyWeb),supportProngWidth:legacyWeb,supportForkLength:legacyNotch*.5};
    for (const id of ["supportSpokeWidth","supportProngWidth","supportForkLength"])
      if (candidate[id] === undefined) candidate[id]=hadSupports?legacySupport[id]:defaults[id];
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
      if(isDimension && el.type!=="range") {
        const label=el.closest("label").querySelector("small");
        label.textContent=id==="cornerRadius" ? `${state.units} · 0 = sharp` : ["supportHubDiameter","ringHoleSpacing"].includes(id) ? `${state.units} · 0 = automatic` : state.units;
      }
    }
    for (const id of checks) $(id).checked = state[id];
    $("preset").value = state.preset;
    $("shape").value = state.shape;
    $("units").value=state.units; $("exportUnits").value=state.units; $("topRing").value=state.topRing; $("bottomRing").value=state.bottomRing; $("extraRingShape").value=state.extraRingShape; $("rowRingShape").value=state.rowRingShape;
    $("extraRingShape").disabled=!state.extraRing; $("extraRingPosition").disabled=!state.extraRing;
    $("rowRingShape").disabled=!state.autoRowRings;
    syncPositionChoices("rowRingChoices",rowRingOptions(),state.disabledRowRings,!state.autoRowRings);
    syncPositionChoices("supportChoices",supportOptions(),state.disabledSupports,!state.weavingSupports);
    syncPositionChoices("ringHoleChoices",ringSpecs(),state.disabledExtraHoleRings,false);
    const holeRings=ringSpecs();
    $("ringHolePreviewNote").textContent=holeRings.some(ring=>!ringHolePattern(ring))
      ? "A ring hole pattern does not fit. Extra holes on that ring are hidden until the count or spacing is adjusted."
      : holeRings.some(ring=>ring.extraCount*state.sides>512)
        ? "Large hole patterns are simplified in the preview; all selected holes remain in exports." : "";
    for(const id of ["supportHoleDiameter","supportHubDiameter","supportClearance","supportExtras","supportSpokeWidth","supportProngWidth","supportForkLength","supportForkDiameter"]) $(id).disabled=!state.weavingSupports;
    const forkDiameter=$("supportForkDiameter"), unitFactor=factors[state.units];
    forkDiameter.min=state.ropeWidth/unitFactor; forkDiameter.max=(state.ropeWidth+limits.supportClearance.max)/unitFactor;
    if(forkDiameter!==editingInput) forkDiameter.value=displayDimension(state.ropeWidth+state.supportClearance);
    forkDiameter.closest("label").querySelector("small").textContent=state.units;
    $("unitLabel").textContent="ALL DIMENSIONS IN "+state.units.toUpperCase();
    for (const id of sliderDimensions) {
      const el=$(id+"Input");
      el.min=limits[id].min/factors[state.units];el.max=limits[id].max/factors[state.units];
      if(el!==editingInput) el.value=displayDimension(state[id]);
      el.nextElementSibling.textContent=state.units;
    }
    const pieces = state.sides*state.rows*state.layers;
    $("panelBendNote").textContent=Array.from({length:state.rows},(_,i)=>flatPanel(i)).some(panel=>panel.bridgesBend)
      ? "A flat panel bridges the profile bend between its row edges; it may not follow the frame at the midpoint." : "";
    $("frameSummary").textContent = state.sides+" sides · "+state.rows+" rows";
    $("panelSummary").textContent = pieces+" pieces";
    $("detailHeight").textContent = dimensionText(state.height);
    $("detailTop").textContent = "Ø "+dimensionText(state.top);
    $("detailBottom").textContent = "Ø "+dimensionText(state.bottom);
    $("detailSides").textContent = state.sides;
    $("detailPanels").textContent = pieces;
    $("detailThickness").textContent = dimensionText(state.thickness*state.layers);
    $("detailRunners").textContent = String(state.sides).padStart(2,"0");
    $("detailRings").textContent = String(ringSpecs().length).padStart(2,"0");
    $("detailSupports").textContent = String(supportPositions().length).padStart(2,"0");
    $("ringDescription").textContent = state.autoRowRings && state.rows>1
      ? (state.extraRing?"Openings, row gaps + intermediate":"Openings + row-gap rings")
      : (state.extraRing?"Openings + intermediate ring":"One at each opening");
    $("partPanels").textContent = String(pieces).padStart(2,"0");
    const expanded=Array.from({length:Math.max(0,state.rows-1)},(_,i)=>effectiveRowGap(i+1))
      .some(gap=>gap>state.rowGap+1e-6);
    $("stackedGapNote").textContent=expanded
      ? `Gaps with a stacked ring and support expand to ${dimensionText(2*state.thickness)}.` : "";
    const collisions = panelCollisions();
    $("frameCollisionWarning").textContent=collisions.rings.size ? "A frame ring intersects a panel. It is hidden from the preview; move it into a row gap or increase the gap." : "";
    $("supportCollisionWarning").textContent=collisions.supports.size ? "A weaving support intersects a panel. It is hidden from the preview; reduce extra supports or increase the panel gap or row gap." : "";
    $("supportRingCollisionWarning").textContent=collisions.ringSupports.size ? "A weaving support overlaps a frame ring. It is hidden from the preview; adjust or disable one of the positions." : "";
    const warnings = exportWarnings(collisions);
    $("exportWarning").textContent = warnings.length ? warnings.join(" ") : "No kerf allowance or material checks. Test the scale, hole positions and fit before cutting.";
    renderSketch();
    renderExportDims();
    if($("specOverview").open) renderSpecOverview();
    sceneDirty=true;
    renderModel();
  }
  function update(editingInput=null) { sync(editingInput); persist(); }
  function syncPositionChoices(id,options,disabled,unavailable) {
    const container=$(id), signature=options.map(option=>option.key).join(",");
    if(container.dataset.signature!==signature) {
      container.replaceChildren();
      container.dataset.signature=signature;
      if(!options.length) {
        const message=document.createElement("p");
        message.className="helper";
        message.textContent="No positions available with the current row settings.";
        container.appendChild(message);
      }
      for(const option of options) {
        const label=document.createElement("label"), input=document.createElement("input"), text=document.createElement("span");
        label.className="toggle"; input.type="checkbox"; input.dataset.position=option.key;
        text.textContent=option.label;
        label.append(input,text); container.appendChild(label);
      }
    }
    for(const input of container.querySelectorAll("input")) {
      input.checked=!disabled.includes(input.dataset.position);
      input.disabled=unavailable;
    }
  }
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

  function measureValue(el,lo,hi) {
    const parsed=parseMeasure(el.value);
    if(!parsed) { el.setCustomValidity("Enter a number, optionally with a unit such as 12in or 30cm."); return null; }
    const mm=Number((parsed.value*unitMm[parsed.unit||state.units]).toPrecision(12));
    if(!(mm>=lo-1e-8 && mm<=hi+1e-8)) {
      el.setCustomValidity(`Enter a value between ${displayDimension(lo)} and ${displayDimension(hi)} ${state.units}.`);
      return null;
    }
    return mm;
  }
  // Rewrites a typed value such as "12in" in the current units once editing finishes.
  function normalizeMeasure(el,mm) {
    const parsed=parseMeasure(el.value), shown=displayDimension(mm);
    if(parsed && parsed.unit && parsed.unit!==state.units) notice(`Converted ${el.value.trim()} to ${shown} ${state.units}.`);
    el.value=shown;
  }
  function bindNumeric(el,id) {
    const measure=measureInputs.has(el);
    el.addEventListener("input", () => {
      el.setCustomValidity("");
      let value=null;
      if(el.value.trim()) {
        if(measure) value=measureValue(el,limits[id].min,limits[id].max);
        else if(el.validity.valid) value=Number(el.value)*(dimensions.includes(id)?factors[state.units]:1);
      }
      el.setAttribute("aria-invalid",value===null?"true":"false");
      if(value===null) return;
      if(state.lockProportions && sliderDimensions.includes(id)) {
        const ratio=value/state[id];
        const next=Object.fromEntries(sliderDimensions.map(key=>[key,key===id?value:state[key]*ratio]));
        if(sliderDimensions.some(key=>next[key]<limits[key].min-1e-8 || next[key]>limits[key].max+1e-8)) {
          const message="Locked proportions would exceed a basket dimension limit. Use a smaller change or unlock proportions.";
          if(el.type==="range") {el.value=displayDimension(state[id]);notice(message);}
          else {el.setCustomValidity(message);el.setAttribute("aria-invalid","true");}
          return;
        }
        Object.assign(state,next);
      } else state[id]=value;
      update(el);
    });
    el.addEventListener("change", () => {
      if (!el.value.trim() || !el.validity.valid) {
        const range=measure?`${displayDimension(limits[id].min)} and ${displayDimension(limits[id].max)} ${state.units}`:`${el.min} and ${el.max}`;
        notice(el.validity.customError?el.validationMessage:"Enter a value between "+range+".");
        el.setCustomValidity("");el.value = dimensions.includes(id)?displayDimension(state[id]):state[id];
        el.setAttribute("aria-invalid","false");
      } else if(measure) normalizeMeasure(el,state[id]);
    });
    if(measure) el.addEventListener("keydown",event=>{
      const direction={ArrowUp:1,ArrowDown:-1}[event.key];
      if(!direction || event.ctrlKey || event.metaKey) return;
      const parsed=parseMeasure(el.value);
      if(!parsed) return;
      event.preventDefault();
      const step=(event.shiftKey?10:event.altKey?.1:1)*(state.units==="in"?.1:1);
      const current=parsed.value*unitMm[parsed.unit||state.units]/factors[state.units];
      el.value=String(Number((current+direction*step).toPrecision(12)));
      el.dispatchEvent(new Event("input",{bubbles:true}));
      if(el.validity.valid) normalizeMeasure(el,state[id]);
    });
  }
  for (const id of numeric) bindNumeric($(id),id);
  function forkRange() { return [state.ropeWidth,state.ropeWidth+limits.supportClearance.max]; }
  $("supportForkDiameter").addEventListener("input",event=>{
    const el=event.target;
    el.setCustomValidity("");
    const mm=el.value.trim()?measureValue(el,...forkRange()):null;
    el.setAttribute("aria-invalid",mm===null?"true":"false");
    if(mm===null) return;
    state.supportClearance=Math.max(0,mm-state.ropeWidth);
    update(el);
  });
  $("supportForkDiameter").addEventListener("change",event=>{
    const el=event.target;
    if(!el.value.trim() || !el.validity.valid) {
      const [lo,hi]=forkRange();
      notice(`Enter a fork opening between ${displayDimension(lo)} and ${displayDimension(hi)} ${state.units}; it cannot be smaller than the runner rope.`);
      el.setCustomValidity("");el.setAttribute("aria-invalid","false");
      el.value=displayDimension(state.ropeWidth+state.supportClearance);
    } else normalizeMeasure(el,state.ropeWidth+state.supportClearance);
  });  for (const id of sliderDimensions) bindNumeric($(id+"Input"),id);
  $("units").addEventListener("change",()=>{state.units=$("units").value;update();});
  $("exportUnits").addEventListener("change",()=>{state.units=$("exportUnits").value;update();});
  $("exportScale").addEventListener("input",()=>{renderExportDims();if($("specOverview").open) renderSpecOverview();});
  for(const id of ["topRing","bottomRing","extraRingShape","rowRingShape"]) $(id).addEventListener("change",()=>{state[id]=$(id).value;update();});
  for (const id of checks) $(id).addEventListener("change", () => { state[id] = $(id).checked; update(); });
  for(const [container,id] of [["rowRingChoices","disabledRowRings"],["supportChoices","disabledSupports"],["ringHoleChoices","disabledExtraHoleRings"]]) {
    $(container).addEventListener("change",event=>{
      const input=event.target;
      if(!(input instanceof HTMLInputElement) || !input.dataset.position) return;
      state[id]=state[id].filter(key=>key!==input.dataset.position);
      if(!input.checked) state[id].push(input.dataset.position);
      update();
    });
  }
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
  function resetCamera() { yaw=.42; pitch=.42; roll=0; zoom=1; panX=0; panY=0; }
  $("reset").addEventListener("click", () => { state = structuredClone(defaults); drawing = false; placingHoles=false; selectedHole=-1; holeUndo=null; resetCamera(); update(); notice("Design reset."); });
  $("resetView").addEventListener("click", () => { resetCamera(); renderModel(); });
  for(const heading of document.querySelectorAll(".control-section > .section-heading")) {
    heading.tabIndex=0; heading.setAttribute("role","button");
    const toggle=()=>{const collapsed=heading.parentElement.classList.toggle("collapsed");heading.setAttribute("aria-expanded",String(!collapsed));};
    heading.setAttribute("aria-expanded","true");
    heading.addEventListener("click",toggle);
    heading.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();toggle();}});
  }
  $("frontView").addEventListener("click", () => { pitch=0; roll=0; renderModel(); });
  $("topView").addEventListener("click", () => { pitch=Math.PI/2; roll=0; renderModel(); });
  $("bottomView").addEventListener("click", () => { pitch=-Math.PI/2; roll=0; renderModel(); });
  function setExploded(on) {
    exploded=on;sceneDirty=true;
    $("explodedView").setAttribute("aria-pressed",String(on));
  }
  $("explodedView").addEventListener("click", () => {
    const on=!exploded;
    setExploded(on);
    if(on) {yaw=.62;pitch=.2;roll=0;zoom=1;panX=0;panY=0;}
    renderModel();
  });
  $("threeQuarterView").addEventListener("click", () => { setExploded(false); yaw=.62; pitch=.35; roll=0; zoom=1; panX=0; panY=0; renderModel(); });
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

  function rowRingOptions() {
    return Array.from({length:state.rows-1},(_,i)=>({
      key:`gap:${i+1}`,t:(i+1)/state.rows,label:`Between rows ${i+1} and ${i+2}`
    }));
  }
  function supportOptions() {
    const options=[], divisions=state.supportExtras+1;
    for(let row=1;row<=state.rows;row++) {
      for(let extra=1;extra<divisions;extra++)
        options.push({key:`row:${row}:${extra}:${divisions}`,t:(row-1+extra/divisions)/state.rows,label:`Row ${row}: extra ${extra} of ${divisions-1}`});
      if(row<state.rows) options.push({key:`gap:${row}`,t:row/state.rows,label:`Between rows ${row} and ${row+1}`});
    }
    return options;
  }
  function baseRingSpecs() {
    const rings=[{key:"top",label:"Top ring",t:0,shape:state.topRing},{key:"bottom",label:"Bottom ring",t:1,shape:state.bottomRing}];
    if(state.autoRowRings) for(const option of rowRingOptions())
      if(!state.disabledRowRings.includes(option.key)) rings.push({...option,shape:state.rowRingShape});
    if(state.extraRing) rings.push({key:"intermediate",label:"Intermediate ring",t:state.extraRingPosition/100,shape:state.extraRingShape});
    return rings;
  }
  function selectedSupportOptions() {
    return state.weavingSupports ? supportOptions().filter(option=>!state.disabledSupports.includes(option.key)) : [];
  }
  function stackedAt(t) {
    const same=other=>Math.abs(t-other)*state.height<=1e-6;
    return baseRingSpecs().some(ring=>same(ring.t)) && selectedSupportOptions().some(support=>same(support.t));
  }
  function effectiveRowGap(boundary) {
    return boundary>0 && boundary<state.rows && stackedAt(boundary/state.rows)
      ? Math.max(state.rowGap,2*state.thickness) : state.rowGap;
  }
  function ringSpecs() {
    const rings=baseRingSpecs().map(ring=>({...ring,t:ring.t-(stackedAt(ring.t)?state.thickness/(2*state.height):0)}));
    return rings.map(ring=>({...ring,diameter:2*radius(ring.t),extraCount:state.disabledExtraHoleRings.includes(ring.key)?0:state.ringExtraHoles}));
  }
  function supportPositions() {
    return selectedSupportOptions().map(option=>option.t+(stackedAt(option.t)?state.thickness/(2*state.height):0));
  }
  function exportWarnings(collisions=panelCollisions()) {
    const warnings=[];
    if (state.stagger) warnings.push("Staggered panels cross frame corners. Turn staggering off to export flat panels.");
    if (Array.from({length:state.rows+1},(_,boundary)=>effectiveRowGap(boundary)).some(gap=>gap>=state.height/state.rows*.9) ||
        state.gap >= 1.8*Math.min(state.top,state.middle,state.bottom)*Math.sin(Math.PI/state.sides)/2)
      warnings.push("The gap needed for the panels, rings and supports is too large for a panel row. Reduce the gap or material thickness, increase the height, or disable a ring or support before exporting.");
    if (ringSpecs().some(ring => state.ringWidth >= ring.diameter*(ring.shape==="circle"?1:Math.cos(Math.PI/state.sides))))
      warnings.push("The ring width would close an opening. Reduce ring width before exporting.");
    if (state.extraRing && Math.min(state.extraRingPosition,100-state.extraRingPosition)*state.height/100<=state.thickness+1e-6)
      warnings.push("The intermediate ring touches an end ring. Move it farther from the opening or reduce material thickness before exporting.");
    if (state.autoRowRings && rowRingOptions().some(option=>!state.disabledRowRings.includes(option.key) &&
      state.thickness>Math.min(effectiveRowGap(Number(option.key.slice(4))),state.height/state.rows*.9)+1e-6))
      warnings.push("Row-gap rings are thicker than the space between panel rows. Increase the row gap or reduce material thickness before exporting.");
    if (state.autoRowRings && state.rows>1 && ringSpecs().some((ring,i,rings)=>
      rings.slice(0,i).some(other=>Math.abs(ring.t-other.t)*state.height<=state.thickness+1e-6)))
      warnings.push("Frame rings touch or overlap. Move or disable the intermediate ring, reduce material thickness, or adjust the basket height or rows.");
    if (collisions.rings.size)
      warnings.push("A frame ring intersects a panel. Move it into a row gap, increase the row gap, or reduce material thickness before exporting.");
    if (collisions.supports.size)
      warnings.push("A weaving support intersects a panel. Reduce extra supports, increase the panel gap or row gap, or adjust the fork dimensions before exporting.");
    if (collisions.ringSupports.size)
      warnings.push("A weaving support overlaps a frame ring. Move or disable one of the pieces, or reduce material thickness before exporting.");
    if (state.ringHoleDiameter >= state.ringWidth-1e-6)
      warnings.push("Ring holes touch or cross the ring edges. Increase ring width or reduce the ring hole diameter before exporting.");
    if (ringSpecs().some(ring=>!ringHolePattern(ring)))
      warnings.push("Ring holes touch or overlap, or extra hole spacing extends beyond a bay. Adjust the spacing, reduce the hole diameter or count, deselect a ring, or enlarge the rings before exporting.");
    if (state.holes.length && Array.from({length:state.rows},(_,i)=>flatPanel(i)).some(panel=>!holesFit(panel)))
      warnings.push("A hole crosses a panel edge or another hole in at least one row. Move it or reduce its diameter before exporting.");
    if (supportPositions().some(t=>!supportOutline(radius(t))))
      warnings.push("A weaving support does not fit its center hole and rope forks. Reduce the center reinforcement or hole, spoke or prong width, rope thickness, fork clearance or material thickness, or enlarge the basket.");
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
    const inset=boundary=>Math.min(effectiveRowGap(boundary)/2,state.height/state.rows*.45)/state.height;
    const t0=row/state.rows+inset(row), t1=(row+1)/state.rows-inset(row+1);
    const mid=(t0+t1)/2;
    const r0=radius(t0), r1=radius(t1);
    const bridgesBend=Math.abs(state.top+state.bottom-2*state.middle)>1e-8 && t0<.5 && t1>.5;
    const slope=bridgesBend ? (r1-r0)/(t1-t0) : mid<=.5 ? state.middle-state.top : state.bottom-state.middle;
    const slantPerT=Math.hypot(state.height,slope*Math.cos(Math.PI/state.sides));
    const panel={t0,t1,r0,r1,slantPerT,bridgesBend};
    function mapPoint([u,v]) {
      const t=t0+(t1-t0)*v, width=2*panelRadius(panel,t)*Math.sin(Math.PI/state.sides);
      return [(u-.5)*Math.max(width-state.gap,width*.1),(t-t0)*slantPerT];
    }
    return {...panel,points:roundCorners(state.points.map(mapPoint),state.cornerRadius),holes:state.holes.map(mapPoint)};
  }
  function panelRadius(panel,t) {
    return panel.bridgesBend ? panel.r0+(panel.r1-panel.r0)*(t-panel.t0)/(panel.t1-panel.t0) : radius(t);
  }
  function holesFit(panel,r=state.holeDiameter/2) {
    const points=panel.points;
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
  function ringHolePattern(ring) {
    const count=ring.extraCount, {diameter,shape}=ring;
    let step=1/(count+1);
    if(count>1 && state.ringHoleSpacing) {
      if(shape==="circle") {
        if(state.ringHoleSpacing>=diameter) return null;
        step=2*Math.asin(state.ringHoleSpacing/diameter)/(2*Math.PI/state.sides);
      } else step=state.ringHoleSpacing/(diameter*Math.sin(Math.PI/state.sides));
    }
    const first=count ? .5-(count-1)*step/2 : 1;
    const last=count ? 1-first : 0;
    if(count && (first<=0 || last>=1)) return null;
    const near=(a,b)=>{
      const p=ringCenter(diameter,shape,0,a), q=ringCenter(diameter,shape,0,b);
      return Math.hypot(p[0]-q[0],p[1]-q[1])<=state.ringHoleDiameter+1e-6;
    };
    if(!count ? near(0,1) : near(0,first) || near(last,1) || (count>1 && near(first,first+step))) return null;
    return {count,first,step};
  }
  function ringHoleFractions(pattern) {
    return Array.from({length:pattern.count},(_,i)=>pattern.first+i*pattern.step);
  }
  function ringHoleCenters(ring) {
    const pattern=ringHolePattern(ring), fractions=[0,...ringHoleFractions(pattern)];
    return Array.from({length:state.sides},(_,side)=>fractions.map(fraction=>
      ringCenter(ring.diameter,ring.shape,side,fraction))).flat();
  }
  function supportHubRadius() {
    const web=Math.max(state.thickness,state.ropeWidth*.25);
    return Math.max(state.supportHubDiameter/2,state.supportHoleDiameter/2+web,
      state.supportSpokeWidth/2/Math.sin(Math.PI/state.sides)*1.1);
  }
  function supportOutline(runnerRadius) {
    const notch=(state.ropeWidth+state.supportClearance)/2/Math.cos(Math.PI/32);
    const web=Math.max(state.thickness,state.ropeWidth*.25);
    const spokeHalf=state.supportSpokeWidth/2, forkHalf=notch+state.supportProngWidth;
    const hubRadius=supportHubRadius();
    const tip=runnerRadius+state.supportForkLength;
    if(runnerRadius-notch<=hubRadius+web || forkHalf>=tip*Math.tan(Math.PI/state.sides)-1e-6) return null;
    const rootX=Math.sqrt(hubRadius*hubRadius-spokeHalf*spokeHalf), alpha=Math.asin(spokeHalf/hubRadius);
    const points=[], step=2*Math.PI/state.sides;
    for(let i=0;i<state.sides;i++) {
      const angle=i*step-Math.PI/2, c=Math.cos(angle), s=Math.sin(angle);
      const add=(x,y)=>points.push([x*c-y*s,x*s+y*c]);
      add(rootX,-spokeHalf);
      add(tip,-forkHalf);
      add(tip,-notch);
      for(let j=0;j<=16;j++) {
        const a=-Math.PI/2+Math.PI*j/16;
        add(runnerRadius-notch*Math.cos(a),notch*Math.sin(a));
      }
      add(tip,notch);
      add(tip,forkHalf);
      add(rootX,spokeHalf);
      for(let j=1;j<8;j++) {
        const a=alpha+(step-2*alpha)*j/8;
        add(hubRadius*Math.cos(a),hubRadius*Math.sin(a));
      }
    }
    return holesFit({points,holes:[[0,0]]},state.supportHoleDiameter/2)?points:null;
  }
  function pointInPolygon(point,polygon) {
    let inside=false;
    for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
      const a=polygon[j], b=polygon[i];
      if(onSegment(a,b,point)) return true;
      if((a[1]>point[1])!==(b[1]>point[1]) &&
        point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
    }
    return inside;
  }
  function polygonsOverlap(a,b) {
    if(a.some(p=>pointInPolygon(p,b)) || b.some(p=>pointInPolygon(p,a))) return true;
    return a.some((p,i)=>b.some((q,j)=>segmentsIntersect(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));
  }
  function convexHull(points) {
    const sorted=points.slice().sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
    const half=ordered=>{
      const result=[];
      for(const p of ordered) {
        while(result.length>=2 && cross(result[result.length-2],result[result.length-1],p)<=0) result.pop();
        result.push(p);
      }
      return result;
    };
    const lower=half(sorted), upper=half(sorted.slice().reverse());
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }
  function clipPanelHeight(points,bound,keepAbove) {
    const result=[];
    for(let i=0;i<points.length;i++) {
      const a=points[i], b=points[(i+1)%points.length];
      const aInside=keepAbove ? a[1]>=bound : a[1]<=bound;
      const bInside=keepAbove ? b[1]>=bound : b[1]<=bound;
      if(aInside) result.push(a);
      if(aInside!==bInside) {
        const f=(bound-a[1])/(b[1]-a[1]);
        result.push([a[0]+(b[0]-a[0])*f,bound]);
      }
    }
    return result;
  }
  function panelSlices(t) {
    const half=state.thickness/(2*state.height), slices=[];
    for(let row=0;row<state.rows;row++) {
      const panel=flatPanel(row);
      const points=panel.points.map(([x,y])=>[x,panel.t0+y/panel.slantPerT]);
      const min=Math.max(t-half,Math.min(...points.map(p=>p[1])));
      const max=Math.min(t+half,Math.max(...points.map(p=>p[1])));
      if(max-min<=1e-9) continue;
      if(state.stagger && row%2) return null;
      for(const [low,high] of [[min,Math.min(max,.5)],[Math.max(min,.5),max]]) {
        if(high-low<=1e-9) continue;
        const clipped=clipPanelHeight(clipPanelHeight(points,low,true),high,false);
        const projection=[];
        for(const [x,at] of clipped) {
          const r=panelRadius(panel,at), chord=2*r*Math.sin(Math.PI/state.sides), u=.5+x/chord;
          for(const offset of [0,state.thickness*state.layers]) {
            const p=surface(0,u,at,offset,r);
            projection.push([p[0],p[2]]);
          }
        }
        if(projection.length) slices.push(convexHull(projection));
      }
    }
    return slices;
  }
  function panelCollisions() {
    const rings=new Set(), supports=new Set(), ringSupports=new Set();
    for(const ring of ringSpecs()) {
      const slices=panelSlices(ring.t);
      if(slices===null) { rings.add(ring.t); continue; }
      if(!slices.length) continue;
      const count=ring.shape==="circle"?96:state.sides;
      const delta=state.ringWidth/(2*(ring.shape==="circle"?1:Math.cos(Math.PI/state.sides)));
      const outerRadius=(radius(ring.t)+delta)/(ring.shape==="circle"?Math.cos(Math.PI/count):1);
      const innerRadius=Math.max(0,radius(ring.t)-delta);
      const polygon=r=>Array.from({length:count},(_,i)=>[r*Math.sin(2*Math.PI*i/count),r*Math.cos(2*Math.PI*i/count)]);
      const outer=polygon(outerRadius), inner=polygon(innerRadius);
      if(slices.some(slice=>polygonsOverlap(slice,outer) &&
        !slice.every(p=>pointInPolygon(p,inner) && !inner.some((a,i)=>onSegment(a,inner[(i+1)%inner.length],p)))))
        rings.add(ring.t);
    }
    for(const t of supportPositions()) {
      if(ringSpecs().some(ring=>Math.abs(ring.t-t)*state.height<state.thickness-1e-6))
        ringSupports.add(t);
      const outline=supportOutline(radius(t));
      if(!outline) continue;
      const slices=panelSlices(t);
      const footprint=outline.map(([x,y])=>[x,-y]);
      if(slices===null || slices.some(slice=>polygonsOverlap(slice,footprint)))
        supports.add(t);
    }
    return {rings,supports,ringSupports};
  }
  function panelRowLabel(panel,row) {
    const points=panel.points, xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
    const minX=Math.min(...xs), maxX=Math.max(...xs), minY=Math.min(...ys), maxY=Math.max(...ys);
    let best=null;
    function consider(x,y) {
      if(!pointInPolygon([x,y],points)) return;
      let clearance=Infinity;
      for(let i=0;i<points.length;i++) {
        const a=points[i], b=points[(i+1)%points.length], dx=b[0]-a[0], dy=b[1]-a[1], len2=dx*dx+dy*dy;
        const t=len2?Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/len2)):0;
        clearance=Math.min(clearance,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy));
      }
      for(const [hx,hy] of panel.holes)
        clearance=Math.min(clearance,Math.hypot(x-hx,y-hy)-state.holeDiameter/2);
      if(clearance>0 && (!best || clearance>best.clearance)) best={x,y,clearance};
    }
    for(let i=0;i<=24;i++) for(let j=0;j<=24;j++)
      consider(minX+(maxX-minX)*i/24,minY+(maxY-minY)*j/24);
    const triangles=earcut(points.flat(),[],2);
    for(let i=0;i<triangles.length;i+=3) {
      const [a,b,c]=triangles.slice(i,i+3).map(index=>points[index]);
      const wa=Math.hypot(b[0]-c[0],b[1]-c[1]), wb=Math.hypot(c[0]-a[0],c[1]-a[1]), wc=Math.hypot(a[0]-b[0],a[1]-b[1]);
      const sum=wa+wb+wc;
      if(sum) consider((wa*a[0]+wb*b[0]+wc*c[0])/sum,(wa*a[1]+wb*b[1]+wc*c[1])/sum);
    }
    if(!best) return null;
    const text=String(row+1), extent=Math.hypot(text.length*.65/2,.65);
    const size=Math.min(10,Math.min(maxX-minX,maxY-minY)/6,best.clearance/(extent*1.5));
    return size>0 ? {x:best.x,y:best.y,size,text} : null;
  }
  function makeLayout(factor,labels=null) {
    const parts=[], spacing=state.bedSpacing+0.001;
    const apothemFactor=Math.cos(Math.PI/state.sides);
    function ring(spec) {
      const {diameter,shape}=spec;
      const holes=ringHoleCenters(spec).map(([x,y])=>({x,y:-y,r:state.ringHoleDiameter/2}));
      if(shape==="circle") return {kind:"circularRing",paths:[],circles:[{x:0,y:0,r:(diameter+state.ringWidth)/2},{x:0,y:0,r:(diameter-state.ringWidth)/2},...holes]};
      const r=diameter/2, delta=state.ringWidth/(2*apothemFactor);
      return {kind:"polygonRing",circles:holes,paths:[r+delta,r-delta].map(radius=>Array.from({length:state.sides},(_,i)=>{
        const angle=2*Math.PI*i/state.sides-Math.PI/2;
        return [radius*Math.cos(angle),radius*Math.sin(angle)];
      }))};
    }
    for(let row=0; row<state.rows; row++) {
      const panel=flatPanel(row);
      for(let i=0;i<state.sides*state.layers;i++) parts.push({kind:"panel",label:labels && labels[row],paths:[panel.points],circles:panel.holes.map(([x,y])=>({x,y,r:state.holeDiameter/2}))});
    }
    parts.push(...ringSpecs().map(ring));
    for(const t of supportPositions())
      parts.push({kind:"support",paths:[supportOutline(radius(t))],circles:[{x:0,y:0,r:state.supportHoleDiameter/2}]});
    const normalized=parts.map(part=>{
      const all=part.paths.flat().concat(part.circles.flatMap(c=>[[c.x-c.r,c.y-c.r],[c.x+c.r,c.y+c.r]]));
      const minX=Math.min(...all.map(p=>p[0])), maxX=Math.max(...all.map(p=>p[0]));
      const minY=Math.min(...all.map(p=>p[1])), maxY=Math.max(...all.map(p=>p[1]));
      const label=part.label ? {...part.label,x:(part.label.x-minX)*factor,y:(part.label.y-minY)*factor,size:part.label.size*factor} : null;
      return {kind:part.kind,label,width:(maxX-minX)*factor,height:(maxY-minY)*factor,paths:part.paths.map(path=>path.map(p=>[(p[0]-minX)*factor,(p[1]-minY)*factor])),circles:part.circles.map(c=>({x:(c.x-minX)*factor,y:(c.y-minY)*factor,r:c.r*factor}))};
    });
    const width=state.bedWidth,height=state.bedHeight;
    if(width<=2*spacing || height<=2*spacing) return null;
    function pack(order,areaWidth,areaHeight,partial=false) {
      if(areaWidth<=2*spacing || areaHeight<=2*spacing) return partial ? [] : null;
      let free=[{x:spacing,y:spacing,w:areaWidth-spacing,h:areaHeight-spacing}], placed=[];
      for(const part of order) {
        let best=null;
        for(const rect of free) for(const rotate of [false,true]) {
          const w=(rotate?part.height:part.width)+spacing, h=(rotate?part.width:part.height)+spacing;
          if(w>rect.w+1e-8 || h>rect.h+1e-8) continue;
          const short=Math.min(rect.w-w,rect.h-h), long=Math.max(rect.w-w,rect.h-h);
          if(!best || short<best.short-1e-8 || (Math.abs(short-best.short)<1e-8 && long<best.long))
            best={x:rect.x,y:rect.y,w,h,rotate,short,long};
        }
        if(!best) { if(partial) continue; return null; }
        const next=[];
        for(const rect of free) {
          if(best.x>=rect.x+rect.w || best.x+best.w<=rect.x || best.y>=rect.y+rect.h || best.y+best.h<=rect.y) {next.push(rect);continue;}
          if(best.x>rect.x) next.push({x:rect.x,y:rect.y,w:best.x-rect.x,h:rect.h});
          if(best.x+best.w<rect.x+rect.w) next.push({x:best.x+best.w,y:rect.y,w:rect.x+rect.w-best.x-best.w,h:rect.h});
          if(best.y>rect.y) next.push({x:rect.x,y:rect.y,w:rect.w,h:best.y-rect.y});
          if(best.y+best.h<rect.y+rect.h) next.push({x:rect.x,y:best.y+best.h,w:rect.w,h:rect.y+rect.h-best.y-best.h});
        }
        free=next.filter((a,i)=>!next.some((b,j)=>i!==j && a.x>=b.x-1e-8 && a.y>=b.y-1e-8 && a.x+a.w<=b.x+b.w+1e-8 && a.y+a.h<=b.y+b.h+1e-8 && (a.w*a.h<b.w*b.h-1e-8 || j<i)));
        placed.push({part,x:best.x,y:best.y,rotate:best.rotate,maxX:best.x+best.w-spacing,maxY:best.y+best.h-spacing});
      }
      return placed;
    }
    const sorts=[
      (a,b)=>Math.max(b.width,b.height)-Math.max(a.width,a.height) || b.width*b.height-a.width*a.height,
      (a,b)=>b.width*b.height-a.width*a.height || Math.max(b.width,b.height)-Math.max(a.width,a.height),
      (a,b)=>Math.min(b.width,b.height)-Math.min(a.width,a.height) || b.width*b.height-a.width*a.height
    ];
    function ringCenterPoint(part) {
      if(part.kind==="circularRing") return [part.circles[0].x,part.circles[0].y];
      return part.paths[0].reduce((sum,p)=>[sum[0]+p[0]/part.paths[0].length,sum[1]+p[1]/part.paths[0].length],[0,0]);
    }
    function outerRadius(part,center) {
      // Illustrator's cubic circles bulge slightly; STL's inner circles are inscribed polygons.
      if(part.kind==="circularRing") return part.circles[0].r*1.000273;
      return Math.max(...part.paths[0].map(p=>Math.hypot(p[0]-center[0],p[1]-center[1])));
    }
    function openingRadius(part,center) {
      if(part.kind==="circularRing") return part.circles[1].r*Math.cos(Math.PI/96);
      const points=part.paths[1];
      return Math.min(...points.map((a,i)=>{
        const b=points[(i+1)%points.length],dx=b[0]-a[0],dy=b[1]-a[1];
        return Math.abs(dx*(center[1]-a[1])-dy*(center[0]-a[0]))/Math.hypot(dx,dy);
      }));
    }
    const rings=normalized.filter(part=>part.kind==="circularRing" || part.kind==="polygonRing")
      .sort((a,b)=>outerRadius(b,ringCenterPoint(b))-outerRadius(a,ringCenterPoint(a)));
    let remaining=normalized.filter(part=>part.kind!=="circularRing" && part.kind!=="polygonRing");
    const clusters=[];
    for(const ring of rings) {
      const center=ringCenterPoint(ring), radius=outerRadius(ring,center);
      const cluster=clusters.find(item=>radius+spacing<=item.opening);
      if(cluster) {
        cluster.children.push({part:ring,x:cluster.center[0]-center[0],y:cluster.center[1]-center[1],rotate:false});
        cluster.opening=openingRadius(ring,center);
      } else {
        clusters.push({width:ring.width,height:ring.height,center,opening:openingRadius(ring,center),
          children:[{part:ring,x:0,y:0,rotate:false}]});
      }
    }
    for(const cluster of clusters) {
      const side=Math.SQRT2*(cluster.opening-spacing);
      let best=[];
      for(const sort of sorts) {
        const candidate=pack([...remaining].sort(sort),side,side,true);
        if(candidate.length>best.length) best=candidate;
      }
      const x=cluster.center[0]-side/2,y=cluster.center[1]-side/2;
      for(const placement of best)
        cluster.children.push({part:placement.part,x:x+placement.x,y:y+placement.y,rotate:placement.rotate});
      const nested=new Set(best.map(item=>item.part));
      remaining=remaining.filter(part=>!nested.has(part));
    }
    const wrap=part=>({width:part.width,height:part.height,children:[{part,x:0,y:0,rotate:false}]});
    const arrangements=[clusters.concat(remaining.map(wrap)),normalized.map(wrap)];
    let best=null;
    for(const entries of arrangements) {
      for(const sort of sorts) {
        const candidate=pack([...entries].sort(sort),width,height);
        if(!candidate) continue;
        const area=candidate.reduce((max,p)=>Math.max(max,p.maxX),0)*candidate.reduce((max,p)=>Math.max(max,p.maxY),0);
        if(!best || area<best.area) best={placements:candidate,area};
      }
      if(best) break;
    }
    if(!best) return null;
    const placed=[];
    for(const entry of best.placements) for(const child of entry.part.children) {
      const local=p=>child.rotate?[child.x+child.part.height-p[1],child.y+p[0]]:[child.x+p[0],child.y+p[1]];
      const transform=p=>{
        const [x,y]=local(p);
        return entry.rotate?[entry.x+entry.part.height-y,entry.y+x]:[entry.x+x,entry.y+y];
      };
      const part=child.part, label=part.label ? {...part.label} : null;
      if(label) [label.x,label.y]=transform([label.x,label.y]);
      placed.push({kind:part.kind,label,paths:part.paths.map(path=>path.map(transform)),
        circles:part.circles.map(c=>{const [x,y]=transform([c.x,c.y]);return {x,y,r:c.r};})});
    }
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
  function makeIllustrator(layout) {
    const pt=72/25.4, round=n=>Number(n.toFixed(4));
    const xy=([x,y])=>`${round(x*pt)} ${round((layout.height-y)*pt)}`;
    function circle(c) {
      const k=4*(Math.sqrt(2)-1)/3, x=c.x,y=c.y,r=c.r;
      const curve=(a,b,end)=>`${xy(a)} ${xy(b)} ${xy(end)} c`;
      return [
        `${xy([x+r,y])} m`,
        curve([x+r,y+k*r],[x+k*r,y+r],[x,y+r]),
        curve([x-k*r,y+r],[x-r,y+k*r],[x-r,y]),
        curve([x-r,y-k*r],[x-k*r,y-r],[x,y-r]),
        curve([x+k*r,y-r],[x+r,y-k*r],[x+r,y]),
        "s"
      ].join("\n");
    }
    const groups=layout.parts.map(part=>{
      const paths=part.paths.map(path=>path.map((point,i)=>`${xy(point)} ${i?"L":"m"}`).join("\n")+`\n${xy(path[0])} L\ns`);
      const circles=part.circles.map(circle);
      let label="";
      if(part.label) {
        const {x,y,size,text}=part.label;
        const left=x-text.length*.278*size, baseline=y+.36*size;
        label=`\n0 To\n1 0 0 1 ${xy([left,baseline])} 0 Tp\nTP\n0 Tr\n0 g\n/_Helvetica ${round(size*pt)} Tf\n(${text}) Tx\n(\\r) TX\nTO`;
      }
      return `u\n${paths.concat(circles).join("\n")}${label}\nU`;
    }).join("\n");
    const width=round(layout.width*pt),height=round(layout.height*pt);
    return `%!PS-Adobe-3.0
%%Creator: Basket Studio
%%BoundingBox: 0 0 ${Math.ceil(width)} ${Math.ceil(height)}
%%DocumentNeededResources: procset Adobe_packedarray 2.0 0
%%+ procset Adobe_cmykcolor 1.1 0
%%+ procset Adobe_cshow 1.1 0
%%+ procset Adobe_customcolor 1.0 0
%%+ procset Adobe_typography_AI3 1.0 0
%%+ procset Adobe_IllustratorA_AI3 1.0 0
%AI3_ColorUsage: Black&White
%AI5_ArtSize: ${width} ${height}
%AI5_RulerUnits: 1
%AI5_NumLayers: 1
%AI5_FileFormat 2.0
%%EndComments
%%BeginProlog
%%IncludeResource: procset Adobe_packedarray 2.0 0
Adobe_packedarray /initialize get exec
%%IncludeResource: procset Adobe_cmykcolor 1.1 0
%%IncludeResource: procset Adobe_cshow 1.1 0
%%IncludeResource: procset Adobe_customcolor 1.0 0
%%IncludeResource: procset Adobe_typography_AI3 1.0 0
%%IncludeResource: procset Adobe_IllustratorA_AI3 1.0 0
%%EndProlog
%%BeginSetup
Adobe_cmykcolor /initialize get exec
Adobe_cshow /initialize get exec
Adobe_customcolor /initialize get exec
Adobe_typography_AI3 /initialize get exec
Adobe_IllustratorA_AI3 /initialize get exec
[ TE
%AI3_BeginEncoding: _Helvetica Helvetica
[ /_Helvetica /Helvetica 0 0 1 TZ
%AI3_EndEncoding AdobeType
%%EndSetup
%AI5_BeginLayer
1 1 1 1 0 0 -1 0 0 0 Lb
(Parts) Ln
0 G
0.25 w
${groups}
LB
%AI5_EndLayer--
%%PageTrailer
%%Trailer
Adobe_IllustratorA_AI3 /terminate get exec
Adobe_typography_AI3 /terminate get exec
Adobe_customcolor /terminate get exec
Adobe_cshow /terminate get exec
Adobe_cmykcolor /terminate get exec
%%EOF
`;
  }
  function exportCut(format) {
    const scaleInput=$("exportScale");
    if (!scaleInput.value || !scaleInput.validity.valid) { notice("Enter an export scale between 10% and 500%."); return; }
    if (["bedWidth","bedHeight","bedSpacing"].some(id=>!$(id).value || !$(id).validity.valid)) { notice("Enter valid bed or sheet dimensions and spacing."); return; }
    const warnings=exportWarnings();
    if(warnings.length){ notice(warnings[0]); return; }
    const factor=Number(scaleInput.value)/100;
    let labels=null;
    if(state.numberedPanels && (format==="svg" || format==="ai")) {
      if(typeof earcut!=="function"){notice("Panel numbering is unavailable. Run npm install and reload the page.");return;}
      labels=Array.from({length:state.rows},(_,row)=>panelRowLabel(flatPanel(row),row));
      if(labels.some(label=>!label || label.size*factor<.0001)) {
        notice("Could not place a row number inside every panel. Adjust the panel shape or holes, or turn off numbering.");return;
      }
    }
    const layout=makeLayout(factor,labels);
    if(!layout){notice("Could not fit all parts with automatic nesting. Try a larger sheet, smaller scale or reduced spacing.");return;}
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
    }else if(format==="ai"){
      contents=makeIllustrator(layout);
      type="application/postscript";filename="basket-cut-layout.ai";
    }else if(format==="eps"){
      const pt=72/25.4;
      const paths=layout.paths.map(path=>path.map((p,i)=>`${round(p[0]*pt)} ${round((layout.height-p[1])*pt)} ${i?"lineto":"moveto"}`).join("\n")+"\nclosepath stroke").join("\n");
      const circles=layout.circles.map(c=>`newpath ${round(c.x*pt)} ${round((layout.height-c.y)*pt)} ${round(c.r*pt)} 0 360 arc closepath stroke`).join("\n");
      contents=`%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 ${Math.ceil(width*pt)} ${Math.ceil(height*pt)}\n%%HiResBoundingBox: 0 0 ${round(width*pt)} ${round(height*pt)}\n%%Creator: Basket Studio\n%%EndComments\n0 setgray\n0.25 setlinewidth\n${paths}\n${circles}\nshowpage\n%%EOF\n`;
      type="application/postscript"; filename="basket-cut-layout.eps";
    }else{
      const parts=layout.parts.map((part,index)=>{
        const paths=part.paths.map(path=>`<path d="${path.map((p,i)=>`${i?"L":"M"}${round(p[0])} ${round(p[1])}`).join(" ")} Z"/>`).join("\n");
        const circles=part.circles.map(c=>`<circle cx="${round(c.x)}" cy="${round(c.y)}" r="${round(c.r)}"/>`).join("\n");
        const label=part.label ? `<text class="row-label" fill="#000000" stroke="none" font-family="Helvetica, Arial, sans-serif" text-anchor="middle" x="${round(part.label.x)}" y="${round(part.label.y+part.label.size*.36)}" font-size="${round(part.label.size)}">${part.label.text}</text>\n` : "";
        return `<g id="part-${index+1}" data-kind="${part.kind}">\n${paths}\n${circles}\n${label}</g>`;
      }).join("\n");
      contents=`<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}" fill="none" stroke="#000000" stroke-width="0.1">\n${parts}\n</svg>\n`;
      type="image/svg+xml"; filename="basket-cut-layout.svg";
    }
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([contents],{type}));link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    notice("Cut layout downloaded.");
  }
  function renderExportDims() {
    const scaleInput=$("exportScale"), scale=scaleInput.value && scaleInput.validity.valid ? Number(scaleInput.value)/100 : 1;
    const fmt=value=>`${Number((value*scale/factors[state.units]).toFixed(2))} ${state.units}`;
    const box=points=>{
      const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
      return `${fmt(Math.max(...xs)-Math.min(...xs))} × ${fmt(Math.max(...ys)-Math.min(...ys))}`;
    };
    const sections=[["Assembled basket",[
      ["Height",fmt(state.height)],["Top Ø",fmt(state.top)],["Middle Ø",fmt(state.middle)],["Bottom Ø",fmt(state.bottom)]]]];
    sections.push(["Panels (width × height)",Array.from({length:state.rows},(_,row)=>[`Row ${row+1} · ${state.sides*state.layers}×`,box(flatPanel(row).points)])]);
    const delta=ring=>state.ringWidth/(ring.shape==="circle"?1:Math.cos(Math.PI/state.sides));
    sections.push(["Rings (outer Ø)",ringSpecs().map(ring=>[ring.label,fmt(ring.diameter+delta(ring))])]);
    const supports=supportPositions().map(t=>supportOutline(radius(t))).filter(Boolean);
    if(supports.length) sections.push(["Weaving supports",supports.map((outline,i)=>[`Support ${i+1}`,box(outline)])]);
    sections.push(["Cutting sheet",[["Size",`${displayDimension(state.bedWidth)} × ${displayDimension(state.bedHeight)} ${state.units}`],["Thickness",fmt(state.thickness)]]]);
    const container=$("exportDims");
    container.replaceChildren();
    for(const [title,rows] of sections) {
      const heading=document.createElement("div");
      heading.className="dim-title";heading.textContent=title.toUpperCase();
      container.appendChild(heading);
      for(const [label,value] of rows) {
        const row=document.createElement("div"), name=document.createElement("span"), amount=document.createElement("strong");
        row.className="dim-row";name.textContent=label;amount.textContent=value;
        row.append(name,amount);container.appendChild(row);
      }
    }
  }
  function renderSpecOverview() {
    const scaleInput=$("exportScale"), valid=scaleInput.value && scaleInput.validity.valid;
    const side=$("specSide"), top=$("specTop"), tables=$("specTables");
    side.replaceChildren(); top.replaceChildren(); tables.replaceChildren();
    if(!valid) {
      $("specScale").textContent="Enter a valid export scale to see the assembly dimensions.";
      $("specWarning").textContent="";
      return;
    }
    const scale=Number(scaleInput.value)/100;
    const fmt=value=>`${Number((value*scale/factors[state.units]).toFixed(4))} ${state.units}`;
    $("specScale").textContent=`Dimensions at ${scaleInput.value}% export scale · ${state.units}. Rope dimensions are scaled for reference; rope is not included in cut exports.`;
    const warnings=exportWarnings();
    $("specWarning").textContent=warnings.length ? `Design needs attention before export: ${warnings.join(" ")}` : "";
    const svgNS="http://www.w3.org/2000/svg";
    function element(parent,name,attributes,text) {
      const el=document.createElementNS(svgNS,name);
      for(const [key,value] of Object.entries(attributes)) el.setAttribute(key,String(value));
      if(text!==undefined) el.textContent=text;
      parent.appendChild(el);
      return el;
    }
    const line=(svg,x1,y1,x2,y2,cls)=>element(svg,"line",{x1,y1,x2,y2,class:cls});
    const text=(svg,x,y,value,cls="spec-label")=>element(svg,"text",{x,y,class:cls},value);
    const rings=ringSpecs(), supportOptionsSelected=selectedSupportOptions(), supports=supportPositions();
    const maxDiameter=Math.max(state.top,state.middle,state.bottom);
    const k=Math.min(240/maxDiameter,220/state.height), cx=210, y0=55;
    const x=t=>radius(t)*k, y=t=>y0+t*state.height*k;
    const profile=[0,.5,1];
    for(const sign of [-1,1]) {
      element(side,"polyline",{points:profile.map(t=>`${cx+sign*x(t)},${y(t)}`).join(" "),class:"spec-profile"});
    }
    for(let i=1;i<state.rows;i++) {
      const t=i/state.rows;
      line(side,cx-x(t),y(t),cx+x(t),y(t),"spec-boundary");
    }
    for(const ring of rings) line(side,cx-x(ring.t),y(ring.t),cx+x(ring.t),y(ring.t),"spec-ring");
    for(const t of supports) line(side,cx-x(t),y(t),cx+x(t),y(t),"spec-support");
    line(side,48,y(0),48,y(1),"spec-dimension");
    line(side,43,y(0),53,y(0),"spec-dimension"); line(side,43,y(1),53,y(1),"spec-dimension");
    text(side,8,(y(0)+y(1))/2,fmt(state.height));
    for(const [t,label] of [[0,"Top"],[.5,"Middle"],[1,"Bottom"]]) {
      const yy=y(t), d=2*radius(t);
      text(side,415,yy+4,`${label} Ø ${fmt(d)}`,"spec-label spec-right");
      line(side,cx+x(t)+3,yy,310,yy,"spec-dimension");
    }
    const maxSupport=supports.length ? Math.max(...supports.map(t=>radius(t)+state.supportForkLength)) : 0;
    const topScale=125/Math.max(maxDiameter/2,maxSupport,1);
    const tx=210, ty=168, topPoint=p=>`${tx+p[0]*topScale},${ty-p[1]*topScale}`;
    for(const ring of rings) {
      if(ring.shape==="circle") element(top,"circle",{cx:tx,cy:ty,r:ring.diameter/2*topScale,class:"spec-ring"});
      else element(top,"polygon",{points:Array.from({length:state.sides},(_,i)=>topPoint(ringCenter(ring.diameter,ring.shape,i,0))).join(" "),class:"spec-ring"});
    }
    for(const t of supports) {
      const outline=supportOutline(radius(t));
      if(outline) element(top,"polygon",{points:outline.map(p=>topPoint([p[0],-p[1]])).join(" "),class:"spec-support"});
    }
    for(let i=0;i<state.sides;i++) {
      const points=profile.map(t=>ringCenter(2*radius(t),"polygon",i,0));
      element(top,"polyline",{points:points.map(topPoint).join(" "),class:"spec-runner"});
      const p=points[0]; element(top,"circle",{cx:tx+p[0]*topScale,cy:ty-p[1]*topScale,r:3,class:"spec-runner-dot"});
    }
    text(top,210,320,`${state.sides} runners · ${Number((360/state.sides).toFixed(2))}° apart`,"spec-label spec-centered");
    function table(title,headers,rows) {
      const section=document.createElement("section"), heading=document.createElement("h3"), table=document.createElement("table");
      heading.textContent=title; section.append(heading,table);
      const head=document.createElement("thead"), hr=document.createElement("tr"), body=document.createElement("tbody");
      for(const label of headers) {const th=document.createElement("th");th.textContent=label;hr.appendChild(th);}
      head.appendChild(hr);table.append(head,body);
      for(const row of rows) {
        const tr=document.createElement("tr");
        for(const value of row) {const td=document.createElement("td");td.textContent=value;tr.appendChild(td);}
        body.appendChild(tr);
      }
      tables.appendChild(section);
    }
    table("Basket and materials",["Measurement","Value"],[
      ["Height",fmt(state.height)],["Top / middle / bottom frame vertex Ø",`${fmt(state.top)} / ${fmt(state.middle)} / ${fmt(state.bottom)}`],
      ["Panel pieces",`${state.sides*state.rows*state.layers} (${state.sides} per row × ${state.layers} layers)`],
      ["Panel layer / stack thickness",`${fmt(state.thickness)} / ${fmt(state.thickness*state.layers)}`],
      ["Configured panel bay gap allowance",fmt(state.gap)],["Runner rope Ø",fmt(state.ropeWidth)],
      ["Ring width / ring hole Ø",`${fmt(state.ringWidth)} / ${fmt(state.ringHoleDiameter)}`],
      ["Panel holes per piece / hole Ø",`${state.holes.length} / ${fmt(state.holeDiameter)}`]
    ]);
    table("Panel row spacing",["Row","Bay top from top","Bay bottom from top","Gap after row"],Array.from({length:state.rows},(_,i)=>{
      const panel=flatPanel(i);
      return [`${i+1}`,fmt(panel.t0*state.height),fmt(panel.t1*state.height),i<state.rows-1?fmt(effectiveRowGap(i+1)):"—"];
    }));
    table("Ring positions and runner spacing",["Ring","Center from top","Frame vertex Ø","Adjacent runner centers"],rings.map(ring=>[
      `${ring.label} (${ring.shape})`,fmt(ring.t*state.height),fmt(ring.diameter),
      fmt(ring.diameter*Math.sin(Math.PI/state.sides))
    ]));
    if(supports.length) table("Temporary support positions",["Support","Center from top","Frame vertex Ø"],supports.map((t,i)=>[
      supportOptionsSelected[i].label,fmt(t*state.height),fmt(2*radius(t))
    ]));
    if(supports.length) table("Temporary support details",["Measurement","Value"],[
      ["Center hole Ø",fmt(state.supportHoleDiameter)],
      ["Fork opening Ø / clearance",`${fmt(state.ropeWidth+state.supportClearance)} / ${fmt(state.supportClearance)}`],
      ["Spoke / fork prong width",`${fmt(state.supportSpokeWidth)} / ${fmt(state.supportProngWidth)}`],
      ["Fork length past runner",fmt(state.supportForkLength)]
    ]);
    const levels=[
      ...rings.map(ring=>({name:`${ring.label} · ring`,t:ring.t})),
      ...supports.map((t,i)=>({name:`${supportOptionsSelected[i].label} · support`,t}))
    ].sort((a,b)=>a.t-b.t);
    table("Vertical spacing between levels",["From center","To center","Spacing"],levels.slice(1).map((level,i)=>[
      levels[i].name,level.name,fmt((level.t-levels[i].t)*state.height)
    ]));
    const holeRows=rings.filter(ring=>ring.extraCount).map(ring=>{
      const pattern=ringHolePattern(ring);
      if(!pattern) return [ring.label,`${ring.extraCount}`,"Invalid hole pattern","Invalid hole pattern"];
      const distance=(a,b)=>{
        const p=ringCenter(ring.diameter,ring.shape,0,a),q=ringCenter(ring.diameter,ring.shape,0,b);
        return fmt(Math.hypot(p[0]-q[0],p[1]-q[1]));
      };
      return [ring.label,`${ring.extraCount}`,distance(0,pattern.first),pattern.count>1?distance(pattern.first,pattern.first+pattern.step):"—"];
    });
    if(holeRows.length) table("Extra ring holes (center-to-center)",["Ring","Per bay","Runner to nearest extra","Between extras"],holeRows);
  }
  $("specOverview").addEventListener("toggle",()=>{if($("specOverview").open) renderSpecOverview();});
  $("printSpec").addEventListener("click",()=>{
    if(!$("exportScale").value || !$("exportScale").validity.valid) {notice("Enter an export scale between 10% and 500%.");return;}
    renderSpecOverview(); window.print();
  });
  $("exportSvg").addEventListener("click",()=>exportCut("svg"));
  $("exportAi").addEventListener("click",()=>exportCut("ai"));
  $("exportEps").addEventListener("click",()=>exportCut("eps"));
  $("exportStl").addEventListener("click",()=>exportCut("stl"));

  function createDepthRenderer() {
    const surface=document.createElement("canvas");
    const gl=surface.getContext("webgl",{alpha:true,antialias:true,stencil:true,preserveDrawingBuffer:true});
    if(typeof WebGLRenderingContext==="undefined" || !(gl instanceof WebGLRenderingContext) || !gl.getParameter(gl.STENCIL_BITS)) return null;
    function shader(type,source) {
      const result=gl.createShader(type);
      gl.shaderSource(result,source);gl.compileShader(result);
      if(!gl.getShaderParameter(result,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(result));
      return result;
    }
    const program=gl.createProgram();
    gl.attachShader(program,shader(gl.VERTEX_SHADER,"attribute vec3 position; attribute vec3 color; varying vec3 tint; void main(){tint=color;gl_Position=vec4(position,1.0);}"));
    gl.attachShader(program,shader(gl.FRAGMENT_SHADER,"precision mediump float; varying vec3 tint; void main(){gl_FragColor=vec4(tint,1.0);}"));
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const buffer=gl.createBuffer(), position=gl.getAttribLocation(program,"position"), tint=gl.getAttribLocation(program,"color");
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,3,gl.FLOAT,false,24,0);
    gl.enableVertexAttribArray(tint);gl.vertexAttribPointer(tint,3,gl.FLOAT,false,24,12);
    const colors=new Map();
    function rgba(value) {
      let rgb=colors.get(value);
      if(!rgb) {
        rgb=value[0]==="#" ? [1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255) : value.match(/\d+/g).slice(0,3).map(n=>Number(n)/255);
        colors.set(value,rgb);
      }
      return rgb;
    }
    return function render(objects,w,h,dpr) {
      const width=Math.round(w*dpr), height=Math.round(h*dpr);
      if(surface.width!==width || surface.height!==height) {surface.width=width;surface.height=height;}
      gl.viewport(0,0,width,height);
      gl.clearColor(0,0,0,0);gl.clearDepth(1);gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
      let depth=1;
      for(const object of objects)
        for(const points of [object.points,...(object.holes || [])])
          for(const point of points) depth=Math.max(depth,Math.abs(point.z));
      depth++;
      function emit(out,vertices,fill,bias=0) {
        const rgb=rgba(fill);
        for(const p of vertices) out.push(2*p.x/w-1,1-2*p.y/h,-p.z/depth-bias,rgb[0],rgb[1],rgb[2]);
      }
      function flush(out) {
        if(!out.length) return;
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(out),gl.STREAM_DRAW);
        gl.drawArrays(gl.TRIANGLES,0,out.length/6);
        out.length=0;
      }
      function draw(vertices,fill,bias=0) {const out=[];emit(out,vertices,fill,bias);flush(out);}
      function strokeVertices(points,width,closed) {
        const vertices=[];
        for(let i=0;i<points.length-(closed?0:1);i++) {
          const a=points[i],b=points[(i+1)%points.length], dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
          if(!len) continue;
          const x=-dy/len*width/2,y=dx/len*width/2;
          const p={x:a.x+x,y:a.y+y,z:a.z},q={x:a.x-x,y:a.y-y,z:a.z};
          const r={x:b.x+x,y:b.y+y,z:b.z},s={x:b.x-x,y:b.y-y,z:b.z};
          vertices.push(p,q,r,q,s,r);
        }
        return vertices;
      }
      function mask(vertices,holeVertices) {
        gl.enable(gl.STENCIL_TEST);gl.stencilMask(255);gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);gl.colorMask(false,false,false,false);
        gl.stencilFunc(gl.ALWAYS,1,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
        draw(vertices,"#000000");
        if(holeVertices.length) {
          gl.stencilFunc(gl.ALWAYS,0,255);
          draw(holeVertices,"#000000");
        }
        gl.colorMask(true,true,true,true);gl.enable(gl.DEPTH_TEST);
        gl.stencilFunc(gl.EQUAL,1,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
      }
      // Surfaces without holes need no per-object state, so they go to the GPU in one draw call.
      const batch=[], holed=[];
      for(const object of objects) {
        if(object.kind==="line") {emit(batch,strokeVertices(object.points,object.width,false),object.color,0.00001);continue;}
        const vertices=object.tri.outer.map(index=>object.points[index]);
        if(object.holes.length) {holed.push([object,vertices]);continue;}
        emit(batch,vertices,object.fill);
        if(object.stroke) emit(batch,strokeVertices(object.points,object.width,true),object.stroke,0.00001);
      }
      flush(batch);
      for(const [object,vertices] of holed) {
        const holeVertices=object.holes.flatMap((hole,k)=>object.tri.holes[k].map(index=>hole[index]));
        if(object.holesValid) mask(vertices,holeVertices);
        draw(vertices,object.fill);
        if(object.holesValid) gl.disable(gl.STENCIL_TEST);
        if(object.stroke) draw(strokeVertices(object.points,object.width,true),object.stroke,0.00001);
        if(!object.holesValid || object.clipHoles) {
          mask(vertices,[]);
          if(!object.holesValid) draw(holeVertices,"#bd604b",0.00001);
          else for(const hole of object.holes) draw(strokeVertices(hole,.8,true),"#46674c",0.00001);
          gl.disable(gl.STENCIL_TEST);
        }
      }
      return surface;
    };
  }  const canvas = $("model"), ctx = canvas.getContext("2d");
  let depthRenderer;
  const contextLabels = {
    preset:"Basket silhouette", sides:"Frame sides", rows:"Panel rows",
    height:"Basket height", top:"Top ring diameter", middle:"Middle diameter", bottom:"Bottom ring diameter",
    shape:"Panel shape", sketch:"Panel shape & holes", placeHoles:"Hole placement", removeHole:"Hole placement",
    alignHorizontal:"Hole alignment", alignVertical:"Hole alignment", mirrorHorizontal:"Hole mirroring", mirrorVertical:"Hole mirroring", undoHoleEdit:"Hole layout",
    holeDiameter:"Panel hole diameter", ringHoleDiameter:"Ring hole diameter", ringExtraHoles:"Extra ring holes per bay", ringHoleSpacing:"Extra ring hole spacing", gap:"Gap between panels", rowGap:"Gap between rows",
    thickness:"Panel & ring material thickness", layers:"Panel stack layers", cornerRadius:"Panel corner radius", stagger:"Row staggering",
    topRing:"Top ring shape", bottomRing:"Bottom ring shape", autoRowRings:"Automatic row-gap rings", rowRingShape:"Row-gap ring shape", extraRing:"Intermediate ring", extraRingShape:"Intermediate ring shape", extraRingPosition:"Intermediate ring position", ringWidth:"Ring width", ropeWidth:"Runner rope thickness", showRunners:"Rope runners",
    weavingSupports:"Weaving supports", supportHoleDiameter:"Support center hole", supportHubDiameter:"Support center reinforcement", supportClearance:"Support fork clearance", supportExtras:"Extra weaving supports",
    supportSpokeWidth:"Support spoke width", supportProngWidth:"Support prong width", supportForkLength:"Support fork length", supportForkDiameter:"Support fork opening diameter"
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
  function surface(side,u,t,offset=0,r=radius(t)) {
    const theta=2*Math.PI*side/state.sides, next=2*Math.PI*(side+1)/state.sides;
    const a=[Math.sin(theta)*r,state.height*(.5-t),Math.cos(theta)*r];
    const b=[Math.sin(next)*r,a[1],Math.cos(next)*r], angle=2*Math.PI*(side+.5)/state.sides;
    return [a[0]+(b[0]-a[0])*u+Math.sin(angle)*offset, a[1], a[2]+(b[2]-a[2])*u+Math.cos(angle)*offset];
  }
  function project(p,scale,w,h) {
    const x=p[0]*Math.cos(yaw)+p[2]*Math.sin(yaw), z=-p[0]*Math.sin(yaw)+p[2]*Math.cos(yaw);
    const y=-(p[1]*Math.cos(pitch)-z*Math.sin(pitch));
    return {x:w/2+panX+(x*Math.cos(roll)-y*Math.sin(roll))*scale,
      y:h*.51+panY+(x*Math.sin(roll)+y*Math.cos(roll))*scale, z:p[1]*Math.sin(pitch)+z*Math.cos(pitch)};
  }
  let scene=null, sceneDirty=true, renderFrame=0, exploded=false;
  const explodeSpread=.6;
  function scheduleRender() {
    if(typeof requestAnimationFrame!=="function") {renderModel();return;}
    if(renderFrame) return;
    renderFrame=requestAnimationFrame(()=>{renderFrame=0;renderModel();});
  }
  const lightFill=side=>{
    const light=Math.round(185+17*Math.cos(2*Math.PI*(side+.5)/state.sides+yaw));
    return `rgb(${light-36},${light},${light-32})`;
  };
  // Triangulates in the polygon's own plane once, so rotating the view never re-runs earcut.
  function triangulate(object) {
    const points=object.points;
    let nx=0,ny=0,nz=0;
    points.forEach((a,i)=>{
      const b=points[(i+1)%points.length];
      nx+=(a[1]-b[1])*(a[2]+b[2]);ny+=(a[2]-b[2])*(a[0]+b[0]);nz+=(a[0]-b[0])*(a[1]+b[1]);
    });
    const length=Math.hypot(nx,ny,nz)||1, n=[nx/length,ny/length,nz/length];
    const axis=Math.abs(n[0])<=Math.abs(n[1]) && Math.abs(n[0])<=Math.abs(n[2]) ? [1,0,0] : Math.abs(n[1])<=Math.abs(n[2]) ? [0,1,0] : [0,0,1];
    const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    let u=cross3(n,axis); const ul=Math.hypot(...u)||1; u=u.map(v=>v/ul);
    const v=cross3(n,u), flat=ring=>ring.flatMap(p=>[p[0]*u[0]+p[1]*u[1]+p[2]*u[2],p[0]*v[0]+p[1]*v[1]+p[2]*v[2]]);
    return {outer:earcut(flat(points),[],2),holes:object.holes.map(hole=>earcut(flat(hole),[],2))};
  }
  function buildScene() {
    const list=[];
    let shift=[0,0,0];
    const moved=p=>[p[0]+shift[0],p[1]+shift[1],p[2]+shift[2]];
    function poly(points,fill,stroke,width=1,holes=[],holesValid=true,clipHoles=false) {
      list.push({kind:"poly",points:points.map(moved),holes:holes.map(hole=>hole.map(moved)),fill,stroke,width,holesValid,clipHoles});
    }
    function line(points,color,width,scaled=false) {
      list.push({kind:"line",points:points.map(moved),color,width,scaled});
    }
    // Exploded view moves each part as one rigid piece: levels spread vertically, panels also slide outward.
    const liftAt=t=>exploded?[0,(.5-t)*state.height*explodeSpread,0]:[0,0,0];
    const slideOut=(side,t)=>{
      const lift=liftAt(t), angle=2*Math.PI*(side+.5)/state.sides, out=exploded?Math.max(state.top,state.middle,state.bottom)*.3:0;
      return [lift[0]+Math.sin(angle)*out,lift[1],lift[2]+Math.cos(angle)*out];
    };
    const collisions=panelCollisions();
  const rings=ringSpecs().filter(ring=>!collisions.rings.has(ring.t)).map(ring=>{
    const pattern=ringHolePattern(ring);
    return {...ring,pattern,holesFit:state.ringHoleDiameter<state.ringWidth-1e-6 && !!pattern};
  });
  // Each panel is parameterized within a frame bay; physical gaps are applied at its local width.
  for(let side=0; side<state.sides; side++) {
    for(let row=0; row<state.rows; row++) {
      const panel=flatPanel(row);
      shift=slideOut(side,(row+.5)/state.rows);
      const stagger=state.stagger && row%2 ? .5 : 0;
      function position(point,offset) {
        const t=panel.t0+point[1]/panel.slantPerT;
        const r=panelRadius(panel,t), chord=2*r*Math.sin(Math.PI/state.sides);
        let u=.5+point[0]/chord+stagger, s=side;
        if(u>1){u-=1;s=(s+1)%state.sides;}
        return surface(s,u,t,offset,r);
      }
      for(let layer=0;layer<state.layers;layer++){
        const inner=layer*state.thickness, outer=(layer+1)*state.thickness;
        const back=panel.points.map(p=>position(p,inner)), front=panel.points.map(p=>position(p,outer));
        for(let k=0;k<front.length;k++) {
          const j=(k+1)%front.length;
          poly([back[k],back[j],front[j],front[k]],"#77977c","#66856d",.6);
        }
        const markers=panel.holes.map(([x,y])=>Array.from({length:24},(_,i)=>{
          const angle=2*Math.PI*i/24;
          return position([x+state.holeDiameter/2*Math.cos(angle),y+state.holeDiameter/2*Math.sin(angle)],outer+.01);
        }));
        poly(front,lightFill(side),"#62876b",1,markers,holesFit(panel));
        list[list.length-1].lightSide=side;
      }
    }
    if(side===0) for(const t of supportPositions()) {
      if(collisions.supports.has(t) || collisions.ringSupports.has(t)) continue;
      const outline=supportOutline(radius(t));
      if(!outline) continue;
      shift=liftAt(t);
      const centerY=state.height*(.5-t), upper=centerY+state.thickness/2, lower=centerY-state.thickness/2;
      const at=(p,y)=>[p[0],y,-p[1]];
      const hole=y=>Array.from({length:48},(_,i)=>{
        const angle=2*Math.PI*i/48, r=state.supportHoleDiameter/2;
        return [r*Math.cos(angle),y,r*Math.sin(angle)];
      });
      poly(outline.map(p=>at(p,lower)),"#557c8b",null,1,[hole(lower)]);
      for(let i=0;i<outline.length;i++) {
        const a=outline[i], b=outline[(i+1)%outline.length];
        poly([at(a,lower),at(b,lower),at(b,upper),at(a,upper)],"#4e7586",null);
      }
      poly(outline.map(p=>at(p,upper)),"#79aac1","#537f93",1,[hole(upper)]);
    }
    shift=[0,0,0];
    if(state.showRunners) line([0,.5,1].map(t=>{const p=vertex(side,t),l=liftAt(t);return [p[0]+l[0],p[1]+l[1],p[2]+l[2]];}),"#526e56",state.ropeWidth,true);
    for(const ring of rings) {
      const {t,shape}=ring;
      shift=liftAt(t);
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
        return Object.assign(Array.from({length:24},(_,i)=>{
          const angle=2*Math.PI*i/24;
          return [center[0]+state.ringHoleDiameter/2*Math.cos(angle),y,center[1]+state.ringHoleDiameter/2*Math.sin(angle)];
        }),{center});
      }
      const fractions=[0,...(ring.pattern && ring.extraCount*state.sides<=512?ringHoleFractions(ring.pattern):[]),1];
      const upperHoles=fractions.map(fraction=>ringHole(fraction,upper));
      const lowerHoles=fractions.map(fraction=>ringHole(fraction,lower));
      for(let segment=0;segment<segments;segment++){
        const a=segment/segments,b=(segment+1)/segments, outer=radius(t)+delta, inner=radius(t)-delta;
        const oa=ringPoint(a,outer,upper), ob=ringPoint(b,outer,upper);
        const ia=ringPoint(a,inner,upper), ib=ringPoint(b,inner,upper);
        const oal=ringPoint(a,outer,lower), obl=ringPoint(b,outer,lower);
        const ial=ringPoint(a,inner,lower), ibl=ringPoint(b,inner,lower);
        // Only holes that reach this segment matter; the rest would just add clipped draw work.
        // Measure from the ring centerline, where holes sit, and allow for half the ring width.
        const mid=[(oa[0]+ob[0]+ia[0]+ib[0])/4,(oa[2]+ob[2]+ia[2]+ib[2])/4];
        const reach=Math.hypot(oa[0]-ob[0],oa[2]-ob[2])/2+delta+state.ringHoleDiameter/2+1e-6;
        const near=holes=>holes.filter(hole=>Math.hypot(hole.center[0]-mid[0],hole.center[1]-mid[1])<=reach);
        poly([oal,obl,ibl,ial],"#77977c",null,1,near(lowerHoles),ringHolesFit,true);
        poly([oa,ob,obl,oal],"#52765b",null);
        poly([ia,ib,ibl,ial],"#688a6d",null);
        poly([oa,ob,ib,ia],"#aac3a4",null,1,near(upperHoles),ringHolesFit,true);
        line([oa,ob],"#46674c",1);
        line([ia,ib],"#46674c",1);
      }
    }
  }
    return list;
  }
  function renderModel() {
    const rect=canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    const dpr=window.devicePixelRatio || 1, w=rect.width, h=rect.height;
    const pixelWidth=Math.round(w*dpr), pixelHeight=Math.round(h*dpr);
    if(canvas.width!==pixelWidth || canvas.height!==pixelHeight) {canvas.width=pixelWidth;canvas.height=pixelHeight;}
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    const spread=exploded?1+explodeSpread:1, widest=Math.max(state.top,state.middle,state.bottom)*(exploded?1.6:1);
    const scale=Math.min(w/(widest*1.45),h/(state.height*spread+widest*.75))*zoom;
    const projection=p => project(p,scale,w,h);
    if(depthRenderer===undefined) {
      try { depthRenderer=typeof earcut==="function" ? createDepthRenderer() : null; }
      catch(error) { depthRenderer=null;console.error("Depth-correct preview initialization failed:",error); }
      if(!depthRenderer)
        notice("Depth-correct preview unavailable; overlapping surfaces may display incorrectly. Enable WebGL and reload.");
    }
    if(sceneDirty || !scene) {scene=buildScene();sceneDirty=false;}
    const objects=scene.map(source=>{
      const points=source.points.map(projection), depth=points.reduce((sum,v)=>sum+v.z,0)/points.length;
      if(source.kind==="line") {
        const width=source.scaled?Math.max(1.5,source.width*scale):source.width, color=source.color;
        return {kind:"line",points,color,width,depth,draw() {
          ctx.beginPath(); points.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));
          ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap="round";ctx.lineJoin="round";ctx.stroke();
        }};
      }
      const {stroke,width,holesValid,clipHoles}=source, holes=source.holes.map(hole=>hole.map(projection));
      const fill=source.lightSide===undefined?source.fill:lightFill(source.lightSide);
      if(depthRenderer && !source.tri) source.tri=triangulate(source);
      return {kind:"poly",points,holes,fill,stroke,width,holesValid,clipHoles,tri:source.tri,depth,draw() {
        ctx.beginPath(); points.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y)); ctx.closePath();
        if(clipHoles){ctx.save();ctx.clip();}
        if(holesValid) for(const hole of holes){
          hole.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();
        }
        ctx.fillStyle=fill; ctx.fill("evenodd"); if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
        if(!holesValid) {
          ctx.save();ctx.clip();
          for(const hole of holes){
            ctx.beginPath();hole.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();
            ctx.fillStyle="#bd604b";ctx.fill();
          }
          ctx.restore();
        }
        if(clipHoles){
          if(holesValid){
            for(const hole of holes){
              ctx.beginPath();hole.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();
              ctx.strokeStyle="#46674c";ctx.lineWidth=.8;ctx.stroke();
            }
          }
          ctx.restore();
        }
      }};
    });
    if(depthRenderer) ctx.drawImage(depthRenderer(objects,w,h,dpr),0,0,w,h);
    else objects.sort((a,b)=>a.depth-b.depth).forEach(o=>o.draw());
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
      const t=1/state.rows, d=Math.min(effectiveRowGap(1)/2,state.height/state.rows*.45)/state.height;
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
    } else if(["supportHoleDiameter","supportHubDiameter"].includes(contextId) && supportPositions().length) {
      const y=state.height*(.5-supportPositions()[0])+state.thickness/2;
      const r=contextId==="supportHoleDiameter"?state.supportHoleDiameter/2:supportHubRadius();
      arrow(screenPoint([-r,y,0]),screenPoint([r,y,0]));
    } else {
      let point=middlePoint;
      if(contextId==="topRing") point=vertex(side,0);
      else if(contextId==="bottomRing") point=vertex(side,1);
      else if(["autoRowRings","rowRingShape"].includes(contextId) && state.rows>1) point=vertex(side,1/state.rows);
      else if(["extraRing","extraRingShape","extraRingPosition"].includes(contextId)) point=vertex(side,state.extraRingPosition/100);
      else if(["ringHoleDiameter","ringExtraHoles","ringHoleSpacing"].includes(contextId)) point=vertex(side,0);
      else if(["weavingSupports","supportClearance","supportExtras","supportSpokeWidth","supportProngWidth","supportForkLength","supportForkDiameter"].includes(contextId) && supportPositions().length) point=vertex(side,supportPositions()[0]);
      else if(["ropeWidth","showRunners","sides"].includes(contextId)) point=vertex(side,.5);
      else if(["holeDiameter","placeHoles","removeHole","alignHorizontal","alignVertical","mirrorHorizontal","mirrorVertical","undoHoleEdit"].includes(contextId) && state.holes.length) {
        const row=Math.floor(state.rows/2), panel=flatPanel(row), hole=panel.holes[selectedHole>=0?selectedHole:0];
        const t=panel.t0+hole[1]/panel.slantPerT, r=panelRadius(panel,t), chord=2*r*Math.sin(Math.PI/state.sides);
        point=surface(side,.5+hole[0]/chord,t,state.thickness*state.layers,r);
      }
      dot(screenPoint(point));
    }
  }
  function zoomAt(next,x,y) {
    const rect=canvas.getBoundingClientRect(), old=zoom;
    zoom=Math.max(.2,Math.min(50,next));
    panX=(x-rect.width/2)-(x-rect.width/2-panX)*zoom/old;
    panY=(y-rect.height*.51)-(y-rect.height*.51-panY)*zoom/old;
  }
  function zoomFromCenter(factor) {
    const rect=canvas.getBoundingClientRect();
    zoomAt(zoom*factor,rect.width/2,rect.height*.51);
    renderModel();
  }
  $("zoomIn").addEventListener("click",()=>zoomFromCenter(1.3));
  $("zoomOut").addEventListener("click",()=>zoomFromCenter(1/1.3));
  const pointers=new Map();
  for(const el of [canvas,$("sketch")]){el.addEventListener("contextmenu",e=>{if(e.pointerType==="touch"||e.sourceCapabilities?.firesTouchEvents)e.preventDefault();});el.addEventListener("selectstart",e=>e.preventDefault());}
  canvas.addEventListener("pointerdown", event => {
    if(event.pointerType!=="touch" && ![0,1,2].includes(event.button)) return;
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,type:event.pointerType,
      pan:event.pointerType!=="touch" && (event.button!==0 || event.shiftKey)});
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    const previous=pointers.get(event.pointerId);
    if(!previous) return;
    const touches=[...pointers.entries()].filter(([,p])=>p.type==="touch");
    if(previous.type==="touch" && touches.length>=2) {
      const pair=touches.slice(0,2);
      if(!pair.some(([id])=>id===event.pointerId)) return;
      const [a,b]=pair.map(([,p])=>p);
      const oldCenter={x:(a.x+b.x)/2,y:(a.y+b.y)/2}, oldDistance=Math.hypot(a.x-b.x,a.y-b.y);
      const oldAngle=Math.atan2(b.y-a.y,b.x-a.x);
      pointers.set(event.pointerId,{...previous,x:event.clientX,y:event.clientY});
      const [nextA,nextB]=pair.map(([id])=>pointers.get(id));
      const center={x:(nextA.x+nextB.x)/2,y:(nextA.y+nextB.y)/2}, distance=Math.hypot(nextA.x-nextB.x,nextA.y-nextB.y);
      const angle=Math.atan2(nextB.y-nextA.y,nextB.x-nextA.x)-oldAngle;
      const rect=canvas.getBoundingClientRect();
      if(oldDistance>0) zoomAt(zoom*distance/oldDistance,oldCenter.x-rect.left,oldCenter.y-rect.top);
      if(oldDistance>0 && distance>0) roll+=Math.atan2(Math.sin(angle),Math.cos(angle));
      panX+=center.x-oldCenter.x;panY+=center.y-oldCenter.y;
    } else {
      const dx=event.clientX-previous.x, dy=event.clientY-previous.y;
      if(previous.pan || event.shiftKey) {panX+=dx;panY+=dy;}
      else if(event.altKey) roll+=dx*.01;
      else {yaw+=dx*.01;pitch+=dy*.01;}
      pointers.set(event.pointerId,{...previous,x:event.clientX,y:event.clientY});
      if(!previous.pan && !event.shiftKey && !event.altKey && previous.type!=="touch") spin={x:dx*.01,y:dy*.01,time:performance.now()};
    }
    scheduleRender();
  });
  // A quick flick keeps the model turning briefly, then eases to a stop.
  let spin=null, spinFrame=0;
  function coast() {
    spinFrame=0;
    if(!spin || pointers.size) return;
    yaw+=spin.x;pitch+=spin.y;spin.x*=.92;spin.y*=.92;
    renderModel();
    if(Math.hypot(spin.x,spin.y)>.0004) spinFrame=requestAnimationFrame(coast); else spin=null;
  }
  function stopCoast() {spin=null;if(spinFrame){cancelAnimationFrame(spinFrame);spinFrame=0;}}
  canvas.addEventListener("pointerdown",stopCoast);
  for(const name of ["pointerup","pointercancel","lostpointercapture"])
    canvas.addEventListener(name,event=>{
      const had=pointers.delete(event.pointerId);
      if(had && name==="pointerup" && spin && !pointers.size && performance.now()-spin.time<60 && typeof requestAnimationFrame==="function" && !spinFrame) spinFrame=requestAnimationFrame(coast);
      else if(!pointers.size && name!=="pointerup") spin=null;
    });
  canvas.addEventListener("dblclick",()=>{stopCoast();resetCamera();renderModel();});
  canvas.addEventListener("contextmenu",event=>event.preventDefault());
  canvas.addEventListener("wheel", event=>{
    event.preventDefault();
    if(spaceDevice) return;
    const rect=canvas.getBoundingClientRect(), unit=event.deltaMode===1?16:event.deltaMode===2?rect.height:1;
    const exponent=Math.max(-2,Math.min(2,-event.deltaY*unit*.0015));
    zoomAt(zoom*Math.exp(exponent),event.clientX-rect.left,event.clientY-rect.top);
    scheduleRender();
  },{passive:false});
  canvas.addEventListener("keydown",event=>{
    const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(moves[event.key]) {
      const [x,y]=moves[event.key];
      if(event.shiftKey) {panX+=x*15;panY+=y*15;}
      else {yaw+=x*.15;pitch+=y*.15;}
    } else if(event.key==="+" || event.key==="=") {event.preventDefault();zoomFromCenter(1.3);return;}
    else if(event.key==="-") {event.preventDefault();zoomFromCenter(1/1.3);return;}
    else return;
    event.preventDefault();scheduleRender();
  });
  const spaceButton=$("spaceMouse"), spaceStatus=$("spaceMouseStatus");
  let spaceDevice=null, spaceFrame=null, spaceLastTime=null, spaceLastReportAt=null;
  const spaceAxes=[0,0,0,0,0,0], spaceFilteredAxes=[0,0,0,0,0,0];
  function stopSpaceMotion() {
    spaceAxes.fill(0);spaceFilteredAxes.fill(0);spaceLastTime=null;spaceLastReportAt=null;
    if(spaceFrame!==null) cancelAnimationFrame(spaceFrame);
    spaceFrame=null;
  }
  function spaceMotion(time) {
    spaceFrame=null;
    if(!spaceDevice) return;
    if(spaceLastReportAt!==null && time-spaceLastReportAt>250) spaceAxes.fill(0);
    const dt=spaceLastTime===null?0:Math.min((time-spaceLastTime)/1000,.05);
    spaceLastTime=time;
    const smoothing=1-Math.exp(-dt/.05);
    for(let i=0;i<spaceAxes.length;i++) {
      spaceFilteredAxes[i]+=(spaceAxes[i]-spaceFilteredAxes[i])*smoothing;
      if(spaceAxes[i]===0 && Math.abs(spaceFilteredAxes[i])<.004) spaceFilteredAxes[i]=0;
    }
    if(dt>0) {
      // Object mode, as in SolidWorks: the model follows the cap like a handheld object.
      // Raw device axes: x right, y toward the user, z down; rotations are right-handed about them.
      const speed=Number($("spaceMouseSpeed").value)||1, axes=spaceFilteredAxes.slice();
      if($("spaceMouseDominant").checked) {
        let strongest=0;
        for(let i=1;i<6;i++) if(Math.abs(axes[i])>Math.abs(axes[strongest])) strongest=i;
        for(let i=0;i<6;i++) if(i!==strongest) axes[i]=0;
      }
      panX+=axes[0]*140*speed*dt;panY+=axes[2]*140*speed*dt;
      pitch+=axes[3]*1.5*speed*dt;roll-=axes[4]*1.5*speed*dt;yaw-=axes[5]*1.5*speed*dt;
      if(axes[1]) {
        const rect=canvas.getBoundingClientRect();
        zoomAt(zoom*Math.exp(axes[1]*1.5*speed*dt),rect.width/2,rect.height*.51);
      }
      renderModel();
    }
    if(spaceAxes.some(axis=>axis!==0) || spaceFilteredAxes.some(axis=>axis!==0)) spaceFrame=requestAnimationFrame(spaceMotion);
    else spaceLastTime=null;
  }
  function shapeSpaceAxis(raw) {
    const value=Math.max(-1,Math.min(1,raw/350)), magnitude=Math.abs(value);
    if(magnitude<.06) return 0;
    return Math.sign(value)*Math.pow((magnitude-.06)/.94,1.5);
  }
  let spaceButtons=0;
  function spaceInput(event) {
    if(event.reportId===3 && event.data.byteLength>=1) {
      const buttons=event.data.getUint8(0);
      // The right button is Fit on 3Dconnexion devices.
      if(buttons&~spaceButtons&2) {stopSpaceMotion();resetCamera();renderModel();}
      spaceButtons=buttons;
      return;
    }
    if(event.reportId!==1 && event.reportId!==2) return;
    if(event.data.byteLength<6) {
      stopSpaceMotion();
      spaceStatus.textContent="Unsupported SpaceMouse input report. Try another device or connection.";
      return;
    }
    function readAxes(offset,target) {
      for(let i=0;i<3;i++) {
        spaceAxes[target+i]=shapeSpaceAxis(event.data.getInt16(offset+i*2,true));
      }
    }
    if(event.reportId===1) {
      readAxes(0,0);
      if(event.data.byteLength>=12) readAxes(6,3);
    } else readAxes(0,3);
    spaceLastReportAt=performance.now();
    if(spaceFrame===null && (spaceAxes.some(axis=>axis!==0) || spaceFilteredAxes.some(axis=>axis!==0))) spaceFrame=requestAnimationFrame(spaceMotion);
  }
  const spaceMouseFilters=[
    {vendorId:0x256f},
    {vendorId:0x046d,usagePage:1,usage:8}
  ];
  const isSpaceMouseInterface=device=>device.collections?.some(collection=>collection.usagePage===1 && collection.usage===8);
  if(!navigator.hid) {
    spaceButton.disabled=true;
    spaceStatus.textContent="SpaceMouse requires WebHID in a supported browser on HTTPS or localhost.";
  } else {
    spaceStatus.textContent="Experimental direct connection; 3DxWare may need to be closed.";
    spaceButton.addEventListener("click",async()=>{
      spaceButton.disabled=true;
      try {
        if(spaceDevice) {
          const device=spaceDevice;
          await device.close();
          device.removeEventListener("inputreport",spaceInput);
          if(spaceDevice===device) {spaceDevice=null;stopSpaceMotion();}
          spaceButton.textContent="Connect SpaceMouse";
          spaceStatus.textContent="SpaceMouse disconnected.";
        } else {
          const devices=await navigator.hid.requestDevice({filters:spaceMouseFilters});
          if(!devices.length) {spaceStatus.textContent="No SpaceMouse selected.";return;}
          const device=devices.find(isSpaceMouseInterface);
          if(!device) {spaceStatus.textContent="No compatible SpaceMouse interface selected.";return;}
          await device.open();
          spaceDevice=device;
          device.addEventListener("inputreport",spaceInput);
          spaceButton.textContent="Disconnect SpaceMouse";
          spaceStatus.textContent=`Connected to ${device.productName || "SpaceMouse"}.`;
        }
      } catch(error) {
        spaceStatus.textContent=`SpaceMouse connection failed: ${error.message}. Check browser permissions and close 3DxWare if it holds the device.`;
      } finally {spaceButton.disabled=false;}
    });
    navigator.hid.addEventListener("disconnect",event=>{
      if(event.device!==spaceDevice) return;
      spaceDevice.removeEventListener("inputreport",spaceInput);
      spaceDevice=null;stopSpaceMotion();
      spaceButton.textContent="Connect SpaceMouse";
      spaceStatus.textContent="SpaceMouse disconnected.";
    });
    document.addEventListener("visibilitychange",()=>{if(document.hidden) stopSpaceMotion();});
  }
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
