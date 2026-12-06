"use strict";
(() => {
  const MG = window.MG;
  if (!MG) return;
  const { editor, canvas, workspace, doc, esc, icon } = MG;
  const host = MG.host;
  const BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,pre,figcaption,div.caption";
  const SKIP = ".mg-temp,.mg-ai-draft,.mg-ai-imgwait,.mg-chart,.mg-shape,.inline-note,.fn-num,.trk-del,.doc-style-toc";
  const ROLES = { novelty: ["독창성", "연구 질문과 기여"], rigor: ["엄밀성", "논증·방법·자료"], clarity: ["명확성", "개념·구성·표현"], impact: ["영향력", "의의와 적용 범위"], limits: ["한계", "대안 설명과 일반화 범위"] };
  const PRIORITY = { high: "높음", medium: "보통", low: "낮음" };
  const state = { open: false, view: "explore", scope: "document", includeNotes: true, genre: "논문", providers: [], selected: new Set(), selection: null, selectionTurn: null, preview: [], source: null, result: null, running: false, cancelling: false, stopped: false, browsed: false, progress: null, error: "", loading: false, blockFilter: null, reviewFilter: "all", markers: true, invalid: new Set(), token: 0, statusToken: 0 };
  const panel = document.createElement("aside"); panel.id = "peer-review-panel"; panel.className = "peer-review-panel"; panel.hidden = true; panel.setAttribute("aria-label", "AI 피어 리뷰");
  const overlay = document.createElement("div"); overlay.className = "peer-review-overlay"; overlay.hidden = true;
  workspace.append(panel); document.body.append(overlay);
  let frame = 0, staleTimer = 0, highlighted = null;
  const highlight = typeof Highlight === "function" ? new Highlight() : null;
  if (highlight && CSS.highlights) CSS.highlights.set("mg-peer-review", highlight);
  const text = value => typeof value === "string" ? value : "";
  const normalized = value => String(value || "").replace(/[\s\u200b]+/g, " ").trim();
  const apiAvailable = () => typeof host.ai?.peerReview === "function";
  const sourceName = () => state.source?.title || doc.title;
  const providerName = id => state.providers.find(provider => provider.id === id)?.label || id || "공급자 미확인";

  function runsOf(root) {
    const parts = []; let raw = "", previousParagraph = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode(node) {
      const element = node.nodeType === 1 ? node : node.parentElement;
      const excluded = element?.closest(SKIP);
      if (excluded && (excluded === root || root.contains(excluded))) return NodeFilter.FILTER_REJECT;
      return node.nodeType === 3 || node.tagName === "BR" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    } });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType !== 3) { raw += "\n"; continue; }
      const paragraph = node.parentElement.closest("p,div,li,td,th,blockquote,pre");
      if (previousParagraph && paragraph !== previousParagraph && raw && !raw.endsWith("\n")) raw += "\n";
      parts.push({ node, start: raw.length, end: raw.length + node.length }); raw += node.data; previousParagraph = paragraph;
    }
    return { raw, parts };
  }

  function clippedText(root, range) {
    const stream = runsOf(root);
    if (!range) return { ...stream, from: 0, to: stream.raw.length, text: normalized(stream.raw) };
    const clip = document.createRange(); clip.selectNodeContents(root);
    if (range.compareBoundaryPoints(Range.START_TO_START, clip) > 0) clip.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, clip) < 0) clip.setEnd(range.endContainer, range.endOffset);
    let from = Infinity, to = 0;
    for (const part of stream.parts) if (clip.intersectsNode(part.node)) {
      const start = clip.startContainer === part.node ? clip.startOffset : 0, end = clip.endContainer === part.node ? clip.endOffset : part.node.length;
      if (end > start) { from = Math.min(from, part.start + start); to = Math.max(to, part.start + end); }
    }
    if (!Number.isFinite(from)) from = 0;
    return { ...stream, from, to, text: normalized(stream.raw.slice(from, to)) };
  }

  function noteHost(marker) { return [...document.querySelectorAll(".fn-item")].find(item => item._marker === marker)?.querySelector(".fn-text") || null; }
  function selectionRange() {
    const selection = window.getSelection(), range = selection.rangeCount ? selection.getRangeAt(0) : null;
    const element = range && (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement);
    return range && !range.collapsed && (editor.contains(range.commonAncestorContainer) || element?.closest(".fn-text")) ? range.cloneRange() : null;
  }
  function rememberSelection() {
    const range = selectionRange();
    if (range) { state.selection = range; state.selectionTurn = doc.turn; if (!state.source) state.scope = "selection"; }
    else if (state.selectionTurn !== doc.turn || !state.selection?.startContainer.isConnected || !state.selection?.endContainer.isConnected) { state.selection = null; state.selectionTurn = null; if (state.scope === "selection") state.scope = "document"; }
  }

  function collectScope() {
    const selection = state.scope === "selection" ? state.selection : null;
    if (state.scope === "selection" && (!selection || state.selectionTurn !== doc.turn || !selection.startContainer.isConnected || !selection.endContainer.isConnected)) return [];
    const entries = [];
    const selectedNoteHost = selection && (selection.startContainer.nodeType === 1 ? selection.startContainer : selection.startContainer.parentElement)?.closest(".fn-text");
    if (!selectedNoteHost) for (const block of editor.querySelectorAll(BLOCKS)) {
      if (block.closest(SKIP + ",.mg-endnotes") || block.querySelector(BLOCKS) || selection && !selection.intersectsNode(block)) continue;
      const stream = clippedText(block, selection);
      if (stream.text) entries.push({ kind: "body", node: block, raw: stream.raw, from: stream.from, to: stream.to, text: stream.text });
    }
    if (state.includeNotes || selectedNoteHost) for (const marker of editor.querySelectorAll('sup.inline-note[data-note-kind="footnote"],sup.inline-note[data-note-kind="endnote"]')) {
      const currentHost = noteHost(marker);
      if (selectedNoteHost ? currentHost !== selectedNoteHost : selection && !selection.intersectsNode(marker)) continue;
      const stream = currentHost ? clippedText(currentHost, selectedNoteHost ? selection : null) : { text: normalized(marker.dataset.note), from: 0, to: String(marker.dataset.note || "").length };
      if (stream.text) entries.push({ kind: "note", node: marker, raw: marker.dataset.note || "", from: selectedNoteHost ? stream.from : 0, to: selectedNoteHost ? stream.to : Infinity, text: stream.text });
    }
    return entries.map((entry, index) => ({ ...entry, id: `B${index + 1}`, number: index + 1 }));
  }

  function valid(entry) {
    if (!entry || !state.source || state.source.turn !== doc.turn || !entry.node.isConnected || !editor.contains(entry.node)) return false;
    return entry.kind === "note" ? (entry.node.dataset.note || "") === entry.raw : runsOf(entry.node).raw === entry.raw;
  }
  const entryOf = id => state.source?.entries.find(entry => entry.id === id);
  const allFindings = () => (state.result?.reviews || []).flatMap((review, reviewIndex) => (Array.isArray(review.findings) ? review.findings : []).map((finding, index) => ({ ...finding, review, key: `${reviewIndex}-${index}` })));

  function rangeFor(entry, quote = "") {
    if (!valid(entry)) return null;
    const root = entry.kind === "note" ? noteHost(entry.node) : entry.node;
    if (!root) return null;
    const stream = runsOf(root), from = Math.min(entry.from, stream.raw.length), to = Math.min(entry.to, stream.raw.length);
    if (!quote) { const range = document.createRange(); range.selectNodeContents(root); return range; }
    let clean = "", offsets = [], pendingSpace = null;
    for (let i = from; i < to; i++) {
      const char = stream.raw[i];
      if (/[\s\u200b]/.test(char)) { if (clean && pendingSpace == null) pendingSpace = i; continue; }
      if (pendingSpace != null) { clean += " "; offsets.push(pendingSpace); pendingSpace = null; }
      clean += char; offsets.push(i);
    }
    const needle = normalized(quote), at = clean.indexOf(needle);
    if (!needle || at < 0) return null;
    const start = offsets[at], end = offsets[at + needle.length - 1] + 1;
    const first = stream.parts.find(part => part.end > start), last = stream.parts.find(part => part.start < end && part.end >= end);
    if (!first || !last) return null;
    const range = document.createRange(); range.setStart(first.node, Math.max(0, start - first.start)); range.setEnd(last.node, Math.min(last.node.length, end - last.start)); return range;
  }

  function clearHighlight() { highlight?.clear(); highlighted = null; overlay.querySelectorAll(".peer-highlight-rect").forEach(element => element.remove()); }
  function jump(id, quote = "") {
    const entry = entryOf(id);
    if (!valid(entry)) { assessSource(); MG.toast("원문이 바뀌었어요. 현재 문서로 다시 검토해 주세요.", "warn"); return; }
    if (entry.kind === "note") window.MGNotes?.focusMarker(entry.node);
    const range = rangeFor(entry, quote);
    if (!range) { MG.toast("인용과 원문을 확인해 주세요.", "warn"); return; }
    clearHighlight(); highlighted = { id, quote };
    if (highlight) highlight.add(range);
    const rect = range.getClientRects()[0] || range.getBoundingClientRect(), bounds = canvas.getBoundingClientRect();
    const mobileTop = innerWidth <= 900 ? panel.getBoundingClientRect().top : bounds.bottom;
    const visibleHeight = Math.max(100, Math.min(bounds.bottom, mobileTop) - bounds.top);
    canvas.scrollBy({ top: rect.top - bounds.top - Math.min(70, visibleHeight * .25), behavior: "smooth" });
    if (rect.left < bounds.left || rect.right > bounds.right) canvas.scrollBy({ left: rect.left - bounds.left - 30, behavior: "smooth" });
    scheduleMarkers();
  }

  function providerLine(review) { return `${providerName(text(review.provider))} (${text(review.provider) || "미확인"}) · ${text(review.model) || "모델 미확인"}`; }
  function sourceButtons(finding) {
    const entry = entryOf(finding.blockId), enabled = valid(entry), quote = text(finding.quote);
    const quotation = enabled && quote ? Boolean(rangeFor(entry, quote)) : false;
    return `<div class="peer-source"><button type="button" data-peer-jump="${esc(text(finding.blockId))}"${enabled ? "" : " disabled"}>${entry ? `${entry.kind === "note" ? "주석" : "문단"} ${entry.number}` : "원문 위치 확인"}</button>${quote ? `<button type="button" class="peer-quote" data-peer-quote="${esc(finding.key)}"${quotation ? "" : " disabled"}>“${esc(quote)}”</button>` : ""}</div>`;
  }

  function renderFinding(finding) {
    const kind = finding.kind === "strength" ? "강점" : finding.kind === "weakness" ? "약점" : "검토 의견";
    return `<article class="peer-finding" data-peer-finding="${esc(finding.key)}"><div class="peer-finding-label"><span class="peer-kind ${finding.kind === "strength" ? "strength" : "weakness"}">${kind}</span><span class="peer-priority ${["high", "medium", "low"].includes(finding.priority) ? finding.priority : ""}">우선순위 ${PRIORITY[finding.priority] || "미지정"}</span></div><p>${esc(text(finding.comment))}</p>${finding.suggestion ? `<div class="peer-suggestion"><strong>수정 제안</strong><p>${esc(text(finding.suggestion))}</p></div>` : ""}${sourceButtons(finding)}</article>`;
  }

  function renderReviews() {
    const reviews = state.result?.reviews || [], findings = allFindings();
    const filter = state.blockFilter ? `<div class="peer-block-filter"><strong>${entryOf(state.blockFilter)?.kind === "note" ? "주석" : "문단"} ${entryOf(state.blockFilter)?.number || ""}의 코멘트</strong><button type="button" class="link-button" data-peer-action="all-comments">전체 보기</button></div>` : "";
    if (!reviews.length && state.source && (state.running || state.stopped || state.error)) {
      return `<section class="peer-role-list" aria-label="관점별 심사 현황">${Object.entries(ROLES).map(([id, [label, subject]], i) => {
        const providers = state.source.providerInfo, provider = providers[i % providers.length];
        return `<details class="peer-role-row" data-peer-status-role="${id}"><summary><span class="peer-role-mark" aria-hidden="true"></span><strong>${label}</strong><span class="peer-role-state"></span><span class="peer-expand" aria-hidden="true">${icon("chevronDown")}</span></summary><div class="peer-role-detail"><strong>${subject}</strong><span>${esc([provider?.label, provider?.model].filter(Boolean).join(" · "))}</span><span class="peer-role-count"></span></div></details>`;
      }).join("")}</section>`;
    }
    if (!reviews.length) return filter + '<div class="peer-empty">아직 심사 결과가 없습니다.</div>';
    return filter + `<div class="peer-role-filter"><button type="button" data-peer-role="all" aria-pressed="${state.reviewFilter === "all"}">전체</button>${reviews.map((review, index) => `<button type="button" data-peer-role="${index}" aria-pressed="${state.reviewFilter === String(index)}">${esc(text(review.label) || ROLES[review.id]?.[0] || `심사 ${index + 1}`)}</button>`).join("")}</div>` + reviews.map((review, index) => {
      if (state.reviewFilter !== "all" && state.reviewFilter !== String(index)) return "";
      const list = findings.filter(finding => finding.review === review && (!state.blockFilter || finding.blockId === state.blockFilter));
      if (state.blockFilter && !list.length) return "";
      return `<section class="peer-review-card"><header><h3>${esc(text(review.label) || ROLES[review.id]?.[0] || `심사 ${index + 1}`)}</h3>${ROLES[review.id] ? `<span>${ROLES[review.id][1]}</span>` : ""}<p class="peer-provider">${esc(providerLine(review))}</p></header>${review.error ? `<p class="peer-error">${esc(text(review.error))}</p>` : ""}${list.map(renderFinding).join("")}${!list.length && !review.error ? '<p class="peer-empty">등록된 코멘트가 없습니다.</p>' : ""}</section>`;
    }).join("");
  }

  function metaList(title, values) {
    const list = Array.isArray(values) ? values : [];
    return `<section class="peer-meta-section"><h3>${title}</h3>${list.length ? list.map(item => `<article><p>${esc(typeof item === "string" ? item : text(item?.text))}</p><div class="peer-meta-refs">${(Array.isArray(item?.refs) ? item.refs : []).filter(ref => typeof ref === "string").map((ref, index) => `<button type="button" data-peer-ref="${esc(ref)}">근거 ${index + 1}</button>`).join("")}</div></article>`).join("") : '<p class="peer-empty">결과가 없습니다.</p>'}</section>`;
  }
  function renderMeta() {
    const meta = state.result?.meta;
    if (!meta) return `<div class="peer-empty">${state.running ? "심사 결과를 모은 뒤 메타 리뷰를 작성합니다." : "메타 리뷰 결과가 없습니다."}</div>${state.result?.metaError ? `<p class="peer-error">${esc(text(state.result.metaError))}</p>` : ""}`;
    const partial = Number.isFinite(meta.considered) && Number.isFinite(meta.totalFindings) && meta.considered !== meta.totalFindings ? `<p class="peer-notice">우선 의견 ${meta.considered}/${meta.totalFindings}개를 종합했습니다.</p>` : "";
    return `<p class="peer-provider">${esc(providerLine(meta))}</p>${partial}<section class="peer-meta-section"><h3>종합 요약</h3><p>${esc(text(meta.summary))}</p></section>${metaList("강점", meta.strengths)}${metaList("약점", meta.weaknesses)}${metaList("우선 과제", meta.nextSteps)}${metaList("심사 관점 사이의 견해차", meta.disagreements)}`;
  }

  function setupHTML() {
    const unavailable = !apiAvailable();
    return `<form class="peer-setup" data-peer-setup><fieldset class="peer-input-fields"${state.running ? " disabled" : ""}><h3>검토할 원고</h3><label class="field"><span>입력 범위</span><select class="select" name="scope"><option value="document"${state.scope === "document" ? " selected" : ""}>문서 본문 전체</option><option value="selection"${state.scope === "selection" ? " selected" : ""}${state.selection ? "" : " disabled"}>선택한 부분</option></select></label><label class="peer-check"><input type="checkbox" name="notes"${state.includeNotes ? " checked" : ""}>범위 안의 각주·미주 포함</label><label class="field"><span>글의 유형</span><select class="select" name="genre">${["논문", "서평·인문사회 글", "일반 문서"].map(value => `<option${state.genre === value ? " selected" : ""}>${value}</option>`).join("")}</select></label><div data-peer-scope-preview></div><h3>자료를 보낼 AI</h3><p class="peer-help">${unavailable ? "이 환경에는 피어 리뷰 연결이 준비되어 있지 않습니다." : "선택한 공급자에게 위 범위의 텍스트를 보냅니다."}</p><div data-peer-providers>${providersHTML()}</div><button type="button" class="link-button" data-peer-action="providers">연결 새로 고침</button>${(host.platform !== "android" || host.ai?.supported === true) ? '<button type="button" class="link-button" data-peer-action="setup">AI 연결 설정</button>' : ""}<div class="peer-call-info" data-peer-calls></div><p class="peer-help">검토 근거는 원고에 포함된 주장·자료·인용입니다.</p><button type="submit" class="btn primary peer-start"${unavailable || state.running ? " disabled" : ""}>분석 시작</button></fieldset></form>`;
  }

  function providersHTML() {
    if (state.loading) return '<p class="peer-help">AI 연결을 확인하고 있어요.</p>';
    if (!state.providers.length) return '<p class="peer-empty">연결된 AI가 없습니다.</p>';
    return state.providers.map(provider => `<label class="peer-provider-option"><input type="checkbox" name="provider" value="${esc(provider.id)}"${state.selected.has(provider.id) ? " checked" : ""}${provider.ready && apiAvailable() ? "" : " disabled"}><span><strong>${esc(provider.label)} <small>${esc(provider.id)}</small></strong><small>${esc(provider.model || "모델 미설정")}${provider.ready ? "" : " · 연결 필요"}</small></span></label>`).join("");
  }

  function updateScopePreview() {
    const node = panel.querySelector("[data-peer-scope-preview]");
    if (!node) return;
    state.preview = state.running && state.source ? state.source.entries : collectScope();
    const notes = state.preview.filter(entry => entry.kind === "note").length, chars = state.preview.reduce((sum, entry) => sum + entry.text.length, 0);
    node.innerHTML = `<div class="peer-scope-summary"><strong>${esc(state.running ? sourceName() : doc.title)}</strong><span>본문 ${state.preview.length - notes}문단 · 주석 ${notes}개 · ${chars.toLocaleString("ko-KR")}자</span></div><details class="peer-input-preview"><summary>보낼 문단 확인</summary>${state.preview.map(entry => `<p><b>${entry.number}</b><span>${esc(entry.text)}</span></p>`).join("")}</details>`;
    updateCallInfo();
  }
  function updateCallInfo() {
    const node = panel.querySelector("[data-peer-calls]");
    if (!node) return;
    const selected = state.running && state.source ? state.source.providerInfo : state.providers.filter(provider => state.selected.has(provider.id) && provider.ready);
    node.innerHTML = `<strong>${selected.length ? selected.map(provider => esc(provider.label + " · " + (provider.model || "모델 미설정"))).join("<br>") : "전송할 AI를 선택해 주세요."}</strong>${selected.length ? `<ul class="peer-role-plan">${Object.values(ROLES).map((role, index) => `<li><span>${role[0]}</span><small>${esc(selected[index % selected.length].label)}</small></li>`).join("")}</ul>` : ""}<p>문서 탐색은 기기에서 진행합니다. 짧은 원고는 심사 5회와 ${selected[0] ? esc(selected[0].label) + "의" : "첫 공급자의"} 메타 리뷰 1회를 요청합니다.${selected.length === 1 ? " 같은 AI에 다섯 관점으로 독립 요청합니다." : " 선택한 AI에 관점을 차례로 배정합니다."} 긴 원고는 역할별로 분할할 수 있고 중단·메타 리뷰 진행 상태에 따라 실제 호출 수가 달라집니다.</p>`;
    const button = panel.querySelector(".peer-start"); if (button) button.disabled = state.running || state.loading || !apiAvailable() || !selected.length || !state.preview.length;
  }

  function progressHTML() {
    if (!state.source || (!state.running && state.view === "explore")) return "";
    const action = state.running ? "cancel" : "new";
    return `<section class="peer-progress"><div class="peer-progress-head"><div class="peer-progress-title"><span class="peer-run-mark" aria-hidden="true"></span><strong role="status" aria-live="polite" aria-atomic="true"></strong></div><button type="button" class="peer-run-action" data-peer-action="${action}">${icon(state.running ? "stop" : "refresh")}<span>${state.running ? "분석 중단" : "다시 분석"}</span></button></div><div class="peer-run-detail"></div><div class="peer-gauge" role="progressbar"><span></span></div></section>`;
  }

  function updateProgress() {
    const box = panel.querySelector(".peer-progress");
    if (!box) return;
    const p = state.progress || {}, reviews = state.result?.reviews || [];
    const partial = state.result && !state.result.complete;
    const failed = partial && reviews.length && reviews.every(r => r.error && !r.findings.length);
    let phase, title, detail = "";
    if (state.cancelling) { phase = "stopping"; title = "분석을 중단하는 중"; }
    else if (state.running) {
      phase = "running";
      if (p.stage === "review") {
        const active = (p.roles || []).filter(role => role.status === "running");
        title = active.length === 1 ? `${ROLES[active[0].id]?.[0] || "원고"} 심사 중` : active.length > 1 ? `${active.length}개 관점 심사 중` : "심사 진행 중";
        detail = `구간별 심사 ${p.total}건 중 ${p.done}건 처리`;
      }
      else if (p.stage === "meta") { title = "메타 리뷰 작성 중"; detail = "심사 의견과 원문 근거를 종합하고 있어요."; }
      else { title = "원고 확인 중"; detail = `검토할 문단·주석 ${state.source.entries.length}개`; }
    } else if (state.stopped) { phase = "stopped"; title = "분석을 중단했습니다"; }
    else if (failed || !state.result) { phase = "failed"; title = "분석을 마치지 못했습니다"; }
    else if (partial) { phase = "partial"; title = "일부 결과 도착"; detail = `다섯 관점 중 ${reviews.filter(r => r.complete).length}개 심사 완료`; }
    else { phase = "complete"; title = "피어 리뷰 완료"; detail = `심사 관점 ${reviews.length}개 · 의견 ${allFindings().length}개`; }
    box.dataset.phase = phase;
    const live = box.querySelector('[role="status"]');
    if (live.textContent !== title) live.textContent = title;
    const label = box.querySelector(".peer-run-detail");
    label.textContent = detail;
    label.hidden = !detail;
    const button = box.querySelector(".peer-run-action");
    button.disabled = state.cancelling;
    const gauge = box.querySelector(".peer-gauge");
    gauge.hidden = !state.running || state.cancelling;
    gauge.setAttribute("aria-label", title);
    const measured = p.stage === "review" && Number.isFinite(p.done) && p.total > 0;
    gauge.classList.toggle("measured", measured);
    if (measured) {
      gauge.setAttribute("aria-valuemin", "0");
      gauge.setAttribute("aria-valuemax", p.total);
      gauge.setAttribute("aria-valuenow", p.done);
      gauge.setAttribute("aria-valuetext", detail);
      gauge.firstElementChild.style.transform = `scaleX(${p.done / p.total})`;
    } else {
      for (const attr of ["aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"]) gauge.removeAttribute(attr);
      gauge.firstElementChild.style.removeProperty("transform");
    }
    const names = { waiting: "대기", running: "심사 중", complete: "완료", partial: "일부 실패", failed: "실패", stopped: "중단", skipped: "미실행" };
    for (const row of panel.querySelectorAll("[data-peer-status-role]")) {
      const role = p.roles?.find(r => r.id === row.dataset.peerStatusRole);
      let status = role?.status || "waiting";
      if (!state.running && status === "waiting") status = "skipped";
      if (!state.running && status === "running") status = "stopped";
      row.dataset.status = status;
      row.querySelector(".peer-role-state").textContent = names[status] || names.waiting;
      row.querySelector(".peer-role-count").textContent = role?.total ? `검토 구간 ${role.total}개 중 ${role.done}개 처리${role.failed ? ` · 실패 ${role.failed}개` : ""}` : "";
    }
  }

  function render() {
    if (!state.open) return;
    const scroll = panel.querySelector(".peer-content")?.scrollTop || 0;
    const subtitle = state.source ? sourceName() : "AI 피어 리뷰";
    panel.innerHTML = `<header class="peer-header"><div><h2>논리 검토</h2><span title="${esc(subtitle)}">${esc(subtitle)}</span></div><button type="button" class="icon-button" data-peer-action="close" aria-label="피어 리뷰 닫기">${icon("close")}</button></header><nav class="peer-steps" aria-label="피어 리뷰 단계">${[["explore", "문서 탐색"], ["reviews", "5가지 심사"], ["meta", "메타 리뷰"]].map(([id, label]) => `<button type="button" data-peer-view="${id}" aria-pressed="${state.view === id}">${label}</button>`).join("")}</nav><div data-peer-progress>${progressHTML()}</div><div class="peer-stale" data-peer-stale${state.invalid.size ? "" : " hidden"}>원문이 바뀌었습니다. 이전 원고의 검토 결과를 보고 있어요.</div>${state.error ? `<p class="peer-error" role="alert">${esc(state.error)}</p>` : ""}<div class="peer-content">${state.view === "explore" ? setupHTML() : state.view === "reviews" ? renderReviews() : renderMeta()}</div>${state.result ? `<footer class="peer-footer"><label class="peer-check"><input type="checkbox" data-peer-marker-toggle${state.markers ? " checked" : ""}>문단 배지 표시</label><span>${allFindings().length}개 코멘트</span></footer>` : ""}`;
    updateProgress();
    panel.querySelector(".peer-content").scrollTop = scroll;
    if (state.view === "explore") updateScopePreview();
    scheduleMarkers();
  }

  async function refreshProviders() {
    const token = ++state.statusToken; state.loading = true; render();
    try {
      const response = await host.ai?.status?.();
      if (token !== state.statusToken) return;
      state.providers = (Array.isArray(response?.providers) ? response.providers : []).filter(provider => typeof provider.id === "string").map(provider => ({ id: provider.id, label: text(provider.label) || provider.id, model: text(provider.model), ready: provider.ready === true }));
      state.selected = new Set([...state.selected].filter(id => state.providers.some(provider => provider.id === id && provider.ready)));
    } catch (error) { if (token === state.statusToken) state.error = error?.message || "AI 연결을 확인하지 못했습니다."; }
    finally { if (token === state.statusToken) { state.loading = false; render(); } }
  }

  async function start() {
    if (state.running || !apiAvailable()) return;
    const entries = collectScope(), providers = state.providers.filter(provider => provider.ready && state.selected.has(provider.id)).map(provider => provider.id);
    if (!entries.length || !providers.length) return;
    const token = ++state.token, runId = `peer-${crypto.randomUUID?.() || Date.now().toString(36)}`;
    state.source = { title: doc.title, turn: doc.turn, entries, runId, scope: state.scope, providers, providerInfo: state.providers.filter(provider => providers.includes(provider.id)).map(provider => ({ ...provider })) };
    state.result = null; state.invalid = new Set(); state.error = ""; state.running = true; state.cancelling = false; state.stopped = false; state.browsed = false; state.progress = { stage: "analysis" }; state.blockFilter = null; state.reviewFilter = "all"; state.view = "reviews"; clearHighlight(); render();
    try {
      const result = await host.ai.peerReview(runId, { blocks: entries.map(entry => ({ id: entry.id, text: entry.text })), providers, genre: state.genre }, progress => {
        if (token !== state.token) return; state.progress = progress && typeof progress === "object" ? progress : null;
        if (state.open) updateProgress();
      });
      if (token !== state.token) return;
      if (!result?.ok) throw Error(text(result?.error) || "피어 리뷰 결과를 받지 못했습니다.");
      state.result = { ...result, reviews: (Array.isArray(result.reviews) ? result.reviews : []).filter(review => review && typeof review === "object").map(review => ({ ...review, findings: (Array.isArray(review.findings) ? review.findings : []).filter(finding => finding && typeof finding === "object") })), complete: result.complete === true };
      if (!state.browsed) state.view = state.result.meta ? "meta" : "reviews";
    } catch (error) {
      if (token === state.token) {
        state.stopped = state.cancelling;
        state.error = state.stopped ? "" : error?.message || "분석을 마치지 못했습니다.";
      }
    }
    finally { if (token === state.token) { state.running = false; state.cancelling = false; assessSource(); render(); } }
  }

  function assessSource() {
    if (!state.source) return;
    const invalid = new Set(state.source.entries.filter(entry => !valid(entry)).map(entry => entry.id));
    if ([...invalid].join("|") === [...state.invalid].join("|")) return;
    state.invalid = invalid; if (highlighted && invalid.has(highlighted.id)) clearHighlight();
    const banner = panel.querySelector("[data-peer-stale]"); if (banner) banner.hidden = !invalid.size;
    if (state.open && state.view !== "explore") render();
    scheduleMarkers();
  }

  function placeMarkers() {
    frame = 0; overlay.replaceChildren();
    const visible = state.open && state.result && (state.markers || !highlight && highlighted) && state.source?.turn === doc.turn;
    overlay.hidden = !visible; if (!visible) return;
    const rect = canvas.getBoundingClientRect(), panelRect = panel.getBoundingClientRect();
    const bottom = innerWidth <= 900 ? Math.min(rect.bottom, panelRect.top - 4) : rect.bottom;
    overlay.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${Math.max(0, bottom - rect.top)}px`;
    const counts = new Map(); if (state.markers) for (const finding of allFindings()) if (typeof finding.blockId === "string") counts.set(finding.blockId, (counts.get(finding.blockId) || 0) + 1);
    for (const [id, count] of counts) {
      const entry = entryOf(id); if (!valid(entry)) continue;
      const range = entry.kind === "note" ? null : rangeFor(entry);
      const boxes = entry.kind === "note" ? [entry.node.getBoundingClientRect()] : [...range.getClientRects()];
      const at = boxes.find(box => box.width > 0 && box.bottom > rect.top + 3 && box.top < bottom - 18 && box.right > rect.left && box.left < rect.right);
      if (!at) continue;
      const badge = document.createElement("button"); badge.type = "button"; badge.className = "peer-marker"; badge.dataset.peerBlock = id; badge.textContent = String(entry.number); badge.title = `${entry.number}번 ${entry.kind === "note" ? "주석" : "문단"} · 코멘트 ${count}개`; badge.setAttribute("aria-label", badge.title);
      badge.style.left = `${Math.max(4, Math.min(rect.width - 28, at.left - rect.left - 30))}px`; badge.style.top = `${Math.max(3, at.top - rect.top)}px`; overlay.append(badge);
    }
    if (!highlight && highlighted) {
      const range = rangeFor(entryOf(highlighted.id), highlighted.quote);
      for (const box of range?.getClientRects() || []) { const item = document.createElement("i"); item.className = "peer-highlight-rect"; item.style.cssText = `left:${box.left - rect.left}px;top:${box.top - rect.top}px;width:${box.width}px;height:${box.height}px`; overlay.prepend(item); }
    }
  }
  function scheduleMarkers() { if (!frame) frame = requestAnimationFrame(placeMarkers); }
  function close() { state.open = false; panel.hidden = true; workspace.classList.remove("with-peer-review"); overlay.hidden = true; clearHighlight(); MG.renderPage(); }
  function open() {
    rememberSelection();
    MG.setInspector(null); state.open = true; panel.hidden = false; workspace.classList.add("with-peer-review"); assessSource(); render(); MG.renderPage(); refreshProviders();
  }

  panel.addEventListener("submit", event => { if (!event.target.matches("[data-peer-setup]")) return; event.preventDefault(); start(); });
  panel.addEventListener("change", event => {
    const input = event.target;
    if (state.running && !input.hasAttribute("data-peer-marker-toggle")) return;
    if (input.name === "scope") state.scope = input.value;
    if (input.name === "genre") state.genre = input.value;
    if (input.name === "notes") state.includeNotes = input.checked;
    if (input.name === "provider") { if (input.checked) state.selected.add(input.value); else state.selected.delete(input.value); }
    if (input.hasAttribute("data-peer-marker-toggle")) { state.markers = input.checked; scheduleMarkers(); }
    else updateScopePreview();
  });
  panel.addEventListener("click", event => {
    const button = event.target.closest("button"); if (!button || button.disabled) return;
    if (button.dataset.peerView) { state.browsed = true; state.view = button.dataset.peerView; render(); panel.querySelector(`[data-peer-view="${state.view}"]`)?.focus({ preventScroll: true }); return; }
    if (button.hasAttribute("data-peer-role")) { state.reviewFilter = button.dataset.peerRole; render(); return; }
    if (button.dataset.peerJump) { jump(button.dataset.peerJump); return; }
    if (button.hasAttribute("data-peer-quote")) { const finding = allFindings().find(item => item.key === button.dataset.peerQuote); if (finding) jump(finding.blockId, finding.quote); return; }
    if (button.hasAttribute("data-peer-ref")) {
      const matches = allFindings().filter(item => item.id === button.dataset.peerRef); if (!matches.length) return;
      state.view = "reviews"; state.reviewFilter = "all"; state.blockFilter = matches[0].blockId; render(); if (matches.length === 1) jump(matches[0].blockId, rangeFor(entryOf(matches[0].blockId), matches[0].quote) ? matches[0].quote : ""); return;
    }
    const action = button.dataset.peerAction;
    if (action === "close") close();
    if (action === "providers") refreshProviders();
    if (action === "setup") MG.openAISetup();
    if (action === "new" && !state.running) { rememberSelection(); state.view = "explore"; render(); }
    if (action === "all-comments") { state.blockFilter = null; render(); }
    if (action === "cancel" && state.running && !state.cancelling) {
      const token = state.token;
      state.cancelling = true; updateProgress();
      Promise.resolve(host.ai.cancelPeerReview?.(state.source.runId)).catch(error => {
        if (token !== state.token || !state.running) return;
        state.error = error?.message || "중단 요청을 전달하지 못했습니다."; state.cancelling = false; render();
      });
    }
  });
  overlay.addEventListener("click", event => { const button = event.target.closest("[data-peer-block]"); if (!button) return; state.blockFilter = button.dataset.peerBlock; state.reviewFilter = "all"; state.view = "reviews"; render(); panel.querySelector(".peer-content").scrollTop = 0; });
  panel.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } });
  new MutationObserver(() => { clearTimeout(staleTimer); staleTimer = setTimeout(() => { assessSource(); if (state.open && state.view === "explore") updateScopePreview(); scheduleMarkers(); }, 80); }).observe(editor, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-note", "data-note-html"] });
  new MutationObserver(() => { if (state.open && workspace.classList.contains("with-inspector")) close(); }).observe(workspace, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("selectionchange", () => { const range = selectionRange(); if (range && state.open && state.view === "explore") { state.selection = range; state.selectionTurn = doc.turn; updateScopePreview(); } });
  for (const name of ["mg:page", "mg:history", "mg:spread"]) document.addEventListener(name, () => { assessSource(); scheduleMarkers(); });
  canvas.addEventListener("scroll", scheduleMarkers, { passive: true }); window.addEventListener("resize", scheduleMarkers);
  new ResizeObserver(scheduleMarkers).observe(canvas);
  window.addEventListener("beforeprint", () => { overlay.hidden = true; highlight?.clear(); });
  window.addEventListener("afterprint", () => { if (highlighted && valid(entryOf(highlighted.id))) { const range = rangeFor(entryOf(highlighted.id), highlighted.quote); if (range) highlight?.add(range); } scheduleMarkers(); });
  window.MGPeerReview = { open, close };
})();
