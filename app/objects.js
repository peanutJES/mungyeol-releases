// 개체(표·그림·차트) 고르기와 지우기 확인
// - 커서가 표 안에 있으면 표 둘레를 은은하게 밝히고 왼쪽 위에 '표 고르기' 손잡이를 띄운다
// - 표·차트를 고르면 파란 테두리·모서리 점·이름표(표 3×4 등)로 '골랐다'는 느낌을 준다. 여러 칸을 끌어 고르면 칸이 파랗게 칠해진다
// - 표·그림·차트가 지워지게 되는 모든 경우(Delete·Backspace·글자 덮어쓰기)에 한글처럼 "표를 지울까요?"를 묻는다
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, canvas, icon, esc } = MG;
  const OBJ = "table, img, .mg-chart, .mg-shape";
  // 지울 때 물어볼 것: 개체 + 각주·미주 자리(사용자 요청 2026-11-29 “각주와 미주도 지울지 물어봐”)
  const NOTE_SEL = "sup.inline-note[data-note-kind=\"footnote\"], sup.inline-note[data-note-kind=\"endnote\"]";
  const DEL = `${OBJ}, ${NOTE_SEL}`;

  const kindOf = (el) => (el.matches?.(NOTE_SEL) ? (el.dataset.noteKind === "endnote" ? "미주" : "각주") : el.tagName === "TABLE" ? "표" : el.tagName === "IMG" ? "그림" : el.classList?.contains("mg-chart") ? "차트" : el.classList?.contains("mg-shape") ? "도형" : "개체");
  const glyphOf = (k) => ({ 표: "table", 그림: "photo", 차트: "chart", 도형: "shape", 각주: "footnote", 미주: "footnote" })[k] || "doc";
  const josa = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "을" : "를"; };
  const tableSize = (t) => { const rows = t.rows.length; let cols = 0; for (const c of t.rows[0]?.cells || []) cols += c.colSpan || 1; return `${rows}×${cols}`; };

  // ---------------------------------------------------------------- 겉 그림(고른 개체의 테두리·손잡이)
  const frame = document.createElement("div");
  frame.className = "obj-frame";
  frame.hidden = true;
  frame.innerHTML = ["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((d) => `<i class="d ${d}"></i>`).join("") + '<span class="obj-tag"></span>'
    + `<button type="button" class="obj-del" data-mg-ui>${icon("trash")}</button>`;
  document.body.append(frame);
  const delButton = frame.querySelector(".obj-del");
  const grip = document.createElement("button");
  grip.type = "button";
  grip.className = "tbl-grip";
  grip.hidden = true;
  grip.title = "표 전체 고르기";
  grip.innerHTML = icon("table");
  document.body.append(grip);
  const cellDot = document.createElement("span");
  cellDot.className = "tbl-cell-dot";
  cellDot.hidden = true;
  cellDot.setAttribute("aria-hidden", "true");
  document.body.append(cellDot);
  const marquee = document.createElement("div");
  marquee.className = "obj-marquee";
  marquee.hidden = true;
  marquee.setAttribute("aria-hidden", "true");
  const objectFrames = document.createElement("div");
  objectFrames.className = "obj-pick-frames";
  objectFrames.setAttribute("aria-hidden", "true");
  const objectHint = document.createElement("div");
  objectHint.className = "obj-pick-hint";
  objectHint.hidden = true;
  objectHint.innerHTML = `<div><strong>개체 선택</strong><span id="obj-pick-status" role="status"></span></div>
    <button class="btn" type="button" data-pick="edit">개체 편집</button>
    <button class="btn" type="button" data-pick="delete">지우기</button>
    <button class="btn" type="button" data-pick="done">종료 <kbd>Esc</kbd></button>`;
  document.body.append(marquee, objectFrames, objectHint);

  const tidy = (el) => { if (el && el.getAttribute && el.getAttribute("class") === "") el.removeAttribute("class"); };
  let selected = null; // 통째로 고른 표·차트
  let wholeTable = null; // 칸을 모두 골라 표 전체가 잡힌 표(그림처럼 손잡이·지우기 단추를 띄운다, 2026-12-06)
  let active = null; // 커서가 들어 있는 표
  let cells = [];
  let cellAnchor = null, cellFocus = null, cellDrag = null, cellTable = null, cellPart = null;
  let suppressCellClick = false;
  let objectMode = false, objectDrag = null, objectFocus = null, modeTurn = null;
  let objectPicks = [], modeRange = null;
  const shownObjectFrames = new Map();
  const cellOf = (node) => (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest("td,th");
  const tableOf = (cell) => cell?.closest("table");
  const inEditor = (cell) => cell && editor.contains(cell);
  const fontSelectionChanged = () => document.dispatchEvent(new CustomEvent("mg:object-font-selection"));

  function clip(el, r) {
    const c = canvas.getBoundingClientRect();
    const t = r.top < c.top ? c.top - r.top : -30, b = r.bottom > c.bottom ? r.bottom - c.bottom : -40;
    el.style.clipPath = `inset(${t}px -30px ${b}px -30px)`;
    return r.bottom > c.top && r.top < c.bottom;
  }
  function place() {
    if (objectMode && modeTurn !== MG.doc.turn) endObjectMode(false);
    if (objectMode) placeObjectMode();
    if (selected && !editor.contains(selected)) clear();
    if (cellFocus && !inEditor(cellFocus)) clearCells();
    const whole = !selected && !objectMode ? wholeCells() : null;
    if (whole !== wholeTable) {
      wholeTable = whole;
      if (whole) { labelFrame(whole); frame.classList.remove("pop"); void frame.offsetWidth; frame.classList.add("pop"); }
    }
    const target = selected || wholeTable;
    if (target) {
      window.MGRibbon.placeSelectionFrame(frame, MG.documentRect(target));
    } else frame.hidden = true;
    if (active && editor.contains(active) && !selected && !wholeTable && !objectMode) {
      const r = MG.documentRect(active);
      Object.assign(grip.style, { left: `${r.left - 30}px`, top: `${r.top - 2}px` });
      grip.hidden = false;
      grip.hidden = !clip(grip, grip.getBoundingClientRect());
    } else grip.hidden = true;
    cellDot.hidden = true;
    if (cellFocus && !wholeTable) {
      const r = MG.documentRect(cellFocus), c = canvas.getBoundingClientRect();
      if (r.right >= c.left && r.right <= c.right && r.bottom >= c.top && r.bottom <= c.bottom) {
        Object.assign(cellDot.style, { left: `${r.right - 1}px`, top: `${r.bottom - 1}px` });
        cellDot.hidden = false;
      }
    }
  }

  // 표의 칸이 모두 골라져 있으면 그 표를 돌려준다(겹친 표의 칸은 세지 않는다)
  function wholeCells() {
    if (!cellTable || !cells.length || !editor.contains(cellTable)) return null;
    const picked = new Set(cells);
    const all = [...cellTable.querySelectorAll("td,th")].filter((cell) => cell.closest("table") === cellTable);
    return all.length && all.every((cell) => picked.has(cell)) ? cellTable : null;
  }
  function labelFrame(el) {
    const k = kindOf(el);
    const shapeName = k === "도형" ? (window.MGShape?.TYPES.find(([t]) => t === window.MGShape.dataOf(el).type) || [])[1] : "";
    frame.querySelector(".obj-tag").textContent = k === "표" ? `표 ${tableSize(el)}` : shapeName ? `도형 · ${shapeName}` : k;
    frame.classList.toggle("resizable", k === "도형" || k === "차트");
    frame.dataset.kind = k;
    delButton.title = `${k} 지우기`;
    delButton.setAttribute("aria-label", `${k} 지우기`);
  }
  function select(el) {
    if (!el || !editor.contains(el)) return;
    clearCells();
    if (el.tagName === "IMG") { clear(); window.MGRibbon?.selectImage(el); return; }
    if (editor.querySelector("img.selected-img")) window.MGRibbon?.selectImage(null);
    clear(false);
    selected = el;
    el.classList.add("mg-selected");
    labelFrame(el);
    frame.classList.remove("pop"); void frame.offsetWidth; frame.classList.add("pop");
    // 고른 개체를 선택 영역으로도 잡아 둔다(복사·잘라내기가 그대로 된다)
    const r = document.createRange();
    r.selectNode(el);
    const s = window.getSelection();
    s.removeAllRanges(); s.addRange(r);
    MG.rememberRange();
    window.MGRibbon?.selectObject?.(el);
    place();
    document.dispatchEvent(new CustomEvent("mg:object"));
  }
  function clear(refresh = true) {
    if (selected) { selected.classList.remove("mg-selected"); tidy(selected); }
    selected = null;
    wholeTable = null;
    frame.hidden = true;
    frame.classList.remove("resizable");
    if (refresh) window.MGRibbon?.selectObject?.(null);
    document.dispatchEvent(new CustomEvent("mg:object"));
  }
  const objectCandidates = () => [...editor.querySelectorAll(OBJ)].filter((el) => {
    const { width, height } = MG.documentRect(el);
    return width > 0 && height > 0;
  });
  const focusCanvas = () => canvas.focus({ preventScroll: true });
  const reflectObjectMode = () => document.querySelector('[data-tool-id="objselect"]')?.setAttribute("aria-pressed", objectMode);
  function canvasBounds() {
    const { left, top } = canvas.getBoundingClientRect();
    return { left, top, right: left + canvas.clientWidth, bottom: top + canvas.clientHeight };
  }
  function rectStyle(el, x, y, w, h) {
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  }
  function currentMarquee(bounds) {
    const x = bounds.left + objectDrag.x - canvas.scrollLeft;
    const y = bounds.top + objectDrag.y - canvas.scrollTop;
    const endX = Math.max(bounds.left, Math.min(bounds.right, objectDrag.clientX));
    const endY = Math.max(bounds.top, Math.min(bounds.bottom, objectDrag.clientY));
    return { left: Math.min(x, endX), top: Math.min(y, endY), right: Math.max(x, endX), bottom: Math.max(y, endY) };
  }
  function drawMarquee(bounds) {
    marquee.hidden = !objectDrag?.moved;
    if (marquee.hidden) return;
    const { left, top, right, bottom } = currentMarquee(bounds);
    const x = Math.max(bounds.left, left), y = Math.max(bounds.top, top);
    rectStyle(marquee, x, y, Math.max(0, Math.min(bounds.right, right) - x), Math.max(0, Math.min(bounds.bottom, bottom) - y));
  }
  function announceObjects() {
    const status = objectHint.querySelector("[role=status]");
    const count = objectPicks.length;
    const message = count ? `${count}개 선택` : "드래그로 완전히 둘러싸세요. 방향키로 이동, Space로 선택";
    const label = objectFocus ? ` · ${kindOf(objectFocus)}${objectFocus.tagName === "IMG" && objectFocus.alt ? ` ${objectFocus.alt}` : ""}` : "";
    if (status.textContent !== message + label) status.textContent = message + label;
    objectHint.querySelector('[data-pick="edit"]').hidden = count !== 1;
    objectHint.querySelector('[data-pick="delete"]').hidden = count === 0 || MG.doc.settings.readOnly;
  }
  function placeObjectMode() {
    const live = objectPicks.filter((el) => editor.contains(el));
    if (objectFocus && !editor.contains(objectFocus)) objectFocus = null;
    if (live.length !== objectPicks.length) { objectPicks = live; announceObjects(); }
    const bounds = canvasBounds();
    drawMarquee(bounds);
    const marked = new Set(live);
    if (objectFocus) marked.add(objectFocus);
    for (const [el, outline] of shownObjectFrames) {
      if (!marked.has(el)) { outline.remove(); shownObjectFrames.delete(el); }
    }
    for (const el of marked) {
      const r = MG.documentRect(el);
      const left = Math.max(r.left, bounds.left), top = Math.max(r.top, bounds.top);
      const right = Math.min(r.right, bounds.right), bottom = Math.min(r.bottom, bounds.bottom);
      let outline = shownObjectFrames.get(el);
      if (!outline) {
        outline = document.createElement("div");
        outline.className = "obj-pick-frame";
        for (const corner of ["nw", "ne", "sw", "se"]) {
          const dot = document.createElement("i");
          dot.className = corner;
          outline.append(dot);
        }
        objectFrames.append(outline);
        shownObjectFrames.set(el, outline);
      }
      outline.hidden = right <= left || bottom <= top;
      outline.classList.toggle("object-focus", !live.includes(el));
      rectStyle(outline, left, top, right - left, bottom - top);
    }
  }
  function setObjectPicks(items, focus = null) {
    const next = [...new Set(items)];
    objectPicks = next.filter((el) => editor.contains(el) && !next.some((parent) => parent !== el && parent.contains(el)));
    objectFocus = focus;
    announceObjects();
    place();
    fontSelectionChanged();
  }
  function clearObjectDrag() {
    const pointer = objectDrag?.pointerId;
    objectDrag = null;
    marquee.hidden = true;
    if (pointer != null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  }
  function beginObjectMode() {
    objectMode = true;
    modeTurn = MG.doc.turn;
    modeRange = (MG.activeRange() || MG.ui.lastRange)?.cloneRange();
    clearCells();
    clear();
    window.MGRibbon?.selectImage(null);
    setActive(null);
    cellDrag = null;
    MG.hideSelbar();
    window.getSelection()?.removeAllRanges();
    canvas.tabIndex = -1;
    canvas.classList.add("object-selecting");
    canvas.setAttribute("aria-label", "문서의 개체 선택");
    canvas.setAttribute("aria-describedby", "obj-pick-status");
    objectHint.hidden = false;
    announceObjects();
    focusCanvas();
    place();
    reflectObjectMode();
  }
  function endObjectMode(restoreFocus = true) {
    if (!objectMode) return;
    objectMode = false;
    clearObjectDrag();
    objectPicks = [];
    objectFocus = null;
    shownObjectFrames.clear();
    objectFrames.replaceChildren();
    objectHint.hidden = true;
    canvas.classList.remove("object-selecting");
    canvas.removeAttribute("aria-label");
    canvas.removeAttribute("aria-describedby");
    const r = modeRange;
    modeRange = null;
    if (restoreFocus) {
      if (r && editor.contains(r.startContainer) && editor.contains(r.endContainer)) MG.selectRange(r);
      else MG.restoreRange();
    }
    reflectObjectMode();
    fontSelectionChanged();
  }
  function toggleObjectMode() {
    if (objectMode) endObjectMode();
    else beginObjectMode();
  }
  function editObjectPick() {
    if (objectPicks.length !== 1) return;
    const [el] = objectPicks;
    endObjectMode();
    select(el);
  }
  function removeObjectPicks() {
    if (!objectPicks.length || MG.doc.settings.readOnly) return;
    confirmRemove(objectPicks, {
      afterCancel: () => { if (objectMode) focusCanvas(); },
      afterRemove: () => {
        if (!objectMode) return;
        setObjectPicks([]);
        focusCanvas();
      },
    });
  }
  function setActive(t) {
    if (active === t) return;
    if (active) { active.classList.remove("mg-table-active"); tidy(active); }
    active = t;
    active?.classList.add("mg-table-active");
  }
  function paintCells(list) {
    const next = new Set(list);
    const changed = cells.length !== next.size || cells.some(cell => !next.has(cell));
    for (const c of cells) if (!next.has(c)) { c.classList.remove("mg-cell-sel"); tidy(c); }
    for (const c of list) c.classList.add("mg-cell-sel");
    const newTable = tableOf(list[0]);
    if (cellTable && cellTable !== newTable) { cellTable.classList.remove("mg-cells"); tidy(cellTable); }
    cellTable = newTable;
    cellTable?.classList.add("mg-cells");
    cells = list;
    if (changed && !cellDrag) fontSelectionChanged();
  }
  function clearCells() {
    cellFocus = null;
    cellAnchor = null;
    cellPart = null;
    paintCells([]);
    cellDot.hidden = true;
    if (wholeTable) { wholeTable = null; if (!selected) frame.hidden = true; }
  }
  function cellRectangle(a, b) {
    const { grid, positions } = window.MGTableResize.gridOf(tableOf(a));
    const start = positions.get(a), end = positions.get(b);
    if (!start || !end) return [];
    const top = Math.min(start.r, end.r), left = Math.min(start.c, end.c);
    const bottom = Math.max(start.r + start.rs, end.r + end.rs);
    const right = Math.max(start.c + start.cs, end.c + end.cs);
    const result = new Set();
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) if (grid[row]?.[col]) result.add(grid[row][col]);
    }
    return [...result];
  }
  function moveCaret(cell, sourceRange = null) {
    const r = sourceRange?.cloneRange() || document.createRange();
    if (!sourceRange) r.selectNodeContents(cell);
    r.collapse(true);
    MG.selectRange(r);
  }
  function selectCells(list, anchor, focus, sourceRange = null, part = null) {
    if (selected) clear();
    cellAnchor = list.length ? anchor : null;
    cellFocus = list.length ? focus : null;
    cellPart = part;
    paintCells(list);
    setActive(tableOf(focus));
    moveCaret(focus, sourceRange);
    place();
  }
  function selectTablePart(cell, part) {
    if (!inEditor(cell)) return;
    const { grid, positions } = window.MGTableResize.gridOf(tableOf(cell));
    const p = positions.get(cell);
    if (!p) return;
    const selected = part === "row" ? grid.slice(p.r, p.r + p.rs).flat()
      : part === "column" ? grid.flatMap(row => row.slice(p.c, p.c + p.cs)) : [cell];
    selectCells([...new Set(selected.filter(Boolean))], cell, cell, null, part);
  }
  function tableSelectionItems(cell) {
    if (!inEditor(cell)) return [];
    return [
      { label: "이 셀", run: () => selectTablePart(cell, "cell") },
      { label: "이 행", run: () => selectTablePart(cell, "row") },
      { label: "이 열", run: () => selectTablePart(cell, "column") },
      { label: "표 전체", run: () => select(tableOf(cell)) },
    ];
  }

  editor.addEventListener("pointerdown", (e) => {
    suppressCellClick = false;
    cellDrag = null;
    if (e.button !== 0 || !e.isPrimary || e.pointerType === "touch") return;
    const cell = cellOf(e.target);
    const table = tableOf(cell);
    const hadSelection = inEditor(cellFocus) && tableOf(cellFocus) === table;
    if (cell && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      suppressCellClick = true;
      const adding = !hadSelection || !cells.includes(cell);
      const list = hadSelection ? (adding ? [...cells, cell] : cells.filter((c) => c !== cell)) : [cell];
      const focus = adding ? cell : list.at(-1) || cell;
      selectCells(list, list.includes(cellAnchor) ? cellAnchor : focus, focus);
      return;
    }
    const r = MG.activeRange();
    const current = r?.collapsed ? cellOf(r.startContainer) : null;
    const anchor = hadSelection ? cellAnchor : current;
    if (cell && e.shiftKey && inEditor(anchor) && tableOf(anchor) === table && (hadSelection || anchor !== cell)) {
      e.preventDefault();
      suppressCellClick = true;
      selectCells(cellRectangle(anchor, cell), anchor, cell);
      return;
    }
    clearCells();
    cellDrag = cell && !e.shiftKey && !e.altKey ? { cell, pointerId: e.pointerId, x: e.clientX, y: e.clientY } : null;
  }, true);
  editor.addEventListener("click", (e) => {
    if (!suppressCellClick) return;
    suppressCellClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  editor.addEventListener("contextmenu", (e) => {
    if (!e.ctrlKey || !suppressCellClick) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  function extendCellDrag(e) {
    const start = cellDrag.cell;
    if (!inEditor(start)) return;
    const table = tableOf(start);
    // 크기 조절점 위에서 놓아도 그 아래의 실제 칸을 찾는다. 중첩 표는 바깥쪽 칸으로 본다.
    const at = (x, y) => {
      for (const el of document.elementsFromPoint(x, y)) {
        const cell = cellOf(el);
        if (cell && tableOf(cell) === table) return cell;
      }
      return null;
    };
    let cell = at(e.clientX, e.clientY);
    if (!cell && cellFocus) {
      // 블록을 잡은 뒤 테두리 밖으로 조금 벗어나도 그 방향의 끝 칸까지 포함한다.
      const r = table.getBoundingClientRect();
      cell = at(Math.max(r.left + 2, Math.min(e.clientX, r.right - 2)), Math.max(r.top + 2, Math.min(e.clientY, r.bottom - 2)));
    }
    if (!cell) return;
    if (!cellFocus && start === cell) return;
    e.preventDefault();
    suppressCellClick = true;
    if (cell !== cellFocus) selectCells(cellRectangle(start, cell), start, cell);
  }
  window.addEventListener("pointermove", (e) => {
    if (!cellDrag || cellDrag.pointerId !== e.pointerId || !(e.buttons & 1)) return;
    extendCellDrag(e);
  }, { capture: true, passive: false });
  const endCellDrag = (e) => {
    if (cellDrag?.pointerId !== e.pointerId) return;
    // 빠른 드래그는 마지막 이동 이벤트를 건너뛸 수 있어 손을 뗀 좌표로 범위를 확정한다.
    if (e.type === "pointerup" && (cellFocus || Math.hypot(e.clientX - cellDrag.x, e.clientY - cellDrag.y) >= 4)) extendCellDrag(e);
    cellDrag = null;
    if (cellFocus) {
      moveCaret(cellFocus);
      fontSelectionChanged();
    }
  };
  window.addEventListener("pointerup", endCellDrag, true);
  window.addEventListener("pointercancel", endCellDrag, true);

  document.addEventListener("selectionchange", () => {
    if (objectMode) return;
    const s = window.getSelection();
    if (!s.rangeCount) { if (cellFocus) clearCells(); return; }
    const r = s.getRangeAt(0);
    const node = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    if (!node || !editor.contains(node)) {
      if (!editor.contains(document.activeElement) && document.activeElement !== document.body) return;
    }
    // 통째로 고른 개체에서 선택이 옮겨 가면 풀기
    if (selected) {
      const still = r.startContainer === selected.parentNode && r.endContainer === selected.parentNode && r.endOffset - r.startOffset === 1 && r.startContainer.childNodes[r.startOffset] === selected;
      if (!still) clear();
    }
    const startCell = cellOf(node);
    if (cellFocus && (!r.collapsed || startCell !== cellFocus)) {
      if (cellDrag && inEditor(cellFocus)) { moveCaret(cellFocus); return; }
      clearCells();
    }
    setActive(inEditor(startCell) ? tableOf(startCell) : null);
    place();
  });

  editor.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === "F5" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const r = MG.activeRange();
      const cell = cellOf(r?.startContainer);
      if (!inEditor(cell)) return;
      e.preventDefault();
      selectCells([cell], cell, cell, r);
      return;
    }
    if (!inEditor(cellFocus)) return;
    if (e.key === "Escape" || e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      if (e.key === "Escape") clearCells();
      return;
    }
    const delta = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (delta && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const { grid, positions } = window.MGTableResize.gridOf(tableOf(cellFocus));
      const pos = positions.get(cellFocus);
      if (!pos) return;
      e.preventDefault();
      const [dy, dx] = delta;
      const row = pos.r + (dy > 0 ? pos.rs : dy);
      const col = pos.c + (dx > 0 ? pos.cs : dx);
      const next = grid[row]?.[col];
      if (next) selectCells(cellRectangle(cellAnchor, next), cellAnchor, next);
    } else if (delta || e.key === "Home" || e.key === "End" || e.key === "Tab") clearCells();
  });
  // 글을 쓰거나 지우면 칸 고르기를 풀고, 글자 모양만 바꾼 것(굵게·색 같은 것)은 그대로 둔다
  editor.addEventListener("input", (e) => { if (cellFocus && !MG.ui?.cellFormatting && !/^format/.test(e.inputType || "")) clearCells(); });
  document.addEventListener("mg:page", place);

  // 선택 테두리는 화면 좌표, 문서의 도형·차트는 배율 적용 전 크기를 쓴다.
  frame.addEventListener("pointerdown", (e) => {
    const h = e.target.closest(".d");
    if (!h || !selected || !frame.classList.contains("resizable") || !e.isPrimary || e.button !== 0 || MG.doc.settings.readOnly) return;
    e.preventDefault();
    const el = selected, z = MG.ui.zoom / 100;
    const r0 = MG.documentRect(el), w0 = r0.width / z, h0 = r0.height / z, x0 = e.clientX, y0 = e.clientY;
    if (!w0 || !h0) return;
    const chart = window.MGChart?.layoutOf(el);
    const chartAttribute = el.classList.contains("mg-native-chart") ? "hwpChartLayout" : "chart";
    const original = chart ? el.dataset[chartAttribute] : el.dataset.shape;
    const chartWidth = parseFloat(getComputedStyle(el).width), chartHeight = parseFloat(getComputedStyle(el).height);
    const horizontalWeight = chart ? Math.cos(chart.rot * Math.PI / 180) ** 2 : 1;
    const dir = [...h.classList].find((c) => c !== "d");
    let changed = false;
    frame.classList.add("dragging");
    try { h.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId || !editor.contains(el)) return;
      let dw = (ev.clientX - x0) / z, dh = (ev.clientY - y0) / z;
      if (!changed && Math.abs(dw) + Math.abs(dh) < .3) return;
      if (!changed) { MG.record(); changed = true; }
      if (/w/.test(dir)) dw = -dw;
      if (/n/.test(dir)) dh = -dh;
      let w = /e|w/.test(dir) ? w0 + dw : w0, hh = /n|s/.test(dir) ? h0 + dh : h0;
      const lockRatio = ev.shiftKey && /[ew]/.test(dir) && /[ns]/.test(dir);
      if (lockRatio) {
        const sx = w / w0, sy = hh / h0, k = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
        w = w0 * k; hh = h0 * k;
      }
      if (chart) {
        const sx = w / w0, sy = hh / h0;
        const width = chartWidth * (horizontalWeight * sx + (1 - horizontalWeight) * sy);
        const height = chartHeight * (horizontalWeight * sy + (1 - horizontalWeight) * sx);
        window.MGChart.resize(el, chart, width, height, chartWidth * 100 / chart.width, lockRatio);
      } else window.MGShape?.resize(el, Math.max(16, Math.min(editor.clientWidth, w)), Math.max(4, hh));
      place();
    };
    const finish = (cancel) => {
      frame.classList.remove("dragging");
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", lost); h.removeEventListener("lostpointercapture", lost);
      window.removeEventListener("keydown", escape, true); window.removeEventListener("blur", blur);
      if (h.hasPointerCapture(e.pointerId)) h.releasePointerCapture(e.pointerId);
      if (!changed || !editor.contains(el)) return;
      if (cancel && chart) { el.dataset[chartAttribute] = original; window.MGChart.render(el); }
      else if (cancel) { el.dataset.shape = original; window.MGShape.render(el); }
      else MG.commit();
      place();
    };
    const up = (ev) => { if (ev.pointerId === e.pointerId) { move(ev); finish(false); } };
    const lost = (ev) => { if (ev.pointerId === e.pointerId) finish(true); };
    const escape = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); finish(true); } };
    const blur = () => finish(true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", lost); h.addEventListener("lostpointercapture", lost);
    window.addEventListener("keydown", escape, true); window.addEventListener("blur", blur);
  });
  // 고른 표·도형·차트를 지우는 단추(이름표 옆). 지우기 전에 늘 "표를 지울까요?"를 묻는다
  delButton.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); });
  delButton.addEventListener("click", (e) => {
    e.preventDefault();
    const el = selected || wholeTable;
    if (el && !MG.doc.settings.readOnly) confirmRemove([el]);
  });
  grip.addEventListener("pointerdown", (e) => e.preventDefault());
  grip.addEventListener("click", () => { if (active) select(active); });
  editor.addEventListener("click", (e) => {
    const chart = e.target.closest(".mg-chart");
    if (chart && editor.contains(chart)) { select(chart); return; }
  });
  editor.addEventListener("dblclick", (e) => {
    // 표 테두리 바로 바깥(왼쪽 여백)을 두 번 누르면 표를 통째로 고른다
    const t = e.target.closest("table");
    if (t && e.target === t) select(t);
  });
  canvas.addEventListener("scroll", place, { passive: true });
  window.addEventListener("resize", place);
  const layoutObserver = new ResizeObserver(place);
  layoutObserver.observe(editor);
  layoutObserver.observe(canvas);

  // ---------------------------------------------------------------- 지울까요?
  let bypass = false;
  function describe(list) {
    const count = {};
    for (const el of list) { const k = kindOf(el); count[k] = (count[k] || 0) + 1; }
    const parts = Object.entries(count).map(([k, n]) => (n > 1 ? `${k} ${n}개` : k));
    return { text: parts.join(", "), single: list.length === 1 ? kindOf(list[0]) : null };
  }
  function confirmRemove(list, { title = null, run = null, afterCancel = null, afterRemove = null } = {}) {
    list = [...new Set(list)].filter((el) => editor.contains(el));
    if (!list.length) { run?.(); return; }
    const d = describe(list);
    const words = d.single || d.text;
    const head = title || (d.single ? `${words}${josa(words)} 지울까요?` : `${words}${josa(words)} 함께 지울까요?`);
    list.forEach((el) => el.classList.add("mg-doomed"));
    let done = false;
    const unmark = (el) => { el.classList.remove("mg-doomed"); tidy(el); };
    const restore = () => { if (!done) list.forEach(unmark); };
    MG.openSheet({
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph warn">${icon(glyphOf(d.single || kindOf(list[0])))}</div><h2>${esc(head)}</h2><p class="lead">지운 뒤에도 되돌리기(Ctrl+Z)로 다시 살릴 수 있어요.</p></div></div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn destructive" autofocus>지우기</button></div>`,
      onOpen: (form) => setTimeout(() => MG.focusWithoutScroll(form.querySelector(".destructive")), 30),
      onCancel: () => {
        restore();
        if (afterCancel) afterCancel();
        else { MG.focusWithoutScroll(editor); MG.restoreRange(); }
      },
      onSubmit: () => {
        done = true;
        const viewport = MG.captureViewport();
        MG.record();
        if (run) {
          list.forEach(unmark);
          MG.focusWithoutScroll(editor); MG.restoreRange();
          bypass = true;
          try { run(); } finally { bypass = false; }
          MG.restoreViewport(viewport);
          MG.commit();
          return;
        }
        for (const el of list) {
          el.classList.remove("mg-doomed");
          el.classList.add("mg-removing");
        }
        setTimeout(() => {
          if (MG.doc.turn !== viewport.turn) return;
          const first = list.filter(el => editor.contains(el)).reduce((earliest, el) =>
            !earliest || (earliest.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) ? el : earliest, null);
          if (!first) return;
          // The live boundary follows removals even when the next sibling is also being deleted.
          const caret = document.createRange();
          caret.setStartBefore(first);
          caret.collapse(true);
          for (const el of list) {
            if (el === selected) clear();
            if (el === active) setActive(null);
            const holder = el.parentNode;
            el.remove();
            if (holder !== editor && holder?.matches?.("p,div,figure") && !holder.textContent.trim() && !holder.querySelector("img,table,br")) holder.innerHTML = "<br>";
          }
          if (!editor.firstElementChild) editor.innerHTML = "<p><br></p>";
          if (caret.startContainer === editor) {
            const next = editor.childNodes[caret.startOffset];
            const previous = editor.childNodes[caret.startOffset - 1];
            if (next?.nodeType === Node.TEXT_NODE || next?.matches?.("p,div,li,h1,h2,h3,h4,h5,h6")) {
              caret.selectNodeContents(next); caret.collapse(true);
            } else if (previous?.nodeType === Node.TEXT_NODE || previous?.matches?.("p,div,li,h1,h2,h3,h4,h5,h6")) {
              caret.selectNodeContents(previous); caret.collapse(false);
            }
          }
          MG.selectRange(caret);
          MG.commit();
          MG.restoreViewport(viewport);
          window.MGRibbon?.refreshContext?.();
          place();
          afterRemove?.();
        }, 190);
      },
    });
  }

  // 지워질 개체 찾기
  function blockOf(node) { let n = node.nodeType === 1 ? node : node.parentElement; while (n && n.parentNode !== editor) n = n.parentNode; return n; }
  function adjacent(r, back) {
    const c = r.startContainer, o = r.startOffset;
    // 바로 옆 노드(그림)
    let n = null;
    if (c.nodeType === 3) { if (back ? o === 0 : o === c.data.length) n = back ? c.previousSibling : c.nextSibling; }
    else n = back ? c.childNodes[o - 1] : c.childNodes[o];
    if (n && n.nodeType === 1 && n.matches(DEL)) return n;
    if ((c.nodeType === 1 ? c : c.parentElement)?.closest("td,th")) return null;
    // 문단 맨 앞(뒤)에서 앞(뒤) 덩어리가 표·차트일 때
    const blk = blockOf(c);
    if (!blk) return null;
    const edge = document.createRange();
    edge.selectNodeContents(blk);
    edge.setEnd(r.startContainer, r.startOffset);
    const atStart = !edge.toString().length && !edge.cloneContents().querySelector?.("img,table,.mg-chart");
    const edge2 = document.createRange();
    edge2.selectNodeContents(blk);
    edge2.setStart(r.startContainer, r.startOffset);
    const atEnd = !edge2.toString().length && !edge2.cloneContents().querySelector?.("img,table,.mg-chart");
    const sib = back ? (atStart ? blk.previousElementSibling : null) : (atEnd ? blk.nextElementSibling : null);
    if (sib && sib.matches(OBJ)) return sib;
    if (sib) { const inner = sib.matches("figure, p, div") ? sib.querySelector(":scope > .mg-chart, :scope > table") : null; if (inner && !sib.textContent.trim()) return inner; }
    return null;
  }
  function inRange(r) {
    const sc = r.startContainer, ec = r.endContainer;
    return [...editor.querySelectorAll(DEL)].filter((el) => {
      if (!r.intersectsNode(el)) return false;
      // 표 안에서만 고친 것(칸 안 글자)은 표를 지우는 게 아니다
      if (el.contains(sc) && el.contains(ec)) return false;
      if (el.tagName === "TABLE" && (el.contains(sc) || el.contains(ec))) return false;
      return true;
    });
  }
  editor.addEventListener("beforeinput", (e) => {
    if (bypass || e.defaultPrevented || e.isComposing) return;
    if (window.MGReview?.trk?.on) return;
    const t = e.inputType;
    const del = t.startsWith("delete");
    const typing = t === "insertText" || t === "insertParagraph" || t === "insertLineBreak" || t === "insertFromPaste" || t === "insertReplacementText";
    if (!del && !typing) return;
    const s = window.getSelection();
    if (!s.rangeCount) return;
    const r = s.getRangeAt(0);
    let list = [];
    if (r.collapsed) {
      if (!del || t === "deleteByCut") return;
      const back = /Backward/.test(t);
      const near = adjacent(r, back);
      if (near) list = [near];
    } else {
      if (t === "deleteByCut" || t === "deleteByDrag") return;
      list = inRange(r);
    }
    if (!list.length) return;
    e.preventDefault();
    const data = e.data;
    if (r.collapsed) confirmRemove(list);
    else confirmRemove(list, { run: () => { document.execCommand("delete"); if (t === "insertText" && data) document.execCommand("insertText", false, data); else if (t === "insertParagraph") document.execCommand("insertParagraph"); } });
  });
  document.addEventListener("keydown", (e) => {
    if (!selected || e.target.closest?.("input, textarea, select, .sheet")) return;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); confirmRemove([selected]); }
    else if (e.key === "Escape") {
      e.preventDefault();
      const el = selected; clear();
      const r = document.createRange(); r.setStartAfter(el); r.collapse(true);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    } else if (e.key === "Enter" && selected.tagName === "TABLE") {
      e.preventDefault();
      const cell = selected.querySelector("td,th");
      clear();
      if (cell) { const r = document.createRange(); r.selectNodeContents(cell); r.collapse(true); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
    }
  }, true);

  canvas.addEventListener("pointerdown", (e) => {
    if (!objectMode || !e.isPrimary || e.button !== 0) return;
    const bounds = canvasBounds();
    if (e.clientX >= bounds.right || e.clientY >= bounds.bottom) return;
    e.preventDefault();
    e.stopPropagation();
    focusCanvas();
    objectDrag = {
      pointerId: e.pointerId, x: e.clientX - bounds.left + canvas.scrollLeft, y: e.clientY - bounds.top + canvas.scrollTop,
      startX: e.clientX, startY: e.clientY, clientX: e.clientX, clientY: e.clientY,
      additive: e.ctrlKey || e.metaKey || e.shiftKey, moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
  }, true);
  canvas.addEventListener("pointermove", (e) => {
    if (objectDrag?.pointerId !== e.pointerId) return;
    objectDrag.clientX = e.clientX;
    objectDrag.clientY = e.clientY;
    objectDrag.moved ||= Math.hypot(e.clientX - objectDrag.startX, e.clientY - objectDrag.startY) >= 4;
    drawMarquee(canvasBounds());
  });
  canvas.addEventListener("pointerup", (e) => {
    if (objectDrag?.pointerId !== e.pointerId) return;
    const { additive, moved } = objectDrag;
    objectDrag.clientX = e.clientX;
    objectDrag.clientY = e.clientY;
    const area = currentMarquee(canvasBounds());
    clearObjectDrag();
    if (moved) {
      const contained = objectCandidates().filter((el) => {
        const { left, top, right, bottom } = MG.documentRect(el);
        return left >= area.left && top >= area.top && right <= area.right && bottom <= area.bottom;
      });
      setObjectPicks(additive ? [...objectPicks, ...contained] : contained);
      return;
    }
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest(OBJ);
    if (!target || !editor.contains(target)) { if (!additive) setObjectPicks([]); return; }
    const next = additive ? (objectPicks.includes(target) ? objectPicks.filter((el) => el !== target) : [...objectPicks, target]) : [target];
    setObjectPicks(next);
  });
  canvas.addEventListener("pointercancel", clearObjectDrag);
  canvas.addEventListener("lostpointercapture", (e) => { if (objectDrag?.pointerId === e.pointerId) clearObjectDrag(); });
  const suppressObjectClick = (e) => {
    if (!objectMode) return;
    e.preventDefault();
    e.stopPropagation();
  };
  canvas.addEventListener("click", suppressObjectClick, true);
  canvas.addEventListener("dblclick", suppressObjectClick, true);
  objectHint.addEventListener("click", (e) => {
    const action = e.target.closest("[data-pick]")?.dataset.pick;
    if (action === "done") endObjectMode();
    if (action === "edit") editObjectPick();
    if (action === "delete") removeObjectPicks();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!objectMode || canvas.contains(e.target) || objectHint.contains(e.target) ||
        e.target.closest?.('[data-tool-id="objselect"], [data-tool-id="charshape"], [data-font-picker], [data-font-dropdown], #font-family, #fb-font, .sheet')) return;
    endObjectMode(false);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!objectMode || e.target.closest?.(".sheet,[data-font-picker],[data-font-dropdown]")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      endObjectMode();
      return;
    }
    if (!canvas.contains(e.target)) return;
    const direction = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    const modified = e.ctrlKey || e.metaKey || e.altKey;
    if (direction && !modified) {
      e.preventDefault();
      const choices = objectCandidates();
      if (!choices.length) return;
      const active = choices.indexOf(objectFocus);
      const index = active < 0 ? (direction > 0 ? 0 : choices.length - 1) : (active + direction + choices.length) % choices.length;
      const next = choices[index];
      next.scrollIntoView({ block: "nearest", inline: "nearest" });
      setObjectPicks(objectPicks, next);
    } else if (e.key === " " && !modified) {
      e.preventDefault();
      if (objectFocus) {
        const next = objectPicks.includes(objectFocus) ? objectPicks.filter((el) => el !== objectFocus) : [...objectPicks, objectFocus];
        setObjectPicks(next, objectFocus);
      }
    } else if (e.key === "Enter" && !modified) {
      e.preventDefault();
      if (!objectPicks.length && objectFocus) setObjectPicks([objectFocus]);
      editObjectPick();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (!e.repeat) removeObjectPicks();
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setObjectPicks(objectCandidates());
    } else if (e.key.length === 1 && !modified) e.preventDefault();
    else if ((e.ctrlKey || e.metaKey) && /^[cxv]$/i.test(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  const selectedCells = (table) => cells.filter((cell) => inEditor(cell) && tableOf(cell) === table);
  function fontSelection() {
    const pickedCells = new Set(cells.filter(inEditor));
    const charts = [];
    for (const object of objectMode ? objectPicks : [selected]) {
      if (!inEditor(object)) continue;
      if (object.matches(".mg-chart")) charts.push(object);
      if (object.tagName === "TABLE") {
        for (const row of object.rows) for (const cell of row.cells) pickedCells.add(cell);
      }
    }
    return {cells:[...pickedCells], charts};
  }
  function setCellFont(picked, family, variant) {
    let changed = false;
    const weight = variant ? String(variant.weight) : "";
    const apply = element => {
      if (element.hasAttribute("data-hwp-char")) {
        delete element.dataset.hwpChar;
        changed = true;
      }
      if (element.style.fontFamily !== family) {
        element.style.fontFamily = family;
        changed = true;
      }
      if (weight && element.style.fontWeight !== weight) {
        element.style.fontWeight = weight;
        changed = true;
      }
      if (variant?.face && element.dataset.fontFace !== variant.face) {
        element.dataset.fontFace = variant.face;
        changed = true;
      } else if (!variant?.face && element.hasAttribute("data-font-face")) {
        delete element.dataset.fontFace;
        changed = true;
      }
    };
    for (const cell of picked) {
      if (!inEditor(cell)) continue;
      apply(cell);
      // Imported paragraphs and runs can override the cell. Keep their other character properties.
      for (const node of cell.querySelectorAll('[style], font[face], code, pre, [data-font-face], [data-hwp-char], b, strong')) {
        if (node.closest('.locked,[contenteditable="false"],.inline-note,.mg-chart')) continue;
        if (!node.style.fontFamily && !node.matches("font[face], code, pre, [data-font-face], [data-hwp-char]") &&
            !(weight && (node.style.fontWeight || node.matches("b,strong")))) continue;
        apply(node);
        if (node.hasAttribute("face")) {
          node.removeAttribute("face");
          changed = true;
        }
      }
    }
    return changed;
  }
  function isAsChar(el) {
    if (!el) return false;
    if (el.dataset.asChar != null) return el.dataset.asChar === "1";
    return el.tagName === "IMG" && !el.matches(".img-left, .img-center, .img-right");
  }
  function toggleAsChar(el) {
    if (!el || !editor.contains(el) || !el.matches("table,img,figure.mg-chart")) return;
    if (MG.doc.settings.readOnly) { MG.toast("읽기 전용 문서예요.", "warn"); return; }
    if (el.classList.contains("locked")) { MG.toast("개체 보호를 먼저 풀어 주세요.", "warn"); return; }
    const inline = !isAsChar(el);
    MG.record();
    el.dataset.asChar = inline ? "1" : "0";
    if (inline && el.parentNode === editor && el.tagName !== "IMG") {
      const paragraph = document.createElement("div");
      el.before(paragraph);
      paragraph.append(el);
    }
    MG.commit();
    select(el);
    window.MGRibbon?.render();
    requestAnimationFrame(place);
  }
  // 셀 블록 글쇠(table-keys.js)가 F5 단계·방향키 넓히기·내용 지우기에 쓴다
  const cellBlock = () => (cellFocus && inEditor(cellFocus) ? { anchor: cellAnchor, focus: cellFocus, cells: cells.filter(inEditor), part: cellPart } : null);
  window.MGObjects = { select, clear, confirmRemove, selectedCells, fontSelection, setCellFont, tableSelectionItems, toggleObjectMode, isAsChar, toggleAsChar, get objectMode() { return objectMode; }, get selected() { return selected; }, get frameTable() { return selected?.tagName === "TABLE" ? selected : wholeTable; }, place, selectCells, clearCells, cellRectangle, cellBlock };
})();
