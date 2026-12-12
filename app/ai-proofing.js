(() => {
  "use strict";

  const MG = window.MG;
  const { editor, canvas, workspace, host } = MG;
  const MODES = {
    writing: { action: "proof-writing", label: "문장·문맥", clean: "다듬을 문장이나 문맥 제안이 없습니다." },
    spelling: { action: "proof-spelling", label: "맞춤법·띄어쓰기", clean: "맞춤법을 고칠 곳이 없습니다." },
  };
  const MAX_UNIT = 1800;
  const MAX_BATCH = 6800;
  const MAX_SENTENCES = 24;
  const { segments, bounds, BARRIER } = window.MGTextRanges;
  const sentenceSegmenter = new Intl.Segmenter("ko", { granularity: "sentence" });
  const markup = /<\/?[a-z][^>\r\n]*>|```/i;
  const panel = document.createElement("aside");
  panel.id = "ai-proof-panel";
  panel.setAttribute("aria-labelledby", "ai-proof-title");
  panel.hidden = true;
  panel.innerHTML = `
    <header class="aip-head"><h2 id="ai-proof-title">AI 교정</h2><button type="button" class="icon-btn" data-ai-proof-action="close" aria-label="AI 교정 닫기">${MG.icon("close")}</button></header>
    <div class="aip-body"><div class="aip-controls">
      <div class="seg-mini" role="group" aria-label="교정 종류">
        <button type="button" data-ai-proof-mode="writing">문장·문맥</button><button type="button" data-ai-proof-mode="spelling">맞춤법·띄어쓰기</button>
      </div>
      <div class="seg-mini" role="group" aria-label="검토 범위">
        <button type="button" data-ai-proof-scope="selection">선택한 글</button><button type="button" data-ai-proof-scope="document">문서 전체</button>
      </div>
      <label class="aip-team-toggle"><input type="checkbox" data-proof-cross> 여러 AI로 교차 검증</label>
      <div class="aip-models"><label class="field"><span>교정할 AI</span><select class="select" data-proof-provider><option value="">AI 팀 기본</option></select></label>
        <label class="field" data-proof-model-field hidden><span>모델</span><select class="select" data-proof-model></select></label>
        <button type="button" class="link-button" data-ai-proof-action="refresh">연결 새로 고침</button></div>
      <p class="aip-model-note" hidden></p>
      <div class="aip-team" hidden><button type="button" class="pill" data-ai-proof-action="add-model">선택한 모델 추가</button>
        <ul aria-label="교차 검증에 참여할 모델"></ul><p class="aip-guide">모델을 두 개 이상 추가하세요. 각 모델에 원문을 보내고, 다른 모델들이 동의한 수정안만 표시합니다.</p></div>
      <p class="aip-guide"></p>
      <div class="aip-actions"><button type="button" class="btn primary" data-ai-proof-action="start">검토 시작</button><button type="button" class="btn" data-ai-proof-action="cancel" hidden>중단</button><button type="button" class="btn" data-ai-proof-action="connect" hidden>AI 연결 설정</button></div>
    </div>
    <div class="aip-feedback"><p id="ai-proof-status" class="aip-status" role="status" aria-live="polite" aria-atomic="true"></p>
    <progress class="aip-progress" aria-label="확인한 문장" hidden></progress><p class="aip-used" hidden></p></div>
    <ol class="aip-results" aria-label="교정 제안"></ol></div>`;
  workspace.append(panel);
  const status = panel.querySelector(".aip-status");
  const guide = panel.querySelector(".aip-controls > .aip-guide");
  const list = panel.querySelector(".aip-results");
  const progress = panel.querySelector(".aip-progress");
  const providerPick = panel.querySelector("[data-proof-provider]");
  const modelPick = panel.querySelector("[data-proof-model]");
  const modelField = panel.querySelector("[data-proof-model-field]");
  const modelNote = panel.querySelector(".aip-model-note");
  const used = panel.querySelector(".aip-used");
  const cross = panel.querySelector("[data-proof-cross]");
  const team = panel.querySelector(".aip-team");
  const reviewers = [];
  function selectedTarget() {
    const option = modelPick.selectedOptions[0];
    if (!providerPick.value || !option) return null;
    return {provider:providerPick.value, model:option.dataset.model,
      ...(option.dataset.localId ? {localId:option.dataset.localId} : {})};
  }
  function drawReviewers() {
    const entries = team.querySelector("ul");
    entries.replaceChildren();
    for (const [index, target] of reviewers.entries()) {
      const item = document.createElement("li"), remove = document.createElement("button");
      const name = providers.find(p => p.id === target.provider)?.label || target.provider;
      item.append(name + " · " + target.model);
      remove.type = "button"; remove.className = "link-button"; remove.textContent = "제외";
      remove.setAttribute("aria-label", target.model + " 제외");
      remove.disabled = !!state.run;
      remove.onclick = () => { reviewers.splice(index, 1); drawReviewers(); clearResults(); setStatus(""); };
      item.append(remove); entries.append(item);
    }
  }
  cross.onchange = () => {
    team.hidden = !cross.checked;
    clearResults(); setStatus(""); drawReviewers();
  };
  let providers = [], catalogToken = 0, statusToken = 0;
  function noteModel(text = "") {
    modelNote.textContent = text;
    modelNote.hidden = !text;
  }
  function modelOption(model, id = "", from = "") {
    const option = new Option(from ? model + " · " + from : model, id || model);
    option.dataset.model = model;
    if (id) option.dataset.localId = id;
    return option;
  }
  async function refreshModels(keep) {
    const token = ++catalogToken;
    const p = providers.find(item => item.id === providerPick.value);
    modelField.hidden = !p;
    modelPick.replaceChildren();
    noteModel();
    if (!p?.ready || !p.model) { if (providerPick.value) noteModel("선택한 AI의 연결을 확인해 주세요."); return; }
    modelPick.add(modelOption(p.model, p.local?.id, p.local?.from));
    if (keep?.value && keep.value !== modelPick.value) { modelPick.add(keep); modelPick.value = keep.value; }
    if (p.id === "apple") return;
    try {
      const scan = p.id === "local" && p.local?.id;
      const result = scan ? await host.local.scan() : await host.ai.models(p.id);
      if (token !== catalogToken || state.run) return;
      if (!result?.ok) throw Error();
      const alternatives = scan
        ? (result.found || []).filter(f => f.fit !== "big" && f.name && f.id).map(f => modelOption(f.name, f.id, f.from))
        : (result.models || []).filter(m => typeof m === "string" && m).map(m => modelOption(m));
      const seen = new Set([...modelPick.options].map(option => option.value));
      for (const option of alternatives) if (!seen.has(option.value)) { seen.add(option.value); modelPick.add(option); }
    } catch {
      if (token === catalogToken && !state.run) noteModel("모델 목록을 가져오지 못했습니다. 연결 설정에 있는 모델은 사용할 수 있습니다.");
    }
  }
  async function refreshProviders() {
    const token = ++statusToken, prior = providerPick.selectedOptions[0], keep = modelPick.selectedOptions[0]?.cloneNode(true);
    try {
      const response = await host.ai.status();
      if (token !== statusToken || state.run || panel.hidden) return;
      providers = Array.isArray(response?.providers) ? response.providers : [];
      providerPick.replaceChildren(new Option("AI 팀 기본", ""));
      for (const p of providers.filter(p => p.ready || p.id === prior?.value)) {
        providerPick.add(new Option((p.label || p.id) + (p.ready ? "" : " · 미연결"), p.id));
      }
      if (prior?.value && ![...providerPick.options].some(o => o.value === prior.value)) {
        providerPick.add(new Option((prior.label || prior.value).replace(/ · 미연결$/, "") + " · 미연결", prior.value));
      }
      providerPick.value = prior?.value || "";
      await refreshModels(keep);
    } catch {
      if (token === statusToken && !state.run) noteModel("AI 연결을 확인하지 못했습니다. 연결을 새로 고쳐 주세요.");
    }
  }
  let opener = null;
  const button = name => panel.querySelector(`[data-ai-proof-action="${name}"]`);
  const state = { mode: "writing", scope: "document", selection: null, turn: -1, run: null, proposals: [] };

  function selectionRange() {
    const r = MG.activeRange() || MG.ui.lastRange;
    return r && !r.collapsed && editor.contains(r.startContainer) && editor.contains(r.endContainer) && r.toString().trim() ? r.cloneRange() : null;
  }

  function snapshot(selection) {
    const units = [];
    for (const block of MG.textBlocks()) {
      if (block.closest(BARRIER) || (selection && !selection.intersectsNode(block))) continue;
      const current = segments(block);
      const owner = { block, text: current.map(segment => segment.text) };
      current.forEach((segment, index) => {
        const slice = bounds(segment.runs, selection);
        if (!slice) return;
        const [from, to] = slice;
        for (const sentence of sentenceSegmenter.segment(segment.text.slice(from, to))) {
          let start = from + sentence.index;
          const end = start + sentence.segment.length;
          while (start < end) {
            let stop = Math.min(end, start + MAX_UNIT);
            if (stop < end) {
              const split = segment.text.lastIndexOf(" ", stop);
              if (split > start + MAX_UNIT / 2) stop = split + 1;
              if (/^[\uDC00-\uDFFF]$/.test(segment.text[stop])) stop--;
            }
            const raw = segment.text.slice(start, stop), text = raw.trim();
            if (/[\p{L}\p{N}]/u.test(text)) units.push({ id: `s${units.length + 1}`, owner, index, start: start + raw.indexOf(text), text });
            start = stop;
          }
        }
      });
    }
    return units;
  }

  function batches(units) {
    const out = [];
    let group = [], size = 0;
    for (const unit of units) {
      const bytes = JSON.stringify({ id: unit.id, text: unit.text }).length + 1;
      if (group.length && (size + bytes > MAX_BATCH || group.length >= MAX_SENTENCES)) {
        out.push(group); group = []; size = 0;
      }
      group.push(unit);
      size += bytes;
    }
    if (group.length) out.push(group);
    return out;
  }

  function diff(a, b) {
    const left = [...a], right = [...b];
    let prefix = 0, suffix = 0;
    while (prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) prefix++;
    while (suffix < left.length - prefix && suffix < right.length - prefix && left[left.length - 1 - suffix] === right[right.length - 1 - suffix]) suffix++;
    return { skip: left.slice(0, prefix).join("").length,
      old: left.slice(prefix, left.length - suffix).join(""), next: right.slice(prefix, right.length - suffix).join("") };
  }

  const compact = text => text.normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "");
  const PROTECTED = /https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.[\w-]+|[“‘「『][^”’」』]*[”’」』]|"[^"\r\n]*"|\[[^\]\r\n]{1,80}\]|[0-9]+(?:[.,:/–-][0-9]+)*/gu;
  const protectedPieces = text => text.match(PROTECTED) || [];
  const meaningMarkers = text => (text.match(/(?<![\p{L}\p{N}])(?:오늘|어제|내일|이날|이번|지난|다음|당시|현재|지금|아직|이미|반드시|절대|아마|확실히|분명히|혹시|거의|대략)(?=(?:은|는|도|부터|까지)?(?![\p{L}\p{N}]))/gu) || []).join(" ");

  function endingLevel(text) {
    const end = text.replace(/[\s.!?…~。！？"'”’」』)\]】]+$/u, "");
    const formal = /([가-힣])니[다까]$/u.exec(end);
    if (formal && (formal[1].charCodeAt(0) - 0xac00) % 28 === 17) return "formal";
    if (/(?:아요|어요|예요|이에요|해요|돼요|가요|와요|봐요|줘요|나요|네요|세요|군요|까요|죠)$/u.test(end)) return "polite";
    const past = /([가-힣])다$/u.exec(end);
    if ((past && (past[1].charCodeAt(0) - 0xac00) % 28 === 20)
        || /(?:는다|한다|된다|있다|없다|겠다|이다|아니다|같다|좋다)$/u.test(end) || /\s[가-힣]+다$/u.test(end)) return "plain";
    return "";
  }

  function changesValidParticle(text, position, change) {
    if (!/^[은는이가]$/u.test(change.old) || /[가-힣]/u.test(text[position + 1] || "")) return false;
    const topical = /^[은는]$/u.test(change.old);
    if (/^[은는이가]$/u.test(change.next)) {
      if (topical === /^[은는]$/u.test(change.next)) return false;
    } else if (/[\p{L}\p{N}]/u.test(change.next)) return false;
    const stem = text.charCodeAt(position - 1) - 0xac00;
    if (!Number.isFinite(stem) || stem < 0 || stem > 11171) return false;
    return change.old === (topical ? (stem % 28 ? "은" : "는") : (stem % 28 ? "이" : "가"));
  }

  const genericReason = /^(?:(?:문장|표현|흐름)(?:을|를)?\s*)?(?:더\s*|보다\s*)?(?:자연스럽게|매끄럽게|읽기\s*쉽게)(?:\s*(?:다듬습니다|고칩니다|바꿉니다|표현합니다|정리합니다|합니다))?[.!?]?$/u;

  function preserveNarrativeCopula(text, at, original, replacement) {
    // A nominal topic can name the same activity without the generic verb '하다'.
    const source = /^(.*(?:^|\s)((?:취미|특기|목표|목적|과제|역할|방식|방법|계획)[은는])\s+)([가-힣]{1,16})[을를]\s+한다([.!?…。！？]*)$/u.exec(text);
    if (!source) return null;
    const [, heading, topic, activity, punctuation] = source;
    const revised = text.slice(0, at) + replacement + text.slice(at + original.length);
    if (revised !== `${heading}${activity}입니다${punctuation}` || !/입니다(?=[.!?…。！？]*$)/u.test(replacement)) return null;
    return { replacement: replacement.replace(/입니다(?=[.!?…。！？]*$)/u, "이다"),
      reason: `‘${topic}’에 이어 같은 활동의 이름으로 끝내 주어와 서술어의 호응을 맞춥니다.` };
  }

  function knownSpelling(before, after) {
    const issues = window.KoreanProofing?.check(before) || [];
    const fix = (text, item) => text.slice(0, item.start) + item.replacement + text.slice(item.end);
    return issues.some(item => fix(before, item) === after) || (issues.length > 1 && issues.reduceRight(fix, before) === after);
  }

  function spellChange(before, after) {
    if (compact(before) === compact(after)) return true;
    const source = compact(before);
    const a = [...source.normalize("NFD")], b = [...compact(after).normalize("NFD")];
    const limit = Math.max(2, Math.min(6, Math.ceil([...source].length * 0.22)));
    if (Math.abs(a.length - b.length) > limit) return false;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 0; i < a.length; i++) {
      const next = [i + 1];
      for (let j = 0; j < b.length; j++) next.push(Math.min(row[j] + (a[i] !== b[j]), row[j + 1] + 1, next[j] + 1));
      if (Math.min(...next) > limit) return false;
      row = next;
    }
    return row.at(-1) <= limit;
  }

  function ruleSuggestions(units, reviewed) {
    return units.filter(unit => reviewed.has(unit.id)).flatMap(unit => {
      const protectedRanges = Array.from(unit.text.matchAll(PROTECTED));
      return (window.KoreanProofing?.check(unit.text) || []).filter(issue => !protectedRanges.some(match =>
        issue.start < match.index + match[0].length && match.index < issue.end)).map(issue => {
        const original = unit.text.slice(issue.start, issue.end);
        return { unit, start: unit.start + issue.start, end: unit.start + issue.end, original,
          replacement: issue.replacement, reason: issue.message, change: diff(original, issue.replacement), fromRule: true };
      });
    });
  }

  function parse(text, units, mode) {
    const raw = String(text || "").trim();
    const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(raw);
    const result = JSON.parse(fenced ? fenced[1] : raw);
    if (!Array.isArray(result?.reviewed) || !Array.isArray(result.suggestions)) throw new Error("format");
    const byId = new Map(units.map(unit => [unit.id, unit]));
    const reviewed = new Set(result.reviewed);
    if (reviewed.size !== result.reviewed.length || [...reviewed].some(id => !byId.has(id))) throw new Error("format");
    const accepted = mode === "spelling" ? ruleSuggestions(units, reviewed) : [];
    let rejected = 0;
    for (const entry of result.suggestions) {
      const unit = byId.get(entry?.id);
      const { original } = entry || {};
      let { replacement, reason } = entry || {};
      if (!unit || !reviewed.has(unit.id) || typeof original !== "string" || !original.trim()
          || typeof replacement !== "string" || typeof reason !== "string" || !reason.trim() || /[\r\n\u0000]/.test(replacement)
          || markup.test(replacement) || replacement.length > Math.min(MAX_UNIT + 100, Math.max(20, original.length * 2.6))) { rejected++; continue; }
      const at = unit.text.indexOf(original);
      if (at < 0 || unit.text.indexOf(original, at + 1) >= 0) { rejected++; continue; }
      if (mode === "writing") {
        const preserved = preserveNarrativeCopula(unit.text, at, original, replacement);
        if (preserved) ({ replacement, reason } = preserved);
      }
      if (original.normalize("NFC") === replacement.normalize("NFC")) continue;
      const change = diff(original, replacement);
      const spelling = knownSpelling(original, replacement);
      if (mode === "writing" && (spelling || compact(original) === compact(replacement))) { rejected++; continue; }
      const revised = unit.text.slice(0, at) + replacement + unit.text.slice(at + original.length);
      const beforeLevel = endingLevel(unit.text), afterLevel = endingLevel(revised);
      if ((beforeLevel && afterLevel && beforeLevel !== afterLevel)
          || meaningMarkers(unit.text) !== meaningMarkers(revised)
          || JSON.stringify(protectedPieces(unit.text)) !== JSON.stringify(protectedPieces(revised))
          || (mode === "writing" && (genericReason.test(reason.trim()) || changesValidParticle(unit.text, at + change.skip, change)))
          || (mode === "spelling" && !spelling && !spellChange(change.old, change.next))) { rejected++; continue; }
      const start = unit.start + at, end = start + original.length;
      const duplicate = accepted.find(item => item.unit.owner === unit.owner && item.unit.index === unit.index && item.start < end && start < item.end);
      if (duplicate) {
        if (duplicate.fromRule && spelling) continue;
        if (duplicate.start !== start || duplicate.end !== end || duplicate.replacement !== replacement) rejected++;
        continue;
      }
      accepted.push({ unit, start, end, original, replacement, reason: reason.trim().slice(0, 180), change });
    }
    return { checked: reviewed.size, reviewed, rejected, accepted };
  }

  function setStatus(text, kind = "idle") {
    status.dataset.state = kind;
    status.textContent = text;
    button("connect").hidden = kind !== "setup";
    button("start").textContent = ["success", "clean", "partial", "cancelled", "stale"].includes(kind) ? "다시 검토" : "검토 시작";
    const running = kind === "running" && !!state.run;
    list.setAttribute("aria-busy", String(running));
    progress.hidden = !running;
    if (running) {
      progress.max = state.run.total;
      if (state.run.checked) progress.value = state.run.checked;
      else progress.removeAttribute("value");
    }
  }

  function syncControls() {
    const active = document.activeElement;
    providerPick.disabled = modelPick.disabled = button("refresh").disabled = !!state.run;
    cross.disabled = button("add-model").disabled = !!state.run;
    drawReviewers();
    panel.querySelectorAll("[data-ai-proof-mode], [data-ai-proof-scope]").forEach(b => {
      b.disabled = !!state.run || (b.dataset.aiProofScope === "selection" && !state.selection);
      b.setAttribute("aria-pressed", b.dataset.aiProofMode === state.mode || b.dataset.aiProofScope === state.scope);
    });
    button("start").hidden = !!state.run;
    button("cancel").hidden = !state.run;
    if (state.run && active === button("start")) button("cancel").focus({ preventScroll: true });
    if (!state.run && active === button("cancel")) button("start").focus({ preventScroll: true });
    list.querySelectorAll("[data-ai-proof-apply]").forEach(b => { b.disabled = !!state.run || !!b.closest("li").dataset.state || !!MG.doc.settings?.readOnly; });
    guide.textContent = state.mode === "writing"
      ? "호응, 중복, 모호한 표현을 살핍니다."
      : "맞춤법과 띄어쓰기를 확인합니다.";
  }

  function cancel(announce = true) {
    const run = state.run;
    if (!run) return;
    state.run = null;
    if (run.id) host.ai.cancel?.(run.id);
    syncControls();
    if (announce) markSuggestions();
    if (announce) setStatus(`검토를 중단했습니다. ${run.total}개 중 ${run.checked}개 확인.`, "cancelled");
  }

  function clearResults() {
    removeSuggestions();
    used.hidden = true; used.textContent = "";
    state.proposals = [];
    list.replaceChildren();
    CSS.highlights?.delete("ai-proof-focus");
  }

  function finish(run, issue) {
    state.run = null;
    syncControls();
    markSuggestions();
    const count = state.proposals.length;
    const summary = `${run.total}개 중 ${run.checked}개 확인${count ? ` · 제안 ${count}개` : ""}.`;
    if (issue) setStatus(`${issue.text} ${summary}`, issue.kind);
    else if (run.checked < run.total || run.rejected) {
      const omitted = run.rejected ? ` 범위가 맞지 않거나 확인할 수 없는 제안 ${run.rejected}개를 제외했습니다.` : "";
      setStatus(`검토 결과를 일부만 확인했습니다.${omitted} ${summary}`, "partial");
    }
    else if (run.cross) {
      const summary = count ? `교차 검증을 통과한 수정안 ${count}개가 있습니다.` : "교차 검증을 통과한 수정안이 없습니다.";
      setStatus(summary + (run.declined ? ` 모델이 반대한 수정안 ${run.declined}개를 제외했습니다.` : ""), count ? "success" : "clean");
    }
    else if (count) setStatus(`검토를 마쳤습니다. 제안 ${count}개.`, "success");
    else setStatus(MODES[run.mode].clean, "clean");
    const body = panel.querySelector(".aip-body");
    const firstResult = list.firstElementChild || status;
    if (!panel.hidden && firstResult.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom) {
      body.scrollTop += status.getBoundingClientRect().top - body.getBoundingClientRect().top;
    }
  }

  function connectionIssue(res) {
    if (res?.code === "setup") return { kind: "setup", text: "사용할 AI 모델 또는 API 키를 설정해 주세요." };
    if (["model","model_missing","invalid_model"].includes(res?.code)) return {kind:"setup", text:"선택한 모델을 사용할 수 없습니다. 모델 목록을 확인해 주세요."};
    if (["key","key_invalid","auth","unauthorized"].includes(res?.code)) return {kind:"setup", text:"선택한 AI의 인증 정보를 확인해 주세요."};
    if (["rate","rate_limited","quota"].includes(res?.code)) return {kind:"error", text:"선택한 AI의 사용 한도에 도달했습니다."};
    if (["net","network","network_error"].includes(res?.code)) return {kind:"error", text:"선택한 AI에 연결하지 못했습니다."};
    if (res?.code === "cancelled") return { kind: "cancelled", text: "검토가 중단되었습니다." };
    if (res?.code === "empty" || res?.code === "truncated") return { kind: "format", text: "AI 응답이 비었거나 중간에 끊겼습니다." };
    return { kind: "error", text: "AI 검토를 완료하지 못했습니다." };
  }

  function verificationPayload(mode, candidates) {
    const sentences = new Map();
    const entries = candidates.map(({id, proposal}) => {
      const {unit, original, replacement, reason} = proposal;
      sentences.set(unit.id, {id:unit.id, text:unit.text});
      return {id, sentenceId:unit.id, original, replacement, reason};
    });
    return {mode, sentences:[...sentences.values()], candidates:entries};
  }

  async function crossCheck(group, run, targets, ask) {
    const candidates = new Map(), identities = new Set();
    let reviewed = new Set(group.map(unit => unit.id)), rejected = 0;
    for (const [author, target] of targets.entries()) {
      setStatus(`독립 교정 ${author + 1}/${targets.length} · ${target.model} · ${run.checked}/${run.total}개 문장 완료`, "running");
      const result = await ask(target, MODES[run.mode].action, group.map(({id,text}) => ({id,text})));
      const identity = result.verifiedModel?.toLowerCase();
      if (!identity || identities.has(identity)) throw Error("서로 다른 모델의 응답을 확인할 수 없습니다. 교정 모델을 다시 선택해 주세요.");
      identities.add(identity);
      const parsed = parse(result.text, group, run.mode);
      reviewed = new Set([...reviewed].filter(id => parsed.reviewed.has(id)));
      rejected += parsed.rejected;
      for (const proposal of parsed.accepted) {
        const key = JSON.stringify([proposal.unit.id, proposal.start, proposal.end, proposal.replacement]);
        if (!candidates.has(key)) candidates.set(key, {id:"c" + (candidates.size + 1), authors:new Set(), proposal, approvals:0, declined:false});
        candidates.get(key).authors.add(author);
      }
    }
    const entries = [...candidates.values()].filter(c => reviewed.has(c.proposal.unit.id));
    const models = [...identities];
    for (const [index, target] of targets.entries()) {
      // An identical proposal from several authors still needs their independent final votes.
      const others = entries.filter(c => c.authors.size > 1 || !c.authors.has(index));
      setStatus(`수정안 교차 검증 ${index + 1}/${targets.length} · ${target.model}`, "running");
      for (let offset = 0; offset < others.length;) {
        const batch = [others[offset++]];
        while (offset < others.length && batch.length < MAX_SENTENCES
            && JSON.stringify(verificationPayload(run.mode, [...batch, others[offset]])).length <= MAX_BATCH) batch.push(others[offset++]);
        const result = await ask(target, "proof-verify", verificationPayload(run.mode, batch));
        if (result.verifiedModel?.toLowerCase() !== models[index]) throw Error("교차 검증에 응답한 모델을 확인할 수 없습니다. 다시 검토해 주세요.");
        const raw = result.text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, "$1");
        const {decisions} = JSON.parse(raw);
        if (!Array.isArray(decisions)) throw Error("검증 모델의 응답 형식을 확인하지 못했습니다.");
        const votes = new Map(), expected = new Set(batch.map(c => c.id));
        for (const vote of decisions) {
          if (!expected.has(vote?.id) || votes.has(vote.id) || typeof vote.approve !== "boolean") throw Error("검증 모델의 응답 형식을 확인하지 못했습니다.");
          votes.set(vote.id, vote.approve);
        }
        for (const c of batch) {
          if (votes.get(c.id) === true) c.approvals++;
          if (votes.get(c.id) === false) c.declined = true;
          if (!votes.has(c.id)) rejected++;
        }
      }
    }
    run.declined += entries.filter(c => c.declined).length;
    const approved = entries.filter(c => c.approvals === targets.length - (c.authors.size === 1 ? 1 : 0)).map(c => c.proposal);
    const accepted = approved.filter(p => !approved.some(other => other !== p && other.unit === p.unit && p.start < other.end && other.start < p.end));
    return {checked:reviewed.size, rejected:rejected + approved.length - accepted.length, accepted};
  }

  async function start() {
    if (state.run) return;
    clearResults();
    if (state.scope === "selection" && (!state.selection || state.selection.collapsed
        || !editor.contains(state.selection.startContainer) || !editor.contains(state.selection.endContainer))) {
      setStatus("본문에서 검토할 글을 다시 선택해 주세요.", "empty"); return;
    }
    const units = snapshot(state.scope === "selection" ? state.selection : null);
    if (!units.length) { setStatus("검토할 본문이 없습니다.", "empty"); return; }
    const target = selectedTarget();
    const targets = cross.checked ? [...reviewers] : [target];
    if (cross.checked && targets.length < 2) { setStatus("교차 검증에 사용할 서로 다른 모델을 두 개 이상 추가해 주세요.", "setup"); return; }
    if (!cross.checked && providerPick.value && !target) { setStatus("선택한 AI의 모델을 확인해 주세요.", "setup"); return; }
    const run = { id: null, mode: state.mode, cross:cross.checked, total: units.length, checked: 0, rejected: 0, declined:0, turn: MG.doc.turn, models:new Set() };
    state.run = run;
    syncControls();
    setStatus(`AI 검토 준비 중 · ${run.total}개 문장`, "running");
    const current = () => state.run === run && MG.doc.turn === run.turn;
    let available;
    try { available = await host.ai.status(); }
    catch { if (current()) finish(run, connectionIssue()); return; }
    if (!current()) return;
    if (targets.some(t => t && (!t.model || !available?.providers?.some(p => p.id === t.provider && p.ready)))) {
      finish(run, {kind:"setup", text:"선택한 AI가 연결되어 있지 않습니다. 연결 설정을 확인해 주세요."}); return;
    }
    if (!available?.ready && !available?.providers?.some(p => p.ready)) { finish(run, connectionIssue({ code: "setup" })); return; }
    async function ask(model, action, data) {
      if (!current()) throw Error("검토를 중단했습니다.");
      run.id = `proof-${Date.now()}-${crypto.randomUUID()}`;
      const result = await host.ai.ask(run.id, {action, context:JSON.stringify(data), scope:state.scope, history:[],
        ...(model ? {proofTarget:model} : {})}, () => {});
      if (!current()) throw Error("검토를 중단했습니다.");
      run.id = null;
      if (!result?.ok) throw Object.assign(Error(), {issue:connectionIssue(result)});
      if (result.provider && result.model) {
        const name = available.providers?.find(p => p.id === result.provider)?.label || result.provider;
        const model = result.modelLabel && result.modelLabel !== result.model ? result.modelLabel + " (" + result.model + ")" : result.model;
        run.models.add(name + " · " + model);
        used.textContent = "응답한 AI — " + [...run.models].join(", ");
        used.hidden = false;
      }
      return result;
    }
    for (const group of batches(units)) {
      setStatus(`문장 ${group.length}개 검토 중 · 전체 ${run.total}개 중 ${run.checked}개 확인`, "running");
      let parsed;
      try {
        if (run.cross) parsed = await crossCheck(group, run, targets, ask);
        else {
          const result = await ask(target, MODES[run.mode].action, group.map(({id,text}) => ({id,text})));
          parsed = parse(result.text, group, run.mode);
        }
      } catch (error) {
        if (current()) finish(run, error.issue || {kind:"format", text: /^(서로 다른 모델|교차 검증에 응답한 모델|검증 모델의 응답)/.test(error.message) ? error.message : "AI 응답 형식을 확인하지 못했습니다."});
        return;
      }
      if (!current()) return;
      run.checked += parsed.checked;
      run.rejected += parsed.rejected;
      for (const proposal of parsed.accepted) {
        if (resolve(proposal)) addProposal(proposal);
        else run.rejected++;
      }
      setStatus(`검토 중 · ${run.checked} / ${run.total}개 문장`, "running");
    }
    finish(run);
  }

  function resolve(proposal, minimal = false, cache = null) {
    const { unit, start, end, change } = proposal;
    if (state.turn !== MG.doc.turn || !editor.contains(unit.owner.block) || unit.owner.block.closest(BARRIER)) return null;
    const current = cache?.get(unit.owner) || segments(unit.owner.block);
    cache?.set(unit.owner, current);
    if (current.length !== unit.owner.text.length || current.some((segment, i) => segment.text !== unit.owner.text[i])) return null;
    const segment = current[unit.index];
    if (segment.text.slice(start, end) !== proposal.original) return null;
    const from = minimal ? start + change.skip : start;
    const to = minimal ? from + change.old.length : end;
    if (from !== to) return MG.rangeFor(segment.runs, from, to);
    const part = segment.runs.find(p => p.end >= from);
    if (!part) return null;
    const range = document.createRange();
    range.setStart(part.node, from - part.start);
    range.collapse(true);
    return range;
  }

  // 이미 검토를 마친 패널 결과만 본문에도 표시한다. 낱말을 누를 때 AI를 다시 호출하지 않는다.
  let marked = [];
  function removeSuggestions() {
    marked = [];
    CSS.highlights?.delete("ai-proof-suggestions");
    MG.liveProof.closeFor("ai-proof");
  }
  function markSuggestions() {
    if (panel.hidden || state.run || state.turn !== MG.doc.turn || MG.doc.settings?.readOnly || !CSS.highlights) {
      removeSuggestions();
      return;
    }
    const marks = new Highlight(), cache = new Map();
    marked = [];
    for (const proposal of state.proposals) {
      if (proposal.row.dataset.state) continue;
      const range = resolve(proposal, false, cache);
      if (!range) { stale(proposal); continue; }
      marks.add(range);
      marked.push({ proposal, range });
    }
    if (marked.length) CSS.highlights.set("ai-proof-suggestions", marks);
    else removeSuggestions();
  }
  function offerAt(caret, x, y, keyboard) {
    if (!caret || panel.hidden || state.run || state.turn !== MG.doc.turn || MG.doc.settings?.readOnly || !marked.length) return false;
    const lookup = point => point && marked.find(({range}) => range.isPointInRange(point.startContainer, point.startOffset) &&
      (keyboard || MG.liveProof.hit(range, x, y)));
    const hit = lookup(caret) || (!keyboard && lookup(document.caretRangeFromPoint(x, y - 4)));
    if (!hit) return false;
    const {proposal} = hit, range = resolve(proposal);
    if (!range || proposal.row.dataset.state) { markSuggestions(); return false; }
    if (!keyboard && !MG.liveProof.hit(range, x, y)) return false;
    return MG.liveProof.open({ range, original:proposal.original, x, y, keyboard, owner:"ai-proof",
      label:"AI " + MODES[state.mode].label, message:proposal.reason, suggestions:[proposal.replacement],
      onPick: () => {
        if (!panel.hidden && !state.run && state.proposals.includes(proposal)) applyProposal(proposal);
      } });
  }
  function moveTo(range) {
    if (host.platform === "android" && CSS.highlights) MG.ui.lastRange = range.cloneRange();
    else MG.selectRange(range);
    const first = range.getClientRects()[0];
    if (!first) return;
    const rect = MG.scaledEditorRect(first);
    const viewport = canvas.getBoundingClientRect();
    canvas.scrollBy({ top: rect.top - viewport.top - viewport.height * 0.33,
      left: rect.left < viewport.left || rect.right > viewport.right ? rect.left - viewport.left - 50 : 0, behavior: "instant" });
    if (CSS.highlights) CSS.highlights.set("ai-proof-focus", new Highlight(range));
  }

  function stale(proposal) {
    proposal.row.dataset.state = "stale";
    proposal.row.querySelectorAll("button").forEach(b => { b.disabled = true; });
    proposal.note.textContent = "원문이 바뀌었습니다. 다시 검토해 주세요.";
    MG.liveProof.closeFor("ai-proof");
    CSS.highlights?.delete("ai-proof-focus");
  }

  function addProposal(proposal) {
    const item = document.createElement("li");
    item.className = "aip-item";
    const locate = document.createElement("button");
    locate.type = "button";
    locate.className = "aip-locate";
    locate.dataset.aiProofLocate = proposal.unit.id;
    const before = document.createElement("span"), after = document.createElement("strong");
    before.className = "aip-before";
    before.textContent = proposal.original;
    after.className = "aip-after";
    after.textContent = proposal.replacement || "삭제";
    locate.append(before, after);
    locate.setAttribute("aria-label", `원문 위치 보기 · ${proposal.original}`);
    locate.onclick = () => { const range = resolve(proposal); if (range) moveTo(range); else stale(proposal); };
    const note = document.createElement("p");
    note.className = "aip-reason";
    note.textContent = proposal.reason;
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "btn aip-apply";
    apply.dataset.aiProofApply = proposal.unit.id;
    apply.textContent = "적용";
    apply.disabled = !!state.run || !!MG.doc.settings?.readOnly;
    apply.onclick = () => applyProposal(proposal);
    item.append(locate, note, apply);
    proposal.row = item;
    proposal.note = note;
    state.proposals.push(proposal);
    list.append(item);
  }

  function applyProposal(proposal) {
    if (MG.doc.settings?.readOnly || panel.hidden || state.run || !state.proposals.includes(proposal) || proposal.row.dataset.state) return;
    const range = resolve(proposal, true);
    if (!range) { stale(proposal); return; }
    const { unit, start, end, change } = proposal;
    const from = start + change.skip;
    const before = unit.owner.text[unit.index];
    const expected = before.slice(0, from) + change.next + before.slice(from + change.old.length);
    const expectedBlock = unit.owner.text.map((text, i) => i === unit.index ? expected : text).join("");
    if (!window.MGFind?.writeRange) { MG.toast("제안을 적용하지 못했습니다.", "warn"); return; }
    MG.record();
    const oldHTML = unit.owner.block.innerHTML;
    const caret = window.MGFind.writeRange(range, change.next);
    if (segments(unit.owner.block).map(s => s.text).join("") !== expectedBlock) {
      if (unit.owner.block.innerHTML !== oldHTML) { MG.commit(); MG.undo(); }
      stale(proposal);
      MG.toast("제안을 정확히 적용하지 못했습니다.", "warn");
      return;
    }
    if (caret?.node && editor.contains(caret.node)) {
      const collapsed = document.createRange();
      collapsed.setStart(caret.node, caret.offset);
      collapsed.collapse(true);
      if (host.platform === "android") MG.ui.lastRange = collapsed;
      else MG.selectRange(collapsed);
    }
    MG.commit();
    proposal.row.dataset.state = "applied";
    proposal.row.querySelectorAll("button").forEach(b => { b.disabled = true; });
    proposal.note.textContent = "적용했습니다.";
    CSS.highlights?.delete("ai-proof-focus");
    unit.owner.text[unit.index] = expected;
    const offset = change.next.length - change.old.length;
    for (const other of state.proposals) {
      if (other === proposal || other.row.dataset.state || other.unit.owner !== unit.owner || other.unit.index !== unit.index) continue;
      if (other.start >= end) { other.start += offset; other.end += offset; }
      else if (other.end > start) stale(other);
    }
    markSuggestions();
  }

  function open(mode = "writing") {
    const nextMode = Object.hasOwn(MODES, mode) ? mode : "writing";
    if (!panel.hidden && state.mode === nextMode && state.turn === MG.doc.turn) return;
    const selection = selectionRange();
    opener = document.activeElement?.closest("button");
    if (workspace.classList.contains("with-peer-review")) window.MGPeerReview.close();
    MG.setInspector(null);
    if (state.turn !== MG.doc.turn || state.mode !== nextMode) {
      cancel(false);
      clearResults();
      state.mode = nextMode;
      state.turn = MG.doc.turn;
      setStatus("");
    }
    state.selection = selection;
    state.scope = selection ? "selection" : "document";
    panel.hidden = false;
    workspace.classList.add("with-ai-proof");
    refreshProviders();
    MG.renderPage();
    syncControls();
    markSuggestions();
    panel.querySelector("h2").tabIndex = -1;
    panel.querySelector("h2").focus({ preventScroll: true });
  }

  function close(restoreFocus = false) {
    if (panel.hidden) return;
    cancel();
    statusToken++; catalogToken++;
    panel.hidden = true;
    removeSuggestions();
    workspace.classList.remove("with-ai-proof");
    CSS.highlights?.delete("ai-proof-focus");
    MG.renderPage();
    if (restoreFocus) {
      const target = opener?.isConnected && opener.getClientRects().length ? opener : document.querySelector('[data-tool-id="ai-proof"]');
      target?.focus({ preventScroll: true });
    }
  }
  new MutationObserver(() => {
    if (!panel.hidden && (workspace.classList.contains("with-inspector") || workspace.classList.contains("with-peer-review"))) close();
  }).observe(workspace, { attributes: true, attributeFilter: ["class"] });
  panel.addEventListener("click", e => {
    const mode = e.target.closest("[data-ai-proof-mode]")?.dataset.aiProofMode;
    const scope = e.target.closest("[data-ai-proof-scope]")?.dataset.aiProofScope;
    if (mode || scope) {
      if (state.run) return;
      if (mode) state.mode = mode;
      if (scope) state.scope = scope;
      clearResults(); syncControls(); setStatus("");
      return;
    }
    const action = e.target.closest("[data-ai-proof-action]")?.dataset.aiProofAction;
    if (action === "add-model" && !state.run) {
      const target = selectedTarget();
      if (!target) { noteModel("추가할 AI와 모델을 선택해 주세요."); return; }
      if (reviewers.some(r => r.model.toLowerCase() === target.model.toLowerCase())) { noteModel("이미 추가한 모델입니다."); return; }
      reviewers.push(target); noteModel(); drawReviewers(); clearResults(); setStatus("");
    } else if (action === "start") start();
    else if (action === "cancel") cancel();
    else if (action === "close") close(true);
    else if (action === "connect") MG.openAISetup(providerPick.value || undefined);
    else if (action === "refresh" && !state.run) refreshProviders();
  });
  providerPick.addEventListener("change", () => { statusToken++; refreshModels(); });
  panel.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (state.run) cancel(); else close(true); } });
  function rememberSelectedText() {
    if (panel.hidden || state.run) return;
    const active = MG.activeRange();
    state.selection = active && !active.collapsed && active.toString().trim() ? active.cloneRange() : null;
    syncControls();
  }
  editor.addEventListener("pointerup", rememberSelectedText);
  editor.addEventListener("keyup", rememberSelectedText);
  // 직접 입력은 즉시, 스크립트 편집은 실행 취소 기록이 끝난 후 같은 문단의 원문을 다시 대조한다.
  editor.addEventListener("input", () => { if (marked.length) markSuggestions(); });
  document.addEventListener("mg:history", event => {
    if (state.turn !== MG.doc.turn) {
      if (state.turn !== -1) {
        cancel(false);
        clearResults();
        state.selection = null;
        state.turn = -1;
        setStatus("");
      }
      return;
    }
    // 되돌리기·다시 실행은 문단 요소를 재사용할 수 있다. 연결 상태만으로 이전 교정의 유효성을 판단하지 않는다.
    const restored = event.detail?.restored === true;
    const pending = restored && (state.run || ["clean", "partial", "success"].includes(status.dataset.state));
    if (restored) {
      removeSuggestions();
      state.selection = null;
      cancel(false);
      syncControls();
    } else if (!panel.hidden && state.proposals.length) queueMicrotask(markSuggestions);
    const invalid = state.proposals.filter(proposal => proposal.row.dataset.state !== "stale" &&
      (restored || !editor.contains(proposal.unit.owner.block)));
    if (!invalid.length && !pending) return;
    invalid.forEach(stale);
    CSS.highlights?.delete("ai-proof-focus");
    if (!state.run) setStatus("원문이 바뀌었습니다. 다시 검토해 주세요.", "stale");
  });
  document.addEventListener("mg:page", () => { if (!panel.hidden && state.turn !== MG.doc.turn) close(); });
  window.MGAIProof = { open, close, offerAt };
})();
