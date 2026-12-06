// 한글 2024와 같은 단축키와 쪽 찾아가기(2026-12-02 사용자 “한글 2024에 비하면 부족한 게 많달까? 인터렉티브한 것도”).
// - Ctrl+N 다음 글쇠: T 표 · M 수식 · I 그림 · C 차트 · D 도형 · N 각주 · E 미주 · H 머리말 · F 꼬리말 · P 쪽 번호.
//   Ctrl+N만 누르고 기다리면 예전처럼 새 문서(0.65초). 예전에는 equation.js가 M만 알아서 Ctrl+N, T가 새 문서를 열었다.
// - F7 편집 용지 · F8 맞춤법 · F11 개체 선택 · Alt+C 모양 복사 · Alt+G 쪽 찾아가기 · Alt+Shift+E/R 글자 크게/작게.
// - 상태 막대의 ‘몇 쪽’을 누르면 쪽 찾아가기.
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, esc, icon } = MG;
  const R = () => window.MGRibbon;
  const TAB_ORDER = ["insert", "format", "page", "edit", "review", "view", "tools", "security", "file"];
  const tool = (id) => { for (const t of TAB_ORDER) { const x = R()?.TABS?.[t]?.tools?.find((y) => y && y !== "|" && y.id === id); if (x) return x; } return null; };
  let anchorEl = null;
  function anchorAtCaret() {
    const r = MG.activeRange() || MG.ui.lastRange;
    const rect = r ? (r.getClientRects()[0] || r.getBoundingClientRect()) : null;
    if (!anchorEl) { anchorEl = document.createElement("div"); anchorEl.className = "cm-anchor"; document.body.append(anchorEl); }
    Object.assign(anchorEl.style, { left: `${rect ? rect.left : 200}px`, top: `${rect ? rect.bottom : 200}px` });
    return anchorEl;
  }
  const runTool = (id) => () => { const t = tool(id); if (!t) return false; MG.rememberRange(); Promise.resolve().then(() => t.run(anchorAtCaret())).catch(MG.report); return true; };

  // ---------------------------------------------------------------- Ctrl+N 다음 글쇠
  const CHORD = {
    KeyT: runTool("table"),
    KeyM: () => { if (window.MGEq?.openEditor) { MG.rememberRange(); window.MGEq.openEditor(); return true; } return runTool("formula")(); },
    KeyI: () => { document.getElementById("image-input")?.click(); return true; },
    KeyC: runTool("chart"),
    KeyD: runTool("shape"),
    KeyN: () => { MG.rememberRange(); MG.insertNote?.("footnote"); return true; },
    KeyE: () => { MG.rememberRange(); MG.insertNote?.("endnote"); return true; },
    KeyH: runTool("header"),
    KeyF: runTool("footer"),
    KeyP: runTool("pagenum"),
  };
  let chord = 0;
  window.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const sheetOpen = document.getElementById("sheet")?.open;
    if (chord) {
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      clearTimeout(chord); chord = 0;
      e.preventDefault(); e.stopImmediatePropagation();
      const go = CHORD[e.code];
      if (go && go()) return;
      if (e.key === "Escape") return;
      MG.newDoc();
      return;
    }
    if (sheetOpen) return;
    const ctrl = MG.primaryModifier(e); // 맥은 ⌘, 윈도우는 Ctrl(맥 ⌃N은 ‘다음 줄’로 남긴다)
    if (ctrl && !e.shiftKey && !e.altKey && e.code === "KeyN" && !e.repeat) {
      e.preventDefault(); e.stopImmediatePropagation();
      MG.rememberRange?.();
      chord = setTimeout(() => { chord = 0; MG.newDoc(); }, 650);
    }
  }, true);

  // ---------------------------------------------------------------- 기능키·Alt 조합
  window.addEventListener("keydown", (e) => {
    if (e.isComposing || e.repeat || document.getElementById("sheet")?.open) return;
    const t = e.target;
    const inEditor = editor.contains(t) || t === document.body || t === editor;
    if (!inEditor) return;
    let run = null;
    const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (plain && e.key === "F7") run = runTool("paper");
    else if (plain && e.key === "F8") run = runTool("spell");
    else if (plain && e.key === "F11") run = runTool("objselect");
    else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyC") run = runTool("painter");
    else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyG") run = () => { goToPage(); return true; };
    else if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyE") run = runTool("sizeup");
    else if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyR") run = runTool("sizedown");
    if (!run) return;
    e.preventDefault(); e.stopImmediatePropagation();
    run();
  }, true);

  // ---------------------------------------------------------------- 쪽 찾아가기(Alt+G, 상태 막대의 쪽 표시)
  const sheets = () => [...document.querySelectorAll("#page-sheets .ps-sheet")];
  function currentPage() {
    const canvas = document.querySelector(".canvas");
    const c = canvas?.getBoundingClientRect();
    if (!c) return 1;
    const list = sheets();
    const mid = c.top + c.height / 3;
    const i = list.findIndex((s) => { const r = s.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; });
    return i >= 0 ? i + 1 : 1;
  }
  function jumpTo(n) {
    const list = sheets();
    const s = list[n - 1];
    const canvas = document.querySelector(".canvas");
    if (!s || !canvas) return false;
    const c = canvas.getBoundingClientRect(), r = s.getBoundingClientRect();
    canvas.scrollTop += r.top - c.top - 16;
    if (r.left < c.left || r.right > c.right) canvas.scrollLeft += r.left - c.left - 16;
    // 그 쪽 첫 줄 앞에 커서를 둔다
    requestAnimationFrame(() => {
      const rr = s.getBoundingClientRect();
      const ys = [0.12, 0.2, 0.3, 0.45].map((k) => rr.top + rr.height * k);
      for (const y of ys) {
        const p = document.caretPositionFromPoint?.(rr.left + rr.width * 0.5, y);
        if (p && editor.contains(p.offsetNode)) {
          const range = document.createRange();
          range.setStart(p.offsetNode, p.offset); range.collapse(true);
          // 문단 맨 앞으로
          const block = MG.getBlock(p.offsetNode);
          if (block) { range.selectNodeContents(block); range.collapse(true); }
          MG.selectRange(range);
          editor.focus({ preventScroll: true });
          break;
        }
      }
      s.classList.remove("ps-flash"); void s.offsetWidth; s.classList.add("ps-flash");
    });
    return true;
  }
  function goToPage() {
    const total = sheets().length;
    if (!document.body.classList.contains("page-view") || !total) { MG.toast("쪽 찾아가기는 쪽 보기에서 쓸 수 있어요.", "warn"); return; }
    const cur = currentPage();
    MG.openSheet({
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("doc")}</div><h2>쪽 찾아가기</h2><p class="lead">지금 ${cur}쪽 · 모두 ${total}쪽이에요.</p></div>
        <label class="field"><span>쪽 번호</span><input class="input" name="page" type="number" min="1" max="${total}" value="${cur}" autofocus inputmode="numeric"></label>
        <div class="goto-quick">${[["첫 쪽", 1], ["앞 쪽", Math.max(1, cur - 1)], ["다음 쪽", Math.min(total, cur + 1)], ["마지막 쪽", total]].map(([l, n]) => `<button type="button" class="chip" data-goto="${n}">${esc(l)}</button>`).join("")}</div></div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">가기</button></div>`,
      onOpen: (f) => {
        f.elements.page.select();
        f.querySelector(".goto-quick").onclick = (e) => { const b = e.target.closest("[data-goto]"); if (!b) return; f.elements.page.value = b.dataset.goto; f.requestSubmit(); };
      },
      onSubmit: (d) => {
        const n = Math.round(Number(d.get("page")));
        if (!Number.isFinite(n) || n < 1 || n > total) throw new Error(`1에서 ${total} 사이의 쪽 번호를 넣어 주세요.`);
        setTimeout(() => jumpTo(n), 190);
      },
    });
  }
  // ---------------------------------------------------------------- 머리말·꼬리말 자리를 두 번 누르면 고치기(한글처럼)
  function bandOf(sheet, x, y) {
    const r = sheet.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;left:0;top:0;width:1px;height:var(--m-top);visibility:hidden;pointer-events:none";
    sheet.append(probe);
    const top = probe.getBoundingClientRect().height;
    probe.style.height = "var(--m-bottom)";
    const bottom = probe.getBoundingClientRect().height;
    probe.remove();
    if (top > 4 && y <= r.top + top) return "header";
    if (bottom > 4 && y >= r.bottom - bottom) return "footer";
    return null;
  }
  document.addEventListener("dblclick", (e) => {
    if (!document.body.classList.contains("page-view") || document.getElementById("sheet")?.open) return;
    if (!e.target.closest?.(".canvas")) return;
    if (e.target.closest?.("img, table, .mg-chart, .mg-shape, .mg-eq, button")) return;
    for (const s of sheets()) {
      const band = bandOf(s, e.clientX, e.clientY);
      if (!band) continue;
      e.preventDefault();
      const t = tool(band);
      if (t) { MG.rememberRange(); Promise.resolve().then(() => t.run(anchorAtCaret())).catch(MG.report); }
      return;
    }
  }, true);

  document.addEventListener("mg:ready", () => {
    const sb = document.getElementById("sb-pages");
    if (sb) {
      sb.setAttribute("role", "button"); sb.tabIndex = 0; sb.title = "쪽 찾아가기 (Alt+G)"; sb.classList.add("sb-click");
      sb.addEventListener("click", goToPage);
      sb.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goToPage(); } });
    }
  });
  window.MGShortcuts = { goToPage, jumpTo, CHORD };
})();
