// 표 계산식(한글의 계산식·블록 계산식 + 스프레드시트식 함수)
// 칸에 data-formula="=SUM(A2:A5)"를 달고, 칸에는 계산한 값을 보여 준다(그래서 HWPX·HTML·차트는 값을 그대로 읽는다).
// 참조: A1·B3(열 글자+줄 번호), 범위 A1:B3, 방향 left·right·above·below(왼쪽·오른쪽·위·아래)
// 함수: SUM·AVERAGE(AVG)·PRODUCT·MIN·MAX·COUNT·ROUND·ABS·INT·MOD·SQRT·IF (+ - * / ^ % 비교)
// 결과 형식 data-fmt="자릿점,소수 자리"(예: "1,-1" = 자릿점 넣기·소수 자동, "0,2" = 자릿점 없이 소수 둘째 자리)
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, esc, icon } = MG;

  // ---------------------------------------------------------------- 표 격자
  // 셀 선택과 수식 참조가 같은 행 그룹 경계와 병합 좌표를 사용한다.
  const grid = table => window.MGTableResize.gridOf(table).grid;
  function posOf(g, cell) { for (let r = 0; r < g.length; r++) for (let c = 0; c < (g[r] || []).length; c++) if (g[r][c] === cell) return { r, c }; return null; }
  const colName = (c) => { let s = ""; c += 1; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
  const colIndex = (s) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  const refName = (r, c) => `${colName(c)}${r + 1}`;

  // ---------------------------------------------------------------- 칸 글자 → 숫자
  const KO = { 조: 1e12, 억: 1e8, 만: 1e4, 천: 1e3 };
  function parseNum(text) {
    let t = String(text ?? "").replace(/[​\s]/g, "").replace(/[−–—]/g, "-");
    if (!t) return null;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    if (/^[▼△▽]/.test(t)) { neg = /^[▼▽]/.test(t); t = t.slice(1); } else if (/^▲/.test(t)) t = t.slice(1);
    const m = /^([+-]?)(?:₩|\$|€|¥)?(\d[\d,]*(?:\.\d+)?|\.\d+)(조|억|만|천)?([%‰]|원|달러|명|개|건|회|점|곳|권|대|장|시간|분|초|일|주|개월|년|세|살|번|배|kg|g|km|m|cm|mm|ℓ|L|ml)?$/i.exec(t);
    if (!m) return null;
    let v = Number(m[2].replace(/,/g, ""));
    if (!Number.isFinite(v)) return null;
    if (m[3]) v *= KO[m[3]];
    if (m[1] === "-") v = -v;
    if (neg) v = -v;
    return { v, unit: (m[3] && m[4] === "원" ? "원" : m[4]) || "" };
  }

  // ---------------------------------------------------------------- 식 읽기
  const FN = {
    SUM: { ko: "합계", d: "더한 값" }, AVERAGE: { ko: "평균", d: "평균" }, PRODUCT: { ko: "곱", d: "모두 곱한 값" },
    MIN: { ko: "최소", d: "가장 작은 값" }, MAX: { ko: "최대", d: "가장 큰 값" }, COUNT: { ko: "개수", d: "숫자가 든 칸 수" },
    ROUND: { ko: "반올림", d: "ROUND(값, 자리) 반올림" }, ABS: { ko: "절댓값", d: "부호를 뗀 값" }, INT: { ko: "정수", d: "소수점 아래 버림" },
    MOD: { ko: "나머지", d: "MOD(값, 나눌 수) 나머지" }, SQRT: { ko: "제곱근", d: "제곱근" }, IF: { ko: "조건", d: "IF(조건, 참일 때, 거짓일 때)" },
  };
  const ALIAS = { AVG: "AVERAGE", 합계: "SUM", 평균: "AVERAGE", 곱: "PRODUCT", 최소: "MIN", 최대: "MAX", 개수: "COUNT", 반올림: "ROUND", 절댓값: "ABS", 정수: "INT", 나머지: "MOD", 제곱근: "SQRT", 조건: "IF" };
  const DIR = { LEFT: "left", RIGHT: "right", ABOVE: "above", BELOW: "below", 왼쪽: "left", 오른쪽: "right", 위: "above", 아래: "below" };
  class FxError extends Error { constructor(code) { super(code); this.code = code; } }

  function tokenize(src) {
    const out = [];
    const s = String(src).replace(/^\s*=/, "");
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (s.startsWith("#참조", i)) throw new FxError("#참조");
      // 식 안의 쉼표는 인수 구분이므로 숫자에는 쉼표를 넣지 않는다(1234처럼 쓴다)
      const num = /^(\d+(?:\.\d+)?|\.\d+)/.exec(s.slice(i));
      if (num) { out.push({ t: "num", v: Number(num[1]) }); i += num[1].length; continue; }
      const word = /^[A-Za-z가-힣_][A-Za-z0-9가-힣_]*/.exec(s.slice(i));
      if (word) { out.push({ t: "word", v: word[0] }); i += word[0].length; continue; }
      if (ch === '"' || ch === "“" || ch === "”") { const j = s.slice(i + 1).search(/["“”]/); if (j < 0) throw new FxError("#오류"); out.push({ t: "str", v: s.slice(i + 1, i + 1 + j) }); i += j + 2; continue; }
      const two = s.slice(i, i + 2);
      if (["<=", ">=", "<>", "!="].includes(two)) { out.push({ t: "op", v: two === "!=" ? "<>" : two }); i += 2; continue; }
      if ("+-*/^%(),:<>=×÷;".includes(ch)) { out.push({ t: "op", v: ch === "×" ? "*" : ch === "÷" ? "/" : ch === ";" ? "," : ch }); i++; continue; }
      throw new FxError("#오류");
    }
    return out;
  }

  // 식을 나무로: { k: "num"|"str"|"ref"|"range"|"dir"|"fn"|"bin"|"neg"|"pct", ... }
  function parse(src) {
    const tk = tokenize(src);
    let p = 0;
    const peek = () => tk[p], take = () => tk[p++];
    const isOp = (v) => peek()?.t === "op" && peek().v === v;
    const expect = (v) => { if (!isOp(v)) throw new FxError("#오류"); p++; };
    function cmp() {
      let a = add();
      while (peek()?.t === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(peek().v)) { const op = take().v; a = { k: "bin", op, a, b: add() }; }
      return a;
    }
    function add() { let a = mul(); while (isOp("+") || isOp("-")) { const op = take().v; a = { k: "bin", op, a, b: mul() }; } return a; }
    function mul() { let a = pow(); while (isOp("*") || isOp("/")) { const op = take().v; a = { k: "bin", op, a, b: pow() }; } return a; }
    function pow() { const a = unary(); if (isOp("^")) { take(); return { k: "bin", op: "^", a, b: pow() }; } return a; }
    function unary() { if (isOp("-")) { take(); return { k: "neg", a: unary() }; } if (isOp("+")) { take(); return unary(); } return postfix(); }
    function postfix() { let a = primary(); while (isOp("%")) { take(); a = { k: "pct", a }; } return a; }
    function primary() {
      const t = take();
      if (!t) throw new FxError("#오류");
      if (t.t === "num") return { k: "num", v: t.v };
      if (t.t === "str") return { k: "str", v: t.v };
      if (t.t === "op" && t.v === "(") { const e = cmp(); expect(")"); return e; }
      if (t.t === "word") {
        const w = t.v, W = w.toUpperCase();
        if (isOp("(")) {
          take();
          const name = ALIAS[W] || ALIAS[w] || W;
          if (!FN[name]) throw new FxError("#이름");
          const args = [];
          if (!isOp(")")) { do { args.push(arg()); } while (isOp(",") && take()); }
          expect(")");
          return { k: "fn", name, args };
        }
        if (DIR[W] || DIR[w]) return { k: "dir", d: DIR[W] || DIR[w] };
        const ref = /^([A-Za-z]{1,3})(\d{1,4})$/.exec(w);
        if (ref) {
          const a = { r: Number(ref[2]) - 1, c: colIndex(ref[1]) };
          if (isOp(":")) {
            take();
            const t2 = take();
            const ref2 = t2?.t === "word" && /^([A-Za-z]{1,3})(\d{1,4})$/.exec(t2.v);
            if (!ref2) throw new FxError("#참조");
            return { k: "range", a, b: { r: Number(ref2[2]) - 1, c: colIndex(ref2[1]) } };
          }
          return { k: "ref", ...a };
        }
        if (W === "TRUE" || w === "참") return { k: "num", v: 1 };
        if (W === "FALSE" || w === "거짓") return { k: "num", v: 0 };
        throw new FxError("#이름");
      }
      throw new FxError("#오류");
    }
    function arg() { return cmp(); }
    const tree = cmp();
    if (p < tk.length) throw new FxError("#오류");
    return tree;
  }

  // ---------------------------------------------------------------- 계산
  // 행·열을 편집해도 원래 참조한 칸을 따라간다. 범위 안에 새로 들어온 칸은
  // 포함하고, 사라진 끝점은 남은 범위로 좁힌다. 문자열과 LEFT 등의 방향식은 유지한다.
  function shiftReferences(table, before, rowAxis, inserted, removed = null) {
    if (!table.querySelector("[data-formula]")) return;
    const next = window.MGTableResize.gridOf(table);
    const deleted = removed ? [...removed].sort((a, b) => a - b) : [];
    const shift = n => removed ? n - deleted.filter(i => i < n).length : n + Number(n >= inserted);
    const point = (col, row) => ({ c: colIndex(col), r: Number(row) - 1 });
    const key = rowAxis ? "r" : "c";
    const name = p => {
      if (removed?.has(p[key])) {
        // 병합 첫 줄이 없어졌어도 같은 셀이 아래 줄로 이동했을 수 있다.
        const cell = next.positions.get(before[p.r]?.[p.c]);
        return cell ? refName(cell.r, cell.c) : "#참조";
      }
      return rowAxis ? refName(shift(p.r), p.c) : refName(p.r, shift(p.c));
    };
    for (const cell of next.positions.keys()) {
      const formula = cell.dataset.formula;
      if (!formula) continue;
      const moved = formula.replace(/["“”][^"“”]*["“”]|\b([A-Za-z]{1,3})(\d{1,4})\b(?:\s*:\s*([A-Za-z]{1,3})(\d{1,4})\b)?/g,
        (token, col, row, col2, row2) => {
          if (!col) return token;
          const a = point(col, row);
          if (!col2) return name(a);
          const b = point(col2, row2), step = a[key] <= b[key] ? 1 : -1;
          while (a[key] !== b[key] && removed?.has(a[key])) a[key] += step;
          while (a[key] !== b[key] && removed?.has(b[key])) b[key] -= step;
          const left = name(a), right = name(b);
          return left === "#참조" || right === "#참조" ? "#참조" : left + ":" + right;
        });
      if (moved !== formula) cell.dataset.formula = moved;
    }
    recalcAll();
  }

  function makeCalc(table) {
    const g = grid(table);
    const memo = new Map();
    const busy = new Set();
    function cellValue(cell, units) {
      // 계산식 칸이면 그 식을 먼저 푼다
      if (cell.dataset.formula) {
        const res = evalCell(cell);
        if (res.err) throw new FxError(res.err === "#순환" ? "#순환" : "#참조");
        if (typeof res.v === "number") { if (res.unit) units.add(res.unit); return res.v; }
        return null;
      }
      const n = parseNum(cell.innerText);
      if (!n) return null;
      if (n.unit) units.add(n.unit);
      return n.v;
    }
    function at(r, c) { const cell = g[r]?.[c]; if (!cell) throw new FxError("#참조"); return cell; }
    function listOf(node, ctx) {
      // 범위·방향 → 숫자 목록(합친 칸은 한 번만)
      const seen = new Set();
      const vals = [];
      const push = (cell) => { if (!cell || seen.has(cell) || cell === ctx.cell) return; seen.add(cell); const v = cellValue(cell, ctx.units); if (v != null) vals.push(v); };
      if (node.k === "range") {
        const r0 = Math.min(node.a.r, node.b.r), r1 = Math.max(node.a.r, node.b.r), c0 = Math.min(node.a.c, node.b.c), c1 = Math.max(node.a.c, node.b.c);
        if (r1 >= g.length || r1 - r0 > 2000) throw new FxError("#참조");
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) push(at(r, c));
        return vals;
      }
      if (node.k === "dir") {
        // 한글·워드처럼: 가까운 칸부터 바깥으로, 빈 칸은 건너뛰고 숫자가 아닌 글자 칸(제목 등)을 만나면 멈춘다
        const { r, c } = ctx.pos;
        const step = { left: [0, -1], right: [0, 1], above: [-1, 0], below: [1, 0] }[node.d];
        let rr = r + step[0], cc = c + step[1];
        while (rr >= 0 && rr < g.length && cc >= 0 && cc < (g[rr] || []).length) {
          const cell = g[rr][cc];
          if (cell && cell !== ctx.cell && !seen.has(cell)) {
            const txt = cell.innerText.replace(/[​\s]/g, "");
            if (txt && !cell.dataset.formula && !parseNum(txt)) break;
            push(cell);
          }
          rr += step[0]; cc += step[1];
        }
        return vals;
      }
      const v = ev(node, ctx);
      if (typeof v === "number") return [v];
      return [];
    }
    function num(v) { if (typeof v === "number") return v; if (v == null || v === "") return 0; const n = parseNum(v); if (n) return n.v; throw new FxError("#값"); }
    function ev(node, ctx) {
      switch (node.k) {
        case "num": return node.v;
        case "str": return node.v;
        case "ref": { const v = cellValue(at(node.r, node.c), ctx.units); return v == null ? 0 : v; }
        case "range": case "dir": { const l = listOf(node, ctx); return l.reduce((a, b) => a + b, 0); }
        case "neg": return -num(ev(node.a, ctx));
        case "pct": return num(ev(node.a, ctx)) / 100;
        case "bin": {
          const a = ev(node.a, ctx), b = ev(node.b, ctx);
          switch (node.op) {
            case "+": return num(a) + num(b);
            case "-": return num(a) - num(b);
            case "*": ctx.mixed = true; return num(a) * num(b);
            case "/": { ctx.mixed = true; const d = num(b); if (d === 0) throw new FxError("#0나눔"); return num(a) / d; }
            case "^": ctx.mixed = true; return num(a) ** num(b);
            case "=": return a == b ? 1 : 0; // eslint-disable-line eqeqeq
            case "<>": return a != b ? 1 : 0; // eslint-disable-line eqeqeq
            case "<": return num(a) < num(b) ? 1 : 0;
            case ">": return num(a) > num(b) ? 1 : 0;
            case "<=": return num(a) <= num(b) ? 1 : 0;
            case ">=": return num(a) >= num(b) ? 1 : 0;
          }
          throw new FxError("#오류");
        }
        case "fn": {
          const A = node.args;
          const all = () => A.flatMap((x) => listOf(x, ctx));
          switch (node.name) {
            case "SUM": return all().reduce((a, b) => a + b, 0);
            case "AVERAGE": { const l = all(); if (!l.length) throw new FxError("#0나눔"); return l.reduce((a, b) => a + b, 0) / l.length; }
            case "PRODUCT": { ctx.mixed = true; const l = all(); return l.length ? l.reduce((a, b) => a * b, 1) : 0; }
            case "MIN": { const l = all(); return l.length ? Math.min(...l) : 0; }
            case "MAX": { const l = all(); return l.length ? Math.max(...l) : 0; }
            case "COUNT": ctx.count = true; return all().length;
            case "ROUND": { const v = num(ev(A[0] ?? { k: "num", v: 0 }, ctx)), n = Math.round(num(A[1] ? ev(A[1], ctx) : 0)); const k = 10 ** n; return Math.round((v + Math.sign(v) * Number.EPSILON) * k) / k; }
            case "ABS": return Math.abs(num(ev(A[0], ctx)));
            case "INT": return Math.floor(num(ev(A[0], ctx)));
            case "MOD": { const d = num(ev(A[1], ctx)); if (d === 0) throw new FxError("#0나눔"); const v = num(ev(A[0], ctx)); return ((v % d) + d) % d; }
            case "SQRT": { const v = num(ev(A[0], ctx)); if (v < 0) throw new FxError("#값"); ctx.mixed = true; return Math.sqrt(v); }
            case "IF": { const c = ev(A[0], ctx); const ok = typeof c === "string" ? c !== "" : num(c) !== 0; return A[ok ? 1 : 2] ? ev(A[ok ? 1 : 2], ctx) : ok ? 1 : 0; }
          }
          throw new FxError("#이름");
        }
      }
      throw new FxError("#오류");
    }
    function evalCell(cell) {
      if (memo.has(cell)) return memo.get(cell);
      if (busy.has(cell)) return { err: "#순환" };
      busy.add(cell);
      let res;
      try {
        const pos = posOf(g, cell);
        if (!pos) throw new FxError("#참조");
        const ctx = { cell, pos, units: new Set(), mixed: false, count: false };
        const v = ev(parse(cell.dataset.formula), ctx);
        const unit = !ctx.count && !ctx.mixed && ctx.units.size === 1 ? [...ctx.units][0] : "";
        if (typeof v === "number" && !Number.isFinite(v)) throw new FxError("#값");
        res = { v, unit };
      } catch (e) {
        res = { err: e instanceof FxError ? e.code : "#오류" };
      }
      busy.delete(cell);
      memo.set(cell, res);
      return res;
    }
    return { evalCell, grid: g };
  }

  // ---------------------------------------------------------------- 보이기
  function fmtOf(cell) {
    const [sep, dec] = String(cell.dataset.fmt || "1,-1").split(",").map(Number);
    return { sep: sep !== 0, dec: Number.isFinite(dec) ? dec : -1 };
  }
  function show(res, f) {
    if (res.err) return res.err;
    if (typeof res.v === "string") return res.v;
    const v = res.v;
    const opts = f.dec >= 0 ? { minimumFractionDigits: f.dec, maximumFractionDigits: f.dec } : { maximumFractionDigits: Math.abs(v) < 1 && v !== 0 ? 4 : 2 };
    let s = v.toLocaleString("ko-KR", { ...opts, useGrouping: f.sep });
    if (res.unit === "%" || res.unit === "‰") s += res.unit;
    else if (res.unit) s += res.unit;
    return s;
  }

  // ---------------------------------------------------------------- 다시 계산
  const lastShown = new WeakMap();
  let pending = 0, running = false;
  function recalcAll() {
    clearTimeout(pending);
    running = true;
    try {
      const sel = window.getSelection();
      const caretCell = sel?.rangeCount ? (sel.getRangeAt(0).startContainer.nodeType === 1 ? sel.getRangeAt(0).startContainer : sel.getRangeAt(0).startContainer.parentElement)?.closest?.("td,th") : null;
      for (const table of new Set([...editor.querySelectorAll("[data-formula]")].map((c) => c.closest("table")).filter(Boolean))) {
        const calc = makeCalc(table);
        for (const cell of table.querySelectorAll("[data-formula]")) {
          if (cell.closest("table") !== table) continue;
          // 그 칸에서 지금 '='로 식을 고쳐 쓰는 중이면 건드리지 않는다
          if (cell === caretCell && /^\s*=/.test(cell.innerText)) continue;
          const res = calc.evalCell(cell);
          const txt = show(res, fmtOf(cell));
          cell.classList.toggle("fx-err", !!res.err);
          if (!cell.classList.length) cell.removeAttribute("class");
          if (cell.innerText.replace(/[​\n]/g, "").trim() !== txt) cell.textContent = txt;
          lastShown.set(cell, txt);
          cell.title = `${cell.dataset.formula}${res.err ? ` — ${ERR_TEXT[res.err] || "계산할 수 없어요"}` : ""}`;
        }
      }
    } finally { running = false; }
  }
  const ERR_TEXT = { "#순환": "계산식이 서로를 가리켜요(순환 참조)", "#참조": "없는 칸을 가리켜요", "#0나눔": "0으로 나눌 수 없어요", "#이름": "모르는 함수예요", "#값": "숫자가 아닌 값이 있어요", "#오류": "식을 읽을 수 없어요" };
  const later = () => { clearTimeout(pending); pending = setTimeout(recalcAll, 220); };
  editor.addEventListener("input", (e) => {
    if (running) return;
    // 계산식 칸을 직접 고쳐 쓰면(= 없이) 식을 떼어 낸다 — 스프레드시트처럼 값이 덮어쓰인다
    const sel = window.getSelection();
    const el = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
    const cell = (el?.nodeType === 1 ? el : el?.parentElement)?.closest?.("td,th");
    if (cell && cell.dataset.formula && !e.isComposing) {
      const t = cell.innerText.replace(/[​\n]/g, "").trim();
      if (!/^=/.test(t) && t !== lastShown.get(cell)) { delete cell.dataset.formula; delete cell.dataset.fmt; cell.removeAttribute("title"); cell.classList.remove("fx-err"); if (!cell.classList.length) cell.removeAttribute("class"); }
    }
    if (editor.querySelector("[data-formula]")) later();
  });
  new MutationObserver(() => { if (!running && editor.querySelector("[data-formula]")) later(); }).observe(editor, { childList: true, subtree: true });

  // 빈 칸에 '='로 시작하는 식을 쓰고 Enter → 계산식
  editor.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey) return;
    const sel = window.getSelection();
    const el = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
    const cell = (el?.nodeType === 1 ? el : el?.parentElement)?.closest?.("td,th");
    if (!cell || !editor.contains(cell)) return;
    const t = cell.innerText.replace(/[​\n]/g, "").trim();
    if (!/^=./.test(t)) return;
    e.preventDefault();
    setFormula(cell, t, { move: true });
  }, true);

  const locked = el => !el || !editor.contains(el) || MG.doc.settings.readOnly || !!el.closest(".locked,[contenteditable=false]");
  const protectedContent = cell => !!cell.querySelector("img,table,figure,hr,svg,canvas,.locked,.inline-note,.mg-eq,.mg-chart,.mg-shape,[data-bookmark],[data-field],[contenteditable=false]");
  function setFormula(cell, formula, { fmt = null, move = false, quiet = false } = {}) {
    if (locked(cell) || protectedContent(cell)) {
      if (!quiet) MG.toast("개체나 보호된 내용이 없는 편집 가능한 칸을 골라 주세요.", "warn");
      return false;
    }
    const f = String(formula).trim().replace(/^(?!=)/, "=");
    try { parse(f); } catch (err) { if (!quiet) MG.toast(`계산식을 읽을 수 없어요 — ${ERR_TEXT[err.code] || err.message}`, "warn"); return false; }
    MG.record();
    cell.dataset.formula = f;
    if (fmt) cell.dataset.fmt = fmt;
    cell.textContent = "";
    recalcAll();
    MG.commit();
    flash(cell);
    if (move) {
      // 아래 칸으로(없으면 그대로)
      const table = cell.closest("table"), g = grid(table), p = posOf(g, cell);
      const next = g[p.r + 1]?.[p.c];
      if (next) { const r = document.createRange(); r.selectNodeContents(next); r.collapse(false); MG.selectRange(r); }
    }
    return true;
  }
  // 반짝임은 Web Animations로만(문서·되돌리기 기록에 흔적을 남기지 않는다)
  const flash = (el) => {
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#0071e3";
    el.animate([{ boxShadow: `inset 0 0 0 2px ${accent}`, backgroundColor: `color-mix(in srgb, ${accent} 16%, transparent)` }, { boxShadow: "inset 0 0 0 2px transparent" }], { duration: 900, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  };

  // ---------------------------------------------------------------- 식 막대(계산식 칸에 커서가 있으면 위에 뜬다)
  const bar = document.createElement("div");
  bar.className = "fx-bar";
  bar.hidden = true;
  bar.innerHTML = `<span class="fx-name"></span><span class="fx-sign">fx</span><input class="fx-input" type="text" spellcheck="false" aria-label="계산식"><button type="button" class="fx-btn" data-fx="dialog" title="계산식 대화 상자">${icon("calc")}</button>`;
  document.body.append(bar);
  let barCell = null;
  function placeBar() {
    if (!barCell || !editor.contains(barCell)) { bar.hidden = true; return; }
    // 표 위에 띄워 칸을 가리지 않는다(위에 자리가 없으면 표 아래)
    const r = barCell.getBoundingClientRect(), c = MG.canvas.getBoundingClientRect();
    const tr = barCell.closest("table").getBoundingClientRect();
    if (r.bottom < c.top || r.top > c.bottom) { bar.hidden = true; return; }
    bar.hidden = false;
    const w = bar.offsetWidth;
    bar.style.left = `${Math.max(c.left + 8, Math.min(r.left, c.right - w - 8))}px`;
    let y = tr.top - bar.offsetHeight - 10;
    if (y < c.top + 4) y = tr.bottom + 10;
    if (y + bar.offsetHeight > c.bottom - 4) y = r.top - bar.offsetHeight - 8;
    bar.style.top = `${y}px`;
  }
  function openBar(cell) {
    barCell = cell;
    const g = grid(cell.closest("table")), p = posOf(g, cell);
    bar.querySelector(".fx-name").textContent = p ? refName(p.r, p.c) : "";
    const inp = bar.querySelector(".fx-input");
    if (document.activeElement !== inp) inp.value = cell.dataset.formula;
    placeBar();
  }
  document.addEventListener("selectionchange", () => {
    if (bar.contains(document.activeElement)) return;
    const sel = window.getSelection();
    const el = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
    const cell = (el?.nodeType === 1 ? el : el?.parentElement)?.closest?.("td,th");
    if (cell && editor.contains(cell) && cell.dataset.formula) openBar(cell);
    else { barCell = null; bar.hidden = true; }
  });
  bar.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); const cell = barCell; if (cell && setFormula(cell, e.target.value)) { const r = document.createRange(); r.selectNodeContents(cell); r.collapse(false); MG.selectRange(r); } }
    else if (e.key === "Escape") { e.preventDefault(); e.target.value = barCell?.dataset.formula || ""; editor.focus(); MG.restoreRange(); }
  });
  bar.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  bar.addEventListener("click", (e) => { if (e.target.closest("[data-fx=dialog]") && barCell) dialog(barCell); });
  MG.canvas.addEventListener("scroll", placeBar, { passive: true });
  window.addEventListener("resize", placeBar);

  // ---------------------------------------------------------------- 계산식 대화 상자(한글의 계산식 창)
  function caretCell() {
    const r = MG.activeRange() || MG.ui.lastRange;
    const el = r ? (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement) : null;
    const cell = el?.closest?.("td,th");
    return cell && editor.contains(cell) ? cell : null;
  }
  function dialog(target = caretCell()) {
    if (target && locked(target)) return;
    if (!target) { MG.toast("결과를 넣을 칸에 커서를 두세요.", "warn"); return; }
    const table = target.closest("table"), g = grid(table), p = posOf(g, target);
    const cols = Math.max(...g.map((r) => r.length));
    const f = fmtOf(target);
    const guess = target.dataset.formula || (p.r > 0 && parseNum(g[p.r - 1]?.[p.c]?.innerText) ? "=SUM(above)" : p.c > 0 && parseNum(g[p.r]?.[p.c - 1]?.innerText) ? "=SUM(left)" : "=SUM(above)");
    const pick = g.map((row, r) => `<tr><th>${r + 1}</th>${Array.from({ length: cols }, (_, c) => {
      const cell = row[c];
      const first = cell && posOf(g, cell);
      if (!cell || first.r !== r || first.c !== c) return `<td class="fx-skip"></td>`;
      const v = cell.innerText.replace(/\s+/g, " ").trim().slice(0, 12);
      return `<td><button type="button" class="fx-cell${cell === target ? " me" : ""}${parseNum(v) ? " num" : ""}" data-ref="${refName(r, c)}" title="${refName(r, c)}">${esc(v) || "&nbsp;"}</button></td>`;
    }).join("")}</tr>`).join("");
    MG.openSheet({
      wide: true,
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("calc")}</div><h2>계산식 — ${refName(p.r, p.c)} 칸</h2><p class="lead">칸 이름(A1)·범위(A1:B3)·방향(left·right·above·below)과 함수로 계산해요. 칸을 누르면 식에 들어가요(Shift를 누르고 누르면 범위).</p></div>
        <label class="field"><span>계산식</span><input class="input fx-src" name="f" value="${esc(guess)}" spellcheck="false" autocomplete="off"></label>
        <p class="fx-preview" aria-live="polite"></p>
        <div class="fx-row">
          <label class="field"><span>함수</span><select class="input" name="fn">${Object.entries(FN).map(([k, v]) => `<option value="${k}">${k} · ${esc(v.ko)} — ${esc(v.d)}</option>`).join("")}</select></label>
          <div class="field"><span>방향 넣기</span><div class="seg-mini grow">${[["left", "왼쪽"], ["above", "위"], ["right", "오른쪽"], ["below", "아래"]].map(([k, l]) => `<button type="button" data-dir="${k}">${l}</button>`).join("")}</div></div>
          <button type="button" class="btn fx-add">함수 넣기</button>
        </div>
        <div class="fx-pick-wrap"><table class="fx-pick"><thead><tr><th></th>${Array.from({ length: cols }, (_, c) => `<th>${colName(c)}</th>`).join("")}</tr></thead><tbody>${pick}</tbody></table></div>
        <div class="fx-row">
          <label class="field"><span>결과 형식</span><select class="input" name="dec">${[[-1, "자동(소수 둘째 자리까지)"], [0, "정수"], [1, "소수 첫째 자리"], [2, "소수 둘째 자리"], [3, "소수 셋째 자리"], [4, "소수 넷째 자리"]].map(([v, l]) => `<option value="${v}"${f.dec === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
          <label class="check fx-sep"><input type="checkbox" name="sep"${f.sep ? " checked" : ""}><span>세 자리마다 자리점 넣기</span></label>
        </div></div>
        <div class="sheet-foot">${target.dataset.formula ? '<button type="button" class="btn danger left" data-fx="clear">계산식 떼기</button>' : ""}<button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">넣기</button></div>`,
      onOpen: (form) => {
        const src = form.querySelector(".fx-src");
        let anchor = null;
        const insert = (text) => {
          const s = src.selectionStart ?? src.value.length, e = src.selectionEnd ?? s;
          src.value = src.value.slice(0, s) + text + src.value.slice(e);
          src.focus(); src.setSelectionRange(s + text.length, s + text.length);
          preview();
        };
        const preview = () => {
          const out = form.querySelector(".fx-preview");
          try {
            parse(src.value);
            const old = target.dataset.formula;
            target.dataset.formula = src.value.trim().replace(/^(?!=)/, "=");
            const res = makeCalc(table).evalCell(target);
            if (old) target.dataset.formula = old; else delete target.dataset.formula;
            const fm = { sep: form.querySelector("[name=sep]").checked, dec: Number(form.querySelector("[name=dec]").value) };
            out.textContent = res.err ? `${res.err} · ${ERR_TEXT[res.err] || ""}` : `= ${show(res, fm)}`;
            out.classList.toggle("bad", !!res.err);
          } catch (err) { out.textContent = `${err.code || "#오류"} · ${ERR_TEXT[err.code] || "식을 읽을 수 없어요"}`; out.classList.add("bad"); }
        };
        src.addEventListener("input", preview);
        form.addEventListener("change", preview);
        form.querySelectorAll(".fx-cell").forEach((b) => (b.onclick = (ev) => {
          if (ev.shiftKey && anchor) {
            // 마지막에 넣은 칸 이름을 범위로 바꾼다
            const re = new RegExp(`${anchor}$`);
            const s = src.selectionStart ?? src.value.length;
            const before = src.value.slice(0, s);
            if (re.test(before)) { src.value = before.replace(re, `${anchor}:${b.dataset.ref}`) + src.value.slice(s); src.focus(); preview(); anchor = null; return; }
          }
          anchor = b.dataset.ref;
          insert(b.dataset.ref);
        }));
        form.querySelectorAll("[data-dir]").forEach((b) => (b.onclick = () => insert(b.dataset.dir)));
        form.querySelector(".fx-add").onclick = () => {
          const fn = form.querySelector("[name=fn]").value;
          const hint = { ROUND: "(,0)", MOD: "(,2)", IF: '(>0,"","")' }[fn] || "()";
          if (!/^\s*=?\s*$/.test(src.value) && !/[+\-*/^(,=<>]\s*$/.test(src.value.slice(0, src.selectionStart ?? 0))) { insert(`+${fn}${hint}`); }
          else { if (!src.value.trim()) src.value = "="; insert(`${fn}${hint}`); }
          const pos = src.value.lastIndexOf(fn) + fn.length + 1;
          src.setSelectionRange(pos, pos);
        };
        const clear = form.querySelector("[data-fx=clear]");
        if (clear) clear.onclick = () => { MG.record(); delete target.dataset.formula; delete target.dataset.fmt; target.removeAttribute("title"); target.classList.remove("fx-err"); if (!target.classList.length) target.removeAttribute("class"); MG.commit(); MG.closeSheet(); };
        setTimeout(() => { src.focus(); src.setSelectionRange(src.value.length, src.value.length); preview(); }, 30);
      },
      onSubmit: (data) => {
        const fstr = String(data.get("f") || "").trim();
        try { parse(fstr); } catch (err) { throw new Error(`${ERR_TEXT[err.code] || "식을 읽을 수 없어요"}`); }
        const fmt = `${data.has("sep") ? 1 : 0},${Number(data.get("dec"))}`;
        setFormula(target, fstr, { fmt: fmt === "1,-1" ? null : fmt });
        if (fmt === "1,-1") { delete target.dataset.fmt; recalcAll(); }
        MG.toast(`${refName(p.r, p.c)} 칸에 계산식을 넣었어요 — ${target.dataset.formula}`);
      },
    });
  }

  // ---------------------------------------------------------------- 블록 계산식(고른 칸들의 합계·평균·곱을 아래나 오른쪽 칸에)
  function blockCells() {
    const r = MG.activeRange() || MG.ui.lastRange;
    const cell = caretCell();
    const table = cell?.closest("table") || (r && (r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement)?.closest?.("table"));
    if (!table || !editor.contains(table)) return null;
    const picked = window.MGObjects?.selectedCells(table);
    if (picked?.length) return { table, cells: picked, cell, explicit: true };
    // 표 안의 선택은 문서 순서(줄 우선)로 칸을 훑으므로, 시작 칸과 끝 칸이 이루는 네모만 블록으로 본다
    const cellOf = (n) => (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.("td,th");
    const a = r && !r.collapsed ? cellOf(r.startContainer) : null, b = r && !r.collapsed ? cellOf(r.endContainer) : null;
    if (!a || !b || a === b || a.closest("table") !== table || b.closest("table") !== table) return { table, cells: null, cell };
    const g = grid(table), pa = posOf(g, a), pb = posOf(g, b);
    const cells = new Set();
    for (let rr = Math.min(pa.r, pb.r); rr <= Math.max(pa.r, pb.r); rr++) for (let cc = Math.min(pa.c, pb.c); cc <= Math.max(pa.c, pb.c); cc++) if (g[rr]?.[cc]) cells.add(g[rr][cc]);
    return { table, cells: cells.size > 1 ? [...cells] : null, cell };
  }
  function block(kind) {
    const got = blockCells();
    if (!got) { MG.toast("표 안에서 계산할 칸들을 끌어 고르세요.", "warn"); return; }
    const { table } = got;
    if (locked(table)) return;
    let g = grid(table);
    let cells = got.cells;
    if (got.explicit && cells.length < 2) { MG.toast("계산할 칸을 두 개 이상 골라 주세요.", "warn"); return; }
    if (!cells) {
      // 고른 칸이 없으면 커서가 있는 줄(또는 열)의 숫자 칸을 블록으로 본다
      const p = got.cell && posOf(g, got.cell);
      if (!p) { MG.toast("표 안에서 계산할 칸들을 끌어 고르세요.", "warn"); return; }
      cells = g[p.r].filter((c) => c && parseNum(c.innerText));
      if (cells.length < 2) { MG.toast("계산할 칸을 둘 이상 끌어 고르세요.", "warn"); return; }
    }
    const ps = cells.map((c) => posOf(g, c)).filter(Boolean);
    let r0 = Math.min(...ps.map((x) => x.r)), r1 = Math.max(...ps.map((x) => x.r)), c0 = Math.min(...ps.map((x) => x.c)), c1 = Math.max(...ps.map((x) => x.c));
    if (got.explicit) {
      const picked = new Set(cells);
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          if (!picked.has(g[row]?.[col])) { MG.toast("계산할 칸을 사각형으로 골라 주세요.", "warn"); return; }
        }
      }
    }
    const FN_OF = { sum: "SUM", avg: "AVERAGE", product: "PRODUCT" };
    const fn = FN_OF[kind];
    const empty = c => c && !c.dataset.formula && !protectedContent(c) && !c.textContent.replace(/[​\s]/g, "");
    const width = c1 - c0 + 1, height = r1 - r0 + 1;
    const rowAt = r => Array.from({length:width}, (_, i) => g[r]?.[c0 + i]);
    const colAt = c => Array.from({length:height}, (_, i) => g[r0 + i]?.[c]);
    const bottom = r1 > r0 && rowAt(r1).every(empty);
    const right = !bottom && c1 > c0 && colAt(c1).every(empty);
    const vertical = bottom || (!right && (height > 1 || width === 1));
    const output = vertical ? rowAt(bottom ? r1 : r1 + 1) : colAt(right ? c1 : c1 + 1);
    const needsNew = vertical ? !g[bottom ? r1 : r1 + 1] : !right && !g[r0][c1 + 1];
    // 쓰기 전에 모든 대상부터 확인한다. 한 칸이라도 덮어쓸 수 없으면 표 전체를 보존한다.
    if (cells.some(c => locked(c)) || (!needsNew && output.some(c => locked(c) || !empty(c)))) {
      MG.toast("계산 결과를 넣을 칸에 내용이 있거나 잠겨 있어요. 빈 칸을 확보한 뒤 다시 계산해 주세요.", "warn"); return;
    }
    if ((!needsNew && output.some(c => c.colSpan !== 1 || c.rowSpan !== 1)) ||
        needsNew && (g.some(row => row.length !== g[0].length) || [...table.rows].some(row => [...row.cells].some(c => !c.rowSpan)))) {
      MG.toast("결과를 넣을 곳에 병합되지 않은 빈 칸이 필요해요.", "warn"); return;
    }
    MG.record();
    const put = (cell, f) => { if (!cell) return; cell.dataset.formula = f; cell.textContent = ""; };
    const targets = [];
    if (bottom) {
      // 블록 맨 아래 줄이 비었으면 그 줄에 열마다(한글처럼)
      for (let c = c0; c <= c1; c++) { put(g[r1][c], `=${fn}(${refName(r0, c)}:${refName(r1 - 1, c)})`); targets.push(g[r1][c]); }
    } else if (right) {
      for (let r = r0; r <= r1; r++) { put(g[r][c1], `=${fn}(${refName(r, c0)}:${refName(r, c1 - 1)})`); targets.push(g[r][c1]); }
    } else if (r1 > r0 || c1 === c0) {
      // 여러 줄이면 바로 아래 줄에 열마다. 아래 줄이 없으면 한 줄 더한다
      if (!g[r1 + 1]) {
        const tr = table.rows[table.rows.length - 1];
        const nr = document.createElement("tr");
        for (const _ of g[r1]) nr.insertCell().innerHTML = "<br>";
        tr.after(nr);
        g = grid(table);
      }
      for (let c = c0; c <= c1; c++) { const t = g[r1 + 1]?.[c]; put(t, `=${fn}(${refName(r0, c)}:${refName(r1, c)})`); targets.push(t); }
    } else {
      // 한 줄이면 오른쪽 칸에. 없으면 열을 더한다
      if (g[r0][c1 + 1] === undefined) {
        for (const tr of table.rows) { const last = tr.cells[tr.cells.length - 1]; const td = document.createElement(last?.tagName === "TH" ? "th" : "td"); td.innerHTML = "<br>"; tr.append(td); }
        g = grid(table);
      }
      put(g[r0][c1 + 1], `=${fn}(${refName(r0, c0)}:${refName(r0, c1)})`);
      targets.push(g[r0][c1 + 1]);
    }
    recalcAll();
    MG.commit();
    targets.filter(Boolean).forEach(flash);
    MG.toast(`블록 ${{ sum: "합계", avg: "평균", product: "곱" }[kind]}를 ${targets.length}칸에 넣었어요(고친 값은 저절로 다시 계산돼요).`);
  }
  // 쉬운 계산식: 커서 칸에 가로·세로 합계·평균
  function quick(fn, dir) {
    const cell = caretCell();
    if (!cell) { MG.toast("결과를 넣을 칸에 커서를 두세요.", "warn"); return; }
    setFormula(cell, `=${fn}(${dir})`);
  }

  // ---------------------------------------------------------------- 도구 줄
  function menu(a) {
    MG.showMenu(a, [
      { label: "계산식…", icon: "calc", run: () => dialog() },
      "-",
      { label: "블록 합계", run: () => block("sum") }, { label: "블록 평균", run: () => block("avg") }, { label: "블록 곱", run: () => block("product") },
      "-",
      { label: "가로 합계(왼쪽 칸들)", run: () => quick("SUM", "left") }, { label: "세로 합계(위 칸들)", run: () => quick("SUM", "above") },
      { label: "가로 평균(왼쪽 칸들)", run: () => quick("AVERAGE", "left") }, { label: "세로 평균(위 칸들)", run: () => quick("AVERAGE", "above") },
      "-",
      { label: "계산식 모두 다시 계산", icon: "refresh", run: () => { recalcAll(); MG.toast("표 계산식을 모두 다시 계산했어요."); } },
    ], { title: "표 계산식" });
  }
  document.addEventListener("mg:ready", () => {
    const R = window.MGRibbon;
    if (R) {
      for (const tab of ["table", "tools"]) {
        const tools = R.TABS[tab]?.tools || [];
        const t = tools.find((x) => x && x.id === "calc");
        if (t) { t.run = (a) => menu(a); t.more = true; }
      }
      R.render();
    }
    recalcAll();
  });

  window.MGFormula = { parse, parseNum, recalcAll, shiftReferences, setFormula, dialog, block, quick, menu, grid, refName, colName, evalIn: (cell) => makeCalc(cell.closest("table")).evalCell(cell) };
})();
