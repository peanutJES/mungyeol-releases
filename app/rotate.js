// 개체 회전(한글의 개체 회전·대칭처럼): 도형·그림·차트를 끌어서 돌리고, 90도 회전·좌우/상하 대칭을 한다.
// 도형은 data-shape, 차트는 data-chart에 rot·flipH·flipV를 담고, 그림은 style.transform에 담는다.
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, icon } = MG;

  const isShape = (el) => el?.classList?.contains("mg-shape");
  const isChart = (el) => el?.classList?.contains("mg-chart");
  function stateOf(el) {
    if (isShape(el)) { const d = window.MGShape.dataOf(el); return { rot: d.rot || 0, flipH: !!d.flipH, flipV: !!d.flipV }; }
    if (isChart(el)) { try { const d = JSON.parse(el.dataset.chart || "{}"); return { rot: d.rot || 0, flipH: !!d.flipH, flipV: !!d.flipV }; } catch { return { rot: 0, flipH: false, flipV: false }; } }
    const t = el.style.transform || "";
    const m = /rotate\((-?[\d.]+)deg\)/.exec(t);
    return { rot: m ? Number(m[1]) : 0, flipH: /scaleX\(-1\)/.test(t), flipV: /scaleY\(-1\)/.test(t) };
  }
  const tfOf = (s) => [s.rot ? `rotate(${s.rot}deg)` : "", s.flipH ? "scaleX(-1)" : "", s.flipV ? "scaleY(-1)" : ""].filter(Boolean).join(" ");
  function apply(el, s, { live = false } = {}) {
    s = { ...s, rot: ((Math.round(s.rot) % 360) + 360) % 360 };
    if (live) { el.style.transform = tfOf(s); return; }
    if (isShape(el)) { window.MGShape.update(el, s); return; }
    if (isChart(el)) {
      MG.record();
      try { const d = JSON.parse(el.dataset.chart || "{}"); el.dataset.chart = JSON.stringify({ ...d, ...s }); } catch { /* 그대로 */ }
      window.MGChart?.render(el);
      el.style.transform = tfOf(s);
      MG.commit();
    } else {
      MG.record();
      el.style.transform = tfOf(s);
      if (!el.getAttribute("style")) el.removeAttribute("style");
      MG.commit();
    }
    window.MGObjects?.place();
    window.MGRibbon?.selectImage && el.tagName === "IMG" && window.dispatchEvent(new Event("resize"));
  }
  function rotate(el, op) {
    const s = stateOf(el);
    if (op === "right") s.rot += 90;
    else if (op === "left") s.rot -= 90;
    else if (op === "flipH") s.flipH = !s.flipH;
    else if (op === "flipV") s.flipV = !s.flipV;
    else if (op === "reset") { s.rot = 0; s.flipH = false; s.flipV = false; }
    apply(el, s);
  }
  const target = () => window.MGObjects?.selected || editor.querySelector("img.selected-img");
  function menu(anchor, el = target()) {
    if (!el) { MG.toast("돌릴 도형·그림·차트를 먼저 고르세요.", "warn"); return; }
    MG.showMenu(anchor, [
      { label: "오른쪽으로 90° 회전", icon: "rotateRight", run: () => rotate(el, "right") },
      { label: "왼쪽으로 90° 회전", icon: "rotateLeft", run: () => rotate(el, "left") },
      "-",
      { label: "좌우 대칭", icon: "flipH", run: () => rotate(el, "flipH") },
      { label: "상하 대칭", icon: "flipV", run: () => rotate(el, "flipV") },
      "-",
      { label: "회전·대칭 없애기", icon: "refresh", run: () => rotate(el, "reset") },
    ], { title: `회전 · 지금 ${Math.round(stateOf(el).rot)}°` });
  }

  // 끌어서 돌리기: 개체 위 가운데의 둥근 손잡이(Shift = 15도씩, 그냥은 0·90·180·270 근처에 붙는다)
  function dragRotate(e, el) {
    e.preventDefault(); e.stopPropagation();
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const s0 = stateOf(el);
    const a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
    document.body.classList.add("rotating");
    let last = s0.rot;
    const tip = document.createElement("div");
    tip.className = "rot-tip";
    document.body.append(tip);
    const move = (ev) => {
      let deg = s0.rot + ((Math.atan2(ev.clientY - cy, ev.clientX - cx) - a0) * 180) / Math.PI;
      deg = ((deg % 360) + 360) % 360;
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
      else for (const snap of [0, 90, 180, 270, 360]) if (Math.abs(deg - snap) < 4) deg = snap % 360;
      last = deg;
      apply(el, { ...s0, rot: deg }, { live: true });
      tip.textContent = `${Math.round(deg) % 360}°`;
      tip.style.left = `${ev.clientX + 14}px`; tip.style.top = `${ev.clientY + 14}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      document.body.classList.remove("rotating");
      tip.remove();
      apply(el, { ...s0, rot: last });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  // 개체 겉 그림(objects.js)과 그림 겉 그림(ribbon.js)에 회전 손잡이를 단다
  function addHandle(frame, getEl) {
    if (!frame || frame.querySelector(".rot")) return;
    const h = document.createElement("span");
    h.className = "rot";
    h.title = "끌어서 돌리기 (Shift: 15°씩)";
    h.innerHTML = icon("rotateRight");
    frame.append(h);
    h.addEventListener("pointerdown", (e) => { const el = getEl(); if (el) dragRotate(e, el); });
  }
  document.addEventListener("mg:ready", () => {
    addHandle(document.querySelector(".obj-frame"), () => { const el = window.MGObjects?.selected; return el && el.tagName !== "TABLE" ? el : null; });
    addHandle(document.querySelector(".img-overlay"), () => editor.querySelector("img.selected-img"));
    // 도구 줄: 그림·차트 탭에 회전 단추
    const R = window.MGRibbon;
    if (!R) return;
    const T = (id, label, ic, run, extra = {}) => ({ id, label, icon: ic, run, ...extra });
    for (const tab of ["image", "chart"]) {
      const tools = R.TABS[tab]?.tools;
      if (!tools || tools.some((t) => t.id === "rotate")) continue;
      const at = tools.findIndex((t) => t !== "|" && /delete|del|지우기/.test(String(t.id) + String(t.label)));
      const add = ["|", T("rotate", "회전", "rotateRight", (a) => menu(a), { more: true }), T("flipH", "좌우 대칭", "flipH", () => { const el = target(); if (el) rotate(el, "flipH"); })];
      if (at > 0) tools.splice(at, 0, ...add, "|"); else tools.push(...add);
    }
    R.render();
  });
  // 도형 막대에서 부르는 회전 메뉴
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-sb='rotate']"); if (b) menu(b); });

  window.MGRotate = { rotate, menu, stateOf };
})();
