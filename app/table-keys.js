// 표·본문의 Tab과 F5 셀 블록 글쇠(한글 2024처럼). 2026-12-02 사용자 “한글 2024에 비하면 … 인터렉티브한 것도”.
// - Tab: 표 칸에서는 다음 칸(Shift+Tab 앞 칸), 마지막 칸에서는 아래에 줄을 하나 더하고 그 줄 첫 칸으로 간다.
//   목록(li)에서는 수준 내리기(Shift+Tab 올리기), 그 밖의 본문에서는 진짜 탭 글자를 넣는다.
//   탭은 크로미엄이 insertText("\t")로 만드는 탭 칸(<span style="white-space:pre">\t</span>)이라 sanitize를 지나도 남고,
//   탭 간격은 한글 기본값(40pt, table-keys.css)에 맞추며, HWPX로 저장하면 <hp:tab/>이 된다(hwpx-writer.js).
//   Shift+Tab(표·목록 밖)은 한글의 내어쓰기: 커서 자리부터 둘째 줄이 시작하게 문단 왼쪽 여백·첫 줄 들여쓰기를 맞춘다.
//   커서가 본문에 있는 동안 Tab이 포커스를 편집기 밖(도구 단추)으로 빼지 않는다. 대화 상자·입력 칸의 Tab은 건드리지 않는다.
// - F5: 한 번 = 지금 칸 셀 블록, 두 번 = 셀 블록 넓히기(방향키로 넓힘), 세 번 = 표 전체. Esc로 끝낸다.
//   F5로 한 칸만 고른 상태에서 방향키를 누르면 블록이 옆 칸으로 옮겨 간다(한글처럼).
// - 셀 블록에서: Delete·Backspace = 고른 칸 내용 지우기(되돌리기 한 번), M 합치기, S 나누기, H 높이 같게, W 너비 같게,
//   L 셀 테두리(칸마다), B 셀 테두리(하나의 칸처럼: 바깥쪽을 미리 고름), C 셀 배경색. 셀 블록이 없으면 글자 입력을 가로채지 않는다.
//   한글 입력 상태(IME가 글쇠를 먼저 받아 keyCode 229)에서도 명령이 되게, 그때는 조합이 칸에 들어가지 않도록 잠깐 커서를 뺐다가 되돌린다.
(() => {
  "use strict";
  const MG = window.MG;
  if (!MG) return;
  const { editor } = MG;
  const O = () => window.MGObjects;
  const R = () => window.MGRibbon;
  const T = () => window.MGTableResize;
  const elementOf = (node) => (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement);
  const inEditor = (node) => !!node && editor.contains(node);
  const sheetOpen = () => !!document.getElementById("sheet")?.open;
  const readOnly = () => !!MG.doc.settings.readOnly;
  const tableOf = (cell) => cell?.closest("table");
  const cellsOf = (table) => [...table.rows].flatMap((row) => [...row.cells]);
  const locked = (table) => !table || !!table.closest(".locked,[contenteditable=false]");

  function liveRange() {
    const s = window.getSelection();
    if (!s?.rangeCount) return null;
    const r = s.getRangeAt(0);
    return inEditor(r.startContainer) && inEditor(r.endContainer) ? r : null;
  }
  // 편집기에서 친 글쇠인가(대화 상자·입력 칸·메모 칸은 빼고). 포커스가 body에 있어도 선택이 본문에 있으면 본문으로 본다.
  function fromEditor(e) {
    const t = e.target;
    if (sheetOpen() || O()?.objectMode) return false;
    if (t?.closest?.("input,textarea,select,dialog,.popover,.sheet")) return false;
    if (t === editor || inEditor(t)) return true;
    return t === document.body && !!liveRange();
  }
  function reveal(el) {
    const c = MG.canvas.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < c.top || r.bottom > c.bottom || r.left < c.left || r.right > c.right) el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function caretIn(cell, atEnd = false) {
    const r = document.createRange();
    r.selectNodeContents(cell);
    r.collapse(!atEnd);
    MG.selectRange(r);
    reveal(cell);
  }

  // ---------------------------------------------------------------- 셀 블록 단계(F5)
  const st = { level: 0, anchor: null, focus: null, single: false, hints: 0 };
  function setLevel(n) {
    st.level = n;
    document.body.classList.toggle("mg-cell-extend", n >= 2);
  }
  // 지금 셀 블록. 마우스 등 다른 길로 블록이 바뀌었으면 단계를 처음(1)으로 돌린다
  function block() {
    const b = O()?.cellBlock?.();
    if (!b || !b.cells.length) { if (st.level) setLevel(0); st.anchor = st.focus = null; return null; }
    if (b.anchor !== st.anchor || b.focus !== st.focus) { st.anchor = b.anchor; st.focus = b.focus; st.single = false; setLevel(1); }
    return b;
  }
  function pick(list, anchor, focus) {
    st.anchor = anchor; st.focus = focus;
    O().selectCells(list, anchor, focus);
    reveal(focus);
  }
  function neighbor(cell, dx, dy) {
    const { grid, positions } = T().gridOf(tableOf(cell));
    const p = positions.get(cell);
    if (!p) return null;
    const row = dy > 0 ? p.r + p.rs : dy < 0 ? p.r - 1 : p.r;
    const col = dx > 0 ? p.c + p.cs : dx < 0 ? p.c - 1 : p.c;
    return grid[row]?.[col] || null;
  }
  function pressF5() {
    const b = block();
    if (!b) {
      const cell = elementOf(liveRange()?.startContainer)?.closest("td,th");
      if (!inEditor(cell)) return false;
      pick([cell], cell, cell);
      st.single = true;
      setLevel(1);
      return true;
    }
    if (st.level <= 1) {
      setLevel(2);
      if (st.hints++ < 2) MG.toast("셀 블록 넓히기: 방향키로 넓히고 Esc로 끝내요.");
      return true;
    }
    const all = cellsOf(tableOf(b.focus)).filter(inEditor);
    pick(all, all[0], b.focus);
    setLevel(3);
    return true;
  }
  function arrow(b, key) {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
    const next = neighbor(b.focus, dx, dy);
    if (st.level >= 2) {
      if (next) pick(O().cellRectangle(b.anchor, next), b.anchor, next);
      return true;
    }
    if (st.single && b.cells.length === 1) {
      if (next) { pick([next], next, next); st.single = true; }
      return true;
    }
    return false; // 마우스로 고른 블록은 예전처럼(objects.js가 블록을 풀고 커서를 옮긴다)
  }

  // ---------------------------------------------------------------- 셀 블록 명령
  const OBJECTS = 'img, table, .mg-chart, .mg-shape, .mg-eq, sup.inline-note[data-note-kind="footnote"], sup.inline-note[data-note-kind="endnote"]';
  // 한글에서 가져온 칸은 글꼴이 td 대신 안쪽의 문단·글자에 붙어 있는 경우가 많다.
  function textElement(cell) {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (/\S/.test(n.data) && n.parentElement.closest("td,th") === cell &&
          !n.parentElement.closest(".inline-note,.mg-temp,.mg-shape,[contenteditable=false]")) return n.parentElement;
    }
    const br = cell.querySelector("br");
    return br && br.closest("td,th") === cell && !br.closest("[contenteditable=false]") ? br.parentElement : cell;
  }
  function inheritFont(cell, target, until = null) {
    // 직접 지정한 글자 모양만 잇는다. 글꼴을 따로 정하지 않은 칸은 문서 기본 글꼴을 계속 따른다.
    const chain = [];
    const first = textElement(cell);
    if (until && !until.contains(first)) return;
    for (let el = first; el && el !== until; el = el.parentElement) {
      chain.push(el);
      if (el === cell) break;
    }
    for (const el of chain.reverse()) {
      for (const prop of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "letterSpacing", "wordSpacing"]) {
        if (el.style[prop]) target.style[prop] = el.style[prop];
      }
      if (el.matches("b,strong") && !el.style.fontWeight) target.style.fontWeight = "700";
      if (el.matches("i,em") && !el.style.fontStyle) target.style.fontStyle = "italic";
      if (el.style.fontFamily) delete target.dataset.fontFace;
      if (el.dataset.fontFace) target.dataset.fontFace = el.dataset.fontFace;
      if (until && el.dataset.hwpChar && target.matches("p,div,h1,h2,h3,h4,h5,h6")) target.dataset.hwpChar = el.dataset.hwpChar;
    }
  }
  // 병합하거나 칸 안 글만 꺼내 붙일 때 td에서 물려받던 글꼴이 사라지지 않도록 한다.
  // 문단은 원래 모양을 우선하고, 문단 밖의 글자는 같은 줄 안에서만 묶는다.
  function carryTextStyle(cell, props) {
    if (!props.length) return;
    const copy = el => {
      for (const [prop, value] of props) if (!el.style.getPropertyValue(prop)) el.style.setProperty(prop, value);
      if (cell.dataset.fontFace && !el.dataset.fontFace && el.style.fontFamily === cell.style.fontFamily) el.dataset.fontFace = cell.dataset.fontFace;
    };
    let span;
    for (const child of [...cell.childNodes]) {
      if (child.nodeType === 1 && child.matches("p,div,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,pre,table,figure,hr")) {
        span = null;
        if (!child.matches("figure,hr,[contenteditable=false]")) copy(child);
      } else {
        if (!span) {
          span = document.createElement("span");
          copy(span);
          child.before(span);
        }
        span.append(child);
      }
    }
  }
  function emptyCell(cell, keepFont = true) {
    // 칸의 첫 문단 모양(글자 크기·줄 간격 같은 한글 문단 속성)은 남기고 글만 비운다
    const first = cell.firstElementChild;
    const shell = first && /^(P|DIV|H[1-6])$/.test(first.tagName) && !first.matches("[contenteditable=false],.mg-shape,.mg-chart") ? first.cloneNode(false) : null;
    if (keepFont) inheritFont(cell, shell || cell, shell ? first : cell);
    if (shell) { shell.innerHTML = "<br>"; cell.replaceChildren(shell); } else cell.innerHTML = "<br>";
    if (cell.dataset.formula) {
      delete cell.dataset.formula; delete cell.dataset.fmt;
      cell.removeAttribute("title"); cell.classList.remove("fx-err");
      if (!cell.className) cell.removeAttribute("class");
    }
  }
  function clearBlock(b = block()) {
    if (!b || !inEditor(b.focus) || !b.cells.length) return;
    const table = tableOf(b.focus);
    const { cells, anchor, focus, part } = b;
    if (readOnly() || locked(table) || cells.some(c => !inEditor(c) || tableOf(c) !== table || locked(c))) return;
    if (cells.some(c => c.querySelector(".locked"))) { MG.toast("보호된 개체가 들어 있는 칸은 비울 수 없어요.", "warn"); return; }
    const tracked = window.MGReview?.trk?.on;
    const objects = cells.flatMap((cell) => [...cell.querySelectorAll(OBJECTS)]).filter((el) => !objectsInside(el, cells));
    if (tracked && (objects.length || cells.some(c => c.dataset.formula || c.querySelector('[contenteditable="false"]')))) {
      MG.toast("개체나 계산식이 있는 칸을 비우려면 변경 내용 추적을 먼저 꺼 주세요.", "warn");
      return;
    }
    const run = () => {
      if (!cells.every(inEditor) || readOnly() || locked(table)) return;
      for (const cell of cells) {
        if (!tracked) emptyCell(cell);
        else {
          const r = document.createRange(); r.selectNodeContents(cell);
          window.MGReview.markDeleted(r);
        }
      }
      // 참조하는 칸도 되돌리기 한 단계에 포함한다.
      if (table.querySelector("[data-formula]")) window.MGFormula?.recalcAll();
      O().selectCells(cells, anchor, focus, null, part);
    };
    if (objects.length) { O().confirmRemove(objects, { title: "고른 칸의 내용을 지울까요?", run }); return; }
    MG.record();
    run();
    MG.commit();
  }
  // 칸 안의 표 안에 든 그림처럼 이미 다른 개체 안에 든 것은 한 번만 센다
  const objectsInside = (el, cells) => { const outer = el.parentElement?.closest("table, .mg-chart, .mg-shape"); return !!outer && cells.some((cell) => cell !== outer && cell.contains(outer)); };
  const tool = (id) => R()?.TABS?.table?.tools?.find((t) => t && t.id === id) || null;
  let anchorEl = null;
  function anchorAt(cell) {
    const r = cell.getBoundingClientRect();
    anchorEl ||= Object.assign(document.createElement("div"), { className: "tk-anchor" });
    if (!anchorEl.isConnected) document.body.append(anchorEl);
    Object.assign(anchorEl.style, { left: `${r.left}px`, top: `${r.bottom}px` });
    return anchorEl;
  }
  function tableCommand(op, b) {
    MG.record();
    R().tableOp(op);
    if (op === "merge" || op === "split") {
      // 합치거나 나눈 칸을 그대로 블록으로 둔다(한글처럼 이어서 다른 명령을 쓸 수 있게)
      const cell = elementOf(liveRange()?.startContainer)?.closest("td,th");
      if (inEditor(cell)) { pick([cell], cell, cell); st.single = true; setLevel(1); }
    }
    void b;
  }
  function equalize(axis, b) {
    const api = T();
    const table = tableOf(b.focus);
    if (!api?.apply || locked(table)) return;
    const s = api.snapshot(table);
    const { columns, rows } = api.indices(s, b.cells);
    const list = axis === "w" ? columns : rows;
    if (list.length < 2) { MG.toast(axis === "w" ? "너비를 맞출 칸을 두 칸 이상(가로로) 골라 주세요." : "높이를 맞출 줄을 두 줄 이상(세로로) 골라 주세요.", "warn"); return; }
    const values = axis === "w" ? [...s.tracks] : [...s.heights];
    const average = list.reduce((sum, i) => sum + values[i], 0) / list.length;
    for (const i of list) values[i] = average;
    MG.record();
    api.apply(s, axis === "w" ? values : null, axis === "h" ? values : null);
    if (axis === "h") {
      // 글이 많아 평균보다 낮아질 수 없는 줄이 있으면, 가장 높은 줄에 모두 맞춰 정말 같게 한다
      const again = api.snapshot(table), heights = [...again.heights];
      const tallest = Math.max(...list.map((i) => heights[i]));
      if (list.some((i) => Math.abs(heights[i] - tallest) > 0.5)) { for (const i of list) heights[i] = tallest; api.apply(again, null, heights); }
    }
    MG.commit();
    if (b.cells.every(inEditor)) pick(b.cells, b.anchor, b.focus);
  }
  const COMMANDS = {
    KeyM: (b) => tableCommand("merge", b),
    KeyS: (b) => tableCommand("split", b),
    KeyH: (b) => equalize("h", b),
    KeyW: (b) => equalize("w", b),
    KeyL: (b) => tool("cellborder")?.run(anchorAt(b.focus)),
    KeyB: (b) => {
      tool("cellborder")?.run(anchorAt(b.focus));
      const form = document.getElementById("sheet-form");
      if (form?.elements?.edge) { form.elements.edge.value = "outside"; form.dispatchEvent(new Event("input", { bubbles: true })); }
    },
    KeyC: (b) => tool("cellbg")?.run(anchorAt(b.focus)),
  };
  // 한글 입력 상태에서는 IME가 글쇠를 먼저 받아 곧이어 조합(예: M → ㅡ)을 보낸다.
  // 그 조합이 칸에 들어가지 않게 잠깐 편집기에서 포커스·선택을 빼고, 조금 뒤 명령이 끝난 자리로 되돌린다.
  function swallowComposition() {
    if (!(editor === document.activeElement || inEditor(document.activeElement))) return;
    const range = liveRange()?.cloneRange();
    const b = O()?.cellBlock?.();
    const keep = b && { cells: [...b.cells], anchor: b.anchor, focus: b.focus, single: st.single, level: st.level };
    document.activeElement.blur();
    window.getSelection()?.removeAllRanges();
    setTimeout(() => {
      if (sheetOpen() || document.activeElement !== document.body) return;
      if (range && inEditor(range.startContainer)) MG.selectRange(range); else MG.focusWithoutScroll(editor);
      if (keep && keep.cells.every(inEditor)) { pick(keep.cells, keep.anchor, keep.focus); st.single = keep.single; setLevel(keep.level); }
    }, 90);
  }

  // ---------------------------------------------------------------- Tab
  function nextCell(cell, back) {
    const table = tableOf(cell);
    const list = cellsOf(table);
    const i = list.indexOf(cell);
    if (back) { if (i > 0) caretIn(list[i - 1]); return; }
    if (i >= 0 && i < list.length - 1) { caretIn(list[i + 1]); return; }
    // 마지막 칸: 아래에 줄을 더하고 새 줄 첫 칸으로(한글·워드처럼)
    if (readOnly() || locked(table)) return;
    caretIn(cell);
    MG.record();
    const added = R().tableOp("rowBelow");
    if (added?.cells?.[0] && inEditor(added)) caretIn(added.cells[0]);
  }
  // 한글의 Shift+Tab(내어쓰기): 커서 자리를 둘째 줄부터의 시작 자리로 삼는다. 첫 줄 자리는 그대로 둔다.
  function hangHere(range) {
    const blockEl = MG.getBlock(range.startContainer);
    if (!blockEl || blockEl.matches("td,th,li")) return;
    const caret = range.cloneRange(); caret.collapse(true);
    const rect = caret.getClientRects()[0] || caret.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height && !rect.left)) return;
    const zoom = MG.ui.zoom / 100 || 1;
    const box = MG.scaledEditorRect ? MG.scaledEditorRect(blockEl.getBoundingClientRect()) : blockEl.getBoundingClientRect();
    const at = MG.scaledEditorRect ? MG.scaledEditorRect(rect) : rect;
    const css = getComputedStyle(blockEl);
    const pad = parseFloat(css.paddingLeft) || 0;
    const shift = (at.left - box.left) / zoom - pad; // 문단 글 상자 왼쪽에서 커서까지(px, 확대 전)
    if (!(shift > 1)) return;
    const pt = (px) => Math.round(px * 0.75 * 100) / 100;
    const margin = parseFloat(css.marginLeft) || 0, indent = parseFloat(css.textIndent) || 0;
    MG.record();
    blockEl.style.marginLeft = `${pt(margin + shift)}pt`;
    blockEl.style.textIndent = `${pt(indent - shift)}pt`;
    MG.commit();
  }
  let pendingTab = null;
  function doTab(back, ctrl) {
    const range = liveRange();
    if (!range) return;
    if (O()?.selected) return; // 개체를 통째로 고른 때는 아무것도 하지 않는다(포커스만 지킨다)
    const at = elementOf(range.startContainer);
    const cell = at?.closest("td,th"), item = at?.closest("li");
    if (inEditor(item) && (!cell || cell.contains(item))) {
      if (readOnly()) return;
      MG.record();
      MG.rememberRange();
      const list = item.closest("ul,ol")?.parentElement || editor;
      MG.exec(back ? "outdent" : "indent");
      // 크로미엄의 outdent가 남기는 빈 꾸밈(background-color: transparent)은 걷어 낸다
      for (const span of list.querySelectorAll('li span[style="background-color: transparent;"]')) span.replaceWith(...span.childNodes);
      MG.commit();
      return;
    }
    if (inEditor(cell) && !ctrl) {
      const b = block();
      if (b) { O().clearCells(); setLevel(0); }
      nextCell(b && tableOf(b.focus) === tableOf(cell) ? b.focus : cell, back);
      return;
    }
    if (readOnly()) return;
    if (back) { hangHere(range); return; }
    MG.rememberRange();
    MG.exec("insertText", "\t");
  }

  // ---------------------------------------------------------------- 글쇠 받기(다른 글쇠 처리보다 먼저)
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey) return;
    if (e.key === "Tab" && !e.altKey) {
      if (sheetOpen()) return;
      // 각주·미주 글 칸: 탭 글자만 넣고 포커스는 그대로
      const note = e.target?.closest?.(".fn-text") || elementOf(window.getSelection()?.anchorNode)?.closest?.(".fn-text");
      if (note && (note.contains(e.target) || e.target === editor || inEditor(e.target))) {
        e.preventDefault();
        if (!e.shiftKey && !e.isComposing && !readOnly()) document.execCommand("insertText", false, "\t");
        return;
      }
      if (!fromEditor(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const back = e.shiftKey, ctrl = e.ctrlKey;
      // 한글 조합 중이면 조합이 끝난 뒤에 한 번만 한다(Tab이 조합을 먼저 끝내고, 글쇠가 두 번 올 수도 있다)
      if (pendingTab) { pendingTab(); return; }
      if (e.isComposing || e.keyCode === 229) {
        pendingTab = () => { pendingTab = null; doTab(back, ctrl); };
        editor.addEventListener("compositionend", () => setTimeout(() => pendingTab?.(), 0), { once: true });
        setTimeout(() => pendingTab?.(), 400);
        return;
      }
      doTab(back, ctrl);
      return;
    }
    if (e.isComposing || !fromEditor(e)) return;
    const plain = !e.ctrlKey && !e.altKey && !e.shiftKey;
    if (e.key === "F5" && plain) {
      if (pressF5()) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    const b = block();
    if (!b) return;
    if (e.key === "Escape" && plain) {
      O().clearCells(); setLevel(0); st.anchor = st.focus = null;
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    if (/^Arrow(Left|Right|Up|Down)$/.test(e.key) && plain) {
      if (arrow(b, e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && plain) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) clearBlock(b);
      return;
    }
    const command = COMMANDS[e.code];
    if (command && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.repeat) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (readOnly() || locked(tableOf(b.focus))) return;
      try { command(b); } catch (err) { MG.report(err); }
      if (e.keyCode === 229) swallowComposition();
    }
  }, true);
  // 화면 키보드와 편집 메뉴는 keydown 없이 삭제 명령만 보내기도 한다.
  editor.addEventListener("beforeinput", (e) => {
    if (e.defaultPrevented || !e.cancelable || e.isComposing || !/^deleteContent(Backward|Forward)?$/.test(e.inputType) || !fromEditor(e)) return;
    const b = block();
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    clearBlock(b);
  }, true);
  // 셀 블록이 마우스·명령으로 바뀌거나 풀리면 단계를 맞춘다
  document.addEventListener("mg:object-font-selection", () => block());
  window.MGTableKeys = { get level() { return st.level; }, pressF5, block, clearBlock, emptyCell, textElement, inheritFont, carryTextStyle };
})();
