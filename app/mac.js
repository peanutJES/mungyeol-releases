// 맥에서만: 메뉴 막대 명령 받기, 단축키 표기를 ⌘·⌥·⇧로, 입력 칸의 ⌘Z.
// (메뉴 막대는 main.js macMenu. 화면이 이미 받는 단축키는 메뉴에 표시만 하고, 메뉴를 고르면 여기로 온다)
(() => {
  "use strict";
  const MG = window.MG;
  if (!MG || MG.host.platform !== "mac") return;
  const { editor } = MG;
  const sheet = document.getElementById("sheet");
  const isField = (el) => !!el && el !== editor && !editor.contains(el) && (el.matches?.("input, textarea") || el.isContentEditable);

  // ---------------------------------------------------------------- 입력 칸의 ⌘Z·⇧⌘Z
  // 일렉트론은 메뉴에 ‘실행 취소’ 역할이 없으면 입력 칸에서 ⌘Z가 듣지 않는다. 본문은 문결의 되돌리기가 맡는다.
  window.addEventListener("keydown", (e) => {
    if (!e.metaKey || e.ctrlKey || e.altKey || e.code !== "KeyZ" || e.isComposing) return;
    const t = document.activeElement;
    if (!isField(t)) return;
    e.preventDefault();
    document.execCommand(e.shiftKey ? "redo" : "undo");
  }, true);

  // ---------------------------------------------------------------- 메뉴 막대 명령
  const R = () => window.MGRibbon;
  function anchorFor(id) {
    const shown = document.querySelector(`#ribbon [data-tool-id="${CSS.escape(id)}"]`);
    if (shown && shown.offsetParent) return shown;
    // 리본에 보이지 않는 도구는 커서 자리에 붙여 연다
    let a = document.getElementById("mg-menu-anchor");
    if (!a) { a = document.createElement("div"); a.id = "mg-menu-anchor"; a.className = "cm-anchor"; a.style.position = "fixed"; document.body.append(a); }
    const r = MG.activeRange?.() || MG.ui.lastRange;
    const rect = r ? (r.getClientRects()[0] || r.getBoundingClientRect()) : null;
    const tb = document.getElementById("ribbon")?.getBoundingClientRect();
    Object.assign(a.style, { left: `${rect && rect.width + rect.height ? rect.left : (tb?.left || 0) + 200}px`, top: `${rect && rect.width + rect.height ? rect.bottom : tb?.bottom || 120}px` });
    return a;
  }
  function runTool(tab, id) {
    const t = R()?.TABS?.[tab]?.tools?.find((x) => x && x !== "|" && x.id === id)
      || Object.values(R()?.TABS || {}).flatMap((x) => x.tools || []).find((x) => x && x !== "|" && x.id === id);
    if (!t) return;
    MG.rememberRange();
    Promise.resolve().then(() => t.run(anchorFor(id))).catch(MG.report);
  }
  // 화면이 단축키로 이미 하는 일은 같은 글쇠를 화면에 보내 똑같이 처리한다
  function key(code, k, mods = {}) {
    const target = editor.contains(document.activeElement) ? document.activeElement : editor;
    if (!editor.contains(document.activeElement)) { MG.restoreRange?.(); }
    target.dispatchEvent(new KeyboardEvent("keydown", { key: k, code, metaKey: true, bubbles: true, cancelable: true, ...mods }));
  }
  const fieldEdit = (cmd) => { if (isField(document.activeElement)) { document.execCommand(cmd); return true; } return false; };
  const COMMANDS = {
    about: () => MG.about(),
    "check-updates": () => window.MGUpdate?.check(true),
    whatsnew: () => window.MGWhatsNew?.show({ all: true }),
    "ai-settings": () => MG.openAISetup(),
    new: () => MG.newDoc(),
    open: () => MG.openDoc(),
    save: () => MG.saveDoc(),
    saveas: () => MG.saveDoc(true),
    "export-pdf": () => MG.exportDoc("pdf"),
    reveal: () => (MG.doc.path ? MG.host.doc.reveal(MG.doc.path) : MG.toast("저장한 문서만 Finder에서 볼 수 있어요.")),
    print: () => MG.printDoc(),
    undo: () => { if (!fieldEdit("undo")) MG.undo(); },
    redo: () => { if (!fieldEdit("redo")) MG.redo(); },
    "paste-match": () => window.MGContext?.pasteMatch(),
    find: () => MG.openFind(false),
    replace: () => MG.openFind(true),
    "find-next": () => window.MGFind?.next(),
    "find-prev": () => window.MGFind?.prev(),
    hanja: () => { MG.rememberRange(); window.MGReview?.hanja(); },
    symbol: () => { MG.rememberRange(); MG.insertSymbol(); },
    "zoom-in": () => MG.setZoom(MG.ui.zoom + 10),
    "zoom-out": () => MG.setZoom(MG.ui.zoom - 10),
    "zoom-reset": () => MG.setZoom(100),
    "goto-page": () => window.MGShortcuts?.goToPage(),
    "panel-ai": () => MG.togglePanel("ai"),
    link: () => { MG.rememberRange(); MG.insertLink(); },
    "page-break": () => key("Enter", "Enter"),
    bold: () => key("KeyB", "b"),
    italic: () => key("KeyI", "i"),
    underline: () => key("KeyU", "u"),
  };
  // 시트(대화 상자)가 떠 있을 때 메뉴로 다른 창을 겹쳐 열지 않는다(되돌리기·정보 같은 것만)
  const DURING_SHEET = new Set(["undo", "redo", "about", "zoom-in", "zoom-out", "zoom-reset"]);
  function run(id) {
    if (typeof id !== "string") return;
    if (sheet?.open && !DURING_SHEET.has(id)) { if (id === "undo" || id === "redo") fieldEdit(id); return; }
    const tool = /^tool:([a-z]+):([a-z0-9-]+)$/.exec(id);
    if (tool) { runTool(tool[1], tool[2]); return; }
    const fn = COMMANDS[id];
    if (fn) Promise.resolve().then(fn).catch(MG.report);
  }
  MG.host.on?.("menu:command", run);
  MG.runMenuCommand = run;

  // ---------------------------------------------------------------- 단축키 표기를 맥 기호로
  // 도구 설명(title)·메뉴의 단축키 칸·알림·대화 상자 글에 남은 Ctrl+/Alt+를 ⌘/⌥로 바꾼다. 본문(문서 내용)은 건드리지 않는다.
  const label = MG.shortcutLabel;
  const WIN_KEYS = /\b(?:Ctrl|Alt|Shift)\+/;
  // 바꿀 것이 있을 때만 쓴다. 같은 값을 다시 쓰면 감시가 또 깨어나 끝없이 돈다(인쇄 미리 보기가 멈췄던 원인)
  const setText = (n) => { const next = label(n.data); if (next !== n.data) n.data = next; };
  const setTitle = (el) => { const next = label(el.title); if (next !== el.title) el.title = next; };
  const inDocument = (node) => { const el = node.nodeType === 1 ? node : node.parentElement; return !!el && (editor.contains(el) || !!el.closest?.("#paper, .paper-wrap, #pv-pages, #page-sheets, .page-notes, [contenteditable='true']")); };
  function fixText(root) {
    if (!root || inDocument(root)) return;
    if (root.nodeType === 3) { if (WIN_KEYS.test(root.data)) setText(root); return; }
    if (root.nodeType !== 1) return;
    if (root.hasAttribute?.("title") && WIN_KEYS.test(root.title)) setTitle(root);
    if (root.hasAttribute?.("aria-keyshortcuts")) { /* 보조 기술용 값은 표준 이름 그대로 둔다 */ }
    if (!WIN_KEYS.test(root.textContent || "") && !root.querySelector?.("[title]")) return;
    for (const el of root.querySelectorAll?.("[title]") || []) if (WIN_KEYS.test(el.title) && !inDocument(el)) setTitle(el);
    if (!WIN_KEYS.test(root.textContent || "")) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (WIN_KEYS.test(n.data) && !inDocument(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const hits = []; while (walk.nextNode()) hits.push(walk.currentNode);
    for (const n of hits) setText(n);
  }
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.target === editor || editor.contains(r.target)) continue;
      if (r.type === "attributes") { if (WIN_KEYS.test(r.target.title || "")) setTitle(r.target); continue; }
      if (r.type === "characterData") { fixText(r.target); continue; }
      for (const n of r.addedNodes) fixText(n);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["title"] });
  fixText(document.body);
})();
