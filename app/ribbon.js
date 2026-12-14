// 한글식 도구: 탭(파일·편집·보기·입력·서식·쪽·보안·검토·도구)과 도구 줄, 아래 서식 줄, 표·그림을 고르면 뜨는 탭.
// 모양은 애플식(무채색 + 파랑 하나, 아이콘 아래 이름, 누르면 튀어 오름)으로 그리고, 기능 구성은 한글 2024의 탭을 따른다.
"use strict";
(() => {
  const MG = window.MG;
  const { $, esc, icon, editor, paper, canvas, doc, ui, host } = MG;

  const prefs = Object.assign({ ribbon: true, quickCorrect: true, autosave: 5, theme: "system", defaultFont: null, defaultSize: 11, labels: true }, JSON.parse(localStorage.getItem("mg.prefs") || "{}"));
  const savePrefs = () => localStorage.setItem("mg.prefs", JSON.stringify(prefs));
  const view = { edges: true, marks: false, codes: false, lines: false, ruler: false, grid: false };
  for (const [k, on] of Object.entries(view)) document.body.classList.toggle(`v-${k}`, on);
  let tab = "edit";
  let ctx = null;
  let selImg = null;
  let painter = null;
  let prevTab = "edit";

  // ---------------------------------------------------------------- 작은 도구
  const BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,blockquote";
  function selectedBlocks() {
    const note = window.MGNotes?.selection();
    if (note) {
      const blocks = [...note.host.querySelectorAll("p,div")].filter((b) => !b.querySelector("p,div") && (note.range.collapsed ? b.contains(note.range.startContainer) : note.range.intersectsNode(b)));
      return blocks.length ? blocks : [note.host];
    }
    const r = MG.restoreRange();
    const blocks = [...editor.querySelectorAll(BLOCKS)].filter((b) => !b.querySelector(BLOCKS) && (r.collapsed ? b.contains(r.startContainer) : r.intersectsNode(b)));
    if (!blocks.length) { const b = MG.getBlock(r.startContainer); if (b) blocks.push(b); }
    return blocks;
  }
  function eachBlock(fn) { const bs = selectedBlocks(); if (!window.MGNotes?.formatParagraphs(fn)) { bs.forEach(fn); MG.commit(); } MG.reflectFormat?.(); return bs; }
  // Keep each original language/font run intact while formatting its selected text.
  function wrapRange(r, apply) {
    const parts = textNodesIn(r).filter(node => !node.parentElement.closest('.inline-note,.mg-temp,[contenteditable="false"],.trk-del')).map(node => ({
      node, from: node === r.startContainer ? r.startOffset : 0, to: node === r.endContainer ? r.endOffset : node.length,
    })).filter(part => part.to > part.from);
    const spans = [];
    for (const { node, from, to } of parts) {
      if (to < node.length) node.splitText(to);
      const text = from ? node.splitText(from) : node;
      const span = document.createElement("span");
      text.replaceWith(span); span.append(text);
      apply(span);
      spans.push(span);
    }
    return spans;
  }
  // 밑줄·취소선을 고른 색으로 긋는다(한글처럼 밑줄 색과 취소선 색을 따로 둔다). 원래 있던 같은 줄은 걷어 내고 새로 긋는다.
  function decorate(kind, value) {
    const line = kind === "underline" ? "underline" : "line-through";
    const paint = span => { span.style.textDecorationLine = line; if (value) span.style.textDecorationColor = value; };
    if (window.MGNotes?.formatSelection(paint)) { MG.reflectFormat(); return; }
    const redraw = range => {
      window.MGHwpFit?.removeDecoration(range, line);
      return wrapRange(MG.activeRange() || range, paint);
    };
    if (MG.inPickedCells?.((cells, pick) => { for (const cell of cells) { redraw(pick(cell)); } window.MGHwpFit?.fit(); })) return;
    const r = MG.restoreRange();
    if (!r || r.collapsed) { MG.toast("글자를 먼저 골라 주세요.", "warn"); return; }
    MG.record();
    const spans = redraw(r);
    window.MGHwpFit?.fit();
    if (spans.length) { const selection = document.createRange(); selection.setStartBefore(spans[0]); selection.setEndAfter(spans.at(-1)); MG.selectRange(selection); }
    MG.rememberRange();
    MG.commit();
    MG.reflectFormat();
  }
  function styleSelection(apply, { needSelection = true, prepare = null } = {}) {
    if (window.MGNotes?.formatSelection(apply)) return true;
    // 표 칸을 골랐으면 고른 칸마다 글 전체에
    if (MG.inPickedCells?.((cells, pick) => {
      for (const cell of cells) {
        pick(cell); prepare?.();
        const r = document.createRange(); r.selectNodeContents(cell); wrapRange(r, apply);
      }
    })) return true;
    const r = MG.restoreRange();
    if (r.collapsed && needSelection) { MG.toast("글자를 먼저 골라 주세요.", "warn"); return false; }
    const spans = wrapRange(r, apply);
    if (!spans.length) return false;
    const selection = document.createRange();
    selection.setStartBefore(spans[0]); selection.setEndAfter(spans.at(-1)); MG.selectRange(selection);
    MG.rememberRange();
    MG.commit();
    return true;
  }
  function textNodesIn(r) {
    const root = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentNode;
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (r.intersectsNode(n)) out.push(n);
    return out;
  }
  function mapSelectedText(fn) {
    const r = MG.restoreRange();
    if (r.collapsed) { MG.toast("바꿀 글자를 먼저 골라 주세요.", "warn"); return; }
    for (const n of textNodesIn(r)) {
      const s = n === r.startContainer ? r.startOffset : 0;
      const e = n === r.endContainer ? r.endOffset : n.data.length;
      if (s < e) n.data = n.data.slice(0, s) + fn(n.data.slice(s, e)) + n.data.slice(e);
    }
    MG.commit();
  }
  function currentCell() { const r = MG.activeRange() || ui.lastRange; const el = r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement); return el?.closest?.("td,th") && editor.contains(el) ? el.closest("td,th") : null; }
  function currentTable() { return currentCell()?.closest("table") || (selObj?.tagName === "TABLE" ? selObj : null); }
  let selObj = null;
  const flash = (el) => { if (!el) return; el.classList.remove("mg-flash"); void el.offsetWidth; el.classList.add("mg-flash"); setTimeout(() => el.classList.remove("mg-flash"), 900); };
  const sheetBody = (glyph, title, lead, body) => `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon(glyph)}</div><h2>${esc(title)}</h2>${lead ? `<p class="lead">${lead}</p>` : ""}</div>${body}</div>`;
  const sheetFoot = (ok = "적용", extra = "") => `<div class="sheet-foot">${extra}<button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${esc(ok)}</button></div>`;
  const ptVal = (v) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : 0);

  // ---------------------------------------------------------------- 대화 상자들
  function charShapeDialog() {
    // 차트만 골랐으면 글꼴만 고르고, 표 칸을 골랐으면 아래 글자 모양 창 전체를 고른 칸에 적용한다
    const targets = MG.objectFontSelection();
    if (targets && !targets.cells.length) {
      const picker = $("font-family");
      const original = picker.value;
      MG.openSheet({
        html: sheetBody("font", "선택한 개체의 글꼴", "", `<label class="field"><span>글꼴</span><select class="select" name="font">${picker.innerHTML}</select></label>`) + sheetFoot(),
        onOpen: form => { form.elements.font.value = original; },
        onSubmit: data => MG.setObjectFont(targets, data.get("font")),
      });
      return;
    }
    const note = window.MGNotes?.selection();
    const r = note?.range || MG.activeRange() || ui.lastRange;
    const el = r ? (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement) : editor;
    const cs = getComputedStyle(el && (note || editor.contains(el)) ? el : editor);
    const fonts = $("font-family").innerHTML;
    const toHex = (c) => { const m = c.match(/\d+(\.\d+)?/g); if (!m || (m[3] !== undefined && Number(m[3]) === 0)) return null; return "#" + m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, "0")).join(""); };
    const size = Math.round(parseFloat(cs.fontSize) * 75) / 100;
    const spacing = Math.round((parseFloat(cs.letterSpacing) || 0) / parseFloat(cs.fontSize) * 100);
    const decoration = new Set();
    for (let node = el; node && node !== (note ? note.host.parentElement : editor.parentElement); node = node.parentElement) {
      const line = getComputedStyle(node).textDecorationLine;
      for (const value of line.split(/\s+/)) decoration.add(value);
      if (/^(P|DIV|LI|H[1-6]|TD|TH|BLOCKQUOTE)$/.test(node.tagName)) break;
    }
    // 밑줄·취소선 색: 그 줄을 준 곳의 색(없으면 글자 색)
    const lineColor = (line) => {
      for (let node = el; node && node !== (note ? note.host.parentElement : editor.parentElement); node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.textDecorationLine.split(/\s+/).includes(line)) return toHex(style.textDecorationColor);
        if (/^(P|DIV|LI|H[1-6]|TD|TH|BLOCKQUOTE)$/.test(node.tagName)) break;
      }
      return null;
    };
    const effects = { bold: Number(cs.fontWeight) >= 600, italic: cs.fontStyle === "italic", underline: decoration.has("underline"), strike: decoration.has("line-through"), sup: cs.verticalAlign === "super", sub: cs.verticalAlign === "sub", dot: !/^(none|)$/.test(cs.textEmphasisStyle || ""), caps: cs.fontVariantCaps === "small-caps" };
    const initial = { font: $("font-family").value, size, spacing, color: toHex(cs.color) || "#1d1d1f", shade: toHex(cs.backgroundColor) || "#ffffff" };
    initial.ucolor = lineColor("underline") || initial.color;
    initial.scolor = lineColor("line-through") || initial.color;
    const touched = new Set();
    MG.openSheet({
      wide: true,
      html: sheetBody("charShape", "글자 모양", "고른 글자의 글꼴·크기·자간·색과 꾸밈을 한 번에 바꿔요.", `
        <div class="dlg-grid">
          <label class="field span2"><span>글꼴</span><select class="select" name="font">${fonts}</select></label>
          <label class="field"><span>크기 (pt)</span><input class="input" name="size" type="number" min="6" max="96" step="any" value="${size}"></label>
          <label class="field"><span>자간 (%)</span><input class="input" name="spacing" type="number" min="-30" max="100" step="1" value="${spacing}"></label>
          <label class="field"><span>글자 색</span><input class="input color" name="color" type="color" value="${toHex(cs.color) || "#1d1d1f"}"></label>
          <label class="field"><span>음영 색</span><input class="input color" name="shade" type="color" value="${toHex(cs.backgroundColor) || "#ffffff"}"></label>
          <label class="field"><span>밑줄 색</span><input class="input color" name="ucolor" type="color" value="${initial.ucolor}"></label>
          <label class="field"><span>취소선 색</span><input class="input color" name="scolor" type="color" value="${initial.scolor}"></label>
        </div>
        <div class="field"><span>꾸밈</span><div class="chips-row">
          ${[["bold", "굵게"], ["italic", "기울임"], ["underline", "밑줄"], ["strike", "취소선"], ["sup", "위 첨자"], ["sub", "아래 첨자"], ["dot", "강조점"], ["caps", "작은 대문자"], ["shadow", "그림자"], ["outline", "외곽선"]].map(([k, l]) => `<label class="tchip"><input type="checkbox" name="fx" value="${k}"${effects[k] ? " checked" : ""}><span>${l}</span></label>`).join("")}
        </div></div>
        <div class="dlg-preview" id="cs-preview">가나다라 ABC 123 — 글결을 다듬는 문결</div>`) + sheetFoot("적용"),
      onOpen: (f) => {
        f.elements.font.value = initial.font;
        f.addEventListener("change", event => { if (event.target.name) touched.add(event.target.name === "fx" ? event.target.value : event.target.name); });
        const pv = f.querySelector("#cs-preview");
        const paint = () => {
          const fx = new Set(new FormData(f).getAll("fx"));
          pv.style.fontFamily = f.elements.font.value; pv.style.fontSize = `${f.elements.size.value}pt`;
          pv.style.letterSpacing = `${(Number(f.elements.spacing.value) || 0) / 100}em`; pv.style.color = f.elements.color.value;
          pv.style.backgroundColor = f.elements.shade.value.toLowerCase() === "#ffffff" ? "" : f.elements.shade.value;
          pv.style.fontWeight = fx.has("bold") ? "700" : ""; pv.style.fontStyle = fx.has("italic") ? "italic" : "";
          pv.style.textDecoration = [fx.has("underline") && "underline", fx.has("strike") && "line-through"].filter(Boolean).join(" ");
          pv.style.textDecorationColor = fx.has("underline") ? f.elements.ucolor.value : f.elements.scolor.value;
          pv.style.textEmphasis = fx.has("dot") ? "filled dot" : ""; pv.style.fontVariant = fx.has("caps") ? "small-caps" : "";
          pv.style.textShadow = fx.has("shadow") ? "1px 1px 2px rgba(0,0,0,.35)" : fx.has("outline") ? "-0.5px -0.5px 0 #1d1d1f, 0.5px -0.5px 0 #1d1d1f, -0.5px 0.5px 0 #1d1d1f, 0.5px 0.5px 0 #1d1d1f" : "";
          if (fx.has("outline")) pv.style.color = "#ffffff";
        };
        f.addEventListener("input", paint); f.addEventListener("change", paint); paint();
      },
      onSubmit: (data) => {
        const fx = new Set(data.getAll("fx"));
        const shade = String(data.get("shade")).toLowerCase();
        const fields = new Set(Object.keys(initial).filter(key => touched.has(key) || String(data.get(key)) !== String(initial[key])));
        const changedEffects = new Set(Object.keys(effects).concat(["shadow", "outline"]).filter(key => touched.has(key) || Boolean(effects[key]) !== fx.has(key)));
        if (!fields.size && !changedEffects.size) return;
        // 줄 색을 바꾸면 그 줄을 새로 긋는다
        const LINES = [["underline", "underline", "underline", "ucolor"], ["strike", "line-through", "strikeThrough", "scolor"]];
        const recolor = (effect, key) => fx.has(effect) && fields.has(key);
        // A child span with text-decoration:none cannot erase an ancestor's
        // underline. Let the editing engine split the selected source first.
        const undecorate = () => {
          for (const [effect, line, command, key] of LINES) {
            if (!((changedEffects.has(effect) && !fx.has(effect)) || recolor(effect, key))) continue;
            if (window.MGHwpFit?.removeDecoration(MG.activeRange(), line)) continue;
            if (document.queryCommandState(command)) document.execCommand(command, false, null);
          }
        };
        const cells = !note && MG.pickedCells?.();
        if (!note && !cells) {
          const range = MG.restoreRange();
          if (fields.size === 1 && fields.has("size") && !changedEffects.size && MG.blankSizeBlock(range)) {
            MG.setFontSize(data.get("size"));
            return;
          }
          if (range.collapsed) throw new Error("글자를 먼저 골라 주세요.");
          MG.record();
          undecorate();
          MG.rememberRange();
        }
        const ok = styleSelection((s) => {
          if (fields.has("font")) s.style.fontFamily = String(data.get("font")).replace(/"/g, "");
          if (fields.has("size")) s.style.fontSize = `${Math.max(6, Math.min(96, Number(data.get("size")) || 11))}pt`;
          const sp = Number(data.get("spacing")) || 0;
          if (fields.has("spacing")) s.style.letterSpacing = `${sp / 100}em`;
          if (fields.has("color")) s.style.color = String(data.get("color"));
          if (fields.has("shade")) s.style.backgroundColor = shade === "#ffffff" ? "transparent" : shade;
          if (changedEffects.has("bold")) s.style.fontWeight = fx.has("bold") ? "700" : "400";
          if (changedEffects.has("italic")) s.style.fontStyle = fx.has("italic") ? "italic" : "normal";
          const deco = LINES.filter(([effect, , , key]) => fx.has(effect) && (note || changedEffects.has(effect) || recolor(effect, key)));
          const colorOf = key => (fields.has(key) ? String(data.get(key)) : "");
          if (deco.length === 2 && colorOf("ucolor") !== colorOf("scolor")) {
            // 한 덩이에 줄 색은 하나라, 밑줄과 취소선 색이 다르면 취소선을 안쪽 덩이에 긋는다
            s.style.textDecorationLine = "underline";
            if (colorOf("ucolor")) s.style.textDecorationColor = colorOf("ucolor");
            const inner = document.createElement("span");
            inner.append(...s.childNodes); s.append(inner);
            inner.style.textDecorationLine = "line-through";
            if (colorOf("scolor")) inner.style.textDecorationColor = colorOf("scolor");
          } else if (deco.length) {
            s.style.textDecoration = [...new Set([...(s.style.textDecorationLine || "").split(/\s+/).filter(line => /^(underline|line-through)$/.test(line)), ...deco.map(([, line]) => line)])].join(" ");
            const lineColor = deco.map(([, , , key]) => colorOf(key)).find(Boolean);
            if (lineColor) s.style.textDecorationColor = lineColor;
          }
          else if (note && (changedEffects.has("underline") || changedEffects.has("strike"))) s.style.textDecoration = "none";
          if (changedEffects.has("sup") || changedEffects.has("sub")) {
            s.style.verticalAlign = fx.has("sup") ? "super" : fx.has("sub") ? "sub" : "baseline";
            if (fx.has("sup") || fx.has("sub")) s.style.fontSize = "0.7em";
          }
          if (changedEffects.has("dot")) { s.style.setProperty("text-emphasis", fx.has("dot") ? "filled dot" : "none"); if (fx.has("dot")) s.style.setProperty("text-emphasis-position", "over right"); }
          if (changedEffects.has("caps")) s.style.fontVariant = fx.has("caps") ? "small-caps" : "normal";
          if (changedEffects.has("shadow")) s.style.textShadow = fx.has("shadow") ? "1px 1px 2px rgba(0,0,0,.35)" : "none";
          if (changedEffects.has("outline") && fx.has("outline")) { s.style.color = "#ffffff"; s.style.textShadow = "-0.5px -0.5px 0 #1d1d1f, 0.5px -0.5px 0 #1d1d1f, -0.5px 0.5px 0 #1d1d1f, 0.5px 0.5px 0 #1d1d1f"; }
        }, { prepare: cells ? undecorate : null });
        if (!ok) throw new Error("글자를 먼저 골라 주세요.");
        window.MGHwpFit?.fit();
      },
    });
  }

  const ALIGNS = [
    ["justify", "양쪽", "alignJustify"], ["left", "왼쪽", "alignLeft"], ["center", "가운데", "alignCenter"], ["right", "오른쪽", "alignRight"], ["distribute", "배분", "alignDistribute"], ["divide", "나눔", "alignDivide"],
  ];
  function setAlign(kind, block) {
    block.style.removeProperty("text-align-last");
    block.style.removeProperty("text-justify");
    if (kind === "distribute") { block.style.textAlign = "justify"; block.style.setProperty("text-align-last", "justify"); }
    else if (kind === "divide") { block.style.textAlign = "justify"; block.style.setProperty("text-justify", "inter-character"); }
    else block.style.textAlign = kind;
  }
  function alignOf(block) {
    if (!block) return "justify";
    const cs = getComputedStyle(block);
    if (block.style.textAlignLast === "justify" || cs.textAlignLast === "justify") return "distribute";
    if (block.style.getPropertyValue("text-justify") === "inter-character") return "divide";
    const t = cs.textAlign;
    return t === "start" ? "left" : t === "end" ? "right" : t;
  }
  function paraShapeDialog() {
    const b = selectedBlocks()[0];
    const cs = b ? getComputedStyle(b) : null;
    const pt = px => Number(((parseFloat(px) || 0) * .75).toFixed(2));
    const valuePt = prop => b?.style[prop].endsWith("pt") ? parseFloat(b.style[prop]) : pt(cs?.[prop]);
    const leftOf = style => Number((pt(style.marginLeft) + pt(style.paddingLeft) + Math.min(0, pt(style.textIndent))).toFixed(2));
    const points = pt(cs?.fontSize) || 10;
    const indent = cs ? parseFloat(cs.textIndent) || 0 : 0;
    const left = cs ? leftOf(cs) : 0;
    const spacing = window.MGSpacing;
    const current = spacing.read(b);
    const min = mode => mode === "percent" ? 10 : mode === "between" ? 0 : 1;
    const max = mode => mode === "percent" ? 1000 : 720;
    const dirty = new Set();
    let original;
    const cur = alignOf(b);
    MG.openSheet({
      wide: true,
      html: sheetBody("paraShape", "문단 모양", "정렬·여백·첫 줄·줄 간격·문단 간격을 정해요.", `
        <div class="field"><span>정렬</span><div class="seg-mini grow" id="ps-align">${ALIGNS.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === cur}">${l}</button>`).join("")}</div></div>
        <div class="dlg-grid">
          <label class="field"><span>왼쪽 여백 (pt)</span><input class="input" name="ml" type="number" step="any" min="0" max="200" value="${left}"></label>
          <label class="field"><span>오른쪽 여백 (pt)</span><input class="input" name="mr" type="number" step="any" min="0" max="200" value="${cs ? pt(cs.marginRight) : 0}"></label>
          <label class="field"><span>첫 줄</span><select class="select" name="first"><option value="none"${!indent ? " selected" : ""}>보통</option><option value="indent"${indent > 0 ? " selected" : ""}>들여쓰기</option><option value="hang"${indent < 0 ? " selected" : ""}>내어쓰기</option></select></label>
          <label class="field"><span>첫 줄 값 (pt)</span><input class="input" name="fv" type="number" step="any" min="0" max="100" value="${Math.abs(pt(indent)) || 20}"></label>
          <label class="field"><span>줄 간격 방식</span><select class="select" name="line-mode">${Object.entries(spacing.labels).map(([mode,label]) => `<option value="${mode}"${current.mode === mode ? " selected" : ""}>${label} (${mode === "percent" ? "%" : "pt"})</option>`).join("")}</select></label>
          <label class="field"><span>줄 간격</span><input class="input" name="lh" type="number" step="any" min="${min(current.mode)}" max="${max(current.mode)}" value="${current.value}"></label>
          <label class="field"><span>문단 위 (pt)</span><input class="input" name="mt" type="number" step="any" min="0" max="4099" value="${valuePt("marginTop")}"></label>
          <label class="field"><span>문단 아래 (pt)</span><input class="input" name="mb" type="number" step="any" min="0" max="4099" value="${valuePt("marginBottom")}"></label>
        </div>
        <div class="para-preview" id="ps-preview"><div class="pp-ghost"></div><div class="pp-text"></div><div class="pp-ghost"></div></div>`) + sheetFoot("적용"),
      onOpen: (f) => {
        original = new FormData(f);
        let align = cur, priorMode = current.mode;
        const seg = f.querySelector("#ps-align");
        seg.onclick = (e) => { const x = e.target.closest("[data-v]"); if (!x) return; align = x.dataset.v; dirty.add("alignment"); seg.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === x)); paint(); };
        f._align = () => align;
        const pv = f.querySelector(".pp-text");
        pv.textContent = (b?.textContent || "").trim().slice(0, 160) || "문단 모양을 바꾸면 이 미리 보기에서 바로 보여요. 줄 간격과 여백, 첫 줄 들여쓰기가 어떻게 달라지는지 확인해 보세요.";
        const paint = () => {
          const v = (n) => Number(f.elements[n].value) || 0;
          setAlign(align, pv);
          pv.style.marginLeft = `${v("ml") + (f.elements.first.value === "hang" ? v("fv") : 0)}pt`; pv.style.marginRight = `${v("mr")}pt`;
          const first = f.elements.first.value;
          pv.style.textIndent = first === "indent" ? `${v("fv")}pt` : first === "hang" ? `-${v("fv")}pt` : "0";
          pv.style.paddingLeft = "0";
          spacing.apply(pv, f.elements["line-mode"].value, v("lh"));
          pv.style.marginTop = `${v("mt")}pt`; pv.style.marginBottom = `${v("mb")}pt`;
        };
        f.elements["line-mode"].addEventListener("change", () => {
          const mode = f.elements["line-mode"].value, field = f.elements.lh;
          const prior = Number(field.value);
          const height = priorMode === "percent" ? points * prior / 100 :
            priorMode === "between" ? points + prior : priorMode === "minimum" ? Math.max(points, prior) : prior;
          const converted = mode === "percent" ? height * 100 / points : mode === "between" ? height - points : height;
          field.min = min(mode);
          field.max = max(mode);
          field.value = Number(Math.max(min(mode), Math.min(max(mode), converted)).toFixed(2));
          priorMode = mode;
        });
        const edit = e => { if (e.target.name) dirty.add(e.target.name); paint(); };
        f.addEventListener("input", edit); f.addEventListener("change", edit); paint();
      },
      onSubmit: (data) => {
        const align = sheetForm()._align();
        const v = n => Number(data.get(n)) || 0;
        const changed = key => dirty.has(key) || data.get(key) !== original.get(key);
        // 선택 범위에서 건드리지 않은 문단별 값은 그대로 둔다.
        eachBlock(blk => {
          if (dirty.has("alignment")) setAlign(align, blk);
          if (changed("first") || changed("fv") || changed("ml")) {
            const style = getComputedStyle(blk);
            const oldIndent = pt(style.textIndent);
            const first = changed("first") ? data.get("first") : oldIndent < 0 ? "hang" : oldIndent > 0 ? "indent" : "none";
            const amount = changed("fv") || changed("first") ? v("fv") : Math.abs(oldIndent);
            const base = changed("ml") ? v("ml") : leftOf(style);
            blk.style.marginLeft = `${base + (first === "hang" ? amount : 0)}pt`;
            blk.style.textIndent = first === "indent" ? `${amount}pt` : first === "hang" ? `-${amount}pt` : "0pt";
            blk.style.paddingLeft = "";
          }
          if (changed("mr")) blk.style.marginRight = `${v("mr")}pt`;
          if (changed("line-mode") || changed("lh")) spacing.apply(blk, data.get("line-mode"), v("lh"));
          if (changed("mt")) blk.style.marginTop = `${v("mt")}pt`;
          if (changed("mb")) blk.style.marginBottom = `${v("mb")}pt`;
        });
      },
    });
  }
  const sheetForm = () => $("sheet-form");

  function paperDialog() {
    const s = doc.settings;
    const sizes = Object.entries(MG.PAPERS);
    if (s.paper === "custom" && s.paperDimensions) sizes.push(["custom", [s.paperDimensions.width, s.paperDimensions.height]]);
    MG.openSheet({
      wide: true,
      html: sheetBody("paperSize", "편집 용지", "용지 종류와 방향, 여백을 정해요.", `
        <div class="paper-pick">${sizes.map(([k, [w, h]]) => `<label class="pp-card"><input type="radio" name="paper" value="${k}"${k === s.paper ? " checked" : ""}><span class="pp-sheet" style="--w:${w};--h:${h}"></span><strong>${k === "custom" ? "원본 용지" : k}</strong><small>${w} × ${h} mm</small></label>`).join("")}</div>
        <div class="dlg-row">
          <div class="field"><span>용지 방향</span><div class="seg-mini" id="pd-orient"><button type="button" data-v="portrait" aria-pressed="${s.orientation === "portrait"}">${icon("portrait")} 세로</button><button type="button" data-v="landscape" aria-pressed="${s.orientation === "landscape"}">${icon("landscape")} 가로</button></div></div>
        </div>
        <div class="dlg-grid six">${[["top", "위쪽"], ["bottom", "아래쪽"], ["left", "왼쪽"], ["right", "오른쪽"], ["header", "머리말"], ["footer", "꼬리말"]].map(([k, l]) => `<label class="field"><span>${l} (mm)</span><input class="input" name="m-${k}" type="number" min="0" max="1000" step="any" value="${s.margins[k]}"></label>`).join("")}</div>`) + sheetFoot("적용"),
      onOpen: (f) => {
        let orient = s.orientation;
        const seg = f.querySelector("#pd-orient");
        seg.onclick = (e) => { const x = e.target.closest("[data-v]"); if (!x) return; orient = x.dataset.v; seg.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === x)); };
        f._orient = () => orient;
      },
      onSubmit: (data) => {
        const next = { ...s, paper: String(data.get("paper") || "A4"), orientation: sheetForm()._orient() };
        if (next.paper !== s.paper) next.paperDimensions = null;
        next.margins = Object.fromEntries(["top", "bottom", "left", "right", "header", "footer"].map((k) => [k, Math.max(0, Math.min(1000, Number(data.get(`m-${k}`)) || 0))]));
        const { w, h } = MG.pageSize(next);
        if (next.margins.left + next.margins.right > w - 30 || next.margins.top + next.margins.bottom + next.margins.header + next.margins.footer > h - 30) throw new Error("본문이 들어갈 자리가 너무 좁아요. 여백을 줄여 주세요.");
        Object.assign(doc.settings, next);
        MG.renderPage(); MG.commit();
      },
    });
  }
  function pageNumberDialog() {
    const s = doc.settings;
    const shapes = { ...MG.NUMBER_SHAPES };
    if (s.numberShape && !shapes[s.numberShape]) shapes[s.numberShape] = s.numberShape;
    MG.openSheet({
      html: sheetBody("pageNumber", "쪽 번호 매기기", "번호 위치와 모양을 골라요.", `
        <div class="num-pos">${Object.entries(MG.NUMBER_POS).map(([k, p]) => `<label class="np-card"><input type="radio" name="pos" value="${k}"${k === s.numberPos ? " checked" : ""}><span class="np-sheet" data-top="${!!p.top}" style="--al:${p.align}"><i>1</i></span><small>${p.label}</small></label>`).join("")}</div>
        <div class="dlg-grid">
          <label class="field"><span>번호 모양</span><select class="select" name="shape">${Object.entries(shapes).map(([k, l]) => `<option value="${esc(k)}"${k === (s.numberShape || "DIGIT") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
          <label class="field"><span>시작 번호</span><input class="input" name="start" type="number" min="0" max="65535" step="1" value="${s.numberStart ?? 1}" required></label>
          <label class="field"><span>표시 형식</span><select class="select" name="fmt">${Object.entries({ plain: "번호만", dash: "- 번호 -", page: "번호쪽", total: "번호 / 전체" }).map(([k, l]) => `<option value="${k}"${k === s.numberFormat ? " selected" : ""}>${l}</option>`).join("")}</select></label>
          <label class="field"><span>번호 양옆 기호</span><input class="input" name="side" maxlength="16" value="${esc(s.numberSide || "")}"></label>
        </div>
        <label class="row switch-row"><span class="row-title">첫 쪽 번호 감추기</span><span class="switch"><input type="checkbox" name="hideFirst"${s.firstPageVisibility?.number ? " checked" : ""}><span></span></span></label>`) + sheetFoot(s.pageNumbers ? "적용" : "넣기", s.pageNumbers ? '<button type="button" class="btn danger left" data-remove-page-number>쪽 번호 없애기</button>' : ""),
      onOpen: (form) => {
        form.querySelector("[data-remove-page-number]")?.addEventListener("click", () => {
          s.pageNumbers = false;
          MG.renderPage(); MG.commit(); MG.closeSheet();
        });
      },
      onSubmit: (data) => {
        const start = Number(data.get("start")), shape = String(data.get("shape"));
        if (start === 0 && shape !== "DIGIT") throw new Error("문자나 기호로 된 쪽 번호는 1부터 시작할 수 있어요.");
        s.numberPos = String(data.get("pos")); s.numberFormat = String(data.get("fmt")); s.pageNumbers = true;
        s.numberStart = start; s.numberShape = shape; s.numberSide = String(data.get("side")).trim();
        (s.firstPageVisibility ||= {}).number = data.has("hideFirst");
        MG.renderPage(); MG.commit();
      },
    });
  }
  function borderDialog() {
    const s = doc.settings;
    const colors = [null, "#fbfbf8", "#fff8e7", "#f2f7ff", "#f3fbf3", "#fdf3f6", "#f4f4f5"];
    MG.openSheet({
      html: sheetBody("pageBorder", "쪽 테두리·배경", "", `
        <div class="field"><span>테두리</span><div class="seg-mini grow" id="bd-seg">${[["none", "없음"], ["thin", "가는 선"], ["double", "이중선"], ["thick", "굵은 선"]].map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === s.border}">${l}</button>`).join("")}</div></div>
        <div class="field"><span>배경 색</span><div class="swatches big">${colors.map((c) => `<button type="button" class="swatch${c ? "" : " none"}" data-bg="${c || ""}" style="${c ? `background:${c}` : ""}" aria-pressed="${(c || null) === s.pageColor}"></button>`).join("")}</div></div>`) + sheetFoot("적용"),
      onOpen: (f) => {
        let border = s.border, bg = s.pageColor;
        f.querySelector("#bd-seg").onclick = (e) => { const x = e.target.closest("[data-v]"); if (!x) return; border = x.dataset.v; f.querySelectorAll("#bd-seg button").forEach((y) => y.setAttribute("aria-pressed", y === x)); };
        f.querySelectorAll("[data-bg]").forEach((x) => (x.onclick = () => { bg = x.dataset.bg || null; f.querySelectorAll("[data-bg]").forEach((y) => y.setAttribute("aria-pressed", y === x)); }));
        f._v = () => ({ border, bg });
      },
      onSubmit: () => { const { border, bg } = sheetForm()._v(); s.border = border; s.pageColor = bg; MG.renderPage(); MG.commit(); },
    });
  }
  function watermarkDialog() {
    const s = doc.settings;
    MG.openSheet({
      html: sheetBody("watermark", "바탕쪽", "모든 쪽 뒤에 옅게 깔리는 글자예요(인쇄·PDF에도 들어가요).", `
        <label class="field"><span>바탕쪽 글</span><input class="input" name="wm" maxlength="40" value="${esc(s.watermark)}" placeholder="예: 대외비, 초안" autofocus></label>
        <div class="chips-row">${["초안", "대외비", "검토용", "견본", "COPY"].map((t) => `<button type="button" class="chip" data-wm="${t}">${t}</button>`).join("")}</div>`) + sheetFoot("적용", s.watermark ? '<button type="button" class="btn danger left" data-wm-clear>바탕쪽 지우기</button>' : ""),
      onOpen: (f) => {
        f.querySelectorAll("[data-wm]").forEach((x) => (x.onclick = () => { f.elements.wm.value = x.dataset.wm; }));
        const c = f.querySelector("[data-wm-clear]");
        if (c) c.onclick = () => { s.watermark = ""; MG.renderPage(); MG.commit(); MG.closeSheet(); };
      },
      onSubmit: (data) => { s.watermark = String(data.get("wm")).trim(); MG.renderPage(); MG.commit(); },
    });
  }
  function clearCodesDialog() {
    const kinds = [["notes", "각주·미주", "[data-note-kind='footnote'],[data-note-kind='endnote']"], ["memo", "메모", "[data-note-kind='comment']"], ["breaks", "쪽·단 나눔", "hr.manual-break,hr.col-break"], ["bookmarks", "책갈피", ".bookmark,[id^='bookmark-']"], ["links", "하이퍼링크(글은 남김)", "a[href]"], ["shapes", "도형", ".inline-shape"], ["images", "그림", "img"], ["tables", "표(글은 남김)", "table"], ["boxes", "글상자(글은 남김)", ".text-box"]];
    const r = ui.lastRange && !ui.lastRange.collapsed ? ui.lastRange : null;
    const scope = (sel) => [...editor.querySelectorAll(sel)].filter((n) => !r || r.intersectsNode(n));
    MG.openSheet({
      html: sheetBody("clearCodes", "조판 부호 지우기", r ? "고른 범위 안에서 지울 조판 부호를 골라요." : "문서 전체에서 지울 조판 부호를 골라요.", `<div class="group">${kinds.map(([k, l, sel]) => { const n = scope(sel).length; return `<label class="row"><span class="row-title">${l}</span><span class="row-value">${n}개</span><span class="switch"><input type="checkbox" name="k" value="${k}"${n && !["images", "tables"].includes(k) ? " checked" : ""}${n ? "" : " disabled"}><span></span></span></label>`; }).join("")}</div>`) + sheetFoot("지우기"),
      onSubmit: (data) => {
        const picked = new Set(data.getAll("k"));
        let count = 0;
        for (const [k, , sel] of kinds) {
          if (!picked.has(k)) continue;
          for (const n of scope(sel)) {
            count++;
            if (k === "links" || k === "boxes") n.replaceWith(...n.childNodes);
            else if (k === "tables") { const ps = [...n.querySelectorAll("tr")].map((tr) => { const p = document.createElement("p"); p.textContent = [...tr.children].map((c) => c.innerText.trim()).join("  "); return p; }); n.replaceWith(...ps); }
            else n.remove();
          }
        }
        MG.renumberNotes(); MG.commit();
        MG.toast(`조판 부호 ${count}개를 지웠어요.`);
      },
    });
  }
  function convertDialog() {
    const half = (t) => t.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/　/g, " ");
    const full = (t) => t.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, "　");
    const opts = [
      ["upper", "영문 대문자로", (t) => t.toUpperCase()], ["lower", "영문 소문자로", (t) => t.toLowerCase()],
      ["title", "단어 첫 글자만 대문자로", (t) => t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())],
      ["half", "전각 → 반각", half], ["full", "반각 → 전각", full],
      ["quote", "곧은 따옴표 → 둥근 따옴표", (t) => t.replace(/"([^"]*)"/g, "“$1”").replace(/'([^']*)'/g, "‘$1’")],
      ["space", "겹친 빈칸 하나로", (t) => t.replace(/ {2,}/g, " ")],
    ];
    MG.showMenu(document.activeElement?.closest?.(".rb") || document.body, opts.map(([k, l, fn]) => ({ label: l, run: () => mapSelectedText(fn) })), { title: "글자 바꾸기(고른 글자)" });
  }
  function sortDialog() {
    MG.openSheet({
      html: sheetBody("sort", "정렬", "고른 문단(또는 목록 항목)을 순서대로 다시 늘어놓아요.", `
        <div class="field"><span>기준</span><div class="seg-mini grow" id="so-kind"><button type="button" data-v="text" aria-pressed="true">가나다</button><button type="button" data-v="num" aria-pressed="false">숫자</button></div></div>
        <div class="field"><span>순서</span><div class="seg-mini grow" id="so-dir"><button type="button" data-v="asc" aria-pressed="true">오름차순</button><button type="button" data-v="desc" aria-pressed="false">내림차순</button></div></div>`) + sheetFoot("정렬"),
      onOpen: (f) => {
        const st = { kind: "text", dir: "asc" };
        for (const id of ["so-kind", "so-dir"]) f.querySelector(`#${id}`).onclick = (e) => { const x = e.target.closest("[data-v]"); if (!x) return; st[id === "so-kind" ? "kind" : "dir"] = x.dataset.v; x.parentElement.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === x)); };
        f._st = () => st;
      },
      onSubmit: () => {
        const { kind, dir } = sheetForm()._st();
        const blocks = selectedBlocks();
        if (blocks.length < 2) throw new Error("정렬할 문단을 둘 이상 골라 주세요.");
        const parent = blocks[0].parentNode;
        if (blocks.some((b) => b.parentNode !== parent)) throw new Error("같은 수준의 문단끼리 골라 주세요.");
        const num = (t) => { const m = t.match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : Infinity; };
        const sorted = [...blocks].sort((a, b) => (kind === "num" ? num(a.textContent) - num(b.textContent) : a.textContent.trim().localeCompare(b.textContent.trim(), "ko")) * (dir === "asc" ? 1 : -1));
        const anchor = blocks.at(-1).nextSibling;
        for (const b of sorted) parent.insertBefore(b, anchor);
        sorted.forEach(flash);
        MG.commit();
      },
    });
  }
  function dateMenu(anchor) {
    const d = new Date();
    const days = "일월화수목금토";
    const p = (n) => String(n).padStart(2, "0");
    const h = d.getHours();
    const list = [
      `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`, `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]}요일`,
      `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${p(d.getMinutes())}`, `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시 ${d.getMinutes()}분`,
    ];
    MG.showMenu(anchor, list.map((t) => ({ label: t, run: () => MG.exec("insertText", t) })), { title: "날짜·시간 넣기" });
  }
  function rubyDialog() {
    const picked = ui.lastRange && !ui.lastRange.collapsed ? ui.lastRange.toString().trim() : "";
    MG.simpleSheet({
      glyph: "ruby", title: "덧말 넣기", lead: "본말 위(또는 아래)에 작은 글자를 달아요. 한자 읽기나 뜻풀이에 써요.",
      body: `<div class="dlg-grid"><label class="field"><span>본말</span><input class="input" name="base" value="${esc(picked)}" ${picked ? "" : "autofocus"}></label><label class="field"><span>덧말</span><input class="input" name="ruby" ${picked ? "autofocus" : ""}></label></div><div class="field"><span>위치</span><div class="seg-mini grow" id="rb-pos"><button type="button" data-v="over" aria-pressed="true">위</button><button type="button" data-v="under" aria-pressed="false">아래</button></div></div>`,
      ok: "넣기",
      onSubmit: (data) => {
        const base = String(data.get("base")).trim(), rt = String(data.get("ruby")).trim();
        if (!base || !rt) throw new Error("본말과 덧말을 모두 적어 주세요.");
        const under = sheetForm().querySelector('#rb-pos [aria-pressed="true"]')?.dataset.v === "under";
        MG.insertHTML(`<ruby${under ? ' style="ruby-position:under"' : ""}>${esc(base)}<rp>(</rp><rt>${esc(rt)}</rt><rp>)</rp></ruby>&#8203;`);
      },
    });
    sheetForm().querySelector("#rb-pos").onclick = (e) => { const x = e.target.closest("[data-v]"); if (x) x.parentElement.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === x)); };
  }
  function bookmarkDialog() {
    const marks = [...editor.querySelectorAll("[data-bookmark]")];
    MG.simpleSheet({
      glyph: "bookmark", title: "책갈피", lead: "지금 커서 자리에 이름을 달아 두고, 나중에 목록에서 바로 가요.",
      body: `<label class="field"><span>새 책갈피 이름</span><input class="input" name="name" maxlength="60" autofocus></label>${marks.length ? `<div class="group">${marks.map((m, i) => `<button type="button" class="row" data-bm="${i}"><span class="row-icon">${icon("bookmark")}</span><span class="row-title">${esc(m.dataset.bookmark)}</span><span class="row-chevron">${icon("chevronRight")}</span></button>`).join("")}</div>` : ""}`,
      ok: "넣기",
      onSubmit: (data) => {
        const name = String(data.get("name")).trim();
        if (!name) throw new Error("책갈피 이름을 적어 주세요.");
        MG.insertHTML(`<span class="bookmark" id="bookmark-${Date.now().toString(36)}" data-bookmark="${esc(name)}">&#8203;</span>`);
        MG.toast(`‘${name}’ 책갈피를 달았어요.`);
      },
    });
    sheetForm().querySelectorAll("[data-bm]").forEach((x) => (x.onclick = () => { const m = marks[Number(x.dataset.bm)]; MG.closeSheet().then(() => { m.scrollIntoView({ block: "center", behavior: "smooth" }); const r = document.createRange(); r.setStartAfter(m); r.collapse(true); MG.selectRange(r); flash(MG.getBlock(m)); }); }));
  }
  function captionInfo(el) {
    try { return JSON.parse(el?.dataset.hwpCaption || "{}") || {}; }
    catch { return {}; }
  }
  function nextCaptionNumber(kind) {
    // 중간 캡션을 지웠을 때 남은 마지막 번호와 겹치지 않게 한다. 표와 그림은 따로 센다.
    const used = new Set();
    let last = 0;
    for (const p of editor.querySelectorAll(".caption,.doc-style-object-caption")) {
      const num = captionInfo(p.querySelector("span[data-hwp-caption]"));
      const match = /^(표|그림)\s*(\d+)/.exec(p.textContent.trimStart());
      const number = match?.[1] === kind ? Number(match[2]) :
        (kind === "표" ? num.kind === "TABLE" : ["FIGURE", "PICTURE"].includes(num.kind)) ? num.number : null;
      if (!Number.isInteger(number) || number < 1 || number > 65535) continue;
      used.add(number); last = Math.max(last, number);
    }
    if (last < 65535) return last + 1;
    for (let n = 1; n <= 65535; n++) if (!used.has(n)) return n;
    return last + 1;
  }
  function captionAdd() {
    const target = selImg || currentTable();
    if (doc.settings.readOnly || target?.closest(".locked") || (target && !editor.contains(target))) return;
    const kind = target?.tagName === "IMG" ? "그림" : target ? "표" : null;
    const p = document.createElement("p");
    MG.styleParagraph(p, MG.STYLES.find(st => st.id === "caption"));
    if (!target) { p.textContent = "캡션"; MG.insertHTML(p.outerHTML); return; }
    const objectKind = kind === "그림" ? "pic" : "tbl";
    let block = target.tagName === "IMG" ? (target.closest("p,h1,h2,h3,h4,h5,h6,blockquote") || target) : target;
    // HWPX에서 연 표는 문단 서식이 있는 div 안에 있고, 캡션은 그 div 앞이나 뒤에 있다.
    const wrapper = block.parentElement;
    if (block.tagName === "TABLE" && wrapper !== editor && wrapper.matches("div") && wrapper.firstElementChild === block && wrapper.lastElementChild === block) block = wrapper;
    const existing = [block.previousElementSibling, block.nextElementSibling].find((el, index) => {
      if (!el?.matches(".doc-style-object-caption")) return false;
      const info = captionInfo(el);
      if (info.kind && info.kind !== objectKind) return false;
      return index === 0 ? ["TOP", "LEFT"].includes(info.side) : !info.side || ["BOTTOM", "RIGHT"].includes(info.side);
    });
    if (existing) {
      if (selImg) selectImage(null);
      window.MGObjects?.clear();
      window.MGObjects?.clearCells();
      const r = new Range(); r.selectNodeContents(existing); r.collapse(false); MG.selectRange(r, true);
      return;
    }
    if (selImg) selectImage(null);
    window.MGObjects?.clear();
    window.MGObjects?.clearCells();
    MG.record();
    p.classList.add("doc-style-object-caption");
    p.dataset.hwpCaption = JSON.stringify({ kind: objectKind, side: "BOTTOM", index: 0 });
    const n = nextCaptionNumber(kind);
    const num = document.createElement("span");
    num.dataset.hwpCaption = JSON.stringify({ kind: kind === "그림" ? "PICTURE" : "TABLE", number: n, format: "DIGIT" });
    num.textContent = String(n);
    p.append(kind + " ", num, ". ");
    block.after(p);
    const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); MG.selectRange(r);
    flash(p); MG.commit();
  }
  async function insertFileContent() {
    const r = await host.doc.open(null);
    if (!r || r.cancelled) return;
    if (r.encrypted) { MG.toast("암호가 걸린 문서는 끼워 넣을 수 없어요. 먼저 열어서 암호를 풀어 주세요.", "warn"); return; }
    MG.restoreRange();
    window.MGAI?.insertWithEffect(MG.sanitize(r.html || ""));
    MG.toast(`‘${r.title}’을 끼워 넣었어요.`);
  }
  function docInfo() {
    const text = editor.innerText;
    const items = [
      ["글자(빈칸 포함)", Array.from(text.replace(/\n/g, "")).length], ["글자(빈칸 빼고)", Array.from(text.replace(/\s/g, "")).length], ["어절", (text.trim().match(/\S+/g) || []).length],
      ["문단", [...editor.querySelectorAll(BLOCKS)].filter((b) => b.textContent.trim()).length], ["쪽", ui.pages || 1], ["원고지(200자)", Math.ceil(Array.from(text.replace(/\n/g, "")).length / 200)],
      ["표", editor.querySelectorAll("table").length], ["그림", editor.querySelectorAll("img").length], ["각주·미주", editor.querySelectorAll("[data-note-kind='footnote'],[data-note-kind='endnote']").length], ["메모", editor.querySelectorAll("[data-note-kind='comment']").length],
    ];
    const location = doc.path || doc.sourcePath;
    MG.openSheet({
      cls: "docinfo",
      html: `<div class="sheet-body">
        <div class="docinfo-head"><span aria-hidden="true">${icon("info")}</span><h2>문서 정보</h2></div>
        <p class="docinfo-name">${esc(doc.title || "제목 없는 문서")}</p>
        ${location ? `<details class="docinfo-path"><summary>파일 위치</summary><div class="docinfo-location" tabindex="0" role="region" aria-label="파일 위치"><code>${esc(location)}</code></div></details>` : '<p class="docinfo-unsaved">아직 저장하지 않은 문서</p>'}
        <div class="stats docinfo-stats">${items.map(([label, value]) => `<div class="stat"><strong>${MG.nf(value)}</strong><span>${label}</span></div>`).join("")}</div>
      </div><div class="sheet-foot"><button type="submit" class="btn primary">닫기</button></div>`,
    });
  }
  function passwordDialog() {
    MG.simpleSheet({
      glyph: "lock", title: doc.password ? "문서 암호 바꾸기" : "문서 암호 설정", lead: "저장할 때 본문을 암호로 잠가요. 암호를 잊으면 문결도 열 수 없어요.",
      body: `<label class="field"><span>새 암호(5자 이상)</span><input class="input" type="password" name="a" autofocus></label><label class="field"><span>한 번 더</span><input class="input" type="password" name="b"></label>${doc.password ? '<button type="button" class="btn danger" data-pw-clear>암호 풀기</button>' : ""}`,
      ok: "설정",
      onSubmit: (data) => {
        const a = String(data.get("a")), b = String(data.get("b"));
        if (a.length < 5) throw new Error("암호는 5자 이상으로 해 주세요.");
        if (a !== b) throw new Error("두 암호가 달라요.");
        doc.password = a; MG.commit();
        MG.toast("문서 암호를 걸었어요. 저장하면 잠겨요.");
      },
    });
    const c = sheetForm().querySelector("[data-pw-clear]");
    if (c) c.onclick = () => { doc.password = null; MG.commit(); MG.closeSheet(); MG.toast("문서 암호를 풀었어요. 저장하면 반영돼요."); };
  }
  function privacyProtect() {
    const rules = [
      ["이메일", /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[a-z]{2,})/gi, (m, a, d) => `${a}***${d}`],
      ["휴대전화", /(01[016789])[ -]?(\d{3,4})[ -]?(\d{4})/g, (m, a, _b, c) => `${a}-****-${c}`],
      ["주민등록번호", /(\d{6})[- ]?([1-8])\d{6}/g, (m, a, b) => `${a}-${b}******`],
      ["계좌번호", /\d{2,6}-\d{2,6}-\d{2,8}/g, (m) => m.replace(/\d(?=[\d-]{4})/g, "*")],
    ];
    const found = rules.map(([l, re]) => [l, (editor.innerText.match(re) || []).length]);
    const total = found.reduce((s, [, n]) => s + n, 0);
    MG.simpleSheet({
      glyph: "mask", title: "개인 정보 보호", lead: total ? `개인 정보로 보이는 글 ${total}개를 ●·* 로 가려요.` : "가릴 개인 정보를 찾지 못했어요.",
      body: `<div class="group">${found.map(([l, n]) => `<div class="row"><span class="row-title">${l}</span><span class="row-value">${n}개</span></div>`).join("")}</div>`,
      ok: total ? "모두 가리기" : "확인", cancel: total ? "취소" : null,
      onSubmit: () => {
        if (!total) return;
        const w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) { let t = n.data; for (const [, re, fn] of rules) t = t.replace(re, fn); if (t !== n.data) n.data = t; }
        MG.commit(); MG.toast(MG.shortcutLabel("개인 정보를 가렸어요. 되돌리려면 Ctrl+Z"));
      },
    });
  }
  function tocBuild(refresh = false) {
    if (refresh) return window.MGToc?.refresh().catch(MG.report);
    window.MGToc?.open();
  }

  function tableCalc(kind) {
    const cell = currentCell();
    if (!cell) { MG.toast("계산할 칸(결과를 넣을 칸)에 커서를 두세요.", "warn"); return; }
    const { grid, positions } = window.MGTableResize.gridOf(cell.closest("table"));
    const pos = positions.get(cell);
    if (!pos) return;
    const nums = [];
    for (let r = 0; r < pos.r; r++) { const c = grid[r]?.[pos.c]; if (c && c !== cell) { const v = Number(c.innerText.replace(/[,\s원%]/g, "")); if (c.innerText.trim() && Number.isFinite(v)) nums.push(v); } }
    if (!nums.length) for (let c = 0; c < pos.c; c++) { const x = grid[pos.r]?.[c]; if (x && x !== cell) { const v = Number(x.innerText.replace(/[,\s원%]/g, "")); if (x.innerText.trim() && Number.isFinite(v)) nums.push(v); } }
    if (!nums.length) { MG.toast("위나 왼쪽 칸에 숫자가 없어요.", "warn"); return; }
    const sum = nums.reduce((a, b) => a + b, 0);
    const val = kind === "avg" ? sum / nums.length : kind === "count" ? nums.length : sum;
    cell.textContent = Number.isInteger(val) ? val.toLocaleString("ko-KR") : val.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
    flash(cell); MG.commit();
  }
  function prefsDialog() {
    MG.openSheet({
      html: sheetBody("gear", "환경 설정", "", `
        <div class="group">
          <label class="row"><span class="row-title">실시간 맞춤법 밑줄</span><span class="switch"><input type="checkbox" name="proof"${ui.proof ? " checked" : ""}><span></span></span></label>
          <label class="row"><span class="row-title">빠른 교정(띄어 쓸 때 맞춤법 자동 고침)</span><span class="switch"><input type="checkbox" name="qc"${prefs.quickCorrect ? " checked" : ""}><span></span></span></label>
          <label class="row"><span class="row-title">글을 고르면 작은 도구창 띄우기</span><span class="switch"><input type="checkbox" name="selbar"${prefs.selbar !== false ? " checked" : ""}><span></span></span></label>
          <label class="row"><span class="row-title">자동 저장 때 원본 한글 문서에도 저장<small style="display:block;font-size:11px;color:var(--text-3);font-weight:500">한 번 저장했거나 연 .hwpx·.mgy 문서</small></span><span class="switch"><input type="checkbox" name="autoorig"${prefs.autosaveOriginal !== false ? " checked" : ""}><span></span></span></label>
          <label class="row"><span class="row-title">도구 이름 보이기</span><span class="switch"><input type="checkbox" name="labels"${prefs.labels ? " checked" : ""}><span></span></span></label>
          <label class="row"><span class="row-title">자동 저장<small style="display:block;font-size:11px;color:var(--text-3);font-weight:500">되살리기용 사본 · 쉬는 30초 뒤에도</small></span><select class="select" name="auto">${[[0, "끄기"], [1, "1분마다"], [3, "3분마다"], [5, "5분마다"], [10, "10분마다"], [30, "30분마다"]].map(([v, l]) => `<option value="${v}"${Number(prefs.autosave) === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
          <label class="row"><span class="row-title">화면 테마</span><select class="select" name="theme">${[["system", "시스템 따라가기"], ["light", "밝게"], ["dark", "어둡게"]].map(([v, l]) => `<option value="${v}"${prefs.theme === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
        </div>
        <p class="hint">자동 저장은 되살리기용 사본을 남기고, 위 설정이 켜져 있으면 원본 문서에도 저장해요. 저장하면 아래 상태 줄에 잠깐 알려 줘요.</p>`) + sheetFoot("저장"),
      onSubmit: (data) => {
        ui.proof = data.has("proof"); $("proof-toggle").checked = ui.proof; MG.refreshProof();
        prefs.quickCorrect = data.has("qc"); prefs.labels = data.has("labels"); prefs.selbar = data.has("selbar"); prefs.autosaveOriginal = data.has("autoorig"); if (!prefs.selbar) MG.hideSelbar(); prefs.autosave = Number(data.get("auto")) || 0; prefs.theme = String(data.get("theme"));
        savePrefs(); applyPrefs(); host.setTheme?.(prefs.theme);
      },
    });
  }
  // 2.6.29: 작은 도구창을 오른쪽 클릭하면 그 자리에서 바로 끌 수 있다(다시 켜는 곳은 환경 설정)
  $("selbar").addEventListener("contextmenu", (e) => {
    if (e.target.closest("input")) return;
    e.preventDefault();
    MG.showMenu(e.target.closest("button") || $("selbar"), [
      { label: "작은 도구창 끄기", icon: "eyeOff", run: () => { prefs.selbar = false; savePrefs(); MG.hideSelbar(); MG.toast("작은 도구창을 껐어요. 환경 설정에서 다시 켤 수 있어요."); } },
      { label: "환경 설정…", icon: "gear", run: prefsDialog },
    ]);
  });
  let autosaveTimer = 0;
  function applyPrefs() {
    document.body.classList.toggle("no-labels", !prefs.labels);
    clearInterval(autosaveTimer);
    // 자동 저장은 autosave.js가 되살리기용 사본으로 한다(원본은 덮어쓰지 않는다)
    document.dispatchEvent(new CustomEvent("mg:prefs"));
  }

  // ---------------------------------------------------------------- 표 도구
  // 열을 더하고 뺄 때 HWPX 저장에도 쓰이는 colgroup을 같은 순서로 맞춘다.
  // 한 칸만 쪼갤 때는 그 열 너비만 반으로 나누고 다른 열의 너비는 그대로 둔다.
  function editColumns(table, index, op) {
    const cols = [...table.querySelectorAll(":scope > colgroup > col, :scope > col")];
    if (!cols.length && op !== "split") return;
    let { tracks } = window.MGTableResize.snapshot(table);
    if (op === "colDel") tracks = tracks.filter((_, i) => !index.has(i));
    else if (op === "split") tracks.splice(index, 1, tracks[index] / 2, tracks[index] / 2);
    else tracks.splice(index, 0, tracks[op === "colRight" ? index - 1 : index]);
    const total = tracks.reduce((a, b) => a + b, 0);
    if (!(total > 0)) return;
    const group = document.createElement("colgroup");
    for (const width of tracks) {
      const col = document.createElement("col");
      col.style.width = `${width / total * 100}%`;
      group.append(col);
    }
    for (const el of table.querySelectorAll(":scope > colgroup, :scope > col")) el.remove();
    table.insertBefore(group, [...table.children].find(el => el.tagName !== "CAPTION") || null);
  }
  function deletionBands(table, positions, cell, rowMode) {
    const block = window.MGObjects.cellBlock(), pos = positions.get(cell);
    if (!block || block.focus.closest("table") !== table) return new Set([rowMode ? pos.r : pos.c]);
    const { cells, anchor, focus, part } = block;
    const picked = new Set(cells);
    // 병합된 칸이 드래그 영역 중간에 일부 걸쳐도 고르지 않은 줄·칸까지 없애지 않는다.
    if (part === (rowMode ? "row" : "column") || anchor !== focus) {
      const rect = window.MGObjects.cellRectangle(anchor, focus);
      if (part || (rect.length === picked.size && rect.every(c => picked.has(c)))) {
        const a = positions.get(anchor), b = positions.get(focus);
        const start = rowMode ? Math.min(a.r, b.r) : Math.min(a.c, b.c);
        const end = rowMode ? Math.max(a.r + a.rs, b.r + b.rs) : Math.max(a.c + a.cs, b.c + b.cs);
        return new Set(Array.from({ length: end - start }, (_, i) => start + i));
      }
    }
    const bands = window.MGTableResize.indices({ positions }, cells);
    return new Set(rowMode ? bands.rows : bands.columns);
  }
  function tableOp(op) {
    const table = window.MGObjects?.selected?.tagName === "TABLE" ? window.MGObjects.selected : currentTable();
    if (!table || !editor.contains(table)) { MG.toast("표 안에 커서를 두세요.", "warn"); return; }
    if (doc.settings.readOnly || table.closest(".locked,[contenteditable=false]")) return;
    // 구조를 바꾸기 전의 좌표로만 작업한다. 병합을 풀고 나서 다시 읽으면 옆 칸이 이미 왼쪽으로 밀려 있다.
    const { grid, positions, rows, count: cols } = window.MGTableResize.gridOf(table);
    const cell = currentCell(), pos = positions.get(cell);
    if (!pos && !["tableDel", "headerRow", "merge", "valign"].includes(op)) {
      MG.toast("편집할 칸 안에 커서를 두세요.", "warn"); return;
    }
    if (!rows.length && op !== "tableDel") return;
    const newCell = (source, tag = "td") => {
      const x = document.createElement(tag);
      if (source) window.MGTableKeys.inheritFont(source, x);
      x.innerHTML = "<br>";
      return x;
    };
    // 세로로 합쳐진 칸은 현재 줄의 DOM에 없으므로, 원래 이 줄에서 시작하는 첫 오른쪽 칸을 찾는다.
    const rightOf = (row, col) => [...row.cells].find(c => positions.get(c)?.c >= col) || null;
    let addedRow;
    if (op === "cellClear") {
      const block = window.MGObjects.cellBlock();
      window.MGTableKeys.clearBlock(block || { cells: [cell], anchor: cell, focus: cell });
      return;
    }
    if (op === "rowAbove" || op === "rowBelow") {
      const at = op === "rowAbove" ? pos.r : pos.r + pos.rs;
      const row = document.createElement("tr");
      addedRow = row;
      let focus;
      for (let c = 0; c < cols; c++) {
        const above = grid[at - 1]?.[c], p = positions.get(above);
        if (p && p.r + p.rs > at) {
          if (p.c === c) above.rowSpan = p.rs + 1;
          continue;
        }
        if (p && above.rowSpan !== p.rs) above.rowSpan = p.rs;
        const x = newCell(op === "rowAbove" ? grid[at]?.[c] : above);
        if (c === pos.c) focus = x;
        row.append(x);
      }
      if (op === "rowAbove") rows[at].before(row); else rows[at - 1].after(row);
      window.MGFormula?.shiftReferences(table, grid, true, at);
      flash(row); focusCell(focus || row.cells[0]);
    } else if (op === "colLeft" || op === "colRight") {
      const at = op === "colLeft" ? pos.c : pos.c + pos.cs;
      editColumns(table, at, op);
      for (const [r, row] of rows.entries()) {
        const left = grid[r][at - 1], p = positions.get(left);
        if (p && p.c + p.cs > at) {
          if (p.r === r) left.colSpan = p.cs + 1;
          continue;
        }
        const source = grid[r][op === "colLeft" ? at : at - 1];
        const x = newCell(source, source?.tagName);
        row.insertBefore(x, rightOf(row, at));
        flash(x);
      }
      window.MGFormula?.shiftReferences(table, grid, false, at);
    } else if (op === "rowDel" || op === "colDel") {
      const rowMode = op === "rowDel", count = rowMode ? rows.length : cols;
      const removed = deletionBands(table, positions, cell, rowMode);
      if (removed.size === count) {
        window.MGObjects.confirmRemove([table], { title: rowMode ? "모든 줄을 지우면 표도 사라져요. 표를 지울까요?" : "모든 열을 지우면 표도 사라져요. 표를 지울까요?" });
        return;
      }
      window.MGObjects.clearCells();
      if (!rowMode) editColumns(table, removed, op);
      for (const [ref, p] of positions) {
        const start = rowMode ? p.r : p.c, span = rowMode ? p.rs : p.cs;
        let first, kept = 0;
        for (let i = start; i < start + span; i++) {
          if (removed.has(i)) continue;
          first ??= i;
          kept++;
        }
        if (kept === span) continue;
        if (!kept) ref.remove();
        else if (rowMode) {
          ref.rowSpan = kept;
          // 병합의 첫 줄이 사라지면 처음 남는 줄의 원래 열로 옮긴다.
          if (first !== start) rows[first].insertBefore(ref, rightOf(rows[first], p.c));
        } else ref.colSpan = kept;
      }
      if (rowMode) for (const i of removed) rows[i].remove();
      const next = Math.min(Math.min(...removed), count - removed.size - 1);
      const after = window.MGTableResize.gridOf(table);
      focusCell(after.grid[rowMode ? next : pos.r]?.[rowMode ? pos.c : next] || table.querySelector("td,th"));
      window.MGFormula?.shiftReferences(table, grid, rowMode, null, removed);
    } else if (op === "merge") {
      const cells = selectedCells(table);
      if (cells.length < 2) { MG.toast("합칠 칸을 두 개 이상 골라 주세요.", "warn"); return; }
      const ps = cells.map(c => positions.get(c));
      const r0 = Math.min(...ps.map(p => p.r)), r1 = Math.max(...ps.map(p => p.r + p.rs - 1));
      const c0 = Math.min(...ps.map(p => p.c)), c1 = Math.max(...ps.map(p => p.c + p.cs - 1));
      const keep = grid[r0][c0];
      if (rows[r0].parentElement !== rows[r1].parentElement) {
        MG.toast("머리행과 본문처럼 서로 다른 행 그룹을 가로질러 합칠 수 없어요.", "warn");
        return;
      }
      const picked = new Set(cells), ordered = new Set();
      for (let y = r0; y <= r1; y++) {
        for (let x = c0; x <= c1; x++) {
          const ref = grid[y]?.[x];
          if (!picked.has(ref)) { MG.toast("합칠 칸을 사각형으로 골라 주세요.", "warn"); return; }
          ordered.add(ref);
        }
      }
      // innerText가 비어 있어도 그림·도형·수식·각주가 있을 수 있다. 기존 노드를 옮겨 보존한다.
      const parts = [...ordered].filter(c => c.dataset.formula || c.innerText.trim() || c.querySelector("img,table,figure,hr,.mg-eq,.inline-note,[data-bookmark]"));
      const hasFormula = parts.some(c => c.dataset.formula);
      if (hasFormula) window.MGFormula.recalcAll();
      const contents = document.createDocumentFragment();
      const base = getComputedStyle(keep);
      // 칸을 옮기기 전에 맨 왼쪽 위 칸과 다른 글꼴·굵기·크기를 읽어 둔다.
      const formats = parts.map(c => {
        const style = getComputedStyle(c);
        return ["font-family", "font-weight", "font-size", "font-style"]
          .filter(p => style.getPropertyValue(p) !== base.getPropertyValue(p))
          .map(p => [p, c.style.getPropertyValue(p) || style.getPropertyValue(p)]);
      });
      for (const [i, c] of parts.entries()) {
        if (contents.hasChildNodes()) contents.append(document.createElement("br"));
        window.MGTableKeys.carryTextStyle(c, formats[i]);
        while (c.firstChild) contents.append(c.firstChild);
      }
      for (const c of ordered) if (c !== keep) c.remove();
      keep.replaceChildren(contents.hasChildNodes() ? contents : document.createElement("br"));
      keep.colSpan = c1 - c0 + 1; keep.rowSpan = r1 - r0 + 1;
      // 계산식은 셀 전체를 덮어쓰며, 자리가 바뀌면 위·왼쪽 등의 참조 대상도 바뀐다.
      // 원래 자리의 단독 식도 빈 참조 칸을 흡수하면 자기 자신을 가리킬 수 있다.
      if (hasFormula && (parts.length > 1 || parts[0] !== keep ||
          (!keep.classList.contains("fx-err") && window.MGFormula.evalIn(keep).err === "#순환"))) {
        delete keep.dataset.formula; delete keep.dataset.fmt;
        keep.removeAttribute("title"); keep.classList.remove("fx-err");
        MG.toast("셀을 합쳐도 내용이 바뀌지 않도록 계산식은 표시된 값으로 남겼어요.");
      }
      flash(keep); focusCell(keep);
    } else if (op === "split") {
      const { cs, rs } = pos;
      if (cs === 1 && rs === 1) {
        editColumns(table, pos.c, op);
        const x = newCell(cell, cell.tagName); cell.after(x);
        for (const ref of new Set(grid.map(row => row[pos.c]))) {
          if (ref && ref !== cell) ref.colSpan++;
        }
        window.MGFormula?.shiftReferences(table, grid, false, pos.c + 1);
        flash(x);
      } else {
        cell.colSpan = 1; cell.rowSpan = 1;
        for (let i = 0; i < rs; i++) {
          const row = rows[pos.r + i], before = rightOf(row, pos.c + cs);
          for (let j = i === 0 ? 1 : 0; j < cs; j++) row.insertBefore(newCell(cell, cell.tagName), before);
        }
        flash(cell);
      }
      focusCell(cell);
    } else if (op === "headerRow") {
      const first = rows[0], toTh = first.cells[0]?.tagName !== "TH";
      window.MGObjects?.clearCells();
      for (const c of [...first.cells]) {
        const x = document.createElement(toTh ? "th" : "td");
        for (const a of c.attributes) x.setAttribute(a.name, a.value);
        while (c.firstChild) x.append(c.firstChild);
        c.replaceWith(x);
        if (c === cell) focusCell(x);
      }
      flash(first);
    } else if (op === "tableDel") {
      table.remove();
    } else if (op === "valign") {
      const cells = selectedCells(table);
      const v = cells[0]?.style.verticalAlign === "middle" ? "" : "middle";
      cells.forEach((c) => { c.style.verticalAlign = v; });
    }
    MG.commit();
    refreshContext();
    return addedRow;
  }
  function selectedCells(table) {
    const picked = window.MGObjects?.selectedCells(table);
    if (picked?.length) return picked;
    const r = MG.activeRange() || ui.lastRange;
    const cells = [...table.rows].flatMap((row) => [...row.cells]).filter((cell) => r && r.intersectsNode(cell));
    return cells.length ? cells : [currentCell()].filter(Boolean);
  }
  function focusCell(c) { if (!c) return; const r = document.createRange(); r.selectNodeContents(c); r.collapse(true); MG.selectRange(r); }
  function tableSizeDialog() {
    const table = currentTable();
    if (!table) { MG.toast("표 안에 커서를 두세요.", "warn"); return; }
    MG.rememberRange();
    const range = ui.lastRange?.cloneRange();
    const rows = [...table.rows];
    const cs = getComputedStyle(table);
    const rect = table.getBoundingClientRect();
    const zoom = ui.zoom / 100 || 1;
    const widthPx = parseFloat(cs.width) || rect.width / zoom;
    const rowHeights = rows.map((row) => parseFloat(getComputedStyle(row).height) || row.offsetHeight || 1);
    const heightPx = parseFloat(cs.height) || rowHeights.reduce((sum, height) => sum + height, 0);
    const displaySize = (pixels, value) => {
      const mm = value.endsWith("mm") ? parseFloat(value) : NaN;
      return Math.abs(pixels - mm * MG.MM) <= 1 ? mm : pixels / MG.MM;
    };
    const width = Number(displaySize(widthPx, table.style.width).toFixed(2));
    const height = Number(displaySize(heightPx, table.style.height).toFixed(2));
    const columns = [...table.querySelectorAll(":scope > colgroup > col, :scope > col")];
    const columnWidths = columns.map((column) => parseFloat(getComputedStyle(column).width) || column.offsetWidth);
    const cellWidths = rows.flatMap((row) => [...row.cells]).map((cell) => [cell, parseFloat(getComputedStyle(cell).width)]);
    const restore = () => {
      if (range && editor.contains(range.startContainer) && editor.contains(range.endContainer)) MG.selectRange(range);
      refreshContext();
      window.MGObjects?.place();
    };
    MG.openSheet({
      html: sheetBody("tableStyle", "표 크기", "내용에 필요한 최소 높이를 유지합니다.", `
        <div class="dlg-grid">
          <label class="field"><span>너비 (mm)</span><input class="input" name="width" type="number" min="1" max="2000" step="any" value="${width}" required autofocus></label>
          <label class="field"><span>높이 (mm)</span><input class="input" name="height" type="number" min="1" max="2000" step="any" value="${height}" required></label>
        </div>`) + sheetFoot("적용"),
      onCancel: restore,
      onSubmit: async (data) => {
        const nextWidth = Number(data.get("width")), nextHeight = Number(data.get("height"));
        if (![nextWidth, nextHeight].every((value) => Number.isFinite(value) && value >= 1 && value <= 2000)) throw new Error("너비와 높이를 1~2000mm 안에서 적어 주세요.");
        if (!editor.contains(table)) throw new Error("크기를 바꿀 표가 문서에 없어요.");
        if (nextWidth !== width || nextHeight !== height) {
          MG.record();
          if (nextWidth !== width) {
            columns.forEach((column, index) => {
              if (columnWidths[index] > 0 && !column.style.width.endsWith("%")) column.style.width = `${columnWidths[index] / widthPx * 100}%`;
            });
            cellWidths.forEach(([cell, cellWidth]) => {
              if ((cell.style.width || cell.hasAttribute("width")) && !cell.style.width.endsWith("%") && cellWidth > 0) cell.style.width = `${cellWidth / widthPx * 100}%`;
            });
            table.classList.remove("tbl-auto");
            table.style.width = `${nextWidth}mm`;
            table.style.maxWidth = "none";
          }
          if (nextHeight !== height) {
            const total = rowHeights.reduce((sum, value) => sum + value, 0);
            const overhead = Math.max(0, heightPx - total) / MG.MM;
            const rowHeight = Math.max(0.01, nextHeight - overhead);
            const heights = rowHeights.map((value) => value / total * rowHeight);
            rows.forEach((row, index) => {
              row.style.height = `${heights[index]}mm`;
              for (const cell of row.cells) {
                const span = cell.rowSpan || rows.length - index;
                cell.style.height = `${heights.slice(index, index + span).reduce((sum, value) => sum + value, 0)}mm`;
              }
            });
            table.style.height = `${nextHeight}mm`;
          }
          MG.commit();
        }
        await MG.closeSheet();
        restore();
        return true;
      },
    });
  }
  // A shared line has two cell owners. Match logical grid segments so merged
  // cells keep their shape and both sides of a collapsed border agree.
  function setCellBorders(table, targets, mode, stroke) {
    const { grid, positions } = window.MGTableResize.gridOf(table);
    const chosen = new Set(targets);
    function matchesEdge(side, row, col, span) {
      const vertical = side === "left" || side === "right";
      for (let i = 0; i < span; i++) {
        const r = vertical ? row + i : row, c = vertical ? col : col + i;
        const a = grid[vertical ? r : r - 1]?.[vertical ? c - 1 : c];
        const b = grid[r]?.[c];
        const preceding = chosen.has(a), following = chosen.has(b);
        if (a === b || (!preceding && !following)) return false;
        if (mode === "all") continue;
        if (preceding && following) {
          if (mode !== "inside" && mode !== (vertical ? "v" : "h")) return false;
        } else {
          const outward = vertical ? (preceding ? "right" : "left") : (preceding ? "bottom" : "top");
          if (mode !== "outside" && mode !== outward) return false;
        }
      }
      return true;
    }
    let changed = false;
    for (const [cell, { r, c, rs, cs }] of positions) {
      for (const [side, row, col, span] of [["left",r,c,rs],["right",r,c+cs,rs],["top",r,c,cs],["bottom",r+rs,c,cs]]) {
        if (matchesEdge(side, row, col, span)) {
          if (!changed) MG.record();
          // stroke는 글자(모든 선 같은 모양) 또는 칸·변마다 정하는 함수(선 색만·굵기만 바꿀 때)
          cell.style.setProperty("border-" + side, typeof stroke === "function" ? stroke(cell, side) : stroke);
          changed = true;
        }
      }
    }
    return changed;
  }
  function cellBorderDialog() {
    const table = window.MGObjects?.selected?.tagName === "TABLE" ? window.MGObjects.selected : currentTable();
    if (!table || doc.settings.readOnly) return;
    const all = [...table.rows].flatMap(row => [...row.cells]);
    const selected = window.MGObjects?.selected === table ? all : selectedCells(table);
    if (!selected.length) return;
    MG.rememberRange();
    const options = list => list.map(([key, label]) => `<option value="${key}">${label}</option>`).join("");
    const where = [["all","모든 선"],["outside","바깥쪽"],["inside","안쪽 전체"],["h","안쪽 가로선"],["v","안쪽 세로선"],["top","위쪽"],["bottom","아래쪽"],["left","왼쪽"],["right","오른쪽"]];
    MG.openSheet({
      html: sheetBody("tableStyle", "셀 테두리", "", `
        <div class="dlg-grid">
          <label class="field"><span>적용 범위</span><select class="input" name="scope">${selected.length < all.length ? `<option value="selection">선택한 셀 (${selected.length}개)</option>` : ""}<option value="table">표 전체</option></select></label>
          <label class="field"><span>선 위치</span><select class="input" name="edge">${options(where)}</select></label>
          <label class="field"><span>선 종류</span><select class="input" name="line">${options([["solid","실선"],["dashed","파선"],["dotted","점선"],["double","이중선"],["none","선 없음"]])}</select></label>
          <label class="field"><span>굵기 (mm)</span><select class="input" name="weight">${[0.1,0.12,0.15,0.2,0.25,0.3,0.4,0.5,0.6,0.7,1,1.5,2,3,4,5].map(w => `<option${w === 0.25 ? " selected" : ""}>${w}</option>`).join("")}</select></label>
          <label class="field"><span>선 색</span><input class="input" type="color" name="color" value="#333333"></label>
          <div class="field"><span>미리보기</span><span class="cell-border-preview" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div>
        </div>`) + sheetFoot(),
      onOpen(form) {
        const f = form.elements;
        function preview() {
          const single = f.scope.value === "selection" && selected.length === 1 || all.length === 1;
          for (const opt of f.edge.options) opt.disabled = single && ["inside","h","v"].includes(opt.value);
          if (f.edge.selectedOptions[0]?.disabled) f.edge.value = "all";
          f.weight.disabled = f.color.disabled = f.line.value === "none";
          const example = form.querySelector(".cell-border-preview");
          example.dataset.edge = f.edge.value;
          example.style.setProperty("--sample-line", f.line.value === "none" ? "none" : `${Math.max(1,Number(f.weight.value)*MG.MM)}px ${f.line.value} ${f.color.value}`);
        }
        form.addEventListener("input", preview); preview();
      },
      onSubmit(data) {
        if (!editor.contains(table)) return;
        const stroke = data.get("line") === "none" ? "none" : `${data.get("weight")}mm ${data.get("line")} ${data.get("color")}`;
        const changed = setCellBorders(table, data.get("scope") === "table" ? all : selected, data.get("edge"), stroke);
        if (changed) MG.commit();
        else MG.toast("선택 범위에 해당하는 경계가 없습니다.");
      },
    });
  }
  // 고른 칸 블록, 또는 통째로 고른 표의 모든 칸
  function pickedTableCells() {
    const obj = window.MGObjects?.selected;
    const table = obj?.tagName === "TABLE" ? obj : (window.MGObjects?.frameTable || currentTable());
    if (!table || !editor.contains(table)) return null;
    const all = [...table.rows].flatMap((row) => [...row.cells]);
    const cells = obj === table ? all : selectedCells(table);
    return cells.length ? { table, cells, all } : null;
  }
  const cellPrefs = { fill: "#bfe3f7", line: "#000000", edge: "all" };
  // 칸 한 변의 지금 선(계산된 값). 선이 없으면 style이 null
  function cellSide(cell, side) {
    const cs = getComputedStyle(cell), key = side[0].toUpperCase() + side.slice(1);
    const kind = cs[`border${key}Style`], width = parseFloat(cs[`border${key}Width`]) || 0;
    const rgb = /rgba?\(([^)]+)\)/.exec(cs[`border${key}Color`])?.[1].split(",").map(Number);
    const color = rgb && window.MGColor ? window.MGColor.rgbHex(rgb.slice(0, 3)) : "#000000";
    return { style: kind === "none" || kind === "hidden" || !width ? null : kind, mm: width / MG.MM, color };
  }
  const mmText = (value) => `${Math.max(0.1, Math.round(value * 100) / 100)}mm`;
  // 선 색만 바꾸기(굵기·모양 그대로) / 굵기만 바꾸기(색·모양 그대로) / 선 없애기
  function setCellLine(change) {
    const picked = pickedTableCells();
    if (!picked || doc.settings.readOnly) return false;
    const { table, cells, all } = picked;
    const edge = cells.length === 1 && cellPrefs.edge === "inside" ? "all" : cellPrefs.edge;
    const stroke = change.none ? "none" : (cell, side) => {
      const now = cellSide(cell, side);
      const width = change.weight ?? (now.style ? now.mm : 0.12);
      const color = change.color || (now.style ? now.color : cellPrefs.line);
      return `${mmText(width)} ${now.style || "solid"} ${color}`;
    };
    const changed = setCellBorders(table, cells.length ? cells : all, edge, stroke);
    if (changed) { MG.commit(); document.dispatchEvent(new CustomEvent("mg:cell-style")); }
    else MG.toast("고른 칸에 바꿀 선이 없습니다.");
    return changed;
  }
  function applyCellFill(color) {
    const picked = pickedTableCells();
    if (!picked || doc.settings.readOnly) return;
    if (color) cellPrefs.fill = color;
    MG.record();
    window.MGAI?.normalizeTableColors?.(picked.table);
    picked.cells.filter((cell) => editor.contains(cell)).forEach((cell) => {
      cell.style.backgroundColor = color || "";
      cell.removeAttribute("bgcolor");
      if (!cell.getAttribute("style")) cell.removeAttribute("style");
    });
    MG.commit();
    document.dispatchEvent(new CustomEvent("mg:cell-style"));
  }
  const LINE_COLORS = [["#000000", "검정색"], ["#555555", "짙은 회색"], ["#8e8e93", "회색"], ["#d2d2d7", "연한 회색"], ["#0071e3", "파란색"], ["#ff3b30", "빨간색"], ["#34c759", "초록색"], ["#ff9500", "주황색"]];
  function cellLineMenu(anchor) {
    const picked = pickedTableCells();
    if (!picked) return;
    MG.rememberRange();
    const single = picked.cells.length === 1;
    if (single && cellPrefs.edge === "inside") cellPrefs.edge = "all";
    const edges = [["all", "모든 선"], ["outside", "바깥쪽"], ["inside", "안쪽"]];
    const done = () => { MG.hidePopover(); MG.restoreRange(); };
    MG.showMenu(anchor, [
      { html: `<div class="pm-title">선 · ${picked.cells.length}칸</div><div class="cell-line-pop">
        <div class="seg-mini grow" role="group" aria-label="선 위치">${edges.map(([key, label]) => `<button type="button" data-cl-edge="${key}" aria-pressed="${cellPrefs.edge === key}"${single && key === "inside" ? " disabled" : ""}>${label}</button>`).join("")}</div>
        <div class="cl-label">색</div>
        <div class="swatches pm-sw">${LINE_COLORS.map(([color, label]) => `<button type="button" class="swatch" data-cl-color="${color}" title="${label}" aria-label="${label}" style="background:${color}"></button>`).join("")}<button type="button" class="swatch rainbow" data-cl-more title="다른 색" aria-label="다른 색"></button></div>
        <div class="cl-label">굵기</div>
        <div class="seg-mini grow" role="group" aria-label="선 굵기">${[[0.12, "가늘게"], [0.4, "보통"], [1, "굵게"]].map(([w, label]) => `<button type="button" data-cl-weight="${w}" title="${w}mm">${label}</button>`).join("")}</div>
      </div>` },
      { label: "선 없음", icon: "border", run: () => { setCellLine({ none: true }); MG.restoreRange(); } },
      { label: "자세히…", icon: "tableStyle", run: () => cellBorderDialog() },
    ], { className: "cell-line-menu" });
    const pop = $("popover");
    pop.querySelectorAll("[data-cl-edge]").forEach((button) => {
      button.onclick = () => {
        cellPrefs.edge = button.dataset.clEdge;
        pop.querySelectorAll("[data-cl-edge]").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
      };
    });
    pop.querySelectorAll("[data-cl-color]").forEach((button) => {
      button.onclick = () => { cellPrefs.line = button.dataset.clColor; setCellLine({ color: cellPrefs.line }); done(); };
    });
    pop.querySelector("[data-cl-more]").onclick = (event) => {
      event.stopPropagation();
      window.MGColor?.open(anchor, { title: "선 색", value: cellPrefs.line, onPick: (color) => { if (!color) return; cellPrefs.line = color; setCellLine({ color }); MG.restoreRange(); } });
    };
    pop.querySelectorAll("[data-cl-weight]").forEach((button) => {
      button.onclick = () => { setCellLine({ weight: Number(button.dataset.clWeight) }); done(); };
    });
  }
  function cellColorMenu(anchor) {
    const picked = pickedTableCells();
    if (!picked) return;
    const { table, cells } = picked;
    MG.rememberRange();
    const current = cells[0]?.style.backgroundColor || "";
    const apply = (color) => {
      MG.record();
      MG.hidePopover();
      applyCellFill(color);
      MG.restoreRange();
    };
    const colors = [[null, "채우기 없음"], ["#ffffff", "흰색"], ["#f5f5f7", "연한 회색"], ["#bfe3f7", "하늘색"], ["#eaf7ea", "연한 초록색"], ["#fff6db", "연한 노란색"], ["#fdecef", "연한 분홍색"], ["#efe9fb", "연한 보라색"], ["#1d1d1f", "검정색"]];
    MG.showMenu(anchor, [
      { html: `<div class="pm-title">셀 배경색 · ${cells.length}칸</div><div class="swatches pm-sw">${colors.map(([color, label]) => `<button type="button" class="swatch${color ? "" : " none"}" data-cell-bg="${color || ""}" title="${label}" aria-label="${label}" style="${color ? `background:${color}` : ""}"></button>`).join("")}</div>` },
      { label: "다른 색 고르기…", icon: "fill", run: () => window.MGColor?.open(anchor, { title: "셀 배경색", value: current || "#bfe3f7", onPick: apply }) },
    ]);
    $("popover").querySelectorAll("[data-cell-bg]").forEach((button) => {
      button.onclick = () => apply(button.dataset.cellBg);
    });
  }
  function tableStyleMenu(anchor) {
    const table = currentTable();
    if (!table) return;
    MG.showMenu(anchor, [
      { label: "기본 선", run: () => { table.classList.remove("tbl-plain", "tbl-bold"); MG.commit(); } },
      { label: "선 없음(투명 선)", run: () => { table.classList.remove("tbl-bold"); table.classList.add("tbl-plain"); MG.commit(); } },
      { label: "굵은 바깥선", run: () => { table.classList.remove("tbl-plain"); table.classList.add("tbl-bold"); MG.commit(); } },
      "-",
      { label: "너비 꽉 채우기", run: () => { table.classList.remove("tbl-auto"); MG.commit(); } },
      { label: "너비 내용에 맞추기", run: () => { table.classList.add("tbl-auto"); MG.commit(); } },
    ], { title: "표 모양" });
  }

  // ---------------------------------------------------------------- 그림 도구
  const overlay = document.createElement("div");
  overlay.className = "img-overlay";
  overlay.hidden = true;
  overlay.innerHTML = '<span class="h nw" data-h="nw"></span><span class="h ne" data-h="ne"></span><span class="h sw" data-h="sw"></span><span class="h se" data-h="se"></span><span class="img-size"></span><span class="obj-tag">그림</span><button type="button" class="obj-del" title="그림 지우기" aria-label="그림 지우기" data-mg-ui>' + icon("trash") + '</button>';
  document.body.append(overlay);
  overlay.querySelector(".obj-del").addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); });
  overlay.querySelector(".obj-del").addEventListener("click", (e) => {
    e.preventDefault();
    const img = selImg;
    if (!img || MG.doc.settings.readOnly) return;
    selectImage(null);
    if (window.MGObjects) window.MGObjects.confirmRemove([img]); else { img.remove(); MG.commit(); }
  });
  function selectImage(img) {
    if (selImg) {
      selImg.classList.remove("selected-img");
      if (!selImg.className) selImg.removeAttribute("class");
    }
    selImg = img;
    selObj = img;
    if (img) img.classList.add("selected-img");
    placeOverlay();
    refreshContext();
  }
  function placeOverlay() {
    if (!selImg || !editor.contains(selImg)) { overlay.hidden = true; return; }
    const r = MG.documentRect(selImg), z = ui.zoom / 100;
    const width = Math.round(r.width / z);
    overlay.querySelector(".img-size").textContent = `${width} px`;
    overlay.querySelector(".obj-tag").textContent = `그림 ${width}×${Math.round(r.height / z)}`;
    placeSelectionFrame(overlay, r);
  }

  function placeSelectionFrame(frame, r) {
    const canvasRect = canvas.getBoundingClientRect();
    const left = canvasRect.left + canvas.clientLeft, top = canvasRect.top + canvas.clientTop;
    const right = left + canvas.clientWidth, bottom = top + canvas.clientHeight;
    frame.hidden = r.right <= left || r.left >= right || r.bottom <= top || r.top >= bottom;
    if (frame.hidden) return;
    Object.assign(frame.style, {left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px",
      clipPath: `inset(${top-r.top}px ${r.right-right}px ${r.bottom-bottom}px ${left-r.left}px)`});
    const del = frame.querySelector(".obj-del");
    if (del) del.hidden = !!MG.doc.settings.readOnly;
    const gap = del && !del.hidden ? del.offsetWidth + 4 : 0;
    const tag = frame.querySelector(".obj-tag"), width = tag.offsetWidth + gap, height = tag.offsetHeight;
    const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
    const minX = left + 2, maxX = right - width - 2;
    let x = clamp(r.left - 5, minX, maxX);
    const above = r.top - height - 10;
    const below = r.height < height + 24 ? r.bottom + 12 : r.top + 12;
    let y = clamp(above >= top + 2 ? above : below, top + 2, bottom - height - 2);
    const rotate = frame.querySelector(".rot")?.getBoundingClientRect();
    if (rotate?.width && x < rotate.right + 4 && x + width > rotate.left - 4 && y < rotate.bottom + 4 && y + height > rotate.top - 4) {
      if (rotate.right + 4 <= maxX) x = rotate.right + 4;
      else if (rotate.left - width - 4 >= minX) x = rotate.left - width - 4;
      else y = clamp(rotate.bottom + 6, top + 2, bottom - height - 2);
    }
    tag.style.left = (x - r.left) + "px";
    tag.style.top = (y - r.top) + "px";
    if (gap) { del.style.left = (x - r.left + tag.offsetWidth + 4) + "px"; del.style.top = (y - r.top + (tag.offsetHeight - del.offsetHeight) / 2) + "px"; }
  }
  overlay.addEventListener("pointerdown", (e) => {
    const h = e.target.closest("[data-h]");
    if (!h || !selImg) return;
    e.preventDefault();
    const startX = e.clientX;
    const z = ui.zoom / 100;
    const w0 = MG.documentRect(selImg).width / z;
    const maxW = editor.clientWidth;
    const dir = /w/.test(h.dataset.h) ? -1 : 1;
    overlay.classList.add("dragging");
    const move = (ev) => {
      const w = Math.max(24, Math.min(maxW, w0 + dir * (ev.clientX - startX) / z));
      selImg.style.width = `${Math.round(w)}px`;
      selImg.removeAttribute("width");
      placeOverlay();
    };
    const up = () => { overlay.classList.remove("dragging"); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); MG.commit(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
  function imageOp(op, arg) {
    if (!selImg) { MG.toast("그림을 먼저 눌러 고르세요.", "warn"); return; }
    const img = selImg;
    if (op === "size") { img.style.width = arg === "auto" ? "" : `${arg}%`; img.removeAttribute("width"); }
    else if (op === "align") { delete img.dataset.hwpPos; img.dataset.asChar = arg ? "0" : "1"; img.classList.remove("img-left", "img-right", "img-center"); if (arg) img.classList.add(`img-${arg}`); }
    else if (op === "border") img.style.border = img.style.border ? "" : "1px solid #d2d2d7";
    else if (op === "round") img.style.borderRadius = img.style.borderRadius === "14px" ? "" : "14px";
    else if (op === "lock") { img.classList.toggle("locked"); MG.toast(img.classList.contains("locked") ? "그림을 보호했어요(크기·위치 고정)." : "보호를 풀었어요."); }
    else if (op === "delete") { selectImage(null); if (window.MGObjects) window.MGObjects.confirmRemove([img]); else { img.remove(); MG.commit(); } return; }
    else if (op === "replace") { pendingReplace = img; $("image-input").click(); return; }
    MG.commit();
    requestAnimationFrame(placeOverlay);
  }
  let pendingReplace = null;
  $("image-input").addEventListener("change", (e) => {
    if (!pendingReplace) return;
    const f = e.target.files?.[0];
    const img = pendingReplace;
    pendingReplace = null;
    if (!f) return;
    e.stopImmediatePropagation();
    const fr = new FileReader();
    fr.onload = () => { img.src = fr.result; MG.commit(); flash(img); };
    fr.readAsDataURL(f);
  }, true);
  editor.addEventListener("click", (e) => {
    const img = e.target.closest("img");
    if (img && editor.contains(img)) { selectImage(img); return; }
    if (selImg) selectImage(null);
  });
  canvas.addEventListener("scroll", () => placeOverlay(), { passive: true });
  window.addEventListener("resize", () => placeOverlay());
  document.addEventListener("mg:page", placeOverlay);
  new ResizeObserver(placeOverlay).observe(canvas);
  document.addEventListener("keydown", (e) => {
    if (selImg && (e.key === "Delete" || e.key === "Backspace") && !e.target.matches?.("input,textarea")) { e.preventDefault(); imageOp("delete"); }
  });

  function objectSelect() {
    window.MGObjects?.toggleObjectMode();
  }
  function objectLock() {
    const t = selObj || currentTable();
    if (!t) { MG.toast("보호할 그림이나 표를 먼저 고르세요.", "warn"); return; }
    const on = !t.classList.contains("locked");
    t.classList.toggle("locked", on);
    if (t.tagName === "TABLE") t.contentEditable = on ? "false" : "inherit";
    MG.commit();
    MG.toast(on ? "개체를 보호했어요. 다시 누르면 풀려요." : "보호를 풀었어요.");
  }

  // ---------------------------------------------------------------- 모양 복사·빠른 교정
  function formatPainter() {
    const r = MG.activeRange() || ui.lastRange;
    const el = r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement);
    if (!el || !editor.contains(el)) { MG.toast("모양을 가져올 글자에 커서를 두세요.", "warn"); return; }
    const cs = getComputedStyle(el);
    painter = { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, textDecoration: cs.textDecorationLine !== "none" ? cs.textDecorationLine : "", color: cs.color, backgroundColor: cs.backgroundColor, letterSpacing: cs.letterSpacing };
    document.body.classList.add("painting");
    MG.toast("모양을 가져왔어요. 적용할 글자를 끌어서 고르세요(Esc로 그만).");
    render();
  }
  editor.addEventListener("mouseup", () => {
    if (!painter) return;
    const r = MG.activeRange();
    if (!r || r.collapsed) return;
    const p = painter;
    painter = null;
    document.body.classList.remove("painting");
    styleSelection((s) => {
      s.style.fontFamily = p.fontFamily; s.style.fontSize = p.fontSize; s.style.fontWeight = p.fontWeight; s.style.fontStyle = p.fontStyle;
      if (p.textDecoration) s.style.textDecoration = p.textDecoration; s.style.color = p.color;
      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(p.backgroundColor)) s.style.backgroundColor = p.backgroundColor;
      if (p.letterSpacing !== "normal") s.style.letterSpacing = p.letterSpacing;
    });
    render();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && painter) { painter = null; document.body.classList.remove("painting"); render(); } });
  editor.addEventListener("keyup", (e) => {
    if (!prefs.quickCorrect || e.isComposing || ![" ", "Enter", ".", ",", "?", "!"].includes(e.key)) return;
    const r = MG.activeRange();
    if (!r || !r.collapsed) return;
    const block = MG.getBlock(r.startContainer);
    if (!block || !window.KoreanProofing) return;
    const { parts, text } = MG.textRuns(block);
    const pre = document.createRange(); pre.selectNodeContents(block); pre.setEnd(r.startContainer, r.startOffset);
    const caret = pre.toString().length;
    const issue = window.KoreanProofing.check(text).find((i) => i.type === "spelling" && i.end <= caret && caret - i.end <= 2);
    if (!issue) return;
    const range = MG.rangeFor(parts, issue.start, issue.end);
    if (!range) return;
    const after = r.cloneRange();
    MG.selectRange(range);
    document.execCommand("insertText", false, issue.replacement);
    const done = MG.activeRange();
    if (done) { done.collapse(false); MG.selectRange(done); }
    MG.toast(`빠른 교정: ${issue.replacement}`);
    void after;
    MG.commit();
  });

  // ---------------------------------------------------------------- 보기
  function setView(key, on = !view[key]) {
    view[key] = on;
    document.body.classList.toggle(`v-${key}`, on);
    if (key === "ruler") window.MGRulers?.setVisible(on);
    if (key === "edges") {
      if (!on && ui.spread) MG.setSpread(false);
      MG.refreshDocument();
    }
    render();
  }

  // ---------------------------------------------------------------- 탭과 도구 정의
  const T = (id, label, ic, run, extra = {}) => ({ id, label, icon: ic, run, ...extra });
  const SEP = "|";
  const AIx = (action) => () => window.MGAI?.quick(action);
  const TABS = {
    file: { label: "파일", tools: [
      T("new", "새 문서", "newDoc", MG.newDoc), T("open", "열기", "folder", () => MG.openDoc()), T("save", "저장하기", "save", () => MG.saveDoc()), T("saveas", "다른 이름으로", "save", () => MG.saveDoc(true)), SEP,
      T("pdf", "PDF로 저장", "pdf", () => MG.exportDoc("pdf")), T("print", "인쇄", "print", MG.printDoc), T("preview", "미리 보기", "preview", () => window.MGPrint?.preview()), SEP,
      T("export", "내보내기", "share", (a) => MG.menus["menu-export"](a), { more: true }), T("insertfile", "끼워 넣기", "insertFile", insertFileContent), T("docinfo", "문서 정보", "info", docInfo), SEP,
      T("check-updates", "업데이트 확인", "refresh", () => window.MGUpdate?.check(true)),
      T("about", "문결 정보", "info", MG.about),
    ] },
    edit: { label: "편집", tools: [
      T("cut", "오려 두기", "cut", () => clip("cut")), T("copy", "복사하기", "copy", () => clip("copy")), T("paste", "붙이기", "paste", () => clip("paste"), { more: true, menu: (a) => MG.showMenu(a, [{ label: "붙이기", icon: "paste", run: () => clip("paste") }, { label: "글자만 붙이기", icon: "pastePlain", run: () => clip("plain") }]) }),
      T("painter", "모양 복사", "painter", formatPainter, { on: () => !!painter }), T("clearcodes", "조판 부호 지우기", "clearCodes", clearCodesDialog), SEP,
      T("charshape", "글자 모양", "charShape", charShapeDialog), T("parashape", "문단 모양", "paraShape", paraShapeDialog), T("styles", "스타일", "styles", (a) => MG.menus["menu-style"](a), { more: true }), SEP,
      T("portrait", "세로", "portrait", () => orient("portrait"), { on: () => doc.settings.orientation === "portrait" }), T("landscape", "가로", "landscape", () => orient("landscape"), { on: () => doc.settings.orientation === "landscape" }),
      T("margins", "쪽 여백", "margins", (a) => marginMenu(a), { more: true }), T("master", "바탕쪽", "masterPage", watermarkDialog), T("columns", "단", "columns", (a) => columnMenu(a), { more: true }), SEP,
      T("shape", "도형", "shape", (a) => MG.shapeMenu(a), { more: true }), T("image", "그림", "photo", () => $("image-input").click(), { more: true, menu: (a) => MG.showMenu(a, [{ label: "파일에서 그림 넣기", icon: "photo", run: () => $("image-input").click() }, { label: "AI로 그림 만들기", icon: "imageAI", run: () => window.MGAI?.imageDialog() }]) }),
      T("table", "표", "table", (a) => MG.tablePicker(a), { more: true }), T("chart", "차트", "chart", MG.insertChart, { more: true }), SEP,
      T("objselect", "개체 선택", "objSelect", objectSelect, { on: () => !!window.MGObjects?.objectMode }), T("objlock", "개체 보호", "objLock", objectLock, { more: true }), SEP,
      T("find", "찾기", "search", () => MG.openFind(false), { more: true, menu: (a) => MG.showMenu(a, [{ label: "찾기", icon: "search", key: "Ctrl+F", run: () => MG.openFind(false) }, { label: "찾아 바꾸기", icon: "swap", key: "Ctrl+H", run: () => MG.openFind(true) }]) }),
      T("convert", "글자 바꾸기", "textConvert", convertDialog, { more: true }), T("sort", "정렬", "sort", sortDialog),
    ] },
    view: { label: "보기", tools: [
      T("edges", "쪽 윤곽", "portrait", () => setView("edges"), { on: () => view.edges }), T("spread", "두 쪽 보기", "spreadPages", () => MG.setSpread(), { on: () => MG.spreadActive() }), T("marks", "문단 부호", "paraMark", () => setView("marks"), { on: () => view.marks }), T("codes", "조판 부호", "codes", () => setView("codes"), { on: () => view.codes }), T("lines", "투명 선", "lines", () => setView("lines"), { on: () => view.lines }), SEP,
      T("ruler", "눈금자", "ruler", () => setView("ruler"), { on: () => view.ruler }),
      T("ruler-reset", "눈금자 초기화", "refresh", () => window.MGRulers.reset(), { disabled: () => !window.MGRulers.canReset() }),
      T("grid", "격자", "grid", () => setView("grid"), { on: () => view.grid }), T("outline", "개요", "sidebar", () => MG.setSidebar(!ui.sidebar), { on: () => ui.sidebar }), T("comments", "메모 보기/숨기기", "note", () => window.MGComments?.toggleVisible(), { on: () => window.MGComments?.visible }), SEP,
      T("zoom", "확대/축소", "zoom", () => MG.menus["menu-zoom"](), { labelFn: () => `${ui.zoom}%` }), T("fitw", "폭 맞춤", "fit", () => MG.fitZoom("width")), T("fitp", "쪽 맞춤", "portrait", () => MG.fitZoom("page")), SEP,
      T("full", "전체 화면", "fullscreen", () => host.fullscreen?.()), T("theme", "화면 테마", "moon", (a) => MG.showMenu(a, [["system", "시스템 따라가기"], ["light", "밝게"], ["dark", "어둡게"]].map(([v, l]) => ({ label: l, checked: prefs.theme === v, run: () => { prefs.theme = v; savePrefs(); host.setTheme?.(v); } }))), { more: true }),
    ] },
    insert: { label: "입력", tools: [
      T("table", "표", "table", (a) => MG.tablePicker(a), { more: true }), T("chart", "차트", "chart", MG.insertChart), T("shape", "도형", "shape", (a) => MG.shapeMenu(a), { more: true }), T("image", "그림", "photo", () => $("image-input").click()), T("textbox", "글상자", "textBox", () => MG.insertHTML('<div class="text-box"><p>글상자</p></div><p><br></p>')), T("formula", "수식", "equation", () => MG.insertFormula(), { more: true, menu: (a) => window.MGEq?.menu(a) }), SEP,
      T("symbol", "문자표", "symbol", MG.insertSymbol), T("date", "날짜·시간", "calendar", (a) => dateMenu(a), { more: true }), T("ruby", "덧말", "ruby", rubyDialog), T("hr", "가로선", "hr", () => MG.insertHTML("<hr><p><br></p>")), SEP,
      T("footnote", "각주", "footnote", () => MG.insertNote("footnote")), T("endnote", "미주", "endnote", () => MG.insertNote("endnote")), T("memo", "메모", "note", () => MG.insertNote("comment")), T("bookmark", "책갈피", "bookmark", bookmarkDialog), T("link", "하이퍼링크", "link", MG.insertLink), SEP,
      T("pagebreak", "쪽 나누기", "pageBreak", MG.pageBreak), T("colbreak", "단 나누기", "colBreak", () => MG.insertHTML('<hr class="col-break"><p><br></p>')), T("caption", "캡션", "caption", captionAdd), T("insertfile", "파일 끼워 넣기", "insertFile", insertFileContent), SEP,
      T("ai-image", "AI 그림", "imageAI", () => window.MGAI?.imageDialog(), { ai: true }), T("ai-table", "AI 표", "tableAI", AIx("table"), { ai: true }), T("ai-write", "AI 글쓰기", "writeAI", AIx("write"), { ai: true }),
    ] },
    format: { label: "서식", tools: [
      T("charshape", "글자 모양", "charShape", charShapeDialog), T("parashape", "문단 모양", "paraShape", paraShapeDialog), T("styles", "스타일", "styles", (a) => MG.menus["menu-style"](a), { more: true }), SEP,
      T("sizeup", "크게", "sizeUp", () => MG.stepFontSize(1)), T("sizedown", "작게", "sizeDown", () => MG.stepFontSize(-1)),
      T("sup", "위 첨자", "superscript", () => MG.exec("superscript")), T("sub", "아래 첨자", "subscript", () => MG.exec("subscript")), T("emph", "강조점", "emphasis", () => styleSelection((s) => { s.style.setProperty("text-emphasis", "filled dot"); s.style.setProperty("text-emphasis-position", "over right"); })),
      T("wide", "자간 넓게", "spacingWide", () => spacing(0.05)), T("narrow", "자간 좁게", "spacingNarrow", () => spacing(-0.05)), SEP,
      T("numbering", "문단 번호", "listNumber", (a) => numberMenu(a), { more: true }), T("bullets", "글머리표", "listBullet", (a) => bulletMenu(a), { more: true }), T("outdent", "내어쓰기", "outdent", () => MG.exec("outdent")), T("indent", "들여쓰기", "indent", () => MG.exec("indent")), T("first", "첫 줄 들여쓰기", "firstIndent", () => eachBlock((b) => { b.style.textIndent = b.style.textIndent ? "" : "2em"; })), SEP,
      T("dropcap", "첫 글자 장식", "dropCap", () => eachBlock((b) => b.classList.toggle("drop-cap"))), T("space", "문단 간격", "paraSpace", (a) => spaceMenu(a), { more: true }), SEP,
      T("painter", "모양 복사", "painter", formatPainter, { on: () => !!painter }), T("clear", "서식 지우기", "eraser", () => { MG.exec("removeFormat"); }),
    ] },
    page: { label: "쪽", tools: [
      T("paper", "편집 용지", "paperSize", paperDialog), T("portrait", "세로", "portrait", () => orient("portrait"), { on: () => doc.settings.orientation === "portrait" }), T("landscape", "가로", "landscape", () => orient("landscape"), { on: () => doc.settings.orientation === "landscape" }), T("margins", "쪽 여백", "margins", (a) => marginMenu(a), { more: true }), SEP,
      T("header", "머리말", "header", () => headerFooter("header")), T("footer", "꼬리말", "footer", () => headerFooter("footer")), T("pagenum", "쪽 번호 매기기", "pageNumber", pageNumberDialog), SEP,
      T("border", "쪽 테두리·배경", "pageBorder", borderDialog), T("master", "바탕쪽", "masterPage", watermarkDialog), SEP,
      T("pagebreak", "쪽 나누기", "pageBreak", MG.pageBreak), T("columns", "단", "columns", (a) => columnMenu(a), { more: true }), T("colbreak", "단 나누기", "colBreak", () => MG.insertHTML('<hr class="col-break"><p><br></p>')),
    ] },
    security: { label: "보안", tools: [
      T("privacy-find", "개인 정보 찾기", "shield", MG.privacyCheck), T("privacy", "개인 정보 보호", "mask", privacyProtect), SEP,
      T("password", "문서 암호", "lock", passwordDialog, { on: () => !!doc.password }), T("readonly", "읽기 전용", "readOnly", () => { doc.settings.readOnly = !doc.settings.readOnly; MG.renderPage(); MG.commit(); MG.toast(doc.settings.readOnly ? "읽기 전용으로 바꿨어요. 저장하면 받는 사람도 고칠 수 없어요." : "다시 고칠 수 있어요."); }, { on: () => doc.settings.readOnly }),
    ] },
    review: { label: "검토", tools: [
      T("spell", "교정 제안", "spell", MG.proofList), T("proof-live", "자동 교정 밑줄", "proof", () => { ui.proof = !ui.proof; $("proof-toggle").checked = ui.proof; MG.refreshProof(); render(); }, { on: () => ui.proof }), T("quick", "빠른 교정", "quickFix", () => { prefs.quickCorrect = !prefs.quickCorrect; savePrefs(); render(); MG.toast(prefs.quickCorrect ? "빠른 교정을 켰어요. 띄어 쓸 때 흔한 맞춤법을 바로 고쳐요." : "빠른 교정을 껐어요."); }, { on: () => prefs.quickCorrect }), SEP,
      T("memo", "메모 넣기", "noteAdd", () => MG.insertNote("comment")), T("memos", "메모 보기/숨기기", "note", () => window.MGComments?.toggleVisible(), { on: () => window.MGComments?.visible }), T("memodel", "메모 지우기", "noteDel", () => window.MGComments?.removeAll()), SEP,
      T("count", "글자 수", "count", docInfo), T("ai-review", "AI 논리 검토", "branch", () => MG.runAI({ action: "review" }), { ai: true }), T("ai-proof", "AI 교정", "wand2", () => MG.runAI({ action: "proof" }), { ai: true }),
    ] },
    tools: { label: "도구", tools: [
      T("toc", "차례 만들기", "toc", () => tocBuild(false)), T("tocref", "차례 새로 고침", "refresh", () => tocBuild(true)), SEP,
      T("calc", "계산식", "calc", (a) => MG.showMenu(a, [{ label: "합계", run: () => tableCalc("sum") }, { label: "평균", run: () => tableCalc("avg") }, { label: "개수", run: () => tableCalc("count") }], { title: "표 계산(위·왼쪽 칸의 숫자)" }), { more: true }), T("sort", "정렬", "sort", sortDialog), SEP,
      T("spell", "맞춤법", "spell", MG.proofList), T("quick", "빠른 교정", "quickFix", () => { prefs.quickCorrect = !prefs.quickCorrect; savePrefs(); render(); }, { on: () => prefs.quickCorrect }), T("count", "글자 수", "count", docInfo), SEP,
      T("translate", "번역", "globe", () => MG.runAI({ action: "translate" }), { ai: true }), T("ai", "AI 도우미", "sparkles", () => MG.togglePanel("ai"), { ai: true }), T("aiset", "AI 연결", "key", () => MG.openAISetup()), SEP,
      T("prefs", "환경 설정", "gear", prefsDialog),
    ] },
    table: { label: "표", ctx: true, tools: [
      T("taschar", "글자처럼 취급", "text", () => window.MGObjects?.toggleAsChar(currentTable()), { on: () => window.MGObjects?.isAsChar(currentTable()) }), SEP,
      T("tselect", "표 선택", "table", (a) => {
        const cell = currentCell() || currentTable()?.querySelector("td,th");
        if (cell) MG.showMenu(a, window.MGObjects.tableSelectionItems(cell), { title: "표 선택" });
      }, { more: true }),
      T("rowAbove", "위에 줄", "rowAbove", () => tableOp("rowAbove")), T("rowBelow", "아래에 줄", "rowBelow", () => tableOp("rowBelow")), T("colLeft", "왼쪽에 칸", "colLeft", () => tableOp("colLeft")), T("colRight", "오른쪽에 칸", "colRight", () => tableOp("colRight")), SEP,
      T("cellClear", "셀 내용 지우기", "clearCodes", () => tableOp("cellClear")), T("rowDel", "줄 지우기", "rowDel", () => tableOp("rowDel")), T("colDel", "칸 지우기", "colDel", () => tableOp("colDel")), SEP,
      T("merge", "셀 합치기", "merge", () => tableOp("merge")), T("split", "셀 나누기", "split", () => tableOp("split")), SEP,
      T("cellborder", "셀 테두리", "tableStyle", cellBorderDialog), T("cellbg", "셀 배경", "fill", (a) => cellColorMenu(a), { more: true }), T("valign", "세로 가운데", "cellMiddle", () => tableOp("valign")), T("headrow", "제목 줄", "headerRow", () => tableOp("headerRow")), T("tsize", "표 크기", "paperSize", tableSizeDialog), T("tstyle", "표 모양", "tableStyle", (a) => tableStyleMenu(a), { more: true }), SEP,
      T("calc", "계산식", "calc", (a) => MG.showMenu(a, [{ label: "합계", run: () => tableCalc("sum") }, { label: "평균", run: () => tableCalc("avg") }, { label: "개수", run: () => tableCalc("count") }], { title: "위·왼쪽 칸의 숫자로" }), { more: true }), T("tcaption", "캡션", "caption", captionAdd), T("tableDel", "표 지우기", "tableDel", () => tableOp("tableDel")),
    ] },
    image: { label: "그림", ctx: true, tools: [
      T("s25", "25%", "imgSmall", () => imageOp("size", 25)), T("s50", "50%", "imgSmall", () => imageOp("size", 50)), T("s75", "75%", "photo", () => imageOp("size", 75)), T("s100", "100%", "photo", () => imageOp("size", 100)), T("sauto", "원래 크기", "fit", () => imageOp("size", "auto")), SEP,
      T("inone", "글자처럼 취급", "text", () => window.MGObjects?.toggleAsChar(selImg), { on: () => window.MGObjects?.isAsChar(selImg) }), T("il", "왼쪽 배치", "imgLeft", () => imageOp("align", "left")), T("ic", "가운데", "imgCenter", () => imageOp("align", "center")), T("ir", "오른쪽 배치", "imgRight", () => imageOp("align", "right")), SEP,
      T("iborder", "테두리", "border", () => imageOp("border")), T("iround", "둥근 모서리", "round", () => imageOp("round")), T("icaption", "캡션", "caption", captionAdd), SEP,
      T("ireplace", "그림 바꾸기", "photo", () => imageOp("replace")), T("ilock", "개체 보호", "objLock", () => imageOp("lock")), T("idel", "지우기", "trash", () => imageOp("delete")),
    ] },
  };
  function orient(o) { doc.settings.orientation = o; MG.renderPage(); MG.commit(); render(); }
  function spacing(delta) { styleSelection((s) => { const cur = parseFloat(getComputedStyle(s.parentElement).letterSpacing) / parseFloat(getComputedStyle(s.parentElement).fontSize) || 0; s.style.letterSpacing = `${Math.round((cur + delta) * 100) / 100}em`; }); }
  function marginMenu(a) {
    MG.showMarginMenu(a, (margins) => { doc.settings.margins = { ...margins }; MG.renderPage(); MG.commit(); }, paperDialog);
  }
  function columnMenu(a) { MG.showMenu(a, [1, 2, 3].map((n) => ({ label: `${n}단`, checked: doc.settings.columns === n, run: () => { doc.settings.columns = n; MG.renderPage(); MG.commit(); } })), { title: "단" }); }
  function headerFooter(kind) {
    const s = doc.settings;
    const label = kind === "header" ? "머리말" : "꼬리말";
    const choices = { ...s.pageAreas?.[kind] };
    const plain = s[`${kind}Text`];
    if (!choices.BOTH && plain) choices.BOTH = { html: `<p style="text-align:center">${esc(plain)}</p>`, text: plain };
    let type = "BOTH", entry, discard, saved, prior = "";
    function readArea() {
      if (entry.innerHTML === prior) return;
      choices[type] = { html: MG.sanitize(entry.innerHTML), text: entry.innerText.trim().slice(0, 250) };
    }
    function showArea() {
      entry.innerHTML = choices[type]?.html || "<p><br></p>";
      entry.querySelectorAll("[data-page-field]").forEach((field) => { field.contentEditable = "false"; });
      discard.disabled = !choices[type];
      prior = entry.innerHTML;
      saved = null;
      entry.focus();
    }
    MG.openSheet({
      wide: true,
      html: sheetBody(kind, label, "양쪽·홀수·짝수 쪽의 내용을 각각 지정할 수 있어요.", `
        <label class="field"><span>적용할 쪽</span><select class="select" name="part">${Object.entries(MG.PAGE_AREA_TYPES).map(([k, name]) => `<option value="${k}">${name}</option>`).join("")}</select></label>
        <div class="page-area-tools" role="toolbar" aria-label="${label} 글자 모양">
          <select name="font" class="select" aria-label="글꼴">${$("font-family").innerHTML}</select>
          <input name="size" class="input page-area-size" type="number" min="6" max="96" step="0.5" value="8.5" aria-label="글자 크기">
          ${[["bold", "굵게", "B"], ["italic", "기울임", "I"], ["underline", "밑줄", "U"], ["justifyLeft", "왼쪽 정렬", icon("alignLeft")], ["justifyCenter", "가운데 정렬", icon("alignCenter")], ["justifyRight", "오른쪽 정렬", icon("alignRight")]].map(([k, title, glyph]) => `<button class="btn" type="button" data-area-cmd="${k}" title="${title}" aria-label="${title}">${glyph}</button>`).join("")}
          <button class="btn" type="button" data-area-cmd="page">쪽 번호 넣기</button><button class="btn" type="button" data-area-cmd="total">전체 쪽 수 넣기</button>
        </div>
        <div class="page-area-editor" contenteditable="true" role="textbox" aria-label="${label} 내용" aria-multiline="true" spellcheck="false"></div>
        <div class="row"><label><input type="checkbox" name="hideFirst"${s.firstPageVisibility?.[kind] ? " checked" : ""}> 첫 쪽에서 감추기</label><button class="btn" type="button" data-area-remove>이 위치의 ${label} 지우기</button></div>`) + sheetFoot("적용"),
      onOpen: (form) => {
        entry = form.querySelector(".page-area-editor"); discard = form.querySelector("[data-area-remove]");
        function remember() {
          const sel = window.getSelection();
          if (sel.rangeCount) {
            const range = sel.getRangeAt(0);
            if (entry.contains(range.startContainer) && entry.contains(range.endContainer)) saved = range.cloneRange();
          }
        }
        function command(cmd, value) {
          entry.focus();
          if (saved) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(saved); }
          document.execCommand(cmd, false, value);
          remember();
        }
        form.elements.part.onchange = () => { readArea(); type = form.elements.part.value; showArea(); };
        form.querySelector(".page-area-tools").addEventListener("pointerdown", (e) => { remember(); if (e.target.closest("button")) e.preventDefault(); });
        form.querySelectorAll("[data-area-cmd]").forEach((b) => { b.onclick = () => {
          const cmd = b.dataset.areaCmd;
          if (cmd === "page" || cmd === "total") command("insertHTML", `<span contenteditable="false" data-page-field="${cmd === "page" ? "PAGE" : "TOTAL_PAGE"}">${b.textContent.replace(/ 넣기$/, "")}</span>&nbsp;`);
          else command(cmd);
        }; });
        form.elements.font.onchange = () => command("fontName", form.elements.font.value.replace(/^['"]|['"]$/g, ""));
        form.elements.size.onchange = () => {
          const value = Math.max(6, Math.min(96, Number(form.elements.size.value) || 8.5));
          command("fontSize", "7");
          entry.querySelectorAll('font[size="7"],span[style*="xxx-large"]').forEach((el) => { el.removeAttribute("size"); el.style.fontSize = `${value}pt`; });
        };
        entry.addEventListener("paste", (e) => {
          e.preventDefault();
          const html = e.clipboardData.getData("text/html");
          if (html) command("insertHTML", MG.sanitize(html));
          else command("insertText", e.clipboardData.getData("text/plain"));
        });
        entry.addEventListener("input", () => { discard.disabled = false; });
        discard.onclick = () => { delete choices[type]; showArea(); };
        showArea();
      },
      onSubmit: (data) => {
        readArea();
        const out = s.pageAreas ||= {};
        if (Object.keys(choices).length) out[kind] = choices; else delete out[kind];
        s[`${kind}Text`] = choices.BOTH?.text || "";
        (s.firstPageVisibility ||= {})[kind] = data.has("hideFirst");
        MG.renderPage(); MG.commit();
      },
    });
  }
  function numberMenu(a) {
    const kinds = [["decimal", "1. 2. 3."], ["hangul", "가. 나. 다."], ["hangul-consonant", "ㄱ. ㄴ. ㄷ."], ["mg-circled", "① ② ③"], ["lower-alpha", "a. b. c."], ["upper-roman", "I. II. III."]];
    MG.showMenu(a, [...kinds.map(([k, l]) => ({ label: l, run: () => listStyle("ol", k) })), "-", { label: "번호 없애기", run: () => { if (document.queryCommandState("insertOrderedList")) MG.exec("insertOrderedList"); } }], { title: "문단 번호" });
  }
  function bulletMenu(a) {
    const kinds = [["disc", "●"], ["circle", "○"], ["square", "■"], ['"– "', "–"], ['"※ "', "※"], ['"✓ "', "✓"], ['"▶ "', "▶"]];
    MG.showMenu(a, [...kinds.map(([k, l]) => ({ label: `${l}  글머리표`, run: () => listStyle("ul", k) })), "-", { label: "글머리표 없애기", run: () => { if (document.queryCommandState("insertUnorderedList")) MG.exec("insertUnorderedList"); } }], { title: "글머리표" });
  }
  function listStyle(tag, type) {
    const cmd = tag === "ol" ? "insertOrderedList" : "insertUnorderedList";
    if (!document.queryCommandState(cmd)) MG.exec(cmd);
    const r = MG.restoreRange();
    const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const list = el?.closest(tag);
    if (list) { list.style.listStyleType = type; flash(list); }
    MG.commit();
  }
  function spaceMenu(a) {
    MG.showMenu(a, [["0", "붙이기"], ["4", "조금"], ["8", "보통"], ["14", "넓게"], ["20", "아주 넓게"]].map(([v, l]) => ({ label: `문단 아래 ${l} (${v}pt)`, run: () => eachBlock((b) => { b.style.marginBottom = `${v}pt`; }) })), { title: "문단 간격" });
  }
  async function clip(kind) {
    if (kind === "copy") {
      if (window.MGClipboard.copySelection()) MG.toast("복사했어요.");
      else if (!window.MGClipboard.activeCells()) MG.toast("복사할 글을 선택해 주세요.", "warn");
      return;
    }
    const r = MG.restoreRange();
    if (kind === "cut") {
      if (window.MGClipboard.activeCells(r)) { document.execCommand("cut"); return; }
      if (r.collapsed) { MG.toast("먼저 글을 고르세요.", "warn"); return; }
      document.execCommand("cut");
      MG.commit();
      MG.toast("오려 두었어요.");
      return;
    }
    return window.MGContext.pasteFromClipboard(kind === "plain" ? "match" : "rich");
  }

  // ---------------------------------------------------------------- 그리기
  const tabsEl = $("tabs"), ribbon = $("ribbon"), fmt = $("fmtbar");
  // 탭 줄: 처음 한 번만 만들고, 뒤로는 상황 탭(표·그림·차트) 단추만 넣고 뺀다.
  // 예전에는 표에 들어가고 나올 때마다 탭 줄을 통째로 새로 써서, 손잡이(.tab-thumb)가 맨 왼쪽에서 다시 미끄러져 오며 깜박였다.
  const BASE_TABS = ["file", "edit", "view", "insert", "format", "page", "security", "review", "tools"];
  const tabBtn = (id) => `<button type="button" role="tab" class="tab${TABS[id].ctx ? " ctx" : ""}" data-tab="${id}" aria-selected="${id === tab}">${TABS[id].label}</button>`;
  function renderTabs() {
    if (!tabsEl.querySelector(".tab-thumb") || !tabsEl.querySelector("[data-fold]")) {
      tabsEl.innerHTML = '<span class="tab-thumb"></span>' + BASE_TABS.map(tabBtn).join("") + '<button type="button" class="tab-fold" data-fold></button>';
    }
    // 상황 탭: 지금 것만 남긴다
    tabsEl.querySelectorAll(".tab.ctx").forEach((b) => { if (b.dataset.tab !== ctx) b.remove(); });
    if (ctx && !tabsEl.querySelector(`[data-tab="${ctx}"]`)) tabsEl.querySelector("[data-fold]").insertAdjacentHTML("beforebegin", tabBtn(ctx));
    tabsEl.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    const fold = tabsEl.querySelector("[data-fold]");
    const foldTitle = prefs.ribbon ? "도구 줄 접기" : "도구 줄 펼치기";
    if (fold.title !== foldTitle) { fold.title = foldTitle; fold.innerHTML = icon(prefs.ribbon ? "collapse" : "expand"); }
    requestAnimationFrame(moveThumb);
  }
  function moveThumb() {
    const b = tabsEl.querySelector(`[data-tab="${tab}"]`);
    const t = tabsEl.querySelector(".tab-thumb");
    if (!b || !t) return;
    t.style.width = `${b.offsetWidth}px`;
    t.style.transform = `translateX(${b.offsetLeft}px)`;
    t.classList.toggle("ctx", !!TABS[tab].ctx);
  }
  // 도구 줄: 보이는 도구가 그대로면(누름 상태·글자만 바뀐 것) 다시 쓰지 않고 reflect()로 상태만 고친다.
  // 여러 파일이 상태를 고친 뒤 render()를 부르므로(모양 복사·교정 켜기·보기 켜기·차트·검토 등) 여기서 한 번에 막는다.
  const toolsSig = (def) => tab + "|" + def.tools.map((t) => (t === SEP ? "|" : `${t.id}:${t.labelFn ? t.labelFn() : t.label}:${t.icon}:${t.more ? 1 : 0}:${t.ai ? 1 : 0}`)).join(",");
  function render() {
    ribbon.hidden = !prefs.ribbon;
    const def = TABS[tab];
    const sig = toolsSig(def);
    if (ribbon._sig === sig && ribbon.firstElementChild) { reflect(); return; }
    ribbon._sig = sig;
    ribbon.innerHTML = `<div class="rb-row">${def.tools.map((t, i) => {
      if (t === SEP) return '<span class="rb-sep"></span>';
      const on = t.on ? t.on() : null;
      return `<button type="button" class="rb${t.ai ? " ai" : ""}" data-tool="${i}" data-tool-id="${t.id}"${on !== null ? ` aria-pressed="${on}"` : ""}${["margins", "styles"].includes(t.id) ? ' aria-haspopup="menu" aria-expanded="false"' : ""}${t.id === "styles" ? ' aria-keyshortcuts="F6"' : ""} title="${esc(t.label)}" style="--d:${i * 12}ms"><span class="rb-ic">${icon(t.icon)}</span><span class="rb-label">${esc(t.labelFn ? t.labelFn() : t.label)}${t.more ? icon("chevronDown", "rb-more") : ""}</span></button>`;
    }).join("")}</div>`;
    reflect();
    requestAnimationFrame(() => { ribbon.scrollLeft = 0; ribbon.classList.toggle("ovf-r", ribbon.scrollWidth > ribbon.clientWidth + 2); ribbon.classList.remove("ovf-l"); });
  }
  function setTab(id, { flashRibbon = true } = {}) {
    if (!TABS[id]) return;
    tab = id;
    if (!prefs.ribbon && flashRibbon) { prefs.ribbon = true; savePrefs(); }
    tabsEl.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === id));
    moveThumb();
    render();
    // 탭을 바꿀 때만 도구가 차례로 떠오른다. 끝나면 표시를 지워, 뒤에 다시 그릴 때 효과가 또 돌지 않게 한다
    ribbon.classList.remove("swap"); void ribbon.offsetWidth; ribbon.classList.add("swap");
    clearTimeout(setTab._t);
    setTab._t = setTimeout(() => ribbon.classList.remove("swap"), 420 + TABS[id].tools.length * 12);
  }
  tabsEl.addEventListener("click", (e) => {
    const f = e.target.closest("[data-fold]");
    if (f) { prefs.ribbon = !prefs.ribbon; savePrefs(); renderTabs(); render(); setTimeout(() => MG.refreshDocument(), 50); return; }
    const b = e.target.closest("[data-tab]");
    if (b) setTab(b.dataset.tab);
  });
  tabsEl.addEventListener("dblclick", (e) => { if (e.target.closest("[data-tab]")) { prefs.ribbon = !prefs.ribbon; savePrefs(); renderTabs(); render(); } });
  tabsEl.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  ribbon.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) { e.preventDefault(); MG.rememberRange(); MG.record(); } });
  ribbon.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tool]");
    if (!b) return;
    const t = TABS[tab].tools[Number(b.dataset.tool)];
    if (!t) return;
    Promise.resolve().then(() => (t.menu ? t.menu(b) : t.run(b))).then(() => setTimeout(reflect, 30)).catch(MG.report);
  });

  // 서식 줄(한글의 아래 줄): 파일·되돌리기 · 스타일·글꼴·크기 · 가가가가·색·형광펜 · 정렬 6 · 줄 간격 · 목록
  function renderFmt() {
    const options = list => list.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join("");
    const styleOpts = `<optgroup label="한글 기본 스타일">${options(MG.STYLES.filter(s => s.han != null))}</optgroup><optgroup label="문결 스타일">${options(MG.STYLES.filter(s => s.han == null))}</optgroup>`;
    fmt.innerHTML = `
      <div class="fb-group">
        <button type="button" class="fb" data-fb="new" title="${MG.shortcutLabel("새 문서 (Ctrl+N)")}">${icon("newDoc")}</button>
        <button type="button" class="fb" data-fb="open" title="${MG.shortcutLabel("열기 (Ctrl+O)")}">${icon("folder")}</button>
        <button type="button" class="fb" data-fb="save" title="${MG.shortcutLabel("저장 (Ctrl+S)")}">${icon("save")}</button>
        <button type="button" class="fb" data-fb="print" title="${MG.shortcutLabel("인쇄 (Ctrl+P)")}">${icon("print")}</button>
      </div><span class="fb-sep"></span>
      <div class="fb-group">
        <button type="button" class="fb" data-fb="undo" title="${MG.shortcutLabel("되돌리기 (Ctrl+Z)")}">${icon("undo")}</button>
        <button type="button" class="fb" data-fb="redo" title="${MG.shortcutLabel("다시 실행 (Ctrl+Y)")}">${icon("redo")}</button>
      </div><span class="fb-sep"></span>
      <select class="fb-select style" id="fb-style" title="스타일">${styleOpts}</select>
      <select id="fb-font" aria-hidden="true" tabindex="-1" hidden>${$("font-family").innerHTML}</select>
      <div class="fb-select font font-picker-trigger" data-font-picker="fb-font"></div>
      <div class="fb-size" title="글자 크기"><input id="fb-size" type="number" min="6" max="96" step="0.5" value="11"><span>pt</span><div class="fb-steps"><button type="button" data-fb="size-up">${icon("chevronUp")}</button><button type="button" data-fb="size-down">${icon("chevronDown")}</button></div></div>
      <span class="fb-sep"></span>
      <div class="fb-group ga">
        <button type="button" class="fb g" data-fb="bold" title="${MG.shortcutLabel("굵게 (Ctrl+B)")}" aria-label="굵게" aria-pressed="false">${icon("bold")}</button>
        <button type="button" class="fb g" data-fb="italic" title="${MG.shortcutLabel("기울임 (Ctrl+I)")}" aria-label="기울임" aria-pressed="false">${icon("italic")}</button>
        <button type="button" class="fb g" data-fb="underline" title="${MG.shortcutLabel("밑줄 (Ctrl+U)")}" aria-label="밑줄" aria-pressed="false">${icon("underline")}</button><button type="button" class="fb drop" data-fb="underline-menu" title="밑줄 색" aria-label="밑줄 색" aria-haspopup="dialog" aria-expanded="false">${icon("chevronDown")}</button>
        <button type="button" class="fb g" data-fb="strike" title="취소선" aria-label="취소선" aria-pressed="false"><s>가</s></button><button type="button" class="fb drop" data-fb="strike-menu" title="취소선 색" aria-label="취소선 색" aria-haspopup="dialog" aria-expanded="false">${icon("chevronDown")}</button>
        <button type="button" class="fb g color" data-fb="color" title="글자 색"><span>가</span><i class="bar" id="fb-color-bar"></i></button><button type="button" class="fb drop" data-fb="color-menu" title="글자 색 고르기">${icon("chevronDown")}</button>
        <button type="button" class="fb g color" data-fb="mark" data-mark-control title="형광펜" aria-label="형광펜" aria-pressed="false">${icon("highlighter")}<span class="bar" id="fb-mark-bar" data-mark-swatch aria-hidden="true"></span></button><button type="button" class="fb drop" data-fb="mark-menu" title="형광펜 색 고르기" aria-label="형광펜 색 고르기" aria-haspopup="dialog" aria-expanded="false">${icon("chevronDown")}</button>
      </div><span class="fb-sep"></span>
      <div class="fb-group align">${ALIGNS.map(([k, l, ic]) => `<button type="button" class="fb" data-fb="align-${k}" title="${l} 정렬">${icon(ic)}</button>`).join("")}</div>
      <span class="fb-sep"></span>
      <div class="fb-lh" title="줄 간격">${icon("lineSpacing")}<select id="fb-lh">${[100, 130, 150, 160, 170, 180, 200, 250, 300].map((v) => `<option value="${v}">${v}</option>`).join("")}</select><span>%</span></div>
      <span class="fb-sep"></span>
      <div class="fb-group">
        <button type="button" class="fb" data-fb="bullets" title="글머리표">${icon("listBullet")}</button>
        <button type="button" class="fb" data-fb="numbers" title="문단 번호">${icon("listNumber")}</button>
        <button type="button" class="fb" data-fb="painter" title="모양 복사">${icon("painter")}</button>
      </div>`;
    document.documentElement.style.setProperty("--mg-text-swatch", color.text);
    MG.reflectMark();
    $("fb-style").value = "body";
    window.MGSpacing.reflect(editor.querySelector(BLOCKS) || editor);
    // innerHTML로 복사한 선택 목록에는 열린 문서의 선택값이 복사되지 않는다.
    $("fb-font").value = $("font-family").value;
    $("fb-size").value = $("font-size").value || MG.doc.settings.baseSize;
    fmt.querySelector('[data-fb="bold"]').setAttribute("aria-pressed", document.querySelector('[data-action="bold"]')?.getAttribute("aria-pressed") === "true");
    window.MGFontPicker?.refresh();
  }
  const color = { text: "#d70015" };
  const fbRun = {
    new: MG.newDoc, open: () => MG.openDoc(), save: () => MG.saveDoc(), print: MG.printDoc, undo: MG.undo, redo: MG.redo,
    bold: () => MG.exec("bold"), italic: () => MG.exec("italic"), underline: () => MG.exec("underline"), strike: () => MG.exec("strikeThrough"),
    color: () => MG.exec("foreColor", color.text), mark: () => MG.setMark(MG.markState().color),
    "color-menu": (a) => paletteMenu(a, "text"), "mark-menu": (a) => paletteMenu(a, "mark"),
    "underline-menu": (a) => paletteMenu(a, "underline"), "strike-menu": (a) => paletteMenu(a, "strike"),
    "size-up": () => MG.stepFontSize(0.5), "size-down": () => MG.stepFontSize(-0.5),
    bullets: (a) => bulletMenu(a), numbers: (a) => numberMenu(a), painter: formatPainter,
  };
  for (const [k] of ALIGNS) fbRun[`align-${k}`] = () => eachBlock((b) => setAlign(k, b));
  function paletteMenu(a, kind) {
    const line = kind === "underline" || kind === "strike";
    const list = kind !== "mark" ? ["#1d1d1f", "#6e6e73", "#d70015", "#bf4800", "#b25000", "#248a3d", "#0071e3", "#0040dd", "#8944ab", "#ffffff"] : [null, "#ffe066", "#fff3a3", "#c9f2c7", "#cfe6ff", "#ffd9e8", "#e9dcff", "#ffd6a5"];
    const names = kind === "mark" ? ["형광펜 해제", "노랑", "연노랑", "연두", "하늘색", "분홍", "보라", "주황"] : ["검정", "회색", "빨강", "주황", "갈색", "초록", "파랑", "진파랑", "보라", "흰색"];
    const title = { text: "글자 색", mark: "형광펜 색", underline: "밑줄 색", strike: "취소선 색" }[kind];
    MG.showMenu(a, [{ html: `<div class="pm-title">${title}</div><div class="swatches pm-sw">${list.map((c, i) => `<button type="button" class="swatch${c ? "" : " none"}" data-pal="${c || ""}" title="${names[i]}${c ? ` (${c})` : ""}" aria-label="${names[i]}${c ? ` (${c})` : ""}" style="${c ? `background:${c}` : ""}"></button>`).join("")}</div><button type="button" class="pm-more" id="pal-more"><span class="swatch rainbow" aria-hidden="true"></span>다른 색…</button>` }], { className: "color-menu" });
    a.setAttribute("aria-expanded", "true");
    const popover = $("popover");
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", title);
    const pick = (c) => {
      MG.hidePopover();
      if (line) decorate(kind, c);
      else if (kind === "text") {
        color.text = c || "#1d1d1f";
        document.documentElement.style.setProperty("--mg-text-swatch", color.text);
        fbRun.color();
      }
      else MG.setMark(c);
    };
    const buttons = [...popover.querySelectorAll("[data-pal],#pal-more")];
    buttons.slice(0, -1).forEach((b) => (b.onclick = (event) => { event.stopPropagation(); pick(b.dataset.pal || null); }));
    $("pal-more").onclick = (event) => { event.stopPropagation(); window.MGColor.open(a, { kind: line ? "text" : kind, title, value: kind === "mark" ? MG.markState().color : line ? null : color.text, onPick: (c) => pick(c) }); };
    popover.onkeydown = (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const index = buttons.indexOf(document.activeElement);
      const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
      buttons[next].focus({ preventScroll: true });
    };
    buttons[0].focus({ preventScroll: true });
  }
  fmt.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) { e.preventDefault(); MG.rememberRange(); MG.record(); } });
  fmt.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fb]");
    if (!b) return;
    Promise.resolve().then(() => fbRun[b.dataset.fb]?.(b)).then(() => setTimeout(reflect, 30)).catch(MG.report);
  });
  fmt.addEventListener("change", (e) => {
    if (e.target.id === "fb-style") MG.applyStyle(e.target.value);
    else if (e.target.id === "fb-font") { $("font-family").value = e.target.value; $("font-family").dispatchEvent(new Event("change")); }
    else if (e.target.id === "fb-size") MG.setFontSize(e.target.value);
    else if (e.target.id === "fb-lh" && Number(e.target.value) > 0) eachBlock(blk => window.MGSpacing.apply(blk, "percent", Number(e.target.value)));
  });
  fmt.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "fb-size") { e.preventDefault(); MG.setFontSize(e.target.value); if (!window.MGNotes?.selection()) editor.focus(); } });

  // 지금 상태 비추기
  function reflect() {
    MG.reflectMark();
    if (window.MGNotes?.selection()) { MG.reflectFormat(); return; }
    const r = MG.activeRange() || ui.lastRange;
    if (r && editor.contains(r.startContainer)) {
      const block = MG.getBlock(r.startContainer);
      const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      if (!$("fb-style")) return;
      const id = $("style-name").dataset.styleId;
      if (id && document.activeElement?.id !== "fb-style") $("fb-style").value = id;
      if (el && editor.contains(el)) {
        const cs = getComputedStyle(el);
        if (document.activeElement?.id !== "fb-size") $("fb-size").value = MG.pendingFont(r)?.size ?? Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
        if (document.activeElement?.id !== "fb-font") $("fb-font").value = $("font-family").value;
        window.MGSpacing.reflect(block);
      }
      for (const [cmd, k] of [["bold", "bold"], ["italic", "italic"], ["underline", "underline"], ["strikeThrough", "strike"]]) fmt.querySelector(`[data-fb="${k}"]`)?.setAttribute("aria-pressed", cmd === "bold" ? MG.boldState(r) : document.queryCommandState(cmd));
      const a = alignOf(block);
      for (const [k] of ALIGNS) fmt.querySelector(`[data-fb="align-${k}"]`)?.setAttribute("aria-pressed", k === a);
      fmt.querySelector('[data-fb="bullets"]')?.setAttribute("aria-pressed", document.queryCommandState("insertUnorderedList"));
      fmt.querySelector('[data-fb="numbers"]')?.setAttribute("aria-pressed", document.queryCommandState("insertOrderedList"));
    }
    fmt.querySelector('[data-fb="painter"]')?.setAttribute("aria-pressed", !!painter);
    ribbon.querySelectorAll("[data-tool]").forEach((b) => {
      const t = TABS[tab].tools[Number(b.dataset.tool)];
      if (t?.on) b.setAttribute("aria-pressed", t.on());
      if (t?.disabled) b.disabled = t.disabled();
      if (t?.labelFn) b.querySelector(".rb-label").firstChild.textContent = t.labelFn();
    });
  }
  function refreshContext(forceTable = false) {
    const next = window.MGObjects?.objectMode ? null : selImg ? "image" : window.MGChart?.selected() && TABS.chart ? "chart" : (currentCell() || (selObj?.tagName === "TABLE" && (forceTable || window.MGObjects?.selected === selObj))) ? "table" : null;
    if (next !== ctx) {
      const was = ctx;
      ctx = next;
      // 그림·차트를 누르거나 표 칸에 들어가면(표를 고치는 중이면) 그 탭으로 넘어가고, 밖으로 나오면 원래 탭으로 돌아간다.
      // 같은 표 안에서 칸만 옮기면 넘기지 않아, 표 안에서 다른 탭을 직접 고른 것은 그대로 둔다
      const prev = tab;
      if (ctx) { if (!TABS[tab].ctx) prevTab = tab; tab = ctx; }
      else if (TABS[tab].ctx && tab !== ctx) tab = !TABS[prevTab || "edit"]?.ctx ? (prevTab || "edit") : "edit";
      renderTabs();
      if (ctx && !was) { const b = tabsEl.querySelector(`[data-tab="${ctx}"]`); b?.classList.remove("appear"); void b?.offsetWidth; b?.classList.add("appear"); }
      if (tab !== prev) render();
    }
  }
  document.addEventListener("mg:selection", () => { clearTimeout(reflect._t); reflect._t = setTimeout(() => { reflect(); refreshContext(); }, 60); });
  document.addEventListener("mg:page", reflect);
  document.addEventListener("mg:spread", () => { view.edges = document.body.classList.contains("v-edges"); reflect(); });
  document.addEventListener("mg:history", () => {
    const u = fmt.querySelector('[data-fb="undo"]'), r = fmt.querySelector('[data-fb="redo"]');
    if (u) u.disabled = !MG.history.undo.length;
    if (r) r.disabled = !MG.history.redo.length;
    const reset = ribbon.querySelector('[data-tool-id="ruler-reset"]');
    if (reset) reset.disabled = !window.MGRulers.canReset();
  });
  // 창이 좁아 도구가 넘치면 끝을 흐리게 보여 주고, 휠로 옆으로 넘긴다
  function overflowHint(el) { el.classList.toggle("ovf-l", el.scrollLeft > 2); el.classList.toggle("ovf-r", el.scrollLeft + el.clientWidth < el.scrollWidth - 2); }
  for (const el of [ribbon, fmt]) {
    el.addEventListener("scroll", () => overflowHint(el), { passive: true });
    el.addEventListener("wheel", (e) => { if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); el.scrollLeft += e.deltaY; } }, { passive: false });
  }
  new ResizeObserver(() => { overflowHint(ribbon); overflowHint(fmt); }).observe(document.body);
  document.addEventListener("mg:ready", () => setTimeout(() => { overflowHint(ribbon); overflowHint(fmt); }, 100));
  window.addEventListener("resize", moveThumb);
  document.addEventListener("mg:ready", () => {
    renderFmt();
    MG.refreshStyleChoices();
    reflect();
    document.dispatchEvent(new CustomEvent("mg:history"));
    if (prefs.theme !== "system") host.setTheme?.(prefs.theme);
  });

  renderTabs();
  render();
  applyPrefs();
  window.MGRibbon = { selectObject: (el) => { selObj = el; refreshContext(!!el && el.tagName === "TABLE"); }, setTab, render, reflect, TABS, setView, view, prefs, styleSelection, selectImage, placeSelectionFrame, flash, tableOp, refreshContext, paletteMenu, applyTextColor: fbRun.color, cellColorMenu, cellLineMenu, applyCellFill, setCellLine, cellPrefs, pickedTableCells, get tab() { return tab; }, get ctx() { return ctx; } };
})();
