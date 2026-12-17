// 각주·미주(한글식): 본문에는 위첨자 ‘1)’, 각주는 그 쪽 글 영역 맨 아래에 짧은 구분선과 함께, 미주는 문서 끝에 모은다.
// 자료는 그대로 <sup class="inline-note" data-note-kind="footnote|endnote" data-note="…">에 둔다(HWPX 쓰기·불러오기·.mgy와 같은 꼴).
//
// 쪽 보기(app.js: 본문이 여러 단 줄바꿈으로 쪽 높이마다 끊김)에서 쪽마다
//   ① 그 쪽에 걸린 각주를 #page-notes 층에 그려 높이를 재고
//   ② 각주 자리와 겹치는 첫 줄부터 다음 쪽으로 보낸다
//      - 문단·표 줄·그림의 첫머리면 그 덩어리에 임시 class(mg-fnbreak: break-before column)
//      - 문단 가운데 줄이면 줄 첫머리에 임시 자리 띄움(span.mg-temp.mg-fnspace, 쪽 끝까지 차는 inline-block)
//   임시 것들은 저장(docHTML)·되돌리기(snapHTML)에 들어가지 않고, 글을 고치면 쉬는 틈에 다시 짠다(한글 조합 중에는 손대지 않는다).
// 인쇄·PDF·미리 보기는 이 쪽 보기를 그대로 찍는다(beginPrint: 종이 사이 틈 0, @page 여백 0).
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, paper, esc } = MG;
  const MMPX = 96 / 25.4;
  const NOTE = 'sup.inline-note[data-note-kind="footnote"], sup.inline-note[data-note-kind="endnote"]';
  const FOOT = 'sup.inline-note[data-note-kind="footnote"]';
  const END = 'sup.inline-note[data-note-kind="endnote"]';

  // 각주 층: 본문 위에 놓되 각주 글만 누를 수 있게 한다
  const layer = document.createElement("div");
  layer.className = "page-notes";
  layer.id = "page-notes";
  paper.append(layer);
  const fallback = document.createElement("aside");
  fallback.className = "fn-floating";
  fallback.hidden = true;
  document.body.append(fallback);

  const st = { composing: false, timer: 0, running: false, items: new Map(), printing: 0, selection: null, floating: null };
  const editable = ".fn-text[contenteditable=true]";
  const noteTags = new Set("P DIV SPAN B STRONG I EM U S STRIKE DEL BR SUP SUB SMALL MARK FONT".split(" "));
  const noteStyles = new Set("font-family font-size font-weight font-style font-stretch text-decoration text-decoration-line color background-color letter-spacing line-height vertical-align text-emphasis text-emphasis-style text-emphasis-position -webkit-text-emphasis -webkit-text-emphasis-style font-variant text-shadow text-align text-align-last text-justify word-break overflow-wrap white-space white-space-collapse text-wrap-mode text-indent margin-left margin-right margin-top margin-bottom".split(" "));
  const noteCache = new WeakMap();
  for (const property of ["font-kerning", "word-spacing", "--hwp-font-space", "--hwp-latin-break"]) noteStyles.add(property);
  function cleanNote(html) {
    const body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
    for (const el of [...body.querySelectorAll("*")]) {
      if (!noteTags.has(el.tagName)) {
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|SVG|MATH|VIDEO|AUDIO|CANVAS|TEMPLATE|NOSCRIPT|HEAD|TITLE|META|LINK|BUTTON|INPUT|SELECT|TEXTAREA|FORM|IMG)$/.test(el.tagName)) el.remove();
        else el.replaceWith(...el.childNodes);
        continue;
      }
      for (const attr of [...el.attributes]) {
        if (attr.name === "style") {
          for (const key of [...el.style]) {
            const val = el.style.getPropertyValue(key);
            if (!noteStyles.has(key) || /(?:url|expression|var)\s*\(/i.test(val) || key === "--hwp-font-space" && !/^[01]$/.test(val.trim()) || key === "--hwp-latin-break" && !/^(word|character|hyphen)$/.test(val.trim())) el.style.removeProperty(key);
          }
          if (!el.style.length) el.removeAttribute("style");
        } else if (attr.name === "class") {
          const classes = [...el.classList].filter(name => name === "hwp-word" || name === "hwp-cond");
          if (classes.length) el.className = classes.join(" "); else el.removeAttribute("class");
        } else if (el.tagName !== "FONT" || !["face", "size", "color"].includes(attr.name)) el.removeAttribute(attr.name);
      }
    }
    return body.innerHTML;
  }

  function noteBody(n) {
    if (!n.hasAttribute("data-note-html")) {
      const template = new DOMParser().parseFromString(defaultNoteBody(n.dataset.noteKind), "text/html").body;
      const paragraph = template.firstElementChild;
      paragraph.replaceChildren(document.createTextNode(n.dataset.note || ""));
      return paragraph.outerHTML;
    }
    const raw = n.dataset.noteHtml;
    const cached = noteCache.get(n);
    if (cached?.raw === raw) return cached.html;
    const html = cleanNote(raw);
    noteCache.set(n, { raw, html });
    return html;
  }

  function defaultNoteBody(kind) {
    const stored = MG.doc.settings.noteStyles?.[kind];
    if (stored) return cleanNote(stored);
    return '<p style="font-family:&quot;\uD568\uCD08\uB86C\uBC14\uD0D5&quot;,&quot;\uBC14\uD0D5&quot;,Batang,&quot;HCR Batang&quot;,serif;font-size:9pt;font-weight:400;font-style:normal;color:#000000;line-height:1.3;text-align:justify;margin-left:13.1pt;margin-right:0pt;text-indent:-13.1pt;margin-top:0pt;margin-bottom:0pt;word-break:keep-all"><br></p>';
  }

  // The automatic number belongs to the first paragraph, just as in HWP.
  // Keep it out of serialized note content and text-selection offsets.
  function noteContent(host) {
    const copy = host.cloneNode(true);
    copy.querySelectorAll(".fn-num").forEach((number) => number.remove());
    return copy;
  }
  function noteWalker(host) {
    return document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => node.parentElement?.closest(".fn-num") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
  }
  function notePlain(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data;
    if (node.nodeName === "BR") return "\n";
    const text = [...node.childNodes].map(notePlain).join("");
    return /^(P|DIV)$/.test(node.nodeName) ? text + "\n" : text;
  }

  const roman = (n) => {
    const digits = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    let out = "";
    for (const [value, letter] of digits) { const count = Math.floor(n / value); out += letter.repeat(count); n %= value; }
    return out;
  };

  function labelFor(kind, i) {
    const f = MG.doc.settings.noteFormat?.[kind];
    const n = i + (f?.start || 1);
    let val = String(n);
    if (n > 0 && n <= 3999) {
      if (f?.format === "ROMAN_CAPITAL") val = roman(n);
      else if (f?.format === "ROMAN_SMALL") val = roman(n).toLowerCase();
      else if (f?.format === "CIRCLED_DIGIT" && n <= 20) val = String.fromCodePoint(0x245f + n);
      else if (f?.format === "LATIN_CAPITAL" || f?.format === "LATIN_SMALL") {
        let index = n;
        val = "";
        while (index) { index--; val = String.fromCharCode((f.format === "LATIN_CAPITAL" ? 65 : 97) + index % 26) + val; index = Math.floor(index / 26); }
      } else if (f?.format === "USER_CHAR" && f.userChar) val = f.userChar;
    }
    return `${f?.prefix || ""}${val}${f?.suffix ?? ")"}`;
  }

  const unitMM = (value, max = 999) => `${Math.max(0, Math.min(max, Number(value) || 0)) / (7200 / 25.4)}mm`;
  function styleNotes(el, kind) {
    const f = MG.doc.settings.noteFormat?.[kind];
    if (!f) return;
    const sep = el.querySelector(".fn-sep");
    if (Number.isFinite(f.lineLen) && f.lineLen >= 0) sep.style.width = unitMM(f.lineLen, 100000);
    if (Number.isFinite(f.lineWidth)) sep.style.borderTopWidth = `${Math.max(0, Math.min(5, f.lineWidth))}mm`;
    if (/^#[0-9a-f]{6}$/i.test(f.lineColor)) sep.style.borderTopColor = f.lineColor;
    if (f.lineType === "NONE") sep.style.borderTopStyle = "none";
    else if (f.lineType === "DOT") sep.style.borderTopStyle = "dotted";
    else if (f.lineType === "DASH" || f.lineType === "LONG_DASH") sep.style.borderTopStyle = "dashed";
    else if (f.lineType === "DOUBLE") sep.style.borderTopStyle = "double";
    if (Number.isFinite(f.above)) el.style.setProperty("--fn-above", unitMM(f.above, 10000));
    if (Number.isFinite(f.below)) sep.style.marginBottom = unitMM(f.below, 10000);
    if (Number.isFinite(f.between)) el.style.setProperty("--fn-between", unitMM(f.between, 10000));
    el.classList.toggle("fn-raise-num", !!f.sup);
  }

  // ---------------------------------------------------------------- 번호
  function renumber() {
    for (const kind of ["footnote", "endnote"]) {
      [...editor.querySelectorAll(`sup.inline-note[data-note-kind="${kind}"]`)].forEach((n, i) => {
        const t = labelFor(kind, i);
        if (n.textContent !== t) n.textContent = t;
      });
    }
  }

  // ---------------------------------------------------------------- 임시 자리 띄움 지우기
  function clearCuts() {
    const parents = new Set();
    editor.querySelectorAll(".mg-fnspace").forEach((s) => { parents.add(s.parentNode); s.remove(); });
    parents.forEach((p) => { if (p && editor.contains(p)) p.normalize(); });
    editor.querySelectorAll(".mg-fnbreak").forEach((b) => { b.classList.remove("mg-fnbreak"); if (!b.className) b.removeAttribute("class"); });
  }

  // ---------------------------------------------------------------- 미주: 문서 끝 목록(흐름 안에 두어 쪽을 따라 넘어간다)
  function drawEndnotes(ends) {
    let box = editor.querySelector(":scope > .mg-endnotes");
    if (!ends.length) { box?.remove(); return; }
    if (!box) {
      box = document.createElement("div");
      box.className = "mg-temp mg-endnotes";
      box.contentEditable = "false";
    }
    if (box !== editor.lastElementChild || box.nextSibling) editor.append(box);
    // 한글처럼 구분선 아래에 미주만 둔다(‘미주’ 제목은 넣지 않는다 — 사용자 요청 2026-11-29)
    const html = `<div class="fn-sep"></div>` + ends.map((n, i) => item(n, i, "endnote")).join("");
    if (box._html !== html) { box.innerHTML = html; box._html = html; }
    styleNotes(box, "endnote");
    wireItems(box, ends);
  }
  function item(n, i, kind) {
    const content = document.createElement("template");
    content.innerHTML = noteBody(n);
    // Pretty-printed HTML may put formatting whitespace before its first P.
    // It must not turn into a new paragraph containing only the number.
    const leading = content.content.firstElementChild;
    if (leading?.matches("p,div")) {
      const before = [];
      for (let node = content.content.firstChild; node && node !== leading; node = node.nextSibling) before.push(node);
      if (before.every((node) => node.nodeType === 8 || (node.nodeType === 3 && !node.data.trim()))) before.forEach((node) => node.remove());
    }
    let first = content.content.firstChild;
    if (!first || first.nodeType !== 1 || !first.matches("p,div")) {
      const paragraph = document.createElement("p");
      content.content.prepend(paragraph);
      while (paragraph.nextSibling && !(paragraph.nextSibling.nodeType === 1 && paragraph.nextSibling.matches("p,div"))) paragraph.append(paragraph.nextSibling);
      first = paragraph;
    }
    const number = document.createElement("button");
    number.type = "button";
    number.className = "fn-num";
    number.contentEditable = "false";
    number.tabIndex = -1;
    number.title = kind === "footnote" ? "\uBCF8\uBB38\uC758 \uAC01\uC8FC \uC790\uB9AC\uB85C" : "\uBCF8\uBB38\uC758 \uBBF8\uC8FC \uC790\uB9AC\uB85C";
    number.textContent = n.textContent + " ";
    first.prepend(number);
    const name = kind === "footnote" ? "\uAC01\uC8FC" : "\uBBF8\uC8FC";
    return '<div class="fn-item" data-kind="' + kind + '" data-i="' + i + '"><div class="fn-text" contenteditable="' + !MG.doc.settings.readOnly + '" spellcheck="false" aria-label="' + name + '" data-placeholder="' + name + ' \uB0B4\uC6A9\uC744 \uC785\uB825\uD558\uC138\uC694">' + content.innerHTML + '</div></div>';
  }
  function wireItems(root, notes) {
    window.MGHwpFit?.fit(root);
    root.querySelectorAll(".fn-item").forEach((el) => { const n = notes[Number(el.dataset.i)]; el._marker = n; st.items.set(n, el); });
  }

  // ---------------------------------------------------------------- 쪽 크기
  const screenRects = node => Array.from(node.getClientRects(), MG.scaledEditorRect);
  function geom() {
    const s = MG.doc.settings, m = s.margins;
    const { h } = MG.pageSize();
    const textH = Math.max(20, h - m.top - m.bottom - m.header - m.footer);
    const gapNow = parseFloat(getComputedStyle(paper).getPropertyValue("--sheet-gap")) || 10;
    const rowGap = m.bottom + m.footer + gapNow + m.top + m.header;
    const z = (MG.ui.zoom || 100) / 100;
    const er = MG.documentRect(editor);
    const px = MMPX * z;
    const pitch = textH + rowGap;
    const spread = MG.spreadActive(), pitchX = spread ? MG.spreadPitchX() : 0;
    const pages = spread ? MG.spreadPageCount() : Math.max(1, Math.round((er.height / px + rowGap) / pitch));
    const tail = parseFloat(paper.style.getPropertyValue("--page-tail")) || 0;
    return { s, m, h, textH, pitch, z, px, top: er.top, left: er.left, right: er.right, pages, spread, pitchX, tail };
  }
  // 2.6.41: 한글은 쪽 끝 줄을 글자 높이까지만 재서 남긴다(줄 아래 간격은 쪽 아래 여백으로 넘쳐도 된다).
  // 브라우저는 줄 상자 전체가 들어가야 남기므로 단을 늘릴 몫: 문단 줄 간격 중 가장 큰 것(글자 높이를 넘지 않게)
  function pageTail() {
    let tail = 0;
    for (const b of editor.children) {
      if (!b.matches("p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote")) continue;
      const cs = getComputedStyle(b);
      const fs = parseFloat(cs.fontSize), lh = parseFloat(cs.lineHeight);
      if (fs > 0 && lh > fs) tail = Math.max(tail, Math.min(lh - fs, fs));
    }
    return Math.round(tail * 100) / 100;
  }
  // 한글이 재는 줄 아래 끝: 줄 상자 위(글 조각 상자에서 반쪽 줄 간격을 뺀 자리) + 글자 크기
  let lineMetrics = new Map();
  function textBottom(el, r, g) {
    let m = lineMetrics.get(el);
    if (!m) { const cs = getComputedStyle(el); m = [parseFloat(cs.fontSize), parseFloat(cs.lineHeight)]; lineMetrics.set(el, m); }
    const [fs, lh] = m;
    if (!(fs > 0) || !(lh > 0)) return r.bottom;
    return r.top - (lh * g.z - r.height) / 2 + fs * g.z;
  }
  const rowFor = (i, g) => g.spread ? MG.pageSlot(i).row : i;
  // Chromium discards the top margin of a paragraph at a column boundary.
  // Hancom keeps it. Use a layout-only rule so the original paragraph
  // spacing is still editable and is saved just once.
  const pageSpacing = document.head.appendChild(document.createElement("style"));
  function paragraphSpacing() {
    const candidates = [];
    const counts = new Map();
    for (const block of editor.children) {
      const tag = block.localName;
      const n = (counts.get(tag) || 0) + 1;
      counts.set(tag, n);
      if (block.matches("p,h1,h2,h3,h4,h5,h6") && block.style.getPropertyValue("--hwp-latin-break") &&
          parseFloat(block.style.marginTop) > 0) candidates.push({ block, selector: `#editor > ${tag}:nth-of-type(${n})` });
    }
    return candidates;
  }
  function keepPageSpacing(candidates, g, start = 0, upTo = Infinity) {
    let index = start;
    for (; index < candidates.length; index++) {
      const { block, selector } = candidates[index];
      const r = screenRects(block)[0];
      if (!r) continue;
      const page = pageOf(r, g);
      if (page > upTo) break;
      const top = g.top + rowFor(page, g) * g.pitch * g.px;
      if (page > 0 && (upTo === Infinity || page === upTo) && Math.abs(r.top - top) <= Math.max(1, g.z)) {
        pageSpacing.sheet.insertRule(`${selector}{padding-top:${block.style.marginTop}}`, pageSpacing.sheet.cssRules.length);
      }
    }
    return index;
  }
  const pageOf = (r, g) => {
    const row = Math.max(0, Math.floor((r.top + 1 - g.top) / (g.pitch * g.px)));
    if (!g.spread) return row;
    return MG.pageAtPoint(r.left + 1, r.top + 1, Infinity) - 1;
  };

  // 이 쪽에서 limitY(화면 y)를 넘는 첫 줄(글 조각이나 그림)
  function firstOver(pTop, pBot, limitY, page, g, from = 0) {
    const range = document.createRange();
    const kids = editor.children;
    for (let k = Math.max(0, from); k < kids.length; k++) {
      const hit = overIn(kids[k], range, pTop, pBot, limitY, page, g);
      if (hit !== undefined) return hit;
    }
    return null;
  }
  // 한 덩어리(본문 맨 위 자식) 안에서 찾는다. 다음 쪽에 이르렀으면 null, 못 찾았으면 undefined
  function overIn(root, range, pTop, pBot, limitY, page, g) {
    if (root.classList?.contains("mg-temp")) return undefined;
    // 단은 쪽 글 영역보다 줄 간격(tail)만큼 길다. 그 몫에 통째로 들어간 줄도 이 쪽 것이다
    const colEnd = pBot + (g.tail || 0) * g.z;
    if (root.matches?.("img, figure, .mg-shape, hr")) {
      for (const r of screenRects(root)) {
        if (!r.height) continue;
        if (g.spread) { const idx = pageOf(r, g); if (idx > page) return null; if (idx < page) continue; }
        if (r.top >= colEnd - 0.5) return null;
        if (r.top < pTop - 0.5 || r.bottom <= limitY + 0.5) continue;
        return { node: root, rect: r };
      }
      return undefined;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(n) {
        if (n.nodeType === 1) {
          // 각주 자리(위첨자)는 그 줄의 글로 잰다
          if (n.classList.contains("mg-temp") || n.matches("sup.inline-note")) return NodeFilter.FILTER_REJECT;
          if (n.matches("img, figure, .mg-shape, hr")) return NodeFilter.FILTER_ACCEPT;
          const r = MG.documentRect(n);
          if (r.bottom < pTop - 1) return NodeFilter.FILTER_REJECT; // 앞쪽에 다 있는 덩어리는 건너뛴다
          // 쪽에서 나뉘지 않은 표 줄은 칸 테두리·안쪽 여백까지 쪽 안에 들어야 한다
          if (n.matches("tr") && screenRects(n).filter((x) => x.height).length === 1) return NodeFilter.FILTER_ACCEPT;
          return NodeFilter.FILTER_SKIP;
        }
        return n.data.length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    if (MG.documentRect(root).bottom < pTop - 1) return undefined;
    // 이 쪽에 놓인 조각이 모두 한계 위에서 끝나면 글 조각까지 볼 것 없다(긴 문서에서 쪽마다 글 전체를 재지 않게)
    if (!g.spread) {
      const frags = screenRects(root).filter((r) => r.height);
      const here = frags.filter((r) => r.top < colEnd - 0.5 && r.bottom > pTop - 0.5);
      if (frags.length && here.every((r) => r.bottom <= limitY + 0.5)) return frags.some((r) => r.top >= colEnd - 0.5) ? null : undefined;
    }
    // 빈 문단(<br>만 있음)도 한 줄이다: 줄 위 + 글자 크기가 쪽 끝을 넘으면 다음 쪽으로(한글과 같이)
    if (root.matches?.("p,h1,h2,h3,h4,h5,h6,blockquote") && !root.textContent && !root.querySelector("img,figure,table,hr,.mg-shape,svg,canvas,iframe,video")) {
      const r = screenRects(root).find((x) => x.height);
      if (!r) return undefined;
      if (g.spread) { const idx = pageOf(r, g); if (idx > page) return null; if (idx < page) return undefined; }
      if (r.top >= colEnd - 0.5) return null;
      const cs = getComputedStyle(root);
      const top = r.top + ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.borderTopWidth) || 0)) * g.z;
      const fs = (parseFloat(cs.fontSize) || 0) * g.z;
      if (top < pTop - 0.5 || top + fs <= limitY + 0.5) return undefined;
      return { node: root, rect: { top, bottom: top + fs, left: r.left, right: r.right, width: r.width, height: fs } };
    }
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      let rects;
      if (n.nodeType === 3) { range.selectNodeContents(n); rects = screenRects(range); } else rects = screenRects(n);
      const textLike = n.nodeType === 3;
      const holder = n.nodeType === 3 ? n.parentElement : n;
      for (const r of rects) {
        if (!r.height) continue;
        if (g.spread) {
          const idx = pageOf(r, g);
          if (idx > page) return null;
          if (idx < page) continue;
        }
        if (r.top >= colEnd - 0.5) return null; // 다음 쪽에 이르렀다 → 이 쪽은 넘치는 줄이 없다
        if (r.top < pTop - 0.5 || (textLike ? textBottom(holder, r, g) : r.bottom) <= limitY + 0.5) continue;
        return { node: n, rect: r };
      }
    }
    return undefined;
  }
  const BLOCK = "li, p, h1, h2, h3, h4, h5, h6, pre, td, th, blockquote, figure, .text-box, div";
  function blockOf(node) {
    let el = node.nodeType === 3 ? node.parentElement : node;
    if (el.matches?.("figure") || el.closest?.("figure")) return el.closest("figure");
    el = el.closest(BLOCK);
    return el && el !== editor && editor.contains(el) ? el : null;
  }
  function firstLineTop(b) {
    const r = document.createRange();
    r.selectNodeContents(b);
    for (const x of screenRects(r)) if (x.height) return x.top;
    return MG.documentRect(b).top;
  }
  // 접힌 본문 커서 바로 앞이 쪽 넘김 자리 띄움인가
  function spaceBeforeCaret() {
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed || !editor.contains(sel.anchorNode)) return null;
    const n = sel.anchorNode, o = sel.anchorOffset;
    const prev = n.nodeType === 3 ? (o === 0 ? n.previousSibling : null) : n.childNodes[o - 1];
    return prev?.nodeType === 1 && prev.classList.contains("mg-fnspace") ? prev : null;
  }
  function caretAfterCut() { return !!spaceBeforeCaret(); }
  function keepCaretAfterCut() {
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed || !editor.contains(sel.anchorNode) || spaceBeforeCaret()) return;
    const n = sel.anchorNode, o = sel.anchorOffset;
    const next = n.nodeType === 3 ? (o === n.length ? n.nextSibling : null) : n.childNodes[o];
    if (!(next?.nodeType === 1 && next.classList.contains("mg-fnspace"))) return;
    const r = document.createRange();
    if (next.nextSibling?.nodeType === 3) r.setStart(next.nextSibling, 0); else r.setStartAfter(next);
    r.collapse(true);
    sel.removeAllRanges(); sel.addRange(r);
  }
  // 그 줄부터 다음 쪽으로
  function cut(found, pBot, g) {
    const { node, rect } = found;
    const b = blockOf(node);
    if (node.nodeType === 1 && node.matches("tr")) { node.classList.add("mg-fnbreak"); return true; }
    if (node.nodeType === 1 && node === b) { b.classList.add("mg-fnbreak"); return true; } // 빈 문단 통째로
    const cell = (node.nodeType === 3 ? node.parentElement : node).closest("td, th");
    // 이미 두 쪽에 걸쳐 나뉜 표 줄(긴 칸)은 통째로 넘기면 앞 쪽이 크게 빈다 → 칸 안의 그 줄만 넘긴다
    const splitRow = !!cell && editor.contains(cell) && screenRects(cell.closest("tr")).filter((x) => x.height).length > 1;
    if (cell && editor.contains(cell) && !splitRow) { cell.closest("tr").classList.add("mg-fnbreak"); return true; }
    if (!splitRow && b && (b.matches("figure") || Math.abs(firstLineTop(b) - rect.top) < 1.5)) {
      b.classList.add("mg-fnbreak");
      return true;
    }
    // 문단 가운데 줄: 줄 첫머리에 쪽 끝까지 차는 자리 띄움을 넣는다
    const page = pageOf(rect, g);
    const matching = b && screenRects(b).filter((x) => !g.spread || pageOf(x, g) === page);
    const left = matching?.length ? Math.min(...matching.map((x) => x.left)) + (parseFloat(getComputedStyle(b).paddingLeft) || 0) * g.z : rect.left;
    // 줄 첫머리 자리: 화면의 그 점을 짚어 찾는다(각주 층은 잠깐 투명하게 — 층 위를 짚으면 본문을 못 찾는다)
    layer.classList.add("measuring");
    let pos = document.caretRangeFromPoint(left + 1, rect.top + rect.height / 2);
    layer.classList.remove("measuring");
    const onLine = (r) => {
      if (!r) return false;
      // 자동 줄바꿈 경계의 collapsed Range는 앞줄 끝 좌표를 돌려줄 수 있다.
      // 다음 글자 상자로 실제 줄을 확인하고 삽입 위치(offset)는 그대로 쓴다.
      const probe = r.cloneRange(), n = probe.startContainer, off = probe.startOffset;
      if (probe.collapsed && n.nodeType === 3 && off < n.length) {
        const length = n.data.codePointAt(off) > 0xffff ? 2 : 1;
        probe.setEnd(n, Math.min(n.length, off + length));
      }
      return screenRects(probe).some((x) => x.height && (!g.spread || pageOf(x, g) === page)
        && Math.abs(x.top - rect.top) <= Math.max(2, rect.height / 2));
    };
    if (!pos || !editor.contains(pos.startContainer) || !onLine(pos)) {
      // 짚기가 빗나가면 그 글 조각 안에서 이 줄의 첫 글자를 찾는다
      pos = null;
      if (node.nodeType === 3) {
        const r = document.createRange();
        let lo = 0, hi = node.data.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          r.setStart(node, mid); r.setEnd(node, mid + 1);
          const x = screenRects(r)[0];
          const idx = x && g.spread ? pageOf(x, g) : page;
          if (x && (idx > page || (idx === page && x.top >= rect.top - 1))) hi = mid; else lo = mid + 1;
        }
        pos = document.createRange(); pos.setStart(node, lo); pos.collapse(true);
        if (!onLine(pos)) pos = null;
      }
    }
    if (!pos) { if (b && !splitRow) { b.classList.add("mg-fnbreak"); return true; } return false; }
    const sp = document.createElement("span");
    sp.className = "mg-temp mg-fnspace";
    sp.contentEditable = "false";
    sp.setAttribute("aria-hidden", "true");
    sp.style.height = `${Math.max(1, (pBot - rect.top) / g.z + (g.tail || 0) - 1.5).toFixed(2)}px`;
    pos.collapse(true);
    pos.insertNode(sp);
    return true;
  }

  // ---------------------------------------------------------------- 각주 덩어리
  function block(i, set, g) {
    const el = document.createElement("div");
    el.className = "fn-block";
    const T = g.m.top + g.m.header;
    el.style.top = `calc(${rowFor(i, g)} * (${g.h}mm + var(--sheet-gap, 10mm)) + ${(T + g.textH).toFixed(2)}mm)`;
    if (g.spread) {
      el.style.left = `${g.m.left + MG.pageSlot(i).column * g.pitchX}mm`;
      el.style.right = "auto";
      el.style.width = `${MG.pageSize().w - g.m.left - g.m.right}mm`;
    }
    el.innerHTML = '<div class="fn-sep"></div>' + set.map((n) => item(n, allFoot.indexOf(n), "footnote")).join("");
    styleNotes(el, "footnote");
    layer.append(el);
    window.MGHwpFit?.fit(el);
    return el;
  }
  let allFoot = [];

  // ---------------------------------------------------------------- 쪽 짜기
  function layout() {
    st.timer = 0;
    if (st.running) return;
    if (st.composing) { schedule(400); return; }
    st.running = true;
    const keep = saveFocus();
    // 본문 커서가 쪽 넘김 자리 띄움 바로 뒤(다음 쪽 줄 첫머리)에 있으면, 다시 자른 뒤에도 그 뒤에 둔다
    // (자리 띄움을 지웠다 같은 자리에 다시 넣으면 커서가 앞 쪽 줄 끝으로 붙는다)
    const afterCut = caretAfterCut();
    try {
      renumber();
      st.items.clear();
      const ends = [...editor.querySelectorAll(END)];
      allFoot = [...editor.querySelectorAll(FOOT)];
      drawEndnotes(ends);
      const pageView = document.body.classList.contains("page-view");
      clearCuts();
      layer.innerHTML = "";
      while (pageSpacing.sheet.cssRules.length) pageSpacing.sheet.deleteRule(0);
      // 이어 보기·여러 단 문서는 각주를 쪽 아래에 두지 않는다(본문의 ‘1)’을 누르면 창에서 고친다)
      lineMetrics = new Map();
      // 줄 아래 간격이 쪽 아래 여백(꼬리말 포함)을 넘어 종이 밖으로 나가지 않게 여백 안에서 자른다
      const m = MG.doc.settings.margins || {};
      const room = Math.max(0, ((Number(m.bottom) || 0) + (Number(m.footer) || 0) - 0.5) * MMPX);
      const tail = pageView && MG.doc.settings.columns <= 1 ? Math.min(pageTail(), Math.round(room * 100) / 100) : 0;
      if (paper.style.getPropertyValue("--page-tail") !== `${tail}px`) paper.style.setProperty("--page-tail", `${tail}px`);
      if (!pageView || MG.doc.settings.columns > 1) return;
      let g = geom();
      const candidates = paragraphSpacing();
      // 각주가 없어도 쪽마다 끝 줄을 한글 잣대로 본다(넘치는 줄만 다음 쪽으로)
      let first = 0, scan = 0;
      const kids = editor.children;
      for (let i = 0; i < 400; i++) {
        g = geom();
        if (i >= g.pages) break;
        const nextCandidate = keepPageSpacing(candidates, g, first, i);
        const pTop = g.top + rowFor(i, g) * g.pitch * g.px, pBot = pTop + g.textH * g.px;
        const onPage = (n) => { const r = MG.documentRect(n); const y = r.top + r.height / 2; return y >= pTop - 1 && y < pBot + 1 && (!g.spread || pageOf(r, g) === i); };
        while (scan < kids.length && MG.documentRect(kids[scan]).bottom < pTop - 1) scan++;
        const set = allFoot.length ? allFoot.filter(onPage) : [];
        if (!set.length) {
          const over = firstOver(pTop, pBot, pBot, i, g, scan);
          if (over) cut(over, pBot, g); else first = nextCandidate;
          continue;
        }
        // 앞에서부터 하나씩: 각주를 더 얹어도 그 각주 자리(줄)가 남은 글 영역 안에 들면 이 쪽에 둔다.
        // 들지 못하는 첫 각주는 그 줄째 다음 쪽으로 넘긴다(각주와 그 자리는 늘 같은 쪽)
        let el = null, limitY = pBot, took = 0;
        for (let k = 1; k <= set.length; k++) {
          const next = block(i, set.slice(0, k), g);
          const F = Math.min(MG.documentRect(next).height / g.px, g.textH * 0.7);
          const lim = pBot - F * g.px;
          if (lineBottom(set[k - 1]) <= lim + 0.5) { el?.remove(); el = next; limitY = lim; took = k; }
          else { next.remove(); break; }
        }
        if (took < set.length) limitY = Math.min(limitY, lineTop(set[took]) - 0.5);
        // 받아들인 덩어리의 각주만 본문 자리와 잇는다(시험 삼아 그렸다 지운 덩어리는 잇지 않는다)
        el?.querySelectorAll(".fn-item").forEach((it) => { const n = allFoot[Number(it.dataset.i)]; it._marker = n; st.items.set(n, it); });
        const over = firstOver(pTop, pBot, limitY, i, g, scan);
        if (over) cut(over, pBot, g);
        else first = nextCandidate;
      }
    } finally {
      drawFallback();
      if (afterCut) keepCaretAfterCut();
      mo.takeRecords();
      st.running = false;
      restoreFocus(keep);
      if (!st.printing) MG.refreshDocument();
    }
  }
  // 각주 자리(‘1)’)가 놓인 줄의 글자 상자 위·아래(쪽 넘김을 재는 firstOver와 같은 잣대: 글 조각의 상자)
  function charRect(n) {
    const r = document.createRange();
    for (const [node, back] of [[n.nextSibling, false], [n.previousSibling, true]]) {
      if (node?.nodeType === 3 && node.data.replace(/\u200b/g, "").length) {
        const k = back ? node.data.length - 1 : node.data.search(/[^\u200b]/);
        r.setStart(node, k); r.setEnd(node, k + 1);
        const x = screenRects(r)[0];
        if (x && x.height) return x;
      }
    }
    return MG.documentRect(n);
  }
  const lineBottom = (n) => charRect(n).bottom;
  const lineTop = (n) => charRect(n).top;
  function schedule(ms = 260) {
    clearTimeout(st.timer);
    st.timer = setTimeout(layout, ms);
  }

  // 다시 짜도 각주를 적던 자리는 그대로
  function noteHost(node) { return (node?.nodeType === 1 ? node : node?.parentElement)?.closest(editable) || null; }
  function selection({ remembered = true } = {}) {
    const sel = window.getSelection();
    const range = sel.rangeCount ? sel.getRangeAt(0) : null;
    const host = range && noteHost(range.startContainer);
    if (host && host === noteHost(range.endContainer)) {
      const marker = host.closest(".fn-item")._marker;
      if (editor.contains(marker)) st.selection = { host, marker, range: range.cloneRange() };
      return st.selection;
    }
    if (range && document.activeElement === editor && editor.contains(range.startContainer)) clearSelection();
    const old = st.selection;
    if (remembered && old?.host.isConnected && old.host.contains(old.range.startContainer) && editor.contains(old.marker)) return old;
    return null;
  }
  function clearSelection() { st.selection = null; }
  function charOffset(host, node, offset) {
    const r = document.createRange();
    r.selectNodeContents(host);
    r.setEnd(node, offset);
    const copy = document.createElement("div");
    copy.append(r.cloneContents());
    return noteContent(copy).textContent.length;
  }
  function offsetPoint(host, off, preferNext = false) {
    const walker = noteWalker(host);
    let node = walker.nextNode();
    while (node) {
      if (off <= node.length) {
        if (preferNext && off === node.length) { const next = walker.nextNode(); if (next) return [next, 0]; }
        return [node, Math.max(0, off)];
      }
      off -= node.length;
      node = walker.nextNode();
    }
    const empty = host.querySelector("p, div");
    return empty ? [empty, empty.childNodes.length && empty.lastChild.nodeName === "BR" ? empty.childNodes.length - 1 : empty.childNodes.length] : [host, host.childNodes.length];
  }
  function savePoint(host, node, offset) {
    const path = [];
    for (let n = node; n !== host; n = n.parentNode) path.unshift([...n.parentNode.childNodes].indexOf(n));
    return { path, offset, char: charOffset(host, node, offset) };
  }
  function restorePoint(host, saved, usePath, preferNext = false) {
    const root = usePath && saved.path.reduce((node, index) => node?.childNodes[index], host);
    if (root && saved.offset <= (root.nodeType === 3 ? root.length : root.childNodes.length)
      && charOffset(host, root, saved.offset) === saved.char) return [root, saved.offset];
    return offsetPoint(host, saved.char, preferNext);
  }
  function setSelection(host, range, focus = true) {
    st.selection = { host, marker: host.closest(".fn-item")._marker, range: range.cloneRange() };
    if (focus) {
      const sheet = document.querySelector("dialog[open]");
      if (sheet) {
        if (!st.afterSheet) {
          st.afterSheet = true;
          sheet.addEventListener("close", () => {
            st.afterSheet = false;
            const pick = selection();
            if (pick) setSelection(pick.host, pick.range);
          }, { once: true });
        }
        return;
      }
      host.focus({ preventScroll: true });
      const s = window.getSelection();
      s.removeAllRanges(); s.addRange(range);
    }
  }
  function saveFocus() {
    const pick = selection();
    if (!pick) return null;
    const { host, range, marker } = pick;
    return { marker, start: savePoint(host, range.startContainer, range.startOffset), end: savePoint(host, range.endContainer, range.endOffset), focused: document.activeElement === host };
  }
  function restoreFocus(saved, usePath = true) {
    if (!saved?.marker) return;
    const host = st.items.get(saved.marker)?.querySelector(editable);
    if (!host) { clearSelection(); return; }
    const range = document.createRange();
    range.setStart(...restorePoint(host, saved.start, usePath, saved.start.char !== saved.end.char));
    range.setEnd(...restorePoint(host, saved.end, usePath));
    setSelection(host, range, saved.focused);
  }

  function captureHistoryFocus() {
    const saved = saveFocus();
    if (!saved?.focused) return null;
    const notes = [...editor.querySelectorAll(saved.marker.matches(FOOT) ? FOOT : END)];
    return { ...saved, kind: saved.marker.dataset.noteKind, index: notes.indexOf(saved.marker), count: notes.length, floating: st.floating === saved.marker };
  }
  function restoreHistoryFocus(saved) {
    if (!saved) return;
    const notes = [...editor.querySelectorAll(saved.kind === "footnote" ? FOOT : END)];
    if (notes.length !== saved.count) return;
    const marker = notes[saved.index];
    if (!marker) return;
    if (saved.floating) st.floating = marker;
    clearTimeout(st.timer); layout();
    restoreFocus({ ...saved, marker });
  }

  function drawFallback() {
    const n = st.floating;
    if (!editor.contains(n) || st.items.has(n) || st.printing) { fallback.hidden = true; return; }
    const i = [...editor.querySelectorAll(FOOT)].indexOf(n);
    if (i < 0) { fallback.hidden = true; return; }
    const html = item(n, i, "footnote");
    if (fallback._html !== html) { fallback.innerHTML = html; fallback._html = html; }
    fallback.style.fontFamily = getComputedStyle(paper).getPropertyValue("--doc-font");
    fallback.hidden = false;
    window.MGHwpFit?.fit(fallback);
    const el = fallback.firstElementChild;
    el._marker = n; st.items.set(n, el);
  }
  function editFallback(n) {
    st.floating = n;
    drawFallback();
    const it = st.items.get(n);
    if (it) focusItem(it);
  }

  // ---------------------------------------------------------------- 각주 글 고치기
  function focusItem(it, toEnd = true) {
    const t = it.querySelector(editable);
    it.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (t) {
      const r = document.createRange();
      r.setStart(...offsetPoint(t, toEnd ? noteContent(t).textContent.length : 0));
      r.collapse(true); setSelection(t, r);
    }
    it.classList.remove("flash"); void it.offsetWidth; it.classList.add("flash");
  }
  function backToMarker(n) {
    if (!n || !editor.contains(n)) return;
    clearSelection();
    if (st.floating === n) { st.items.delete(n); st.floating = null; fallback.hidden = true; }
    editor.focus();
    const r = document.createRange();
    r.setStartAfter(n); r.collapse(true);
    MG.selectRange(r);
    MG.rememberRange();
    n.scrollIntoView({ block: "center", behavior: "smooth" });
    n.classList.remove("mg-flash"); void n.offsetWidth; n.classList.add("mg-flash");
    setTimeout(() => n.classList.remove("mg-flash"), 900);
  }
  let typing = null;
  function storeNote(t, n) {
    const content = noteContent(t);
    n.dataset.note = [...content.childNodes].map(notePlain).join("").replace(/\n+$/, "");
    n.dataset.noteHtml = cleanNote(content.innerHTML);
  }
  function onNoteInput(e) {
    const t = e.target.closest?.(editable);
    if (!t) return;
    const n = t.closest(".fn-item")?._marker;
    if (!n) return;
    if (typing !== n) { MG.record(); typing = n; }
    storeNote(t, n);
    MG.changed();
    schedule(320);
  }
  function formatSelection(apply) {
    const pick = selection();
    if (!pick) return false;
    const { host, marker, range } = pick;
    const saved = saveFocus();
    finishTyping();
    setSelection(host, range);
    MG.record();
    const r = range.cloneRange();
    if (r.collapsed) r.selectNodeContents(host);
    const walker = noteWalker(host);
    const parts = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!r.intersectsNode(node)) continue;
      const start = r.startContainer === node ? r.startOffset : 0;
      const end = r.endContainer === node ? r.endOffset : node.length;
      if (end > start) parts.push({ node, start, end });
    }
    for (const { node, start, end } of parts) {
      if (end < node.length) node.splitText(end);
      const text = start ? node.splitText(start) : node;
      const span = document.createElement("span");
      text.replaceWith(span); span.append(text);
      apply(span, text.parentElement);
      if (!span.style.length) span.replaceWith(text);
    }
    if (!parts.length) {
      const block = host.querySelector("p,div") || host.appendChild(document.createElement("p"));
      apply(block, block);
      if (!block.hasChildNodes()) block.append(document.createElement("br"));
    }
    storeNote(host, marker);
    restoreFocus({ ...saved, focused: true }, false);
    MG.commit();
    schedule(200);
    return true;
  }

  function formatParagraphs(apply) {
    const pick = selection();
    if (!pick) return false;
    const { host, marker, range } = pick;
    const saved = saveFocus();
    const blocks = [...host.querySelectorAll("p,div")].filter((block) => !block.querySelector("p,div") && (range.collapsed ? block.contains(range.startContainer) : range.intersectsNode(block)));
    finishTyping();
    MG.record();
    for (const block of blocks.length ? blocks : [host]) apply(block);
    storeNote(host, marker);
    MG.commit();
    restoreFocus(saved);
    schedule(120);
    return true;
  }

  function execFormat(command, value) {
    if (!selection()) return false;
    const supported = { fontName: "fontFamily", foreColor: "color", hiliteColor: "backgroundColor" };
    if (supported[command]) return formatSelection((el) => { el.style[supported[command]] = value; });
    const toggles = { bold: ["fontWeight", "700", "400"], italic: ["fontStyle", "italic", "normal"], underline: ["textDecorationLine", "underline", "none"], strikeThrough: ["textDecorationLine", "line-through", "none"], superscript: ["verticalAlign", "super", "baseline"], subscript: ["verticalAlign", "sub", "baseline"] };
    if (!toggles[command] && command !== "removeFormat") return false;
    const { host, marker, range } = selection();
    const saved = saveFocus();
    finishTyping();
    MG.record();
    const edit = range.cloneRange();
    if (edit.collapsed && noteContent(host).textContent) edit.selectNodeContents(host);
    setSelection(host, edit);
    if (edit.collapsed && toggles[command]) {
      const [prop, on, off] = toggles[command];
      const el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      return formatSelection((node) => { node.style[prop] = getComputedStyle(el)[prop] === on ? off : on; });
    }
    document.execCommand(command, false);
    storeNote(host, marker);
    restoreFocus({ ...saved, focused: true }, false);
    MG.commit();
    schedule(200);
    return true;
  }
  function onNoteKey(e) {
    const t = e.target.closest?.(editable);
    if (!t || e.isComposing) return;
    const n = t.closest(".fn-item")?._marker;
    if ((e.key === "Backspace" || e.key === "Delete") && protectNoteLabel(e, t, n)) return;
    const mod = e.ctrlKey || MG.primaryModifier(e); // 맥 앱·맥 브라우저 웹판은 ⌘
    if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey && (mod || e.altKey))) { e.preventDefault(); e.stopPropagation(); finishTyping(); backToMarker(n); return; }
    // 본문 단축키(되돌리기·굵게…)가 각주 글에 끼어들지 않게 한다(저장·인쇄는 그대로)
    const cmd = e.key.toLowerCase();
    if (mod && /^[sp]$/.test(cmd)) return;
    if (mod && /^[zy]$/.test(cmd)) { e.preventDefault(); finishTyping(); (cmd === "y" || e.shiftKey ? MG.redo : MG.undo)(); }
    if (mod && /^[biu]$/.test(cmd)) { e.preventDefault(); execFormat({ b: "bold", i: "italic", u: "underline" }[cmd]); MG.reflectFormat(); }
    e.stopPropagation();
  }
  function finishTyping() { if (typing) { MG.commit(); typing = null; } }

  // 각주 번호는 일반 글자가 아니라 각주 전체를 가리키는 조판 부호다.
  // 키보드뿐 아니라 모바일 beforeinput, 오려 두기, 붙여넣기와 메뉴의 직접 편집도 같은 확인을 거친다.
  let pendingMutation = null, approvedMutation = 0;
  const parentElement = node => node?.nodeType === 1 ? node : node?.parentElement;
  function bodyRange(range = MG.activeRange()) {
    return range && editor.contains(range.startContainer) && editor.contains(range.endContainer)
      && !parentElement(range.startContainer)?.closest(".fn-text,.mg-temp") && !parentElement(range.endContainer)?.closest(".fn-text,.mg-temp") ? range : null;
  }
  function comparePoint(a, ao, b, bo) {
    const x = document.createRange(), y = document.createRange();
    x.setStart(a, ao); x.collapse(true); y.setStart(b, bo); y.collapse(true);
    return x.compareBoundaryPoints(Range.START_TO_START, y);
  }
  function markersIn(range) {
    if (!range) return [];
    const inside = parentElement(range.startContainer)?.closest(NOTE);
    if (range.collapsed) return inside && editor.contains(inside) ? [inside] : [];
    return [...editor.querySelectorAll(NOTE)].filter(marker => {
      const parent = marker.parentNode, index = [...parent.childNodes].indexOf(marker);
      return comparePoint(range.startContainer, range.startOffset, parent, index + 1) < 0
        && comparePoint(range.endContainer, range.endOffset, parent, index) > 0;
    });
  }
  function wholeMarkers(range, markers) {
    const r = range.cloneRange();
    for (const marker of markers) {
      const parent = marker.parentNode, index = [...parent.childNodes].indexOf(marker);
      if (comparePoint(r.startContainer, r.startOffset, parent, index) > 0) r.setStartBefore(marker);
      if (comparePoint(r.endContainer, r.endOffset, parent, index + 1) < 0) r.setEndAfter(marker);
    }
    return r;
  }
  function restoreMutationRange(range, turn) {
    if (MG.doc.turn !== turn || !bodyRange(range)) return false;
    clearSelection(); editor.focus({ preventScroll: true }); MG.selectRange(range); MG.rememberRange();
    return true;
  }
  function guardMutation(run, { range = MG.activeRange(), selectionRange = MG.activeRange(), noteMarkers = null, onCancel = null } = {}) {
    if (approvedMutation) return false;
    const original = bodyRange(range);
    if (!original) return false;
    const markers = noteMarkers ? noteMarkers.filter(n => editor.contains(n) && /^(footnote|endnote)$/.test(n.dataset.noteKind)) : markersIn(original);
    if (!markers.length) return false;
    if (MG.doc.settings.readOnly || pendingMutation) return true;
    const noteFocus = saveFocus();
    const viewport = MG.captureViewport?.();
    finishTyping();
    // 확인 창이 IME 입력을 중단하면 Chromium이 compositionend를 생략할 수 있다.
    // 조합을 중단한 이 경로에서만 배치 보류 상태를 끝낸다.
    st.composing = false;
    const r = wholeMarkers(original, markers), turn = MG.doc.turn;
    const counts = { footnote: 0, endnote: 0 };
    markers.forEach(n => counts[n.dataset.noteKind]++);
    const name = counts.footnote && counts.endnote ? "각주·미주" : counts.footnote ? "각주" : "미주";
    const count = markers.length > 1 ? ` ${markers.length}개` : "";
    const state = { range: r, original: (bodyRange(selectionRange) || original).cloneRange(), noteFocus: noteFocus?.focused ? noteFocus : null, viewport, turn, markers, approved: false, done: false };
    pendingMutation = state;
    const restoreOriginal = () => {
      if (MG.doc.turn !== turn) return false;
      if (state.noteFocus && editor.contains(state.noteFocus.marker)) restoreFocus(state.noteFocus);
      else if (!restoreMutationRange(state.original, turn)) return false;
      MG.restoreViewport?.(state.viewport);
      return true;
    };
    const cancel = () => {
      if (state.done) return;
      state.done = true;
      document.getElementById("sheet").removeEventListener("close", state.closeListener);
      if (pendingMutation === state) pendingMutation = null;
      restoreOriginal(); onCancel?.(); MG.restoreViewport?.(state.viewport);
    };
    MG.openSheet({
      cls: "note-delete-confirm",
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${MG.icon("footnote")}</div><h2>[${name}${count}]를 지울까요?</h2><p class="lead">선택한 ${name}의 번호와 내용이 함께 지워집니다. 본문을 함께 선택했다면 그 범위도 적용됩니다.</p></div></div><div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel autofocus>취소</button><button type="submit" class="btn destructive">지움</button></div>`,
      onCancel: cancel,
      onOpen: () => {
        const sheet = document.getElementById("sheet");
        state.closeListener = () => { if (!sheet.open && !state.approved) cancel(); };
        sheet.addEventListener("close", state.closeListener);
      },
      onSubmit: async () => {
        if (state.done || state.approved) return true;
        state.approved = true;
        document.getElementById("sheet").removeEventListener("close", state.closeListener);
        await MG.closeSheet();
        if (MG.doc.settings.readOnly || MG.doc.turn !== turn || markers.some(n => !editor.contains(n)) || !restoreOriginal()) { cancel(); return true; }
        // 번호 전체로 확장한 삭제 범위 대신 확인 전 편집점을 Undo에 남긴다.
        MG.record();
        if (!restoreMutationRange(r, turn)) { cancel(); return true; }
        MG.restoreViewport?.(state.viewport); approvedMutation++;
        try {
          const result = await run(r);
          if (result !== false) {
            // Chromium은 번호의 글자를 바꾼 뒤 SUP 래퍼를 남길 수 있다.
            // 승인한 원래 각주 래퍼만 걷고 새로 입력한 글은 보존한다.
            const selected = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0) : null;
            const points = selected && [selected.startContainer, selected.startOffset, selected.endContainer, selected.endOffset];
            const preserveCaret = selected && markers.some(marker => marker.contains(selected.startContainer) || marker.contains(selected.endContainer));
            for (const marker of markers) if (editor.contains(marker)) marker.replaceWith(...marker.childNodes);
            if (preserveCaret && editor.contains(points[0]) && editor.contains(points[2])) {
              const caret = document.createRange(); caret.setStart(points[0], points[1]); caret.setEnd(points[2], points[3]); MG.selectRange(caret); MG.rememberRange();
            }
            renumber(); layout(); MG.commit(); MG.restoreViewport?.(state.viewport);
          }
        } catch (error) { MG.report(error); }
        finally { approvedMutation--; state.done = true; if (pendingMutation === state) pendingMutation = null; }
        return true;
      },
    });
    return true;
  }
  function confirmDelete(marker, { onCancel = null } = {}) {
    if (!/^(footnote|endnote)$/.test(marker?.dataset.noteKind || "") || !editor.contains(marker)) return false;
    const r = document.createRange(); r.selectNode(marker);
    return guardMutation(range => { range.deleteContents(); range.collapse(true); MG.selectRange(range); MG.rememberRange(); }, { range: r, noteMarkers: [marker], onCancel });
  }
  function protectNoteLabel(event, host, marker) {
    const sel = window.getSelection(), range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    if (!marker || !range || !host.contains(range.startContainer) || !host.contains(range.endContainer)) return false;
    const empty = !noteContent(host).textContent.replace(/[\u200b\ufeff\s]/g, "");
    const backward = event.key === "Backspace" || /Backward/.test(event.inputType || "");
    if (!empty && (!backward || !range.collapsed || charOffset(host, range.startContainer, range.startOffset) > 0)) return false;
    event.preventDefault(); event.stopImmediatePropagation();
    if (empty && !MG.doc.settings.readOnly) confirmDelete(marker);
    return true;
  }
  function deletionRange(range, backward, word = false) {
    if (!range?.collapsed) return range;
    if (markersIn(range).length) return range;
    const sel = window.getSelection(), original = range.cloneRange();
    if (!sel?.modify) return range;
    let result = original;
    try {
      sel.removeAllRanges(); sel.addRange(original.cloneRange());
      for (let i = 0; i < 16; i++) {
        sel.modify("extend", backward ? "backward" : "forward", word ? "word" : "character");
        result = sel.getRangeAt(0).cloneRange();
        if (markersIn(result).length || result.toString().replace(/[\u200b\ufeff]/g, "") || result.collapsed) break;
      }
    } finally { sel.removeAllRanges(); sel.addRange(original); }
    return result;
  }
  function inputRange(event) {
    const target = event.getTargetRanges?.()[0];
    if (target) {
      try { const range = document.createRange(); range.setStart(target.startContainer, target.startOffset); range.setEnd(target.endContainer, target.endOffset); if (bodyRange(range) && !range.collapsed) return range; } catch { /* WebView can invalidate a composing target range. */ }
    }
    const range = bodyRange();
    return /^delete/.test(event.inputType || "") ? deletionRange(range, /Backward/.test(event.inputType), /Word/.test(event.inputType)) : range;
  }
  function commandForInput(type, data, transfer) {
    if (/^delete/.test(type)) return () => document.execCommand("delete");
    if (type === "insertParagraph") return () => document.execCommand("insertParagraph");
    if (type === "insertLineBreak") return () => document.execCommand("insertLineBreak");
    if (type === "insertFromPaste" || type === "insertFromDrop") {
      const html = transfer?.getData("text/html") || "", text = transfer?.getData("text/plain") || data;
      if (html) return () => document.execCommand("insertHTML", false, MG.sanitize(html));
      if (typeof text === "string") return () => document.execCommand("insertText", false, text);
      return () => { MG.toast("각주는 그대로 두었어요. 붙이기를 다시 실행해 주세요.", "warn"); return false; };
    }
    return () => document.execCommand("insertText", false, data || "");
  }
  const bodyEvent = e => (e.target === editor || editor.contains(e.target)) && !e.target.closest?.(".fn-text,.mg-temp");
  document.addEventListener("beforeinput", e => {
    if (!bodyEvent(e)) return;
    if (approvedMutation) { e.stopImmediatePropagation(); return; }
    if (pendingMutation) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    const type = e.inputType || "";
    if (!/^(delete|insert(Text|ReplacementText|CompositionText|Paragraph|LineBreak|FromPaste|FromDrop|FromComposition))/.test(type)) return;
    const range = inputRange(e);
    if (guardMutation(commandForInput(type, e.data, e.dataTransfer), { range })) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener("keydown", e => {
    if (!bodyEvent(e) || e.defaultPrevented || approvedMutation || e.isComposing) return;
    const mod = e.ctrlKey || MG.primaryModifier(e); // 맥 앱·맥 브라우저 웹판은 ⌘
    let range = bodyRange(), run;
    if (!range) return;
    if (e.key === "Backspace" || e.key === "Delete") {
      range = deletionRange(range, e.key === "Backspace", mod);
      run = () => document.execCommand("delete");
    } else if (mod && !e.altKey && e.key.toLowerCase() === "x") run = () => document.execCommand("cut");
    else if (!mod && !e.altKey && (e.key.length === 1 || e.key === "Enter")) run = commandForInput(e.key === "Enter" ? e.shiftKey ? "insertLineBreak" : "insertParagraph" : "insertText", e.key);
    if (run && guardMutation(run, { range })) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener("cut", e => {
    if (!bodyEvent(e) || approvedMutation) return;
    if (guardMutation(() => document.execCommand("cut"))) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener("contextmenu", e => {
    const marker = e.target.closest?.(NOTE) || e.target.closest?.(".fn-item")?._marker;
    if (!marker?.matches(NOTE) || !editor.contains(marker)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const name = marker.dataset.noteKind === "footnote" ? "각주" : "미주";
    MG.showMenu(e.target.closest?.(".fn-num") || marker, [
      { label: `${name} 내용 고치기`, icon: "edit", run: () => { const item = st.items.get(marker); if (item) focusItem(item); else editFallback(marker); } },
      { label: `${name} 지우기`, icon: "trash", run: () => confirmDelete(marker), disabled: MG.doc.settings.readOnly },
    ]);
  }, true);

  function onNoteClick(e) {
    const num = e.target.closest?.(".fn-num");
    if (num) { e.preventDefault(); finishTyping(); backToMarker(num.closest(".fn-item")?._marker); }
  }
  for (const root of [layer, editor, fallback]) {
    root.addEventListener("input", (e) => { if (e.target.closest?.(".fn-text")) { e.stopPropagation(); onNoteInput(e); } }, true);
    root.addEventListener("beforeinput", (e) => {
      const host = e.target.closest?.(editable);
      if (!host) return;
      if (/^delete/.test(e.inputType || "") && protectNoteLabel(e, host, host.closest(".fn-item")?._marker)) return;
      e.stopPropagation();
      if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
        e.preventDefault(); finishTyping(); (e.inputType === "historyUndo" ? MG.undo : MG.redo)();
      }
    }, true);
    root.addEventListener("paste", (e) => {
      if (!e.target.closest?.(editable)) return;
      e.preventDefault(); e.stopPropagation();
      const html = e.clipboardData.getData("text/html");
      if (html) document.execCommand("insertHTML", false, cleanNote(html));
      else document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
    }, true);
    root.addEventListener("compositionstart", () => { st.composing = true; }, true);
    root.addEventListener("compositionend", () => { st.composing = false; schedule(300); }, true);
    root.addEventListener("keydown", (e) => { if (e.target.closest?.(".fn-text")) onNoteKey(e); }, true);
    root.addEventListener("click", onNoteClick, true);
    root.addEventListener("focusout", (e) => { if (e.target.closest?.(".fn-text")) { finishTyping(); schedule(120); } }, true);
  }
  // 본문의 ‘1)’을 누르면 그 각주·미주 글로 간다(쪽 보기). 이어 보기에서는 예전처럼 창이 뜬다
  editor.addEventListener("click", (e) => {
    const n = e.target.closest?.(NOTE);
    if (!n || !editor.contains(n) || e.target.closest(".mg-endnotes")) return;
    const it = st.items.get(n);
    e.preventDefault(); e.stopPropagation();
    if (it) focusItem(it); else editFallback(n);
  }, true);
  editor.addEventListener("pointerdown", (e) => { if (!e.target.closest(".fn-item")) clearSelection(); }, true);
  layer.addEventListener("pointerdown", (e) => { if (!e.target.closest(".fn-text, .fn-num")) e.preventDefault(); });

  // ---------------------------------------------------------------- 각주·미주 넣기(한글처럼 자리를 만들고 바로 적는다)
  const origInsert = MG.insertNote;
  MG.insertNote = (kind) => {
    if (kind !== "footnote" && kind !== "endnote") return origInsert(kind);
    let r = MG.restoreRange();
    if (!r || !editor.contains(r.startContainer)) { MG.toast("본문에서 각주를 달 자리를 먼저 누르세요.", "warn"); return; }
    r = r.cloneRange();
    r.collapse(false);
    MG.selectRange(r);
    MG.record();
    const id = `mgnote${Date.now().toString(36)}`;
    MG.insertHTML(`<sup class="inline-note" data-note-kind="${kind}" data-note="" data-note-html="${esc(defaultNoteBody(kind))}" id="${id}">0)</sup>&#8203;`);
    const n = document.getElementById(id);
    n?.removeAttribute("id");
    renumber();
    MG.commit();
    clearTimeout(st.timer);
    layout();
    const it = n && st.items.get(n);
    if (it) focusItem(it);
    else if (n) editFallback(n);
  };

  // ---------------------------------------------------------------- 고칠 때마다(쉬는 틈에) 다시 짠다
  const mo = new MutationObserver((list) => {
    if (st.running) return;
    for (const m of list) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (t?.closest?.(".mg-temp")) continue;
      const mine = [...m.addedNodes, ...m.removedNodes].every((x) => x.nodeType === 1 && x.classList?.contains("mg-temp"));
      if (m.type === "childList" && mine && (m.addedNodes.length || m.removedNodes.length)) continue;
      // 쪽 보기는 각주가 없어도 쪽 끝 줄을 한글 잣대로 다시 본다(2.6.41)
      if (document.body.classList.contains("page-view") || editor.querySelector(NOTE) || editor.querySelector(".mg-fnspace, .mg-fnbreak, .mg-endnotes") || layer.firstChild) schedule(260);
      return;
    }
  });
  mo.observe(editor, { childList: true, subtree: true, characterData: true });
  document.addEventListener("mg:page", () => schedule(60));
  document.addEventListener("mg:spread", () => schedule(60));
  document.addEventListener("mg:ready", () => schedule(120));
  new ResizeObserver(() => { if (!st.running && (document.body.classList.contains("page-view") || editor.querySelector(NOTE) || layer.firstChild)) schedule(200); }).observe(editor);
  const viewState = () => [document.body.classList.contains("page-view"), document.body.classList.contains("page-spread")].join(":");
  let lastView = viewState();
  new MutationObserver(() => { const v = viewState(); if (v !== lastView) { lastView = v; schedule(60); } }).observe(document.body, { attributes: true, attributeFilter: ["class"] });

  // ---------------------------------------------------------------- 인쇄·PDF·미리 보기: 쪽 보기를 그대로 찍는다
  const frames = (n = 2) => new Promise((res) => { const step = () => (n-- > 0 ? requestAnimationFrame(step) : res()); step(); });
  async function beginPrint() {
    st.printing++;
    const added = [];
    for (const c of ["v-edges", "page-view", "single-page-print"]) if (!document.body.classList.contains(c)) { document.body.classList.add(c); added.push(c); }
    MG.refreshDocument();
    await frames(2);
    clearTimeout(st.timer);
    layout();
    MG.refreshDocument();
    await frames(2);
    const ps = document.getElementById("mg-page-css");
    if (ps && window.MGPrint?.pageCSS) ps.textContent = window.MGPrint.pageCSS({});
    const { h } = MG.pageSize();
    paper.style.setProperty("--print-h", `${(h * (MG.ui.pages || 1)).toFixed(2)}mm`);
    paper.style.setProperty("--page-w", `${MG.pageSize().w}mm`);
    return () => {
      st.printing = Math.max(0, st.printing - 1);
      if (st.printing) return;
      for (const c of added) document.body.classList.remove(c);
      if (added.length) { MG.refreshDocument(); schedule(60); }
    };
  }

  window.MGNotes = {
    layout: () => { clearTimeout(st.timer); layout(); }, schedule, beginPrint, selection, clearSelection,
    formatSelection, formatParagraphs, execFormat, captureHistoryFocus, restoreHistoryFocus,
    guardMutation, confirmDelete, get mutationApproved() { return approvedMutation > 0; },
    guardCommand: (name, value) => /^(insertHTML|insertText|insertParagraph|insertLineBreak|delete|forwardDelete)$/i.test(name)
      && guardMutation(() => document.execCommand(name, false, value)),
    focusMarker: (n) => { const it = st.items.get(n); if (it) focusItem(it); else if (n?.matches(FOOT)) editFallback(n); },
  };
  schedule(400);
})();
