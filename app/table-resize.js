// 표의 칸 경계·전체 크기를 직접 조절한다. 화면용 손잡이는 문서 밖에 둔다.
(() => {
  "use strict";
  const MG = window.MG;
  if (!MG) return;
  const { editor, canvas } = MG;
  const MM = MG.MM || 96 / 25.4;
  const MIN = 2 * MM, MAX = 2000 * MM;
  let drag = null, keys = null, hover = null, frame = 0;
  const overlay = document.createElement("div");
  overlay.className = "table-resize-tools";
  overlay.hidden = true;
  overlay.innerHTML = '<button type="button" class="table-resize-knob col" data-table-resize="col" aria-label="선택한 칸 너비 조절" title="끌어서 선택한 칸 너비 조절 · Ctrl+←/→"></button><button type="button" class="table-resize-knob row" data-table-resize="row" aria-label="선택한 칸 높이 조절" title="끌어서 선택한 칸 높이 조절 · Ctrl+↑/↓"></button><button type="button" class="table-resize-knob both" data-table-resize="both" aria-label="선택한 칸 너비와 높이 조절" title="끌어서 선택한 칸 크기 조절"></button>';
  const label = document.createElement("div");
  label.className = "table-resize-label"; label.hidden = true;
  label.setAttribute("role", "status"); label.setAttribute("aria-live", "polite");
  document.body.append(overlay, label);
  const live = table => table?.tagName === "TABLE" && editor.contains(table);
  const editable = () => !MG.doc.settings.readOnly && !document.querySelector("dialog[open]");
  const picked = table => window.MGObjects?.selectedCells(table) || [];
  const selectedTable = () => {
    const el = window.MGObjects?.selected;
    return live(el) ? el : editor.querySelector("table.mg-cells");
  };
  function gridOf(table) {
    const grid = [], positions = new Map(), rows = [...table.rows];
    let groupEnd = 0;
    for (let r = 0; r < rows.length; r++) {
      // rowspan=0은 현재 행 그룹의 끝까지다. 양수도 thead·tbody·tfoot 경계를 넘지 않는다.
      if (r === groupEnd) {
        while (groupEnd < rows.length && rows[groupEnd].parentElement === rows[r].parentElement) groupEnd++;
      }
      const remaining = groupEnd - r;
      grid[r] ||= [];
      let c = 0;
      for (const cell of rows[r].cells) {
        while (grid[r][c]) c++;
        const rs = Math.min(cell.rowSpan || remaining, remaining), cs = cell.colSpan || 1;
        positions.set(cell, { r, c, rs, cs });
        for (let rr = r; rr < r + rs; rr++) {
          grid[rr] ||= [];
          for (let cc = c; cc < c + cs; cc++) grid[rr][cc] = cell;
        }
        c += cs;
      }
    }
    return { grid, positions, rows, count: Math.max(1, ...grid.map(row => row.length)) };
  }
  const px = value => `${Math.max(0.01, value) / MM}mm`;
  function snapshot(table) {
    const { grid, positions, rows, count } = gridOf(table);
    const rect = MG.documentRect(table), computed = getComputedStyle(table);
    const width = parseFloat(computed.width) || table.offsetWidth || rect.width;
    const zoom = rect.width / width || MG.ui.zoom / 100 || 1;
    const cols = [...table.querySelectorAll(":scope > colgroup > col, :scope > col")];
    const tracks = Array(count).fill(0);
    for (let i = 0; i < Math.min(cols.length, count); i++) tracks[i] = parseFloat(getComputedStyle(cols[i]).width) || 0;
    const measuredCols = cols.length === count && cols.every(col => (col.span || 1) === 1) && tracks.every(value => value > 0);
    // 새 표·병합 표에 colgroup이 없어도 화면에서 실제 경계를 먼저 읽는다.
    const edges = Array(count + 1).fill(null); edges[0] = 0; edges[count] = width;
    for (const [cell, p] of positions) {
      const cr = MG.documentRect(cell);
      if (cr.width <= 0) continue;
      const left = (cr.left - rect.left) / zoom, right = (cr.right - rect.left) / zoom;
      if (p.c > 0) edges[p.c] ??= left;
      if (p.c + p.cs < count) edges[p.c + p.cs] ??= right;
      if (p.cs === 1) tracks[p.c] ||= cr.width / zoom;
    }
    for (let i = 0; i < count; i++) {
      if (!measuredCols && edges[i] != null && edges[i + 1] != null) tracks[i] = edges[i + 1] - edges[i];
      if (!(tracks[i] > 0)) tracks[i] = width / count;
    }
    const total = tracks.reduce((a, b) => a + b, 0);
    const overhead = measuredCols ? Math.max(0, width - total) : 0;
    if (!measuredCols) tracks.forEach((_, i) => tracks[i] *= width / total);
    const heights = rows.map(row => parseFloat(getComputedStyle(row).height) || row.offsetHeight || MIN);
    const height = heights.reduce((a, b) => a + b, 0);
    const nodes = [table, ...cols, ...rows, ...positions.keys()];
    return { table, grid, positions, rows, count, cols, tracks, heights, width, height, zoom, overhead,
      attrs: nodes.map(node => [node, node.getAttribute("style")]), className: table.getAttribute("class"), created: null,
      cells: [...positions.keys()].map(node => [node, node.parentNode, node.nextSibling, node.getAttribute("colspan"), node.getAttribute("rowspan")]),
      rowAnchors: rows.map(row => [row, row.parentNode, row.nextSibling]),
      formulas: [...positions.keys()].filter(cell => cell.dataset.formula).map(cell => [cell, cell.dataset.formula, cell.getAttribute("title")]), extraRows: [],
      colGroups: [...table.children].filter(node => node.tagName === "COLGROUP" || node.tagName === "COL").map(node => [node, node.nextSibling]) };
  }
  const attr = (node, key, value) => { if (value == null) node.removeAttribute(key); else node.setAttribute(key, value); };
  function restoreCells(s) {
    for (const [cell, parent, next, cs, rs] of [...s.cells].reverse()) {
      if (cell.parentNode !== parent || cell.nextSibling !== next) parent.insertBefore(cell, next?.parentNode === parent ? next : null);
      attr(cell, "colspan", cs); attr(cell, "rowspan", rs);
    }
    for (const row of s.extraRows) row.remove();
    s.extraRows = [];
    for (const [row, parent, next] of [...s.rowAnchors].reverse()) {
      if (row.parentNode !== parent || row.nextSibling !== next) parent.insertBefore(row, next?.parentNode === parent ? next : null);
    }
    for (const [cell, formula, title] of s.formulas) { cell.dataset.formula = formula; attr(cell, "title", title); }
  }
  function restore(s) {
    if (!live(s.table)) return;
    restoreCells(s);
    s.created?.remove();
    if (s.created) for (const [node, next] of [...s.colGroups].reverse()) s.table.insertBefore(node, next?.parentNode === s.table ? next : null);
    s.created = null;
    for (const [node, style] of s.attrs) { if (style == null) node.removeAttribute("style"); else node.setAttribute("style", style); }
    if (s.className == null) s.table.removeAttribute("class"); else s.table.setAttribute("class", s.className);
  }
  function ensureCols(s, count = s.count) {
    if (!s.created && s.cols.length === count && s.cols.every(col => (col.span || 1) === 1)) return s.cols;
    // 기존 colgroup은 취소 시 그대로 돌릴 수 있도록 남겨 두고 새 그룹만 이용한다.
    if (!s.created) {
      s.created = document.createElement("colgroup");
      for (const [node] of s.colGroups) node.remove();
      s.table.insertBefore(s.created, [...s.table.children].find(node => node.tagName !== "CAPTION") || null);
    }
    while (s.created.children.length < count) s.created.append(document.createElement("col"));
    while (s.created.children.length > count) s.created.lastElementChild.remove();
    return [...s.created.children];
  }
  function apply(s, tracks, heights) {
    const { table } = s;
    if (!live(table)) return;
    if (tracks) {
      const total = tracks.reduce((a, b) => a + b, 0), cols = ensureCols(s);
      cols.forEach((col, i) => { col.style.width = `${tracks[i] / total * 100}%`; });
      for (const [cell, p] of s.positions) {
        // 칸의 옛 고정 너비가 새 열 배분을 덮어쓰지 않게 함께 맞춘다.
        cell.style.width = "auto";
      }
      table.classList.remove("tbl-auto");
      table.style.tableLayout = "fixed"; table.style.width = px(total + s.overhead); table.style.maxWidth = "none";
    }
    if (heights) {
      s.rows.forEach((row, i) => { row.style.height = px(heights[i]); });
      for (const [cell, p] of s.positions) cell.style.height = px(heights.slice(p.r, p.r + p.rs).reduce((a, b) => a + b, 0));
      table.style.height = px(heights.reduce((a, b) => a + b, 0));
    }
    window.MGObjects?.place();
    schedulePlace();
  }
  function indices(s, list) {
    const columns = new Set(), rows = new Set();
    for (const cell of list) {
      const p = s.positions.get(cell); if (!p) continue;
      for (let i = p.c; i < p.c + p.cs; i++) columns.add(i);
      for (let i = p.r; i < p.r + p.rs; i++) rows.add(i);
    }
    return { columns: [...columns].sort((a, b) => a - b), rows: [...rows].sort((a, b) => a - b) };
  }
  function effectiveSelection(s, list) {
    if (list.length < 2) return list;
    const range = indices(s, list), set = new Set(list);
    const rectangular = range.rows.every(r => range.columns.every(c => set.has(s.grid[r]?.[c])))
      && range.rows.length === Math.max(...range.rows) - Math.min(...range.rows) + 1
      && range.columns.length === Math.max(...range.columns) - Math.min(...range.columns) + 1;
    if (rectangular) return list;
    const focus = (MG.activeRange()?.startContainer?.nodeType === 1 ? MG.activeRange().startContainer : MG.activeRange()?.startContainer?.parentElement)?.closest("td,th");
    return [list.includes(focus) ? focus : list.at(-1)];
  }
  const cumulative = values => values.reduce((out, value) => (out.push(out.at(-1) + value), out), [0]);
  function localGeometry(s, axis, list, delta) {
    const vertical = axis === "row", edges = cumulative(vertical ? s.heights : s.tracks);
    const entries = [...s.positions];
    const parent = entries.flatMap((_, i) => [2 * i, 2 * i + 1]);
    const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    const join = (a, b) => { parent[find(b)] = find(a); };
    const ids = new Map(entries.map(([cell], i) => [cell, i]));
    const bounds = new Map(entries.map(([cell, p]) => [cell, [edges[vertical ? p.r : p.c], edges[vertical ? p.r + p.rs : p.c + p.cs]]]));
    if (Math.abs(delta) < .0001) return { bounds, edges, delta: 0 };
    // 같은 경계에 닿는 칸을 연결한다. 합친 칸의 한 변은 여러 줄에서도 한 변이다.
    for (let r = 0; r < s.grid.length; r++) for (let c = 0; c < s.count; c++) {
      const a = s.grid[r]?.[c], b = vertical ? s.grid[r + 1]?.[c] : s.grid[r]?.[c + 1];
      if (a && b && a !== b) join(ids.get(a) * 2 + 1, ids.get(b) * 2);
    }
    const edge = Math.max(...list.map(cell => bounds.get(cell)[1]));
    if (Math.abs(edge - edges.at(-1)) < .02) return { bounds, edges, delta: 0 };
    const moving = new Set(list.filter(cell => Math.abs(bounds.get(cell)[1] - edge) < .02).map(cell => find(ids.get(cell) * 2 + 1)));
    let low = -MAX, high = MAX;
    for (const [cell, pair] of bounds) {
      const id = ids.get(cell), a = moving.has(find(id * 2)), b = moving.has(find(id * 2 + 1)), coefficient = Number(b) - Number(a);
      const minimum = Math.min(MIN, pair[1] - pair[0]);
      if (coefficient === 1) low = Math.max(low, minimum - (pair[1] - pair[0]));
      if (coefficient === -1) high = Math.min(high, pair[1] - pair[0] - minimum);
    }
    delta = Math.max(low, Math.min(high, delta));
    for (const [cell, pair] of bounds) {
      const id = ids.get(cell);
      if (moving.has(find(id * 2))) pair[0] += delta;
      if (moving.has(find(id * 2 + 1))) pair[1] += delta;
    }
    const next = [...new Set([...bounds.values()].flat().map(value => Math.round(value * 10000) / 10000))].sort((a, b) => a - b);
    return { bounds, edges: next, delta };
  }
  function remapFormulas(s) {
    if (!s.formulas.length || !window.MGFormula) return;
    const next = gridOf(s.table), refs = new Map([...next.positions].map(([cell, p]) => [cell, window.MGFormula.refName(p.r, p.c)]));
    const oldAt = p => s.grid[p.r]?.[p.c];
    const missing = p => window.MGFormula.refName(p.r >= s.grid.length ? p.r + next.grid.length - s.grid.length : p.r,
      p.c >= s.count ? p.c + next.count - s.count : next.count + Math.max(0, p.c));
    const invalidRange = () => { const name = window.MGFormula.refName(next.grid.length, next.count); return [`${name}:${name}`]; };
    function items(node, owner) {
      const out = new Set();
      const push = cell => { if (cell && cell !== owner) out.add(cell); };
      if (node.k === "range") {
        const r0 = Math.min(node.a.r, node.b.r), r1 = Math.max(node.a.r, node.b.r), c0 = Math.min(node.a.c, node.b.c), c1 = Math.max(node.a.c, node.b.c);
        if (r0 < 0 || c0 < 0 || r1 >= s.grid.length || c1 >= s.count || r1 - r0 > 2000 || (r1 - r0 + 1) * (c1 - c0 + 1) > 2e6) return invalidRange();
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const cell = s.grid[r]?.[c]; if (!cell) return invalidRange(); push(cell); }
      } else {
        const p = s.positions.get(owner), step = { left: [0, -1], right: [0, 1], above: [-1, 0], below: [1, 0] }[node.d];
        if (!step) throw Error("invalid original direction");
        let r = p.r + step[0], c = p.c + step[1];
        while (r >= 0 && r < s.grid.length && c >= 0 && c < (s.grid[r] || []).length) {
          const cell = s.grid[r][c];
          if (cell && cell !== owner && !out.has(cell)) { const text = cell.innerText.replace(/[\u200b\s]/g, ""); if (text && !cell.dataset.formula && !window.MGFormula.parseNum(text)) break; push(cell); }
          r += step[0]; c += step[1];
        }
      }
      return [...out].map(cell => `${refs.get(cell)}:${refs.get(cell)}`);
    }
    function serialize(node, owner, aggregate = false) {
      switch (node.k) {
        case "num": return String(node.v);
        case "str": return `"${node.v}"`;
        case "ref": return refs.get(oldAt(node)) || missing(node);
        case "range": case "dir": { const cells = items(node, owner); return aggregate ? cells.join(",") : `SUM(${cells.join(",")})`; }
        case "neg": return `(-${serialize(node.a, owner)})`;
        case "pct": return `(${serialize(node.a, owner)})%`;
        case "bin": return `(${serialize(node.a, owner)}${node.op}${serialize(node.b, owner)})`;
        case "fn": { const flatten = /^(SUM|AVERAGE|PRODUCT|MIN|MAX|COUNT)$/.test(node.name); return `${node.name}(${node.args.map(arg => serialize(arg, owner, flatten)).filter(Boolean).join(",")})`; }
        default: throw Error("unsupported formula");
      }
    }
    for (const [cell, original] of s.formulas) {
      try { cell.dataset.formula = `=${serialize(window.MGFormula.parse(original), cell)}`; } catch { cell.dataset.formula = original; }
    }
    window.MGFormula.recalcAll();
  }
  function applyLocal(s, list, dx, dy) {
    const x = localGeometry(s, "col", list, dx), y = localGeometry(s, "row", list, dy);
    if (Math.abs(x.delta) + Math.abs(y.delta) < .0001) { restore(s); window.MGFormula?.recalcAll(); return { tracks: s.tracks, heights: s.heights, dx: 0, dy: 0 }; }
    restoreCells(s);
    const locate = (edges, value) => edges.findIndex(edge => Math.abs(edge - value) < .02);
    const tracks = x.edges.slice(1).map((edge, i) => edge - x.edges[i]);
    const heights = y.edges.slice(1).map((edge, i) => edge - y.edges[i]);
    const cols = ensureCols(s, tracks.length), total = sum(tracks);
    cols.forEach((col, i) => { col.style.width = `${tracks[i] / total * 100}%`; });
    const oldY = cumulative(s.heights), rows = [];
    // 한 행 전체의 시작선이 이동하면 그 행의 속성과 DOM을 새 경계에서도 그대로 쓴다.
    for (const [r, row] of s.rows.entries()) {
      let slot = locate(y.edges, oldY[r]);
      if (slot < 0 && row.cells.length) slot = locate(y.edges, y.bounds.get(row.cells[0])[0]);
      if (slot >= 0 && slot < heights.length && !rows[slot]) rows[slot] = row;
    }
    for (let i = 0; i < heights.length; i++) {
      let row = rows[i];
      if (!row) {
        const sourceIndex = Math.max(0, oldY.findIndex(edge => edge > y.edges[i]) - 1), source = s.rows[sourceIndex];
        row = source.cloneNode(false); row.removeAttribute("id");
        const next = rows.slice(i + 1).find(item => item?.parentNode === source.parentNode);
        source.parentNode.insertBefore(row, next || null);
        s.extraRows.push(row); rows[i] = row;
      }
      row.style.height = px(heights[i]);
    }
    const layout = [...s.positions.keys()].map(cell => { const xb = x.bounds.get(cell), yb = y.bounds.get(cell); return { cell, c: locate(x.edges, xb[0]), ce: locate(x.edges, xb[1]), r: locate(y.edges, yb[0]), re: locate(y.edges, yb[1]), height: yb[1] - yb[0] }; }).sort((a, b) => a.r - b.r || a.c - b.c);
    for (const p of layout) {
      if (p.cell.parentNode !== rows[p.r]) rows[p.r].append(p.cell);
      p.cell.colSpan = p.ce - p.c; p.cell.rowSpan = p.re - p.r;
      p.cell.style.width = "auto"; p.cell.style.height = px(p.height);
    }
    for (const row of s.rows) if (!rows.includes(row)) row.remove();
    // 같은 시작 줄에 옮겨 온 칸을 왼쪽부터 배치한다.
    for (let r = 0; r < rows.length; r++) {
      const ordered = layout.filter(value => value.r === r);
      ordered.forEach((p, i) => { if (rows[r].cells[i] !== p.cell) rows[r].insertBefore(p.cell, rows[r].cells[i] || null); });
    }
    s.table.classList.remove("tbl-auto"); s.table.style.tableLayout = "fixed"; s.table.style.width = px(total + s.overhead); s.table.style.maxWidth = "none"; s.table.style.height = px(sum(heights));
    remapFormulas(s); window.MGObjects?.place(); schedulePlace();
    return { tracks, heights, dx: x.delta, dy: y.delta };
  }
  const sum = values => values.reduce((a, b) => a + b, 0);
  function adjusted(values, list, delta, adjacent = false) {
    const out = [...values];
    if (!list.length) return out;
    if (adjacent && (list.length !== 1 || list[0] + 1 >= out.length)) return out;
    if (adjacent && list.length === 1 && list[0] + 1 < out.length) {
      const i = list[0]; delta = Math.max(Math.min(MIN, out[i]) - out[i], Math.min(out[i + 1] - Math.min(MIN, out[i + 1]), delta));
      out[i] += delta; out[i + 1] -= delta;
      return out;
    }
    const old = sum(list.map(i => out[i]));
    const minima = new Map(list.map(i => [i, Math.min(MIN, out[i])])), fixed = new Set();
    const next = Math.max(sum([...minima.values()]), Math.min(MAX - sum(out) + old, old + delta));
    let scale = next / Math.max(.0001, old);
    for (let pass = 0; pass <= list.length; pass++) {
      const remaining = list.filter(i => !fixed.has(i));
      const available = next - sum([...fixed].map(i => minima.get(i)));
      scale = available / Math.max(.0001, sum(remaining.map(i => values[i])));
      const limited = remaining.filter(i => values[i] * scale < minima.get(i));
      if (!limited.length) break;
      limited.forEach(i => fixed.add(i));
    }
    list.forEach(i => { out[i] = fixed.has(i) ? minima.get(i) : values[i] * scale; });
    return out;
  }
  function tell(s) {
    const active = drag || keys;
    const cells = active?.list || [];
    const selected = cells.length ? "선택한 칸" : "표";
    const rects = (cells.length ? cells : [s.table]).map(node => MG.documentRect(node));
    const width = (Math.max(...rects.map(r => r.right)) - Math.min(...rects.map(r => r.left))) / (s.zoom * MM);
    const height = (Math.max(...rects.map(r => r.bottom)) - Math.min(...rects.map(r => r.top))) / (s.zoom * MM);
    label.textContent = `${selected} · 너비 ${width.toFixed(1)}mm · 높이 ${height.toFixed(1)}mm`;
    label.hidden = false;
    const rect = MG.documentRect(s.table);
    label.style.left = `${Math.max(8, Math.min(innerWidth - 275, rect.left))}px`;
    label.style.top = `${Math.max(8, Math.min(innerHeight - 50, rect.top - 36))}px`;
  }
  function keepContentHeight(table) {
    const rows = [...table.rows], heights = rows.map(row => parseFloat(getComputedStyle(row).height));
    // 줄의 내용·안 여백보다 더 낮게 끌었으면 실제로 표시된 높이를 HWPX에도 저장한다.
    if (!rows.some((row, i) => heights[i] > parseFloat(row.style.height) * MM + .5)) return;
    rows.forEach((row, i) => {
      row.style.height = px(heights[i]);
      for (const cell of row.cells) cell.style.height = px(sum(heights.slice(i, cell.rowSpan ? i + cell.rowSpan : rows.length)));
    });
    table.style.height = px(sum(heights));
  }
  function finish(cancel = false) {
    const state = drag || keys;
    if (!state) return;
    drag = null; keys = null; document.body.classList.remove("mg-resizing-table");
    if (state.changed && live(state.s.table)) {
      if (cancel) {
        restore(state.s);
        window.MGFormula?.recalcAll();
      } else {
        if (state.key ? /Arrow(Up|Down)/.test(state.key) : state.axis !== "col") keepContentHeight(state.s.table);
        MG.commit();
      }
      MG.refreshDocument();
      if (cancel) requestAnimationFrame(() => {
        // Blink가 CSSOM을 갱신하며 빈 style 속성을 다시 만들 수 있다.
        // 취소 전 속성이 없었던 노드에 생긴 빈 속성만 제거한다.
        if (!live(state.s.table) || MG.doc.turn !== state.turn) return;
        for (const [node, style] of state.s.attrs) if (style == null && node.getAttribute("style") === "") node.removeAttribute("style");
      });
    }
    if (state.pointerId != null && state.capture?.hasPointerCapture?.(state.pointerId)) state.capture.releasePointerCapture(state.pointerId);
    label.hidden = true; schedulePlace();
  }
  function updateDrag(e) {
    if (!drag || e.pointerId !== drag.pointerId || !live(drag.s.table)) return;
    const { s, axis, whole, columns, rows } = drag;
    let dx = (e.clientX - drag.x) / s.zoom, dy = (e.clientY - drag.y) / s.zoom;
    if (drag.dir?.includes("w")) dx = -dx;
    if (drag.dir?.includes("n")) dy = -dy;
    if (Math.abs(dx) + Math.abs(dy) < .3 && !drag.changed) return;
    if (drag.local) {
      if (!drag.changed && Math.abs(localGeometry(s, "col", drag.list, axis !== "row" ? dx : 0).delta) + Math.abs(localGeometry(s, "row", drag.list, axis !== "col" ? dy : 0).delta) < .0001) return;
      if (!drag.changed) { MG.record(); drag.changed = true; }
      applyLocal(s, drag.list, axis !== "row" ? dx : 0, axis !== "col" ? dy : 0);
      tell(s); e.preventDefault(); return;
    }
    if (!drag.changed) { MG.record(); drag.changed = true; }
    let tracks = axis !== "row" ? adjusted(s.tracks, columns, dx, drag.interior && !whole) : null;
    let heights = axis !== "col" ? adjusted(s.heights, rows, dy, false) : null;
    if (whole && e.shiftKey && axis === "both") {
      const width = sum(s.tracks), height = sum(s.heights), sx = dx / width, sy = dy / height;
      const floor = values => sum(values.map(value => Math.min(value, MIN))) / sum(values);
      const ratio = Math.max(floor(s.tracks), floor(s.heights), Math.min(MAX / width, MAX / height, 1 + (Math.abs(sx) >= Math.abs(sy) ? sx : sy)));
      tracks = adjusted(s.tracks, columns, width * (ratio - 1));
      heights = adjusted(s.heights, rows, height * (ratio - 1));
    }
    drag.tracks = tracks; drag.heights = heights;
    apply(s, tracks, heights); tell(s);
    e.preventDefault();
  }
  function start(e, table, axis, options = {}) {
    if (!editable() || !live(table)) return false;
    finish();
    const s = snapshot(table), list = effectiveSelection(s, options.list || []);
    const range = indices(s, list);
    const whole = options.whole || (!list.length && options.column == null && options.row == null);
    const columns = options.column != null ? [options.column] : whole ? s.tracks.map((_, i) => i) : range.columns;
    const rows = options.row != null ? [options.row] : whole ? s.heights.map((_, i) => i) : range.rows;
    drag = { s, list, columns, rows, axis, whole, local: options.local && !whole, interior: options.interior, dir: options.dir,
      x: e.clientX, y: e.clientY, pointerId: e.pointerId, capture: e.target, changed: false, turn: MG.doc.turn };
    try { e.target.setPointerCapture(e.pointerId); } catch { /* synthetic test pointer */ }
    document.body.classList.add("mg-resizing-table");
    e.preventDefault(); e.stopImmediatePropagation();
    return true;
  }
  function boundaryAt(e) {
    const cell = (e.target?.nodeType === 1 ? e.target : e.target?.parentElement)?.closest("td,th");
    const table = cell?.closest("table");
    if (!live(table)) return null;
    const rect = MG.documentRect(cell), gap = e.pointerType === "touch" ? 0 : 4;
    if (!gap) return null; // 손가락으로 글을 스크롤할 때 경계로 오인하지 않는다.
    const map = gridOf(table), p = map.positions.get(cell); if (!p) return null;
    const right = Math.abs(e.clientX - rect.right), left = Math.abs(e.clientX - rect.left);
    const bottom = Math.abs(e.clientY - rect.bottom), top = Math.abs(e.clientY - rect.top);
    if (right <= gap || (left <= gap && p.c > 0)) {
      const column = right <= left ? p.c + p.cs - 1 : p.c - 1;
      return { table, axis: "col", column, list: [map.grid[p.r][column]], interior: column + 1 < map.count };
    }
    if (bottom <= gap || (top <= gap && p.r > 0)) { const row = bottom <= top ? p.r + p.rs - 1 : p.r - 1; return { table, axis: "row", row, list: [map.grid[row][p.c]] }; }
    return null;
  }
  document.addEventListener("pointerdown", e => {
    if (e.button !== 0 || e.isPrimary === false || !editable()) return;
    const knob = e.target.closest?.("[data-table-resize]");
    if (knob && !overlay.hidden) {
      const table = selectedTable();
      if (table) {
        const list = picked(table), grid = gridOf(table), horizontal = knob.dataset.tableResize !== "row", vertical = knob.dataset.tableResize !== "col";
        const interior = list.length && (!horizontal || Math.max(...list.map(cell => { const p = grid.positions.get(cell); return p.c + p.cs; })) < grid.count)
          && (!vertical || Math.max(...list.map(cell => { const p = grid.positions.get(cell); return p.r + p.rs; })) < grid.rows.length);
        start(e, table, knob.dataset.tableResize, { list, local: e.shiftKey || interior });
      }
      return;
    }
    const dot = e.target.closest?.('.obj-frame[data-kind="표"] .d');
    if (dot) {
      const table = window.MGObjects?.frameTable;
      const dir = [...dot.classList].find(value => value !== "d");
      start(e, table, /^[ew]$/.test(dir) ? "col" : /^[ns]$/.test(dir) ? "row" : "both", { whole: true, dir });
      return;
    }
    const edge = boundaryAt(e);
    if (edge && !e.ctrlKey && !e.metaKey && !e.altKey && !window.MGObjects?.objectMode) start(e, edge.table, edge.axis, blockEdge(edge, e) || { ...edge, local: e.shiftKey });
  }, { capture: true, passive: false });
  // 칸 블록의 오른쪽·아래 경계선을 끌면 한글처럼 고른 칸만 움직인다(마우스에서는 따로 뜨던 네모 손잡이 대신, 2026-12-06)
  function blockEdge(edge, e) {
    const list = picked(edge.table); if (!list.length) return null;
    const grid = gridOf(edge.table), ps = list.map(cell => grid.positions.get(cell)).filter(Boolean), hit = grid.positions.get(edge.list[0]);
    if (!ps.length || !hit) return null;
    const left = Math.min(...ps.map(p => p.c)), right = Math.max(...ps.map(p => p.c + p.cs)) - 1;
    const top = Math.min(...ps.map(p => p.r)), bottom = Math.max(...ps.map(p => p.r + p.rs)) - 1;
    if (edge.axis === "col") {
      if (edge.column !== right || hit.r + hit.rs - 1 < top || hit.r > bottom) return null;
      return { list, local: e.shiftKey || right + 1 < grid.count };
    }
    if (edge.row !== bottom || hit.c + hit.cs - 1 < left || hit.c > right) return null;
    return { list, local: e.shiftKey || bottom + 1 < grid.rows.length };
  }
  window.addEventListener("pointermove", e => {
    if (drag) { updateDrag(e); return; }
    if (e.buttons || !editable()) return;
    const next = boundaryAt(e);
    if (hover && hover.table !== next?.table) hover.table.classList.remove("mg-col-resize", "mg-row-resize");
    hover = next;
    editor.classList.toggle("mg-col-resize", next?.axis === "col");
    editor.classList.toggle("mg-row-resize", next?.axis === "row");
  }, { capture: true, passive: false });
  window.addEventListener("pointerup", e => { if (drag?.pointerId === e.pointerId) { updateDrag(e); e.preventDefault(); e.stopImmediatePropagation(); finish(); } }, true);
  window.addEventListener("pointercancel", e => { if (drag?.pointerId === e.pointerId) finish(true); }, true);
  document.addEventListener("lostpointercapture", e => { if (drag?.pointerId === e.pointerId) finish(true); }, true);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && (drag || keys)) { e.preventDefault(); e.stopImmediatePropagation(); finish(true); return; }
    const horizontal = /^Arrow(Left|Right)$/.test(e.key), vertical = /^Arrow(Up|Down)$/.test(e.key);
    const mode = e.ctrlKey || e.metaKey ? "all" : e.altKey ? "adjacent" : e.shiftKey ? "local" : null;
    if ((!horizontal && !vertical) || !mode || e.isComposing || !editable() || e.target.closest?.("input,textarea,select,.sheet,[contenteditable=false]")) return;
    const table = selectedTable(); if (!live(table)) return;
    const list = picked(table), whole = window.MGObjects?.selected === table;
    if (!whole && !list.length) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (keys && (keys.s.table !== table || keys.key !== e.key || keys.mode !== mode || !e.repeat)) finish();
    if (!keys) {
      const s = snapshot(table), effective = effectiveSelection(s, list), selection = indices(s, effective);
      keys = { s, key: e.key, mode, list: effective, columns: whole ? s.tracks.map((_, i) => i) : selection.columns,
        rows: whole ? s.heights.map((_, i) => i) : selection.rows, tracks: [...s.tracks], heights: [...s.heights], changed: false, turn: MG.doc.turn, delta: 0 };
    }
    const delta = (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1) * (e.shiftKey && mode !== "local" ? 5 : 1) * MM;
    if (mode === "local" && !whole) {
      keys.delta += delta;
      if (!keys.changed && Math.abs(localGeometry(keys.s, horizontal ? "col" : "row", keys.list, keys.delta).delta) < .0001) return;
      if (!keys.changed) { MG.record(); keys.changed = true; }
      const result = applyLocal(keys.s, keys.list, horizontal ? keys.delta : 0, vertical ? keys.delta : 0);
      keys.tracks = result.tracks; keys.heights = result.heights;
      tell(keys.s); return;
    }
    if (!keys.changed) { MG.record(); keys.changed = true; }
    const columns = mode === "adjacent" ? [keys.columns.at(-1)] : keys.columns;
    const rows = mode === "adjacent" ? [keys.rows.at(-1)] : keys.rows;
    if (horizontal) keys.tracks = adjusted(keys.tracks, columns, delta, mode === "adjacent");
    else keys.heights = adjusted(keys.heights, rows, delta, mode === "adjacent");
    apply(keys.s, horizontal ? keys.tracks : null, vertical ? keys.heights : null);
    tell(keys.s);
  }, true);
  document.addEventListener("keyup", e => { if (keys && (e.key === keys.key || /^(Control|Meta|Alt|Shift)$/.test(e.key))) finish(); }, true);
  window.addEventListener("blur", () => finish());
  function place() {
    frame = 0;
    if (drag && (drag.turn !== MG.doc.turn || !live(drag.s.table))) finish(true);
    const table = selectedTable(), list = live(table) ? picked(table) : [];
    overlay.hidden = !editable() || !list.length || !live(table) || window.MGObjects?.objectMode || window.MGObjects?.frameTable === table;
    if (overlay.hidden) return;
    const rects = list.map(cell => MG.documentRect(cell)), bounds = canvas.getBoundingClientRect();
    const r = { left: Math.min(...rects.map(v => v.left)), right: Math.max(...rects.map(v => v.right)), top: Math.min(...rects.map(v => v.top)), bottom: Math.max(...rects.map(v => v.bottom)) };
    const positions = { col: [r.right, (r.top + r.bottom) / 2], row: [(r.left + r.right) / 2, r.bottom], both: [r.right, r.bottom] };
    for (const button of overlay.children) {
      const [x, y] = positions[button.dataset.tableResize];
      button.hidden = x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom;
      button.style.left = `${x}px`; button.style.top = `${y}px`;
    }
  }
  function schedulePlace() { if (!frame) frame = requestAnimationFrame(place); }
  for (const event of ["mg:ready", "mg:page", "mg:object", "mg:history", "selectionchange"]) document.addEventListener(event, schedulePlace);
  canvas.addEventListener("scroll", schedulePlace, { passive: true }); window.addEventListener("resize", schedulePlace);
  new MutationObserver(schedulePlace).observe(editor, { subtree: true, attributes: true, attributeFilter: ["class"] });
  // apply·indices는 셀 블록 글쇠(table-keys.js)의 H·W(높이·너비 같게)가 쓴다
  window.MGTableResize = { gridOf, snapshot, apply, indices, refresh: schedulePlace, cancel: () => finish(true) };
})();
