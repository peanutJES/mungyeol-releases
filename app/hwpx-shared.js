window.MGHwpxChart=(()=>{const module={exports:{}};
// Hancom stores editable charts in Chart/*.xml and references their package path from hp:chart.
"use strict";
const C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const HP = "http://www.hancom.co.kr/hwpml/2011/paragraph";
const HC = "http://www.hancom.co.kr/hwpml/2011/core";
const OOXML = "http://www.hancom.co.kr/hwpml/2016/ooxmlchart";
const types = { column: "barChart", bar: "barChart", line: "lineChart", area: "areaChart", pie: "pieChart", donut: "doughnutChart", scatter: "scatterChart" };
const escape = value => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const element = (name, val) => '<c:' + name + ' val="' + escape(val) + '"/>';
const fill = hex => '<a:solidFill><a:srgbClr val="' + hex + '"/></a:solidFill>';
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const palettes = {
  apple: "0071e3 34c759 ff9500 af52de ff3b30 5ac8fa ffcc00 ff2d55 5856d6 a2845e",
  cool: "0a84ff 5ac8fa 30b0c7 5856d6 34c759 64d2ff 007aff 00c7be",
  warm: "ff9500 ff3b30 ffcc00 ff2d55 a2845e ff6482 f2a33a c9502e",
  pastel: "7fb6f5 8fd6a3 ffc47a c9a6ee ff9f97 9fdcf2 f7dc6f f5a3c0",
  mono: "1d1d1f 636366 8e8e93 aeaeb2 c7c7cc 48484a d1d1d6 3a3a3c"
};
function xmlTools() {
  return typeof DOMParser === "function" ? { DOMParser, XMLSerializer } : require("@xmldom/xmldom");
}
function parse(xml) {
  if (typeof xml !== "string" || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("차트 XML을 읽을 수 없어요.");
  const { DOMParser } = xmlTools();
  let error;
  const parser = new DOMParser({errorHandler: {warning: m => {error = m;}, error: m => {error = m;}, fatalError: m => {error = m;}}});
  const doc = parser.parseFromString(xml, "application/xml");
  if (error || !doc?.documentElement || doc.getElementsByTagName("parsererror").length) throw Error("차트 XML의 구조가 손상되어 있어요.");
  return doc;
}
function serialize(node) {
  return new (xmlTools().XMLSerializer)().serializeToString(node);
}
const children = (node, name, ns = C) => Array.from(node?.childNodes || []).filter(n => n.nodeType === 1 && n.namespaceURI === ns && (!name || n.localName === name));
const child = (node,name,ns) => children(node,name,ns)[0];

// CT_ChartSpace supplies the default. Hancom also reads local tick, legend, data-label
// and rich-text properties, which can override that default on imported charts.
function setChartFont(doc, family) {
  if (typeof family !== "string" || !family.trim() || family.length > 160 || /[\x00-\x1f]/.test(family)) throw Error("차트 글꼴 이름이 올바르지 않아요.");
  const txFollowers = {
    chartSpace:["externalData","printSettings","userShapes","extLst"],
    title:["extLst"], legend:["extLst"], legendEntry:["extLst"], dTable:["extLst"],
    dispUnitsLbl:[], trendlineLbl:["extLst"], pivotFmt:["marker","dLbl","extLst"],
    catAx:["crossAx"], valAx:["crossAx"], dateAx:["crossAx"], serAx:["crossAx"],
    dLbl:["dLblPos","showLegendKey","showVal","showCatName","showSerName","showPercent","showBubbleSize","separator","extLst"],
    dLbls:["dLblPos","showLegendKey","showVal","showCatName","showSerName","showPercent","showBubbleSize","separator","showLeaderLines","leaderLines","extLst"]
  };
  function ensure(parent, name, ns, following) {
    const existing=child(parent,name,ns);
    if (existing) return existing;
    const node=doc.createElementNS(ns,(ns===A ? "a:" : "c:")+name);
    const next=children(parent,null,ns).find(n=>following.includes(n.localName));
    parent.insertBefore(node,next || null);
    return node;
  }
  function setRuns(node) {
    if (node.namespaceURI===A) {
      if (["rPr","defRPr","endParaRPr"].includes(node.localName)) {
        const order=["latin","ea","cs","sym","hlinkClick","hlinkMouseOver","rtl","extLst"];
        for (const [i,name] of order.slice(0,3).entries()) ensure(node,name,A,order.slice(i+1)).setAttribute("typeface",family);
        return;
      }
      if (node.localName==="p") {
        const pPr=ensure(node,"pPr",A,["r","br","fld","endParaRPr"]);
        ensure(pPr,"defRPr",A,["extLst"]);
      } else if (["r","fld","br"].includes(node.localName)) {
        ensure(node,"rPr",A,["pPr","t"]);
      }
    }
    for (const n of children(node,null,A)) if (n.localName!=="extLst") setRuns(n);
  }
  function visit(node) {
    if (node.localName==="extLst") return;
    if (node.localName==="txPr" || node.localName==="rich") { setRuns(node); return; }
    if (Object.hasOwn(txFollowers,node.localName)) {
      // In labels and legend entries c:delete is an alternative to formatted content.
      const deleted=["dLbl","dLbls","legendEntry"].includes(node.localName) && child(node,"delete");
      if (!deleted) {
        const body=ensure(node,"txPr",C,txFollowers[node.localName]);
        ensure(body,"bodyPr",A,["lstStyle","p"]);
        if (!child(body,"p",A)) ensure(body,"p",A,[]);
      }
    }
    for (const n of children(node)) visit(n);
  }
  visit(doc.documentElement);
}
function title(text) {
  return text ? '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>' + escape(text) + '</a:t></a:r></a:p></c:rich></c:tx><c:layout/>' + element("overlay",0) + '</c:title>' : "";
}
function reference(tag, formula, points, numeric) {
  const kind = numeric ? "num" : "str";
  const entries = points.map((v,i) => v == null ? "" : '<c:pt idx="'+i+'"><c:v>'+escape(v)+'</c:v></c:pt>').join("");
  return '<c:'+tag+'><c:'+kind+'Ref><c:f>'+formula+'</c:f><c:'+kind+'Cache>'+(numeric ? '<c:formatCode>General</c:formatCode>' : '')+element("ptCount",points.length)+entries+'</c:'+kind+'Cache></c:'+kind+'Ref></c:'+tag+'>';
}
function axis(d, horizontal) {
  const value = !horizontal || d.type === "scatter", name = value ? "valAx" : "catAx";
  const pos = d.type === "bar" ? (horizontal ? "l" : "b") : (horizontal ? "b" : "l");
  return '<c:'+name+'>'+element("axId", horizontal ? 1 : 2)+'<c:scaling>'+element("orientation","minMax")+'</c:scaling>'+element("delete",0)+element("axPos",pos)+
    (horizontal ? "" : "<c:majorGridlines/>")+title(horizontal ? d.xTitle : d.yTitle)+(value ? '<c:numFmt formatCode="General" sourceLinked="1"/>' : "")+element("tickLblPos","nextTo")+element("crossAx",horizontal ? 2 : 1)+element("crosses","autoZero")+
    (value ? element("crossBetween","between") : element("auto",1)+element("lblAlgn","ctr")+element("lblOffset",100))+'</c:'+name+'>';
}
function chartXml(d) {
  if (!Object.hasOwn(types,d?.type) || !Array.isArray(d.categories) || !d.categories.length || !Array.isArray(d.series) || !d.series.length) throw Error("저장할 차트 자료가 없어요.");
  const group = types[d.type], pie = d.type === "pie" || d.type === "donut", scatter = d.type === "scatter", line = d.type === "line";
  const palette = (Object.hasOwn(palettes,d.palette) ? palettes[d.palette] : palettes.apple).split(" ");
  const color = i => palette[i % palette.length].toUpperCase();
  const xs = d.categories.map(s => String(s).trim().replace(/[,\s원%개명건점회개월년]/g, "").replace(/^−/, "-"));
  const numericX = xs.every(s=>s !== "" && Number.isFinite(Number(s))) ? xs.map(Number) : xs.map((_,i)=>i+1);
  let series = "";
  for (const [i,s] of (pie ? d.series.slice(0,1) : d.series).entries()) {
    const col = String.fromCharCode(66+i), end = d.categories.length + 1;
    const paint = /^#[0-9a-f]{6}$/i.test(s.color || "") ? s.color.slice(1).toUpperCase() : color(i);
    series += '<c:ser>'+element("idx",i)+element("order",i)+reference("tx",'Sheet1!$'+col+'$1',[s.name],false);
    series += '<c:spPr>'+(scatter ? '<a:ln><a:noFill/></a:ln>' : line ? '<a:ln w="28575">'+fill(paint)+'</a:ln>' : fill(paint))+'</c:spPr>';
    if (line || scatter) series += '<c:marker>'+element("symbol","circle")+element("size",6)+'<c:spPr>'+fill(paint)+'</c:spPr></c:marker>';
    if (pie) series += d.categories.map((_,j)=>'<c:dPt>'+element("idx",j)+'<c:spPr>'+fill(color(j))+'</c:spPr></c:dPt>').join("");
    series += reference(scatter ? "xVal" : "cat", 'Sheet1!$A$2:$A$'+end, scatter ? numericX : d.categories, scatter);
    series += reference(scatter ? "yVal" : "val", 'Sheet1!$'+col+'$2:$'+col+'$'+end,s.values,true)+'</c:ser>';
  }
  const grouping = d.stacked ? "stacked" : group === "barChart" ? "clustered" : "standard";
  const options = (group === "barChart" ? element("barDir",d.type === "bar" ? "bar" : "col") : "")+
    (pie ? "" : scatter ? element("scatterStyle","marker") : element("grouping",grouping))+element("varyColors",pie ? 1 : 0);
  const labels = d.labels ? '<c:dLbls>'+element("showLegendKey",0)+element("showVal",pie ? 0 : 1)+element("showCatName",0)+element("showSerName",0)+(pie ? element("showPercent",1) : "")+'</c:dLbls>' : "";
  const plot = '<c:'+group+'>'+options+series+labels+(group === "barChart" ? element("gapWidth",100)+element("overlap",d.stacked ? 100 : 0) : "")+(d.type === "donut" ? element("holeSize",60) : "")+(pie ? "" : element("axId",1)+element("axId",2))+'</c:'+group+'>';
  const legend = d.legend === "none" ? "" : '<c:legend>'+element("legendPos",({top:"t",right:"r",bottom:"b"})[d.legend] || "b")+'<c:layout/>'+element("overlay",0)+'</c:legend>';
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="'+C+'" xmlns:a="'+A+'"><c:chart>'+title(d.title)+element("autoTitleDeleted",d.title ? 0 : 1)+'<c:plotArea><c:layout/>'+plot+(pie ? "" : axis(d,true)+axis(d,false))+'</c:plotArea>'+legend+element("plotVisOnly",0)+element("dispBlanksAs","gap")+'</c:chart></c:chartSpace>';
  if (!d.fontFamily) return xml;
  const doc=parse(xml);
  setChartFont(doc,d.fontFamily);
  return serialize(doc);
}

// Substitute changed chart data while leaving original formatting, extensions and axis identifiers in place.
function patchChart(source,current,table,layout) {
  const original = parse(source.xml);
  if (original.documentElement.namespaceURI !== C || original.documentElement.localName !== "chartSpace") throw Error("지원하는 차트 XML이 아니에요.");
  const before = source.data;
  const family = (current || layout)?.fontFamily;
  const fontChanged = family && family !== (before || source.originalLayout)?.fontFamily;
  if (!before || !current) {
    if (fontChanged) setChartFont(original,family);
    if (!table || equal(table,source.table)) return fontChanged ? serialize(original) : source.xml;
    const base = source.table;
    const plot = child(child(original.documentElement,"chart"),"plotArea");
    const series = children(plot).filter(group=>group.localName.endsWith("Chart")).flatMap(group=>children(group,"ser"));
    if (!base || !Array.isArray(table.categories) || !Array.isArray(table.series) || base.categories.length !== table.categories.length || base.series.length !== table.series.length || series.length !== table.series.length) throw Error("원본 차트의 계열 수나 항목 수가 달라졌어요.");
    function setValues(container, values) {
      const ref = children(container)[0];
      const cache = child(ref,"numCache") || child(ref,"strCache") || (["numLit","strLit"].includes(ref?.localName) ? ref : null);
      if (!cache) {
        if (child(container,"v") && values.length===1) { child(container,"v").textContent=values[0]; return; }
        throw Error("이 차트의 연결된 자료를 안전하게 수정할 수 없어요.");
      }
      const count = child(cache,"ptCount"); if (!count || Number(count.getAttribute("val"))!==values.length) throw Error("차트 원본의 항목 수가 달라졌어요.");
      if (/^num/.test(cache.localName) && values.some(v=>v!=null && (String(v).trim()==="" || !Number.isFinite(Number(v))))) throw Error("숫자 축의 항목에는 숫자를 입력해 주세요.");
      const points = new Map(children(cache,"pt").map(n=>[Number(n.getAttribute("idx")),n]));
      values.forEach((v,i)=>{
        let pt=points.get(i);
        if (v==null) { if (pt) cache.removeChild(pt); return; }
        if (!pt) {
          pt=original.createElementNS(C,"c:pt"); pt.setAttribute("idx",String(i));
          const next=children(cache,"pt").find(n=>Number(n.getAttribute("idx"))>i);
          cache.insertBefore(pt,next || child(cache,"extLst") || null);
        }
        let value=child(pt,"v"); if (!value) { value=original.createElementNS(C,"c:v"); pt.appendChild(value); }
        value.textContent=String(v);
      });
    }
    for (const [i,node] of series.entries()) {
      const old=base.series[i], next=table.series[i];
      if (!Array.isArray(next?.values) || next.values.length!==table.categories.length || next.values.some(v=>v!==null && !Number.isFinite(v))) throw Error("차트 계열의 숫자가 올바르지 않아요.");
      if (next.name!==old.name) setValues(child(node,"tx"),[next.name]);
      if (!equal(base.categories,table.categories)) setValues(child(node,"cat") || child(node,"xVal"),table.categories);
      if (!equal(old.values,next.values)) setValues(child(node,"val") || child(node,"yVal"),next.values);
    }
    return serialize(original);
  }
  const oldChart = child(original.documentElement,"chart"), oldPlot = child(oldChart,"plotArea");
  const generated = parse(chartXml(current));
  const newChart = child(generated.documentElement,"chart"), newPlot = child(newChart,"plotArea");
  let changed = false;
  function swap(parent, old, replacement, next) {
    if (!old && !replacement) return;
    const added = replacement && original.importNode(replacement,true);
    if (old && added) parent.replaceChild(added,old);
    else if (old) parent.removeChild(old);
    else parent.insertBefore(added,next || null);
    changed = true;
  }
  function update(old, fresh, name, following = []) {
    const next = children(old).find(n => following.includes(n.localName));
    if (["tx","cat","val","xVal","yVal"].includes(name)) {
      const prev = child(old,name), nextData = child(fresh,name);
      const oldRef = children(prev)[0], freshRef = children(nextData)[0];
      const oldCache = children(oldRef).find(n=>/^(num|str)Cache$/.test(n.localName)), freshCache = children(freshRef).find(n=>/^(num|str)Cache$/.test(n.localName));
      if (oldRef && freshRef && oldRef.localName===freshRef.localName && oldCache && freshCache) {
        const oldCount = child(oldCache,"ptCount"), freshCount = child(freshCache,"ptCount");
        if (oldCount && freshCount && oldCount.getAttribute("val")===freshCount.getAttribute("val")) {
          const remaining = new Map(children(oldCache,"pt").map(pt=>[pt.getAttribute("idx"),pt]));
          for (const pt of children(freshCache,"pt")) {
            const k=pt.getAttribute("idx"), previous=remaining.get(k);
            if (previous && child(previous,"v")) { child(previous,"v").textContent=child(pt,"v").textContent; remaining.delete(k); }
            else {
              const followingPoint = children(oldCache,"pt").find(n=>Number(n.getAttribute("idx"))>Number(k));
              swap(oldCache,null,pt,followingPoint || child(oldCache,"extLst"));
            }
          }
          remaining.forEach(pt=>oldCache.removeChild(pt)); changed=true; return;
        }
      }
    }
    swap(old,child(old,name),child(fresh,name),next);
  }
  function changeTitle(parent, fresh, value) {
    const existing = child(parent,"title");
    const runs = existing?.getElementsByTagNameNS(A,"t");
    if (value && runs?.length) {
      Array.from(runs).forEach((text,i)=>{text.textContent=i===0 ? value : "";}); changed=true;
    } else update(parent,fresh,"title",["autoTitleDeleted","plotArea","numFmt","majorTickMark","tickLblPos","crossAx","crosses"]);
  }
  if (!oldPlot) throw Error("차트의 그림 영역을 찾을 수 없어요.");
  if (before.title !== current.title) { changeTitle(oldChart,newChart,current.title); update(oldChart,newChart,"autoTitleDeleted",["plotArea"]); }
  if (before.legend !== current.legend) {
    const oldLegend = child(oldChart,"legend"), newLegend = child(newChart,"legend");
    if (oldLegend && newLegend) update(oldLegend,newLegend,"legendPos",["legendEntry","layout","overlay"]);
    else update(oldChart,newChart,"legend",["plotVisOnly","dispBlanksAs","showDLblsOverMax","extLst"]);
  }
  const oldGroup = children(oldPlot).find(n=>n.localName === types[before.type]), newGroup = child(newPlot,types[current.type]);
  if (!oldGroup || !newGroup) throw Error("원본 차트의 계열을 찾을 수 없어요.");
  if (before.type !== current.type) {
    const oldAxes = children(oldPlot).filter(n=>/^(?:cat|val|date|ser)Ax$/.test(n.localName));
    for (const axisNode of oldAxes) oldPlot.removeChild(axisNode);
    swap(oldPlot,oldGroup,newGroup);
    const following = children(oldPlot).find(n=>["dTable","spPr","extLst"].includes(n.localName));
    for (const axisNode of children(newPlot).filter(n=>/^(?:cat|val)Ax$/.test(n.localName))) swap(oldPlot,null,axisNode,following);
  } else {
    if (!!before.stacked !== !!current.stacked) { update(oldGroup,newGroup,"grouping",["varyColors","ser"]); update(oldGroup,newGroup,"overlap",["axId","extLst"]); }
    if (!!before.labels !== !!current.labels) update(oldGroup,newGroup,"dLbls",["gapWidth","axId","holeSize","extLst"]);
    const oldS = children(oldGroup,"ser"), newS = children(newGroup,"ser");
    const common = Math.min(oldS.length,newS.length);
    for (let i=0;i<common;i++) {
      const a=before.series[i], b=current.series[i], prev=oldS[i], next=newS[i];
      if (!a || a.name !== b.name) update(prev,next,"tx",["spPr","marker","dPt","cat","val","xVal","yVal"]);
      if (!a || a.color !== b.color || before.palette !== current.palette) {
        update(prev,next,"spPr",["invertIfNegative","marker","dPt","cat","val","xVal","yVal"]);
        if (child(next,"marker")) update(prev,next,"marker",["dPt","dLbls","cat","val","xVal","yVal"]);
        if (current.type === "pie" || current.type === "donut") {
          children(prev,"dPt").forEach(p=>prev.removeChild(p));
          const pointNext = children(prev).find(n=>["dLbls","cat","val"].includes(n.localName));
          children(next,"dPt").forEach(p=>swap(prev,null,p,pointNext));
        }
      }
      if (!equal(before.categories,current.categories)) update(prev,next,current.type === "scatter" ? "xVal" : "cat",["yVal","val","extLst"]);
      if (!a || !equal(a.values,b.values) || before.categories.length !== current.categories.length) update(prev,next,current.type === "scatter" ? "yVal" : "val",["smooth","extLst"]);
    }
    for (let i=common;i<oldS.length;i++) swap(oldGroup,oldS[i],null);
    const afterSeries = children(oldGroup).find(n=>["dLbls","gapWidth","overlap","holeSize","axId","extLst"].includes(n.localName));
    for (let i=common;i<newS.length;i++) swap(oldGroup,null,newS[i],afterSeries);
    const axes = children(oldPlot).filter(n=>/^(?:cat|val|date)Ax$/.test(n.localName));
    const newAxes = children(newPlot).filter(n=>/^(?:cat|val)Ax$/.test(n.localName));
    for (const [idx,key] of ["xTitle","yTitle"].entries()) if (before[key] !== current[key] && axes[idx] && newAxes[idx]) changeTitle(axes[idx],newAxes[idx],current[key]);
  }
  if (fontChanged) setChartFont(original,family);
  return changed || fontChanged ? serialize(original) : source.xml;
}
function controlXml(source, settings) {
  const {id,path,width,height,layout,fallback,bind} = settings;
  if (!source) {
    const object = '<hp:chart id="'+id+'" zOrder="'+settings.order+'" numberingType="PICTURE" textWrap="'+layout.wrap+'" textFlow="'+layout.flow+'" lock="0" dropcapstyle="None" chartIDRef="'+path+'"><hp:sz width="'+width+'" widthRelTo="ABSOLUTE" height="'+height+'" heightRelTo="ABSOLUTE" protect="0"/>'+layout.pos+'<hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:chart>';
    return fallback ? '<hp:switch><hp:case hp:required-namespace="'+OOXML+'">'+object+'</hp:case><hp:default>'+fallback+'</hp:default></hp:switch>' : object;
  }
  let chart, originalDefault;
  if (source) {
    // A fragment from the original section may inherit hp/hc from its section root.
    const namespaces=Object.entries(source.namespaces || {}).filter(([k,v])=>/^[A-Za-z_][\w.-]*$/.test(k) && !["hp","hc","xml","xmlns"].includes(k) && typeof v==="string").map(([k,v])=>' xmlns:'+k+'="'+escape(v)+'"').join("");
    const doc = parse('<root xmlns:hp="'+HP+'" xmlns:hc="'+HC+'"'+namespaces+'>'+source.control+'</root>');
    const root = doc.documentElement;
    const choice = child(root,"switch",HP);
    chart = choice ? child(child(choice,"case",HP),"chart",HP) : child(root,"chart",HP);
    if (!chart) throw Error("차트 개체의 원본 구조를 읽을 수 없어요.");
    originalDefault = choice && child(choice,"default",HP);
  }
  function applyPosition(node) {
    node.setAttribute("id",String(id)); node.setAttribute("zOrder",String(settings.order));
    node.setAttribute("textWrap",layout.wrap); node.setAttribute("textFlow",layout.flow);
    const size=child(node,"sz",HP), pos=child(node,"pos",HP);
    if (!size || !pos) throw Error("차트 크기 또는 배치 정보가 없어요.");
    size.setAttribute("width",String(width));size.setAttribute("height",String(height));
    const ref=parse('<root xmlns:hp="'+HP+'">'+layout.pos+'</root>').documentElement.firstChild;
    for (const a of Array.from(ref.attributes)) pos.setAttribute(a.name,a.value);
  }
  applyPosition(chart); chart.setAttribute("chartIDRef",path);
  let legacy=fallback || "";
  if (originalDefault && settings.keepFallback) {
    const alternate=children(originalDefault,null,HP).find(n=>n.localName==="ole" || n.localName==="pic");
    if (alternate) { applyPosition(alternate); legacy=bind(serialize(alternate)); }
  }
  const object = bind(serialize(chart));
  return legacy ? '<hp:switch><hp:case hp:required-namespace="'+OOXML+'">'+object+'</hp:case><hp:default>'+legacy+'</hp:default></hp:switch>' : object;
}
module.exports = {chartXml, patchChart, controlXml};

return module.exports;})();
window.MGHwpxFont=(()=>{const module={exports:{}};
"use strict";

const cuts = ["Thin","ExtraLight","Light","Regular","Medium","SemiBold","Bold","ExtraBold","Black"];
const namedCut = /[\s-]+(thin|extra[ -]?light|ultra[ -]?light|light|regular|medium|semi[ -]?bold|demi[ -]?bold|bold|extra[ -]?bold|ultra[ -]?bold|black|heavy)$/i;
const pretendard = /^(?:Pretendard|프리텐다드)(?:\s*Variable)?$/i;
const kopub = /^(KoPub(?:World)?)\s*(바탕(?:체)?|돋움(?:체)?|Batang|Dotum)$/i;

function cutWeight(face) {
  const match = namedCut.exec(face || "");
  if (!match) return null;
  const cut = match[1].toLowerCase().replace(/[ -]/g, "").replace("ultra", "extra").replace("demi", "semi").replace("heavy", "black");
  return (cuts.findIndex(value => value.toLowerCase() === cut) + 1) * 100;
}
function baseFamily(face) {
  return face?.replace(namedCut, "") || "";
}
function nativeFont(face, cssWeight, bold, exactWeight) {
  const named = cutWeight(face);
  const base = named ? baseFamily(face) : face;
  if (pretendard.test(base)) {
    const weight = named || cssWeight || (bold ? 700 : 400);
    const step = Math.min(9, Math.max(1, Math.round(weight / 100)));
    // Windows groups the regular and bold cuts in one family. Its other cuts
    // expose separate legacy family names in the static font's name table.
    if (step === 4 || step === 7) return {face:"Pretendard", bold:step === 7 || !!bold};
    return {face:"Pretendard " + cuts[step - 1], bold:!!bold && (cssWeight == null || named != null && (!exactWeight || cssWeight !== named))};
  }
  const ko = kopub.exec(base);
  if (ko && !named) {
    // 2.6.31: 굵기를 따로 주지 않은 글자와 보통 굵기(400)는 Light(문결 기본 글꼴 KoPub 바탕 Light와 같게)
    const cut = cssWeight == null || cssWeight < 450 ? "Light" : cssWeight < 550 ? "Medium" : "Bold";
    const family = /^kopubworld$/i.test(ko[1]) ? "KoPubWorld" : "KoPub";
    return {face:family + (/바탕|batang/i.test(ko[2]) ? "바탕체 " : "돋움체 ") + cut, bold:!!bold && cssWeight == null};
  }
  return {face, bold:!!bold && !(exactWeight && named && cssWeight === named)};
}
module.exports = { cutWeight, baseFamily, nativeFont };

return module.exports;})();
window.MGHwpx=Object.assign({},(()=>{const module={exports:{}};
// 한글 문서(.hwpx) 쓰기: 문결 본문 HTML과 쪽 설정을 한컴 OWPML(zip 묶음)로 바꾼다.
// 한글이 저장한 문서의 파일 목록·이름공간·머리 정보(header.xml) 짜임을 그대로 따른다.
// 줄 배치 계산값(linesegarray)은 넣지 않는다 — 한글이 열 때 줄을 다시 나눈다.
// 단위: 한글 단위(HWPUNIT, 1/7200인치). 1mm = 283.465, 1pt = 100, 1px(96dpi) = 75. 글자 크기 10pt = 1000.
// 쓰는 것: htmlToHwpx(html, settings, { title }) → Promise<Buffer>
"use strict";


const MM = 7200 / 25.4;
const chartCodec = typeof window === "object" && window.MGHwpxChart || require("./hwpx-chart");
const hwpxFont = typeof window === "object" && window.MGHwpxFont || require("./hwpx-font");
const PX = 75;
const NS = 'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>';
const LANGS = ["HANGUL", "LATIN", "HANJA", "JAPANESE", "OTHER", "SYMBOL", "USER"];
const ALL7 = value => LANGS.map((lang, i) => `${lang.toLowerCase()}="${Array.isArray(value) ? value[i] : value}"`).join(" ");
// 브라우저는 변환 코드를 먼저 불러온다. 편집기가 준비되어 변환할 때 공통 검증기를 찾는다.
const charInfo = () => typeof window === "object" && window.MGHwpChar || require("./src/hwp-char");

// ---------------------------------------------------------------- 작은 도구
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const R = Math.round;
// XML 1.0에 넣을 수 없는 글자와 폭 없는 공백은 뺀다
const cleanText = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\u200b\u2060\ufeff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
const xesc = (t) => cleanText(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const aesc = (t) => xesc(t).replace(/"/g, "&quot;");

// ---------------------------------------------------------------- HTML 읽기
const VOID = new Set(["br", "img", "hr", "input", "meta", "link", "col", "wbr", "source", "area", "base", "embed", "param", "track"]);
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "noscript"]);
const P_CLOSERS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table", "blockquote", "hr", "pre", "section", "article", "figure", "dl", "header", "footer", "address", "fieldset", "form", "main", "nav", "aside", "details"]);
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", middot: "·", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", bull: "•", copy: "©", reg: "®", trade: "™", times: "×", divide: "÷", deg: "°", plusmn: "±", sect: "§", para: "¶", larr: "←", rarr: "→", uarr: "↑", darr: "↓", hearts: "♥", star: "☆", zwsp: "\u200b", shy: "" };
const decode = (s) => s.indexOf("&") < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (all, e) => {
  if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ""; }
  const v = ENT[e.toLowerCase()];
  return v != null ? v : all;
});

function parseAttrs(s) {
  const a = {};
  const re = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(s))) a[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return a;
}

