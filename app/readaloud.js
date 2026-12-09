// 읽어 주기(Folane에서 옮김): 문서나 고른 부분을 문장마다 소리 내어 읽고, 읽는 문장을 칠해 따라가게 한다.
// 목소리: 기기 목소리(무료·인터넷 없이) · Gemini 목소리 · ChatGPT 목소리(요금 안내). Claude·Grok은 목소리 기능이 없다.
(() => {
  "use strict";
  const MG = window.MG;
  const { $, esc, icon, host, editor, canvas } = MG;
  const SPEEDS = [0.8, 1, 1.2, 1.5, 2];
  const SEEK_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
  const AUDIO_CACHE_LIMIT = 48;
  // 읽지 않는 것: AI 초안·차트·도형·수식·그림(SVG)·각주 표시·지운 글(변경 추적)
  const SKIP = ".mg-ai-draft, .mg-ai-imgwait, .mg-chart, .mg-shape, .mg-eq, svg, math, [data-note], sup.note-ref, .trk-del, script, style, template";
  const INLINE = /^(inline|inline-block|inline-flex|inline-grid|inline-table|contents|ruby|ruby-base|ruby-text|ruby-base-container|ruby-text-container)$/;
  // 문장: 마침표·물음표·느낌표·줄 바꿈에서 나눈다. 3.5처럼 숫자 사이 점은 나누지 않는다
  const SENTENCE = /(?:[^.!?。…\n]|\.(?=\d))+(?:[.!?。…]+["'”’)\]」』]*)?/g;

  const st = {
    open: false, playing: false, list: [], at: 0, speed: Number(localStorage.getItem("mg.read.speed")) || 1,
    cfg: null, audio: null, cache: new Map(), token: 0, dirty: false, utter: null,
    seek: null, ended: false, turn: null, openRequest: 0,
    want: { kind: "auto" }, scope: "", empty: "", picking: null,
  };

  // ---------------------------------------------------------------- 글 덩어리·문장 나누기
  // 2.6.32: 글자 노드를 가장 가까운 '블록' 조상(문단·제목·목록 항목·칸·div …)으로 묶는다. 2.6.31까지는 p·h·li·td 같은
  // 정해진 태그 안의 글만 읽어서, 웹·AI에서 붙여 넣어 <div>에 든 글은 있어도 '읽을 글이 없어요'가 떴다
  function textRuns() {
    const kinds = new Map();
    const kindOf = (el) => {
      let k = kinds.get(el);
      if (!k) { const d = getComputedStyle(el).display; k = d === "none" ? "hidden" : INLINE.test(d) ? "inline" : "block"; kinds.set(el, k); }
      return k;
    };
    const blockOf = (node) => {
      for (let el = node.parentElement; el && el !== editor; el = el.parentElement) {
        const k = kindOf(el);
        if (k === "hidden") return null;
        if (k === "block") return el;
      }
      return editor;
    };
    const runs = [];
    let cur = null;
    const walk = document.createTreeWalker(editor, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT
        : n.matches(SKIP) ? NodeFilter.FILTER_REJECT : n.tagName === "BR" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    });
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType !== Node.TEXT_NODE) { if (cur) cur.text += "\n"; continue; } // 줄 바꿈(Shift+Enter)은 문장 경계(예전엔 앞뒤 줄을 붙여 읽었다)
      if (!n.data) continue;
      const block = blockOf(n);
      if (!block) continue;
      if (!cur || cur.block !== block) { cur = { block, text: "", map: [] }; runs.push(cur); }
      cur.map.push({ n, at: cur.text.length });
      cur.text += n.data;
    }
    return runs;
  }
  function sentencesOf(run, limit) {
    const { text, map } = run;
    const out = [];
    const pos = (i) => {
      let lo = 0, hi = map.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (map[mid].at <= i) lo = mid; else hi = mid - 1; }
      const { n, at } = map[lo];
      return [n, Math.min(n.data.length, Math.max(0, i - at))];
    };
    const re = new RegExp(SENTENCE.source, "g");
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!m[0]) { re.lastIndex++; continue; }
      let s = m.index, e = m.index + m[0].length;
      while (s < e && /\s/.test(text[s])) s++;
      while (e > s && /\s/.test(text[e - 1])) e--;
      if (e <= s || !/[\p{L}\p{N}]/u.test(text.slice(s, e))) continue;
      if (limit && (e <= limit.from || s >= limit.to)) continue;
      if (limit) { s = Math.max(s, limit.from); e = Math.min(e, limit.to); }
      const r = document.createRange();
      const [sn, so] = pos(s), [en, eo] = pos(e);
      try { r.setStart(sn, so); r.setEnd(en, eo); } catch { continue; }
      const said = text.slice(s, e).replace(/​/g, "").replace(/\s+/g, " ").trim();
      if (said) out.push({ range: r, text: said, block: run.block });
    }
    return out;
  }
  // 고른 범위가 이 덩어리의 몇 번째 글자부터 몇 번째까지인지
  function clip(run, r) {
    let from = null, to = null;
    for (const { n, at } of run.map) {
      if (r.comparePoint(n, n.data.length) < 0) continue; // 고른 곳보다 앞
      if (r.comparePoint(n, 0) > 0) break; // 고른 곳보다 뒤
      const s = r.startContainer === n ? r.startOffset : 0;
      const e = r.endContainer === n ? r.endOffset : n.data.length;
      if (from === null) from = at + s;
      to = at + e;
    }
    return from === null || to <= from ? null : { from, to };
  }
  function editorRange() {
    const sel = window.getSelection();
    const r = sel?.rangeCount ? sel.getRangeAt(0) : null;
    return r && editor.contains(r.startContainer) && editor.contains(r.endContainer) ? r : null;
  }
  const pickedText = (r) => Boolean(r && !r.collapsed && r.toString().trim());
  function pageOf(range) {
    const raw = [...range.getClientRects()].find((x) => x.height > 0) || range.getBoundingClientRect();
    if (!raw || (!raw.width && !raw.height)) return null;
    const r = MG.scaledEditorRect ? MG.scaledEditorRect(raw) : raw;
    return MG.pageAtPoint ? MG.pageAtPoint(r.left + 1, r.top + r.height / 2) : 1;
  }
  const pageCount = () => Math.max(1, MG.ui?.pages || 1);
  // 지금 화면에 보이는 쪽(화면 위쪽 40% 높이에 걸린 쪽)
  function viewPage() {
    if (!MG.pageAtPoint) return null;
    const c = (MG.canvas || editor.parentElement).getBoundingClientRect(), e = editor.getBoundingClientRect();
    if (!c.height || !e.width) return null;
    const x = Math.min(Math.max(c.left + c.width / 2, e.left + 1), e.right - 1);
    return MG.pageAtPoint(x, c.top + c.height * 0.4);
  }
  const pagesLabel = (from, to) => (from === to ? `${from}쪽` : `${from}~${to}쪽`);
  // 읽을 범위(st.want): auto(고른 글 → 커서 자리 → 처음부터) · all · selection · caret · pages · from(누른 문단부터) · only(누른 문단 하나)
  function build(want = st.want) {
    const runs = textRuns();
    const live = editorRange();
    const kind = want?.kind || "auto";
    if (kind === "selection" || (kind === "auto" && pickedText(live))) {
      const r = kind === "selection" ? want.range : live;
      const list = [];
      for (const run of runs) { const c = r && clip(run, r); if (c) list.push(...sentencesOf(run, c)); }
      return { list, first: 0, scope: "고른 글", empty: "고른 곳에 읽을 글이 없어요." };
    }
    const all = runs.flatMap((run) => sentencesOf(run));
    if (!all.length) return { list: [], first: 0, scope: "문서 전체", empty: "문서에 읽을 글이 없어요." };
    if (kind === "only") {
      const list = all.filter((x) => x.block === want.block || want.block.contains(x.range.startContainer));
      return { list, first: 0, scope: "문단 하나", empty: "그 문단에는 읽을 글이 없어요." };
    }
    if (kind === "pages") {
      const from = Math.min(want.from, want.to), to = Math.max(want.from, want.to);
      const list = all.filter((x) => { const p = pageOf(x.range); return p != null && p >= from && p <= to; });
      return { list, first: 0, scope: pagesLabel(from, to), empty: `${pagesLabel(from, to)}에는 읽을 글이 없어요.` };
    }
    let point = null;
    if (kind === "from") { point = document.createRange(); point.setStart(want.block, 0); }
    else if (kind === "caret") point = want.point;
    else if (kind === "auto" && live?.collapsed) point = live;
    let first = 0;
    if (point) {
      for (const x of all) { try { x.before = point.comparePoint(x.range.endContainer, x.range.endOffset) <= 0; } catch { x.before = false; } }
      first = all.findIndex((x) => !x.before);
      if (first < 0) { first = 0; for (const x of all) x.before = false; }
    }
    const scope = kind === "from" ? "누른 문단부터" : first ? "커서부터" : "문서 전체";
    return { list: all, first, scope, empty: "문서에 읽을 글이 없어요." };
  }

  // ---------------------------------------------------------------- 칠하기·따라가기
  const hl = typeof Highlight === "function" ? new Highlight() : null;
  if (hl) CSS.highlights.set("mg-read", hl);
  function mark(i, follow = true) {
    if (!hl) return;
    hl.clear();
    const s = st.list[i];
    if (!s) return;
    hl.add(s.range);
    if (!follow) return;
    const rect = s.range.getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    if (rect.top < c.top + 60 || rect.bottom > c.bottom - 110) canvas.scrollBy({ top: rect.top - c.top - c.height * 0.35, behavior: "smooth" });
  }

  // ---------------------------------------------------------------- 목소리
  const deviceSpeech = () => window.speechSynthesis;
  const deviceVoices = () => deviceSpeech()?.getVoices() || [];
  const canSpeakOnDevice = () => Boolean(deviceSpeech() && window.SpeechSynthesisUtterance);
  function deviceVoice() {
    const all = deviceVoices();
    const want = localStorage.getItem("mg.read.voice");
    return all.find((v) => v.name === want) || all.find((v) => /^ko/i.test(v.lang) && /natural|online/i.test(v.name)) || all.find((v) => /^ko/i.test(v.lang)) || all[0] || null;
  }
  async function loadCfg() {
    let r;
    try { r = await host.speech?.settings?.(); } catch { /* 기기 목소리 사용 */ }
    st.cfg = r && r.ok ? r : { engine: "device", engines: {} };
    return st.cfg;
  }
  const useAI = () => host.speech?.synthesize && st.cfg && st.cfg.engine !== "device" && st.cfg.ready;
  const voiceEngineName = engine => ({ gemini: "Gemini", openai: "ChatGPT", xai: "Grok", supertonic: "무료 AI 목소리" }[engine] || "AI");
  const voiceLabel = () => {
    if (useAI()) { const v = st.cfg.voices?.find((x) => x.id === st.cfg.voice); return `${voiceEngineName(st.cfg.engine)} · ${(v?.label || st.cfg.voice || "").split(" · ")[0]}`; }
    if (!canSpeakOnDevice()) return "음성 지원 없음";
    const v = deviceVoice();
    return `기기 · ${v ? v.label || v.name.replace(/^Microsoft\s+/i, "").replace(/\s*-\s*Korean.*$/i, "").replace(/\s*\(.*\)$/, "") : "기본"}`;
  };
  // AI 목소리는 짧은 문장을 묶어 받아 다음 것까지 미리 받아 둔다
  function fetchAudio(i) {
    const s = st.list[i];
    if (!s) return Promise.resolve(null);
    const cached = st.cache.get(i);
    if (cached) {
      st.cache.delete(i);
      st.cache.set(i, cached);
      return cached;
    }
    const request = host.speech.synthesize(s.text, {}).then((r) => {
      if (!r || !r.ok) throw new Error(r?.error || "목소리를 받지 못했어요");
      return `data:${r.mime};base64,${r.data}`;
    }).catch((err) => {
      if (st.cache.get(i) === request) st.cache.delete(i);
      throw err;
    });
    st.cache.set(i, request);
    if (st.cache.size > AUDIO_CACHE_LIMIT) st.cache.delete(st.cache.keys().next().value);
    return request;
  }

  // ---------------------------------------------------------------- 재생
  function stopSound() {
    st.token++;
    host.speech?.cancel?.();
    if (st.audio) { st.audio.onended = null; st.audio.pause(); st.audio = null; }
    st.utter = null;
    try { deviceSpeech()?.cancel(); } catch { /* 없음 */ }
  }
  async function speak(i) {
    const token = ++st.token;
    if (i >= st.list.length) { finish(); return; }
    st.at = i;
    mark(i);
    paint();
    const s = st.list[i];
    if (host.platform === "android" && st.cfg?.engine !== "device" && !st.cfg?.ready) {
      pause();
      MG.toast("선택한 AI 목소리를 연결하거나 기기 목소리를 골라 주세요.", "warn");
      return;
    }
    if (useAI()) {
      try {
        const url = await fetchAudio(i);
        if (token !== st.token || !st.playing) return;
        const a = new Audio(url);
        a.playbackRate = st.speed;
        a.preservesPitch = true;
        st.audio = a;
        a.onended = () => { if (token === st.token && st.playing) speak(i + 1); };
        await a.play();
        if (token === st.token && st.playing) fetchAudio(i + 1).catch(() => {});
      } catch (err) {
        if (token !== st.token) return;
        if (host.platform === "android") {
          pause();
          MG.toast(`AI 목소리로 읽지 못했어요. ${err.message}`, "warn");
          return;
        }
        MG.toast(`AI 목소리로 읽지 못해 기기 목소리로 읽어요 — ${err.message}`, "warn");
        st.cfg = { ...st.cfg, engine: "device" };
        paint();
        speak(i);
      }
      return;
    }
    if (!canSpeakOnDevice()) {
      pause();
      MG.toast("이 기기에서는 글을 소리 내어 읽는 기능을 지원하지 않아요.", "warn");
      return;
    }
    const u = new SpeechSynthesisUtterance(s.text);
    const v = deviceVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "ko-KR";
    u.rate = st.speed;
    u.onend = () => { if (token === st.token && st.playing) speak(i + 1); };
    u.onerror = (e) => { if (token === st.token && e.error !== "interrupted" && e.error !== "canceled") { MG.toast("기기 목소리로 읽지 못했어요.", "warn"); pause(); } };
    st.utter = u;
    deviceSpeech().speak(u);
  }
  function finish() {
    st.playing = false;
    st.ended = true;
    hl?.clear();
    paint();
    MG.toast("끝까지 읽었어요.");
  }
  function prepareList() {
    if (st.dirty) {
      const b = build();
      st.list = b.list; st.at = b.first || 0; st.scope = b.scope; st.empty = b.empty; st.cache.clear(); st.dirty = false;
      st.ended = false;
    }
    return st.list.length;
  }
  function play() {
    if (!prepareList()) { paint(); MG.toast(st.empty || "읽을 글이 없어요.", "warn"); return; }
    st.seek = null;
    if (st.ended) st.at = 0;
    st.ended = false;
    st.playing = true;
    speak(st.at);
  }
  function pause() {
    const wasSeeking = st.seek;
    if (wasSeeking) canceledPointer = wasSeeking.pointerId;
    st.seek = null;
    st.playing = false;
    stopSound();
    if (wasSeeking) mark(st.at, false);
    paint();
  }
  function moveReadHead(i) {
    st.at = i;
    st.ended = false;
    if (st.playing) speak(i); else { mark(i); paint(); }
  }
  function seekTo(i) {
    if (!prepareList()) { paint(); return; }
    const n = Math.max(0, Math.min(st.list.length - 1, i));
    if (n === st.at && !st.seek) { paint(); return; }
    st.seek = null;
    stopSound();
    moveReadHead(n);
  }
  function step(d) {
    if (prepareList()) seekTo(st.at + d);
  }
  function setSpeed() {
    st.speed = SPEEDS[(SPEEDS.indexOf(st.speed) + 1) % SPEEDS.length] || 1;
    localStorage.setItem("mg.read.speed", String(st.speed));
    if (st.audio) st.audio.playbackRate = st.speed;
    else if (st.playing && !st.seek) { stopSound(); speak(st.at); }
    paint();
  }

  // ---------------------------------------------------------------- 막대
  const bar = document.createElement("div");
  bar.className = "read-bar";
  bar.hidden = true;
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "읽어 주기");
  document.body.append(bar);
  bar.innerHTML = `
    <span class="rb-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    <button type="button" class="rb-btn" data-rb="prev" title="앞 문장">${icon("backSentence")}</button>
    <button type="button" class="rb-play" data-rb="play" title="읽기 (${MG.shortcutLabel("Ctrl+Shift+R")})"></button>
    <button type="button" class="rb-btn" data-rb="next" title="다음 문장">${icon("nextSentence")}</button>
    <div class="rb-mid">
      <div class="rb-line"><button type="button" class="rb-scope" data-rb="scope" aria-haspopup="dialog" aria-expanded="false" title="읽을 범위 고르기"><span></span>${icon("chevronDown")}</button><span class="rb-count"></span></div>
      <input type="range" class="rb-seek" min="1" max="1" value="1" step="1" aria-label="읽을 문장 위치" disabled>
    </div>
    <span class="rb-preview" hidden aria-hidden="true"></span>
    <button type="button" class="rb-chip rb-speed" data-rb="speed" title="빠르기"></button>
    <button type="button" class="rb-chip rb-voice" data-rb="voice" title="목소리 고르기"></button>
    <button type="button" class="rb-btn" data-rb="file" title="읽은 소리를 파일로 저장">${icon("download")}</button>
    <button type="button" class="rb-btn" data-rb="close" title="닫기 (Esc)">${icon("close")}</button>`;
  const seekBar = bar.querySelector(".rb-seek");
  const previewLabel = bar.querySelector(".rb-preview");
  const countLabel = bar.querySelector(".rb-count");
  let canceledPointer = null;
  function paintPosition() {
    const n = st.list.length;
    const at = st.seek?.at ?? st.at;
    const position = n ? `${at + 1} / ${n} 문장` : "준비";
    countLabel.textContent = position;
    if (Number(seekBar.max) !== Math.max(1, n)) seekBar.max = Math.max(1, n);
    if (seekBar.valueAsNumber !== at + 1) seekBar.value = at + 1;
    if (seekBar.disabled !== (n < 2)) seekBar.disabled = n < 2;
    seekBar.setAttribute("aria-valuetext", n ? position : "읽을 문장 없음");
    seekBar.style.setProperty("--read-progress", n > 1 ? `${100 * at / (n - 1)}%` : "0%");
    previewLabel.hidden = !st.seek;
    previewLabel.textContent = st.seek ? st.list[at]?.text || "" : "";
  }
  function paint() {
    bar.classList.toggle("playing", st.playing);
    bar.querySelector(".rb-play").innerHTML = icon(st.playing ? "pause" : "play");
    bar.querySelector(".rb-play").title = st.playing ? "멈추기" : "읽기";
    bar.querySelector(".rb-scope span").textContent = st.picking ? (st.picking === "only" ? "읽을 문단을 누르세요" : "시작할 문단을 누르세요") : st.scope || "문서 전체";
    bar.classList.toggle("picking", Boolean(st.picking));
    bar.querySelector(".rb-speed").textContent = `${st.speed}×`;
    const voice = bar.querySelector(".rb-voice");
    voice.textContent = voiceLabel();
    voice.title = `목소리 고르기 · ${voice.textContent}`;
    paintPosition();
  }
  function beginSeek(pointerId) {
    if (st.seek) return;
    if (prepareList() < 2) { paint(); return; }
    st.seek = { pointerId, at: st.at };
    if (st.playing) stopSound();
    paintPosition();
  }
  function settleSeek(commit) {
    if (!st.seek) return;
    if (!commit) canceledPointer = st.seek.pointerId;
    const at = commit ? st.seek.at : st.at;
    st.seek = null;
    if (!commit && st.ended) {
      hl?.clear();
      paint();
      return;
    }
    moveReadHead(at);
  }
  function readPosition() {
    if (!st.open) return;
    if (canceledPointer !== null) { paintPosition(); return; }
    const at = seekBar.valueAsNumber - 1;
    if (!st.seek) { seekTo(at); return; }
    st.seek.at = at;
    mark(at, false);
    paintPosition();
  }
  seekBar.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canceledPointer = null;
    beginSeek(e.pointerId);
  });
  seekBar.addEventListener("input", readPosition);
  seekBar.addEventListener("change", readPosition);
  window.addEventListener("pointerup", (e) => {
    if (canceledPointer === e.pointerId) setTimeout(() => { if (canceledPointer === e.pointerId) canceledPointer = null; }, 0);
    const seek = st.seek;
    if (seek?.pointerId !== e.pointerId) return;
    // range의 마지막 기본 입력 이벤트가 먼저 위치를 갱신하게 둔다.
    setTimeout(() => { if (st.seek === seek) settleSeek(true); }, 0);
  }, true);
  window.addEventListener("pointercancel", (e) => {
    if (st.seek?.pointerId === e.pointerId) settleSeek(false);
    if (canceledPointer === e.pointerId) canceledPointer = null;
  }, true);
  window.addEventListener("blur", () => { settleSeek(false); canceledPointer = null; });
  seekBar.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && st.seek) { e.preventDefault(); e.stopPropagation(); settleSeek(false); }
    else if (SEEK_KEYS.has(e.key)) beginSeek(null);
  });
  seekBar.addEventListener("keyup", (e) => { if (SEEK_KEYS.has(e.key) && st.seek?.pointerId === null) settleSeek(true); });
  seekBar.addEventListener("blur", () => { if (st.seek?.pointerId === null) settleSeek(true); });
  bar.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rb]");
    if (!b) return;
    const k = b.dataset.rb;
    if (k === "play") (st.playing ? pause : play)();
    else if (k === "prev") step(-1);
    else if (k === "next") step(1);
    else if (k === "speed") setSpeed();
    else if (k === "voice") voiceSheet();
    else if (k === "file") saveFile();
    else if (k === "close") close();
    else if (k === "scope") { if (st.picking) endPick(); else if (menu.hidden) { captureMenuRange(); showScopeMenu(); } else hideScopeMenu(); }
  });

  // open(true|false) 또는 open({ autoplay, choose, want }): choose면 읽을 범위 고르기 창을 먼저 띄운다(2.6.32)
  async function open(opts = true) {
    const o = opts && typeof opts === "object" ? opts : { autoplay: opts !== false };
    if (o.choose) captureMenuRange();
    const request = ++st.openRequest;
    endPick(false);
    hideScopeMenu();
    if (st.playing || st.seek || st.audio) pause();
    st.want = o.want || { kind: "auto" };
    if (!st.open) {
      canceledPointer = null;
      st.open = true;
      bar.hidden = false;
      bar.classList.remove("leaving");
      document.body.classList.add("reading");
    }
    st.turn = MG.doc.turn;
    st.dirty = true;
    prepareList();
    paint();
    if (o.choose) showScopeMenu();
    await loadCfg();
    if (!st.open || request !== st.openRequest || st.turn !== MG.doc.turn) return;
    paint();
    if (o.autoplay && !o.choose) play();
  }
  function close() {
    st.openRequest++;
    hideScopeMenu();
    endPick(false);
    pause();
    hl?.clear();
    st.open = false;
    st.list = [];
    st.at = 0;
    st.ended = false;
    st.want = { kind: "auto" };
    st.cache.clear();
    paintPosition();
    bar.classList.add("leaving");
    document.body.classList.remove("reading");
    setTimeout(() => { if (!st.open) bar.hidden = true; }, 200);
  }
  function toggle() { if (st.open && st.playing) pause(); else if (st.open) play(); else open(true); }

  // 글을 고치면 문장 자리가 바뀌므로 다음 읽기 때 다시 나눈다. 쉬는 동안 커서를 옮기면 거기서부터 읽는다
  editor.addEventListener("input", () => { if (!st.open) return; if (st.playing || st.seek) pause(); st.dirty = true; hl?.clear(); });
  editor.addEventListener("pointerup", (e) => {
    if (st.picking) {
      if (e.pointerType === "touch") { st.pickTap = isTap(e) ? { x: e.clientX, y: e.clientY } : null; st.pickDown = null; return; }
      e.preventDefault();
      st.pickDown = null;
      pickAt(e.clientX, e.clientY, e.target, false);
      return;
    }
    if (st.open && !st.playing) { st.want = { kind: "auto" }; st.dirty = true; }
  });
  document.addEventListener("mg:page", () => { if (st.open && st.turn !== MG.doc.turn) close(); });
  document.addEventListener("keydown", (e) => {
    if (MG.primaryModifier(e) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "r") { e.preventDefault(); toggle(); return; }
    if (!st.open || e.target.closest?.("input, textarea, .sheet")) return;
    if (e.key === "Escape" && !document.getElementById("sheet").open) { e.preventDefault(); back(); }
  });
  deviceSpeech()?.addEventListener?.("voiceschanged", () => {
    if (st.open) paint();
    if (voiceSheetRedraw && $("sheet-form")?.querySelector(".rv-sheet [data-eng=device][aria-pressed=true]")) voiceSheetRedraw();
  });

  // ---------------------------------------------------------------- 읽을 범위 고르기(2.6.32)
  // 읽어 주기를 누르면 처음부터·커서 자리부터·고른 글·쪽 범위·누른 문단부터·문단 하나 가운데 고른다
  const menu = document.createElement("div");
  menu.className = "popover read-scope";
  menu.hidden = true;
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "읽을 범위");
  document.body.append(menu);
  const pickBox = document.createElement("div");
  pickBox.className = "read-pick-box";
  pickBox.hidden = true;
  pickBox.setAttribute("aria-hidden", "true");
  document.body.append(pickBox);
  const shorten = (t, n = 16) => { const x = String(t || "").replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n)}…` : x; };
  function blockAround(node) {
    for (let el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node; el && el !== editor; el = el.parentElement) {
      const d = getComputedStyle(el).display;
      if (d !== "none" && !INLINE.test(d)) return el;
    }
    return editor;
  }
  // 고르기 창을 여는 순간의 선택·커서를 잡아 둔다(창의 단추를 누르면 선택이 옮겨 가기도 한다)
  function captureMenuRange() {
    const r = editorRange() || (MG.ui?.lastRange && editor.contains(MG.ui.lastRange.startContainer) ? MG.ui.lastRange : null);
    st.menuRange = pickedText(r) ? r.cloneRange() : null;
    st.menuCaret = r ? r.cloneRange() : null;
    st.menuCaret?.collapse(true);
  }
  function caretPreview(point) {
    if (!point) return "";
    try {
      const block = blockAround(point.startContainer);
      const r = point.cloneRange();
      r.setEnd(block, block.childNodes.length);
      return shorten(r.toString()) || shorten(block.textContent);
    } catch { return ""; }
  }
  function showScopeMenu() {
    if (!st.open) return;
    const sel = st.menuRange, caret = st.menuCaret;
    const pages = pageCount();
    // 쪽 칸은 고른 글이 있는 쪽 → 지금 보고 있는 쪽 → 커서 쪽 순서로 미리 맞춰 둔다
    const here = Math.min(pages, Math.max(1, (sel && pageOf(sel)) || viewPage() || (caret && pageOf(caret)) || 1));
    const pageOptions = (on) => Array.from({ length: pages }, (_, i) => `<option value="${i + 1}"${i + 1 === on ? " selected" : ""}>${i + 1}쪽</option>`).join("");
    const caretText = caretPreview(caret);
    const chars = sel ? sel.toString().replace(/\s/g, "").length : 0;
    const item = (key, ic, title, sub, disabled = false) => `<button type="button" class="pm-item rs-item" data-scope="${key}"${disabled ? " disabled" : ""}>${icon(ic)}<span class="rs-text"><span class="rs-title">${esc(title)}</span><span class="rs-sub">${esc(sub)}</span></span></button>`;
    menu.innerHTML = `<div class="pm-title">읽을 범위</div>
      ${item("all", "doc", "처음부터 끝까지", "문서 전체")}
      ${item("caret", "cursor", "커서 자리부터", caretText ? `‘${caretText}’부터` : "본문을 누르면 고를 수 있어요", !caretText)}
      ${item("selection", "text", "고른 글만", chars ? `${chars.toLocaleString("ko-KR")}자` : "글을 끌어 고르면 고를 수 있어요", !chars)}
      <div class="pm-sep"></div>
      <div class="rs-pages" role="group" aria-label="쪽 범위">${icon("pageNumber")}<span class="rs-title">쪽</span>
        <select class="rs-select" data-page="from" aria-label="시작 쪽">${pageOptions(here)}</select><span class="rs-dash" aria-hidden="true">~</span>
        <select class="rs-select" data-page="to" aria-label="끝 쪽">${pageOptions(here)}</select>
        <button type="button" class="rs-go" data-scope="pages">읽기</button></div>
      <div class="pm-sep"></div>
      ${item("pick-from", "paraMark", "문단 눌러 시작하기", "누른 문단부터 끝까지")}
      ${item("pick-only", "paraShape", "문단 하나만", "누른 문단만")}`;
    menu.hidden = false;
    const selbar = document.getElementById("selbar");
    if (selbar) selbar.hidden = true;
    placeScopeMenu();
    requestAnimationFrame(placeScopeMenu);
    bar.querySelector('[data-rb="scope"]')?.setAttribute("aria-expanded", "true");
    if (matchMedia("(hover: hover)").matches) menu.querySelector(".rs-item:not(:disabled)")?.focus({ preventScroll: true });
  }
  // 읽기 막대는 left:50% + translateX(-50%)로 가운데에 놓인다. 들어오는 움직임(transform) 중에도 자리가 흔들리지 않게
  // getBoundingClientRect 대신 offset 값(움직임 전 자리)으로 잰다: 막대의 가운데 = offsetLeft
  function placeScopeMenu() {
    if (menu.hidden) return;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    const mid = bar.offsetWidth ? bar.offsetLeft : window.innerWidth / 2;
    const top = bar.offsetHeight ? bar.offsetTop : window.innerHeight - 60;
    const x = Math.min(Math.max(8, mid - w / 2), window.innerWidth - w - 8);
    const y = Math.max(8, top - h - 8);
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.style.maxHeight = `${Math.max(160, top - 16)}px`;
  }
  function hideScopeMenu() {
    if (menu.hidden) return;
    menu.hidden = true;
    bar.querySelector('[data-rb="scope"]')?.setAttribute("aria-expanded", "false");
  }
  function startWith(want) {
    if (st.playing || st.seek) pause();
    st.want = want;
    st.dirty = true;
    st.ended = false;
    play();
  }
  menu.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  menu.addEventListener("change", (e) => {
    const changed = e.target.closest("[data-page]");
    if (!changed) return;
    const from = menu.querySelector('[data-page="from"]'), to = menu.querySelector('[data-page="to"]');
    if (Number(from.value) > Number(to.value)) (changed === from ? to : from).value = changed.value;
  });
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-scope]");
    if (!b || b.disabled) return;
    const k = b.dataset.scope;
    hideScopeMenu();
    if (k === "pick-from" || k === "pick-only") { startPick(k === "pick-only" ? "only" : "from"); return; }
    if (k === "caret") startWith({ kind: "caret", point: st.menuCaret });
    else if (k === "selection") startWith({ kind: "selection", range: st.menuRange });
    else if (k === "pages") {
      const from = Number(menu.querySelector('[data-page="from"]')?.value) || 1, to = Number(menu.querySelector('[data-page="to"]')?.value) || from;
      startWith({ kind: "pages", from: Math.min(from, to), to: Math.max(from, to) });
    } else startWith({ kind: "all" });
  });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hideScopeMenu(); bar.querySelector('[data-rb="scope"]')?.focus({ preventScroll: true }); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...menu.querySelectorAll("button:not(:disabled), select")];
    const i = items.indexOf(document.activeElement);
    if (e.target.tagName === "SELECT") return;
    e.preventDefault();
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus({ preventScroll: true });
  });
  document.addEventListener("pointerdown", (e) => {
    if (menu.hidden || menu.contains(e.target) || e.target.closest?.('[data-rb="scope"], [data-tool-id="readaloud"]')) return;
    hideScopeMenu();
  }, true);
  window.addEventListener("resize", () => { placeScopeMenu(); if (st.picking) pickBox.hidden = true; });

  // 문단 눌러 고르기: 마우스는 올린 문단에 테를 두르고, 누르면 그 문단부터(또는 그 문단만) 읽는다. 누르는 동안 커서·자판은 움직이지 않는다
  function startPick(mode) {
    if (st.playing || st.seek) pause();
    st.pickSaved = editorRange()?.cloneRange() || null;
    st.picking = mode;
    // 휴대폰: 문단을 눌러도 자판이 올라오지 않게(고르는 동안만)
    st.pickInputMode = editor.getAttribute("inputmode");
    editor.setAttribute("inputmode", "none");
    // 손가락으로 쓰는 기기: 열려 있던 자판을 내려 문서가 넓게 보이게
    if (matchMedia("(pointer: coarse)").matches) { editor.blur(); host.hideKeyboard?.(); }
    document.body.classList.add("read-picking");
    paint();
  }
  function endPick(repaint = true) {
    if (!st.picking) return;
    st.picking = null;
    if (st.pickInputMode == null) editor.removeAttribute("inputmode"); else editor.setAttribute("inputmode", st.pickInputMode);
    document.body.classList.remove("read-picking");
    pickBox.hidden = true;
    if (repaint) paint();
  }
  function blockAtPoint(x, y, target) {
    const c = document.caretRangeFromPoint?.(x, y);
    const node = c && editor.contains(c.startContainer) ? c.startContainer : target && editor.contains(target) ? target : null;
    if (!node || (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest(SKIP)) return null;
    for (let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node; el && el !== editor; el = el.parentElement) {
      const d = getComputedStyle(el).display;
      if (d !== "none" && !INLINE.test(d) && el.textContent.trim()) return el;
    }
    return null;
  }
  function showPickBox(block) {
    if (!block) { pickBox.hidden = true; return; }
    const r = block.getBoundingClientRect();
    Object.assign(pickBox.style, { left: `${r.left - 5}px`, top: `${r.top - 3}px`, width: `${r.width + 10}px`, height: `${r.height + 6}px` });
    pickBox.dataset.label = st.picking === "only" ? "이 문단 읽기" : "여기부터 읽기";
    pickBox.hidden = false;
  }
  // 손가락으로 누른 것인지(끌어서 문서를 넘긴 게 아닌지)
  function isTap(e) {
    const d = st.pickDown;
    return Boolean(d && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 12 && e.timeStamp - d.t <= 700);
  }
  function pickAt(x, y, target, touch) {
    const block = blockAtPoint(x, y, target);
    if (!block) { MG.toast("글이 있는 문단을 눌러 주세요.", "warn"); return; }
    const mode = st.picking;
    if (touch) {
      // 손가락: 편집기에 초점이 가지 않게 했으니 자판도 올라오지 않는다. 혹시 모를 초점은 놓는다
      editor.blur();
      endPick(false);
      host.hideKeyboard?.();
    } else {
      endPick(false);
      // 마우스: 혹시 옮겨 간 커서는 고르기 전 자리로 돌려 둔다
      if (st.pickSaved) { try { MG.selectRange(st.pickSaved); } catch { /* 지워진 자리 */ } }
    }
    startWith({ kind: mode, block });
  }
  // 마우스는 mousedown을 막아야 커서·선택이 움직이지 않는다(pointerdown을 막아도 Chrome은 커서를 옮긴다)
  editor.addEventListener("pointerdown", (e) => { if (st.picking) { st.pickDown = { x: e.clientX, y: e.clientY, t: e.timeStamp }; e.stopPropagation(); } }, true);
  editor.addEventListener("mousedown", (e) => { if (st.picking) { e.preventDefault(); e.stopPropagation(); } }, true);
  // 손가락으로 누르면 pointerup 뒤에 mousedown·click이 따라오며 편집기에 초점이 간다 → 고르기는 click에서 끝내고 그 둘은 막는다
  editor.addEventListener("click", (e) => {
    if (!st.picking) return;
    e.preventDefault();
    e.stopPropagation();
    const tap = st.pickTap;
    st.pickTap = null;
    if (tap) pickAt(tap.x, tap.y, e.target, true);
  }, true);
  editor.addEventListener("pointermove", (e) => { if (st.picking && e.pointerType !== "touch") showPickBox(blockAtPoint(e.clientX, e.clientY, e.target)); });
  editor.addEventListener("pointerleave", () => { if (st.picking) pickBox.hidden = true; });
  canvas.addEventListener("scroll", () => { if (st.picking) pickBox.hidden = true; placeScopeMenu(); }, { passive: true });

  // 미니 도구 막대의 '읽기': 고른 글을 바로 읽는다
  function readSelection() {
    const live = editorRange();
    const r = pickedText(live) ? live : MG.ui?.lastRange && pickedText(MG.ui.lastRange) && editor.contains(MG.ui.lastRange.startContainer) ? MG.ui.lastRange : null;
    if (!r) { MG.toast("읽을 글을 먼저 끌어 고르세요.", "warn"); return; }
    open({ want: { kind: "selection", range: r.cloneRange() }, autoplay: true });
  }
  // Esc·안드로이드 뒤로 가기: 고르기 창 → 문단 고르기 → 읽기 막대 순서로 닫는다
  function back() {
    if (!menu.hidden) { hideScopeMenu(); return true; }
    if (st.picking) { endPick(); return true; }
    if (st.open) { close(); return true; }
    return false;
  }

  // ---------------------------------------------------------------- 파일로 저장
  async function saveFile() {
    if (!host.speech?.file) { MG.toast("이 기기에서는 읽은 소리를 파일로 저장할 수 없어요.", "warn"); return; }
    const b = st.list.length && !st.dirty ? st : build();
    const text = b.list.filter((x) => !x.before).map((x) => x.text).join(" ");
    const body = text || editor.innerText;
    if (!body.trim()) { MG.toast("저장할 글이 없어요.", "warn"); return; }
    MG.toast(useAI() ? "AI 목소리로 소리 파일을 만드는 중이에요…" : "기기 목소리로 소리 파일을 만드는 중이에요…");
    host.speech.onProgress?.(({ k, n }) => { if (n > 1) countLabel.textContent = `파일 만드는 중 ${k}/${n}`; });
    const r = await host.speech.file(body, MG.doc.title || "문결 읽기");
    paint();
    if (r?.cancelled) return;
    if (!r?.ok) { MG.toast(r?.error || "저장하지 못했어요.", "warn"); return; }
    MG.toast(`소리 파일로 저장했어요 — ${r.voice || ""}${r.fellBack ? " (AI 목소리가 안 돼 기기 목소리로 만들었어요)" : ""}`);
  }

  // ---------------------------------------------------------------- 목소리 고르기
  // 무료 AI 목소리 받기 상태는 창 밖에 둔다: 목소리 창을 닫았다 열어도 받는 중인 게 그대로 보이고, 두 번 받지 않는다(2.6.32)
  const freeInstall = { job: null, pct: 0, mb: 0, total: 0, redraw: null };
  const freeInstallText = () => (freeInstall.pct < 100 ? `받는 중 · ${freeInstall.mb}MB / 약 ${freeInstall.total}MB` : "마무리하는 중…");
  function paintFreeInstall() {
    const g = $("sheet-form")?.querySelector(".rv-model");
    if (!g || !freeInstall.job) return;
    const fill = g.querySelector(".rv-bar i"), sub = g.querySelector("[data-rv-sub]");
    if (fill) fill.style.width = `${freeInstall.pct}%`;
    if (sub) sub.textContent = freeInstallText();
    g.querySelector(".rv-bar")?.setAttribute("aria-valuenow", String(freeInstall.pct));
  }
  async function installFreeVoice(total) {
    if (freeInstall.job || !host.speech?.installFree) return;
    Object.assign(freeInstall, { pct: 0, mb: 0, total });
    host.speech.onInstallProgress?.((p) => {
      freeInstall.mb = p.mb;
      freeInstall.pct = p.done >= p.total ? 100 : Math.min(99, Math.round((p.mb / total) * 100));
      paintFreeInstall();
    });
    freeInstall.job = Promise.resolve(host.speech.installFree()).catch((e) => ({ ok: false, error: e?.message }));
    freeInstall.redraw?.();
    const r = await freeInstall.job;
    freeInstall.job = null;
    if (r?.ok) {
      await loadCfg().catch(() => null);
      MG.toast("무료 AI 목소리를 받았어요. 이제 인터넷 없이 읽을 수 있어요.");
    } else if (!r?.cancelled) {
      const message = r?.error || "모델을 받지 못했어요. 인터넷 연결을 확인해 주세요.";
      if ($("sheet-form")?.querySelector(".rv-model")) MG.sheetError(message); else MG.toast(message, "warn");
    }
    freeInstall.redraw?.(r?.ok ? st.cfg?.engines : null);
  }

  async function voiceSheet() {
    const cfg = await loadCfg();
    if (!host.speech?.save && !canSpeakOnDevice()) { MG.toast("이 기기에서는 읽어 주는 목소리를 고를 수 없어요.", "warn"); return; }
    let engine = host.speech?.save ? cfg.engine || "device" : "device";
    let model = cfg.model, voice = cfg.voice;
    let devVoice = deviceVoice()?.name || "";
    let speed = st.speed;
    let gender = "all";
    let removeArmed = false;
    let playingKey = null;
    const SAMPLE = "안녕하세요. 문결이 이 목소리로 글을 읽어 드릴게요.";
    const picked = (window.getSelection?.()?.toString() || "").replace(/\s+/g, " ").trim();
    let tryText = picked.length >= 4 ? picked.slice(0, 120) : SAMPLE;
    const engines = cfg.engines || {};
    const engineTabs = [["device", "기기 목소리", "speaker"]];
    if (host.speech?.save) {
      if (engines.supertonic) engineTabs.push(["supertonic", "무료 AI 목소리", "sparkles"]);
      engineTabs.push(["gemini", "Gemini"], ["openai", "ChatGPT"]);
      if (engines.xai) engineTabs.push(["xai", "Grok"]);
    }
    const TOTAL_MB = engines.supertonic?.sizeMB || 490;
    const android = window.MGAndroidSpeech || null;
    const ABOUT = {
      device: android ? `이 기기에 들어 있는 음성 엔진${android.info.engine ? `(${android.info.engine})` : ""}으로 읽어요. 받을 것 없이 바로, 인터넷 없이 읽어요.`
        : "이 기기(맥·윈도우·안드로이드)에 원래 들어 있는 음성이에요. 받을 것 없이 바로, 인터넷 없이 읽어요. 소리는 조금 기계적이에요.",
      supertonic: "오픈소스 AI 음성 모델을 한 번 받아 두고 이 기기 안에서 읽어요. 기기 목소리보다 사람 말투에 가깝고, 받은 뒤에는 인터넷·요금이 없어요.",
    };
    const form = () => $("sheet-form");
    const isSample = (key) => engine === "supertonic" && !(engines.supertonic || {}).ready && /^[FM]\d$/.test(key);
    const row = (kind, key, name, sub, selected) => `<div class="row rv-row${playingKey === key ? " playing" : ""}" role="radio" tabindex="0" aria-checked="${selected}" data-${kind}="${esc(key)}" data-key="${esc(key)}">
        <span class="rv-check">${icon("check")}</span>
        <span class="row-title"><span class="rv-name">${esc(name)}</span>${sub ? `<span class="row-sub">${esc(sub)}</span>` : ""}</span>
        <span class="rv-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        <button type="button" class="rv-play" data-try="${esc(key)}" title="${isSample(key) ? "샘플 듣기" : "들어 보기"}" aria-label="${esc(name)} 들어 보기">${icon(playingKey === key ? "stop" : "play")}</button>
      </div>`;
    const markPlaying = () => form()?.querySelectorAll(".rv-row").forEach((x) => {
      const on = x.dataset.key === playingKey;
      x.classList.toggle("playing", on);
      const t = x.querySelector(".rv-play"); if (t) t.innerHTML = icon(on ? "stop" : "play");
    });
    const stopPreview = () => { stopSound(); playingKey = null; markPlaying(); };
    const modelGroup = (e) => {
      if (engine !== "supertonic") return "";
      if (e.ready) return `<div class="group rv-model"><div class="row">
          <span class="row-icon">${icon("check")}</span>
          <span class="row-title">이 기기에 받아 둔 모델<span class="row-sub">Supertonic 3 · 약 ${TOTAL_MB}MB · 오픈소스(OpenRAIL-M)</span></span>
          <button type="button" class="btn danger" data-rv="remove">${removeArmed ? "한 번 더 누르면 지워요" : "모델 지우기"}</button></div></div>`;
      const busy = Boolean(freeInstall.job);
      const button = busy
        ? host.speech?.cancelInstall ? '<button type="button" class="btn" data-rv="cancel">멈추기</button>' : '<button type="button" class="btn primary" disabled>받는 중</button>'
        : '<button type="button" class="btn primary" data-rv="install">받기</button>';
      return `<div class="group rv-model"><div class="row">
          <span class="row-icon">${icon("download")}</span>
          <span class="row-title">모델 받기<span class="row-sub" data-rv-sub>${busy ? freeInstallText() : `약 ${TOTAL_MB}MB · 한 번만 받으면 돼요 · Wi-Fi에서 받으세요`}</span>${busy ? `<span class="rv-bar" role="progressbar" aria-label="모델 받는 중" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${freeInstall.pct}"><i style="width:${freeInstall.pct}%"></i></span>` : ""}</span>
          ${button}</div></div>`;
    };
    // 안드로이드 기기 목소리: 한국어 목소리 받기·음성 설정으로 바로 간다
    const deviceGroup = () => {
      if (engine !== "device" || !android) return "";
      return `<div class="group rv-device">
          <button type="button" class="row rv-action" data-rv="dev-install"><span class="row-icon">${icon("download")}</span><span class="row-title"><strong>한국어 목소리 받기</strong><span class="row-sub">음성 엔진에서 한국어 음성을 받아요</span></span><span class="row-chevron">${icon("chevronRight")}</span></button>
          <button type="button" class="row rv-action" data-rv="dev-settings"><span class="row-icon">${icon("gear")}</span><span class="row-title"><strong>음성 설정</strong><span class="row-sub">기본 음성 엔진과 빠르기를 바꿔요</span></span><span class="row-chevron">${icon("chevronRight")}</span></button>
        </div>`;
    };
    const deviceEmpty = () => {
      if (!android) return "이 기기에 설치된 목소리를 찾지 못했어요. 시스템 설정에서 한국어 목소리를 추가할 수 있어요.";
      const i = android.info;
      if (!i.loaded) return "목소리를 찾는 중이에요…";
      if (i.engineMissing) return "이 기기에 음성 엔진이 없어요. Play 스토어에서 ‘Google 음성 인식 및 합성’을 설치한 뒤 다시 여세요.";
      return "한국어 목소리가 아직 없어요. 위의 ‘한국어 목소리 받기’를 누르세요.";
    };
    const draw = () => {
      const e = engines[engine] || {};
      const devices = deviceVoices().slice().sort((a, b) => (/^ko/i.test(b.lang) - /^ko/i.test(a.lang)) || a.name.localeCompare(b.name));
      const models = e.models || [];
      if (engine !== "device" && !models.some((m) => m.id === model)) model = models[0]?.id;
      let voices = (e.voices || []).filter((v) => !v.only || v.only.includes(model));
      if (engine !== "device" && !voices.some((v) => v.id === voice)) voice = voices[0]?.id;
      const hasGender = voices.some((v) => /^[FM]\d/.test(v.id));
      if (hasGender && gender !== "all") voices = voices.filter((v) => v.id[0] === gender);
      const m = models.find((x) => x.id === model);
      const won = Number.isFinite(m?.perMinuteUSD) ? Math.round(m.perMinuteUSD * 1400) : null;
      const paid = engine !== "device" && engine !== "supertonic";
      const about = ABOUT[engine] || e.note || "";
      const listHTML = engine === "device"
        ? (devices.map((v) => row("dv", v.name, v.label || v.name.replace(/^Microsoft\s+/i, ""), `${v.lang}${v.localService ? " · 이 기기" : " · 온라인"}`, v.name === devVoice)).join("") || `<div class="row"><span class="row-title rv-empty">${esc(deviceEmpty())}</span></div>`)
        : voices.map((v) => row("av", v.id, v.label.split(" · ")[0], v.label.split(" · ")[1] || "", v.id === voice)).join("");
      MG.openSheet({
        wide: true,
        html: `<div class="sheet-body rv-sheet"><div class="sheet-head"><div class="sheet-glyph">${icon("speaker")}</div><h2>읽어 주는 목소리</h2><p class="lead">기기 목소리와 무료 AI 목소리는 모두 이 기기 안에서 읽어 요금이 없어요. Gemini·ChatGPT는 쓴 만큼 각 회사 요금이 나가요.</p></div>
          <div class="seg-mini grow rv-engines" role="tablist">${engineTabs.map(([k, l, ic]) => `<button type="button" data-eng="${k}" aria-pressed="${engine === k}">${ic ? icon(ic) : MG.brand(k)}<span>${l}</span></button>`).join("")}</div>
          <p class="rv-about">${esc(about)}${paid && !e.ready ? ` <button type="button" class="link-button" data-rv="key">${voiceEngineName(engine)} 키 넣기</button>` : ""}</p>
          ${modelGroup(e)}
          ${deviceGroup()}
          ${paid && models.length > 1 ? `<label class="field"><span>모델</span><select class="input" id="rv-model">${models.map((x) => `<option value="${esc(x.id)}"${x.id === model ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>` : ""}
          ${paid ? `<p class="rv-cost">${won == null ? (e.priceUrl ? '<button type="button" class="link-button" data-rv="price">공식 요금표</button>' : "API 사용량에 따라 요금이 부과돼요.") : `1분 약 ${won.toLocaleString("ko-KR")}원 · 1시간 약 ${(Math.round((won * 60) / 10) * 10).toLocaleString("ko-KR")}원${m?.free ? " · 무료 키 한도 안에서는 무료" : ""}${m?.note ? ` · ${esc(m.note)}` : ""}`}</p>` : ""}
          <div class="rv-sec"><span>목소리${engine === "supertonic" && !e.ready ? " · ▶ 샘플 듣기" : ""}</span>${hasGender ? `<div class="seg-mini rv-gender">${[["all", "전체"], ["F", "여성"], ["M", "남성"]].map(([k, l]) => `<button type="button" data-g="${k}" aria-pressed="${gender === k}">${l}</button>`).join("")}</div>` : ""}</div>
          <div class="group rv-list" role="radiogroup">${listHTML}</div>
          <div class="rv-sec"><span>들어 보기</span></div>
          <div class="group">
            <label class="row input-row"><span class="row-title">문장</span><input id="rv-text" maxlength="160" value="${esc(tryText)}" placeholder="들어 볼 문장"></label>
            <div class="row"><span class="row-title">빠르기</span><div class="seg-mini rv-speed">${SPEEDS.map((s) => `<button type="button" data-sp="${s}" aria-pressed="${s === speed}">${s}×</button>`).join("")}</div></div>
          </div></div>
          <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">이 목소리로 읽기</button></div>`,
        onSubmit: async () => {
          stopPreview();
          if (engine === "supertonic" && !e.ready) throw new Error("먼저 ‘받기’를 눌러 무료 AI 목소리 모델을 받아 주세요.");
          if (engine !== "device" && !e.ready) throw new Error(`${voiceEngineName(engine)} 키를 먼저 넣어 주세요.`);
          if (engine === "device") localStorage.setItem("mg.read.voice", devVoice);
          st.speed = speed; localStorage.setItem("mg.read.speed", String(speed));
          if (st.audio) st.audio.playbackRate = speed;
          const r = await host.speech?.save?.(engine === "device" ? { engine } : { engine, model, voice });
          if (r?.ok === false) throw new Error(r.error || "목소리 설정을 저장하지 못했어요.");
          if (r?.ok) st.cfg = r;
          st.cache.clear();
          paint();
          if (st.playing && !st.seek) { stopSound(); speak(st.at); }
        },
      });
      const f = form();
      f.querySelector("[data-sheet-cancel]")?.addEventListener("click", stopPreview, { capture: true });
      f.querySelectorAll("[data-eng]").forEach((b) => (b.onclick = () => { stopPreview(); engine = b.dataset.eng; gender = "all"; removeArmed = false; draw(); }));
      f.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => { gender = b.dataset.g; draw(); }));
      f.querySelectorAll("[data-sp]").forEach((b) => (b.onclick = () => {
        speed = Number(b.dataset.sp);
        f.querySelectorAll("[data-sp]").forEach((x) => x.setAttribute("aria-pressed", x === b));
        if (st.audio && playingKey) st.audio.playbackRate = speed;
      }));
      const txt = f.querySelector("#rv-text");
      txt?.addEventListener("input", () => { tryText = txt.value; });
      txt?.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); const sel = f.querySelector('.rv-row[aria-checked="true"]'); if (sel) preview(sel.dataset.key, sel); } });
      f.querySelector("#rv-model")?.addEventListener("change", (ev) => { model = ev.target.value; draw(); });
      const playUrl = (url, key) => {
        st.audio = new Audio(url);
        st.audio.playbackRate = speed;
        st.audio.onended = () => { if (playingKey === key) { playingKey = null; markPlaying(); } };
        st.audio.play().catch(() => { playingKey = null; markPlaying(); });
      };
      async function preview(key, el) {
        if (playingKey === key) { stopPreview(); return; }
        const text = (tryText || "").trim() || SAMPLE;
        stopPreview();
        if (el.dataset.dv != null) {
          const u = new SpeechSynthesisUtterance(text);
          const v = deviceVoices().find((x) => x.name === key);
          if (v) { u.voice = v; u.lang = v.lang; }
          u.rate = speed;
          u.onend = u.onerror = () => { if (playingKey === key) { playingKey = null; markPlaying(); } };
          playingKey = key; markPlaying();
          deviceSpeech().speak(u);
          return;
        }
        // 모델을 받기 전에는 앱에 든 짧은 샘플(같은 모델로 미리 만든 소리)을 들려준다
        if (isSample(key)) { playingKey = key; markPlaying(); playUrl(`voice-samples/${key}.webm`, key); return; }
        if (!(engines[engine] || {}).ready) { MG.sheetError(`${voiceEngineName(engine)} 키를 먼저 넣어 주세요.`); return; }
        playingKey = key; markPlaying(); el.classList.add("loading");
        const token = st.token;
        const r = await host.speech.synthesize(text, { engine, model, voice: key });
        el.classList.remove("loading");
        if (playingKey !== key || token !== st.token) return;
        if (!r?.ok) { playingKey = null; markPlaying(); MG.sheetError(r?.error || "들어 보기를 하지 못했어요."); return; }
        playUrl(`data:${r.mime};base64,${r.data}`, key);
      }
      const choose = (b) => {
        if (b.dataset.dv != null) devVoice = b.dataset.dv; else voice = b.dataset.av;
        f.querySelectorAll(".rv-row").forEach((x) => x.setAttribute("aria-checked", x === b));
      };
      f.querySelectorAll(".rv-row").forEach((b) => {
        b.onclick = (ev) => { choose(b); if (ev.target.closest(".rv-play")) preview(b.dataset.key, b); };
        b.ondblclick = () => preview(b.dataset.key, b);
        b.onkeydown = (ev) => {
          if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); choose(b); preview(b.dataset.key, b); }
          if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); const all = [...f.querySelectorAll(".rv-row")]; const n = all[all.indexOf(b) + (ev.key === "ArrowDown" ? 1 : -1)]; if (n) { n.focus(); choose(n); } }
        };
      });
      f.querySelector("[data-rv=install]")?.addEventListener("click", (ev) => {
        stopPreview();
        ev.currentTarget.disabled = true;
        installFreeVoice(TOTAL_MB);
      });
      f.querySelector("[data-rv=cancel]")?.addEventListener("click", (ev) => {
        ev.currentTarget.disabled = true;
        ev.currentTarget.textContent = "멈추는 중";
        host.speech?.cancelInstall?.();
      });
      f.querySelector("[data-rv=dev-install]")?.addEventListener("click", async () => {
        stopPreview();
        const r = await android.install();
        if (r?.ok === false) MG.sheetError(r.error || "음성 설정 화면을 열지 못했어요.");
      });
      f.querySelector("[data-rv=dev-settings]")?.addEventListener("click", async () => {
        stopPreview();
        const r = await android.settings();
        if (r?.ok === false) MG.sheetError(r.error || "음성 설정 화면을 열지 못했어요.");
      });
      f.querySelector("[data-rv=remove]")?.addEventListener("click", async (ev) => {
        if (!removeArmed) { removeArmed = true; ev.currentTarget.textContent = "한 번 더 누르면 지워요"; setTimeout(() => { if (removeArmed) { removeArmed = false; const b = form()?.querySelector("[data-rv=remove]"); if (b) b.textContent = "모델 지우기"; } }, 4000); return; }
        removeArmed = false;
        stopPreview();
        const r = await host.speech.removeFree?.();
        if (!r?.ok) { MG.sheetError(r?.error || "모델을 지우지 못했어요."); return; }
        const fresh = await loadCfg().catch(() => null);
        if (fresh?.engines) Object.assign(engines, fresh.engines);
        st.cache.clear();
        MG.toast(`무료 AI 목소리 모델을 지웠어요(약 ${TOTAL_MB}MB 확보). 필요하면 다시 받을 수 있어요.`);
        draw();
      });
      f.querySelector("[data-rv=key]")?.addEventListener("click", () => { stopPreview(); MG.closeSheet().then(() => MG.openAISetup(engine)); });
      f.querySelector("[data-rv=price]")?.addEventListener("click", () => host.openExternal?.(e.priceUrl));
      requestAnimationFrame(() => { const l = f.querySelector(".rv-list"), s = l?.querySelector('.rv-row[aria-checked="true"]'); if (l && s) l.scrollTop = Math.max(0, s.offsetTop - (l.clientHeight - s.offsetHeight) / 2); });
    };
    // 받기가 끝나거나 기기 목소리 목록이 바뀌면, 이 창이 아직 열려 있을 때만 다시 그린다(입력한 들어 보기 문장은 그대로)
    const redraw = (fresh) => {
      if (!form()?.querySelector(".rv-sheet")) { if (freeInstall.redraw === redraw) freeInstall.redraw = null; return; }
      if (fresh) Object.assign(engines, fresh);
      if (!devVoice) devVoice = deviceVoice()?.name || "";
      draw();
    };
    freeInstall.redraw = redraw;
    voiceSheetRedraw = redraw;
    draw();
  }
  let voiceSheetRedraw = null;

  // ---------------------------------------------------------------- 도구 줄
  document.addEventListener("mg:ready", () => {
    const R = window.MGRibbon;
    if (!R) return;
    const T = (id, label, ic, run, extra = {}) => ({ id, label, icon: ic, run, ...extra });
    const read = T("readaloud", "읽어 주기", "speaker", () => (st.open && !menu.hidden ? hideScopeMenu() : open({ choose: true })), { on: () => st.open });
    R.TABS.review.tools.push("|", read);
    R.TABS.tools.tools.splice(Math.max(0, R.TABS.tools.tools.length - 2), 0, read, "|");
    R.render();
  });

  window.MGRead = { open, close, toggle, play, pause, voiceSheet, readSelection, showScopeMenu, back, get state() { return st; } };
})();
