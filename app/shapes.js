// 그리기 개체(도형): 한글의 직선·사각형·타원·다각형·말풍선처럼 크기·색·선·글자를 바꿀 수 있는 도형
// <figure class="mg-shape" contenteditable="false" data-shape='{"type":"rect","w":160,"h":100,...}'> 안에 SVG를 그때그때 그린다.
// 저장에는 data-shape만 믿고(SVG는 불러올 때 다시 그린다), 고르면 위에 작은 도형 막대가 뜬다.
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, canvas, icon, esc } = MG;

  const TYPES = [
    ["line", "직선"], ["arrow", "화살표 선"], ["rect", "사각형"], ["round", "둥근 사각형"], ["ellipse", "타원"], ["triangle", "삼각형"],
    ["diamond", "마름모"], ["pentagon", "오각형"], ["hexagon", "육각형"], ["star", "별"], ["bubble", "말풍선"], ["blockArrow", "굵은 화살표"],
    ["heart", "하트"], ["cloud", "구름"], ["bracket", "대괄호"], ["frame", "액자"],
  ];
  const LINE_TYPES = new Set(["line", "arrow", "bracket"]);
  const DEFAULT = { w: 160, h: 100, fill: "#dceaff", stroke: "#0071e3", sw: 2, dash: "solid", shadow: false, text: "", color: "#1d1d1f", align: "" };

  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  function dataOf(el) {
    let d = {};
    try { d = JSON.parse(el.dataset.shape || "{}"); } catch { /* 기본값 */ }
    const t = TYPES.some(([k]) => k === d.type) ? d.type : "rect";
    return {
      ...DEFAULT, ...d, type: t,
      w: Math.max(16, Math.min(1200, num(d.w, DEFAULT.w))), h: Math.max(LINE_TYPES.has(t) ? 4 : 16, Math.min(1600, num(d.h, LINE_TYPES.has(t) ? 24 : DEFAULT.h))),
      sw: Math.max(0, Math.min(16, num(d.sw, DEFAULT.sw))),
      fill: /^#[\da-f]{3,8}$|^none$/i.test(d.fill || "") ? d.fill : DEFAULT.fill,
      stroke: /^#[\da-f]{3,8}$|^none$/i.test(d.stroke || "") ? d.stroke : DEFAULT.stroke,
      color: /^#[\da-f]{3,8}$/i.test(d.color || "") ? d.color : DEFAULT.color,
      dash: ["solid", "dash", "dot"].includes(d.dash) ? d.dash : "solid",
      text: String(d.text || "").slice(0, 2000),
      align: ["", "left", "right", "center"].includes(d.align) ? d.align : "",
      rot: (((Math.round(Number(d.rot) || 0)) % 360) + 360) % 360, flipH: !!d.flipH, flipV: !!d.flipV,
    };
  }
  function pathOf(type, w, h, p) {
    const W = w - p, H = h - p, cx = w / 2, cy = h / 2;
    const poly = (pts) => `<polygon points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}"/>`;
    const ngon = (n, rot = -90) => poly(Array.from({ length: n }, (_, i) => { const a = ((rot + (360 / n) * i) * Math.PI) / 180; return [cx + (cx - p) * Math.cos(a), cy + (cy - p) * Math.sin(a)]; }));
    switch (type) {
      case "line": return `<line x1="${p}" y1="${cy}" x2="${W}" y2="${cy}"/>`;
      case "arrow": return `<line x1="${p}" y1="${cy}" x2="${W - 6}" y2="${cy}" marker-end="url(#mg-ah)"/>`;
      case "rect": return `<rect x="${p}" y="${p}" width="${W - p}" height="${H - p}"/>`;
      case "round": { const r = Math.min(w, h) * 0.18; return `<rect x="${p}" y="${p}" width="${W - p}" height="${H - p}" rx="${r}" ry="${r}"/>`; }
      case "ellipse": return `<ellipse cx="${cx}" cy="${cy}" rx="${cx - p}" ry="${cy - p}"/>`;
      case "triangle": return poly([[cx, p], [W, H], [p, H]]);
      case "diamond": return poly([[cx, p], [W, cy], [cx, H], [p, cy]]);
      case "pentagon": return ngon(5);
      case "hexagon": return ngon(6, 0);
      case "star": return poly(Array.from({ length: 10 }, (_, i) => { const a = ((-90 + 36 * i) * Math.PI) / 180, rr = i % 2 ? 0.42 : 1; return [cx + (cx - p) * rr * Math.cos(a), cy + (cy - p) * rr * Math.sin(a)]; }));
      case "bubble": { const r = Math.min(w, h) * 0.16, b = H - h * 0.2; return `<path d="M${p + r},${p} H${W - r} Q${W},${p} ${W},${p + r} V${b - r} Q${W},${b} ${W - r},${b} H${w * 0.42} L${w * 0.26},${H} L${w * 0.3},${b} H${p + r} Q${p},${b} ${p},${b - r} V${p + r} Q${p},${p} ${p + r},${p} Z"/>`; }
      case "blockArrow": return poly([[p, h * 0.3], [w * 0.62, h * 0.3], [w * 0.62, p], [W, cy], [w * 0.62, H], [w * 0.62, h * 0.7], [p, h * 0.7]]);
      case "heart": return `<path d="M${cx},${H} C${w * 0.1},${h * 0.62} ${p},${h * 0.38} ${p},${h * 0.27} C${p},${h * 0.1} ${w * 0.16},${p} ${w * 0.3},${p} C${w * 0.41},${p} ${w * 0.47},${h * 0.07} ${cx},${h * 0.18} C${w * 0.53},${h * 0.07} ${w * 0.59},${p} ${w * 0.7},${p} C${w * 0.84},${p} ${W},${h * 0.1} ${W},${h * 0.27} C${W},${h * 0.38} ${w * 0.9},${h * 0.62} ${cx},${H} Z"/>`;
      case "cloud": return `<path d="M${w * 0.25},${h * 0.85} C${w * 0.06},${h * 0.85} ${w * 0.02},${h * 0.58} ${w * 0.18},${h * 0.5} C${w * 0.12},${h * 0.24} ${w * 0.38},${h * 0.12} ${w * 0.5},${h * 0.28} C${w * 0.58},${h * 0.06} ${w * 0.88},${h * 0.12} ${w * 0.84},${h * 0.4} C${w * 1.0},${h * 0.44} ${w * 0.98},${h * 0.85} ${w * 0.78},${h * 0.85} Z"/>`;
      case "bracket": return `<path d="M${w * 0.18},${p} H${p} V${H} H${w * 0.18} M${w * 0.82},${p} H${W} V${H} H${w * 0.82}"/>`;
      case "frame": { const t = Math.min(w, h) * 0.14; return `<path fill-rule="evenodd" d="M${p},${p} H${W} V${H} H${p} Z M${p + t},${p + t} V${H - t} H${W - t} V${p + t} Z"/>`; }
      default: return `<rect x="${p}" y="${p}" width="${W - p}" height="${H - p}"/>`;
    }
  }
  function svgOf(d, animate = false) {
    const p = Math.max(1, d.sw / 2 + 0.5);
    const line = LINE_TYPES.has(d.type);
    const dash = d.dash === "dash" ? ` stroke-dasharray="${d.sw * 4} ${d.sw * 2.5}"` : d.dash === "dot" ? ` stroke-dasharray="0.1 ${d.sw * 2.2}" stroke-linecap="round"` : "";
    const fill = line ? "none" : d.fill;
    return `<svg class="mg-shape-svg${animate ? " drawing" : ""}" xmlns="http://www.w3.org/2000/svg" width="${d.w}" height="${d.h}" viewBox="0 0 ${d.w} ${d.h}" aria-hidden="true">` +
      `<defs><marker id="mg-ah" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${d.stroke}"/></marker></defs>` +
      `<g fill="${fill}" stroke="${d.stroke === "none" ? "none" : d.stroke}" stroke-width="${d.sw}" stroke-linejoin="round"${dash}${d.shadow ? ' filter="drop-shadow(0 3px 5px rgba(0,0,0,0.25))"' : ""} >${pathOf(d.type, d.w, d.h, p)}</g></svg>`;
  }
  function render(el, animate = false) {
    const d = dataOf(el);
    el.dataset.shape = JSON.stringify(d);
    el.contentEditable = "false";
    el.classList.remove("shape-left", "shape-right", "shape-center");
    if (d.align) el.classList.add(`shape-${d.align}`);
    el.style.width = `${d.w}px`;
    el.style.height = `${d.h}px`;
    const tf = [d.rot ? `rotate(${d.rot}deg)` : "", d.flipH ? "scaleX(-1)" : "", d.flipV ? "scaleY(-1)" : ""].filter(Boolean).join(" ");
    el.style.transform = tf;
    el.innerHTML = svgOf(d, animate) + (d.text ? `<span class="shape-text" style="color:${d.color}">${esc(d.text).replace(/\n/g, "<br>")}</span>` : "");
    if (animate) setTimeout(() => el.querySelector("svg")?.classList.remove("drawing"), 900);
  }
  function update(el, patch, { record = true } = {}) {
    if (record) MG.record();
    el.dataset.shape = JSON.stringify({ ...dataOf(el), ...patch });
    render(el);
    MG.commit();
    window.MGObjects?.place();
    bar.place();
  }

  // ---------------------------------------------------------------- 넣기
  function insert(type) {
    const line = LINE_TYPES.has(type);
    const d = { ...DEFAULT, type, w: line ? 200 : type === "blockArrow" ? 180 : DEFAULT.w, h: line ? 24 : type === "blockArrow" ? 90 : DEFAULT.h };
    if (["star", "heart", "pentagon", "hexagon"].includes(type)) { d.w = 120; d.h = 120; }
    if (line) d.fill = "none";
    // 도형을 고른 채로 또 넣으면 그 도형을 덮어쓰지 않고 바로 뒤에 넣는다
    const cur = window.MGObjects?.selected;
    if (cur && editor.contains(cur)) { const r = document.createRange(); r.setStartAfter(cur); r.collapse(true); window.MGObjects.clear(); MG.selectRange(r); MG.rememberRange(); }
    else MG.restoreRange();
    const id = `shp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    MG.insertHTML(`<figure class="mg-shape" contenteditable="false" data-shape='${esc(JSON.stringify(d))}' id="${id}"></figure>&#8203;`);
    const el = document.getElementById(id);
    if (!el) return;
    el.removeAttribute("id");
    render(el, true);
    MG.commit();
    setTimeout(() => window.MGObjects?.select(el), 60);
  }
  function thumb(type) {
    const d = { ...DEFAULT, type, w: 30, h: LINE_TYPES.has(type) ? 30 : 22, sw: 1.6, fill: LINE_TYPES.has(type) ? "none" : "currentColor", stroke: "currentColor" };
    return svgOf(d).replace('class="mg-shape-svg"', 'class="shape-thumb"').replace(/fill="currentColor"/, 'fill="currentColor" fill-opacity="0.18"');
  }
  function menu(anchor) {
    MG.rememberRange();
    MG.showMenu(anchor, [{ html: `<div class="pm-title">도형</div><div class="shape-gallery">${TYPES.map(([k, l]) => `<button type="button" class="shape-pick" data-shape-pick="${k}" title="${l}">${thumb(k)}<span>${l}</span></button>`).join("")}</div>` }], { className: "shape-pop" });
    document.querySelectorAll("#popover [data-shape-pick]").forEach((b) => (b.onclick = () => { MG.hidePopover(); insert(b.dataset.shapePick); }));
  }

  // ---------------------------------------------------------------- 도형 막대(고르면 위에 뜬다)
  const bar = document.createElement("div");
  bar.className = "shape-bar";
  bar.hidden = true;
  bar.innerHTML = `
    <button type="button" data-sb="fill" title="채우기 색"><i class="sb-sw fill"></i><span>채우기</span></button>
    <button type="button" data-sb="stroke" title="선 색"><i class="sb-sw stroke"></i><span>선</span></button>
    <button type="button" data-sb="width" title="선 굵기">${icon("lineSpacing")}<span class="sb-w">2</span></button>
    <button type="button" data-sb="dash" title="선 종류"><i class="sb-dash"></i></button>
    <button type="button" data-sb="shadow" title="그림자">${icon("copy")}</button>
    <span class="sb-sep"></span>
    <button type="button" data-sb="text" title="글자 넣기(두 번 누르기)">${icon("textBox")}</button>
    <button type="button" data-sb="align" title="배치">${icon("alignCenter")}</button>
    <button type="button" data-sb="rotate" title="회전·대칭">${icon("rotateRight")}</button>
    <button type="button" data-sb="size" title="크기">${icon("paperSize")}</button>
    <span class="sb-sep"></span>
    <button type="button" data-sb="delete" title="지우기" class="danger">${icon("trash")}</button>`;
  document.body.append(bar);
  bar.place = () => {
    const el = window.MGObjects?.selected;
    if (!el || !el.classList.contains("mg-shape") || !editor.contains(el)) { bar.hidden = true; return; }
    const d = dataOf(el);
    bar.querySelector(".sb-sw.fill").style.background = LINE_TYPES.has(d.type) ? "transparent" : d.fill;
    bar.querySelector(".sb-sw.stroke").style.boxShadow = `inset 0 0 0 3px ${d.stroke}`;
    bar.querySelector(".sb-w").textContent = d.sw;
    bar.querySelector("[data-sb=fill]").disabled = LINE_TYPES.has(d.type);
    bar.querySelector("[data-sb=shadow]").setAttribute("aria-pressed", d.shadow);
    bar.querySelector(".sb-dash").dataset.dash = d.dash;
    const r = el.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    if (r.bottom < c.top || r.top > c.bottom) { bar.hidden = true; return; }
    bar.hidden = false;
    const bw = bar.offsetWidth;
    const x = Math.max(c.left + 8, Math.min(r.left + r.width / 2 - bw / 2, c.right - bw - 8));
    let y = r.top - bar.offsetHeight - 58;
    if (y < c.top + 6) y = r.bottom + 16;
    bar.style.left = `${x}px`;
    bar.style.top = `${y}px`;
  };
  bar.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sb]");
    const el = window.MGObjects?.selected;
    if (!b || !el) return;
    const d = dataOf(el);
    const k = b.dataset.sb;
    if (k === "fill") window.MGColor.open(b, { value: d.fill === "none" ? "#ffffff" : d.fill, onPick: (c) => update(el, { fill: c }) });
    else if (k === "stroke") window.MGColor.open(b, { value: d.stroke, onPick: (c) => update(el, { stroke: c }) });
    else if (k === "width") MG.showMenu(b, [0, 1, 2, 3, 4, 6, 8].map((w) => ({ label: w ? `${w} px` : "선 없음", checked: d.sw === w, run: () => update(el, { sw: w, ...(w ? {} : { stroke: d.stroke }) }) })), { title: "선 굵기" });
    else if (k === "dash") MG.showMenu(b, [["solid", "실선"], ["dash", "파선"], ["dot", "점선"]].map(([v, l]) => ({ label: l, checked: d.dash === v, run: () => update(el, { dash: v }) })), { title: "선 종류" });
    else if (k === "shadow") update(el, { shadow: !d.shadow });
    else if (k === "text") editText(el);
    else if (k === "align") MG.showMenu(b, [["", "글자처럼 취급"], ["left", "왼쪽(글 어울림)"], ["center", "가운데"], ["right", "오른쪽(글 어울림)"]].map(([v, l]) => ({ label: l, checked: d.align === v, run: () => update(el, { align: v }) })), { title: "배치" });
    else if (k === "size") sizeDialog(el);
    else if (k === "delete") window.MGObjects.confirmRemove([el]);
  });
  function editText(el) {
    const d = dataOf(el);
    MG.simpleSheet({
      glyph: "textBox", title: "도형에 글자 넣기", ok: "넣기",
      body: `<label class="field"><span>글자</span><textarea class="textarea" name="t" rows="3" autofocus>${esc(d.text)}</textarea></label><label class="field"><span>글자 색</span><input class="input color" type="color" name="c" value="${d.color}"></label>`,
      onSubmit: (f) => update(el, { text: String(f.get("t") || ""), color: String(f.get("c") || d.color) }),
    });
  }
  function sizeDialog(el) {
    const d = dataOf(el);
    MG.simpleSheet({
      glyph: "paperSize", title: "도형 크기", ok: "적용",
      body: `<div class="field-grid"><label class="field"><span>너비(px)</span><input class="input" name="w" type="number" min="16" max="1200" value="${d.w}"></label><label class="field"><span>높이(px)</span><input class="input" name="h" type="number" min="4" max="1600" value="${d.h}"></label></div>`,
      onSubmit: (f) => update(el, { w: num(f.get("w"), d.w), h: num(f.get("h"), d.h) }),
    });
  }
  editor.addEventListener("dblclick", (e) => { const el = e.target.closest(".mg-shape"); if (el && editor.contains(el)) { e.preventDefault(); editText(el); } });
  editor.addEventListener("click", (e) => { const el = e.target.closest(".mg-shape"); if (el && editor.contains(el)) window.MGObjects?.select(el); });
  canvas.addEventListener("scroll", () => bar.place(), { passive: true });
  window.addEventListener("resize", () => bar.place());
  document.addEventListener("mg:object", () => bar.place());

  // 크기 손잡이(객체 고르기 겉 그림의 점)를 끌면 도형 크기가 바뀐다
  function resize(el, w, h) { const d = dataOf(el); el.dataset.shape = JSON.stringify({ ...d, w: Math.round(w), h: Math.round(h) }); render(el); bar.place(); }

  // 불러온 문서·되돌리기 뒤에도 SVG를 다시 그린다
  const fill = (root) => root.querySelectorAll?.(".mg-shape").forEach((el) => { if (!el.querySelector("svg")) render(el); });
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches(".mg-shape")) { if (!n.querySelector("svg")) render(n); } else fill(n); } }).observe(editor, { childList: true, subtree: true });
  document.addEventListener("mg:ready", () => fill(editor));

  // 한글 문서(HWPX) 저장용: 도형을 그림(PNG)으로 바꾼다(글자도 함께 그린다)
  async function toPng(el) {
    const d = dataOf(el);
    const k = 2;
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgOf({ ...d, shadow: false }));
    await img.decode();
    const c = document.createElement("canvas");
    c.width = Math.ceil(d.w * k); c.height = Math.ceil(d.h * k);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    if (d.text) {
      const fs = parseFloat(getComputedStyle(el).fontSize) || 15;
      g.fillStyle = d.color; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `${fs * k}px ${getComputedStyle(el).fontFamily}`;
      const lines = d.text.split(/\r?\n/);
      lines.forEach((t, i) => g.fillText(t, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * fs * 1.35 * k));
    }
    return c.toDataURL("image/png");
  }

  MG.shapeMenu = menu;
  window.MGShape = { insert, menu, render, update, resize, dataOf, toPng, TYPES, isShape: (n) => !!n?.classList?.contains("mg-shape") };
})();