/** 관대한 HTML 읽개: { tag, attrs, kids } 나무. 글은 { text } */
function parseHtml(src) {
  const root = { tag: "#root", attrs: {}, kids: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const closeUntil = (targets, bounds) => {
    for (let i = stack.length - 1; i > 0; i--) {
      if (targets.includes(stack[i].tag)) { stack.length = i; return; }
      if (bounds.includes(stack[i].tag)) return;
    }
  };
  const text = (t) => {
    if (!t) return;
    const k = top().kids, last = k[k.length - 1];
    if (last && last.text != null) last.text += t; else k.push({ text: t });
  };
  const re = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+|<)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[6] != null) { text(decode(m[6])); continue; }
    if (m[1] != null) { text(m[1]); continue; }
    if (m[2]) {
      const tag = m[2].toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    if (!m[3]) continue;
    const tag = m[3].toLowerCase();
    // 열린 채 남은 문단·목록 항목·칸은 다음 같은 갈래가 열릴 때 닫는다
    if (tag === "li") closeUntil(["li"], ["ul", "ol", "table"]);
    else if (tag === "dt" || tag === "dd") closeUntil(["dt", "dd"], ["dl", "table"]);
    else if (tag === "td" || tag === "th") closeUntil(["td", "th"], ["tr", "table"]);
    else if (tag === "tr") closeUntil(["tr"], ["table"]);
    else if (tag === "thead" || tag === "tbody" || tag === "tfoot") closeUntil(["thead", "tbody", "tfoot"], ["table"]);
    if (P_CLOSERS.has(tag)) closeUntil(["p"], ["div", "td", "th", "li", "blockquote", "table", "section", "article"]);
    const node = { tag, attrs: parseAttrs(m[4] || ""), kids: [] };
    top().kids.push(node);
    if (RAW.has(tag)) { // 안의 글은 읽지 않고 건너뛴다
      const end = new RegExp(`</${tag}\\s*>`, "ig");
      end.lastIndex = re.lastIndex;
      const e = end.exec(src);
      re.lastIndex = e ? end.lastIndex : src.length;
      continue;
    }
    if (!VOID.has(tag) && !m[5]) stack.push(node);
  }
  return root;
}

// ---------------------------------------------------------------- CSS 값
function parseStyle(s) {
  const out = {};
  for (const part of String(s || "").split(";")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    const v = part.slice(i + 1).replace(/!important/i, "").trim();
    if (!k || !v) continue;
    out[k] = v;
    if (k === "text-decoration") {
      out["text-decoration-line"] = v.split(/\s+/).filter(value => /^(none|underline|overline|line-through)$/.test(value)).join(" ") || "none";
      // 줄임 표기(underline rgb(…))에 든 색
      const color = v.replace(/\b(none|underline|overline|line-through|solid|double|dotted|dashed|wavy|auto|from-font)\b/g, "").trim();
      if (color && !out["text-decoration-color"]) out["text-decoration-color"] = color;
    }
    if (k === "margin" || k === "padding") {
      const values = v.split(/\s+/);
      if (values.length > 4) continue;
      const [top, right = top, bottom = top, left = right] = values;
      for (const [side, value] of Object.entries({ top, right, bottom, left })) out[`${k}-${side}`] = value;
    }
  }
  return out;
}

function tocOptions(raw) {
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out = {};
  for (const key of ["outline", "styles", "numbered", "dots", "pageNumbers", "links"]) if (typeof value[key] === "boolean") out[key] = value[key];
  out.depth = clamp(parseInt(value.depth, 10) || 3, 1, 10);
  if (typeof value.title === "string") out.title = value.title.slice(0, 160);
  return out;
}

function linkTarget(raw) {
  const value = String(raw || "").trim();
  return /^(?:https?:\/\/|mailto:)[^\u0000-\u0020<>]+$/i.test(value) || /^#[^\s<>]+$/.test(value) ? value : null;
}

function bookmarkName(raw) {
  const value = String(raw || "");
  return value && value.length <= 1024 && !/[\u0000-\u001f]/.test(value) ? value : null;
}
const NAMED = { black: "000000", white: "FFFFFF", red: "FF0000", green: "008000", blue: "0000FF", yellow: "FFFF00", gray: "808080", grey: "808080", silver: "C0C0C0", maroon: "800000", purple: "800080", fuchsia: "FF00FF", magenta: "FF00FF", lime: "00FF00", olive: "808000", navy: "000080", teal: "008080", aqua: "00FFFF", cyan: "00FFFF", orange: "FFA500", pink: "FFC0CB", brown: "A52A2A", gold: "FFD700", darkgray: "A9A9A9", lightgray: "D3D3D3", darkred: "8B0000", darkblue: "00008B", darkgreen: "006400", skyblue: "87CEEB", violet: "EE82EE", indigo: "4B0082", crimson: "DC143C", coral: "FF7F50", tomato: "FF6347", khaki: "F0E68C", beige: "F5F5DC", ivory: "FFFFF0", lavender: "E6E6FA", salmon: "FA8072", tan: "D2B48C", chocolate: "D2691E", orchid: "DA70D6", plum: "DDA0DD", turquoise: "40E0D0", lightyellow: "FFFFE0", lightblue: "ADD8E6", lightgreen: "90EE90", lightpink: "FFB6C1" };
/** CSS 색 → "#RRGGBB", 투명이면 "none", 모르면 null */
function cssColor(v) {
  if (!v) return null;
  v = String(v).trim().toLowerCase();
  if (v === "transparent" || v === "none") return "none";
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) { if (h.length === 4 && h[3] === "0") return "none"; h = h.slice(0, 3).split("").map((c) => c + c).join(""); }
    else if (h.length === 8) { if (h.slice(6) === "00") return "none"; h = h.slice(0, 6); }
    else if (h.length !== 6) return null;
    return "#" + h.toUpperCase();
  }
  m = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (m) {
    const ch = (x) => clamp(R(x.endsWith("%") ? parseFloat(x) * 2.55 : parseFloat(x)), 0, 255);
    if (m[4] != null && parseFloat(m[4]) === 0) return "none";
    return "#" + [m[1], m[2], m[3]].map((x) => ch(x).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  return NAMED[v] ? "#" + NAMED[v] : null;
}
/** CSS 길이 → 한글 단위. em은 글자 크기(pt) 기준, %는 ref(한글 단위) 기준 */
function cssLen(v, emPt, ref) {
  const m = /^(-?[\d.]+)\s*(px|pt|mm|cm|in|em|rem|%|q)?$/i.exec(String(v || "").trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return null;
  switch ((m[2] || "px").toLowerCase()) {
    case "pt": return n * 100;
    case "mm": return n * MM;
    case "cm": return n * MM * 10;
    case "q": return n * MM / 4;
    case "in": return n * 7200;
    case "em": case "rem": return n * emPt * 100;
    case "%": return ref != null ? n / 100 * ref : null;
    default: return n * PX;
  }
}

// Chromium은 calc 안의 pt를 px로 바꾸거나, 0pt를 더한 식을 1em으로 줄인다.
// 사용자가 비율이나 고정값을 직접 지정했다면 남아 있는 예전 속성보다 그 값을 따른다.
function relativeLine(v, raw) {
  const min = /^max\(\s*1em\s*,\s*(\d+(?:\.\d+)?(?:px|pt))\s*\)$/i.exec(v);
  const gap = /^calc\(\s*1em\s*\+\s*(\d+(?:\.\d+)?(?:px|pt))\s*\)$/i.exec(v);
  if (min || gap) return { type: min ? "AT_LEAST" : "BETWEEN_LINES", value: clamp(R(cssLen((min || gap)[1])), 0, 409600) };
  if (!raw || raw.length > 128 || !/^(?:calc\(|max\(|1em$)/i.test(v)) return null;
  try {
    const { type, value } = JSON.parse(raw);
    if (["AT_LEAST", "BETWEEN_LINES"].includes(type) && Number.isInteger(value) && value >= 0 && value <= 409600 && (v !== "1em" || !value)) return { type, value };
  } catch {}
  return null;
}
const HWP_TABLE_SIDES = ["left", "right", "top", "bottom"];
const HWP_TABLE_LINE = { solid: "SOLID", dashed: "DASH", dotted: "DOT", double: "DOUBLE_SLIM", groove: "SOLID", ridge: "SOLID", inset: "SOLID", outset: "SOLID" };

function edgeValue(style, prefix, side, suffix = "") {
  const key = suffix ? `${prefix}-${suffix}` : prefix;
  const exact = style[`${prefix}-${side}${suffix ? `-${suffix}` : ""}`];
  if (exact) return exact;
  const match = String(style[key] || "").match(/(?:rgba?\([^)]+\)|\S+)/g) || [];
  const sideIndex = { top: 0, right: 1, bottom: 2, left: 3 }[side];
  return match[sideIndex] ?? match[sideIndex % 2] ?? match[0];
}

function tableBorder(style, side, fallback, emPt) {
  const shorthand = style[`border-${side}`] || style.border || "";
  const kind = (edgeValue(style, "border", side, "style") || /\b(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)\b/i.exec(shorthand)?.[1] || "").toLowerCase();
  if (kind === "none" || kind === "hidden") return null;
  if (!HWP_TABLE_LINE[kind]) return fallback;
  const length = edgeValue(style, "border", side, "width") || /^([\d.]+\s*(?:px|mm|pt|cm|in)?)(?=\s|$)/i.exec(shorthand)?.[1];
  const width = cssLen(length, emPt) ?? 0.12 * MM;
  const color = cssColor(edgeValue(style, "border", side, "color") || /(?:#[a-f0-9]{3,8}|rgba?\([^)]+\)|\b[a-z]+)\s*$/i.exec(shorthand)?.[0]?.trim()) || "#000000";
  if (width <= 0 || color === "none") return null;
  return { type: HWP_TABLE_LINE[kind], width: `${Math.min(10, width / MM).toFixed(3)} mm`, color };
}
const FONT_KEYWORD = { "xx-small": 7, "x-small": 7.5, small: 10, medium: 12, large: 13.5, "x-large": 18, "xx-large": 24, "xxx-large": 36 };
function cssFontSize(v, parentPt, basePt) {
  v = String(v || "").trim().toLowerCase();
  if (FONT_KEYWORD[v]) return FONT_KEYWORD[v];
  if (v === "smaller") return parentPt / 1.2;
  if (v === "larger") return parentPt * 1.2;
  const m = /^([\d.]+)\s*(px|pt|em|rem|%)?$/.exec(v);
  if (!m) return null;
  const n = parseFloat(m[1]);
  switch (m[2] || "px") {
    case "pt": return n;
    case "em": return n * parentPt;
    case "rem": return n * basePt;
    case "%": return n / 100 * parentPt;
    default: return n * 0.75;
  }
}

// ---------------------------------------------------------------- 글꼴 이름
// 화면 전용 별칭과 일반 CSS 계열만 실제 HWPX 글꼴 이름으로 바꾼다.
const FONT_MAP = [
  [/^(산돌고딕\s*neo|malgun\s*gothic|sans-serif|system-ui|-apple-system|blinkmacsystemfont|mg sans)$/i, "맑은 고딕"],
  [/^(hcr\s*batang|함초롬\s*바탕)$/i, "함초롬바탕"],
  [/^(hcr\s*dotum|함초롬\s*돋움)$/i, "함초롬돋움"],
  [/^kopub\s*바탕$/i, "KoPub바탕체"],
  [/^kopub\s*돋움$/i, "KoPub돋움체"],
  [/^(batangche|바탕체)$/i, "바탕체"],
  [/^(batang|바탕|serif)$/i, "바탕"],
  [/^(gulimche|굴림체|monospace)$/i, "굴림체"],
  [/^(gulim|굴림)$/i, "굴림"],
  [/^(dotum|돋움)$/i, "돋움"],
  [/^(nanumgothic|나눔고딕)$/i, "나눔고딕"],
  [/^(nanummyeongjo|나눔명조)$/i, "나눔명조"],
];
const SERIF_FACE = /바탕|명조|serif|batang|myeongjo/i;
function faceOf(family) {
  const first = /^\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^,]+))/.exec(String(family || ""));
  if (!first) return null;
  const name = (first[1] ?? first[2] ?? first[3]).replace(/\\([\da-f]{1,6})(?:\r\n|[\t\n\r\f ])?|\\([^\n\r\f])/gi, (_match, hex, escaped) => {
    if (!hex) return escaped;
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
  }).trim();
  if (!name) return null;
  for (const [re, face] of FONT_MAP) if (re.test(name)) return face;
  return name;
}

// 원본 글자 모양 중 화면에서 바꾸지 않은 속성만 남긴다. 편집 중 새로 감싼 span은
// 같은 글꼴을 다시 지정하더라도 조상에 저장된 언어별 글꼴보다 우선한다.
function preservedChar(source, c, family, weight, size, base = false) {
  const m = charInfo().read(source);
  if (!m) return null;
  const i = charInfo().scripts.indexOf(m.s), original = m.f[i];
  const shown = faceOf(JSON.stringify(original));
  const cssWeight = c.weight || (c.bold ? 700 : 400);
  const originalWeight = m.b ? 700 : hwpxFont.cutWeight(original) || 400;
  // 화면의 묶음 이름·굵기별 이름 변환은 사용자가 글꼴을 바꾼 경우와 구별한다.
  const grouped = /^KoPub(?:World)?\s*(?:바탕체?|돋움체?|Batang|Dotum)$/i.test(original) &&
    hwpxFont.nativeFont(shown,originalWeight,false,true).face === c.face;
  const pretendard = !m.b && /^Pretendard$/i.test(hwpxFont.baseFamily(original)) && c.face === "Pretendard";
  if (!family || c.face !== shown && c.face !== original && !grouped && !pretendard) delete m.f;
  if (!m.f || !weight || cssWeight !== originalWeight) {
    delete m.b;
    if (weight && cssWeight !== 400 && cssWeight !== 700) delete m.f;
  }
  // 문서 설정은 글자 크기 자체를, span은 언어별 상대 크기를 반영한 표시 크기를 담는다.
  if (base) m.base = true;
  else {
    if (!size || Math.abs(c.size * 100 - m.z * (m.q?.[i] || 100) / 100) > 0.01) delete m.q;
    if (m.r && R(c.ratio || 100) !== m.r[i]) delete m.r;
    if (m.p && R(c.spacing || 0) !== m.p[i]) delete m.p;
  }
  return m;
}

// ---------------------------------------------------------------- 그림 크기
function imageInfo(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u16be = (i) => (buf[i] << 8) | buf[i + 1];
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: "png", mime: "image/png", w: view.getUint32(16), h: view.getUint32(20) };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    for (let i = 2; i + 9 < buf.length;) {
      if (buf[i] !== 0xff) { i++; continue; }
      const mk = buf[i + 1];
      if (mk === 0xd8 || mk === 0x01 || (mk >= 0xd0 && mk <= 0xd7) || mk === 0xff) { i += mk === 0xff ? 1 : 2; continue; }
      const len = u16be(i + 2);
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { ext: "jpg", mime: "image/jpeg", w: u16be(i + 7), h: u16be(i + 5) };
      i += 2 + len;
    }
    return { ext: "jpg", mime: "image/jpeg", w: 0, h: 0 };
  }
  if (buf.length > 10 && buf[0] === 71 && buf[1] === 73 && buf[2] === 70) return { ext: "gif", mime: "image/gif", w: view.getUint16(6, true), h: view.getUint16(8, true) };
  if (buf.length > 26 && buf[0] === 0x42 && buf[1] === 0x4d) return { ext: "bmp", mime: "image/bmp", w: Math.abs(view.getInt32(18, true)), h: Math.abs(view.getInt32(22, true)) };
  return null;
}

// ---------------------------------------------------------------- zip
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** entries: [{ name, data(Buffer), store }] → zip 바이트. 첫 항목(mimetype)은 압축하지 않는다 */
function makeZip(entries, when = new Date()) {
  const zlib = require("zlib");
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, "utf8");
    const crc = crc32(raw);
    const body = e.store ? raw : zlib.deflateRawSync(raw, { level: 9 });
    const method = e.store ? 0 : 8;
    const flag = /[^\x20-\x7e]/.test(e.name) ? 0x0800 : 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flag, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flag, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    parts.push(lh, name, body);
    central.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

/** 흰색 PNG(RGB 8비트) — 미리보기 그림 자리 채움 */
const PNG_CACHE = new Map();
function blankPng(w, h) {
  const zlib = require("zlib");
  const key = `${w}x${h}`;
  if (PNG_CACHE.has(key)) return PNG_CACHE.get(key);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; // 8비트 RGB, 압축·거르기·엮기 0
  const stride = 1 + w * 3;
  const raw = Buffer.alloc(stride * h, 255);
  for (let y = 0; y < h; y++) raw[y * stride] = 0; // 줄마다 거르기 없음
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  PNG_CACHE.set(key, png);
  return png;
}

// ---------------------------------------------------------------- 쪽 설정
const PAPERS = { A3: [297, 420], A4: [210, 297], A5: [148, 210], B5: [182, 257], B4: [257, 364], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
const NUMBER_POS = { "bottom-center": ["BOTTOM_CENTER", "CENTER", false], "bottom-right": ["BOTTOM_RIGHT", "RIGHT", false], "bottom-left": ["BOTTOM_LEFT", "LEFT", false], "top-center": ["TOP_CENTER", "CENTER", true], "top-right": ["TOP_RIGHT", "RIGHT", true], "top-left": ["TOP_LEFT", "LEFT", true], "top-inside": ["INSIDE_TOP", "LEFT", true], "top-outside": ["OUTSIDE_TOP", "RIGHT", true], "bottom-inside": ["INSIDE_BOTTOM", "LEFT", false], "bottom-outside": ["OUTSIDE_BOTTOM", "RIGHT", false] };
const PAGE_TYPES = ["BOTH", "ODD", "EVEN"];
const pageShape = (value, fallback = "DIGIT") => /^[A-Z0-9_]{1,35}$/.test(value || "") ? value : fallback;
const fieldText = (value) => typeof value === "string" ? Array.from(value.replace(/[\u0000-\u001f]/g, "")).slice(0, 16).join("") : "";

function captionData(node) {
  const value = node.attrs["data-hwp-caption"];
  if (value && value.length <= 2048) {
    try {
      const data = JSON.parse(value);
      if (data && typeof data === "object" && !Array.isArray(data) && Object.values(data).every(v => typeof v === "string" || typeof v === "number")) return data;
    } catch { /* 연결 정보가 없어도 편집한 캡션 글은 남긴다. */ }
  }
  return {};
}

function normNoteFormat(v, foot) {
  v = v && typeof v === "object" ? v : {};
  const code = (value, d) => typeof value === "string" && /^[A-Z0-9_]{1,45}$/.test(value) ? value : d;
  const text = (value, d) => typeof value === "string" ? Array.from(value).slice(0, 16).join("") : d;
  const number = (value, d, lo, hi) => Number.isFinite(value) ? clamp(value, lo, hi) : d;
  return {
    format: code(v.format, "DIGIT"), prefix: text(v.prefix, ""), suffix: text(v.suffix, ")"), userChar: text(v.userChar, ""), sup: v.sup === true,
    start: R(number(v.start, 1, 1, 65535)), numbering: code(v.numbering, "CONTINUOUS"),
    placement: code(v.placement, foot ? "EACH_COLUMN" : "END_OF_DOCUMENT"), beneathText: v.beneathText === true,
    between: R(number(v.between, foot ? 283 : 0, 0, 7200)), above: R(number(v.above, 850, 0, 7200)), below: R(number(v.below, 567, 0, 7200)),
    lineLen: R(number(v.lineLen, foot ? -1 : 14692344, -1, 14692344)), lineType: code(v.lineType, "SOLID"),
    lineWidth: number(v.lineWidth, 0.12, 0.01, 5), lineColor: /^#[0-9a-f]{6}$/i.test(v.lineColor || "") ? v.lineColor : "#000000",
  };
}

function noteNumberXml(f) {
  return `<hp:autoNumFormat type="${f.format}" userChar="${aesc(f.userChar)}" prefixChar="${aesc(f.prefix)}" suffixChar="${aesc(f.suffix)}" supscript="${f.sup ? 1 : 0}"/>`;
}

function notePrXml(f, foot) {
  const tag = foot ? "footNotePr" : "endNotePr";
  return `<hp:${tag}>${noteNumberXml(f)}<hp:noteLine length="${f.lineLen}" type="${f.lineType}" width="${f.lineWidth} mm" color="${f.lineColor}"/><hp:noteSpacing betweenNotes="${f.between}" belowLine="${f.below}" aboveLine="${f.above}"/><hp:numbering type="${f.numbering}" newNum="${f.start}"/><hp:placement place="${f.placement}" beneathText="${f.beneathText ? 1 : 0}"/></hp:${tag}>`;
}

const DEFAULT_NOTE_STYLE = '<p style="font-family:함초롬바탕;font-size:9pt;font-weight:400;font-style:normal;color:#000000;text-align:justify;line-height:1.3;margin-left:13.1pt;margin-right:0pt;text-indent:-13.1pt;margin-top:0pt;margin-bottom:0pt"><br></p>';
function normSettings(v) {
  v = v && typeof v === "object" ? v : {};
  const m = v.margins || {};
  const n = (x, d, lo = 0, hi = 200) => (x === null || x === "" || !Number.isFinite(Number(x)) ? d : clamp(Number(x), lo, hi));
  const dims = [Number(v.paperDimensions?.width), Number(v.paperDimensions?.height)].sort((a, b) => a - b);
  const paperDimensions = dims.every((x) => Number.isFinite(x) && x >= 30 && x <= 2000) ? dims : null;
  return {
    paper: Object.hasOwn(PAPERS, v.paper) ? v.paper : paperDimensions ? "custom" : "A4",
    paperDimensions,
    landscape: v.orientation === "landscape",
    margins: { top: n(m.top, 20, 0, 1000), bottom: n(m.bottom, 15, 0, 1000), left: n(m.left, 30, 0, 1000), right: n(m.right, 30, 0, 1000), header: n(m.header, 15, 0, 1000), footer: n(m.footer, 15, 0, 1000) },
    headerText: typeof v.headerText === "string" ? v.headerText.slice(0, 250) : "",
    footerText: typeof v.footerText === "string" ? v.footerText.slice(0, 250) : "",
    pageNumbers: v.pageNumbers === true,
    numberPos: NUMBER_POS[v.numberPos] ? v.numberPos : "bottom-center",
    numberFormat: ["plain", "dash", "page", "total"].includes(v.numberFormat) ? v.numberFormat : "plain",
    numberStart: R(n(v.numberStart, 1, 0, 65535)),
    numberShape: pageShape(v.numberShape),
    numberSide: fieldText(v.numberSide),
    firstPageVisibility: Object.fromEntries(["header", "footer", "number"].map((key) => [key, v.firstPageVisibility?.[key] === true])),
    pageAreas: Object.fromEntries(["header", "footer"].map((kind) => [kind, Object.fromEntries(PAGE_TYPES.flatMap((type) => {
      const entry = v.pageAreas?.[kind]?.[type];
      return typeof entry?.html === "string" ? [[type, entry.html.slice(0, 300000)]] : [];
    }))])),
    baseSize: n(v.baseSize, 11, 6, 72),
    font: typeof v.font === "string" && v.font.trim() ? v.font : null,
    fontWeight: Number(v.fontWeight) >= 1 && Number(v.fontWeight) <= 1000 ? Number(v.fontWeight) : null,
    hwpDefaultChar: charInfo().read(v.hwpDefaultChar),
    hwpStyles: Array.isArray(v.hwpStyles) ? v.hwpStyles.slice(0, 256) : [],
    noteFormat: { footnote: normNoteFormat(v.noteFormat?.footnote, true), endnote: normNoteFormat(v.noteFormat?.endnote, false) },
    noteStyles: Object.fromEntries(["footnote", "endnote"].map((kind) => [kind, typeof v.noteStyles?.[kind] === "string" && v.noteStyles[kind].trim() ? v.noteStyles[kind].slice(0, 10000) : DEFAULT_NOTE_STYLE])),
    columns: R(n(v.columns, 1, 1, 8)),
    columnGap: n(v.columnGap, 10, 0, 1000),
  };
}

// ---------------------------------------------------------------- 문서 만들기
const BLOCK = new Set(["p", "div", "section", "article", "header", "footer", "main", "nav", "aside", "address", "figure", "figcaption", "center", "pre", "dl", "dt", "dd", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "ul", "ol", "li", "details", "summary", "form", "fieldset", "legend", "hgroup", "menu", "caption"]);
const PARA_LIKE = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "dt", "dd", "pre", "figcaption", "caption", "summary", "legend"]);
const SKIP = new Set(["script", "style", "template", "head", "title", "meta", "link", "noscript", "iframe", "object", "embed", "video", "audio", "canvas", "svg", "math", "button", "select", "input", "textarea", "colgroup", "col", "area", "map"]);
// 문결 편집 화면(app.css)의 제목 모양: [크기pt, 줄 간격%, 위 여백em, 아래 여백em]
const HEADING = { h1: [24, 125, 0.2, 0.35], h2: [16, 135, 1.3, 0.45], h3: [13, 140, 1.1, 0.35], h4: [11.5, 160, 1, 0.3] };
const ALIGN = { left: "LEFT", start: "LEFT", right: "RIGHT", end: "RIGHT", center: "CENTER", justify: "JUSTIFY", "-webkit-center": "CENTER" };

