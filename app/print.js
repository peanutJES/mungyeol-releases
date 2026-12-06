// 문결 인쇄·미리 보기 — 한글 2024처럼 기본·확장·워터마크 탭이 있는 인쇄 대화 상자와, 실제로 찍힐 쪽을 그대로 보여 주는 미리 보기.
// 쪽 크기·여백·머리말·꼬리말·쪽 번호는 CSS @page 여백 상자(<style id="mg-page-css">)로 문서에 늘 넣어 둔다.
// 그래서 프린터 인쇄(webContents.print)와 PDF(printToPDF)가 같은 쪽을 만들고, 미리 보기는 그 PDF를 pdf.js로 그린다.
(function () {
  "use strict";
  const MG = window.MG;
  if (!MG) return;
  const { host, esc, icon, doc, ui, editor } = MG;

  const PX_PER_PT = 96 / 72;
  const BORDER_PAD = { thin: 0.265, double: 0.882, thick: 0.706 };
  // 인쇄 용지(mm, 세로 기준). Electron이 이름으로 아는 용지는 이름으로, 나머지는 마이크로미터로 넘긴다
  const SHEETS = { A3: [297, 420], A4: [210, 297], A5: [148, 210], B4: [257, 364], B5: [182, 257], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
  const NAMED = ["A3", "A4", "A5", "Letter", "Legal"];
  const ZOOMS = [10, 25, 33, 50, 67, 75, 85, 100, 125, 150, 200, 250, 300, 400];
  const RASTER_DPI = 300;
  const NUP_GRIDS = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] };
  const NUP_MARGIN = 6, NUP_GUTTER = 4;

  // 이 기능에만 쓰는 그림(문결 아이콘과 같은 24칸·선 1.6)
  const X = {
    pagePrev: '<rect x="9.5" y="3.5" width="11" height="17" rx="1.5"/><path d="M13 12H3.5M6.5 9 3.5 12l3 3"/>',
    pageNext: '<rect x="3.5" y="3.5" width="11" height="17" rx="1.5"/><path d="M11 12h9.5M17.5 9l3 3-3 3"/>',
    printPick: '<path d="M7 8V4h10v4"/><rect x="3.5" y="8" width="17" height="8.5" rx="2"/><path d="M7 14h5"/><path d="m13.5 18.5 2 2 4.5-5"/>',
    color: '<circle cx="9" cy="9.5" r="4.8"/><circle cx="15" cy="9.5" r="4.8"/><circle cx="12" cy="14.8" r="4.8"/>',
    gray: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 7a3 3 0 0 1 3-3h5v16H7a3 3 0 0 1-3-3z" fill="currentColor" stroke="none" opacity=".55"/>',
    lightGray: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 7a3 3 0 0 1 3-3h5v16H7a3 3 0 0 1-3-3z" fill="currentColor" stroke="none" opacity=".2"/>',
    marginView: '<rect x="4.5" y="3" width="15" height="18" rx="1.5"/><rect x="8" y="6.5" width="8" height="11" rx=".5" stroke-dasharray="1.6 1.6"/>',
    pages: '<rect x="3.5" y="4" width="7" height="7" rx="1.2"/><rect x="13.5" y="4" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/>',
    hand: '<path d="M8.5 12.5V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11.5 10.5V4.8a1.5 1.5 0 0 1 3 0v5.7"/><path d="M14.5 10.5V6.3a1.5 1.5 0 0 1 3 0v6"/><path d="M17.5 10a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-1.3a6 6 0 0 1-4.7-2.3l-3.2-4a1.6 1.6 0 0 1 2.4-2.1l1.8 1.9"/>',
    editPage: '<path d="M13 3.5H6A1.5 1.5 0 0 0 4.5 5v14A1.5 1.5 0 0 0 6 20.5h4.5"/><path d="M13 3.5l4.5 4.5v2"/><path d="m14 20.5.5-3 5.6-5.6a1.7 1.7 0 0 1 2.4 2.4l-5.6 5.6z"/>',
    onePage: '<rect x="7" y="3.5" width="10" height="17" rx="1.5"/>',
    twoPages: '<rect x="2.5" y="5" width="8.5" height="14" rx="1.3"/><rect x="13" y="5" width="8.5" height="14" rx="1.3"/>',
    fax: '<rect x="3.5" y="9" width="17" height="11" rx="2"/><path d="M7 9V3.5h7l3 3V9"/><path d="M7 13h4M7 16h4M14.5 13h2M14.5 16h2"/>',
    note: '<rect x="4.5" y="3.5" width="15" height="17" rx="2"/><path d="M8 3.5v17M11 8h5.5M11 11.5h5.5"/>',
  };
  const ic = (n, cls = "") => (X[n] ? `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${X[n]}</svg>` : icon(n, cls));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const sheetEl = () => document.getElementById("sheet");
  const pageSizeMM = () => MG.pageSize();
  const docPaper = () => doc.settings.paper || "A4";
  const docPaperLabel = () => {
    if (docPaper() !== "custom") return docPaper();
    const { width, height } = doc.settings.paperDimensions;
    return `${Math.round(width * 100) / 100} × ${Math.round(height * 100) / 100}mm`;
  };

  // ================================================================ 쪽 CSS(@page 여백 상자)
  const NUM = { plain: "counter(page)", dash: '"- " counter(page) " -"', page: 'counter(page) "쪽"', total: 'counter(page) " / " counter(pages)' };
  const cssStr = (t) => `"${String(t).replace(/[\\"]/g, "\\$&").replace(/[\r\n\t]+/g, " ")}"`;
  const mmv = (v) => `${Math.round(v * 100) / 100}mm`;
  function uiFont() { return getComputedStyle(document.documentElement).getPropertyValue("--ui").trim() || "sans-serif"; }
  function pageCSS(o = {}) {
    const s = doc.settings, m = s.margins;
    const { w, h } = pageSizeMM();
    const border = o.noBorder ? "none" : s.border;
    const pd = BORDER_PAD[border];
    // 쪽 테두리가 있으면 본문 상자가 테두리 + 안쪽 간격(세로 4mm·가로 5mm)을 그리므로 여백을 그만큼 줄여 글 폭을 화면과 같게 둔다
    const pad = (v) => (pd != null ? v + pd : 0);
    const mt = Math.max(2, m.top + m.header - pad(4)), mb = Math.max(2, m.bottom + m.footer - pad(4));
    const ml = Math.max(2, m.left - pad(5)), mr = Math.max(2, m.right - pad(5));
    const pos = MG.NUMBER_POS[s.numberPos] || MG.NUMBER_POS["bottom-center"];
    const showNum = s.pageNumbers && !o.noNumbers;
    const top = showNum && !!pos.top;
    const num = showNum ? NUM[s.numberFormat] || NUM.plain : "";
    const hText = o.noHeaderFooter ? "" : s.headerText, fText = o.noHeaderFooter ? "" : s.footerText;
    const join = (t, n) => [t ? cssStr(t) : "", t && n ? '"  ·  "' : "", n].filter(Boolean).join(" ");
    const head = join(hText, top ? num : ""), foot = join(fText, top ? "" : num);
    const side = (al) => (al === "left" ? "left" : al === "right" ? "right" : "center");
    const font = uiFont();
    // 화면의 머리말(위 여백 끝에서 시작)·꼬리말(아래 여백 끝에 붙음)과 같은 자리에 둔다
    const box = (edge, content, al, offset, room) => (content
      ? `@${edge}-${side(al)} { content: ${content}; font: 8.5pt/1.3 ${font}; color: #86868b; text-align: ${side(al)}; vertical-align: ${edge === "top" ? "top" : "bottom"}; padding-${edge}: ${mmv(clamp(offset, 0, Math.max(0, room - 4)))}; padding-left: ${mmv(pad(5))}; padding-right: ${mmv(pad(5))}; white-space: nowrap; }`
      : "");
    // 쪽 전체(여백 포함) 바탕은 @page가 칠한다. 화면 바탕색(#f5f5f7)이 인쇄 여백에 번지지 않게 뿌리 바탕은 비운다
    const bg = !o.noBorder && s.pageColor ? s.pageColor : "#ffffff";
    // 쪽 보기 그대로 찍기(notes.js beginPrint): 종이(머리말·꼬리말·쪽 번호·각주)를 쪽마다 화면에서 그려 두므로 @page는 크기만 정하고 여백은 0
    if (window.MGNotes) return `@page { size: ${mmv(w)} ${mmv(h)}; margin: 0; background: ${bg}; }
@media print { html, body { background: transparent !important; } dialog.sheet, .pv { display: none !important; } }`;
    return `@page { size: ${mmv(w)} ${mmv(h)}; margin: ${mmv(mt)} ${mmv(mr)} ${mmv(mb)} ${mmv(ml)}; background: ${bg};
  ${box("top", head, top ? pos.align : "center", m.top, mt)}
  ${box("bottom", foot, !top && showNum ? pos.align : "center", m.bottom, mb)}
}
@media print { html, body { background: transparent !important; } dialog.sheet, .pv { display: none !important; } }`;
  }
  // 확장 탭의 ‘인쇄할 것’과 절약 인쇄
  function optionsCSS(o = {}) {
    const r = [];
    if (o.noImages) r.push(".editor img, .editor svg, .editor figure, .editor canvas, .editor .inline-shape, .editor .mg-chart, .editor [data-chart], .ps-rich img { visibility: hidden !important; }");
    if (o.noBorder) r.push(".paper .editor { border: 0 !important; padding: 0 !important; } .paper { background: #fff !important; } .ps-sheet::before { display: none !important; } .ps-sheet { background: #fff !important; }");
    if (o.noPageBorder) r.push(".paper .editor { border-color: transparent !important; } .ps-sheet::before { display: none !important; }");
    if (o.noWatermark) r.push(".page-watermark { display: none !important; }");
    // 쪽마다 그린 종이의 머리말·꼬리말 글과 쪽 번호(notes.js가 쪽 보기를 그대로 찍을 때)
    if (o.noHeaderFooter) r.push(".ps-text, .ps-sep { display: none !important; }");
    if (o.noNumbers) r.push(".ps-num, .ps-inline-num, .ps-sep { display: none !important; }");
    if (o.track === "final") r.push(".editor del.trk-del { display: none !important; } .editor ins.trk-ins { color: inherit !important; background: none !important; text-decoration: none !important; }");
    if (o.track === "markup") r.push("body.trk-final .editor del.trk-del { display: inline !important; color: #b0001a !important; text-decoration: line-through !important; } body.trk-final .editor ins.trk-ins { color: #0058b9 !important; text-decoration: underline !important; }");
    if (o.tone === "light") r.push(".paper { opacity: 0.5 !important; }");
    return r.length ? `@media print {\n${r.join("\n")}\n}` : "";
  }
  let pageStyle = null, optStyle = null, override = null;
  function syncPageCSS() {
    if (!pageStyle) { pageStyle = document.createElement("style"); pageStyle.id = "mg-page-css"; document.head.append(pageStyle); }
    pageStyle.textContent = pageCSS(override || {});
  }
  let lock = Promise.resolve();
  function serial(fn) { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; }
  let commentsTurn = doc.turn;
  function syncCommentOption() {
    if (commentsTurn !== doc.turn) { commentsTurn = doc.turn; po.incComments = false; }
  }
  function commentAppendix(pages) {
    const entries = window.MGComments?.printEntries(pages) || [];
    if (!entries.length) return null;
    const section = document.createElement("section");
    section.className = "pd-comment-pages";
    section.innerHTML = `<h1>메모</h1>` + entries.map(entry => `<article>
      <h2>메모 ${entry.number}${entry.author ? " · " + esc(entry.author) : ""}</h2>
      ${entry.quote ? `<blockquote>${esc(entry.quote)}</blockquote>` : ""}
      <p>${esc(entry.text)}</p>
      ${entry.replies.map(reply => `<div class="pd-comment-reply"><strong>답글${reply.author ? " · " + esc(reply.author) : ""}</strong><p>${esc(reply.text)}</p></div>`).join("")}
    </article>`).join("");
    return section;
  }
  async function beginDocumentPrint(includeComments, pages) {
    syncCommentOption();
    const end = await window.MGNotes?.beginPrint?.();
    const appendix = (includeComments ?? po.incComments) ? commentAppendix(pages) : null;
    if (appendix) document.getElementById("paper").after(appendix);
    return () => { appendix?.remove(); end?.(); };
  }
  async function androidCommentChoice() {
    syncCommentOption();
    if (!editor.querySelector('sup.inline-note[data-note-kind="comment"]')) return true;
    return new Promise(resolve => MG.openSheet({
      html: `<div class="sheet-body"><h2>인쇄 기본 설정</h2>${commentOption()}</div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">인쇄</button></div>`,
      onCancel: () => resolve(false),
      onSubmit: async data => { po.incComments = data.has("incComments"); await MG.closeSheet(); resolve(true); return true; },
    }));
  }
  async function withPrintCSS(o, fn) {
    // 인쇄·PDF·미리 보기는 화면 쪽 보기(쪽마다 종이·각주)를 그대로 찍는다 → 쪽 보기를 잠깐 켜고 각주 자리를 짠 뒤 찍는다
    const endPrint = await beginDocumentPrint(!!o.includeComments, o.commentPages);
    override = o; syncPageCSS();
    if (!optStyle) { optStyle = document.createElement("style"); optStyle.id = "mg-print-opts"; }
    optStyle.textContent = optionsCSS(o);
    document.head.append(optStyle);
    try { return await fn(); } finally { override = null; optStyle.textContent = ""; syncPageCSS(); endPrint?.(); }
  }

  // 워터마크 모양(크기·기울기·투명도·색)은 문서 설정 watermarkStyle에 담는다
  const WM_DEFAULT = { size: 64, angle: -28, opacity: 6, color: "#000000" };
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };
  function applyWatermarkStyle() {
    const el = document.getElementById("page-watermark");
    if (!el) return;
    const ws = doc.settings.watermarkStyle;
    if (!ws) { el.style.removeProperty("font-size"); el.style.removeProperty("transform"); el.style.removeProperty("color"); return; }
    el.style.fontSize = `${ws.size}pt`;
    el.style.transform = `rotate(${ws.angle}deg)`;
    el.style.color = rgba(ws.color, ws.opacity / 100);
  }

  // ================================================================ 지금 쪽·고른 쪽(화면의 쪽 경계선으로 센다)
  function rectOf(r, end) {
    const rs = r.getClientRects();
    const x = end ? rs[rs.length - 1] : rs[0];
    if (x && (x.width || x.height)) return MG.scaledEditorRect(x);
    const n = end ? r.endContainer : r.startContainer;
    const el = n.nodeType === 1 ? n : n.parentElement;
    return el ? MG.documentRect(el) : null;
  }
  function caretInfo() {
    const r = MG.activeRange() || ui.lastRange;
    if (!r || !editor.contains(r.startContainer)) return { current: 1, sel: null };
    const a = rectOf(r, false), b = rectOf(r, true);
    const at = (rect, y) => MG.pageAtPoint(rect.left + 1, y);
    const current = a ? at(a, a.top + a.height / 2) : 1;
    const sel = !r.collapsed && a && b ? [at(a, a.top + 1), Math.max(at(a, a.top + 1), at(b, b.bottom - 1))] : null;
    return { current, sel };
  }

  // ================================================================ PDF와 pdf.js
  let pdfjs = null;
  async function pdfLib() {
    if (!pdfjs) {
      pdfjs = await import("./vendor/pdfjs/pdf.min.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", document.baseURI).href;
    }
    return pdfjs;
  }
  // 인쇄와 똑같은 PDF(같은 CSS @page)를 만든다
  function makePDF(o = {}, pageRanges) {
    return serial(() => withPrintCSS(o, async () => {
      await nextFrame();
      const bytes = await host.print.pdf(pageRanges ? {pageRanges} : undefined);
      return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    }));
  }
  async function openPDF(bytes) {
    const lib = await pdfLib();
    return lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
  }
  // pdf.js 6은 문서 대신 불러오기 작업(loadingTask)을 닫는다
  function closePDF(pdf) {
    if (!pdf) return;
    try { (pdf.loadingTask?.destroy || pdf.destroy || pdf.cleanup)?.call(pdf.loadingTask?.destroy ? pdf.loadingTask : pdf); } catch { /* 이미 닫힘 */ }
  }
  async function pageImage(pdf, n, width) {
    const pg = await pdf.getPage(n);
    const v1 = pg.getViewport({ scale: 1 });
    const vp = pg.getViewport({ scale: (width * (window.devicePixelRatio || 1)) / v1.width });
    const c = document.createElement("canvas");
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await pg.render({ canvasContext: c.getContext("2d", { alpha: false }), viewport: vp }).promise;
    return c.toDataURL("image/png");
  }

  // ================================================================ 인쇄 설정
  const PREF_KEY = "mg.print";
  const PO_DEFAULT = {
    printer: null, toFile: false, range: "all", custom: "", copies: 1, collate: true,
    method: "basic", basicFit: "auto", tile: 2, overlap: 5, nup: 2, cutOn: false, cutEvery: 10, reverse: false,
    saveOn: false, tone: "gray", paper: "doc",
    incHeaderFooter: true, incNumbers: true, incImages: true, incBorder: true, incWatermark: true, incTrack: true, incComments: false,
    duplex: "simplex", scale: 100, dpi: 0, tab: "basic",
  };
  const po = { ...PO_DEFAULT };
  try { Object.assign(po, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch { /* 처음 */ }
  const DUPLEX_LABELS = { simplex:"단면", longEdge:"긴 쪽 넘김", shortEdge:"짧은 쪽 넘김" };
  if (!Object.hasOwn(DUPLEX_LABELS, po.duplex)) po.duplex = PO_DEFAULT.duplex;
  function isPdfOutput(p = po) {
    return p.toFile || (host.platform === "win" && ["basic", "nup"].includes(p.method) && /^Microsoft Print to PDF$/i.test(p.printer));
  }
  function savePrefs() {
    const { range, custom, copies, toFile, incTrack, incComments, tab, ...keep } = po;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(keep)); } catch { /* 저장 못 해도 인쇄는 된다 */ }
  }
  function renderOpts(p = po, forPreview = false) {
    syncCommentOption();
    return {
      includeComments: p.incComments === true,
      noHeaderFooter: !p.incHeaderFooter, noNumbers: !p.incNumbers, noImages: !p.incImages, noBorder: !p.incBorder, noWatermark: !p.incWatermark,
      noPageBorder: p.method === "nup",
      track: p.incTrack ? "markup" : "final", tone: forPreview || p.method === "nup" || !p.saveOn ? "color" : p.tone,
    };
  }
  const toneOf = (p = po) => (p.saveOn ? p.tone : "color");

  // ---------- 쪽 범위
  const span = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  function parsePages(text, total) {
    const t = String(text || "").replace(/\s+/g, "").replace(/[~–—]/g, "-");
    if (!t) throw new Error("인쇄할 쪽을 적어 주세요. 예) 1,3,5-7");
    const out = new Set();
    for (const tok of t.split(/[,，;]/).filter(Boolean)) {
      const m = tok.match(/^(\d+)(?:-(\d*))?$/);
      if (!m) throw new Error(`‘${tok}’는 쪽 번호로 읽을 수 없어요. 예) 1,3,5-7`);
      const a = Number(m[1]), b = m[2] === undefined ? a : m[2] === "" ? total : Number(m[2]);
      if (a < 1 || b < a) throw new Error(`‘${tok}’는 쪽 범위가 맞지 않아요.`);
      if (a > total) throw new Error(`이 문서는 ${total}쪽까지 있어요(‘${tok}’).`);
      for (const p of span(a, Math.min(b, total))) out.add(p);
    }
    return [...out].sort((x, y) => x - y);
  }
  function resolvePages(p, total, ctx) {
    const cur = clamp(ctx.current || 1, 1, total);
    switch (p.range) {
      case "current": return [cur];
      case "toCurrent": return span(1, cur);
      case "fromCurrent": return span(cur, total);
      case "selection": return ctx.sel ? span(clamp(ctx.sel[0], 1, total), clamp(ctx.sel[1], 1, total)) : span(1, total);
      case "custom": return parsePages(p.custom, total);
      default: return span(1, total);
    }
  }
  function toRanges(pages) {
    const out = [];
    for (const p of [...new Set(pages)].sort((a, b) => a - b)) {
      const last = out[out.length - 1];
      if (last && last.to === p - 2) last.to = p - 1; else out.push({ from: p - 1, to: p - 1 });
    }
    return out;
  }
  const rangesText = (pages) => toRanges(pages).map((r) => (r.from === r.to ? `${r.from + 1}` : `${r.from + 1}-${r.to + 1}`)).join(",");
  const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

  // ---------- 용지
  function sheetName(p = po) {
    if (p.method === "basic" && p.basicFit === "auto") return docPaper();
    return p.paper === "doc" ? docPaper() : p.paper;
  }
  function sheetMM(p = po) {
    const name = sheetName(p);
    if (name === "custom" || name === "printer" || !SHEETS[name]) {
      const source = doc.settings.paperDimensions;
      return source ? [source.width, source.height] : SHEETS[docPaper()] || SHEETS.A4;
    }
    return SHEETS[name];
  }
  function jobPageSize(p = po) {
    const name = sheetName(p);
    if (name === "printer") return undefined;
    if (NAMED.includes(name)) return name;
    const [a, b] = sheetMM(p);
    return { width: Math.round(a * 1000), height: Math.round(b * 1000) };
  }
  function jobBase(p = po) {
    const job = { deviceName: p.printer || undefined, color: !p.saveOn, duplexMode: p.duplex, landscape: doc.settings.orientation === "landscape" };
    const ps = jobPageSize(p);
    if (ps) job.pageSize = ps;
    if (p.scale !== 100) job.scaleFactor = p.scale;
    if (p.dpi) job.dpi = p.dpi;
    return job;
  }

  // ---------- 보통 인쇄(벡터): 역순·끊어 찍기는 작업을 나눈다
  function vectorPlan(p, pages) {
    const base = jobBase(p);
    let groups;
    if (p.reverse) groups = chunk(pages, 1).reverse();
    else if (p.cutOn && p.cutEvery > 0) groups = chunk(pages, Math.ceil(p.cutEvery));
    else groups = [pages];
    const copies = Math.max(1, p.copies);
    if (groups.length === 1) return [{ ...base, pageRanges: toRanges(groups[0]), copies, collate: p.collate }];
    const jobs = [];
    if (p.collate || copies === 1) { for (let c = 0; c < copies; c++) for (const g of groups) jobs.push({ ...base, pageRanges: toRanges(g), copies: 1, collate: true }); }
    else for (const g of groups) jobs.push({ ...base, pageRanges: toRanges(g), copies, collate: false });
    return jobs;
  }

  // ---------- 나눠 찍기·소책자(그림으로 짜서 찍는다)
  function toneCanvas(c, tone) {
    if (tone === "color") return c;
    const g = document.createElement("canvas");
    g.width = c.width; g.height = c.height;
    const x = g.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, g.width, g.height);
    x.filter = tone === "light" ? "grayscale(1) opacity(0.5)" : "grayscale(1)";
    x.drawImage(c, 0, 0);
    return g;
  }
  const canvasBytes = (c) => new Promise((res, rej) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a)), rej) : rej(new Error("그림을 만들지 못했어요."))), "image/png"));
  function blankSheet(wmm, hmm, dpi) {
    const c = document.createElement("canvas");
    c.width = Math.round((wmm / 25.4) * dpi); c.height = Math.round((hmm / 25.4) * dpi);
    const x = c.getContext("2d", { alpha: false });
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    return c;
  }
  async function renderPageCanvas(pdf, n, scale, offX = 0, offY = 0, into = null) {
    const pg = await pdf.getPage(n);
    const vp = pg.getViewport({ scale, offsetX: offX, offsetY: offY });
    const c = into || Object.assign(document.createElement("canvas"), { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
    await pg.render({ canvasContext: c.getContext("2d", { alpha: false }), viewport: vp, background: "#ffffff" }).promise;
    return c;
  }
  function nupGrid(p) {
    let [cols, rows] = NUP_GRIDS[p.nup] || NUP_GRIDS[2];
    const docSize = pageSizeMM();
    const landscapes = docSize.w > docSize.h;
    const landscapeSheet = cols === rows ? landscapes : !landscapes;
    if (landscapes) [cols, rows] = [rows, cols];
    const [a, b] = sheetMM(p);
    const w = landscapeSheet ? Math.max(a, b) : Math.min(a, b);
    const h = landscapeSheet ? Math.min(a, b) : Math.max(a, b);
    return { cols, rows, w, h };
  }
  function nupGroups(p, pages, grid = nupGrid(p)) {
    const sheets = chunk(pages, grid.cols * grid.rows);
    return p.reverse ? sheets.reverse() : sheets;
  }
  async function nupPlan(pdf, p, pages, limit = Infinity) {
    const grid = nupGrid(p);
    const {cols, rows, w, h} = grid;
    const margin = Math.min(NUP_MARGIN, w / 12, h / 12);
    const gap = Math.min(NUP_GUTTER, w / (4 * cols), h / (4 * rows));
    const cellW = (w - 2 * margin - (cols - 1) * gap) / cols;
    const cellH = (h - 2 * margin - (rows - 1) * gap) / rows;
    const fit = clamp(Number(p.scale) || 100, 10, 100) / 100;
    const sheets = [];
    for (const group of nupGroups(p, pages, grid).slice(0, limit)) {
      const placements = [];
      for (const [index, page] of group.entries()) {
        const source = await pdf.getPage(page);
        const vp = source.getViewport({ scale: 1 });
        const factor = Math.min(cellW / vp.width, cellH / vp.height) * fit;
        const width = vp.width * factor, height = vp.height * factor;
        const x = margin + (index % cols) * (cellW + gap) + (cellW - width) / 2;
        const y = margin + Math.floor(index / cols) * (cellH + gap) + (cellH - height) / 2;
        placements.push({ page, x, y, width, height });
      }
      sheets.push(placements);
    }
    return { w, h, sheets };
  }
  async function nupCanvas(pdf, slots, w, h, dpi) {
    const sheet = blankSheet(w, h, dpi);
    const x = sheet.getContext("2d");
    const dx = sheet.width / w, dy = sheet.height / h;
    for (const slot of slots) {
      const pg = await pdf.getPage(slot.page);
      const {width} = pg.getViewport({ scale: 1 });
      const part = await renderPageCanvas(pdf, slot.page, slot.width * dx / width);
      x.drawImage(part, slot.x * dx, slot.y * dy, slot.width * dx, slot.height * dy);
    }
    return sheet;
  }
  async function printNupSheets(pdf, plan, p, job) {
    const {w, h, sheets} = plan;
    const cap = Math.floor(25.4 * Math.sqrt(24e6 / (w * h)));
    const dpi = Math.min(p.dpi || (sheets.length > 60 ? 200 : RASTER_DPI), cap);
    const unit = (NUP_GRIDS[p.nup] || NUP_GRIDS[2]).reduce((a, b) => a * b);
    const groups = p.cutOn && p.cutEvery > 0 ? chunk(sheets, Math.ceil(p.cutEvery / unit)) : [sheets];
    const collect = groups.length > 1 && p.collate;
    const queue = collect ? Array.from({ length: job.copies }, () => groups).flat() : groups;
    const planned = [];
    let total = 0;
    for (const group of queue) {
      const out = [];
      for (const slots of group) {
        const sheet = await nupCanvas(pdf, slots, w, h, dpi);
        out.push(await canvasBytes(toneCanvas(sheet, toneOf(p))));
      }
      const result = await host.print.raster({ kind: "nup", sheets: out, w, h, job: { ...job, copies: collect ? 1 : job.copies } });
      if (!result?.ok || queue.length === 1) return result;
      if (result.shot) planned.push(result.planned);
      total += out.length;
    }
    return planned.length ? { ok: true, shot: true, planned } : { ok: true, sheets: total };
  }
  // 소책자: 쪽 수를 4의 배수로 채우고, 가로 낱장 한 면에 두 쪽씩(앞면 끝·처음, 뒷면 둘째·끝에서 둘째…) 놓는다
  function bookletOrder(pages) {
    const n = Math.ceil(pages.length / 4) * 4;
    const seq = [...pages, ...Array(n - pages.length).fill(0)];
    const out = [];
    for (let i = 0; i < n / 4; i++) { out.push([seq[n - 1 - 2 * i], seq[2 * i]]); out.push([seq[2 * i + 1], seq[n - 2 - 2 * i]]); }
    return out;
  }
  async function bookletSheets(pdf, pages, p, onStep) {
    const [a, b] = sheetMM(p);
    const W = Math.max(a, b), H = Math.min(a, b);
    const order = bookletOrder(pages);
    const dpi = order.length > 60 ? 200 : RASTER_DPI;
    const out = [];
    for (const [i, pair] of order.entries()) {
      onStep?.(i + 1, order.length);
      const sheet = blankSheet(W, H, dpi);
      const x = sheet.getContext("2d");
      for (const [k, n] of pair.entries()) {
        if (!n) continue;
        const pg = await pdf.getPage(n);
        const [x0, y0, x1, y1] = pg.view;
        const pw = ((x1 - x0) / 72) * 25.4, ph = ((y1 - y0) / 72) * 25.4;
        const s = Math.min(W / 2 / pw, H / ph);
        const c = await renderPageCanvas(pdf, n, (s * dpi) / 72);
        const dx = (k * (W / 2) + (W / 2 - pw * s) / 2) / 25.4 * dpi, dy = ((H - ph * s) / 2) / 25.4 * dpi;
        x.drawImage(c, Math.round(dx), Math.round(dy));
      }
      out.push(await canvasBytes(toneCanvas(sheet, toneOf(p))));
    }
    return { sheets: out, w: W, h: H };
  }
  // 나눠 찍기: 한 쪽을 k×k장으로 키워 나눠 찍는다(이웃 장과 겹침 mm만큼 겹친다)
  async function tileSheets(pdf, pages, p, onStep) {
    const { w, h } = pageSizeMM();
    const k = clamp(p.tile, 2, 4), o = clamp(p.overlap, 0, Math.min(w, h) / 4);
    const s = Math.min(((k - 1) * (w - o) + w) / w, ((k - 1) * (h - o) + h) / h);
    const total = pages.length * k * k;
    const dpi = total > 60 ? 200 : RASTER_DPI;
    const out = [];
    let step = 0;
    const list = p.reverse ? [...pages].reverse() : pages;
    for (const n of list) {
      for (let r = 0; r < k; r++) for (let c = 0; c < k; c++) {
        onStep?.(++step, total);
        const sheet = blankSheet(w, h, dpi);
        await renderPageCanvas(pdf, n, (s * dpi) / 72, (-c * (w - o) / 25.4) * dpi, (-r * (h - o) / 25.4) * dpi, sheet);
        out.push(await canvasBytes(toneCanvas(sheet, toneOf(p))));
      }
    }
    return { sheets: out, w, h };
  }

  // ---------- 실제로 찍기
  let lastResult = null;
  async function preparePages(p, ctx, preview = false) {
    const o = renderOpts(p, preview);
    let bodyTotal = 0;
    if (o.includeComments && p.range !== "all" && editor.querySelector('sup.inline-note[data-note-kind="comment"]')) {
      const bodyPDF = await openPDF(await makePDF({...o, includeComments:false}));
      bodyTotal = bodyPDF.numPages;
      closePDF(bodyPDF);
      o.commentPages = resolvePages(p, bodyTotal, ctx);
    }
    const source = await makePDF(o);
    const bytes = p.method === "nup" ? source : null;
    const pdf = await openPDF(bytes ? bytes.slice() : source);
    let pages;
    try { pages = o.commentPages ? o.commentPages.concat(span(bodyTotal + 1, pdf.numPages)) : preview && p.method !== "nup" ? span(1, pdf.numPages) : resolvePages(p, pdf.numPages, ctx); }
    catch (error) { closePDF(pdf); throw error; }
    return {o, pdf, bytes, pages, bodyTotal:bodyTotal || pdf.numPages};
  }
  async function runPrint(p, ctx, known = null) {
    if (!host.print) { await host.doc.print?.(); return; }
    MG.toast("인쇄할 쪽을 준비하고 있어요…");
    const {o, pdf, bytes, pages} = await preparePages(p, ctx);
    try {
      if (!pages.length) throw new Error("인쇄할 쪽이 없어요.");
      let r;
      const nup = p.method === "nup" ? await nupPlan(pdf, p, pages) : null;
      if (isPdfOutput(p)) {
        r = nup ? await host.print.toFile({ title: doc.title, nup: { pdf: bytes, ...nup } })
          : await serial(() => withPrintCSS(o, async () => { await nextFrame(); return host.print.toFile({ title: doc.title, pageRanges: rangesText(pages) }); }));
        lastResult = { kind: "file", pages, result: r, ...(nup ? {sheetCount:nup.sheets.length} : {}) };
        if (r && !r.cancelled) MG.toast(`파일로 인쇄했어요 — ${r.name}`);
        return lastResult;
      }
      const job = { deviceName: p.printer || undefined, color: !p.saveOn, copies: Math.max(1, p.copies), collate: p.collate, duplexMode: p.duplex };
      if (nup) {
        r = await printNupSheets(pdf, nup, p, { ...job, dpi:p.dpi });
        lastResult = { kind: "nup", pages, sheetCount:nup.sheets.length, result: r };
      } else if (p.method === "booklet" || p.method === "tile") {
        const made = p.method === "booklet"
          ? await bookletSheets(pdf, pages, p, (i, n) => (i % 4 === 1 || i === n) && MG.toast(`소책자 낱장을 짜는 중 — ${i}/${n}`))
          : await tileSheets(pdf, pages, p, (i, n) => (i % 4 === 1 || i === n) && MG.toast(`나눠 찍을 낱장을 만드는 중 — ${i}/${n}`));
        if (p.method === "booklet") job.duplexMode = "shortEdge";
        r = await host.print.raster({ kind: p.method, sheets: made.sheets, w: made.w, h: made.h, job });
        lastResult = { kind: p.method, pages, result: r };
      } else {
        const jobs = vectorPlan(p, pages);
        r = await serial(() => withPrintCSS(o, async () => { await nextFrame(); return host.print.run({ jobs }); }));
        lastResult = { kind: "vector", pages, jobs, result: r };
      }
      if (!r?.ok) { MG.toast(r?.error || "인쇄하지 못했어요.", "warn"); return lastResult; }
      const who = p.printer ? ` · ${p.printer}` : "";
      const count = nup ? `${nup.sheets.length}면에 ${pages.length}쪽` : `${pages.length}쪽`;
      MG.toast(r.shot ? `점검: 인쇄 작업 ${(r.planned?.length ?? 1)}개를 만들었어요(보내지 않음).` : `인쇄를 보냈어요 — ${count} × ${p.copies}부${who}`);
      return lastResult;
    } finally { closePDF(pdf); }
  }

  // ================================================================ 인쇄 대화 상자
  const dlg = { total: null, imgs: [], lastImg: null, nupThumb: null, printers: null, ctx: null, gen: 0, wm: null };
  const radio = (name, value, label, extra = "", disabled = false) => `<label class="pd-radio${disabled ? " off" : ""}"><input type="radio" name="${name}" value="${value}"${po[name] === value ? " checked" : ""}${disabled ? " disabled" : ""}><span>${label}</span>${extra}</label>`;
  const check = (name, label, extra = "") => `<label class="pd-check"><input type="checkbox" name="${name}"${po[name] ? " checked" : ""}><span>${label}</span>${extra}</label>`;
  const stepper = (name, value, unit, min, max, step = 1) => `<div class="stepper pd-step"><button type="button" data-step="${name}:${-step}" aria-label="줄이기">${icon("minus")}</button><input name="${name}" inputmode="decimal" value="${value}" data-min="${min}" data-max="${max}" aria-label="${unit}"><span class="unit">${unit}</span><button type="button" data-step="${name}:${step}" aria-label="늘리기">${icon("plus")}</button></div>`;
  const sw = (name, label, sub = "") => `<label class="row"><span class="row-title">${label}${sub ? `<span class="row-sub">${sub}</span>` : ""}</span><span class="switch"><input type="checkbox" name="${name}"${po[name] ? " checked" : ""}><span></span></span></label>`;
  const option = (v, label, cur) => `<option value="${v}"${String(cur) === String(v) ? " selected" : ""}>${label}</option>`;
  const paperOptions = () => [option("doc", `문서 용지와 같게 (${docPaperLabel()})`, po.paper), option("printer", "프린터 설정에 따름", po.paper), ...Object.keys(SHEETS).map((k) => option(k, `${k} (${SHEETS[k][0]}×${SHEETS[k][1]}mm)`, po.paper))].join("");

  function commentOption() {
    return check("incComments", "메모 포함", "<small>인쇄할 쪽의 메모와 답글을 끝에 추가</small>");
  }
  function duplexChoice(tab) {
    return `<div class="pd-duplex-row" data-duplex-row>
      <span class="pd-duplex-label" id="pd-duplex-${tab}">양면 인쇄</span>
      <div class="seg-mini pd-duplex" role="group" aria-labelledby="pd-duplex-${tab}">
        ${Object.entries(DUPLEX_LABELS).map(([value,label]) => `<button type="button" data-duplex="${value}" aria-pressed="${po.duplex === value}">${label}</button>`).join("")}
      </div>
      <small class="pd-duplex-note" data-duplex-note hidden></small>
    </div>`;
  }
  function refreshDuplex(f) {
    const file = isPdfOutput();
    const booklet = po.method === "booklet";
    const note = file ? "PDF에는 양면 인쇄 설정이 적용되지 않습니다." : booklet ? "소책자는 짧은 쪽 넘김으로 인쇄합니다." : "";
    f.querySelectorAll("[data-duplex-note]").forEach(el => { el.textContent = note; el.hidden = !note; });
    f.querySelectorAll("[data-duplex]").forEach(button => {
      button.disabled = file || booklet;
      button.setAttribute("aria-pressed", button.dataset.duplex === (booklet && !file ? "shortEdge" : po.duplex));
    });
  }
  function basicPanel(ctx) {
    const cur = ctx.current;
    const sel = ctx.sel;
    return `
      <div class="pd-block">
        <div class="pd-label">프린터</div>
        <div class="pd-printers" id="pd-printers" role="listbox" aria-label="프린터"><div class="pd-loading"><span class="pd-spin"></span>프린터를 찾는 중…</div></div>
        <div class="pd-status"><span class="pd-dot" id="pd-dot"></span><span id="pd-state">확인하는 중</span><span class="grow"></span>
          ${check("toFile", "파일로 인쇄(PDF)")}
          <button type="button" class="link-button" data-pd="printer-settings">프린터 설정…</button></div>
      </div>
      <div class="pd-cols">
        <div class="pd-col">
          <div class="pd-block"><div class="pd-label">인쇄 범위</div>
            <div class="pd-range">
              ${radio("range", "all", "모두", `<small id="pd-r-all"></small>`)}
              ${radio("range", "current", "현재 쪽", `<small>${cur}쪽</small>`)}
              ${radio("range", "toCurrent", "현재까지", `<small>1–${cur}쪽</small>`)}
              ${radio("range", "fromCurrent", "현재부터", `<small id="pd-r-from">${cur}쪽–끝</small>`)}
              ${radio("range", "selection", "선택한 쪽만", `<small>${sel ? (sel[0] === sel[1] ? `${sel[0]}쪽` : `${sel[0]}–${sel[1]}쪽`) : "고른 글 없음"}</small>`, !sel)}
              <div class="pd-custom">${radio("range", "custom", "일부분")}<input class="input" name="custom" value="${esc(po.custom)}" placeholder="예) 1,3,5-7" spellcheck="false" autocomplete="off"></div>
            </div>
          </div>
          <div class="pd-block">${commentOption()}</div>
          <div class="pd-block"><div class="pd-label">인쇄 방식</div>
            <div class="pd-methods">
              <div class="pd-method">${radio("method", "basic", "기본 인쇄")}<select class="select" name="basicFit">${option("auto", "자동 인쇄 (문서 용지 그대로)", po.basicFit)}${option("fit", "공급 용지에 맞추어", po.basicFit)}</select></div>
              <div class="pd-method">${radio("method", "tile", "나눠 찍기")}<select class="select" name="tile">${[2, 3, 4].map((k) => option(k, `${k}×${k} (${k * k}장)`, po.tile)).join("")}</select><span class="pd-mini">겹침</span>${stepper("overlap", po.overlap, "mm", 0, 30)}</div>
              <div class="pd-method">${radio("method", "nup", "모아 찍기")}<select class="select" name="nup">${[2, 4, 6, 9, 16].map((n) => option(n, `${n}쪽씩`, po.nup)).join("")}</select></div>
              <div class="pd-method">${radio("method", "booklet", "소책자 모양으로 찍기")}<small class="pd-mini">반으로 접어 책처럼 · 양면</small></div>
              ${duplexChoice("basic")}
            </div>
            <div class="pd-extra">
              <div class="pd-xrow">${check("cutOn", "끊어 찍기")}${stepper("cutEvery", po.cutEvery, "쪽마다", 1, 999)}</div>
              <div class="pd-xrow">${check("reverse", "역순 인쇄")}</div>
              <div class="pd-xrow">${check("saveOn", "절약 인쇄")}<select class="select" name="tone">${option("gray", "회색조", po.tone)}${option("light", "연한 회색조", po.tone)}</select></div>
            </div>
          </div>
        </div>
        <div class="pd-col side">
          <div class="pd-block"><div class="pd-label">인쇄 매수</div>
            <div class="pd-copies">${stepper("copies", po.copies, "부", 1, 999)}${check("collate", "한 부씩 인쇄")}</div>
            <div class="pd-stack" id="pd-stack" aria-hidden="true"></div>
          </div>
          <div class="pd-block"><div class="pd-label">찍힐 모양</div>
            <div class="pd-thumb" id="pd-thumb" aria-hidden="true"><div class="pd-thumb-wait"><span class="pd-spin"></span></div></div>
            <p class="pd-thumb-cap" id="pd-thumb-cap"></p>
          </div>
          <div class="pd-block"><div class="pd-label">프린터 용지</div>
            <select class="select pd-wide" name="paper">${paperOptions()}</select>
          </div>
        </div>
      </div>`;
  }
  function morePanel() {
    return `
      <div class="pd-cols">
        <div class="pd-col">
          <div class="pd-block"><div class="pd-label">인쇄할 것</div>
            <div class="group">
              ${sw("incHeaderFooter", "머리말·꼬리말")}
              ${sw("incNumbers", "쪽 번호")}
              ${sw("incImages", "그림·도형·차트", "끄면 자리는 비워 둬요")}
              ${sw("incBorder", "쪽 테두리·배경")}
              ${sw("incWatermark", "워터마크(바탕쪽)")}
              ${sw("incTrack", "변경 추적 표시", "끄면 고친 결과만 찍어요")}
            </div>
          </div>
        </div>
        <div class="pd-col side">
          <div class="pd-block">${duplexChoice("more")}</div>
          <div class="pd-block"><div class="pd-label">확대·축소</div>
            <div class="pd-xrow">${stepper("scale", po.scale, "%", 10, 400, 5)}<div class="chips-row tight">${[50, 75, 100, 125, 150].map((v) => `<button type="button" class="chip" data-scale="${v}">${v}%</button>`).join("")}</div></div>
          </div>
          <div class="pd-block"><div class="pd-label">인쇄 품질</div>
            <select class="select pd-wide" name="dpi">${option(0, "프린터 기본", po.dpi)}${option(300, "보통 (300 dpi)", po.dpi)}${option(600, "고품질 (600 dpi)", po.dpi)}</select>
          </div>
        </div>
      </div>`;
  }
  function wmPanel(w) {
    const colors = ["#000000", "#6e6e73", "#d70015", "#0071e3", "#248a3d", "#a05a00"];
    return `
      <div class="pd-cols">
        <div class="pd-col">
          <div class="pd-block"><div class="pd-label">워터마크</div>
            <div class="seg-mini grow pd-wm-mode">${[["none", "없음"], ["text", "글자 워터마크"]].map(([v, l]) => `<button type="button" data-wm-mode="${v}" aria-pressed="${(w.text ? "text" : "none") === v}">${l}</button>`).join("")}</div>
          </div>
          <div class="pd-wm-fields"${w.text ? "" : " data-off"}>
            <label class="field"><span>글자</span><input class="input" name="wmText" maxlength="40" value="${esc(w.text)}" placeholder="예: 대외비, 초안" autocomplete="off"></label>
            <div class="chips-row">${["초안", "대외비", "검토용", "견본", "COPY", "사본"].map((t) => `<button type="button" class="chip" data-wm-chip="${t}">${t}</button>`).join("")}</div>
            <div class="pd-grid2">
              <label class="field"><span>크기</span>${stepper("wmSize", w.size, "pt", 20, 160, 4)}</label>
              <label class="field"><span>기울기</span>${stepper("wmAngle", w.angle, "°", -90, 90, 1)}</label>
            </div>
            <label class="field"><span>진하기 <output id="pd-wm-op">${w.opacity}%</output></span><input class="pd-range-input" type="range" name="wmOpacity" min="2" max="60" step="1" value="${w.opacity}"></label>
            <div class="field"><span>색</span><div class="swatches">${colors.map((c) => `<button type="button" class="swatch" data-wm-color="${c}" style="background:${c}" aria-pressed="${w.color === c}" aria-label="${c}"></button>`).join("")}<input class="input color pd-color" type="color" name="wmColor" value="${w.color}" aria-label="다른 색"></div></div>
          </div>
        </div>
        <div class="pd-col side">
          <div class="pd-block"><div class="pd-label">미리 보기</div>
            <div class="pd-wm-sheet" id="pd-wm-sheet"><i></i><i></i><i></i><i class="s"></i><i></i><i></i><i class="s"></i><b id="pd-wm-text"></b></div>
            <p class="hint left">문서의 바탕쪽(워터마크)도 함께 바뀌어요. 인쇄·PDF·미리 보기에 모두 들어가요.</p>
          </div>
        </div>
      </div>`;
  }
  const wmDraft = () => { const ws = doc.settings.watermarkStyle || WM_DEFAULT; return { text: doc.settings.watermark || "", ...WM_DEFAULT, ...ws }; };
  function wmChanged(w) {
    const ws = doc.settings.watermarkStyle || WM_DEFAULT;
    return w.text !== (doc.settings.watermark || "") || ["size", "angle", "opacity", "color"].some((k) => w[k] !== (ws[k] ?? WM_DEFAULT[k]));
  }
  function applyWM(w) {
    if (!w || !wmChanged(w)) return false;
    doc.settings.watermark = w.text.trim().slice(0, 40);
    const same = ["size", "angle", "opacity", "color"].every((k) => w[k] === WM_DEFAULT[k]);
    doc.settings.watermarkStyle = same ? null : { size: w.size, angle: w.angle, opacity: w.opacity, color: w.color };
    MG.renderPage();
    MG.commit?.();
    return true;
  }
  function drawWMPreview(f, w) {
    const t = f.querySelector("#pd-wm-text");
    if (!t) return;
    t.textContent = w.text || "";
    t.style.fontSize = `${(w.size * 0.2).toFixed(1)}pt`;
    t.style.transform = `translate(-50%, -50%) rotate(${w.angle}deg)`;
    t.style.color = rgba(w.color, Math.min(1, (w.opacity / 100) * 1.6));
    const op = f.querySelector("#pd-wm-op");
    if (op) op.textContent = `${w.opacity}%`;
    const fields = f.querySelector(".pd-wm-fields");
    if (fields) fields.toggleAttribute("data-off", !w.text);
    f.querySelectorAll("[data-wm-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.wmMode === (w.text ? "text" : "none")));
    f.querySelectorAll("[data-wm-color]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.wmColor === w.color));
  }
  function wireWM(f, w) {
    let lastText = w.text || "초안";
    const set = (k, v) => { w[k] = v; drawWMPreview(f, w); };
    f.addEventListener("input", (e) => {
      const t = e.target;
      if (t.name === "wmText") { set("text", t.value); if (t.value) lastText = t.value; }
      else if (t.name === "wmOpacity") set("opacity", Number(t.value));
      else if (t.name === "wmColor") set("color", t.value);
      else if (t.name === "wmSize" || t.name === "wmAngle") { const n = Number(t.value); if (Number.isFinite(n)) set(t.name === "wmSize" ? "size" : "angle", clamp(Math.round(n), Number(t.dataset.min), Number(t.dataset.max))); }
    });
    f.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-wm-chip]");
      if (chip) { f.elements.wmText.value = chip.dataset.wmChip; set("text", chip.dataset.wmChip); lastText = chip.dataset.wmChip; return; }
      const mode = e.target.closest("[data-wm-mode]");
      if (mode) { const v = mode.dataset.wmMode === "text" ? lastText : ""; f.elements.wmText.value = v; set("text", v); return; }
      const col = e.target.closest("[data-wm-color]");
      if (col) { f.elements.wmColor.value = col.dataset.wmColor; set("color", col.dataset.wmColor); }
    });
    drawWMPreview(f, w);
  }

  function dialogHTML(ctx) {
    return `<div class="pd">
      <div class="pd-head">
        <div class="pd-title"><span class="pd-glyph">${icon("print")}</span><div><h2>인쇄</h2><small><span class="pd-doc">${esc(doc.title)}</span> · <span id="pd-total">${ui.pages || 1}</span>쪽</small></div></div>
        <div class="seg seg-small pd-tabs" role="tablist"><span class="seg-thumb"></span>${[["basic", "기본"], ["more", "확장"], ["wm", "워터마크"]].map(([id, l]) => `<button type="button" role="tab" data-pd-tab="${id}" aria-selected="${po.tab === id}">${l}</button>`).join("")}</div>
        <button type="button" class="pd-x" data-sheet-cancel title="닫기 (Esc)" aria-label="닫기">${icon("close")}</button>
      </div>
      <div class="pd-body">
        <div class="pd-page" data-pd-page="basic"${po.tab === "basic" ? "" : " hidden"}>${basicPanel(ctx)}</div>
        <div class="pd-page" data-pd-page="more"${po.tab === "more" ? "" : " hidden"}>${morePanel()}</div>
        <div class="pd-page" data-pd-page="wm"${po.tab === "wm" ? "" : " hidden"}>${wmPanel(dlg.wm)}</div>
      </div>
      <div class="sheet-foot pd-foot">
        <button type="button" class="btn left pd-pv" data-pd="preview">${icon("preview")}<span>미리 보기</span></button>
        <span class="pd-summary" id="pd-summary"></span>
        <button type="button" class="btn" data-sheet-cancel>취소</button>
        <button type="submit" class="btn primary" id="pd-go">인쇄</button>
      </div>
    </div>`;
  }

  function placeSegThumb(seg) {
    const btns = [...seg.querySelectorAll("button")];
    const i = Math.max(0, btns.findIndex((b) => b.getAttribute("aria-selected") === "true"));
    const thumb = seg.querySelector(".seg-thumb");
    const width = (seg.clientWidth - 4) / btns.length;
    thumb.style.width = `${width}px`;
    thumb.style.transform = `translateX(${i * width}px)`;
  }

  function printerIcon(p) {
    const n = `${p.name} ${p.displayName}`;
    if (/pdf/i.test(n)) return `${icon("print")}<span class="pd-badge">PDF</span>`;
    if (/xps/i.test(n)) return `${icon("print")}<span class="pd-badge gray">XPS</span>`;
    if (/onenote/i.test(n)) return ic("note");
    if (/fax|팩스/i.test(n)) return ic("fax");
    return icon("print");
  }
  const printerState = (p) => (p.status === 0 ? "준비됨" : "확인 필요");
  function renderPrinters(f) {
    const box = f.querySelector("#pd-printers");
    if (!box) return;
    const list = dlg.printers || [];
    if (!list.length) {
      box.innerHTML = `<div class="pd-loading">이 PC에 연결된 프린터를 찾지 못했어요. ‘파일로 인쇄’로 PDF를 만들 수 있어요.</div>`;
      po.printer = null;
    } else {
      // 기본 프린터 표시가 없으면(Electron이 못 받아 올 때) 가상 프린터(PDF·XPS·OneNote·팩스)보다 실제 프린터를 먼저 고른다
      const virtual = (p) => /pdf|xps|onenote|fax|팩스/i.test(`${p.name} ${p.displayName}`);
      if (!list.some((p) => p.name === po.printer)) po.printer = (list.find((p) => p.isDefault) || list.find((p) => !virtual(p)) || list[0]).name;
      box.innerHTML = list.map((p) => `<button type="button" class="pd-printer" role="option" data-printer="${esc(p.name)}" aria-selected="${p.name === po.printer}" title="${esc([p.displayName, p.model, p.location].filter(Boolean).join(" · "))}">
        <span class="pd-pic">${printerIcon(p)}${p.isDefault ? `<span class="pd-default" title="기본 프린터">${icon("check")}</span>` : ""}</span>
        <strong>${esc(p.displayName)}</strong><small>${p.isDefault ? "기본 · " : ""}${printerState(p)}</small></button>`).join("");
      box.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    reflectPrinter(f);
    refreshDuplex(f);
  }
  function reflectPrinter(f) {
    const p = (dlg.printers || []).find((x) => x.name === po.printer);
    const dot = f.querySelector("#pd-dot"), st = f.querySelector("#pd-state");
    if (!dot || !st) return;
    if (isPdfOutput()) { dot.dataset.s = "file"; st.textContent = "PDF 파일로 저장해요"; return; }
    if (!p) { dot.dataset.s = dlg.printers ? "off" : "wait"; st.textContent = dlg.printers ? "프린터 없음" : "확인하는 중"; return; }
    dot.dataset.s = p.status === 0 ? "ok" : "warn";
    st.textContent = `상태: ${printerState(p)}${p.location ? ` · ${p.location}` : ""}`;
  }

  // 인쇄 매수 그림: 한 부씩이면 1·2·3 / 1·2·3, 아니면 1·1 / 2·2 / 3·3
  function drawStack(f) {
    const el = f.querySelector("#pd-stack");
    if (!el) return;
    const copies = Math.min(3, Math.max(1, po.copies)), pages = Math.min(3, Math.max(1, dlg.total || ui.pages || 1));
    const groups = po.collate ? Array.from({ length: copies }, () => span(1, pages)) : span(1, pages).map((n) => Array(copies).fill(n));
    el.innerHTML = groups.map((g) => `<span class="pd-pile">${g.map((n, i) => `<i style="--i:${i}">${n}</i>`).join("")}</span>`).join("") + (po.copies > 3 ? `<span class="pd-more">× ${po.copies}부</span>` : "");
  }
  // 찍힐 모양: 실제 첫 쪽 그림으로 방식(기본·모아·나눠·소책자)을 보여 준다
  function drawThumb(f) {
    const el = f.querySelector("#pd-thumb"), cap = f.querySelector("#pd-thumb-cap");
    if (!el) return;
    const img = (i) => dlg.imgs[i % Math.max(1, dlg.imgs.length)] || "";
    const { w, h } = pageSizeMM();
    const pageRatio = `${w} / ${h}`;
    const tone = toneOf();
    const filt = tone === "gray" ? "grayscale(1)" : tone === "light" ? "grayscale(1) opacity(.5)" : "none";
    const pg = (i, style = "") => `<span class="pd-tp" style="aspect-ratio:${pageRatio};${style}">${img(i) ? `<img src="${img(i)}" alt="">` : ""}</span>`;
    let html = "", text = "";
    const [sa, sb] = sheetMM();
    if (po.method === "nup") {
      const {cols,rows,w:W,h:H} = nupGrid(po);
      html = dlg.nupThumb ? `<img class="pd-nup-sheet" width="${Math.round(W * 10)}" height="${Math.round(H * 10)}" src="${dlg.nupThumb}" alt="모아 찍을 첫 면">`
        : '<div class="pd-thumb-wait" aria-label="찍힐 모양을 그리는 중"><span class="pd-spin"></span></div>';
      text = `한 면에 ${cols * rows}쪽씩 · ${sheetName() === "printer" ? "프린터 용지" : sheetName()}`;
    } else if (po.method === "tile") {
      const k = po.tile;
      html = `<div class="pd-tiles" style="grid-template-columns:repeat(${k},1fr)">${Array.from({ length: k * k }, (_, i) => `<span class="pd-tile" style="aspect-ratio:${pageRatio};background-image:url('${img(0)}');background-size:${k * 100}% ${k * 100}%;background-position:${(i % k) / (k - 1) * 100}% ${Math.floor(i / k) / (k - 1) * 100}%"></span>`).join("")}</div>`;
      text = `한 쪽을 ${k * k}장으로 키워 찍어요(${Math.round(((k - 1) * (w - po.overlap) + w) / w * 100)}%) · 겹침 ${po.overlap}mm`;
    } else if (po.method === "booklet") {
      const W = Math.max(sa, sb), H = Math.min(sa, sb);
      const left = dlg.lastImg ? `<span class="pd-tp" style="aspect-ratio:${pageRatio}"><img src="${dlg.lastImg}" alt=""></span>` : `<span class="pd-tp blank" style="aspect-ratio:${pageRatio}"></span>`;
      html = `<div class="pd-sheet booklet" style="aspect-ratio:${W} / ${H}"><div class="pd-two">${left}${pg(0)}</div><span class="pd-fold"></span></div>`;
      const name = sheetName() === "printer" ? docPaper() : sheetName();
      text = `${name} 가로 한 면에 두 쪽 · ${Math.ceil((dlg.total || 4) / 4)}장 양면(짧은 쪽 넘김)`;
    } else {
      const name = sheetName();
      const S = name === "printer" ? null : SHEETS[name];
      const land = doc.settings.orientation === "landscape";
      const W = S ? (land ? S[1] : S[0]) : w, H = S ? (land ? S[0] : S[1]) : h;
      const fit = Math.min(W / w, H / h);
      html = `<div class="pd-sheet" style="aspect-ratio:${W} / ${H}">${pg(0, `width:${(Math.min(1, fit) * w / W) * 100}%`)}</div>`;
      text = po.basicFit === "fit" && S && (W !== w || H !== h) ? `${name} 용지에 맞춰 ${Math.round(fit * 100)}%로 찍어요` : `${name === "printer" ? "프린터 용지" : name} · 실제 크기`;
    }
    el.innerHTML = html;
    el.style.filter = filt;
    el.dataset.method = po.method;
    if (cap) cap.textContent = text + (po.reverse && po.method !== "booklet" ? " · 역순" : "") + (tone !== "color" ? ` · ${tone === "light" ? "연한 회색조" : "회색조"}` : "");
  }
  function summary(f) {
    const el = f.querySelector("#pd-summary");
    if (!el) return;
    const total = dlg.total || ui.pages || 1;
    let n = "";
    try {
      const count = resolvePages(po, total, dlg.ctx).length + (po.incComments && po.range !== "all" ? dlg.commentSheets || 0 : 0);
      n = `${count}쪽`;
      if (po.method === "nup") {
        const {cols, rows} = nupGrid(po);
        n += ` · ${Math.ceil(count / (cols * rows))}면`;
      }
    } catch { n = "쪽 확인 필요"; }
    el.textContent = isPdfOutput(po) ? `${n} → PDF` : `${n} × ${po.copies}부${po.saveOn ? " · 흑백" : ""}`;
  }
  function reflect(f) {
    const dis = (name, off) => f.querySelectorAll(`[name="${name}"]`).forEach((x) => { x.disabled = off; x.closest(".pd-radio,.pd-check,.stepper,.pd-method")?.classList.toggle("off", off && x.closest(".pd-radio,.pd-check") !== null); });
    const file = po.toFile;
    if (file && po.method !== "basic" && po.method !== "nup") po.method = "basic";
    for (const method of f.querySelectorAll('input[name="method"]')) {
      method.checked = method.value === po.method;
      method.disabled = file && method.value !== "basic" && method.value !== "nup";
    }
    dis("basicFit", file || po.method !== "basic");
    dis("tile", file || po.method !== "tile");
    dis("overlap", file || po.method !== "tile");
    dis("nup", po.method !== "nup");
    dis("copies", file);
    dis("collate", file || po.copies < 2);
    dis("cutOn", file || po.method === "booklet" || po.method === "tile");
    dis("cutEvery", file || !po.cutOn || po.method === "booklet" || po.method === "tile");
    dis("reverse", file || po.method === "booklet");
    dis("saveOn", file);
    dis("tone", file || !po.saveOn);
    dis("paper", po.method !== "nup" && (file || po.method === "basic" && po.basicFit === "auto"));
    f.querySelectorAll(".stepper").forEach((s) => s.classList.toggle("off", !!s.querySelector("input")?.disabled));
    f.querySelectorAll(".stepper button").forEach((b) => (b.disabled = !!b.parentElement.querySelector("input")?.disabled));
    const go = f.querySelector("#pd-go");
    if (go) go.textContent = isPdfOutput() ? "PDF로 저장" : "인쇄";
    const all = f.querySelector("#pd-r-all");
    if (all) all.textContent = `${dlg.total || ui.pages || 1}쪽`;
    const t = f.querySelector("#pd-total");
    if (t) t.textContent = dlg.total || ui.pages || 1;
    reflectPrinter(f);
    refreshDuplex(f);
    drawStack(f);
    drawThumb(f);
    summary(f);
  }
  // 대화 상자를 연 동안 실제 PDF를 만들어 정확한 쪽 수와 첫 쪽 그림을 얻는다
  let thumbTimer = 0;
  function refreshPDF(f, delay = 0) {
    clearTimeout(thumbTimer);
    const gen = ++dlg.gen;
    thumbTimer = setTimeout(async () => {
      if (!host.print || !f.isConnected) return;
      const p = { ...po };
      try {
        const {pdf, pages, bodyTotal, o} = await preparePages(p, dlg.ctx, true);
        try {
          if (gen !== dlg.gen) return;
          dlg.total = bodyTotal;
          dlg.commentSheets = pdf.numPages - bodyTotal;
          if (p.method === "nup") {
            const {w, h, sheets} = await nupPlan(pdf, p, pages, 1);
            const dpi = 520 * 25.4 / Math.max(w, h);
            const thumb = await nupCanvas(pdf, sheets[0], w, h, dpi);
            if (gen !== dlg.gen) return;
            dlg.nupThumb = thumb.toDataURL("image/png");
            if (sheetEl().open) reflect(f);
            return;
          }
          dlg.nupThumb = null;
          const imgs = [];
          const thumbs = o.commentPages ? pages.slice(0, 4) : span(1, Math.min(4, pdf.numPages));
          for (const n of thumbs) imgs.push(await pageImage(pdf, n, 120));
          // 소책자 첫 장 앞면의 왼쪽은 마지막 쪽(4의 배수로 채운 빈 쪽이면 비워 둔다)
          dlg.lastImg = pdf.numPages % 4 === 0 && pdf.numPages > 4 ? await pageImage(pdf, pdf.numPages, 120) : pdf.numPages === 4 ? imgs[3] : null;
          if (gen !== dlg.gen) return;
          dlg.imgs = imgs;
          if (sheetEl().open) reflect(f);
        } finally { closePDF(pdf); }
      } catch (err) { console.warn("print preview pdf", err); }
    }, delay);
  }

  function wireDialog(f, ctx) {
    dlg.ctx = ctx;
    const tabs = f.querySelector(".pd-tabs");
    const setTab = (id) => {
      po.tab = id;
      tabs.querySelectorAll("[data-pd-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.pdTab === id));
      f.querySelectorAll("[data-pd-page]").forEach((p) => (p.hidden = p.dataset.pdPage !== id));
      f.querySelector(".pd-body").scrollTop = 0;
      placeSegThumb(tabs);
    };
    tabs.addEventListener("click", (e) => { const b = e.target.closest("[data-pd-tab]"); if (b) setTab(b.dataset.pdTab); });
    requestAnimationFrame(() => placeSegThumb(tabs));

    const num = (t) => { const n = Number(String(t.value).replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? clamp(Math.round(n), Number(t.dataset.min), Number(t.dataset.max)) : null; };
    const LAYOUT = new Set(["incHeaderFooter", "incNumbers", "incImages", "incBorder", "incWatermark", "incTrack", "incComments"]);
    const read = (t) => {
      const n = t.name;
      if (t.type === "radio") po[n] = t.value;
      else if (t.type === "checkbox") po[n] = t.checked;
      else if (n === "custom") { po.custom = t.value; if (t.value.trim()) { po.range = "custom"; const r = f.querySelector('input[name="range"][value="custom"]'); if (r) r.checked = true; } }
      else if (["copies", "overlap", "cutEvery", "scale"].includes(n)) { const v = num(t); if (v != null) po[n] = v; }
      else if (["tile", "nup", "dpi"].includes(n)) po[n] = Number(t.value);
      else if (["basicFit", "tone", "paper"].includes(n)) po[n] = t.value;
      else return false;
      return true;
    };
    const onChange = (e) => {
      const t = e.target;
      if (!t.name || t.name.startsWith("wm")) return;
      if (!read(t)) return;
      if (t.name === "copies" && po.copies > 1 && e.type === "change") { /* 한 부씩은 그대로 */ }
      reflect(f);
      const regroup = po.method === "nup" && ["range", "custom", "nup", "scale", "paper", "reverse"].includes(t.name);
      if (LAYOUT.has(t.name) || po.incComments && ["range", "custom"].includes(t.name) || t.name === "method" || regroup) refreshPDF(f, t.name === "method" ? 0 : 150);
    };
    f.addEventListener("input", onChange);
    f.addEventListener("change", (e) => {
      onChange(e);
      // 숫자 칸은 벗어나면 맞는 값으로 되돌려 보인다
      const t = e.target;
      if (["copies", "overlap", "cutEvery", "scale"].includes(t.name)) t.value = po[t.name];
    });
    f.addEventListener("click", (e) => {
      const step = e.target.closest("[data-step]");
      if (step && !step.disabled) {
        const [name, d] = step.dataset.step.split(":");
        const input = f.elements[name];
        if (!input || input.disabled) return;
        input.value = clamp((Number(input.value) || 0) + Number(d), Number(input.dataset.min), Number(input.dataset.max));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      }
      const pr = e.target.closest("[data-printer]");
      if (pr) { po.printer = pr.dataset.printer; f.querySelectorAll("[data-printer]").forEach((b) => b.setAttribute("aria-selected", b === pr)); reflect(f); return; }
      const dx = e.target.closest("[data-duplex]");
      if (dx) {
        if (!dx.disabled && Object.hasOwn(DUPLEX_LABELS, dx.dataset.duplex)) { po.duplex = dx.dataset.duplex; refreshDuplex(f); }
        return;
      }
      const sc = e.target.closest("[data-scale]");
      if (sc) { po.scale = Number(sc.dataset.scale); f.elements.scale.value = po.scale; return; }
      const act = e.target.closest("[data-pd]");
      if (!act) return;
      if (act.dataset.pd === "printer-settings") host.print?.settings();
      if (act.dataset.pd === "preview") {
        e.preventDefault();
        applyWM(dlg.wm);
        savePrefs();
        MG.closeSheet().then(() => preview({ page: dlg.ctx?.current || 1 }));
      }
    });
    f.querySelector('input[name="custom"]')?.addEventListener("focus", () => { po.range = "custom"; const r = f.querySelector('input[name="range"][value="custom"]'); if (r) r.checked = true; reflect(f); });
    wireWM(f, dlg.wm);
    // 프린터 목록
    if (dlg.printers) renderPrinters(f);
    (host.print ? host.print.printers() : Promise.resolve([])).then((list) => { dlg.printers = list || []; if (sheetEl().open) renderPrinters(f); }).catch(() => { dlg.printers = []; renderPrinters(f); });
    reflect(f);
    refreshPDF(f, 60);
  }

  function openDialog(preset = {}) {
    syncCommentOption();
    const ctx = caretInfo();
    MG.hidePopover?.();
    Object.assign(po, { range: "all", custom: "", copies: 1, toFile: false, incTrack: !document.body.classList.contains("trk-final"), tab: "basic" }, preset);
    if (po.range === "selection" && !ctx.sel) po.range = "all";
    dlg.total = null; dlg.commentSheets = 0; dlg.imgs = []; dlg.lastImg = null; dlg.wm = wmDraft();
    MG.openSheet({
      html: dialogHTML(ctx),
      cls: "print-sheet",
      onOpen: (f) => wireDialog(f, ctx),
      onSubmit: async () => {
        const total = dlg.total || ui.pages || 1;
        resolvePages(po, total, ctx); // 잘못 적은 쪽은 여기서 알려 준다(대화 상자는 그대로)
        if (!po.toFile && dlg.printers && !dlg.printers.length) throw new Error("연결된 프린터가 없어요. ‘파일로 인쇄’를 켜면 PDF로 저장해요.");
        applyWM(dlg.wm);
        savePrefs();
        const snapshot = { ...po };
        await MG.closeSheet();
        await nextFrame();
        runPrint(snapshot, ctx).catch((err) => MG.toast(err?.message || "인쇄하지 못했어요.", "warn"));
        return true;
      },
    });
    // 시트 머리의 제목줄 그림 자리를 시트 테두리 안에서만 쓴다
    sheetEl().classList.add("print-sheet");
  }

  // 미리 보기 도구 줄의 워터마크: 같은 워터마크 판을 따로 띄운다
  function watermarkSheet() {
    const w = wmDraft();
    MG.openSheet({
      html: `<div class="pd pd-solo"><div class="pd-head"><div class="pd-title"><span class="pd-glyph">${icon("watermark")}</span><div><h2>워터마크</h2><small>모든 쪽 뒤에 옅게 깔리는 글자</small></div></div><button type="button" class="pd-x" data-sheet-cancel aria-label="닫기">${icon("close")}</button></div>
        <div class="pd-body">${wmPanel(w)}</div>
        <div class="sheet-foot pd-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">적용</button></div></div>`,
      cls: "print-sheet",
      onOpen: (f) => wireWM(f, w),
      onSubmit: () => { applyWM(w); },
    });
  }

  // ================================================================ 미리 보기(창 안을 덮는 한글식 화면)
  const pv = { el: null, pdf: null, sizes: [], nup: null, bodyTotal: 0, zoom: "page", mode: "1", margins: false, hand: false, current: 1, gen: 0, z: 1, obs: null, visible: new Set(), queue: false, pending: 0, open: false };
  const $pv = (id) => document.getElementById(id);
  const rb = (id, label, ico, { more = false, title = "", pressed = null } = {}) => `<button type="button" class="rb" data-pv="${id}" title="${esc(title || label)}"${pressed === null ? "" : ` aria-pressed="${pressed}"`}${id === "margins" ? ' aria-haspopup="menu" aria-expanded="false"' : ""}><span class="rb-ic">${ic(ico)}</span><span class="rb-label">${label}${more ? icon("chevronDown", "rb-more") : ""}</span></button>`;
  const SEP = '<span class="rb-sep"></span>';
  function buildPreview() {
    const el = document.createElement("div");
    el.className = "pv";
    el.id = "pv";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "미리 보기");
    el.innerHTML = `
      <div class="pv-title">
        <div class="pv-chip">${ic("preview")}<span>미리 보기</span><button type="button" class="pv-chip-x" data-pv="close" title="미리 보기 닫기 (Esc)" aria-label="미리 보기 닫기">${icon("close")}</button></div>
        <div class="pv-doc"><strong id="pv-doc-title"></strong><small id="pv-doc-sub"></small></div>
        <div class="pv-acts"><button type="button" class="pill" data-pv="edit">${ic("editPage")}현재 쪽 편집</button><button type="button" class="pill primary" data-pv="close">닫기</button></div>
        <div class="wco"></div>
      </div>
      <div class="pv-bar"><div class="rb-row">
        ${rb("prev", "이전 쪽", "pagePrev", { title: "이전 쪽 (PageUp)" })}${rb("next", "다음 쪽", "pageNext", { title: "다음 쪽 (PageDown)" })}${SEP}
        ${rb("print", "인쇄", "print", { title: MG.shortcutLabel("인쇄 (Ctrl+P)") })}${rb("pick", "선택 인쇄", "printPick", { more: true })}${SEP}
        ${rb("paper", "용지 크기", "paperSize", { more: true })}${rb("setup", "편집 용지", "margins", { title: "편집 용지 (F7)" })}${rb("portrait", "세로", "portrait", { pressed: false })}${rb("landscape", "가로", "landscape", { pressed: false })}${rb("wm", "워터마크", "watermark")}${SEP}
        ${rb("tone-color", "컬러", "color", { pressed: false })}${rb("tone-gray", "회색조", "gray", { pressed: false })}${rb("tone-light", "연한 회색조", "lightGray", { pressed: false })}${SEP}
        ${rb("margins", "쪽 여백", "margins", { more: true })}${rb("guides", "여백 보기", "marginView", { pressed: false })}${rb("view", "쪽 보기", "pages", { more: true })}${rb("hand", "손도구", "hand", { pressed: false })}
      </div></div>
      <div class="pv-stage" id="pv-stage" tabindex="-1"><div class="pv-pages" id="pv-pages" data-mode="1"></div><div class="pv-empty" id="pv-wait"><span class="pd-spin"></span><span>쪽을 그리는 중…</span></div></div>
      <div class="pv-foot">
        <span class="pv-count" id="pv-count">1 / 1쪽</span><span class="pv-info" id="pv-info"></span><span class="grow"></span>
        <div class="pv-zoom"><button type="button" data-pv="zoom-out" title="${MG.shortcutLabel("축소 (Ctrl+-)")}" aria-label="축소">${icon("minus")}</button><button type="button" class="pv-zoom-pick" data-pv="zoom-menu" title="배율"><span id="pv-zoom-text">쪽 맞춤</span>${icon("chevronDown")}</button><button type="button" data-pv="zoom-in" title="${MG.shortcutLabel("확대 (Ctrl++)")}" aria-label="확대">${icon("plus")}</button></div>
      </div>`;
    document.body.append(el);
    el.addEventListener("click", onPvClick);
    const stage = $pv("pv-stage");
    stage.addEventListener("scroll", () => { if (!pv.scrollRaf) pv.scrollRaf = requestAnimationFrame(() => { pv.scrollRaf = 0; trackCurrent(); }); }, { passive: true });
    stage.addEventListener("wheel", (e) => {
      if (!MG.primaryModifier(e)) return;
      e.preventDefault();
      zoomStep(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    // 손도구: 끌어서 옮긴다(가운데 단추는 늘 손도구)
    let drag = null;
    stage.addEventListener("pointerdown", (e) => {
      if (!(pv.hand && e.button === 0) && e.button !== 1) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop };
      stage.setPointerCapture(e.pointerId);
      stage.classList.add("grabbing");
    });
    stage.addEventListener("pointermove", (e) => { if (!drag) return; stage.scrollLeft = drag.l - (e.clientX - drag.x); stage.scrollTop = drag.t - (e.clientY - drag.y); });
    const end = () => { drag = null; stage.classList.remove("grabbing"); };
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
    pv.obs = new IntersectionObserver((entries) => {
      for (const en of entries) { const n = Number(en.target.dataset.n); if (en.isIntersecting) pv.visible.add(n); else pv.visible.delete(n); }
      pump();
    }, { root: stage, rootMargin: "600px 0px" });
    window.addEventListener("resize", () => { if (pv.open && typeof pv.zoom === "string") { layout(); } });
    pv.el = el;
    return el;
  }

  function reflectBar() {
    const s = doc.settings;
    const set = (id, on) => pv.el.querySelector(`[data-pv="${id}"]`)?.setAttribute("aria-pressed", String(!!on));
    set("portrait", s.orientation !== "landscape");
    set("landscape", s.orientation === "landscape");
    const tone = toneOf();
    set("tone-color", tone === "color"); set("tone-gray", tone === "gray"); set("tone-light", tone === "light");
    set("guides", pv.margins); set("hand", pv.hand);
    $pv("pv-pages").dataset.tone = tone;
    $pv("pv-pages").dataset.mode = pv.mode;
    $pv("pv-stage").classList.toggle("hand", pv.hand);
    $pv("pv-doc-title").textContent = doc.title;
    const m = s.margins;
    $pv("pv-doc-sub").textContent = `${docPaperLabel()} ${s.orientation === "landscape" ? "가로" : "세로"} · 여백 위 ${m.top} 아래 ${m.bottom} 왼쪽 ${m.left} 오른쪽 ${m.right}mm`;
    const paper = pv.nup ? `${sheetName() === "printer" ? "프린터 용지" : sheetName()} · ${pv.nup.w > pv.nup.h ? "가로" : "세로"} · 한 면에 ${nupGrid(po).cols * nupGrid(po).rows}쪽씩`
      : `${docPaperLabel()} · ${s.orientation === "landscape" ? "가로" : "세로"}`;
    $pv("pv-info").textContent = paper + (tone === "color" ? "" : tone === "gray" ? " · 회색조" : " · 연한 회색조");
    $pv("pv-zoom-text").textContent = pv.zoom === "page" ? `쪽 맞춤 (${Math.round(pv.pct)}%)` : pv.zoom === "width" ? `폭 맞춤 (${Math.round(pv.pct)}%)` : `${Math.round(pv.pct)}%`;
  }

  async function regenerate(keep = pv.current, fromDocumentPage = false) {
    const gen = ++pv.gen;
    $pv("pv-wait").hidden = false;
    $pv("pv-stage").classList.add("busy");
    let pending = null;
    try {
      const p = { ...po };
      const prepared = await preparePages(p, dlg.ctx || caretInfo(), true);
      pending = prepared.pdf;
      let nup = null;
      if (p.method === "nup") {
        nup = await nupPlan(pending, p, prepared.pages);
        const composed = await host.print.composeNup({ pdf: prepared.bytes, ...nup });
        closePDF(pending);
        pending = null;
        pending = await openPDF(composed instanceof Uint8Array ? composed : new Uint8Array(composed));
      } else if (prepared.o.commentPages && prepared.pages.length < pending.numPages) {
        closePDF(pending);
        pending = null;
        pending = await openPDF(await makePDF(prepared.o, rangesText(prepared.pages)));
      }
      if (gen !== pv.gen || !pv.open) return;
      const sizes = [];
      for (let i = 1; i <= pending.numPages; i++) { const pg = await pending.getPage(i); const {width, height} = pg.getViewport({ scale: 1 }); sizes.push({ w: width, h: height }); }
      if (gen !== pv.gen || !pv.open) return;
      closePDF(pv.pdf);
      pv.pdf = pending;
      pending = null;
      pv.sizes = sizes;
      pv.nup = nup;
      pv.bodyTotal = prepared.bodyTotal;
      buildPages();
      layout();
      const position = nup && fromDocumentPage ? nup.sheets.findIndex(slots => slots.some(slot => slot.page === keep)) + 1 : keep;
      goPage(clamp(position, 1, sizes.length), false);
    } catch (err) {
      MG.toast(err?.message || "미리 보기를 만들지 못했어요.", "warn");
    } finally {
      closePDF(pending);
      if (gen === pv.gen) { $pv("pv-wait").hidden = true; $pv("pv-stage").classList.remove("busy"); }
    }
  }
  function marginGuide() {
    const s = doc.settings, m = s.margins;
    const { w, h } = pageSizeMM();
    const pct = (v, t) => `${(v / t) * 100}%`;
    return `<div class="pv-guide" aria-hidden="true">
      <span class="pv-g-head" style="left:${pct(m.left, w)};right:${pct(m.right, w)};top:${pct(m.top, h)};height:${pct(m.header, h)}"></span>
      <span class="pv-g-body" style="left:${pct(m.left, w)};right:${pct(m.right, w)};top:${pct(m.top + m.header, h)};bottom:${pct(m.bottom + m.footer, h)}"></span>
      <span class="pv-g-foot" style="left:${pct(m.left, w)};right:${pct(m.right, w)};bottom:${pct(m.bottom, h)};height:${pct(m.footer, h)}"></span>
    </div>`;
  }
  function buildPages() {
    const box = $pv("pv-pages");
    pv.obs.disconnect();
    pv.visible.clear();
    const guide = pv.nup ? "" : marginGuide();
    box.innerHTML = pv.sizes.map((_, i) => `<div class="pv-page" data-n="${i + 1}"><div class="pv-sheet">${guide}</div><span class="pv-pno">${i + 1}</span></div>`).join("");
    box.classList.toggle("guides", pv.margins);
    for (const el of box.children) pv.obs.observe(el);
  }
  function fitPct() {
    const stage = $pv("pv-stage");
    const ref = pv.sizes[pv.current - 1] || pv.sizes[0] || { w: 595, h: 842 };
    const W = ref.w * PX_PER_PT, H = ref.h * PX_PER_PT;
    const pad = 36, gap = 28;
    const sw = stage.clientWidth - pad * 2, sh = stage.clientHeight - pad * 2;
    const cols = pv.mode === "2" ? 2 : 1;
    if (pv.mode === "many") return clamp(Math.min((sh - gap) / 2 / H, (sw - gap * 3) / 4 / W) * 100, 10, 400);
    if (pv.zoom === "width") return clamp((sw - gap * (cols - 1)) / cols / W * 100, 10, 400);
    return clamp(Math.min((sw - gap * (cols - 1)) / cols / W, sh / H) * 100, 10, 400);
  }
  function layout() {
    if (!pv.sizes.length) return;
    pv.pct = typeof pv.zoom === "number" ? pv.zoom : fitPct();
    pv.z = (pv.pct / 100) * PX_PER_PT;
    const box = $pv("pv-pages");
    for (const el of box.children) {
      const sz = pv.sizes[Number(el.dataset.n) - 1];
      el.style.width = `${Math.round(sz.w * pv.z)}px`;
      el.style.height = `${Math.round(sz.h * pv.z)}px`;
    }
    box.classList.toggle("small", pv.pct < 40);
    reflectBar();
    pump(true);
  }
  // 보이는 쪽부터 하나씩, 화면 배율 × 기기 배율로 또렷하게 그린다
  async function pump(rescale = false) {
    if (rescale) pv.pending++;
    if (pv.queue || !pv.pdf) return;
    pv.queue = true;
    try {
      for (;;) {
        const dpr = window.devicePixelRatio || 1;
        const want = pv.z * dpr;
        const todo = [...pv.visible].filter((n) => { const el = pageEl(n); return el && el._scale !== want; }).sort((a, b) => Math.abs(a - pv.current) - Math.abs(b - pv.current));
        if (!todo.length) break;
        const n = todo[0];
        const el = pageEl(n);
        const pdf = pv.pdf;
        try {
          const pg = await pdf.getPage(n);
          let scale = want;
          const sz = pv.sizes[n - 1];
          if (sz.w * sz.h * scale * scale > 24e6) scale = Math.sqrt(24e6 / (sz.w * sz.h));
          const vp = pg.getViewport({ scale });
          const c = document.createElement("canvas");
          c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
          await pg.render({ canvasContext: c.getContext("2d", { alpha: false }), viewport: vp, background: "#ffffff" }).promise;
          if (pdf !== pv.pdf || !el.isConnected) continue;
          const sheet = el.querySelector(".pv-sheet");
          sheet.querySelector("canvas")?.remove();
          sheet.prepend(c);
          el._scale = want;
          el.classList.add("ready");
        } catch (err) { if (pdf === pv.pdf) { el._scale = want; console.warn("preview render", err); } }
      }
    } finally { pv.queue = false; }
  }
  const pageEl = (n) => $pv("pv-pages")?.querySelector(`.pv-page[data-n="${n}"]`);
  function trackCurrent() {
    // 이전·다음 쪽으로 부드럽게 움직이는 동안은 고른 쪽을 그대로 둔다(연달아 눌러도 한 쪽씩 간다)
    const show = () => {
      $pv("pv-count").textContent = `${pv.current} / ${pv.sizes.length}${pv.nup ? "면" : "쪽"}`;
      pv.el.querySelector('[data-pv="prev"]').disabled = pv.current <= 1;
      pv.el.querySelector('[data-pv="next"]').disabled = pv.current >= pv.sizes.length;
    };
    if (performance.now() < (pv.lockUntil || 0)) { show(); return; }
    const stage = $pv("pv-stage");
    const st = stage.getBoundingClientRect();
    const line = st.top + st.height * 0.35;
    let cur = pv.current, best = Infinity;
    for (const n of pv.visible) {
      const r = pageEl(n)?.getBoundingClientRect();
      if (!r) continue;
      const d = r.top <= line && r.bottom >= line ? 0 : Math.min(Math.abs(r.top - line), Math.abs(r.bottom - line));
      if (d < best || (d === best && n < cur)) { best = d; cur = n; }
    }
    pv.current = cur;
    show();
  }
  function goPage(n, smooth = true) {
    n = clamp(n, 1, pv.sizes.length || 1);
    const el = pageEl(n), stage = $pv("pv-stage");
    if (!el) return;
    pv.current = n;
    pv.lockUntil = performance.now() + (smooth ? 650 : 120);
    const top = el.offsetTop - 24;
    stage.scrollTo({ top: Math.max(0, top), left: Math.max(0, el.offsetLeft + el.offsetWidth / 2 - stage.clientWidth / 2), behavior: smooth ? "smooth" : "auto" });
    $pv("pv-count").textContent = `${n} / ${pv.sizes.length}${pv.nup ? "면" : "쪽"}`;
    requestAnimationFrame(trackCurrent);
  }
  function zoomStep(dir) {
    const cur = pv.pct || 100;
    const next = dir > 0 ? ZOOMS.find((z) => z > cur + 0.5) : [...ZOOMS].reverse().find((z) => z < cur - 0.5);
    if (!next) return;
    const keep = pv.current;
    pv.zoom = next;
    layout();
    goPage(keep, false);
  }
  function setZoom(z) { const keep = pv.current; pv.zoom = z; layout(); goPage(keep, false); }
  function setMode(m) {
    const keep = pv.current;
    pv.mode = m;
    if (m === "many" && typeof pv.zoom === "number" && pv.zoom > 60) pv.zoom = "page";
    if (m !== "many" && typeof pv.zoom === "number" && pv.zoom < 30) pv.zoom = "page";
    layout();
    goPage(keep, false);
  }
  function setTone(t) {
    // 미리 보기에서 고른 색은 이번 인쇄 대화 상자에만 이어진다(실제로 찍을 때 저장된다)
    po.saveOn = t !== "color";
    if (t !== "color") po.tone = t;
    reflectBar();
  }
  const ribbonTool = (id) => Object.values(window.MGRibbon?.TABS || {}).flatMap((t) => t.tools || []).find((t) => t && typeof t === "object" && t.id === id);
  function settingsChanged() { MG.renderPage(); MG.commit?.(); }
  function previewSelection(which) {
    const n = pv.current;
    if (!pv.nup) {
      const custom = which === "current" ? String(n) : which === "from" ? `${n}-${pv.sizes.length}` : `1-${n}`;
      openDialog({range:"custom", custom});
      return;
    }
    const sheets = pv.nup.sheets;
    const selected = which === "current" ? sheets.slice(n - 1, n) : which === "from" ? sheets.slice(n - 1) : sheets.slice(0, n);
    const pages = selected.flatMap(slots => slots.map(slot => slot.page)).filter(page => page <= pv.bodyTotal);
    if (!pages.length) { MG.toast("이 범위에는 본문 쪽이 없어요.", "warn"); return; }
    openDialog({range:"custom", custom:rangesText(pages)});
  }
  function onPvClick(e) {
    const b = e.target.closest("[data-pv]");
    if (!b || b.disabled) return;
    const s = doc.settings;
    switch (b.dataset.pv) {
      case "close": closePreview(); break;
      case "edit": editCurrent(); break;
      case "prev": goPage(pv.current - 1); break;
      case "next": goPage(pv.current + 1); break;
      case "print": openDialog(pv.nup ? {range:po.range, custom:po.custom} : {range:"all"}); break;
      case "pick": { const unit = pv.nup ? "면" : "쪽"; MG.showMenu(b, [
        { label: `현재 ${unit}만 (${pv.current}${unit})`, icon: "print", run: () => previewSelection("current") },
        { label: `현재 ${unit}부터 끝까지 (${pv.current}–${pv.sizes.length}${unit})`, icon: "print", run: () => previewSelection("from") },
        { label: `처음부터 현재 ${unit}까지 (1–${pv.current}${unit})`, icon: "print", run: () => previewSelection("to") },
        "-",
        { label: "쪽을 골라 인쇄…", icon: "print", run: () => openDialog({ range: "custom", custom: "" }) },
      ], { title: "선택 인쇄" }); break; }
      case "paper": MG.showMenu(b, Object.entries(MG.PAPERS).map(([k, [a, c]]) => ({ label: `${k} — ${a}×${c}mm`, checked: s.paper === k, run: () => { s.paper = k; settingsChanged(); } })), { title: "용지 크기" }); break;
      case "setup": { const t = ribbonTool("paper"); if (t) t.run(b); break; }
      case "portrait": if (s.orientation === "landscape") { s.orientation = "portrait"; settingsChanged(); } break;
      case "landscape": if (s.orientation !== "landscape") { s.orientation = "landscape"; settingsChanged(); } break;
      case "wm": watermarkSheet(); break;
      case "tone-color": setTone("color"); break;
      case "tone-gray": setTone("gray"); break;
      case "tone-light": setTone("light"); break;
      case "margins": MG.showMarginMenu(b, (margins) => { s.margins = { ...margins }; settingsChanged(); }, () => ribbonTool("paper")?.run(b)); break;
      case "guides": pv.margins = !pv.margins; $pv("pv-pages").classList.toggle("guides", pv.margins); reflectBar(); break;
      case "view": MG.showMenu(b, [
        { label: "한 쪽씩", checked: pv.mode === "1", run: () => setMode("1") },
        { label: "두 쪽씩", checked: pv.mode === "2", run: () => setMode("2") },
        { label: "여러 쪽", checked: pv.mode === "many", run: () => setMode("many") },
      ], { title: "쪽 보기" }); break;
      case "hand": pv.hand = !pv.hand; reflectBar(); break;
      case "zoom-in": zoomStep(1); break;
      case "zoom-out": zoomStep(-1); break;
      case "zoom-menu": MG.showMenu(b, [
        { label: "쪽 맞춤", checked: pv.zoom === "page", run: () => setZoom("page") },
        { label: "폭 맞춤", checked: pv.zoom === "width", run: () => setZoom("width") },
        "-",
        ...[50, 75, 100, 125, 150, 200, 300].map((z) => ({ label: `${z}%`, checked: pv.zoom === z, run: () => setZoom(z) })),
      ], { title: "배율" }); break;
      default: break;
    }
  }
  function onPvKey(e) {
    if (!pv.open) return;
    if (sheetEl()?.open) return;
    const pop = document.querySelector(".popover:not([hidden])");
    if (pop?.classList.contains("margin-menu") && pop.contains(e.target)) return;
    if (e.key === "Escape") { if (pop) return; e.preventDefault(); e.stopPropagation(); closePreview(); return; }
    if (MG.primaryModifier(e) && (e.key === "=" || e.key === "+")) { e.preventDefault(); e.stopPropagation(); zoomStep(1); return; }
    if (MG.primaryModifier(e) && e.key === "-") { e.preventDefault(); e.stopPropagation(); zoomStep(-1); return; }
    if (MG.primaryModifier(e) && e.key === "0") { e.preventDefault(); e.stopPropagation(); setZoom("page"); return; }
    if (MG.primaryModifier(e) && (e.key === "p" || e.key === "P")) { e.preventDefault(); e.stopPropagation(); openDialog(pv.nup ? {range:po.range, custom:po.custom} : {range:"all"}); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) { if (!["c"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); } return; }
    const nav = { PageDown: 1, PageUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (nav) { e.preventDefault(); e.stopPropagation(); goPage(pv.current + nav); return; }
    if (e.key === "Home") { e.preventDefault(); goPage(1); return; }
    if (e.key === "End") { e.preventDefault(); goPage(pv.sizes.length); return; }
    // 미리 보기 중에는 글을 고치지 않는다(본문으로 키가 가지 않게)
    if (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); }
  }
  let regenTimer = 0;
  function onPageChanged() { if (!pv.open) return; clearTimeout(regenTimer); regenTimer = setTimeout(() => { buildPagesGuardOnly(); regenerate(pv.current); }, 220); }
  function buildPagesGuardOnly() { reflectBar(); }

  async function preview({ page = null } = {}) {
    if (!host.print) { MG.toast("이 화면에서는 미리 보기를 쓸 수 없어요.", "warn"); return; }
    const el = pv.el || buildPreview();
    MG.hidePopover?.();
    MG.hideSelbar?.();
    if (sheetEl()?.open) await MG.closeSheet();
    pv.current = page || caretInfo().current || 1;
    pv.open = true;
    el.hidden = false;
    el.classList.remove("closing");
    document.body.classList.add("previewing");
    $pv("pv-pages").innerHTML = "";
    pv.sizes = [];
    pv.nup = null;
    reflectBar();
    document.addEventListener("keydown", onPvKey, true);
    $pv("pv-stage").focus({ preventScroll: true });
    await regenerate(pv.current, true);
  }
  function closePreview() {
    if (!pv.open) return;
    pv.open = false;
    pv.gen++;
    document.removeEventListener("keydown", onPvKey, true);
    pv.el.classList.add("closing");
    setTimeout(() => {
      if (pv.open) return;
      pv.el.hidden = true;
      pv.el.classList.remove("closing");
      pv.obs.disconnect();
      pv.visible.clear();
      $pv("pv-pages").innerHTML = "";
      closePDF(pv.pdf);
      pv.pdf = null;
      pv.nup = null;
      document.body.classList.remove("previewing");
    }, 180);
  }
  // 현재 쪽 편집: 미리 보기를 닫고 그 쪽 첫머리로 간다
  function editCurrent() {
    const n = pv.nup ? pv.nup.sheets[pv.current - 1]?.find(slot => slot.page <= pv.bodyTotal)?.page || pv.bodyTotal : pv.current;
    closePreview();
    setTimeout(() => {
      const canvas = MG.canvas;
      const sheet = document.querySelector('#page-sheets [data-page="' + n + '"]');
      if (sheet && document.body.classList.contains("page-view")) {
        const frame = canvas.getBoundingClientRect(), paperPage = MG.documentRect(sheet);
        const unit = MG.MM * MG.ui.zoom / 100, margins = MG.doc.settings.margins;
        const textLeft = margins.left * unit, textTop = (margins.top + margins.header) * unit;
        canvas.scrollTop += paperPage.top + textTop - frame.top - 40;
        if (paperPage.left + textLeft < frame.left || paperPage.left + textLeft >= frame.right)
          canvas.scrollLeft += paperPage.left + textLeft - frame.left - 16;
        const current = MG.documentRect(sheet);
        const caret = document.caretRangeFromPoint?.(current.left + textLeft + 2, current.top + textTop + 4);
        editor.focus({ preventScroll: true });
        if (caret && editor.contains(caret.startContainer)) MG.selectRange(caret);
        return;
      }
      const guides = document.querySelectorAll("#page-guides .page-guide");
      let y;
      if (n > 1 && guides[n - 2]) {
        const g = guides[n - 2];
        canvas.scrollTop += g.getBoundingClientRect().top - canvas.getBoundingClientRect().top - 40;
        y = g.getBoundingClientRect().top + 14;
      } else {
        canvas.scrollTop = 0;
        y = editor.getBoundingClientRect().top + 8;
      }
      const er = editor.getBoundingClientRect();
      const r = document.caretRangeFromPoint?.(er.left + 6, y);
      editor.focus({ preventScroll: true });
      if (r && editor.contains(r.startContainer)) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    }, 200);
  }

  // ================================================================ 앱에 잇기
  let connected = false;
  function connect() {
    syncPageCSS();
    applyWatermarkStyle();
    // 도구 줄 ‘미리 보기’를 이 화면으로 돌린다(예전 PDF 보기 창 대신)
    const t = ribbonTool("preview");
    if (t) t.run = () => preview();
    if (connected) return;
    connected = true;
    document.addEventListener("mg:page", () => { syncPageCSS(); applyWatermarkStyle(); onPageChanged(); });
  }
  connect();
  document.addEventListener("mg:ready", connect, { once: true });

  window.MGPrint = {
    beginDocumentPrint, androidCommentChoice,
    open: openDialog, preview, closePreview, watermarkSheet, makePDF, openPDF, pageCSS, optionsCSS, vectorPlan, nupPlan, bookletOrder, resolvePages, parsePages, toRanges,
    get options() { return po; }, get last() { return lastResult; }, get state() { return pv; }, runPrint, caretInfo,
  };
})();
