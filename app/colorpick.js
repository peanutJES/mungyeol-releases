// 색 고르기: 무지개 단추를 누르면 견본 격자·스펙트럼(채도·밝기 판 + 색상 띠)·16진수 입력·스포이트로 아무 색이나 고른다.
// MGColor.open(anchor, { kind: "text" | "mark", value, onPick }) — onPick이 없으면 글자 색·형광펜에 바로 적용한다.
(() => {
  "use strict";
  const MG = window.MG;
  const { $, esc, icon } = MG;
  const RECENT_KEY = "mg.colors.recent";

  // 견본 격자: 맨 위 회색 12단계, 그 아래 색상 12가지 × 밝기 8단계(애플 색상 격자처럼)
  const HUES = [0, 18, 32, 45, 58, 90, 145, 175, 200, 220, 265, 315];
  const GRID = [
    Array.from({ length: 12 }, (_, i) => hslHex(0, 0, 100 - Math.round((i * 100) / 11))),
    ...[93, 84, 74, 63, 52, 42, 32, 22].map((l) => HUES.map((h) => hslHex(h, l > 80 ? 85 : l < 30 ? 70 : 88, l))),
  ];

  function hslHex(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return "#" + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
  }
  function hexRgb(hex) {
    const m = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    let v = m[1];
    if (v.length === 3) v = v.split("").map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
  }
  function rgbHex([r, g, b]) { return "#" + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join(""); }
  function rgbHsv([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [((h * 60) + 360) % 360, max ? d / max : 0, max];
  }
  function hsvRgb(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5) * 255, f(3) * 255, f(1) * 255];
  }
  function cssToHex(c) {
    if (!c) return null;
    if (c.startsWith("#")) return hexRgb(c) ? rgbHex(hexRgb(c)) : null;
    const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c);
    return m ? rgbHex([+m[1], +m[2], +m[3]]) : null;
  }
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((c) => hexRgb(c)).slice(0, 12); } catch { return []; } };
  const remember = (hex) => localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...recent().filter((c) => c !== hex)].slice(0, 12)));

  function currentColor(kind) {
    const sel = window.getSelection();
    let n = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
    if (n && n.nodeType === 3) n = n.parentElement;
    if (!n || !MG.editor.contains(n)) return null;
    if (kind === "mark") { const m = n.closest("mark"); return m ? cssToHex(getComputedStyle(m).backgroundColor) : null; }
    return cssToHex(getComputedStyle(n).color);
  }

  function apply(kind, hex) {
    if (kind === "mark") MG.setMark(hex);
    else MG.exec("foreColor", hex);
  }

  function open(anchor, { kind = "text", value = null, onPick = null, title = null } = {}) {
    const sel = window.getSelection();
    if (sel?.rangeCount && MG.editor.contains(sel.getRangeAt(0).commonAncestorContainer)) MG.rememberRange();
    let hex = cssToHex(value) || currentColor(kind) || (kind === "mark" ? "#ffe066" : "#d70015");
    let [h, s, v] = rgbHsv(hexRgb(hex));
    const tab = localStorage.getItem("mg.colors.tab") === "spectrum" ? "spectrum" : "grid";
    const label = title || (kind === "mark" ? "형광펜 색" : "글자 색");
    MG.showMenu(anchor, [{ html: `<div class="cp" data-tab="${tab}">
      <div class="cp-head"><span class="cp-title">${esc(label)}</span>
        <div class="seg-mini cp-tabs" role="tablist"><button type="button" data-cp-tab="grid" aria-pressed="${tab === "grid"}">견본</button><button type="button" data-cp-tab="spectrum" aria-pressed="${tab === "spectrum"}">스펙트럼</button></div></div>
      <div class="cp-grid">${GRID.map((row) => `<div class="cp-row">${row.map((c) => `<button type="button" class="cp-cell" data-cp="${c}" style="background:${c}" title="${c}"></button>`).join("")}</div>`).join("")}</div>
      <div class="cp-spectrum"><div class="cp-sv" tabindex="0" aria-label="채도와 밝기"><i class="cp-sv-knob"></i></div><div class="cp-hue" tabindex="0" aria-label="색상"><i class="cp-hue-knob"></i></div></div>
      <div class="cp-recent"${recent().length ? "" : " hidden"}><span>최근</span><div>${recent().map((c) => `<button type="button" class="cp-cell sm" data-cp="${c}" style="background:${c}" title="${c}"></button>`).join("")}</div></div>
      <div class="cp-foot"><span class="cp-chip"><i class="cp-old" style="background:${hex}"></i><i class="cp-new" style="background:${hex}"></i></span>
        <label class="cp-hex"><span>#</span><input type="text" maxlength="7" spellcheck="false" value="${hex.slice(1)}" aria-label="16진수 색 값"></label>
        ${window.EyeDropper ? `<button type="button" class="cp-drop" title="화면에서 색 따오기">${icon("eyedropper")}</button>` : ""}
        <button type="button" class="btn primary cp-ok">적용</button></div>
    </div>` }], { className: "colorpick" });
    const pop = $("popover");
    const root = pop.querySelector(".cp");
    const sv = root.querySelector(".cp-sv"), svKnob = root.querySelector(".cp-sv-knob");
    const hue = root.querySelector(".cp-hue"), hueKnob = root.querySelector(".cp-hue-knob");
    const hexIn = root.querySelector(".cp-hex input"), chip = root.querySelector(".cp-new");

    const paint = (fromInput = false) => {
      hex = rgbHex(hsvRgb(h, s, v));
      sv.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))`;
      svKnob.style.left = `${s * 100}%`; svKnob.style.top = `${(1 - v) * 100}%`; svKnob.style.background = hex;
      hueKnob.style.left = `${(h / 360) * 100}%`; hueKnob.style.background = `hsl(${h} 100% 50%)`;
      chip.style.background = hex;
      if (!fromInput) hexIn.value = hex.slice(1);
      root.querySelectorAll(".cp-cell").forEach((c) => c.setAttribute("aria-pressed", c.dataset.cp === hex));
    };
    const finish = (pick) => {
      remember(pick);
      MG.hidePopover();
      if (onPick) onPick(pick); else apply(kind, pick);
    };
    const setHex = (c) => { const rgb = hexRgb(c); if (!rgb) return false; [h, s, v] = rgbHsv(rgb); paint(); return true; };

    root.addEventListener("click", (e) => {
      const t = e.target.closest("[data-cp-tab]");
      if (t) {
        root.dataset.tab = t.dataset.cpTab;
        localStorage.setItem("mg.colors.tab", t.dataset.cpTab);
        root.querySelectorAll("[data-cp-tab]").forEach((b) => b.setAttribute("aria-pressed", b === t));
        return;
      }
      const cell = e.target.closest("[data-cp]");
      if (cell) { finish(cell.dataset.cp); return; }
      if (e.target.closest(".cp-ok")) { finish(hex); return; }
      if (e.target.closest(".cp-drop")) {
        new window.EyeDropper().open().then((r) => { if (r?.sRGBHex) { setHex(cssToHex(r.sRGBHex)); root.dataset.tab = "spectrum"; } }).catch(() => {});
      }
    });
    const drag = (el, move) => (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const run = (ev) => { const r = el.getBoundingClientRect(); move(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height))); paint(); };
      run(e);
      el.onpointermove = run;
      el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
    };
    sv.addEventListener("pointerdown", drag(sv, (x, y) => { s = x; v = 1 - y; }));
    hue.addEventListener("pointerdown", drag(hue, (x) => { h = Math.min(359.9, x * 360); }));
    sv.addEventListener("dblclick", () => finish(hex));
    const nudge = (el, fn) => el.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (e.key === "Enter") { e.preventDefault(); finish(hex); return; }
      if (!d) return;
      e.preventDefault(); fn(d[0] * (e.shiftKey ? 0.1 : 0.02), d[1] * (e.shiftKey ? 0.1 : 0.02)); paint();
    });
    nudge(sv, (dx, dy) => { s = Math.max(0, Math.min(1, s + dx)); v = Math.max(0, Math.min(1, v - dy)); });
    nudge(hue, (dx) => { h = (h + dx * 360 + 360) % 360; });
    hexIn.addEventListener("input", () => { const rgb = hexRgb(hexIn.value); if (rgb) { [h, s, v] = rgbHsv(rgb); paint(true); } });
    hexIn.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); MG.hidePopover(); }
      if (e.key === "Enter") { e.preventDefault(); if (hexRgb(hexIn.value)) finish(rgbHex(hexRgb(hexIn.value))); }
      e.stopPropagation();
    });
    paint();
  }

  window.MGColor = { open, hexRgb, rgbHex };
})();