class Builder {
  constructor(s, title, final, decodeImage) {
    this.decodeImage = decodeImage;
    this.s = s;
    this.title = String(title || "제목 없는 문서");
    this.final = !!final; // 변경 내용 추적을 최종본으로(지운 글 빼고 넣은 글은 보통 글로)
    this.faces = []; this.faceIdx = new Map();
    this.charPrs = []; this.charIdx = new Map();
    this.paraPrs = []; this.paraIdx = new Map();
    this.fills = []; this.fillIdx = new Map();
    this.bins = [];
    this.imageBytes = 0;
    this.notes = { foot: 0, end: 0 };
    this.editorMeta = { version: 1, paragraphs: {} };
    this.comments = new Map();
    this.editorComments = Object.create(null);
    this.editorCharts = Object.create(null);
    this.nativeCharts = [];
    this.listNumberings = [];
    this.listBullets = [];
    this.bookmarkNames = new Map();
    this.seq = 0;
    // 쪽 크기(세로 기준). 한글은 가로 쪽도 너비·높이는 그대로 두고 방향(NARROWLY)만 바꾼다
    const [pw, ph] = s.paperDimensions || PAPERS[s.paper];
    this.pageW = !s.paperDimensions && s.paper === "A4" ? 59528 : R(pw * MM);
    this.pageH = !s.paperDimensions && s.paper === "A4" ? 84186 : R(ph * MM);
    const mg = s.margins;
    this.mg = { top: R(mg.top * MM), bottom: R(mg.bottom * MM), left: R(mg.left * MM), right: R(mg.right * MM), header: R(mg.header * MM), footer: R(mg.footer * MM) };
    const visW = s.landscape ? this.pageH : this.pageW;
    const visH = s.landscape ? this.pageW : this.pageH;
    this.colGap = s.columns > 1 ? R(s.columnGap * MM) : 0;
    this.bodyW = Math.max(2000, visW - this.mg.left - this.mg.right);
    this.colW = Math.max(2000, R((this.bodyW - this.colGap * (s.columns - 1)) / s.columns));
    this.bodyH = Math.max(2000, visH - this.mg.top - this.mg.bottom - this.mg.header - this.mg.footer);
    this.face0 = faceOf(s.font || '"산돌고딕 Neo"') || "맑은 고딕";
    // 꼭 있어야 하는 모양: 테두리 1(쪽 테두리용)·2(글자·문단용 빈 칠), 글자 0, 문단 0
    this.fill({ brush: false });
    this.fill({ brush: true });
    this.base = { size: s.baseSize, face: this.face0, weight: s.fontWeight, exactWeight: s.fontWeight != null, bold: s.fontWeight >= 600, color: "#000000", shade: "none" };
    if (s.hwpDefaultChar) this.base.native = preservedChar(s.hwpDefaultChar, this.base, s.font, s.fontWeight, true, true);
    this.charPr({ ...this.base, useFontSpace: false });
    this.paraPr({ align: "JUSTIFY", lh: 160, keepWord: false });
    this.noteBase = { size: 9, face: "함초롬바탕", useFontSpace: false };
    this.styles = this.hanStyles();
    this.restoreStyles();
  }

  // 빈 문단 하나로 보관한 원래 문단·글자 모양을 본문과 같은 방법으로 변환한다.
  // 사용자 스타일을 먼저 모두 등록해야 아직 사용하지 않은 다음 스타일도 참조할 수 있다.
  restoreStyles() {
    const text = s => typeof s === "string" ? cleanText(s).trim().slice(0, 128) : "";
    this.s.hwpStyles.forEach((entry, id) => {
      if (!entry || id === 12 || id > this.styles.length || typeof entry.html !== "string" ||
          entry.html.length > 8192 || !/^<p(?:\s[^<>]*)?><br\s*\/?><\/p>$/i.test(entry.html)) return;
      const node = parseHtml(entry.html).kids[0], preset = this.styles[id];
      if (node?.tag !== "p") return;
      const name = preset?.name || text(entry.name) || text(entry.engName);
      if (!name) return;
      const next = Number.isInteger(entry.next) ? entry.next : id;
      // 주석 창에서 별도로 바꾼 각주·미주 서식을 우선한다.
      if (id === 14 || id === 15) { preset.next = next; return; }
      const chars = this.charFrom(node, this.base, true);
      const ctx = { bs: { align: "JUSTIFY", lh: 160, keepWord: false }, width: this.colW };
      const { b, own } = this.blockFrom(node, ctx, chars, preset?.bs);
      const level = Number(node.attrs["data-toc-outline"]);
      if (Number.isInteger(level) && level >= 1 && level <= 10) b.listHeading = { type: "OUTLINE", id: 0, level: level - 1 };
      const bs = { ...b, ...own };
      this.styles[id] = { name, eng: preset?.eng || text(entry.engName), type: "PARA", next, bs, pp: this.paraPr(bs),
        chars: id === 0 ? this.base : chars, cs: id === 0 ? 0 : this.charPr(chars) };
    });
  }

  // 한글 기본 문서의 순서로 등록한다. 문서 글꼴은 바탕글 정의와 본문에 남긴다.
  // 편집기에서 직접 바꾼 문단·글자 속성은 아래 기본값보다 우선한다.
  hanStyles() {
    const s = this.s;
    const batang = { size: 10, face: "함초롬바탕", useFontSpace: false };
    const dotum = { ...batang, face: "함초롬돋움" };
    const standard = { align: "JUSTIFY", lh: 160, keepWord: false };
    const style = (name, eng, chars = batang, para = {}, type = "PARA") => {
      const bs = { ...standard, ...para };
      return { name, eng, type, chars, bs, pp: this.paraPr(bs), cs: this.charPr(chars) };
    };
    const noteStyle = (kind, name, eng) => {
      const paragraph = parseHtml(s.noteStyles[kind] || "").kids.find((node) => node.tag === "p");
      const cs = paragraph ? this.charFrom(paragraph, this.noteBase) : this.noteBase;
      const ctx = { cs, bs: { ...standard, lh: 130, left: 0, right: 0, indent: 0 }, width: this.colW };
      const block = paragraph ? this.blockFrom(paragraph, ctx, cs) : { b: ctx.bs, own: { prev: 0, next: 0 } };
      return style(name, eng, cs, { ...block.b, ...block.own });
    };
    return [
      { ...style("바탕글", "Normal"), cs: 0 },
      style("본문", "Body", { ...this.base, size: 10, useFontSpace: false }, { left: 1500 }),
      ...Array.from({ length: 10 }, (_, level) => style("개요 " + (level + 1), "Outline " + (level + 1), batang, {
        left: (level + 1) * 1000, tab: 1, listHeading: { type: "OUTLINE", id: 0, level },
      })),
      style("쪽 번호", "Page Number", dotum, {}, "CHAR"),
      style("머리말", "Header", { ...dotum, size: 9 }, { lh: 150, keepWord: true }),
      noteStyle("footnote", "각주", "Footnote"),
      noteStyle("endnote", "미주", "Endnote"),
      style("메모", "Memo", { ...dotum, size: 9, spacing: -5 }, { align: "LEFT", lh: 130, keepWord: true }),
      style("차례 제목", "TOC Heading", { ...dotum, size: 16, color: "#2E74B5", ucolor: "#000000", scolor: "#000000" }, { align: "LEFT", prev: 1200, next: 300, keepWord: true, tab: 1 }),
      ...[1, 2, 3].map(n => style("차례 " + n, "TOC " + n, { ...dotum, size: 11 }, {
        align: "LEFT", left: (n - 1) * 1100, next: 700, keepWord: true, tab: 2,
      })),
      style("캡션", "Caption", batang, { lh: 150, next: 800 }),
    ];
  }

  // ---------- 모양 목록(같은 모양은 한 번만 적는다)
  face(name) {
    const f = name || this.face0;
    if (!this.faceIdx.has(f)) { this.faceIdx.set(f, this.faces.length); this.faces.push(f); }
    return this.faceIdx.get(f);
  }
  fill(o) {
    const key = JSON.stringify(o);
    if (!this.fillIdx.has(key)) { this.fills.push(o); this.fillIdx.set(key, this.fills.length); }
    return this.fillIdx.get(key);
  }
  charPr(c) {
    const font = hwpxFont.nativeFont(c.face, c.weight, c.bold, c.exactWeight);
    const k = {
      h: clamp(R(c.size * 100), 100, 409600), f: this.face(font.face), color: c.color || "#000000", shade: c.shade || "none",
      b: font.bold, i: !!c.italic, u: !!c.underline, st: !!c.strike, uc: c.ucolor || c.color || "#000000", sc: c.scolor || c.color || "#000000", sup: !!c.sup && !c.sub, sub: !!c.sub, sp: clamp(R(c.spacing || 0), -50, 50), sym: c.emph ? "DOT_ABOVE" : "NONE",
      fs: c.useFontSpace !== false, kern: c.useKerning === true, ratio: clamp(R(c.ratio || 100), 50, 200),
    };
    const m = c.native;
    if (m) {
      if (m.f) {
        k.f = m.f.map(face => this.face(face));
        // 굵기 이름이 붙은 글꼴과 한글의 별도 '진하게' 속성은 구분한다.
        k.b = m.b ?? !!c.bold;
      }
      if (m.q) { if (!m.base) k.h = m.z; k.rel = m.q; }
      if (m.r) k.ratio = m.r;
      if (m.p) k.sp = m.p;
      if (m.y) k.offset = m.y;
      if (k.u && k.st && m.u && m.k && k.uc.toUpperCase() === m.u.toUpperCase()) k.sc = m.k;
    }
    const key = JSON.stringify(k);
    if (!this.charIdx.has(key)) { this.charIdx.set(key, this.charPrs.length); this.charPrs.push(k); }
    return this.charIdx.get(key);
  }
  paraPr(p) {
    const k = {
      al: p.align || "JUSTIFY", lineType: p.relativeLine?.type || (p.fixedLine > 0 ? "FIXED" : "PERCENT"),
      ls: p.relativeLine?.value ?? (p.fixedLine > 0 ? clamp(R(p.fixedLine), 1, 409600) : clamp(R(p.lh || 170), 1, 1000)),
      l: R(p.left || 0), r: R(p.right || 0), i: R(p.indent || 0), pv: Math.max(0, R(p.prev || 0)), nx: Math.max(0, R(p.next || 0)),
      kn: !!p.keepNext, keepWord: p.keepWord !== false, bf: p.border || 2, bo: p.borderOffset || 0, cn: !!p.connect,
      tab: p.tocDots == null ? p.tab || 0 : p.tocDots ? 3 : 2,
      heading: p.listHeading || null,
      latin: ["KEEP_WORD", "BREAK_WORD", "HYPHENATION"].includes(p.latinBreak) ? p.latinBreak : "KEEP_WORD",
    };
    const key = JSON.stringify(k);
    if (!this.paraIdx.has(key)) { this.paraIdx.set(key, this.paraPrs.length); this.paraPrs.push(k); }
    return this.paraIdx.get(key);
  }
  nextId() { this.seq++; return 1900000000 + this.seq * 7919; }

  // ---------- 글 모양 이어받기
  charFrom(node, parent, preset) {
    const st = parseStyle(node.attrs.style);
    const c = { ...parent };
    const tag = node.tag;
    if (tag === "a" && linkTarget(node.attrs.href)) { c.color = "#0066CC"; c.underline = true; }
    if (tag === "b" || tag === "strong") c.bold = true;
    if (tag === "i" || tag === "em" || tag === "cite" || tag === "var" || tag === "dfn") c.italic = true;
    const cls0 = node.attrs.class || "";
    if (tag === "ins" && /\btrk-ins\b/.test(cls0)) { if (!this.final) { c.underline = true; c.color = "#0058B9"; } } // 변경 내용 추적: 넣은 글
    else if (tag === "u" || tag === "ins") { c.underline = true; c.ucolor = null; }
    if (tag === "del" && /\btrk-del\b/.test(cls0)) { c.strike = true; c.color = "#B0001A"; } // 변경 내용 추적: 지운 글(최종본이면 walk에서 뺀다)
    else if (tag === "s" || tag === "strike" || tag === "del") { c.strike = true; c.scolor = null; }
    if (tag === "sup") { c.sup = true; c.sub = false; }
    if (tag === "sub") { c.sub = true; c.sup = false; }
    if (tag === "mark") c.shade = cssColor(node.attrs["data-mark"]) || "#FFF3A3";
    if (tag === "small") c.size = parent.size / 1.2;
    if (tag === "big") c.size = parent.size * 1.2;
    if (tag === "font") {
      const fs = { 1: 7.5, 2: 10, 3: 12, 4: 13.5, 5: 18, 6: 24, 7: 36 }[node.attrs.size];
      if (fs) c.size = fs;
      if (node.attrs.color) c.color = cssColor(node.attrs.color) || c.color;
      if (node.attrs.face) c.face = faceOf(node.attrs.face) || c.face;
    }
    if (HEADING[tag] || tag === "h5" || tag === "h6") { c.size = HEADING[tag] ? HEADING[tag][0] : this.s.baseSize; c.bold = true; }
    const cls = node.attrs.class || "";
    if (/\bdoc-title\b/.test(cls)) { c.size = 28; c.bold = true; }
    if (/\b(doc-subtitle|paper-deck)\b/.test(cls)) { c.size = 14; c.color = "#6E6E73"; c.bold = false; }
    if (/\bpaper-kicker\b/.test(cls)) { c.size = 9.5; c.bold = true; c.color = "#0071E3"; }
    if (!preset && /\bcaption\b/.test(cls)) { c.size = 9; c.color = "#6E6E73"; }
    if (c.bold !== parent.bold || tag === "b" || tag === "strong") c.weight = null;
    if (tag === "blockquote") c.color = "#424245";
    // 글자에 직접 준 모양
    if (st["font-size"]) { const v = cssFontSize(st["font-size"], parent.size, this.s.baseSize); if (v) c.size = clamp(v, 1, 4096); }
    if (st["font-family"]) c.face = faceOf(st["font-family"]) || c.face;
    const exactFace = node.attrs["data-font-face"]?.trim();
    // 2.6.30: 글꼴을 바꾸면 크로미엄이 같은 덩이의 font-family만 고치고 data-font-face는 남길 수 있다.
    // 그 덩이의 글꼴과 다른 이름이면 옛 이름이라 쓰지 않는다(화면은 Bold인데 한글에는 Light로 저장되던 문제)
    const ownFace = st["font-family"] ? faceOf(st["font-family"]) : null;
    const hasExactFace = exactFace && exactFace.length <= 255 && !/[\u0000-\u001f\u007f]/.test(exactFace) &&
      (!ownFace || [exactFace, hwpxFont.baseFamily(exactFace)].some(name => name.toLowerCase() === ownFace.toLowerCase()));
    if (hasExactFace) c.face = exactFace;
    if (c.face !== parent.face) c.exactWeight = false;
    if (st.color) { const v = cssColor(st.color); if (v && v !== "none") c.color = v; }
    if (st["background-color"] || st.background) { const v = cssColor(st["background-color"] || st.background); if (v) c.shade = v; }
    if (st["font-weight"]) {
      const w = st["font-weight"];
      c.weight = Number(w) >= 1 && Number(w) <= 1000 ? Number(w) : null;
      c.bold = /bold/.test(w) || c.weight >= 600;
      // Pre-picker documents used numeric weights for the extra bold attribute.
      c.exactWeight = Boolean(hasExactFace);
    }
    if (st["font-style"]) c.italic = /italic|oblique/.test(st["font-style"]);
    const deco = st["text-decoration-line"] || st["text-decoration"] || "";
    // 밑줄·취소선 색은 따로 적는다(없으면 글자 색)
    const decoColor = st["text-decoration-color"] ? cssColor(st["text-decoration-color"]) : null;
    const lineColor = decoColor && decoColor !== "none" ? decoColor : null;
    // none은 그 덩이가 스스로 준 줄만 없앤다(바깥 덩이의 밑줄·취소선은 화면에도 그대로 남는다)
    if (/\bnone\b/.test(deco)) { c.underline = !!parent.underline; c.strike = !!parent.strike; c.ucolor = parent.ucolor || null; c.scolor = parent.scolor || null; }
    if (/underline/.test(deco)) { c.underline = true; c.ucolor = lineColor; }
    if (/line-through/.test(deco)) { c.strike = true; c.scolor = lineColor; }
    if (st["vertical-align"] === "super") { c.sup = true; c.sub = false; }
    if (st["vertical-align"] === "sub") { c.sub = true; c.sup = false; }
    if (st["letter-spacing"]) { const v = cssLen(st["letter-spacing"], c.size); if (v != null) c.spacing = v / (c.size * 100) * 100; }
    if (/^[01]$/.test(st["--hwp-font-space"] || "")) c.useFontSpace = st["--hwp-font-space"] === "1";
    if (st["font-kerning"]) c.useKerning = st["font-kerning"] === "normal";
    if (st["font-stretch"] === "normal") c.ratio = 100;
    else if (/^\d+(?:\.\d+)?%$/.test(st["font-stretch"] || "")) c.ratio = clamp(parseFloat(st["font-stretch"]), 50, 200);
    if (st["text-emphasis"] || st["text-emphasis-style"] || st["-webkit-text-emphasis"] || st["-webkit-text-emphasis-style"]) c.emph = !/none/.test(st["text-emphasis"] || st["text-emphasis-style"] || st["-webkit-text-emphasis"] || st["-webkit-text-emphasis-style"]);
    if (node.attrs["data-hwp-char"]) {
      c.native = preservedChar(node.attrs["data-hwp-char"], c, ownFace, st["font-weight"], st["font-size"]);
    } else if (c.native) {
      const m = { ...c.native };
      if (ownFace || hasExactFace || tag === "font" && node.attrs.face) { delete m.f; delete m.b; }
      if (st["font-weight"] || tag === "b" || tag === "strong" || c.bold !== parent.bold) {
        delete m.b;
        if (c.weight && ![400,700].includes(c.weight)) delete m.f;
      }
      if (st["font-size"] || c.size !== parent.size) delete m.q;
      if (st["font-stretch"]) delete m.r;
      if (st["letter-spacing"]) delete m.p;
      if (st["vertical-align"] || tag === "sup" || tag === "sub") delete m.y;
      if (decoColor) { delete m.u; delete m.k; }
      c.native = m;
    }
    return c;
  }

  // ---------- 문단 모양 이어받기(정렬·줄 간격·들여쓰기는 이어지고, 위아래 여백은 그 덩이에만 준다)
  blockFrom(node, ctx, cs, preset) {
    const st = parseStyle(node.attrs.style);
    const tag = node.tag;
    const em = cs.size;
    const b = { ...ctx.bs };
    if (preset) {
      Object.assign(b, preset);
      b.left = ctx.bs.left || 0;
      b.right = ctx.bs.right || 0;
      b.fixedLine = preset.fixedLine;
      b.relativeLine = preset.relativeLine;
    }
    const own = { prev: preset?.prev || 0, next: preset?.next || 0 };
    const cls = node.attrs.class || "";
    if (HEADING[tag] || tag === "h5" || tag === "h6") {
      const h = HEADING[tag] || [this.s.baseSize, 160, 1, 0.3];
      b.align = "LEFT"; b.lh = h[1]; b.fixedLine = null; b.relativeLine = null; b.keepNext = true;
      own.prev = h[2] * em * 100; own.next = h[3] * em * 100;
    }
    if (/\bdoc-title\b/.test(cls)) { b.lh = 120; own.prev = 0; own.next = 0.25 * em * 100; }
    if (/\b(doc-subtitle|paper-deck)\b/.test(cls)) { b.lh = 145; own.next = 1.4 * em * 100; }
    if (/\bpaper-kicker\b/.test(cls)) own.next = 0.6 * em * 100;
    if (!preset && /\bcaption\b/.test(cls)) b.align = "CENTER";
    // 본문 p의 기본 여백은 편집기와 같은 0이다. 차례 항목만 ribbon.css의 아래 간격을 준다.
    if (tag === "p" && /\bdoc-style-toc-(?:[1-9]|10)\b/.test(cls)) own.next = 0.25 * em * 100;
    if (tag === "blockquote") { own.prev = own.next = em * 100; b.left = (b.left || 0) + em * 100 + 300; b.quote = true; }
    if (tag === "li") own.prev = own.next = 0.15 * em * 100;
    if ((tag === "ul" || tag === "ol") && !ctx.list) own.next = 0.6 * em * 100;
    if (tag === "center") b.align = "CENTER";
    if (/\btext-box\b/.test(cls)) { b.box = true; own.prev = own.next = 0.6 * em * 100; }
    const al = node.attrs.align && ALIGN[node.attrs.align.toLowerCase()];
    if (al) b.align = al;
    if (st["text-align"]) {
      let a = ALIGN[st["text-align"].toLowerCase()] || b.align;
      if (a === "JUSTIFY" && /justify/.test(st["text-align-last"] || "")) a = st["text-justify"] === "inter-word" ? "DISTRIBUTE_SPACE" : "DISTRIBUTE";
      else if (a === "JUSTIFY" && /inter-character|distribute/.test(st["text-justify"] || "")) a = "DISTRIBUTE_SPACE";
      b.align = a;
    }
    if (st["line-height"]) {
      const v = st["line-height"].trim();
      b.fixedLine = null;
      b.relativeLine = relativeLine(v, node.attrs["data-hwp-line"]);
      if (/^[\d.]+$/.test(v)) b.lh = parseFloat(v) * 100;
      else if (/%$/.test(v)) b.lh = parseFloat(v);
      else if (v === "normal") b.lh = 160;
      else { const x = cssLen(v, em); if (x > 0) b.fixedLine = x; }
    }
    if (st["word-break"]) b.keepWord = st["word-break"] === "keep-all";
    if (/^[01]$/.test(node.attrs["data-hwp-keep-next"])) b.keepNext = node.attrs["data-hwp-keep-next"] === "1";
    if (st["--hwp-latin-break"]) b.latinBreak = ({ word: "KEEP_WORD", character: "BREAK_WORD", hyphen: "HYPHENATION" })[st["--hwp-latin-break"]] || b.latinBreak;
    const L = (k) => (st[k] != null ? cssLen(st[k], em, ctx.width) : null);
    const ml = L("margin-left") ?? preset?.left, mr = L("margin-right") ?? preset?.right;
    const pl = L("padding-left"), ti = L("text-indent"), mt = L("margin-top"), mb = L("margin-bottom");
    if (ml != null) b.left = (b.left || 0) + ml;
    if (pl != null) b.left = (b.left || 0) + pl;
    if (mr != null) b.right = (b.right || 0) + mr;
    if (ti != null) b.indent = ti;
    if (mt != null) own.prev = mt;
    if (mb != null) own.next = mb;
    return { b, own };
  }

