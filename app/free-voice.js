"use strict";
// 무료 AI 목소리: Supertone의 Supertonic 3(코드 MIT, 모델 OpenRAIL-M)을 브라우저·안드로이드 WebView 안에서 돌린다.
// 실행기는 onnxruntime-web(MIT, WASM). 모델·실행기 파일은 처음 한 번 받아 이 브라우저(앱)의 저장소(Cache Storage)에 두고,
// 그 뒤로는 인터넷 없이 이 기기 안에서 읽는다. 데스크톱 supertonic.js와 같은 계산을 한다.
// opts.download(url, onBytes, signal) → Promise<Blob> 를 주면 그것으로 받는다.
// opts.store 를 주면(2.6.32 안드로이드) 파일을 앱이 직접 받아 앱 저장소에 두고, 여기서는 store.url(이름)으로 읽기만 한다:
//   { has(name) → 크기|0, space() → { enough }, download(name, url, onBytes) → { ok }, cancel(), clear(), url(name) }
window.createMungyeolFreeVoice = function createMungyeolFreeVoice(opts = {}) {
  const HF = "https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/";
  const ORT_WASM = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm";
  const VERSION = "supertonic-3/ort-1.22.0";
  const CACHE = "mungyeol-free-voice-v1";
  const READY = "mg.freeVoice.ready";
  const VOICES = [
    { id: "F1", label: "여성 1" }, { id: "F2", label: "여성 2" }, { id: "F3", label: "여성 3" }, { id: "F4", label: "여성 4" }, { id: "F5", label: "여성 5" },
    { id: "M1", label: "남성 1" }, { id: "M2", label: "남성 2" }, { id: "M3", label: "남성 3" }, { id: "M4", label: "남성 4" }, { id: "M5", label: "남성 5" },
  ];
  const ONNX = ["duration_predictor", "text_encoder", "vector_estimator", "vocoder"];
  const FILES = [
    { name: "ort-wasm-simd-threaded.wasm", url: ORT_WASM },
    ...ONNX.map((n) => ({ name: `onnx/${n}.onnx`, url: HF + `onnx/${n}.onnx` })),
    { name: "onnx/tts.json", url: HF + "onnx/tts.json" },
    { name: "onnx/unicode_indexer.json", url: HF + "onnx/unicode_indexer.json" },
    { name: "LICENSE", url: HF + "LICENSE" },
    ...VOICES.map((v) => ({ name: `voice_styles/${v.id}.json`, url: HF + `voice_styles/${v.id}.json` })),
  ];
  const SIZE_MB = 410;
  const ortScript = opts.ortScript || "vendor/ort/ort.wasm.min.js";
  const ortModule = opts.ortModule || "vendor/ort/ort-wasm-simd-threaded.mjs";
  const keyOf = (name) => new URL(`/__mungyeol-free-voice/${name}`, location.href).href;
  const fail = (message, code = "free_voice") => Object.assign(new Error(message), { code });
  const store = opts.store || null;
  let engine = null, loading = null, installing = null, queue = Promise.resolve(), generation = 0, stopInstall = null;

  function ready() {
    try { return localStorage.getItem(READY) === VERSION; } catch { return false; }
  }
  async function cache() {
    if (!window.caches) throw fail("이 브라우저는 모델을 보관할 저장소를 쓸 수 없어요.", "storage");
    return caches.open(CACHE);
  }
  async function plainDownload(url, onBytes, signal) {
    const res = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal });
    if (!res.ok) throw fail(`모델 파일을 받지 못했어요(HTTP ${res.status}).`, "http");
    if (!res.body?.getReader) { const b = await res.blob(); onBytes(b.size); return b; }
    const reader = res.body.getReader();
    const parts = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      onBytes(value.length);
    }
    return new Blob(parts);
  }
  const download = opts.download || plainDownload;

  /** 처음 한 번: 실행기·모델을 받는다. onProgress({ done, total, mb }) */
  function install(onProgress = () => {}) {
    if (ready()) return Promise.resolve({ ok: true });
    if (installing) return installing;
    const abort = typeof AbortController === "function" ? new AbortController() : null;
    let stopped = false;
    stopInstall = () => { stopped = true; abort?.abort(); store?.cancel?.(); };
    const checkStop = () => { if (stopped) throw fail("받기를 멈췄어요.", "cancelled"); };
    installing = (async () => {
      let bytes = 0;
      const report = (i) => onProgress({ done: i, total: FILES.length, mb: Math.round(bytes / 1048576) });
      if (store) {
        const space = await Promise.resolve(store.space?.()).catch(() => null);
        if (space && space.enough === false) throw fail(`저장 공간이 모자라요. 약 ${SIZE_MB}MB를 비운 뒤 다시 받아 주세요.`, "storage");
        for (let i = 0; i < FILES.length; i++) {
          checkStop();
          report(i);
          const size = await store.has(FILES[i].name);
          if (size) { bytes += size; continue; }
          let last = 0;
          await store.download(FILES[i].name, FILES[i].url, (n) => { bytes += n; if (bytes - last > 2 << 20) { last = bytes; report(i); } });
          checkStop();
        }
      } else {
        try { await navigator.storage?.persist?.(); } catch { /* 브라우저가 거절해도 계속 */ }
        const box = await cache();
        for (let i = 0; i < FILES.length; i++) {
          checkStop();
          report(i);
          const key = keyOf(FILES[i].name);
          const have = await box.match(key);
          if (have) { bytes += Number(have.headers.get("x-size")) || 0; continue; }
          let last = 0;
          const blob = await download(FILES[i].url, (n) => { bytes += n; if (bytes - last > 4 << 20) { last = bytes; report(i); } }, abort?.signal);
          checkStop();
          await box.put(key, new Response(blob, { headers: { "content-type": "application/octet-stream", "x-size": String(blob.size) } }));
        }
      }
      try { localStorage.setItem(READY, VERSION); } catch { throw fail("브라우저 저장소에 기록하지 못했어요.", "storage"); }
      report(FILES.length);
      return { ok: true };
    })().catch((e) => stopped || e?.code === "cancelled" || e?.name === "AbortError"
      ? { ok: false, cancelled: true, error: "받기를 멈췄어요. 다시 받으면 받은 데부터 이어서 받아요." }
      : { ok: false, error: e?.code === "QuotaExceededError" || e?.name === "QuotaExceededError"
        ? `저장 공간이 모자라 모델을 받지 못했어요(약 ${SIZE_MB}MB 필요).` : e?.message || "모델을 받지 못했어요. 인터넷 연결을 확인해 주세요." })
      .finally(() => { installing = null; stopInstall = null; });
    return installing;
  }
  function cancelInstall() { stopInstall?.(); }

  async function remove() {
    if (installing) return { ok: false, error: "받는 중에는 지울 수 없어요." };
    generation++;
    const e = engine; engine = null; loading = null;
    for (const s of e ? [e.dp, e.te, e.ve, e.voc] : []) { try { await s?.release?.(); } catch { /* 이미 놓음 */ } }
    try { localStorage.removeItem(READY); } catch { /* 없음 */ }
    try {
      if (store) { const r = await store.clear(); if (r && r.ok === false) throw new Error(r.error); }
      if (window.caches) await caches.delete(CACHE);
    } catch { return { ok: false, error: "모델을 지우지 못했어요." }; }
    return { ok: true };
  }

  function loadOrt() {
    if (window.ort?.InferenceSession) return Promise.resolve(window.ort);
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = ortScript;
      s.onload = () => window.ort?.InferenceSession ? resolve(window.ort) : reject(fail("음성 실행기를 불러오지 못했어요."));
      s.onerror = () => reject(fail("음성 실행기를 불러오지 못했어요."));
      document.head.append(s);
    });
  }
  async function bytesOf(box, name) {
    const r = store ? await fetch(store.url(name), { cache: "no-store" }).catch(() => null) : await box.match(keyOf(name));
    if (!r || (store && !r.ok)) {
      try { localStorage.removeItem(READY); } catch { /* 없음 */ }
      throw fail("받아 둔 모델 파일이 지워졌어요. 다시 받아 주세요.", "setup");
    }
    return r.arrayBuffer();
  }
  async function load() {
    if (engine) return engine;
    if (loading) return loading;
    loading = (async () => {
      if (!ready()) throw fail("무료 AI 목소리 모델을 먼저 받아 주세요.", "setup");
      const box = store ? null : await cache();
      const ort = await loadOrt();
      ort.env.wasm.numThreads = window.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = { mjs: new URL(ortModule, location.href).href };
      ort.env.wasm.wasmBinary = await bytesOf(box, "ort-wasm-simd-threaded.wasm");
      const sessions = [];
      for (const n of ONNX) sessions.push(await ort.InferenceSession.create(await bytesOf(box, `onnx/${n}.onnx`), { executionProviders: ["wasm"], graphOptimizationLevel: "all" }));
      const [dp, te, ve, voc] = sessions;
      const json = async (name) => JSON.parse(new TextDecoder().decode(await bytesOf(box, name)));
      engine = { ort, dp, te, ve, voc, box, cfg: await json("onnx/tts.json"), indexer: await json("onnx/unicode_indexer.json"), styles: new Map(), json };
      return engine;
    })().catch((e) => { loading = null; throw e; });
    return loading;
  }
  async function style(e, id) {
    const voice = VOICES.some((v) => v.id === id) ? id : "F1";
    if (!e.styles.has(voice)) {
      const j = await e.json(`voice_styles/${voice}.json`);
      const t = (o) => new e.ort.Tensor("float32", Float32Array.from(o.data.flat(Infinity)), o.dims);
      e.styles.set(voice, { ttl: t(j.style_ttl), dp: t(j.style_dp) });
    }
    return e.styles.get(voice);
  }
  function prep(text) {
    let t = text.normalize("NFKD")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, "")
      .replace(/[–‑—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’´`]/g, "'")
      .replace(/[_[\]|/#→←]/g, " ").replace(/[♥☆♡©\\]/g, "").replace(/@/g, " at ")
      .replace(/ ([,.!?;:'])/g, "$1").replace(/\s+/g, " ").trim();
    if (!/[.!?;:,'")\]}…。」』】〉》›»]$/.test(t)) t += ".";
    return `<ko>${t}</ko>`;
  }
  async function inferChunk(e, text, st, steps, speed) {
    const { ort, cfg, indexer } = e;
    const s = prep(text);
    const ids = new BigInt64Array(s.length);
    for (let i = 0; i < s.length; i++) { const v = indexer[s.charCodeAt(i)]; ids[i] = BigInt(Number.isInteger(v) && v >= 0 ? v : 0); }
    const textIds = new ort.Tensor("int64", ids, [1, s.length]);
    const textMask = new ort.Tensor("float32", new Float32Array(s.length).fill(1), [1, 1, s.length]);
    const dur = (await e.dp.run({ text_ids: textIds, style_dp: st.dp, text_mask: textMask })).duration.data[0] / speed;
    const textEmb = (await e.te.run({ text_ids: textIds, style_ttl: st.ttl, text_mask: textMask })).text_emb;
    const rate = cfg.ae.sample_rate, chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor;
    const wavLen = Math.floor(dur * rate);
    const L = Math.max(1, Math.ceil(wavLen / chunk));
    const D = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
    let x = new Float32Array(D * L);
    for (let i = 0; i < x.length; i++) { const u1 = Math.max(1e-10, Math.random()), u2 = Math.random(); x[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); }
    const latentMask = new ort.Tensor("float32", new Float32Array(L).fill(1), [1, 1, L]);
    const total = new ort.Tensor("float32", new Float32Array([steps]), [1]);
    for (let k = 0; k < steps; k++) {
      const out = await e.ve.run({ noisy_latent: new ort.Tensor("float32", x, [1, D, L]), text_emb: textEmb, style_ttl: st.ttl, latent_mask: latentMask, text_mask: textMask,
        current_step: new ort.Tensor("float32", new Float32Array([k]), [1]), total_step: total });
      x = out.denoised_latent.data;
    }
    const wav = (await e.voc.run({ latent: new ort.Tensor("float32", x, [1, D, L]) })).wav_tts.data;
    return { wav: wav.subarray(0, Math.min(wav.length, wavLen)), rate };
  }
  function chunks(text, max = 120) {
    const out = [];
    let cur = "";
    for (const sentence of text.replace(/\s+/g, " ").trim().split(/(?<=[.!?。…])\s+/)) {
      if (!sentence) continue;
      if (cur && cur.length + sentence.length + 1 > max) { out.push(cur); cur = sentence; } else cur = cur ? `${cur} ${sentence}` : sentence;
      while (cur.length > max * 1.6) { const cut = cur.lastIndexOf(" ", max) > 20 ? cur.lastIndexOf(" ", max) : max; out.push(cur.slice(0, cut)); cur = cur.slice(cut).trim(); }
    }
    if (cur) out.push(cur);
    return out;
  }
  function wavBlob(samples, rate) {
    const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
    return new Blob([buf], { type: "audio/wav" });
  }
  const base64 = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(",") + 1));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  /** 글 → { ok, mime, data(base64 WAV) }. 한 번에 하나씩 차례로 만든다. */
  function synthesize(text, { voice = "F1", steps = 6, speed = 1.05 } = {}) {
    const turn = generation;
    const job = queue.then(async () => {
      if (turn !== generation) throw fail("읽기를 멈췄어요.", "cancelled");
      const e = await load();
      const st = await style(e, voice);
      const parts = [];
      let rate = 44100;
      for (const c of chunks(String(text || ""))) {
        if (turn !== generation) throw fail("읽기를 멈췄어요.", "cancelled");
        const r = await inferChunk(e, c, st, steps, speed);
        rate = r.rate;
        if (parts.length) parts.push(new Float32Array(Math.floor(rate * 0.3)));
        parts.push(r.wav);
      }
      const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { all.set(p, at); at += p.length; }
      return { ok: true, mime: "audio/wav", data: await base64(wavBlob(all, rate)) };
    });
    queue = job.catch(() => {});
    return job.catch((e) => ({ ok: false, code: e?.code, error: e?.message || "무료 AI 목소리로 읽지 못했어요." }));
  }
  return Object.freeze({ VOICES, SIZE_MB, ready, install, cancelInstall, installing: () => Boolean(installing), remove, synthesize, cancel: () => { generation++; } });
};
