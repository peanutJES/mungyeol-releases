// 한글 문서의 장평(글자 폭)을 화면에 맞춘다.
// docs.js는 장평이 바뀐 낱말을 <span class="hwp-cond" style="font-stretch:70%">로 남긴다.
// 대부분의 글꼴에는 좁은·넓은 모양이 따로 없어 font-stretch만으로는 바뀌지 않으므로,
// 글자 모양을 가로로 줄이거나(scaleX) 늘리고, 줄어든 만큼 오른쪽 여백을 당겨 자리도 한글과 같게 한다.
// --hr·--hm은 화면용 값이라 저장된 뒤 다시 열면 지워지고 여기서 다시 잰다.
(() => {
  "use strict";
  const MG = window.MG;
  if (!MG) return;
  const { editor } = MG;
  const spaceWidths = new Map();
  let fontCount = document.fonts?.size || 0;
  const measurement = document.createElement("canvas").getContext("2d");
  const fontDeclarations = css => (String(css || "").match(/(?:^|;)\s*(?:font(?:-(?:family|size|weight|style|stretch|kerning))?|--hwp-font-space)\s*:[^;]*/g) || []).join(";").replace(/\s*;\s*/g, ";").trim();
  const inkBoundary = '[style*="font" i],font[face],b,strong,h1,h2,h3,h4,h5,h6,[data-hwp-ink]';
  // 2.6.30: KoPub·KoPubWorld 바탕체·돋움체의 Light·Medium·Bold 모두(굵기별 글꼴을 따로 쓰게 되어 진하게를 한글처럼 외곽선으로 그린다)
  const namedBatang = /^KoPub(?:World)?\s*(?:바탕체|돋움체|Batang|Dotum)[\s-]*(Light|Medium|Bold)$/i;

  function fitNamedBold(root) {
    // Hancom draws an outline on this named face. Switching to the Bold font
    // would change the glyphs. Preserve the document's semantic bold state.
    const available = new Map();
    let loadedFamilies;
    const visit = el => {
      const css = el.style;
      const declaredFamily = css.fontFamily || el.getAttribute("face");
      const family = (declaredFamily && !/^(?:inherit|var\()/i.test(declaredFamily) ? declaredFamily : getComputedStyle(el).fontFamily).split(",")[0].trim().replace(/^["']|["']$/g, "");
      const weight = namedBatang.test(family) && (/^(?:\d+|bold|normal)$/.test(css.fontWeight) ? css.fontWeight : getComputedStyle(el).fontWeight);
      let outline = false;
      // Bold 자체를 고른 글과 그 위에 다시 진하게를 준 글을 구분한다.
      const origin = /Bold$/i.test(family) && el.closest('[style*="font-weight" i],b,strong,h1,h2,h3,h4,h5,h6');
      const namedBold = origin && origin.dataset.fontFace === family && origin.style.fontWeight === "700";
      if (!namedBold && (weight === "bold" || Number(weight) >= 600)) {
        if (!available.has(family)) {
          // A failed local() face can coexist with a usable imported face under the same name.
          loadedFamilies ??= new Set([...document.fonts].filter(face => face.status === "loaded")
            .map(face => face.family.trim().replace(/^["']|["']$/g, "").toLowerCase()));
          available.set(family, window.MGFonts?.available(family) === true &&
            (loadedFamilies.has(family.toLowerCase()) || document.fonts.check(`400 12px "${family}"`, "가")));
        }
        outline = available.get(family);
      }
      const inherited = el.parentElement?.closest("[data-hwp-ink]")?.dataset.hwpInk === "outline";
      const state = outline === inherited ? null : outline ? "outline" : "normal";
      if (state === null) el.removeAttribute("data-hwp-ink");
      else if (el.dataset.hwpInk !== state) el.dataset.hwpInk = state;
    };
    visit(root);
    for (const el of root.querySelectorAll(inkBoundary)) visit(el);
  }

  function fitSpace(el) {
    const flag = el.style.getPropertyValue("--hwp-font-space").trim();
    if (!/^[01]$/.test(flag)) return;
    const style = getComputedStyle(el);
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const key = `${font}|${style.fontKerning}`;
    if (!spaceWidths.has(key)) {
      measurement.font = font;
      measurement.fontKerning = style.fontKerning;
      spaceWidths.set(key, measurement.measureText(" ").width / parseFloat(style.fontSize));
    }
    const natural = spaceWidths.get(key);
    // Stretched words are scaled by fitOne. Their separate whitespace spans need the same width ratio.
    const ratio = el.classList.contains("hwp-cond") ? 1 : (parseFloat(el.style.fontStretch) || 100) / 100;
    const desired = flag === "0" ? 0.5 * ratio : natural * ratio;
    const value = Math.abs(desired - natural) < 0.00001 ? "normal" : `${Number((desired - natural).toFixed(6))}em`;
    if (el.style.getPropertyValue("--hwp-space") !== value) el.style.setProperty("--hwp-space", value);
  }

  function fitOne(el) {
    const r = parseFloat(el.style.fontStretch) / 100;
    if (!(r >= 0.5 && r <= 2) || Math.abs(r - 1) < 0.005) { el.style.removeProperty("--hr"); el.style.removeProperty("--hm"); return; }
    // 겉 너비는 변형(scaleX)의 영향을 받지 않으므로 늘 원래 글자 폭이다
    const w = el.offsetWidth;
    if (!w) return;
    el.style.setProperty("--hr", String(Number(r.toFixed(4))));
    el.style.setProperty("--hm", `${Number(((r - 1) * w).toFixed(2))}px`);
  }

  function fitDecoration(el) {
    const lines = new Set();
    let color = "";
    // Decorations stop at atomic inline boxes. Recover the source decoration
    // through neutral font spans so kept Latin words follow the same command.
    for (let node = el; node && node !== editor.parentElement; node = node.parentElement) {
      const direct = node.style?.textDecorationLine || node.style?.textDecoration || "";
      const had = lines.size;
      if (/\bunderline\b/.test(direct) || !direct && /^(U|INS)$/.test(node.tagName)) lines.add("underline");
      if (/\bline-through\b/.test(direct) || !direct && /^(S|STRIKE|DEL)$/.test(node.tagName)) lines.add("line-through");
      // 밑줄 색: 줄을 처음 준 곳의 색을 따른다
      if (!color && lines.size > had && node !== el && node.style?.textDecorationColor) color = node.style.textDecorationColor;
      if (node === el && direct === "none") break;
      if (/^(P|DIV|LI|H[1-6]|TD|TH|BLOCKQUOTE)$/.test(node.tagName)) break;
    }
    const value = [...lines].join(" ") || "none";
    if (el.style.getPropertyValue("--hwp-decoration") !== value) el.style.setProperty("--hwp-decoration", value);
    if (color && value !== "none") { if (el.style.getPropertyValue("--hwp-decoration-color") !== color) el.style.setProperty("--hwp-decoration-color", color); }
    else if (el.style.getPropertyValue("--hwp-decoration-color")) el.style.removeProperty("--hwp-decoration-color");
  }
  const paragraph = "p,h1,h2,h3,h4,h5,h6,li,blockquote";
  function fitGap(el) {
    if (!el.matches(paragraph)) return;
    const css = el.style;
    const after = !css.paddingBottom && parseFloat(css.marginBottom) > 0 ? css.marginBottom : "";
    if (css.getPropertyValue("--hwp-space-after") !== after) css.setProperty("--hwp-space-after", after);
  }
  function fitGaps(root) {
    fitGap(root);
    for (const el of root.querySelectorAll('[style*="margin"],[style*="--hwp-space-after"]')) fitGap(el);
  }
  function fit(root = editor) {
    fitGaps(root);
    fitNamedBold(root);
    const count = document.fonts?.size || 0;
    if (count !== fontCount) { fontCount = count; spaceWidths.clear(); }
    if (root.style?.getPropertyValue("--hwp-font-space")) fitSpace(root);
    for (const el of root.querySelectorAll?.('[style*="--hwp-font-space"]') || []) fitSpace(el);
    const list = root.querySelectorAll ? root.querySelectorAll("span.hwp-cond") : [];
    for (const el of list) fitOne(el);
    for (const el of root.querySelectorAll?.(".hwp-word,.hwp-cond") || []) fitDecoration(el);
    fitLongWords(root);
    fitObjectLines(root);
  }
  // 2.6.41: 한글은 ‘글자처럼 취급’한 표가 든 줄에도 문단 줄 간격(170%면 글자 크기의 70%)을 표 아래에 더한다.
  // 문결은 표를 덩어리로 놓아 그 몫이 빠져, 표 하나마다 뒤 글이 2~3mm씩 위로 당겨졌다. 한글 문서에서 온 표 줄(비율 줄 간격)에만 더한다
  function fitObjectLines(root) {
    const scope = root === editor || !root?.closest ? editor : root.closest(".editor > *") || root;
    if (!scope?.querySelectorAll) return;
    const set = (el, name, value) => { if (el.style.getPropertyValue(name) !== value) { if (value) el.style.setProperty(name, value); else el.style.removeProperty(name); } };
    const blocks = new Set(scope === editor ? editor.querySelectorAll(":scope > div") : scope.parentElement === editor ? [scope] : []);
    for (const img of scope.querySelectorAll("p > img")) blocks.add(img.parentElement);
    for (const el of scope.querySelectorAll('[style*="--hwp-obj-gap"], [style*="--hwp-img-top"]')) blocks.add(el);
    if (scope.matches?.("p, div")) blocks.add(scope);
    for (const el of blocks) {
      const parent = el.parentElement;
      if (!parent) continue;
      const onlyObjects = ![...el.childNodes].some(n => n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && !/^(IMG|TABLE|BR)$/.test(n.tagName));
      const table = el.tagName === "DIV" && parent === editor && el.lastElementChild?.tagName === "TABLE" && onlyObjects;
      // 그림만 든 줄: 한글은 그 줄 높이를 그림 높이로 잡는다(글자 아래 몫을 더하지 않는다)
      const image = el.tagName === "P" && onlyObjects && !!el.querySelector(":scope > img") && (parent === editor || /^(TD|TH)$/.test(parent.tagName));
      set(el, "--hwp-img-top", image ? "1" : "");
      const ratio = /^\d+(\.\d+)?$/.test(el.style.lineHeight) ? Number(el.style.lineHeight) : 0;
      // 칸의 마지막 줄 아래 줄 간격은 칸 높이에 넣지 않는다(한글과 같이)
      const lastInCell = /^(TD|TH)$/.test(parent.tagName) && !el.nextElementSibling;
      set(el, "--hwp-obj-gap", (table || image) && ratio > 1 && !lastInCell ? `${((ratio - 1) * parseFloat(getComputedStyle(el).fontSize)).toFixed(2)}px` : "");
    }
  }

  // 2.6.41: 낱말 상자는 줄을 바꾸지 않는다(nowrap). 여러 단·글상자처럼 좁은 곳에서 한 줄보다 긴 낱말만 줄을 바꾸게 한다
  function fitLongWords(root) {
    const boxes = [...(root.querySelectorAll?.("span.hwp-word") || [])].filter(el => !/^pre/.test(el.style.whiteSpace) && !el.closest("td,th,.text-box"));
    // 화면 배율(zoom)이 걸려 있으면 getBoundingClientRect는 배율을 탄 값이고 clientWidth는 아니다 → 같은 단위로 맞춘다
    const widths = boxes.map(el => {
      const block = el.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,div");
      if (!block) return [0, Infinity];
      const z = block.offsetWidth ? block.getBoundingClientRect().width / block.offsetWidth : 1;
      return [el.getBoundingClientRect().width / (z || 1), block.clientWidth];
    });
    boxes.forEach((el, i) => {
      const [w, room] = widths[i];
      const long = w > room + 0.5 || (el.style.getPropertyValue("--hwp-wrap") && w >= room - 1);
      if (long && !el.style.getPropertyValue("--hwp-wrap")) el.style.setProperty("--hwp-wrap", "normal");
      else if (!long && el.style.getPropertyValue("--hwp-wrap")) el.style.removeProperty("--hwp-wrap");
    });
  }
  function clearDecorations(root = editor) {
    for (const el of root.querySelectorAll('[style*="--hwp-decoration"]')) {
      el.style.removeProperty("--hwp-decoration");
      el.style.removeProperty("--hwp-decoration-color");
      if (!el.style.cssText) el.removeAttribute("style");
    }
  }

  function ownLines(node) {
    const direct = node.style?.textDecorationLine || node.style?.textDecoration || "";
    if (direct) return direct.split(/\s+/).filter(line => /^(underline|line-through)$/.test(line));
    return /^(U|INS)$/.test(node.tagName) ? ["underline"] : /^(S|STRIKE|DEL)$/.test(node.tagName) ? ["line-through"] : [];
  }

  function removeDecoration(range, line) {
    if (!range || range.collapsed) return false;
    const blocked = '.inline-note,.mg-temp,[contenteditable="false"],.trk-del';
    const blocks = "P,DIV,LI,H1,H2,H3,H4,H5,H6,TD,TH,BLOCKQUOTE";
    const texts = root => {
      const out = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement.closest(blocked)) out.push(node);
      return out;
    };
    clearDecorations();
    const parts = texts(editor).filter(node => range.intersectsNode(node)).map(node => ({ node, from: range.startContainer === node ? range.startOffset : 0, to: range.endContainer === node ? range.endOffset : node.length })).filter(part => part.to > part.from);
    if (!parts.length) return false;
    const sources = new Set();
    for (const { node } of parts) for (let parent = node.parentElement; parent && parent !== editor; parent = parent.parentElement) {
      if (ownLines(parent).includes(line)) sources.add(parent);
      if (parent.matches(blocks)) break;
    }
    const affected = new Map();
    for (const source of sources) for (const node of texts(source)) {
      let decorated = false;
      for (let parent = node.parentElement; parent && parent !== editor; parent = parent.parentElement) {
        if (ownLines(parent).includes(line)) decorated = true;
        if (parent.matches(".hwp-word,.hwp-cond") && (parent.style.textDecorationLine || parent.style.textDecoration) === "none") break;
        if (parent.matches(blocks)) break;
      }
      affected.set(node, decorated);
    }
    // Move source decorations onto text runs before removing a portion. This
    // preserves original font/anchor nodes and the kept-word layout boundary.
    for (const source of sources) source.style.textDecorationLine = ownLines(source).filter(value => value !== line).join(" ") || "none";
    for (const [node, decorated] of affected) if (decorated) {
      const span = document.createElement("span"); span.style.textDecorationLine = line;
      node.replaceWith(span); span.append(node);
    }
    const selected = [];
    for (const { node, from, to } of parts) {
      if (to < node.length) node.splitText(to);
      const text = from ? node.splitText(from) : node;
      selected.push(text);
      let highest = null;
      for (let parent = text.parentElement; parent && parent !== editor && !parent.matches(blocks); parent = parent.parentElement) if (ownLines(parent).includes(line)) highest = parent;
      if (!highest) continue;
      let current = text;
      while (current.parentElement && current !== highest) {
        const parent = current.parentElement, before = parent.cloneNode(false), after = parent.cloneNode(false);
        while (parent.firstChild !== current) before.append(parent.firstChild);
        while (current.nextSibling) after.append(current.nextSibling);
        if (before.childNodes.length) { parent.before(before); parent.removeAttribute("id"); }
        if (after.childNodes.length) { after.removeAttribute("id"); parent.after(after); }
        if (ownLines(parent).includes(line)) parent.style.textDecorationLine = ownLines(parent).filter(value => value !== line).join(" ") || "none";
        current = parent;
      }
    }
    if (selected.length) {
      const selection = document.createRange(); selection.setStart(selected[0], 0); selection.setEnd(selected.at(-1), selected.at(-1).length);
      MG.selectRange(selection);
    }
    fit();
    return true;
  }

  // 문서를 열거나 쪽 설정이 바뀌면, 글꼴이 다 불러와진 뒤 한 번 더
  let t = 0;
  const later = () => { clearTimeout(t); t = setTimeout(() => fit(), 30); };
  document.addEventListener("mg:page", later);
  document.addEventListener("mg:ready", later);
  document.fonts?.ready?.then(later);
  document.fonts?.addEventListener("loadingdone", () => { spaceWidths.clear(); later(); });
  // 장평 낱말을 고치면 그 낱말만 다시 잰다
  let typed = 0;
  editor.addEventListener("input", () => {
    clearTimeout(typed);
    typed = setTimeout(() => {
      const s = window.getSelection();
      const n = s?.rangeCount ? s.getRangeAt(0).startContainer : null;
      const el = (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.("span.hwp-cond");
      if (el) fitOne(el);
      else if (editor.querySelector("span.hwp-cond:not([style*='--hr'])")) fit();
      // 그림·표가 든 줄에 글을 쓰거나 지우면 그 줄의 표·그림 줄 간격을 다시 잡는다
      const top = (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.(".editor > *");
      if (top && (top.matches('[style*="--hwp-obj-gap"], [style*="--hwp-img-top"]') || top.querySelector('img, table, [style*="--hwp-obj-gap"], [style*="--hwp-img-top"]'))) fitObjectLines(top);
    }, 120);
  });
  let objTimer = 0;
  const objLater = () => { clearTimeout(objTimer); objTimer = setTimeout(() => fitObjectLines(editor), 60); };
  // 되돌리기·붙여넣기로 새로 들어온 장평 낱말
  new MutationObserver((records) => {
    for (const rec of records) {
      if (rec.attributeName === "style") fitGap(rec.target);
      for (const n of rec.addedNodes) if (n.nodeType === 1) fitGaps(n);
    }
    for (const rec of records) {
      if (rec.type === "attributes") {
        if (rec.attributeName === "data-font-face") { later(); return; }
        const oldStyle = document.createElement("span").style;
        oldStyle.cssText = rec.oldValue || "";
        if (fontDeclarations(rec.oldValue) !== fontDeclarations(rec.target.getAttribute("style")) || oldStyle.textDecoration !== rec.target.style.textDecoration || oldStyle.textDecorationLine !== rec.target.style.textDecorationLine) { later(); return; }
      }
      // 그림·표가 들고 나거나 문단 줄 간격이 바뀌면 표·그림 줄 간격을 다시 잡는다
      if (rec.type === "childList" && [...rec.addedNodes, ...rec.removedNodes].some((n) => n.nodeType === 1 && (n.matches("img, table") || n.querySelector?.("img, table")))) objLater();
      if (rec.type === "attributes" && rec.attributeName === "style" && /^(P|DIV)$/.test(rec.target.tagName)) {
        const was = document.createElement("span").style; was.cssText = rec.oldValue || "";
        if (was.lineHeight !== rec.target.style.lineHeight) objLater();
      }
      const candidates = inkBoundary + ',span.hwp-cond,.hwp-word';
      for (const n of rec.addedNodes) if (n.nodeType === 1 && (n.matches(candidates) || n.querySelector(candidates))) { later(); return; }
    }
  }).observe(editor, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "data-font-face"], attributeOldValue: true });

  window.MGHwpFit = { fit, clearDecorations, removeDecoration };
})();