  // ---------- 본문
  build(root) {
    const commentNodes = [];
    const collectBookmarks = (node) => {
      const name = bookmarkName(node.attrs?.["data-bookmark"] || node.attrs?.id);
      if (node.attrs?.id && name) this.bookmarkNames.set(node.attrs.id, name);
      if (node.attrs?.["data-note-kind"] === "comment" && /\binline-note\b/.test(node.attrs.class || "")) commentNodes.push(node);
      for (const child of node.kids || []) collectBookmarks(child);
    };
    collectBookmarks(root);
    for (const node of commentNodes) {
      const json = value => { try { return JSON.parse(value || "null"); } catch { return null; } };
      const stored = json(node.attrs["data-comment-thread"]);
      const id = String(node.attrs["data-comment-id"] || stored?.id || `comment-${this.comments.size + 1}`);
      if (this.comments.has(id)) continue;
      const author = String(node.attrs["data-author"] ?? stored?.author ?? "");
      const createdAt = String(node.attrs["data-time"] ?? stored?.createdAt ?? "");
      const thread = {
        version: 1, id, author, createdAt, updatedAt: String(stored?.updatedAt || createdAt),
        replies: Array.isArray(stored?.replies) ? stored.replies.filter(reply => reply && typeof reply === "object").map(reply => ({
          id: String(reply.id || ""), author: String(reply.author || ""), createdAt: String(reply.createdAt || ""),
          updatedAt: String(reply.updatedAt || ""), text: String(reply.text || ""),
        })) : [],
      };
      this.comments.set(id, { node, id, note: String(node.attrs["data-note"] || ""), thread, native: json(node.attrs["data-comment-native"]) || {}, anchors: [] });
    }
    // Hancom resolves memo ends by their numbered slot when it saves a file.
    // A copied, deleted or reordered memo must not share a slot with another.
    const usedNumbers = new Set();
    for (const comment of this.comments.values()) {
      const n = Number(comment.native.number);
      if (Number.isInteger(n) && n >= 1 && n <= this.comments.size && !usedNumbers.has(n)) {
        comment.number = n;
        usedNumbers.add(n);
      }
    }
    let freeNumber = 1;
    for (const comment of this.comments.values()) {
      if (comment.number) continue;
      while (usedNumbers.has(freeNumber)) freeNumber++;
      comment.number = freeNumber++;
    }
    const collectAnchors = node => {
      const comment = this.comments.get(node.attrs?.["data-comment-id"]);
      if (comment && /\bdoc-style-comment-anchor\b/.test(node.attrs?.class || "")) comment.anchors.push(node);
      for (const child of node.kids || []) collectAnchors(child);
    };
    collectAnchors(root);
    const st = this.state(false);
    const ctx = { cs: this.base, bs: { align: "JUSTIFY", lh: 170, left: 0, right: 0, indent: 0 }, width: this.colW, inCell: false, list: null };
    for (const k of root.kids) this.walk(k, ctx, st);
    st.flush();
    return this.attachCaptions(st.out);
  }

  // 편집기에서는 개체 앞뒤의 문단으로 편집한다. 명시적 캡션과 인접한 개체 하나만
  // 연결한다. 표를 옮기거나 지웠다면 남은 문단은 본문에 그대로 둔다.
  attachCaptions(paras) {
    if (!paras.some(p => p.caption)) return paras;
    const attached = new Set();
    for (let i = 0; i < paras.length; i++) {
      const cap = paras[i].caption;
      if (!cap) continue;
      const start = i;
      while (paras[i + 1]?.caption?.index === i + 1 - start && paras[i + 1].caption.kind === cap.kind && paras[i + 1].caption.side === cap.side) i++;
      const side = ["TOP", "BOTTOM", "LEFT", "RIGHT"].includes(cap.side) ? cap.side : "BOTTOM";
      const before = side === "TOP" || side === "LEFT";
      const target = paras[before ? i + 1 : start - 1];
      const objects = target?.items.filter(item => item.obj && /^<hp:(tbl|pic) /.test(item.xml));
      if (objects?.length !== 1 || objects[0].hasCaption || target.caption) continue;
      const item = objects[0], kind = item.xml.startsWith("<hp:tbl ") ? "tbl" : "pic";
      const margin = /<hp:outMargin [^>]*\/>/.exec(item.xml);
      if ((cap.kind && cap.kind !== kind) || !margin) continue;
      const group = paras.slice(start, i + 1);
      if (group.some(p => p.pageBreak || p.colBreak || p.items.some(it => it.obj))) continue;
      const length = (v, d) => Number.isInteger(+v) && +v >= 0 && +v <= 200000 ? +v : d;
      const width = length(cap.width, 8504), gap = length(cap.gap, 850);
      const last = length(cap.lastWidth, Number(/<hp:sz width="(\d+)"/.exec(item.xml)?.[1]) || width);
      const full = cap.fullSz === "1" || cap.fullSz === "true" ? 1 : 0;
      const content = group.map(p => this.paraXml(p)).join("");
      const xml = `<hp:caption side="${side}" fullSz="${full}" width="${width}" gap="${gap}" lastWidth="${last}">${subList("TOP", 0, 0)}${content}</hp:subList></hp:caption>`;
      const at = margin.index + margin[0].length;
      item.xml = item.xml.slice(0, at) + xml + item.xml.slice(at);
      const text = group.map(plainOf).join(" ");
      item.plain = (before ? [text, item.plain] : [item.plain, text]).filter(Boolean).join(" ");
      item.hasCaption = true;
      group.forEach(p => attached.add(p));
    }
    const body = attached.size ? paras.filter(p => !attached.has(p)) : paras;
    // 표나 그림이 사라졌거나 중간에 다른 문단이 생겼으면 남은 번호는 보이는 글로 고정한다.
    // 연결되지 않은 자동 번호 필드가 한글에서 다른 개체의 번호로 바뀌지 않게 한다.
    for (const p of body) if (p.caption) {
      p.items = p.items.map(it => it.captionNumber ? { k: "t", s: it.plain, cs: it.cs } : it);
    }
    return body;
  }

