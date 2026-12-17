// 문결 2.0 화면. 편집은 contenteditable + execCommand(되돌리기 기록을 브라우저가 맡는다).
"use strict";
(() => {
  const host = window.mungyeol;
  const isMac = host.platform === "mac";
  // 2.6.41: 웹판을 맥·아이패드 브라우저에서 열어도 단축키는 ⌘로 받는다(전에는 ⌘ 조합을 모두 끊어 ⌘⇧V·⌘B 따위가 듣지 않았다).
  // 개발·시험용 미리 보기(dev-shim, preview)는 윈도우처럼 Ctrl로 둔다
  const appleKeys = isMac || host.platform === "web" && !host.preview && /Mac|iPhone|iPad/i.test(navigator.userAgentData?.platform || navigator.platform || "");
  // 맥은 ⌘만 앱 단축키로 받는다. ⌃(Control)는 맥의 글 편집 키(⌃A 줄 처음, ⌃E 줄 끝, ⌃K 줄 끝까지 지우기…)로 남겨 둔다.
  const primaryModifier = event => appleKeys ? event.metaKey && !event.ctrlKey : event.ctrlKey;
  // 맥에서는 Ctrl·Alt·Shift 표기를 ⌘·⌥·⇧ 기호로(맥 순서 ⌃⌥⇧⌘). 트랙패드 핀치·⌃+휠 확대는 Control 그대로다.
  const MAC_MOD = { Ctrl: "⌘", Alt: "⌥", Shift: "⇧" }, MAC_ORDER = "⌃⌥⇧⌘";
  const shortcutLabel = label => !appleKeys ? label : String(label)
    .replace(/Ctrl\+휠/g, "⌃+휠")
    .replace(/Ctrl\+Y\b/g, "⇧⌘Z")
    .replace(/\b((?:(?:Ctrl|Alt|Shift)\+)+)(?=[^\s+])/g, (m) => m.split("+").filter(Boolean).map((k) => MAC_MOD[k]).sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b)).join(""))
    .replace(/([⌘⌥⇧⌃])Enter\b/g, "$1↩");
  const isAndroid = host.platform === "android";
  // Device dimensions stay stable when the Android keyboard reduces the window height.
  const wideAndroid = isAndroid ? matchMedia("(min-width: 600px) and (min-device-width: 600px) and (min-device-height: 600px)") : null;
  if (wideAndroid) {
    const updateLayoutClass = () => {
      document.documentElement.classList.toggle("android-desktop", wideAndroid.matches);
      document.documentElement.classList.toggle("android-compact", !wideAndroid.matches);
    };
    updateLayoutClass();
    wideAndroid.addEventListener("change", updateLayoutClass);
  }
  if (appleKeys) {
    for (const button of document.querySelectorAll('button[title*="Ctrl+"]')) button.title = shortcutLabel(button.title);
    for (const hint of document.querySelectorAll(".row-key")) hint.textContent = shortcutLabel(hint.textContent);
  }
  if (isMac || isAndroid) document.documentElement.dataset.platform = host.platform;
  const { icon, brand } = window.MGIcons;
  const $ = (id) => document.getElementById(id);
  const editor = $("editor");
  const paper = $("paper");
  const canvas = $("canvas");
  const workspace = $("workspace");
  const popover = $("popover");
  const selbar = $("selbar");
  const sheet = $("sheet");
  const sheetForm = $("sheet-form");
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const nf = (n) => Number(n).toLocaleString("ko-KR");
  const MM = 96 / 25.4;
  if (host.platform === "web") document.body.classList.add("web");

  function addIcons(root = document) {
    for (const el of root.querySelectorAll("[data-icon]")) if (!el.firstElementChild) el.innerHTML = icon(el.dataset.icon);
  }

  // ---------------------------------------------------------------- 상태
  const MARGIN_PRESETS = [
    { id: "default", name: "기본", v: { top: 20, bottom: 15, left: 30, right: 30, header: 15, footer: 15 } },
    { id: "narrow1", name: "좁게 1", headerFooter: true, v: { top: 15, bottom: 15, left: 20, right: 20, header: 10, footer: 10 } },
    { id: "narrow2", name: "좁게 2", headerFooter: true, v: { top: 5, bottom: 5, left: 10, right: 10, header: 10, footer: 10 } },
    { id: "wide-header-footer", name: "넓게", headerFooter: true, v: { top: 35, bottom: 35, left: 40, right: 40, header: 10, footer: 10 } },
    { id: "narrow", name: "좁게", v: { top: 10, bottom: 10, left: 10, right: 10, header: 0, footer: 0 } },
    { id: "wide", name: "넓게", v: { top: 35, bottom: 35, left: 40, right: 40, header: 0, footer: 0 } },
  ];
  const MARGIN_LABELS = { top: "위쪽", bottom: "아래쪽", left: "왼쪽", right: "오른쪽", header: "머리말", footer: "꼬리말" };
  const matchesMarginPreset = (preset, margins) => Object.keys(MARGIN_LABELS).every((key) => Math.abs(preset.v[key] - margins[key]) <= 0.03);
  // 편집 용지(mm, 세로 기준)와 쪽 번호 모양
  const PAPERS = { A3: [297, 420], A4: [210, 297], A5: [148, 210], B5: [182, 257], B4: [257, 364], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
  const NUMBER_POS = {
    "bottom-center": { label: "아래 가운데", align: "center" }, "bottom-right": { label: "아래 오른쪽", align: "right" }, "bottom-left": { label: "아래 왼쪽", align: "left" },
    "top-center": { label: "위 가운데", align: "center", top: true }, "top-right": { label: "위 오른쪽", align: "right", top: true }, "top-left": { label: "위 왼쪽", align: "left", top: true },
    "top-inside": { label: "위 안쪽", align: "left", top: true, mirror: true }, "top-outside": { label: "위 바깥쪽", align: "right", top: true, mirror: true },
    "bottom-inside": { label: "아래 안쪽", align: "left", mirror: true }, "bottom-outside": { label: "아래 바깥쪽", align: "right", mirror: true },
  };
  const NUMBER_FORMATS = { plain: (n) => `${n}`, dash: (n) => `- ${n} -`, page: (n) => `${n}쪽`, total: (n, t) => `${n} / ${t}` };
  const NUMBER_SHAPES = { DIGIT: "1, 2, 3", ROMAN_CAPITAL: "I, II, III", ROMAN_SMALL: "i, ii, iii", LATIN_CAPITAL: "A, B, C", LATIN_SMALL: "a, b, c", CIRCLED_DIGIT: "①, ②, ③", HANGUL_SYLLABLE: "가, 나, 다", HANGUL_JAMO: "ㄱ, ㄴ, ㄷ" };
  const PAGE_AREA_TYPES = { BOTH: "양쪽", ODD: "홀수 쪽", EVEN: "짝수 쪽" };
  const defaults = () => ({ margins: { ...MARGIN_PRESETS[0].v }, orientation: "portrait", columns: 1, pageNumbers: false, headerText: "", footerText: "", baseSize: 11, font: null, paper: "A4", numberPos: "bottom-center", numberFormat: "plain", border: "none", pageColor: null, watermark: "", readOnly: false });
  const doc = { path: null, sourcePath: null, title: "제목 없는 문서", dirty: false, sample: false, settings: defaults(), turn: 0 };
  const ui = { autoFit: true, zoomMode: "initial", inspector: null, sidebar: false, zoom: 100, proof: true, lastRange: null, findOpen: false, spread: false };

  // Mac 한글 기본 양식의 순서. 본문은 문서에서 정한 글꼴(KoPub 바탕 Light 등)을 따른다.
  const hanStyle = (han, id, label, format = {}) => ({
    han, id, label, tag: "p", cls: "doc-style-han-" + han, size: 10, leading: 160, ...format
  });
  const STYLES = [
    hanStyle(0, "normal", "바탕글"),
    hanStyle(1, "body", "본문", { left: 15 }),
    ...Array.from({length: 10}, (_, i) => hanStyle(i + 2, "outline" + (i + 1), "개요 " + (i + 1), { left: (i + 1) * 10, outline: i + 1 })),
    hanStyle(12, "pageNumber", "쪽 번호", { character: true, sans: true }),
    hanStyle(13, "header", "머리말", { sans: true, size: 9, leading: 150 }),
    hanStyle(14, "footnote", "각주", { size: 9, leading: 130, hanging: 13.1 }),
    hanStyle(15, "endnote", "미주", { size: 9, leading: 130, hanging: 13.1 }),
    hanStyle(16, "memo", "메모", { sans: true, size: 9, leading: 130, align: "left", spacing: "-0.05em" }),
    hanStyle(17, "tocTitle", "차례 제목", { sans: true, size: 16, align: "left", before: 12, after: 3 }),
    ...Array.from({length: 3}, (_, i) => hanStyle(i + 18, "toc" + (i + 1), "차례 " + (i + 1), { sans: true, size: 11, align: "left", left: i * 11, after: 7 })),
    hanStyle(21, "caption", "캡션", { leading: 150, after: 8 }),
    { id: "title", label: "제목", tag: "h1", cls: "doc-title" },
    { id: "subtitle", label: "부제", tag: "p", cls: "doc-subtitle" },
    { id: "h1", label: "소제목 1", tag: "h2" },
    { id: "h2", label: "소제목 2", tag: "h3" },
    { id: "h3", label: "소제목 3", tag: "h4" },
    { id: "kicker", label: "머리 문구", tag: "p", cls: "paper-kicker" },
    { id: "quote", label: "인용", tag: "blockquote" },
  ];
  const STYLE_CLASSES = ["doc-title", "doc-subtitle", "paper-kicker", "paper-deck", "caption"];
  const FONTS = [
    { label: "산돌고딕 Neo", css: '"산돌고딕 Neo"' },
    { label: "KoPub 바탕", css: '"KoPub 바탕"' },
    { label: "KoPub 돋움", css: '"KoPub 돋움"' },
    { label: "함초롬바탕", css: '"HCR Batang"' },
    { label: "함초롬돋움", css: '"HCR Dotum"' },
    { label: "Noto Sans KR", css: '"Noto Sans KR"' },
    { label: "Noto Serif KR", css: '"Noto Serif KR"' },
    { label: "맑은 고딕", css: '"Malgun Gothic"' },
    { label: "바탕", css: "Batang" },
    { label: "Georgia", css: "Georgia" },
    { label: "Arial", css: "Arial" },
  ];
  const NEW_DOC_FONT = '"KoPub 바탕"';
  const firstFontFamily = (value) => value.trim().match(/^("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^,]+)/)?.[0].trim() || "";
  function singleFontFamily(value) {
    if (typeof value !== "string" || value.length > 160 || /[;{}<>\x00-\x1f]|\b(?:var|url)\s*\(/i.test(value)) return null;
    const style = document.createElement("span").style;
    style.fontFamily = value;
    return firstFontFamily(style.fontFamily) === style.fontFamily ? style.fontFamily || null : null;
  }
  const TEXT_COLORS = ["#1d1d1f", "#6e6e73", "#0071e3", "#bf4800", "#d70015", "#248a3d", "#8944ab"];
  const MARK_COLORS = [null, "#fff3a3", "#c9f2c7", "#cfe6ff", "#ffd9e8", "#e9dcff"];

  // ---------------------------------------------------------------- 작은 도구
  // 알림은 맨 위 층(top layer)에 띄운다 → 열린 설정 창(dialog) 위에도 보인다. 다시 띄울 때마다 맨 위로 올린다
  let toastTimer = 0, toastHide = 0;
  function toast(message, kind = "ok") {
    if (ui.quietSave) return; // 자동 저장의 성공 알림은 상태 줄에 작게 띄운다
    const t = $("toast");
    t.innerHTML = `${icon(kind === "warn" ? "alert" : "check", kind === "warn" ? "warn" : "")}<span>${esc(message)}</span>`;
    clearTimeout(toastTimer); clearTimeout(toastHide);
    if (t.showPopover) { try { if (t.matches(":popover-open")) t.hidePopover(); t.showPopover(); } catch { /* 팝오버를 못 쓰면 예전처럼 */ } }
    requestAnimationFrame(() => t.classList.add("show"));
    toastTimer = setTimeout(() => {
      t.classList.remove("show");
      toastHide = setTimeout(() => { try { if (t.matches(":popover-open")) t.hidePopover(); } catch { /* 없음 */ } }, 320);
    }, 2600);
  }
  const report = (err) => { if (err?.message !== "cancelled") toast(err?.message || "작업을 마치지 못했어요.", "warn"); };

  function getBlock(node) {
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const b = el?.closest("p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,div:not(#editor)");
    return b && editor.contains(b) ? b : null;
  }
  function activeRange() {
    const s = window.getSelection();
    if (!s.rangeCount) return null;
    const r = s.getRangeAt(0);
    if (window.MGNotes?.selection({ remembered: false })) return null;
    return editor.contains(r.startContainer) && editor.contains(r.endContainer) ? r : null;
  }
  function rememberRange() {
    const r = activeRange();
    if (r) ui.lastRange = r.cloneRange();
  }
  // 글꼴·크기 칸을 누르면 편집 영역이 초점을 잃어 고른 부분이 안 보였다 → 고른 자리를 칠해 둔다(2026-12-08)
  function paintKept() {
    if (!CSS.highlights) return;
    const r = ui.lastRange;
    const keep = r && !r.collapsed && document.activeElement !== editor && !editor.contains(document.activeElement) && editor.contains(r.startContainer);
    if (keep) CSS.highlights.set("mg-kept", new Highlight(r)); else CSS.highlights.delete("mg-kept");
  }
  document.addEventListener("focusin", () => setTimeout(paintKept, 0));
  document.addEventListener("focusout", () => setTimeout(paintKept, 0));
  function captureViewport() {
    return { turn: doc.turn, canvasTop: canvas.scrollTop, canvasLeft: canvas.scrollLeft, windowX: window.scrollX, windowY: window.scrollY };
  }
  function restoreViewport(viewport) {
    if (!viewport || viewport.turn !== doc.turn) return false;
    canvas.scrollTop = viewport.canvasTop;
    canvas.scrollLeft = viewport.canvasLeft;
    if (window.scrollX !== viewport.windowX || window.scrollY !== viewport.windowY) window.scrollTo(viewport.windowX, viewport.windowY);
    return true;
  }
  function focusWithoutScroll(element) {
    const viewport = captureViewport();
    element?.focus({ preventScroll: true });
    restoreViewport(viewport);
  }
  function captureFocusOrigin() {
    const active = document.activeElement;
    if (popover.contains(active) && popOrigin) return popOrigin;
    const note = window.MGNotes?.selection();
    const editing = active === editor || editor.contains(active) || note?.host.contains(active) || active === document.body;
    const range = editing ? note?.range || activeRange() || ui.lastRange : null;
    return { turn: doc.turn, focus: editing ? note?.host || editor : active, range: range?.cloneRange() || null };
  }
  function restoreFocusOrigin(origin, viewport) {
    if (!origin || origin.turn !== doc.turn) return;
    if (origin.focus?.isConnected && origin.focus.getClientRects().length) focusWithoutScroll(origin.focus);
    const range = origin.range;
    if (range && range.startContainer.isConnected && range.endContainer.isConnected) {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    restoreViewport(viewport);
  }
  function restoreRange() {
    const viewport = captureViewport();
    window.MGNotes?.clearSelection();
    editor.focus({ preventScroll: true });
    const s = window.getSelection();
    const r = ui.lastRange;
    if (r && editor.contains(r.startContainer) && editor.contains(r.endContainer)) {
      s.removeAllRanges(); s.addRange(r);
      restoreViewport(viewport);
      return r;
    }
    const end = document.createRange();
    end.selectNodeContents(editor);
    end.collapse(false);
    s.removeAllRanges(); s.addRange(end);
    restoreViewport(viewport);
    return end;
  }
  function selectRange(range, scroll = false) {
    ui.lastRange = range.cloneRange();
    restoreRange();
    if (scroll) {
      // A modal makes the editor inert; finish an explicit jump after it closes.
      if (sheet.open && sheetSession) {
        sheetSession.navigation = range.cloneRange();
        return;
      }
      const el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
  function exec(name, value = null) {
    if (window.MGNotes?.execFormat(name, value)) return true;
    if (CELL_COMMANDS.has(name) && cellCommand(name, value)) return true;
    const range = restoreRange();
    if (name === "removeFormat") typingFont = null;
    if (name === "bold" && !doc.settings.readOnly) {
      // 기울임 등과 달리 진하게는 글꼴명에 든 Bold와 별개다. 선택한 부분에만 굵기 속성을 준다.
      const on = boldState(range) && (range.collapsed || !document.queryCommandIndeterm("bold"));
      formatText(range, { weight: on ? 400 : 700, face: null });
      return true;
    }
    captureHistorySelection();
    if (window.MGNotes?.guardCommand(name, value)) return true;
    let decorationRemoved = false;
    if (/^(underline|strikeThrough)$/.test(name)) {
      const removing = document.queryCommandState(name);
      if (removing) decorationRemoved = window.MGHwpFit?.removeDecoration(activeRange(), name === "underline" ? "underline" : "line-through") === true;
      window.MGHwpFit?.clearDecorations();
    }
    const ok = decorationRemoved || document.execCommand(name, false, value);
    if (/^(underline|strikeThrough)$/.test(name)) window.MGHwpFit?.fit();
    rememberRange();
    changed();
    return ok;
  }
  function insertHTML(html) { return exec("insertHTML", html); }
  // 2.6.34: 글자 모양이 없는 문단(AI 답·웹 글)을 문단째 넣으면 편집기 기본 글꼴로 들어갔다. 한글로 저장하면 문서 기본 스타일
  // 글꼴(맑은 고딕 등)로 적혀, 본문(KoPubWorld바탕체 Light)과 글꼴·굵기가 달랐고 같은 줄의 영문만 굵어 보였다(2026-12-11, 윈도우).
  // 넣을 자리의 글자 모양을 글꼴이 정해지지 않은 문단에 채운다. 자리에도 정해진 글꼴이 없으면(새 문서 등) 그대로 둔다
  const ADOPT_LEAF = /^(P|DIV|LI|BLOCKQUOTE|TD|TH|PRE|H[1-6])$/;
  const ADOPT_INNER = /^(P|DIV|LI|BLOCKQUOTE|TABLE|UL|OL|PRE|H[1-6])$/;
  const ADOPT_PROPS = ["font-stretch", "letter-spacing", "word-spacing", "font-kerning", "--hwp-font-space", "color"];
  function adoptSource(at) {
    let node = at;
    if (at && typeof at.startContainer !== "undefined") {
      node = at.startContainer;
      if (node.nodeType === 1) node = node.childNodes[at.startOffset - 1] || node.childNodes[at.startOffset] || node;
    }
    if (node?.nodeType === 3) node = node.parentElement;
    if (node?.classList?.contains("mg-temp")) node = node.parentElement; // 붙이기 자리 표지
    if (node?.nodeType !== 1 || node === editor || !editor.contains(node)) return null;
    // 문단 자체를 가리키면 그 문단의 마지막 글자 자리(빈 줄이면 문단)
    if (at?.nodeType !== 3 && ADOPT_LEAF.test(node.tagName)) {
      const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let last = null;
      for (let t = walk.nextNode(); t; t = walk.nextNode()) if (/\S/.test(t.data)) last = t;
      if (last) node = last.parentElement;
    }
    return node;
  }
  // 크로미엄은 넣는 글의 글자 모양 가운데 넣을 자리와 같은 값(굵기 등)을 지운다. 빈 줄을 문단째 바꾸면 그 자리가 사라져
  // 지운 값이 편집기 기본값(굵기 400)으로 돌아갔다 → 넣은 뒤 표시(data-mg-adopt)한 문단에 다시 채운다(settleAdopted)
  let adopted = null;
  function settleAdopted() {
    const els = [...editor.querySelectorAll("[data-mg-adopt]")];
    for (const el of els) {
      el.removeAttribute("data-mg-adopt");
      if (!adopted) continue;
      const heading = /^H[1-6]$/.test(el.tagName);
      if (!el.style.fontFamily) el.style.setProperty("font-family", adopted.char["font-family"]);
      if (heading) continue;
      for (const [prop, v] of Object.entries(adopted.char)) if (!el.style.getPropertyValue(prop)) el.style.setProperty(prop, v);
      if (adopted.face && !el.dataset.fontFace) el.dataset.fontFace = adopted.face;
    }
    // 끝 문단은 크로미엄이 뒷글과 합치며 우리 칸을 자기 칸으로 바꿔 굵기를 버린다(문단 가운데에 붙일 때).
    // 새로 생긴 글 가운데 붙일 자리 글꼴로 보이는데 굵기만 다르고, 굵기를 직접 정한 곳이 없는 글에 굵기를 다시 준다
    if (adopted?.before) {
      const weight = adopted.char["font-weight"], family = firstFamily(adopted.char["font-family"]);
      const walk = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const fresh = [];
      for (let t = walk.nextNode(); t; t = walk.nextNode()) if (!adopted.before.has(t) && /\S/.test(t.data)) fresh.push(t);
      for (const t of fresh) {
        const el = t.parentElement;
        if (!el || el.closest("b,strong,h1,h2,h3,h4,h5,h6,sup,sub,code,.mg-temp,.inline-note")) continue;
        const block = getBlock(t);
        let own = false;
        for (let e = el; e && e !== editor; e = e === block ? null : e.parentElement) if (e.style?.fontWeight) { own = true; break; }
        const cs = getComputedStyle(el);
        if (own || cs.fontWeight === weight || firstFamily(cs.fontFamily) !== family) continue;
        const span = document.createElement("span");
        span.style.fontWeight = weight;
        if (adopted.face) span.dataset.fontFace = adopted.face;
        t.replaceWith(span);
        span.append(t);
      }
    }
    adopted = null;
    return els.length;
  }
  const firstFamily = (v) => String(v || "").split(",")[0].trim().replace(/^["']|["']$/g, "");
  function insertAdopted(html, at) { const r = insertHTML(adoptStyle(html, at)); settleAdopted(); return r; }
  function adoptStyle(html, at) {
    const src = adoptSource(at);
    const fonted = src?.closest('[style*="font-family"]');
    if (!src || !fonted || !editor.contains(fonted)) return html;
    // 자리에 직접 적힌 값(가까운 것부터). 없으면 화면 값
    const own = (prop) => { for (let el = src; el && el !== editor; el = el.parentElement) { const v = el.style?.getPropertyValue(prop); if (v) return v.trim(); } return ""; };
    const cs = getComputedStyle(src);
    const weight = Number(cs.fontWeight) || 400;
    const faceEl = src.closest("[data-font-face]");
    // 고른 굵기 이름(data-font-face)은 그 글꼴을 정한 칸이나 그 안쪽에 있을 때만 믿는다(바깥 문단의 이름은 다른 글꼴의 것일 수 있다)
    const face = faceEl && fonted.contains(faceEl) ? faceEl.dataset.fontFace : "";
    const sourceChar = fonted.closest("[data-hwp-char]") === fonted ? fonted.dataset.hwpChar : "";
    const char = { "font-family": own("font-family"), "font-weight": String(weight), "font-size": own("font-size") || `${Math.round(parseFloat(cs.fontSize) * 7.5) / 10}pt` };
    for (const prop of ADOPT_PROPS) { const v = own(prop); if (v) char[prop] = v; }
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const has = (el, prop) => { for (let e = el; e; e = e.parentElement) if (e.style?.getPropertyValue(prop)) return true; return false; };
    for (const el of tpl.content.querySelectorAll("*")) {
      if (!ADOPT_LEAF.test(el.tagName) || [...el.children].some((c) => ADOPT_INNER.test(c.tagName)) || !/\S/.test(el.textContent)) continue;
      if (has(el, "font-family")) continue;
      el.style.setProperty("font-family", char["font-family"]);
      el.dataset.mgAdopt = "1";
      // 제목은 글꼴만 맞춘다(크기·굵기는 제목 모양 그대로)
      if (/^H[1-6]$/.test(el.tagName)) continue;
      if (face) el.dataset.fontFace = face;
      for (const [prop, v] of Object.entries(char)) if (prop !== "font-family" && !has(el, prop)) el.style.setProperty(prop, v);
      // 글도 글자 모양을 지닌 칸에 담는다. 첫·끝 문단은 크로미엄이 앞뒤 문단에 이어 붙이며 문단 모양을 버리므로
      // (문단 가운데에 붙이면 끝 문단이 뒷부분과 합쳐져 굵기가 편집기 기본값으로 돌아갔다)
      const span = document.createElement("span");
      for (const prop of Object.keys(char)) { const v = el.style.getPropertyValue(prop); if (v) span.style.setProperty(prop, v); }
      if (face) span.dataset.fontFace = face;
      if (sourceChar) span.dataset.hwpChar = sourceChar;
      span.dataset.mgAdopt = "1";
      span.append(...el.childNodes);
      el.append(span);
    }
    // 넣기 전 글 마디를 적어 둔다(넣은 뒤 새로 생긴 글을 찾는다)
    const before = new Set();
    const walk = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) before.add(t);
    adopted = { char, face, before };
    return tpl.innerHTML;
  }

  // ---------------------------------------------------------------- 안전한 HTML
  const ALLOWED = new Set("P DIV SPAN B STRONG I EM U S STRIKE DEL FONT UL OL LI BR H1 H2 H3 H4 H5 H6 BLOCKQUOTE HR PRE CODE SUP SUB SMALL TABLE COLGROUP COL THEAD TBODY TR TH TD IMG A MARK RUBY RT RP INS".split(" "));
  const PROPS = new Set(["font-size", "font-family", "font-style", "font-weight", "text-decoration", "text-decoration-line", "color", "background-color", "text-align", "text-align-last", "text-justify", "line-height", "margin-left", "margin-right", "margin-top", "margin-bottom", "padding-left", "text-indent", "letter-spacing", "text-emphasis", "text-emphasis-style", "text-emphasis-position", "-webkit-text-emphasis", "-webkit-text-emphasis-style", "list-style-type", "vertical-align", "float", "border-radius", "border", "border-style", "border-width", "border-color", "font-variant", "text-shadow"]);
  const CLASS_OK = /^(paper-kicker|paper-deck|doc-title|doc-subtitle|caption|manual-break|col-break|inline-note|inline-shape|inline-chart|bar|text-box|drop-cap|img-left|img-right|img-center|tbl-plain|tbl-bold|tbl-auto|hwp-table|hwp-overflow-blank|hwp-cond|hwp-word|locked|bookmark|trk-ins|trk-del|mm-field|doc-style-[a-z0-9-]+)$/;
  PROPS.add("word-break");
  PROPS.add("text-decoration-color");
  PROPS.add("white-space");
  PROPS.add("white-space-collapse");
  PROPS.add("text-wrap-mode");
  PROPS.add("font-stretch"); // 한글 문서의 장평(글자 폭) — 화면은 src/hwpfit.js가 맞춘다
  PROPS.add("font-kerning");
  PROPS.add("word-spacing");
  PROPS.add("--hwp-font-space");
  PROPS.add("--hwp-latin-break");
  PROPS.add("--hwp-line-pt");
  function sanitize(html) {
    const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
    window.MGLinks?.normalizeBookmarks(parsed);
    // 예전 문결이 구두점만 낱말 상자(.hwp-word)로 감싸 저장한 문서: 상자를 풀어 줄 끝에서 마침표만 홀로 넘어가지 않게 한다. 맨 앞 공백 상자처럼 style이 있는 것은 그대로 둔다
    for (const box of parsed.body.querySelectorAll("span.hwp-word:not([style])")) if (!box.children.length && /^[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]+$/.test(box.textContent)) box.replaceWith(box.textContent);
    parsed.body.normalize();
    // 차트(chart.js): 들어온 그림(SVG)은 버리고 data-chart 자료만 검사해 다시 그린다
    const charts = [];
    for (const f of parsed.body.querySelectorAll("figure.mg-chart,img[data-mg-chart]")) {
      let source = null;
      if (f.dataset.hwpChartSource) {
        try { source = JSON.parse(f.dataset.hwpChartSource); } catch { throw new Error("차트 원본 정보를 읽을 수 없어요."); }
      }
      const rendered = window.MGChart?.fromData(f.dataset.chart || f.dataset.mgChart) || window.MGChart?.nativeFigure(source,f.dataset.hwpChartLayout);
      if (!rendered && f.tagName === "IMG") continue;
      const template = parsed.createElement("template");
      template.innerHTML = rendered || "";
      const figure = template.content.firstElementChild;
      if (source && !figure) throw new Error("문서에 있는 차트를 복원할 수 없어요.");
      if (figure && source) figure.dataset.hwpChartSource = f.dataset.hwpChartSource;
      if (figure && source?.table && f.dataset.hwpChartTable) figure.dataset.hwpChartTable = f.dataset.hwpChartTable;
      if (figure && /^[01]$/.test(f.dataset.asChar || "")) figure.dataset.asChar = f.dataset.asChar;
      if (figure && f.dataset.hwpPos?.length <= 1500) figure.dataset.hwpPos = f.dataset.hwpPos;
      charts.push(template.innerHTML);
      f.replaceWith(parsed.createComment(`mgchart:${charts.length - 1}`));
    }
    // 도형(shapes.js)도 같은 방식: data-shape(JSON)만 남기고 SVG는 들어온 뒤 다시 그린다
    for (const f of [...parsed.body.querySelectorAll("figure.mg-shape")]) {
      let raw = f.getAttribute("data-shape") || "{}";
      try { raw = JSON.stringify(JSON.parse(raw)); } catch { raw = "{}"; }
      charts.push(`<figure class="mg-shape" contenteditable="false" data-shape="${esc(raw)}"></figure>`);
      f.replaceWith(parsed.createComment(`mgchart:${charts.length - 1}`));
    }
    // 수식(equation.js): 들어온 MathML은 버리고 data-eq(한글 수식 스크립트)와 글자 크기·색만 남긴다. 화면은 equation.js가 다시 그린다
    for (const f of [...parsed.body.querySelectorAll("span.mg-eq")]) {
      const size = /^\d{1,3}(\.\d+)?pt$/.test(f.style.fontSize) ? `font-size:${f.style.fontSize}` : "";
      const color = /^(#[0-9a-f]{6}|rgb\(\d{1,3}, \d{1,3}, \d{1,3}\))$/i.test(f.style.color) ? `color:${f.style.color}` : "";
      const st = [size, color].filter(Boolean).join(";");
      charts.push(`<span class="mg-eq" contenteditable="false" data-eq="${esc(String(f.getAttribute("data-eq") || ""))}"${st ? ` style="${st}"` : ""}></span>`);
      f.replaceWith(parsed.createComment(`mgchart:${charts.length - 1}`));
    }
    for (const svg of parsed.body.querySelectorAll("svg")) {
      const image = parsed.createElement("img");
      image.dataset.imageIssue = "svg";
      image.alt = "SVG 그림";
      svg.replaceWith(image);
    }
    for (const el of [...parsed.body.querySelectorAll("*")]) {
      if (!ALLOWED.has(el.tagName)) {
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|SVG|MATH|VIDEO|AUDIO|CANVAS|TEMPLATE|NOSCRIPT|HEAD|TITLE|META|LINK|BUTTON|INPUT|SELECT|TEXTAREA|FORM)$/.test(el.tagName)) el.remove();
        else el.replaceWith(...el.childNodes);
        continue;
      }
      if (el.tagName === "FONT") {
        const span = parsed.createElement("span");
        for (const prop of el.style) {
          const value = el.style.getPropertyValue(prop);
          if (PROPS.has(prop) && !/url\s*\(|expression/i.test(value) && (prop !== "--hwp-font-space" || /^[01]$/.test(value.trim())) && (prop !== "--hwp-latin-break" || /^(word|character|hyphen)$/.test(value.trim()))) span.style.setProperty(prop, value);
        }
        if (!span.style.fontFamily && el.getAttribute("face")) span.style.fontFamily = el.getAttribute("face");
        if (!span.style.color && el.getAttribute("color")) span.style.color = el.getAttribute("color");
        const rawSize = el.getAttribute("size");
        if (!span.style.fontSize && /^[+-]?\d+$/.test(rawSize || "")) {
          const index = Math.max(1, Math.min(7, /^[+-]/.test(rawSize) ? 3 + Number(rawSize) : Number(rawSize)));
          span.style.fontSize = `${[0, 8, 10, 12, 14, 18, 24, 36][index]}pt`;
        }
        span.append(...el.childNodes);
        el.replaceWith(span);
        continue;
      }
      for (const attr of [...el.attributes]) {
        const n = attr.name;
        if (n === "class") {
          const keep = [...el.classList].filter((c) => CLASS_OK.test(c));
          if (keep.length) el.className = keep.join(" "); else el.removeAttribute("class");
        } else if (n === "style") {
          for (const prop of [...el.style]) {
            const v = el.style.getPropertyValue(prop);
            if (prop === "--hwp-line-pt" && (!/^\d+(?:\.\d+)?pt$/.test(v.trim()) || parseFloat(v) > 4096)) {
              el.style.removeProperty(prop);
              continue;
            }
            const widthOk = prop === "width" && (el.classList.contains("bar") || /^(IMG|TABLE|COL|TD|TH)$/.test(el.tagName));
            const imageRatioOk = prop === "aspect-ratio" && el.tagName === "IMG" && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*\/\s*\d+(?:\.\d+)?(?:e[+-]?\d+)?)?$/i.test(v.trim());
            // 2.6.40: 칸 너비를 고정한 표(table-layout:fixed)는 다시 열어도 고정이 풀리지 않게 남긴다
            const tableSizeOk = (prop === "height" && /^(TABLE|TR)$/.test(el.tagName)) || (prop === "max-width" && el.tagName === "TABLE") || (prop === "table-layout" && el.tagName === "TABLE" && /^(fixed|auto)$/.test(v.trim()));
            const cellStyleOk = /^(TD|TH)$/.test(el.tagName) && /^(height|padding(?:-(?:left|right|top|bottom))?|border-(?:left|right|top|bottom)(?:-(?:width|style|color))?)$/.test(prop);
            // 그림의 회전·대칭(transform)은 rotate/scaleX(-1)/scaleY(-1)만 남긴다
            const tfOk = prop === "transform" && el.tagName === "IMG" && /^(\s*(rotate\(-?\d{1,3}(\.\d+)?deg\)|scale[XY]\(-1\)))+\s*$/.test(v);
            if ((!PROPS.has(prop) && !widthOk && !imageRatioOk && !tableSizeOk && !cellStyleOk && !tfOk) || /url\s*\(|expression/i.test(v) || prop === "--hwp-font-space" && !/^[01]$/.test(v.trim()) || prop === "--hwp-latin-break" && !/^(word|character|hyphen)$/.test(v.trim())) el.style.removeProperty(prop);
          }
          if (!el.getAttribute("style")) el.removeAttribute("style");
        } else if ((el.tagName === "IMG" || el.tagName === "TABLE") && (n === "data-as-char" && /^[01]$/.test(attr.value) || n === "data-hwp-pos" && attr.value.length <= 1500)) {
          continue;
        } else if (n === "src" && el.tagName === "IMG" && /^data:image\/(png|jpeg|webp|gif|bmp|x-ms-bmp);base64,[a-z0-9+/=\s]+$/i.test(attr.value)) {
          continue;
        } else if (n === "src" && el.tagName === "IMG") {
          el.dataset.imageIssue = /^data:image\/svg/i.test(attr.value) ? "svg" : /^(?:data:|$)/i.test(attr.value) ? "data" : "external";
          el.removeAttribute(n);
        } else if (n === "data-image-issue" && el.tagName === "IMG" && /^(?:svg|external|data)$/.test(attr.value)) {
          continue;
        } else if (n === "href" && el.tagName === "A" && /^(https?:\/\/|mailto:[^?\s]+@[^?\s]+$|#[\w-]+$)/i.test(attr.value.trim())) {
          continue;
        } else if (n === "data-hwp-keep-next" && /^(P|LI|DIV|BLOCKQUOTE|H[1-6])$/.test(el.tagName) && /^[01]$/.test(attr.value)) {
          continue;
        } else if (n === "data-hwp-line" && /^(P|LI|DIV|BLOCKQUOTE|H[1-6]|TD|TH)$/.test(el.tagName) && attr.value.length <= 128) {
          try {
            const { type, value } = JSON.parse(attr.value);
            if (["AT_LEAST", "BETWEEN_LINES"].includes(type) && Number.isInteger(value) && value >= 0 && value <= 409600) {
              el.setAttribute(n, JSON.stringify({ type, value }));
            } else el.removeAttribute(n);
          } catch { el.removeAttribute(n); }
        } else if (n === "data-hwp-char" && /^(SPAN|P|LI|DIV|BLOCKQUOTE|H[1-6])$/.test(el.tagName)) {
          const shape = window.MGHwpChar.read(attr.value);
          if (shape) el.setAttribute(n, JSON.stringify(shape));
          else el.removeAttribute(n);
        } else if (n === "data-font-face" && /^(SPAN|TD|TH|P|DIV|B|I|STRONG|EM|U)$/.test(el.tagName) && singleFontFamily(cssFamily(attr.value))) {
          continue;
        } else if (el.tagName === "SPAN" && ["PAGE", "TOTAL_PAGE"].includes(el.dataset.pageField) && ["data-page-field", "data-page-format", "data-page-prefix", "data-page-suffix"].includes(n)) {
          continue;
        } else if (n === "width" && el.tagName === "IMG" && /^\d{1,4}$/.test(attr.value)) {
          continue;
        } else if ((el.tagName === "OL" && n === "start" || el.tagName === "LI" && n === "value") && /^-?\d{1,6}$/.test(attr.value)) {
          continue;
        } else if (el.tagName === "OL" && (n === "type" && /^[1AaIi]$/.test(attr.value) || n === "reversed")) {
          continue;
        } else if (n === "data-mg-section-start" && el.parentElement === parsed.body && attr.value === "true") {
          continue;
        } else if (n === "data-comment-id" && /^(SPAN|SUP)$/.test(el.tagName) && /^comment-[a-zA-Z0-9_-]{1,100}$/.test(attr.value)) {
          continue;
        } else if ((n === "data-comment-thread" || n === "data-comment-native") && el.tagName === "SUP" && el.dataset.noteKind === "comment" && attr.value.length <= 524288) {
          try { const value = JSON.parse(attr.value); if (!value || typeof value !== "object" || Array.isArray(value)) el.removeAttribute(n); } catch { el.removeAttribute(n); }
        } else if (n === "data-hwp-caption" && /^(P|SPAN)$/.test(el.tagName) && attr.value.length <= 2048) {
          try { const data = JSON.parse(attr.value); if (!(Number.isInteger(data) || data && typeof data === "object" && !Array.isArray(data))) el.removeAttribute(n); }
          catch { el.removeAttribute(n); }
        } else if (n === "data-toc" && /^(DIV|P)$/.test(el.tagName) && attr.value.length <= 2000) {
          try {
            const options = JSON.parse(attr.value);
            if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Invalid contents options");
            const clean = {};
            for (const key of ["outline", "styles", "numbered", "dots", "pageNumbers", "links"]) if (typeof options[key] === "boolean") clean[key] = options[key];
            if (Number.isInteger(options.depth) && options.depth >= 1 && options.depth <= 10) clean.depth = options.depth;
            if (typeof options.title === "string") clean.title = options.title.slice(0, 200);
            el.setAttribute(n, JSON.stringify(clean));
          } catch { el.removeAttribute(n); }
        } else if (n === "data-toc-entry" && el.tagName === "P" && /^bookmark-[\w-]{1,160}$/.test(attr.value)) {
          continue;
        } else if (["data-toc-outline", "data-toc-style"].includes(n) && /^(P|DIV|H[1-6]|LI)$/.test(el.tagName) && /^(?:[1-9]|10)$/.test(attr.value)) {
          continue;
        } else if (["alt", "colspan", "rowspan", "data-note", "data-note-kind", "data-style", "data-bookmark", "data-mark", "data-author", "data-time", "data-field", "data-formula", "data-fmt"].includes(n) || (n === "data-note-html" && el.tagName === "SUP" && ["footnote", "endnote"].includes(el.dataset.noteKind)) || (n === "id" && /^bookmark-[\w-]+$/.test(attr.value))) {
          continue;
        } else el.removeAttribute(n);
      }
      if (el.tagName === "IMG" && !el.getAttribute("src") && !el.alt) el.alt = "원본을 삽입해야 하는 그림";
    }
    return charts.length ? parsed.body.innerHTML.replace(/<!--mgchart:(\d+)-->/g, (_m, i) => charts[Number(i)] || "") : parsed.body.innerHTML;
  }

  // ---------------------------------------------------------------- 문서 상태
  let recoveryEnabled = false, recoveryGeneration = 0, recoveryTimer = 0, recoveryError = false, recoveryPassword = null;
  function queueRecovery(replacing = false) {
    if (!recoveryEnabled) return;
    recoveryGeneration++;
    clearTimeout(recoveryTimer);
    if (replacing || recoveryPassword !== (doc.password || null)) {
      recoveryPassword = doc.password || null;
      host.protectWindow?.(!!recoveryPassword);
      host.writeRecovery(null).catch(report);
    }
    recoveryTimer = setTimeout(checkpointAndroid, replacing ? 0 : 650);
  }
  async function checkpointAndroid() {
    if (!recoveryEnabled) return;
    clearTimeout(recoveryTimer);
    const generation = ++recoveryGeneration;
    try {
      if (!doc.dirty && !doc.path && !doc.sourcePath && !editor.textContent.trim() && !editor.querySelector("img,table,figure,.mg-shape,.mg-eq")) {
        await host.writeRecovery(null); return;
      }
      const state = { title: doc.title, html: docHTML(), settings: doc.settings, sourcePath: doc.sourcePath, sourceKind: doc.sourceKind, chartCopyReason: doc.chartCopyReason, dirty: doc.dirty,
        selection: caretOffsets(), note: historyNoteFocus(), zoom: ui.zoom, autoFit: ui.autoFit, zoomMode: ui.zoomMode, pageView: ui.pageView, scroll: [canvas.scrollLeft, canvas.scrollTop] };
      const draft = { path: doc.path || "" };
      if (doc.chartCopyReason && doc.sourcePath) draft.protectedSourcePath = doc.sourcePath;
      if (doc.password) draft.encrypted = await encryptText(JSON.stringify(state), doc.password);
      else draft.state = state;
      if (generation === recoveryGeneration) await host.writeRecovery(draft);
      recoveryError = false;
    } catch (error) {
      if (!recoveryError) report(error);
      recoveryError = true;
    }
  }
  async function restoreAndroid(draft) {
    let state = draft.state, password = null;
    while (draft.encrypted && !password) {
      const unlocked = await askPassword("작업 중인 문서", draft.encrypted);
      if (unlocked) { state = JSON.parse(unlocked.html); password = unlocked.password; break; }
      const discard = await new Promise(resolve => openSheet({
        html: '<div class="sheet-body"><h2>암호 문서의 복구 사본을 버릴까요?</h2><p>사본을 버리면 마지막 저장 이후에 쓴 내용을 복구할 수 없습니다.</p></div><div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>암호 다시 입력</button><button type="submit" class="btn danger">사본 버리기</button></div>',
        onCancel: () => resolve(false), onSubmit: () => resolve(true),
      }));
      if (discard) {
        await host.writeRecovery(null);
        loadDocument({ title: "제목 없는 문서", html: "<p><br></p>" });
        return null;
      }
    }
    const path = draft.writable ? draft.path : null;
    loadDocument({ ...state, html: sanitize(state.html), path: state.chartCopyReason ? null : path, sourcePath: state.sourcePath || path });
    doc.password = password;
    host.protectWindow?.(!!password);
    doc.dirty = !!state.dirty || !!(draft.path && !path);
    host.setDirty(doc.dirty); showTitle();
    return state;
  }
  if (isAndroid) window.MGAndroidCheckpoint = checkpointAndroid;

  let changeTimer = 0;
  function changed(scheduleHistory = true) {
    queueRecovery();
    if (!doc.dirty) { doc.dirty = true; host.setDirty(true); showTitle(); }
    doc.sample = false;
    clearTimeout(changeTimer);
    changeTimer = setTimeout(refreshDocument, 220);
    if (scheduleHistory && !history.restoring) { clearTimeout(history.timer); history.timer = setTimeout(record, 450); }
  }

  // ---------------------------------------------------------------- 되돌리기(문결이 직접 기록)
  // 브라우저 기본 되돌리기는 문단 서식·표·그림을 직접 바꾼 작업을 기록하지 못해, 본문 사본을 쌓아 되돌린다.
  // 그림 데이터는 사본마다 복사하지 않게 짧은 이름으로 바꿔 둔다.
  const history = { undo: [], redo: [], cur: null, timer: 0, restoring: false, imgIds: new Map(), imgById: new Map() };
  const TRANSIENT = /\bmg-(table-active|selected|cell-sel|cells|doomed|removing|fnbreak|flash)\b/;
  const TRANSIENT_ONE = /^mg-(table-active|selected|cell-sel|cells|doomed|removing|fnbreak|flash)$/;
  function clearFontMeasurements(root) {
    root.querySelectorAll("[data-hwp-ink]").forEach(node => node.removeAttribute("data-hwp-ink"));
    root.querySelectorAll('[style*="--hwp-font-space"], [style*="--hwp-space"], [style*="--hwp-decoration"], [style*="--hwp-wrap"], [style*="--hwp-obj-gap"], [style*="--hwp-img-top"]').forEach(node => {
      node.style.removeProperty("--hwp-wrap");
      node.style.removeProperty("--hwp-obj-gap");
      node.style.removeProperty("--hwp-img-top");
      node.style.removeProperty("--hwp-space");
      node.style.removeProperty("--hwp-space-after");
      node.style.removeProperty("--hwp-decoration");
      node.style.removeProperty("--hwp-decoration-color");
      if (node.style.cssText) node.setAttribute("style", node.style.cssText);
      else node.removeAttribute("style");
    });
  }
  function snapHTML() {
    let src = editor.innerHTML;
    // AI 초안과 화면용 임시 개체(각주 자리 띄움·미주 목록, notes.js의 .mg-temp)는 되돌리기 단계에 넣지 않는다
    if (editor.querySelector('.mg-ai-draft, .mg-ai-imgwait, .mg-temp, [data-hwp-ink], [style*="--hwp-font-space"], [style*="--hwp-space"], [style*="--hwp-decoration"], [style*="--hwp-wrap"], [style*="--hwp-obj-gap"], [style*="--hwp-img-top"]')) { const c = editor.cloneNode(true); c.querySelectorAll(".mg-ai-draft, .mg-ai-imgwait, .mg-temp").forEach((n) => n.remove()); clearFontMeasurements(c); c.normalize(); src = c.innerHTML; }
    // 고르기 표시(개체 테두리·칸 칠하기)는 되돌리기 단계에 넣지 않는다
    src = src.replace(/ class="([^"]*)"/g, (m, c) => {
      if (!TRANSIENT.test(c)) return m;
      const k = c.split(/\s+/).filter((x) => x && !TRANSIENT_ONE.test(x)).join(" ");
      return k ? ` class="${k}"` : "";
    });
    src = src.replace(/ class=""/g, "");
    return src.replace(/src="(data:image\/[^"]+)"/g, (_m, d) => {
      let id = history.imgIds.get(d);
      if (!id) { id = `i${history.imgIds.size}`; history.imgIds.set(d, id); history.imgById.set(id, d); }
      return `src="mgimg:${id}"`;
    });
  }
  const unsnap = (html) => html.replace(/src="mgimg:(\w+)"/g, (_m, id) => `src="${history.imgById.get(id) || ""}"`);
  const snapNoteStyles = () => JSON.stringify(doc.settings.noteStyles || null);
  const snapMargins = () => JSON.stringify(doc.settings.margins);
  function historyNoteFocus() {
    const saved = window.MGNotes?.captureHistoryFocus();
    return saved ? { kind: saved.kind, index: saved.index, count: saved.count, floating: saved.floating, focused: saved.focused, start: saved.start, end: saved.end } : null;
  }
  const HISTORY_BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,div:not(#editor)";
  function historyBlocks() { return [...editor.querySelectorAll(HISTORY_BLOCKS)].filter(block => !block.closest(".mg-temp,.mg-ai-draft,.mg-ai-imgwait")); }
  function caretOffsets() {
    const r = activeRange() || ui.lastRange;
    if (!r || !editor.contains(r.startContainer) || !editor.contains(r.endContainer)) return null;
    const pre = document.createRange();
    pre.selectNodeContents(editor);
    pre.setEnd(r.startContainer, r.startOffset);
    const start = pre.toString().length;
    const blocks = historyBlocks();
    const position = (node, offset) => {
      const block = getBlock(node), index = blocks.indexOf(block);
      if (index < 0) return null;
      const before = document.createRange(); before.selectNodeContents(block); before.setEnd(node, offset);
      // 줄바꿈 앞·뒤와 꾸밈 경계는 글자 수만으로 구별할 수 없다.
      const path = [];
      for (let child = node; child !== block; child = child.parentNode) {
        path.unshift(Array.prototype.indexOf.call(child.parentNode.childNodes, child));
      }
      return { block: index, offset: before.toString().length, path, type: node.nodeType, at: offset };
    };
    const picked = window.MGObjects?.cellBlock();
    let cellBlock;
    if (picked && r.collapsed && picked.focus.contains(r.startContainer)) {
      const ids = new Map(blocks.map((el, i) => [el, i]));
      cellBlock = { cells: picked.cells.map(el => ids.get(el)), anchor: ids.get(picked.anchor), focus: ids.get(picked.focus), part: picked.part };
    }
    const selection = window.getSelection();
    return { start, end: start + r.toString().length, first: position(r.startContainer, r.startOffset), last: position(r.endContainer, r.endOffset), cellBlock, backward: !r.collapsed && selection.anchorNode === r.endContainer && selection.anchorOffset === r.endOffset };
  }
  function setCaret(sel) {
    if (!sel) return;
    const blocks = historyBlocks();
    const at = (off, position) => {
      const root = position && blocks[position.block] || editor;
      const value = position && root !== editor ? position.offset : off;
      if (root !== editor && Array.isArray(position.path)) {
        const node = position.path.reduce((n, i) => n?.childNodes[i], root);
        if (node && node.nodeType === position.type && position.at >= 0 && position.at <= (node.nodeType === 3 ? node.length : node.childNodes.length)) {
          const before = document.createRange(); before.selectNodeContents(root); before.setEnd(node, position.at);
          if (before.toString().length === value) return [node, position.at];
        }
      }
      // 임시 표시 제거·텍스트 노드 병합으로 경로가 달라진 경우와 구버전 복구 사본.
      const { parts } = textRuns(root);
      // A blank HWPX paragraph may wrap its placeholder in language/font runs.
      if (!parts.length && root !== editor && !root.textContent) {
        const breaks = root.querySelectorAll("br");
        if (breaks.length === 1) {
          const br = breaks[0];
          return [br.parentNode, Array.prototype.indexOf.call(br.parentNode.childNodes, br)];
        }
      }
      const part = parts.find(item => item.end >= value) || parts.at(-1);
      return part ? [part.node, Math.min(part.node.length, Math.max(0, value - part.start))] : [root, 0];
    };
    const r = document.createRange();
    try {
      r.setStart(...at(sel.start, sel.first)); r.setEnd(...at(sel.end, sel.last));
      if (sel.cellBlock && window.MGObjects) {
        const { cells, anchor, focus, part } = sel.cellBlock;
        const picked = cells.map(i => blocks[i]), table = blocks[focus]?.closest("table");
        if (table && blocks[focus].contains(r.startContainer) && picked.includes(blocks[anchor]) && picked.includes(blocks[focus])
            && picked.every(c => c?.matches("td,th") && c.closest("table") === table)) {
          window.MGObjects.selectCells(picked, blocks[anchor], blocks[focus], r, part);
          return;
        }
      }
      selectRange(r);
      if (sel.backward) window.getSelection().setBaseAndExtent(r.endContainer, r.endOffset, r.startContainer, r.startOffset);
    } catch { /* 자리 못 찾음 */ }
  }
  function captureHistorySelection() {
    if (!proofComposing && !history.restoring && !history.timer && history.cur) { history.cur.sel = caretOffsets(); history.cur.noteFocus = historyNoteFocus(); }
  }
  function record() {
    clearTimeout(history.timer);
    history.timer = 0;
    if (history.restoring) return;
    const html = snapHTML();
    const noteStyles = snapNoteStyles();
    const margins = snapMargins();
    const { font, fontWeight, hwpDefaultChar } = doc.settings;
    if (history.cur && html === history.cur.html && noteStyles === history.cur.noteStyles && margins === history.cur.margins
        && font === history.cur.font && fontWeight === history.cur.fontWeight && hwpDefaultChar === history.cur.hwpDefaultChar) {
      history.cur.sel = caretOffsets(); history.cur.noteFocus = historyNoteFocus();
      return;
    }
    if (history.cur) history.undo.push(history.cur);
    if (history.undo.length > 300) history.undo.shift();
    history.redo = [];
    history.cur = { html, noteStyles, margins, font, fontWeight, hwpDefaultChar, sel: caretOffsets(), noteFocus: historyNoteFocus() };
    document.dispatchEvent(new CustomEvent("mg:history"));
  }
  function resetHistory() {
    clearTimeout(history.timer); history.timer = 0;
    history.undo = []; history.redo = []; history.imgIds.clear(); history.imgById.clear();
    history.cur = { html: snapHTML(), noteStyles: snapNoteStyles(), margins: snapMargins(), font: doc.settings.font, fontWeight: doc.settings.fontWeight, hwpDefaultChar: doc.settings.hwpDefaultChar, sel: null, noteFocus: null };
    document.dispatchEvent(new CustomEvent("mg:history"));
  }
  // 한글 글자 폭·굵기 측정값은 실행 취소 사본에 없다. 같은 모양이면 이미 잰 화면 요소를 유지한다.
  function sameAttributes(live, next) {
    if (live.localName !== next.localName || live.namespaceURI !== next.namespaceURI) return false;
    if (live.attributes.length === next.attributes.length && Array.prototype.every.call(live.attributes,
      a => next.getAttribute(a.name) === a.value)) return true;
    const layout = live.hasAttribute("data-hwp-ink") || /--hwp-(?:font-space|space|decoration|wrap|obj-gap|img-top)/.test(live.getAttribute("style") || "");
    if (!layout) return false;
    const shell = document.createElement("div");
    shell.append(live.cloneNode(false));
    clearFontMeasurements(shell);
    return shell.firstChild.isEqualNode(next.cloneNode(false));
  }
  function sameTree(a, b) {
    if (a.isEqualNode(b)) return true;
    if (a.nodeType !== 1 || b.nodeType !== 1 || a.childNodes.length !== b.childNodes.length || !sameAttributes(a,b)) return false;
    for (let i = 0; i < a.childNodes.length; i++) if (!sameTree(a.childNodes[i], b.childNodes[i])) return false;
    return true;
  }
  // 본문을 비웠다 채우면 다른 쪽의 그림, 글꼴과 표까지 사라졌다 다시 나타난다.
  // 양 끝의 같은 구간을 남기고 바뀐 구간만 맞춘다. 글자만 다르면 텍스트 노드를 유지한다.
  function patchChildren(root, source) {
    const live = Array.from(root.childNodes), next = Array.from(source.childNodes);
    let first = 0, end = live.length, target = next.length;
    if (end !== target) {
      while (first < end && first < target && sameTree(live[first], next[first])) first++;
      while (end > first && target > first && sameTree(live[end-1], next[target-1])) { end--; target--; }
    }
    const shared = Math.min(end, target);
    for (let i = first; i < shared; i++) {
      const a = live[i], b = next[i];
      if (a.isEqualNode(b)) continue;
      if (a.nodeType === 3 && b.nodeType === 3) a.data = b.data;
      else if (a.nodeType === 1 && b.nodeType === 1 && sameAttributes(a,b)) patchChildren(a,b);
      else a.replaceWith(b);
    }
    for (let i = shared; i < end; i++) live[i].remove();
    if (target > shared) {
      const added = document.createDocumentFragment();
      for (let i = shared; i < target; i++) added.append(next[i]);
      root.insertBefore(added, live[end] || null);
    }
  }
  function patchMarkup(root, html) {
    const snapshot = document.createElement("template");
    snapshot.innerHTML = html;
    patchChildren(root, snapshot.content);
  }
  function restoreState(st) {
    typingFont = null;
    const viewport = window.MG.captureViewport();
    const noteFocus = Object.hasOwn(st, "noteFocus") ? st.noteFocus : historyNoteFocus();
    const marginsChanged = st.margins !== snapMargins();
    const fontChanged = st.font !== doc.settings.font || st.fontWeight !== doc.settings.fontWeight || st.hwpDefaultChar !== doc.settings.hwpDefaultChar;
    history.restoring = true;
    try {
      clearTimeout(changeTimer);
      if (window.MGObjects?.selected) window.MGObjects.clear();
      window.MGObjects?.clearCells();
      editor.querySelectorAll(".mg-temp,.mg-ai-draft,.mg-ai-imgwait").forEach(n => n.remove());
      patchMarkup(editor, unsnap(st.html));
      doc.settings.noteStyles = normalizeNoteStyles(JSON.parse(st.noteStyles || "null"));
      if (fontChanged) {
        doc.settings.font = st.font;
        if (st.fontWeight == null) delete doc.settings.fontWeight;
        else doc.settings.fontWeight = st.fontWeight;
        if (st.hwpDefaultChar == null) delete doc.settings.hwpDefaultChar;
        else doc.settings.hwpDefaultChar = st.hwpDefaultChar;
      }
      if (marginsChanged) doc.settings.margins = JSON.parse(st.margins);
      if (marginsChanged || fontChanged) renderPage();
      setCaret(st.sel);
      window.MGNotes?.restoreHistoryFocus(noteFocus);
    } finally { history.restoring = false; }
    if (!doc.dirty) { doc.dirty = true; host.setDirty(true); showTitle(); }
    if (!marginsChanged && !fontChanged) refreshDocument();
    window.MG.restoreViewport(viewport);
    requestAnimationFrame(() => window.MG.restoreViewport(viewport));
    document.dispatchEvent(new CustomEvent("mg:history", { detail: { restored: true } }));
  }
  function undo() {
    record();
    if (!history.undo.length) { toast("더 되돌릴 작업이 없어요.", "warn"); return; }
    history.redo.push(history.cur);
    history.cur = history.undo.pop();
    restoreState(history.cur);
  }
  function redo() {
    // 실행 취소 후 새로 쓴 글이 기록 타이머를 기다리는 중이면 이전 갈래로 덮지 않는다.
    if (history.timer) record();
    if (!history.redo.length) return;
    history.undo.push(history.cur);
    history.cur = history.redo.pop();
    restoreState(history.cur);
  }
  // 바로 기록할 때(도구 작업 직후)
  function commit() { changed(); record(); }
  // 보이기만 바뀐 것(효과 표시 지우기)은 되돌리기 단계로 치지 않는다
  function settle() { if (history.cur) history.cur.html = snapHTML(); }
  function showTitle() {
    $("doc-title").textContent = doc.title;
    $("doc-title").title = [doc.title, doc.path || doc.sourcePath].filter(Boolean).join("\n");
    const state = $("doc-state");
    state.textContent = doc.dirty ? "편집됨 · 저장 안 함" : doc.sample ? "예시 문서" : doc.path ? "저장됨" : doc.sourcePath ? `${doc.sourceKind || "문서"}에서 가져옴` : "새 문서";
    state.classList.toggle("unsaved", doc.dirty);
    document.title = `${doc.title} — 문결`;
    host.setDocTitle?.(doc.title, doc.path || doc.sourcePath || null);
  }

  function normalizeNoteFormat(v) {
    if (!v || typeof v !== "object") return null;
    const formats = {};
    const limits = { start: [1, 65535], between: [0, 7200], below: [0, 7200], above: [0, 7200], lineLen: [-1, 14692344], lineWidth: [0.01, 5] };
    for (const kind of ["footnote", "endnote"]) {
      const raw = v[kind];
      if (!raw || typeof raw !== "object") continue;
      const f = formats[kind] = {};
      for (const key of ["format", "numbering", "placement", "lineType"]) if (typeof raw[key] === "string" && /^[A-Z0-9_]{1,45}$/.test(raw[key])) f[key] = raw[key];
      for (const key of ["prefix", "suffix", "userChar"]) if (typeof raw[key] === "string") f[key] = Array.from(raw[key]).slice(0, 16).join("");
      for (const key of ["sup", "beneathText"]) if (typeof raw[key] === "boolean") f[key] = raw[key];
      for (const [key, [low, high]] of Object.entries(limits)) if (Number.isFinite(raw[key])) f[key] = Math.max(low, Math.min(high, raw[key]));
      if (typeof raw.lineColor === "string" && /^#[0-9a-f]{6}$/i.test(raw.lineColor)) f.lineColor = raw.lineColor;
    }
    return Object.keys(formats).length ? formats : null;
  }

  function normalizeNoteStyles(v) {
    if (!v || typeof v !== "object") return null;
    const styles = {};
    const allowed = new Set("font-family font-size font-weight font-style font-stretch color background-color letter-spacing line-height text-decoration text-decoration-line text-align text-align-last text-justify text-indent margin-left margin-right margin-top margin-bottom word-break overflow-wrap white-space white-space-collapse text-wrap-mode".split(" "));
    for (const kind of ["footnote", "endnote"]) {
      if (typeof v[kind] !== "string" || v[kind].length > 16000) continue;
      const parsed = new DOMParser().parseFromString(v[kind], "text/html");
      const source = parsed.body.querySelector("p,div");
      if (!source) continue;
      const paragraph = document.createElement("p");
      if (/^[01]$/.test(source.dataset.hwpKeepNext)) paragraph.dataset.hwpKeepNext = source.dataset.hwpKeepNext;
      for (const key of source.style) {
        const value = source.style.getPropertyValue(key);
        if (allowed.has(key) && !/(?:url|expression|var)\s*\(/i.test(value)) paragraph.style.setProperty(key, value);
      }
      paragraph.append(document.createElement("br"));
      styles[kind] = paragraph.outerHTML;
    }
    return Object.keys(styles).length ? styles : null;
  }

  function normalizeHwpStyles(raw) {
    if (!Array.isArray(raw)) return null;
    const name = v => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 128) : "";
    const allowed = new Set(["style", "data-hwp-line", "data-hwp-keep-next", "data-hwp-char", "data-font-face", "data-toc-outline", "data-toc-style"]);
    const styles = raw.slice(0, 256).map((s, id) => {
      if (id === 12 || !s || typeof s.html !== "string" || s.html.length > 8192 ||
          !/^<p(?:\s[^<>]*)?><br\s*\/?><\/p>$/i.test(s.html)) return null;
      const parsed = new DOMParser().parseFromString(sanitize(s.html), "text/html");
      const p = parsed.body.firstElementChild;
      if (p?.tagName !== "P") return null;
      for (const attr of [...p.attributes]) if (!allowed.has(attr.name)) p.removeAttribute(attr.name);
      p.className = "doc-style-han-" + id + (id === 21 ? " caption" : "");
      p.replaceChildren(parsed.createElement("br"));
      const next = Number.isInteger(s.next) && s.next >= 0 && s.next < 256 && s.next !== 12 ? s.next : id;
      return { name: name(s.name) || name(s.engName), engName: name(s.engName), next, html: p.outerHTML };
    });
    for (const [id, style] of styles.entries()) if (style && !styles[style.next]) style.next = id;
    return styles.some(Boolean) ? styles : null;
  }

  function normalizeSettings(v) {
    const s = defaults();
    // 새 문서는 바탕(KoPub 바탕) 10pt로 시작한다. 보통 굵기라 문서를 열 때 KoPub 바탕 Light로 정해진다(fonts.js, 2.6.31)
    if (!v || typeof v !== "object") {
      const fresh = { ...s, font: NEW_DOC_FONT, baseSize: 10 };
      // 저장되지 않는 표시: 이 기기에 KoPub 바탕이 없으면 글꼴 없음 창 대신 있는 바탕 글꼴로 조용히 바꾼다(fonts.js)
      Object.defineProperty(fresh, "newDocFont", { value: true, enumerable: false });
      return fresh;
    }
    for (const k of Object.keys(s.margins)) {
      const raw = v.margins?.[k];
      const n = Number(raw);
      if (raw != null && raw !== "" && Number.isFinite(n)) s.margins[k] = Math.max(0, Math.min(1000, n));
    }
    s.orientation = v.orientation === "landscape" ? "landscape" : "portrait";
    const dims = [Number(v.paperDimensions?.width), Number(v.paperDimensions?.height)].sort((a, b) => a - b);
    if (dims.every((n) => Number.isFinite(n) && n >= 30 && n <= 2000)) s.paperDimensions = { width: dims[0], height: dims[1] };
    s.paper = Object.hasOwn(PAPERS, v.paper) ? v.paper : s.paperDimensions ? "custom" : "A4";
    const { w, h } = pageSize(s);
    if (s.margins.left + s.margins.right > w - 1 || s.margins.top + s.margins.bottom + s.margins.header + s.margins.footer > h - 1) {
      s.margins = { ...MARGIN_PRESETS[0].v };
      if (s.margins.left + s.margins.right >= w || s.margins.top + s.margins.bottom + s.margins.header + s.margins.footer >= h) s.margins = { top: 5, bottom: 5, left: 5, right: 5, header: 0, footer: 0 };
    }
    const columns = Number(v.columns);
    s.columns = Number.isInteger(columns) && columns > 0 && columns <= 8 ? columns : 1;
    const columnGap = Number(v.columnGap);
    if (v.columnGap != null && Number.isFinite(columnGap)) s.columnGap = Math.max(0, Math.min(w - 1, columnGap));
    s.pageNumbers = v.pageNumbers === true;
    s.headerText = typeof v.headerText === "string" ? v.headerText.slice(0, 250) : "";
    s.footerText = typeof v.footerText === "string" ? v.footerText.slice(0, 250) : "";
    s.baseSize = Number(v.baseSize) >= 6 && Number(v.baseSize) <= 30 ? Number(v.baseSize) : 10;
    s.font = singleFontFamily(v.font);
    const baseChar = window.MGHwpChar.read(v.hwpDefaultChar);
    if (baseChar) s.hwpDefaultChar = baseChar;
    const hwpStyles = normalizeHwpStyles(v.hwpStyles);
    if (hwpStyles) s.hwpStyles = hwpStyles;
    if (Number.isInteger(v.fontWeight) && v.fontWeight >= 1 && v.fontWeight <= 1000) s.fontWeight = v.fontWeight;
    s.numberPos = NUMBER_POS[v.numberPos] ? v.numberPos : "bottom-center";
    s.numberFormat = NUMBER_FORMATS[v.numberFormat] ? v.numberFormat : "plain";
    s.numberStart = Number.isSafeInteger(v.numberStart) ? Math.max(0, Math.min(65535, v.numberStart)) : 1;
    s.numberShape = /^[A-Z0-9_]{1,35}$/.test(v.numberShape || "") ? v.numberShape : "DIGIT";
    s.numberSide = typeof v.numberSide === "string" ? v.numberSide.slice(0, 16) : "";
    s.firstPageVisibility = Object.fromEntries(["header", "footer", "number"].map((k) => [k, v.firstPageVisibility?.[k] === true]));
    s.pageAreas = {};
    for (const kind of ["header", "footer"]) {
      for (const type of Object.keys(PAGE_AREA_TYPES)) {
        const value = v.pageAreas?.[kind]?.[type];
        if (typeof value?.html !== "string") continue;
        (s.pageAreas[kind] ||= {})[type] = { html: sanitize(value.html.slice(0, 300000)), text: typeof value.text === "string" ? value.text.slice(0, 250) : "" };
      }
    }
    s.border = ["none", "thin", "double", "thick"].includes(v.border) ? v.border : "none";
    s.pageColor = /^#[0-9a-f]{6}$/i.test(v.pageColor || "") ? v.pageColor : null;
    s.watermark = typeof v.watermark === "string" ? v.watermark.slice(0, 40) : "";
    // 워터마크 모양(인쇄 대화 상자의 워터마크 탭): 크기 pt·기울기 °·진하기 %·색
    const ws = v.watermarkStyle, wn = (x, a, b, d) => (Number.isFinite(Number(x)) ? Math.max(a, Math.min(b, Math.round(Number(x)))) : d);
    s.watermarkStyle = ws && typeof ws === "object" ? { size: wn(ws.size, 20, 160, 64), angle: wn(ws.angle, -90, 90, -28), opacity: wn(ws.opacity, 2, 60, 6), color: /^#[0-9a-f]{6}$/i.test(ws.color || "") ? ws.color : "#000000" } : null;
    s.noteFormat = normalizeNoteFormat(v.noteFormat);
    s.noteStyles = normalizeNoteStyles(v.noteStyles);
    s.readOnly = v.readOnly === true;
    return s;
  }

  function loadDocument({ title, html, settings, path = null, sourcePath = null, sourceKind = null, chartCopyReason = null, sample = false }) {
    doc.turn++;
    typingFont = null;
    window.MGFind?.close(false);
    window.MGObjects?.clearCells();
    proofComposing = false;
    ui.ignoredProof = new Set();
    doc.password = null;
    queueRecovery(true);
    window.MGNotes?.clearSelection();
    ui.lastRange = null;
    window.getSelection()?.removeAllRanges();
    doc.title = title || "제목 없는 문서";
    doc.chartCopyReason = chartCopyReason;
    doc.path = chartCopyReason ? null : path || (!isAndroid && /\.hwpx$/i.test(sourcePath || "") ? sourcePath : null); doc.sourcePath = sourcePath; doc.sourceKind = sourceKind; doc.sourceFormat = null;
    doc.dirty = false; doc.sample = sample;
    host.setDirty(false);
    doc.settings = normalizeSettings(settings);
    loadDocumentStyles();
    editor.innerHTML = html && html.trim() ? html : "<p><br></p>";
    // 새 빈 문서에만 한글 바탕글의 기본 간격을 준다. 기존 문서의 자체 설정은 유지한다.
    if (!settings && !sourcePath && !path && !sample && editor.innerHTML === "<p><br></p>") {
      window.MGSpacing.apply(editor.firstElementChild, "percent", 160);
    }
    reflectStyleName(editor.firstElementChild);
    if (sourcePath) window.MGLinks?.recognizeExisting();
    window.MGComments?.hydrate();
    window.MGToc?.hydrate();
    editor.querySelectorAll(".mm-field").forEach((f) => { f.contentEditable = "false"; });
    canvas.scrollTop = 0;
    hideSelbar();
    closeFind();
    showTitle();
    renderPage();
    window.MGSpacing.reflect(editor.querySelector(paragraphNodes) || editor);
    reflectFontFamily(getComputedStyle(editor).fontFamily);
    resetAIThread();
    const fontsReady = window.MGFonts?.documentLoaded();
    const baseBold = doc.settings.fontWeight >= 600 && !/KoPub.*[ -]Bold/i.test(doc.settings.font);
    for (const id of ["font-size", "fb-size"]) if ($(id)) $(id).value = doc.settings.baseSize;
    for (const btn of document.querySelectorAll('[data-action="bold"],[data-fb="bold"]')) btn.setAttribute("aria-pressed", baseBold);
    resetHistory();
    const { turn, settings: initial } = doc;
    const { font, fontWeight } = initial;
    fontsReady?.then(() => {
      // 글꼴 확인이 끝나기 전에 편집해도 기본 글꼴 대체만으로 실행 취소 단계가 생기면 안 된다.
      if (turn !== doc.turn || (font === initial.font && fontWeight === initial.fontWeight)
          || history.cur?.font !== font || history.cur?.fontWeight !== fontWeight) return;
      for (const state of [history.cur, ...history.undo, ...history.redo]) {
        if (state && state.font === font && state.fontWeight === fontWeight) {
          state.font = initial.font;
          state.fontWeight = initial.fontWeight;
        }
      }
    });
  }

  // ---------------------------------------------------------------- 쪽 설정·쪽 나눔 표시
  function pageSize(s = doc.settings) {
    const d = s.paperDimensions;
    const [a, b] = d ? [d.width, d.height] : PAPERS[s.paper || "A4"] || PAPERS.A4;
    return s.orientation === "landscape" ? { w: b, h: a } : { w: a, h: b };
  }
  function numberText(n, shape) {
    if (n <= 0) return String(n);
    if (shape === "CIRCLED_DIGIT" && n <= 20) return String.fromCharCode(0x245f + n);
    if ((shape === "ROMAN_CAPITAL" || shape === "ROMAN_SMALL") && n <= 3999) {
      const pairs = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
      let out = "";
      for (const [value, glyph] of pairs) { const count = Math.floor(n / value); out += glyph.repeat(count); n %= value; }
      return shape === "ROMAN_SMALL" ? out.toLowerCase() : out;
    }
    const alphabet = { LATIN_CAPITAL: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", LATIN_SMALL: "abcdefghijklmnopqrstuvwxyz", HANGUL_SYLLABLE: "가나다라마바사아자차카타파하", HANGUL_JAMO: "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ" }[shape];
    if (!alphabet) return String(n);
    let out = "";
    while (n > 0) { n--; out = alphabet[n % alphabet.length] + out; n = Math.floor(n / alphabet.length); }
    return out;
  }
  function pageNumberText(page, total = "N") {
    const s = doc.settings;
    const n = numberText(page + (s.numberStart ?? 1) - 1, s.numberShape);
    return s.numberSide ? `${s.numberSide} ${n} ${s.numberSide}` : NUMBER_FORMATS[s.numberFormat || "plain"](n, total);
  }
  const pageNumberAlign = (pos, page) => pos.mirror && page % 2 === 0 ? (pos.align === "left" ? "right" : "left") : pos.align;
  function pageAreaLine(kind, page, total) {
    const s = doc.settings, pos = NUMBER_POS[s.numberPos];
    const hide = page === 1 ? s.firstPageVisibility || {} : {};
    const num = s.pageNumbers && !hide.number && !!pos.top === (kind === "header") ? pageNumberText(page, total) : "";
    const choices = s.pageAreas?.[kind];
    const area = choices?.[page % 2 ? "ODD" : "EVEN"] ?? choices?.BOTH;
    let body = "";
    if (!hide[kind] && area?.html) {
      const view = document.createElement("template"); view.innerHTML = area.html;
      for (const field of view.content.querySelectorAll("[data-page-field]")) {
        const n = field.dataset.pageField === "TOTAL_PAGE" ? total : page + (s.numberStart ?? 1) - 1;
        field.className = "ps-inline-num";
        field.textContent = `${field.dataset.pagePrefix || ""}${numberText(n, field.dataset.pageFormat || "DIGIT")}${field.dataset.pageSuffix || ""}`;
      }
      body = `<div class="ps-text ps-rich">${view.innerHTML}</div>`;
    } else if (!hide[kind] && !area && s[`${kind}Text`]) body = `<span class="ps-text">${esc(s[`${kind}Text`])}</span>`;
    const sep = body && !area && num ? '<span class="ps-sep">  ·  </span>' : "";
    const number = num ? `<span class="ps-num${area ? " ps-positioned-num" : ""}" style="text-align:${pageNumberAlign(pos, page)}">${esc(num)}</span>` : "";
    return { html: body + sep + number, align: area ? "center" : num ? pageNumberAlign(pos, page) : "center" };
  }
  function renderMarginAreas(page, pages) {
    for (const kind of ["header", "footer"]) {
      const data = pageAreaLine(kind, page, pages);
      const el = $(`page-${kind}`);
      if (el._marginHTML !== data.html) { patchMarkup(el, data.html); el._marginHTML = data.html; }
      el.hidden = !data.html;
      el.style.textAlign = data.align;
    }
  }
  function renderPage() {
    const s = doc.settings;
    const { w, h } = pageSize();
    paper.classList.toggle("landscape", s.orientation === "landscape");
    paper.style.width = `${w}mm`;
    paper.style.minHeight = `${h}mm`;
    paper.dataset.border = s.border;
    paper.style.setProperty("--page-color", s.pageColor || "#ffffff");
    $("page-watermark").textContent = s.watermark;
    $("page-watermark").hidden = !s.watermark;
    const pos = NUMBER_POS[s.numberPos];
    paper.dataset.numberAt = pos.top ? "top" : "bottom";
    paper.style.setProperty("--number-align", pos.align);
    editor.contentEditable = s.readOnly ? "false" : "true";
    document.body.classList.toggle("read-only", s.readOnly);
    for (const [k, v] of Object.entries(s.margins)) paper.style.setProperty(`--m-${k}`, `${v}mm`);
    paper.style.setProperty("--doc-size", `${s.baseSize}pt`);
    paper.style.setProperty("--doc-font", `${s.font || defaultFont}, "Malgun Gothic", sans-serif`);
    editor.style.fontWeight = s.fontWeight || "";
    document.documentElement.style.setProperty("--doc-font", `${s.font || defaultFont}, "Malgun Gothic", sans-serif`);
    editor.style.columnCount = s.columns > 1 ? s.columns : "";
    editor.style.columnGap = s.columns > 1 && s.columnGap != null ? `${s.columnGap}mm` : "";
    renderMarginAreas(1, ui.pages || 1);
    reflectDocumentPanel();
    autoFit();
    refreshDocument();
    document.dispatchEvent(new CustomEvent("mg:page"));
  }

  // ---------------------------------------------------------------- 쪽 보기: 쪽마다 떨어진 종이
  const SHEET_GAP = 10; // 종이 사이 틈(mm)
  const wrappedColumns = CSS.supports("column-wrap", "wrap") && CSS.supports("column-height", "200mm");
  const defaultPageView = { mode: "auto", columns: 2, rows: 1, direction: "vertical", wheelHorizontal: false };
  ui.pageView = { ...defaultPageView };
  const getPageView = () => ({ ...ui.pageView });
  const spreadPitchX = () => pageSize().w + SHEET_GAP;
  const printView = () => document.body.classList.contains("single-page-print");
  function pageColumns() {
    if (printView() || doc.settings.columns !== 1 || !document.body.classList.contains("v-edges")) return 1;
    switch (ui.pageView.mode) {
      case "two": case "facing": return 2;
      case "multiple": return ui.pageView.columns;
      case "auto": {
        if (ui.autoFit || ui.zoomMode === "page") return 1;
        const available = canvas.clientWidth - (isAndroid && !wideAndroid.matches ? 14 : 64);
        return Math.max(1, Math.min(8, Math.floor((available / (MM * (ui.zoom / 100)) + SHEET_GAP) / spreadPitchX())));
      }
      default: return 1;
    }
  }
  const displayedPaperWidth = () => pageColumns() * spreadPitchX() - SHEET_GAP;
  const displayedPaperHeight = () => {
    const rows = ui.pageView.mode === "multiple" ? ui.pageView.rows : 1;
    return rows * (pageSize().h + SHEET_GAP) - SHEET_GAP;
  };
  const spreadActive = () => !printView() && doc.settings.columns === 1 && document.body.classList.contains("v-edges")
    && (pageColumns() > 1 || ui.pageView.direction === "horizontal" || ui.pageView.mode === "multiple");
  const facingOffset = () => spreadActive() && ui.pageView.mode === "facing" ? 1 : 0;
  const sheetStrip = () => spreadActive() && (!wrappedColumns || (ui.pageView.direction === "horizontal" && (ui.pageView.mode !== "multiple" || ui.pageView.rows === 1)));
  let flowColumns = 1;
  function pageSlot(index) {
    if (!spreadActive()) return { row:index, column:0 };
    const pos = index + facingOffset();
    return sheetStrip() ? {row:0,column:pos} : {row:Math.floor(pos / flowColumns),column:pos % flowColumns};
  }
  function pageIndex(row, column) {
    if (!spreadActive()) return row;
    return (sheetStrip() ? column : row * flowColumns + Math.min(flowColumns - 1,column)) - facingOffset();
  }
  function pageGridKey() { return [flowColumns, sheetStrip(), facingOffset(), ui.pageView.direction].join("/"); }
  function configurePageGrid() {
    const pageCount = ui.pages || 1;
    const horizontalGrid = spreadActive() && !sheetStrip() && ui.pageView.mode === "multiple" && ui.pageView.direction === "horizontal";
    const columns = pageColumns();
    flowColumns = horizontalGrid ? columns * Math.max(1,Math.ceil(pageCount / (columns * ui.pageView.rows))) : columns;
    document.body.classList.toggle("page-strip", sheetStrip());
    document.body.classList.toggle("page-facing", !!facingOffset());
    paper.style.setProperty("--view-columns", String(flowColumns));
    paper.style.setProperty("--view-width", (flowColumns * spreadPitchX() - SHEET_GAP) + "mm");
    sizePageSurface(pageCount);
  }
  function sizePageSurface(pages) {
    if (sheetStrip()) {
      const slots = Math.max(pageColumns(), pages + facingOffset());
      paper.style.setProperty("--view-width", (slots * spreadPitchX() - SHEET_GAP) + "mm");
    }
  }
  function scaledEditorRect(rect) {
    if (unscaledClientRects === undefined && ui.zoom !== 100) documentRect(paper);
    const z = unscaledClientRects ? ui.zoom / 100 : 1;
    return z === 1 ? rect : new DOMRect(rect.x * z, rect.y * z, rect.width * z, rect.height * z);
  }
  let sheetsKey = "", guideMarkup = "";
  function paintGuides(markup) {
    if (guideMarkup === markup) return;
    patchMarkup($("page-guides"), markup);
    guideMarkup = markup;
  }
  function drawSheets(pages, h, textH) {
    const s = doc.settings, m = s.margins;
    const T = m.top + m.header;
    const spread = spreadActive(), { w } = pageSize();
    const rowOf = i => pageSlot(i).row;
    const leftOf = i => pageSlot(i).column * spreadPitchX();
    const wm = $("page-watermark");
    const key = JSON.stringify([pages, w, h, textH, spread, pageGridKey(), s.headerText, s.footerText, s.pageAreas, s.firstPageVisibility, s.pageNumbers, s.numberPos, s.numberFormat, s.numberStart, s.numberShape, s.numberSide, s.watermark, wm.style.cssText, s.border, s.pageColor, m]);
    if (key === sheetsKey) return;
    sheetsKey = key;
    let marks = "";
    for (let i = 0; i < pages; i++) {
      const top = (rowOf(i) * (h + SHEET_GAP) + T).toFixed(2);
      const bottom = (rowOf(i) * (h + SHEET_GAP) + T + textH).toFixed(2);
      const left = leftOf(i);
      const atLeft = spread ? `;left:${left + m.left - 7}mm` : "", atRight = spread ? `;left:${left + w - m.right}mm` : "";
      marks += `<i class="area-mark tl" style="top:${top}mm${atLeft}"></i><i class="area-mark tr" style="top:${top}mm${atRight}"></i><i class="area-mark bl" style="top:${bottom}mm${atLeft}"></i><i class="area-mark br" style="top:${bottom}mm${atRight}"></i>`;
      if (i && !spread) marks += `<div class="page-guide pv" style="top:${top}mm"></div>`;
    }
    paintGuides(marks);
    let html = "";
    // 머리말·꼬리말 글과 쪽 번호는 따로 감싸 인쇄 창의 ‘인쇄할 것’이 하나씩 끌 수 있게 한다
    for (let i = 0; i < pages; i++) {
      const head = pageAreaLine("header", i + 1, pages);
      const foot = pageAreaLine("footer", i + 1, pages);
      // 종이 사이 틈은 --sheet-gap(화면 10mm, 인쇄 0)으로 둔다 → 인쇄할 때도 같은 종이가 쪽마다 한 장씩 맞는다
      const position = spread ? `;left:${leftOf(i)}mm;right:auto;width:${w}mm` : "";
      html += `<div class="ps-sheet" data-page="${i + 1}" style="top:calc(${rowOf(i)} * (${h}mm + var(--sheet-gap, ${SHEET_GAP}mm)));height:${h}mm${position}" data-border="${esc(s.border || "none")}">` +
        (head.html ? `<div class="ps-head" style="text-align:${head.align}">${head.html}</div>` : "") +
        (foot.html ? `<div class="ps-foot" style="text-align:${foot.align}">${foot.html}</div>` : "") +
        (s.watermark ? `<div class="page-watermark" style="${esc(wm.style.cssText)}">${esc(s.watermark)}</div>` : "") +
        "</div>";
    }
    patchMarkup($("page-sheets"), html);
  }
  // 화면의 y 자리가 몇 쪽인지(쪽 보기는 종이 높이로, 이어 보기는 쪽 경계선으로 센다)
  function pageAtPoint(x, y, pages = ui.pages || 1) {
    if (document.body.classList.contains("page-view")) {
      const { h } = pageSize();
      const r = documentRect(paper), px = (ui.zoom / 100) * MM;
      const row = Math.max(0, Math.floor((y - r.top) / px / (h + SHEET_GAP)));
      const column = Number.isFinite(x) ? Math.max(0, Math.floor((x - r.left + SHEET_GAP * px / 2) / px / spreadPitchX())) : 0;
      return Math.min(pages, Math.max(1, pageIndex(row, column) + 1));
    }
    let p = 1;
    for (const g of $("page-guides").querySelectorAll(".page-guide")) if (g.getBoundingClientRect().top <= y + 0.5) p++;
    return Math.min(p, pages);
  }
  function spreadPageCount() {
    const range = document.createRange();
    for (let node = editor.lastChild; node; node = node.previousSibling) {
      range.selectNode(node);
      const rects = Array.from(range.getClientRects()).filter((r) => r.height > 0);
      if (rects.length) return rects.reduce((last, raw) => { const r = scaledEditorRect(raw); return Math.max(last, pageAtPoint(r.left + 1, r.top + 1, Infinity)); }, 1);
    }
    return 1;
  }
  function viewportAnchor() {
    const frame = canvas.getBoundingClientRect();
    const selection = activeRange()?.cloneRange();
    selection?.collapse(true);
    const raw = selection?.getClientRects()[0];
    const rect = raw && scaledEditorRect(raw);
    if (rect && rect.bottom > frame.top && rect.top < frame.bottom && rect.right >= frame.left && rect.left < frame.right) {
      return { range: selection, page:pageAtPoint(rect.left + 1,rect.top + 1), top:rect.top-frame.top };
    }
    const sheet = [...$("page-sheets").children].find(p => {
      const r = documentRect(p);
      return r.bottom > frame.top + 1 && r.right > frame.left + 1 && r.top < frame.bottom && r.left < frame.right;
    });
    return { page:Number(sheet?.dataset.page) || 1, top:sheet ? documentRect(sheet).top-frame.top : 0 };
  }
  function restorePageViewport(anchor) {
    const turn = doc.turn;
    requestAnimationFrame(() => {
      if (turn !== doc.turn) { paper.classList.remove("spread-reflow"); return; }
      const frame = canvas.getBoundingClientRect();
      const raw = anchor.range?.getClientRects()[0], items = $("page-sheets").children;
      const sheet = items[Math.max(0,Math.min(items.length,anchor.page) - 1)];
      const rect = raw ? scaledEditorRect(raw) : sheet && documentRect(sheet);
      if (rect) {
        canvas.scrollTop += rect.top - frame.top - Math.max(-rect.height + 1, Math.min(anchor.top, frame.height - 16));
        const page = raw ? pageAtPoint(rect.left + 1,rect.top + 1) : anchor.page;
        const groupFits = displayedPaperWidth() * MM * ui.zoom / 100 <= frame.width + 1;
        if (sheetStrip() && groupFits) {
          const pitch = spreadPitchX() * MM * ui.zoom / 100, columns = pageColumns();
          const first = Math.floor(pageSlot(page - 1).column / columns) * columns;
          canvas.scrollLeft = Math.max(0,first * pitch);
        } else if (rect.right <= frame.left || rect.left >= frame.right) canvas.scrollLeft += rect.left - frame.left - 16;
      }
      paper.classList.remove("spread-reflow");
    });
  }
  function setPageView(input = {}, {preserveAnchor = true, showEdges = true} = {}) {
    const view = { ...ui.pageView, ...input };
    if (!["auto","single","two","facing","multiple"].includes(view.mode)) return false;
    if (!["vertical","horizontal"].includes(view.direction)) return false;
    for (const key of ["columns","rows"]) {
      if (!Number.isInteger(Number(view[key])) || Number(view[key]) < 1 || Number(view[key]) > 8) return false;
      view[key] = Number(view[key]);
    }
    if (!wrappedColumns) view.rows = 1;
    if (doc.settings.columns !== 1 && (["two","facing","multiple"].includes(view.mode) || view.direction === "horizontal")) {
      toast("이 문서는 본문에 여러 단을 사용해 한 쪽씩 표시합니다.", "warn");
      return false;
    }
    const anchor = preserveAnchor ? viewportAnchor() : null;
    ui.pageView = {mode:view.mode, columns:view.columns, rows:view.rows, direction:view.direction, wheelHorizontal:!!view.wheelHorizontal};
    if (showEdges && (view.mode !== "auto" || view.direction === "horizontal")) document.body.classList.add("v-edges");
    ui.spread = spreadActive();
    paper.classList.add("spread-reflow");
    if (ui.autoFit) autoFit();
    refreshDocument();
    if (anchor) restorePageViewport(anchor); else requestAnimationFrame(() => paper.classList.remove("spread-reflow"));
    document.dispatchEvent(new CustomEvent("mg:spread", {detail:{active:ui.spread,view:getPageView()}}));
    return true;
  }
  function setSpread(on = !spreadActive()) {
    return setPageView({mode:on ? "two" : "single",direction:"vertical"}, {showEdges:on || document.body.classList.contains("v-edges")});
  }
  function canTurnStrip(dy) {
    if (!sheetStrip() || ui.pageView.direction !== "vertical" || !dy) return false;
    const paperBounds = documentRect(paper), bounds = canvas.getBoundingClientRect();
    return dy > 0 ? paperBounds.bottom <= bounds.bottom + 3 : paperBounds.top >= bounds.top - 3;
  }
  function turnStrip(direction) {
    const pitch = spreadPitchX() * MM * ui.zoom / 100 * pageColumns();
    const target = (Math.round(canvas.scrollLeft / pitch) + Math.sign(direction)) * pitch;
    const newLeft = Math.max(0, Math.min(target,canvas.scrollWidth - canvas.clientWidth));
    if (Math.abs(newLeft - canvas.scrollLeft) < 1) return false;
    canvas.scrollLeft = newLeft;
    canvas.scrollTop = direction > 0 ? 0 : Math.max(0,canvas.scrollHeight - canvas.clientHeight);
    return true;
  }
  let turnStart = null, lastWheelTurn = 0;
  canvas.addEventListener("touchstart", event => {
    const t = event.touches[0];
    turnStart = event.touches.length === 1 && sheetStrip() ? {x:t.clientX,y:t.clientY,up:canTurnStrip(-1),down:canTurnStrip(1)} : null;
  }, {passive:true});
  canvas.addEventListener("touchcancel", () => { turnStart = null; }, {passive:true});
  canvas.addEventListener("touchend", event => {
    if (!turnStart) return;
    const t = event.changedTouches[0], dy = turnStart.y - t.clientY, dx = turnStart.x - t.clientX;
    if ((dy > 0 ? turnStart.down : turnStart.up) && Math.abs(dy) >= 50 && Math.abs(dy) > 1.5 * Math.abs(dx)) turnStrip(dy);
    turnStart = null;
  }, {passive:true});
  canvas.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (ui.pageView.direction === "horizontal" && ui.pageView.wheelHorizontal && spreadActive()) {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? canvas.clientWidth : 1;
      canvas.scrollLeft += event.deltaY * unit;
    } else if (canTurnStrip(event.deltaY)) {
      if (Date.now() - lastWheelTurn < 240) { event.preventDefault(); return; }
      if (turnStrip(event.deltaY)) { lastWheelTurn = Date.now(); event.preventDefault(); }
    }
  }, {passive:false});
  // 상태 막대: 한글처럼 '지금 쪽 / 전체 쪽'
  function showCaretPage() {
    const pages = ui.pages || 1;
    const sel = window.getSelection();
    let cur = 1;
    const note = window.MGNotes?.selection({ remembered: false });
    if (note) {
      const rect = (note.marker.dataset.noteKind === "footnote" ? note.marker : note.host).getBoundingClientRect();
      const r = scaledEditorRect(rect); cur = pageAtPoint(r.left + 1, r.top + 1);
    } else if (sel?.rangeCount && editor.contains(sel.focusNode)) {
      const r = document.createRange();
      r.setStart(sel.focusNode, sel.focusOffset);
      r.collapse(true);
      const rect = r.getClientRects()[0] || r.startContainer.parentElement?.getBoundingClientRect?.();
      if (rect) { const r = scaledEditorRect(rect); cur = pageAtPoint(r.left + 1, r.top + 1); }
    }
    $("sb-pages").textContent = `${nf(cur)}/${nf(pages)}쪽`;
  }
  document.addEventListener("mg:selection", () => { clearTimeout(showCaretPage.t); showCaretPage.t = setTimeout(showCaretPage, 80); });

  let guideRaf = 0;
  function refreshDocument() {
    cancelAnimationFrame(guideRaf);
    guideRaf = requestAnimationFrame(() => {
      const s = doc.settings;
      const { h } = pageSize();
      const pageH = Math.max(20, h - s.margins.top - s.margins.bottom - s.margins.header - s.margins.footer); // mm
      const pageView = document.body.classList.contains("v-edges"), spread = spreadActive();
      document.body.classList.toggle("page-view", pageView);
      document.body.classList.toggle("page-spread", spread);
      configurePageGrid();
      paper.style.setProperty("--spread-sheet-w", `${pageSize().w}mm`);
      paper.style.setProperty("--spread-gap", `${SHEET_GAP}mm`);
      paper.style.setProperty("--text-h", `${pageH}mm`);
      paper.style.setProperty("--row-gap", `${s.margins.bottom + s.margins.footer + SHEET_GAP + s.margins.top + s.margins.header}mm`);
      paper.style.setProperty("--sheet-gap", `${SHEET_GAP}mm`);
      const zoom = ui.zoom / 100;
      const top0 = editor.getBoundingClientRect().top;
      const starts = [];
      let pageStart = 0;
      if (!pageView) for (const child of editor.children) {
        const r = child.getBoundingClientRect();
        const b = (r.bottom - top0) / zoom / MM;
        if (child.matches("hr.manual-break")) { pageStart = b; starts.push(pageStart); continue; }
        // 인쇄는 문단 가운데서도 줄 단위로 쪽을 나눈다 → 쪽 높이마다 경계를 둔다
        let guard = 0;
        while (b - pageStart > pageH + 0.5 && guard++ < 400) { pageStart += pageH; starts.push(pageStart); }
      }
      let pages = starts.length + 1;
      if (pageView) {
        // 쪽 보기(한글의 쪽 윤곽): 본문은 '여러 단 줄바꿈'으로 쪽 높이마다 줄 단위로 끊기고, 쪽마다 떨어진 종이를 뒤에 그린다
        const m = s.margins;
        const rowGap = m.bottom + m.footer + SHEET_GAP + m.top + m.header;
        const edH = editor.getBoundingClientRect().height / zoom / MM;
        pages = spread ? spreadPageCount() : Math.max(1, Math.round((edH + rowGap) / (pageH + rowGap)));
        paper.style.minHeight = `${h}mm`;
        sizePageSurface(pages);
        drawSheets(pages, h, pageH);
      } else {
        if (sheetsKey) { $("page-sheets").replaceChildren(); sheetsKey = ""; }
        // 이어 보기: 마지막 쪽도 한 쪽 높이를 다 보여 주고, 쪽 경계는 점선과 ㄱ자 표시로 나눈다
        const lastStart = starts.length ? starts[starts.length - 1] : 0;
        paper.style.minHeight = `${(h + lastStart).toFixed(2)}mm`;
        const T = "(var(--m-top) + var(--m-header))";
        const at = (y) => `calc(${T} + ${y.toFixed(2)}mm)`;
        const corner = (cls, y) => `<i class="area-mark ${cls}" style="top:${at(y)}"></i>`;
        paintGuides(
          corner("tl", 0) + corner("tr", 0) +
          starts.map((y, i) => `<div class="page-guide" style="top:${at(y)}"><span>${i + 2}쪽</span></div>${corner("ml", y)}${corner("mr", y)}`).join("") +
          corner("bl", lastStart + pageH) + corner("br", lastStart + pageH));
        renderMarginAreas(1, pages);
      }
      // 글자 수에는 AI 초안과 차트 속 글자(축·범례)를 넣지 않는다
      const draft = editor.querySelector(".mg-ai-draft, .mg-ai-imgwait, figure.mg-chart");
      const endnotes = editor.querySelector(":scope > .mg-endnotes")?.innerText.trimEnd();
      let bodyText = (draft ? (() => { const c = editor.cloneNode(true); c.querySelectorAll(".mg-ai-draft, .mg-ai-imgwait, figure.mg-chart, .mg-endnotes").forEach((n) => n.remove()); return c.textContent; })() : editor.innerText).trimEnd();
      if (!draft && endnotes && bodyText.endsWith(endnotes)) bodyText = bodyText.slice(0, -endnotes.length);
      const notes = [...editor.querySelectorAll('sup.inline-note[data-note-kind="footnote"], sup.inline-note[data-note-kind="endnote"]')].map((n) => n.dataset.note);
      const text = [bodyText, ...notes].join("\n").replace(/​/g, "");
      const chars = Array.from(text.replace(/\s/g, "")).length;
      $("sb-count").textContent = `${nf(chars)}글자`;
      ui.pages = pages;
      showCaretPage();
      updateStats(text, chars, pages);
      drawOutline();
      refreshProof();
      updateScopeNote();
      if (ui.findOpen) runFind(false);
    });
  }

  function updateStats(text, chars, pages) {
    if (ui.inspector !== "document") return;
    const words = (text.trim().match(/\S+/g) || []).length;
    const paras = [...editor.querySelectorAll("p,h1,h2,h3,h4,li,blockquote")].filter((b) => b.textContent.trim()).length;
    const minutes = Math.max(1, Math.round(chars / 500));
    $("stats").innerHTML = [[nf(chars), "글자(빈칸 빼고)"], [nf(words), "어절"], [nf(paras), "문단"], [`${nf(pages)}쪽`, `읽는 데 ${minutes}분`]]
      .map(([v, l]) => `<div class="stat"><strong>${v}</strong><span>${l}</span></div>`).join("");
    $("note-total").textContent = nf(editor.querySelectorAll("[data-note]").length);
  }

  function drawOutline() {
    if (!ui.sidebar) return;
    const heads = [...editor.querySelectorAll("h1,h2,h3,h4,p[data-toc-outline]")].filter(h => h.textContent.trim() && !h.closest("table,.doc-style-toc"));
    const nav = $("outline");
    // 제목이 그대로면 단추를 다시 만들지 않는다(글자 칠 때마다 개요가 새로 그려져 마우스를 올린 표시·포커스가 사라지던 것)
    const sig = heads.map((h) => (h.dataset.tocOutline || h.tagName) + h.textContent.trim()).join("|");
    if (nav._sig === sig && nav.children.length === heads.length && heads.every((h, i) => nav.children[i]._target === h)) { markOutline(); return; }
    nav._sig = sig;
    nav.innerHTML = "";
    $("outline-empty").hidden = heads.length > 0;
    for (const h of heads) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `l${Math.min(4, Number(h.dataset.tocOutline || h.tagName[1]))}`;
      b.textContent = h.textContent.trim();
      b.onclick = () => { h.scrollIntoView({ block: "start", behavior: "smooth" }); };
      b._target = h;
      nav.append(b);
    }
    markOutline();
  }
  function markOutline() {
    if (!ui.sidebar) return;
    const buttons = [...$("outline").children];
    const limit = canvas.getBoundingClientRect().top + 120;
    let current = null;
    for (const b of buttons) if (b._target.getBoundingClientRect().top <= limit) current = b;
    for (const b of buttons) b.classList.toggle("current", b === (current || buttons[0]));
  }

  // ---------------------------------------------------------------- 확대
  let unscaledClientRects;
  function documentRect(element, rect = element.getBoundingClientRect()) {
    const zoom = Number(paper.style.zoom) || 1;
    if (zoom === 1 || !paper.contains(element)) return rect;
    // 구형 Android WebView는 문서 안의 위치·크기를 모두 CSS zoom 적용 전 좌표로 돌려준다.
    if (unscaledClientRects === undefined) {
      const width = paper.offsetWidth;
      if (!width) return rect;
      const measured = paper.getBoundingClientRect().width / width;
      unscaledClientRects = Math.abs(measured - 1) < Math.abs(measured - zoom);
    }
    return unscaledClientRects ? new DOMRect(rect.x * zoom, rect.y * zoom, rect.width * zoom, rect.height * zoom) : rect;
  }
  function setZoom(value, auto = false) {
    if (!Number.isFinite(Number(value))) return;
    const slider = $("zoom");
    const min = Number(slider.min), max = Number(slider.max);
    const z = Math.max(min, Math.min(max, Math.round(value)));
    const oldZoom = ui.zoom;
    const anchor = z !== oldZoom && paper.style.zoom && !paper.classList.contains("spread-reflow") ? viewportAnchor() : null;
    if (!auto) { ui.autoFit = false; ui.zoomMode = "manual"; }
    if (auto && z === oldZoom && paper.style.zoom) return;
    ui.zoom = z;
    paper.style.zoom = z / 100; host.syncPaperScale(paper, z / 100);
    if (host.platform === "win") paper.style.setProperty("--hwp-screen-bold-floor", `${40 / z}px`);
    slider.value = z;
    slider.setAttribute("aria-valuetext", `${z}%`);
    slider.style.setProperty("--fill-pct", `${((z - min) / (max - min)) * 100}%`);
    $("sb-zoom").textContent = `${z}%`;
    $("sb-zoom").setAttribute("aria-label", `확대/축소 설정, 현재 ${z}%`);
    document.querySelectorAll("[data-zoom-label]").forEach((n) => (n.textContent = `${z}%`));
    refreshDocument();
    if (anchor) {
      if (!anchor.range && anchor.top < 0) anchor.top *= z / oldZoom;
      restorePageViewport(anchor);
    }
    placeSelbar();
  }
  // 창이 좁아 종이가 잘리면 저절로 줄인다(사용자가 직접 배율을 고르기 전까지)
  function autoFit() {
    if (!ui.autoFit) return;
    const inset = getComputedStyle($("paper-wrap"));
    const width = canvas.clientWidth - parseFloat(inset.paddingLeft) - parseFloat(inset.paddingRight);
    if (width <= 0) return;
    const widthPercent = 100 * width / (displayedPaperWidth() * MM);
    let fit = widthPercent;
    if (ui.zoomMode === "page") {
      // The extra space at the end of the scroll surface is for editing the last line.
      const height = canvas.clientHeight - 2 * parseFloat(inset.paddingTop);
      const pageHeight = window.MG?.displayedPaperHeight?.() || pageSize().h;
      if (height > 0) fit = Math.min(fit, 100 * height / (pageHeight * MM));
    } else if (ui.zoomMode === "initial") fit = Math.min(100, fit);
    setZoom(Math.floor(fit), true);
  }
  function fitZoom(kind) {
    ui.zoomMode = kind === "page" ? "page" : kind === "initial" ? "initial" : "width";
    ui.autoFit = true;
    autoFit();
  }

  // ---------------------------------------------------------------- 서식 반영
  let defaultFont = '"KoPub 바탕"';
  const documentStyles = new Map();
  function loadDocumentStyles() {
    documentStyles.clear();
    for (const [key, info] of Object.entries(doc.settings.hwpStyles || {})) {
      const han = Number(key);
      if (!info?.name || !info.html || !Number.isInteger(han) || han < 22 || han > 255) continue;
      const id = "hwp-" + han;
      documentStyles.set(id, { han, id, label: info.name, cls: "doc-style-han-" + han, tag: "p", template: info.html });
    }
    refreshStyleChoices();
  }
  function refreshStyleChoices() {
    const select = $("fb-style");
    if (!select) return;
    select.querySelector("[data-document-styles]")?.remove();
    if (documentStyles.size) {
      const group = document.createElement("optgroup");
      group.dataset.documentStyles = "";
      group.label = "이 문서의 스타일";
      for (const style of documentStyles.values()) group.append(new Option(style.label, style.id));
      select.append(group);
    }
    select.value = $("style-name").dataset.styleId || "normal";
  }
  function styleOf(block) {
    if (!block) return "normal";
    const tag = block.tagName;
    const custom = /\bdoc-style-han-(\d+)\b/.exec(block.className);
    if (custom && documentStyles.has("hwp-" + custom[1])) return "hwp-" + custom[1];
    for (const st of STYLES) if (st.cls && block.classList.contains(st.cls)) return st.id;
    if (block.classList.contains("caption")) return "caption";
    if (block.classList.contains("paper-deck")) return "subtitle";
    if (tag === "H1") return "title";
    if (tag === "H2") return "h1";
    if (tag === "H3") return "h2";
    if (tag === "H4" || tag === "H5" || tag === "H6") return "h3";
    if (tag === "BLOCKQUOTE") return "quote";
    return "normal";
  }
  function reflectFontFamily(families) {
    const font = firstFontFamily(families);
    if (!font) return;
    const label = font.replace(/^["']|["']$/g, "");
    const known = FONTS.find((f) => f.css.replace(/^["']|["']$/g, "").toLowerCase() === label.toLowerCase());
    const value = known?.css || font;
    for (const id of ["font-family", "fb-font"]) {
      const select = $(id);
      if (!select || document.activeElement === select) continue;
      const imported = select.querySelector("option[data-document-font]");
      if (imported && imported.value !== value) imported.remove();
      if (![...select.options].some((option) => option.value === value)) {
        const option = new Option(known?.label || label, value);
        option.dataset.documentFont = "";
        select.add(option);
      }
      select.value = value;
    }
    window.MGFontPicker?.refresh();
  }
  function formatElement(range) {
    return range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
  }
  // 커서만 있을 때는 문서 기본값이나 인접 글자를 바꾸지 않는다. 첫 입력이 끝날 때 새 글자에만 적용한다.
  let typingFont = null;
  function pendingFont(range) {
    if (!typingFont || !range?.collapsed || doc.settings.readOnly || !editor.contains(range.startContainer)) return null;
    if (proofComposing) return typingFont.style;
    return typingFont.node === range.startContainer && typingFont.offset === range.startOffset ? typingFont.style : null;
  }
  function namedBold(element) {
    const owner = element?.closest('[style*="font-weight"],b,strong,h1,h2,h3,h4,h5,h6');
    const face = owner?.dataset.fontFace;
    if (!face || !/^KoPub.*[ -]Bold$/i.test(face) || owner.style.fontWeight !== "700") return false;
    return firstFontFamily(getComputedStyle(element).fontFamily).replace(/^["']|["']$/g, "") === face;
  }
  function boldState(range) {
    const weight = pendingFont(range)?.weight;
    if (weight) return weight >= 600;
    if (!range || !editor.contains(range.startContainer)) return document.queryCommandState("bold");
    const start = formatElement(range);
    if (namedBold(start)) return false;
    if (range.collapsed) return Number(getComputedStyle(start).fontWeight) >= 600;
    return document.queryCommandState("bold");
  }
  function queueFont(range, patch) {
    if (formatElement(range).closest(".locked,[contenteditable=false]")) return;
    const previous = pendingFont(range);
    if (!previous && history.timer) record();
    const style = { ...previous, ...patch };
    if (style.font && !style.weight && namedBold(formatElement(range))) style.weight = 400;
    typingFont = { node: range.startContainer, offset: range.startOffset, style };
    reflectFormat();
    if ($("fb-size") && style.size) $("fb-size").value = style.size;
    document.dispatchEvent(new CustomEvent("mg:selection"));
  }
  function objectFontSelection() {
    const targets = window.MGObjects?.fontSelection();
    return targets && (targets.cells.length || targets.charts.length) ? targets : null;
  }
  // 표에서 칸을 고른 채(일부 칸이든 표 전체든) 글자 모양을 바꾸면 고른 칸마다 그 안의 글 전체에 같은 일을 한다(한글처럼)
  const CELL_COMMANDS = new Set(["bold", "italic", "underline", "strikeThrough", "superscript", "subscript", "foreColor", "hiliteColor", "backColor"]);
  function pickedCells() {
    const targets = objectFontSelection();
    return targets?.cells.length ? targets.cells.filter(cell => editor.contains(cell)) : null;
  }
  function inPickedCells(run) {
    const all = pickedCells();
    if (!all) return false;
    if (doc.settings.readOnly) { toast("읽기 전용 문서예요.", "warn"); return true; }
    const cells = all.filter(cell => !cell.closest(".locked,[contenteditable=false]"));
    if (!cells.length) { toast("글자 모양을 바꾸려면 개체 보호를 먼저 풀어 주세요.", "warn"); return true; }
    const s = window.getSelection();
    const saved = s.rangeCount && editor.contains(s.getRangeAt(0).startContainer) ? s.getRangeAt(0).cloneRange() : ui.lastRange?.cloneRange();
    const pick = cell => { const r = document.createRange(); r.selectNodeContents(cell); s.removeAllRanges(); s.addRange(r); return r; };
    record();
    editor.focus({ preventScroll: true });
    // 글자 색은 브라우저가 입력 종류 없이 알려 와서, 고르는 동안 칸 고르기가 풀리지 않게 표시해 둔다
    ui.cellFormatting = true;
    try { run(cells, pick); }
    finally {
      ui.cellFormatting = false;
      // 칸 고르기(또는 표 고르기)를 그대로 둔다
      if (saved && editor.contains(saved.startContainer)) { s.removeAllRanges(); s.addRange(saved); ui.lastRange = saved.cloneRange(); }
    }
    commit();
    reflectFormat();
    return true;
  }
  const cellHasText = cell => /\S/.test(cell.textContent) || !!cell.querySelector("img,svg,figure");
  function cellCommand(name, value) {
    return inPickedCells((cells, pick) => {
      const toggle = !/Color$/.test(name);
      const decoration = /^(underline|strikeThrough)$/.test(name);
      const filled = cells.filter(cellHasText);
      // 켜고 끄는 모양은 고른 칸 글이 모두 이미 그 모양일 때만 끈다
      const on = !toggle || !(filled.length
        ? filled.every(cell => { pick(cell); return document.queryCommandState(name); })
        : cells.every(cell => {
          const style = getComputedStyle(window.MGTableKeys.textElement(cell));
          return name === "bold" ? Number(style.fontWeight) >= 600 : name === "italic" && style.fontStyle === "italic";
        }));
      if (decoration) window.MGHwpFit?.clearDecorations();
      for (const cell of filled) {
        const r = pick(cell);
        if (toggle && document.queryCommandState(name) === on) continue;
        if (decoration && !on && window.MGHwpFit?.removeDecoration(r, name === "underline" ? "underline" : "line-through") === true) continue;
        document.execCommand(name, false, value);
      }
      // 빈 칸은 칸에 모양을 걸어 두어 나중에 쓰는 글자가 그 모양을 따른다
      for (const cell of cells) {
        if (filled.includes(cell)) continue;
        // 빈 문단·글자에 남은 별도 지정보다 칸에서 고른 굵기와 기울임이 우선한다.
        for (const el of [cell, ...cell.querySelectorAll("[style],b,strong,i,em")]) {
          if (el.closest(".locked,[contenteditable=false],.inline-note,.mg-chart")) continue;
          if (name === "bold" && (el === cell || el.style.fontWeight || el.matches("b,strong"))) el.style.fontWeight = on ? "700" : "400";
          else if (name === "italic" && (el === cell || el.style.fontStyle || el.matches("i,em"))) el.style.fontStyle = on ? "italic" : "normal";
          else if (name === "foreColor" && (el === cell || el.style.color)) el.style.color = value;
        }
      }
      if (decoration) window.MGHwpFit?.fit();
    });
  }
  // 칸 크기는 칸에 걸고 안쪽 글자의 크기 지정을 걷어 낸다(빈 칸도 같은 크기로 쓰게 된다)
  function cellFontSize(size, delta = 0) {
    return inPickedCells(cells => {
      for (const cell of cells) {
        let v = size;
        if (delta) {
          const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, { acceptNode: n => (/\S/.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) }).nextNode();
          v = parseFloat(getComputedStyle(text?.parentElement || cell).fontSize) * 0.75 + delta;
        }
        v = Math.round(Math.max(6, Math.min(96, Number(v) || 11)) * 100) / 100;
        cell.style.fontSize = `${v}pt`;
        for (const child of cell.querySelectorAll('[style],font[size]')) {
          if (child.closest('.inline-note,[contenteditable="false"],.mg-chart')) continue;
          child.style.removeProperty("font-size");
          if (child.tagName === "FONT") child.removeAttribute("size");
          if (child.getAttribute("style") === "") child.removeAttribute("style");
        }
      }
    });
  }
  function reflectObjectFont(targets = objectFontSelection()) {
    if (!targets) return false;
    const cell = targets.cells[0];
    if (cell) {
      reflectFontFamily(getComputedStyle(window.MGTableKeys.textElement(cell)).fontFamily);
    } else {
      const chart = targets.charts[0];
      const family = window.MGChart.fontFamilyOf(chart);
      reflectFontFamily(family ? cssFamily(family) : getComputedStyle(chart.querySelector("svg text") || chart).fontFamily);
    }
    return true;
  }
  function setObjectFont(targets, value, variant) {
    const font = singleFontFamily(value);
    if (!font || !targets) return;
    if (doc.settings.readOnly) { toast("읽기 전용 문서예요.", "warn"); return; }
    const cells = targets.cells.filter(cell => editor.contains(cell) && !cell.closest(".locked,[contenteditable=false]"));
    const charts = targets.charts.filter(chart => editor.contains(chart) && !chart.closest(".locked"));
    if (!cells.length && !charts.length) { toast("글꼴을 바꾸려면 개체 보호를 먼저 풀어 주세요.", "warn"); return; }
    record();
    let edited = window.MGObjects.setCellFont(cells, font, variant);
    const family = font.replace(/^["']|["']$/g, "");
    for (const chart of charts) if (window.MGChart.applyFontFamily(chart, family)) edited = true;
    if (edited) commit();
    reflectFontFamily(font);
  }
  function paintFont(element, { font, size, weight, face }) {
    if (font) element.style.fontFamily = font;
    if (size) element.style.fontSize = size + "pt";
    if (weight) element.style.fontWeight = weight;
    if (face) element.dataset.fontFace = face;
    else if (font || weight) delete element.dataset.fontFace;
  }
  function paintBlankFont(block, style) {
    if (style.font && !style.weight && namedBold(block)) style = { ...style, weight: 400 };
    paintFont(block, style);
    if (style.font) delete block.dataset.hwpChar;
    // 한글 문서의 빈 줄에는 <br>을 여러 단계 감싼 글자 모양이 남아 있을 수 있다.
    for (const child of block.querySelectorAll("[style],font,b,strong,[data-font-face],[data-hwp-char]")) {
      if (style.font) {
        child.style.removeProperty("font-family");
        child.removeAttribute("face");
        delete child.dataset.hwpChar;
      }
      if (style.weight) {
        if (child.matches("b,strong")) child.style.fontWeight = "inherit";
        else child.style.removeProperty("font-weight");
      }
      if (style.font || style.weight) delete child.dataset.fontFace;
      if (style.size) {
        child.style.removeProperty("font-size");
        child.removeAttribute("size");
      }
      if (child.getAttribute("style") === "") child.removeAttribute("style");
    }
  }
  function paintFontRun(node, from, to, style) {
    // Bold라는 글꼴 파일 자체의 700은 새 글꼴에 붙일 진하게 속성이 아니다.
    if (style.font && !style.weight && namedBold(node.parentElement)) style = { ...style, weight: 400 };
    if (to < node.length) node.splitText(to);
    const text = from ? node.splitText(from) : node;
    // 한글 언어별 글꼴·여러 글자 모양은 바깥에 보존한다. 이미 나눈 단일 꾸밈은 재사용한다.
    let span = text.parentElement;
    if (!span.matches("span:not([data-hwp-char]):not([class])") || span.childNodes.length !== 1) {
      span = document.createElement("span");
      text.replaceWith(span);
      span.append(text);
    }
    paintFont(span, style);
    return text;
  }
  function formatText(range, style) {
    // 첫 커서를 놓기 전에 도구를 고르면 편집기 자체에 커서가 잡힐 수 있다.
    const empty = editor.children.length === 1 && editor.firstElementChild.matches("p") && blankParagraph(editor.firstElementChild);
    if (range.collapsed && range.startContainer === editor && empty) {
      range.setStart(editor.firstElementChild, 0);
      range.collapse(true);
      selectRange(range);
    }
    const whole = empty || coversDocument(range);
    const root = range.commonAncestorContainer;
    const eligible = element => !element.closest("[contenteditable=false],.inline-note,.mg-temp,.mg-ai-draft,.mg-ai-imgwait,.locked,.trk-del");
    const parts = [], blanks = [];
    const block = blankSizeBlock(range);
    if (range.collapsed || block) {
      if (!block) { queueFont(range, style); return; }
      if (eligible(block)) blanks.push(block);
    } else {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode(); node; node = walker.nextNode()) {
        if (!eligible(node.parentElement) || !range.intersectsNode(node)) continue;
        const from = range.startContainer === node ? range.startOffset : 0;
        const to = range.endContainer === node ? range.endOffset : node.length;
        if (from < to) parts.push({node, from, to});
      }
      if (root.nodeType === Node.ELEMENT_NODE) {
        for (const block of [root, ...root.querySelectorAll(HISTORY_BLOCKS)]) {
          if (block.matches(HISTORY_BLOCKS) && eligible(block) && range.intersectsNode(block) && blankParagraph(block)) blanks.push(block);
        }
      }
    }
    if (!parts.length && !blanks.length) return;
    typingFont = null;
    record();
    if (whole && style.font) {
      doc.settings.font = style.font;
      if (style.weight) doc.settings.fontWeight = style.weight;
      delete doc.settings.hwpDefaultChar;
      renderPage();
    }
    const original = range.cloneRange();
    const leading = blanks[0] && parts[0] && (blanks[0].compareDocumentPosition(parts[0].node) & Node.DOCUMENT_POSITION_FOLLOWING);
    const trailing = blanks.length && parts.length && (blanks.at(-1).compareDocumentPosition(parts.at(-1).node) & Node.DOCUMENT_POSITION_PRECEDING);
    for (const block of blanks) paintBlankFont(block, style);
    const formatted = parts.map(({node, from, to}) => paintFontRun(node, from, to, style));
    if (formatted.length) {
      if (!leading) original.setStart(formatted[0], 0);
      if (!trailing) original.setEnd(formatted.at(-1), formatted.at(-1).length);
      selectRange(original);
    }
    rememberRange();
    commit();
    reflectFormat();
  }
  function applyFontChoice(value, variant = null) {
    const family = variant?.family;
    const font = singleFontFamily(family ? cssFamily(family) : value);
    if (!font || doc.settings.readOnly) return;
    if (variant && !variant.face) variant = { ...variant, face: font.replace(/^['"]|['"]$/g, "") };
    rememberFont(font);
    const targets = objectFontSelection();
    if (targets) { setObjectFont(targets, font, variant); return; }
    if (!variant && window.MGNotes?.execFormat("fontName", font)) { reflectFormat(); return; }
    const style = variant ? { font, weight: variant.weight, face: variant.face } : { font, face: null };
    if (variant && window.MGNotes?.formatSelection(el => paintFont(el, style))) { reflectFormat(); return; }
    formatText(restoreRange(), style);
  }
  function reflectStyleName(block) {
    const id = styleOf(block);
    $("style-name").dataset.styleId = id;
    $("style-name").textContent = documentStyles.get(id)?.label || STYLES.find(style => style.id === id)?.label || "바탕글";
    if ($("fb-style") && document.activeElement !== $("fb-style")) $("fb-style").value = id;
  }
  function reflectFormat() {
    const note = window.MGNotes?.selection();
    const r = note?.range || activeRange() || ui.lastRange;
    if (!r) return;
    const at = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const pending = note ? null : pendingFont(r);
    const block = note ? at.closest("p,div") : getBlock(r.startContainer);
    reflectStyleName(at.closest(".doc-style-han-12") || block);
    for (const [cmd, act] of [["bold", "bold"], ["italic", "italic"], ["underline", "underline"], ["strikeThrough", "strike"]]) {
      const on = cmd === "bold" && !note ? boldState(r) : document.queryCommandState(cmd);
      for (const b of document.querySelectorAll(`[data-action="${act}"]`)) b.setAttribute("aria-pressed", on);
      if (note) document.querySelector(`[data-fb="${act}"]`)?.setAttribute("aria-pressed", on);
    }
    for (const [cmd, act] of [["justifyLeft", "align-left"], ["justifyCenter", "align-center"], ["justifyRight", "align-right"], ["justifyFull", "align-justify"]]) {
      $("page-format").querySelector(`[data-action="${act}"]`)?.setAttribute("aria-pressed", document.queryCommandState(cmd));
    }
    const ul = document.queryCommandState("insertUnorderedList"), ol = document.queryCommandState("insertOrderedList");
    $("page-format").querySelector('[data-action="unordered"]').setAttribute("aria-pressed", ul);
    $("page-format").querySelector('[data-action="ordered"]').setAttribute("aria-pressed", ol);
    $("page-format").querySelector('[data-action="list-none"]').setAttribute("aria-pressed", !ul && !ol);
    const el = formatElement(r);
    if (el && (note || editor.contains(el))) {
      const cs = getComputedStyle(el);
      const pt = pending?.size ?? Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
      if (document.activeElement !== $("font-size")) $("font-size").value = pt;
      if (note && $("fb-size") && document.activeElement !== $("fb-size")) $("fb-size").value = pt;
      if (note || !reflectObjectFont()) reflectFontFamily(pending?.font || cs.fontFamily);
      window.MGSpacing.reflect(block || note?.host);
    }
  }
  function reflectDocumentPanel() {
    const s = doc.settings;
    for (const b of document.querySelectorAll('[data-action="portrait"],[data-action="landscape"]')) b.setAttribute("aria-pressed", b.dataset.action === s.orientation);
    for (const b of document.querySelectorAll("[data-columns]")) b.setAttribute("aria-pressed", Number(b.dataset.columns) === s.columns);
    $("header-text").value = s.headerText;
    $("footer-text").value = s.footerText;
    for (const kind of ["header", "footer"]) {
      const input = $(`${kind}-text`);
      input.readOnly = !!s.pageAreas?.[kind];
      input.title = input.readOnly ? "쪽 탭에서 머리말 또는 꼬리말의 서식과 홀짝 설정을 편집하세요." : "";
    }
    $("page-numbers").checked = s.pageNumbers;
    const size = pageSize();
    $("margin-presets").innerHTML = MARGIN_PRESETS.map((p) => `<button type="button" class="margin-preset" data-margin="${p.id}" aria-pressed="${matchesMarginPreset(p, s.margins)}" aria-label="${esc(p.name + (p.headerFooter ? " (머리말·꼬리말 포함)" : ""))}">${marginPreview(p.v, size)}<span>${p.name}${p.headerFooter ? "<small>머리말·꼬리말 포함</small>" : ""}</span></button>`).join("");
    const fields = $("margin-fields");
    if (!fields.childElementCount) {
      fields.innerHTML = Object.entries(MARGIN_LABELS).map(([k, l]) => `<div class="row"><span class="row-title">${l}</span><div class="stepper"><button type="button" data-margin-step="${k}:-1"><span data-icon="minus"></span></button><input type="number" data-margin-field="${k}" min="0" max="80" step="1"><span class="unit">mm</span><button type="button" data-margin-step="${k}:1"><span data-icon="plus"></span></button></div></div>`).join("");
      addIcons(fields);
    }
    for (const input of fields.querySelectorAll("[data-margin-field]")) if (document.activeElement !== input) input.value = s.margins[input.dataset.marginField];
  }
  function setMargin(key, value) {
    const s = doc.settings;
    const v = Math.max(0, Math.min(80, Math.round(Number(value) * 10) / 10));
    if (!Number.isFinite(v)) return;
    const next = { ...s.margins, [key]: v };
    const { w, h } = pageSize();
    if (next.left + next.right > w - 30 || next.top + next.bottom + next.header + next.footer > h - 30) { toast("본문이 들어갈 자리가 너무 좁아져요.", "warn"); reflectDocumentPanel(); return; }
    s.margins = next;
    renderPage();
    changed();
  }

  // ---------------------------------------------------------------- 문단 스타일·글자
  const paragraphNodes = "p,h1,h2,h3,h4,h5,h6,blockquote,li,div:not(#editor)";
  const blockBoundary = paragraphNodes + ",table,ul,ol,hr,figure";
  const hanProperties = ["word-break", "font-family", "font-size", "line-height", "color", "letter-spacing", "text-align", "text-align-last",
    "text-indent", "margin-top", "margin-bottom", "margin-left", "margin-right"];
  // 한글 스타일의 빈 문단에서 모양만 복사한다. 문서의 본문·책갈피·개체 정보는 복사하지 않는다.
  function applyTemplate(block, han, html) {
    const template = document.createElement("template");
    template.innerHTML = sanitize(html);
    const sample = template.content.firstElementChild;
    if (!sample?.matches("p") || !blankParagraph(sample)) return false;
    block.classList.remove(...[...block.classList].filter(c => /^doc-style-han-\d+$/.test(c)));
    block.classList.add("doc-style-han-" + han);
    if (!block.dataset.hwpCaption) block.classList.toggle("caption", han === 21);
    block.style.cssText = sample.style.cssText;
    for (const key of ["hwpLine", "hwpKeepNext", "hwpChar", "fontFace", "tocStyle", "tocOutline"]) {
      if (sample.dataset[key] != null) block.dataset[key] = sample.dataset[key];
      else delete block.dataset[key];
    }
    return true;
  }
  function styleParagraph(n, st) {
    const oldHan = [...n.classList].filter(c => /^doc-style-han-\d+$/.test(c));
    delete n.dataset.hwpLine;
    delete n.dataset.hwpKeepNext;
    n.style.removeProperty("--hwp-line-pt");
    n.classList.remove("hwp-overflow-blank");
    n.classList.remove(...STYLE_CLASSES, ...oldHan);
    if (st.cls) n.classList.add(st.cls);
    if (st.id !== "caption") {
      n.classList.remove("doc-style-object-caption");
      n.removeAttribute("data-hwp-caption");
    }
    if (!n.className) n.removeAttribute("class");
    if (oldHan.length || st.han != null) {
      delete n.dataset.tocOutline;
      delete n.dataset.tocStyle;
      for (const prop of hanProperties) n.style.removeProperty(prop);
      if (!n.style.length) n.removeAttribute("style");
    }
    if (st.han == null) return;
    // 복사한 글 및 한글에서 온 글자 단위의 글꼴·크기는 문단보다 우선한다. 명시적 강조와 주석은 보존한다.
    plainBodyFont(n);
    for (const el of n.querySelectorAll("span[style],font,span.doc-style-han-12")) {
      if (el.closest('[contenteditable="false"],.inline-note,[data-note-html],.inline-shape,.inline-chart,.mg-eq,sup,sub')) continue;
      el.classList.remove("doc-style-han-12");
      for (const prop of ["font-size","line-height","letter-spacing","color"]) el.style.removeProperty(prop);
      if (el.tagName === "FONT") { el.removeAttribute("size"); el.removeAttribute("color"); }
      if (!el.style.length) el.removeAttribute("style");
    }
    if (st.template && applyTemplate(n, st.han, st.template)) return;
    if (st.id === "caption") n.classList.add("caption");
    if (st.outline) n.dataset.tocOutline = n.dataset.tocStyle = String(st.outline);
    const pt = value => (value || 0) + "pt";
    Object.assign(n.style, {
      fontFamily: st.id === "body" ? (doc.settings.font || defaultFont) : st.sans ? "함초롬돋움" : "함초롬바탕",
      fontSize: pt(st.size), lineHeight: String(st.leading / 100), color: st.id === "tocTitle" ? "#2E74B5" : "#000000",
      wordBreak: st.sans ? "keep-all" : "normal", letterSpacing: st.spacing || "",
      textAlign: st.align || "justify", textIndent: pt(-st.hanging), marginLeft: pt(st.hanging || st.left),
      marginRight: "0pt", marginTop: pt(st.before), marginBottom: pt(st.after)
    });
  }
  // 셀에 바로 입력한 글에는 문단 요소가 없다. 표와 다른 셀을 그대로 두고 연속한 인라인 내용만 감싼다.
  function wrapCellText(cell) {
    let p;
    for (const child of [...cell.childNodes]) {
      if (child.matches?.(blockBoundary)) { p = null; continue; }
      if (!p && child.nodeType === 3 && !child.data.trim() && cell.querySelector(blockBoundary)) continue;
      if (!p) { p = document.createElement("p"); child.before(p); }
      p.append(child);
    }
    if (!cell.hasChildNodes()) cell.appendChild(document.createElement("p")).append(document.createElement("br"));
  }
  function changeParagraph(block, st) {
    let n = block;
    if (n.localName !== st.tag && n.localName !== "li") {
      n = document.createElement(st.tag);
      for (const attr of block.attributes) n.setAttribute(attr.name, attr.value);
      n.append(...block.childNodes);
      block.replaceWith(n);
    }
    styleParagraph(n, st);
    return n;
  }
  function pageNumberStyle() {
    const apply = el => {
      el.classList.add("doc-style-han-12");
      Object.assign(el.style, { fontFamily: "함초롬돋움", fontSize: "10pt", color: "#000000" });
    };
    if (window.MGNotes?.formatSelection(apply)) return;
    const cells = pickedCells(), r = cells ? null : restoreRange();
    if (r?.collapsed) {
      toast("쪽 번호 모양을 적용할 글자를 먼저 선택해 주세요.");
      reflectFormat(); return;
    }
    const parts = [];
    for (const root of cells || [editor]) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode()); ) {
        if (node.parentElement.closest('[contenteditable="false"],.locked,.mg-temp') || r && !r.intersectsNode(node)) continue;
        const from = r?.startContainer === node ? r.startOffset : 0, to = r?.endContainer === node ? r.endOffset : node.length;
        if (from < to) parts.push({node, from, to});
      }
    }
    if (!parts.length) return;
    record();
    const texts = parts.map(({node,from,to}) => {
      if (to < node.length) node.splitText(to);
      const text = from ? node.splitText(from) : node;
      const span = document.createElement("span");
      apply(span); text.replaceWith(span); span.append(text);
      return text;
    });
    if (r) {
      r.setStart(texts[0], 0); r.setEnd(texts.at(-1), texts.at(-1).length); selectRange(r);
    }
    commit(); reflectFormat();
  }
  function applyStyle(id) {
    typingFont = null;
    const st = documentStyles.get(id) || STYLES.find(s => s.id === id);
    if (!st || doc.settings.readOnly) return;
    if (st.character) { pageNumberStyle(); return; }
    if (window.MGNotes?.formatParagraphs(block => styleParagraph(block, st))) { reflectFormat(); return; }
    const leaves = root => [...root.querySelectorAll(paragraphNodes)].filter(n =>
      !n.querySelector(blockBoundary) && !n.closest('[contenteditable="false"],.locked,.mg-temp,.inline-note'));
    if (inPickedCells(cells => {
      for (const cell of cells) {
        wrapCellText(cell);
        for (const block of leaves(cell)) if (block.closest("td,th") === cell) changeParagraph(block, st);
      }
    })) return;
    const r = restoreRange();
    const start = r.startContainer, end = r.endContainer, from = r.startOffset, to = r.endOffset;
    const first = getBlock(start), last = getBlock(end);
    if (first?.closest('.locked,[contenteditable="false"]')) return;
    record();
    // 노드를 옮기면 브라우저가 Range를 셀 앞으로 접는다. 텍스트 노드와 양 끝 위치를 기억한다.
    const cell = first?.matches("td,th") ? first : null;
    if (cell) {
      wrapCellText(cell);
      if (start !== cell && end !== cell) { r.setStart(start, from); r.setEnd(end, to); }
      else if (r.collapsed && cell.firstElementChild?.matches("p")) {
        r.setStart(cell.firstElementChild,0); r.collapse(true);
      }
    }
    const inRange = n => {
      if (r.collapsed) return n.contains(r.startContainer);
      if (!r.intersectsNode(n)) return false;
      // 선택 영역의 끝이 다음 문단 맨 앞이면 해당 문단은 그대로 둔다.
      if (last === n && !n.contains(start) && !to) {
        const pre = document.createRange(); pre.selectNodeContents(n); pre.setEnd(end, to);
        if (!pre.toString() && !pre.cloneContents().querySelector("br,img,svg")) return false;
      }
      return true;
    };
    let blocks = leaves(editor).filter(inRange);
    if (!blocks.length && r.startContainer === editor && r.collapsed && !editor.children.length) {
      const p = document.createElement("p");
      p.append(...editor.childNodes); if (!p.hasChildNodes()) p.append(document.createElement("br"));
      editor.append(p); r.setStart(p, 0); r.collapse(true); blocks = [p];
    }
    if (!blocks.length) return;
    const replacements = new Map();
    const a = r.startContainer, i = r.startOffset, b = r.endContainer, j = r.endOffset;
    for (const n of blocks) replacements.set(n, changeParagraph(n, st));
    r.setStart(replacements.get(a) || a, i);
    r.setEnd(replacements.get(b) || b, j);
    selectRange(r); rememberRange(); commit(); reflectFormat();
  }
  // 2.6.31: '본문'을 고르면 그 문단 글자에 따로 준 글꼴(붙여 넣은 Medium 등)을 지워 문서 기본 글꼴(KoPub 바탕 Light)로 돌린다.
  // 2.6.30까지는 문단 모양만 바꾸고 글꼴은 남겨 '본문'을 골라도 Medium 그대로였다. 진하게·크기·색은 그대로 둔다.
  function plainBodyFont(block) {
    for (const el of [block, ...block.querySelectorAll("[style],font[face],[data-font-face],[data-hwp-char]")]) {
      if (el.closest('[contenteditable="false"],.inline-note,[data-note-html]') && el !== block) continue;
      el.style.removeProperty("font-family");
      const weight = el.style.fontWeight;
      if (weight && weight !== "bold" && weight !== "bolder" && !(Number(weight) >= 600)) el.style.removeProperty("font-weight");
      if (!el.getAttribute("style")) el.removeAttribute("style");
      if (el.tagName === "FONT") el.removeAttribute("face");
      delete el.dataset.fontFace;
      delete el.dataset.hwpChar;
    }
  }
  // 문서 글 전체를 고른 상태인가(앞뒤에 빈칸만 남음)
  function coversDocument(range) {
    if (!range || range.collapsed || !editor.contains(range.commonAncestorContainer)) return false;
    // 앞뒤에 고르지 않은 빈 문단이 남으면 그 줄의 기본 글꼴까지 바꾸지 않는다.
    if (editor.firstElementChild && (!range.intersectsNode(editor.firstElementChild) || !range.intersectsNode(editor.lastElementChild))) return false;
    const before = document.createRange(), after = document.createRange();
    before.setStart(editor, 0); before.setEnd(range.startContainer, range.startOffset);
    after.setStart(range.endContainer, range.endOffset); after.setEnd(editor, editor.childNodes.length);
    return !before.toString().trim() && !after.toString().trim() && !!range.toString().trim();
  }
  function blankParagraph(block) {
    // A paragraph containing a picture, note, field, or nested block is not an empty line.
    return !block.textContent.trim() && !block.querySelector(':not(br,span,b,i,u,s,strong,em,font,mark,sub,sup),[contenteditable="false"]');
  }
  function blankSizeBlock(range) {
    const block = getBlock(range.startContainer);
    if (!block || !block.contains(range.endContainer) || !blankParagraph(block)) return null;
    return range.collapsed || range.toString() === block.textContent ? block : null;
  }
  function stepFontSize(delta) {
    if (!window.MGNotes?.selection() && cellFontSize(null, delta)) return;
    const range = window.MGNotes?.selection()?.range || activeRange() || ui.lastRange;
    const element = range && formatElement(range);
    const pt = pendingFont(range)?.size ?? (element?.isConnected ? parseFloat(getComputedStyle(element).fontSize) * 0.75 : Number($("font-size").value));
    setFontSize(Math.round(pt * 100) / 100 + delta);
  }
  function setFontSize(size) {
    if (doc.settings.readOnly) return;
    const v = Math.max(6, Math.min(96, Number(size) || 11));
    if (window.MGNotes?.formatSelection((n) => { n.style.fontSize = `${v}pt`; })) { reflectFormat(); return; }
    if (cellFontSize(v)) return;
    formatText(restoreRange(), { size: v });
    if ($("fb-size")) $("fb-size").value = v;
  }
  function setLineHeight(value) {
    if (doc.settings.readOnly || !(Number(value)>0)) return;
    const apply = b => window.MGSpacing.apply(b,"percent",Number(value)*100);
    if (window.MGNotes?.formatParagraphs(apply)) { reflectFormat(); return; }
    const r = restoreRange();
    const blocks = [...editor.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,blockquote")].filter(b => r.collapsed ? b === getBlock(r.startContainer) : r.intersectsNode(b));
    if (!blocks.length && getBlock(r.startContainer)) blocks.push(getBlock(r.startContainer));
    record();
    blocks.forEach(apply);
    commit();
    reflectFormat();
  }
  let markColor = "#ffe066";
  function markState() {
    const note = window.MGNotes?.selection();
    const selected = note?.range || activeRange() || ui.lastRange;
    const host = note?.host || editor;
    const range = selected && host.contains(selected.startContainer) && host.contains(selected.endContainer) ? selected : null;
    const colors = new Set();
    const inlineColor = (node) => {
      let element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
      while (element && element !== editor && element !== note?.host) {
        if (!element.matches("span,mark,font,b,strong,i,em,u,s,strike,a,sub,sup")) break;
        const value = getComputedStyle(element).backgroundColor;
        if (!element.classList.contains("doc-style-comment-anchor") && value && value !== "transparent" && value !== "rgba(0, 0, 0, 0)") return value;
        element = element.parentElement;
      }
      return null;
    };
    if (range) {
      if (range.collapsed) colors.add(inlineColor(range.startContainer));
      else {
        const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
        let node = range.commonAncestorContainer.nodeType === Node.TEXT_NODE ? range.commonAncestorContainer : walker.nextNode();
        while (node) {
          if (node.length && range.intersectsNode(node) && !(node === range.startContainer && range.startOffset === node.length) && !(node === range.endContainer && !range.endOffset)) colors.add(inlineColor(node));
          node = walker.nextNode();
        }
      }
    }
    if (colors.size === 1 && !colors.has(null)) markColor = colors.values().next().value;
    return { color: markColor, active: colors.size > 1 ? "mixed" : colors.size === 1 && !colors.has(null) };
  }
  function reflectMark() {
    const state = markState();
    const rgb = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\)$/.exec(state.color || "");
    const code = rgb ? "#" + rgb.slice(1).map((value) => Number(value).toString(16).padStart(2, "0")).join("") : state.color;
    const names = { "#ffe066": "노랑", "#fff3a3": "연노랑", "#c9f2c7": "연두", "#cfe6ff": "하늘색", "#ffd9e8": "분홍", "#e9dcff": "보라", "#ffd6a5": "주황" };
    const label = `형광펜 (${state.active === "mixed" ? "여러 색 선택 · " : ""}${code ? `현재 색 ${names[code.toLowerCase()] || "사용자 지정"} ${code}` : "색 없음"})`;
    for (const button of document.querySelectorAll("[data-mark-control]")) {
      button.title = label;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", state.active);
    }
    for (const swatch of document.querySelectorAll("[data-mark-swatch]")) {
      swatch.style.background = state.color || "transparent";
      swatch.classList.toggle("no-color", !state.color);
    }
    return state;
  }
  function setMark(color) {
    markColor = color && color !== "transparent" ? color : null;
    if (window.MGNotes?.execFormat("hiliteColor", markColor || "transparent")) { reflectMark(); return; }
    if (!markColor) {
      exec("hiliteColor", "transparent");
      for (const s of editor.querySelectorAll("span[style*='background-color: transparent']")) s.style.removeProperty("background-color");
    } else exec("hiliteColor", markColor);
    reflectMark();
  }

  // ---------------------------------------------------------------- 패널
  function setInspector(page) {
    if (page === "ai" && host.platform === "android" && host.ai?.supported !== true) {
      toast("Android에서는 아직 AI 연결을 지원하지 않습니다.", "warn");
      return;
    }
    ui.inspector = page;
    workspace.classList.toggle("with-inspector", !!page);
    workspace.classList.toggle("with-ai-assistant", page === "ai");
    for (const b of document.querySelectorAll("[data-toggle]")) {
      if (b.dataset.toggle === "sidebar") continue;
      b.setAttribute("aria-pressed", b.dataset.toggle === page);
    }
    if (page) {
      for (const p of document.querySelectorAll(".insp-page")) p.classList.toggle("active", p.dataset.page === page);
      setSeg($("insp-seg"), (b) => b.dataset.page === page);
      if (page === "document") { reflectDocumentPanel(); refreshDocument(); }
      if (page === "format") reflectFormat();
      if (page === "ai") {
        if (!ai.scopeChosen) setScope(contextFor("selection").text ? "selection" : "document", false);
        renderAIHead(); renderAIHome(); setSeg($("scope-seg"), (b) => b.dataset.scope === ai.scope); updateScopeNote();
      }
    }
    setTimeout(() => { autoFit(); placeSelbar(); refreshDocument(); }, 460);
  }
  function togglePanel(page) { setInspector(ui.inspector === page ? null : page); }
  function setSidebar(on) {
    ui.sidebar = on;
    workspace.classList.toggle("with-sidebar", on);
    document.querySelectorAll('[data-toggle="sidebar"]').forEach((b) => b.setAttribute("aria-pressed", on));
    if (on) drawOutline();
    setTimeout(() => { autoFit(); placeSelbar(); }, 460);
  }
  function setSeg(seg, isOn) {
    const all = [...seg.querySelectorAll("button")];
    const buttons = all.filter((button) => getComputedStyle(button).display !== "none");
    const i = Math.max(0, buttons.findIndex(isOn));
    const attribute = seg.getAttribute("role") === "radiogroup" ? "aria-checked" : "aria-selected";
    all.forEach((button) => button.setAttribute(attribute, button === buttons[i]));
    const thumb = seg.querySelector(".seg-thumb");
    if (!thumb) return;
    const width = Math.max(0, seg.clientWidth - 4) / Math.max(1, buttons.length);
    thumb.style.width = `${width}px`;
    thumb.style.transform = `translateX(${i * width}px)`;
  }

  // ---------------------------------------------------------------- 떠 있는 메뉴
  let popAnchor = null;
  let popOrigin = null;
  let styleMenuFromEditor = false;
  function marginPreview(margins, { w, h }) {
    const scale = Math.min(44 / w, 56 / h);
    const width = w * scale, height = h * scale;
    const x = (52 - width) / 2, y = (66 - height) / 2;
    const left = x + margins.left * scale, right = x + width - margins.right * scale;
    const top = y + margins.top * scale, bottom = y + height - margins.bottom * scale;
    const bodyTop = top + margins.header * scale, bodyBottom = bottom - margins.footer * scale;
    return `<svg class="margin-preview" viewBox="0 0 52 66" aria-hidden="true" focusable="false">
      <rect class="mp-sheet" x="${x}" y="${y}" width="${width}" height="${height}" rx="2.5"/>
      <rect class="mp-body" x="${left}" y="${bodyTop}" width="${right - left}" height="${bodyBottom - bodyTop}"/>
      <path class="mp-guide" d="M${left} ${y}V${y + height}M${right} ${y}V${y + height}M${x} ${top}H${x + width}M${x} ${bottom}H${x + width}"/>
      ${margins.header ? `<rect class="mp-band" x="${left}" y="${top}" width="${right - left}" height="${bodyTop - top}"/>` : ""}
      ${margins.footer ? `<rect class="mp-band" x="${left}" y="${bodyBottom}" width="${right - left}" height="${bottom - bodyBottom}"/>` : ""}
    </svg>`;
  }
  function focusMenuItem(item) {
    for (const button of popover.querySelectorAll("[data-pm]")) button.tabIndex = button === item ? 0 : -1;
    item.focus({ preventScroll: true });
    item.scrollIntoView({ block: "nearest" });
  }
  function showMarginMenu(anchor, onApply, onCustom) {
    if (popAnchor === anchor && popover.classList.contains("margin-menu")) { hidePopover(); return; }
    const size = pageSize();
    const items = MARGIN_PRESETS.map((preset, index) => {
      const checked = matchesMarginPreset(preset, doc.settings.margins);
      const details = Object.entries(MARGIN_LABELS).map(([key, label]) => `<span class="mm-value"><span>${label}</span><b>${preset.v[key].toFixed(2)} mm</b></span>`).join("");
      return {
        html: `<button type="button" class="pm-item mm-option" data-pm="${index}" role="menuitemradio" aria-checked="${checked}" tabindex="-1">
          ${marginPreview(preset.v, size)}<span class="mm-info"><span class="mm-name"><strong>${preset.name}</strong>${preset.headerFooter ? "<small>머리말·꼬리말 포함</small>" : ""}${checked ? `<span class="mm-check" aria-hidden="true">${icon("check")}</span>` : ""}</span><span class="mm-values">${details}</span></span>
        </button>`,
        run: () => onApply(preset.v),
      };
    });
    items.push({ html: `<button type="button" class="pm-item mm-custom" data-pm="${items.length}" role="menuitem" tabindex="-1">${icon("paperSize")}<span>쪽 여백 직접 설정…</span></button>`, run: onCustom });
    showMenu(anchor, items, { className: "margin-menu", title: "쪽 여백" });
    anchor.setAttribute("aria-expanded", "true");
    popover.setAttribute("role", "menu");
    popover.setAttribute("aria-label", "쪽 여백");
    focusMenuItem(popover.querySelector('[aria-checked="true"]') || popover.querySelector("[data-pm]"));
  }
  function showStyleMenu(anchor, fromEditor = false) {
    if (doc.settings.readOnly) return;
    if (!popover.hidden && popover.classList.contains("style-menu") && (fromEditor || popAnchor === anchor)) {
      closeStyleMenu();
      return;
    }
    rememberRange();
    const range = activeRange() || ui.lastRange;
    const selectedStyle = styleOf(range && (formatElement(range).closest(".doc-style-han-12") || getBlock(range.startContainer)));
    const previews = {
      title: "font-size:17px;font-weight:800", subtitle: "color:#6e6e73", h1: "font-size:15px;font-weight:750",
      h2: "font-weight:700", h3: "font-weight:650", kicker: "font-size:11.5px;font-weight:700;color:#0071e3",
      quote: "color:#6e6e73;padding-left:8px;border-left:2px solid #d2d2d7",
    };
    const items = [...STYLES, ...documentStyles.values()].map((style) => ({
      label: style.label, cls: "pm-style", checked: selectedStyle === style.id,
      style: previews[style.id] || "", run: () => applyStyle(style.id),
      key: style.character ? "글자" : style.template ? "이 문서" : style.han != null ? style.size + "pt · " + style.leading + "%" : "",
    }));
    const at = fromEditor ? ($("fb-style")?.getBoundingClientRect().width ? $("fb-style") : canvas).getBoundingClientRect() : null;
    showMenu(anchor, items, { className: "style-menu", title: "스타일", at });
    styleMenuFromEditor = fromEditor;
    if (anchor !== document.body) anchor.setAttribute("aria-expanded", "true");
    popover.setAttribute("role", "menu");
    popover.setAttribute("aria-label", "스타일");
    const options = [...popover.querySelectorAll("[data-pm]")];
    options.forEach((option, i) => {
      option.setAttribute("role", "menuitemradio");
      option.setAttribute("aria-checked", items[i].checked);
    });
    focusMenuItem(options.find((option) => option.getAttribute("aria-checked") === "true") || options[0]);
  }
  function closeStyleMenu() {
    const returnToEditor = styleMenuFromEditor;
    const anchor = popAnchor;
    hidePopover();
    if (returnToEditor) restoreRange();
    else anchor?.focus({ preventScroll: true });
  }
  function showMenu(anchor, items, { className = "", title = null, at = null } = {}) {
    const viewport = captureViewport();
    const origin = !popover.hidden && popOrigin ? popOrigin : captureFocusOrigin();
    hidePopover({ restoreFocus: false });
    popOrigin = origin;
    popover.className = `popover ${className}`;
    popover.innerHTML = (title ? `<div class="pm-title">${esc(title)}</div>` : "") + items.map((it, i) => {
      if (it === "-") return '<div class="pm-sep"></div>';
      if (it.html) return it.html;
      return `<button type="button" class="pm-item${it.cls ? ` ${it.cls}` : ""}" data-pm="${i}"${it.disabled ? " disabled" : ""}${it.style ? ` style="${esc(it.style)}"` : ""}>${it.icon ? icon(it.icon) : it.brand ? brand(it.brand) : ""}<span>${esc(it.label)}</span>${it.key ? `<span class="pm-key">${esc(shortcutLabel(it.key))}</span>` : ""}${it.checked ? `<span class="pm-check">${icon("check")}</span>` : ""}</button>`;
    }).join("");
    popover.hidden = false;
    popover.scrollTop = 0;
    popAnchor = anchor;
    popover._items = items;
    const rect = at || anchor.getBoundingClientRect();
    const x = Math.min(Math.max(8, rect.left), window.innerWidth - popover.offsetWidth - 8);
    let y = rect.bottom + 6;
    if (y + popover.offsetHeight > window.innerHeight - 8) y = Math.max(8, rect.top - popover.offsetHeight - 6);
    popover.style.left = `${x}px`;
    popover.style.top = `${y}px`;
    popover.style.transformOrigin = `${Math.min(rect.left + rect.width / 2 - x, popover.offsetWidth)}px ${y > rect.top ? "0" : "100%"}`;
    restoreViewport(viewport);
  }
  function hidePopover({ restoreFocus = true } = {}) {
    const viewport = captureViewport();
    const origin = popOrigin;
    if (popAnchor !== document.body) popAnchor?.setAttribute("aria-expanded", "false");
    popover.onkeydown = null;
    popover.removeAttribute("role");
    popover.removeAttribute("aria-label");
    if (popover.classList.contains("margin-menu") || popover.classList.contains("style-menu")) {
      if (popAnchor !== document.body) popAnchor?.setAttribute("aria-expanded", "false");
      popover.removeAttribute("role");
      popover.removeAttribute("aria-label");
    }
    popover.hidden = true;
    popAnchor = null;
    styleMenuFromEditor = false;
    popover._items = null;
    popOrigin = null;
    if (restoreFocus) restoreFocusOrigin(origin, viewport);
  }
  popover.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pm]");
    if (!b || b.disabled) return;
    const it = popover._items?.[Number(b.dataset.pm)];
    if (popover.classList.contains("margin-menu")) popAnchor?.focus({ preventScroll: true });
    hidePopover();
    if (it?.run) Promise.resolve().then(it.run).catch(report);
  });
  popover.addEventListener("keydown", (e) => {
    const styleMenu = popover.classList.contains("style-menu");
    if (!styleMenu && !popover.classList.contains("margin-menu")) return;
    if (e.key === "Escape" || e.key === "Tab") {
      if (styleMenu) closeStyleMenu();
      else {
        popAnchor?.focus({ preventScroll: true });
        hidePopover();
      }
      if (e.key === "Escape") e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const options = [...popover.querySelectorAll("[data-pm]")];
    const current = options.indexOf(document.activeElement);
    const last = options.length - 1;
    const next = e.key === "Home" ? 0 : e.key === "End" ? last : (current + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    e.preventDefault();
    e.stopPropagation();
    focusMenuItem(options[next]);
  });
  popover.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });

  // ---------------------------------------------------------------- 시트
  let sheetHandler = null;
  let sheetCancel = null;
  let sheetGeneration = 0;
  let sheetSession = null;
  function openSheet({ html, wide = false, onSubmit = null, onOpen = null, onCancel = null, cls = "" }) {
    const previous = sheet.open && sheetSession?.viewport.turn === doc.turn ? sheetSession : null;
    const session = { generation: ++sheetGeneration, viewport: previous?.viewport || captureViewport(), origin: previous?.origin || captureFocusOrigin(), closing: null };
    sheetSession = session;
    sheetForm.innerHTML = html;
    sheet.className = `sheet ${wide ? "wide" : ""} ${cls}`;
    addIcons(sheetForm);
    sheetHandler = onSubmit;
    sheetCancel = onCancel;
    hidePopover({ restoreFocus: false });
    hideSelbar();
    // On phones a dialog opens for inspection. Move focus to its heading
    // before showModal's native autofocus can summon the numeric keyboard.
    const mobileHeading = host.platform === "android" ? sheetForm.querySelector("h2") : null;
    if (mobileHeading) {
      for (const field of sheetForm.querySelectorAll("[autofocus]")) field.removeAttribute("autofocus");
      mobileHeading.tabIndex = -1;
      mobileHeading.setAttribute("autofocus", "");
    }
    if (!sheet.open) sheet.showModal();
    onOpen?.(sheetForm);
    const first = mobileHeading || sheetForm.querySelector("[autofocus]") || sheetForm.querySelector("input:not([type=hidden]),textarea,select");
    first?.focus({ preventScroll: true });
    restoreViewport(session.viewport);
  }
  function closeSheet({ cancelled = false } = {}) {
    if (!sheet.open) return Promise.resolve();
    const session = sheetSession;
    if (session?.closing) return session.closing;
    const note = window.MGNotes?.selection({ remembered: false });
    const range = note?.range || activeRange();
    const origin = !cancelled && range ? { ...session?.origin, turn: doc.turn, focus: note?.host || editor, range: range.cloneRange() } : session?.origin;
    const viewport = cancelled ? session?.viewport : captureViewport();
    sheet.classList.add("closing");
    const closing = new Promise((resolve) => setTimeout(() => {
      if (sheetSession === session) {
        sheetSession = null;
        sheet.close();
        sheet.classList.remove("closing");
        const navigation = !cancelled && session?.viewport.turn === doc.turn && session.navigation;
        if (navigation && editor.contains(navigation.startContainer) && editor.contains(navigation.endContainer)) selectRange(navigation, true);
        else restoreFocusOrigin(origin, viewport);
      }
      resolve();
    }, 170));
    if (session) session.closing = closing;
    return closing;
  }
  function cancelSheet() {
    const generation = sheetGeneration;
    const cancel = sheetCancel;
    sheetCancel = null;
    closeSheet({ cancelled: true }).then(() => { if (generation === sheetGeneration) cancel?.(); });
  }
  function sheetError(message) {
    sheetForm.querySelector(".sheet-error")?.remove();
    const p = document.createElement("div");
    p.className = "sheet-error";
    p.textContent = message;
    const foot = sheetForm.querySelector(".sheet-foot");
    (foot ? foot.parentElement : sheetForm).insertBefore(p, foot);
  }
  sheetForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!sheetHandler) { await closeSheet(); return; }
    const generation = sheetGeneration;
    const handler = sheetHandler;
    const btn = e.submitter;
    if (btn) btn.disabled = true;
    try {
      const keep = await handler(new FormData(sheetForm), btn);
      if (generation === sheetGeneration && keep !== true) await closeSheet();
    } catch (err) {
      if (generation === sheetGeneration) sheetError(err?.message || "다시 해 보세요.");
    } finally { if (btn && sheet.open) btn.disabled = false; }
  });
  sheetForm.addEventListener("click", (e) => {
    const c = e.target.closest("[data-sheet-cancel]");
    if (c) { e.preventDefault(); cancelSheet(); }
  });
  sheet.addEventListener("cancel", (e) => { e.preventDefault(); cancelSheet(); });

  function simpleSheet({ glyph = "doc", title, lead = "", body = "", ok = "확인", cancel = "취소", onSubmit = null, danger = false }) {
    openSheet({
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon(glyph)}</div><h2>${esc(title)}</h2>${lead ? `<p class="lead">${lead}</p>` : ""}</div>${body}</div>
        <div class="sheet-foot">${cancel ? `<button type="button" class="btn" data-sheet-cancel>${esc(cancel)}</button>` : ""}<button type="submit" class="btn ${danger ? "danger" : "primary"}">${esc(ok)}</button></div>`,
      onSubmit,
    });
  }

  function askSave() {
    return new Promise((resolve) => {
      openSheet({
        html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("doc")}</div><h2>‘${esc(doc.title)}’의 변경 사항을 저장할까요?</h2><p class="lead">저장하지 않으면 마지막으로 저장한 뒤에 쓴 내용이 사라져요.</p></div></div>
          <div class="sheet-foot"><button type="button" class="btn danger left" data-choice="discard">저장 안 함</button><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">저장</button></div>`,
        onSubmit: async () => { resolve("save"); },
        onCancel: () => resolve("cancel"),
        onOpen: (f) => { f.querySelector('[data-choice="discard"]').onclick = () => { sheetCancel = null; closeSheet().then(() => resolve("discard")); }; },
      });
    });
  }
  async function allowDiscard() {
    if (!doc.dirty) return true;
    const c = await askSave();
    if (c === "cancel") return false;
    if (c === "save") return !!(await saveDoc());
    return true;
  }

  // ---------------------------------------------------------------- 파일
  // 손대지 않은 문서(예시·빈 새 문서)인 창은 그 자리에서 쓰고, 아니면 한글처럼 새 창을 따로 띄운다(저장할지 묻지 않는다)
  function pristine() {
    if (doc.dirty) return false;
    if (doc.sample) return true;
    return !doc.path && !doc.sourcePath && !editor.textContent.replace(/\u200b/g, "").trim() && !editor.querySelector("img,table,.mg-chart,.mg-shape");
  }
  async function newDoc() {
    if (host.newWindow && !pristine()) { await host.newWindow(null); return; }
    if (!(await allowDiscard())) return;
    loadDocument({ title: "제목 없는 문서", html: "<p><br></p>" });
    editor.focus();
  }
  async function openDoc(file) {
    if (host.newWindow && host.doc.pick) {
      const files = file ? [file] : await host.doc.pick();
      if (!files || !files.length) return;
      // 여러 개를 고르면 첫 파일은 (빈 창이면) 이 창에, 나머지는 새 창에
      let rest = files;
      if (pristine()) { rest = files.slice(1); await openHere(files[0]); }
      for (const f of rest) await host.newWindow(f);
      return;
    }
    await openHere(file, true);
  }
  async function openHere(file, replacing = false) {
    const turn = doc.turn;
    const r = await host.doc.open(file || null);
    if (!r || r.cancelled) return;
    await window.MGFonts?.prepareDocument();
    let html = r.html || "";
    let password = null;
    if (r.encrypted) {
      const got = await askPassword(r.title, r.encrypted);
      if (!got) return;
      ({ html, password } = got);
    }
    // 파일을 읽는 동안 빈 창에 입력했거나 다른 문서가 먼저 열렸다면 그 내용을 보존한다.
    if (replacing) {
      if (turn !== doc.turn || !(await allowDiscard()) || turn !== doc.turn) return;
    } else if (turn !== doc.turn || !pristine()) {
      return host.newWindow(file);
    }
    const kinds = { hwpx: "한글 문서", hwp: "한글 문서", docx: "Word 문서", txt: "텍스트", md: "마크다운", html: "웹 문서", htm: "웹 문서", fwp: "이전 문결 문서" };
    loadDocument({ title: r.chartCopyReason ? `${r.title} (편집 사본)` : r.title, html: sanitize(html), settings: r.settings, path: r.editable ? r.path : null, sourcePath: r.path, sourceKind: kinds[r.format] || null, chartCopyReason: r.chartCopyReason });
    doc.sourceFormat = r.format || null; // 저장할 때 연 파일 형식을 지킨다(Android)
    doc.password = password;
    if (isAndroid) host.protectWindow?.(!!password);
    const isWeb = host.platform === "web";
    const savesInPlace = r.editable && (isAndroid || r.format === "hwpx") || isWeb && ["docx", "txt"].includes(r.format);
    if (doc.chartCopyReason) toast(`${doc.chartCopyReason} 편집한 내용은 사본으로 저장합니다.`, "warn");
    else if (!savesInPlace) toast(isAndroid || isWeb ? `${kinds[r.format] || "문서"}를 열었어요. 저장하면 한글 문서(.hwpx)를 저장할 곳을 선택할 수 있어요.` : `${kinds[r.format] || "문서"}를 열었어요. 저장하면 같은 폴더에 한글 문서(.hwpx)를 만들어요. 같은 이름의 문서가 있으면 저장할 곳을 선택해요.`);
    else toast(doc.settings.readOnly ? "읽기 전용 문서예요. 고치려면 보안 탭에서 풀어 주세요." : "문서를 열었어요.");
  }
  async function askPassword(title, encrypted) {
    return new Promise((resolve) => {
      openSheet({
        html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("key")}</div><h2>암호가 걸린 문서예요</h2><p class="lead">‘${esc(title)}’을 열려면 문서 암호를 넣어 주세요.</p></div><label class="field"><span>문서 암호</span><input class="input" name="pw" type="password" autofocus></label></div><div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">열기</button></div>`,
        onCancel: () => resolve(null),
        onSubmit: async (data) => {
          const pw = String(data.get("pw"));
          const out = await decryptText(encrypted, pw).catch(() => null);
          if (out == null) throw new Error("암호가 맞지 않아요.");
          resolve({ html: out, password: pw });
        },
      });
    });
  }
  // 문서 암호: PBKDF2(25만 번) → AES-GCM. 암호는 저장하지 않는다(열 때 받은 것을 이 창에서만 기억)
  function b64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunks = [];
    // Full chunks use complete base64 triples, so only the last can be padded.
    for (let offset = 0; offset < bytes.length; offset += 24000) {
      chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24000))));
    }
    return chunks.join("");
  }
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function keyFrom(pw, salt) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function encryptText(text, pw) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(pw, salt), new TextEncoder().encode(text));
    return { alg: "PBKDF2-SHA256-250000/AES-GCM-256", salt: b64(salt), iv: b64(iv), data: b64(data) };
  }
  async function decryptText(enc, pw) {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(enc.iv) }, await keyFrom(pw, unb64(enc.salt)), unb64(enc.data));
    return new TextDecoder().decode(plain);
  }
  // 저장할 본문: 화면에만 쓰는 표시(AI 초안·효과·고른 그림 테두리)는 뺀다
  function docHTML() {
    const clone = editor.cloneNode(true);
    clearFontMeasurements(clone);
    clone.querySelectorAll(".mg-ai-draft, .mg-ai-imgwait, .mg-temp").forEach((n) => n.remove());
    clone.querySelectorAll(".mg-fnbreak").forEach((n) => { n.classList.remove("mg-fnbreak"); if (!n.className) n.removeAttribute("class"); });
    clone.querySelectorAll(".mg-ai-in, .selected-img, .mg-flash, .mg-table-active, .mg-selected, .mg-cell-sel, .mg-cells, .mg-doomed, .mg-removing").forEach((n) => { n.classList.remove("mg-ai-in", "selected-img", "mg-flash", "mg-table-active", "mg-selected", "mg-cell-sel", "mg-cells", "mg-doomed", "mg-removing"); n.style.removeProperty("--i"); if (!n.className) n.removeAttribute("class"); if (!n.getAttribute("style")) n.removeAttribute("style"); });
    clone.querySelectorAll("[contenteditable]").forEach((n) => n.removeAttribute("contenteditable"));
    return clone.innerHTML;
  }
  let pendingSave = null;
  function saveDoc(saveAs = false, format = null) {
    const turn = doc.turn, previous = pendingSave;
    if (previous && previous.turn === turn && previous.saveAs === saveAs && previous.format === format) return previous.promise;
    // 진행 중인 일반 저장에 ‘다른 이름으로 저장’ 요청을 합치면 사본이 만들어지지 않는다.
    const next = { turn, saveAs, format };
    const run = () => turn === doc.turn ? saveDocument(saveAs, format) : false;
    const task = previous ? previous.promise.then(run, run) : run();
    next.promise = task.finally(() => { if (pendingSave === next) pendingSave = null; });
    pendingSave = next;
    return next.promise;
  }
  async function saveDocument(saveAs, format) {
    const turn = doc.turn;
    // 한글 문서(HWPX)에는 문결의 문서 암호를 담을 수 없다 → 암호 없이 저장할지 먼저 묻는다
    if (doc.password && !isAndroid) {
      const go = await new Promise((resolve) => { simpleSheet({ glyph: "lock", title: "암호 없이 저장할까요?", lead: "한글 문서(HWPX)에는 문결의 문서 암호를 담을 수 없어요. 저장하면 암호가 풀린 문서로 저장돼요. 암호가 필요하면 한글에서 다시 걸어 주세요.", ok: "암호 없이 저장", onSubmit: () => resolve(true) }); sheetCancel = () => resolve(false); });
      if (!go) return false;
    }
    if (turn !== doc.turn) return false;
    const html = docHTML();
    const title = doc.title;
    const path = doc.path, sourcePath = doc.sourcePath;
    const settingsSnapshot = JSON.stringify(doc.settings);
    const settings = JSON.parse(settingsSnapshot);
    const { w, h } = pageSize();
    const encrypted = doc.password && isAndroid ? await encryptText(html, doc.password) : null;
    const hwpxHtml = encrypted ? "" : await hwpxReady(html);
    if (turn !== doc.turn) return false;
    // 형식을 지켜 저장한다: .docx는 Word 문서로, .txt는 글자만(2026-12-06). 다른 이름으로 저장·새 문서는 저장 창에서 형식을 고르므로 Word 문서도 미리 만들어 둔다
    const target = path || (/\.(docx|txt)$/i.test(sourcePath || "") ? sourcePath : null); // docx·txt는 연 파일 그대로 저장한다
    // Android는 경로 대신 표(토큰)만 알아서, 연 파일 형식(doc.sourceFormat)으로 판단한다
    const sourceFormat = doc.sourceFormat || null;
    const toPlain = !encrypted && !saveAs && (isAndroid ? sourceFormat === "txt" : /\.txt$/i.test(target || ""));
    const wantDocx = !encrypted && !toPlain && window.MGDocxWriter && (isAndroid ? sourceFormat === "docx" : saveAs || !target || !/\.hwpx$/i.test(target));
    const docx = wantDocx ? window.MGDocxWriter.htmlToDocx(hwpxHtml, { title, page: { w, h }, margins: settings.margins, font: settings.font, baseSize: settings.baseSize }) : null;
    const text = encrypted ? "" : plainText();
    const r = await host.doc.save({ path, sourcePath, saveAs: saveAs || !!doc.chartCopyReason, protectedSourcePath: doc.chartCopyReason ? sourcePath : null, format: encrypted ? "mgy" : format || "hwpx", title, html: encrypted ? "" : html, hwpxHtml, encrypted, settings: { ...settings, pageW: w, pageH: h }, text, docx, sourceFormat });
    if (!r || r.cancelled) return false;
    if (r.error || typeof r.path !== "string" || !r.path) throw new Error(r.error || "저장 결과를 확인하지 못했어요. 문서를 열어 두었어요.");
    if (turn !== doc.turn) return false;
    const unchanged = docHTML() === html && JSON.stringify(doc.settings) === settingsSnapshot && doc.title === title;
    doc.path = r.path;
    if (r.format) doc.sourceFormat = r.format;
    if (doc.chartCopyReason) { doc.chartCopyReason = null; doc.sourcePath = r.path; }
    doc.title = r.title || doc.title;
    if (!isAndroid) doc.password = null;
    doc.dirty = !unchanged; doc.sample = false;
    host.setDirty(doc.dirty);
    if (recoveryEnabled) checkpointAndroid();
    showTitle();
    if (r.format === "hwpx") {
      // 한글 문서에 담기지 않는 것이 있으면 알려 준다
      const s = settings;
      const lost = [s.watermark && "워터마크", s.border && s.border !== "none" && "쪽 테두리", s.pageColor && s.pageColor !== "#ffffff" && "쪽 배경색"].filter(Boolean);
      const area = NUMBER_POS[s.numberPos]?.top ? "header" : "footer";
      const hasArea = s[`${area}Text`]?.trim() || Object.keys(s.pageAreas?.[area] || {}).length;
      const sharedVisibility = s.pageNumbers && !s.numberSide && ["page", "total"].includes(s.numberFormat) && hasArea
        && !!s.firstPageVisibility?.number !== !!s.firstPageVisibility?.[area];
      const areaNotice = sharedVisibility ? ` 한글에서는 첫 쪽 번호도 ${area === "header" ? "머리말" : "꼬리말"}과 함께 ${s.firstPageVisibility?.[area] ? "숨겨집니다" : "표시됩니다"}.` : "";
      toast((lost.length ? `한글 문서(HWPX)로 저장했어요. ${lost.join("·")}는 한글 문서에 담기지 않아요 — 필요하면 PDF로도 내보내 두세요.` : "한글 문서(HWPX)로 저장했어요.") + areaNotice + (r.backupPath ? ` 첫 원본 백업은 ${r.backupPath}에 있어요.` : ""), lost.length || sharedVisibility ? "warn" : "ok");
    } else if (r.format === "docx") toast("Word 문서(.docx)로 저장했어요.");
    else if (r.format === "txt") toast(richContent() ? "텍스트(.txt)로 저장했어요. 글자 모양·표·그림은 텍스트에 담기지 않아요 — 지키려면 다른 이름으로 저장에서 HWPX나 DOCX를 고르세요." : "텍스트(.txt)로 저장했어요.", richContent() ? "warn" : undefined);
    else toast(encrypted ? "암호를 건 문결 문서(.mgy)로 저장했어요." : "문결 문서(.mgy)로 저장했어요.");
    if (!unchanged) toast("저장하는 동안 추가로 편집한 내용이 있어요. 다시 저장해 주세요.", "warn");
    return unchanged;
  }
  // 텍스트 저장용 글자: 화면에 보이는 줄바꿈 그대로(각주 번호 자리표는 뺀다)
  // 텍스트로 저장·내보낼 글. 문단 하나를 한 줄로 적는다(2026-12-06).
  // innerText를 통째로 쓰면 문단 사이에 빈 줄이 하나 더 들어가고 <br>만 든 빈 문단은 두 줄이 돼, 텍스트 파일을 그 자리에 저장할 때마다 빈 줄이 늘었다.
  function plainText() {
    const clone = editor.cloneNode(true);
    clone.querySelectorAll("sup.inline-note, .ps-ignore, [data-mg-ui]").forEach((n) => n.remove());
    const holder = document.createElement("div");
    holder.style.cssText = "position:fixed;left:-99999px;top:0;width:800px;white-space:normal";
    holder.append(clone);
    document.body.append(holder);
    const BLOCK = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|ADDRESS|DT|DD|FIGCAPTION)$/;
    // 문단 끝의 <br>은 빈 문단을 지키는 자리표라 줄로 세지 않는다
    const endsWithBreak = (el) => {
      let n = el.lastChild;
      while (n) {
        if (n.nodeType === 3 && !n.data.replace(/\u200B/g, "")) { n = n.previousSibling; continue; }
        if (n.nodeType === 1 && n.tagName === "BR") return true;
        if (n.nodeType === 1 && n.lastChild && getComputedStyle(n).display.startsWith("inline")) { n = n.lastChild; continue; }
        return false;
      }
      return false;
    };
    const lineOf = (el) => {
      const t = el.innerText;
      return BLOCK.test(el.tagName) ? (endsWithBreak(el) ? t.replace(/\n$/, "") : t) : t.replace(/\n+$/, "");
    };
    try {
      const lines = [];
      let run = null; // 문단 밖에 놓인 글자·글자 모양 묶음은 한 줄로 모은다
      const flush = () => { if (run) { lines.push(lineOf(run)); run = null; } };
      for (const n of [...clone.childNodes]) {
        const block = n.nodeType === 1 && !getComputedStyle(n).display.startsWith("inline");
        if (block) {
          flush();
          if (getComputedStyle(n).display !== "none") lines.push(lineOf(n));
        } else if (n.nodeType === 1 || (n.nodeType === 3 && n.data.trim())) {
          if (!run) { run = document.createElement("div"); clone.insertBefore(run, n); }
          run.append(n);
        }
      }
      flush();
      return lines.join("\n").replace(/\u200B/g, "");
    } finally { holder.remove(); }
  }
  // 텍스트로 저장하면 사라질 서식(표·그림·글자 모양)이 있는지
  const richContent = () => !!editor.querySelector("table, img, .mg-chart, .mg-shape, .mg-eq, b, strong, i, em, u, [style*='font-weight'], [style*='color'], [style*='font-size']");
  // 한글 네이티브 차트와 구버전용 그림에 같은 자료를 사용한다.
  async function hwpxReady(html) {
    const SEL = ".mg-chart, .mg-shape, .mg-eq";
    const live = [...editor.querySelectorAll(SEL)];
    if (!live.length) return html;
    const t = document.createElement("template");
    t.innerHTML = html;
    const copies = [...t.content.querySelectorAll(SEL)];
    for (let i = 0; i < copies.length && i < live.length; i++) {
      try {
        const el = live[i];
        // 수식은 그림으로 바꾸지 않고 한글 수식으로 저장한다(hwpx-writer.js). 화면에 그린 크기만 알려 준다
        if (el.classList.contains("mg-eq")) {
          const measured = el.querySelector("math") || el;
          const b = window.MG.documentRect?.(measured) || measured.getBoundingClientRect(), z = (ui.zoom || 100) / 100;
          copies[i].setAttribute("data-eq-w", String(Math.round(b.width / z)));
          copies[i].setAttribute("data-eq-h", String(Math.round(b.height / z)));
          continue;
        }
        if (el.classList.contains("mg-native-chart")) {
          const bounds = window.MG.documentRect?.(el) || el.getBoundingClientRect();
          const zoom = (ui.zoom || 100) / 100;
          copies[i].style.width = bounds.width / zoom + "px";
          copies[i].style.height = bounds.height / zoom + "px";
          copies[i].replaceChildren();
          continue;
        }
        const chart = el.classList.contains("mg-chart") ? copies[i] : null;
        const bounds = window.MG.documentRect?.(el) || el.getBoundingClientRect();
        const zoom = (ui.zoom || 100) / 100;
        const conv = chart ? window.MGChart?.toPng : window.MGShape?.toPng;
        const png = conv ? await conv(chart || el) : null;
        if (!png) throw new Error("그림 변환 실패");
        const img = document.createElement("img");
        img.src = png;
        img.style.width = Math.round(bounds.width / zoom) + "px";
        if (chart) {
          const data = window.MGChart.clean(chart.dataset.chart);
          img.dataset.mgChart = JSON.stringify(data);
          if (chart.dataset.hwpChartSource) img.dataset.hwpChartSource = chart.dataset.hwpChartSource;
          img.dataset.asChar = chart.dataset.asChar || "0";
          img.dataset.hwpPos = chart.dataset.hwpPos || JSON.stringify({ horzAlign: data.align.toUpperCase(), textWrap: data.wrap ? "SQUARE" : "TOP_AND_BOTTOM" });
          img.style.height = Math.round(bounds.height / zoom) + "px";
        }
        copies[i].replaceWith(img);
      } catch { throw new Error("차트·도형 또는 수식을 HWPX에 담을 수 없어 저장을 중단했어요. 해당 개체를 확인해 주세요."); }
    }
    return t.innerHTML;
  }
  async function exportDoc(kind) {
    if (isAndroid && kind === "hwpx" && doc.password) {
      toast("암호가 설정되어 있어요. 한글 문서로 내보내려면 먼저 문서 암호를 풀어 주세요.", "warn");
      return;
    }
    if (isAndroid && !["txt", "hwpx"].includes(kind)) {
      toast("Android판에서는 한글 문서로 저장하거나 텍스트로 내보낼 수 있어요.", "warn");
      return;
    }
    // PDF는 화면의 쪽 보기와 같은 쪽(쪽마다 종이·각주·쪽 번호)으로 찍는다(notes.js가 쪽을 짜 둔다)
    const endPrint = kind === "pdf" ? await (window.MGPrint?.beginDocumentPrint || window.MGNotes?.beginPrint)?.() : null;
    try {
      const { w, h } = pageSize();
      const r = await host.doc.export({ kind, title: doc.title, protectedSourcePath: doc.chartCopyReason ? doc.sourcePath : null, html: kind === "hwpx" ? await hwpxReady(docHTML()) : docHTML(), text: kind === "txt" ? plainText() : editor.innerText, settings: { ...doc.settings, pageW: w, pageH: h } });
      if (r && !r.cancelled) toast(`${{ pdf: "PDF", txt: "텍스트", html: "웹 문서", hwpx: "한글 문서" }[kind]}로 저장했어요 — ${r.name}`);
    } finally { endPrint?.(); }
  }
  async function printDoc() {
    if (isAndroid || host.platform === "web") {
      await host.doc.print();
      return;
    }
    // 한글식 인쇄 대화 상자(print.js). 없을 때만 Windows 인쇄 창으로
    if (window.MGPrint) return window.MGPrint.open();
    const m = doc.settings.margins;
    const st = document.createElement("style");
    const { w, h } = pageSize();
    const pad = (v) => ({ thin: v + 0.265, double: v + 0.882, thick: v + 0.706 })[doc.settings.border] || 0;
    st.textContent = `@page { size: ${w}mm ${h}mm; margin: ${Math.max(2, m.top + m.header - pad(4))}mm ${Math.max(2, m.right - pad(5))}mm ${Math.max(2, m.bottom + m.footer - pad(4))}mm ${Math.max(2, m.left - pad(5))}mm; }`;
    document.head.append(st);
    try { await host.doc.print(); } finally { st.remove(); }
  }

  // ---------------------------------------------------------------- 넣기
  function tablePicker(anchor) {
    const N = 8;
    const cells = Array.from({ length: N * N }, (_, i) => `<span data-cell="${i}"></span>`).join("");
    showMenu(anchor, [{ html: `<div class="pm-title">표 넣기</div><div class="table-picker" style="--n:${N}">${cells}</div><div class="tp-label" id="tp-label">크기를 고르세요</div>` }], { className: "table-pop" });
    const grid = popover.querySelector(".table-picker");
    let pick = [3, 3];
    const paint = (r, c) => {
      pick = [r, c];
      for (const s of grid.children) { const i = Number(s.dataset.cell); s.classList.toggle("on", Math.floor(i / N) < r && (i % N) < c); }
      $("tp-label").textContent = `${r}줄 × ${c}칸`;
    };
    paint(3, 3);
    grid.addEventListener("pointermove", (e) => { const s = e.target.closest("[data-cell]"); if (s) { const i = Number(s.dataset.cell); paint(Math.floor(i / N) + 1, (i % N) + 1); } });
    grid.addEventListener("click", (event) => {
      const cell = event.target.closest("[data-cell]");
      if (!cell || !grid.contains(cell)) return;
      const index = Number(cell.dataset.cell);
      paint(Math.floor(index / N) + 1, (index % N) + 1);
      hidePopover();
      const [r, c] = pick;
      const head = `<tr>${"<th><br></th>".repeat(c)}</tr>`;
      const body = `<tr>${"<td><br></td>".repeat(c)}</tr>`.repeat(Math.max(0, r - 1));
      // 2.6.40: 한글 표처럼 칸 너비를 처음부터 고정한다(글을 치면 칸이 넓어지지 않고 칸 안에서 줄을 바꾼다)
      const cols = `<colgroup>${`<col style="width:${Math.round(10000 / c) / 100}%">`.repeat(c)}</colgroup>`;
      insertHTML(`<table style="table-layout:fixed">${cols}<tbody>${head}${body}</tbody></table><p><br></p>`);
    });
  }
  function insertChart() {
    if (window.MGChart) return window.MGChart.insert();
    simpleSheet({
      glyph: "chart", title: "막대 차트 넣기", lead: "한 줄에 하나씩 ‘이름, 수’로 적어 주세요.",
      body: `<label class="field"><span>자료</span><textarea class="textarea" name="data" rows="6" spellcheck="false">1분기, 120\n2분기, 180\n3분기, 150\n4분기, 210</textarea></label>`,
      ok: "넣기",
      onSubmit: (data) => {
        const rows = String(data.get("data")).trim().split(/\r?\n/).filter(Boolean).map((l) => { const i = l.lastIndexOf(","); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; });
        if (!rows.length || rows.length > 20 || rows.some(([l, v]) => !l || !Number.isFinite(Number(v)) || Number(v) < 0)) throw new Error("‘이름, 0 이상의 수’ 꼴로 20줄 안에서 적어 주세요.");
        const max = Math.max(1, ...rows.map(([, v]) => Number(v)));
        insertHTML(`<table class="inline-chart"><tbody>${rows.map(([l, v]) => `<tr><td>${esc(l)}</td><td><span class="bar" style="width:${Math.max(1, Math.round((Number(v) / max) * 100))}%"></span></td><td>${esc(nf(Number(v)))}</td></tr>`).join("")}</tbody></table><p><br></p>`);
      },
    });
  }
  function shapeMenu(anchor) {
    const shapes = [["○", "원"], ["□", "네모"], ["△", "세모"], ["◇", "마름모"], ["☆", "별"], ["→", "화살표"], ["※", "참고표"], ["✓", "확인표"]];
    showMenu(anchor, shapes.map(([g, n]) => ({ label: `${g}  ${n}`, run: () => insertHTML(`<span class="inline-shape">${g}</span>&nbsp;`) })), { title: "도형" });
  }
  function insertNote(kind) {
    if (kind === "comment" && window.MGComments) return window.MGComments.insert();
    const names = { footnote: "각주", endnote: "미주", comment: "메모" };
    const picked = ui.lastRange?.toString().trim().slice(0, 140);
    simpleSheet({
      glyph: kind === "comment" ? "note" : "footnote", title: `${names[kind]} 달기`,
      body: `${picked ? `<div class="quote-box">${esc(picked)}</div>` : ""}<label class="field"><span>${names[kind]} 내용</span><textarea class="textarea" name="note" maxlength="2000" autofocus></textarea></label>`,
      ok: "달기",
      onSubmit: (data) => {
        const text = String(data.get("note")).trim();
        if (!text) throw new Error("내용을 적어 주세요.");
        const n = editor.querySelectorAll(`[data-note-kind="${kind}"]`).length + 1;
        const r = restoreRange();
        r.collapse(false);
        selectRange(r);
        insertHTML(`<sup class="inline-note" data-note-kind="${kind}" data-note="${esc(text)}">[${names[kind]} ${n}]</sup>&#8203;`);
        renumberNotes();
      },
    });
  }
  function renumberNotes() {
    const names = { footnote: "각주", endnote: "미주", comment: "메모" };
    // 각주·미주는 한글처럼 위첨자 ‘1)’, 메모는 [메모 1]
    for (const kind of Object.keys(names)) [...editor.querySelectorAll(`[data-note-kind="${kind}"]`)].forEach((n, i) => { const t = kind === "comment" ? (n.dataset.commentId ? "" : `[${names[kind]} ${i + 1}]`) : `${i + 1})`; if (n.textContent !== t) n.textContent = t; });
  }
  function showNote(note) {
    const kind = note.dataset.noteKind || "comment";
    simpleSheet({
      glyph: kind === "comment" ? "note" : "footnote", title: note.textContent.replace(/[[\]]/g, ""),
      body: `<label class="field"><span>내용</span><textarea class="textarea" name="note" maxlength="2000">${esc(note.dataset.note)}</textarea></label><button type="button" class="btn danger" data-del-note>${icon("trash")} 지우기</button>`,
      ok: "저장",
      onSubmit: (data) => { note.dataset.note = String(data.get("note")).trim(); changed(); },
    });
    sheetForm.querySelector("[data-del-note]").onclick = async () => {
      if (/^(footnote|endnote)$/.test(kind) && window.MGNotes?.confirmDelete) {
        const draft = sheetForm.elements.note.value;
        await closeSheet();
        window.MGNotes.confirmDelete(note, { onCancel: () => { if (editor.contains(note)) { showNote(note); sheetForm.elements.note.value = draft; } } });
        return;
      }
      note.remove(); renumberNotes(); changed(); closeSheet();
    };
  }
  function insertLink() {
    const picked = ui.lastRange && !ui.lastRange.collapsed ? ui.lastRange.toString() : "";
    simpleSheet({
      glyph: "link", title: "링크 넣기",
      body: `<label class="field"><span>웹 주소</span><input class="input" name="url" placeholder="https://" autofocus spellcheck="false"></label>${picked ? "" : '<label class="field"><span>보일 글</span><input class="input" name="text" placeholder="비워 두면 주소를 그대로 보여요"></label>'}`,
      ok: "넣기",
      onSubmit: (data) => {
        let url = String(data.get("url")).trim();
        if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
        if (!url || !URL.canParse(url)) throw new Error("올바른 웹 주소를 적어 주세요.");
        if (picked) exec("createLink", url);
        else insertHTML(`<a href="${esc(url)}">${esc(String(data.get("text") || "").trim() || url)}</a>&nbsp;`);
      },
    });
  }
  // 수식 넣기: 한글 수식 편집기처럼 equation.js가 맡는다(예전 창은 커서를 되살리지 않아 수식이 들어가지 않았다)
  function insertFormula() {
    if (window.MGEq) { window.MGEq.openEditor(); return; }
    toast("수식 편집기를 불러오지 못했어요.", "warn");
  }
  function insertSymbol() {
    let map = null;
    openSheet({
      cls: "charmap",
      html: `<div class="sheet-body"><div class="sheet-head"><h2>문자표</h2></div><div class="charmap-wrap" id="charmap"></div></div><div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>닫기</button><button type="submit" class="btn primary">넣기</button></div>`,
      wide: true,
      onOpen: () => {
        map = window.CharacterMap.mount($("charmap"), (text) => { closeSheet().then(() => insertHTML(esc(text))); }, ui.lastRange?.toString());
        map.focus?.();
      },
      onSubmit: async () => {
        const t = map.getText();
        if (!t) throw new Error("넣을 문자를 고르세요.");
        map.commit?.();
        await closeSheet();
        insertHTML(esc(t));
        return true;
      },
    });
  }
  async function insertImage(file) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast("PNG·JPG·WebP·GIF 그림만 넣을 수 있어요.", "warn"); return; }
    if (file.size > 6 * 1024 * 1024) { toast("6MB 이하의 그림을 골라 주세요.", "warn"); return; }
    const turn = doc.turn;
    let image = file;
    if (file.type === "image/webp") {
      try {
        const header = new Uint8Array(await file.slice(0, 21).arrayBuffer());
        const tag = offset => String.fromCharCode(...header.subarray(offset, offset + 4));
        if (tag(0) !== "RIFF" || tag(8) !== "WEBP" || !["VP8 ", "VP8L", "VP8X"].includes(tag(12))) throw Error();
        // The VP8X animation flag is present even when the first two frames look identical.
        if (tag(12) === "VP8X" && (header[20] & 2)) {
          if (turn === doc.turn) toast("움직이는 WebP는 한글 문서에 넣을 수 없어요. 움직임을 유지하려면 GIF를 선택해 주세요.", "warn");
          return;
        }
        const bitmap = await createImageBitmap(file);
        try {
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext("2d").drawImage(bitmap, 0, 0);
          image = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
          if (!image) throw Error();
        } finally { bitmap.close(); }
      } catch {
        if (turn === doc.turn) toast("WebP 그림을 읽지 못했어요. PNG 또는 JPG 파일을 선택해 주세요.", "warn");
        return;
      }
    }
    const fr = new FileReader();
    fr.onload = () => { if (turn === doc.turn) insertHTML(`<p><img src="${fr.result}" alt="${esc(file.name)}"></p>`); };
    fr.onerror = () => { if (turn === doc.turn) toast("그림을 읽지 못했어요.", "warn"); };
    fr.readAsDataURL(image);
  }

  // ---------------------------------------------------------------- 자동 교정
  let proofIssues = [];
  let proofComposing = false;
  const proofLabels = {spelling:"맞춤법", spacing:"띄어쓰기", style:"어색한 표현"};
  function textRuns(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = [];
    let off = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) { parts.push({ node: n, start: off, end: off + n.length }); off += n.length; }
    return { parts, text: parts.map((p) => p.node.data).join("") };
  }
  function rangeFor(parts, start, end) {
    const a = parts.find((p) => p.end > start), b = parts.find((p) => p.end >= end);
    if (!a || !b || start >= end) return null;
    const r = new Range();
    r.setStart(a.node, start - a.start);
    r.setEnd(b.node, end - b.start);
    return r;
  }
  function textBlocks() {
    return [...editor.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th")].filter((b) => !b.querySelector("p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th"));
  }
  function proofRuns(root = editor) {
    const groups = [];
    const block = "p,div,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,section,article";
    const excluded = '[contenteditable="false"],[data-note],.locked,.trk-del,[data-formula],.mg-endnotes,.mg-ai-draft,code,pre,script,style';
    let current = null;
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!current) { current = {parts:[],text:""}; groups.push(current); }
        const start = current.text.length;
        current.text += node.data;
        current.parts.push({node,start,end:current.text.length});
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node !== editor && node.matches(`br,${excluded}`)) { current = null; return; }
      const separates = node.matches(block);
      if (separates) current = null;
      for (const child of node.childNodes) walk(child);
      if (separates) current = null;
    }
    walk(root);
    return groups;
  }
  function refreshProof() {
    if (proofComposing && ui.proof) return;
    if (!ui.proof) liveProof.closeFor("automatic");
    proofIssues = [];
    if (ui.proof && window.KoreanProofing) {
      for (const {parts,text} of proofRuns()) {
        if (!text.trim()) continue;
        for (const issue of window.KoreanProofing.check(text)) {
          const range = rangeFor(parts, issue.start, issue.end);
          const original = text.slice(issue.start, issue.end);
          if (range && !ui.ignoredProof?.has(`${issue.type}\n${original}`)) proofIssues.push({ ...issue, range, original, target:liveProof.stamp(range, original) });
        }
      }
    }
    if (CSS.highlights) {
      for (const type of Object.keys(proofLabels)) {
        const marks = new Highlight();
        for (const issue of proofIssues) if (issue.type === type) marks.add(issue.range);
        CSS.highlights.set(`proof-${type}`, marks);
      }
    }
    editor.spellcheck = !!ui.proof; // 운영체제(맥) 맞춤법 사전 밑줄도 함께 켠다
    const n = proofIssues.length;
    $("sb-proof-text").textContent = !ui.proof ? "자동 교정 밑줄 꺼짐" : n ? `교정 제안 ${n}개` : "교정 제안 없음";
    $("sb-proof").classList.toggle("has", ui.proof && n > 0);
    $("proof-total").textContent = nf(n);
  }
  // 밑줄은 CSS Highlight라서 별도 DOM이 없다. 실제 줄별 위치와 눌렀던 문서·글자를 함께 확인한다.
  const liveProof = (() => {
    const popup = document.createElement("section");
    popup.id = "live-proof";
    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-labelledby", "live-proof-title");
    popup.setAttribute("aria-describedby", "live-proof-message");
    popup.hidden = true;
    popup.innerHTML = '<div class="lp-head"><strong id="live-proof-title"></strong><button type="button" class="lp-close" aria-label="교정 제안 닫기" title="닫기 (Esc)">×</button></div>' +
      '<div id="live-proof-message"></div><div class="lp-options"></div><button type="button" class="lp-ignore"></button>';
    const status = document.createElement("div");
    status.className = "lp-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    editor.setAttribute("aria-keyshortcuts", "Alt+Enter");
    document.body.append(popup, status);
    const options = popup.querySelector(".lp-options"), ignore = popup.querySelector(".lp-ignore");
    const forbidden = '.locked,[contenteditable="false"],.trk-del,[data-formula],.mg-endnotes,.mg-ai-draft,[data-note],code,pre';
    let current = null, pendingNative = null;

    function stamp(range, original) {
      const {startContainer: a, startOffset: i, endContainer: b, endOffset: j} = range;
      return {range, original, turn: doc.turn, a, i, b, j};
    }
    function valid(s) {
      if (!s || proofComposing || s.turn !== doc.turn || doc.settings.readOnly || !editor.contains(s.a) || !editor.contains(s.b)) return false;
      const r = s.range;
      return r.startContainer === s.a && r.startOffset === s.i && r.endContainer === s.b && r.endOffset === s.j &&
        !s.a.parentElement?.closest(forbidden) && !s.b.parentElement?.closest(forbidden) && r.toString() === s.original;
    }
    function hit(range, x, y) {
      if (!range || x == null || y == null || !editor.contains(range.commonAncestorContainer)) return null;
      for (const raw of range.getClientRects()) {
        const r = scaledEditorRect(raw);
        if (r.width && r.height && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom + 4) return r;
      }
      return null;
    }
    function at(caret, x, y) {
      if (!ui.proof || !caret || proofComposing || !editor.contains(caret.startContainer)) return null;
      const match = point => point && proofIssues.find(issue =>
        issue.range.isPointInRange(point.startContainer, point.startOffset) &&
        (x == null || hit(issue.range, x, y)) && valid(issue.target));
      return match(caret) || (x != null && match(document.caretRangeFromPoint(x, y - 4))) || null;
    }
    function nativeAt(caret, x, y, word) {
      const node = caret?.startContainer;
      if (!ui.proof || !editor.spellcheck || node?.nodeType !== 3 || !editor.contains(node) || node.parentElement.closest(forbidden)) return null;
      // 한 낱말이 한글의 글자 모양별 span 여러 개에 걸칠 수 있다.
      const block = node.parentElement.closest("p,div,h1,h2,h3,h4,h5,h6,li,blockquote,td,th") || editor;
      const group = proofRuns(block).find(g => g.parts.some(p => p.node === node));
      if (!group) return null;
      const offset = group.parts.find(p => p.node === node).start + caret.startOffset;
      const part = window.KoreanProofing.wordAt(group.text, offset);
      if (!part || (word && part.word !== word)) return null;
      const range = rangeFor(group.parts, part.start, part.end);
      if (x != null && !hit(range, x, y)) return null;
      return stamp(range, part.word);
    }
    function close(restore = false) {
      pendingNative = null;
      if (!current) return;
      const focused = popup.contains(document.activeElement);
      current = null;
      popup.hidden = true;
      status.textContent = "";
      if (restore && focused) editor.focus({preventScroll:true});
    }
    function place() {
      if (!current) return;
      if (!valid(current.target)) { close(); return; }
      const viewport = window.visualViewport;
      const left = (viewport?.offsetLeft || 0) + 8, top = (viewport?.offsetTop || 0) + 8;
      const width = (viewport?.width || window.innerWidth) - 16, height = (viewport?.height || window.innerHeight) - 16;
      const right = left + width, bottom = top + height;
      const areas = [...current.target.range.getClientRects()].map(scaledEditorRect);
      const anchor = areas[current.line] || areas[0];
      const view = canvas.getBoundingClientRect();
      if (!anchor || anchor.bottom < Math.max(view.top, top) || anchor.top > Math.min(view.bottom, bottom) ||
          anchor.right < Math.max(view.left, left) || anchor.left > Math.min(view.right, right)) { close(); return; }
      popup.style.maxWidth = width + "px";
      popup.style.maxHeight = height + "px";
      const w = popup.offsetWidth, h = popup.offsetHeight;
      const below = anchor.bottom + 8;
      const y = below + h <= bottom || bottom - anchor.bottom >= anchor.top - top ? below : anchor.top - h - 8;
      popup.style.left = Math.max(left, Math.min(right - w, anchor.left)) + "px";
      popup.style.top = Math.max(top, Math.min(bottom - h, y)) + "px";
    }
    function open({range, original, label, message, suggestions = [], onPick, onIgnore, ignoreLabel, x, y, keyboard = false, owner = "automatic"}) {
      if (!range || sheet.open) return false;
      const target = stamp(range, original ?? range.toString());
      if (!valid(target)) return false;
      const rect = hit(range, x, y);
      const line = rect ? [...range.getClientRects()].findIndex(raw => {
        const r = scaledEditorRect(raw);
        return r.left === rect.left && r.top === rect.top;
      }) : 0;
      close();
      hideSelbar();
      const words = [...new Set(suggestions.filter(s => typeof s === "string" && s !== target.original))];
      current = {target, line, onPick, onIgnore, owner};
      $("live-proof-title").textContent = (label || "교정") + " · " + target.original;
      $("live-proof-message").textContent = message || (words.length ? "추천어를 누르면 바로 바뀝니다." : "추천어가 없습니다.");
      options.replaceChildren();
      for (const text of words) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "lp-pick";
        button.textContent = text || "삭제";
        button.dataset.value = text;
        button.setAttribute("aria-label", text ? "추천어 적용 · " + text : "해당 글 삭제");
        options.append(button);
      }
      ignore.hidden = !onIgnore;
      ignore.textContent = ignoreLabel || "이 문서에서 무시";
      popup.hidden = false;
      popup.scrollTop = 0;
      place();
      if (!current) return false;
      status.textContent = $("live-proof-title").textContent + ". " + (words.length ? "추천어 " + words.join(", ") + ". " + shortcutLabel("Alt+Enter") + "로 선택" : $("live-proof-message").textContent);
      if (keyboard) (options.firstElementChild || popup.querySelector(".lp-close")).focus({preventScroll:true});
      return true;
    }
    function stale() { toast("글이 바뀌었어요. 밑줄을 다시 눌러 주세요.", "warn"); refreshProof(); }
    function apply(target, replacement, group = false) {
      if (!valid(target) || !ui.proof || typeof replacement !== "string" || replacement === target.original || !window.MGFind?.writeRange) {
        if (!group) stale();
        return false;
      }
      const {range, original} = target;
      const edit = window.KoreanProofing.edit(original, replacement);
      const root = range.commonAncestorContainer;
      const parts = root.nodeType === 3 ? [{ node:root, start:0, end:root.length }] : textRuns(root).parts;
      const r = new Range();
      const start = parts.find(p => p.node === range.startContainer);
      if (!start) return false;
      const base = start.start + range.startOffset;
      const a = edit.start === original.length ? parts.find(p => p.node === range.endContainer) : parts.find(p => p.end > base + edit.start);
      const b = parts.find(p => p.end >= base + edit.end);
      if (!a || !b) return false;
      r.setStart(a.node, base + edit.start - a.start);
      if (edit.start === edit.end) r.collapse(true);
      else r.setEnd(b.node, base + edit.end - b.start);
      if (r.toString() !== original.slice(edit.start,edit.end)) { if (!group) stale(); return false; }
      if (!group) record();
      const caret = window.MGFind.writeRange(r, edit.text);
      if (!group) {
        if (caret && editor.contains(caret.node)) {
          const after = new Range();
          after.setStart(caret.node, caret.offset);
          after.collapse(true);
          selectRange(after);
        }
        commit(); refreshProof();
      }
      return true;
    }
    function dismiss(issue) {
      if (!valid(issue.target)) return;
      ui.ignoredProof.add(issue.type + "\n" + issue.original);
      refreshProof();
    }
    // 시스템 사전은 한글 또는 영문 낱말 한 개만 검사한다. 계정명·번호·섞어 쓴 코드는 건너뛴다.
    function nativePicks(word) {
      const spell = window.MG.host.spell;
      if (!spell || !/^(?:[가-힣]{1,60}|[A-Za-z]{1,60})$/.test(word)) return [];
      const clean = rows => Array.isArray(rows) ? [...new Set(rows.filter(s => typeof s === "string" && s.trim() && s !== word && s.length <= 120))].slice(0,6) : [];
      try {
        const direct = clean(spell.suggest?.(word));
        if (direct.length || !spell.suggestAsync) return direct;
        return Promise.resolve(spell.suggestAsync(word)).then(clean, () => []);
      } catch { return []; }
    }
    function sameSelection(request) {
      const sel = getSelection();
      return sel.isCollapsed && sel.anchorNode === request.node && sel.anchorOffset === request.offset && request.focus === document.activeElement;
    }
    function offer(caret, x, y, keyboard = false) {
      if (proofComposing || doc.settings.readOnly || sheet.open || window.MGClipboard?.activeCells()) return false;
      if (window.MGAIProof?.offerAt?.(caret, x, y, keyboard)) return true;
      if (!ui.proof) return false;
      const issue = at(caret, x, y);
      if (issue) return showProofFix(issue, x, y, keyboard);
      const spell = window.MG.host.spell;
      if (!spell?.suggest && !spell?.suggestAsync) return false;
      const target = nativeAt(caret, x, y);
      if (!target) return false;
      const show = suggestions => !!suggestions.length && open({ ...target, x, y, keyboard, label:"맞춤법 · 시스템 사전", suggestions,
        onPick: word => apply(target, word), onIgnore: spell.addWord && (() => spell.addWord(target.original)), ignoreLabel:"사전에 추가" });
      const picks = nativePicks(target.original);
      if (Array.isArray(picks)) return show(picks);
      const sel = getSelection();
      const request = {target, node:sel.anchorNode, offset:sel.anchorOffset, focus:document.activeElement};
      pendingNative = request;
      picks.then(suggestions => {
        if (request !== pendingNative) return;
        pendingNative = null;
        if (current || sheet.open || !ui.proof || !editor.spellcheck || document.hidden || !document.hasFocus() ||
            !sameSelection(request) || !valid(target) || window.MGClipboard?.activeCells() || (!keyboard && !hit(target.range,x,y))) return;
        if (window.MGAIProof?.offerAt?.(caret, x, y, keyboard)) return;
        const issue = at(caret, x, y);
        if (issue) showProofFix(issue, x, y, keyboard);
        else show(suggestions);
      });
      return true;
    }
    popup.addEventListener("pointerdown", e => { if (e.target.closest("button")) e.preventDefault(); });
    popup.addEventListener("click", e => {
      const button = e.target.closest("button");
      const entry = current;
      if (!button || !entry) return;
      close(true);
      if (button.matches(".lp-close")) return;
      if (!valid(entry.target)) { stale(); return; }
      if (button === ignore) entry.onIgnore?.();
      else if (button.matches(".lp-pick")) entry.onPick?.(button.dataset.value);
    });
    editor.addEventListener("click", e => {
      if (e.defaultPrevented || e.button !== 0 || e.detail > 1 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey ||
          !getSelection().isCollapsed || e.target.closest("a,[data-note],img,button,input,textarea,.mg-shape,.mg-chart")) return;
      offer(document.caretRangeFromPoint(e.clientX, e.clientY), e.clientX, e.clientY);
    });
    document.addEventListener("keydown", e => {
      pendingNative = null;
      if (e.isComposing || e.defaultPrevented || sheet.open) return;
      const inside = popup.contains(e.target);
      const shortcut = e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.key === "Enter";
      if (!current && shortcut && editor.contains(e.target)) {
        const caret = activeRange();
        if (!caret?.collapsed || !offer(caret, null, null, true)) return;
      } else if (!current) return;
      else if (e.key === "Escape") close(true);
      else if (shortcut) (options.firstElementChild || popup.querySelector(".lp-close")).focus({preventScroll:true});
      else if (inside && (e.key === "Enter" || e.key === " ")) {
        if (!e.repeat) e.target.closest("button")?.click();
      }
      else if (inside && ["ArrowDown","ArrowUp","ArrowLeft","ArrowRight","Home","End"].includes(e.key)) {
        const buttons = [...popup.querySelectorAll("button:not([hidden])")];
        const i = buttons.indexOf(e.target);
        const delta = /Down|Right/.test(e.key) ? 1 : -1;
        const index = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + delta + buttons.length) % buttons.length;
        buttons[index].focus({preventScroll:true});
        buttons[index].scrollIntoView({block:"nearest"});
      } else { if (!inside && !["Shift","Control","Alt","Meta"].includes(e.key)) close(); return; }
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    for (const name of ["pointerdown","focusin","contextmenu"]) document.addEventListener(name, e => {
      pendingNative = null;
      if (current && !popup.contains(e.target) && (name !== "focusin" || !editor.contains(e.target))) close();
    }, true);
    for (const name of ["beforeinput","input","compositionstart"]) editor.addEventListener(name, () => close(), true);
    document.addEventListener("selectionchange", () => { if (pendingNative && !sameSelection(pendingNative)) pendingNative = null; });
    document.addEventListener("visibilitychange", () => { if (document.hidden) close(); });
    document.addEventListener("mg:history", e => {
      if (e.detail?.restored || (current && !valid(current.target)) || (pendingNative && !valid(pendingNative.target))) close();
    });
    window.addEventListener("blur", () => close());
    canvas.addEventListener("scroll", place, {passive:true});
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return { open, close, closeFor: owner => { if (current?.owner === owner || (owner === "automatic" && pendingNative)) close(); },
      hit, stamp, valid, at, nativeAt, nativePicks, apply, dismiss };
  })();
  // 미니 도구창 '맞춤법': 고른 글의 규칙 교정 제안을 보여 주고, AI가 연결돼 있으면 AI 맞춤법 검사도 연다
  function selbarProof() {
    const r = ui.lastRange && !ui.lastRange.collapsed ? ui.lastRange.cloneRange() : null;
    refreshProof();
    const inSel = r ? proofIssues.filter((i) => { try { return r.intersectsNode(i.range.startContainer) && r.compareBoundaryPoints(Range.START_TO_START, i.range) <= 0 && r.compareBoundaryPoints(Range.END_TO_END, i.range) >= 0; } catch { return false; } }) : [];
    if (window.MGAIProof) { if (r) selectRange(r); window.MGAIProof.open("spelling"); }
    else if (!inSel.length) proofList();
    toast(inSel.length ? `고른 글에서 교정 제안 ${inSel.length}개를 찾았어요(빨간 물결 밑줄).` : "고른 글에서 규칙으로 찾은 맞춤법 오류는 없어요. 맥 사전이 표시한 빨간 밑줄은 오른쪽 단추로 고칠 수 있어요.");
  }
  function proofList() {
    refreshProof();
    const issues = proofIssues;
    const fixes = issues.filter(i => i.type !== "style");
    simpleSheet({
      glyph: "proof", title: "자동 교정 제안", lead: issues.length ? `${issues.length}곳을 찾았어요. 제안을 누르면 해당 글로 이동해요.` : "지금 표시할 제안이 없어요.",
      body: issues.length ? `<div class="group">${issues.map((i, k) => `<button type="button" class="row" data-issue="${k}"><span class="row-icon" data-icon="${i.type === "spelling" ? "proof" : "swap"}"></span><span class="row-title"><s>${esc(i.original)}</s> → <strong>${esc(i.replacement)}</strong><span class="row-sub">${esc(proofLabels[i.type])} · ${esc(i.message)}</span></span></button>`).join("")}</div>` : "",
      ok: fixes.length ? "맞춤법·띄어쓰기 고치기" : "확인", cancel: fixes.length ? "닫기" : null,
      onSubmit: () => {
        if (!fixes.length) return;
        let n = 0;
        record();
        for (const i of [...fixes].reverse()) if (liveProof.apply(i.target, i.replacement, true)) n++;
        if (n) { commit(); refreshProof(); }
        toast(`${n}곳을 고쳤어요.`);
      },
    });
    sheetForm.querySelectorAll("[data-issue]").forEach((b) => (b.onclick = () => { const i = issues[Number(b.dataset.issue)]; closeSheet().then(() => { selectRange(i.range, true); showProofFix(i); }); }));
  }
  function showProofFix(issue, x, y, keyboard = false) {
    if (!issue || !liveProof.valid(issue.target)) return false;
    return liveProof.open({ ...issue, x, y, keyboard, label:proofLabels[issue.type], suggestions:[issue.replacement],
      onPick: word => liveProof.apply(issue.target, word), onIgnore: () => liveProof.dismiss(issue) });
  }

  // ---------------------------------------------------------------- 찾기·바꾸기
  let found = [];
  let foundAt = -1;
  function openFind(replace = false) {
    // 찾아 바꾸기 창(findreplace.js)이 있으면 그 창으로 연다(옛 찾기 막대는 쓰지 않는다)
    if (window.MGFind) { const given = $("find-input").value; $("find-input").value = ""; return window.MGFind.open(replace, given); }
    ui.findOpen = true;
    $("findbar").hidden = false;
    $("replace-row").hidden = !replace;
    $("find-replace-toggle").textContent = replace ? "바꾸기 닫기" : "바꾸기";
    const picked = ui.lastRange && !ui.lastRange.collapsed ? ui.lastRange.toString().slice(0, 120) : "";
    if (picked && !picked.includes("\n")) $("find-input").value = picked;
    $("find-input").focus();
    $("find-input").select();
    runFind(true);
  }
  function closeFind() {
    ui.findOpen = false;
    $("findbar").hidden = true;
    found = []; foundAt = -1;
    CSS.highlights?.delete("find-all");
    CSS.highlights?.delete("find-current");
  }
  function runFind(jump) {
    const q = $("find-input").value;
    found = [];
    if (q) for (const block of textBlocks()) {
      const { parts, text } = textRuns(block);
      const hay = text.toLowerCase(), needle = q.toLowerCase();
      for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) { const r = rangeFor(parts, i, i + q.length); if (r) found.push(r); }
    }
    if (CSS.highlights) CSS.highlights.set("find-all", new Highlight(...found));
    if (jump) foundAt = found.length ? 0 : -1;
    else if (foundAt >= found.length) foundAt = found.length - 1;
    showFound(jump);
  }
  function showFound(scroll) {
    $("find-count").textContent = $("find-input").value ? (found.length ? `${foundAt + 1}/${found.length}` : "없음") : "";
    const cur = found[foundAt];
    if (CSS.highlights) CSS.highlights.set("find-current", cur ? new Highlight(cur) : new Highlight());
    if (cur && scroll) {
      const el = cur.startContainer.parentElement;
      const r = cur.getBoundingClientRect(), c = canvas.getBoundingClientRect();
      if (r.top < c.top + 40 || r.bottom > c.bottom - 40) el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
  function stepFind(d) { if (!found.length) return; foundAt = (foundAt + d + found.length) % found.length; showFound(true); }
  function replaceOne() {
    const cur = found[foundAt];
    if (!cur) return;
    selectRange(cur);
    exec("insertText", $("replace-input").value);
    runFind(false);
    showFound(true);
  }
  function replaceAll() {
    if (!found.length) return;
    const n = found.length;
    for (const r of [...found].reverse()) { selectRange(r); document.execCommand("insertText", false, $("replace-input").value); }
    changed();
    runFind(true);
    toast(`${n}곳을 바꿨어요.`);
  }

  // ---------------------------------------------------------------- 고른 글 막대
  function renderSelbar() {
    // 2.6.29: 고른 글의 글꼴·크기도 이 막대에서 바로 바꾼다(글꼴 고르기 창은 서식 줄과 같은 것을 쓴다)
    selbar.innerHTML = `
      <span class="selbar-group selbar-type" role="group" aria-label="글꼴과 글자 크기">
      <div class="selbar-font font-picker-trigger" data-font-picker="font-family"></div>
      <span class="selbar-size" title="글자 크기(pt)">
      <button type="button" data-action="size-down" title="글자 작게" aria-label="글자 작게">${icon("minus")}</button>
      <input id="selbar-size" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="글자 크기(pt)" value="10">
      <button type="button" data-action="size-up" title="글자 크게" aria-label="글자 크게">${icon("plus")}</button>
      </span></span>
      <span class="selbar-group" role="group" aria-label="글자 서식">
      <button type="button" data-action="bold" title="굵게 (${shortcutLabel("Ctrl+B")})" aria-label="굵게" aria-pressed="false">${icon("bold")}</button>
      <button type="button" data-action="italic" title="기울임 (${shortcutLabel("Ctrl+I")})" aria-label="기울임" aria-pressed="false">${icon("italic")}</button>
      <button type="button" data-action="underline" title="밑줄 (${shortcutLabel("Ctrl+U")})" aria-label="밑줄" aria-pressed="false">${icon("underline")}</button>
      <button type="button" data-action="strike" title="취소선" aria-label="취소선" aria-pressed="false"><s aria-hidden="true">가</s></button>
      <span class="selbar-pair"><button type="button" class="mark-control" data-action="text-color" title="글자 색 적용" aria-label="글자 색 적용"><span aria-hidden="true">가</span><i class="mark-color" data-text-swatch aria-hidden="true"></i></button>
      <button type="button" class="mark-menu" data-action="color-menu" title="글자 색 고르기" aria-label="글자 색 고르기" aria-haspopup="dialog" aria-expanded="false">${icon("chevronDown")}</button></span>
      <span class="selbar-pair">
      <button type="button" class="mark-control" data-action="mark" data-mark-control title="형광펜" aria-label="형광펜" aria-pressed="false">${icon("highlighter")}<span class="mark-color" data-mark-swatch aria-hidden="true"></span></button>
      <button type="button" class="mark-menu" data-action="mark-menu" title="형광펜 색 고르기" aria-label="형광펜 색 고르기" aria-haspopup="dialog" aria-expanded="false">${icon("chevronDown")}</button>
      </span>
      </span><span class="selbar-group selbar-cells" role="group" aria-label="칸 색과 선">
      <span class="selbar-pair"><button type="button" class="mark-control" data-action="cell-fill" title="칸 색 적용" aria-label="칸 색 적용">${icon("fill")}<i class="mark-color" data-cell-fill-swatch aria-hidden="true"></i></button>
      <button type="button" class="mark-menu" data-action="cell-fill-menu" title="칸 색 고르기" aria-label="칸 색 고르기" aria-haspopup="dialog" aria-expanded="false">${icon("chevronDown")}</button></span>
      <span class="selbar-pair"><button type="button" class="mark-control" data-action="cell-line" title="선 색 적용" aria-label="선 색 적용">${icon("border")}<i class="mark-color" data-cell-line-swatch aria-hidden="true"></i></button>
      <button type="button" class="mark-menu" data-action="cell-line-menu" title="선 고르기" aria-label="선 고르기" aria-haspopup="dialog" aria-expanded="false">${icon("chevronDown")}</button></span>
      </span><span class="selbar-group selbar-actions" role="group" aria-label="링크, 메모와 AI">
      <button type="button" data-action="link" title="링크">${icon("link")}</button>
      <button type="button" data-action="comment" title="메모">${icon("note")}</button>
      <button type="button" class="selbar-text" data-action="selbar-dict" title="한국어 사전에서 찾기 (${shortcutLabel("Ctrl+Shift+D")})" aria-label="한국어 사전">사전</button>
      <button type="button" class="selbar-text" data-action="selbar-proof" title="고른 글 맞춤법·띄어쓰기 검사" aria-label="맞춤법 검사">맞춤법</button>
      <button type="button" class="selbar-text" data-action="selbar-read" title="고른 글 읽어 주기" aria-label="고른 글 읽어 주기">읽기</button>
      <span class="sep"></span>
      <button type="button" class="selbar-polish" data-action="polish-selection" title="고른 글만 AI에게 보내 문장을 다듬습니다">${icon("wand")}문장 다듬기</button>
      <button type="button" class="ai-btn" data-action="menu-ai-selection" title="고른 글로 다른 AI 작업" aria-haspopup="menu">${icon("sparkles")}AI</button></span>`;
  }
  let selbarTimer = 0;
  // 미니 도구 막대: 마우스로 끄는 중이거나 Shift로 넓히는 중에는 새로 띄우지 않고, 손을 떼면 한 번만 나타난다.
  // 이미 떠 있으면 다시 튀어나오지 않고 자리만 부드럽게 옮긴다(2026-12-02 깜박임 정리)
  let selPointerDown = false, selShiftDown = false;
  editor.addEventListener("pointerdown", (e) => { if (e.button === 0) selPointerDown = true; });
  window.addEventListener("pointerup", () => { if (!selPointerDown) return; selPointerDown = false; clearTimeout(selbarTimer); selbarTimer = setTimeout(placeSelbar, 60); }, true);
  window.addEventListener("keydown", (e) => { if (e.key === "Shift") selShiftDown = true; }, true);
  window.addEventListener("keyup", (e) => { if (e.key === "Shift" && selShiftDown) { selShiftDown = false; clearTimeout(selbarTimer); selbarTimer = setTimeout(placeSelbar, 60); } }, true);
  window.addEventListener("blur", () => { selPointerDown = false; selShiftDown = false; });
  const selbarOff = () => { try { return JSON.parse(localStorage.getItem("mg.prefs") || "{}").selbar === false; } catch { return false; } };
  // 크기 칸: 칸을 누르는 순간의 선택을 기억해 두고, 값을 바꾸면 그 선택에 적용한 뒤 본문으로 돌아간다
  const selbarSize = () => $("selbar-size");
  function selbarSizeReflect(range, force = false) {
    const input = selbarSize();
    if (!input || (!force && document.activeElement === input)) return;
    const el = range && formatElement(range);
    if (el?.isConnected) input.value = String(Math.round(parseFloat(getComputedStyle(el).fontSize) * 0.75 * 2) / 2);
  }
  function selbarSizeApply() {
    const input = selbarSize();
    if (!input) return;
    const v = Number(String(input.value).replace(",", ".").replace(/[^\d.]/g, ""));
    if (!v) { input.value = ""; selbarSizeReflect(ui.lastRange); return; }
    setFontSize(v);
    reflectFormat();
  }
  selbar.addEventListener("pointerdown", (e) => { if (e.target.closest(".selbar-size input")) rememberRange(); });
  // 값은 Enter로 적용한다(↑↓는 1pt씩). 치다가 다른 곳을 누르면 적용하지 않고 원래 크기로 되돌려 보인다
  selbar.addEventListener("keydown", (e) => {
    if (e.target.id !== "selbar-size" || e.isComposing) return;
    if (e.key === "Enter") { e.preventDefault(); selbarSizeApply(); placeSelbar(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); restoreRange(); placeSelbar(); }
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      stepFontSize(e.key === "ArrowUp" ? 1 : -1);
      reflectFormat();
      selbarSizeReflect(ui.lastRange, true);
      e.target.focus({ preventScroll: true });
      e.target.select();
    }
  });
  selbar.addEventListener("click", (e) => { if (e.target.closest('[data-action="size-up"],[data-action="size-down"]')) setTimeout(() => selbarSizeReflect(ui.lastRange, true), 30); });
  // 막대 밖(도구 줄 등)으로 초점이 나가면 막대를 다시 맞춘다
  selbar.addEventListener("focusout", (e) => { if (!selbar.contains(e.relatedTarget)) { clearTimeout(selbarTimer); selbarTimer = setTimeout(placeSelbar, 60); } });
  function placeSelbar() {
    if (selbarOff() || ai.busy) { hideSelbar(); return; }
    // 막대 안의 글꼴·크기 칸에 글을 치는 동안에는 선택이 그 칸으로 옮겨 가도 막대를 그대로 둔다
    if (!selbar.hidden && selbar.contains(document.activeElement) && document.activeElement !== document.body) return;
    if (selbar.hidden && (selPointerDown || selShiftDown)) return;
    const r = activeRange();
    // 2.6.40: 표에서 칸을 골랐으면(끌기·Shift·F5) 글자 서식과 함께 칸 색·선 단추를 띄운다
    const cells = selbarCells();
    selbar.classList.toggle("cells", !!cells);
    if (!cells && (!r || r.collapsed || !r.toString().trim() || window.MGObjects?.selected) || !r || sheet.open || document.body.classList.contains("read-picking") || document.querySelector(".read-scope:not([hidden])")) { hideSelbar(); return; }
    const rects = cells ? cellRows(cells) : [...r.getClientRects()].filter((x) => x.width || x.height);
    if (!rects.length) { hideSelbar(); return; }
    const first = scaledEditorRect(rects[0]), last = scaledEditorRect(rects[rects.length - 1]);
    const c = canvas.getBoundingClientRect();
    if (last.bottom < c.top || first.top > c.bottom) { hideSelbar(); return; }
    const wasHidden = selbar.hidden;
    selbar.hidden = false;
    const availableWidth = Math.max(0, Math.min(c.right, innerWidth) - Math.max(0, c.left) - 16);
    selbar.style.maxWidth = `${availableWidth}px`;
    selbar.classList.toggle("two-rows", availableWidth < 404);
    // 좁은 창(휴대폰 등)에서는 글꼴·크기 칸을 빼고, 위 도구 줄의 글꼴·크기를 쓴다
    // 2.6.30: 글꼴 칸이 넓어져(굵기 이름까지 보이게) 한 줄에 다 안 들어가면 두 줄로 접히지 않게 글꼴·크기 칸을 뺀다
    selbar.classList.remove("no-type");
    const typeGroup = selbar.querySelector(".selbar-type"), lastGroup = selbar.querySelector(cells ? ".selbar-cells" : ".selbar-actions");
    const wrapped = !!typeGroup && !!lastGroup && Math.abs(lastGroup.offsetTop - typeGroup.offsetTop) > 4;
    selbar.classList.toggle("no-type", availableWidth < 640 || wrapped);
    if (!selbar.classList.contains("no-type")) { window.MGFontPicker?.refresh(); selbarSizeReflect(r); }
    reflectMark();
    if (cells) reflectCellSwatches();
    for (const [cmd, act] of [["bold", "bold"], ["italic", "italic"], ["underline", "underline"], ["strikeThrough", "strike"]]) selbar.querySelector(`[data-action="${act}"]`)?.setAttribute("aria-pressed", cmd === "bold" ? boldState(r) : document.queryCommandState(cmd));
    const w = selbar.offsetWidth, h = selbar.offsetHeight;
    const mid = (Math.min(first.left, last.left) + Math.max(first.right, last.right)) / 2;
    const x = Math.max(Math.max(0, c.left) + 8, Math.min(mid - w / 2, Math.min(c.right, innerWidth) - w - 8));
    // 고른 글과 붙지 않게 한 줄 정도 띄운다(2026-12-08). 표 전체가 잡혀 위에 ‘표’ 이름표가 떠 있으면 그만큼 더 띄운다
    const gap = cells && window.MGObjects?.frameTable ? 40 : 24;
    let y = first.top - h - gap;
    const below = y < c.top + 6;
    if (below) y = last.bottom + gap;
    selbar.classList.toggle("below", below);
    selbar.style.left = `${x}px`;
    const bottom = Math.min(c.bottom, window.innerHeight - 32);
    selbar.style.top = `${Math.max(4, Math.min(y, bottom - h - 6))}px`;
    if (wasHidden) { selbar.classList.remove("gliding"); selbar.style.animation = "none"; void selbar.offsetWidth; selbar.style.animation = ""; }
    else selbar.classList.add("gliding");
  }
  function hideSelbar() { selbar.hidden = true; }
  // 고른 칸 블록(통째로 고른 표면 모든 칸). 칸이 없으면 null
  function selbarCells() {
    const block = window.MGObjects?.cellBlock?.();
    const list = block?.cells.filter((cell) => editor.contains(cell));
    if (list?.length) return list;
    const table = window.MGObjects?.selected;
    return table?.tagName === "TABLE" && editor.contains(table) ? [...table.rows].flatMap((row) => [...row.cells]) : null;
  }
  // 고른 칸들을 둘러싼 맨 윗줄·맨 아랫줄 상자(막대 자리 계산용)
  function cellRows(cells) {
    const boxes = cells.map((cell) => cell.getBoundingClientRect()).filter((x) => x.width || x.height);
    if (!boxes.length) return [];
    const left = Math.min(...boxes.map((x) => x.left)), right = Math.max(...boxes.map((x) => x.right));
    const top = Math.min(...boxes.map((x) => x.top)), bottom = Math.max(...boxes.map((x) => x.bottom));
    return [new DOMRect(left, top, right - left, 1), new DOMRect(left, bottom - 1, right - left, 1)];
  }
  function reflectCellSwatches() {
    const prefs = window.MGRibbon?.cellPrefs;
    if (!prefs) return;
    selbar.querySelector("[data-cell-fill-swatch]")?.style.setProperty("background", prefs.fill);
    selbar.querySelector("[data-cell-line-swatch]")?.style.setProperty("background", prefs.line);
  }
  // 칸을 고르거나 풀면(끌기를 마칠 때·Shift+방향키·F5·메뉴) 막대를 다시 맞춘다
  document.addEventListener("mg:object-font-selection", () => { clearTimeout(selbarTimer); selbarTimer = setTimeout(placeSelbar, 60); });
  document.addEventListener("mg:cell-style", () => { if (!selbar.hidden) reflectCellSwatches(); });

  // ---------------------------------------------------------------- AI
  const AI_ACTIONS = [
    { id: "polish", icon: "wand", label: "문장 다듬기", sub: "뜻은 그대로, 더 읽기 쉽게" },
    { id: "proof", icon: "proof", label: "AI 교정", sub: "호응·중복·문장 흐름 검토" },
    { id: "shorter", icon: "compress", label: "간결하게", sub: "군더더기를 덜어 내기" },
    { id: "continue", icon: "textAppend", label: "이어 쓰기", sub: "같은 문체로 다음 문단" },
    { id: "summary", icon: "summary", label: "핵심 요약", sub: "주장과 근거를 간추리기" },
    { id: "review", icon: "branch", label: "논리 흐름 검토", sub: "건너뛴 단계와 약한 근거 찾기" },
    { id: "translate", icon: "globe", label: "번역", sub: "옮길 언어를 골라 옮기기" },
    { id: "write", icon: "writeAI", label: "글 써서 넣기", sub: "요청한 글을 문서 안에 바로" },
    { id: "table", icon: "tableAI", label: "표 만들어 넣기", sub: "내용을 표로 정리해 넣기" },
    { id: "image", icon: "imageAI", label: "그림 만들어 넣기", sub: "설명대로 그림을 그려 넣기" },
    { id: "fill", icon: "tableAI", label: "이 문서 양식 채우기", sub: "빈 칸을 알맞은 자리에 채우기" },
  ];
  const ai = { status: null, history: [], busy: null, scope: "document", scopeChosen: false, scopeRevision: 0, freshScope: false, target: null, targetText: "", turn: 0 };
  const PROVIDER_ORDER = ["anthropic", "openai", "gemini", "xai"];

  async function loadAIStatus() {
    try { ai.status = await host.ai.status(); } catch { ai.status = null; }
    renderAIHead();
    renderAIHome();
  }
  function renderAIHead() {
    const st = ai.status;
    const cur = st?.current;
    $("ai-who").innerHTML = st?.ready
      ? `<span class="tile">${brand(cur.id)}</span><span class="who-text"><strong>${esc(cur.label)}</strong><small>${esc(cur.model)}</small></span>${icon("chevronDown")}`
      : `<span class="tile empty">${icon("sparkles")}</span><span class="who-text"><strong>AI 연결하기</strong><small>Claude · ChatGPT · Gemini · Grok</small></span>${icon("chevronRight")}`;
    $("ai-new").hidden = !ai.history.length && !$("ai-thread").childElementCount;
  }
  function renderAIHome() {
    const home = $("ai-home");
    if ($("ai-thread").childElementCount) { home.innerHTML = ""; return; }
    const ready = ai.status?.ready;
    const guide = window.MGModelGuide.home(ai.status?.current);
    if (isAndroid && !wideAndroid.matches) {
      const reviews = AI_ACTIONS.filter(a => ["proof", "review"].includes(a.id));
      const writing = AI_ACTIONS.filter(a => !reviews.includes(a));
      function actionButton(a, details = false) {
        const label = a.id === "review" ? "논리 검토" : a.label;
        return `<button type="button" data-ai-action="${a.id}"><span class="ai-action-icon">${icon(a.icon)}</span><span><strong>${esc(label)}</strong>${details ? `<small>${esc(a.sub)}</small>` : ""}</span></button>`;
      }
      home.innerHTML = `${guide}<h3>문서 검토</h3><div class="mobile-ai-reviews">${reviews.map(a => actionButton(a, true)).join("")}</div>
        <h3>글쓰기 도구</h3><div class="mobile-ai-writing">${writing.map(a => actionButton(a)).join("")}</div>
        ${ready ? (window.MGPolicy?.line(ai.status.current?.id) || "") + (window.MGTeam?.chip() || "") : ""}`;
      return;
    }
    const orbit = `<div class="ai-orbit">${PROVIDER_ORDER.map((id) => `<span class="tile">${brand(id)}</span>`).join("")}</div>`;
    const actions = `<div class="ai-section-title">빠른 작업</div><div class="group ai-actions">${AI_ACTIONS.map((a) => `<button type="button" class="row" data-ai-action="${a.id}"><span class="row-icon">${icon(a.icon)}</span><span class="row-title"><strong>${a.label}</strong><span class="row-sub">${a.sub}</span></span><span class="row-chevron">${icon("chevronRight")}</span></button>`).join("")}</div>`;
    home.innerHTML = ready
      ? `<div class="ai-hero" style="padding-bottom:6px"><h2>무엇을 도와드릴까요?</h2><p>글을 고르고 작업을 누르거나, 아래 칸에 직접 부탁해 보세요.</p>${window.MGPolicy?.line(ai.status?.current?.id) || ""}${window.MGTeam?.chip() || ""}</div>${guide}${actions}`
      : `<div class="ai-hero">${orbit}<h2>AI와 함께 쓰기</h2><p>Claude, ChatGPT, Gemini, Grok 가운데 쓰는 AI의 API 키를 넣으면 문서 안에서 바로 다듬고 요약해요.</p><button type="button" class="btn primary" data-action="ai-settings">AI 연결하기</button></div>${guide}${actions}`;
  }
  wideAndroid?.addEventListener("change", renderAIHome);
  function resetAIThread() {
    ai.history = [];
    ai.turn++;
    if (ai.busy) {
      cancelAI();
      // 이전 연결이 응답하지 않아도 새 대화와 다음 문서는 즉시 사용할 수 있다.
      ai.busy = null;
      ai.designCancel = null;
      setSending(false);
    }
    ai.target = null;
    ai.targetText = "";
    ai.freshScope = false;
    $("ai-thread").innerHTML = "";
    CSS.highlights?.delete("ai-target");
    renderAIHome();
    renderAIHead();
    updateScopeNote();
  }

  function contextFor(scope) {
    if (scope === "document") return { text: editor.innerText.trim(), range: null };
    if (scope === "selection") {
      const r = ui.lastRange && !ui.lastRange.collapsed && editor.contains(ui.lastRange.startContainer) ? ui.lastRange.cloneRange() : null;
      return { text: r ? r.toString().trim() : "", range: r };
    }
    return { text: "", range: null };
  }
  function setScope(scope, chosen = true) {
    ai.scope = scope;
    ai.scopeChosen = chosen;
    // 같은 '고른 부분'도 다시 누르면 새로 선택한 글만 요청에 담는다.
    if (chosen) {
      ai.scopeRevision++;
      ai.freshScope = true;
    }
    setSeg($("scope-seg"), (b) => b.dataset.scope === scope);
    updateScopeNote();
  }
  function updateScopeNote() {
    if (ui.inspector !== "ai") return;
    const selected = contextFor("selection");
    const count = Array.from(selected.text).length;
    const quick = $("ai-polish-selection");
    quick.hidden = !count || !!ai.busy;
    if (count) quick.querySelector("small").textContent = "고른 글 " + nf(count) + "자";
    const n = ai.scope === "selection" ? count : Array.from(contextFor(ai.scope).text).length;
    $("scope-note").textContent = ai.history.length && !ai.freshScope ? "이어서 묻기" : ai.scope === "none" ? "문서 글은 보내지 않아요" : ai.scope === "document" ? `문서 전체 ${nf(n)}자를 보내요` : n ? `고른 글 ${nf(n)}자를 보내요` : "본문에서 글을 골라 주세요";
  }

  function renderMarkdownLite(text) {
    return esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/^#{1,6}\s+/gm, "");
  }
  function renderAIReply(text) {
    return window.MGAI?.hasTable(text) ? `<div class="md">${window.MGAI.markdownToHtml(text)}</div>` : renderMarkdownLite(text);
  }

  // 번역할 언어 고르기(사용자 요청 2026-11-29 “번역을 언어를 선택할 수 있게”). 지난번 언어를 기억한다
  const LANGS = ["영어", "한국어", "일본어", "중국어(간체)", "중국어(번체)", "스페인어", "프랑스어", "독일어", "베트남어", "태국어", "인도네시아어", "러시아어", "포르투갈어", "이탈리아어", "아랍어", "몽골어"];
  function pickLanguage() {
    return new Promise((resolve) => {
      const last = localStorage.getItem("mg.translateLang") || "영어";
      openSheet({
        html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph ai">${icon("globe")}</div><h2>어느 언어로 옮길까요?</h2><p class="lead">고른 글을 AI가 옮겨요. 고른 글이 없으면 문서 전체를 옮겨요.</p></div>
          <div class="lang-grid">${LANGS.map((l) => `<button type="button" class="lang-chip" data-lang="${esc(l)}" aria-pressed="${l === last}">${esc(l)}</button>`).join("")}</div>
          <label class="field"><span>목록에 없는 언어</span><input class="input" name="other" placeholder="예: 우즈베크어, 라틴어, 영어(영국식)" maxlength="30"></label></div>
          <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${icon("globe")} 옮기기</button></div>`,
        onOpen: (f) => {
          const grid = f.querySelector(".lang-grid");
          grid.onclick = (e) => { const b = e.target.closest("[data-lang]"); if (!b) return; grid.querySelectorAll(".lang-chip").forEach((x) => x.setAttribute("aria-pressed", x === b)); f.elements.other.value = ""; };
          grid.ondblclick = (e) => { if (e.target.closest("[data-lang]")) f.requestSubmit(); };
          setTimeout(() => grid.querySelector('[aria-pressed="true"]')?.focus(), 30);
        },
        onCancel: () => resolve(null),
        onSubmit: (d) => {
          const other = String(d.get("other") || "").trim();
          const l = other || $("sheet-form").querySelector('.lang-chip[aria-pressed="true"]')?.dataset.lang;
          if (!l) throw new Error("옮길 언어를 골라 주세요.");
          localStorage.setItem("mg.translateLang", l);
          resolve(l);
        },
      });
    });
  }

  function polishSelection() {
    if (ai.busy) { toast("진행 중인 AI 작업을 마친 뒤 다시 눌러 주세요."); return; }
    const selected = contextFor("selection");
    if (!selected.text) { toast("다듬을 글을 먼저 골라 주세요.", "warn"); return; }
    clearTimeout(selbarTimer);
    hideSelbar();
    setScope("selection");
    return runAI({ action: "polish" });
  }
  async function runAI({ action = "chat", prompt = "", noImage = false, lang = null }) {
    if (action === "review" && window.MGPeerReview) return window.MGPeerReview.open();
    if (action === "proof") { window.MGAIProof?.open(); return; }
    if (ai.busy) return;
    // 설정을 확인하는 동안 선택이 다른 곳으로 옮겨져도, 누를 때 고른 글만 보낸다.
    const requestTurn = ai.turn, scopeRevision = ai.scopeRevision;
    const continuing = action === "chat" && ai.history.length > 0 && !ai.freshScope;
    const requested = ai.scope === "selection" && !continuing
      ? { ...contextFor("selection"), turn: doc.turn } : null;
    if (requested && !requested.text) { toast("본문에서 글을 다시 골라 주세요.", "warn"); return; }
    const design = action === "chat" && window.MGDesign?.isRequest(prompt);
    if (design && doc.settings.readOnly) { toast("읽기 전용 문서에서는 서식을 바꿀 수 없습니다.", "warn"); return; }
    if (design && (ai.scope === "none" || ai.scope === "selection" && !contextFor("selection").text)) {
      toast("서식을 적용할 글을 고르거나 ‘문서 전체’를 선택해 주세요.", "warn"); return;
    }
    // 그림 부탁은 글 AI에게 보내지 않고, 그릴 AI·그림 모델·요금·시간을 묻는 카드로 연다
    // (사용자 제보 2026-11-29: 글 AI가 “아이콘도 이미지라 문결 안에서는 만들 수 없어요”라고 답하던 일)
    if (!design && action === "chat" && !noImage && window.MGAI?.looksLikeImageAsk(prompt)) {
      const prev = continuing ? [...ai.history].reverse().find((h) => h.role === "assistant")?.text || null : null;
      window.MGAI.imageAsk(prompt.trim(), { prev });
      $("prompt").value = ""; autoGrow();
      return;
    }
    if (action === "translate" && !lang) { lang = await pickLanguage(); if (!lang) return; }
    const job = action === "translate" ? "translate" : "text";
    const team = window.MGTeam;
    if (!design && !team?.team && typeof host.ai?.team === "function") await team?.loadTeam();
    const assignment = team?.team?.jobs?.[job];
    const together = !design && (assignment?.picks?.length || 0) > 1;
    if (!ai.status?.ready) await loadAIStatus();
    if (requestTurn !== ai.turn || scopeRevision !== ai.scopeRevision) return;
    if (!ai.status?.ready && !assignment?.using) { openAISetup(); return; }
    if (ai.busy) return;
    if (requested && (requested.turn !== doc.turn || !editor.contains(requested.range.commonAncestorContainer) ||
        requested.range.toString().trim() !== requested.text)) {
      toast("고른 글이 바뀌었어요. 다시 골라 주세요.", "warn"); return;
    }
    if (ui.inspector !== "ai") setInspector("ai");
    const follow = !design && continuing;
    const scope = requested ? "selection" : ai.scope;
    if (action !== "chat" && scope === "none") {
      toast("AI에 보낼 글을 ‘고른 부분’이나 ‘문서 전체’에서 선택해 주세요.", "warn");
      return;
    }
    if (!follow && scope === "selection" && !requested && !contextFor("selection").text) {
      toast("본문에서 글을 다시 골라 주세요.", "warn"); return;
    }
    if (!follow && scope !== ai.scope) setScope(scope);
    const ctx = follow ? { text: "", range: null } : requested || contextFor(scope);
    if (!follow && scope !== "none" && !ctx.text) { toast("문서에 글이 없어요.", "warn"); return; }
    const meta = AI_ACTIONS.find((a) => a.id === action);
    // 받침(ㄹ 빼고)이 있으면 ‘으로’: 영어로, 중국어(간체)로, 라틴어로
    const ro = (w) => { const c = String(w).replace(/[^가-힣]+$/, "").slice(-1).charCodeAt(0); const j = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0; return j && j !== 8 ? "으로" : "로"; };
    const shown = prompt.trim() || (action === "translate" && lang ? `${lang}${ro(lang)} 번역` : meta?.label) || "";
    if (!shown) return;
    if (!follow && (!design || ai.freshScope) && ai.history.length) resetAIThread();
    ai.freshScope = false;
    $("ai-home").innerHTML = "";
    const thread = $("ai-thread");
    const user = document.createElement("div");
    user.className = "msg msg-user";
    user.innerHTML = `<div class="bubble">${esc(shown)}</div>${!follow && ctx.text ? `<div class="ctx">${scope === "document" ? "문서 전체" : "고른 글"} ${nf(Array.from(ctx.text).length)}자</div>` : ""}`;
    thread.append(user);
    const cur = ai.status?.providers?.find(provider => provider.id === assignment?.using) || ai.status?.current;
    const msg = document.createElement("div");
    msg.className = "msg msg-ai";
    const who = together
      ? `<span class="tile sm">${icon("sparkles")}</span><b>공동 검토 중</b><span>${esc(assignment.usingLabel || "선택한 AI 연결 확인")}</span>`
      : `<span class="tile sm">${brand(cur?.id || assignment?.using)}</span><b>${esc(cur?.label || assignment?.usingLabel || "AI")}</b><span>${esc(cur?.model || "")}</span>`;
    msg.innerHTML = `<div class="who">${who}</div><div class="body"><span class="thinking"><i></i><i></i><i></i></span></div>`;
    thread.append(msg);
    renderAIHead();
    const scroll = () => { $("ai-scroll").scrollTop = $("ai-scroll").scrollHeight; };
    scroll();
    if (!follow) {
      ai.target = scope === "selection" ? ctx.range : null;
      ai.targetText = ai.target ? ai.target.toString() : "";
      ai.targetTurn = doc.turn;
      if (ai.target && CSS.highlights) CSS.highlights.set("ai-target", new Highlight(ai.target));
    }
    const id = `r${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    ai.busy = id;
    setSending(true);
    if (action === "chat") $("prompt").value = "";
    autoGrow();
    const body = msg.querySelector(".body");
    let acc = "";
    let raf = 0;
    const paint = () => { raf = 0; body.innerHTML = `${renderAIReply(acc)}<span class="caret"></span>`; scroll(); };
    const turn = ai.turn;
    if (design) {
      const controller = new AbortController();
      ai.designCancel = () => controller.abort();
      try {
        const summary = await window.MGDesign.run({id, prompt, selection:ctx.range, scope, signal:controller.signal,
          status:text => { if (turn === ai.turn) body.textContent = text; }});
        if (turn === ai.turn) {
          body.textContent = summary;
          ai.history.push({role:"user",text:shown}, {role:"assistant",text:summary});
        }
      } catch (error) {
        if (turn === ai.turn) body.textContent = error instanceof SyntaxError ? "AI가 서식 정보를 올바르게 보내지 않았습니다. 다시 요청해 주세요." : error.message;
      } finally {
        if (ai.busy === id) {
          ai.designCancel = null; ai.busy = null; setSending(false);
          CSS.highlights?.delete("ai-target");
          renderAIHead(); updateScopeNote(); scroll();
        }
      }
      return;
    }
    if ((cur?.id === "local" || together && assignment.picks.includes("local")) && host.local) {
      host.local.onProgress((info) => {
        if (acc || turn !== ai.turn) return;
        const pct = info.total ? ` ${Math.round((info.done / info.total) * 100)}%` : "";
        const label = { engine: "실행기를 받는 중(처음 한 번)", unpack: "실행기를 푸는 중", verify: "받은 파일을 확인하는 중", load: "모델을 메모리에 올리는 중" }[info.phase] || "준비하는 중";
        body.innerHTML = `<span class="thinking"><i></i><i></i><i></i></span> <span class="local-note">${label}${pct}</span>`;
      });
    }
    const started = performance.now();
    let res;
    try {
      res = await host.ai.ask(id, { action, prompt, context: ctx.text, scope, title: scope === "none" ? "" : doc.title, lang, history: follow ? ai.history : [] }, (piece) => {
        if (turn !== ai.turn || ai.busy !== id) return;
        acc += piece;
        if (!raf) raf = requestAnimationFrame(paint);
      });
    } catch {
      res = { ok: false, error: "AI 연결이 끊겼어요. 다시 시도해 주세요." };
      if (turn === ai.turn && action === "chat" && !$("prompt").value) { $("prompt").value = prompt; autoGrow(); }
    } finally {
      cancelAnimationFrame(raf);
      if (ai.busy === id) {
        ai.busy = null;
        setSending(false);
      }
    }
    if (turn !== ai.turn) return;
    if (!res.ok) {
      if (acc && res.code === "cancelled") { body.innerHTML = renderAIReply(acc); }
      else {
        msg.querySelector(".who").remove();
        body.outerHTML = `<div class="msg-error">${icon("alert")}<div>${esc(res.error)}${res.code === "key" || res.code === "setup" || res.code === "model" ? ' <button type="button" class="link-button" data-action="ai-settings">AI 설정 열기</button>' : ""}</div></div>`;
      }
      scroll();
      return;
    }
    body.innerHTML = renderAIReply(res.text);
    if (res.collaboration?.participants?.length > 1) {
      const names = res.collaboration.participants.map(p => [p.label, p.model].filter(Boolean).join(" ")).join(" · ");
      msg.querySelector(".who").innerHTML = `<span class="tile sm">${icon("sparkles")}</span><b>공동 검토</b><span>${esc(names)}</span>`;
    } else {
      // 기능별 지정이나 재시도로 기본 AI와 실제 응답자가 다를 수 있다.
      const provider = res.provider || cur?.id;
      const actual = ai.status?.providers?.find(p => p.id === provider);
      const model = res.verifiedModel || res.model || actual?.model || "";
      msg.querySelector(".who").innerHTML = `<span class="tile sm">${brand(provider)}</span><b>${esc(actual?.label || provider || "AI")}</b><span>${esc(model)}</span>`;
    }
    const elapsed = document.createElement("small");
    elapsed.title = "요청부터 답변 완료까지 걸린 시간";
    elapsed.textContent = `${((performance.now() - started) / 1000).toFixed(1)}초`;
    msg.querySelector(".who").append(elapsed);
    if (follow) ai.history.push({ role: "user", text: prompt.trim() });
    else ai.history = [{ role: "user", text: res.first }];
    ai.history.push({ role: "assistant", text: res.text });
    const isText = res.kind === "text" && !follow;
    msg.classList.toggle("text-result", isText);
    const acts = document.createElement("div");
    acts.className = "msg-actions";
    const add = (label, ic, fn, primary = false) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `chip${primary ? " primary" : ""}`;
      b.innerHTML = `${icon(ic)}${esc(label)}`;
      b.onclick = () => Promise.resolve().then(fn).catch(report);
      acts.append(b);
    };
    const canReplace = isText && action !== "continue" && !window.MGAI?.hasTable(res.text) && ai.target && ai.targetTurn === doc.turn;
    if (canReplace) add("고른 글 바꾸기", "swap", () => replaceTarget(res.text), true);
    if (action === "continue") add("문서에 이어 붙이기", "insertBelow", () => appendText(res.text, true), true);
    else if (!canReplace) add(window.MGAI?.hasTable(res.text) ? "표로 넣기" : "문서에 넣기", window.MGAI?.hasTable(res.text) ? "table" : "insertBelow", () => { restoreRange(); if (window.MGFill?.insertAnswer(res.text)) return; window.MGAI.insertMarkdown(res.text); }, true);
    add("커서 자리에 넣기", "cursor", () => insertAtCursor(res.text));
    if (window.MGFill?.isForm()) add("양식 칸에 채우기", "tableAI", () => window.MGFill.fillFrom(res.text));
    add("복사", "copy", async () => { await navigator.clipboard.writeText(res.text); toast("복사했어요."); });
    // 그림 이야기를 나눈 대화면 답의 설명으로 바로 그릴 수 있게
    const imageTalk = window.MGAI && [prompt, ...ai.history.filter((h) => h.role === "user").map((h) => h.text)].some((t) => window.MGAI.looksLikeImageAsk(t) || /그림|이미지|아이콘|로고|일러스트/.test(String(t || "")));
    if (imageTalk) add("그림으로 만들기", "imageAI", () => window.MGAI.imageAsk(res.text.slice(0, 1500), { quiet: true }));
    msg.append(acts);
    renderAIHead();
    updateScopeNote();
    scroll();
  }
  function textToParas(text) { return text.split(/\n{2,}/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join(""); }
  // 2.6.33: AI 답을 골라 복사하면 글과 문단 나눔만 옮긴다. 화면용 글꼴·크기·색(13.5px·#1D1D1F)까지 문서로 따라 들어가
  // 붙인 글만 굵기·크기가 달라 보였다(2026-12-11). 붙이면 붙인 자리의 글자 모양을 따른다
  $("ai-thread").addEventListener("copy", (e) => {
    const sel = getSelection();
    const text = (String(sel) || (sel.rangeCount ? sel.getRangeAt(0).toString() : "")).replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
    if (!text.trim() || !e.clipboardData || e.defaultPrevented) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", text.trim());
    e.clipboardData.setData("text/html", textToParas(text.trim()));
  });
  // 한글의 장평/낱말 상자는 한 줄 단위로 배치된다. 이 안에 AI 답 전체를 넣으면
  // 표 칸 밖으로 나가거나 한 쪽보다 긴 상자가 생긴다. 양끝의 원래 글은 따로 남긴다.
  function wrapAISelection(range) {
    const edge = node => node.nodeType === 1 ? node : node.parentElement;
    const boxes = new Set();
    for (const node of [range.startContainer, range.endContainer]) {
      for (let el = edge(node); el && el !== editor; el = el.parentElement) {
        const style = el.style;
        if (el.matches(".hwp-word,.hwp-cond") || style.whiteSpace === "pre" || style.whiteSpace === "nowrap" || style.getPropertyValue("text-wrap-mode") === "nowrap" || style.overflowWrap === "normal") boxes.add(el);
        if (el.matches("td,th")) break;
      }
    }
    for (const box of boxes) {
      if (box.tagName === "SPAN") {
        // 남긴 글은 원래의 장평과 글꼴을 유지한다. 선택된 부분만 낱말 상자에서 푼다.
        const split = after => {
          const node = after ? range.endContainer : range.startContainer;
          if (!box.contains(node)) return;
          const part = document.createRange();
          part.selectNodeContents(box);
          if (after) part.setStart(node, range.endOffset); else part.setEnd(node, range.startOffset);
          if (!part.toString() && !part.cloneContents().querySelector("br,img,sup")) return;
          const keep = box.cloneNode(false);
          keep.removeAttribute("id");
          keep.append(part.extractContents());
          if (after) box.after(keep); else box.before(keep);
        };
        split(true);
        split(false);
      }
      if (box.classList.contains("hwp-cond")) {
        for (const prop of ["font-stretch", "--hm", "--hr"]) box.style.removeProperty(prop);
      }
      box.classList.remove("hwp-cond", "hwp-word");
      box.style.whiteSpace = "pre-wrap";
      box.style.overflowWrap = "anywhere";
    }
  }
  function replaceTarget(text) {
    const t = ai.target;
    if (!t || ai.targetTurn !== doc.turn || !editor.contains(t.startContainer) || !editor.contains(t.endContainer) || t.toString() !== ai.targetText) throw new Error("고른 글이 그사이 바뀌었어요. 다시 골라서 해 주세요.");
    const answer = text.replace(/\r\n?/g, "\n").trim();
    if (!answer) throw new Error("바꿀 글이 없어요.");
    if (doc.settings.readOnly || !editor.isContentEditable) throw new Error("읽기 전용 문서에서는 글을 바꿀 수 없어요.");
    const at = n => n.nodeType === 1 ? n : n.parentElement;
    const first = at(t.startContainer), last = at(t.endContainer);
    const selected = t.cloneContents();
    if (first.closest("td,th") !== last.closest("td,th") || selected.querySelector("table,td,th")) throw new Error("표 안에서는 한 칸씩 글을 골라 주세요.");
    if (first.closest(".locked") || last.closest(".locked") || selected.querySelector(".locked")) throw new Error("잠긴 글은 바꿀 수 없어요.");
    selectRange(t, true);
    const replace = range => {
      record();
      const before = range.cloneRange(), after = range.cloneRange();
      before.collapse(true); before.setStart(editor, 0);
      after.collapse(false); after.setEnd(editor, editor.childNodes.length);
      const left = before.toString().length, right = after.toString().length;
      selectRange(range);
      // 요소 경계에서 고른 경우 앞 글자 대신 선택 안의 첫 글자 모양을 쓴다.
      const multiline = answer.includes("\n");
      const source = multiline && textRuns(editor).parts.find(part => part.end > left)?.node;
      const owner = source?.parentElement?.closest('[style*="font-family"],font[face],[data-hwp-char]');
      const mark = owner?.dataset.hwpChar;
      const face = owner?.dataset.fontFace;
      const startStyle = source ? getComputedStyle(source.parentElement) : null;
      const startFont = startStyle && {
        fontFamily: firstFamily(startStyle.fontFamily), fontSize: startStyle.fontSize,
        fontWeight: startStyle.fontWeight, fontStyle: startStyle.fontStyle
      };
      const applied = multiline ? insertAdopted(textToParas(answer), source || range) : exec("insertText", answer);
      if (!applied) throw new Error("글을 바꾸지 못했어요. 편집할 위치를 확인해 주세요.");
      // Chromium은 끝의 새 문단을 바로 뒤 글의 상자 안으로 합칠 수 있다.
      const { parts, text: body } = textRuns(editor);
      let added = rangeFor(parts, left, body.length - right);
      if (added) {
        wrapAISelection(added);
        if (startFont) {
          // Chromium이 앞뒤 문단을 합치며 버린 글자 모양은 새 글에만 복구한다.
          const end = body.length - right;
          for (const {node, start, end:to} of textRuns(editor).parts) {
            if (start >= end || to <= left || !node.length) continue;
            const parent = node.parentElement;
            const cs = getComputedStyle(parent);
            if (!mark && !face && cs.fontWeight === startFont.fontWeight && cs.fontSize === startFont.fontSize &&
                cs.fontStyle === startFont.fontStyle && firstFamily(cs.fontFamily) === startFont.fontFamily) continue;
            if (to > end) node.splitText(end - start);
            const part = start < left ? node.splitText(left - start) : node;
            const span = document.createElement("span");
            span.style.fontFamily = cssFamily(startFont.fontFamily);
            span.style.fontSize = parseFloat(startFont.fontSize) * .75 + "pt";
            span.style.fontWeight = startFont.fontWeight;
            span.style.fontStyle = startFont.fontStyle;
            if (mark) span.dataset.hwpChar = mark;
            if (face) span.dataset.fontFace = face;
            part.replaceWith(span);
            span.append(part);
            if (mark) window.MGHwpChar.formatText(part);
          }
          added = rangeFor(textRuns(editor).parts, left, end);
        }
        added.collapse(false);
        selectRange(added);
      }
      window.MGHwpFit?.fit();
      commit();
      CSS.highlights?.delete("ai-target");
      ai.target = null;
      toast(shortcutLabel("고른 글을 바꿨어요. 되돌리려면 Ctrl+Z"));
    };
    if (!window.MGNotes?.guardMutation(replace, { range: t })) replace(t);
  }
  function appendText(text, afterTarget) {
    const r = document.createRange();
    const anchor = afterTarget && ai.target && editor.contains(ai.target.endContainer) ? getBlock(ai.target.endContainer) : null;
    if (anchor) r.setStartAfter(anchor); else r.selectNodeContents(editor);
    r.collapse(anchor ? true : false);
    selectRange(r, true);
    insertAdopted(textToParas(text), r);
    toast("문서에 넣었어요.");
  }
  function insertAtCursor(text) {
    restoreRange();
    if (window.MGAI?.hasTable(text)) { window.MGAI.insertMarkdown(text); return; }
    if (/\n/.test(text.trim())) insertAdopted(textToParas(text), activeRange()); else exec("insertText", text.trim());
  }
  function cancelAI() {
    ai.designCancel?.();
    if (ai.busy) {
      try { Promise.resolve(host.ai.cancel(ai.busy)).catch(report); } catch (error) { report(error); }
    }
  }
  function setSending(on) {
    if (on) hideSelbar();
    updateScopeNote();
    const send = $("send");
    send.classList.toggle("stop", on);
    send.innerHTML = icon(on ? "stop" : "arrowUp");
    send.title = on ? "멈추기 (Esc)" : "보내기 (Enter)";
  }
  function autoGrow() {
    const t = $("prompt");
    t.style.height = "auto";
    t.style.height = `${Math.min(132, t.scrollHeight)}px`;
  }
  function aiActionMenu(anchor, fromSelection = false) {
    showMenu(anchor, AI_ACTIONS.map((a) => ({ label: a.label, icon: a.icon, run: () => { if (fromSelection && a.id === "polish") return polishSelection(); if (fromSelection) setScope("selection"); return window.MGAI?.handles(a.id) ? window.MGAI.quick(a.id) : runAI({ action: a.id }); } })).concat(fromSelection ? ["-", { label: "직접 묻기…", icon: "bubble", run: () => { setScope("selection"); setInspector("ai"); setTimeout(() => $("prompt").focus(), 50); } }] : []), { title: fromSelection ? "고른 글을 AI에게" : "빠른 작업" });
  }

  // AI 연결 시트
  function modelStorageRow(kind, directory, busy) {
    if (!directory) return "";
    return `<div class="model-storage-row"><div><strong>모델 다운로드 폴더</strong><span>${esc(directory)}</span></div>
      <button type="button" class="pill" data-model-storage="${kind}"${busy ? " disabled" : ""}>폴더 변경…</button></div>`;
  }

  async function openAISetup(focus) {
    if ((isAndroid || host.platform === "web") && window.MGAndroidCloudSetup) return window.MGAndroidCloudSetup(focus);
    await loadAIStatus().catch(() => {});
    const st = ai.status || { providers: [] };
    let chosen = focus || st.provider || "anthropic";
    if (chosen === "chatgpt-plan") return window.MGChatGPTPlan.open();
    // 2026-12-02 사용자 “리프레시 되는 것도 있고 … ai 설정도 그렇고”: 예전에는 누를 때마다·받는 중 진행률이 바뀔 때마다
    // 창 전체(sheetForm.innerHTML)를 다시 그려 깜박이고 스크롤이 맨 위로 돌아갔다. 이제 틀(옆 목록·본문)은 한 번만 만들고,
    // 옆 목록은 글자만 고치고, 본문은 AI를 바꿀 때만 새로 그리며, 진행률·연결 시험·쓰는 모델 표시는 그 자리만 고친다.
    // 키가 있으면 모델 목록을 저절로 불러오고(최신부터), 모델을 누르면 바로 그 모델로 쓴다(따로 ‘이 AI로 쓰기’ 없음).
    const fetchedBy = {};   // AI → 모델 목록 { models, recommended, descriptions }
    const loading = {};     // AI → 목록을 받는 중
    const keyMsg = {};      // AI → { text, bad }
    let local = null;       // 내 컴퓨터 점검 결과
    let busy = null;        // 받는 중·켜는 중 { id, phase, done, total, bps }
    let tested = null;      // 연결 시험 결과 { provider, ok, text, ms, running }
    // 맥은 그래픽 칩이 메모리를 같이 쓴다(통합 메모리) → ‘그래픽 카드’ 대신 GPU, ‘이 PC’ 대신 ‘이 Mac’
    const FIT = isMac
      ? { gpu: "GPU로 빠르게 돌아요", mixed: "GPU와 CPU를 함께 써요(조금 느려요)", cpu: "CPU로 돌아요(느려요)", big: "이 Mac 메모리로는 돌리기 어려워요", server: "켜져 있는 서버" }
      : { gpu: "그래픽 카드로 빠르게 돌아요", mixed: "그래픽 카드와 메모리를 함께 써요(조금 느려요)", cpu: "CPU로 돌아요(느려요)", big: "이 PC 메모리로는 돌리기 어려워요", server: "켜져 있는 서버" };
    const gb = (n) => (n >= 1 ? `${n.toFixed(n >= 10 ? 0 : 1)}GB` : `${Math.round(n * 1000)}MB`);
    const prov = (id) => st.providers.find((x) => x.id === id);
    const $m = (sel) => sheetForm.querySelector(sel);

    // ---------- 그리는 조각들
    const progressInner = () => {
      if (!busy) return "";
      const pct = busy.total ? Math.min(100, Math.round((busy.done / busy.total) * 100)) : 0;
      const eta = busy.bps && busy.total ? Math.max(1, Math.round((busy.total - busy.done) / busy.bps)) : 0;
      const label = { engine: "실행기 받는 중(처음 한 번)", unpack: "실행기 푸는 중", model: "모델 받는 중", verify: "받은 파일 확인 중", load: "모델을 메모리에 올리는 중" }[busy.phase] || "준비 중";
      const fill = busy.phase === "load" || busy.phase === "unpack" || busy.phase === "verify";
      return `<div class="dl-top"><span>${label}</span><span>${busy.total ? `${pct}% · ${gb(busy.done / 1e9)} / ${gb(busy.total / 1e9)}${eta ? ` · 약 ${eta > 90 ? `${Math.round(eta / 60)}분` : `${eta}초`} 남음` : ""}` : ""}</span></div><div class="dl-bar"><i style="width:${fill ? 100 : pct}%" class="${fill ? "indeterminate" : ""}"></i></div>${busy.phase === "model" || busy.phase === "engine" ? '<button type="button" class="link-button" data-ai="dl-cancel">멈추기</button>' : ""}`;
    };
    const progressRow = () => (busy ? `<div class="dl" data-dl>${progressInner()}</div>` : "");
    const localBlock = () => {
      if (!local) return `<div class="local-wait"><span class="spinner"></span> 이 컴퓨터를 살펴보는 중…</div>`;
      const m = local.machine;
      const cur = st.current?.id === "local" ? st.current.local : null;
      const foundRows = local.found.map((x) => {
        const using = cur && cur.id === x.id;
        return `<div class="row local-row${using ? " using" : ""}"><span class="row-icon">${icon(x.source === "server" ? "globe" : "chip")}</span><span class="row-title"><strong>${esc(x.name)}</strong><span class="row-sub">${esc(window.MGModelGuide.line("local", x.name))}</span><span class="row-sub">${esc(x.from)}${x.sizeGB ? ` · ${gb(x.sizeGB)}` : ""} · ${FIT[x.fit] || ""}</span></span>${using ? `<span class="using-tag">${icon("check")}쓰는 중</span>` : `<button type="button" class="pill${x.fit === "big" ? "" : " blue"}" data-local-use="${esc(x.id)}"${x.fit === "big" || busy ? " disabled" : ""}>쓰기</button>`}</div>`;
      }).join("");
      const catRows = local.catalog.map((c) => {
        const right = c.have
          ? `<button type="button" class="pill" data-local-use="${esc(c.have.id)}"${busy ? " disabled" : ""} title="${esc(c.have.from)}에 이미 있어요">이미 있음 · 쓰기</button>`
          : busy?.id === c.id ? "" : `<button type="button" class="pill blue" data-local-dl="${esc(c.id)}"${c.fit === "big" || busy ? " disabled" : ""}>${icon("download")}받기 ${gb(c.sizeGB)}</button>`;
        return `<div class="row local-row"><span class="row-icon">${icon("download")}</span><span class="row-title"><strong>${esc(c.name)} <span class="tier">${esc(c.tier || "")}</span></strong><span class="row-sub">${esc(window.MGModelGuide.line("local", c.id))}</span><span class="row-sub">${esc(c.maker || "")} · ${esc(c.license || "")} · ${FIT[c.fit] || ""}</span>${busy?.id === c.id ? progressRow() : ""}</span>${right}</div>`;
      }).join("");
      const lp = prov("local");
      return `<div class="machine">${icon("chip")}<span><strong>${esc(m.gpu || "그래픽 카드 없음")}</strong>${m.vramGB ? (m.unified ? ` · GPU가 쓸 수 있는 메모리 ${m.vramGB}GB` : ` · 그래픽 메모리 ${m.vramGB}GB`) : ""} · 메모리 ${m.ramGB}GB${m.unified ? "(통합)" : ""} · 남은 공간 ${m.freeGB}GB</span><button type="button" class="link-button" data-ai="rescan">다시 찾기</button></div>
        ${busy && !local.catalog.some((c) => c.id === busy.id) ? progressRow() : ""}
        ${local.serverOnly ? "" : modelStorageRow("text", local.directory, busy)}
        <div class="field"><span>${local.serverOnly ? "실행 중인 모델 서버" : "이 컴퓨터에 이미 있는 모델"} ${local.found.length ? `(${local.found.length})` : ""}</span>${local.found.length ? `<div class="group">${foundRows}</div>` : `<p class="hint left">${local.serverOnly ? "LM Studio 또는 Ollama에서 모델을 실행한 후 연결해 주세요." : "LM Studio·Ollama·Folane에서 받아 둔 모델을 찾지 못했어요. 아래에서 받을 수 있어요."}</p>`}</div>
        ${local.serverOnly ? "" : `<div class="field"><span>${isMac ? "이 Mac" : "이 PC"} 사양으로 받을 수 있는 모델</span><div class="group">${catRows}</div><div class="guide-sources">${window.MGModelGuide.references("local", local.catalog.map(c => c.id))}</div><p class="hint left">평가는 원본 모델 기준이라 압축 방식과 기기에 따라 결과가 달라요. 같은 모델이 이미 있으면 그대로 써요. 받은 모델은 인터넷 없이 돌아가고 요금이 없어요.</p></div>`}
        <p class="hint left local-img-hint">${icon("imageAI")}그림 모델은 왼쪽의 <button type="button" class="link-button" data-prov="localimg">내 컴퓨터 이미지용 AI</button>에서 따로 받아요.</p>
        <details class="adv"${fetchedBy.local ? " open" : ""}><summary>다른 서버 주소로 연결(LM Studio 서버·Ollama 등)</summary><div class="field"><span>주소</span><input class="input" name="base" value="${esc(ui.localBase || st.localBase || "")}" spellcheck="false"></div>${fetchedBy.local ? modelList(fetchedBy.local, lp) : '<button type="button" class="btn" data-ai="load">모델 목록 불러오기</button>'}</details>`;
    };
    // 모델 목록: 최신부터(ai.js가 정렬), 지금 쓰는 모델에 표시. 누르면 바로 그 모델로 쓴다
    const modelList = (models, p) => {
      const cur = st.provider === p.id ? p.model : null;
      const mine = p.model && models.models.includes(p.model) ? p.model : null;
      const rows = models.models.map((mm) => `<label class="row model-row${mm === cur ? " using" : ""}" data-model-row="${esc(mm)}"><input type="radio" name="model" value="${esc(mm)}"${mm === (mine || null) ? " checked" : ""} data-model-pick><span class="radio"></span><span class="row-title"><code>${esc(mm)}</code>${mm === cur ? `<span class="using-tag">${icon("check")}쓰는 중</span>` : ""}<span class="row-sub">${esc(window.MGModelGuide.line(p.id, mm))}</span></span></label>`).join("");
      return `<div class="field model-field"><span>모델 <small class="field-sub">누르면 바로 써요 · 용도로도 검색할 수 있어요</small></span>${models.models.length > 3 ? `<input class="input model-filter" type="search" placeholder="모델명이나 용도 검색 (한국어, 창작, 요약)" data-model-filter spellcheck="false">` : ""}<div class="group models">${rows}</div>
        <small data-model-empty hidden>조건에 맞는 모델이 없어요.</small>
        <details class="guide-ref"><summary>평가 기준과 출처</summary><p>${window.MGModelGuide.note}</p>${window.MGModelGuide.references(p.id, models.models)}</details></div>`;
    };
    const nowStrip = (p) => {
      if (!p || p.id === "apple") return "";
      const using = st.provider === p.id && p.ready;
      const t = tested?.provider === p.id ? tested : null;
      const test = t ? (t.running ? `<span class="spinner"></span> 연결을 시험하는 중…` : t.ok ? `${icon("check")} 연결됐어요 · ${(t.ms / 1000).toFixed(1)}초` : `${icon("alert")} ${esc(t.text)}`) : "";
      const state = using ? `<b>기본 AI로 쓰는 중</b> · <code>${esc(p.model)}</code>` : p.model && (p.hasKey || !p.needsKey) ? `<code>${esc(p.model)}</code>로 설정돼 있어요 · 아래에서 모델을 누르면 기본 AI가 돼요` : p.needsKey && !p.hasKey ? "API 키를 넣으면 모델 목록이 바로 나와요" : "아래에서 모델을 고르세요";
      return `<span class="now-dot ${using ? "on" : p.ready ? "set" : "off"}"></span><span class="now-text">${state}</span><span class="now-test${t && !t.running && !t.ok ? " bad" : ""}">${test}</span>${using && !t?.running ? '<button type="button" class="link-button" data-ai="test">연결 시험</button>' : ""}`;
    };
    const sideItem = (p) => {
      const sub = p.id === "apple" ? (p.ready ? "이 Mac에서 사용 가능" : "사용 가능 상태 확인") : p.ready ? p.model : p.id === "chatgpt-plan" ? "ChatGPT 계정으로 연결" : p.needsKey ? (p.hasKey ? "모델 고르기 전" : "API 키 필요") : "이 컴퓨터에서 찾기";
      const dot = st.provider === p.id && p.ready ? "on" : p.ready ? "set" : "off";
      return `<button type="button" class="prov" data-prov="${p.id}" aria-selected="${p.id === chosen}"><span class="tile">${brand(p.id)}<i class="prov-dot ${dot}"></i></span><span class="prov-text"><strong>${esc(p.id === "local" ? "내 컴퓨터 글쓰는 AI" : p.id === "apple" ? "Apple Intelligence 글쓰기" : p.label)}</strong><small>${esc(sub)}</small></span>${p.id === st.provider && p.ready ? `<span class="using">${icon("check")}</span>` : ""}</button>`;
    };
    const sideHtml = () => {
      const imgLocal = window.MGTeam?.team?.jobs?.image?.options?.find((o) => o.id === "local");
      const localImgBtn = `<button type="button" class="prov" data-prov="localimg" aria-selected="${chosen === "localimg"}"><span class="tile">${icon("imageAI")}<i class="prov-dot ${imgLocal?.ready ? "set" : "off"}"></i></span><span class="prov-text"><strong>내 컴퓨터 이미지용 AI</strong><small>${imgLocal?.model && !/^그림 모델 없음/.test(imgLocal.model) ? esc(imgLocal.model) : "그림 모델 찾기·받기"}</small></span></button>`;
      // Apple Intelligence 이미지(Image Playground): 글쓰기와 따로 고른다(2026-12-03 사용자 요청)
      const imgApple = window.MGTeam?.team?.jobs?.image?.options?.find((o) => o.id === "apple");
      const imgJob = window.MGTeam?.team?.jobs?.image;
      // 다른 AI를 그림 담당으로 따로 정해 두었으면(키가 없어 Apple이 대신 그리는 중이어도) Apple로 정하는 단추를 살려 둔다
      const appleDrawing = imgJob?.using === "apple" && (!imgJob.pick || imgJob.pick === "apple");
      const appleImgBtn = imgApple ? `<button type="button" class="prov" data-prov="appleimg" aria-selected="${chosen === "appleimg"}"><span class="tile">${brand("apple")}<i class="prov-dot ${appleDrawing && imgApple.ready ? "on" : imgApple.ready ? "set" : "off"}"></i></span><span class="prov-text"><strong>Apple Intelligence 이미지</strong><small>${esc(imgApple.ready ? (appleDrawing ? "그림 담당 · Image Playground" : "Image Playground") : imgApple.why || "이 Mac에서 사용할 수 없어요")}</small></span>${appleDrawing && imgApple.ready ? `<span class="using">${icon("check")}</span>` : ""}</button>` : "";
      return st.providers.map((p) => sideItem(p) + (p.id === "local" ? localImgBtn : p.id === "apple" ? appleImgBtn : "")).join("")
        + `<div class="prov-sep"></div><button type="button" class="prov team" data-prov="team" aria-selected="${chosen === "team"}"><span class="tile">${icon("sparkles")}</span><span class="prov-text"><strong>AI 함께 쓰기</strong><small>일마다 맡을 AI 고르기</small></span></button>`;
    };
    const sideNote = () => chosen === "localimg"
      ? `내 컴퓨터 AI는 요금이 없고 인터넷 없이도 돼요. 글쓰는 AI와 이미지용 AI는 서로 다른 모델이라 따로 고르고 받아요.<button type="button" class="link-button pol-all-link" data-policy-open="local">학습·보관 규정 한눈에 보기</button>`
      : `키는 ${isMac ? "이 Mac의 키체인을 사용해" : "이 PC에만 Windows 암호화(DPAPI)로"} 저장되고, 고른 AI 회사로만 보내져요. 요금은 각 회사 계정에 매겨져요. 내 컴퓨터 AI는 요금이 없고 인터넷 없이도 돼요.<button type="button" class="link-button pol-all-link" data-policy-open="${chosen === "team" ? "local" : chosen}">학습·보관 규정 한눈에 보기</button>`;
    const closeX = `<button type="button" class="sheet-x" data-sheet-cancel title="닫기 (Esc)" aria-label="닫기">${icon("close")}</button>`;
    const mainHtml = () => {
      if (chosen === "team" && window.MGTeam) {
        const t = document.createElement("template");
        t.innerHTML = window.MGTeam.html("");
        return t.content.querySelector(".ai-setup-main")?.innerHTML || "";
      }
      if (chosen === "localimg") {
        return `${closeX}<div class="ai-setup-body">
            <div class="ai-setup-title"><span class="tile lg">${icon("imageAI")}</span><div><h3>내 컴퓨터 이미지용 AI</h3><small>그림 모델 · stable-diffusion.cpp · Stable Diffusion WebUI</small></div></div>
            <p class="ai-setup-note">그림은 글 모델(LM Studio·Ollama)이 아니라 그림 모델이 그려요. 이 PC의 ComfyUI·Forge·WebUI 폴더에 있는 그림 모델을 찾아 그대로 쓰고, 없으면 사양에 맞는 모델을 받아요. 그림은 이 컴퓨터 밖으로 나가지 않아요. 그림 모델이 없으면 내 컴퓨터 글쓰는 AI가 간단한 SVG 도식으로 그려요.</p>
            <div id="img-models" class="img-models"></div>
            ${window.MGPolicy?.block("local") || ""}
          </div>
          <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>닫기</button></div>`;
      }
      if (chosen === "appleimg") {
        const j = window.MGTeam?.team?.jobs?.image;
        const o = j?.options?.find((x) => x.id === "apple");
        const drawing = j?.using === "apple" && o?.ready && (!j.pick || j.pick === "apple");
        const style = window.MGTeam?.team?.appleImageStyle || "";
        const styles = [["", "자동", "글에 맞춰"], ["illustration", "일러스트", "선명한 삽화"], ["animation", "애니메이션", "3D 만화풍"], ["sketch", "스케치", "손그림·도표"]];
        const seg = styles.map(([v, label, sub]) => `<label class="row model-row${v === style ? " using" : ""}"><input type="radio" name="apple-style" value="${v}"${v === style ? " checked" : ""} data-apple-style><span class="radio"></span><span class="row-title">${esc(label)}<small class="row-sub">${esc(sub)}</small></span></label>`).join("");
        const now = drawing ? `<span class="now-dot on"></span><span class="now-text"><b>그림 담당으로 쓰는 중</b> · Image Playground</span>`
          : `<span class="now-dot ${o?.ready ? "set" : "off"}"></span><span class="now-text">${o?.ready ? `지금 그림 담당: ${esc(j?.usingLabel || "없음")} · 아래 단추를 누르면 Image Playground가 그림을 맡아요` : esc(o?.why || "이 Mac에서 사용할 수 없어요")}</span>`;
        return `${closeX}<div class="ai-setup-body">
            <div class="ai-setup-title"><span class="tile lg">${brand("apple")}</span><div><h3>Apple Intelligence 이미지</h3><small>Image Playground · Apple · 이 Mac에서 실행</small></div></div>
            <div class="ai-now">${now}</div>
            <p class="ai-setup-note">그림 넣기에서 Mac의 Image Playground 창이 열리고, 거기서 만든 그림 가운데 하나를 골라 본문에 넣어요. 글쓰기 AI와 따로 정하고, 요금과 API 키가 필요 없어요.</p>
            <div class="field model-field"><span>그림체 <small class="field-sub">Image Playground 창이 이 그림체로 열려요 · 창에서 바꿀 수도 있어요</small></span><div class="group">${seg}</div></div>
            <button class="btn" type="button" data-ai="appleimg-refresh">상태 다시 확인</button>
            <p class="hint left">그림은 이 Mac 안에서 만들어요. 문결은 외부 그림 서비스(ChatGPT 등)를 쓰는 그림체를 열지 않아요.</p>
          </div>
          <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>닫기</button><button type="submit" class="btn primary"${o?.ready && !drawing ? "" : " disabled"}>${drawing ? "그림 담당으로 쓰는 중" : "그림 AI로 쓰기"}</button></div>`;
      }
      const p = prov(chosen);
      if (!p) return `${closeX}<div class="ai-setup-body"><p class="hint left">이 AI를 찾지 못했어요.</p></div>`;
      const isLocal = p.id === "local", isApple = p.id === "apple";
      const km = keyMsg[p.id];
      const keyBlock = p.hasKey && !ui.replaceKey
        ? `<div class="field"><span>API 키</span><div class="key-saved">${icon("key")}<span class="grow">이 PC에만 암호화해 저장했어요</span><button type="button" class="link-button" data-ai="replace-key">바꾸기</button></div></div>`
        : `<div class="field"><span>API 키</span><div class="key-field"><input class="input" name="key" type="password" autocomplete="off" spellcheck="false" data-key-input placeholder="${{ anthropic: "sk-ant-…", openai: "sk-…", gemini: "AIza…", xai: "xai-…" }[p.id] || ""} — 붙여 넣으면 바로 확인해요" autofocus><button type="button" class="pill" data-ai="key-page">${icon("external")}키 받기</button></div><p class="key-msg${km?.bad ? " bad" : ""}" data-key-msg role="status">${km ? esc(km.text) : ""}</p></div>`;
      const models = fetchedBy[p.id];
      const listArea = models ? modelList(models, p)
        : loading[p.id] ? `<div class="field model-field"><span>모델</span><div class="model-skel"><span class="spinner"></span> ${esc(p.label)}에서 쓸 수 있는 모델을 불러오는 중…</div></div>`
        : p.hasKey ? `<button type="button" class="btn" data-ai="load">모델 목록 다시 불러오기</button>` : "";
      const body = isApple
        ? `<div class="field"><strong>이 Mac의 Apple Intelligence</strong><p role="status">${esc(p.availability?.message || (p.ready ? "사용할 수 있습니다." : "현재 사용할 수 없습니다."))}</p>${window.MGModelGuide.details("apple", "apple-system")}<input type="hidden" name="model" value="apple-system"><button class="btn" type="button" data-ai="apple-refresh">상태 다시 확인</button></div>`
        : isLocal ? localBlock() : `${keyBlock}<div data-models>${listArea}</div>`;
      return `${closeX}<div class="ai-setup-body">
            <div class="ai-setup-title"><span class="tile lg">${brand(p.id)}</span><div><h3>${esc(isLocal ? "내 컴퓨터 글쓰는 AI" : isApple ? "Apple Intelligence 글쓰기" : p.label)}</h3><small>${esc(isLocal ? "글 모델 · LM Studio·Ollama·Folane" : isApple ? "시스템 언어 모델 · Apple · 이 Mac에서 실행" : p.company || "")}</small></div></div>
            <div class="ai-now" data-ai-now>${nowStrip(p)}</div>
            <p class="ai-setup-note">${isLocal ? `글 다듬기·요약·번역·채팅을 맡는 글 모델이에요. ${isMac ? "이 Mac" : "이 PC"}에 이미 있는 모델을 찾아 그대로 쓰고, 없으면 사양에 맞는 모델을 받아요. 글은 이 컴퓨터 밖으로 나가지 않아요.` : esc(p.note || "")}</p>
            <div data-pane-body>${body}</div>
            ${window.MGPolicy?.block(p.id) || ""}
          </div>
          <div class="sheet-foot">${p.hasKey ? '<button type="button" class="btn danger left" data-ai="clear">키 지우기</button>' : ""}<button type="button" class="btn" data-sheet-cancel>닫기</button>${isApple ? `<button type="submit" class="btn primary"${p.ready ? "" : " disabled"}>이 AI로 쓰기</button>` : ""}</div>`;
    };

    // ---------- 바른 곳만 고치기
    function paintSide() {
      const side = $m(".ai-setup-side");
      if (!side) return;
      side.querySelector("[data-side-list]").innerHTML = sideHtml();
      side.querySelector(".side-note").innerHTML = sideNote();
      addIcons(side);
    }
    function paintMain({ keepScroll = false } = {}) {
      const main = $m(".ai-setup-main");
      if (!main) return;
      const y = keepScroll ? main.querySelector(".ai-setup-body")?.scrollTop || 0 : 0;
      main.innerHTML = mainHtml();
      main.dataset.pane = chosen;
      addIcons(main);
      if (y) { const b = main.querySelector(".ai-setup-body"); if (b) b.scrollTop = y; }
      else main.classList.remove("pane-in"), void main.offsetWidth, main.classList.add("pane-in");
    }
    function paintPaneBody() { // 같은 AI 안에서 바뀐 것(목록·키·내 컴퓨터 점검)만 다시 그린다 — 스크롤 유지
      const pb = $m("[data-pane-body]");
      if (!pb) return paintMain({ keepScroll: true });
      const p = prov(chosen);
      const scroller = $m(".ai-setup-body"); const y = scroller?.scrollTop || 0;
      const t = document.createElement("template"); t.innerHTML = mainHtml();
      const fresh = t.content.querySelector("[data-pane-body]");
      if (!fresh) return paintMain({ keepScroll: true });
      pb.innerHTML = fresh.innerHTML;
      const foot = $m(".sheet-foot"), newFoot = t.content.querySelector(".sheet-foot");
      if (foot && newFoot) foot.innerHTML = newFoot.innerHTML;
      addIcons(sheetForm.querySelector(".ai-setup-main"));
      if (scroller) scroller.scrollTop = y;
      paintNow(p);
    }
    function paintNow(p = prov(chosen)) { const el = $m("[data-ai-now]"); if (el && p) { el.innerHTML = nowStrip(p); addIcons(el); } }
    function paintProgress() {
      const els = sheetForm.querySelectorAll("[data-dl]");
      if (busy && els.length) { els.forEach((el) => { el.innerHTML = progressInner(); }); addIcons(sheetForm.querySelector(".ai-setup-main")); return; }
      if (chosen === "local") paintPaneBody();
    }
    // Apple Intelligence 이미지: 그림 담당·그림체 저장 → 팀 정보를 다시 읽고 옆 목록·본문을 고친다
    async function setAppleImage(values, message) {
      const r = await host.ai.saveTeam(values).catch(() => null);
      if (!r?.ok) { sheetError(r?.error || "저장하지 못했어요."); return; }
      await window.MGTeam?.loadTeam();
      paintSide(); paintMain();
      toast(message);
    }
    function show(id) {
      chosen = id; ui.replaceKey = false;
      sheetForm.querySelectorAll(".ai-setup-side .prov").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.prov === id)));
      $m(".ai-setup-side .side-note").innerHTML = sideNote();
      paintMain();
      if (chosen === "local" && !local) scanLocal();
      if (chosen === "appleimg") window.MGTeam?.loadTeam().then(() => { if (chosen === "appleimg") { paintSide(); paintMain(); } });
      autoLoad();
    }
    // 키가 있는 클라우드 AI는 고르자마자 모델 목록을 받아 둔다(한 번 받으면 창을 닫을 때까지 다시 받지 않는다)
    function autoLoad() {
      const p = prov(chosen);
      if (!p || !p.needsKey || !p.hasKey || fetchedBy[p.id] || loading[p.id] || ui.replaceKey) return;
      loadModels(p.id).catch(() => {});
    }
    async function loadModels(id, { key = null, base = null } = {}) {
      loading[id] = true;
      if (chosen === id) paintPaneBody();
      try {
        const r = await host.ai.models(id, key, base);
        if (!r.ok) throw new Error(r.error || "모델 목록을 받지 못했어요.");
        if (key) { Object.assign(st, await host.ai.saveKey(id, key)); ui.replaceKey = false; keyMsg[id] = { text: `키가 맞아요 · 모델 ${r.models.length}개`, bad: false }; toast(`${prov(id)?.label || "AI"} 키가 맞아요. 모델 ${r.models.length}개 가운데 쓸 모델을 눌러 주세요.`); }
        if (base) ui.localBase = base;
        fetchedBy[id] = r;
        return r;
      } catch (err) {
        keyMsg[id] = { text: err.message, bad: true };
        throw err;
      } finally {
        loading[id] = false;
        if (chosen === id) { paintPaneBody(); if (key || keyMsg[id]?.bad) focusKeyMsg(id); }
        paintSide();
      }
    }
    function focusKeyMsg(id) {
      const msg = $m("[data-key-msg]");
      if (msg && keyMsg[id]) { msg.textContent = keyMsg[id].text; msg.classList.toggle("bad", !!keyMsg[id].bad); }
      else if (keyMsg[id]?.bad) sheetError(keyMsg[id].text);
    }
    async function verifyKey() {
      const input = $m("[data-key-input]");
      const key = input?.value.trim();
      if (!key) return;
      if (key.length < 12) { keyMsg[chosen] = { text: "키가 너무 짧아요. 다시 붙여 넣어 주세요.", bad: true }; focusKeyMsg(chosen); return; }
      keyMsg[chosen] = { text: "키를 확인하는 중…", bad: false }; focusKeyMsg(chosen);
      await loadModels(chosen, { key }).catch(() => {});
    }
    const scanLocal = async () => {
      local = null; if (chosen === "local") paintPaneBody();
      const r = await host.local.scan();
      if (!r.ok) { sheetError(r.error); return; }
      local = r;
      if (chosen === "local") paintPaneBody();
    };
    const refresh = (s) => { Object.assign(st, s); ai.status = s; renderAIHead(); renderAIHome(); paintSide(); };
    async function useModel(model) {
      const id = chosen;
      const base = id === "local" ? (sheetForm.elements.base?.value.trim() || ui.localBase || null) : null;
      try { refresh(await host.ai.use(id, model, base)); }
      catch (err) { sheetError(err?.message || "이 모델로 바꾸지 못했어요."); return; }
      sheetForm.querySelector(".sheet-error")?.remove();
      if (chosen === id) paintPaneBody();
      toast(`${ai.status.current?.label || prov(id)?.label} · ${model}로 바꿨어요. 연결을 시험해 볼게요.`);
      runTest();
    }
    const runTest = async () => {
      const id = chosen;
      tested = { provider: id, running: true }; paintNow();
      const t0 = Date.now();
      if (id === "local") {
        const r = await host.local.test();
        tested = r.ok ? { provider: id, ok: true, text: r.sample, ms: Date.now() - t0 } : { provider: id, ok: false, text: r.error };
      } else {
        const r = await host.ai.ask(`ping${t0}`, { action: "ping", prompt: "", context: "", scope: "none", title: "", history: [] }, () => {});
        tested = r.ok ? { provider: id, ok: true, text: r.text, ms: Date.now() - t0 } : { provider: id, ok: false, text: r.error };
      }
      if (busy?.id === "load") busy = null;
      if (chosen === id) { paintNow(); if (id === "local") paintPaneBody(); }
    };
    host.local?.onProgress((info) => { busy = { ...(busy || {}), ...info, id: busy?.id || "load" }; if (chosen === "local") paintProgress(); });

    openSheet({
      wide: true, cls: "ai-sheet",
      html: `<div class="ai-setup"><div class="ai-setup-side"><h2>AI 연결</h2><div class="side-list" data-side-list></div><p class="side-note"></p></div><div class="ai-setup-main"></div></div>`,
      onOpen: () => { paintSide(); paintMain(); if (chosen === "local") scanLocal(); autoLoad(); },
      onSubmit: async (data) => {
        // Enter: 키 칸이면 키를 확인하고, 서버 주소 칸이면 목록을 받는다. 창은 닫지 않는다
        if ($m("[data-key-input]")?.value.trim()) { await verifyKey(); return true; }
        if (chosen === "apple") { refresh(await host.ai.use("apple", "apple-system")); toast("글쓰기는 Apple Intelligence로 연결했어요."); return true; }
        if (chosen === "appleimg") { await setAppleImage({ image: "apple" }, "그림은 이제 Apple Intelligence(Image Playground)가 맡아요."); return true; }
        if (chosen === "local" && sheetForm.elements.base?.value.trim()) { await loadModels("local", { base: sheetForm.elements.base.value.trim() }).catch((err) => sheetError(err.message)); return true; }
        const model = data.get("model");
        if (model) { await useModel(model); return true; }
        return true;
      },
    });
    sheetForm.oninput = (e) => {
      const f = e.target.closest("[data-model-filter]");
      if (!f) return;
      const q = f.value.trim().toLowerCase();
      sheetForm.querySelectorAll("[data-model-row]").forEach((r) => { r.hidden = !!q && !r.dataset.modelRow.toLowerCase().includes(q) && !r.textContent.toLowerCase().includes(q); });
      sheetForm.querySelector("[data-model-empty]").hidden = !!sheetForm.querySelector("[data-model-row]:not([hidden])");
    };
    sheetForm.onchange = (e) => { if (e.target.matches("[data-model-pick]")) useModel(e.target.value); };
    sheetForm.onpaste = (e) => { if (e.target.matches("[data-key-input]")) setTimeout(verifyKey, 30); };
    sheetForm.onclick = (e) => {
      const folder = e.target.closest("[data-model-storage]");
      if (folder) {
        const image = folder.dataset.modelStorage === "image";
        const service = image ? host.limg : host.local;
        folder.disabled = true;
        service.chooseStorage().then(async result => {
          if (!folder.isConnected) return;
          if (!result.ok) throw Error(result.error || "저장 폴더를 변경하지 못했습니다.");
          if (!result.canceled) {
            if (image) await window.MGTeam.scanImages();
            else await scanLocal();
          }
        }).catch(err => { if (folder.isConnected) sheetError(err.message); })
          .finally(() => { folder.disabled = false; });
        return;
      }
      if (e.target.closest('[data-ai="appleimg-refresh"]')) { window.MGTeam?.loadTeam().then(() => { paintSide(); paintMain(); }); return; }
      const styleIn = e.target.closest("[data-apple-style]");
      if (styleIn) { setAppleImage({ appleImageStyle: styleIn.value || null }, styleIn.value ? `Image Playground를 ${styleIn.closest("label").querySelector(".row-title").firstChild.textContent} 그림체로 열어요.` : "그림체는 그림 종류에 맞춰 골라요."); return; }
      if (e.target.closest('[data-ai="apple-refresh"]')) { host.ai.status(true).then((s) => { refresh(s); paintPaneBody(); }).catch(err=>sheetError(err.message)); return; }
      const pv = e.target.closest("[data-prov]");
      if (pv?.dataset.prov === "chatgpt-plan") { window.MGChatGPTPlan.open(); return; }
      if (pv) { if (pv.dataset.prov !== chosen) show(pv.dataset.prov); return; }
      const useBtn = e.target.closest("[data-local-use]");
      if (useBtn) {
        useBtn.disabled = true;
        host.local.use(useBtn.dataset.localUse).then((r) => { if (!r.ok) { useBtn.disabled = false; sheetError(r.error); return; } refresh(r.status); toast(`${r.picked.name}(${r.picked.from})를 쓰도록 했어요. 시험해 볼게요.`); busy = { id: "load", phase: "load" }; paintPaneBody(); runTest(); });
        return;
      }
      const dl = e.target.closest("[data-local-dl]");
      if (dl) {
        busy = { id: dl.dataset.localDl, phase: "engine", done: 0, total: 0 }; paintPaneBody();
        host.local.download(dl.dataset.localDl).then((r) => { busy = null; if (!r.ok) { if (r.code !== "cancelled") sheetError(r.error); paintPaneBody(); return; } refresh(r.status); toast(`${r.picked.name}을(를) 받아 연결했어요.`); scanLocal(); });
        return;
      }
      const b = e.target.closest("[data-ai]");
      if (!b) return;
      const act = b.dataset.ai;
      if (act === "key-page") host.ai.keyPage(chosen);
      else if (act === "replace-key") { ui.replaceKey = true; delete keyMsg[chosen]; paintPaneBody(); setTimeout(() => $m("[data-key-input]")?.focus(), 30); }
      else if (act === "load") { delete fetchedBy[chosen]; loadModels(chosen, { base: chosen === "local" ? sheetForm.elements.base?.value.trim() || null : null }).catch((err) => sheetError(err.message)); }
      else if (act === "rescan") scanLocal();
      else if (act === "dl-cancel") host.local.cancel();
      else if (act === "test") runTest();
      else if (act === "clear") host.ai.clearKey(chosen).then((s) => { delete fetchedBy[chosen]; delete keyMsg[chosen]; refresh(s); paintPaneBody(); toast("키를 지웠어요."); });
    };
  }

  // ---------------------------------------------------------------- 메뉴들
  const menus = {
    "menu-file": (a) => showMenu(a, [
      { label: "새 문서", icon: "newDoc", key: "Ctrl+N", run: newDoc },
      { label: "열기…", icon: "folder", key: "Ctrl+O", run: () => openDoc() },
      "-",
      { label: "저장", icon: "save", key: "Ctrl+S", run: () => saveDoc() },
      { label: "다른 이름으로 저장…", icon: "save", key: "Ctrl+Shift+S", run: () => saveDoc(true) },
      ...(doc.path ? [{ label: isMac ? "Finder에서 보기" : "탐색기에서 보기", icon: "folder", run: () => host.doc.reveal(doc.path) }] : []),
      "-",
      { label: "한글 문서(.hwpx)로 저장…", icon: "doc", run: () => exportDoc("hwpx") },
      { label: "PDF로 내보내기…", icon: "pdf", run: () => exportDoc("pdf") },
      { label: "인쇄…", icon: "print", key: "Ctrl+P", run: printDoc },
      "-",
      { label: "업데이트 확인", icon: "refresh", run: () => window.MGUpdate?.check(true) },
      { label: "새로 바뀐 점", icon: "sparkles", run: () => window.MGWhatsNew?.show({ all: true }) },
      { label: "문결 정보", icon: "info", run: about },
    ], { title: doc.path ? doc.path : "파일" }),
    "menu-export": (a) => showMenu(a, [
      { label: "한글 문서 (.hwpx)", icon: "doc", run: () => exportDoc("hwpx") },
      { label: "PDF", icon: "pdf", run: () => exportDoc("pdf") },
      { label: "텍스트 (.txt)", icon: "text", run: () => exportDoc("txt") },
      { label: "웹 문서 (.html)", icon: "globe", run: () => exportDoc("html") },
      "-",
      { label: "인쇄…", icon: "print", key: "Ctrl+P", run: printDoc },
    ], { title: "내보내기" }),
    "menu-insert": (a) => showMenu(a, [
      { label: "표", icon: "table", run: () => tablePicker(a) },
      { label: "차트", icon: "chart", run: insertChart },
      { label: "도형", icon: "shape", run: () => window.MG.shapeMenu(a) },
      { label: "그림", icon: "photo", run: () => $("image-input").click() },
      "-",
      { label: "메모", icon: "note", run: () => insertNote("comment") },
      { label: "각주", icon: "footnote", run: () => window.MG.insertNote("footnote") },
      { label: "미주", icon: "footnote", run: () => window.MG.insertNote("endnote") },
      { label: "링크", icon: "link", key: "Ctrl+K", run: insertLink },
      { label: "문자표", icon: "symbol", run: insertSymbol },
      { label: "쪽 나누기", icon: "pageBreak", key: "Ctrl+Enter", run: pageBreak },
    ], { title: "넣기" }),
    "menu-zoom": () => window.MGZoomSettings.open(),
    "menu-style": showStyleMenu,
    "menu-ai-actions": (a) => aiActionMenu(a),
    "menu-ai-selection": (a) => aiActionMenu(a, true),
  };
  function pageBreak() { insertHTML('<hr class="manual-break"><p><br></p>'); }

  function about() {
    host.info().then((info) => {
      openSheet({
        html: `<div class="welcome"><img src="assets/app-icon.png" alt=""><h2>문결</h2><p class="lead">버전 ${esc(info.version)}<br>글결을 다듬는 문서 편집기</p></div><div class="sheet-foot center"><button type="submit" class="btn primary wide">확인</button></div>`,
      });
    });
  }
  function welcome() {
    openSheet({
      html: `<div class="welcome"><img src="assets/app-icon.png" alt=""><h2>문결에 오신 것을 환영해요</h2><p class="lead">글의 결을 다듬는 조용한 문서 편집기</p>
        <div class="features">
          <div class="feature"><span class="f-icon">${icon("doc")}</span><div><strong>한글처럼 익숙한 도구</strong><span>파일·편집·보기·입력·서식·쪽·보안·검토·도구 탭과 아래 서식 줄을 그대로 쓰고, 글을 고르면 그 위에 작은 막대가 떠요.</span></div></div>
          <div class="feature"><span class="f-icon f-brands">${PROVIDER_ORDER.map((id) => brand(id)).join("")}</span><div><strong>네 가지 AI를 골라 쓰기</strong><span>Claude, ChatGPT, Gemini, Grok의 API 키를 넣으면 다듬기·교정·요약은 물론, 글·표·그림을 만들어 문서에 바로 넣어요.</span></div></div>
          <div class="feature"><span class="f-icon">${icon("folder")}</span><div><strong>한글 문서 열기</strong><span>HWPX·HWP 문서를 열어 이어서 고치고, 문결 문서·PDF·텍스트로 내보내요.</span></div></div>
        </div></div>
        <div class="sheet-foot center"><button type="submit" class="btn primary wide">시작하기</button></div>`,
      onSubmit: () => { localStorage.setItem("mg.welcome", "2"); },
      onCancel: () => localStorage.setItem("mg.welcome", "2"),
    });
  }
  function privacyCheck() {
    const text = editor.innerText;
    const kinds = [
      ["이메일 주소", /[^\s@]+@[^\s@]+\.[a-z]{2,}/gi],
      ["휴대전화 번호", /01[016789][ -]?\d{3,4}[ -]?\d{4}/g],
      ["주민등록번호 꼴", /\d{6}[- ]?[1-8]\d{6}/g],
      ["계좌번호 꼴", /\d{2,6}-\d{2,6}-\d{2,8}/g],
    ].map(([label, re]) => [label, [...new Set(text.match(re) || [])]]);
    const total = kinds.reduce((s, [, m]) => s + m.length, 0);
    simpleSheet({
      glyph: "shield", title: "개인 정보 찾기", lead: total ? `공유하기 전에 확인할 만한 곳이 ${total}개 있어요.` : "개인 정보로 보이는 글을 찾지 못했어요.",
      body: `<div class="group privacy-list">${kinds.map(([l, m]) => `<button type="button" class="row" data-find="${esc(m[0] || "")}"${m.length ? "" : " disabled"}><span class="row-title">${l}</span><span class="row-value">${m.length}개</span>${m.length ? `<span class="row-chevron">${icon("chevronRight")}</span>` : ""}</button>`).join("")}</div>`,
      ok: "확인", cancel: null,
    });
    sheetForm.querySelectorAll("[data-find]").forEach((b) => (b.onclick = () => { if (!b.dataset.find) return; closeSheet().then(() => { $("find-input").value = b.dataset.find; openFind(); }); }));
  }
  function notesList() {
    const notes = [...editor.querySelectorAll("[data-note]")];
    simpleSheet({
      glyph: "note", title: "메모와 각주", lead: notes.length ? `${notes.length}개가 있어요.` : "이 문서에 메모와 각주가 없어요.",
      body: notes.length ? `<div class="group">${notes.map((n, i) => `<button type="button" class="row" data-note-i="${i}"><span class="row-title"><strong>${esc(n.dataset.noteKind === "comment" ? "메모 " + (i + 1) : n.textContent)}</strong><span class="row-sub">${esc(n.dataset.note.slice(0, 120))}</span></span><span class="row-chevron">${icon("chevronRight")}</span></button>`).join("")}</div>` : "",
      ok: "확인", cancel: null,
    });
    sheetForm.querySelectorAll("[data-note-i]").forEach((b) => (b.onclick = () => closeSheet().then(() => { const n = notes[Number(b.dataset.noteI)]; if (n.dataset.noteKind === "comment" && window.MGComments) return window.MGComments.openNote(n); n.scrollIntoView({ block: "center", behavior: "smooth" }); })));
  }

  // ---------------------------------------------------------------- 동작 표
  const commands = { bold: "bold", italic: "italic", underline: "underline", strike: "strikeThrough", "align-left": "justifyLeft", "align-center": "justifyCenter", "align-right": "justifyRight", "align-justify": "justifyFull", unordered: "insertUnorderedList", ordered: "insertOrderedList", indent: "indent", outdent: "outdent" };
  const actions = {
    undo: () => undo(),
    redo: () => redo(),
    sidebar: () => setSidebar(!ui.sidebar),
    "panel-format": () => togglePanel("format"),
    "panel-document": () => togglePanel("document"),
    "panel-ai": () => togglePanel("ai"),
    "panel-close": () => setInspector(null),
    find: () => (ui.findOpen ? closeFind() : openFind()),
    "find-next": () => stepFind(1),
    "find-prev": () => stepFind(-1),
    "find-close": closeFind,
    "find-toggle-replace": () => openFind($("replace-row").hidden),
    "replace-one": replaceOne,
    "replace-all": replaceAll,
    table: (a) => tablePicker(a),
    chart: insertChart,
    shape: (a) => window.MG.shapeMenu(a),
    image: () => $("image-input").click(),
    comment: () => insertNote("comment"),
    footnote: () => window.MG.insertNote("footnote"),
    link: insertLink,
    symbol: insertSymbol,
    formula: insertFormula,
    "page-break": pageBreak,
    mark: () => setMark(markState().color),
    "text-color": () => window.MGRibbon?.applyTextColor(),
    "color-menu": (anchor) => window.MGRibbon?.paletteMenu(anchor, "text"),
    "mark-menu": (anchor) => window.MGRibbon?.paletteMenu(anchor, "mark"),
    "cell-fill": () => window.MGRibbon?.applyCellFill(window.MGRibbon.cellPrefs.fill),
    "cell-fill-menu": (anchor) => window.MGRibbon?.cellColorMenu(anchor),
    "cell-line": () => window.MGRibbon?.setCellLine({ color: window.MGRibbon.cellPrefs.line }),
    "cell-line-menu": (anchor) => window.MGRibbon?.cellLineMenu(anchor),
    "list-none": () => { if (document.queryCommandState("insertUnorderedList")) exec("insertUnorderedList"); else if (document.queryCommandState("insertOrderedList")) exec("insertOrderedList"); },
    "size-up": () => stepFontSize(1),
    "size-down": () => stepFontSize(-1),
    portrait: () => { doc.settings.orientation = "portrait"; renderPage(); changed(); },
    landscape: () => { doc.settings.orientation = "landscape"; renderPage(); changed(); },
    proof: proofList,
    "selbar-dict": () => { hideSelbar(); if (window.MGDictionary) window.MGDictionary.open(); else toast("사전을 불러오지 못했어요.", "warn"); },
    "polish-selection": polishSelection,
    "selbar-proof": () => { hideSelbar(); selbarProof(); },
    "selbar-read": () => { const r = activeRange() || ui.lastRange; if (r) selectRange(r); hideSelbar(); if (window.MGRead) window.MGRead.readSelection(); else toast("읽어 주기를 불러오지 못했어요.", "warn"); },
    privacy: privacyCheck,
    comments: notesList,
    "zoom-in": () => setZoom(ui.zoom + 10),
    "zoom-out": () => setZoom(ui.zoom - 10),
    "zoom-reset": () => setZoom(100),
    "zoom-fit-width": () => fitZoom("width"),
    "ai-settings": () => openAISetup(),
    "ai-guide": () => window.MGModelGuide.open(ai.status),
    "ai-new": resetAIThread,
  };
  function runAction(name, el) {
    if (menus[name]) { if (popAnchor === el) { hidePopover(); return; } menus[name](el); return; }
    if (commands[name]) { exec(commands[name]); reflectFormat(); placeSelbar(); return; }
    Promise.resolve().then(() => actions[name]?.(el)).catch(report);
  }

  // ---------------------------------------------------------------- 사건 연결
  document.addEventListener("pointerdown", (e) => {
    const ctl = e.target.closest("[data-action],[data-margin],[data-columns],[data-ai-action],.seg button,.swatch,[data-margin-step]");
    if (ctl && !sheet.contains(ctl)) {
      rememberRange();
      if (!ctl.closest(".sb-right")) record();
      if (e.pointerType !== "touch" && ctl.tagName === "BUTTON" && !ctl.closest(".ai-page .composer-wrap")) e.preventDefault();
    }
    if (!popover.hidden && !popover.contains(e.target) && !(popAnchor && popAnchor !== document.body && popAnchor.contains(e.target))) hidePopover();
  });
  document.addEventListener("click", (e) => {
    const m = e.target.closest("[data-margin]");
    if (m) { const p = MARGIN_PRESETS.find((x) => x.id === m.dataset.margin); doc.settings.margins = { ...p.v }; renderPage(); changed(); return; }
    const c = e.target.closest("[data-columns]");
    if (c) { doc.settings.columns = Number(c.dataset.columns); renderPage(); changed(); return; }
    const st = e.target.closest("[data-margin-step]");
    if (st) { const [k, d] = st.dataset.marginStep.split(":"); setMargin(k, doc.settings.margins[k] + Number(d)); return; }
    const aa = e.target.closest("[data-ai-action]");
    if (aa) { const id = aa.dataset.aiAction;
      if (id === "polish" && !ai.scopeChosen && contextFor("selection").text) { Promise.resolve(polishSelection()).catch(report); return; }
      if (window.MGAI?.handles(id)) window.MGAI.quick(id).catch(report); else runAI({ action: id }).catch(report); return; }
    const seg = e.target.closest(".seg button");
    if (seg) {
      if (seg.dataset.page) setInspector(seg.dataset.page);
      else if (seg.dataset.scope) setScope(seg.dataset.scope);
      return;
    }
    const sw = e.target.closest(".swatch");
    if (sw) { if (sw.dataset.picker) window.MGColor?.open(sw, { kind: sw.dataset.picker }); else if (sw.dataset.color) exec("foreColor", sw.dataset.color); else setMark(sw.dataset.mark || null); return; }
    const b = e.target.closest("[data-action]");
    if (b && !b.disabled && !popover.contains(b)) runAction(b.dataset.action, b);
  });

  document.addEventListener("selectionchange", () => {
    document.dispatchEvent(new CustomEvent("mg:selection"));
    const range = activeRange();
    if (typingFont && range && !proofComposing && !pendingFont(range)) typingFont = null;
    if (window.MGNotes?.selection({ remembered: false })) { reflectFormat(); captureHistorySelection(); }
    else if (range) {
      if (document.activeElement === editor) window.MGNotes?.clearSelection();
      rememberRange();
      captureHistorySelection();
      if (ui.inspector === "format") reflectFormat();
      else {
        reflectStyleName(formatElement(range).closest(".doc-style-han-12") || getBlock(range.startContainer));
        if (!reflectObjectFont()) reflectFontFamily(pendingFont(range)?.font || getComputedStyle(formatElement(range)).fontFamily);
      }
      if (ui.inspector === "ai") updateScopeNote();
    }
    clearTimeout(selbarTimer);
    selbarTimer = setTimeout(placeSelbar, 180);
  });
  let paragraphBreak = null;
  function prepareParagraphBreak(r) {
    const cell = getBlock(r.startContainer);
    if (!cell || !r.collapsed || cell.closest(".locked,[contenteditable=false],.mg-temp,.inline-note")) return;
    // 칸에 직접 쓴 글은 Chromium에서 Enter마저 <br>가 된다. 줄바꿈과 구분해 문단으로 나눈다.
    if (cell.matches("td,th")) {
      const { startContainer: node, startOffset: offset } = r;
      if (node === cell && cell.querySelector(blockBoundary)) return;
      wrapCellText(cell);
      if (node === cell) r.setStart(cell.firstElementChild, Math.min(offset, cell.firstElementChild.childNodes.length));
      else r.setStart(node, offset);
      r.collapse(true);
      selectRange(r);
    }
    const block = getBlock(r.startContainer);
    if (!block?.matches("p,h1,h2,h3,h4,h5,h6")) return;
    const at = formatElement(r);
    const size = Math.round(parseFloat(getComputedStyle(at).fontSize) * 75) / 100;
    paragraphBreak = { block, size, turn: doc.turn, previous: block.previousElementSibling, following: block.nextElementSibling };
  }
  function captionInfo(p) {
    if (!p?.dataset.hwpCaption) return null;
    try { return JSON.parse(p.dataset.hwpCaption); } catch { return null; }
  }
  function splitCaption(left, right) {
    const a = captionInfo(left), b = captionInfo(right);
    if (!a || !b || a.kind !== b.kind || a.side !== b.side || (a.index || 0) !== (b.index || 0)) return;
    let index = Number(a.index) || 0;
    // 저장 시 개체와 연속된 캡션 문단을 index 순서로 묶는다.
    for (let p = right; p; p = p.nextElementSibling) {
      const info = captionInfo(p);
      if (!info || info.kind !== a.kind || info.side !== a.side || Number(info.index || 0) !== index) break;
      p.dataset.hwpCaption = JSON.stringify({ ...info, index: ++index });
    }
  }
  function finishParagraphBreak(before) {
    if (!before || before.turn !== doc.turn || !editor.contains(before.block)) return;
    const r = activeRange(), source = before.block;
    let next = r?.collapsed && getBlock(r.startContainer);
    if (!next || source.parentElement !== next.parentElement) return;
    const copy = next === source ? source.previousElementSibling : next;
    if (!copy || copy === before.previous || copy === before.following || !copy.matches("p,h1,h2,h3,h4,h5,h6")) return;
    if (source.id && copy.id === source.id) copy.removeAttribute("id");
    for (const key of ["bookmark","mgSectionStart","tocEntry"]) if (copy.dataset[key] != null && copy.dataset[key] === source.dataset[key]) delete copy.dataset[key];
    copy.classList.remove("hwp-overflow-blank");
    source.classList.remove("hwp-overflow-blank");
    splitCaption(next.previousElementSibling, next);
    // 문단 중간을 나눈 경우 뒤쪽 글의 지정 모양과 스타일을 바꾸지 않는다.
    if (next === source || !blankParagraph(next) || next.textContent || next.querySelectorAll("br").length > 1) return;
    const match = /\bdoc-style-han-(\d+)\b/.exec(source.className);
    const id = match ? Number(match[1]) : source.classList.contains("caption") ? 21 : 0;
    const styles = doc.settings.hwpStyles;
    const linked = styles?.[id]?.next;
    const importedHeading = source.matches("h1,h2,h3,h4,h5,h6") && (match || source.dataset.hwpLine || source.dataset.tocOutline || source.style.lineHeight);
    if ((match || importedHeading || source.matches("p:not(.doc-subtitle,.paper-deck,.paper-kicker)"))
        && linked !== id && Number.isInteger(linked) && linked !== 12 && styles?.[linked]?.html
        && applyTemplate(next, linked, styles[linked].html)) {
      // 직전 문단의 인라인 모양이 연결된 스타일보다 우선하지 않게 빈 줄의 자리표만 남긴다.
      next.replaceChildren(document.createElement("br"));
      r.setStart(next, 0); r.collapse(true); selectRange(r);
      return;
    }
    // 한글에서 가져온 개요 제목은 Chromium이 일반 p로 바꿔도 원래 문단 모양을 이어 간다.
    if (importedHeading && source.tagName !== next.tagName) {
      const heading = source.cloneNode(false);
      heading.removeAttribute("id");
      for (const key of ["bookmark","mgSectionStart","tocEntry"]) delete heading.dataset[key];
      heading.append(...next.childNodes);
      next.replaceWith(heading);
      next = heading;
      const br = next.querySelector("br");
      if (br) r.setStartBefore(br); else r.setStart(next, 0);
      r.collapse(true); selectRange(r);
    } else if (source.tagName !== next.tagName) return;
    // 새 빈 문단의 높이는 앞 문단의 첫 글자 크기 대신 Enter 직전 글자 크기로 결정한다.
    const pt = before.size;
    if (pt && Math.abs(parseFloat(getComputedStyle(next).fontSize) * .75 - pt) > .01) {
      next.style.fontSize = pt + "pt";
      const at = formatElement(r);
      if (at !== next && Math.abs(parseFloat(getComputedStyle(at).fontSize) * .75 - pt) > .01) at.style.fontSize = pt + "pt";
    }
    rememberRange();
  }
  // 서로 다른 글꼴의 경계에서 Enter를 누르면 Chromium은 오른쪽 글꼴로 이동한다.
  // 왼쪽에서 직접 지정한 글자 모양은 다음 입력에만 이어 주고 뒤에 있던 글은 유지한다.
  function carryFontAcrossBreak(range) {
    if (!range?.collapsed || range.startContainer.nodeType !== Node.TEXT_NODE || range.startOffset !== range.startContainer.length) return;
    const block = getBlock(range.startContainer);
    if (!block) return;
    const tail = range.cloneRange();
    tail.setEnd(block, block.childNodes.length);
    if (!tail.toString()) return;
    const style = {};
    const start = formatElement(range);
    for (let element = start; element && element !== block; element = element.parentElement) {
      if (element.hasAttribute("data-hwp-char")) break;
      if (element.style.fontFamily && !style.font) {
        style.font = element.style.fontFamily;
        style.face = element.dataset.fontFace;
      }
      if (element.style.fontSize && !style.size) style.size = Math.round(parseFloat(getComputedStyle(start).fontSize) * 75) / 100;
      if (element.style.fontWeight && !style.weight) style.weight = Number(getComputedStyle(start).fontWeight);
    }
    if (style.font || style.size || style.weight) typingFont = { node: range.startContainer, offset: range.startOffset, style };
  }
  function finishTypingFont(data, type) {
    if (!typingFont) return;
    const { style } = typingFont;
    typingFont = null;
    const r = activeRange();
    if (!r?.collapsed || doc.settings.readOnly || formatElement(r).closest(".locked,[contenteditable=false]")) return;
    if (type === "insertParagraph" || type === "insertLineBreak") {
      // Shift+Enter 끝의 두 번째 br만 빈 줄의 자리표다. 이전 줄이나 뒤에 남은 글은 건드리지 않는다.
      const end = type === "insertLineBreak" && r.startContainer.childNodes[r.startOffset];
      if (end?.nodeName === "BR" && end.previousSibling?.nodeName === "BR" && !end.nextSibling) {
        const span = document.createElement("span");
        paintFont(span, style);
        end.replaceWith(span); span.append(end);
        r.setStartBefore(end); r.collapse(true); selectRange(r);
        return;
      }
      const blank = blankSizeBlock(r);
      if (blank) paintBlankFont(blank, style);
      else typingFont = { node: r.startContainer, offset: r.startOffset, style };
      return;
    }
    // 조합 도중 노드를 쪼개면 첫 자모가 중복된다. 확정된 문자열과 일치하는 경우에만 감싼다.
    const node = r.startContainer, to = r.startOffset;
    if (!data || node.nodeType !== Node.TEXT_NODE || to < data.length) return;
    const from = to - data.length;
    if (node.data.slice(from, to).replace(/\u00a0/g, " ") !== data.replace(/\u00a0/g, " ")) return;
    const text = paintFontRun(node, from, to, style);
    r.setStart(text, text.length);
    r.collapse(true);
    rememberRange();
  }
  editor.addEventListener("input", (e) => {
    const before = paragraphBreak;
    paragraphBreak = null;
    if (!e.isComposing && !proofComposing) {
      if (e.inputType === "insertParagraph") finishParagraphBreak(before);
      finishTypingFont(e.data, e.inputType);
      if (e.data && /^(insertText|insertCompositionText|insertReplacementText)$/.test(e.inputType)) window.MGHwpChar.formatText(activeRange()?.startContainer);
    }
    changed(!proofComposing); hideSelbar();
    // 되돌리기 단위: 한글처럼 낱말 끝(띄어쓰기·문장 부호)과 Enter에서 한 단계를 끊는다. 쉬지 않고 써도 한꺼번에 사라지지 않는다
    if (!e.isComposing && (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak" || (e.inputType === "insertText" && /[\s.,!?…:;)\]」』]$/.test(e.data || "")))) { clearTimeout(history.timer); record(); }
  });
  editor.addEventListener("compositionstart", () => {
    if (!pendingFont(activeRange())) typingFont = null;
    captureHistorySelection();
    proofComposing = true;
    clearTimeout(history.timer);
  });
  editor.addEventListener("compositionend", (e) => {
    proofComposing = false;
    if (e.data) {
      finishTypingFont(e.data);
      window.MGHwpChar.formatText(activeRange()?.startContainer);
    }
    if (history.timer || e.data) { clearTimeout(history.timer); history.timer = setTimeout(record, 450); }
    refreshDocument();
  });
  // 2.6.40: 칸 너비가 정해지지 않은 표(문결 옛 표·웹에서 붙인 표)는 글을 칠수록 그 칸만 넓어지고 옆 칸이 좁아졌다.
  // 칸 안에 글을 넣거나 지우기 직전에 지금 보이는 칸 너비로 고정한다(‘너비 내용에 맞추기’ 표와 막대 차트 표는 그대로)
  function freezeTableColumns(table) {
    const resize = window.MGTableResize;
    if (!resize || !table?.isConnected || !editor.contains(table) || table.classList.contains("tbl-auto") || table.classList.contains("inline-chart")) return false;
    if (getComputedStyle(table).tableLayout === "fixed") return false;
    const shot = resize.snapshot(table);
    const total = shot.tracks.reduce((a, b) => a + b, 0);
    if (!shot.count || !(total > 0)) return false;
    let cols = [...table.querySelectorAll(":scope > colgroup > col, :scope > col")];
    if (cols.length !== shot.count || cols.some((col) => (col.span || 1) !== 1)) {
      for (const node of [...table.children]) if (node.tagName === "COLGROUP" || node.tagName === "COL") node.remove();
      const group = document.createElement("colgroup");
      for (let i = 0; i < shot.count; i++) group.append(document.createElement("col"));
      table.insertBefore(group, [...table.children].find((node) => node.tagName !== "CAPTION") || null);
      cols = [...group.children];
    }
    cols.forEach((col, i) => { col.style.width = `${Math.round(shot.tracks[i] / total * 10000) / 100}%`; });
    table.style.tableLayout = "fixed";
    return true;
  }
  editor.addEventListener("beforeinput", (e) => {
    if (doc.settings.readOnly || /^(history|format)/.test(e.inputType || "")) return;
    const node = activeRange()?.startContainer;
    let table = (node?.nodeType === 1 ? node : node?.parentElement)?.closest("td,th")?.closest("table");
    for (; table && editor.contains(table); table = table.parentElement?.closest("table")) freezeTableColumns(table);
  }, true);
  editor.addEventListener("beforeinput", (e) => {
    paragraphBreak = null;
    if (typingFont && !proofComposing && (!pendingFont(activeRange()) || !/^(insertText|insertParagraph|insertLineBreak|insertCompositionText)$/.test(e.inputType))) typingFont = null;
    if (!e.defaultPrevented && !e.isComposing && !proofComposing && !doc.settings.readOnly && (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak")) {
      const r = activeRange();
      if (!r) return;
      // 바로 전에 조합을 끝낸 한글도 줄바꿈 한 번의 실행 취소로 사라지지 않게 한다.
      if (history.timer) record(); else captureHistorySelection();
      if (!typingFont) carryFontAcrossBreak(r);
      if (e.inputType === "insertParagraph") prepareParagraphBreak(r);
      return;
    }
    if (e.inputType === "historyUndo") { e.preventDefault(); undo(); }
    else if (e.inputType === "historyRedo") { e.preventDefault(); redo(); }
    else captureHistorySelection();
  });
  // 글자를 치거나 지울 때만 숨긴다. Shift·방향키·Ctrl 조합(고르기·옮기기)으로는 숨기지 않는다
  editor.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(Shift|Control|Alt|Meta|CapsLock|Arrow|Home|End|Page|Escape|F\d|Insert|ContextMenu|HangulMode|HanjaMode)/.test(e.key)) return;
    hideSelbar();
  });
  editor.addEventListener("paste", (e) => {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    const apply = () => {
      if (html) return document.execCommand("insertHTML", false, window.MGContext?.preparePaste ? window.MGContext.preparePaste(html) : sanitize(html.replace(/<!--[\s\S]*?-->/g, "")));
      if (text) return document.execCommand("insertText", false, text);
      return false;
    };
    if (!window.MGNotes?.guardMutation(apply)) apply();
  });
  editor.addEventListener("click", (e) => {
    const note = e.target.closest("[data-note]");
    if (note) { if (note.dataset.noteKind === "comment" && window.MGComments) window.MGComments.openNote(note); else showNote(note); return; }
    const a = e.target.closest("a[href]");
    if (a) window.MGLinks.activate(e,a);
  });
  editor.addEventListener("contextmenu", (e) => {
    refreshProof();
    const caret = document.caretRangeFromPoint(e.clientX, e.clientY);
    const issue = liveProof.at(caret, e.clientX, e.clientY);
    if (issue) { e.preventDefault(); showProofFix(issue, e.clientX, e.clientY); }
  });
  canvas.addEventListener("scroll", () => { if (!selbar.hidden) placeSelbar(); markOutline(); }, { passive: true });
  // Ctrl+휠·터치패드 핀치: 움직인 만큼 비례해서(휠 한 칸 ≈ 10%), 마우스가 가리키는 곳을 그 자리에 둔 채 확대한다(한글처럼).
  // 예전에는 값과 상관없이 한 번에 ±10%라 핀치 몇 번에 100%→150%로 튀었고, 기준이 커서 자리였다(2026-12-02 감사)
  let zoomWheel = 0;
  canvas.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomWheel += -e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    const step = Math.trunc(zoomWheel / 10);
    if (!step) return;
    zoomWheel -= step * 10;
    const before = paper.getBoundingClientRect();
    const rx = before.width ? (e.clientX - before.left) / before.width : 0.5, ry = before.height ? (e.clientY - before.top) / before.height : 0.5;
    setZoom(ui.zoom + step);
    // 배율을 바꾼 뒤 쪽 배치가 한 프레임 늦게 끝나기도 해서, 바로 한 번·다음 프레임에 한 번 더 맞춘다
    const keep = () => {
      const after = paper.getBoundingClientRect();
      canvas.scrollLeft += after.left + rx * after.width - e.clientX;
      canvas.scrollTop += after.top + ry * after.height - e.clientY;
    };
    keep();
    requestAnimationFrame(() => { keep(); requestAnimationFrame(keep); });
  }, { passive: false });
  canvas.addEventListener("pointerdown", (e) => {
    if (e.defaultPrevented || (e.target !== canvas && e.target.id !== "paper-wrap") || e.button === 1) return;
    const frame = canvas.getBoundingClientRect();
    const left = frame.left + canvas.clientLeft, top = frame.top + canvas.clientTop;
    // 진짜 스크롤 막대는 오른쪽·아래에만 있다. scrollbar-gutter: both-edges로 왼쪽에 비워 둔 자리는 빈 여백이라
    // 막대로 보면 안 된다(2.6.20에서 그 자리를 누르면 본문 포커스가 빠져 Backspace·복사가 듣지 않았다)
    if (e.clientX >= left + canvas.clientWidth || e.clientY >= top + canvas.clientHeight) return; // Native scrollbar.
    // Clicking beside a sheet must keep the current selection available for Copy and Delete.
    e.preventDefault();
    if (e.button !== 0 || e.pointerType !== "mouse" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const lastSheet = $("page-sheets").lastElementChild || paper;
    const end = documentRect(lastSheet);
    if (e.clientX < end.left || e.clientX >= end.right || e.clientY < end.bottom) return;
    const r = document.createRange(); r.selectNodeContents(editor); r.collapse(false); selectRange(r);
  });
  if (typeof ResizeObserver === "function") {
    // Android panels resize the canvas during the layout switch. Apply zoom after size notifications finish.
    // 크기 감시 콜백 안에서 바로 배율을 바꾸면 같은 프레임에 다시 크기가 바뀌어 감시가 맴돈다(ResizeObserver loop, 화면이 한 번 더 그려짐) → 다음 프레임에 한 번만 맞춘다
    let fitFrame = 0;
    const onCanvasResize = () => { if (!fitFrame) fitFrame = requestAnimationFrame(() => { fitFrame = 0; autoFit(); }); };
    new ResizeObserver(onCanvasResize).observe(canvas, { box: "border-box" });
  }
  window.addEventListener("resize", () => { autoFit(); placeSelbar(); setSeg($("insp-seg"), (b) => b.dataset.page === ui.inspector); setSeg($("scope-seg"), (b) => b.dataset.scope === ai.scope); refreshDocument(); });

  document.addEventListener("mg:object-font-selection", () => reflectObjectFont());
  document.addEventListener("mg:object", () => reflectObjectFont());
  $("font-family").addEventListener("change", event => applyFontChoice(event.target.value));
  $("font-size").addEventListener("change", (e) => setFontSize(e.target.value));
  $("font-size").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); setFontSize(e.target.value); }
  });
  $("line-height").addEventListener("change", (e) => setLineHeight(e.target.value));
  $("zoom").addEventListener("input", (e) => setZoom(Number(e.target.value)));
  $("header-text").addEventListener("input", (e) => { doc.settings.headerText = e.target.value; renderPage(); changed(); });
  $("footer-text").addEventListener("input", (e) => { doc.settings.footerText = e.target.value; renderPage(); changed(); });
  $("page-numbers").addEventListener("change", (e) => { doc.settings.pageNumbers = e.target.checked; renderPage(); changed(); });
  $("proof-toggle").addEventListener("change", (e) => { ui.proof = e.target.checked; refreshProof(); });
  $("margin-fields").addEventListener("change", (e) => { const f = e.target.closest("[data-margin-field]"); if (f) setMargin(f.dataset.marginField, f.value); });
  $("image-input").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) insertImage(f); });
  $("find-input").addEventListener("input", () => runFind(true));
  $("find-input").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } else if (e.key === "Escape") { e.preventDefault(); closeFind(); editor.focus(); } });
  $("replace-input").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); replaceOne(); } });
  $("prompt").addEventListener("input", autoGrow);
  $("prompt").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); }
    else if (e.key === "Escape" && ai.busy) { e.preventDefault(); cancelAI(); }
  });
  $("composer").addEventListener("submit", (e) => {
    e.preventDefault();
    if (ai.busy) { cancelAI(); return; }
    const p = $("prompt").value.trim();
    if (!p) { $("prompt").focus(); return; }
    runAI({ action: "chat", prompt: p }).catch(report);
  });

  // 윈도우 키 조합(Win+Shift+S 캡처 도구, Win+V 클립보드, Win+H 받아쓰기…)은 운영 체제 몫이다.
  // 크로미엄은 윈도우 키를 metaKey로 넘기므로, 앱의 어떤 단축키도 이를 Ctrl처럼 받지 않게 맨 앞에서 끊는다.
  if (!appleKeys) {
    window.addEventListener("keydown", (e) => { if (e.metaKey || e.key === "Meta" || e.key === "OS") e.stopImmediatePropagation(); }, true);
    window.addEventListener("keyup", (e) => { if (e.metaKey || e.key === "Meta" || e.key === "OS") e.stopImmediatePropagation(); }, true);
  }
  document.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      if (!popover.hidden) { hidePopover(); return; }
      if (!selbar.hidden) { hideSelbar(); return; }
      if (ui.findOpen) { closeFind(); return; }
      if (ai.busy) { cancelAI(); return; }
    }
    if (sheet.open) return;
    if (e.key === "F6" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !doc.settings.readOnly &&
        (editor.contains(e.target) || (!popover.hidden && popover.classList.contains("style-menu") && popover.contains(e.target)))) {
      e.preventDefault();
      if (!e.repeat) showStyleMenu(document.body, true);
      return;
    }
    const ctrl = primaryModifier(e);
    if (ctrl && e.key === "F10") { e.preventDefault(); rememberRange(); insertSymbol(); return; }
    // 맥: ⌥⌘F 찾아 바꾸기, ⌘G·⇧⌘G 다음·이전 찾기(⌥를 누르면 e.key가 ƒ 같은 글자가 되니 자리로 본다)
    if (appleKeys && ctrl && e.altKey && !e.shiftKey && e.code === "KeyF") { e.preventDefault(); rememberRange(); openFind(true); return; }
    if (appleKeys && ctrl && !e.altKey && e.code === "KeyG" && window.MGFind) { e.preventDefault(); if (e.shiftKey) window.MGFind.prev(); else window.MGFind.next(); return; }
    if (!ctrl || e.altKey) return;
    const k = e.key.toLowerCase();
    const map = {
      n: newDoc, o: () => openDoc(), s: () => saveDoc(e.shiftKey), p: printDoc, f: () => openFind(false), k: insertLink,
      // ⌘H는 맥에서 ‘문결 가리기’다. 찾아 바꾸기는 윈도우 Ctrl+H, 맥 ⌥⌘F
      ...(appleKeys ? {} : { h: () => openFind(true) }),
      "=": () => setZoom(ui.zoom + 10), "+": () => setZoom(ui.zoom + 10), "-": () => setZoom(ui.zoom - 10), "0": () => setZoom(100),
      enter: pageBreak, j: () => togglePanel("ai"),
    };
    const inEditor = editor.contains(e.target);
    const inField = e.target.matches?.("input, textarea, select");
    if (!inField && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (!inField && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (["b", "i", "u"].includes(k)) { if (inEditor) { e.preventDefault(); runAction({ b: "bold", i: "italic", u: "underline" }[k]); } return; }
    if (k === "enter" && !inEditor) return;
    if (map[k]) { e.preventDefault(); rememberRange(); Promise.resolve().then(map[k]).catch(report); }
  });

  // Chromium exposes an in-document image as HTML and sometimes as a file.
  // Keep its DOM identity until the drop so it cannot be imported a second time.
  let pressedImage = null, draggedImage = null;
  const imageBoundary = '.locked,[contenteditable="false"],[data-comment-id],[data-note],[data-bookmark],ins,del,figure';
  const plainImageParent = "p,div,h1,h2,h3,h4,h5,h6,li,td,th";
  function onlyImage(link) {
    if (!link?.matches("a")) return null;
    const children = [...link.childNodes].filter(node => node.nodeType !== Node.TEXT_NODE || node.textContent.trim());
    return children.length === 1 && children[0].nodeName === "IMG" ? children[0] : null;
  }
  editor.addEventListener("pointerdown", e => { pressedImage = e.target.closest?.("img") || null; }, true);
  editor.addEventListener("dragstart", e => {
    const selection = window.getSelection();
    const range = selection?.rangeCount === 1 ? selection.getRangeAt(0) : null;
    const single = range && range.startContainer === range.endContainer && range.endOffset === range.startOffset + 1
      ? range.startContainer.childNodes[range.startOffset] : null;
    const source = e.target.nodeType === Node.ELEMENT_NODE ? e.target : e.target.parentElement;
    let img = source.closest("img") || (pressedImage && source.contains(pressedImage) ? pressedImage : onlyImage(source));
    if (!img && single?.nodeName === "IMG") img = single;
    if (!img && single?.nodeType === Node.ELEMENT_NODE) img = onlyImage(single);
    if (!img || !editor.contains(img)) return;
    const link = img.closest("a");
    if (range && !range.collapsed && range.intersectsNode(img) && single !== img && !(link && single === link)) return;
    if (doc.settings.readOnly || img.closest(imageBoundary) || (link && onlyImage(link) !== img)) { e.preventDefault(); return; }
    const node = link || img;
    if (!node.parentElement.matches(plainImageParent)) { e.preventDefault(); return; }
    draggedImage = { img, node, turn:doc.turn };
    e.dataTransfer.effectAllowed = "move";
  });
  document.addEventListener("dragend", () => { pressedImage = draggedImage = null; });
  window.addEventListener("pointerup", () => { pressedImage = null; });
  function moveDraggedImage(e) {
    const { img, node, turn } = draggedImage;
    if (doc.turn !== turn || doc.settings.readOnly || !editor.contains(node) || img.closest(imageBoundary)) return;
    const caret = document.caretRangeFromPoint(e.clientX, e.clientY);
    const at = caret?.startContainer;
    const dest = at?.nodeType === Node.ELEMENT_NODE ? at : at?.parentElement;
    if (!dest || !editor.contains(dest) || !dest.isContentEditable || node.contains(dest)
        || dest.closest(imageBoundary + ",a") || !dest.matches(plainImageParent + ",span,b,i,u,s,strong,em,font,mark,sub,sup")) return;
    const parent = node.parentElement;
    record();
    caret.insertNode(node);
    if (parent !== editor && !parent.hasChildNodes()) parent.append(document.createElement("br"));
    caret.setStartAfter(node); caret.collapse(true);
    selectRange(caret);
    window.MGRibbon?.selectImage(img);
    commit();
  }
  // 외부 파일 끌어다 놓기: 문서는 열고, 그림은 놓은 자리에 넣는다
  let dragDepth = 0;
  const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragenter", (e) => { if (!draggedImage && isFileDrag(e)) { dragDepth++; document.body.classList.add("dropping"); } });
  document.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dropping"); } });
  document.addEventListener("dragover", (e) => {
    if (draggedImage) { e.preventDefault(); e.dataTransfer.dropEffect = editor.contains(e.target) ? "move" : "none"; }
    else if (isFileDrag(e)) e.preventDefault();
  });
  document.addEventListener("drop", (e) => {
    if (draggedImage) {
      e.preventDefault();
      if (editor.contains(e.target)) moveDraggedImage(e);
      pressedImage = draggedImage = null;
      return;
    }
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0; document.body.classList.remove("dropping");
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (file.type.startsWith("image/")) {
      const caret = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (caret && editor.contains(caret.startContainer)) selectRange(caret);
      insertImage(file);
      return;
    }
    const p = host.pathForFile?.(file);
    if (p && /\.(mgy|fwp|hwpx|hwp|docx|txt|md|html?)$/i.test(p)) openDoc(p).catch(report);
    else toast("문결 문서·한글 문서·텍스트·그림을 놓을 수 있어요.", "warn");
  });

  host.on("app:save-and-close", async () => {
    let closing = false;
    try { closing = await saveDoc(); if (closing) host.closeNow(); }
    catch (err) { report(err); }
    finally { if (!closing) host.setDirty(doc.dirty); }
  });
  host.on("doc:open-path", (f) => openDoc(f).catch(report));
  window.addEventListener("beforeunload", () => { /* 닫기 확인은 메인 프로세스가 한다 */ });

  // ---------------------------------------------------------------- 시작
  // 글꼴 목록: 추천 글꼴 + 이 PC에 설치된 글꼴 전부(Local Font Access). 최근 쓴 글꼴을 맨 위에 둔다
  const KO_NAMES = {
    "Malgun Gothic": "맑은 고딕", "Malgun Gothic Semilight": "맑은 고딕 Semilight", Batang: "바탕", BatangChe: "바탕체", Gulim: "굴림", GulimChe: "굴림체",
    Dotum: "돋움", DotumChe: "돋움체", Gungsuh: "궁서", GungsuhChe: "궁서체", "HCR Batang": "함초롬바탕", "HCR Dotum": "함초롬돋움",
    NanumGothic: "나눔고딕", NanumMyeongjo: "나눔명조", NanumBarunGothic: "나눔바른고딕", NanumSquare: "나눔스퀘어", NanumPen: "나눔손글씨 펜",
    "Nanum Brush Script": "나눔손글씨 붓", NanumGothicCoding: "나눔고딕코딩", "New Gulim": "새굴림", "Yet R": "옛한글",
  };
  const isKoreanFont = (n) => /[가-힣]/.test(n) || !!KO_NAMES[n] || /^(HCR|Nanum|Noto (Sans|Serif) (KR|CJK KR)|KoPub|Spoqa|Pretendard|SUIT|Gowun|IBM Plex Sans KR|Apple SD|Sandoll|HY|Hancom|Hamchorom|Yoon|Gmarket|Cafe24|Binggrae|BM |Jalnan|S-Core|Ridibatang)/i.test(n);
  const cssFamily = (n) => `"${String(n).replace(/["\\]/g, "")}"`;
  const recentFonts = () => { try { return JSON.parse(localStorage.getItem("mg.recentFonts") || "[]").filter((x) => typeof x === "string").slice(0, 8); } catch { return []; } };
  function rememberFont(css) {
    const list = [css, ...recentFonts().filter((x) => x !== css)].slice(0, 8);
    localStorage.setItem("mg.recentFonts", JSON.stringify(list));
    fillFontSelect();
  }
  let fontCatalog = { picks: FONTS, ko: [], en: [] };
  function fillFontSelect() {
    const sel = $("font-family");
    if (!sel) return;
    const cur = sel.value;
    const opt = (css, label) => `<option value='${css.replace(/'/g, "")}' style='font-family:${css.replace(/'/g, "")}'>${esc(label)}</option>`;
    const labelOf = (css) => { const f = FONTS.find((x) => x.css === css); if (f) return f.label; const n = css.replace(/^"|"$/g, ""); return KO_NAMES[n] || n; };
    const recent = recentFonts();
    const group = (label, items) => (items.length ? `<optgroup label="${esc(label)}">${items.join("")}</optgroup>` : "");
    sel.innerHTML =
      group("최근 쓴 글꼴", recent.map((css) => opt(css, labelOf(css)))) +
      group("기본 제공 글꼴", (window.MGBundledFonts?.choices || []).map(name => '<option value="'+esc(cssFamily(name))+'">'+esc(name)+'</option>')) +
      group("추가한 글꼴", [...new Set(window.MGFonts?.families() || [])].map((name) => opt(cssFamily(name), name))) +
      group("추천", fontCatalog.picks.flatMap((f) => {
        // 2.6.30: KoPub은 이 기기에 깔린 굵기별 글꼴(KoPubWorld바탕체 Light·Medium·Bold)을 각각 넣는다
        const kopub = /^"KoPub (바탕|돋움)"$/.exec(f.css);
        if (!kopub) return [opt(f.css, f.label)];
        return (window.MGFonts?.koPubCuts?.() || []).filter((name) => name.includes(kopub[1] + "체 ")).map((name) => opt(cssFamily(name), name));
      })) +
      group(`한글 글꼴 (${fontCatalog.ko.length})`, fontCatalog.ko.map((n) => opt(cssFamily(n), KO_NAMES[n] || n))) +
      group(`영문 글꼴 (${fontCatalog.en.length})`, fontCatalog.en.map((n) => opt(cssFamily(n), n)));
    if (cur && ![...sel.options].some((option) => option.value === cur)) {
      const option = new Option(labelOf(cur), cur);
      option.dataset.documentFont = "";
      sel.add(option);
    }
    if (cur) sel.value = cur;
    const fb = document.getElementById("fb-font");
    if (fb) {
      const value = cur || fb.value;
      fb.innerHTML = sel.innerHTML;
      if (value && ![...fb.options].some((option) => option.value === value)) {
        const option = new Option(labelOf(value), value);
        option.dataset.documentFont = "";
        fb.add(option);
      }
      if (value) fb.value = value;
    }
    window.MGFontPicker?.refresh();
  }
  async function pickFonts() {
    await window.MGFonts?.macReady?.();
    const probes = FONTS.filter(font => !window.MGBundledFonts?.has(font.css));
    await Promise.allSettled(probes.map((f) => document.fonts.load(`16px ${f.css}`, "가A")));
    const ctx = document.createElement("canvas").getContext("2d");
    const probe = "가나다 문결 Aa 123";
    const width = (f) => { ctx.font = `32px ${f}`; return ctx.measureText(probe).width; };
    const m1 = width("monospace"), m2 = width("serif");
    const ok = probes.filter((f) => width(`${f.css}, monospace`) !== m1 || width(`${f.css}, serif`) !== m2);
    // 안드로이드·웹은 KoPub을 앱에 실어 두어 위 점검에서 빠진다. 추천에도 넣는다(2.6.30까지 추천 칸에 Georgia·Arial만 보였다)
    const bundledPicks = FONTS.filter((f) => window.MGBundledFonts?.has(f.css));
    fontCatalog.picks = ok.length || bundledPicks.length ? FONTS.filter((f) => ok.includes(f) || bundledPicks.includes(f)) : FONTS;
    defaultFont = ok.some((f) => f.label === "KoPub 바탕") || window.MGBundledFonts?.has("KoPub 바탕") ? '"KoPub 바탕"' : '"Batang"';
    // 이 PC에 설치된 글꼴(세로쓰기용 @글꼴·산돌고딕 굵기별 이름·추천에 이미 있는 것은 뺀다)
    try {
      if (window.queryLocalFonts) {
        const faces = await window.queryLocalFonts();
        const fams = [...new Set(faces.map(x => x.family))];
        window.MGFonts?.setSystemFaces(faces);
        const picked = new Set(fontCatalog.picks.map((f) => f.css.replace(/^"|"$/g, "")));
        picked.add("Malgun Gothic"); picked.add("Batang"); picked.add("HCR Batang");
        const rest = fams.filter((n) => n && !n.startsWith("@") && !/^AppleSDGothicNeo|^KoPub\s*(World)?\s*(Batang|Dotum|바탕|돋움)/i.test(n) && !picked.has(n));
        fontCatalog.ko = rest.filter(isKoreanFont).sort((a, b) => (KO_NAMES[a] || a).localeCompare(KO_NAMES[b] || b, "ko"));
        fontCatalog.en = rest.filter((n) => !isKoreanFont(n)).sort((a, b) => a.localeCompare(b, "en"));
      }
    } catch { /* 설치 글꼴을 못 읽으면 추천 글꼴만 */ }
    fillFontSelect();
  }


  const SAMPLE = `<p class="paper-kicker">작업 노트</p><h1 class="doc-title">작업을 기록한다는 것</h1><p class="doc-subtitle">도구는 무엇을 대신하고, 우리는 무엇을 배우는가</p>
<h2>1. 기록의 목적</h2><p>새로운 도구를 익힐 때는 완성한 작업물과 함께 어떤 결정을 내렸는지도 기록해 두는 편이 좋다. 몇일 뒤 작업을 다시 열었을 때, 어떤 선택이 결과에 영향을 주었는지 알아볼수 있다.</p>
<p>초안을 검토한후 의견을 정리하고, 다음 작업에서 다시 확인할 기준을 남긴다. 이 기록은 결과를 설명하는 데에도, 작업을 이어받은 사람과 판단의 근거를 나누는 데에도 도움이 된다.</p>
<h2>2. 작업 후 확인할 질문</h2><ul><li>어떤 작업을 도구에 맡겼는가?</li><li>직접 손보는 과정에서 새로 알게 된 것은 무엇인가?</li><li>다음 작업에서도 유지하고 싶은 판단 기준은 무엇인가?</li></ul>
<blockquote>기록은 결과보다 판단을 남긴다.</blockquote>`;

  async function start() {
    addIcons();
    renderSelbar();
    $("text-colors").innerHTML = TEXT_COLORS.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" title="${c}"></button>`).join("") + `<button type="button" class="swatch rainbow" data-picker="text" title="다른 색 고르기"></button>`;
    $("mark-colors").innerHTML = MARK_COLORS.map((c) => `<button type="button" class="swatch${c ? "" : " none"}" data-mark="${c || ""}" style="${c ? `background:${c}` : ""}" title="${c ? "형광펜" : "형광펜 지우기"}"></button>`).join("") + `<button type="button" class="swatch rainbow" data-picker="mark" title="다른 형광펜 색 고르기"></button>`;
    document.execCommand("styleWithCSS", false, true);
    document.execCommand("defaultParagraphSeparator", false, "p");
    fillFontSelect();
    // Font discovery can wait for system permissions. Document opening must stay responsive.
    pickFonts().catch(() => {});
    const info = await host.info();
    const recovery = isAndroid && host.readRecovery ? await host.readRecovery().catch(error => { report(error); return null; }) : null;
    let restored = null;
    const pendingOpen = host.takePendingOpen ? await host.takePendingOpen() : info.pendingOpen;
    if (pendingOpen) await openDoc(pendingOpen).catch((err) => { report(err); if (!doc.turn && pristine()) loadDocument({ title: "제목 없는 문서", html: "<p><br></p>" }); });
    // 두 번째부터 뜨는 창(새 문서)은 예시 대신 빈 문서로 연다
    // 예시 문서는 점검 때만 연다. 평소에는 빈 새 문서로 시작한다(사용자 요청)
    else if (recovery) restored = await restoreAndroid(recovery);
    else if (!info.shot) { loadDocument({ title: "제목 없는 문서", html: "<p><br></p>" }); setTimeout(() => editor.focus(), 50); }
    else loadDocument({ title: "작업 노트", html: SAMPLE, sample: true });
    const initialTurn = doc.turn;
    autoFit();
    setSeg($("scope-seg"), (b) => b.dataset.scope === ai.scope);
    setInspector(null);
    await loadAIStatus();
    // AI가 아무것도 연결되지 않았으면 이 PC에 이미 있는 모델을 찾아 연결해 둔다(켜는 것은 처음 물을 때)
    if (!ai.status?.provider && host.local) {
      host.local.auto().then((r) => { if (r.ok && r.picked) { ai.status = r.status; renderAIHead(); renderAIHome(); toast(`이 컴퓨터에 있는 ${r.picked.name}(${r.picked.from})을 찾아 AI로 연결해 뒀어요.`); } }).catch(() => {});
    }
    document.dispatchEvent(new CustomEvent("mg:ready"));
    recoveryEnabled = isAndroid && !!host.writeRecovery;
    if (restored) {
      if (restored.pageView) window.MG.setPageView(restored.pageView, { preserveAnchor: false });
      if (restored.autoFit) fitZoom(restored.zoomMode || "initial"); else setZoom(restored.zoom || 100);
      if (restored.note) window.MGNotes?.restoreHistoryFocus?.(restored.note);
      else setCaret(restored.selection);
      if (Array.isArray(restored.scroll)) canvas.scrollTo(...restored.scroll);
      toast("작업하던 문서를 복구했어요.");
    }
    if (!info.shot && !pendingOpen && !info.pendingRecover && !info.openingExternal && localStorage.getItem("mg.welcome") !== "2") {
      setTimeout(() => {
        if (doc.turn === initialTurn && !doc.dirty && !sheet.open && localStorage.getItem("mg.welcome") !== "2") welcome();
      }, 350);
    }
  }
  // 한글식 도구 줄(ribbon.js)과 AI 넣기(aiinsert.js)가 쓰는 앱 속 기능
  window.MG = {
    host, $, esc, nf, icon, brand, addIcons, primaryModifier, shortcutLabel, wideAndroid, MM, editor, paper, canvas, workspace, doc, ui, ai,
    STYLES, FONTS, TEXT_COLORS, MARK_COLORS, PAPERS, NUMBER_POS, NUMBER_FORMATS, NUMBER_SHAPES, PAGE_AREA_TYPES, MARGIN_PRESETS,
    toast, report, getBlock, activeRange, rememberRange, restoreRange, selectRange, exec, insertHTML, adoptStyle, settleAdopted, sanitize, changed,
    renderPage, refreshDocument, pageSize, setZoom, fitZoom, documentRect, scaledEditorRect, setInspector, setSidebar, togglePanel, openFind, closeFind,
    getPageView, setPageView, pageSlot, pageViewRowLimit:wrappedColumns ? 8 : 1, displayedPaperWidth, displayedPaperHeight, setSpread, spreadActive, spreadPitchX, spreadPageCount, pageAtPoint, numberText,
    showMenu, showMarginMenu, hidePopover, openSheet, closeSheet, simpleSheet, sheetError, applyStyle, styleParagraph, setFontSize, stepFontSize, blankSizeBlock, setLineHeight, setMark, markState, reflectMark, reflectFormat, captureViewport, restoreViewport, focusWithoutScroll,
    newDoc, openDoc, saveDoc, get saving() { return !!pendingSave; }, exportDoc, printDoc, about, docHTML, encryptText, textRuns, rangeFor, textBlocks, refreshProof, liveProof, proofIssues: () => proofIssues,
    tablePicker, insertChart, shapeMenu, insertNote, insertLink, insertFormula, insertSymbol, insertImage, renumberNotes, pageBreak, privacyCheck, proofList, notesList,
    undo, redo, commit, record, history, settle,
    runAI, polishSelection, openAISetup, modelStorageRow, loadAIStatus, renderMarkdownLite, menus, actions, welcome, loadDocument, placeSelbar, hideSelbar,
    refreshFontChoices: fillFontSelect, refreshStyleChoices, reflectFontFamily, applyFontChoice, pendingFont, boldState, objectFontSelection, setObjectFont, pickedCells, inPickedCells,
  };
  window.__mg = window.MG;
  const startApp = () => start().catch((err) => { console.error(err); toast(err.message || "시작하지 못했어요.", "warn"); });
  if (document.readyState === "complete") startApp();
  else document.addEventListener("DOMContentLoaded", startApp, { once: true });
})();
