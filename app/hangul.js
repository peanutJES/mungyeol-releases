// 한글 문서(.hwpx·.hwp) 읽기(1.27): 한글 문서를 읽어 PDF로 그린다. 열어서 읽고 표시하는 일은 이 PDF로 한다(원본에는 쓰지 않는다).
// 모든 기기가 같은 파일을 쓴다: 윈도우(main.js, 노드)·안드로이드·아이폰(host.js 묶음)·맥(JavaScriptCore, Resources/translate).
// 바깥에서 받는 것: PDFLib(pdf-lib), fontkit, inflate(raw deflate 풀기, 비동기 가능), font({ serif, bold }) → 글꼴 파일 바이트(또는 null).
//
// 줄 나눔·줄 위치는 한글이 저장할 때 문서에 넣어 두는 계산값(hwpx의 lineseg, hwp의 PARA_LINE_SEG)을 그대로 쓴다.
// 그래서 글꼴이 달라도 줄·쪽이 한글에서 보던 자리와 같다. 계산값이 없거나 맞지 않는 문단만 여기서 줄을 나눈다.
// 단위: 한글 단위(HWPUNIT, 1/7200인치). PDF 포인트 = 한글 단위 / 100.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FolaneHangul = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const KINDS = { hwpx: "한글", hwp: "한글" };
  const isHangulName = (name) => /\.hwpx?$/i.test(String(name || ""));

  // ---------------------------------------------------------------- 바이트·글자
  function utf8(b) {
    if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(b);
    const parts = [];
    let codes = [];
    for (let i = 0; i < b.length;) {
      const c = b[i++];
      let cp = c;
      if (c >= 0xf0) cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
      else if (c >= 0xe0) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
      else if (c >= 0xc0) cp = ((c & 31) << 6) | (b[i++] & 63);
      if (cp > 0xffff) { cp -= 0x10000; codes.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)); } else codes.push(cp);
      if (codes.length > 8000) { parts.push(String.fromCharCode.apply(null, codes)); codes = []; }
    }
    parts.push(String.fromCharCode.apply(null, codes));
    return parts.join("");
  }
  function unxml(s) {
    if (s.indexOf("&") < 0) return s;
    return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, "&");
  }
  const u8 = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));

  /** zip 중앙 목록: 이름 → { start, csize, method } */
  function readZip(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("한글 문서 파일이 망가졌거나 hwpx 형식이 아니에요");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = new Map();
    for (let k = 0; k < count && dv.getUint32(p, true) === 0x02014b50; k++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = utf8(b.subarray(p + 46, p + 46 + nlen));
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      out.set(name, { start, csize, size: dv.getUint32(p + 24, true), crc: dv.getUint32(p + 16, true), method });
      p += 46 + nlen + elen + clen;
    }
    return out;
  }

  /** OLE 복합 문서(hwp 5.0) */
  function readCfb(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const ssz = 1 << dv.getUint16(0x1e, true);
    const msz = 1 << dv.getUint16(0x20, true);
    const nFat = dv.getUint32(0x2c, true);
    const dirStart = dv.getUint32(0x30, true);
    const cutoff = dv.getUint32(0x38, true);
    const miniFatStart = dv.getUint32(0x3c, true);
    let difat = dv.getUint32(0x44, true);
    const off = (s) => (s + 1) * ssz;
    const fatSectors = [];
    for (let i = 0; i < 109 && fatSectors.length < nFat; i++) fatSectors.push(dv.getUint32(0x4c + i * 4, true));
    for (let guard = 0; fatSectors.length < nFat && difat < 0xfffffffa && guard < 10000; guard++) {
      for (let i = 0; i < ssz / 4 - 1 && fatSectors.length < nFat; i++) fatSectors.push(dv.getUint32(off(difat) + i * 4, true));
      difat = dv.getUint32(off(difat) + ssz - 4, true);
    }
    const fat = [];
    for (const s of fatSectors) for (let i = 0; i < ssz / 4; i++) fat.push(dv.getUint32(off(s) + i * 4, true));
    const chain = (start, table) => {
      const out = [];
      for (let s = start, guard = 0; s < 0xfffffffa && guard < table.length + 1; guard++) { out.push(s); s = table[s]; }
      return out;
    };
    const readChain = (start) => {
      const secs = chain(start, fat);
      const buf = new Uint8Array(secs.length * ssz);
      secs.forEach((s, k) => buf.set(b.subarray(off(s), off(s) + ssz), k * ssz));
      return buf;
    };
    const dir = readChain(dirStart);
    const ddv = new DataView(dir.buffer);
    const entries = [];
    for (let i = 0; i + 128 <= dir.length; i += 128) {
      const nlen = ddv.getUint16(i + 64, true);
      let name = "";
      for (let k = 0; k + 2 < nlen; k += 2) name += String.fromCharCode(ddv.getUint16(i + k, true));
      entries.push({ name, type: dir[i + 66], left: ddv.getUint32(i + 68, true), right: ddv.getUint32(i + 72, true), child: ddv.getUint32(i + 76, true), start: ddv.getUint32(i + 116, true), size: ddv.getUint32(i + 120, true) });
    }
    const rootE = entries[0];
    const miniFat = miniFatStart < 0xfffffffa ? (() => { const m = readChain(miniFatStart); const v = new DataView(m.buffer); return Array.from({ length: m.length / 4 }, (_, i) => v.getUint32(i * 4, true)); })() : [];
    const ministream = rootE && rootE.start < 0xfffffffa ? readChain(rootE.start) : new Uint8Array(0);
    const children = (e) => {
      const out = [];
      const walk = (i, guard) => {
        if (i >= entries.length || i === 0xffffffff || guard > entries.length) return;
        const x = entries[i];
        walk(x.left, guard + 1); out.push(x); walk(x.right, guard + 1);
      };
      if (e) walk(e.child, 0);
      return out;
    };
    return {
      children,
      find(path) {
        let cur = rootE;
        for (const part of path) { cur = children(cur).find((x) => x.name === part); if (!cur) return null; }
        return cur;
      },
      stream(e) {
        if (!e) return null;
        if (e.size < cutoff) {
          const secs = chain(e.start, miniFat);
          const buf = new Uint8Array(secs.length * msz);
          secs.forEach((s, k) => buf.set(ministream.subarray(s * msz, s * msz + msz), k * msz));
          return buf.subarray(0, e.size);
        }
        return readChain(e.start).subarray(0, e.size);
      },
    };
  }

  // ---------------------------------------------------------------- 작은 XML 읽개
  // 노드: { n: 이름(접두어 뺀 것), a: 속성, c: 자식 }. 글 노드는 { n: "#t", v }
  function parseXml(s, keepControls = false, strict = false) {
    const rootN = { n: "#root", a: {}, c: [] };
    const stack = [rootN];
    const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<![^>]*>|([^<]+)/g;
    const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m, offset = 0;
    while ((m = re.exec(s))) {
      if (strict && (m.index !== offset || /^<!(?!\[CDATA\[|--)/.test(m[0]))) throw Error("Invalid chart XML");
      offset = re.lastIndex;
      const top = stack[stack.length - 1];
      if (m[2]) {
        const name = m[2].slice(m[2].indexOf(":") + 1);
        if (m[1]) {
          if (strict && top.q !== m[2]) throw Error("Invalid chart XML");
          for (let i = stack.length - 1; i > 0; i--) if (stack[i].n === name) {
            const closed = stack[i];
            if (closed.start != null) closed.raw = s.slice(closed.start, re.lastIndex);
            stack.length = i; break;
          }
          continue;
        }
        const a = {};
        if (m[3]) { let am; attrRe.lastIndex = 0; while ((am = attrRe.exec(m[3]))) a[am[1].slice(am[1].indexOf(":") + 1)] = unxml(am[2] != null ? am[2] : am[3]); }
        const node = { n: name, a, c: [] };
        if (strict) node.q = m[2];
        if (keepControls) {
          node.namespaces = top.namespaces;
          if (m[3]?.includes("xmlns:")) {
            node.namespaces = {...node.namespaces};
            for (const decl of m[3].matchAll(/\sxmlns:([\w.-]+)\s*=\s*["']([^"']*)["']/g)) node.namespaces[decl[1]] = decl[2];
          }
        }
        if (keepControls && (name === "chart" || name === "switch")) {
          if (m[4]) node.raw = m[0]; else node.start = m.index;
        }
        top.c.push(node);
        if (!m[4]) stack.push(node);
      } else if (m[5] != null) top.c.push({ n: "#t", v: m[5] });
      else if (m[6] != null) top.c.push({ n: "#t", v: unxml(m[6]) });
    }
    if (strict && (offset !== s.length || stack.length !== 1 || rootN.c.filter(c => c.n !== "#t").length !== 1)) throw Error("Incomplete chart XML");
    return rootN;
  }
  const kid = (n, name) => (n && n.c ? n.c.find((x) => x.n === name) : null);
  const kids = (n, name) => (n && n.c ? n.c.filter((x) => x.n === name) : []);
  function find(n, name) { // 처음 나오는 후손
    if (!n || !n.c) return null;
    for (const c of n.c) { if (c.n === name) return c; const f = find(c, name); if (f) return f; }
    return null;
  }
  const num = (v, d = 0) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
  const textOf = (n) => (n && n.c ? n.c.map((c) => (c.n === "#t" ? c.v : textOf(c))).join("") : "");

  function containsChartStream(bytes) {
    // Hancom sometimes labels an OLE-only chart UNKNOWN. The CFB directory keeps its stream names in UTF-16LE.
    for (const name of ["OOXMLChartContents","HWPChart.Data","HWPChart.Info"]) {
      for (let at = bytes.indexOf(name.charCodeAt(0)); at >= 0; at = bytes.indexOf(name.charCodeAt(0),at + 1)) {
        let i = 0;
        while (i < name.length && bytes[at+2*i] === name.charCodeAt(i) && bytes[at+2*i+1] === 0) i++;
        if (i === name.length) return true;
      }
    }
    return false;
  }

  function readChartData(xml) {
    const root = kid(parseXml(xml, false, true), "chartSpace");
    const graph = kid(root, "chart");
    const plot = kid(graph, "plotArea");
    const prefix = root?.q.includes(":") ? root.q.split(":")[0] : "xmlns";
    if (!plot || root.a[prefix] !== "http://schemas.openxmlformats.org/drawingml/2006/chart") throw Error("Invalid chart part");
    // Only expose a whole-chart family when local rich-text overrides agree.
    const chartProps = kid(kid(kid(kid(root,"txPr"),"p"),"pPr"),"defRPr");
    const defaultFace = (kid(chartProps,"ea")?.a.typeface || kid(chartProps,"latin")?.a.typeface || "").trim();
    let sameFont = !!defaultFace && !defaultFace.startsWith("+");
    function checkFonts(n, inText) {
      if (!sameFont || n.n === "extLst") return;
      if (inText && ["latin","ea","cs"].includes(n.n) && n.a.typeface && n.a.typeface !== defaultFace) sameFont=false;
      for (const c of n.c || []) checkFonts(c,inText || n.n === "txPr" || n.n === "rich");
    }
    checkFonts(root,false);
    const fontFamily = sameFont ? defaultFace : undefined;
    const groups = (plot?.c || []).filter(n => /Chart$/.test(n.n));
    const g = groups[0], value = (n, name) => kid(n,name)?.a.val;
    const type = { barChart: value(g,"barDir") === "bar" ? "bar" : "column", lineChart:"line", areaChart:"area", pieChart:"pie", doughnutChart:"donut", scatterChart:"scatter" }[g?.n];
    const grouping = value(g,"grouping");
    const simple = groups.length === 1 && type && grouping !== "percentStacked" && !(grouping === "stacked" && type === "line");
    function points(node, limit) {
      const cache = find(node,"strCache") || find(node,"numCache") || kid(node,"strLit") || kid(node,"numLit");
      if (!cache) return null;
      const length = Number(value(cache,"ptCount"));
      if (!Number.isInteger(length) || length < 1 || length > limit) return null;
      const cells = Array(length).fill(null);
      for (const pt of kids(cache,"pt")) {
        const i = Number(pt.a.idx);
        if (!Number.isInteger(i) || i < 0 || i >= length) return null;
        cells[i] = textOf(kid(pt,"v"));
      }
      return cells;
    }
    function title(node) {
      const tx = kid(kid(node,"title"),"tx");
      const rich = kid(tx,"rich");
      if (rich) return kids(rich,"p").map(p => p.c.filter(c=>c.n === "r" || c.n === "fld").map(r=>textOf(kid(r,"t"))).join("")).join(" ");
      return points(tx,1)?.[0] || textOf(kid(tx,"v")) || "";
    }
    const nativeSeries = groups.flatMap(group => kids(group,"ser")), series = [];
    let categories;
    if (!nativeSeries.length || nativeSeries.length > 12) return {fontFamily};
    for (const s of nativeSeries) {
      const cols = points(kid(s,type === "scatter" ? "xVal" : "cat"),60);
      const cells = points(kid(s,type === "scatter" ? "yVal" : "val"),60);
      if (!cols || !cells || cols.length !== cells.length || cols.some(c => c == null || c.length > 40)) return {fontFamily};
      if (categories && (categories.length !== cols.length || cols.some((v,i) => v !== categories[i]))) return {fontFamily};
      categories = cols;
      const values = cells.map(v => v == null || v === "" ? null : Number(v));
      if (values.some(v => v != null && (!Number.isFinite(v) || Math.abs(v) >= 1e15))) return {fontFamily};
      const tx = kid(s,"tx"), name = points(tx,1)?.[0] || textOf(kid(tx,"v")) || "";
      if (name.length > 40) return {fontFamily};
      const fill = kid(kid(s,"spPr"),"solidFill"), rgb = value(fill,"srgbClr");
      series.push({ name: name || `계열 ${series.length + 1}`, values, color: /^[0-9a-f]{6}$/i.test(rgb || "") ? "#"+rgb.toLowerCase() : null });
    }
    const chartTitle = title(graph), xTitle = title(kid(plot,"catAx")), yTitle = title(kid(plot,"valAx"));
    const table = {categories,series};
    if (!simple || chartTitle.length > 120 || xTitle.length > 60 || yTitle.length > 60) return {data:null,table,fontFamily};
    const leg = kid(graph,"legend");
    return { table, fontFamily, data:{ v:1, type, stacked:grouping === "stacked", title:chartTitle, categories, series, xTitle, yTitle,...(fontFamily ? {fontFamily} : {}),
      legend:leg ? ({b:"bottom",r:"right",t:"top"}[value(leg,"legendPos")] || "bottom") : "none", labels:value(kid(g,"dLbls"),"showVal") === "1" } };
  }

  // ---------------------------------------------------------------- 공통 모양
  const ALIGN_HWP = ["JUSTIFY", "LEFT", "RIGHT", "CENTER", "DISTRIBUTE", "DISTRIBUTE_SPACE"];
  const BORDER_W_MM = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0];
  const BORDER_HWP = ["NONE", "SOLID", "DASH", "DOT", "DASH_DOT", "DASH_DOT_DOT", "LONG_DASH", "CIRCLE", "DOUBLE_SLIM", "SLIM_THICK", "THICK_SLIM", "SLIM_THICK_SLIM", "WAVE", "DOUBLE_WAVE", "THICK_3D", "THICK_3D_REVERS", "3D", "3D_REVERS"];
  const NUMFMT_HWP = ["DIGIT", "CIRCLED_DIGIT", "ROMAN_CAPITAL", "ROMAN_SMALL", "LATIN_CAPITAL", "LATIN_SMALL", "CIRCLED_LATIN_CAPITAL", "CIRCLED_LATIN_SMALL", "HANGUL_SYLLABLE", "CIRCLED_HANGUL_SYLLABLE", "HANGUL_JAMO", "CIRCLED_HANGUL_JAMO", "HANGUL_PHONETIC", "IDEOGRAPH", "CIRCLED_IDEOGRAPH"];
  const colorRef = (v) => { if (v === 0xffffffff || v == null) return null; return "#" + [v & 255, (v >> 8) & 255, (v >> 16) & 255].map((x) => x.toString(16).padStart(2, "0")).join(""); };
  const mixColors = (cols) => {
    const ok = cols.filter(Boolean);
    if (!ok.length) return null;
    const v = [0, 1, 2].map((k) => Math.round(ok.reduce((s, c) => s + parseInt(c.slice(1 + k * 2, 3 + k * 2), 16), 0) / ok.length));
    return "#" + v.map((x) => x.toString(16).padStart(2, "0")).join("");
  };
  const hexColor = (s) => (!s || s === "none" || !/^#[0-9a-f]{6}/i.test(s) ? null : s.slice(0, 7));
  const FONT_LANGS = [["HANGUL", "h"], ["LATIN", "l"], ["HANJA", "c"], ["JAPANESE", "j"], ["OTHER", "o"], ["SYMBOL", "s"], ["USER", "u"]];

  // 편집기의 캡션과 문서 미리보기가 같은 번호 모양을 사용한다.
  const fmtNum = (n, f) => {
    if (!Number.isInteger(n) || n < 1 || n > 65535) return String(n);
    const circled = (base, max) => (n >= 1 && n <= max ? String.fromCharCode(base + n - 1) : String(n));
    switch (f) {
      case "CIRCLED_DIGIT": return circled(0x2460, 20);
      case "ROMAN_CAPITAL": return roman(n).toUpperCase();
      case "ROMAN_SMALL": return roman(n);
      case "LATIN_CAPITAL": return latinNum(n).toUpperCase();
      case "LATIN_SMALL": return latinNum(n);
      case "CIRCLED_LATIN_CAPITAL": return circled(0x24b6, 26);
      case "CIRCLED_LATIN_SMALL": return circled(0x24d0, 26);
      case "HANGUL_SYLLABLE": case "HANGUL": return "가나다라마바사아자차카타파하"[(n - 1) % 14];
      case "CIRCLED_HANGUL_SYLLABLE": return circled(0x326e, 14);
      case "HANGUL_JAMO": return "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ"[(n - 1) % 14];
      case "CIRCLED_HANGUL_JAMO": return circled(0x3260, 14);
      case "HANGUL_PHONETIC": return ["일", "이", "삼", "사", "오", "육", "칠", "팔", "구", "십"][(n - 1) % 10];
      case "IDEOGRAPH": return ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"][(n - 1) % 10];
      default: return String(n);
    }
  };
  function roman(n) { const t = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]; let s = ""; for (const [v, r] of t) while (n >= v) { s += r; n -= v; } return s; }
  function latinNum(n) { let s = ""; while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); } return s; }

  function newDoc() {
    return { charShapes: [], paraShapes: [], styles: [], borderFills: [], numberings: [], bullets: [], fonts: {}, bins: new Map(), sections: [], memos: new Map(), memoShapes: {} };
  }
  function newPara() {
    return { ps: 0, style: 0, text: [], csRuns: [], lines: [], pageBreak: false, colBreak: false };
  }

  // ---------------------------------------------------------------- hwpx
  async function parseHwpx(bytes, inflate) {
    const zip = readZip(bytes);
    const read = async (name) => {
      let e = zip.get(name);
      if (!e) for (const [k, v] of zip) if (k.toLowerCase() === name.toLowerCase()) { e = v; break; }
      if (!e) return null;
      const raw = bytes.subarray(e.start, e.start + e.csize);
      if (e.method === 0) return raw;
      if (e.method === 8) return u8(await inflate(raw));
      throw new Error("이 한글 문서의 압축 방식은 읽지 못해요");
    };
    const doc = newDoc();
    doc.imageRefs = new Map();
    const chartFiles = new Map([...zip.keys()].filter(name => /^(?:Contents\/)?Charts?\/[^/]+\.xml$/i.test(name)).map(name => [name.toLowerCase(),name]));
    const unseenCharts = new Set(chartFiles.values());
    const chartControls = [];
    const standaloneOle = [];
    doc.chartWarnings = new Set();
    doc.nativeCharts = new Set();
    const chartWarning = (message, obj) => {
      if (obj) obj.warning = message;
      doc.chartWarnings.add(message);
    };
    function recordImages(node) {
      const chart = node.n === "chart" ? node : node.n === "switch" ? find(kid(node,"case"),"chart") : null;
      if (chart) { chartControls.push({control:node, chart}); return; }
      if (node.n === "ole") standaloneOle.push(node);
      if (node.n === "img") {
        const id = node.a.binaryItemIDRef || "";
        doc.imageRefs.set(id, (doc.imageRefs.get(id) || 0) + 1);
      }
      for (const child of node.c || []) recordImages(child);
    }
    const headerXml = await read("Contents/header.xml");
    if (!headerXml) throw new Error("한글 문서(hwpx)의 서식 정보를 찾지 못했어요");
    const header = parseXml(utf8(headerXml));
    recordImages(header);
    hwpxHeader(header, doc);
    // Some producers use a manifest ID that differs from the binary filename.
    const imageFiles = new Map();
    for (const [name, entry] of zip) {
      const match = /^BinData\/([^/]+)\.(\w+)$/i.exec(name);
      if (!match) continue;
      const bin = { path:name, ext: match[2].toLowerCase(), size: entry.size, crc: entry.crc, load: () => read(name) };
      imageFiles.set(name.toLowerCase(), bin);
      doc.bins.set(match[1], bin);
    }
    const packageXml = await read("Contents/content.hpf");
    if (packageXml && packageXml.length <= 4 * 1024 * 1024) {
      const pkg = parseXml(utf8(packageXml));
      for (const item of kids(find(pkg, "manifest"), "item")) {
        const id = item.a.id, href = String(item.a.href || "").replace(/^(?:\.\.\/|\.\/|\/)/, "");
        if (!id || !(/^BinData\//i.test(href) || /^image\//i.test(item.a["media-type"] || ""))) continue;
        const bin = imageFiles.get(href.toLowerCase());
        if (bin) { bin.mediaType = item.a["media-type"]; doc.bins.set(id, bin); }
        else doc.bins.delete(id);
      }
      const metadata = find(pkg, "metadata");
      const charts = kids(metadata, "meta").find(node => node.a.name === "mungyeol:charts-v1");
      if (charts) {
        try { const value = JSON.parse(textOf(charts)); if (value?.version === 1) doc.editorCharts = value.charts; } catch { /* The standard picture is still available. */ }
      }
      const extension = kids(metadata, "meta").find(node => node.a.name === "mungyeol:toc-v1");
      if (extension) {
        try {
          const value = JSON.parse(textOf(extension));
          if (value?.version === 1 && value.paragraphs && typeof value.paragraphs === "object" && !Array.isArray(value.paragraphs)) doc.editorParagraphs = value.paragraphs;
        } catch { /* Optional editor metadata never prevents opening a standard HWPX. */ }
      }
      const comments = kids(metadata, "meta").find(node => node.a.name === "mungyeol:comments-v1");
      if (comments) {
        try {
          const value = JSON.parse(textOf(comments));
          if (value?.version === 1 && value.comments && typeof value.comments === "object" && !Array.isArray(value.comments)) doc.editorComments = value.comments;
        } catch { /* Native memo fields remain usable without editor metadata. */ }
      }
    }
    const sections = [...zip.keys()].filter((n) => /^Contents\/section\d+\.xml$/i.test(n)).sort((a, b) => num(/(\d+)\.xml$/i.exec(a)[1]) - num(/(\d+)\.xml$/i.exec(b)[1]));
    if (!sections.length) throw new Error("한글 문서 본문을 찾지 못했어요");
    for (const name of sections) {
      const xml = parseXml(utf8(await read(name)),true);
      recordImages(xml);
      const sec = kid(xml, "sec") || xml;
      const section = { page: null, paras: [], headers: [], footers: [], pageNum: null, notePr: null, outline: 1 };
      section.legacyMemos = new Map(kids(find(sec, "memogroup"), "memo").map(memo => [String(memo.a.id), memo]));
      for (const p of kids(sec, "p")) section.paras.push(hwpxPara(p, doc, section));
      if (!section.page) section.page = { w: 59528, h: 84186, left: 8504, right: 8504, top: 5668, bottom: 4252, header: 4252, footer: 4252, gutter: 0 };
      doc.sections.push(section);
    }
    let chartBytes = 0;
    for (const {control,chart} of chartControls) {
      const path = chartFiles.get(String(chart.a.chartIDRef || "").replace(/^(?:\.\.\/|\.\/|\/)/,"").toLowerCase());
      const entry = zip.get(path), obj = control.chartObject;
      if (path) unseenCharts.delete(path);
      if (!obj || !control.raw) { chartWarning("지원하지 않는 본문 영역의 차트를 사본에 담을 수 없어요.",obj); continue; }
      doc.nativeCharts.add(obj);
      if (!entry) { chartWarning("문서에서 차트 원본 XML을 찾을 수 없어요.",obj); continue; }
      if (entry.size > 4 * 1024 * 1024) { chartWarning("차트 XML이 4 MiB 편집 한도를 넘어요.",obj); continue; }
      let xml;
      try { xml = utf8(await read(path)); } catch { chartWarning("차트 원본 XML의 압축 데이터를 읽을 수 없어요.",obj); continue; }
      const refs = new Set();
      function binaryRefs(n) {
        if (n.a?.binaryItemIDRef) refs.add(n.a.binaryItemIDRef);
        for (const child of n.c || []) binaryRefs(child);
      }
      binaryRefs(control);
      const dependencies = Array.from(refs, id => ({id, bin:doc.bins.get(id)}));
      // OOXML relationships may link workbooks or custom shape resources beyond the native control.
      const rels = path.replace(/([^/]+)$/,"_rels/$1.rels");
      if ([...zip.keys()].some(k => k.toLowerCase() === rels.toLowerCase())) { chartWarning("외부 통합 문서나 그래픽과 연결된 차트의 관계 파일을 사본에 보존할 수 없어요.",obj); continue; }
      if (dependencies.some(d => !d.bin)) { chartWarning("차트가 참조하는 내장 개체 파일이 누락됐어요.",obj); continue; }
      if (dependencies.some(d => d.bin.size > 16 * 1024 * 1024)) { chartWarning("차트에 연결된 파일이 16 MiB 편집 한도를 넘어요.",obj); continue; }
      let parsed;
      try { parsed = readChartData(xml); } catch { chartWarning("차트 XML에 올바른 차트 데이터가 없어요.",obj); continue; }
      const size = entry.size + dependencies.reduce((sum,d)=>sum+d.bin.size,0);
      if (chartBytes + size > 24 * 1024 * 1024) { chartWarning("차트 원본 데이터의 합계가 24 MiB 편집 한도를 넘어요.",obj); continue; }
      chartBytes += size;
      const meta = Object.hasOwn(doc.editorCharts || {},chart.a.id) && doc.editorCharts[chart.a.id];
      const trusted = meta?.chartPath === path && meta.chartCrc === entry.crc && meta.data;
      const data = trusted ? {...meta.data} : parsed?.data || null;
      if (trusted) {
        if (meta.chartWidth !== obj.w) delete data.width;
        if (meta.chartHeight !== obj.h || meta.chartWidth !== obj.w) delete data.ratio;
      }
      obj.native = {path, xml, control:control.raw, namespaces:control.namespaces, dependencies, data, table:data ? null : parsed?.table, fontFamily:parsed?.fontFamily};
    }
    if (unseenCharts.size) chartWarning("연결된 본문 위치를 찾을 수 없는 차트 파일이 있어요.");
    for (const ole of standaloneOle) {
      const bin = doc.bins.get(ole.a.binaryItemIDRef);
      let message;
      if (/chart/i.test(ole.a.objectType || "")) message = "OLE 차트의 원본 데이터를 사본에 담을 수 없어요.";
      else if (!bin || bin.size > 16 * 1024 * 1024) message = "내장 OLE 개체가 누락됐거나 16 MiB 편집 한도를 넘어요.";
      else {
        try { if (containsChartStream(await bin.load())) message = "OLE 차트의 원본 데이터를 사본에 담을 수 없어요."; }
        catch { message = "내장 OLE 개체의 원본 파일을 읽을 수 없어요."; }
      }
      if (message) {
        if (ole.oleObject) ole.oleObject.type = "chart";
        chartWarning(message,ole.oleObject);
      }
    }
    return doc;
  }

  function hwpxHeader(x, doc) {
    for (const memo of kids(find(x, "memoProperties"), "memoPr")) doc.memoShapes[String(memo.a.id)] = { ...memo.a };
    const pageBegin = find(x, "beginNum")?.a.page;
    if (pageBegin != null) doc.pageStart = num(pageBegin, 1);
    for (const ff of kids(find(x, "fontfaces"), "fontface")) {
      const list = [];
      for (const f of kids(ff, "font")) list[num(f.a.id)] = f.a.face || "";
      doc.fonts[(ff.a.lang || "").toUpperCase()] = list;
    }
    for (const c of kids(find(x, "charProperties"), "charPr")) {
      const fr = kid(c, "fontRef") || { a: {} }, ra = kid(c, "ratio") || { a: {} }, sp = kid(c, "spacing") || { a: {} };
      const rs = kid(c, "relSz") || { a: {} }, of = kid(c, "offset") || { a: {} };
      const ul = kid(c, "underline"), so = kid(c, "strikeout");
      doc.charShapes[num(c.a.id)] = {
        size: num(c.a.height, 1000),
        color: hexColor(c.a.textColor) || "#000000",
        shade: hexColor(c.a.shadeColor), dotAbove: c.a.symMark === "DOT_ABOVE",
        bold: !!kid(c, "bold"), italic: !!kid(c, "italic"),
        underline: !!(ul && ul.a.type && ul.a.type !== "NONE"), underlineColor: ul && hexColor(ul.a.color),
        strike: !!(so && so.a.shape && so.a.shape !== "NONE" && so.a.shape !== "3D"), // ‘3D’는 한글이 취소선 없음에 쓰는 값이다
        strikeColor: so && hexColor(so.a.color),
        sup: !!kid(c, "supscript"), sub: !!kid(c, "subscript"),
        useFontSpace: /^(1|true)$/i.test(c.a.useFontSpace || ""), useKerning: /^(1|true)$/i.test(c.a.useKerning || ""),
        face: Object.fromEntries(FONT_LANGS.map(([lang, key]) => [key, doc.fonts[lang]?.[num(fr.a[lang.toLowerCase()])] || ""])),
        ratio: Object.fromEntries(FONT_LANGS.map(([lang, key]) => [key, num(ra.a[lang.toLowerCase()], 100)])),
        spacing: Object.fromEntries(FONT_LANGS.map(([lang, key]) => [key, num(sp.a[lang.toLowerCase()])])),
        rel: Object.fromEntries(FONT_LANGS.map(([lang, key]) => [key, num(rs.a[lang.toLowerCase()], 100)])),
        offset: Object.fromEntries(FONT_LANGS.map(([lang, key]) => [key, num(of.a[lang.toLowerCase()])])),
      };
    }
    for (const p of kids(find(x, "paraProperties"), "paraPr")) {
      const al = kid(p, "align") || { a: {} };
      // 한글은 개요 8~10의 머리 수준과 문단 여백에 각각 다른 hp:switch를 쓴다.
      // 첫 switch만 읽으면 들여쓰기와 머리 수준이 함께 사라진다.
      const switches = kids(p, "switch");
      const cases = switches.flatMap(s => kids(s, "case"));
      const defaults = switches.map(s => kid(s, "default"));
      const current = cases.find(c => /HwpUnitChar$/i.test(c.a["required-namespace"] || ""));
      const old = defaults.find(d => kid(d, "margin") || kid(d, "lineSpacing"));
      const mgOld = kid(old, "margin");
      const mg = kid(current, "margin") || mgOld || kid(p, "margin") || { c: [] };
      const ls = kid(current, "lineSpacing") || kid(old, "lineSpacing") || kid(p, "lineSpacing") || kid(mg, "lineSpacing") || { a: {} };
      const mv = (n) => num((kid(mg, n) || { a: {} }).a.value) / (mg === mgOld ? 2 : 1);
      const headingCase = cases.find(c => /\/paragraph$/i.test(c.a["required-namespace"] || "") && kid(c, "heading"));
      const hd = kid(headingCase, "heading") || kid(p, "heading") || kid(defaults.find(d => kid(d, "heading")), "heading") || { a: {} };
      const bs = kid(p, "breakSetting") || { a: {} };
      doc.paraShapes[num(p.a.id)] = {
        align: al.a.horizontal || "JUSTIFY",
        left: mv("left"), right: mv("right"), indent: mv("intent"), prev: mv("prev"), next: mv("next"),
        ls: { type: ls.a.type || "PERCENT", value: num(ls.a.value, 160) },
        heading: { type: hd.a.type || "NONE", id: num(hd.a.idRef), level: num(hd.a.level) },
        // HWPX KEEP_WORD is Hancom's character-wrap setting for non-Latin text.
        keepWord: bs.a.breakNonLatinWord === "BREAK_WORD",
        keepNext: /^(1|true)$/i.test(bs.a.keepWithNext || ""),
        latinBreak: ["KEEP_WORD", "HYPHENATION", "BREAK_WORD"].includes(bs.a.breakLatinWord) ? bs.a.breakLatinWord : "KEEP_WORD",
      };
    }
    for (const b of kids(find(x, "borderFills"), "borderFill")) {
      const side = (n) => { const e = kid(b, n); return e ? { type: e.a.type || "NONE", width: parseFloat(e.a.width) || 0.1, color: hexColor(e.a.color) || "#000000" } : { type: "NONE" }; };
      const wb = find(b, "winBrush");
      doc.borderFills[num(b.a.id)] = { left: side("leftBorder"), right: side("rightBorder"), top: side("topBorder"), bottom: side("bottomBorder"), fill: wb ? hexColor(wb.a.faceColor) : null };
    }
    for (const nb of kids(find(x, "numberings"), "numbering")) {
      const levels = [];
      for (const h of kids(nb, "paraHead")) levels[num(h.a.level, 1) - 1] = { fmt: h.a.numFormat || "DIGIT", text: textOf(h), start: num(h.a.start, 1), cs: h.a.charPrIDRef != null && h.a.charPrIDRef !== "4294967295" ? num(h.a.charPrIDRef) : null };
      doc.numberings[num(nb.a.id)] = { start: num(nb.a.start, 1), levels };
    }
    for (const bl of kids(find(x, "bullets"), "bullet")) doc.bullets[num(bl.a.id)] = { ch: bl.a.char || "•" };
    for (const style of kids(find(x, "styles"), "style")) doc.styles[num(style.a.id)] = {
      name: style.a.name || "", engName: style.a.engName || "", type: style.a.type || "PARA",
      ps: num(style.a.paraPrIDRef), cs: num(style.a.charPrIDRef), next: num(style.a.nextStyleIDRef),
    };
  }

  /** 한 문단: 글자·제어를 위치(한글이 세는 칸)대로 늘어놓는다. 표·그림·필드 같은 제어는 8칸, 글자·줄 바꿈은 1칸 */
  function hyperlinkTarget(command, path, category) {
    const suffix = /;([0-3]);-?\d+;-?\d+;?$/.exec(command);
    const text = suffix ? command.slice(0, suffix.index) : command;
    let target = "";
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "|") break;
      if (text[i] === "\\" && i + 1 < text.length) i++;
      target += text[i];
    }
    if (!path && (suffix?.[1] === "0" || category === "HWPHYPERLINK_TYPE_HWP") && target.startsWith("?")) return "#" + target.slice(1);
    const href = path || target;
    return (suffix?.[1] === "2" || category === "HWPHYPERLINK_TYPE_EMAIL") && /^[^\s:@]+@[^\s:@]+$/.test(href) ? "mailto:" + href : href;
  }
  function hwpxPara(p, doc, section) {
    const para = newPara();
    para.ps = num(p.a.paraPrIDRef);
    para.style = num(p.a.styleIDRef);
    para.pageBreak = p.a.pageBreak === "1";
    para.colBreak = p.a.columnBreak === "1";
    const items = []; // { k: "c"|"tab"|"br"|"obj"|"ctrl", ch, obj, cs }
    let cs = 0, baseCs = 0, highlight = null;
    function textStyle() {
      const base = doc.charShapes[baseCs] || doc.charShapes[0];
      if (!highlight || !base) return baseCs;
      const styles = doc.markpenStyles ||= new Map();
      const key = baseCs + ":" + highlight;
      if (!styles.has(key)) styles.set(key, doc.charShapes.push({ ...base, shade: highlight }) - 1);
      return styles.get(key);
    }
    const pushText = (node) => {
      for (const c of node.c) {
        if (c.n === "#t") { for (const ch of c.v) items.push({ k: "c", ch, cs }); continue; }
        if (c.n === "tab") items.push({ k: "tab", cs });
        else if (c.n === "lineBreak") items.push({ k: "br", cs });
        else if (c.n === "nbSpace") items.push({ k: "c", ch: " ", cs });
        else if (c.n === "fwSpace") items.push({ k: "c", ch: "　", cs });
        else if (c.n === "hyphen") items.push({ k: "c", ch: "-", cs });
        else if (c.n === "markpenBegin" || c.n === "markpenEnd") {
          highlight = c.n === "markpenBegin" ? hexColor(c.a.color) : null;
          cs = textStyle();
        } else if (c.n === "titleMark" || c.n === "insertBegin" || c.n === "insertEnd" || c.n === "deleteBegin" || c.n === "deleteEnd") { /* 칸을 차지하지 않는다 */ }
        else if (c.c && c.c.length) pushText(c);
      }
    };
    for (const run of kids(p, "run")) {
      baseCs = num(run.a.charPrIDRef);
      cs = textStyle();
      for (const c of run.c) {
        if (c.n === "t") pushText(c);
        else if (c.n === "secPr") { hwpxSection(c, section); items.push({ k: "ctrl", cs }); }
        else if (c.n === "ctrl") {
          for (const cc of c.c) {
            if (cc.n === "header" || cc.n === "footer") {
              const list = { type: cc.a.applyPageType || "BOTH", paras: kids(kid(cc, "subList"), "p").map((q) => hwpxPara(q, doc, section)) };
              (cc.n === "header" ? section.headers : section.footers).push(list);
            } else if (cc.n === "pageNum") section.pageNum = { pos: cc.a.pos || "BOTTOM_CENTER", fmt: cc.a.formatType || "DIGIT", side: cc.a.sideChar || "" };
            else if (cc.n === "footNote" || cc.n === "endNote") {
              const note = { type: cc.n === "footNote" ? "foot" : "end", paras: kids(kid(cc, "subList"), "p").map((q) => hwpxPara(q, doc, section)) };
              items.push({ k: "obj", obj: note, cs });
              continue;
            } else if (cc.n === "autoNum") {
              const a = kid(cc, "autoNumFormat")?.a || {};
              const obj = { type: "autonum", kind: cc.a.numType || "PAGE", number: num(cc.a.num, 1), format: a.type, prefix: a.prefixChar, suffix: a.suffixChar };
              if (["TABLE", "PICTURE", "FIGURE"].includes(obj.kind)) {
                if (a.userChar) obj.userChar = a.userChar;
                if (/^(1|true)$/i.test(a.supscript)) obj.sup = 1;
                const display = obj.format === "USER_CHAR" && obj.userChar || fmtNum(obj.number, obj.format);
                if (display !== String(obj.number)) obj.display = display;
              }
              items.push({ k: "obj", obj, cs });
              continue;
            } else if (cc.n === "newNum" && cc.a.numType === "PAGE") para.pageStart = num(cc.a.num, 1);
            else if (cc.n === "pageHiding") para.pageVisibility = { header: cc.a.hideHeader === "1", footer: cc.a.hideFooter === "1", number: cc.a.hidePageNum === "1" };
            else if (cc.n === "colPr") {
              if (!section.columns) section.columns = { count: Math.max(1, num(cc.a.colCount, 1)), gap: cc.a.sameGap != null ? Math.max(0, num(cc.a.sameGap)) : null };
            } else if (cc.n === "bookmark" || cc.n === "fieldBegin" && cc.a.type === "BOOKMARK") {
              items.push({ k: "ctrl", control: { type: "bookmark", name: cc.a.name || "" }, cs });
              continue;
            } else if (cc.n === "fieldBegin" && cc.a.type === "HYPERLINK") {
              const parameters = kids(kid(cc, "parameters"), "stringParam");
              const parameter = name => textOf(parameters.find(node => node.a.name === name));
              let href = hyperlinkTarget(parameter("Command"), parameter("Path"), parameter("Category"));
              if (!href) href = cc.a.name || "";
              if (cc.a.id) (section.linkFieldIds ||= new Set()).add(cc.a.id);
              items.push({ k: "ctrl", control: { type: "link-start", id: cc.a.id, href }, cs });
              continue;
            } else if (cc.n === "fieldBegin" && cc.a.type === "MEMO") {
              const params = kid(cc, "parameters");
              const parameter = name => textOf(params?.c.find(node => node.a?.name === name));
              const id = cc.a.id || `memo-field-${doc.memos.size + 1}`;
              const legacy = section.legacyMemos?.get(parameter("ID")) || section.legacyMemos?.get(parameter("Number"));
              const content = kid(cc, "subList") || kid(legacy, "paraList");
              const memo = {
                id: parameter("ID") || `memo-${id}`, fieldId: id, author: parameter("Author") || legacy?.a.author || "",
                createdLocal: parameter("CreateDateTime") || legacy?.a.createDateTime || "", command: parameter("Command"),
                number: parameter("Number"), memoShapeIdRef: parameter("MemoShapeIDRef") || "65535",
                shape: doc.memoShapes[String(section.memoShapeIdRef || "0")] || null,
                paras: kids(content, "p").map(q => hwpxPara(q, doc, section)),
              };
              doc.memos.set(id, memo);
              items.push({ k: "ctrl", control: { type: "memo-start", id, memo }, cs });
              continue;
            } else if (cc.n === "fieldEnd") {
              const id = cc.a.beginIDRef;
              if (doc.memos.has(id)) {
                doc.memos.get(id).endFound = true;
                items.push({ k: "ctrl", control: { type: "memo-end", id }, cs });
              } else if (section.linkFieldIds?.has(id) || cc.a.fieldid === "627600491") {
                items.push({ k: "ctrl", control: { type: "link-end", id }, cs });
              } else items.push({ k: "ctrl", cs });
              continue;
            } else if (cc.n === "fieldBegin" || cc.n === "pageHiding" || cc.n === "newNum" || cc.n === "pageNumCtrl" || cc.n === "indexmark" || cc.n === "hiddenComment") { /* 아래에서 8칸 */ }
            items.push({ k: "ctrl", cs });
          }
        } else if (c.n === "tbl" || c.n === "pic") {
          const obj = c.n === "tbl" ? hwpxTable(c, doc, section) : hwpxPic(c);
          const cap = kid(c, "caption");
          if (cap) {
            const { side, gap, width, lastWidth, fullSz } = cap.a;
            obj.caption = kids(kid(cap, "subList"), "p").map((q, index) => {
              const part = hwpxPara(q, doc, section);
              part.caption = { kind: c.n, side, gap, width, lastWidth, fullSz, index };
              return part;
            });
          }
          items.push({ k: "obj", obj, cs });
        }
        else if (c.n === "rect" || c.n === "ellipse" || c.n === "container" || c.n === "line" || c.n === "polygon" || c.n === "arc" || c.n === "curve" || c.n === "connectLine") items.push({ k: "obj", obj: hwpxShape(c, doc, section), cs });
        // 수식: 자리(크기)는 그대로 두고 한글 수식 스크립트를 함께 넘긴다(docs.js가 문결 수식으로 바꾼다)
        else if (c.n === "equation") items.push({ k: "obj", obj: Object.assign(hwpxBox(c, "skip"), { eq: textOf(kid(c, "script")), eqSize: num(c.a.baseUnit) / 100, eqColor: hexColor(c.a.textColor) }), cs });
        else if (c.n === "chart" || c.n === "switch" && find(kid(c,"case"),"chart")) {
          const chart = c.n === "chart" ? c : find(kid(c,"case"),"chart");
          c.chartObject = hwpxBox(chart,"chart");
          const page = section.page;
          if (page) c.chartObject.bodyWidth = page.w - page.left - page.right - (page.gutter || 0);
          items.push({k:"obj",obj:c.chartObject,cs});
        }
        else if (c.n === "ole") {
          c.oleObject = hwpxBox(c,"skip");
          items.push({k:"obj",obj:c.oleObject,cs});
        }
        else if (c.n === "video" || c.n === "textart" || c.n === "form" || c.n === "btn" || c.n === "radioBtn" || c.n === "checkBtn" || c.n === "comboBox" || c.n === "edit" || c.n === "listBox" || c.n === "scrollBar") items.push({ k: "obj", obj: hwpxBox(c, "skip"), cs });
      }
    }
    for (const seg of kids(kid(p, "linesegarray"), "lineseg")) {
      para.lines.push({ pos: num(seg.a.textpos), y: num(seg.a.vertpos), h: num(seg.a.vertsize), th: num(seg.a.textheight), base: num(seg.a.baseline), sp: num(seg.a.spacing), x: num(seg.a.horzpos), w: num(seg.a.horzsize) });
    }
    // 제어 한 개가 8칸인지 1칸인지 문서마다 확인한다: 줄이 띄어쓰기 뒤에서 나뉘는 쪽을 고른다(같으면 8칸, hwp와 같은 셈)
    const expand = (wide) => {
      const text = [], runs = [], controls = [];
      let last = -1;
      for (const it of items) {
        if (it.control) controls.push({ pos: text.length, ...it.control });
        if (it.cs !== last) { runs.push([text.length, it.cs]); last = it.cs; }
        if (it.k === "c") text.push(it.ch);
        else if (it.k === "br") text.push("\n");
        else {
          text.push(it.k === "tab" ? "\t" : it.k === "obj" ? it.obj : "\u0000");
          for (let i = 1; i < wide; i++) text.push(null);
        }
      }
      return { text, runs, controls };
    };
    const hasCtrl = items.some((it) => it.k !== "c" && it.k !== "br");
    let pick = expand(8);
    if (hasCtrl && para.lines.length > 1) {
      const one = expand(1);
      const score = (t) => para.lines.slice(1).reduce((s, l) => s + (l.pos <= t.length && (t[l.pos - 1] === " " || t[l.pos - 1] === "\n") ? 1 : 0) - (l.pos > t.length ? 5 : 0), 0);
      if (score(one) > score(pick)) pick = one;
    }
    para.text = pick.text;
    para.csRuns = pick.runs.length ? pick.runs : [[0, cs]];
    para.controls = pick.controls;
    for (const control of para.controls) {
      if (control.type !== "bookmark" || !Object.prototype.hasOwnProperty.call(doc.editorParagraphs || {}, control.name)) continue;
      const value = doc.editorParagraphs[control.name];
      if (value && typeof value === "object" && !Array.isArray(value)) { para.editor = value; control.editor = true; }
    }
    return para;
  }

  function hwpxSection(s, section) {
    section.memoShapeIdRef = s.a.memoShapeIDRef || "0";
    const start = kid(s, "startNum")?.a.page;
    if (start != null && num(start) > 0) section.pageStart = num(start);
    const v = kid(s, "visibility")?.a;
    if (v) section.pageVisibility = { header: v.hideFirstHeader === "1", footer: v.hideFirstFooter === "1", number: v.hideFirstPageNum === "1" };
    const pp = kid(s, "pagePr");
    if (pp) {
      const mg = kid(pp, "margin") || { a: {} };
      let w = num(pp.a.width, 59528), h = num(pp.a.height, 84186);
      if (pp.a.landscape === "NARROWLY" && w < h) { const t = w; w = h; h = t; }
      section.page = { w, h, left: num(mg.a.left), right: num(mg.a.right), top: num(mg.a.top), bottom: num(mg.a.bottom), header: num(mg.a.header), footer: num(mg.a.footer), gutter: num(mg.a.gutter) };
    }
    const footnote = hwpxNotePr(kid(s, "footNotePr"), true);
    const endnote = hwpxNotePr(kid(s, "endNotePr"), false);
    if (footnote) section.notePr = footnote;
    if (footnote || endnote) section.noteFormat = { footnote, endnote };
    if (s.a.outlineShapeIDRef) section.outline = num(s.a.outlineShapeIDRef, 1);
  }

  function hwpxNotePr(note, foot) {
    if (!note) return null;
    const af = kid(note, "autoNumFormat")?.a || {};
    const sp = kid(note, "noteSpacing")?.a || {};
    const nl = kid(note, "noteLine")?.a || {};
    const numbering = kid(note, "numbering")?.a || {};
    const placement = kid(note, "placement")?.a || {};
    return {
      format: af.type || "DIGIT", userChar: af.userChar || "", prefix: af.prefixChar || "", suffix: af.suffixChar ?? ")", sup: af.supscript === "1",
      start: num(numbering.newNum, 1), numbering: numbering.type || "CONTINUOUS",
      placement: placement.place || (foot ? "EACH_COLUMN" : "END_OF_DOCUMENT"), beneathText: placement.beneathText === "1",
      between: num(sp.betweenNotes, foot ? 283 : 0), below: num(sp.belowLine, 567), above: num(sp.aboveLine, 850),
      lineLen: num(nl.length, foot ? -1 : 14692344), lineType: nl.type || "SOLID", lineWidth: parseFloat(nl.width) || 0.12, lineColor: hexColor(nl.color) || "#000000",
    };
  }

  function hwpxPos(n) {
    const sz = kid(n, "sz") || { a: {} }, pos = kid(n, "pos") || { a: {} }, om = kid(n, "outMargin") || { a: {} };
    return {
      w: num(sz.a.width), h: num(sz.a.height),
      inline: /^(1|true)$/i.test(pos.a.treatAsChar || ""),
      layout: { ...pos.a, textWrap: n.a.textWrap, textFlow: n.a.textFlow },
      pos: { vrel: pos.a.vertRelTo || "PARA", hrel: pos.a.horzRelTo || "COLUMN", valign: pos.a.vertAlign || "TOP", halign: pos.a.horzAlign || "LEFT", voff: num(pos.a.vertOffset), hoff: num(pos.a.horzOffset) },
      out: [num(om.a.left), num(om.a.right), num(om.a.top), num(om.a.bottom)],
      z: num(n.a.zOrder),
    };
  }
  function hwpxBox(n, type) { return Object.assign({ type }, hwpxPos(n)); }

  function hwpxTable(t, doc, section) {
    const o = hwpxBox(t, "tbl");
    o.repeatHeader = /^(1|true)$/i.test(t.a.repeatHeader || "");
    o.rows = num(t.a.rowCnt); o.cols = num(t.a.colCnt); o.bf = num(t.a.borderFillIDRef); o.spacing = num(t.a.cellSpacing);
    const im = kid(t, "inMargin") || { a: {} };
    const tableIn = [num(im.a.left, 510), num(im.a.right, 510), num(im.a.top, 141), num(im.a.bottom, 141)];
    o.cells = [];
    for (const tr of kids(t, "tr")) for (const tc of kids(tr, "tc")) {
      const ad = kid(tc, "cellAddr") || { a: {} }, sp = kid(tc, "cellSpan") || { a: {} }, sz = kid(tc, "cellSz") || { a: {} }, cm = kid(tc, "cellMargin") || { a: {} };
      const sub = kid(tc, "subList") || { a: {}, c: [] };
      o.cells.push({
        c: num(ad.a.colAddr), r: num(ad.a.rowAddr), cs: Math.max(1, num(sp.a.colSpan, 1)), rs: Math.max(1, num(sp.a.rowSpan, 1)),
        w: num(sz.a.width), h: num(sz.a.height), m: tc.a.hasMargin === "1" ? [num(cm.a.left), num(cm.a.right), num(cm.a.top), num(cm.a.bottom)] : tableIn,
        bf: num(tc.a.borderFillIDRef), valign: sub.a.vertAlign || "TOP", header: /^(1|true)$/i.test(tc.a.header || ""),
        paras: kids(sub, "p").map((q) => hwpxPara(q, doc, section)),
      });
    }
    return o;
  }
  function hwpxPic(n) {
    const o = hwpxBox(n, "pic");
    o.id = n.a.id;
    const description = kid(n, "shapeComment");
    if (description) o.alt = textOf(description);
    const img = find(n, "img");
    o.bin = img ? img.a.binaryItemIDRef : null;
    const cs = kid(n, "curSz");
    if (cs && !o.w) { o.w = num(cs.a.width); o.h = num(cs.a.height); }
    return o;
  }
  function hwpxShape(n, doc, section) {
    if (n.n === "container") {
      const o = hwpxBox(n, "group");
      o.items = n.c.filter((c) => /^(rect|ellipse|pic|container|line|polygon)$/.test(c.n)).map((c) => (c.n === "pic" ? hwpxPic(c) : hwpxShape(c, doc, section)));
      return o;
    }
    const o = hwpxBox(n, "shape");
    o.kind = n.n;
    const off = kid(n, "offset");
    o.gx = off ? num(off.a.x) : 0; o.gy = off ? num(off.a.y) : 0;
    const cur = kid(n, "curSz");
    if (cur && (!o.w || !o.h)) { o.w = num(cur.a.width); o.h = num(cur.a.height); }
    const ln = kid(n, "lineShape");
    o.line = ln && ln.a.style !== "NONE" ? { color: hexColor(ln.a.color) || "#000000", width: Math.max(0, num(ln.a.width, 33)) } : null;
    const fb = kid(n, "fillBrush");
    const wb = find(fb, "winBrush"), gr = find(fb, "gradation");
    o.fill = wb ? hexColor(wb.a.faceColor) : gr ? mixColors(kids(gr, "color").map((c) => hexColor(c.a.value))) : null;
    const dt = kid(n, "drawText");
    if (dt) {
      const sub = kid(dt, "subList") || { a: {}, c: [] }, tm = kid(dt, "textMargin") || { a: {} };
      o.text = { paras: kids(sub, "p").map((q) => hwpxPara(q, doc, section)), valign: sub.a.vertAlign || "TOP", m: [num(tm.a.left, 283), num(tm.a.right, 283), num(tm.a.top, 283), num(tm.a.bottom, 283)] };
    }
    return o;
  }

  // ---------------------------------------------------------------- hwp 5.0
  function records(d) {
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const out = [];
    let p = 0;
    while (p + 4 <= d.length) {
      const h = dv.getUint32(p, true);
      let size = h >>> 20;
      p += 4;
      if (size === 0xfff) { size = dv.getUint32(p, true); p += 4; }
      out.push({ tag: h & 0x3ff, level: (h >>> 10) & 0x3ff, data: d.subarray(p, Math.min(d.length, p + size)) });
      p += size;
    }
    return out;
  }
  function R(data) {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let p = 0;
    const ok = (n) => p + n <= data.length;
    return {
      get p() { return p; }, set p(v) { p = v; }, left: () => data.length - p,
      u8: () => (ok(1) ? dv.getUint8(p++) : (p++, 0)),
      i8: () => (ok(1) ? dv.getInt8(p++) : (p++, 0)),
      u16: () => (ok(2) ? (p += 2, dv.getUint16(p - 2, true)) : (p += 2, 0)),
      i16: () => (ok(2) ? (p += 2, dv.getInt16(p - 2, true)) : (p += 2, 0)),
      u32: () => (ok(4) ? (p += 4, dv.getUint32(p - 4, true)) : (p += 4, 0)),
      i32: () => (ok(4) ? (p += 4, dv.getInt32(p - 4, true)) : (p += 4, 0)),
      str: () => { const n = ok(2) ? dv.getUint16(p, true) : 0; p += 2; let s = ""; for (let i = 0; i < n && ok(2); i++, p += 2) s += String.fromCharCode(dv.getUint16(p, true)); return s; },
      skip: (n) => { p += n; },
    };
  }
  const T = { DOC_PROPS: 16, ID_MAPPINGS: 17, BIN_DATA: 18, FACE_NAME: 19, BORDER_FILL: 20, CHAR_SHAPE: 21, NUMBERING: 23, BULLET: 24, PARA_SHAPE: 25, STYLE: 26,
    PARA_HEADER: 66, PARA_TEXT: 67, PARA_CHAR_SHAPE: 68, PARA_LINE_SEG: 69, CTRL_HEADER: 71, LIST_HEADER: 72, PAGE_DEF: 73, FOOTNOTE_SHAPE: 74,
    SHAPE_COMPONENT: 76, TABLE: 77, SC_LINE: 78, SC_RECT: 79, SC_ELLIPSE: 80, SC_POLYGON: 82, SC_PICTURE: 85, SC_CONTAINER: 86, CTRL_DATA: 87, EQEDIT: 88, MEMO_LIST: 93 };
  const ctrlId = (data) => (data.length >= 4 ? String.fromCharCode(data[3], data[2], data[1], data[0]) : "");

  function hwpNotePr(data, foot) {
    const p = R(data);
    const flags = p.u32();
    const char = () => { const cp = p.u16(); return cp ? String.fromCharCode(cp) : ""; };
    const userChar = char(), prefix = char(), suffix = char();
    const start = p.u16() || 1, lineLen = p.i16(), above = p.u16(), below = p.u16(), between = p.u16();
    const lineType = BORDER_HWP[p.u8()] || "SOLID", lineWidth = BORDER_W_MM[p.u8()] || 0.12;
    const lineColor = colorRef(p.u32()) || "#000000";
    const numberType = flags & 255;
    const place = (flags >> 8) & 3;
    return {
      format: numberType === 0x80 ? "SYMBOL" : numberType === 0x81 ? "USER_CHAR" : NUMFMT_HWP[numberType] || "DIGIT",
      userChar, prefix, suffix, start, sup: !!(flags & (1 << 12)), beneathText: !!(flags & (1 << 13)),
      numbering: ["CONTINUOUS", "ON_SECTION", foot ? "ON_PAGE" : "CONTINUOUS"][(flags >> 10) & 3] || "CONTINUOUS",
      placement: foot ? ["EACH_COLUMN", "MERGED_COLUMN", "RIGHT_MOST_COLUMN"][place] || "EACH_COLUMN" : place === 1 ? "END_OF_SECTION" : "END_OF_DOCUMENT",
      lineLen: lineLen < 0 ? (foot ? -1 : 14692344) : lineLen, above, below, between, lineType, lineWidth, lineColor,
    };
  }

  async function parseHwp(bytes, inflate) {
    const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    if (!sig.every((x, i) => bytes[i] === x)) {
      if (utf8(bytes.subarray(0, 20)).startsWith("HWP Document File")) throw new Error("한글 97 이전 형식은 읽지 못해요. 한글에서 .hwp(5.0)나 .hwpx로 다시 저장해 주세요.");
      throw new Error("한글 문서 파일이 아니거나 망가졌어요");
    }
    const cfb = readCfb(bytes);
    const header = cfb.stream(cfb.find(["FileHeader"]));
    const flags = header && header.length >= 40 ? new DataView(header.buffer, header.byteOffset).getUint32(36, true) : 0;
    if (flags & 2) throw new Error("암호가 걸린 한글 문서는 열지 못해요. 한글에서 암호를 풀고 다시 저장해 주세요.");
    if (flags & 4) throw new Error("배포용(보기 전용) 한글 문서는 열지 못해요");
    const compressed = !!(flags & 1);
    const load = async (e) => { let d = cfb.stream(e); if (d && compressed) d = u8(await inflate(d)); return d; };
    const doc = newDoc();
    const info = await load(cfb.find(["DocInfo"]));
    if (!info) throw new Error("한글 문서의 서식 정보를 찾지 못했어요");
    hwpDocInfo(records(info), doc);
    const binDir = cfb.find(["BinData"]);
    for (const e of binDir ? cfb.children(binDir) : []) {
      const m = /^BIN([0-9A-F]{4})\.(\w+)$/i.exec(e.name);
      if (!m) continue;
      const id = parseInt(m[1], 16);
      const meta = doc.binMeta && doc.binMeta[id];
      const zipped = meta ? (meta.comp === 1 || (meta.comp === 0 && compressed)) : compressed;
      doc.bins.set(String(id), { ext: m[2].toLowerCase(), load: async () => { const d = cfb.stream(e); if (!zipped) return d; try { return u8(await inflate(d)); } catch { return d; } } });
    }
    const secs = cfb.children(cfb.find(["BodyText"])).filter((e) => /^Section\d+$/.test(e.name)).sort((x, y) => Number(x.name.slice(7)) - Number(y.name.slice(7)));
    if (!secs.length) throw new Error("한글 문서 본문을 찾지 못했어요");
    for (const s of secs) {
      const recs = records(await load(s));
      const section = { page: null, paras: [], headers: [], footers: [], pageNum: null, notePr: null, outline: 1 };
      let i = 0;
      while (i < recs.length) {
        if (recs[i].tag !== T.PARA_HEADER) { i++; continue; }
        const r = hwpPara(recs, i, doc, section);
        section.paras.push(r.para);
        i = r.next;
      }
      if (section.memoNumbers) {
        for (const [index, rec] of recs.entries()) {
          if (rec.tag !== T.MEMO_LIST) continue;
          const memo = section.memoNumbers.get(R(rec.data).u32());
          const list = recs[index + 1];
          if (!memo || list?.tag !== T.LIST_HEADER) continue;
          memo.paras = [];
          const count = R(list.data).u16();
          let next = index + 2;
          while (memo.paras.length < count && recs[next]?.tag === T.PARA_HEADER && recs[next].level === list.level) {
            const result = hwpPara(recs, next, doc, section);
            // HWP paragraph text includes its final paragraph break. HWPX stores it structurally.
            if (result.para.text.at(-1) === "\r") result.para.text.pop();
            memo.paras.push(result.para);
            next = result.next;
          }
          if (memo.paras.length !== count) throw new Error("한글 메모의 본문 문단을 모두 읽지 못했어요.");
        }
        for (const memo of section.memoNumbers.values()) {
          if (!memo.paras) throw new Error("한글 메모의 본문을 찾지 못했어요.");
        }
      }
      if (!section.page) section.page = { w: 59528, h: 84186, left: 8504, right: 8504, top: 5668, bottom: 4252, header: 4252, footer: 4252, gutter: 0 };
      doc.sections.push(section);
    }
    return doc;
  }

  function hwpDocInfo(recs, doc) {
    let ids = [];
    const faceOrder = [];
    doc.binMeta = {};
    let binN = 0;
    for (const rec of recs) {
      const r = R(rec.data);
      switch (rec.tag) {
        case T.ID_MAPPINGS: { ids = []; while (r.left() >= 4) ids.push(r.i32()); break; }
        case T.BIN_DATA: {
          const attr = r.u16();
          binN++;
          if ((attr & 15) !== 0) { const id = r.u16(); doc.binMeta[id] = { comp: (attr >> 4) & 3 }; }
          break;
        }
        case T.FACE_NAME: { r.u8(); faceOrder.push(r.str()); break; }
        case T.BORDER_FILL: {
          r.u16();
          const side = () => { const type = r.u8(), w = r.u8(), color = r.u32(); return { type: BORDER_HWP[type] || "SOLID", width: BORDER_W_MM[w] || 0.1, color: colorRef(color) || "#000000" }; };
          const left = side(), right = side(), top = side(), bottom = side();
          r.skip(6);
          let fill = null;
          if (r.left() >= 4) { const ft = r.u32(); if (ft & 1) fill = colorRef(r.u32()); }
          doc.borderFills.push({ left, right, top, bottom, fill });
          break;
        }
        case T.CHAR_SHAPE: {
          const faces = []; for (let k = 0; k < 7; k++) faces.push(r.u16());
          const ratios = []; for (let k = 0; k < 7; k++) ratios.push(r.u8());
          const spacings = []; for (let k = 0; k < 7; k++) spacings.push(r.i8());
          const rels = []; for (let k = 0; k < 7; k++) rels.push(r.u8());
          const offs = []; for (let k = 0; k < 7; k++) offs.push(r.i8());
          const size = r.i32(), attr = r.u32();
          r.skip(2);
          const color = r.u32(), ulColor = r.u32(), shade = r.u32();
          // 뒤에 그림자 색(4), 테두리 참조(2), 취소선 색(4)이 추가된 HWP 5 글자 모양.
          let strikeColor = null;
          if (r.left() >= 10) { r.skip(6); strikeColor = colorRef(r.u32()); }
          doc.charShapes.push({ hwpFaces: faces, size: size || 1000, color: colorRef(color) || "#000000", shade: colorRef(shade), bold: !!(attr & 2), italic: !!(attr & 1),
            underline: ((attr >> 2) & 3) === 1 || ((attr >> 2) & 3) === 3, underlineColor: colorRef(ulColor), strike: ((attr >> 18) & 7) !== 0, strikeColor, sup: !!(attr & (1 << 15)), sub: !!(attr & (1 << 16)),
            useFontSpace: !!(attr & (1 << 25)), useKerning: !!(attr & (1 << 30)),
            ratio: Object.fromEntries(FONT_LANGS.map(([, key], k) => [key, ratios[k] || 100])),
            spacing: Object.fromEntries(FONT_LANGS.map(([, key], k) => [key, spacings[k]])),
            rel: Object.fromEntries(FONT_LANGS.map(([, key], k) => [key, rels[k] || 100])),
            offset: Object.fromEntries(FONT_LANGS.map(([, key], k) => [key, offs[k]])) });
          break;
        }
        case T.PARA_SHAPE: {
          const a1 = r.u32(), left = r.i32(), right = r.i32(), indent = r.i32(), prev = r.i32(), next = r.i32(), oldLs = r.i32();
          r.u16(); const nb = r.u16(); r.u16(); r.skip(8);
          const hasNew = r.left() >= 12;
          r.u32(); const a3 = hasNew ? r.u32() : 0; const ls = hasNew ? r.u32() : oldLs;
          const lsType = ["PERCENT", "FIXED", "BETWEEN_LINES", "AT_LEAST"][hasNew ? (a3 & 31) : (a1 & 3)] || "PERCENT";
          const headType = ["NONE", "OUTLINE", "NUMBER", "BULLET"][(a1 >> 23) & 3];
          doc.paraShapes.push({ align: ALIGN_HWP[(a1 >> 2) & 7] || "JUSTIFY", left: left / 2, right: right / 2, indent: indent / 2, prev: prev / 2, next: next / 2,
            keepNext: !!(a1 & (1 << 17)),
            ls: { type: lsType, value: lsType === "PERCENT" ? ls : ls / 2 }, heading: { type: headType, id: nb, level: (a1 >> 25) & 7 }, keepWord: !((a1 >> 7) & 1), latinBreak: ["KEEP_WORD", "HYPHENATION", "BREAK_WORD"][(a1 >> 5) & 3] || "KEEP_WORD" });
          break;
        }
        case T.NUMBERING: {
          const levels = [];
          for (let k = 0; k < 7 && r.left() > 12; k++) {
            const attr = r.u32(); r.u16(); r.u16(); r.u32();
            levels.push({ fmt: NUMFMT_HWP[(attr >> 5) & 15] || "DIGIT", text: r.str(), start: 1 });
          }
          const start = r.left() >= 2 ? r.u16() : 1;
          for (let k = 0; k < 7 && r.left() >= 4; k++) if (levels[k]) levels[k].start = r.u32() || 1;
          doc.numberings.push({ start, levels });
          break;
        }
        case T.BULLET: { r.u32(); r.u16(); r.u16(); r.u32(); doc.bullets.push({ ch: String.fromCharCode(r.u16() || 0x2022) }); break; }
        case T.STYLE: {
          const name = r.str(), engName = r.str();
          const flags = r.u8(), next = r.u8();
          r.i16();
          doc.styles.push({ name, engName, type: (flags & 7) === 1 ? "CHAR" : "PARA", next, ps: r.u16(), cs: r.u16() });
          break;
        }
        default: break;
      }
    }
    // 글꼴 이름: 언어별 개수(ID_MAPPINGS 1~7)에 따라 나눈다
    const counts = ids.slice(1, 8);
    let at = 0;
    FONT_LANGS.forEach(([lang], k) => { doc.fonts[lang] = faceOrder.slice(at, at + (counts[k] || 0)); at += counts[k] || 0; });
    for (const c of doc.charShapes) c.face = Object.fromEntries(FONT_LANGS.map(([lang, key], k) => [key, doc.fonts[lang]?.[c.hwpFaces[k]] || ""]));
    // hwp는 0부터, hwpx는 1부터 센다: 번호·글머리표는 1부터 찾게 앞에 빈칸 하나
    doc.numberings.unshift(null); doc.bullets.unshift(null);
  }

  /** recs[i]가 PARA_HEADER인 문단 하나를 읽고, 다음 문단 위치를 돌려준다 */
  function hwpPara(recs, i, doc, section) {
    const head = recs[i], level = head.level;
    const para = newPara();
    const hr = R(head.data);
    const nchars = hr.u32() & 0x7fffffff; hr.u32();
    para.ps = hr.u16(); para.style = hr.u8();
    const brk = hr.u8();
    para.pageBreak = !!(brk & 4); para.colBreak = !!(brk & 8);
    let j = i + 1;
    const ctrls = [];
    let textRec = null;
    while (j < recs.length && recs[j].level > level) {
      const rec = recs[j];
      if (rec.level === level + 1) {
        if (rec.tag === T.PARA_TEXT) textRec = rec.data;
        else if (rec.tag === T.PARA_CHAR_SHAPE) { const r = R(rec.data); while (r.left() >= 8) para.csRuns.push([r.u32(), r.u32()]); }
        else if (rec.tag === T.PARA_LINE_SEG) {
          const r = R(rec.data);
          while (r.left() >= 36) { para.lines.push({ pos: r.u32(), y: r.i32(), h: r.i32(), th: r.i32(), base: r.i32(), sp: r.i32(), x: r.i32(), w: r.i32() }); r.u32(); }
        } else if (rec.tag === T.CTRL_HEADER) {
          let k = j + 1;
          while (k < recs.length && recs[k].level > rec.level) k++;
          ctrls.push(hwpCtrl(recs, j, k, doc, section));
          j = k;
          continue;
        }
      }
      j++;
    }
    // 글: 0~31 제어. 1칸짜리(0·10·13·24~31) 말고는 8칸(16바이트)
    if (textRec) {
      const dv = new DataView(textRec.buffer, textRec.byteOffset, textRec.byteLength);
      let ci = 0;
      for (let p = 0; p + 1 < textRec.length;) {
        const c = dv.getUint16(p, true);
        if (c >= 32) { para.text.push(String.fromCharCode(c)); p += 2; continue; }
        if (c === 10) { para.text.push("\n"); p += 2; continue; }
        if (c === 13 || c === 0) { para.text.push("\r"); p += 2; continue; }
        if (c === 30 || c === 31) { para.text.push(" "); p += 2; continue; }
        if (c === 24) { para.text.push("-"); p += 2; continue; }
        if (c >= 25 && c <= 29) { para.text.push(" "); p += 2; continue; }
        // 8칸 제어: 9(탭)·4~8·19·20은 글 속 제어, 나머지는 개체(CTRL_HEADER 순서와 짝)
        let token = "\u0000";
        if (c === 9) token = "\t";
        else if (c === 4 && p + 16 <= textRec.length && ctrlId(textRec.subarray(p + 2, p + 6)).endsWith("%me")) {
          const memo = section.memoNumbers?.get(dv.getUint32(p + 10, true));
          if (memo) {
            memo.endFound = true;
            (para.controls ||= []).push({ type: "memo-end", id: memo.fieldId, pos: para.text.length });
          }
        } else if (c === 4 && p + 16 <= textRec.length && ctrlId(textRec.subarray(p + 2, p + 6)).endsWith("hlk")) {
          const id = section.binaryLinks?.pop();
          if (id) (para.controls ||= []).push({type: "link-end", id, pos: para.text.length});
        } else if (![4, 5, 6, 7, 8, 19, 20].includes(c)) {
          const ctrl = ctrls[ci++];
          if (ctrl?.type === "memo-start" || ctrl?.type === "link-start" || ctrl?.type === "bookmark") {
            (para.controls ||= []).push({ ...ctrl, pos: para.text.length });
            if (ctrl.type === "link-start") (section.binaryLinks ||= []).push(ctrl.id);
          }
          else if (ctrl) token = ctrl;
        }
        para.text.push(token);
        for (let k = 1; k < 8; k++) para.text.push(null);
        p += 16;
      }
    } else para.text = [];
    if (!para.csRuns.length) para.csRuns.push([0, 0]);
    void nchars;
    return { para, next: j };
  }

  function hwpCommon(r) {
    const attr = r.u32(), voff = r.i32(), hoff = r.i32(), w = r.u32(), h = r.u32(), z = r.i32();
    const out = [r.i16(), r.i16(), r.i16(), r.i16()];
    return {
      w, h, z, out, inline: !!(attr & 1),
      pos: { vrel: ["PAPER", "PAGE", "PARA"][(attr >> 3) & 3] || "PARA", valign: ["TOP", "CENTER", "BOTTOM", "INSIDE", "OUTSIDE"][(attr >> 5) & 7] || "TOP",
        hrel: ["PAPER", "PAGE", "COLUMN", "PARA"][(attr >> 8) & 3], halign: ["LEFT", "CENTER", "RIGHT", "INSIDE", "OUTSIDE"][(attr >> 10) & 7] || "LEFT", voff, hoff },
    };
  }

  /** 개체 제어 하나(recs[a]가 CTRL_HEADER, 자식은 a+1..b-1) */
  function hwpCtrl(recs, a, b, doc, section) {
    const rec = recs[a];
    const id = ctrlId(rec.data);
    const r = R(rec.data.subarray(4));
    if (id === "%hlk") {
      r.skip(5);
      const href = hyperlinkTarget(r.str(), "", "");
      return { type: "link-start", id: String(r.u32()), href };
    }
    if (id === "%bmk" || id === "bokm") {
      for (let k = a + 1; k < b; k++) {
        if (recs[k].tag !== T.CTRL_DATA) continue;
        const data = R(recs[k].data);
        // The bookmark control's parameter set contains one array of BSTR names.
        if (data.u16() !== 0x21b || data.u16() < 1 || data.u16() !== 0 || data.u16() !== 0x4000 || data.u16() < 1) continue;
        const name = data.str();
        if (name) return { type: "bookmark", name };
      }
    }
    // Hancom 2024 stores the field header as %unk and identifies the memo in its command.
    if (id === "%unk" || id === "%%me") {
      r.skip(5);
      const command = r.str();
      const fields = /^MEMO\/(\d+)\/(\d+)\/\d+\/\d+\/(.*)\/\\;;$/.exec(command);
      if (fields) {
        const fieldId = String(r.u32() || `field-${doc.memos.size + 1}`);
        const number = Number(fields[2]), listId = r.u32() || number;
        const memo = { id: `memo${number}`, fieldId, command, number: fields[2], author: fields[3], memoShapeIdRef: fields[1] };
        (section.memoNumbers ||= new Map()).set(listId, memo);
        doc.memos.set(fieldId, memo);
        return { type: "memo-start", id: fieldId, memo };
      }
    }
    const lists = (depth = 1) => { // 자식 LIST_HEADER마다 문단 목록
      const out = [];
      for (let k = a + 1; k < b; k++) {
        if (recs[k].tag !== T.LIST_HEADER || recs[k].level !== rec.level + depth) continue;
        const paras = [];
        let q = k + 1;
        while (q < b && recs[q].level >= recs[k].level) {
          if (recs[q].tag === T.PARA_HEADER && recs[q].level === recs[k].level) { const pr = hwpPara(recs, q, doc, section); paras.push(pr.para); q = pr.next; } else if (recs[q].tag === T.LIST_HEADER && recs[q].level === recs[k].level) break; else q++;
        }
        out.push({ head: recs[k].data, paras });
        k = q - 1;
      }
      return out;
    };
    if (id === "secd") {
      for (let k = a + 1; k < b; k++) {
        const x = recs[k];
        if (x.tag === T.PAGE_DEF) {
          const p = R(x.data);
          let w = p.u32(), h = p.u32();
          const left = p.u32(), right = p.u32(), top = p.u32(), bottom = p.u32(), header = p.u32(), footer = p.u32(), gutter = p.u32(), attr = p.u32();
          if ((attr & 1) && w < h) { const t = w; w = h; h = t; }
          section.page = { w, h, left, right, top, bottom, header, footer, gutter };
        } else if (x.tag === T.FOOTNOTE_SHAPE) {
          const formats = section.noteFormat ||= {};
          if (!formats.footnote) section.notePr = formats.footnote = hwpNotePr(x.data, true);
          else if (!formats.endnote) formats.endnote = hwpNotePr(x.data, false);
        }
      }
      try { r.u32(); r.u16(); r.u16(); r.u16(); r.u32(); section.outline = r.u16() || 1; } catch { /* 옛 문서 */ }
      return "\u0000";
    }
    if (id === "head" || id === "foot") {
      const attr = r.u32();
      const ls = lists();
      const list = { type: ["BOTH", "EVEN", "ODD"][attr & 3] || "BOTH", paras: ls.length ? ls[0].paras : [] };
      (id === "head" ? section.headers : section.footers).push(list);
      return "\u0000";
    }
    if (id === "pgnp") {
      const attr = r.u32(); r.u16(); r.u16(); r.u16(); const dash = r.u16();
      const pos = ["NONE", "TOP_LEFT", "TOP_CENTER", "TOP_RIGHT", "BOTTOM_LEFT", "BOTTOM_CENTER", "BOTTOM_RIGHT", "OUTSIDE_TOP", "OUTSIDE_BOTTOM", "INSIDE_TOP", "INSIDE_BOTTOM"][(attr >> 8) & 15] || "BOTTOM_CENTER";
      section.pageNum = { pos, fmt: NUMFMT_HWP[attr & 255] || "DIGIT", side: dash ? String.fromCharCode(dash) : "" };
      return "\u0000";
    }
    if (id === "fn  " || id === "en  ") {
      const ls = lists();
      return { type: id === "fn  " ? "foot" : "end", paras: ls.length ? ls[0].paras : [] };
    }
    if (id === "atno") return { type: "autonum", kind: "FOOTNOTE" };
    if (id === "tbl ") {
      const o = Object.assign({ type: "tbl" }, hwpCommon(r));
      o.cells = [];
      for (let k = a + 1; k < b; k++) {
        if (recs[k].tag === T.TABLE && recs[k].level === rec.level + 1) {
          const t = R(recs[k].data);
          t.u32(); o.rows = t.u16(); o.cols = t.u16(); o.spacing = t.u16();
          o.inMargin = [t.u16(), t.u16(), t.u16(), t.u16()];
          t.skip(2 * o.rows); o.bf = t.u16();
        }
      }
      for (const l of lists()) {
        const d = l.head;
        // LIST_HEADER: 문단 수(2) + 속성(4, 버전에 따라 앞에 2바이트 더) + 칸 정보. 칸 주소가 말이 되는 쪽을 고른다
        let cell = null;
        for (const start of [8, 6]) {
          if (d.length < start + 26) continue;
          const t = R(d.subarray(start));
          const c = t.u16(), rr = t.u16(), cs = t.u16(), rs = t.u16(), w = t.u32(), h = t.u32();
          const m = [t.u16(), t.u16(), t.u16(), t.u16()], bf = t.u16();
          if (c < (o.cols || 999) && rr < (o.rows || 999) && cs >= 1 && rs >= 1 && cs <= 999 && rs <= 999) {
            const attr = new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(2, true);
            cell = { c, r: rr, cs, rs, w, h, m, bf: bf, valign: ["TOP", "CENTER", "BOTTOM"][(attr >> 5) & 3] || "TOP", paras: l.paras };
            break;
          }
        }
        if (cell) o.cells.push(cell);
      }
      // hwp의 테두리 번호는 1부터
      o.bf = (o.bf || 1) - 1;
      for (const c of o.cells) { c.bf = (c.bf || 1) - 1; if (o.inMargin && !c.m.some(Boolean)) c.m = o.inMargin; }
      o.hwpBf = true;
      return o;
    }
    if (id === "gso ") {
      const common = hwpCommon(r);
      return hwpShape(recs, a + 1, b, rec.level + 1, common, doc, section, lists);
    }
    // 수식: EQEDIT 레코드 = 속성(4) · 스크립트(길이 2 + UTF-16) · 글자 크기(4, HWPUNIT) · 글자 색(4) · 기준선(2) …
    if (id === "eqed") {
      const common = hwpCommon(r);
      for (let k = a + 1; k < b; k++) {
        if (recs[k].tag !== T.EQEDIT || recs[k].level !== rec.level + 1) continue;
        const q = R(recs[k].data);
        q.u32();
        const script = q.str();
        const size = q.u32(), color = q.u32();
        return Object.assign({ type: "skip", eq: script, eqSize: size / 100, eqColor: colorRef(color) }, common);
      }
      return Object.assign({ type: "skip" }, common);
    }
    return "\u0000";
  }

  function hwpShape(recs, from, to, level, common, doc, section, lists) {
    // 첫 SHAPE_COMPONENT 아래 무엇이 오는가로 종류를 가린다
    let kind = null, picRec = null, scRec = null, children = [];
    for (let k = from; k < to; k++) {
      const x = recs[k];
      if (x.tag === T.SHAPE_COMPONENT && x.level === level && !scRec) scRec = x;
      if (x.level === level + 1 || (scRec && x.level > level)) {
        if (x.tag === T.SC_PICTURE && !kind) { kind = "pic"; picRec = x; }
        else if (x.tag === T.SC_RECT && !kind) kind = "rect";
        else if (x.tag === T.SC_ELLIPSE && !kind) kind = "ellipse";
        else if (x.tag === T.SC_LINE && !kind) kind = "line";
        else if (x.tag === T.SC_CONTAINER && !kind) kind = "container";
        else if (x.tag === T.SC_POLYGON && !kind) kind = "polygon";
      }
    }
    void children;
    if (kind === "pic" && picRec) {
      const r = R(picRec.data);
      r.u32(); r.i32(); r.u32(); r.skip(32); r.skip(16); r.skip(8); r.i8(); r.i8(); r.u8();
      const bin = r.u16();
      return Object.assign({ type: "pic", bin: String(bin) }, common);
    }
    if (kind === "rect" || kind === "ellipse") {
      const o = Object.assign({ type: "shape", kind, gx: 0, gy: 0, line: null, fill: null }, common);
      if (scRec) {
        // SHAPE_COMPONENT: 개체 아이디 두 번(4+4) + 개체 요소 속성 … + 테두리 선(색·굵기) + 채우기
        // 개체 요소: 아이디 둘(8) · 위치(8) · 묶음(4) · 처음·지금 크기(16) · 속성(4) · 회전(10) · 변환 행렬 · 선 · 채우기
        const r = R(scRec.data);
        r.u32(); r.u32(); r.i32(); r.i32(); r.u16(); r.u16(); r.u32(); r.u32(); r.u32(); r.u32(); r.u32(); r.i16(); r.i32(); r.i32();
        const cnt = r.u16(); r.skip(48 + cnt * 96);
        if (r.left() >= 13) {
          const color = r.u32(), width = r.i32(), lattr = r.u32(); r.u8();
          o.line = width > 0 && (lattr & 63) !== 0 ? { color: colorRef(color) || "#000000", width } : width > 0 && (lattr & 63) === 0 ? { color: colorRef(color) || "#000000", width } : null;
          if (r.left() >= 4) {
            const ft = r.u32();
            if (ft & 1) { o.fill = colorRef(r.u32()); r.u32(); r.i32(); }
            if (ft & 4) { r.i16(); r.i16(); r.i16(); r.i16(); r.i16(); const n = r.i16(); if (n > 2) r.skip(4 * n); const cols = []; for (let q = 0; q < n && q < 16; q++) cols.push(colorRef(r.u32())); o.fill = mixColors(cols) || o.fill; }
          }
        }
      }
      const ls = lists(2).length ? lists(2) : lists();
      if (ls.length) o.text = { paras: ls[0].paras, valign: "CENTER", m: [283, 283, 283, 283] };
      return o;
    }
    return Object.assign({ type: "skip" }, common);
  }

  // ---------------------------------------------------------------- 그리기
  const SERIF_RE = /바탕|명조|궁서|batang|myeong|serif|times|garamond|georgia|cambria|신명|바른바탕|kopubworld ?바탕|kopub바탕|book/i;

  async function render(doc, opts) {
    const PDFLib = opts.PDFLib;
    const { PDFDocument, rgb, pushGraphicsState, popGraphicsState, setCharacterSpacing, setCharacterSqueeze } = PDFLib;
    const pdf = await PDFDocument.create();
    if (opts.fontkit) pdf.registerFontkit(opts.fontkit);
    pdf.setTitle(opts.title || "한글 문서", { showInWindowTitleBar: false });
    pdf.setCreator("Folane");
    pdf.setProducer("Folane");

    // 글꼴: 바탕/고딕 × 보통/굵게. 없는 짝은 있는 것으로
    const fonts = {};
    const fontOf = async (serif, bold) => {
      const key = (serif ? "s" : "g") + (bold ? "b" : "");
      if (key in fonts) return fonts[key];
      let f = null;
      try {
        const bytesF = await opts.font({ serif, bold });
        if (bytesF) {
          const pf = await pdf.embedFont(bytesF, { subset: true });
          const fk = pf.embedder && pf.embedder.font;
          f = { pdf: pf, fk, upm: fk ? fk.unitsPerEm : 1000, adv: new Map() };
        }
      } catch (err) { if (opts.onError) opts.onError(String(err && err.message || err)); }
      fonts[key] = f;
      return f;
    };
    const order = [[true, false], [true, true], [false, false], [false, true]];
    for (const [s, b] of order) await fontOf(s, b);
    let anyFont = null;
    for (const k of ["s", "g", "sb", "gb"]) if (fonts[k]) { anyFont = fonts[k]; break; }
    if (!anyFont) {
      const std = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
      anyFont = { pdf: std, fk: null, upm: 1000, adv: new Map(), std: true };
    }
    const has = (f, cp) => { if (!f) return false; if (!f.fk) return cp < 128; try { return f.fk.hasGlyphForCodePoint(cp); } catch { return false; } };
    const pickFont = (cs, ch) => {
      const cp = ch.codePointAt(0);
      const latin = cp < 0x1100 && !(cp >= 0x2000 && cp <= 0x2bff);
      const face = (latin ? cs.face.l : cs.face.h) || cs.face.h || "";
      const serif = SERIF_RE.test(face);
      const want = [fonts[(serif ? "s" : "g") + (cs.bold ? "b" : "")], fonts[(serif ? "s" : "g")], fonts[(serif ? "g" : "s") + (cs.bold ? "b" : "")], fonts[serif ? "g" : "s"], fonts.gb, fonts.sb];
      for (const f of want) if (has(f, cp)) return { f, latin, missing: false };
      return { f: want.find(Boolean) || anyFont, latin, missing: true };
    };
    const advance = (f, ch) => {
      let a = f.adv.get(ch);
      if (a == null) {
        try {
          if (f.fk) { const g = f.fk.glyphForCodePoint(ch.codePointAt(0)); a = g ? g.advanceWidth / f.upm : 0.5; }
          else a = f.pdf.widthOfTextAtSize(ch, 1);
        } catch { a = 0.5; }
        f.adv.set(ch, a);
      }
      return a;
    };

    const pt = (u) => u / 100;
    let page = null, pageNo = 0, pageH = 0;
    const pages = [];
    const color = (hex) => { const v = parseInt((hex || "#000000").slice(1), 16); return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255); };

    // 그림
    const images = new Map();
    const imageOf = async (binId) => {
      if (binId == null) return null;
      if (images.has(binId)) return images.get(binId);
      let img = null;
      const bin = doc.bins.get(String(binId));
      if (bin) {
        try {
          const data = await bin.load();
          if (data) {
            const isPng = data[0] === 0x89 && data[1] === 0x50, isJpg = data[0] === 0xff && data[1] === 0xd8;
            if (isPng) img = await pdf.embedPng(data);
            else if (isJpg) img = await pdf.embedJpg(data);
            else if (opts.convertImage) { const png = await opts.convertImage(data, bin.ext); if (png) img = await pdf.embedPng(png); }
          }
        } catch (err) { if (opts.onError) opts.onError("그림 " + binId + ": " + (err && err.message || err)); }
      }
      images.set(binId, img);
      return img;
    };

    // ---- 번호 문단
    const counters = new Map();
    const headingText = (ps, section) => {
      const hd = ps.heading;
      if (!hd || hd.type === "NONE") return null;
      if (hd.type === "BULLET") { const b = doc.bullets[hd.id]; return b ? b.ch + " " : null; }
      const id = hd.type === "OUTLINE" ? section.outline : hd.id;
      const nb = doc.numberings[id];
      if (!nb) return null;
      const level = Math.min(6, Math.max(0, hd.level));
      let c = counters.get(id);
      if (!c) { c = nb.levels.map((l) => (l ? l.start - 1 : 0)); counters.set(id, c); }
      c[level] = (c[level] || 0) + 1;
      for (let k = level + 1; k < c.length; k++) c[k] = nb.levels[k] ? nb.levels[k].start - 1 : 0;
      const lv = nb.levels[level];
      if (!lv) return null;
      const s = (lv.text || "^" + (level + 1) + ".").replace(/\^(\d)/g, (_, d) => { const k = Number(d) - 1; const l = nb.levels[k] || lv; return fmtNum(Math.max(1, c[k] || 1), l.fmt); });
      return s ? s + " " : null;
    };

    // ---- 글자 모양
    const csOf = (id) => doc.charShapes[id] || doc.charShapes[0] || { size: 1000, color: "#000000", face: { h: "", l: "" }, ratio: { h: 100, l: 100 }, spacing: { h: 0, l: 0 }, rel: { h: 100, l: 100 }, offset: { h: 0, l: 0 } };
    const psOf = (id) => doc.paraShapes[id] || doc.paraShapes[0] || { align: "JUSTIFY", left: 0, right: 0, indent: 0, prev: 0, next: 0, ls: { type: "PERCENT", value: 160 }, heading: { type: "NONE" } };
    const csAt = (para, pos) => { let id = para.csRuns[0][1]; for (const [p, c] of para.csRuns) { if (p <= pos) id = c; else break; } return id; };

    /** 글자 하나의 그리기 정보 */
    const glyph = (cs, ch) => {
      const { f, latin, missing } = pickFont(cs, ch);
      const k = latin ? "l" : "h";
      let size = pt(cs.size) * (cs.rel[k] || 100) / 100;
      let rise = -pt(cs.size) * (cs.offset[k] || 0) / 100;
      if (cs.sup) { rise += size * 0.35; size *= 0.66; } else if (cs.sub) { rise -= size * 0.12; size *= 0.66; }
      const th = (cs.ratio[k] || 100) / 100;
      const sp = size * (cs.spacing[k] || 0) / 100;
      const adv = missing ? 0.5 : advance(f, ch);
      return { f, size, rise, th, sp, w: adv * size * th + sp, missing };
    };

    /** 빈칸 폭: 한글 글꼴(함초롬·바탕·굴림…)의 빈칸은 글자 크기의 반이다. 라틴 글꼴만 쓰는 글자 모양이면 그 글꼴 폭 */
    const spaceWidth = (cs, t) => {
      const g = glyph(cs, t);
      if (t === "\u3000") return g.size * g.th + g.sp;
      return cs.useFontSpace ? g.w : g.size * 0.5 * g.th + g.sp;
    };

    /** 줄 하나의 조각(글자·빈칸·개체·탭)을 만든다 */
    const lineItems = (para, a, b, prefix, section) => {
      const out = [];
      if (prefix) { const cs = csOf(csAt(para, 0)); for (const ch of prefix) out.push(ch === " " ? { k: "sp", cs, w: spaceWidth(cs, " "), ch } : Object.assign({ k: "ch", cs, ch }, glyph(cs, ch))); }
      for (let i = a; i < b && i < para.text.length; i++) {
        const t = para.text[i];
        if (t == null || t === "\r" || t === "\u0000") continue;
        const cs = csOf(csAt(para, i));
        if (typeof t === "object") {
          if (t.type === "foot" || t.type === "end") {
            const n = section._noteNo = (section._noteNo || 0) + 1;
            t.no = n;
            const s = String(n);
            const sup = Object.assign({}, cs, { sup: true });
            for (const ch of s) out.push(Object.assign({ k: "ch", cs: sup, ch }, glyph(sup, ch)));
            continue;
          }
          if (t.type === "autonum") {
            const s = section._curNote ? String(section._curNote) + ((section.notePr && section.notePr.suffix) || ")") : "";
            for (const ch of s) out.push(Object.assign({ k: "ch", cs, ch }, glyph(cs, ch)));
            continue;
          }
          if (t.inline && (t.type === "tbl" || t.type === "pic" || t.type === "shape" || t.type === "group" || t.type === "skip")) out.push({ k: "obj", obj: t, w: pt(t.w + t.out[0] + t.out[1]), cs });
          else out.push({ k: "float", obj: t, w: 0, cs });
          continue;
        }
        if (t === "\t") { out.push({ k: "tab", cs, w: 0 }); continue; }
        if (t === "\n") { out.push({ k: "br", cs, w: 0 }); continue; }
        if (t === " " || t === "　") { out.push({ k: "sp", cs, ch: t, w: spaceWidth(cs, t) }); continue; }
        out.push(Object.assign({ k: "ch", cs, ch: t }, glyph(cs, t)));
      }
      return out;
    };

    /** 계산해 둔 줄이 이 문단에 맞는가(글이 고쳐졌는데 줄 정보가 그대로 남은 문서를 걸러 낸다) */
    const linesValid = (para, section) => {
      const L = para.lines, n = para.text.length;
      if (!L.length) return false;
      for (let k = 0; k < L.length; k++) {
        if (L[k].pos > Math.max(0, n - 1) && !(k === 0 && n === 0)) return false;
        if (k && L[k].pos <= L[k - 1].pos) return false;
        if (L[k].w <= 0 || L[k].h <= 0) return false;
      }
      // 꽉 찬 줄(마지막 아님)의 글 폭이 줄 폭과 너무 다르면 옛 줄 정보다
      for (let k = 0; k + 1 < L.length; k++) {
        const items = lineItems(para, L[k].pos, L[k + 1].pos, null, { notePr: section.notePr });
        if (items.some((x) => x.k === "obj" || x.k === "tab" || x.k === "br")) continue;
        let w = 0; let end = items.length; while (end > 0 && items[end - 1].k === "sp") end--;
        for (let q = 0; q < end; q++) w += items[q].w;
        const avail = pt(L[k].w);
        if (avail > 50 && (w > avail * 1.25 || w < avail * 0.6)) return false;
      }
      return true;
    };

    /** 줄 정보가 없거나 맞지 않을 때: 직접 줄을 나눈다. 너비 avail(한글 단위) */
    const layoutPara = (para, availU, startY, tpl) => {
      const ps = psOf(para.ps);
      const lines = [];
      const n = para.text.length;
      const items = [];
      for (let i = 0; i < n; i++) { const t = para.text[i]; if (t == null || t === "\r") continue; items.push(i); }
      let i0 = 0, y = startY;
      const maxSizeIn = (a, b) => { let m = 0; for (let i = a; i < b; i++) { const t = para.text[i]; if (t == null) continue; if (typeof t === "object" && t.inline) m = Math.max(m, t.h + t.out[2] + t.out[3]); else m = Math.max(m, csOf(csAt(para, i)).size); } return m || csOf(csAt(para, a)).size; };
      const widthOf = (i) => { const t = para.text[i]; if (t == null || t === "\r") return 0; if (typeof t === "object") return t.inline ? t.w + t.out[0] + t.out[1] : 0; if (t === "\t") return 4000; return glyph(csOf(csAt(para, i)), t === "\n" ? " " : t).w * 100; };
      let first = true;
      if (!items.length) { const h = csOf(csAt(para, 0)).size; lines.push({ pos: 0, y, h, th: h, base: h * 0.85, sp: lineGap(ps, h), x: ps.left + Math.max(0, ps.indent), w: availU - ps.left - ps.right - Math.max(0, ps.indent) }); return lines; }
      while (i0 < n) {
        // 들여쓰기(양수)는 첫 줄만, 내어쓰기(음수)는 둘째 줄부터 그만큼 안쪽으로 — 첫 줄이 왼쪽 여백 밖으로 나가지 않는다
        const shift = first ? Math.max(0, ps.indent) : Math.max(0, -ps.indent);
        const x = ps.left + shift;
        const w = Math.max(1000, availU - ps.left - ps.right - shift);
        let used = 0, lastBreak = -1, i = i0;
        for (; i < n; i++) {
          const t = para.text[i];
          if (t === "\n") { i++; break; }
          const cw = widthOf(i);
          if (used + cw > w && i > i0 && t !== " ") {
            if (lastBreak > i0 && (ps.keepWord !== false || /[A-Za-z0-9]/.test(t))) i = lastBreak;
            break;
          }
          used += cw;
          if (t === " ") lastBreak = i + 1;
        }
        if (i <= i0) i = i0 + 1;
        const h = maxSizeIn(i0, i);
        lines.push({ pos: i0, y, h, th: h, base: h * 0.85, sp: lineGap(ps, h), x, w, own: true });
        y += h + lineGap(ps, h);
        i0 = i;
        first = false;
        while (i0 < n && (para.text[i0] == null || para.text[i0] === "\r")) i0++;
      }
      void tpl;
      return lines;
    };
    function lineGap(ps, h) {
      const v = ps.ls.value;
      switch (ps.ls.type) {
        case "FIXED": return Math.max(0, v - h);
        case "BETWEEN_LINES": return v;
        case "AT_LEAST": return Math.max(0, v - h);
        default: return h * (v - 100) / 100;
      }
    }

    // ---- 쪽 만들기
    let cur = null; // { section, bodyX, bodyY, bodyW, bodyH }
    const newPage = (section) => {
      const pg = section.page;
      page = pdf.addPage([pt(pg.w), pt(pg.h)]);
      pageH = pt(pg.h);
      pageNo++;
      pages.push({ page, section, no: pageNo, notes: [] });
      cur = { section, bodyX: pg.left + pg.gutter, bodyY: pg.top + pg.header, bodyW: pg.w - pg.left - pg.right - pg.gutter, bodyH: pg.h - pg.top - pg.bottom - pg.header - pg.footer };
      return pages[pages.length - 1];
    };
    const Y = (u) => pageH - pt(u); // 한글 단위(쪽 위에서) → PDF y

    const drawRect = (x, y, w, h, fill, pg = page) => { if (fill) pg.drawRectangle({ x: pt(x), y: Y(y + h), width: pt(w), height: pt(h), color: color(fill) }); };
    const drawLine = (x1, y1, x2, y2, side, pg = page) => {
      if (!side || side.type === "NONE") return;
      const th = Math.max(0.25, side.width * 72 / 25.4);
      const dash = side.type === "DOT" ? [th, th * 2] : side.type === "DASH" || side.type === "LONG_DASH" ? [th * 4, th * 2] : side.type === "DASH_DOT" ? [th * 4, th * 2, th, th * 2] : undefined;
      if (side.type === "DOUBLE_SLIM" || side.type === "SLIM_THICK" || side.type === "THICK_SLIM") {
        const off = th * 1.2;
        const horiz = Math.abs(y2 - y1) < Math.abs(x2 - x1);
        for (const s of [-1, 1]) pg.drawLine({ start: { x: pt(x1) + (horiz ? 0 : s * off / 2), y: Y(y1) + (horiz ? s * off / 2 : 0) }, end: { x: pt(x2) + (horiz ? 0 : s * off / 2), y: Y(y2) + (horiz ? s * off / 2 : 0) }, thickness: th * 0.6, color: color(side.color) });
        return;
      }
      pg.drawLine({ start: { x: pt(x1), y: Y(y1) }, end: { x: pt(x2), y: Y(y2) }, thickness: th, color: color(side.color), dashArray: dash });
    };

    /** 한 줄 그리기. ox·oy: 이 문단이 놓인 영역의 왼쪽 위(한글 단위, 쪽 기준). 개체는 floats에 모은다 */
    const drawLine1 = async (para, k, L, ox, oy, prefix, section, ctx) => {
      const ps = psOf(para.ps);
      const end = k + 1 < para.lines.length ? para.lines[k + 1].pos : para.text.length;
      const items = lineItems(para, L.pos, end, k === 0 ? prefix : null, section);
      const lastLine = k + 1 >= para.lines.length || items.some((x) => x.k === "br");
      // 끝의 빈칸은 폭에서 뺀다
      let n = items.length; while (n > 0 && (items[n - 1].k === "sp" || items[n - 1].k === "br")) n--;
      const avail = pt(L.w);
      // 탭: 기본 탭 간격 40pt
      let natural = 0;
      for (let q = 0; q < n; q++) {
        const it = items[q];
        if (it.k === "tab") { const step = 40; it.w = step - (natural % step) || step; }
        natural += it.w;
      }
      let spaceGap = 0, charGap = 0, start = 0;
      const extra = avail - natural;
      const spaces = items.slice(0, n).filter((x) => x.k === "sp").length;
      const chars = items.slice(0, n).filter((x) => x.k === "ch" || x.k === "obj").length;
      const align = ps.align;
      const hasTab = items.some((x) => x.k === "tab");
      if (align === "DISTRIBUTE") charGap = chars > 1 ? extra / (n - 1) : 0;
      else if (align === "DISTRIBUTE_SPACE") { if (spaces) spaceGap = extra / spaces; }
      else if ((align === "JUSTIFY" && !lastLine && !hasTab) || extra < -0.5) {
        if (extra < 0) charGap = n > 1 ? extra / (n - 1) : 0;
        else if (spaces) spaceGap = extra / spaces;
        else if (n > 1 && align === "JUSTIFY") charGap = extra / (n - 1);
      }
      if (extra > 0 && !spaceGap && !charGap) start = align === "CENTER" ? extra / 2 : align === "RIGHT" ? extra : 0;
      const top = oy + L.y, baseY = top + L.base;
      let x = pt(ox + L.x) + start;
      // 같은 글꼴·크기·모양이 이어지는 글자를 한 번에
      let word = null;
      const flush = () => {
        if (!word) return;
        const w0 = word;
        word = null;
        const { f, size, th, rise, cs } = w0;
        const tc = (w0.sp + w0.gap) / (th || 1);
        if (cs.shade) page.drawRectangle({ x: w0.x, y: pageH - pt(top) - pt(L.h), width: w0.w, height: pt(L.h), color: color(cs.shade) });
        page.pushOperators(pushGraphicsState(), setCharacterSpacing(tc), setCharacterSqueeze(th * 100));
        try {
          page.drawText(w0.text, { x: w0.x, y: pageH - pt(baseY) + rise, size, font: f.pdf, color: color(cs.color), ySkew: cs.italic ? PDFLib.degrees(12) : undefined });
        } catch (err) { if (opts.onError) opts.onError(String(err && err.message || err)); }
        page.pushOperators(popGraphicsState());
        if (cs.underline) page.drawLine({ start: { x: w0.x, y: pageH - pt(baseY) - size * 0.13 }, end: { x: w0.x + w0.w, y: pageH - pt(baseY) - size * 0.13 }, thickness: Math.max(0.4, size * 0.05), color: color(cs.underlineColor || cs.color) });
        if (cs.strike) page.drawLine({ start: { x: w0.x, y: pageH - pt(baseY) + size * 0.3 }, end: { x: w0.x + w0.w, y: pageH - pt(baseY) + size * 0.3 }, thickness: Math.max(0.4, size * 0.05), color: color(cs.color) });
      };
      for (let q = 0; q < items.length; q++) {
        const it = items[q];
        if (it.k === "ch") {
          const gap = q < n - 1 ? charGap : 0;
          if (it.missing) { flush(); x += it.w + gap; continue; }
          if (word && word.f === it.f && word.size === it.size && word.th === it.th && word.rise === it.rise && word.cs === it.cs && word.sp === it.sp && word.gap === gap) {
            word.text += it.ch; word.w += it.w + gap;
          } else {
            flush();
            word = { text: it.ch, x, w: it.w + gap, f: it.f, size: it.size, th: it.th, rise: it.rise, cs: it.cs, sp: it.sp, gap };
          }
          x += it.w + gap;
          continue;
        }
        flush();
        if (it.k === "sp") {
          const w = it.w + (q < n ? spaceGap + charGap : 0);
          if ((it.cs.underline || it.cs.shade) && q < n) {
            if (it.cs.shade) page.drawRectangle({ x, y: pageH - pt(top) - pt(L.h), width: w, height: pt(L.h), color: color(it.cs.shade) });
            if (it.cs.underline) { const s = pt(it.cs.size); page.drawLine({ start: { x, y: pageH - pt(baseY) - s * 0.13 }, end: { x: x + w, y: pageH - pt(baseY) - s * 0.13 }, thickness: Math.max(0.4, s * 0.05), color: color(it.cs.underlineColor || it.cs.color) }); }
          }
          x += w;
        } else if (it.k === "tab") x += it.w;
        else if (it.k === "obj") {
          const o = it.obj;
          const objTop = top + Math.max(0, L.h - (o.h + o.out[2] + o.out[3])) + o.out[2];
          ctx.objects.push({ o, x: x * 100 + o.out[0], y: objTop, inline: true });
          x += it.w + (q < n - 1 ? charGap : 0);
        } else if (it.k === "float") ctx.objects.push({ o: it.obj, para, ox, oy, anchorY: ctx.paraTop != null ? ctx.paraTop : oy + L.y, inline: false });
      }
      flush();
    };

    /** 문단 목록을 영역 안에 그린다(표 칸·글상자·머리말). 쪽 나눔 없음. 돌려주는 값: 내용 높이 */
    const drawBlock = async (paras, ox, oy, areaW, section) => {
      let yEnd = 0;
      const ctx = { objects: [] };
      let y0 = 0;
      for (const para of paras) {
        const valid = linesValid(para, section);
        if (!valid) para.lines = layoutPara(para, areaW, para.lines.length ? para.lines[0].y : y0, null);
        const prefix = headingText(psOf(para.ps), section);
        ctx.paraTop = oy + y0;
        for (let k = 0; k < para.lines.length; k++) await drawLine1(para, k, para.lines[k], ox, oy, prefix, section, ctx);
        const last = para.lines[para.lines.length - 1];
        if (last) { yEnd = Math.max(yEnd, last.y + last.h); y0 = last.y + last.h + last.sp + psOf(para.ps).next; }
      }
      await drawObjects(ctx, { x: ox, y: oy, w: areaW }, section);
      return yEnd;
    };

    const blockHeight = (paras, section, areaW) => {
      let h = 0, y0 = 0;
      for (const para of paras) {
        if (!linesValid(para, section)) para.lines = layoutPara(para, areaW, para.lines.length ? para.lines[0].y : y0, null);
        const last = para.lines[para.lines.length - 1];
        if (last) { h = Math.max(h, last.y + last.h); y0 = last.y + last.h + last.sp + psOf(para.ps).next; }
      }
      return h;
    };

    /** 개체 그리기. area: 문단이 놓인 영역(단·칸) */
    const drawObjects = async (ctx, area, section) => {
      const list = ctx.objects.slice().sort((a, b) => (a.o.z || 0) - (b.o.z || 0));
      ctx.objects.length = 0;
      for (const it of list) {
        const o = it.o;
        let x = it.x, y = it.y;
        if (!it.inline) {
          const pg = section.page;
          const p = o.pos;
          const hBase = p.hrel === "PAPER" ? [0, pg.w] : p.hrel === "PAGE" ? [pg.left + pg.gutter, pg.w - pg.right] : p.hrel === "PARA" ? [area.x + (psOf(it.para.ps).left || 0), area.x + area.w] : [area.x, area.x + area.w];
          const vBase = p.vrel === "PAPER" ? [0, pg.h] : p.vrel === "PAGE" ? [pg.top + pg.header, pg.h - pg.bottom - pg.footer] : [it.anchorY, pg.h];
          x = p.halign === "CENTER" ? (hBase[0] + hBase[1] - o.w) / 2 + p.hoff : p.halign === "RIGHT" ? hBase[1] - o.w - p.hoff : hBase[0] + p.hoff;
          y = p.valign === "CENTER" ? (vBase[0] + vBase[1] - o.h) / 2 + p.voff : p.valign === "BOTTOM" ? vBase[1] - o.h - p.voff : vBase[0] + p.voff;
          if (p.vrel === "PARA" && p.valign !== "TOP") y = vBase[0] + p.voff;
        }
        await drawObject(o, x, y, section);
      }
    };

    const drawObject = async (o, x, y, section, opt = {}) => {
      if (o.type === "pic") {
        const img = await imageOf(o.bin);
        if (img && o.w > 0 && o.h > 0) page.drawImage(img, { x: pt(x), y: Y(y + o.h), width: pt(o.w), height: pt(o.h) });
      } else if (o.type === "tbl") await drawTable(o, x, y, section, opt);
      else if (o.type === "shape") {
        if (o.fill) drawRect(x, y, o.w, o.h, o.fill);
        if (o.line && o.kind === "rect") {
          const side = { type: "SOLID", width: Math.max(0.1, o.line.width / 283.46), color: o.line.color };
          drawLine(x, y, x + o.w, y, side); drawLine(x + o.w, y, x + o.w, y + o.h, side); drawLine(x + o.w, y + o.h, x, y + o.h, side); drawLine(x, y + o.h, x, y, side);
        } else if (o.line && o.kind === "ellipse") page.drawEllipse({ x: pt(x + o.w / 2), y: Y(y + o.h / 2), xScale: pt(o.w / 2), yScale: pt(o.h / 2), borderColor: color(o.line.color), borderWidth: Math.max(0.3, o.line.width / 283.46 * 72 / 25.4), color: o.fill ? color(o.fill) : undefined });
        else if (o.line && o.kind === "line") page.drawLine({ start: { x: pt(x), y: Y(y) }, end: { x: pt(x + o.w), y: Y(y + o.h) }, thickness: Math.max(0.3, o.line.width / 283.46 * 72 / 25.4), color: color(o.line.color) });
        if (o.text) {
          const m = o.text.m;
          const innerW = o.w - m[0] - m[1];
          const h = blockHeight(o.text.paras, section, innerW);
          const free = o.h - m[2] - m[3] - h;
          const dy = o.text.valign === "CENTER" ? free / 2 : o.text.valign === "BOTTOM" ? free : 0;
          await drawBlock(o.text.paras, x + m[0], y + m[2] + Math.max(0, dy), innerW, section);
        }
      } else if (o.type === "group" && o.items) {
        for (const c of o.items) await drawObject(c, x + (c.gx || 0), y + (c.gy || 0), section);
      }
    };

    /** 표. opt.flow면 쪽 아래를 넘을 때 줄 단위로 다음 쪽에 이어 그린다(돌려주는 값: 끝난 y) */
    const drawTable = async (t, x, y, section, opt) => {
      const bf = (id) => doc.borderFills[id] || null;
      // 칸 경계: 칸 너비·높이로 열·행 경계를 맞춘다
      const colX = new Array((t.cols || 1) + 1).fill(null), rowY = new Array((t.rows || 1) + 1).fill(null);
      colX[0] = 0; rowY[0] = 0;
      for (let pass = 0; pass < 6; pass++) for (const c of t.cells) {
        if (colX[c.c] != null && colX[c.c + c.cs] == null && c.c + c.cs < colX.length) colX[c.c + c.cs] = colX[c.c] + c.w;
        if (rowY[c.r] != null && rowY[c.r + c.rs] == null && c.r + c.rs < rowY.length) rowY[c.r + c.rs] = rowY[c.r] + c.h;
      }
      const fillGaps = (arr, total) => { for (let k = 1; k < arr.length; k++) if (arr[k] == null) { let j = k; while (j < arr.length && arr[j] == null) j++; const end = j < arr.length ? arr[j] : (total || arr[k - 1] + 1000 * (j - k + 1)); for (let q = k; q < j; q++) arr[q] = arr[k - 1] + (end - arr[k - 1]) * (q - k + 1) / (j - k + 1); } };
      fillGaps(colX, t.w); fillGaps(rowY, t.h);
      // 칸 내용이 칸보다 크면 그 행을 늘린다(줄 정보 없이 다시 나눈 글)
      for (const c of t.cells) {
        const need = blockHeight(c.paras, section, c.w - c.m[0] - c.m[1]) + c.m[2] + c.m[3];
        const have = rowY[c.r + c.rs] - rowY[c.r];
        if (need > have + 50) { const add = need - have; for (let k = c.r + c.rs; k < rowY.length; k++) rowY[k] += add; }
      }
      let pageTop = y, rowStart = 0;
      const bottomLimit = opt.flow ? cur.bodyY + cur.bodyH : Infinity;
      const drawRows = async (r0, r1, top) => {
        const shift = top - rowY[r0];
        for (const c of t.cells) {
          if (c.r < r0 || c.r >= r1) continue;
          const cx = x + colX[c.c], cy = rowY[c.r] + shift, cw = colX[Math.min(c.c + c.cs, colX.length - 1)] - colX[c.c], ch = rowY[Math.min(c.r + c.rs, rowY.length - 1)] - rowY[c.r];
          const b = bf(c.bf) || bf(t.bf);
          if (b && b.fill) drawRect(cx, cy, cw, ch, b.fill);
          const innerW = cw - c.m[0] - c.m[1];
          const h = blockHeight(c.paras, section, innerW);
          const free = ch - c.m[2] - c.m[3] - h;
          const dy = c.valign === "CENTER" ? free / 2 : c.valign === "BOTTOM" ? free : 0;
          await drawBlock(c.paras, cx + c.m[0], cy + c.m[2] + Math.max(0, dy), innerW, section);
          if (b) { drawLine(cx, cy, cx + cw, cy, b.top); drawLine(cx, cy + ch, cx + cw, cy + ch, b.bottom); drawLine(cx, cy, cx, cy + ch, b.left); drawLine(cx + cw, cy, cx + cw, cy + ch, b.right); }
        }
      };
      if (!opt.flow || y + (rowY[rowY.length - 1]) <= bottomLimit + 100) { await drawRows(0, t.rows || 1, y); return y + rowY[rowY.length - 1]; }
      // 쪽을 넘는 표: 행 단위로 끊는다
      let r = 0;
      while (r < (t.rows || 1)) {
        let r1 = r;
        while (r1 < t.rows && pageTop + rowY[r1 + 1] - rowY[r] <= bottomLimit) r1++;
        if (r1 === r) r1 = r + 1;
        await drawRows(r, r1, pageTop);
        const endY = pageTop + rowY[r1] - rowY[r];
        r = r1;
        if (r < t.rows) { newPage(section); pageTop = cur.bodyY; opt.advanced = true; } else return endY;
      }
      void rowStart;
      return pageTop;
    };

    // ---- 본문 흐름
    // 한글이 계산해 둔 줄 위치(vertpos)를 따르되, 앞 문단을 여기서 다시 나눴으면 그만큼 밀거나 당긴다.
    // vertpos가 줄어들면 한글이 쪽을 넘긴 곳이다.
    for (const section of doc.sections) {
      newPage(section);
      let prevCachedY = null, prevCachedBottom = 0, drawBottom = 0, skipReset = false;
      const ctx = { objects: [] };
      const flushPage = async () => { await drawObjects(ctx, { x: cur.bodyX, y: cur.bodyY, w: cur.bodyW }, section); };
      const turn = async () => { await flushPage(); newPage(section); drawBottom = 0; };
      for (const para of section.paras) {
        const ps = psOf(para.ps);
        const valid = linesValid(para, section);
        const prefix = headingText(ps, section);
        const stale = valid ? null : para.lines[para.lines.length - 1] || null;
        let lines = para.lines;
        if (!valid) {
          lines = para.lines = layoutPara(para, cur.bodyW, 0, null);
          for (const l of lines) l.own = true;
          if (para.pageBreak && drawBottom > 0) await turn();
        }
        ctx.paraTop = cur.bodyY + drawBottom;
        for (let k = 0; k < lines.length; k++) {
          const L = lines[k];
          let y;
          if (L.own) y = k === 0 ? drawBottom + (drawBottom > 0 ? ps.prev : 0) : drawBottom;
          else if (prevCachedY != null && L.y < prevCachedY - 1) {
            if (skipReset) { skipReset = false; y = Math.max(L.y, drawBottom); }
            else { await turn(); y = L.y; }
          } else if (prevCachedY == null) y = Math.max(L.y, drawBottom);
          else y = drawBottom + (L.y - prevCachedBottom);
          if (y + L.h > cur.bodyH + 300 && y > 0) { await turn(); y = 0; }
          if (k === 0) ctx.paraTop = cur.bodyY + (L.own ? y - (drawBottom > 0 ? ps.prev : 0) : Math.min(y, drawBottom));
          const L2 = Object.assign({}, L, { y });
          const before = ctx.objects.length;
          await drawLine1(para, k, L2, cur.bodyX, cur.bodyY, k === 0 ? prefix : null, section, ctx);
          drawBottom = y + L.h + L.sp;
          if (!L.own) { prevCachedY = L.y; prevCachedBottom = L.y + L.h + L.sp; }
          // 글 속 표가 쪽을 넘으면 다음 쪽에 이어 그린다
          for (let q = before; q < ctx.objects.length; q++) {
            const ob = ctx.objects[q];
            if (!(ob.inline && ob.o.type === "tbl")) continue;
            ctx.objects.splice(q, 1); q--;
            const pagesBefore = pages.length;
            const endY = await drawTable(ob.o, ob.x, ob.y, section, { flow: true });
            if (pages.length > pagesBefore) { skipReset = true; drawBottom = endY - cur.bodyY + ob.o.out[3] + L.sp; }
          }
          // 각주는 그 쪽 아래에
          const end = k + 1 < lines.length ? lines[k + 1].pos : para.text.length;
          for (let i = L.pos; i < end; i++) { const t = para.text[i]; if (t && typeof t === "object" && t.type === "foot") pages[pages.length - 1].notes.push(t); }
        }
        drawBottom += ps.next;
        if (valid) prevCachedBottom += ps.next;
        else if (stale) { prevCachedY = stale.y; prevCachedBottom = stale.y + stale.h + stale.sp + ps.next; }
      }
      await flushPage();
    }

    // ---- 각주·머리말·꼬리말·쪽 번호
    for (const pg of pages) {
      page = pg.page; pageH = pt(pg.section.page.h);
      const s = pg.section, P = s.page;
      const bodyX = P.left + P.gutter, bodyW = P.w - P.left - P.right - P.gutter;
      if (pg.notes.length) {
        const np = s.notePr || { between: 283, below: 567, above: 850, lineLen: -1, suffix: ")" };
        const heights = pg.notes.map((n) => blockHeight(n.paras, s, bodyW));
        const total = heights.reduce((a, b) => a + b, 0) + np.between * (pg.notes.length - 1);
        let y = P.h - P.bottom - P.footer - total;
        const lineY = y - np.below;
        const len = np.lineLen > 0 ? np.lineLen : np.lineLen === -1 ? bodyW / 3 : 5000;
        page.drawLine({ start: { x: pt(bodyX), y: Y(lineY) }, end: { x: pt(bodyX + Math.min(len, bodyW)), y: Y(lineY) }, thickness: 0.35, color: rgb(0, 0, 0) });
        for (let k = 0; k < pg.notes.length; k++) {
          s._curNote = pg.notes[k].no;
          await drawBlock(pg.notes[k].paras, bodyX, y, bodyW, s);
          y += heights[k] + np.between;
        }
        s._curNote = null;
      }
      const pick = (lists) => { const odd = pg.no % 2 === 1; return lists.find((l) => l.type === (odd ? "ODD" : "EVEN")) || lists.find((l) => l.type === "BOTH"); };
      const hd = pick(s.headers), ft = pick(s.footers);
      if (hd) await drawBlock(hd.paras, bodyX, P.top, bodyW, s);
      if (ft) await drawBlock(ft.paras, bodyX, P.h - P.bottom - P.footer, bodyW, s);
      if (s.pageNum && s.pageNum.pos !== "NONE") {
        const label = (s.pageNum.side ? s.pageNum.side + " " : "") + fmtNum(pg.no, s.pageNum.fmt) + (s.pageNum.side ? " " + s.pageNum.side : "");
        const f = fonts.g || fonts.s || anyFont;
        const size = 10;
        let w = 0; for (const ch of label) w += advance(f, ch) * size;
        const pos = s.pageNum.pos;
        const top = /TOP/.test(pos);
        const xL = pt(bodyX), xR = pt(bodyX + bodyW);
        const px = /LEFT/.test(pos) || (/OUTSIDE/.test(pos) && pg.no % 2 === 0) || (/INSIDE/.test(pos) && pg.no % 2 === 1) ? xL : /RIGHT/.test(pos) || /OUTSIDE|INSIDE/.test(pos) ? xR - w : (xL + xR - w) / 2;
        const py = top ? Y(P.top + P.header / 2) - size * 0.35 : Y(P.h - P.bottom - P.footer / 2) - size * 0.35;
        try { page.drawText(label, { x: px, y: py, size, font: f.pdf, color: rgb(0, 0, 0) }); } catch { /* 글꼴 없음 */ }
      }
    }
    if (!pages.length) newPage(doc.sections[0] || { page: { w: 59528, h: 84186, left: 8504, right: 8504, top: 5668, bottom: 4252, header: 4252, footer: 4252, gutter: 0 } });
    return pdf.save({ useObjectStreams: true });
  }

  /** 한글 문서 바이트 → PDF 바이트 */
  async function toPDF(bytes, ext, opts) {
    bytes = u8(bytes);
    const kind = String(ext || "").toLowerCase().replace(/^\./, "");
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    const doc = kind === "hwpx" || isZip ? await parseHwpx(bytes, opts.inflate) : await parseHwp(bytes, opts.inflate);
    return render(doc, opts);
  }

  return { toPDF, parseHwpx, parseHwp, isHangulName, readZip, KINDS };
});