  state(inCell) {
    const st = {
      out: [], cur: null, prefix: null, pageBreak: false, colBreak: false, inCell,
      ensure(ctx) {
        if (st.cur) return st.cur;
        st.cur = { items: [], bs: { ...ctx.bs, prev: 0, next: 0 }, cs: ctx.cs, forced: false };
        if (st.prefix) {
          if (st.prefix.heading) {
            st.cur.bs.listHeading = st.prefix.heading;
          } else {
            st.cur.items.push({ k: "t", s: st.prefix.text, cs: st.prefix.cs });
            st.cur.bs.indent = -st.prefix.w;
          }
          st.cur.forced = true;
          st.prefix = null;
        }
        return st.cur;
      },
      text(t, ctx) {
        if (ctx.toc && t.includes("\t")) {
          t.split("\t").forEach((part, index) => {
            if (index) st.ensure(ctx).items.push({ k: "tab", cs: ctx.cs });
            if (part) st.text(part, { ...ctx, toc: null });
          });
          return;
        }
        if (ctx.pre) { // <pre>·white-space:pre 안: 공백은 그대로, 줄바꿈은 줄 바꿈으로, 탭은 한글 탭(<hp:tab/>)으로
          t.replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
            if (i) st.br(ctx, true);
            line.split("\t").forEach((part, j) => {
              if (j) st.ensure(ctx).items.push({ k: "tab", cs: ctx.cs });
              if (part) st.ensure(ctx).items.push({ k: "t", s: part.replace(/\u00a0/g, " "), cs: ctx.cs });
            });
          });
          return;
        }
        // 줄바꿈이 섞인 공백(HTML 짜임 공백)은 표시만 하고 문단 끝에서 정리한다
        t = t.replace(/\u00a0/g, " ").replace(/[ \t]*[\r\n][ \t\r\n\f]*/g, "\u0001").replace(/[\t\f]/g, " ");
        // 덩이 사이의 공백은 버리고, 문단 갈래(p·제목·li·칸) 안의 공백 문단은 빈 줄로 남긴다
        if (!st.cur && (!/[^\u0001 ]/.test(t) && !(ctx.paraLike && /[^\u0001]/.test(t)))) return;
        st.ensure(ctx).items.push({ k: "t", s: t, cs: ctx.cs });
      },
      br(ctx, fromText = false) { const p = st.ensure(ctx); p.items.push({ k: "br", cs: ctx.cs, fromText }); p.forced = true; },
      obj(xml, ctx, plain, isObj = false) {
        const p = st.ensure(ctx), item = { k: "x", xml, cs: ctx.cs, plain: plain || "", obj: isObj };
        p.items.push(item); p.forced = true;
        return item;
      },
      push(p) {
        if (st.pageBreak && !inCell) { p.pageBreak = true; st.pageBreak = false; }
        if (st.colBreak && !inCell) { p.colBreak = true; st.colBreak = false; }
        st.out.push(p);
      },
      flush() {
        const p = st.cur;
        st.cur = null;
        if (!p) return;
        // 문단 앞뒤·줄바꿈 둘레의 짜임 공백을 지운다
        const items = p.items;
        let atStart = true; // 줄 첫머리이거나 앞 글이 공백으로 끝났다
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (it.k === "br") { atStart = true; continue; }
          if (it.k !== "t") { atStart = false; continue; }
          const nextBr = i === items.length - 1 || items[i + 1].k === "br";
          let s = it.s;
          if (atStart) s = s.replace(/^\u0001+/, "");
          if (nextBr) s = s.replace(/\u0001+$/, "");
          it.s = s.replace(/ ?\u0001+ ?/g, " ");
          if (it.s) atStart = it.s.endsWith(" ");
        }
        p.items = items.filter((it) => it.k !== "t" || it.s);
        // 문단 끝 <br>는 마지막 한 개만 커서 자리표다. 앞선 Shift+Enter와 보존 공백의 개행은 남긴다.
        const last = p.items.at(-1);
        if (last?.k === "br" && !last.fromText) p.items.pop();
        if (!p.items.length && !p.forced) return;
        st.push(p);
      },
    };
    return st;
  }

  walk(node, ctx, st) {
    if (node.text != null) { st.text(node.text, ctx); return; }
    const tag = node.tag;
    const cls = node.attrs.class || "";
    if (tag === "svg") throw new Error("SVG 그림은 HWPX로 저장할 수 없어요. PNG 또는 JPEG 파일로 다시 삽입해 주세요.");
    if (SKIP.has(tag) || /\bmg-ai-(draft|imgwait)\b/.test(cls) || node.attrs.hidden != null) return;
    if (this.final && tag === "del" && /\btrk-del\b/.test(cls)) return;
    if (ctx.inPageArea && ["PAGE", "TOTAL_PAGE"].includes(node.attrs["data-page-field"])) {
      const kind = node.attrs["data-page-field"];
      const shape = pageShape(node.attrs["data-page-format"]);
      const prefix = aesc(fieldText(node.attrs["data-page-prefix"]));
      const suffix = aesc(fieldText(node.attrs["data-page-suffix"]));
      const xml = `<hp:ctrl><hp:autoNum num="1" numType="${kind}"><hp:autoNumFormat type="${shape}" userChar="" prefixChar="${prefix}" suffixChar="${suffix}" supscript="0"/></hp:autoNum></hp:ctrl>`;
      st.obj(xml, { ...ctx, cs: this.charFrom(node, ctx.cs) });
      return;
    }
    if (tag === "span" && ctx.inCaption && node.attrs["data-hwp-caption"]) {
      const a = captionData(node);
      const prefix = fieldText(a.prefix), suffix = fieldText(a.suffix);
      const label = prefix + (a.display || a.number) + suffix;
      // 자동 번호를 직접 고친 경우에는 편집한 글자 그대로 저장한다.
      if (["TABLE", "PICTURE", "FIGURE"].includes(a.kind) && Number.isInteger(a.number) && a.number >= 0 && a.number <= 65535 &&
          node.kids.length === 1 && node.kids[0].text === label) {
        const xml = `<hp:ctrl><hp:autoNum num="${a.number}" numType="${a.kind}"><hp:autoNumFormat type="${pageShape(a.format)}" userChar="${aesc(fieldText(a.userChar))}" prefixChar="${aesc(prefix)}" suffixChar="${aesc(suffix)}" supscript="${a.sup === 1 ? 1 : 0}"/></hp:autoNum></hp:ctrl>`;
        st.obj(xml, { ...ctx, cs: this.charFrom(node, ctx.cs) }, label).captionNumber = true;
        return;
      }
    }
    if (tag === "br") { st.br(ctx); return; }
    if ((tag === "img" || tag === "figure") && (node.attrs["data-mg-chart"] || node.attrs["data-chart"] || node.attrs["data-hwp-chart-source"])) {
      st.obj(this.chart(node, ctx), ctx, "", true); return;
    }
    if (tag === "img") { const x = this.picture(node, ctx); if (x) st.obj(x, ctx, "", true); return; }
    // 수식(equation.js): 안의 MathML은 화면용이라 버리고, data-eq(한글 수식 스크립트)를 한글 수식 개체로 쓴다
    if (/\bmg-eq\b/.test(cls) && node.attrs["data-eq"] != null) {
      const ectx = { ...ctx, cs: this.charFrom(node, ctx.cs) };
      const x = this.equation(node, ectx);
      if (x) st.obj(x, ectx, node.attrs["data-eq"], true);
      return;
    }
    if (tag === "hr") {
      st.flush();
      if (/\bmanual-break\b/.test(cls)) st.pageBreak = true;
      else if (/\bcol-break\b/.test(cls)) st.colBreak = true;
      else { // 가로줄: 아래 테두리만 있는 빈 문단
        const line = this.fill({ brush: false, sides: [null, null, null, { type: "SOLID", width: "0.12 mm", color: "#BBBBBB" }] });
        st.push({ items: [], bs: { ...ctx.bs, lh: 100, prev: 300, next: 300, border: line }, cs: ctx.cs, forced: true });
      }
      return;
    }
    if (tag === "table") { if (!ctx.objectLine) st.flush(); this.table(node, ctx, st); return; }
    if (tag === "sup" && /\binline-note\b/.test(cls)) {
      if (node.attrs["data-note-kind"] === "comment") {
        const comment = [...this.comments.values()].find(value => value.node === node);
        if (!ctx.inNote && comment && !comment.anchors.length) { this.memoBegin(comment, ctx, st); this.memoEnd(comment, ctx, st); }
      } else if (!ctx.inNote) this.note(node, ctx, st);
      return;
    }
    if (BLOCK.has(tag)) { this.block(node, ctx, st); return; }
    // 글자 속 white-space:pre(편집기의 탭 칸 <span style="white-space:pre">\t</span> 등)도 공백·탭을 그대로 둔다
    const c2 = { ...ctx, cs: this.charFrom(node, ctx.cs), pre: ctx.pre || /^pre/.test(parseStyle(node.attrs.style)["white-space"] || "") };
    const comment = this.comments.get(node.attrs["data-comment-id"]);
    if (!ctx.inNote && comment && /\bdoc-style-comment-anchor\b/.test(cls)) {
      if (comment.anchors[0] === node) this.memoBegin(comment, c2, st);
      for (const child of node.kids) this.walk(child, c2, st);
      if (comment.anchors.at(-1) === node) this.memoEnd(comment, c2, st);
      return;
    }
    const name = bookmarkName(node.attrs["data-bookmark"] || node.attrs.id);
    if (name) st.obj(`<hp:ctrl><hp:bookmark name="${aesc(name)}"/></hp:ctrl>`, c2);
    const href = tag === "a" && linkTarget(node.attrs.href);
    if (href) {
      const id = this.nextId();
      const internal = href.startsWith("#");
      const target = internal ? this.bookmarkNames.get(href.slice(1)) || href.slice(1) : href;
      const email = /^mailto:/i.test(href);
      const escaped = target.replace(/[\\:?;#|]/g, "\\$&");
      const command = `${internal ? "?" : ""}${escaped};${internal ? 0 : email ? 2 : 1};${internal ? 0 : 5};-1;`;
      const category = internal ? "HWP" : email ? "EMAIL" : "URL";
      const parameters = `<hp:integerParam name="Prop">0</hp:integerParam><hp:stringParam name="Command">${xesc(command)}</hp:stringParam>` +
        (internal ? "" : `<hp:stringParam name="Path">${xesc(target)}</hp:stringParam>`) +
        `<hp:stringParam name="Category">HWPHYPERLINK_TYPE_${category}</hp:stringParam><hp:stringParam name="TargetType">HWPHYPERLINK_TARGET_${internal ? "BOOKMARK" : "HYPERLINK"}</hp:stringParam><hp:stringParam name="DocOpenType">HWPHYPERLINK_JUMP_DONTCARE</hp:stringParam>`;
      st.obj(`<hp:ctrl><hp:fieldBegin id="${id}" type="HYPERLINK" name="" editable="0" dirty="0" zorder="-1" fieldid="627600491"><hp:parameters cnt="${internal ? 5 : 6}" name="">${parameters}</hp:parameters></hp:fieldBegin></hp:ctrl>`, ctx);
      for (const child of node.kids) this.walk(child, c2, st);
      st.obj(`<hp:ctrl><hp:fieldEnd beginIDRef="${id}" fieldid="627600491"/></hp:ctrl>`, ctx);
      return;
    }
    for (const k of node.kids) this.walk(k, c2, st);
  }

  nativeListHeading(node, list) {
    // Custom counters, descending numbers and nested HTML use the existing
    // literal markers. A native list must reproduce the same visible markers.
    const containsList = child => /^(ul|ol)$/.test(child.tag) || child.kids?.some(containsList);
    if (list.level !== 1 || list.reversed || node.kids.some(containsList) || node.kids.some(child => child.attrs?.value != null)) return null;
    if (list.kind === "ul") {
      const chars = { "": "•", disc: "•", circle: "◦", square: "▪" };
      const ch = Object.hasOwn(chars, list.type) && chars[list.type];
      if (!ch) return null;
      this.listBullets.push(ch);
      return { type: "BULLET", id: this.listBullets.length };
    }
    const formats = { "": "DIGIT", "1": "DIGIT", decimal: "DIGIT", A: "LATIN_CAPITAL", a: "LATIN_SMALL", I: "ROMAN_CAPITAL", i: "ROMAN_SMALL", "upper-alpha": "LATIN_CAPITAL", "lower-alpha": "LATIN_SMALL", "upper-roman": "ROMAN_CAPITAL", "lower-roman": "ROMAN_SMALL" };
    const format = Object.hasOwn(formats, list.type) && formats[list.type];
    const start = node.attrs.start == null ? 1 : Number(node.attrs.start);
    if (!format || !Number.isInteger(start) || start < 1 || start > 65535) return null;
    this.listNumberings.push({ start, format });
    return { type: "NUMBER", id: this.listNumberings.length + 1 };
  }

  block(node, ctx, st) {
    st.flush();
    const tag = node.tag;
    const cls = (node.attrs.class || "").split(/\s+/);
    const marker = cls.find(c => /^doc-style-han-(?:0|[1-9]\d{0,2})$/.test(c));
    const styleId = marker && Number(marker.slice("doc-style-han-".length));
    const preset = this.styles[styleId]?.type === "PARA" ? this.styles[styleId] : null;
    const cs = this.charFrom(node, preset?.chars || ctx.cs, preset);
    const { b, own } = this.blockFrom(node, ctx, cs, preset?.bs);
    const c2 = { ...ctx, cs, bs: b, objectLine: tag === "div" || PARA_LIKE.has(tag), paraLike: PARA_LIKE.has(tag), pre: ctx.pre || tag === "pre" || /^pre/.test(parseStyle(node.attrs.style)["white-space"] || "") };
    if (tag === "p" && cls.includes("doc-style-object-caption")) c2.inCaption = true;
    const options = /\bdoc-style-toc\b/.test(node.attrs.class || "") && tocOptions(node.attrs["data-toc"]);
    if (options) c2.toc = options;
    if (ctx.toc && node.attrs["data-toc-entry"]) c2.bs = { ...b, tocDots: ctx.toc.dots !== false };
    if (tag === "ul" || tag === "ol") {
      if (st.prefix) { st.ensure(ctx); st.flush(); } // 글 없이 바로 겹목록이면 표지를 따로 둔다
      const level = ctx.list ? ctx.list.level + 1 : 1;
      const lst = parseStyle(node.attrs.style)["list-style-type"] || node.attrs.type || "";
      c2.list = { kind: tag, level, n: tag === "ol" ? Number(node.attrs.start) || 1 : 0, type: lst, reversed: node.attrs.reversed != null };
      c2.list.heading = this.nativeListHeading(node, c2.list);
      const defaultPadding = parseStyle(node.attrs.style)["padding-left"] == null ? 1.6 * this.s.baseSize * 100 : 0;
      c2.bs = { ...b, left: (b.left || 0) + defaultPadding, indent: 0 };
    }
    if (tag === "li") {
      const L = ctx.list || { kind: "ul", level: 1, n: 0, type: "" };
      if (node.attrs.value && Number.isFinite(Number(node.attrs.value))) L.n = Number(node.attrs.value);
      const text = listMark(L);
      if (L.kind === "ol") L.n += L.reversed ? -1 : 1;
      st.prefix = L.heading ? { heading: L.heading } : { text, cs, w: markWidth(text, cs.size) };
      c2.bs = { ...b, indent: 0 };
      if (!ctx.list) c2.bs.left = (b.left || 0) + 1.6 * this.s.baseSize * 100;
      c2.list = ctx.list; // 겹목록은 ul/ol에서 새로 정한다
    }
    if (b.quote) {
      c2.bs = { ...c2.bs, border: this.fill({ brush: false, sides: [{ type: "SOLID", width: "0.7 mm", color: "#D2D2D7" }, null, null, null] }), borderOffset: 850, connect: true };
      delete c2.bs.quote;
    }
    if (b.box) {
      const side = { type: "SOLID", width: "0.12 mm", color: "#86868B" };
      c2.bs = { ...c2.bs, border: this.fill({ brush: false, sides: [side, side, side, side] }), borderOffset: 567, connect: true };
      delete c2.bs.box;
    }
    const start = st.out.length;
    for (const k of node.kids) this.walk(k, c2, st);
    if (st.prefix && tag === "li") st.ensure(c2);
    st.flush();
    const made = st.out.slice(start);
    if (made.length) {
      if (c2.inCaption && tag === "p" && made.length === 1) made[0].caption = captionData(node);
      if (preset) made[0].style = styleId;
      else if (cls.includes("caption")) made[0].style = 21;
      made[0].bs.prev = Math.max(made[0].bs.prev || 0, own.prev);
      const last = made[made.length - 1];
      last.bs.next = Math.max(last.bs.next || 0, own.next);
      const name = bookmarkName(node.attrs["data-bookmark"] || node.attrs.id);
      if (name) made[0].bookmarks = [...(made[0].bookmarks || []), name];
      if (!ctx.inCell && !ctx.inNote && !ctx.inPageArea) {
        const meta = {};
        if (/^h[1-6]$/.test(tag)) meta.tag = tag;
        if (tag === "blockquote" && made.length === 1) {
          meta.tag = tag;
          meta.quoteInset = R(cs.size * 100 + 300);
        }
        for (const [attribute, key] of [["data-toc-outline", "outline"], ["data-toc-style", "style"]]) {
          const level = Number(node.attrs[attribute]);
          if (Number.isInteger(level) && level >= 1 && level <= 10) meta[key] = level;
        }
        if (/^bookmark-[\w-]{1,160}$/.test(node.attrs["data-toc-entry"] || "")) meta.entry = node.attrs["data-toc-entry"];
        const styleClass = cls.filter(value => /^(?:doc-style-toc-(?:title|[1-9]|10)|doc-title|doc-subtitle|paper-kicker|paper-deck)$/.test(value)).join(" ");
        if (styleClass) meta.class = styleClass;
        if (Object.keys(meta).length) made[0].editor = { ...made[0].editor, ...meta };
        if (options) {
          made[0].editor = { ...made[0].editor, tocStart: options };
          last.editor = { ...last.editor, tocEnd: true };
        }
      }
    }
  }

  // ---------- 각주·미주
  memoBegin(comment, ctx, st) {
    if (comment.fieldId) return;
    const id = this.nextId();
    comment.fieldId = id;
    const { thread, native } = comment;
    if (!this.memoShape && native.memoShape && typeof native.memoShape === "object") this.memoShape = native.memoShape;
    const displayNumber = comment.number;
    const body = [comment.note, ...thread.replies.map(reply => `${[reply.author, reply.createdAt].filter(Boolean).join(" ")}\n${reply.text}`)].join("\n\n").replace(/\r\n?/g, "\n");
    const cs = { ...this.base, size: 9, sup: false, sub: false };
    const paragraphs = body.split("\n").map(line => ({ items: line ? [{ k: "t", s: line, cs }] : [], bs: { align: "LEFT", lh: 130, left: 0, right: 0, indent: 0, prev: 0, next: 0 }, cs, forced: true }));
    const nativeId = Number(native.number) === displayNumber && typeof native.id === "string" && native.id ? native.id : `memo${displayNumber}`;
    let created = "", command = "";
    const unchanged = native.author === thread.author && native.time === thread.createdAt;
    if (unchanged) {
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(native.createdLocal || "")) created = native.createdLocal;
      if (/^MEMO\/\d+\/\d+\//.test(native.command || "")) command = native.command.replace(/^(MEMO\/\d+\/)\d+\//, (_, prefix) => prefix + displayNumber + "/");
    }
    if (!created && Number.isFinite(Date.parse(thread.createdAt))) {
      const date = new Date(thread.createdAt);
      const pad = value => String(value).padStart(2, "0");
      created = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}Z`;
    }
    if (!command) {
      const timestamp = Date.parse(thread.createdAt);
      const ticks = Number.isFinite(timestamp) ? (BigInt(Math.floor(timestamp / 1000)) * 1000n + 11644473600000n) * 10000n : 0n;
      command = `MEMO/65535/${displayNumber}/${ticks & 0xffffffffn}/${ticks >> 32n}/${thread.author}/\\;;`;
    }
    const params = `<hp:integerParam name="Prop">0</hp:integerParam><hp:stringParam name="Command">${xesc(command)}</hp:stringParam>` +
      `<hp:stringParam name="ID">${xesc(nativeId)}</hp:stringParam><hp:integerParam name="Number">${displayNumber}</hp:integerParam>` +
      `<hp:stringParam name="Author">${xesc(thread.author)}</hp:stringParam><hp:stringParam name="MemoShapeIDRef">65535</hp:stringParam>` +
      `<hp:stringParam name="CreateDateTime">${xesc(created)}</hp:stringParam>`;
    const content = paragraphs.map(paragraph => this.paraXml({ ...paragraph, style: 16 })).join("");
    const xml = `<hp:ctrl><hp:fieldBegin id="${id}" type="MEMO" name="" editable="1" dirty="0" zorder="${displayNumber}" fieldid="623209829" metaTag=""><hp:parameters cnt="7" name="">${params}</hp:parameters>${subList("TOP", 0, 0)}${content}</hp:subList></hp:fieldBegin></hp:ctrl>`;
    this.editorComments[id] = { note: comment.note, thread, nativeBody: body };
    st.obj(xml, ctx);
  }

  memoEnd(comment, ctx, st) {
    if (comment.fieldId) st.obj(`<hp:ctrl><hp:fieldEnd beginIDRef="${comment.fieldId}" fieldid="623209829"/></hp:ctrl>`, ctx);
  }

  note(node, ctx, st) {
    const kind = node.attrs["data-note-kind"];
    if (kind !== "footnote" && kind !== "endnote") return; // 메모(comment)는 한글 메모로 옮기지 않는다
    const foot = kind === "footnote";
    const format = this.s.noteFormat[kind];
    const n = format.start + (foot ? this.notes.foot++ : this.notes.end++);
    const tagName = foot ? "footNote" : "endNote";
    const text = String(node.attrs["data-note"] || "");
    const template = this.s.noteStyles[kind] || "<p><br></p>";
    const source = node.attrs["data-note-html"] || template.replace(/(<p\b[^>]*>)[\s\S]*?<\/p>/i, (_, opening) => `${opening}${text ? text.split(/\r?\n/).map(xesc).join("<br>") : "<br>"}</p>`);
    const note = this.state(true);
    const defaultBlock = { align: "JUSTIFY", lh: 130, left: 0, right: 0, indent: 0 };
    const noteCtx = { cs: this.noteBase, bs: defaultBlock, width: ctx.width, inCell: true, inNote: true, list: null };
    for (const child of parseHtml(source).kids) this.walk(child, noteCtx, note);
    note.flush();
    if (!note.out.length) note.out.push({ items: [], bs: defaultBlock, cs: this.noteBase });
    const first = note.out[0];
    const formatRun = first.items[0]?.cs || first.cs;
    first.items.unshift({ k: "t", s: " ", cs: formatRun });
    first.items.unshift({ k: "x", xml: `<hp:ctrl><hp:autoNum num="${n}" numType="${foot ? "FOOTNOTE" : "ENDNOTE"}">${noteNumberXml(format)}</hp:autoNum></hp:ctrl>`, cs: formatRun });
    const paras = note.out.map((p) => this.paraXml({ ...p, style: foot ? 14 : 15 })).join("");
    const suffix = format.suffix.codePointAt(0) || 0;
    const xml = `<hp:ctrl><hp:${tagName} number="${n}" suffixChar="${suffix}" instId="${this.nextId()}">${subList("TOP", 0, 0)}${paras}</hp:subList></hp:${tagName}></hp:ctrl>`;
    st.obj(xml, ctx, "");
  }

  // Native layout is independent of image/table content.
  objectLayout(node) {
    let stored = {};
    try { stored = JSON.parse(node.attrs["data-hwp-pos"] || "{}") || {}; } catch { /* Use the editor layout. */ }
    const cls = node.attrs.class || "";
    const left = /\bimg-left\b/.test(cls), right = /\bimg-right\b/.test(cls), center = /\bimg-center\b/.test(cls);
    const inline = node.attrs["data-as-char"] != null ? node.attrs["data-as-char"] === "1" : node.tag === "img" && !(left || right || center);
    const pick = (key, values, fallback) => values.includes(stored[key]) ? stored[key] : fallback;
    const yn = (key, fallback) => stored[key] == null ? fallback : /^(?:1|true)$/.test(stored[key]) ? 1 : 0;
    const offset = key => Number.isSafeInteger(Number(stored[key])) ? clamp(Number(stored[key]), -2147483648, 2147483647) : 0;
    const wrap = pick("textWrap", ["SQUARE","TIGHT","THROUGH","TOP_AND_BOTTOM","BEHIND_TEXT","IN_FRONT_OF_TEXT"], left || right ? "SQUARE" : "TOP_AND_BOTTOM");
    const flow = pick("textFlow", ["BOTH_SIDES","LEFT_ONLY","RIGHT_ONLY","LARGEST_ONLY"], "BOTH_SIDES");
    const pos = `<hp:pos treatAsChar="${inline ? 1 : 0}" affectLSpacing="${yn("affectLSpacing",0)}" flowWithText="${yn("flowWithText",1)}" allowOverlap="${yn("allowOverlap",0)}" holdAnchorAndSO="${yn("holdAnchorAndSO",0)}" vertRelTo="${pick("vertRelTo",["PAPER","PAGE","PARA"],"PARA")}" horzRelTo="${pick("horzRelTo",["PAPER","PAGE","COLUMN","PARA"],"COLUMN")}" vertAlign="${pick("vertAlign",["TOP","CENTER","BOTTOM","INSIDE","OUTSIDE"],"TOP")}" horzAlign="${pick("horzAlign",["LEFT","CENTER","RIGHT","INSIDE","OUTSIDE"],right ? "RIGHT" : center ? "CENTER" : "LEFT")}" vertOffset="${offset("vertOffset")}" horzOffset="${offset("horzOffset")}"/>`;
    return { wrap, flow, pos };
  }

  chart(node, ctx) {
    const raw = node.attrs["data-mg-chart"] || node.attrs["data-chart"];
    const model = raw ? JSON.parse(raw) : null;
    const source = node.attrs["data-hwp-chart-source"] ? JSON.parse(node.attrs["data-hwp-chart-source"]) : null;
    if (source && (source.version !== 1 || typeof source.xml !== "string" || typeof source.control !== "string" || !Array.isArray(source.dependencies))) throw new Error("원본 차트의 보존 정보를 읽을 수 없어요.");
    const table = node.attrs["data-hwp-chart-table"] ? JSON.parse(node.attrs["data-hwp-chart-table"]) : null;
    const layout = model || JSON.parse(node.attrs["data-hwp-chart-layout"] || "null");
    const xml = source ? chartCodec.patchChart(source,model,table,layout) : chartCodec.chartXml(model);
    const path = "Chart/chart" + (this.nativeCharts.length + 1) + ".xml";
    this.nativeCharts.push({ name: path, data: xml });
    const fallback = node.tag === "img" ? this.picture(node,ctx) : "";
    const id = fallback ? Number(/^<hp:pic id="(\d+)"/.exec(fallback)[1]) : this.nextId();
    const size = fallback && /<hp:sz width="(\d+)" widthRelTo="ABSOLUTE" height="(\d+)"/.exec(fallback);
    const style = parseStyle(node.attrs.style);
    const original = source?.data || source?.originalLayout;
    const unchangedSize = source && (!layout || !original || Math.abs(layout.width-original.width) < .011 && Math.abs(layout.ratio-original.ratio) < .00001);
    const width = unchangedSize ? source.width : size ? Number(size[1]) : Math.max(100,R(cssLen(style.width,ctx.cs.size,ctx.width) || ctx.width * (layout?.width || 100)/100));
    const height = unchangedSize ? source.height : size ? Number(size[2]) : Math.max(100,R(cssLen(style.height,ctx.cs.size,null) || width*(layout?.ratio || 0.6)));
    if (![width,height].every(n=>Number.isSafeInteger(n) && n>0 && n<=2147483647)) throw new Error("차트 크기를 읽을 수 없어요.");
    const metadata = this.editorCharts[id] || (this.editorCharts[id] = {});
    if (model) Object.assign(metadata,{data:model,chartPath:path,chartCrc:crc32(new TextEncoder().encode(xml)),chartWidth:width,chartHeight:height});
    const bind = fragment => fragment.replace(/\bbinaryItemIDRef="([^"]+)"/g, (_match, oldId) => {
      const dep = source?.dependencies.find(item => item.id === oldId);
      if (!dep || typeof dep.base64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(dep.base64)) throw new Error("차트에 연결된 원본 그림 또는 OLE 자료를 찾을 수 없어요.");
      if (dep.base64.length > Math.ceil(16*1024*1024/3)*4) throw new Error("차트에 연결된 파일의 크기가 저장 한도를 넘었어요.");
      const ext = /^BinData\/[^/\\]+\.(ole|png|jpe?g|bmp|gif|emf|wmf)$/i.exec(dep.path || "")?.[1];
      if (!ext || !/^[\w.+-]+\/[\w.+-]+$/.test(dep.mediaType || "")) throw new Error("원본 차트의 첨부 형식을 보존할 수 없어요.");
      const data = this.decodeImage(dep.base64);
      let bin = this.bins.find(b=>b.ext.toLowerCase()===ext.toLowerCase() && b.data.length===data.length && b.data.every((byte,i)=>byte===data[i]));
      if (!bin) { bin={id:"image"+(this.bins.length+1),ext,mime:dep.mediaType,data}; this.bins.push(bin); }
      return 'binaryItemIDRef="'+bin.id+'"';
    });
    return chartCodec.controlXml(source,{id,order:this.seq,path,width,height,layout:this.objectLayout(node),fallback,bind,keepFallback:source && xml===source.xml});
  }

  // ---------- 그림
  picture(node, ctx) {
    const m = /^data:image\/(png|jpe?g|gif|bmp|x-ms-bmp);base64,([\s\S]*)$/i.exec(String(node.attrs.src || "").trim());
    if (!m) {
      const src = String(node.attrs.src || "").trim();
      const issue = node.attrs["data-image-issue"];
      const type = issue === "svg" ? "SVG" : /^data:image\/([\w.+-]+)/i.exec(src)?.[1];
      const reason = type ? `${type} 형식 그림은 HWPX로 저장할 수 없어요.` : src || issue === "external" ? "외부 주소의 그림은 HWPX에 포함할 수 없어요." : "원본 데이터가 없는 그림이 있어요.";
      throw new Error(`${reason} 해당 그림을 PNG 또는 JPEG 파일로 다시 삽입해 주세요.`);
    }
    const encoded = m[2].replace(/\s+/g, "");
    const size = Math.floor(encoded.length * 3 / 4) - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
    if (size > 16 * 1024 * 1024) throw new Error("그림 한 개의 저장 한도(16 MiB)를 넘었어요. 그림 크기를 줄여 주세요.");
    if (this.imageBytes + size > 24 * 1024 * 1024) throw new Error("문서 전체 그림의 저장 한도(24 MiB)를 넘었어요. 그림 크기를 줄여 주세요.");
    if (!/^[a-z0-9+/]+={0,2}$/i.test(encoded)) throw new Error("그림의 Base64 데이터가 손상되어 HWPX 저장을 중단했어요.");
    let data;
    try { data = this.decodeImage(encoded); } catch { throw new Error("그림의 Base64 데이터를 읽을 수 없어 HWPX 저장을 중단했어요."); }
    this.imageBytes += data.length;
    const info = imageInfo(data);
    if (!info || !data.length) throw new Error("그림 데이터를 확인할 수 없어 HWPX 저장을 중단했어요. 원본 그림을 다시 삽입해 주세요.");
    let bin = this.bins.find((x) => x.data.length === data.length && x.data.every((byte, index) => byte === data[index]));
    if (!bin) { bin = { id: `image${this.bins.length + 1}`, ext: info.ext, mime: info.mime, data }; this.bins.push(bin); }
    const st = parseStyle(node.attrs.style);
    const natW = (info.w || 200) * PX, natH = (info.h || 150) * PX;
    const avail = Math.max(600, ctx.width - (ctx.bs.left || 0) - (ctx.bs.right || 0));
    let w = st.width ? cssLen(st.width, ctx.cs.size, avail) : node.attrs.width ? cssLen(/%$/.test(node.attrs.width) ? node.attrs.width : node.attrs.width + "px", ctx.cs.size, avail) : null;
    let h = st.height && st.height !== "auto" ? cssLen(st.height, ctx.cs.size, null) : node.attrs.height && !st.width ? cssLen(node.attrs.height + "px", ctx.cs.size, null) : null;
    const ratio = (st["aspect-ratio"] || "").split("/").map(Number);
    if (!h && ratio.length <= 2 && ratio.every(n => Number.isFinite(n) && n > 0)) {
      w ||= natW;
      h = w * (ratio[1] || 1) / ratio[0];
    }
    if (st["max-width"]) { const mw = cssLen(st["max-width"], ctx.cs.size, avail); if (mw && w && w > mw) w = mw; }
    if (!w && !h) { w = natW; h = natH; }
    else if (w && !h) h = w * natH / natW;
    else if (h && !w) w = h * natW / natH;
    if (w > avail) { h = h * avail / w; w = avail; }
    if (h > this.bodyH) { w = w * this.bodyH / h; h = this.bodyH; }
    w = Math.max(100, R(w)); h = Math.max(100, R(h));
    const id = this.nextId();
    const iw = R(natW), ih = R(natH);
    if (node.attrs["data-mg-chart"]) {
      const data = JSON.parse(node.attrs["data-mg-chart"]);
      this.editorCharts[id] = { data, bin: bin.id, crc: crc32(bin.data) };
    }
    const layout = this.objectLayout(node);
    return `<hp:pic id="${id}" zOrder="${this.seq}" numberingType="PICTURE" textWrap="${layout.wrap}" textFlow="${layout.flow}" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id + 1}" reverse="0">` +
      `<hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/>` +
      `<hp:rotationInfo angle="0" centerX="${R(w / 2)}" centerY="${R(h / 2)}" rotateimage="1"/>` +
      `<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>` +
      `<hc:img binaryItemIDRef="${bin.id}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>` +
      `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect>` +
      `<hp:imgClip left="0" right="${iw}" top="0" bottom="${ih}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${iw}" dimheight="${ih}"/><hp:effects/>` +
      `<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>` +
      layout.pos +
      `<hp:outMargin left="0" right="0" top="0" bottom="0"/>` +
      `<hp:shapeComment>${xesc(node.attrs.alt ?? `그림입니다.\n원본 그림의 크기: 가로 ${info.w || 0}pixel, 세로 ${info.h || 0}pixel`)}</hp:shapeComment></hp:pic>`;
  }

  // ---------- 수식(글자처럼 취급): 한글은 열 때 스크립트로 다시 그리므로, 크기는 화면에서 잰 값(없으면 어림값)을 넣는다
  equation(node, ctx) {
    const script = cleanText(String(node.attrs["data-eq"] || "")).replace(/\r\n?/g, "\n");
    if (!script.trim()) return null;
    const size = ctx.cs.size || this.s.baseSize || 10;
    const tall = /\b(over|atop|matrix|pmatrix|bmatrix|dmatrix|pile|lpile|rpile|cases|eqalign)\b|#/.test(script);
    const pxW = Number(node.attrs["data-eq-w"]), pxH = Number(node.attrs["data-eq-h"]);
    const w = Math.max(300, R(pxW > 0 ? pxW * PX : script.replace(/\s+/g, "").length * size * 55));
    const h = Math.max(300, R(pxH > 0 ? pxH * PX : size * 100 * (tall ? 2.4 : 1.25)));
    const id = this.nextId();
    const color = /^#[0-9a-f]{6}$/i.test(ctx.cs.color || "") ? ctx.cs.color.toUpperCase() : "#000000";
    return `<hp:equation id="${id}" zOrder="${this.seq}" numberingType="EQUATION" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" version="Equation Version 60" baseLine="${tall ? 70 : 86}" textColor="${color}" baseUnit="${R(size * 100)}" lineMode="CHAR" font="HancomEQN">` +
      `<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>` +
      `<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
      `<hp:outMargin left="56" right="56" top="0" bottom="0"/>` +
      `<hp:shapeComment>수식입니다.</hp:shapeComment>` +
      `<hp:script>${xesc(script)}</hp:script></hp:equation>`;
  }

  // ---------- 표
  table(node, ctx, st) {
    const cls = node.attrs.class || "";
    const rows = [];
    const caption = [];
    const backgroundOf = (n, behind = null) => {
      const style = parseStyle(n.attrs.style);
      const color = cssColor(style["background-color"] || style.background || n.attrs.bgcolor);
      return color && color !== "none" ? color : behind;
    };
    const collect = (n, head, background) => {
      for (const k of n.kids || []) {
        if (k.text != null) continue;
        if (k.tag === "tr") rows.push({ node: k, group: n, background: backgroundOf(k, background), head: head || k.kids.every((c) => c.text != null || c.tag === "th") });
        else if (k.tag === "thead") collect(k, true, backgroundOf(k, background));
        else if (k.tag === "tbody" || k.tag === "tfoot") collect(k, false, backgroundOf(k, background));
        else if (k.tag === "caption") caption.push(k);
      }
    };
    collect(node, false, backgroundOf(node));
    // 머리 줄(되풀이 대상)은 맨 위에서 이어진 줄만 인정한다
    let headTop = true;
    for (const row of rows) { row.head = headTop && row.head; headTop = row.head; }
    for (const c of caption) this.block({ ...c, tag: "p", attrs: { ...c.attrs, class: "caption" } }, ctx, st);
    if (!rows.length) return;
    // rowspan=0은 같은 행 그룹의 끝까지다. 큰 양수도 다음 thead·tbody·tfoot을 침범하지 않는다.
    for (let r = rows.length - 1; r >= 0; r--) {
      const next = rows[r + 1];
      rows[r].remaining = next?.group === rows[r].group ? next.remaining + 1 : 1;
    }
    // 칸 자리 잡기(rowspan·colspan)
    const cells = [], taken = [];
    rows.forEach((row, r) => {
      let c = 0;
      for (const td of row.node.kids) {
        if (td.text != null || (td.tag !== "td" && td.tag !== "th")) continue;
        while (taken[r] && taken[r][c]) c++;
        const cs = clamp(parseInt(td.attrs.colspan, 10) || 1, 1, 64);
        let rs = parseInt(td.attrs.rowspan, 10);
        rs = rs === 0 ? row.remaining : clamp(rs || 1, 1, row.remaining);
        for (let y = r; y < r + rs; y++) for (let x = c; x < c + cs; x++) (taken[y] ||= [])[x] = true;
        cells.push({ r, c, cs, rs, node: td, head: row.head, background: backgroundOf(td, row.background) });
        c += cs;
      }
    });
    const colCnt = Math.max(1, ...Array.from({ length: rows.length }, (_, r) => (taken[r] ? taken[r].length : 0)));
    rows.forEach((row, r) => { for (let c = 0; c < colCnt; c++) if (!taken[r] || !taken[r][c]) { (taken[r] ||= [])[c] = true; cells.push({ r, c, cs: 1, rs: 1, node: null, head: false }); } });
    // 자기 칸이 하나도 없는 줄(위 칸이 모두 덮은 줄)은 없앤다
    let rowCnt = rows.length;
    for (let r = rowCnt - 1; r >= 0; r--) {
      if (cells.some((x) => x.r === r)) continue;
      for (const x of cells) { if (x.r < r && x.r + x.rs > r) x.rs--; if (x.r > r) x.r--; }
      rows.splice(r, 1);
      rowCnt--;
    }
    if (!rowCnt) return;
    const outM = 283, inLR = 510, inTB = 141;
    const tableStyle = parseStyle(node.attrs.style);
    const avail = ctx.width - (ctx.bs.left || 0) - (ctx.bs.right || 0);
    const width = cssLen(tableStyle.width, this.s.baseSize, avail);
    const tblW = width > 0 ? clamp(R(width), colCnt, 200000) : Math.max(colCnt * 600, avail - outM * 2);
    const colW = Array.from({ length: colCnt }, (_, i) => Math.floor(tblW / colCnt) + (i < tblW % colCnt ? 1 : 0));
    const tracks = node.kids.find((n) => n.tag === "colgroup")?.kids.filter((n) => n.tag === "col") || [];
    if (tracks.length === colCnt) {
      const sizes = tracks.map((col) => cssLen(parseStyle(col.attrs.style).width, this.s.baseSize, tblW));
      if (sizes.every((length) => length > 0)) {
        const total = sizes.reduce((sum, length) => sum + length, 0);
        let used = 0, measured = 0;
        sizes.forEach((length, i) => {
          measured += length;
          const edge = clamp(R(measured * tblW / total), used + 1, tblW - colCnt + i + 1);
          colW[i] = edge - used;
          used = edge;
        });
      }
    }
    const rowH = R(this.s.baseSize * 100 * 1.7 + inTB * 2);
    const plain = /\btbl-plain\b/.test(cls), bold = /\btbl-bold\b/.test(cls);
    const thin = plain ? null : { type: "SOLID", width: "0.12 mm", color: "#000000" };
    const thick = { type: "SOLID", width: "0.4 mm", color: "#000000" };
    const tblBf = this.fill({ brush: false, sides: [thin, thin, thin, thin] });
    const byRow = Array.from({ length: rowCnt }, () => []);
    const rowHeights = rows.map(row => {
      const style = parseStyle(row.node.attrs.style);
      const height = cssLen(style.height || row.node.attrs.height, this.s.baseSize);
      return height > 0 ? clamp(R(height), 1, 200000) : 0;
    });
    for (const x of cells) {
      byRow[x.r].push(x);
      x.style = parseStyle(x.node?.attrs.style);
      const length = cssLen(x.style.height, this.s.baseSize);
      x.height = length > 0 ? clamp(R(length), 1, 200000) : null;
      if (x.rs === 1 && x.height) rowHeights[x.r] = Math.max(rowHeights[x.r], x.height);
    }
    for (const x of cells) {
      if (x.rs === 1 || !x.height) continue;
      const heights = rowHeights.slice(x.r, x.r + x.rs);
      const missing = heights.filter((height) => height === 0).length;
      const rest = x.height - heights.reduce((sum, height) => sum + height, 0);
      if (missing && rest > 0) for (let r = x.r; r < x.r + x.rs; r++) rowHeights[r] ||= R(rest / missing);
    }
    for (let r = 0; r < rowCnt; r++) rowHeights[r] ||= rowH;
    const trs = byRow.map((list) => {
      list.sort((a, b) => a.c - b.c);
      return "<hp:tr>" + list.map((x) => {
        const w = colW.slice(x.c, x.c + x.cs).reduce((a, b) => a + b, 0);
        const h = Math.max(x.height || 0, rowHeights.slice(x.r, x.r + x.rs).reduce((a, b) => a + b, 0));
        const tst = x.style;
        const defaults = [inLR, inLR, inTB, inTB];
        const margins = HWP_TABLE_SIDES.map((name, i) => clamp(R(cssLen(edgeValue(tst, "padding", name), this.s.baseSize, w) ?? defaults[i]), 0, 50000));
        const face = x.background;
        const edges = [x.c === 0, x.c + x.cs >= colCnt, x.r === 0, x.r + x.rs >= rowCnt];
        const borders = HWP_TABLE_SIDES.map((name, i) => tableBorder(tst, name, bold && edges[i] ? thick : thin, this.s.baseSize));
        const bf = this.fill({ brush: !!(face && face !== "none"), face: face && face !== "none" ? face : null, sides: borders });
        const va = { middle: "CENTER", center: "CENTER", bottom: "BOTTOM" }[(tst["vertical-align"] || (x.node && x.node.attrs.valign) || "").toLowerCase()] || "TOP";
        // 칸 안 글: 표 칸 너비 안에서 다시 문단을 만든다
        const sub = this.state(true);
        const cs = x.node ? this.charFrom(x.node, ctx.cs) : ctx.cs;
        if (x.node) {
          const { b } = this.blockFrom(x.node, { ...ctx, inCell: true }, cs);
          const cctx = { cs, bs: { align: b.align, lh: b.lh, fixedLine: b.fixedLine, relativeLine: b.relativeLine, keepWord: b.keepWord, left: 0, right: 0, indent: 0 }, width: Math.max(600, w - margins[0] - margins[1]), inCell: true, list: null, paraLike: true };
          for (const k of x.node.kids) this.walk(k, cctx, sub);
          sub.flush();
        }
        if (!sub.out.length) sub.out.push({ items: [], bs: { align: x.node && x.node.tag === "th" ? "CENTER" : "JUSTIFY", lh: 160 }, cs, forced: true });
        const paras = this.attachCaptions(sub.out).map((p) => this.paraXml(p)).join("");
        x.plain = sub.out.map((p) => plainOf(p)).join(" ");
        const customMargin = margins.some((margin, i) => margin !== defaults[i]);
        return `<hp:tc name="" header="${x.head ? 1 : 0}" hasMargin="${customMargin ? 1 : 0}" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">${subList(va, 0, 0)}${paras}</hp:subList>` +
          `<hp:cellAddr colAddr="${x.c}" rowAddr="${x.r}"/><hp:cellSpan colSpan="${x.cs}" rowSpan="${x.rs}"/><hp:cellSz width="${w}" height="${h}"/><hp:cellMargin left="${margins[0]}" right="${margins[1]}" top="${margins[2]}" bottom="${margins[3]}"/></hp:tc>`;
      }).join("") + "</hp:tr>";
    });
    const id = this.nextId();
    const repeat = rows[0] && rows[0].head ? 1 : 0;
    const outer = HWP_TABLE_SIDES.map((name) => clamp(R(cssLen(tableStyle[`margin-${name}`], this.s.baseSize, avail) ?? outM), 0, 50000));
    const layout = this.objectLayout(node);
    const xml = `<hp:tbl id="${id}" zOrder="${this.seq}" numberingType="TABLE" textWrap="${layout.wrap}" textFlow="${layout.flow}" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="${repeat}" rowCnt="${rowCnt}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="${tblBf}" noAdjust="0">` +
      `<hp:sz width="${tblW}" widthRelTo="ABSOLUTE" height="${rowHeights.reduce((sum, height) => sum + height, 0)}" heightRelTo="ABSOLUTE" protect="0"/>` +
      layout.pos +
      `<hp:outMargin left="${outer[0]}" right="${outer[1]}" top="${outer[2]}" bottom="${outer[3]}"/><hp:inMargin left="${inLR}" right="${inLR}" top="${inTB}" bottom="${inTB}"/>` +
      trs.join("") + "</hp:tbl>";
    const alignment = (node.attrs.align || "").toLowerCase();
    const center = alignment === "center" || (tableStyle["margin-left"] === "auto" && tableStyle["margin-right"] === "auto");
    const right = alignment === "right" || tableStyle["margin-left"] === "auto";
    const p = { items: [{ k: "x", xml, cs: ctx.cs, obj: true, plain: cells.sort((a, b) => a.r - b.r || a.c - b.c).map((x) => x.plain || "").join(" ") }], bs: { ...ctx.bs, align: center ? "CENTER" : right ? "RIGHT" : "LEFT", lh: 160, indent: 0, prev: 0, next: ctx.inCell ? 0 : 0.6 * this.s.baseSize * 100 }, cs: ctx.cs, forced: true };
    if (ctx.objectLine) st.obj(xml, ctx, p.items[0].plain, true);
    else st.push(p);
  }

  // ---------- 문단 → XML
  paraXml(p, lead = "") {
    const pp = this.paraPr(p.bs);
    let out = "";
    const marks = [...new Set(p.bookmarks || [])];
    if (p.editor) {
      p.editorAnchor ||= `mgy-toc-meta-${this.nextId()}`;
      this.editorMeta.paragraphs[p.editorAnchor] = p.editor;
      marks.push(p.editorAnchor);
    }
    if (marks.length) out += `<hp:run charPrIDRef="${this.charPr(p.cs)}"><hp:ctrl>${marks.map(name => `<hp:bookmark name="${aesc(name)}"/>`).join("")}</hp:ctrl></hp:run>`;
    let run = null, inT = false, csNow = -1;
    const openRun = (cs) => { if (run !== null && csNow === cs) return; closeRun(); run = ""; csNow = cs; };
    const closeT = () => { if (inT) { run += "</hp:t>"; inT = false; } };
    const closeRun = () => { if (run === null) return; closeT(); out += run ? `<hp:run charPrIDRef="${csNow}">${run}</hp:run>` : `<hp:run charPrIDRef="${csNow}"/>`; run = null; };
    p.items.forEach((it, i) => {
      const cs = this.charPr(it.cs);
      openRun(cs);
      if (it.k === "t") { if (!inT) { run += "<hp:t>"; inT = true; } run += xesc(it.s); }
      else if (it.k === "br") { if (!inT) { run += "<hp:t>"; inT = true; } run += "<hp:lineBreak/>"; }
      else if (it.k === "tab") { if (!inT) { run += "<hp:t>"; inT = true; } run += '<hp:tab width="0" leader="0" type="0"/>'; }
      else {
        closeT();
        run += it.xml;
        // 표·그림 뒤에 글이 바로 오지 않으면 한글처럼 빈 <hp:t/>를 둔다
        const next = p.items[i + 1];
        if (it.obj && !(next && next.k !== "x" && this.charPr(next.cs) === cs)) run += "<hp:t/>";
      }
    });
    closeRun();
    if (!out) out = `<hp:run charPrIDRef="${this.charPr(p.cs)}"/>`;
    return `<hp:p id="0" paraPrIDRef="${pp}" styleIDRef="${p.style || 0}" pageBreak="${p.pageBreak ? 1 : 0}" columnBreak="${p.colBreak ? 1 : 0}" merged="0">${lead}${out}</hp:p>`;
  }

  // ---------- 머리말·꼬리말·쪽 번호
  pageCtrls() {
    const s = this.s;
    const [pos, align, top] = NUMBER_POS[s.numberPos];
    const ctrls = [];
    const fields = s.pageNumbers && !s.numberSide && ["page", "total"].includes(s.numberFormat);
    const mirrored = /inside|outside/.test(s.numberPos);
    const textAlign = (withNum) => (!withNum ? "CENTER" : align === "LEFT" ? "RIGHT" : "LEFT");
    const area = (kind, type, text, html, withNum, addFields, inherited) => {
      if (!text && html == null && !addFields) return;
      const bs = { align: textAlign(withNum), lh: 130 };
      const h = kind === "header" ? this.mg.header : this.mg.footer;
      const cs = { ...this.base, size: 8.5 };
      let paras = [];
      if (html != null) {
        const st = this.state(true);
        const ctx = { cs, bs, width: this.bodyW, inPageArea: true, inCell: false, list: null };
        for (const child of parseHtml(html).kids) this.walk(child, ctx, st);
        st.flush();
        paras = st.out;
      }
      if (!paras.length && (text || html != null)) paras.push({ items: text ? [{ k: "t", s: text, cs }] : [], bs, cs, forced: true });
      if (addFields) {
        const field = (kind, shape) => ({ k: "x", cs, xml: `<hp:ctrl><hp:autoNum num="1" numType="${kind}"><hp:autoNumFormat type="${shape}" userChar="" prefixChar="" suffixChar="" supscript="0"/></hp:autoNum></hp:ctrl>` });
        const items = [field("PAGE", s.numberShape), { k: "t", s: s.numberFormat === "page" ? "쪽" : " / ", cs }];
        if (s.numberFormat === "total") items.push(field("TOTAL_PAGE", "DIGIT"));
        const horizontal = mirrored && type === "EVEN" ? (align === "LEFT" ? "RIGHT" : "LEFT") : align;
        const name = `mg-pn-${s.numberPos}-${type}${inherited ? "-copy" : ""}${s.firstPageVisibility[kind] ? "-hide" : ""}`;
        paras.push({ items, bs: { ...bs, align: horizontal }, cs, bookmarks: [name] });
      }
      ctrls.push(`<hp:ctrl><hp:${kind} id="${this.nextId()}" applyPageType="${type}">${subList(kind === "header" ? "TOP" : "BOTTOM", this.bodyW, h)}${paras.map((p) => this.paraXml({ ...p, style: p.style ?? 13 })).join("")}</hp:subList></hp:${kind}></hp:ctrl>`);
    };
    for (const kind of ["header", "footer"]) {
      const withNum = s.pageNumbers && (kind === "header" ? top : !top);
      const content = s.pageAreas[kind];
      const both = s[`${kind}Text`].trim();
      for (const type of PAGE_TYPES) {
        const opposite = type === "EVEN" && fields && withNum && mirrored;
        const inherited = opposite && content.EVEN == null && (content.BOTH != null || !!both);
        const html = inherited ? content.BOTH : content[type];
        const text = type === "BOTH" || inherited ? both : "";
        const addFields = withNum && fields && (type === "BOTH" || html != null || opposite);
        area(kind, type, text, html, withNum, addFields, inherited);
      }
    }
    if (s.numberStart !== 1) ctrls.push(`<hp:ctrl><hp:newNum num="${s.numberStart}" numType="PAGE"/></hp:ctrl>`);
    if (s.pageNumbers && !fields) ctrls.push(`<hp:ctrl><hp:pageNum pos="${pos}" formatType="${s.numberShape}" sideChar="${aesc(s.numberSide || (s.numberFormat === "dash" ? "-" : ""))}"/></hp:ctrl>`);
    return ctrls.join("");
  }

  secPr() {
    const m = this.mg;
    const cols = this.s.columns;
    const hide = { ...this.s.firstPageVisibility };
    const kind = NUMBER_POS[this.s.numberPos][2] ? "header" : "footer";
    if (this.s.pageNumbers && !this.s.numberSide && ["page", "total"].includes(this.s.numberFormat)
        && !this.s[`${kind}Text`].trim() && !Object.keys(this.s.pageAreas[kind]).length) hide[kind] = hide.number;
    return `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="1" textVerticalWidthHead="0" masterPageCnt="0">` +
      `<hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>` +
      `<hp:visibility hideFirstHeader="${hide.header ? 1 : 0}" hideFirstFooter="${hide.footer ? 1 : 0}" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="${hide.number ? 1 : 0}" hideFirstEmptyLine="0" showLineNumber="0"/>` +
      `<hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>` +
      `<hp:pagePr landscape="${this.s.landscape ? "NARROWLY" : "WIDELY"}" width="${this.pageW}" height="${this.pageH}" gutterType="LEFT_ONLY"><hp:margin header="${m.header}" footer="${m.footer}" gutter="0" left="${m.left}" right="${m.right}" top="${m.top}" bottom="${m.bottom}"/></hp:pagePr>` +
      notePrXml(this.s.noteFormat.footnote, true) + notePrXml(this.s.noteFormat.endnote, false) +
      ["BOTH", "EVEN", "ODD"].map((t) => `<hp:pageBorderFill type="${t}" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>`).join("") +
      `</hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="${cols}" sameSz="1" sameGap="${cols > 1 ? this.colGap : 0}"/></hp:ctrl>`;
  }

  sectionXml(paras) {
    if (!paras.length) paras.push({ items: [], bs: { align: "JUSTIFY", lh: 170 }, cs: this.base, forced: true });
    const first = paras[0];
    // 구역 정의(secPr·단)는 첫 문단 첫 글자 묶음에, 머리말·꼬리말·쪽 번호는 그 다음 묶음에 둔다(한글과 같은 자리)
    const cs = this.charPr(first.items[0] ? first.items[0].cs : first.cs);
    const ctrls = this.pageCtrls();
    const lead = `<hp:run charPrIDRef="${cs}">${this.secPr()}</hp:run>${ctrls ? `<hp:run charPrIDRef="${cs}">${ctrls}</hp:run>` : ""}`;
    const body = paras.map((p, i) => this.paraXml(p, i === 0 ? lead : "")).join("");
    return `${XML_HEAD}<hs:sec ${NS}>${body}</hs:sec>`;
  }

  // ---------- header.xml
  memoShapeXml() {
    const shape = { width: 15591, lineWidth: 1, lineType: "SOLID", lineColor: "#B6D7AE", fillColor: "#F0FFE9", activeColor: "#CFF1C7", memoType: "NOMAL" };
    for (const [key, value] of Object.entries(this.memoShape || {})) {
      if (["width", "lineWidth"].includes(key) && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 200000) shape[key] = Number(value);
      else if (["lineColor", "fillColor", "activeColor"].includes(key) && /^#[a-f0-9]{6}$/i.test(value)) shape[key] = value;
      else if (["lineType", "memoType"].includes(key) && /^[A-Z_]{1,35}$/.test(value)) shape[key] = value;
    }
    return `<hh:memoProperties itemCnt="1"><hh:memoPr id="1" ${Object.entries(shape).map(([key, value]) => `${key}="${aesc(value)}"`).join(" ")}/></hh:memoProperties>`;
  }

  headerXml() {
    const fontXml = (face, id) => {
      const serif = SERIF_FACE.test(face);
      const type = /^함초롬/.test(face) ? 'familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"'
        : `familyType="${serif ? "FCAT_MYUNGJO" : "FCAT_GOTHIC"}" weight="${/bold/i.test(face) ? 8 : 6}" proportion="0" contrast="0" strokeVariation="0" armStyle="0" letterform="0" midline="0" xHeight="0"`;
      return `<hh:font id="${id}" face="${aesc(face)}" type="TTF" isEmbedded="0"><hh:typeInfo ${type}/></hh:font>`;
    };
    const fonts = LANGS.map((lang) => `<hh:fontface lang="${lang}" fontCnt="${this.faces.length}">${this.faces.map(fontXml).join("")}</hh:fontface>`).join("");
    const sideXml = (name, s) => `<hh:${name} type="${s ? s.type : "NONE"}" width="${s ? s.width : "0.1 mm"}" color="${s ? s.color : "#000000"}"/>`;
    const fills = this.fills.map((f, i) => {
      const sd = f.sides || [];
      return `<hh:borderFill id="${i + 1}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>` +
        sideXml("leftBorder", sd[0]) + sideXml("rightBorder", sd[1]) + sideXml("topBorder", sd[2]) + sideXml("bottomBorder", sd[3]) +
        `<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>` +
        (f.brush ? `<hc:fillBrush><hc:winBrush faceColor="${f.face || "none"}" hatchColor="#999999" alpha="0"/></hc:fillBrush>` : "") + "</hh:borderFill>";
    }).join("");
    const chars = this.charPrs.map((c, i) => `<hh:charPr id="${i}" height="${c.h}" textColor="${c.color}" shadeColor="${c.shade}" useFontSpace="${c.fs ? 1 : 0}" useKerning="${c.kern ? 1 : 0}" symMark="${c.sym}" borderFillIDRef="2">` +
      `<hh:fontRef ${ALL7(c.f)}/><hh:ratio ${ALL7(c.ratio)}/><hh:spacing ${ALL7(c.sp)}/><hh:relSz ${ALL7(c.rel || 100)}/><hh:offset ${ALL7(c.offset || 0)}/>` +
      (c.i ? "<hh:italic/>" : "") + (c.b ? "<hh:bold/>" : "") +
      `<hh:underline type="${c.u ? "BOTTOM" : "NONE"}" shape="SOLID" color="${c.uc || c.color}"/><hh:strikeout shape="${c.st ? "SOLID" : "NONE"}" color="${c.sc || c.color}"/>` +
      `<hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>` +
      (c.sup ? "<hh:supscript/>" : "") + (c.sub ? "<hh:subscript/>" : "") + "</hh:charPr>").join("");
    // 여백: hp:case는 한글 2016 이후 단위(실제 값), hp:default는 옛 단위(두 배)로 적는다(한글이 저장한 문서와 같다)
    const marginXml = (p, k) => `<hh:margin><hc:intent value="${p.i * k}" unit="HWPUNIT"/><hc:left value="${(p.l + Math.min(0, p.i)) * k}" unit="HWPUNIT"/><hc:right value="${p.r * k}" unit="HWPUNIT"/><hc:prev value="${p.pv * k}" unit="HWPUNIT"/><hc:next value="${p.nx * k}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="${p.lineType}" value="${p.ls}" unit="HWPUNIT"/>`;
    const headingXml = h => {
      const heading = `<hh:heading type="${h?.type || "NONE"}" idRef="${h?.id || 0}" level="${h?.level || 0}"/>`;
      if (h?.type !== "OUTLINE" || h.level < 7) return heading;
      return `<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/paragraph">${heading}</hp:case><hp:default><hh:heading type="NONE" idRef="0" level="0"/></hp:default></hp:switch>`;
    };
    const paras = this.paraPrs.map((p, i) => `<hh:paraPr id="${i}" tabPrIDRef="${p.tab}" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="LTR">` +
      `<hh:align horizontal="${p.al}" vertical="BASELINE"/>${headingXml(p.heading)}` +
      `<hh:breakSetting breakLatinWord="${p.latin}" breakNonLatinWord="${p.keepWord ? "BREAK_WORD" : "KEEP_WORD"}" widowOrphan="0" keepWithNext="${p.kn ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>` +
      `<hh:autoSpacing eAsianEng="0" eAsianNum="0"/>` +
      `<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">${marginXml(p, 1)}</hp:case><hp:default>${marginXml(p, 2)}</hp:default></hp:switch>` +
      `<hh:border borderFillIDRef="${p.bf}" offsetLeft="${p.bo}" offsetRight="${p.bo}" offsetTop="${p.bo ? 283 : 0}" offsetBottom="${p.bo ? 283 : 0}" connect="${p.cn ? 1 : 0}" ignoreMargin="0"/></hh:paraPr>`).join("");
    const heads = [["^1.", "DIGIT"], ["^2.", "HANGUL_SYLLABLE"], ["^3)", "DIGIT"], ["^4)", "HANGUL_SYLLABLE"], ["(^5)", "DIGIT"], ["(^6)", "HANGUL_SYLLABLE"], ["^7", "CIRCLED_DIGIT", 1], ["^8", "CIRCLED_HANGUL_SYLLABLE", 1], ["", "HANGUL_JAMO"], ["", "ROMAN_SMALL", 1]];
    const paraHead = (text, format, level, start, checkable = false) => {
      const a = `start="${start}" level="${level}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="${format}" charPrIDRef="4294967295" checkable="${checkable ? 1 : 0}"`;
      return text ? `<hh:paraHead ${a}>${text}</hh:paraHead>` : `<hh:paraHead ${a}/>`;
    };
    const numbered = this.listNumberings.map(({start, format}, i) =>
      `<hh:numbering id="${i + 2}" start="${start}">${paraHead("^1.", format, 1, start)}</hh:numbering>`).join("");
    const numbering = `<hh:numberings itemCnt="${this.listNumberings.length + 1}"><hh:numbering id="1" start="0">` +
      heads.map(([text, format, checkable], i) => paraHead(text, format, i + 1, 1, checkable)).join("") + "</hh:numbering>" + numbered + "</hh:numberings>";
    const bullets = this.listBullets.length ? `<hh:bullets itemCnt="${this.listBullets.length}">` + this.listBullets.map((ch, i) =>
      `<hh:bullet id="${i + 1}" char="${ch}" useImage="0">${paraHead("", "DIGIT", 1, 1)}</hh:bullet>`).join("") + "</hh:bullets>" : "";
    const styles = this.styles.map(({ type, name, eng, pp, cs, next }, i) => {
      const target = type === "CHAR" ? 0 : this.styles[next]?.type === "PARA" ? next : i;
      return `<hh:style id="${i}" type="${type}" name="${aesc(name)}" engName="${aesc(eng)}" paraPrIDRef="${pp}" charPrIDRef="${cs}" nextStyleIDRef="${target}" langID="1042" lockForm="0"/>`;
    }).join("");
    return `${XML_HEAD}<hh:head ${NS} version="1.5" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>` +
      `<hh:fontfaces itemCnt="7">${fonts}</hh:fontfaces>` +
      `<hh:borderFills itemCnt="${this.fills.length}">${fills}</hh:borderFills>` +
      `<hh:charProperties itemCnt="${this.charPrs.length}">${chars}</hh:charProperties>` +
      `<hh:tabProperties itemCnt="4"><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/><hh:tabPr id="1" autoTabLeft="1" autoTabRight="0"/><hh:tabPr id="2" autoTabLeft="0" autoTabRight="1"/><hh:tabPr id="3" autoTabLeft="0" autoTabRight="0"><hh:tabItem pos="${this.colW}" type="RIGHT" leader="DOT" unit="HWPUNIT"/></hh:tabPr></hh:tabProperties>` +
      numbering + bullets +
      `<hh:paraProperties itemCnt="${this.paraPrs.length}">${paras}</hh:paraProperties>` +
      `<hh:styles itemCnt="${this.styles.length}">${styles}</hh:styles>` +
      this.memoShapeXml() +
      `</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument>` +
      `<hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption><hh:trackchageConfig flags="56"/></hh:head>`;
  }
}

