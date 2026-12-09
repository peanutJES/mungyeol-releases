"use strict";

window.createMungyeolCloudMedia = function createMungyeolCloudMedia(call, request, status, cancel) {
  const choices = {
    openai: { label: "ChatGPT", priceUrl: "https://developers.openai.com/api/docs/pricing" },
    gemini: { label: "Gemini", priceUrl: "https://ai.google.dev/gemini-api/docs/pricing" },
    xai: { label: "Grok", priceUrl: "https://docs.x.ai/developers/models" }
  };
  const styleHints = { photo: "실사 사진", illust: "일러스트", icon: "단순한 아이콘", water: "수채화", diagram: "도식" };
  const speechInFlight = new Set();
  const error = (message, code = "media") => Object.assign(new Error(message), { code });
  const failed = e => ({ ok: false, code: e.code || "media", error: e.message || "AI 응답을 읽지 못했어요." });
  let catalogPromise, serial = 0, installListener = null;
  // 무료 AI 목소리(Supertonic, free-voice.js): 키·요금 없이 이 기기 안에서 읽는다
  const free = window.createMungyeolFreeVoice ? window.createMungyeolFreeVoice(window.MGFreeVoiceOptions || {}) : null;
  const freeEngine = () => ({ label: "무료 AI 목소리", ready: free.ready(), installable: true, sizeMB: free.SIZE_MB, size: `약 ${free.SIZE_MB}MB`,
    models: [{ id: "supertonic-3", label: "Supertonic 3 · 오픈소스(무료)" }], voices: free.VOICES,
    note: `Supertone이 공개한 오픈소스 목소리 모델(Supertonic 3)이에요. 요금·API 키 없이 이 기기 안에서 읽어요. 처음 한 번만 모델(약 ${free.SIZE_MB}MB)을 받아요.` });

  function catalog() {
    if (!catalogPromise) catalogPromise = call("cloudAiMediaCatalog", {}).then(value => {
      if (!value?.ok || !value.images || !value.speech) throw error("기기에서 AI 기능 목록을 읽지 못했어요.");
      return value;
    }).catch(e => { catalogPromise = null; throw e; });
    return catalogPromise;
  }

  async function consume(asset, kind) {
    if (!asset || !/^[0-9a-f]{32}$/.test(asset.token)) throw error("받은 파일 주소를 확인하지 못했어요.");
    const allowed = kind === "image" ? /^image\/(png|jpeg|webp)$/ : /^audio\/(mpeg|wav)$/;
    const limit = (kind === "image" ? 6 : 2) * 1024 * 1024 + 44;
    try {
      if (!allowed.test(asset.mime) || !Number.isInteger(asset.size) || asset.size < 1 || asset.size > limit) {
        throw error("받은 파일 형식이나 크기를 확인하지 못했어요.");
      }
      const response = await fetch(`/cloud-media/${asset.token}`, { credentials: "omit", cache: "no-store" });
      if (!response.ok) throw error("받은 파일을 열지 못했어요.");
      const blob = await response.blob();
      if (blob.size !== asset.size || blob.type !== asset.mime) throw error("받은 파일의 형식이나 크기가 달라요.");
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(error("받은 파일을 읽지 못했어요."));
        reader.readAsDataURL(blob);
      });
      const prefix = `data:${asset.mime};base64,`;
      if (typeof url !== "string" || !url.startsWith(prefix)) throw error("받은 파일 형식을 읽지 못했어요.");
      return { mime: asset.mime, data: url.slice(prefix.length) };
    } finally {
      call("cloudAiReleaseMedia", { token: asset.token }).catch(() => {});
    }
  }

  async function imageModels() {
    try {
      const [models, configured] = await Promise.all([catalog(), status()]);
      const providers = Object.entries(choices).map(([provider, meta]) => {
        const entries = models.images[provider] || [];
        const hasKey = configured.providers.some(p => p.id === provider && p.hasKey);
        return { provider, label: meta.label, ready: hasKey && entries.length > 0,
          models: entries.map(m => m.id), default: entries[0]?.id || null,
          names: Object.fromEntries(entries.map(m => [m.id, m.label])), why: hasKey ? "" : "API 키 필요" };
      });
      return { ok:true, providers, planConnected:configured.providers.some(p => p.id === "chatgpt-plan" && p.connected) };
    } catch (e) { return failed(e); }
  }

  async function image(opts = {}) {
    try {
      const { provider, model, style, aspect } = opts;
      if (!Object.hasOwn(choices, provider)) throw error("그림을 만들 AI를 골라 주세요.", "provider");
      let prompt = String(opts.prompt || "").trim();
      if (!prompt || prompt.length > 4000) throw error("그림 설명을 4,000자 이내로 적어 주세요.", "request_limit");
      const hint = Object.hasOwn(styleHints, style) && `\n\n그림 느낌: ${styleHints[style]}.`;
      if (hint && prompt.length + hint.length <= 4000) prompt += hint;
      const started = Date.now();
      const result = await request("cloudAiImage", "image", provider, `image-${++serial}`, { prompt, model, aspect });
      return { ok: true, kind: "raster", provider, model: result.model, ms: Date.now() - started, ...(await consume(result.asset, "image")) };
    } catch (e) { return failed(e); }
  }

  function storedSpeech() {
    try { return JSON.parse(localStorage.getItem("mg.android.cloud-speech")) || { engine: "device" }; }
    catch { return { engine: "device" }; }
  }

  async function speechSettings() {
    try {
      const engines = { device: { label: "기기 목소리", ready: true, models: [], voices: [] } };
      if (free) engines.supertonic = freeEngine();
      let models = { speech: {} }, configured = { providers: [] };
      try { [models, configured] = await Promise.all([catalog(), status()]); } catch (e) { if (!free) throw e; }
      for (const [id, meta] of Object.entries(choices)) {
        const source = models.speech?.[id];
        if (!source) continue;
        engines[id] = { label: meta.label, priceUrl: meta.priceUrl,
          ready: configured.providers.some(p => p.id === id && p.hasKey),
          models: source.models || [], voices: source.voices || [],
          note: `읽기를 시작하면 고른 글이 ${meta.label}에 전송되며, 이용료는 API 계정에 청구됩니다.` };
      }
      const saved = storedSpeech();
      const engine = Object.hasOwn(engines, saved.engine) ? saved.engine : "device";
      const e = engines[engine];
      const model = e.models.find(m => m.id === saved.model)?.id ?? e.models[0]?.id ?? null;
      const voice = e.voices.find(v => v.id === saved.voice)?.id ?? e.voices[0]?.id ?? null;
      return { ok: true, engine, model, voice, voices: e.voices, models: e.models, ready: e.ready, engines };
    } catch (e) { return failed(e); }
  }

  async function saveSpeech(opts = {}) {
    try {
      const settings = await speechSettings();
      const e = settings.engines?.[opts.engine];
      if (!e?.ready) throw error("먼저 이 AI를 연결해 주세요.", "setup");
      const saved = { engine: opts.engine };
      if (opts.engine === "supertonic") {
        if (!e.voices.some(v => v.id === opts.voice)) throw error("목소리를 선택해 주세요.", "invalid_model");
        Object.assign(saved, { model: "supertonic-3", voice: opts.voice });
      } else if (opts.engine !== "device") {
        if (!e.models.some(m => m.id === opts.model) || !e.voices.some(v => v.id === opts.voice)) {
          throw error("지원하는 모델과 목소리를 선택해 주세요.", "invalid_model");
        }
        Object.assign(saved, { model: opts.model, voice: opts.voice });
      }
      localStorage.setItem("mg.android.cloud-speech", JSON.stringify(saved));
      return speechSettings();
    } catch (e) { return failed(e); }
  }

  async function synthesize(text, opts = {}) {
    const id = `speech-${++serial}`;
    try {
      const saved = storedSpeech();
      const engine = opts.engine ?? saved.engine;
      if (engine === "supertonic" && free) {
        if (typeof text !== "string" || !text.trim() || text.length > 4000) throw error("읽을 글을 4,000자 이내로 골라 주세요.", "request_limit");
        if (!free.ready()) throw error("무료 AI 목소리 모델을 먼저 받아 주세요(목소리 고르기 → 무료 AI 목소리).", "setup");
        const r = await free.synthesize(text, { voice: opts.voice ?? (saved.engine === "supertonic" ? saved.voice : undefined) });
        return r.ok ? { ...r, engine } : r;
      }
      if (!Object.hasOwn(choices, engine)) throw error("클라우드 목소리를 골라 주세요.", "provider");
      if (typeof text !== "string" || !text.trim() || text.length > 4000) {
        throw error("읽을 글을 4,000자 이내로 골라 주세요.", "request_limit");
      }
      const model = opts.model ?? (engine === saved.engine ? saved.model : undefined);
      const voice = opts.voice ?? (engine === saved.engine ? saved.voice : undefined);
      speechInFlight.add(id);
      const result = await request("cloudAiSpeak", "speak", engine, id, { text, model, voice });
      return { ok: true, engine, ...(await consume(result.asset, "speak")) };
    } catch (e) { return failed(e); }
    finally { speechInFlight.delete(id); }
  }

  return Object.freeze({ image, imageModels, speech: Object.freeze({ settings: speechSettings,
    save: saveSpeech, synthesize, cancel: () => { free?.cancel(); return Promise.all([...speechInFlight].map(cancel)); },
    ...(free ? { installFree: () => free.install(p => installListener?.(p)), cancelInstall: () => free.cancelInstall?.(), installingFree: () => free.installing?.() || false,
      removeFree: () => free.remove(), onInstallProgress: fn => { installListener = fn; } } : {}) }) });
};
