"use strict";

(() => {
  const MG = window.MG;
  const { $, doc, editor, nf, ui } = MG;
  const graphemes = new Intl.Segmenter("ko", { granularity: "grapheme" });
  const excluded = ".mg-ai-draft, .mg-ai-imgwait, .inline-note, [contenteditable=false]";
  const sectionStart = 'data-mg-section-start';
  const view = $("sb-view");
  let pending = 0;

  function caret() {
    const selection = window.getSelection();
    if (selection?.focusNode && editor.contains(selection.focusNode)) {
      const point = document.createRange();
      point.setStart(selection.focusNode, selection.focusOffset);
      point.collapse(true);
      return point;
    }
    if (ui.lastRange && editor.contains(ui.lastRange.endContainer)) {
      const point = ui.lastRange.cloneRange();
      point.collapse(false);
      return point;
    }
    return null;
  }

  const screenRects = node => Array.from(node.getClientRects(), MG.scaledEditorRect);
  function caretRect(point) {
    const direct = screenRects(point).find((rect) => rect.height > 0);
    if (direct) return direct;
    const node = point.startContainer;
    if (node.nodeType !== Node.ELEMENT_NODE || node === editor) return null;
    const breakAtCaret = node.childNodes[point.startOffset];
    if (breakAtCaret?.nodeName === "BR") return MG.documentRect(breakAtCaret);
    if (!node.textContent && !node.querySelector("img,table,figure")) return MG.documentRect(node);
    return null;
  }

  function columnAt(x, columns) {
    if (columns === 1) return 1;
    const bounds = MG.documentRect(editor);
    const gap = (Number.parseFloat(getComputedStyle(editor).columnGap) || 0) * ui.zoom / 100;
    const pitch = (bounds.width + gap) / columns;
    return Math.min(columns, Math.max(1, Math.floor((x - bounds.left) / pitch) + 1));
  }

  function pageAt(x, y) {
    if (MG.pageAtPoint) return MG.pageAtPoint(x, y);
    // 이어 보기에서는 쪽 안내선이 각 쪽의 실제 시작 위치를 알려 준다.
    return 1 + [...$("page-guides").querySelectorAll(".page-guide")].filter((edge) => MG.documentRect(edge).top <= y).length;
  }

  const centerY = (rect) => (rect.top + rect.bottom) / 2;
  const sameLine = (a, b) => Math.abs(centerY(a) - centerY(b)) < Math.min(a.height, b.height) * 0.55;

  function cellsOnLine(node, text, range, onLine, multipleLines) {
    // 줄바꿈된 노드에서는 Range의 실제 글자 위치를 비교해 현재 줄이 시작되는 지점을 찾는다.
    const segments = [...graphemes.segment(text)];
    let lo = 0, hi = multipleLines ? segments.length : 0;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const segment = segments[mid];
      range.setStart(node, segment.index);
      range.setEnd(node, segment.index + segment.segment.length);
      if (screenRects(range).some(onLine)) hi = mid;
      else lo = mid + 1;
    }
    return segments.slice(lo).filter(({ segment, index }) => {
      if (segment === "\u200b") return false;
      if (!/^\s+$/.test(segment)) return true;
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      return screenRects(range).some((rect) => rect.width > 0 && onLine(rect));
    }).length;
  }

  function visualPosition(point, cursor, columns) {
    const column = columnAt(cursor.left, columns);
    const page = pageAt(cursor.left, centerY(cursor));
    const inColumn = (rect) => pageAt(rect.left, centerY(rect)) === page && columnAt(rect.left, columns) === column;
    const onLine = (rect) => inColumn(rect) && sameLine(rect, cursor);
    const lines = [cursor];
    const textRange = document.createRange();
    const node = point.startContainer;
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const cell = element.closest("td,th");
    let position = 1;

    for (const block of editor.children) {
      if (point.comparePoint(block, 0) > 0) break;
      const onPage = screenRects(block).some((rect) =>
        pageAt(rect.left, rect.top + 0.5) <= page && pageAt(rect.right - 0.5, rect.bottom - 0.5) >= page);
      if (!onPage || block.matches(excluded)) continue;
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode(part) {
          if (part.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
          if (part.matches(excluded)) return NodeFilter.FILTER_REJECT;
          return part.tagName === "BR" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        },
      });
      for (let part = walker.nextNode(); part && point.comparePoint(part, 0) <= 0; part = walker.nextNode()) {
        const isText = part.nodeType === Node.TEXT_NODE;
        let text = "";
        if (isText) {
          text = part.data.slice(0, part === node ? point.startOffset : part.length);
          if (!text) continue;
          textRange.setStart(part, 0);
          textRange.setEnd(part, text.length);
        } else textRange.selectNode(part);
        const rects = screenRects(textRange);
        for (const rect of rects) {
          if (rect.height && inColumn(rect) && centerY(rect) <= centerY(cursor) + cursor.height * 0.5 && !lines.some((line) => sameLine(line, rect))) lines.push(rect);
        }
        if (text && (!cell || cell.contains(part)) && rects.some(onLine)) position += cellsOnLine(part, text, textRange, onLine, rects.some((rect) => !onLine(rect)));
      }
    }
    return { line: lines.length, position };
  }

  function syncViews() {
    view.hidden = !MG.setSpread;
    if (view.hidden) return;
    const active = MG.spreadActive?.();
    view.querySelector('[data-sb-view="single"]').setAttribute("aria-pressed", String(!active));
    const spread = view.querySelector('[data-sb-view="spread"]');
    spread.disabled = doc.settings.columns > 1;
    spread.title = spread.disabled ? "한 단 문서에서 두 쪽 보기" : "두 쪽 보기";
    spread.setAttribute("aria-pressed", String(!!active));
  }

  function update() {
    const point = caret();
    const cursor = point && caretRect(point);
    const columns = doc.settings.columns || 1;
    const boundaries = [...editor.children].filter((block) => block.hasAttribute(sectionStart));
    const section = point ? 1 + boundaries.filter((block) => point.comparePoint(block, 0) <= 0).length : 1;
    const sectionLabel = $("sb-section");
    sectionLabel.hidden = false;
    sectionLabel.textContent = `${nf(section)}/${nf(boundaries.length + 1)} 구역`;
    $("sb-input").textContent = doc.settings.readOnly ? "읽기 전용" : "문자 입력";
    $("sb-column").textContent = cursor || columns === 1 ? `${nf(cursor ? columnAt(cursor.left, columns) : 1)}단` : "";
    $("sb-line").hidden = $("sb-cell").hidden = !cursor;
    if (cursor) {
      const { line, position } = visualPosition(point, cursor, columns);
      $("sb-line").textContent = `${nf(line)}줄`;
      $("sb-cell").textContent = `${nf(position)}칸`;
    }
    syncViews();
  }

  function schedule() {
    clearTimeout(pending);
    pending = setTimeout(update, 70);
  }

  view.addEventListener("click", (event) => {
    const button = event.target.closest("[data-sb-view]");
    if (!button || button.disabled) return;
    MG.setSpread?.(button.dataset.sbView === "spread");
    syncViews();
  });
  for (const name of ["mg:selection", "mg:page", "mg:spread", "mg:ready"]) document.addEventListener(name, schedule);
  new MutationObserver(schedule).observe($("sb-pages"), { childList: true });
  schedule();
})();