function subList(vAlign, w, h) {
  return `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${vAlign}" linkListIDRef="0" linkListNextIDRef="0" textWidth="${w}" textHeight="${h}" hasTextRef="0" hasNumRef="0">`;
}
function plainOf(p) {
  return p.items.map((it) => (it.k === "t" ? it.s : it.k === "tab" ? "\t" : it.k === "br" ? " " : it.plain || "")).join("").trim();
}

// ---------------------------------------------------------------- 목록 표지
function roman(n) { const t = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]; let s = ""; for (const [v, r] of t) while (n >= v) { s += r; n -= v; } return s; }
function latin(n) { let s = ""; while (n > 0) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); } return s; }
const HANGUL_SEQ = "가나다라마바사아자차카타파하";
function listMark(L) {
  if (L.kind === "ul") return ["• ", "◦ ", "▪ "][Math.min(2, L.level - 1)];
  const n = Math.max(0, L.n);
  const t = String(L.type || "").toLowerCase();
  let s;
  if (t === "a" && L.type === "A" || t === "upper-alpha" || t === "upper-latin") s = latin(n);
  else if (t === "a" || t === "lower-alpha" || t === "lower-latin") s = latin(n).toLowerCase();
  else if (t === "i" && L.type === "I" || t === "upper-roman") s = roman(n);
  else if (t === "i" || t === "lower-roman") s = roman(n).toLowerCase();
  else if (t === "hangul" || t === "korean-hangul-formal") s = HANGUL_SEQ[(n - 1) % HANGUL_SEQ.length] || String(n);
  else s = String(n);
  return `${s}. `;
}
/** 표지 글자의 대략 너비(한글 단위): 내어쓰기 양으로 쓴다 */
function markWidth(text, sizePt) {
  let em = 0;
  for (const ch of text) em += /[ᄀ-ᇿ㄰-㆏가-힯一-鿿＀-￯]/.test(ch) ? 1 : ch === " " ? 0.3 : /[.,)]/.test(ch) ? 0.3 : /[•◦▪]/.test(ch) ? 0.6 : 0.55;
  return R(em * sizePt * 100);
}

// ---------------------------------------------------------------- 묶음 파일들
function koDate(d) {
  const day = "일월화수목금토"[d.getDay()];
  const h = d.getHours();
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${day}요일 ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}
function contentHpf(title, bins, now, editorMeta, editorComments, editorCharts) {
  const iso = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const items = bins.map((b) => `<opf:item id="${b.id}" href="BinData/${b.id}.${b.ext}" media-type="${b.mime}" isEmbeded="1"/>`).join("");
  return `${XML_HEAD}<opf:package ${NS} version="" unique-identifier="" id=""><opf:metadata><opf:title>${xesc(title)}</opf:title><opf:language>ko</opf:language>` +
    `<opf:meta name="creator" content="text"/><opf:meta name="subject" content="text"/><opf:meta name="description" content="text"/><opf:meta name="lastsaveby" content="text">문결</opf:meta>` +
    `<opf:meta name="CreatedDate" content="text">${iso}</opf:meta><opf:meta name="ModifiedDate" content="text">${iso}</opf:meta><opf:meta name="date" content="text">${koDate(now)}</opf:meta><opf:meta name="keyword" content="text"/>` +
    (Object.keys(editorMeta.paragraphs).length ? `<opf:meta name="mungyeol:toc-v1" content="text">${xesc(JSON.stringify(editorMeta))}</opf:meta>` : "") +
    (Object.keys(editorComments).length ? `<opf:meta name="mungyeol:comments-v1" content="text">${xesc(JSON.stringify({ version: 1, comments: editorComments }))}</opf:meta>` : "") +
    (Object.keys(editorCharts).length ? `<opf:meta name="mungyeol:charts-v1" content="text">${xesc(JSON.stringify({ version: 1, charts: editorCharts }))}</opf:meta>` : "") + `</opf:metadata>` +
    `<opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>${items}<opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest>` +
    `<opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`;
}
const VERSION_XML = `${XML_HEAD}<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="1" buildNumber="0" os="1" xmlVersion="1.5" application="Hancom Office Hangul" appVersion="13, 0, 0, 3903 WIN32LEWindows_10"/>`;
const CONTAINER_XML = `${XML_HEAD}<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/><ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/></ocf:rootfiles></ocf:container>`;
const CONTAINER_RDF = `${XML_HEAD}<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/header.xml"/></rdf:Description><rdf:Description rdf:about="Contents/header.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#HeaderFile"/></rdf:Description><rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/section0.xml"/></rdf:Description><rdf:Description rdf:about="Contents/section0.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#SectionFile"/></rdf:Description><rdf:Description rdf:about=""><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#Document"/></rdf:Description></rdf:RDF>`;
const MANIFEST_XML = `${XML_HEAD}<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`;
const SETTINGS_XML = `${XML_HEAD}<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>`;

/**
 * 문결 본문 HTML → .hwpx 바이트
 * @param {string} html 편집기 본문 HTML(<body> 안쪽)
 * @param {object} settings 쪽 설정(orientation·paper·margins(mm)·headerText·footerText·pageNumbers·numberPos·baseSize·font…)
 * @param {{title?: string, final?: boolean}} opts final: 변경 내용 추적을 최종본으로 내보낸다(문결의 '최종본 보기'와 같음)
 * @returns {Promise<Buffer>}
 */
function hwpxEntries(html, settings, opts, decodeImage, previewPng) {
  const s = normSettings(settings);
  const b = new Builder(s, opts && opts.title, opts && opts.final, decodeImage);
  const paras = b.build(parseHtml(String(html || "")));
  const section = b.sectionXml(paras);
  const header = b.headerXml();
  const now = new Date();
  const prv = paras.map(plainOf).filter(Boolean).join("\r\n").slice(0, 1024);
  const files = [
    { name: "mimetype", data: "application/hwp+zip", store: true },
    { name: "version.xml", data: VERSION_XML, store: true },
    { name: "Contents/header.xml", data: header },
    // 그림은 한글처럼 header.xml과 section0.xml 사이에 압축 없이 둔다
    ...b.bins.map((x) => ({ name: `BinData/${x.id}.${x.ext}`, data: x.data, store: true })),
    { name: "Contents/section0.xml", data: section },
    ...b.nativeCharts,
    { name: "Preview/PrvText.txt", data: cleanText(prv) },
    { name: "settings.xml", data: SETTINGS_XML },
    // 미리보기 그림: 한글 저장본과 같은 자리·크기(긴 변 1024)의 흰 쪽
    { name: "Preview/PrvImage.png", data: previewPng(s.landscape ? 1024 : R(1024 * b.pageW / b.pageH), s.landscape ? R(1024 * b.pageW / b.pageH) : 1024), store: true },
    { name: "META-INF/container.rdf", data: CONTAINER_RDF },
    { name: "Contents/content.hpf", data: contentHpf(b.title, b.bins, now, b.editorMeta, b.editorComments, b.editorCharts) },
    { name: "META-INF/container.xml", data: CONTAINER_XML },
    { name: "META-INF/manifest.xml", data: MANIFEST_XML },
  ];
  return files;
}

async function htmlToHwpx(html, settings, opts = {}) {
  return makeZip(hwpxEntries(html, settings, opts, text => Buffer.from(text, "base64"), blankPng));
}

module.exports = { htmlToHwpx, hwpxEntries };

