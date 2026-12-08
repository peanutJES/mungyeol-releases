// 읽어 주기(Folane에서 옮김): 문서나 고른 부분을 문장마다 소리 내어 읽고, 읽는 문장을 칠해 따라가게 한다.
// 목소리: 기기 목소리(무료·인터넷 없이) · Gemini 목소리 · ChatGPT 목소리(요금 안내). Claude·Grok은 목소리 기능이 없다.
(() => {
  "use strict";
  const MG = window.MG;
  const { $, esc, icon, host, editor, canvas } = MG;
  const SPEEDS = [0.8, 1, 1.2, 1.5, 2];
  const SEEK_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
  const AUDIO_CACHE_LIMIT = 48;
  const BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote, pre, figcaption, .caption";
  const SKIP = ".mg-ai-draft, .mg-ai-imgwait, .mg-chart, [data-note], sup.note-ref, .trk-del";

  const st = {
    open: false, playing: false, list: [], at: 0, speed: Number(localStorage.getItem("mg.read.speed")) || 1,
    cfg: null, audio: null, cache: new Map(), token: 0, dirty: false, utter: null,
    seek: null, ended: false, turn: null, openRequest: 0,
  };

  // ---------------------------------------------------------------- 문장 나누기
  function leafBlocks(root, range) {
    const all = [...root.querySelectorAll(BLOCKS)].filter((b) => !b.closest(SKIP) && !b.querySelector(BLOCKS));
    return range ? all.filter((b) => range.intersectsNode(b)) : all;
  }
  function sentencesOf(block, limit) {
    const map = [];
    let text = "";
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = walk.nextNode(); n; n = walk.nextNode()) { map.push({ n, at: text.length }); text += n.data; }
    const out = [];
    const pos = (i) => { let k = map.length - 1; while (k > 0 && map[k].at > i) k--; return [map[k].n, Math.min(map[k].n.data.length, i - map[k].at)]; };
    const re = /[^.!?。…\n]+(?:[.!?。…]+["'”’)\]]*|$)/g;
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
      out.push({ range: r, text: text.slice(s, e).replace(/​/g, "").trim() });
    }
    return out;
  }
  // 글자 위치(블록 안)를 숫자로
  function offsetIn(block, node, offset) {
    const r = document.createRange();
    r.selectNodeContents(block);
    try { r.setEnd(node, offset); } catch { return 0; }
    return r.toString().length;
  }
  function build() {
    const sel = window.getSelection();
    const r = sel.rangeCount ? sel.getRangeAt(0) : null;
    const inside = r && editor.contains(r.commonAncestorContainer);
    let list = [];
    if (inside && !r.collapsed && r.toString().trim()) {
      for (const b of leafBlocks(editor, r)) {
        const from = b.contains(r.startContainer) ? offsetIn(b, r.startContainer, r.startOffset) : 0;
        const to = b.contains(r.endContainer) ? offsetIn(b, r.endContainer, r.endOffset) : Infinity;
        list.push(...sentencesOf(b, { from, to }));
      }
      return { list, scope: "고른 부분" };
    }
    const blocks = leafBlocks(editor);
    let startBlock = 0, startOff = 0;
    if (inside && r.collapsed) {
      const i = blocks.findIndex((b) => b.contains(r.startContainer));
      if (i > 0 || (i === 0 && offsetIn(blocks[0], r.startContainer, r.startOffset) > 0)) { startBlock = i; startOff = offsetIn(blocks[i], r.startContainer, r.startOffset); }
    }
    blocks.forEach((b, i) => {
      const ss = sentencesOf(b);
      if (i < startBlock) { list.push(...ss.map((x) => ({ ...x, before: true }))); return; }
      if (i === startBlock && startOff) {
        for (const x of ss) { const end = offsetIn(b, x.range.endContainer, x.range.endOffset); list.push(end <= startOff ? { ...x, before: true } : x); }
        return;
      }
      list.push(...ss);
    });
    const first = Math.max(0, list.findIndex((x) => !x.before));
    return { list, scope: first ? "커서부터" : "문서 전체", first };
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
    return `기기 · ${v ? v.name.replace(/^Microsoft\s+/i, "").replace(/\s*-\s*Korean.*$/i, "").replace(/\s*\(.*\)$/, "") : "기본"}`;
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
      st.list = b.list; st.at = b.first || 0; st.scope = b.scope; st.cache.clear(); st.dirty = false;
      st.ended = false;
    }
    return st.list.length;
  }
  function play() {
    if (!prepareList()) { paint(); MG.toast("읽을 글이 없어요.", "warn"); return; }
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
      <div class="rb-line"><span class="rb-scope"></span><span class="rb-count"></span></div>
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
    bar.querySelector(".rb-scope").textContent = st.scope || "문서 전체";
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
  });

  async function open(autoplay = true) {
    const request = ++st.openRequest;
    if (st.playing || st.seek || st.audio) pause();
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
    await loadCfg();
    if (!st.open || request !== st.openRequest || st.turn !== MG.doc.turn) return;
    paint();
    if (autoplay) play();
  }
  function close() {
    st.openRequest++;
    pause();
    hl?.clear();
    st.open = false;
    st.list = [];
    st.at = 0;
    st.ended = false;
    st.cache.clear();
    paintPosition();
    bar.classList.add("leaving");
    document.body.classList.remove("reading");
    setTimeout(() => { if (!st.open) bar.hidden = true; }, 200);
  }
  function toggle() { if (st.open && st.playing) pause(); else if (st.open) play(); else open(true); }

  // 글을 고치면 문장 자리가 바뀌므로 다음 읽기 때 다시 나눈다. 쉬는 동안 커서를 옮기면 거기서부터 읽는다
  editor.addEventListener("input", () => { if (!st.open) return; if (st.playing || st.seek) pause(); st.dirty = true; hl?.clear(); });
  editor.addEventListener("pointerup", () => { if (st.open && !st.playing) st.dirty = true; });
  document.addEventListener("mg:page", () => { if (st.open && st.turn !== MG.doc.turn) close(); });
  document.addEventListener("keydown", (e) => {
    if (MG.primaryModifier(e) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "r") { e.preventDefault(); toggle(); return; }
    if (!st.open || e.target.closest?.("input, textarea, select, .sheet")) return;
    if (e.key === "Escape" && !document.getElementById("sheet").open) { close(); }
  });
  deviceSpeech()?.addEventListener?.("voiceschanged", () => { if (st.open) paint(); });

  // ---------------------------------------------------------------- 파일로 저장
  async function saveFile() {
    if (!host.speech?.file) { MG.toast("이 기기에서는 읽은 소리를 파일로 저장할 수 없어요.", "warn"); return; }
    const b = st.list.length && !st.dirty ? st : build();
    const text = (b.list.length ? b.list.filter((x) => !x.before || b.scope === "문서 전체") : []).map((x) => x.text).join(" ");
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
  async function voiceSheet() {
    const cfg = await loadCfg();
    if (!host.speech?.save && !canSpeakOnDevice()) { MG.toast("이 기기에서는 읽어 주는 목소리를 고를 수 없어요.", "warn"); return; }
    let engine = host.speech?.save ? cfg.engine || "device" : "device";
    let model = cfg.model, voice = cfg.voice;
    let devVoice = deviceVoice()?.name || "";
    let speed = st.speed;
    let gender = "all";
    let installing = null;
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
    const ABOUT = {
      device: "이 기기(맥·윈도우·안드로이드)에 원래 들어 있는 음성이에요. 받을 것 없이 바로, 인터넷 없이 읽어요. 소리는 조금 기계적이에요.",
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
    const progressText = () => installing.pct < 100 ? `받는 중 · ${installing.mb}MB / 약 ${TOTAL_MB}MB` : "마무리하는 중…";
    const modelGroup = (e) => {
      if (engine !== "supertonic") return "";
      if (e.ready) return `<div class="group rv-model"><div class="row">
          <span class="row-icon">${icon("check")}</span>
          <span class="row-title">이 기기에 받아 둔 모델<span class="row-sub">Supertonic 3 · 약 ${TOTAL_MB}MB · 오픈소스(OpenRAIL-M)</span></span>
          <button type="button" class="btn danger" data-rv="remove">${removeArmed ? "한 번 더 누르면 지워요" : "모델 지우기"}</button></div></div>`;
      return `<div class="group rv-model"><div class="row">
          <span class="row-icon">${icon("download")}</span>
          <span class="row-title">모델 받기<span class="row-sub" data-rv-sub>${installing ? progressText() : `약 ${TOTAL_MB}MB · 한 번만 받으면 돼요 · 아래에서 샘플을 먼저 들어 보세요`}</span>${installing ? `<span class="rv-bar"><i style="width:${installing.pct}%"></i></span>` : ""}</span>
          <button type="button" class="btn primary" data-rv="install"${installing ? " disabled" : ""}>${installing ? "받는 중" : "받기"}</button></div></div>`;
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
        ? (devices.map((v) => row("dv", v.name, v.name.replace(/^Microsoft\s+/i, ""), `${v.lang}${v.localService ? " · 이 기기" : " · 온라인"}`, v.name === devVoice)).join("") || '<div class="row"><span class="row-title rv-empty">이 기기에 설치된 목소리를 찾지 못했어요. 시스템 설정에서 한국어 목소리를 추가할 수 있어요.</span></div>')
        : voices.map((v) => row("av", v.id, v.label.split(" · ")[0], v.label.split(" · ")[1] || "", v.id === voice)).join("");
      MG.openSheet({
        wide: true,
        html: `<div class="sheet-body rv-sheet"><div class="sheet-head"><div class="sheet-glyph">${icon("speaker")}</div><h2>읽어 주는 목소리</h2><p class="lead">기기 목소리와 무료 AI 목소리는 모두 이 기기 안에서 읽어 요금이 없어요. Gemini·ChatGPT는 쓴 만큼 각 회사 요금이 나가요.</p></div>
          <div class="seg-mini grow rv-engines" role="tablist">${engineTabs.map(([k, l, ic]) => `<button type="button" data-eng="${k}" aria-pressed="${engine === k}">${ic ? icon(ic) : MG.brand(k)}<span>${l}</span></button>`).join("")}</div>
          <p class="rv-about">${esc(about)}${paid && !e.ready ? ` <button type="button" class="link-button" data-rv="key">${voiceEngineName(engine)} 키 넣기</button>` : ""}</p>
          ${modelGroup(e)}
          ${paid && models.length > 1 ? `<label class="field"><span>모델</span><select class="input" id="rv-model">${models.map((x) => `<option value="${esc(x.id)}"${x.id === model ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>` : ""}
          ${paid ? `<p class="rv-cost">${won == null ? (e.priceUrl ? '<button type="button" class="link-button" data-rv="price">공식 요금표</button>' : "API 사용량에 따라 요금이 부과돼요.") : `1분 약 ${won.toLocaleString("ko-KR")}원 · 1시간 약 ${(Math.round((won * 60) / 10) * 10).toLocaleString("ko-KR")}원${m?.free ? " · 무료 키 한도 안에서는 무료" : ""}${m?.note ? ` · ${esc(m.note)}` : ""}`}</p>` : ""}
          <div class="rv-sec"><span>목소리${engine === "supertonic" && !e.ready ? " · 받기 전에도 ▶ 단추로 샘플을 들어 볼 수 있어요" : ""}</span>${hasGender ? `<div class="seg-mini rv-gender">${[["all", "전체"], ["F", "여성"], ["M", "남성"]].map(([k, l]) => `<button type="button" data-g="${k}" aria-pressed="${gender === k}">${l}</button>`).join("")}</div>` : ""}</div>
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
      f.querySelector("[data-rv=install]")?.addEventListener("click", async (ev) => {
        stopPreview();
        ev.currentTarget.disabled = true;
        installing = { pct: 0, mb: 0 };
        draw();
        host.speech.onInstallProgress?.((p) => {
          installing = { mb: p.mb, pct: p.done >= p.total ? 100 : Math.min(99, Math.round((p.mb / TOTAL_MB) * 100)) };
          const g = form()?.querySelector(".rv-model"); if (!g) return;
          const bar = g.querySelector(".rv-bar i"), sub = g.querySelector("[data-rv-sub]");
          if (bar) bar.style.width = `${installing.pct}%`;
          if (sub) sub.textContent = progressText();
        });
        const r = await host.speech.installFree();
        installing = null;
        if (!r?.ok) { draw(); MG.sheetError(r?.error || "모델을 받지 못했어요. 인터넷 연결을 확인해 주세요."); return; }
        const fresh = await loadCfg().catch(() => null);
        if (fresh?.engines) Object.assign(engines, fresh.engines);
        MG.toast("무료 AI 목소리를 받았어요. 이제 인터넷 없이 읽을 수 있어요.");
        if (engine === "supertonic") draw();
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
    draw();
  }

  // ---------------------------------------------------------------- 도구 줄
  document.addEventListener("mg:ready", () => {
    const R = window.MGRibbon;
    if (!R) return;
    const T = (id, label, ic, run, extra = {}) => ({ id, label, icon: ic, run, ...extra });
    const read = T("readaloud", "읽어 주기", "speaker", () => open(true), { on: () => st.open });
    R.TABS.review.tools.push("|", read);
    R.TABS.tools.tools.splice(Math.max(0, R.TABS.tools.tools.length - 2), 0, read, "|");
    R.render();
  });

  window.MGRead = { open, close, toggle, play, pause, voiceSheet, get state() { return st; } };
})();
