"use strict";
(() => {
  const MG = window.MG;
  const { $, canvas, paper, editor, workspace, doc, ui, MM } = MG;
  const overlay = $("rulers");
  const resetButton = $("ruler-reset");
  const rails = { x: $("ruler"), y: $("ruler-vertical") };
  const sheetLayer = $("page-sheets");
  const guide = overlay.querySelector(".ruler-drag-guide");
  const reading = overlay.querySelector(".ruler-reading");
  const tracks = new Map();
  const marginLabels = { left: "왼쪽 쪽 여백", right: "오른쪽 쪽 여백", top: "위쪽 쪽 여백", bottom: "아래쪽 쪽 여백" };
  const paragraphLabels = { paragraphLeft: "문단 왼쪽 여백", paragraphRight: "문단 오른쪽 여백", firstLine: "첫 줄 들여쓰기" };
  const labels = { ...marginLabels, ...paragraphLabels };
  const paragraphProperties = ["margin-left", "margin-right", "text-indent"];
  const toMm = (value) => (parseFloat(value) || 0) / MM;
  const snap = (value) => Math.round(value * 2) / 2;
  const format = (value) => Number(value.toFixed(1)).toLocaleString("ko-KR");
  let frame = 0;
  let drag = null;
  let lastReading = 0;

  function schedule() {
    if (!overlay.hidden && !frame) frame = requestAnimationFrame(draw);
  }

  function setVisible(show) {
    if (overlay.hidden === !show) return;
    overlay.hidden = !show;
    if (!show && drag) finishDrag(false);
    if (ui.autoFit) MG.renderPage();
    schedule();
  }

  function bounds() {
    const rect = canvas.getBoundingClientRect();
    const host = workspace.getBoundingClientRect();
    const inset = canvas.clientLeft;
    const topInset = canvas.clientTop;
    const viewport = {
      x: rect.left + inset,
      y: rect.top + topInset,
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    };
    overlay.style.left = rect.left - host.left + "px";
    overlay.style.top = rect.top - host.top + "px";
    overlay.style.width = inset + viewport.width + "px";
    overlay.style.height = topInset + viewport.height + "px";
    return viewport;
  }

  function visibleSheets(viewport) {
    const pageRect = MG.documentRect(paper);
    const drawn = Array.from(sheetLayer.children);
    const result = drawn.map((element, index) => ({
      rect: MG.documentRect(element),
      number: Number(element.dataset.page) || index + 1,
      continuous: false,
    })).filter(({ rect }) => rect.width > 0 && rect.height > 0 && rect.top <= viewport.y + viewport.height && rect.bottom >= viewport.y);
    if (result.length || drawn.length) return result;
    return [{ rect: pageRect, number: 1, continuous: true }];
  }

  function selectionState() {
    if (doc.settings.columns > 1 || window.MGNotes?.selection({ remembered: false })) return null;
    const selection = MG.activeRange() || ui.lastRange;
    const block = selection && MG.getBlock(selection.startContainer);
    if (!block || block.parentElement !== editor || !block.matches("p,h1,h2,h3,h4,h5,h6,blockquote")) return null;
    if (!selection.collapsed && MG.getBlock(selection.endContainer) !== block) return null;
    const caret = selection.cloneRange();
    caret.collapse(true);
    const raw = caret.getClientRects()[0] || block.getClientRects()[0];
    if (!raw) return null;
    const point = MG.scaledEditorRect(raw);
    return { block, point: { x: point.left, y: point.top + Math.min(2, point.height / 2) } };
  }

  function trackDescription(page, viewport, axis, selection) {
    const { w, h } = MG.pageSize();
    const zoomScale = (ui.zoom / 100) * MM;
    const rect = page.rect;
    const isHorizontal = axis === "x";
    const physical = isHorizontal ? w : (page.continuous ? rect.height / zoomScale : h);
    const scale = (isHorizontal ? rect.width : rect.height) / physical;
    return {
      page: page.number,
      axis,
      physical,
      scale,
      start: isHorizontal ? rect.left : rect.top,
      screenLength: isHorizontal ? viewport.width : viewport.height,
      offset: isHorizontal ? rect.left - viewport.x : rect.top - viewport.y,
      block: selection?.block || null,
    };
  }

  function position(kind, value, info) {
    const margins = doc.settings.margins;
    if (kind === "right" || kind === "bottom") return info.physical - value;
    if (kind === "paragraphRight") return info.physical - margins.right - value;
    if (kind === "firstLine") return margins.left + paragraphValues(info.block).paragraphLeft + value;
    if (kind === "paragraphLeft") return margins.left + value;
    return value;
  }

  function paragraphValues(block) {
    const css = getComputedStyle(block);
    return {
      paragraphLeft: toMm(css.marginLeft) + toMm(css.paddingLeft),
      paragraphRight: toMm(css.marginRight) + toMm(css.paddingRight),
      firstLine: toMm(css.textIndent),
      minLeft: toMm(css.paddingLeft),
      minRight: toMm(css.paddingRight),
    };
  }

  function defaultPageMargins() {
    const { left, right, top, bottom } = MG.MARGIN_PRESETS[0].v;
    const { w, h } = MG.pageSize();
    const { header, footer } = doc.settings.margins;
    // Keep room for text on small custom sheets and under large running headers.
    const across = Math.min(1, Math.max(0, w - 30) / (left + right));
    const down = Math.min(1, Math.max(0, h - header - footer - 30) / (top + bottom));
    return { left: left * across, right: right * across, top: top * down, bottom: bottom * down };
  }

  function resetState(block) {
    const margins = defaultPageMargins();
    const pageChanged = Object.entries(margins).some(([key, value]) => Math.abs(doc.settings.margins[key] - value) >= 0.02);
    const paragraphChanged = block && paragraphProperties.some(name => {
      const value = block.style.getPropertyValue(name);
      return value && parseFloat(value) !== 0;
    });
    return { margins, pageChanged, paragraphChanged };
  }

  function resetRuler() {
    if (doc.settings.readOnly) return;
    if (drag) finishDrag(false);
    const block = selectionState()?.block;
    const { margins, pageChanged, paragraphChanged } = resetState(block);
    if (!pageChanged && !paragraphChanged) return;
    MG.record();
    if (paragraphChanged) {
      for (const name of paragraphProperties) block.style.removeProperty(name);
      if (!block.style.length) block.removeAttribute("style");
    }
    if (pageChanged) {
      Object.assign(doc.settings.margins, margins);
      MG.renderPage();
    }
    MG.commit();
    MG.toast("눈금자를 기본값으로 되돌렸습니다.");
    schedule();
  }

  function canReset(block = selectionState()?.block) {
    if (doc.settings.readOnly) return false;
    const { pageChanged, paragraphChanged } = resetState(block);
    return Boolean(pageChanged || paragraphChanged);
  }

  resetButton.addEventListener("pointerdown", event => event.preventDefault());
  resetButton.addEventListener("click", resetRuler);

  function clampValue(kind, value, info) {
    const { margins } = doc.settings;
    const { w, h } = MG.pageSize();
    let low = 0, high = 80;
    if (kind in marginLabels) {
      if (kind === "left" || kind === "right") high = Math.min(high, w - margins[kind === "left" ? "right" : "left"] - 30);
      else high = Math.min(high, h - margins[kind === "top" ? "bottom" : "top"] - margins.header - margins.footer - 30);
    } else {
      const textWidth = w - margins.left - margins.right;
      const current = paragraphValues(info.block);
      if (kind === "firstLine") {
        low = -Math.min(100 * 25.4 / 72, current.paragraphLeft);
        high = Math.min(100 * 25.4 / 72, textWidth - current.paragraphLeft - current.paragraphRight - 10);
      } else if (kind === "paragraphLeft") {
        low = current.minLeft;
        high = Math.min(low + 200 * 25.4 / 72, textWidth - current.paragraphRight - Math.max(0, current.firstLine) - 10);
      } else {
        low = current.minRight;
        high = Math.min(low + 200 * 25.4 / 72, textWidth - current.paragraphLeft - Math.max(0, current.firstLine) - 10);
      }
    }
    return Math.min(Math.max(low, high), Math.max(low, snap(value)));
  }

  function addTrack(key, info) {
    let entry = tracks.get(key);
    if (!entry) {
      const track = document.createElement("div");
      track.className = "ruler-track";
      track.id = "mg-rule-" + key;
      const area = document.createElement("i");
      area.className = "ruler-body";
      const ticks = document.createElement("span");
      ticks.className = "ruler-ticks";
      area.setAttribute("aria-hidden", "true");
      ticks.setAttribute("aria-hidden", "true");
      track.append(area, ticks);
      rails[info.axis].append(track);
      entry = { track, area, ticks, tickKey: null, buttons: new Map() };
      tracks.set(key, entry);
    }
    entry.info = info;
    entry.track.dataset.page = info.page;
    entry.track.style.setProperty("--rule-start", info.offset + "px");
    entry.track.style.setProperty("--rule-length", info.physical * info.scale + "px");
    let { left: start, right: end } = doc.settings.margins;
    if (info.axis === "y") {
      const { top, header, bottom, footer } = doc.settings.margins;
      start = top + header;
      end = bottom + footer;
    }
    entry.area.style.setProperty("--rule-before", start * info.scale + "px");
    entry.area.style.setProperty("--rule-after", end * info.scale + "px");
    renderTicks(entry);
    const values = info.axis === "x"
      ? { left: doc.settings.margins.left, right: doc.settings.margins.right }
      : { top: doc.settings.margins.top, bottom: doc.settings.margins.bottom };
    if (info.block && info.axis === "x") {
      const paragraph = paragraphValues(info.block);
      Object.assign(values, { paragraphLeft: paragraph.paragraphLeft, paragraphRight: paragraph.paragraphRight, firstLine: paragraph.firstLine });
    }
    for (const [kind, value] of Object.entries(values)) {
      let control = entry.buttons.get(kind);
      if (!control) {
        control = document.createElement("button");
        control.type = "button";
        control.className = "ruler-marker";
        control.dataset.measure = kind;
        control.dataset.track = key;
        entry.track.append(control);
        entry.buttons.set(kind, control);
      }
      const isDragging = kind === drag?.kind && key === drag?.key;
      const displayValue = isDragging ? drag.value : value;
      const tip = labels[kind] + " " + format(displayValue) + " mm";
      control.title = tip;
      control.setAttribute("aria-label", tip);
      control.disabled = doc.settings.readOnly;
      control.classList.toggle("dragging", isDragging);
      control.style.setProperty("--ruler-spot", position(kind, displayValue, info) * info.scale + "px");
    }
    for (const [kind, control] of entry.buttons) if (!(kind in values)) {
      control.remove();
      entry.buttons.delete(kind);
    }
  }

  function renderTicks(entry) {
    const { scale, screenLength, offset, physical } = entry.info;
    const step = scale >= 5.5 ? 1 : 2.5;
    const first = Math.max(0, Math.floor(-offset / scale / step) * step - 10);
    const last = Math.min(physical, (screenLength - offset) / scale + 10);
    const key = [first, Math.floor(last / step), scale.toFixed(4), step].join(":");
    if (entry.tickKey === key) return;
    entry.tickKey = key;
    let markup = "";
    for (let mm = first; mm <= last; mm += step) {
      const rank = mm % 10 === 0 ? "major" : mm % 5 === 0 ? "medium" : "minor";
      markup += '<i class="ruler-tick ' + rank + '" style="--ruler-spot:' + (mm * scale).toFixed(2) + 'px">' +
        (rank === "major" ? "<b>" + mm / 10 + "</b>" : "") + "</i>";
    }
    entry.ticks.innerHTML = markup;
  }

  function draw() {
    frame = 0;
    if (overlay.hidden) return;
    const viewport = bounds();
    const pages = visibleSheets(viewport);
    const selection = selectionState();
    resetButton.disabled = !canReset(selection?.block || null);
    const active = selection && pages.find(({ rect }) => rect.left <= selection.point.x + 1 && rect.right >= selection.point.x - 1 &&
      rect.top <= selection.point.y && rect.bottom >= selection.point.y);
    const horizontal = new Map();
    const vertical = new Map();
    const rendered = new Set();
    const leftEdge = Math.min(...pages.map(({ rect }) => rect.left));
    for (const page of pages) {
      const col = Math.abs(page.rect.left - leftEdge) <= 1 ? 0 : 1;
      if (!horizontal.has(col) || page === active) horizontal.set(col, page);
      const row = Math.round(page.rect.top * 4);
      if (!vertical.has(row) || page === active) vertical.set(row, page);
    }
    for (const [column, page] of horizontal) {
      const key = "x" + column;
      addTrack(key, trackDescription(page, viewport, "x", page === active ? selection : null));
      rendered.add(key);
    }
    for (const page of vertical.values()) {
      const key = "y" + page.number;
      addTrack(key, trackDescription(page, viewport, "y", null));
      rendered.add(key);
    }
    for (const [key, entry] of tracks) if (!rendered.has(key)) {
      entry.track.remove();
      tracks.delete(key);
    }
    const entry = drag && tracks.get(drag.key);
    guide.hidden = !entry;
    if (entry) {
      guide.dataset.axis = entry.info.axis;
      guide.style.setProperty("--guide-spot", entry.info.offset + position(drag.kind, drag.value, entry.info) * entry.info.scale + "px");
    }
  }

  function valueOf(kind, info) {
    return kind in marginLabels ? doc.settings.margins[kind] : paragraphValues(info.block)[kind];
  }

  function commit(kind, value, info) {
    if (doc.settings.readOnly || (kind in paragraphLabels && !editor.contains(info.block))) return;
    if (Math.abs(valueOf(kind, info) - value) < 0.02) return;
    MG.record();
    if (kind in marginLabels) {
      doc.settings.margins[kind] = value;
      MG.renderPage();
    } else {
      const current = paragraphValues(info.block);
      if (kind === "firstLine") info.block.style.textIndent = value + "mm";
      if (kind === "paragraphLeft") info.block.style.marginLeft = (value - current.minLeft) + "mm";
      if (kind === "paragraphRight") info.block.style.marginRight = (value - current.minRight) + "mm";
    }
    MG.commit();
    schedule();
  }

  function showReading(kind, value, keepOpen) {
    clearTimeout(lastReading);
    reading.textContent = labels[kind] + " " + format(value) + " mm";
    reading.hidden = false;
    if (!keepOpen) lastReading = setTimeout(() => { reading.hidden = true; }, 1100);
  }

  overlay.addEventListener("pointerdown", (event) => {
    const control = event.target.closest(".ruler-marker:not(:disabled)");
    if (!control || event.button !== 0 || drag) return;
    const { track: key, measure: kind } = control.dataset;
    const info = tracks.get(key).info;
    event.preventDefault();
    const value = valueOf(kind, info);
    const pixel = info.axis === "x" ? event.clientX : event.clientY;
    drag = {
      key,
      kind,
      info,
      value,
      start: pixel,
      base: value,
      id: event.pointerId,
      control,
      direction: ["right", "bottom", "paragraphRight"].includes(kind) ? -1 : 1,
    };
    control.setPointerCapture(event.pointerId);
    showReading(kind, value, true);
    schedule();
  });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    const pixel = drag.info.axis === "x" ? event.clientX : event.clientY;
    if (Math.abs(pixel - drag.start) < 1 && drag.value === drag.base) return;
    drag.value = clampValue(drag.kind, drag.base + (pixel - drag.start) * drag.direction / drag.info.scale, drag.info);
    showReading(drag.kind, drag.value, true);
    schedule();
  });

  function finishDrag(apply) {
    if (!drag) return;
    const previous = drag;
    drag = null;
    if (previous.control.hasPointerCapture(previous.id)) previous.control.releasePointerCapture(previous.id);
    if (apply) {
      commit(previous.kind, previous.value, previous.info);
      showReading(previous.kind, previous.value);
    } else {
      reading.hidden = true;
    }
    guide.hidden = true;
    schedule();
  }
  window.addEventListener("pointerup", (event) => { if (event.pointerId === drag?.id) finishDrag(true); });
  window.addEventListener("pointercancel", (event) => { if (event.pointerId === drag?.id) finishDrag(false); });
  window.addEventListener("lostpointercapture", (event) => { if (event.pointerId === drag?.id) finishDrag(false); });

  overlay.addEventListener("keydown", (event) => {
    const control = event.target.closest(".ruler-marker:not(:disabled)");
    if (!control) return;
    const { track: key, measure: kind } = control.dataset;
    const info = tracks.get(key).info;
    const directions = info.axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    const index = directions.indexOf(event.key);
    if (index === -1) return;
    event.preventDefault();
    event.stopPropagation();
    const direction = (index ? 1 : -1) * (["right", "paragraphRight", "bottom"].includes(kind) ? -1 : 1);
    const value = clampValue(kind, valueOf(kind, info) + direction * (event.shiftKey ? 5 : 0.5), info);
    commit(kind, value, info);
    showReading(kind, value);
  });
  window.addEventListener("keydown", (event) => {
    if (!drag || event.key !== "Escape") return;
    event.preventDefault();
    finishDrag(false);
  }, true);
  canvas.addEventListener("scroll", schedule, { passive: true });
  new MutationObserver(schedule).observe(sheetLayer, { childList: true });
  const geometry = new ResizeObserver(schedule);
  for (const element of [canvas, workspace, paper]) geometry.observe(element);
  for (const event of ["mg:page", "mg:selection", "mg:history", "mg:layout"]) document.addEventListener(event, schedule);
  window.MGRulers = { setVisible, refresh: schedule, reset: resetRuler, canReset };
})();
