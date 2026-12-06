// AI 양식 채우기: AI가 문서 구조(표의 어느 칸이 이름표이고 어느 칸이 빈 답칸인지)를 보고 알맞은 칸에 넣는다.
// - 구조 보기: 표마다 칸 id(t표r줄c칸, 합친 칸은 왼쪽 위 자리), 칸 글, 종류(이름표·빈 칸·서식 칸·체크 칸)와 이웃 이름표,
//   표 밖 문단의 빈 자리("년 월 일", "(서명)", "기관명 :")를 짧은 글로 만들어 AI에 보낸다(글자 내용만, 다른 것은 안 보낸다).
// - AI는 {fills:[{cell,value}], checks:[{cell,option}], notes} JSON으로 답하고, 미리 보기에서 고친 뒤 그 칸에만 넣는다(되돌리기 한 번).
// - 커서가 표 칸 안이면 '문서에 넣기'의 짧은 답은 그 칸에, 마크다운 표 답은 지금 표의 칸을 차례로 채운다.
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, esc, icon, host } = MG;

  const CHECK_RE = /[□☐]/;
  const PLACE_RE = /^[\s_.·…\-–—()（）:：]*$/;
  const DATE_RE = /(^|\s)년\s+월\s+일|\.\s+\.\s+\.|\d{0,4}\s*년\s{2,}월\s{2,}일/;
  const SIGN_RE = /\((서명|인|직인|날인|서명 또는 인)\)|\(직인 또는 서명\)/;
  const UNIT_RE = /^[\s_]*(원|일|시간|명|개월|년|세|%|주\s*_?\s*일\s*근무|주\s*_?\s*시간\s*근로|\(\s*(?:인|서명|직인)\s*\))[\s_]*$/;

  // ---------------------------------------------------------------- 표 배치(합친 칸 포함)
  function layout(table) {
    const grid = [];
    const cells = [];
    [...table.rows].forEach((tr, r) => {
      grid[r] = grid[r] || [];
      let c = 0;
      for (const td of tr.cells) {
        while (grid[r][c]) c++;
        const rs = Math.max(1, td.rowSpan || 1), cs = Math.max(1, td.colSpan || 1);
        cells.push({ el: td, r, c, rs, cs });
        for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) { grid[r + i] = grid[r + i] || []; grid[r + i][c + j] = td; }
        c += cs;
      }
    });
    return { grid, cells };
  }
  const textOf = (el) => (el.innerText || el.textContent || "").replace(/​/g, "").replace(/\s+/g, " ").trim();
  // 칸 안에 표가 또 있으면 그 표 글은 빼고 칸 자기 글만 본다
  const ownText = (el) => { if (!el.querySelector("table")) return textOf(el); const c = el.cloneNode(true); c.querySelectorAll("table").forEach((t) => t.remove()); return (c.textContent || "").replace(/​/g, "").replace(/\s+/g, " ").trim(); };
  // '주 일 근무 주 시간 근로', '. . .~ . . .', '일(또는 시간)'처럼 빈자리가 든 틀
  const TEMPLATE_RE = /주\s+_?\s*일\s+근무|주\s+_?\s*시간\s+근로|일\s*\(또는\s*시간\)|^\s*\.\s+\.\s+\.|_{2,}/;
  const shortLabel = (t) => t && t.length <= 24 && !CHECK_RE.test(t) && !PLACE_RE.test(t) && !DATE_RE.test(t);

  // ---------------------------------------------------------------- 문서 구조 읽기
  function scan() {
    const map = new Map();
    const kindOfCell = new Map();
    const lines = [];
    const tables = [...editor.querySelectorAll("table")].filter((t) => !t.closest(".mg-ai-draft, .mg-ai-imgwait, .mg-chart"));
    tables.forEach((table, ti) => {
      const { grid, cells } = layout(table);
      lines.push(`[표 ${ti + 1}] ${grid.length}줄 × ${Math.max(0, ...grid.map((r) => r.length))}칸`);
      // 1차: 글 모양으로 나누기
      for (const cell of cells) {
        const nested = !!cell.el.querySelector("table");
        const text = ownText(cell.el);
        cell.text = text;
        if (nested && text.length > 24) cell.kind = "text"; // 표를 품은 큰 칸은 안의 문단 자리로 따로 본다
        else if (CHECK_RE.test(text) && text.length <= 160) cell.kind = "check";
        else if (!text || PLACE_RE.test(text)) cell.kind = nested ? "label" : "empty";
        else if (DATE_RE.test(text) || UNIT_RE.test(text) || TEMPLATE_RE.test(text)) cell.kind = "template";
        else if (!shortLabel(text)) cell.kind = "text";
        else cell.kind = "label";
        // 아주 좁거나 낮은 빈 칸은 양식의 틈(꾸밈 칸)이다 — 채우지 않는다(약 10mm·4mm보다 작으면)
        if (cell.kind === "empty") {
          const z = (MG.ui?.zoom || 100) / 100;
          const b = cell.el.getBoundingClientRect();
          if (b.width / z < 38 || b.height / z < 18) cell.kind = "gap";
        }
        kindOfCell.set(cell.el, cell.kind);
      }
      // 2차: 빈 칸·서식 칸이 있는 '답 칸 줄(세로)'에서, 왼쪽이 이름표인 짧은 글은 이미 채운 답으로 본다(예: 대표자명 | 김대표)
      const answerCols = new Set(cells.filter((x) => (x.kind === "empty" || x.kind === "template") && x.cs === 1).map((x) => x.c));
      for (const cell of cells) {
        if (cell.kind !== "label" || !answerCols.has(cell.c) || cell.c === 0) continue;
        const left = grid[cell.r]?.[cell.c - 1];
        const lc = left && cells.find((x) => x.el === left);
        if (lc && lc.kind === "label") cell.kind = "text";
      }
      for (const cell of cells) {
        const id = `t${ti}r${cell.r}c${cell.c}`;
        const text = cell.text;
        const kind = cell.kind;
        if (kind === "gap") continue;
        // 빈 칸의 이름표: 왼쪽 → 위쪽으로 가장 가까운 이름표 칸
        let label = "";
        if (kind !== "label") {
          for (let c = cell.c - 1; c >= 0 && !label; c--) { const n = grid[cell.r]?.[c]; if (n && n !== cell.el) { const t = textOf(n); if (shortLabel(t)) label = t; } }
          for (let r = cell.r - 1; r >= 0 && !label; r--) { const n = grid[r]?.[cell.c]; if (n && n !== cell.el) { const t = textOf(n); if (shortLabel(t)) label = t; } }
        }
        const options = kind === "check" ? text.split(CHECK_RE).map((s) => s.replace(/[,，(（].*$/, "").trim()).filter(Boolean) : [];
        // ‘※접수·※처리·※결재’처럼 기관이 적는 줄(같은 줄 왼쪽이나 위 이름표가 ※로 시작)
        const office = /^※/.test(label) || /^※/.test(text) || (grid[cell.r] || []).slice(0, cell.c).some((n) => n && /^※/.test(ownText(n)));
        map.set(id, { id, el: cell.el, text, kind, label, options, office });
        const name = { label: "이름표", empty: "빈 칸", template: "서식 칸", check: "체크 칸", text: "글 칸" }[kind];
        lines.push(`${id} | ${name}${label ? ` ← ${label}` : ""}${office && kind !== "label" ? " (기관 기재란)" : ""} | "${text.slice(0, 80)}"${options.length ? ` | 고를 것: ${options.join(", ")}` : ""}`);
      }
    });
    // 표 밖 문단의 빈 자리
    let pi = 0;
    for (const p of editor.querySelectorAll("p, div.text-box, li")) {
      if (p.closest(".mg-ai-draft, .mg-chart, .mg-shape") || p.querySelector("table")) continue;
      // 표 안 문단은 그 칸이 긴 글 칸(확인란 같은 큰 칸)일 때만 문단 자리로 본다
      const inCell = p.closest("td,th");
      if (inCell && kindOfCell.get(inCell) !== "text") continue;
      const text = textOf(p);
      if (!text) continue;
      const kind = DATE_RE.test(text) ? "date" : SIGN_RE.test(text) ? "sign" : /[:：]\s*$/.test(text) && text.length <= 40 ? "after" : CHECK_RE.test(text) ? "check" : null;
      if (!kind) continue;
      const id = `p${pi++}`;
      map.set(id, { id, el: p, text, kind: kind === "check" ? "check" : "para", para: kind, label: text.replace(/[:：]\s*$/, ""), options: kind === "check" ? text.split(CHECK_RE).map((s) => s.trim()).filter(Boolean) : [] });
      lines.push(`${id} | 문단 자리(${{ date: "날짜", sign: "서명", after: "뒤에 적기", check: "체크" }[kind]}) | "${text.slice(0, 80)}"`);
    }
    return { map, text: lines.join("\n"), answerable: [...map.values()].filter((x) => x.kind !== "label" && x.kind !== "text").length };
  }
  function isForm() {
    const s = scan();
    return s.answerable >= 3 && editor.querySelector("table") != null;
  }

  // ---------------------------------------------------------------- AI에게 묻기
  function parseJSON(text) {
    const s = String(text || "").replace(/^```(?:json)?\s*|\s*```$/g, "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b <= a) throw new Error("AI가 채울 값을 알아볼 수 있는 모양으로 주지 않았어요.");
    return JSON.parse(s.slice(a, b + 1));
  }
  async function askFill(request) {
    if (!MG.ai.status?.ready) { await MG.loadAIStatus(); if (!MG.ai.status?.ready) { MG.openAISetup(); return null; } }
    const s = scan();
    if (!s.answerable) { MG.toast("이 문서에서 채울 칸을 찾지 못했어요.", "warn"); return null; }
    const wait = MG.toast;
    wait("AI가 양식을 읽고 채울 값을 고르는 중이에요…");
    document.body.classList.add("mg-filling");
    try {
      let out = "";
      const id = `fill${Date.now()}`;
      const res = await host.ai.ask(id, { action: "fill", prompt: request, context: s.text, scope: "document", title: MG.doc.title, history: [], provider: window.MGTeam?.providerFor?.("text") || undefined }, (piece) => { out += piece; });
      if (!res?.ok) throw new Error(res?.error || "AI가 답하지 않았어요.");
      const data = parseJSON(res.text || out);
      return { scan: s, data };
    } finally { document.body.classList.remove("mg-filling"); }
  }

  // ---------------------------------------------------------------- 미리 보기 → 넣기
  function preview({ scan: s, data }) {
    const rows = [];
    for (const f of Array.isArray(data.fills) ? data.fills : []) {
      const c = s.map.get(String(f.cell || ""));
      const value = String(f.value ?? "").trim();
      if (!c || !value || c.kind === "label") continue;
      const filled = c.kind === "text" || (c.kind === "template" ? false : !!c.text && c.kind !== "empty" && c.kind !== "para");
      rows.push({ type: "fill", c, value, on: !filled, warn: filled ? `이미 글이 있어요: “${c.text.slice(0, 30)}”` : "" });
    }
    for (const k of Array.isArray(data.checks) ? data.checks : []) {
      const c = s.map.get(String(k.cell || ""));
      const opt = String(k.option || "").trim();
      if (!c || c.kind !== "check" || !opt) continue;
      rows.push({ type: "check", c, value: opt, on: true, warn: "" });
    }
    if (!rows.length) { MG.toast(data.notes ? `채울 값을 찾지 못했어요 — ${data.notes}` : "채울 값을 찾지 못했어요.", "warn"); return; }
    const name = (c) => c.label || (c.kind === "para" ? c.text.slice(0, 18) : c.id);
    MG.openSheet({
      wide: true,
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph ai">${icon("tableAI")}</div><h2>양식 채우기 미리 보기</h2><p class="lead">AI가 문서의 칸을 읽고 고른 값이에요. 고치거나 빼고 넣으세요. 이미 글이 있는 칸은 골라야 덮어써요.</p></div>
        <div class="fill-list">${rows.map((r, i) => `<label class="fill-row${r.warn ? " warn" : ""}" data-i="${i}"><input type="checkbox" class="fill-on"${r.on ? " checked" : ""}><span class="fill-name"><b>${esc(name(r.c))}</b><small>${r.type === "check" ? "체크" : r.c.kind === "para" ? "문단 자리" : r.c.kind === "template" ? "서식 칸" : "빈 칸"} · ${esc(r.c.id)}</small></span>${r.type === "check" ? `<span class="fill-check">☑ ${esc(r.value)}</span>` : `<input class="input fill-val" value="${esc(r.value)}" spellcheck="false">`}${r.warn ? `<small class="fill-warn">${esc(r.warn)}</small>` : ""}</label>`).join("")}</div>
        ${data.notes ? `<p class="fill-notes">${icon("info")}<span>${esc(String(data.notes))}</span></p>` : ""}</div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${icon("check")} 칸에 넣기</button></div>`,
      onOpen: (f) => {
        f.querySelectorAll(".fill-row").forEach((row) => row.addEventListener("mouseenter", () => flashCell(rows[Number(row.dataset.i)].c.el)));
      },
      onSubmit: () => {
        const f = document.getElementById("sheet-form");
        const picked = [...f.querySelectorAll(".fill-row")].map((row) => {
          const r = rows[Number(row.dataset.i)];
          return { ...r, on: row.querySelector(".fill-on").checked, value: row.querySelector(".fill-val")?.value.trim() ?? r.value };
        }).filter((r) => r.on && r.value);
        setTimeout(() => apply(picked), 180);
      },
    });
  }
  function flashCell(el) {
    if (!el) return;
    el.classList.remove("mg-fill-peek"); void el.offsetWidth; el.classList.add("mg-fill-peek");
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    setTimeout(() => { el.classList.remove("mg-fill-peek"); if (!el.className) el.removeAttribute("class"); }, 900);
  }
  // 칸의 서식은 두고 글만 바꾼다: 칸 안 첫 글자 덩어리(문단·span)를 찾아 그 안에 넣는다
  function deepest(el) {
    let n = el;
    while (n.firstElementChild && n.children.length === 1 && !/^(BR|IMG|TABLE)$/.test(n.firstElementChild.tagName)) n = n.firstElementChild;
    return n;
  }
  function spanOf(text, k) {
    const s = document.createElement("span");
    s.className = "mg-fill-in";
    s.style.setProperty("--i", String(k));
    s.textContent = text;
    return s;
  }
  function putInCell(cell, value, k) {
    const host2 = deepest(cell.el);
    if (cell.kind === "template" || cell.kind === "para") {
      // "   년   월   일" 같은 틀은 값으로 바꾸고, "주 _일 근무"처럼 틀 안의 빈자리는 값 전체로 바꾼다
      if (cell.para === "after") { host2.append(" ", spanOf(value, k)); return; }
      if (cell.para === "sign") { const t = host2.textContent; const m = SIGN_RE.exec(t); if (m) { host2.textContent = t.slice(0, m.index).replace(/\s+$/, " "); host2.append(spanOf(value, k), " " + m[0]); return; } }
      const lines = value.split(/\n/);
      host2.textContent = "";
      lines.forEach((ln, i) => { if (i) host2.append(document.createElement("br")); host2.append(spanOf(ln, k)); });
      return;
    }
    host2.textContent = "";
    value.split(/\n/).forEach((ln, i) => { if (i) host2.append(document.createElement("br")); host2.append(spanOf(ln, k)); });
  }
  function tick(cell, option) {
    // 고를 것 바로 앞의 □/☐를 ☑로 바꾼다
    const walker = document.createTreeWalker(cell.el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    const full = nodes.map((n) => n.data).join("");
    const at = full.indexOf(option);
    if (at < 0) return false;
    const box = Math.max(full.lastIndexOf("□", at), full.lastIndexOf("☐", at));
    if (box < 0) return false;
    let pos = 0;
    for (const n of nodes) {
      if (box >= pos && box < pos + n.data.length) { n.data = n.data.slice(0, box - pos) + "☑" + n.data.slice(box - pos + 1); return true; }
      pos += n.data.length;
    }
    return false;
  }
  function apply(rows) {
    if (!rows.length) return;
    MG.record();
    let k = 0, n = 0;
    for (const r of rows) {
      if (!editor.contains(r.c.el)) continue;
      if (r.type === "check") { if (tick(r.c, r.value)) { r.c.el.classList.add("mg-fill-glow"); n++; } }
      else { putInCell(r.c, r.value, k++); r.c.el.classList.add("mg-fill-glow"); n++; }
    }
    MG.commit();
    editor.querySelector(".mg-fill-in, .mg-fill-glow")?.scrollIntoView({ block: "center", behavior: "smooth" });
    setTimeout(() => {
      editor.querySelectorAll(".mg-fill-in").forEach((s) => s.replaceWith(...s.childNodes));
      editor.querySelectorAll(".mg-fill-glow").forEach((c) => { c.classList.remove("mg-fill-glow"); if (!c.className) c.removeAttribute("class"); });
      editor.normalize();
      MG.settle?.();
    }, 2400);
    MG.toast(`${n}칸을 채웠어요. 되돌리려면 Ctrl+Z.`);
  }

  // ---------------------------------------------------------------- 들머리
  async function fillWith(request) {
    const got = await askFill(request || "이 양식의 빈 칸을 문서에 이미 있는 정보로 채워 주세요.");
    if (got) preview(got);
  }
  // 퀵 작업 '이 문서 양식 채우기': 무엇으로 채울지 묻고
  function quickFill() {
    const s = scan();
    if (!s.answerable) { MG.toast("이 문서에서 채울 칸을 찾지 못했어요.", "warn"); return; }
    MG.simpleSheet({
      glyph: "tableAI", title: "이 문서 양식 채우기", ok: "AI에게 맡기기",
      lead: `빈 칸 ${s.answerable}곳을 찾았어요. 채울 내용을 적으면 AI가 알맞은 칸에 나눠 넣어요(넣기 전에 미리 보여 드려요).`,
      body: `<label class="field"><span>채울 내용</span><textarea class="textarea" name="q" rows="5" autofocus placeholder="예: 성명 홍길동, 생년월일 1990.3.5, 주소 서울시 마포구…, 기관명 ○○상사, 2025.3.1~2025.10.31 주 5일 40시간 근무, 월평균 230만 원, 고용보험 가입"></textarea></label>`,
      onSubmit: (d) => { const q = String(d.get("q") || "").trim(); setTimeout(() => fillWith(q ? `다음 정보로 양식을 채워 주세요:\n${q}` : ""), 200); },
    });
  }
  // AI 답의 '양식 칸에 채우기': 그 답을 정보로 삼아 채운다
  function fillFrom(answer) { return fillWith(`다음 내용을 바탕으로 양식의 알맞은 칸을 채워 주세요:\n${answer}`); }

  // '문서에 넣기': 커서가 표 칸 안이면 그 칸에(짧은 답), 표 답이면 지금 표의 칸을 차례로 채운다. 처리했으면 true
  function insertAnswer(text) {
    const r = MG.activeRange() || MG.ui.lastRange;
    const node = r && editor.contains(r.startContainer) ? (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement) : null;
    const cell = node?.closest?.("td,th");
    if (!cell || !editor.contains(cell)) return false;
    const md = String(text || "").trim();
    if (window.MGAI?.hasTable(md)) return fillTableFrom(cell, md);
    if (md.length > 400 || /\n\s*\n/.test(md)) return false;
    MG.record();
    MG.restoreRange();
    const s = spanOf(md.replace(/^[-*]\s+/gm, ""), 0);
    const rr = MG.activeRange();
    if (rr) { rr.deleteContents(); rr.insertNode(s); rr.setStartAfter(s); rr.collapse(true); MG.selectRange(rr); }
    cell.classList.add("mg-fill-glow");
    MG.commit();
    setTimeout(() => { s.replaceWith(...s.childNodes); cell.classList.remove("mg-fill-glow"); if (!cell.className) cell.removeAttribute("class"); MG.settle?.(); }, 2200);
    MG.toast("표 칸에 넣었어요.");
    return true;
  }
  function mdRows(md) {
    if (/<table\b/i.test(md)) {
      const parsed = new DOMParser().parseFromString(window.MGAI.markdownToHtml(md), "text/html");
      const tables = parsed.querySelectorAll("table");
      if (tables.length !== 1) return [];
      const seen = new Set();
      return layout(tables[0]).grid.map((row) => row.map((cell) => {
        const text = seen.has(cell) ? "" : cell.textContent || "";
        seen.add(cell);
        return { text, color: cell.style.backgroundColor };
      }));
    }
    return md.split(/\n/).map((l) => l.trim()).filter((l) => /^\|.*\|$/.test(l) && !/^\|\s*:?-{2,}/.test(l))
      .map((l) => l.slice(1, -1).split("|").map((c) => c.trim()));
  }
  function fillTableFrom(cell, md) {
    const table = cell.closest("table");
    const { grid } = layout(table);
    let r0 = -1, c0 = -1;
    grid.forEach((row, r) => row.forEach((td, c) => { if (td === cell && r0 < 0) { r0 = r; c0 = c; } }));
    const data = mdRows(md);
    if (!data.length) return false;
    const needR = data.length, needC = Math.max(...data.map((d) => d.length));
    const haveR = grid.length - r0, haveC = Math.max(0, ...grid.map((row) => row.length)) - c0;
    const run = (rows) => {
      MG.record();
      let k = 0;
      const done = new Set();
      rows.forEach((vals, i) => vals.forEach((v, j) => {
        const td = grid[r0 + i]?.[c0 + j];
        if (!td || done.has(td) || !v || (typeof v === "object" && !v.text && !v.color)) return;
        done.add(td);
        if (typeof v === "string" || v.text) {
          const host2 = deepest(td);
          host2.textContent = "";
          host2.append(spanOf(typeof v === "string" ? v : v.text, k++));
        }
        if (typeof v === "object" && v.color) td.style.backgroundColor = v.color;
        td.classList.add("mg-fill-glow");
      }));
      MG.commit();
      setTimeout(() => { editor.querySelectorAll(".mg-fill-in").forEach((s) => s.replaceWith(...s.childNodes)); table.querySelectorAll(".mg-fill-glow").forEach((t) => { t.classList.remove("mg-fill-glow"); if (!t.className) t.removeAttribute("class"); }); MG.settle?.(); }, 2200);
      MG.toast(`표 칸 ${done.size}곳을 채웠어요.`);
    };
    if (needR <= haveR && needC <= haveC) { run(data); return true; }
    MG.openSheet({
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("table")}</div><h2>표 크기가 달라요</h2><p class="lead">AI 답은 ${needR}줄 × ${needC}칸인데, 지금 칸부터 남은 표는 ${haveR}줄 × ${haveC}칸이에요.</p></div></div>
        <div class="sheet-foot"><button type="button" class="btn left" data-sheet-cancel>취소</button><button type="button" class="btn" data-fill-new>표 아래에 새 표로</button><button type="submit" class="btn primary">들어가는 만큼 채우기</button></div>`,
      onOpen: (f) => {
        f.querySelector("[data-fill-new]").onclick = () => MG.closeSheet().then(() => {
          const rr = document.createRange(); rr.setStartAfter(table); rr.collapse(true); MG.selectRange(rr); MG.rememberRange(); window.MGAI.insertMarkdown(md);
        });
      },
      onSubmit: () => run(data.slice(0, haveR).map((row) => row.slice(0, haveC))),
    });
    return true;
  }

  // 퀵 작업 단추와 채팅 '양식 채워 줘' 말
  document.addEventListener("click", (e) => {
    const a = e.target.closest('[data-ai-action="fill"]');
    if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation();
    quickFill();
  }, true);
  document.addEventListener("submit", (e) => {
    if (e.target?.id !== "composer") return;
    const p = document.getElementById("prompt")?.value.trim() || "";
    if (!p || !/(양식|서식|빈\s*칸|칸|신청서|확인서|표).*(채워|작성|기입|써\s*줘|넣어)/.test(p) || !isForm()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    document.getElementById("prompt").value = "";
    fillWith(p).catch(MG.report);
  }, true);

  window.MGFill = { scan, isForm, fillWith, fillFrom, quickFill, insertAnswer, apply, layout };
})();
