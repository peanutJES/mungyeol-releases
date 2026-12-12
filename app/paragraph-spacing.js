// 한글의 네 가지 줄 간격은 계산된 픽셀 높이 하나로 구별할 수 없다.
// 문서가 가진 방식과 수치를 먼저 읽고, 둘을 함께 표시하고 변경한다.
(() => {
  "use strict";
  const labels = {percent:"글자에 따라", fixed:"고정 값", minimum:"최소", between:"여백만"};
  const native = {minimum:"AT_LEAST", between:"BETWEEN_LINES"};
  const round = value => Number(value.toFixed(2));
  function read(block) {
    const style = block?.style;
    if (!style) return {mode:"percent", value:170};
    if (block.dataset.hwpLine) {
      try {
        const {type, value} = JSON.parse(block.dataset.hwpLine);
        const mode = Object.keys(native).find(m => native[m] === type);
        if (mode && Number.isFinite(value)) return {mode, value:value / 100};
      } catch {}
    }
    const raw = style.lineHeight;
    if (/^[\d.]+(?:pt|px)$/.test(raw)) return {mode:"fixed", value:round(parseFloat(raw) * (raw.endsWith("pt") ? 1 : .75))};
    if (/^[\d.]+%$/.test(raw)) return {mode:"percent", value:parseFloat(raw)};
    if (raw && Number.isFinite(Number(raw))) return {mode:"percent", value:round(100 * Number(raw))};
    const cs = getComputedStyle(block);
    return {mode:"percent", value:cs.lineHeight === "normal" ? 120 : round(parseFloat(cs.lineHeight) / parseFloat(cs.fontSize) * 100) || 170};
  }
  function apply(block, mode, value) {
    if (!Object.hasOwn(labels, mode) || !Number.isFinite(value) || (value <= 0 && !(mode === "between" && value === 0))) return;
    delete block.dataset.hwpLine;
    block.style.removeProperty("--hwp-line-pt");
    if (native[mode]) {
      block.dataset.hwpLine = JSON.stringify({type:native[mode], value:Math.round(value * 100)});
      block.style.setProperty("--hwp-line-pt", value + "pt");
      block.style.lineHeight = mode === "minimum" ? "max(1em, " + value + "pt)" : "calc(1em + " + value + "pt)";
    } else block.style.lineHeight = mode === "fixed" ? value + "pt" : String(value / 100);
  }
  function reflect(block) {
    if (!block) return;
    const {mode, value} = read(block);
    const label = mode === "percent" ? value + "%" : labels[mode] + " " + value + "pt";
    for (const id of ["fb-lh","line-height"]) {
      const sel = document.getElementById(id);
      if (!sel || document.activeElement === sel) continue;
      const toolbar = id === "fb-lh";
      const key = mode === "percent" ? String(toolbar ? value : value/100) : mode + "-" + value;
      const display = mode === "percent" && toolbar ? String(value) : label;
      const old = sel.querySelector("[data-current-spacing]");
      if (old && old.value !== key) old.remove();
      if (![...sel.options].some(o => o.value === key)) {
        const option = new Option(display, key);
        option.dataset.currentSpacing = "";
        sel.add(option,0);
      }
      sel.value = key;
      sel.title = "줄 간격 " + label;
      if (toolbar && sel.nextElementSibling) sel.nextElementSibling.hidden = mode !== "percent";
    }
  }
  window.MGSpacing = {labels, read, apply, reflect};
})();
