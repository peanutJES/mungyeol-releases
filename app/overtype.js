// 삽입/수정(겹쳐 쓰기) 모드 — 한글처럼 Insert 키나 상태 막대의 '삽입·수정'을 눌러 바꾼다.
// 수정 모드에서는 글자를 칠 때 커서 뒤 글자 하나를 덮어쓴다(문단 끝·줄바꿈·표 칸 끝은 덮지 않는다). 한글 조합도 된다.
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, $ } = MG;
  let over = false;
  let busy = false;
  const chip = $("sb-mode");
  function set(on) {
    over = !!on;
    chip.textContent = over ? "수정" : "삽입";
    chip.classList.toggle("on", over);
    document.body.classList.toggle("overtype", over);
    chip.classList.remove("flash"); void chip.offsetWidth; chip.classList.add("flash");
  }
  chip.addEventListener("pointerdown", (e) => e.preventDefault());
  chip.addEventListener("click", () => { set(!over); MG.toast(over ? "수정 모드: 치는 글자가 뒤 글자를 덮어써요." : "삽입 모드로 돌아왔어요."); });
  // 커서 뒤 한 글자를 고른다(같은 문단 안에서만). 고르면 true
  function takeNext() {
    const s = window.getSelection();
    if (!s.rangeCount || !s.isCollapsed) return false;
    const r = s.getRangeAt(0);
    if (!editor.contains(r.startContainer)) return false;
    const block = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest("p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,pre,div");
    s.modify("extend", "forward", "character");
    const got = s.rangeCount ? s.getRangeAt(0) : null;
    const text = got ? got.toString() : "";
    const sameBlock = got && block && block.contains(got.endContainer);
    if (!got || text.length !== 1 || /[\n\r​]/.test(text) || !sameBlock || got.cloneContents().querySelector?.("img,table,.mg-chart,.mg-shape,sup")) {
      s.collapseToStart();
      return false;
    }
    return true;
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Insert" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.target.closest?.("input, textarea, select")) { e.preventDefault(); set(!over); return; }
    if (!over || e.isComposing || e.ctrlKey || e.altKey || !editor.contains(e.target)) return;
    // 한글 조합이 시작되는 키(Process)에서 미리 뒤 글자를 골라 두면 조합한 글자가 그 자리를 덮는다
    if (e.key === "Process") takeNext();
  }, true);
  editor.addEventListener("beforeinput", (e) => {
    if (!over || busy || e.isComposing || e.inputType !== "insertText" || !e.data) return;
    if (window.MGReview?.trk?.on) return;
    const s = window.getSelection();
    if (!s.isCollapsed) return;
    if (!takeNext()) return;
    e.preventDefault();
    busy = true;
    try { document.execCommand("insertText", false, e.data); } finally { busy = false; }
  });
  window.MGOvertype = { set, get on() { return over; } };
})();
