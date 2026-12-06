"use strict";
(() => {
  const MG = window.MG;
  if (!MG) return;
  const { editor, canvas, paper, doc, esc, icon } = MG;
  const MARKER = 'sup.inline-note[data-note-kind="comment"]';
  const ANCHOR = "span.doc-style-comment-anchor[data-comment-id]";
  const STORAGE = "mg.comments.visible";
  const state = { visible: localStorage.getItem(STORAGE) !== "false", active: null, turn: doc.turn, entries: [], cards: new Map(), frame: 0, printing: false, mobile: false };
  const layer = document.createElement("div");
  layer.className = "comments-layer";
  layer.setAttribute("aria-label", "문서 메모");
  layer.hidden = true;
  const geometry = document.createElement("div"); geometry.className = "comments-geometry";
  const cards = document.createElement("div"); cards.className = "comments-cards";
  const mobileHead = document.createElement("header"); mobileHead.className = "comments-mobile-head";
    mobileHead.innerHTML = `<strong>메모</strong><span data-comment-count></span><button type="button" data-comment-action="previous" aria-label="이전 메모">${icon("chevronLeft")}</button><button type="button" data-comment-action="next" aria-label="다음 메모">${icon("chevronRight")}</button><button type="button" data-comment-action="hide" aria-label="메모 숨기기">${icon("close")}</button>`;
  layer.append(geometry, mobileHead, cards); document.body.append(layer);
  const highlights = typeof Highlight === "function" && CSS.highlights ? new Highlight() : null;
  const activeHighlight = highlights ? new Highlight() : null;
  if (highlights) { CSS.highlights.set("mg-comments", highlights); CSS.highlights.set("mg-comment-active", activeHighlight); }
  const uuid = prefix => `${prefix}-${crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
  const validId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
  const author = () => window.MGRibbon?.prefs.author || "나";
  const now = () => new Date().toISOString();
  const safeText = (value, limit = 20000) => typeof value === "string" ? value.slice(0, limit) : "";
  const editable = () => !doc.settings.readOnly;

  function threadOf(marker) {
    let raw;
    try { raw = JSON.parse(marker.dataset.commentThread || "{}"); } catch { raw = {}; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {};
    const id = validId(marker.dataset.commentId) ? marker.dataset.commentId : validId(raw.id) ? raw.id : uuid("comment");
    return {
      version: 1, id,
      author: safeText(raw.author || marker.dataset.author, 200),
      createdAt: safeText(raw.createdAt || marker.dataset.time, 80),
      updatedAt: safeText(raw.updatedAt, 80),
      replies: (Array.isArray(raw.replies) ? raw.replies : []).slice(0, 100).filter(reply => reply && typeof reply === "object").map(reply => ({
        id: validId(reply.id) ? reply.id : uuid("reply"), author: safeText(reply.author, 200),
        createdAt: safeText(reply.createdAt, 80), updatedAt: safeText(reply.updatedAt, 80), text: safeText(reply.text),
      })),
    };
  }

  function writeThread(marker, thread) {
    marker.dataset.commentId = thread.id;
    marker.dataset.commentThread = JSON.stringify(thread);
    marker.dataset.author = thread.author;
    marker.dataset.time = thread.createdAt;
  }

  function hydrate() {
    for (const marker of editor.querySelectorAll(MARKER)) {
      const thread = threadOf(marker);
      writeThread(marker, thread);
      if (marker.textContent) marker.textContent = "";
    }
    schedule();
  }

  function collect() {
    const groups = new Map();
    for (const anchor of editor.querySelectorAll(ANCHOR)) {
      const id = anchor.dataset.commentId;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(anchor);
    }
    return [...editor.querySelectorAll(MARKER)].map((marker, index) => {
      const thread = threadOf(marker);
      return { id: thread.id, marker, thread, anchors: groups.get(thread.id) || [], number: index + 1 };
    });
  }

  function entryOf(id) { return state.entries.find(entry => entry.id === id); }
  function quoted(entry) { return entry.anchors.map(anchor => anchor.textContent).join(" ").replace(/\s+/g, " ").trim(); }
  function dateLabel(value) {
    if (!value) return "시간 정보 없음";
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date) : value;
  }

  function mutation(entry, change) {
    if (!editable() || !entry?.marker.isConnected || !editor.contains(entry.marker)) return;
    MG.record();
    change();
    MG.commit();
    schedule();
  }

  function updateMain(entry, value) {
    const text = value.slice(0, 20000);
    if (entry.marker.dataset.note === text) return;
    entry.marker.dataset.note = text;
    entry.thread.updatedAt = now(); writeThread(entry.marker, entry.thread);
    MG.changed();
    // The application history timer groups composition and continuous typing.
    schedule();
  }

  function finishEditing(target) {
    if (target.matches("[data-comment-main]")) MG.record();
  }

  function textareaHeight(input) {
    input.style.height = "auto";
    input.style.height = `${Math.min(300, Math.max(52, input.scrollHeight))}px`;
  }

  function cardHTML(entry) {
    const thread = entry.thread, readOnly = !editable();
    return `<header class="comment-card-head"><button type="button" class="comment-location" data-comment-action="source" aria-label="메모 ${entry.number}의 본문으로 이동"><span>${entry.number}</span><strong>${esc(thread.author || "작성자 정보 없음")}</strong></button><time datetime="${esc(thread.createdAt)}" title="${esc(thread.createdAt)}">${esc(dateLabel(thread.createdAt))}</time>${readOnly ? "" : `<button type="button" class="comment-icon" data-comment-action="delete" aria-label="이 메모 삭제">${icon("trash")}</button>`}</header><button type="button" class="comment-quote" data-comment-action="source" title="연결한 본문으로 이동">${esc(quoted(entry).slice(0, 250) || "본문의 메모 위치")}</button><label class="comment-main-label"><span class="sr-only">메모 내용</span><textarea data-comment-main rows="2" maxlength="20000" placeholder="메모를 입력하세요"${readOnly ? " readonly" : ""}>${esc(entry.marker.dataset.note || "")}</textarea></label><div class="comment-replies">${thread.replies.map(reply => `<article class="comment-reply" data-reply-id="${esc(reply.id)}"><header><strong>${esc(reply.author || "작성자 정보 없음")}</strong><time datetime="${esc(reply.createdAt)}" title="${esc(reply.createdAt)}">${esc(dateLabel(reply.createdAt))}</time>${readOnly ? "" : `<button type="button" data-comment-action="reply-edit">수정</button><button type="button" data-comment-action="reply-delete" aria-label="이 답글 삭제">삭제</button>`}</header><p>${esc(reply.text)}</p></article>`).join("")}</div>${readOnly ? "" : `<form class="comment-reply-form"><label><span class="sr-only">답글 내용</span><textarea data-comment-reply rows="1" maxlength="20000" placeholder="답글을 남겨 주세요"></textarea></label><button type="submit">답글</button></form>`}`;
  }

  function refreshCard(entry) {
    let card = state.cards.get(entry.id);
    if (!card) {
      card = document.createElement("article"); card.className = "comment-card"; card.dataset.commentCard = entry.id;
      state.cards.set(entry.id, card); cards.append(card);
    }
    const signature = JSON.stringify([entry.number, entry.thread, entry.marker.dataset.note, quoted(entry), editable()]);
    if (card._signature !== signature && !card.contains(document.activeElement)) {
      card.innerHTML = cardHTML(entry); card._signature = signature;
      card.querySelectorAll("textarea").forEach(textareaHeight);
    }
    card.classList.toggle("active", entry.id === state.active);
    return card;
  }

  function sourceRects(entry) {
    const ranges = [];
    for (const anchor of entry.anchors) { const range = document.createRange(); range.selectNodeContents(anchor); ranges.push(range); }
    const rects = ranges.flatMap(range => [...range.getClientRects()]).filter(rect => rect.width > 0 && rect.height > 0);
    if (!rects.length) {
      const rect = entry.marker.getBoundingClientRect();
      if (rect.height) rects.push(rect);
    }
    return { ranges, rects };
  }

  function addLine(x1, y1, x2, y2) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("comment-connector");
    const path = document.createElementNS(svg.namespaceURI, "path");
    const middle = x1 + Math.max(10, (x2 - x1) / 2);
    path.setAttribute("d", `M ${x1} ${y1} H ${middle} V ${y2} H ${x2}`);
    svg.append(path); geometry.append(svg);
  }

  function layout() {
    state.frame = 0;
    if (state.turn !== doc.turn) { state.turn = doc.turn; state.active = null; cards.replaceChildren(); state.cards.clear(); }
    state.entries = collect();
    if (state.active && !entryOf(state.active)) state.active = null;
    const shown = state.visible && state.entries.length > 0 && !state.printing;
    layer.hidden = !shown;
    document.body.classList.toggle("comments-visible", shown);
    const canvasRect = canvas.getBoundingClientRect();
    state.mobile = canvasRect.width < 700;
    layer.classList.toggle("mobile", state.mobile);
    document.body.classList.toggle("comments-mobile", shown && state.mobile);
    geometry.replaceChildren(); highlights?.clear(); activeHighlight?.clear();
    const wrap = paper.parentElement;
    if (!shown) { wrap.style.removeProperty("--comments-bottom-space"); return; }
    const ids = new Set(state.entries.map(entry => entry.id));
    for (const [id, card] of state.cards) if (!ids.has(id)) { card.remove(); state.cards.delete(id); }
    layer.style.setProperty("--comments-left", `${canvasRect.left}px`);
    layer.style.setProperty("--comments-right", `${Math.max(0, innerWidth - canvasRect.right)}px`);
    layer.style.setProperty("--comments-top", `${canvasRect.top}px`);
    layer.style.setProperty("--comments-bottom", `${Math.max(0, innerHeight - canvasRect.bottom)}px`);
    mobileHead.querySelector("[data-comment-count]").textContent = `${state.entries.length}개`;
    const limit = { left: canvasRect.left, right: canvasRect.right - 14, top: canvasRect.top, bottom: canvasRect.bottom - 14 };
    const paperRect = paper.getBoundingClientRect(), cardWidth = 280;
    let bottom = -Infinity;
    for (const entry of state.entries) {
      const card = refreshCard(entry), source = sourceRects(entry);
      card.hidden = false;
      for (const range of source.ranges) { highlights?.add(range); if (entry.id === state.active) activeHighlight?.add(range); }
      if (!highlights) for (const rect of source.rects) {
        if (rect.bottom < limit.top || rect.top > limit.bottom) continue;
        const fill = document.createElement("span"); fill.className = `comment-highlight${entry.id === state.active ? " active" : ""}`;
        Object.assign(fill.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${Math.max(3, rect.width)}px`, height: `${rect.height}px` }); geometry.append(fill);
      }
      if (state.mobile) {
        card.hidden = !!state.active && entry.id !== state.active;
        card.style.removeProperty("left"); card.style.removeProperty("top");
        continue;
      }
      const rect = source.rects.at(-1);
      if (!rect) { card.hidden = true; continue; }
      const left = paperRect.right + 20;
      const top = Math.max(rect.top, bottom + 12);
      card._height = card.offsetHeight;
      bottom = top + card._height;
      Object.assign(card.style, { left: `${left}px`, top: `${top}px`, width: `${cardWidth}px` });
      card.hidden = bottom < limit.top || top > limit.bottom || left >= limit.right || left + cardWidth <= limit.left;
      if (card.hidden) continue;
      const x = Math.max(...source.rects.map(r => r.right)), y = rect.top + rect.height / 2;
      addLine(x + 3, y, left, top + 25);
    }
    if (state.mobile) wrap.style.removeProperty("--comments-bottom-space");
    else wrap.style.setProperty("--comments-bottom-space", `${Math.max(120, Number.isFinite(bottom) ? bottom - paperRect.bottom + 24 : 0)}px`);
  }

  function schedule() { if (!state.frame) state.frame = requestAnimationFrame(layout); }

  function setVisible(force) {
    state.visible = typeof force === "boolean" ? force : !state.visible;
    localStorage.setItem(STORAGE, String(state.visible));
    window.MGRibbon?.render(); schedule();
    document.dispatchEvent(new CustomEvent("mg:comments", { detail: { visible: state.visible } }));
    if (state.visible && !editor.querySelector(MARKER)) MG.toast("메모가 없습니다. 본문을 고르고 ‘메모’를 눌러 추가하세요.");
    return state.visible;
  }

  function openNote(marker, options = {}) {
    if (!marker?.matches(MARKER) || !editor.contains(marker)) return;
    if (!marker.dataset.commentId) { MG.record(); writeThread(marker, threadOf(marker)); MG.commit(); }
    state.active = marker.dataset.commentId;
    if (options.focus === false) { schedule(); return; }
    if (!state.visible) setVisible(true);
    layout();
    const entry = entryOf(state.active), rects = entry && sourceRects(entry).rects;
    if (!state.mobile && rects?.length) {
      const card = state.cards.get(entry.id), canvasRect = canvas.getBoundingClientRect();
      if (rects[0].top < canvasRect.top + 15 || rects[0].bottom > canvasRect.bottom - 30) entry.marker.scrollIntoView({ block: "center", inline: "nearest" });
      const left = paper.getBoundingClientRect().right + 20;
      if (left + 280 > canvasRect.right - 20) canvas.scrollLeft += left + 280 - canvasRect.right + 32;
      layout();
      const top = parseFloat(card.style.top), height = card._height || 0;
      if (top < canvasRect.top + 15 || top + height > canvasRect.bottom - 20) canvas.scrollTop += top - canvasRect.top - 20;
      schedule();
      requestAnimationFrame(() => { card.hidden = false; card.querySelector("[data-comment-main]")?.focus({ preventScroll: true }); });
    } else requestAnimationFrame(() => state.cards.get(state.active)?.querySelector("[data-comment-main]")?.focus({ preventScroll: true }));
  }

  function selectionRange() {
    const current = window.getSelection();
    const live = current.rangeCount ? current.getRangeAt(0) : null;
    const range = live && editor.contains(live.commonAncestorContainer) ? live.cloneRange() : MG.ui.lastRange?.cloneRange();
    if (!range || !editor.contains(range.commonAncestorContainer)) return null;
    if ((range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)?.closest(".mg-temp,.inline-note")) return null;
    return range;
  }

  function wrapSelection(range, id) {
    if (range.collapsed) return [];
    const selected = [], walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest(".inline-note,.mg-temp,.mg-ai-draft,.trk-del")) continue;
      if (!range.intersectsNode(node)) continue;
      const from = range.startContainer === node ? range.startOffset : 0;
      const to = range.endContainer === node ? range.endOffset : node.length;
      if (to > from) selected.push({ node, from, to });
    }
    return selected.map(({ node, from, to }) => {
      if (to < node.length) node.splitText(to);
      const text = from ? node.splitText(from) : node;
      const anchor = document.createElement("span"); anchor.className = "doc-style-comment-anchor"; anchor.dataset.commentId = id;
      text.replaceWith(anchor); anchor.append(text); return anchor;
    });
  }

  function insert() {
    if (!editable()) { MG.toast("읽기 전용 문서입니다.", "warn"); return; }
    const range = selectionRange();
    if (!range) { MG.toast("본문에서 메모를 달 위치나 구절을 골라 주세요.", "warn"); return; }
    MG.record();
    const id = uuid("comment"), time = now(), marker = document.createElement("sup");
    marker.className = "inline-note"; marker.dataset.noteKind = "comment"; marker.dataset.note = "";
    writeThread(marker, { version: 1, id, author: author(), createdAt: time, updatedAt: time, replies: [] });
    const anchors = wrapSelection(range, id);
    if (anchors.length) anchors.at(-1).after(marker);
    else { range.collapse(false); range.insertNode(marker); }
    const caret = document.createRange(); caret.setStartAfter(marker); caret.collapse(true); MG.selectRange(caret);
    MG.commit(); openNote(marker);
    return marker;
  }

  function removeEntry(entry) {
    mutation(entry, () => {
      for (const anchor of entry.anchors) anchor.replaceWith(...anchor.childNodes);
      entry.marker.remove();
      MG.renumberNotes();
    });
  }

  function removeAll() {
    const entries = collect();
    if (!entries.length) { MG.toast("지울 메모가 없습니다."); return; }
    if (!editable()) return;
    MG.record();
    for (const entry of entries) { for (const anchor of entry.anchors) anchor.replaceWith(...anchor.childNodes); entry.marker.remove(); }
    MG.renumberNotes(); MG.commit(); schedule(); MG.toast(`메모 ${entries.length}개를 지웠습니다.`);
  }

  function jump(entry) {
    const target = entry.anchors[0] || entry.marker;
    target.scrollIntoView({ block: "center", inline: "nearest" });
    const range = document.createRange();
    if (entry.anchors.length) range.selectNodeContents(entry.anchors[0]); else range.setStartBefore(entry.marker);
    range.collapse(true); editor.focus({ preventScroll: true }); MG.selectRange(range); state.active = entry.id; schedule();
  }

  layer.addEventListener("input", event => {
    const card = event.target.closest("[data-comment-card]"), entry = card && entryOf(card.dataset.commentCard);
    if (!entry) return;
    if (event.target.matches("[data-comment-main]")) updateMain(entry, event.target.value);
    if (event.target.matches("textarea")) { textareaHeight(event.target); schedule(); }
  });
  layer.addEventListener("focusin", event => {
    const card = event.target.closest("[data-comment-card]"); if (!card) return;
    state.active = card.dataset.commentCard; schedule();
  });
  layer.addEventListener("focusout", event => { finishEditing(event.target); schedule(); });
  layer.addEventListener("click", event => {
    const button = event.target.closest("[data-comment-action]"); if (!button) return;
    if (button.dataset.commentAction === "hide") { setVisible(false); editor.focus(); return; }
    if (["previous", "next"].includes(button.dataset.commentAction)) {
      const index = state.entries.findIndex(entry => entry.id === state.active), step = button.dataset.commentAction === "next" ? 1 : -1;
      const target = state.entries[(Math.max(0, index) + step + state.entries.length) % state.entries.length];
      if (target) { state.active = target.id; target.marker.scrollIntoView({ block: "center", inline: "nearest" }); schedule(); }
      return;
    }
    const card = button.closest("[data-comment-card]"), entry = card && entryOf(card.dataset.commentCard); if (!entry) return;
    state.active = entry.id;
    const action = button.dataset.commentAction;
    if (action === "source") jump(entry);
    if (action === "delete") removeEntry(entry);
    const replyNode = button.closest("[data-reply-id]"), reply = entry.thread.replies.find(item => item.id === replyNode?.dataset.replyId);
    if (action === "reply-delete" && reply) {
      mutation(entry, () => { entry.thread.replies = entry.thread.replies.filter(item => item !== reply); entry.thread.updatedAt = now(); writeThread(entry.marker, entry.thread); });
      editor.focus({ preventScroll: true });
    }
    if (action === "reply-edit" && reply && editable()) {
      const form = document.createElement("form"); form.className = "comment-reply-edit";
      form.innerHTML = `<label><span class="sr-only">답글 수정</span><textarea rows="2" maxlength="20000">${esc(reply.text)}</textarea></label><div><button type="button" data-reply-cancel>취소</button><button type="submit">저장</button></div>`;
      replyNode.querySelector("p")?.replaceWith(form); button.disabled = true;
      form.querySelector("[data-reply-cancel]").onclick = () => { card._signature = null; editor.focus({ preventScroll: true }); schedule(); };
      form.onsubmit = e => {
        e.preventDefault(); const value = form.querySelector("textarea").value.trim(); if (!value) return;
        mutation(entry, () => { reply.text = value; reply.updatedAt = now(); entry.thread.updatedAt = reply.updatedAt; writeThread(entry.marker, entry.thread); });
        card._signature = null; editor.focus({ preventScroll: true }); schedule();
      };
      form.querySelector("textarea").focus();
    }
    schedule();
  });
  layer.addEventListener("submit", event => {
    if (!event.target.matches(".comment-reply-form")) return;
    event.preventDefault();
    const card = event.target.closest("[data-comment-card]"), entry = entryOf(card.dataset.commentCard), input = event.target.querySelector("textarea"), value = input.value.trim();
    if (!entry || !value) { input.focus(); return; }
    if (entry.thread.replies.length >= 100) { MG.toast("한 메모에 답글을 100개까지 남길 수 있습니다.", "warn"); return; }
    mutation(entry, () => { const time = now(); entry.thread.replies.push({ id: uuid("reply"), author: author(), createdAt: time, updatedAt: time, text: value }); entry.thread.updatedAt = time; writeThread(entry.marker, entry.thread); });
    card._signature = null; editor.focus({ preventScroll: true }); schedule();
  });
  layer.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finishEditing(event.target); const entry = entryOf(state.active); if (entry) jump(entry); }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && event.target.matches("[data-comment-reply]")) { event.preventDefault(); event.target.closest("form").requestSubmit(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") finishEditing(event.target);
  });
  editor.addEventListener("click", event => {
    const anchor = event.target.closest(ANCHOR);
    if (!anchor) return;
    const marker = [...editor.querySelectorAll(MARKER)].find(item => item.dataset.commentId === anchor.dataset.commentId);
    if (marker) openNote(marker, { focus: false });
  });
  document.addEventListener("keydown", event => {
    if (event.isComposing || event.repeat || !(event.code === "KeyM" || event.key.toLowerCase() === "m") || !event.altKey || !MG.primaryModifier(event) || event.shiftKey || document.querySelector("dialog[open]")) return;
    if (event.target.matches?.("input,textarea,select") || !editor.contains(event.target)) return;
    event.preventDefault(); insert();
  });
  new MutationObserver(schedule).observe(editor, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-note", "data-comment-thread", "data-comment-id", "style"] });
  new ResizeObserver(schedule).observe(canvas);
  for (const type of ["mg:page", "mg:history", "mg:spread", "mg:ready"]) document.addEventListener(type, schedule);
  canvas.addEventListener("scroll", schedule, { passive: true }); window.addEventListener("resize", schedule);
  window.addEventListener("beforeprint", () => { state.printing = true; highlights?.clear(); activeHighlight?.clear(); layer.hidden = true; });
  window.addEventListener("afterprint", () => { state.printing = false; schedule(); });
  const previousInsert = MG.insertNote;
  MG.insertNote = kind => kind === "comment" ? insert() : previousInsert(kind);
  function printEntries(pages) {
    const selected = pages && new Set(pages);
    const relevant = entry => (entry.anchors.length ? entry.anchors : [entry.marker]).some(node =>
      Array.from(node.getClientRects()).some(raw => {
        const r = MG.scaledEditorRect(raw);
        return selected.has(MG.pageAtPoint(r.left + 1, r.top + r.height / 2));
      }));
    return collect().filter(entry => !selected || relevant(entry)).map(entry => ({
      number: entry.number, quote: quoted(entry), author: entry.thread.author,
      text: entry.marker.dataset.note || "", replies: entry.thread.replies,
    }));
  }
  window.MGComments = { insert, openNote, toggleVisible: setVisible, removeAll, hydrate, printEntries, get visible() { return state.visible; } };
})();
