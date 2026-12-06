// 문결 웹판의 클라우드 AI 통로. 안드로이드판 AndroidCloudAi·CloudAiProtocol·CloudAiPolicy·CloudAiMedia(Java)를
// 브라우저 fetch로 옮긴 것이다. 화면 쪽(android/renderer/cloud-ai.js·cloud-media.js)은 그대로 쓰고,
// 여기서는 같은 이름의 요청(cloudAiStatus …)을 받아 같은 모양의 결과와 'mungyeol-cloud-ai' 사건을 돌려준다.
// API 키는 이 브라우저(localStorage)에만 둔다. 요청은 브라우저에서 AI 회사로 곧장 간다(중계 서버 없음).
"use strict";
window.createMungyeolWebCloud = function createMungyeolWebCloud() {
  const PREFIX = "mungyeol.web.ai.";
  const LIMIT = { request: 512 * 1024, response: 1024 * 1024, messages: 64, models: 200, pages: 4, output: 4096, maxOutput: 16384 };
  const PROVIDERS = {
    openai: { host: "api.openai.com", list: "/v1/models", ask: "/v1/chat/completions" },
    anthropic: { host: "api.anthropic.com", list: "/v1/models?limit=100", ask: "/v1/messages" },
    gemini: { host: "generativelanguage.googleapis.com", list: "/v1beta/models?pageSize=100", ask: null },
    xai: { host: "api.x.ai", list: "/v1/models", ask: "/v1/chat/completions" },
  };
  const VALIDATION_MS = 5 * 60 * 1000, LIST_MS = 40000, ASK_MS = 120000, MEDIA_MS = 150000, MAX_PENDING = 6;
  const states = Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, { models: new Map(), connected: false, currentModel: null, lastError: null, revision: 0, validationRevision: 0, validation: null }]));
  const requests = new Map();

  class Problem extends Error { constructor(code) { super(code); this.code = code; } }

  // ------------------------------------------------------------ 저장(이 브라우저에만)
  const read = (name) => { try { return localStorage.getItem(PREFIX + name); } catch { return null; } };
  const write = (name, value) => {
    try { if (value == null) localStorage.removeItem(PREFIX + name); else localStorage.setItem(PREFIX + name, value); }
    catch { throw new Problem("storage_error"); }
  };
  const keyOf = (provider) => read("key." + provider);

  // ------------------------------------------------------------ 규칙(CloudAiPolicy)
  const nonText = (id) => /embedding|image|imagine|video|tts|transcri|audio|realtime|speech|-live/.test(id);
  function acceptsModel(provider, model) {
    if (typeof model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(model)) return false;
    const id = model.toLowerCase();
    if (provider === "anthropic") return id.startsWith("claude-");
    if (provider === "gemini") return id.startsWith("gemini-") && !id.includes(":") && !nonText(id);
    if (provider === "xai") return (id === "grok" || id.startsWith("grok-")) && !nonText(id) && !id.includes("multi-agent");
    return (id.startsWith("gpt-") || id.startsWith("chatgpt-") || id.startsWith("ft:gpt-") || /^o[1-9](-.*)?$/.test(id)) && !nonText(id) && !id.includes("instruct");
  }
  const validKey = (key) => typeof key === "string" && /^[!-~]{12,1024}$/.test(key);
  const validId = (id) => typeof id === "string" && /^[A-Za-z0-9._:-]{1,80}$/.test(id);
  function httpError(status) {
    if (status === 401) return "key_invalid";
    if (status === 403) return "permission_denied";
    if (status === 404) return "model_unavailable";
    if (status === 408 || status === 504) return "timeout";
    if (status === 413) return "request_limit";
    if (status === 429) return "rate_limited";
    if (status === 503 || status === 529) return "service_busy";
    if (status >= 500) return "service_unavailable";
    if (status >= 300 && status < 400) return "redirect_blocked";
    return "provider_rejected";
  }
  const MESSAGES = {
    invalid_provider: "사용할 AI 서비스를 확인해 주세요.",
    invalid_key: "API 키 형식을 확인해 주세요.",
    key_missing: "먼저 이 AI의 API 키를 연결해 주세요.",
    key_unverified: "먼저 이 키로 모델 목록을 확인해 주세요.",
    key_invalid: "AI 서비스가 API 키를 거부했어요. 연결 설정을 확인해 주세요.",
    permission_denied: "이 API 키로 해당 AI 기능을 사용할 권한이 없어요.",
    model_missing: "사용할 글 모델을 확인하거나 다시 선택해 주세요.",
    invalid_model: "사용할 글 모델을 확인하거나 다시 선택해 주세요.",
    model_unavailable: "사용할 글 모델을 확인하거나 다시 선택해 주세요.",
    no_models: "이 API 키에서 사용할 글 모델을 찾지 못했어요.",
    invalid_messages: "보낼 대화 내용을 확인해 주세요.",
    request_limit: "보낼 내용이 너무 길어요. 범위를 줄여 주세요.",
    request_contains_key: "API 키가 포함된 내용을 보내지 않았어요.",
    response_limit: "AI 응답이 너무 커서 읽지 못했어요.",
    timeout: "AI 응답 대기 시간이 끝났어요. 다시 시도해 주세요.",
    rate_limited: "AI 사용 한도에 도달했어요. 잠시 뒤 다시 시도해 주세요.",
    network_error: "네트워크 연결을 확인해 주세요.",
    storage_error: "이 브라우저에 키를 저장하지 못했어요. 비공개 창이면 일반 창에서 열어 주세요.",
    cancelled: "AI 요청을 멈췄어요.",
    duplicate_request: "이미 처리 중인 요청이 있어요. 잠시 뒤 다시 시도해 주세요.",
    busy: "이미 처리 중인 요청이 있어요. 잠시 뒤 다시 시도해 주세요.",
    empty_response: "AI가 빈 답을 보냈어요.",
    truncated: "AI 답변이 길이 제한에 걸렸어요.",
    refused: "AI 서비스가 이 요청에 답하지 않았어요.",
    invalid_response: "AI 서비스 응답을 읽지 못했어요.",
    service_busy: "AI 서비스에 일시적인 문제가 있어요.",
    service_unavailable: "AI 서비스에 일시적인 문제가 있어요.",
    provider_rejected: "선택한 AI가 요청을 받지 않았어요. 모델이나 입력 내용을 확인해 주세요.",
    redirect_blocked: "AI 서비스 주소를 확인하지 못했어요.",
    unsupported_web: "웹 버전에서는 이 AI 기능을 쓸 수 없어요.",
  };
  const error = (code) => ({ code, message: MESSAGES[code] || "AI 요청을 처리하지 못했어요." });
  const failure = (code) => ({ ok: false, error: error(code) });
  const providerOf = (data) => { if (!Object.hasOwn(PROVIDERS, data?.provider)) throw new Problem("invalid_provider"); return data.provider; };
  const requestId = (data) => { const id = data?.id ?? data?.requestId; if (!validId(id)) throw new Problem("invalid_request"); return id; };
  const keyArg = (data) => { const key = String(data?.key ?? "").trim(); if (!validKey(key)) throw new Problem("invalid_key"); return key; };
  const modelJson = (models) => [...models].map(([id, name]) => ({ id, name }));
  const selectedModel = (provider) => { const model = read("model." + provider); return acceptsModel(provider, model) ? model : null; };
  async function fingerprint(key) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // ------------------------------------------------------------ 설정
  function status() {
    const providers = Object.keys(PROVIDERS).map((id) => {
      const state = states[id], configured = !!keyOf(id), chosen = selectedModel(id);
      return { id, configured, connected: configured && state.connected, ready: configured && !!chosen && state.lastError !== "key_invalid",
        selectedModel: chosen, currentModel: state.currentModel, lastError: state.lastError, models: modelJson(state.models) };
    });
    const chosen = read("provider");
    const selected = Object.hasOwn(PROVIDERS, chosen) ? chosen : null;
    return { ok: true, provider: selected, selectedProvider: selected, providers };
  }
  function credentialsChanged(provider, models) {
    const state = states[provider];
    state.revision++;
    state.models = models || new Map();
    state.connected = !!models;
    state.currentModel = null;
    state.lastError = null;
    state.validation = null;
    for (const request of [...requests.values()]) if (request.provider === provider) abort(request, "cancelled");
  }
  async function saveKey(provider, key) {
    const validation = states[provider].validation;
    if (!validation || validation.expiresAt <= Date.now() || validation.fingerprint !== await fingerprint(key)) throw new Problem("key_unverified");
    write("key." + provider, key);
    credentialsChanged(provider, validation.models);
    return { ok: true, provider, configured: true, selectedModel: selectedModel(provider), models: modelJson(validation.models) };
  }
  function deleteKey(provider) {
    write("key." + provider, null);
    credentialsChanged(provider, null);
    return { ok: true, provider, configured: false };
  }
  function select(provider, model) {
    write("provider", provider);
    if (model != null) write("model." + provider, model);
    return { ok: true, provider, selectedProvider: provider, selectedModel: selectedModel(provider) };
  }

  // ------------------------------------------------------------ 요청 본문(CloudAiProtocol.request)
  function askBody(provider, model, input) {
    const messages = input?.messages;
    if (!Array.isArray(messages) || !messages.length || messages.length > LIMIT.messages) throw new Problem("invalid_messages");
    let limit = LIMIT.output;
    if (Object.hasOwn(input, "maxOutputTokens")) {
      const n = input.maxOutputTokens;
      if (typeof n !== "number" || n < 1 || n > LIMIT.maxOutput || n !== Math.floor(n)) throw new Problem("invalid_request");
      limit = n;
    }
    const conversation = [];
    let system = "", lastRole = null;
    for (const item of messages) {
      if (!item || typeof item.role !== "string" || typeof item.content !== "string") throw new Problem("invalid_messages");
      const { role, content } = item;
      if (!content.trim()) throw new Problem("invalid_messages");
      if (role === "system") {
        if (lastRole !== null) throw new Problem("invalid_messages");
        system += (system ? "\n\n" : "") + content;
        continue;
      }
      if ((role !== "user" && role !== "assistant") || (lastRole === null && role !== "user")) throw new Problem("invalid_messages");
      lastRole = role;
      conversation.push(provider === "gemini" ? { role: role === "assistant" ? "model" : "user", parts: [{ text: content }] } : { role, content });
    }
    if (lastRole !== "user") throw new Problem("invalid_messages");
    let body;
    if (provider === "gemini") {
      body = { contents: conversation, generationConfig: { maxOutputTokens: limit } };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
    } else if (provider === "anthropic") {
      body = { model, max_tokens: limit, messages: conversation };
      if (system) body.system = system;
    } else {
      const all = [];
      if (system) all.push({ role: provider === "openai" && (model.startsWith("gpt-5") || /^o[1-9](-.*)?$/.test(model)) ? "developer" : "system", content: system });
      body = { model, messages: [...all, ...conversation], stream: false, [provider === "openai" ? "max_completion_tokens" : "max_tokens"]: limit };
    }
    const text = JSON.stringify(body);
    if (new TextEncoder().encode(text).length > LIMIT.request) throw new Problem("request_limit");
    return text;
  }

  // ------------------------------------------------------------ 응답 읽기(CloudAiProtocol.answer)
  function reportedModel(value, field, key) {
    const id = value && typeof value[field] === "string" ? value[field] : "";
    if (!id || id.length > 200 || /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/.test(id) || (key && id.includes(key))) return "";
    return id.trim();
  }
  function answer(provider, json, key, requestedModel) {
    let text = "", reason = "";
    const actual = reportedModel(json, provider === "gemini" ? "modelVersion" : "model", key);
    if (provider === "anthropic") {
      for (const part of Array.isArray(json.content) ? json.content : []) if (part?.type === "text" && typeof part.text === "string") text += part.text;
      reason = json.stop_reason || "";
    } else if (provider === "gemini") {
      const candidate = Array.isArray(json.candidates) ? json.candidates[0] : null;
      for (const part of candidate?.content?.parts || []) if (part && !part.thought && typeof part.text === "string") text += part.text;
      reason = candidate?.finishReason || "";
      if (json.promptFeedback?.blockReason) reason = "SAFETY";
    } else {
      const choice = Array.isArray(json.choices) ? json.choices[0] : null;
      if (typeof choice?.message?.content === "string") text += choice.message.content;
      reason = choice?.finish_reason || "";
      if (typeof choice?.message?.refusal === "string" && choice.message.refusal) reason = "refusal";
    }
    const rendered = text.split(key).join("[API 키 숨김]").trim();
    const cut = ["length", "max_tokens", "MAX_TOKENS"].includes(reason);
    if (!rendered) {
      if (["refusal", "content_filter", "SAFETY", "RECITATION"].includes(reason)) throw new Problem("refused");
      if (cut) throw new Problem("truncated");
      throw new Problem("empty_response");
    }
    return { text: rendered, actualModel: actual || requestedModel, verifiedModel: actual, truncated: cut };
  }
  function addModels(provider, json, key, models) {
    const gemini = provider === "gemini";
    const items = json?.[gemini ? "models" : "data"];
    if (!Array.isArray(items)) throw new Problem("invalid_response");
    for (const item of items) {
      if (models.size >= LIMIT.models) break;
      if (!item || typeof item !== "object") continue;
      let id = String(item[gemini ? "name" : "id"] ?? "");
      if (gemini) {
        if (!id.startsWith("models/") || !(item.supportedGenerationMethods || []).includes("generateContent")) continue;
        id = id.slice(7);
      }
      if (!acceptsModel(provider, id) || id.includes(key) || models.has(id)) continue;
      let name = String(item[gemini ? "displayName" : "display_name"] ?? id).split(key).join("");
      name = name.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, "").trim();
      models.set(id, !name || name.length > 160 ? id : name);
    }
    const page = gemini ? json.nextPageToken : provider === "anthropic" && json.has_more ? json.last_id : "";
    if (typeof page !== "string" || !page) return null;
    if (page.length > 2048 || page.includes(key)) throw new Problem("invalid_response");
    return page;
  }
  function listUrl(provider, page) {
    const p = PROVIDERS[provider];
    let query = "";
    if (page) query = provider === "gemini" ? "&pageToken=" + encodeURIComponent(page) : "&after_id=" + encodeURIComponent(page);
    return `https://${p.host}${p.list}${query}`;
  }
  const askUrl = (provider, model) => {
    if (!acceptsModel(provider, model)) throw new Problem("invalid_model");
    return `https://${PROVIDERS[provider].host}${provider === "gemini" ? `/v1beta/models/${model}:generateContent` : PROVIDERS[provider].ask}`;
  };

  // ------------------------------------------------------------ 그림·목소리(CloudAiMedia)
  const MEDIA = {
    // Gemini 그림은 Api-Revision 머리글이 있어야 하는데, 브라우저 사전 요청(CORS)에서 그 머리글을 막아 웹에서는 뺀다(2026-12-06 확인)
    images: { openai: [["gpt-image-2.6-flare", "GPT Image 2.6 Flare"], ["gpt-image-1-mini", "GPT Image 1 mini"]], gemini: [], xai: [["grok-imagine-image-2.0", "Grok Imagine 2.0"]] },
    speech: { openai: [["gpt-4o-mini-tts", "GPT‑4o mini TTS"], ["tts-1", "TTS 1"]], gemini: [["gemini-3.8-flash-lite-tts", "Gemini 3.8 Flash Lite TTS"], ["gemini-3.8-flash-tts", "Gemini 3.8 Flash TTS"]], xai: [["xai-tts", "Grok TTS"]] },
    voices: { openai: [["alloy", "Alloy"], ["nova", "Nova"], ["onyx", "Onyx"]], gemini: [["Kore", "Kore"], ["Aoede", "Aoede"], ["Charon", "Charon"]], xai: [["eve", "Eve"]] },
  };
  const items = (list) => list.map(([id, label]) => ({ id, label }));
  function catalog() {
    const images = {}, speech = {};
    for (const p of ["openai", "gemini", "xai"]) {
      images[p] = items(MEDIA.images[p]);
      speech[p] = { models: items(MEDIA.speech[p]), voices: items(MEDIA.voices[p]) };
    }
    return { ok: true, images, speech };
  }
  function choose(data, field, allowed) {
    if (data?.[field] == null) { if (!allowed.length) throw new Problem("unsupported_web"); return allowed[0][0]; }
    if (typeof data[field] !== "string" || !allowed.some(([id]) => id === data[field])) throw new Problem("invalid_model");
    return data[field];
  }
  function mediaPrompt(provider, operation, data) {
    if (!["openai", "gemini", "xai"].includes(provider)) throw new Problem("invalid_provider");
    const image = operation === "image";
    const model = choose(data, "model", image ? MEDIA.images[provider] : MEDIA.speech[provider]);
    const raw = data?.[image ? "prompt" : "text"];
    if (typeof raw !== "string") throw new Problem("invalid_request");
    const text = raw.trim();
    if (!text) throw new Problem("invalid_messages");
    if (text.length > 4000) throw new Problem("request_limit");
    let path, body, responseLimit;
    if (image) {
      responseLimit = 9 * 1024 * 1024;
      const aspect = data.aspect ?? "square";
      if (!["square", "wide", "tall"].includes(aspect)) throw new Problem("invalid_request");
      path = "/v1/images/generations";
      body = { model, prompt: text, n: 1 };
      if (provider === "openai") Object.assign(body, { size: aspect === "wide" ? "1536x1024" : aspect === "tall" ? "1024x1536" : "1024x1024", quality: "low" });
      else Object.assign(body, { aspect_ratio: aspect === "wide" ? "3:2" : aspect === "tall" ? "2:3" : "1:1", response_format: "b64_json" });
    } else {
      const voice = choose(data, "voice", MEDIA.voices[provider]);
      responseLimit = 3 * 1024 * 1024;
      if (provider === "gemini") {
        path = "/v1beta/interactions";
        body = { model, input: [{ type: "user_input", content: [{ type: "text", text }] }], response_format: { type: "audio", mime_type: "audio/wav" }, generation_config: { speech_config: [{ voice }] } };
      } else if (provider === "openai") {
        path = "/v1/audio/speech";
        body = { model, voice, input: text, response_format: "mp3" };
      } else {
        path = "/v1/tts";
        body = { voice_id: voice, text, language: "ko" };
      }
    }
    return { model, url: `https://${PROVIDERS[provider].host}${path}`, body: JSON.stringify(body), responseLimit };
  }
  const tag = (bytes, start, text) => [...text].every((c, i) => bytes[start + i] === c.charCodeAt(0));
  function decodeBase64(value, limit) {
    if (typeof value !== "string" || !value || value.length > Math.ceil(limit / 3) * 4 + 16) throw new Problem("response_limit");
    let bin;
    try { bin = atob(value.replace(/\s+/g, "")); } catch { throw new Problem("invalid_response"); }
    if (!bin.length || bin.length > limit) throw new Problem("response_limit");
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }
  async function imageAsset(bytes) {
    const mime = bytes[0] === 0x89 && tag(bytes, 1, "PNG") ? "image/png" : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg" : tag(bytes, 0, "RIFF") && tag(bytes, 8, "WEBP") ? "image/webp" : "";
    if (!mime) throw new Problem("invalid_response");
    const blob = new Blob([bytes], { type: mime });
    try {
      const bitmap = await createImageBitmap(blob);
      const ok = bitmap.width > 0 && bitmap.height > 0 && bitmap.width <= 4096 && bitmap.height <= 4096;
      bitmap.close?.();
      if (!ok) throw new Problem("invalid_response");
    } catch (e) { throw e instanceof Problem ? e : new Problem("invalid_response"); }
    return blob;
  }
  function audioAsset(bytes, mime) {
    if (bytes.length < 4 || bytes.length > 2 * 1024 * 1024) throw new Problem("response_limit");
    if (bytes.length >= 44 && tag(bytes, 0, "RIFF") && tag(bytes, 8, "WAVE")) return new Blob([bytes], { type: "audio/wav" });
    if (tag(bytes, 0, "ID3") || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return new Blob([bytes], { type: "audio/mpeg" });
    if (typeof mime === "string" && mime.startsWith("audio/l16") && bytes.length % 2 === 0) {
      const head = new DataView(new ArrayBuffer(44));
      [[0, 0x46464952], [4, 36 + bytes.length], [8, 0x45564157], [12, 0x20746d66], [16, 16], [24, 24000], [28, 48000], [36, 0x61746164], [40, bytes.length]].forEach(([at, v]) => head.setUint32(at, v, true));
      [[20, 1], [22, 1], [32, 2], [34, 16]].forEach(([at, v]) => head.setUint16(at, v, true));
      return new Blob([head.buffer, bytes], { type: "audio/wav" });
    }
    throw new Problem("invalid_response");
  }
  function geminiMedia(result, type) {
    const steps = Array.isArray(result?.steps) ? result.steps : [];
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i]?.type !== "model_output" || !Array.isArray(steps[i].content)) continue;
      for (let j = steps[i].content.length - 1; j >= 0; j--) {
        const part = steps[i].content[j];
        if (part?.type === type && typeof part.data === "string" && part.data) return part;
      }
    }
    return null;
  }
  async function renderMedia(provider, operation, raw) {
    const image = operation === "image";
    if (!image && provider !== "gemini") return audioAsset(raw, null);
    let result;
    try { result = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new Problem("invalid_response"); }
    if (provider === "gemini") {
      const part = geminiMedia(result, image ? "image" : "audio");
      if (!part) throw new Problem("empty_response");
      const bytes = decodeBase64(part.data, image ? 6 * 1024 * 1024 : 2 * 1024 * 1024);
      return image ? imageAsset(bytes) : audioAsset(bytes, part.mime_type);
    }
    const first = Array.isArray(result?.data) ? result.data[0] : null;
    if (!first?.b64_json) throw new Problem("empty_response");
    return imageAsset(decodeBase64(first.b64_json, 6 * 1024 * 1024));
  }
  // 받은 그림·소리는 잠깐 메모리에 두고, 화면이 /cloud-media/<표> 주소로 가져가게 한다(web-host.js가 fetch를 가로챈다)
  const assets = new Map();
  function storeAsset(blob) {
    const now = Date.now();
    for (const [token, a] of assets) if (a.expires <= now) assets.delete(token);
    while (assets.size >= 8) assets.delete(assets.keys().next().value);
    const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    assets.set(token, { blob, expires: now + 5 * 60 * 1000 });
    return { token, mime: blob.type, size: blob.size };
  }
  function mediaResponse(token) {
    const a = assets.get(token);
    if (!a || a.expires <= Date.now()) return null;
    return new Response(a.blob, { headers: { "Content-Type": a.blob.type, "Content-Length": String(a.blob.size) } });
  }

  // ------------------------------------------------------------ 요청 실행
  function headers(provider, key, extra) {
    const h = { ...extra };
    if (provider === "anthropic") Object.assign(h, { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" });
    else if (provider === "gemini") h["x-goog-api-key"] = key;
    else h.Authorization = "Bearer " + key;
    return h;
  }
  async function bytes(request, url, key, body, limit) {
    const target = new URL(url);
    if (target.protocol !== "https:" || target.host !== PROVIDERS[request.provider].host) throw new Problem("invalid_request");
    if (request.stopped) throw new Problem("cancelled");
    const binary = request.operation === "speak" && request.provider !== "gemini";
    const extra = { Accept: binary ? "audio/mpeg" : "application/json" };
    if (body != null) extra["Content-Type"] = "application/json; charset=utf-8";
    let response;
    try {
      response = await fetch(target.href, { method: body == null ? "GET" : "POST", headers: headers(request.provider, key, extra), body: body ?? undefined,
        signal: request.controller.signal, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", mode: "cors" });
    } catch (e) {
      if (request.stopped) throw new Problem("cancelled");
      throw new Problem("network_error");
    }
    if (!response.ok) throw new Problem(httpError(response.status));
    if (Number(response.headers.get("Content-Length") || 0) > limit) throw new Problem("response_limit");
    const reader = response.body?.getReader();
    if (!reader) {
      const all = new Uint8Array(await response.arrayBuffer());
      if (all.length > limit) throw new Problem("response_limit");
      return all;
    }
    const parts = [];
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) { reader.cancel().catch(() => {}); throw new Problem("response_limit"); }
        parts.push(value);
      }
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem(request.stopped ? "cancelled" : "network_error");
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  async function json(request, url, key, body) {
    const raw = await bytes(request, url, key, body, LIMIT.response);
    try { return JSON.parse(new TextDecoder().decode(raw)); } catch { throw new Problem("invalid_response"); }
  }
  function start(request) {
    if (requests.size >= MAX_PENDING) throw new Problem("busy");
    if (requests.has(request.id)) throw new Problem("duplicate_request");
    const state = states[request.provider];
    request.revision = state.revision;
    request.controller = new AbortController();
    if (request.override != null) { state.validation = null; request.validationRevision = ++state.validationRevision; }
    requests.set(request.id, request);
    request.deadline = setTimeout(() => abort(request, "timeout"), request.media ? MEDIA_MS : request.operation === "ask" ? ASK_MS : LIST_MS);
    // 결과는 이 함수가 끝난 뒤(화면이 기다리기 시작한 뒤) 사건으로 보낸다
    setTimeout(() => work(request), 0);
  }
  async function work(request) {
    try {
      if (request.stopped) throw new Problem("cancelled");
      const key = request.override ?? keyOf(request.provider);
      if (!key) throw new Problem("key_missing");
      if (request.body != null && request.body.includes(key)) throw new Problem("request_contains_key");
      if (request.media) {
        const raw = await bytes(request, request.media.url, key, request.body, request.media.responseLimit);
        const blob = await renderMedia(request.provider, request.operation, raw);
        if (request.stopped) throw new Problem("cancelled");
        finish(request, { asset: storeAsset(blob) });
      } else if (request.operation === "ask") {
        if (request.model.includes(key)) throw new Problem("invalid_model");
        const reply = answer(request.provider, await json(request, askUrl(request.provider, request.model), key, request.body), key, request.model);
        finish(request, { answer: reply });
      } else {
        const models = new Map();
        let page = null;
        for (let i = 0; i < LIMIT.pages; i++) {
          const next = addModels(request.provider, await json(request, listUrl(request.provider, page), key, null), key, models);
          if (!next || next === page || models.size >= LIMIT.models) break;
          page = next;
        }
        if (!models.size) throw new Problem("no_models");
        finish(request, { models, validation: request.override == null ? null : { fingerprint: await fingerprint(key), models, expiresAt: Date.now() + VALIDATION_MS } });
      }
    } catch (e) {
      finish(request, { code: e instanceof Problem ? e.code : "provider_error" });
    }
  }
  function abort(request, code) {
    if (!finish(request, { code })) return false;
    request.stopped = true;
    try { request.controller.abort(); } catch { /* 이미 끝났다 */ }
    return true;
  }
  function finish(request, outcome) {
    if (requests.get(request.id) !== request) return false;
    requests.delete(request.id);
    clearTimeout(request.deadline);
    let code = outcome.code || null;
    if (code === "cancelled" || code === "timeout") request.stopped = true;
    const state = states[request.provider];
    if (request.revision !== state.revision) code = "cancelled";
    else if (outcome.validation) {
      if (request.validationRevision === state.validationRevision) state.validation = outcome.validation;
      else code = "cancelled";
    } else if (request.override == null && !code) {
      state.connected = true;
      state.lastError = null;
      if (outcome.answer) state.currentModel = outcome.answer.actualModel;
      if (outcome.models) state.models = outcome.models;
    } else if (request.override == null && code !== "cancelled") {
      state.lastError = code;
      if (["key_invalid", "permission_denied", "storage_error", "key_missing", "timeout", "network_error"].includes(code)) state.connected = false;
    }
    const detail = { id: request.id, operation: request.operation, provider: request.provider, ok: !code };
    if (code) detail.error = error(code);
    else if (outcome.asset) Object.assign(detail, { asset: outcome.asset, model: request.model });
    else if (outcome.answer) Object.assign(detail, { model: request.model, currentModel: outcome.answer.actualModel, verifiedModel: outcome.answer.verifiedModel, text: outcome.answer.text, truncated: outcome.answer.truncated });
    else detail.models = modelJson(outcome.models);
    window.dispatchEvent(new CustomEvent("mungyeol-cloud-ai", { detail }));
    return true;
  }

  // ------------------------------------------------------------ 화면이 부르는 이름들
  async function handle(operation, data = {}) {
    try {
      switch (operation) {
        case "cloudAiStatus": return status();
        case "cloudAiMediaCatalog": return catalog();
        case "cloudAiReleaseMedia":
          if (!/^[0-9a-f]{32}$/.test(String(data.token))) throw new Problem("invalid_request");
          assets.delete(data.token);
          return { ok: true };
        case "cloudAiSaveKey": return await saveKey(providerOf(data), keyArg(data));
        case "cloudAiDeleteKey": return deleteKey(providerOf(data));
        case "cloudAiSelectModel": {
          const provider = providerOf(data);
          if (!acceptsModel(provider, data.model)) throw new Problem("invalid_model");
          return select(provider, data.model);
        }
        case "cloudAiSwitch": return select(providerOf(data), null);
        case "cloudAiListModels": {
          const provider = providerOf(data);
          const override = data.key == null ? null : keyArg(data);
          const id = requestId(data);
          if (override != null && id.includes(override)) throw new Problem("invalid_request");
          start({ id, provider, operation: "list", override });
          return { ok: true };
        }
        case "cloudAiAsk": {
          const provider = providerOf(data);
          const id = requestId(data);
          const model = data.model == null ? selectedModel(provider) : data.model;
          if (model == null) throw new Problem("model_missing");
          if (!acceptsModel(provider, model)) throw new Problem("invalid_model");
          start({ id, provider, operation: "ask", model, body: askBody(provider, model, data), override: null });
          return { ok: true };
        }
        case "cloudAiImage":
        case "cloudAiSpeak": {
          const provider = providerOf(data);
          const id = requestId(data);
          const action = operation === "cloudAiImage" ? "image" : "speak";
          const media = mediaPrompt(provider, action, data);
          start({ id, provider, operation: action, model: media.model, body: media.body, media, override: null });
          return { ok: true };
        }
        case "cloudAiCancel": {
          const running = requests.get(requestId(data));
          return { ok: true, cancelled: !!running && abort(running, "cancelled") };
        }
        // ChatGPT 구독 로그인은 웹에서 쓰지 않는다(브라우저 안에서 로그인 결과를 받을 수 없다)
        case "cloudAiPlanStatus": return { ok: true, sharing: false, signedIn: false };
        default: throw new Problem("unsupported_web");
      }
    } catch (e) {
      return failure(e instanceof Problem ? e.code : "invalid_request");
    }
  }
  return { handle, mediaResponse };
};