return module.exports;})(),(()=>{const module={exports:{}};
"use strict";
const hwpxFont = typeof window === "object" && window.MGHwpxFont || require("./hwpx-font");
const MAX_IMAGE = 16 * 1024 * 1024;
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const bookmarkId = name => /^bookmark-[\w-]+$/.test(name) ? name : "bookmark-hwpx-" + Array.from(String(name)).map(char => char.codePointAt(0).toString(16)).join("-");

// 스타일 번호는 문서마다 다르다. 예전 문결의 캡션 6도 문결의 개요 5로 읽지 않도록 이름으로 변환한다.
const paragraphStyleIds = new Map([
  ["바탕글", "Normal"], ["본문", "Body"],
  ...Array.from({length: 10}, (_, i) => ["개요 " + (i + 1), "Outline " + (i + 1)]),
  [], ["머리말", "Header"], ["각주", "Footnote"], ["미주", "Endnote"], ["메모", "Memo"],
  ["차례 제목", "TOC Heading"], ["차례 1", "TOC 1"], ["차례 2", "TOC 2"], ["차례 3", "TOC 3"], ["캡션", "Caption"],
].flatMap((names, id) => names.map(name => [name, id])));

function tocOptions(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out = {};
  for (const key of ["outline", "styles", "numbered", "dots", "pageNumbers", "links"]) if (typeof value[key] === "boolean") out[key] = value[key];
  out.depth = Math.max(1, Math.min(10, parseInt(value.depth, 10) || 3));
  if (typeof value.title === "string") out.title = value.title.slice(0, 160);
  return out;
}

// ---------- 한글 문서 → HTML ----------
const HWP_MM = (v) => Math.round((Number(v) || 0) / 7200 * 25.4 * 10000) / 10000;
const KNOWN_PAPERS = { A3: [297, 420], A4: [210, 297], A5: [148, 210], B5: [182, 257], B4: [257, 364], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
const PAGE_NUMBER_POS = { BOTTOM_CENTER: "bottom-center", BOTTOM_RIGHT: "bottom-right", BOTTOM_LEFT: "bottom-left", TOP_CENTER: "top-center", TOP_RIGHT: "top-right", TOP_LEFT: "top-left", INSIDE_TOP: "top-inside", OUTSIDE_TOP: "top-outside", INSIDE_BOTTOM: "bottom-inside", OUTSIDE_BOTTOM: "bottom-outside" };
const IMG_MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", webp: "image/webp" };
const SERIF = /바탕|명조|교과서|batang|myeongjo|myungjo|serif|times|georgia|mincho|ming|garamond/i;
const TABLE_SIDES = ["left", "right", "top", "bottom"];
const TABLE_LINE = { SOLID: "solid", DASH: "dashed", DOT: "dotted", DOUBLE: "double", DOUBLE_SLIM: "double", DASH_DOT: "dashed", DASH_DOT_DOT: "dashed" };
const tableLength = (v) => Number.isFinite(v) && v >= 0 && v <= 200000;
const exactMm = (v) => `${(v * 25.4 / 7200).toFixed(5)}mm`;

function columnWidths(table) {
  if (!(Number.isInteger(table.cols) && table.cols > 0 && table.cols <= 256)) return [];
  const widths = Array(table.cols).fill(0);
  for (const cell of table.cells) {
    if (cell.cs === 1 && cell.c >= 0 && cell.c < widths.length && tableLength(cell.w) && cell.w) widths[cell.c] ||= cell.w;
  }
  for (const cell of table.cells) {
    if (cell.cs < 2 || cell.c < 0 || cell.c + cell.cs > widths.length || !tableLength(cell.w) || !cell.w) continue;
    const covered = widths.slice(cell.c, cell.c + cell.cs);
    const missing = covered.filter((width) => width === 0).length;
    const rest = cell.w - covered.reduce((sum, width) => sum + width, 0);
    if (missing && rest > 0) for (let i = cell.c; i < cell.c + cell.cs; i++) widths[i] ||= rest / missing;
  }
  const missing = widths.filter((width) => width === 0).length;
  if (missing) {
    const known = widths.reduce((sum, width) => sum + width, 0);
    const remaining = table.w - known;
    const fallback = remaining > 0 && tableLength(table.w) ? remaining / missing : (known / (widths.length - missing) || 1000);
    return widths.map((width) => width || fallback);
  }
  return widths;
}

function fontFamily(face, keepNamedCut = false, single = false) {
  const name = String(face || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  if (!name) return "";
  // 이 PC에 없는 한글 글꼴(HY울릉도M 등)은 크로미엄이 아무 글꼴로나 바꾸어 굵은 글자가 뭉개질 수 있어,
  // 한글처럼 비슷한 기본 글꼴(돋움 계열 → 맑은 고딕, 바탕 계열 → 바탕)로 이어지게 한다
  const serif = SERIF.test(name) && !/sans[ -]?serif/i.test(name);
  const fallback = serif ? '"바탕",Batang,"HCR Batang",serif' : '"맑은 고딕","Malgun Gothic",sans-serif';
  const cut = hwpxFont.cutWeight(name), base = cut && hwpxFont.baseFamily(name);
  const aliases = [name];
  if (base && /^Pretendard$/i.test(base) && !keepNamedCut) aliases.unshift("Pretendard", "Pretendard Variable");
  else {
    if (base) aliases.push(base);
    if (/^Pretendard$/i.test(base || name)) aliases.push("Pretendard Variable");
  }
  const names = aliases.map(face => `"${face.replace(/["\\]/g, "\\$&")}"`);
  // 문서 설정에는 글꼴 하나만 넣을 수 있다. 글자 모양에는 대체 글꼴도 함께 둔다.
  return single ? names[0] : names.join(",") + "," + fallback;
}

async function hangulToDoc(bytes, ext, { hangul, inflate, base64, randomUUID }) {
  const { scriptOf: fontScript, fromShape } = typeof window === "object" && window.MGHwpChar || require("./src/hwp-char");
  const originalChar = (shape, script) => {
    const data = fromShape(shape,script);
    return data ? ` data-hwp-char="${esc(JSON.stringify(data))}"` : "";
  };
  const doc = ext === "hwp" ? await hangul.parseHwp(bytes, inflate) : await hangul.parseHwpx(bytes, inflate);
  // 문서 안의 스타일 번호와 편집기 번호를 한 번만 대응시킨다.
  // 다음 문단이 아직 본문에 없어도 그 스타일과 이어지는 관계를 남긴다.
  const styleIds = new Map();
  let customId = 22;
  for (const key of Object.keys(doc.styles || {})) {
    const named = doc.styles[key];
    if (named?.type !== "PARA") continue;
    const known = paragraphStyleIds.get(named.name) ?? paragraphStyleIds.get(named.engName);
    if (known !== undefined) styleIds.set(Number(key), known);
    else if (customId < 256 && (named.name || named.engName)) styleIds.set(Number(key), customId++);
  }
  const chartWarnings = doc.chartWarnings || new Set();
  const chartsRead = new Set();
  function chartPlaceholder(message) {
    chartWarnings.add(message);
    return `<span>[차트 원본 보존 불가 · ${esc(message)}]</span>`;
  }
  // 비어 있는 줄에는 문서에서 가장 많이 쓰인 글자 크기를 적용한다.
  const sizes = new Map();
  for (const sec of doc.sections) for (const p of sec.paras) for (const [, cs] of p.csRuns) { const sz = doc.charShapes[cs]?.size; if (sz) sizes.set(sz, (sizes.get(sz) || 0) + 1); }
  const bodySize = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 1000;
  const notes = { foot: 0, end: 0 };
  const activeMemos = new Map();
  const memoDetails = new Map();
  let imageBudget = 24 * 1024 * 1024;
  const imagesRead = new Map();

  const plain = (paras) => paras.map((p) => p.text.filter((c) => typeof c === "string" && c !== "\u0000").join("").replace(/\t/g, " ")).join("\n").trim();

  function memoDetail(memo) {
    if (memoDetails.has(memo.fieldId)) return memoDetails.get(memo.fieldId);
    const nativeBody = memo.paras.map(p => p.text.filter(c => typeof c === "string" && c !== "\u0000").join("")).join("\n");
    const metadataKey = Object.hasOwn(doc.editorComments || {}, memo.fieldId) ? memo.fieldId : memo.id;
    const stored = Object.hasOwn(doc.editorComments || {}, metadataKey) ? doc.editorComments[metadataKey] : null;
    const sameBody = stored?.nativeBody === nativeBody;
    const prior = sameBody && stored?.thread?.version === 1 ? stored.thread : null;
    let time = "";
    const ticks = /^MEMO\/\d+\/\d+\/(\d+)\/(\d+)\//.exec(memo.command || "");
    if (ticks) {
      try {
        const milliseconds = Number(((BigInt(ticks[2]) << 32n) + BigInt(ticks[1])) / 10000n - 11644473600000n);
        if (Number.isFinite(milliseconds) && milliseconds > -11644473600000) time = new Date(milliseconds).toISOString();
      } catch { /* An invalid native time remains unknown. */ }
    } else if (memo.createdLocal && Number.isFinite(Date.parse(memo.createdLocal))) time = new Date(memo.createdLocal).toISOString();
    if (prior?.createdAt && time && Math.floor(Date.parse(prior.createdAt) / 1000) === Math.floor(Date.parse(time) / 1000)) time = prior.createdAt;
    const id = typeof prior?.id === "string" && /^comment-[\w-]{1,160}$/.test(prior.id) ? prior.id : `comment-${randomUUID()}`;
    const thread = {
      version: 1, id, author: memo.author || "", createdAt: time,
      updatedAt: typeof prior?.updatedAt === "string" ? prior.updatedAt : time,
      replies: Array.isArray(prior?.replies) ? prior.replies.filter(reply => reply && typeof reply === "object").map(reply => ({
        id: String(reply.id || ""), author: String(reply.author || ""), createdAt: String(reply.createdAt || ""),
        updatedAt: String(reply.updatedAt || ""), text: String(reply.text || ""),
      })) : [],
    };
    const native = { id: memo.id, fieldId: memo.fieldId, createdLocal: memo.createdLocal || "", command: memo.command || "", number: memo.number || "", memoShapeIdRef: memo.memoShapeIdRef || "65535", memoShape: memo.shape, author: thread.author, time };
    const note = sameBody && typeof stored.note === "string" ? stored.note : nativeBody;
    const marker = `<sup class="inline-note" data-note-kind="comment" data-comment-id="${esc(id)}" data-note="${esc(note)}" data-author="${esc(thread.author)}" data-time="${esc(time)}" data-comment-thread="${esc(JSON.stringify(thread))}" data-comment-native="${esc(JSON.stringify(native))}"></sup>`;
    const result = { id, marker };
    memoDetails.set(memo.fieldId, result);
    return result;
  }

  async function picHtml(o) {
    const bin = o.bin != null ? doc.bins.get(String(o.bin)) : null;
    const label = o.bin == null ? "그림" : `그림 ‘${String(o.bin).slice(0, 80)}’`;
    if (!bin) throw new Error(`${label}의 원본 그림 파일을 문서 안에서 찾을 수 없어요.`);
    if (!Object.hasOwn(IMG_MIME, bin.ext)) throw new Error(`${label}의 ${bin.ext} 형식은 편집할 수 없어요. 원본을 보호하기 위해 열기를 중단했어요.`);
    const checkSize = size => {
      if (size > MAX_IMAGE) throw new Error(`${label}이 그림 한 개의 편집 한도(16 MiB)를 넘어요.`);
      if (size > imageBudget) throw new Error(`${label}을 포함하면 문서 전체 그림의 편집 한도(24 MiB)를 넘어요.`);
    };
    checkSize(bin.size);
    let data;
    try { data = await bin.load(); } catch (error) { throw new Error(`${label}을 읽지 못했어요. ${error.message}`); }
    if (!data?.length) throw new Error(`${label}의 그림 파일이 비어 있거나 문서에 없어요.`);
    if (bin.size != null && bin.size !== data.length) throw new Error(`${label}의 실제 크기가 문서에 기록된 크기와 달라요.`);
    checkSize(data.length);
    imageBudget -= data.length;
    imagesRead.set(String(o.bin), (imagesRead.get(String(o.bin)) || 0) + 1);
    const px = o.w ? Math.max(1, Math.round(o.w / 7200 * 96)) : 0;
    const dimensions = o.w > 0 && o.h > 0 ? ` style="width:${o.w / 75}px;aspect-ratio:${o.w} / ${o.h}"` : "";
    const chart = Object.hasOwn(doc.editorCharts || {}, o.id) && doc.editorCharts[o.id];
    const chartData = chart?.bin === o.bin && chart.crc === bin.crc ? ` data-mg-chart="${esc(JSON.stringify(chart.data))}"` : "";
    const align = String(o.pos?.halign || "").toLowerCase();
    const placement = !o.inline && (align === "center" || /^(left|right)$/.test(align) && /^(SQUARE|TIGHT|THROUGH)$/.test(o.layout?.textWrap)) ? ` class="img-${align}"` : "";
    return `<img src="data:${IMG_MIME[bin.ext]};base64,${base64(data)}" alt="${esc(o.alt ?? "그림")}"${px ? ` width="${px}"` : ""}${dimensions}${layoutAttrs(o)}${placement}${chartData}>`;
  }

  function layoutAttrs(o) {
    return ` data-as-char="${o.inline ? 1 : 0}"${o.layout ? ` data-hwp-pos="${esc(JSON.stringify(o.layout))}"` : ""}`;
  }

  async function chartHtml(o) {
    chartsRead.add(o);
    const src = o.native;
    if (!src) return chartPlaceholder(o.warning || "차트의 원본 데이터를 찾을 수 없어요.");
    const dependencies = [];
    for (const {id,bin} of src.dependencies) {
      let bytes;
      try { bytes = await bin.load(); } catch { return chartPlaceholder("차트에 연결된 파일의 압축을 풀 수 없어요."); }
      if (!bytes?.length || bytes.length !== bin.size) return chartPlaceholder("차트에 연결된 파일의 실제 크기가 원본 기록과 달라요.");
      dependencies.push({id,path:bin.path,mediaType:bin.mediaType || "application/octet-stream",base64:base64(bytes)});
    }
    const align = String(o.pos.halign).toLowerCase();
    const width = Math.max(20,Math.min(100,Math.round(o.w / (o.bodyWidth || 42520) * 10000) / 100));
    const originalLayout = {width:src.data?.width || width, ratio:src.data?.ratio || Math.max(.35,Math.min(1.2,o.h / (o.w || 1))),
      ...(src.fontFamily ? {fontFamily:src.fontFamily} : {}),
      align:["left","right","center"].includes(align) ? align : "center",
      wrap:!o.inline && ["left","right"].includes(align) && ["SQUARE","TIGHT","THROUGH"].includes(o.layout.textWrap)};
    const data = src.data ? {palette:"apple",rot:0,flipH:false,flipV:false,...src.data,...originalLayout} : null;
    const source = { version:1, path:src.path, xml:src.xml, control:src.control, namespaces:src.namespaces, dependencies, data, originalLayout, width:o.w, height:o.h };
    if (src.table) source.table = src.table;
    return `<figure class="mg-chart" contenteditable="false"${data ? ` data-chart="${esc(JSON.stringify(data))}"` : ""} data-hwp-chart-source="${esc(JSON.stringify(source))}"${layoutAttrs(o)}></figure>`;
  }

  async function tableHtml(t) {
    const columns = columnWidths(t);
    const total = tableLength(t.w) && t.w > 0 ? t.w : columns.reduce((sum, width) => sum + width, 0);
    const tableStyle = total > 0 ? [`width:${exactMm(total)}`] : [];
    const sides = t.out || [];
    for (const [index, side] of TABLE_SIDES.entries()) {
      if (tableLength(sides[index])) tableStyle.push(`margin-${side}:${exactMm(sides[index])}`);
    }
    if (!t.inline && t.pos?.halign === "CENTER") tableStyle.push("margin-left:auto", "margin-right:auto");
    if (!t.inline && t.pos?.halign === "RIGHT") tableStyle.push("margin-left:auto");
    const colTotal = columns.reduce((sum, width) => sum + width, 0);
    const colgroup = colTotal ? `<colgroup>${columns.map((width) => `<col style="width:${(width * 100 / colTotal).toFixed(6)}%">`).join("")}</colgroup>` : "";
    const grid = [];
    for (const cell of t.cells) (grid[cell.r] ||= []).push(cell);
    const rows = [];
    for (const row of grid) {
      if (!row) continue;
      row.sort((a, b) => a.c - b.c);
      const cells = [];
      for (const cell of row) {
        const inner = await parasHtml(cell.paras, true, false, cell);
        const style = [`vertical-align:${({ CENTER: "middle", BOTTOM: "bottom" })[cell.valign] || "top"}`];
        if (tableLength(cell.h) && cell.h > 0) style.push(`height:${exactMm(cell.h)}`);
        for (const [index, side] of TABLE_SIDES.entries()) {
          if (tableLength(cell.m?.[index])) style.push(`padding-${side}:${exactMm(cell.m[index])}`);
        }
        const border = doc.borderFills[cell.bf] || doc.borderFills[t.bf];
        if (border) {
          if (/^#[\da-f]{6}$/i.test(border.fill)) style.push(`background-color:${border.fill}`);
          for (const side of TABLE_SIDES) {
            const edge = border[side];
            if (!edge) continue;
            if (edge.type === "NONE") style.push(`border-${side}:none`);
            else if (/^#[\da-f]{6}$/i.test(edge.color) && Number.isFinite(edge.width) && edge.width > 0 && edge.width <= 10) {
              style.push(`border-${side}:${edge.width}mm ${TABLE_LINE[edge.type] || "solid"} ${edge.color}`);
            }
          }
        }
        // 한글의 머리행 반복은 표와 셀 양쪽에서 켜져 있을 때만 복원한다.
        const tag = t.repeatHeader && cell.header ? "th" : "td";
        cells.push(`<${tag}${cell.cs > 1 ? ` colspan="${cell.cs}"` : ""}${cell.rs > 1 ? ` rowspan="${cell.rs}"` : ""} style="${style.join(";")}">${inner || "<br>"}</${tag}>`);
      }
      rows.push(`<tr>${cells.join("")}</tr>`);
    }
    return `<table class="hwp-table"${layoutAttrs(t)}${tableStyle.length ? ` style="${tableStyle.join(";")}"` : ""}>${colgroup}<tbody>${rows.join("")}</tbody></table>`;
  }

  async function objHtml(o, after, inNote) {
    if (!o || typeof o !== "object") return "";
    if (o.type === "foot" || o.type === "end") {
      if (inNote) return "";
      const kind = o.type === "foot" ? "footnote" : "endnote";
      const n = ++notes[o.type];
      const rich = await parasHtml(o.paras, true, true);
      return `<sup class="inline-note" data-note-kind="${kind}" data-note="${esc(plain(o.paras))}" data-note-html="${esc(rich)}">[${o.type === "foot" ? "각주" : "미주"} ${n}]</sup>`;
    }
    // 수식: 한글 수식 스크립트를 문결 수식(equation.js가 그린다)으로. 글자 크기·색도 옮긴다
    if (typeof o.eq === "string" && o.eq.trim()) {
      const st = [];
      if (o.eqSize >= 4 && o.eqSize <= 200) st.push(`font-size:${Number(o.eqSize.toFixed(2))}pt`);
      if (/^#[0-9a-f]{6}$/i.test(o.eqColor || "") && !/^#000000$/i.test(o.eqColor)) st.push(`color:${o.eqColor}`);
      const script = o.eq.replace(/\r\n?/g, "\n");
      return `<span class="mg-eq" data-eq="${esc(script)}"${st.length ? ` style="${st.join(";")}"` : ""}>${esc(script)}</span>`;
    }
    if (inNote && o.type === "pic") throw new Error("각주·미주 안의 원본 그림을 보존할 수 없어 열기를 중단했어요.");
    if (inNote && o.type === "chart") { chartsRead.add(o); return chartPlaceholder("각주나 미주 안의 차트를 사본에 담을 수 없어요."); }
    if (inNote) return "";
    if (o.type === "chart") return chartHtml(o);
    if (o.type === "tbl" || o.type === "pic") return o.type === "tbl" ? tableHtml(o) : picHtml(o);
    if (o.type === "shape" && o.text) { after.push(await parasHtml(o.text.paras)); return ""; }
    if (o.type === "group") { for (const it of o.items || []) { const part = await objHtml(it, after); if (part) after.push(part); } return ""; }
    return "";
  }

  function runStyle(c, face, script) {
    if (!c) return "";
    const family = fontFamily(face, c.bold), cut = hwpxFont.cutWeight(face);
    // Bold on a named static cut is an additional HWP character attribute.
    const st = [`font-weight:${c.bold ? cut ? "bold" : 700 : cut || 400}`, `font-style:${c.italic ? "italic" : "normal"}`];
    if (family) st.push(`font-family:${family}`);
    const deco = [c.underline && "underline", c.strike && "line-through"].filter(Boolean);
    if (deco.length) st.push(`text-decoration:${deco.join(" ")}`);
    // 밑줄·취소선 색이 글자 색과 다르면 그 색으로 긋는다(한 글자 덩이에 색은 하나라 밑줄 색을 먼저 본다)
    const lineColor = c.underline ? c.underlineColor : c.strike ? c.strikeColor : null;
    if (deco.length && lineColor && lineColor.toLowerCase() !== String(c.color || "").toLowerCase()) st.push(`text-decoration-color:${lineColor}`);
    if (c.color) st.push(`color:${c.color}`);
    if (c.shade && !/^#f{6}$/i.test(c.shade)) st.push(`background-color:${c.shade}`);
    const relativeSize = c.rel?.[script] || 100;
    const size = c.size * relativeSize / 10000;
    if (size > 0) st.push(`font-size:${Number(size.toFixed(4))}pt`);
    const ratio = c.ratio?.[script] || 100;
    const spacing = c.spacing?.[script] || 0;
    // 자간은 글자 사이 간격으로 옮긴다. 장평(글자 폭)은 간격으로 흉내 내면 글자끼리 겹치므로
    // font-stretch로 표시해 두고, 화면(src/hwpfit.js)이 글자 모양을 가로로 줄이거나 늘린다.
    const tracking = spacing * size / 100;
    st.push(`letter-spacing:${Number(tracking.toFixed(4))}pt`);
    st.push(`--hwp-font-space:${c.useFontSpace ? 1 : 0}`, `font-kerning:${c.useKerning ? "normal" : "none"}`);
    if (ratio !== 100 && ratio >= 50 && ratio <= 200) st.push(`font-stretch:${ratio}%`);
    if (c.dotAbove) st.push("text-emphasis:filled dot", "text-emphasis-position:over right");
    if (c.sup || c.sub) st.push(`vertical-align:${c.sup ? "super" : "sub"}`);
    return st.join(";");
  }

  async function paraHtml(p, inCell, inNote, overflowBlank, inPageArea, toc, linkState = {}) {
    const ps = doc.paraShapes[p.ps] || {};
    const runs = p.csRuns.length ? p.csRuns : [[0, 0]];
    const before = [], after = [];
    let html = "";
    let afterNumber = false;
    let atLineStart = true;
    let activeLink = linkState.id ?? null;
    let activeHref = linkState.href ?? null;
    const openMemos = () => [...activeMemos.values()].map(memo => `<span class="doc-style-comment-anchor" data-comment-id="${esc(memoDetail(memo).id)}">`).join("");
    const closeMemos = () => "</span>".repeat(activeMemos.size);
    html += openMemos();
    if (activeLink != null) html += `<a href="${esc(activeHref)}">`;
    const controls = new Map();
    // 영문·숫자가 든 덩어리만 낱말 상자로 묶는다. 구두점뿐인 덩어리와 영문 앞에 붙은 줄 머리 금칙 문자(. , ! ? ) 따위)는 상자 밖에 두어,
    // 줄 끝에서 마침표·닫는 따옴표·괄호가 앞 글자와 함께 다음 줄로 넘어가게 한다(한글의 금칙 처리). 영문 뒤에 붙는 전각·곡선 닫는 부호는 상자 안에 둔다.
    // 긴 URL이나 식별자를 통째로 inline-block에 넣으면 좁은 표 칸에서 다음 쪽으로 나뉘지 않는다.
    const latinWord = word => word.length > 64 || word === "&emsp;" || !/[A-Za-z0-9]/.test(word.replace(/&(?:quot|amp|lt|gt|#39);/g, "")) ? word : word.replace(/^([.,!?:;)\]}%]*)([^]+)$/, (_, head, rest) => `${head}<span class="hwp-word">${rest}</span>`);
    // 2.6.41: 띄어쓰기에서만 줄을 나누는 문단(어절 단위)은 영문·숫자가 든 어절을 통째로 묶는다. 브라우저는 keep-all이어도
    // ‘조정환|(2015,’ ‘Sonnet)|내’처럼 한글과 괄호 사이에서 줄을 나누지만 한글은 어절 안에서 나누지 않는다
    // 한글만으로 된 어절은 keep-all이 지키므로 그대로 두고, 부호·영문·숫자가 섞인 어절(‘<미디어서베이>,’ ‘양정애·유효선’)만 묶는다
    // 끝에만 마침표·쉼표·닫는 부호가 붙은 한글 어절(‘않은데..’)은 브라우저도 그 앞에서 나누지 않으므로 묶지 않는다(상자가 많으면 줄 너비 반올림이 쌓인다)
    const hangulOnly = word => /^[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]+$/.test(word.replace(/(?:[.,!?:;)\]}%\u2026\u201d\u2019\u300d\u300f\u3009\u300b\uff09\uff0c\u3001\u3002\uff0e]|&(?:quot|#39);)+$/, ""));
    const mixedWord = word => word.length > 64 || word === "&emsp;" || hangulOnly(word) ? word : word.replace(/^([.,!?:;)\]}%]*)([^]+)$/, (_, head, rest) => `${head}<span class="hwp-word">${rest}</span>`);
    const wholeWords = part => part.split(/(\s+|&(?:emsp|ensp|nbsp|thinsp|#160|#8194|#8195);)/).map((t, i) => i % 2 || !t ? t : mixedWord(t)).join("");
    const latinWords = text => ps.latinBreak && ps.latinBreak !== "KEEP_WORD" ? text : text.split(/(<[^>]*>)/).map(part => part.startsWith("<") ? part : ps.keepWord ? wholeWords(part) : part.replace(/[\x21-\x7e]+[\u2019\u201d\u2026\u00b7\u3001\u3002\u3009\u300b\u300d\u300f\u3011\uff01\uff09\uff0c\uff0e\uff1a\uff1b\uff1f\uff3d\uff5d]*/g, latinWord)).join("");
    for (const control of p.controls || []) {
      if (!controls.has(control.pos)) controls.set(control.pos, []);
      controls.get(control.pos).push(control);
    }
    const leadingBookmark = (p.controls || []).find(control => control.type === "bookmark" && control.name && !control.editor && p.text.slice(0, control.pos).every(value => value == null || typeof value === "string" && /^[\s\u0000]*$/.test(value)));
    for (let r = 0; r < runs.length; r++) {
      const [start, cs] = runs[r];
      const end = r + 1 < runs.length ? runs[r + 1][0] : p.text.length;
      const shape = doc.charShapes[cs];
      const faces = shape?.face || {};
      const byScript = new Map();
      let activeStyle = "", script;
      let piece = "";
      const flush = () => {
        if (!piece) return;
        // 장평이 바뀐 글은 낱말마다 따로 묶어 줄바꿈이 낱말 사이에서 일어나게 한다
        if (/font-stretch:/.test(activeStyle)) html += piece.split(/(<[^>]*>)/).map(part => {
          if (part.startsWith("<")) return part;
          return part.split(/(\s+|&emsp;)/).map(text => !text ? "" : `<span${text.length > 64 || /^(\s+|&emsp;)$/.test(text) ? "" : ' class="hwp-cond"'}${activeStyle}>${text}</span>`).join("");
        }).join("");
        else html += activeStyle ? `<span${activeStyle}>${latinWords(piece)}</span>` : latinWords(piece);
        piece = "";
      };
      const changeMemos = (update, marker = "") => {
        flush();
        if (activeLink != null) html += "</a>";
        html += closeMemos();
        update();
        html += marker + openMemos();
        if (activeLink != null) html += `<a href="${esc(activeHref)}">`;
      };
      for (let i = start; i < end; i++) {
        for (const control of controls.get(i) || []) {
          if (control.type === "bookmark" && control.name && !control.editor && control !== leadingBookmark) {
            flush();
            html += `<span id="${esc(bookmarkId(control.name))}" data-bookmark="${esc(control.name)}"></span>`;
          } else if (control.type === "memo-start") {
            const memo = control.memo;
            changeMemos(() => activeMemos.set(control.id, memo));
          } else if (control.type === "memo-end") {
            const memo = activeMemos.get(control.id);
            if (memo) changeMemos(() => activeMemos.delete(control.id), memoDetail(memo).marker);
          } else if (control.type === "link-start") {
            const target = String(control.href || "").trim();
            const href = target.startsWith("#") && target.length > 1 ? "#" + bookmarkId(target.slice(1)) : /^(?:https?:\/\/|mailto:)[^\u0000-\u0020<>]+$/i.test(target) ? target : null;
            if (href) {
              flush();
              if (activeLink != null) html += "</a>";
              html += `<a href="${esc(href)}">`;
              activeLink = control.id || "";
              activeHref = href;
            }
          } else if (control.type === "link-end" && activeLink != null && (!control.id || control.id === activeLink)) {
            flush(); html += "</a>"; activeLink = null;
          }
        }
        const c = p.text[i];
        if (c == null || c === "\u0000") continue;
        // HWP 마지막 CR은 문단 종료 기호다. 사용자가 Shift+Enter로 넣은 LF만 줄 바꿈으로 둔다.
        if (ext === "hwp" && c === "\r" && i === p.text.length - 1) continue;
        if (typeof c === "object") {
          // 표를 지우거나 캡션을 떼어 저장했던 파일에도 번호 필드는 본문에 남아 있다.
          if (c.type === "autonum" && ["TABLE", "PICTURE", "FIGURE"].includes(c.kind)) {
            flush();
            const label = (c.prefix || "") + (c.display || c.number) + (c.suffix || "");
            const attr = esc(JSON.stringify(c));
            const css = runStyle(shape, faces.h || faces.l, "h");
            html += `<span data-hwp-caption="${attr}" style="${esc(css)}"${originalChar(shape,"h")}>${esc(label)}</span>`;
          } else if (inNote && c.type === "autonum") afterNumber = true;
          else if (inPageArea && c.type === "autonum" && ["PAGE", "TOTAL_PAGE"].includes(c.kind)) {
            const attrs = [["format", c.format], ["prefix", c.prefix], ["suffix", c.suffix]].filter(([, value]) => typeof value === "string");
            piece += `<span data-page-field="${c.kind}"${attrs.map(([key, value]) => ` data-page-${key}="${esc(value)}"`).join("")}>${c.kind === "PAGE" ? "쪽 번호" : "전체 쪽 수"}</span>`;
          }
          else if (c.type === "chart" && inPageArea) {
            chartsRead.add(c); flush(); html += chartPlaceholder("머리말·꼬리말에 있는 차트를 사본에 담을 수 없어요.");
          } else if (c.type === "pic" || c.type === "tbl" || c.type === "chart") {
            flush();
            html += await objHtml(c, after, inNote);
            if (c.caption?.length) {
              const position = c.caption[0].caption.side;
              const target = position === "TOP" || position === "LEFT" ? before : after;
              target.push(await parasHtml(c.caption, true));
            }
          }
          else piece += await objHtml(c, after, inNote);
          continue;
        }
        if (afterNumber) {
          afterNumber = false;
          if (c === " " || c === "\t") continue;
        }
        script = fontScript(c, script);
        if (!byScript.has(script)) {
          const face = faces[script] || faces.h || faces.l;
          const style = runStyle(shape, face, script);
          const chosenFace = !shape?.bold && hwpxFont.cutWeight(face) ? ` data-font-face="${esc(face)}"` : "";
          byScript.set(script, style ? ` style="${esc(style)}"${chosenFace}${originalChar(shape, script)}` : "");
        }
        const nextStyle = byScript.get(script);
        if (nextStyle !== activeStyle) { flush(); activeStyle = nextStyle; }
        // A typed leading blank is part of the paragraph, and must not expand during justification.
        // 탭은 편집기에서 Tab으로 넣는 것과 같은 탭 칸(크로미엄 탭 span)으로 둔다 → 탭 간격(40pt)에 맞춰 서고, 저장하면 다시 <hp:tab/>이 된다
        piece += atLineStart && c === " " ? '<span class="hwp-word" style="white-space:pre"> </span>' : c === "\n" ? "<br>" : c === "\t" ? '<span style="white-space:pre">\t</span>' : esc(c);
        if (c !== " " && c !== "\t") atLineStart = c === "\n";
      }
      flush();
    }
    if (activeLink != null) html += "</a>";
    // 문단 끝 줄 바꿈 뒤에도 커서를 둘 수 있게 크로미엄의 마지막 빈 줄 자리표를 복원한다.
    if (p.text.at(ext === "hwp" && p.text.at(-1) === "\r" ? -2 : -1) === "\n") html += "<br>";
    linkState.id = activeLink;
    linkState.href = activeLink == null ? null : activeHref;
    html += closeMemos();
    for (const [id, memo] of activeMemos) {
      if (memo.endFound) continue;
      html += memoDetail(memo).marker;
      activeMemos.delete(id);
    }
    if (toc && /^bookmark-[\w-]{1,160}$/.test(p.editor?.entry || "")) {
      const text = p.text.filter(value => typeof value === "string" && value !== "\u0000").join("");
      const tab = text.lastIndexOf("\t");
      const label = tab < 0 ? text : text.slice(0, tab);
      const page = tab < 0 ? "" : text.slice(tab + 1);
      const title = `<span class="doc-style-toc-text">${esc(label)}</span>`;
      const number = tab < 0 ? "" : `<span class="doc-style-toc-${toc.dots !== false ? "dots" : "gap"}">\t</span><span class="doc-style-toc-page">${esc(page)}</span>`;
      html = toc.links !== false ? `<a class="doc-style-toc-link" href="#${esc(p.editor.entry)}">${title}${number}</a>` : title + number;
    }
    const align = { LEFT: "left", CENTER: "center", RIGHT: "right", JUSTIFY: "justify", DISTRIBUTE: "justify", DISTRIBUTE_SPACE: "justify" }[ps.align];
    const props = ["white-space:pre-wrap"];
    props.push(`--hwp-latin-break:${({ BREAK_WORD: "character", HYPHENATION: "hyphen" })[ps.latinBreak] || "word"}`);
    if (align) props.push(`text-align:${align}`);
    if (ps.align === "DISTRIBUTE") props.push("text-align-last:justify", "text-justify:inter-character");
    if (ps.align === "DISTRIBUTE_SPACE") props.push("text-align-last:justify", "text-justify:inter-word");
    if (ps.keepWord !== undefined) props.push(`word-break:${ps.keepWord ? "keep-all" : "normal"}`);
    // 한글의 들여쓰기·내어쓰기: indent가 양수면 첫 줄만 들여 쓰고, 음수(내어쓰기)면 첫 줄은 왼쪽 여백에 두고
    // 둘째 줄부터 |indent|만큼 들여 쓴다. CSS의 음수 text-indent는 첫 줄을 여백 밖으로 내보내므로,
    // 왼쪽 여백에 |indent|를 더하고 첫 줄만 그만큼 당겨 한글과 같은 자리에 둔다(표 칸 밖으로 튀어나가지 않게).
    const hang = Number.isFinite(ps.indent) && ps.indent < 0 ? -ps.indent : 0;
    // 인용 왼쪽 선과 안쪽 여백은 편집기 CSS가 더한다. 다시 저장할 때마다 여백을 더하지 않는다.
    const quote = !inCell && p.editor?.tag === "blockquote" && !/<(?:table|figure)\b/.test(html);
    const quoteInset = quote && Number.isInteger(p.editor.quoteInset) && p.editor.quoteInset > 0 && p.editor.quoteInset <= 409900 ? p.editor.quoteInset : 0;
    for (const [css, key] of [["margin-left", "left"], ["margin-right", "right"], ["text-indent", "indent"], ["margin-top", "prev"], ["margin-bottom", "next"]]) {
      if (!Number.isFinite(ps[key])) continue;
      const value = key === "left" ? ps.left + hang - quoteInset : ps[key];
      props.push(`${css}:${value / 100}pt`);
    }
    if (hang && !Number.isFinite(ps.left)) props.push(`margin-left:${hang / 100}pt`);
    // 표의 마지막 줄도 저장 시점의 줄 배치(lineseg)가 아닌 문단 모양을 편집한다.
    // 최소·여백만은 글자 크기가 바뀌면 함께 달라지므로 고정 높이로 환산하지 않는다.
    const attributes = [];
    // 제목이라도 한글에서 '다음 문단과 함께'를 끈 경우 기본 제목 서식으로 덮지 않는다.
    if (typeof ps.keepNext === "boolean") attributes.push('data-hwp-keep-next="' + Number(ps.keepNext) + '"');
    const { type, value } = ps.ls || {};
    if (["BETWEEN_LINES", "AT_LEAST"].includes(type) && Number.isInteger(value) && value >= 0 && value <= 409600) {
      const amount = `${value / 100}pt`;
      props.push(`--hwp-line-pt:${amount}`, type === "AT_LEAST" ? `line-height:max(1em, ${amount})` : `line-height:calc(1em + ${amount})`);
      attributes.push(`data-hwp-line="${esc(JSON.stringify({ type, value }))}"`);
    } else if (value > 0) props.push(`line-height:${value / 100}${type === "FIXED" ? "pt" : ""}`);
    const firstShape = doc.charShapes[runs[0][1]];
    const firstText = p.text.slice(runs[0][0], runs[1]?.[0]).find((ch) => typeof ch === "string" && /\S/.test(ch) && ch !== "\u0000");
    const firstFaces = firstShape?.face;
    const strutScript = firstText ? fontScript(firstText) : "h";
    const strutFace = firstFaces && (firstFaces[strutScript] || firstFaces.h || firstFaces.l);
    const blankCut = !firstText && firstShape && hwpxFont.cutWeight(strutFace);
    if (p.styleTemplate && firstShape) {
      props.push(runStyle(firstShape, strutFace, "h"));
      if (!firstShape.color) props.push("color:#000000");
      if (!firstShape.underline && !firstShape.strike) props.push("text-decoration:none");
    } else if (firstShape) {
      if (firstShape.size > 0) props.push(`font-size:${firstShape.size / 100}pt`);
      props.push(`--hwp-font-space:${firstShape.useFontSpace ? 1 : 0}`, `font-kerning:${firstShape.useKerning ? "normal" : "none"}`);
      if (firstShape.color) props.push(`color:${firstShape.color}`);
      const strut = fontFamily(strutFace);
      if (strut) props.push(`font-family:${strut}`);
      if (!firstText) props.push(`font-weight:${firstShape.bold ? "bold" : blankCut || 400}`);
    }
    const style = props.length ? ` style="${esc(props.join(";"))}"` : "";
    const charAttr = !inNote && originalChar(firstShape,strutScript);
    if (charAttr) attributes.push(charAttr.trim());
    if (blankCut && !firstShape.bold) attributes.push(`data-font-face="${esc(strutFace)}"`);
    if (leadingBookmark) attributes.push(`id="${esc(bookmarkId(leadingBookmark.name))}"`, `data-bookmark="${esc(leadingBookmark.name)}"`);
    const level = value => Number.isInteger(value) && value >= 1 && value <= 10 ? value : null;
    const outline = level(p.editor?.outline) || (ps.heading?.type === "OUTLINE" ? level((ps.heading.level || 0) + 1) : null);
    const named = doc.styles?.[p.style];
    const hanStyle = styleIds.get(p.style);
    const namedLevel = /^(?:Heading|제목|개요)\s*([1-9]|10)$/i.exec(named?.name || "") || /^(?:Heading|Outline)\s*([1-9]|10)$/i.exec(named?.engName || "");
    const styleLevel = level(p.editor?.style) || (namedLevel ? Number(namedLevel[1]) : null);
    if (outline) attributes.push(`data-toc-outline="${outline}"`);
    if (styleLevel) attributes.push(`data-toc-style="${styleLevel}"`);
    if (/^bookmark-[\w-]{1,160}$/.test(p.editor?.entry || "")) attributes.push(`data-toc-entry="${esc(p.editor.entry)}"`);
    const classes = [...(overflowBlank ? ["hwp-overflow-blank"] : []), ...String(p.editor?.class || "").split(/\s+/).filter(value => /^(?:doc-style-toc-(?:title|[1-9]|10)|doc-title|doc-subtitle|paper-kicker|paper-deck)$/.test(value))];
    if ((hanStyle || (p.caption || p.styleTemplate) && hanStyle === 0) && !inNote && !inPageArea) {
      classes.push("doc-style-han-" + hanStyle);
      if (hanStyle === 21) classes.push("caption");
    }
    if (p.caption) {
      classes.push("doc-style-object-caption");
      if (!classes.includes("caption")) classes.push("caption");
      attributes.push(`data-hwp-caption="${esc(JSON.stringify(p.caption))}"`);
    }
    if (classes.length) attributes.push(`class="${classes.join(" ")}"`);
    const blockAttrs = attributes.length ? " " + attributes.join(" ") : "";
    if (p.styleTemplate) return `<p${blockAttrs}${style}><br></p>`;
    // 칸이 모두 비어도 표 자체가 내용이다. 아래 캡션이 있는 빈 표도 본문에 남긴다.
    const empty = !html.replace(/<[^>]+>/g, "").replace(/&emsp;/g, "").trim() && !/<(?:img|sup|table|figure)\b/.test(html);
    let block = "";
    if (!(empty && after.length)) {
      const h = ps.heading || {};
      if (!inCell && (/^h[1-6]$/.test(p.editor?.tag || "") || h.type === "OUTLINE" && !empty && !hanStyle)) {
        const tag = /^h[1-6]$/.test(p.editor?.tag || "") ? p.editor.tag : `h${Math.min(4, (h.level || 0) + 2)}`;
        block = `<${tag}${blockAttrs}${style}>${html || "<br>"}</${tag}>`;
      } else if (h.type === "BULLET" || h.type === "NUMBER") {
        block = `<li${blockAttrs}${style}>${html || "<br>"}</li>`;
      } else {
        // A table or chart inside a <p> splits its paragraph when the browser parses it.
        const tag = /<table\b|data-mg-chart=|<figure\b/.test(html) ? "div" : quote ? "blockquote" : "p";
        block = `<${tag}${blockAttrs}${style}>${overflowBlank ? "<br>" : html || "<br>"}</${tag}>`;
      }
    }
    block = before.join("") + block;
    if (!inCell && (p.pageBreak || p.colBreak)) block = `<hr class="${p.pageBreak ? "manual-break" : "col-break"}">` + block;
    return block + after.join("");
  }

  async function parasHtml(paras, inCell = false, inNote = false, cell = null, inPageArea = false) {
    let out = "";
    let lastSized = paras.length - 1;
    if (cell?.h > 0) {
      // Some forms contain trailing empty paragraphs outside a fixed cell's
      // saved height. Keep them editable but omit their overflow spacing.
      const innerBottom = cell.h - (cell.m?.[2] || 0) - (cell.m?.[3] || 0);
      while (lastSized > 0) {
        const p = paras[lastSized], line = p.lines[0];
        if (p.text.some((ch) => ch !== "\u0000" && ch !== "\r") || p.lines.length !== 1 || line.y < 0 || line.h <= 0 || line.y + line.h <= innerBottom) break;
        lastSized--;
      }
    }
    let tocEnd = -1, activeToc = null;
    let list = null;
    const listCounters = new Map();
    const linkState = {};
    const closeList = () => {
      if (list) out += `</${list.tag}>`;
      list = null;
    };
    for (let i = 0; i < paras.length; i++) {
      const options = !inCell && !inNote && !inPageArea && tocEnd < i && tocOptions(paras[i].editor?.tocStart);
      if (options) {
        const end = paras.findIndex((para, index) => index >= i && para.editor?.tocEnd === true);
        if (end >= i) { closeList(); out += `<div class="doc-style-toc" data-toc="${esc(JSON.stringify(options))}">`; tocEnd = end; activeToc = options; }
      }
      const para = paras[i];
      let block = await paraHtml(para, inCell, inNote, i > lastSized, inPageArea, activeToc, linkState);
      const breakTag = /^<hr [^>]+>/.exec(block)?.[0];
      if (breakTag) { closeList(); out += breakTag; block = block.slice(breakTag.length); }
      if (/^<li[ >]/.test(block)) {
        const heading = doc.paraShapes[para.ps].heading;
        const tag = heading.type === "NUMBER" ? "ol" : "ul";
        const key = tag + "-" + heading.id + "-" + heading.level;
        const definition = doc.numberings[heading.id]?.levels[heading.level];
        const number = listCounters.get(key) ?? (definition?.start || 1);
        if (tag === "ol") listCounters.set(key, number + 1);
        if (list?.key !== key) {
          closeList();
          const start = tag === "ol" && number !== 1 ? ` start="${number}"` : "";
          const type = tag === "ol" ? ({ LATIN_CAPITAL:"upper-alpha", LATIN_SMALL:"lower-alpha", ROMAN_CAPITAL:"upper-roman", ROMAN_SMALL:"lower-roman" })[definition?.fmt]
            : ({ "◦":"circle", "▪":"square" })[doc.bullets[heading.id]?.ch];
          out += `<${tag}${start} style="padding-left:0${type ? ";list-style-type:" + type : ""}">`;
          list = {tag, key};
        }
      } else closeList();
      out += block;
      if (tocEnd === i) { closeList(); out += "</div>"; activeToc = null; }
    }
    closeList();
    return out;
  }

  let html = "";
  for (const [index, section] of doc.sections.entries()) {
    const blocks = await parasHtml(section.paras) || "<p><br></p>";
    if (index && !section.paras[0]?.pageBreak) html += '<hr class="manual-break">';
    html += index ? blocks.replace(/^<([a-z][a-z0-9]*)(?=[\s>])/i, '<$1 data-mg-section-start="true"') : blocks;
  }
  const sec0 = doc.sections[0] || {};
  // A native bookmark marks only our generated number line. Preserve the
  // whole paragraph if another editor added text or replaced its fields.
  function numberLine(paragraph, kind, type) {
    if (sec0.pageNum || paragraph?.controls?.length !== 1) return null;
    const mark = paragraph.controls[0];
    const match = mark.type === "bookmark" && /^mg-pn-((top|bottom)-(?:left|right|center|inside|outside))-(BOTH|ODD|EVEN)(-copy)?(-hide)?$/.exec(mark.name);
    if (!match || match[3] !== type || (match[2] === "top") !== (kind === "header")) return null;
    const items = paragraph.text.filter(item => item != null && item !== "\u0000");
    const isField = (item, name) => item?.type === "autonum" && item.kind === name && !item.prefix && !item.suffix;
    if (!isField(items[0], "PAGE")) return null;
    let format;
    if (items.length === 2 && items[1] === "쪽") format = "page";
    else if (items.length === 5 && items.slice(1, 4).join("") === " / " && isField(items[4], "TOTAL_PAGE") && items[4].format === "DIGIT") format = "total";
    else return null;
    return { pos: match[1], format, shape: items[0].format || "DIGIT", kind, copy: !!match[4], hideArea: !!match[5] };
  }
  let nativeNumber;
  async function areas(kind) {
    const output = {};
    const inherited = [];
    for (const row of sec0[`${kind}s`] || []) {
      const type = ["BOTH", "ODD", "EVEN"].includes(row.type) ? row.type : "BOTH";
      let paras = row.paras;
      const line = numberLine(paras.at(-1), kind, type);
      if (line && (!nativeNumber || (line.pos === nativeNumber.pos && line.format === nativeNumber.format && line.shape === nativeNumber.shape))) {
        nativeNumber = line;
        paras = paras.slice(0, -1);
        if (line.copy) inherited.push(type);
      }
      if (paras.length) output[type] = { html: await parasHtml(paras, true, false, null, true), text: plain(paras).slice(0, 250) };
    }
    for (const type of inherited) if (output[type]?.html === output.BOTH?.html) delete output[type];
    return Object.keys(output).length ? output : null;
  }
  const pageAreas = { header: await areas("header"), footer: await areas("footer") };
  for (const [id, count] of doc.imageRefs || []) {
    if ((imagesRead.get(id) || 0) < count) throw new Error(`그림 ‘${id.slice(0, 80)}’이 문결이 편집할 수 없는 개체에 들어 있어요. 원본을 보호하기 위해 열기를 중단했어요.`);
  }
  for (const area of Object.values(pageAreas)) for (const value of Object.values(area || {})) {
    if (value.html.length > 300000 && value.html.includes("<img ")) throw new Error("머리말·꼬리말 그림이 편집 범위를 초과해 원본을 보호하기 위해 열기를 중단했어요.");
  }
  const sectionVisibility = sec0.pageVisibility;
  const firstVisibility = sec0.paras?.[0]?.pageVisibility;
  const firstPageVisibility = Object.fromEntries(["header", "footer", "number"].map(k => [k, !!(sectionVisibility?.[k] || firstVisibility?.[k])]));
  if (nativeNumber && !pageAreas[nativeNumber.kind]) firstPageVisibility[nativeNumber.kind] = nativeNumber.hideArea;
  const noteFormat = doc.sections.find((section) => section.noteFormat)?.noteFormat;
  const noteStyles = {}, hwpStyles = [];
  for (const [source, id] of styleIds) {
    const style = doc.styles[source];
    if (hwpStyles[id] || !doc.charShapes[style.cs] || !doc.paraShapes[style.ps]) continue;
    const paragraph = { styleTemplate: true, style: source, ps: style.ps, text: [], csRuns: [[0, style.cs]], lines: [] };
    const html = await paraHtml(paragraph, true, false);
    hwpStyles[id] = { name: style.name, engName: style.engName, next: styleIds.get(style.next) ?? id, html };
    const names = [style.name, style.engName];
    const kind = id === 14 || names.some(name => /^Footnote(?: Text)?$/i.test(name)) ? "footnote"
      : id === 15 || names.some(name => /^Endnote(?: Text)?$/i.test(name)) ? "endnote" : null;
    if (kind) noteStyles[kind] = await paraHtml(paragraph, true, true);
  }
  const pg = sec0.page || {};
  const orientation = (pg.w || 0) > (pg.h || 1) ? "landscape" : "portrait";
  const sizesMM = [HWP_MM(pg.w), HWP_MM(pg.h)].sort((a, b) => a - b);
  const paper = Object.entries(KNOWN_PAPERS).find(([, size]) => size.every((mm, i) => Math.abs(mm - sizesMM[i]) < 0.5))?.[0];
  const normal = doc.styles?.find(style => style?.type === "PARA" && (style.engName === "Normal" || style.name === "바탕글"));
  const normalShape = normal && doc.charShapes[normal.cs], normalFace = normalShape?.face?.h || normalShape?.face?.l;
  const baseChar = fromShape(normalShape, "h");
  const settings = {
    ...(hwpStyles.length ? { hwpStyles } : {}),
    ...(baseChar ? {hwpDefaultChar:baseChar} : {}),
    ...(normalFace ? {font:fontFamily(normalFace,normalShape.bold,true), fontWeight:normalShape.bold ? 700 : hwpxFont.cutWeight(normalFace) || 400} : {}),
    orientation,
    paper: paper || "custom",
    paperDimensions: { width: sizesMM[0], height: sizesMM[1] },
    margins: { top: HWP_MM(pg.top), bottom: HWP_MM(pg.bottom), left: HWP_MM(pg.left), right: HWP_MM(pg.right), header: HWP_MM(pg.header), footer: HWP_MM(pg.footer) },
    columns: sec0.columns?.count || 1,
    columnGap: sec0.columns?.gap == null ? 10 : HWP_MM(sec0.columns.gap),
    pageNumbers: !!nativeNumber || !!PAGE_NUMBER_POS[sec0.pageNum?.pos],
    numberPos: nativeNumber?.pos || PAGE_NUMBER_POS[sec0.pageNum?.pos] || "bottom-center",
    numberFormat: nativeNumber?.format || (sec0.pageNum?.side === "-" ? "dash" : "plain"),
    numberStart: sec0.paras?.[0]?.pageStart ?? sec0.pageStart ?? doc.pageStart ?? 1,
    numberShape: nativeNumber?.shape || sec0.pageNum?.fmt || "DIGIT",
    numberSide: sec0.pageNum?.side || "",
    firstPageVisibility,
    pageAreas,
    ...(noteFormat ? { noteFormat } : {}),
    ...(Object.keys(noteStyles).length ? { noteStyles } : {}),
    headerText: pageAreas.header?.BOTH?.text || "",
    footerText: pageAreas.footer?.BOTH?.text || "",
    // 제목이 먼저 나와도 문서의 바탕글 크기를 덮어쓰지 않는다.
    baseSize: normalShape?.size > 0 ? normalShape.size / 100 : Math.round(bodySize / 10) / 10,
  };
  if ([...(doc.nativeCharts || [])].some(o => !chartsRead.has(o))) chartWarnings.add("지원하지 않는 본문 영역에 원본 차트가 있어요.");
  return { html: html || "<p><br></p>", settings, ...(chartWarnings.size ? {chartCopyReason:[...chartWarnings].join(" ")} : {}) };
}

module.exports = { hangulToDoc };

return module.exports;})());
