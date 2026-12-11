// AI가 문서에 직접 글·표·그림을 넣는다. 쓰는 동안 문서 안에 빛나는 초안 상자가 생기고 글이 흘러나오며,
// 다 쓰면 넣기·다시·버리기를 고른다. 넣을 때는 줄·표 줄이 차례로 떠오르고, 그림은 흐릿했다가 선명해진다.
"use strict";
(() => {
  const MG = window.MG;
  const { $, esc, icon, brand, editor, ui, host } = MG;

  // ---------------------------------------------------------------- 마크다운 → 문서 HTML
  function inline(t) {
    return esc(t)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  }
  function renderMarkdown(md) {
    const lines = String(md || "").replace(/\r/g, "").replace(/^```[a-z]*\n?|```$/gm, "").split("\n");
    const out = [];
    let i = 0;
    const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      if (isRow(l)) {
        const rows = [];
        while (i < lines.length && isRow(lines[i])) { rows.push(lines[i]); i++; }
        const real = rows.map((r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())).filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c)));
        if (real.length) {
          const [head, ...rest] = real;
          out.push(`<table><tbody><tr>${head.map((c) => `<th>${inline(c) || "<br>"}</th>`).join("")}</tr>${rest.map((r, k) => `<tr style="--i:${k + 1}">${head.map((_, j) => `<td>${inline(r[j] || "") || "<br>"}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
        }
        continue;
      }
      const h = /^(#{1,4})\s+(.*)$/.exec(l);
      if (h) { const n = Math.min(4, h[1].length + 1); out.push(`<h${n}>${inline(h[2])}</h${n}>`); i++; continue; }
      if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l)) { out.push("<hr>"); i++; continue; }
      if (/^\s*>/.test(l)) { const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, "")); i++; } out.push(`<blockquote>${inline(q.join(" "))}</blockquote>`); continue; }
      if (/^\s*([-*+•]|\d+[.)])\s+/.test(l)) {
        const ordered = /^\s*\d+[.)]/.test(l);
        const items = [];
        while (i < lines.length && /^\s*([-*+•]|\d+[.)])\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*+•]|\d+[.)])\s+/, "")); i++; }
        out.push(`<${ordered ? "ol" : "ul"}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`);
        continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !isRow(lines[i]) && !/^(#{1,4})\s|^\s*>|^\s*([-*+•]|\d+[.)])\s+/.test(lines[i])) { para.push(lines[i]); i++; }
      out.push(`<p>${inline(para.join(" "))}</p>`);
    }
    return out.join("");
  }
  function htmlTables(text) {
    const source = String(text || "");
    const blocks = [];
    const tags = /<table\b[^>]*>|<\/table\s*>/gi;
    let depth = 0, start = 0, match;
    while ((match = tags.exec(source))) {
      if (/^<table\b/i.test(match[0])) { if (!depth) start = match.index; depth++; }
      else if (depth && !--depth) blocks.push({ start, end: tags.lastIndex, html: source.slice(start, tags.lastIndex) });
    }
    return blocks;
  }
  function normalizeTableColors(root) {
    // Table/group/row fills must be stored on cells so HWPX preserves them.
    for (const cell of root.querySelectorAll("td,th")) {
      let color = "";
      for (let ancestor = cell; ancestor; ancestor = ancestor.parentElement) {
        color = ancestor.style?.backgroundColor || "";
        if (!color && ancestor.hasAttribute("bgcolor")) {
          const probe = cell.ownerDocument.createElement("span");
          probe.style.backgroundColor = ancestor.getAttribute("bgcolor");
          color = probe.style.backgroundColor;
        }
        if (/^(transparent|rgba\([^)]*,\s*0(?:\.0+)?\))$/i.test(color)) color = "";
        if (color || ancestor === root) break;
      }
      if (color) cell.style.backgroundColor = color;
    }
    const sources = [...root.querySelectorAll("table,thead,tbody,tfoot,tr")];
    if (root.matches?.("table,thead,tbody,tfoot,tr")) sources.push(root);
    for (const source of sources) {
      source.style.removeProperty("background");
      source.style.removeProperty("background-color");
      source.removeAttribute("bgcolor");
      if (!source.getAttribute("style")) source.removeAttribute("style");
    }
  }
  function tableHtml(html) {
    const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
    normalizeTableColors(parsed.body);
    return MG.sanitize(parsed.body.innerHTML);
  }
  function markdownToHtml(text) {
    const source = String(text || "").replace(/^\s*```[^\n]*\n|^\s*```\s*$/gm, "");
    const tables = htmlTables(source);
    if (!tables.length) return renderMarkdown(source);
    const out = [];
    let offset = 0;
    for (const table of tables) {
      out.push(renderMarkdown(source.slice(offset, table.start)), tableHtml(table.html));
      offset = table.end;
    }
    out.push(renderMarkdown(source.slice(offset)));
    return out.join("");
  }
  const hasTable = (text) => htmlTables(text).length > 0 || /^\s*\|.*\|\s*$/m.test(text || "");

  // ---------------------------------------------------------------- 효과를 붙여 넣기
  function tag(html) {
    const wrap = document.createElement("div");
    wrap.innerHTML = html;
    [...wrap.children].forEach((el, k) => { el.classList.add("mg-ai-in"); el.style.setProperty("--i", String(k)); el.querySelectorAll("tr").forEach((tr, j) => tr.style.setProperty("--i", String(j))); });
    return wrap.innerHTML;
  }
  function settleEffects() {
    setTimeout(() => {
      editor.querySelectorAll(".mg-ai-in").forEach((n) => { n.classList.remove("mg-ai-in"); n.style.removeProperty("--i"); if (!n.className) n.removeAttribute("class"); if (!n.getAttribute("style")) n.removeAttribute("style"); });
      editor.querySelectorAll("tr[style]").forEach((tr) => { tr.style.removeProperty("--i"); if (!tr.getAttribute("style")) tr.removeAttribute("style"); });
      MG.settle?.();
    }, 2200);
  }
  function insertWithEffect(html, { replace = null } = {}) {
    // 초안·그림 상자 자리에 바로 바꿔 끼운다. 예전에는 상자 앞 개체의 끝에 커서를 두고 붙였는데, 앞이 표·차트·목록이면
    // 그 안으로 들어가 버려 그림이 사라졌다(사용자 제보 2026-11-29 “그림 만들었는데 본 문서에서 그림 사라짐”).
    // 그리는 사이 상자가 없어졌으면(되돌리기 등) 커서가 있던 문단 뒤에 새 자리를 잡는다.
    if (replace === "caret") replace = null;
    else if (replace && !editor.contains(replace)) { const spot = document.createElement("div"); placeAfterCaret(spot); replace = spot; }
    if (replace) {
      const t = document.createElement("template");
      const near = replace.previousElementSibling || replace.nextElementSibling;
      t.innerHTML = tag(MG.sanitize ? MG.sanitize(MG.adoptStyle && near ? MG.adoptStyle(html, near) : html) : html);
      const nodes = [...t.content.childNodes];
      replace.replaceWith(...nodes);
      MG.settleAdopted?.();
      const last = nodes.filter((n) => n.nodeType === 1).at(-1);
      if (last) { const r = document.createRange(); r.selectNodeContents(last); r.collapse(false); MG.selectRange(r); }
    } else { MG.restoreRange(); MG.insertHTML(tag(MG.adoptStyle ? MG.adoptStyle(html, MG.activeRange()) : html)); MG.settleAdopted?.(); }
    MG.commit();
    settleEffects();
    const first = editor.querySelector(".mg-ai-in");
    first?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function insertMarkdown(md) { insertWithEffect(markdownToHtml(md)); MG.toast(hasTable(md) ? "표를 넣었어요." : "문서에 넣었어요."); }

  // ---------------------------------------------------------------- 문서 안 초안 상자
  function placeAfterCaret(node) {
    const r = MG.activeRange() || ui.lastRange;
    const block = r && editor.contains(r.startContainer) ? MG.getBlock(r.startContainer) : null;
    const top = block ? (block.closest("table") || block.closest("ul,ol") || block) : null;
    let anchor = top;
    while (anchor && anchor.parentElement !== editor) anchor = anchor.parentElement;
    if (anchor) anchor.after(node); else editor.append(node);
    node.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function who() { const c = MG.ai.status?.current; return c ? { id: c.id, label: c.label } : { id: "anthropic", label: "AI" }; }
  function draftParticipants(box, participants) {
    const badge = box.querySelector(".d-team");
    const people = (participants || []).filter(p => p?.id);
    badge.hidden = people.length < 2;
    badge.textContent = badge.hidden ? "" : `AI 협업 · ${people.map(p => p.label || p.id).join(" · ")}`;
    badge.title = badge.hidden ? "" : people.map(p => [p.label || p.id, p.model].filter(Boolean).join(" · ")).join(" / ");
    return !badge.hidden;
  }
  function draftBox(title) {
    const box = document.createElement("div");
    box.className = "mg-ai-draft live";
    box.contentEditable = "false";
    const w = who();
    box.innerHTML = `<div class="d-head"><span class="d-mark">${brand(w.id)}</span><span class="d-title">${esc(title)}</span><span class="d-state">${esc(w.label)}가 쓰는 중</span><span class="d-team" hidden></span><span class="thinking"><i></i><i></i><i></i></span></div><div class="d-body"></div><div class="d-foot" hidden><button type="button" class="chip primary" data-d="accept">${icon("check")}넣기</button><button type="button" class="chip" data-d="retry">${icon("refresh")}다시</button><button type="button" class="chip" data-d="discard">${icon("close")}버리기</button></div>`;
    placeAfterCaret(box);
    return box;
  }
  const DOC_ACTIONS = { write: "글 써서 넣기", table: "표 만들어 넣기", continue: "이어 쓰기", image: "그림 만들어 넣기" };
  function contextNow() {
    const r = ui.lastRange && !ui.lastRange.collapsed && editor.contains(ui.lastRange.startContainer) ? ui.lastRange : null;
    if (r) return { text: r.toString().trim(), scope: "selection" };
    const c = editor.cloneNode(true);
    c.querySelectorAll(".mg-ai-draft, .mg-ai-imgwait").forEach((n) => n.remove());
    return { text: (editor.querySelector(".mg-ai-draft, .mg-ai-imgwait") ? c.textContent : editor.innerText).trim(), scope: "document" };
  }
  async function ensureReady() {
    if (!MG.ai.status?.ready) await MG.loadAIStatus();
    if (!MG.ai.status?.ready) { MG.openAISetup(); return false; }
    return true;
  }
  function askWhat({ glyph, title, lead, placeholder, chips, value = "" }) {
    return new Promise((resolve) => {
      MG.openSheet({
        html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph ai">${icon(glyph)}</div><h2>${esc(title)}</h2><p class="lead">${lead}</p></div>
          <label class="field"><span>요청</span><textarea class="textarea" name="q" rows="3" placeholder="${esc(placeholder)}" autofocus>${esc(value)}</textarea></label>
          <div class="chips-row">${chips.map((c) => `<button type="button" class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join("")}</div></div>
          <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${icon("sparkles")} 만들기</button></div>`,
        onOpen: (f) => f.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => { f.elements.q.value = b.dataset.q; f.elements.q.focus(); })),
        onCancel: () => resolve(null),
        onSubmit: (d) => { const q = String(d.get("q")).trim(); if (!q) throw new Error("무엇을 만들지 적어 주세요."); resolve(q); },
      });
    });
  }

  async function quick(action, preset = null) {
    if (action === "image") return imageDialog(preset);
    if (!(await ensureReady())) return;
    const ctx = contextNow();
    let prompt = preset;
    if (!prompt && action === "write") {
      prompt = await askWhat({ glyph: "writeAI", title: "AI로 글 써서 넣기", lead: "쓴 글은 커서 아래에 초안으로 먼저 보여요. 마음에 들면 넣어요.", placeholder: "예: 이 문서의 결론 문단을 써 줘", chips: ["이 문서의 결론 문단", "앞 문단을 이어서 한 문단", "핵심을 세 줄 요약", "발표 원고 첫머리"] });
      if (!prompt) return;
    }
    if (!prompt && action === "table") {
      prompt = await askWhat({ glyph: "tableAI", title: "AI로 표 만들어 넣기", lead: ctx.scope === "selection" ? "고른 글을 바탕으로 표를 만들어요." : "문서 내용을 바탕으로 표를 만들어요. 고른 글이 있으면 그 글만 써요.", placeholder: "예: 본문에 나온 자료를 연도·수치·출처로 정리", chips: ["핵심 개념과 뜻", "주장과 근거 대조표", "일정·담당 정리", "장단점 비교"] });
      if (!prompt) return;
    }
    const box = draftBox(DOC_ACTIONS[action] || "AI");
    const body = box.querySelector(".d-body");
    const state = box.querySelector(".d-state");
    const team = window.MGTeam?.team?.jobs?.text;
    const picks = team?.picks || team?.pick;
    if (Array.isArray(picks) && draftParticipants(box, picks.map(id => team.options.find(option => option.id === id)))) state.textContent = "함께 쓰는 중";
    let acc = "";
    let raf = 0;
    const paint = () => { raf = 0; body.innerHTML = markdownToHtml(acc) + '<span class="caret"></span>'; };
    const id = `d${Date.now().toString(36)}`;
    const cancel = () => host.ai.cancel(id);
    box._cancel = cancel;
    const res = await host.ai.ask(id, { action, prompt: prompt || "", context: ctx.text, scope: ctx.scope, title: MG.doc.title, history: [] }, (piece) => { acc += piece; if (!raf) raf = requestAnimationFrame(paint); });
    cancelAnimationFrame(raf);
    box.classList.remove("live");
    box.querySelector(".thinking")?.remove();
    const together = draftParticipants(box, res.collaboration?.participants);
    if (!res.ok) {
      box.classList.add("failed");
      state.textContent = res.code === "cancelled" ? "멈췄어요" : "만들지 못했어요";
      body.innerHTML = `<div class="msg-error">${icon("alert")}<div>${esc(res.error)}</div></div>`;
      box.querySelector(".d-foot").hidden = false;
      box.querySelector('[data-d="accept"]').hidden = true;
    } else {
      box.classList.add("ready");
      state.textContent = together ? "작성과 교차 검토를 마쳤어요" : `${who().label} · 다 썼어요`;
      body.innerHTML = markdownToHtml(res.text);
      box.querySelector(".d-foot").hidden = false;
      box._md = res.text;
    }
    box.querySelector(".d-foot").onclick = (e) => {
      const b = e.target.closest("[data-d]");
      if (!b) return;
      if (b.dataset.d === "discard") { box.classList.add("leaving"); setTimeout(() => box.remove(), 260); }
      else if (b.dataset.d === "retry") { box.remove(); quick(action, prompt); }
      else { const html = markdownToHtml(box._md); insertWithEffect(html, { replace: box }); MG.toast(action === "table" ? "표를 넣었어요. 되돌리려면 Ctrl+Z" : "문서에 넣었어요. 되돌리려면 Ctrl+Z"); }
    };
  }

  // ---------------------------------------------------------------- 그림 만들기
  const STYLES = [["illust", "일러스트"], ["photo", "사진"], ["water", "수채화"], ["icon", "아이콘"], ["diagram", "도식"]];
  const ASPECTS = [["wide", "가로", "3 / 2"], ["square", "정사각", "1 / 1"], ["tall", "세로", "2 / 3"]];
  // 내 컴퓨터에서 그리기 안내(그래픽 메모리에 맞춘 추천, 공식 페이지 링크 — 내려받기는 사용자가 직접)
  const LOCAL_IMAGE_TOOLS = [
    { name: "Stable Diffusion WebUI Forge", note: "문결이 바로 그림을 그려요. 실행할 때 --api 를 붙이세요(기본 주소 127.0.0.1:7860).", url: "https://github.com/lllyasviel/stable-diffusion-webui-forge" },
    { name: "ComfyUI", note: "노드로 직접 다루는 프로그램이에요. 켜져 있으면 알려 드리지만, 문결이 대신 그리지는 않아요.", url: "https://www.comfy.org/" },
  ];
  const LOCAL_IMAGE_MODELS = [
    { name: "FLUX.1 [schnell]", need: 12, note: "4단계로 빠르고 품질이 좋아요(fp8 기준 약 12GB). Apache-2.0", url: "https://huggingface.co/black-forest-labs/FLUX.1-schnell" },
    { name: "Stable Diffusion XL 1.0", need: 8, note: "가장 널리 쓰여 화풍 모델이 많아요(약 6.5GB).", url: "https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0" },
    { name: "Stable Diffusion 3.5 Medium", need: 8, note: "글자·구도 표현이 나아졌어요(약 5GB, 커뮤니티 라이선스).", url: "https://huggingface.co/stabilityai/stable-diffusion-3.5-medium" },
  ];
  async function renderLocal(box, selection) {
    box.innerHTML = '<div class="iml-row">' + icon("chip") + '<span>이 PC에서 그림 프로그램을 찾는 중…</span></div>';
    const r = await host.local.imageProbe().catch(() => null);
    const vram = r?.machine?.vramGB || 0;
    const usingLocalText = MG.ai.status?.provider === "local";
    if (!box.isConnected || box.dataset.model !== selection.model) return;
    const curImg = selection.model !== "forge" && selection.model !== "svg" ? selection.modelName : null;
    let html = "";
    if (curImg) {
      html += '<div class="iml-found ok">' + icon("check") + '<div><strong>내 컴퓨터 그림 모델로 그려요</strong><small>' + esc(curImg) + ' · stable-diffusion.cpp · 인터넷 없이 그려요</small></div></div>';
    } else if (selection.model === "svg") {
      html += '<div class="iml-found ok">' + icon("check") + '<div><strong>내 컴퓨터 글 모델로 SVG 도식을 그려요</strong><small>' + esc(selection.modelName) + '</small></div></div>';
    } else if (selection.model === "forge" && r?.forge) {
      html += '<div class="iml-found ok">' + icon("check") + '<div><strong>Stable Diffusion WebUI를 찾았어요</strong><small>' + esc(r.forge.current || r.forge.models[0] || "모델") + ' · ' + esc(r.forge.base.replace("http://", "")) + ' · 인터넷 없이 그려요</small></div></div>';
    } else {
      html += '<div class="iml-found">' + icon("info") + '<div><strong>켜진 그림 프로그램이 없어요</strong><small>' + (usingLocalText ? "지금은 내 컴퓨터 글쓰는 AI가 간단한 SVG 도식을 그려요. 사진 같은 그림은 아래 프로그램을 켜면 돼요." : "아래 프로그램 하나를 설치해 켜면 인터넷 없이 그릴 수 있어요. 또는 AI 연결에서 ‘내 컴퓨터 글쓰는 AI’를 연결하면 SVG 도식으로 그려요.") + '</small></div></div>';
    }
    if (!curImg && !r?.forge) html += '<button type="button" class="pill blue iml-get" data-team-get-img>' + icon("download") + '내 컴퓨터 이미지용 AI에서 그림 모델 받기</button>';
    if (r?.comfy) html += '<div class="iml-found">' + icon("info") + '<div><strong>ComfyUI가 켜져 있어요</strong><small>ComfyUI 화면에서 직접 그린 뒤 그림을 끌어다 놓으면 들어가요.</small></div></div>';
    html += '<div class="iml-title">이 PC(' + esc(r?.machine?.gpu || "그래픽 카드") + (vram ? " · " + vram + "GB" : "") + ')에 맞는 그림 모델</div><div class="iml-list">' +
      LOCAL_IMAGE_MODELS.map((m) => '<button type="button" class="iml-item" data-policy-url="' + esc(m.url) + '"><strong>' + esc(m.name) + '</strong><span class="pill-fit ' + (vram >= m.need ? "gpu" : vram >= m.need - 4 ? "mixed" : "big") + '">' + (vram >= m.need ? "넉넉해요" : vram >= m.need - 4 ? "빠듯해요" : "버거워요") + '</span><small>' + esc(m.note) + '</small></button>').join("") + '</div>' +
      '<div class="iml-title">그림 프로그램</div><div class="iml-list">' +
      LOCAL_IMAGE_TOOLS.map((t) => '<button type="button" class="iml-item" data-policy-url="' + esc(t.url) + '"><strong>' + esc(t.name) + '</strong>' + icon("external") + '<small>' + esc(t.note) + '</small></button>').join("") + '</div>' +
      '<p class="iml-note">설치와 모델 내려받기(수 GB)는 직접 해 주세요. 한 번 받아 두면 인터넷 없이 그리고, 그림은 이 PC 밖으로 나가지 않아요. LM Studio·Ollama의 글 모델은 사진 같은 그림을 못 그려요.</p>';
    box.innerHTML = html;
  }

  // ---------------------------------------------------------------- 그림 AI·그림 모델 고르기(그림 만들기 창과 AI 대화 카드가 함께 쓴다)
  // 사용자 요청 2026-11-29: 그릴 때마다 어느 AI의 어떤 그림 모델로 그릴지 묻는다. 이미 골라 둔 AI가 있으면 “이 AI로 만들까요?”.
  // 글 모델(gpt-5.6-luna 같은)로는 그림을 못 그리니 회사마다 그림 모델 목록(최신부터)을 받아 고르게 하고,
  // 클라우드는 예상 요금, 로컬·클라우드 모두 예상 시간을 함께 보여 준다.
  const IM_NAMES = { openai: "ChatGPT API", gemini: "Gemini", xai: "Grok", local: "내 컴퓨터 이미지용 AI", anthropic: "Claude", apple: "Apple Intelligence" };
  const imTile = (id) => `<span class="tile">${id === "local" ? icon("imageAI") : brand(id)}</span>`;
  const costOf = (est, aspect) => window.MGImageCost?.costText(est, aspect) || "";
  const timeOf = (est) => window.MGImageCost?.timeText(est) || "";
  function guessStyle(text) {
    const t = String(text || "");
    return /아이콘|icon|로고|logo|픽토/i.test(t) ? "icon" : /사진|photo|실사/i.test(t) ? "photo" : /수채/.test(t) ? "water" : /도식|다이어그램|흐름도|diagram/i.test(t) ? "diagram" : "illust";
  }
  const guessAspect = (text) => (/아이콘|icon|로고|logo|프로필|정사각/i.test(String(text || "")) ? "square" : /세로|포스터|표지|tall/i.test(String(text || "")) ? "tall" : "wide");

  function mountPicker(box, { getAspect = () => "wide", onChange = () => {} } = {}) {
    const st = { list: [], chosen: null, model: null, how: null, touched: false, ready: false, last: null };
    box.classList.add("im-picker");
    box.innerHTML = `<p class="im-ask"><span class="spinner"></span> 그릴 수 있는 AI와 그림 모델을 확인하는 중…</p>`;
    const cur = () => st.list.find((p) => p.provider === st.chosen) || null;
    const nameOf = (p, m) => (p?.names?.[m] || m || "");
    const estOf = () => cur()?.est?.[st.model] || null;
    function ask() {
      const p = cur();
      const el = box.querySelector(".im-ask");
      if (!el) return;
      if (!st.list.some((x) => x.ready)) { el.innerHTML = `그림을 그릴 수 있는 AI가 아직 없어요. <button type="button" class="link-button" data-im-setup="openai">AI 키 넣기</button>${host.platform === "android" ? "" : ' 또는 <button type="button" class="link-button" data-im-setup="localimg">내 컴퓨터 이미지용 AI에서 그림 모델 받기</button>'}`; return; }
      if (p && !p.ready) {
        el.innerHTML = esc(p.why || "선택한 그림 AI를 사용할 수 없어요.") + (p.provider === "local" ? ' <button type="button" class="link-button" data-im-setup="localimg">그림 모델 설정</button>' : "");
        return;
      }
      if (!p) { el.innerHTML = "어느 AI로 그릴까요? 아래에서 AI와 그림 모델을 골라 주세요."; return; }
      const who = `<b>${esc(IM_NAMES[p.provider] || p.label)} · ${esc(nameOf(p, st.model))}</b>`;
      if (p.provider === "apple") el.innerHTML = `${who} 시스템 창에서 그림을 만들고 선택해 주세요.`;
      else if (st.touched) el.innerHTML = `${who}로 만들어요.`;
      else if (st.how === "last") el.innerHTML = `지난번에 쓴 ${who}로 만들까요? 다른 AI나 그림 모델을 골라도 돼요.`;
      else if (st.how === "team") el.innerHTML = `함께 쓰기에서 그림은 <b>${esc(IM_NAMES[p.provider])}</b>에게 맡겨 두었어요. <b>${esc(nameOf(p, st.model))}</b>로 만들까요?`;
      else el.innerHTML = `그릴 수 있는 AI는 <b>${esc(IM_NAMES[p.provider])}</b>뿐이에요. <b>${esc(nameOf(p, st.model))}</b>로 만들까요?`;
    }
    function paintEst() {
      const out = box.querySelector(".im-est");
      if (!out) return;
      const p = cur(), est = estOf();
      if (!p || !est || p.provider === "apple") { out.hidden = true; return; }
      const aspect = getAspect();
      const usd = est.usd?.[aspect] ?? est.usd?.wide;
      const priceSub = est.free ? est.priceNote : [est.priceNote, `${est.checked} 기준 어림값`].filter(Boolean).join(" · ");
      out.hidden = false;
      out.innerHTML = `<div class="im-est-item"><small>예상 요금</small><b>${esc(est.free ? "무료" : usd == null ? "요금표 확인" : costOf(est, aspect))}</b><span>${esc(priceSub)}${est.priceUrl && !est.free ? ` <button type="button" class="link-button" data-im-price="${esc(est.priceUrl)}">공식 요금표</button>` : ""}</span></div>
        <div class="im-est-item"><small>예상 시간</small><b>${esc(timeOf(est))}</b><span>${esc(est.timeNote || "")}</span></div>`;
    }
    function paintModels() {
      const p = cur();
      const row = box.querySelector(".im-model-row");
      const sel = box.querySelector(".im-model");
      const why = box.querySelector(".im-why");
      if (!p) { row.hidden = true; why.textContent = ""; paintEst(); return; }
      if (p.provider === "apple") { row.hidden = true; why.textContent = p.ready ? "고른 그림을 본문에 넣어요." : p.why || "준비 전이에요."; paintEst(); return; }
      const aspect = getAspect();
      sel.innerHTML = p.models.map((m) => { const e = p.est?.[m]; return `<option value="${esc(m)}">${esc(nameOf(p, m))}${m === p.default ? " · 기본" : ""}${e ? ` — ${esc(e.free ? "무료" : costOf(e, aspect))} · ${esc(timeOf(e))}` : ""}</option>`; }).join("");
      sel.value = st.model && p.models.includes(st.model) ? st.model : "";
      row.hidden = !p.models.length;
      row.querySelector("span").textContent = p.svg ? "그릴 Claude 모델" : p.provider === "local" ? "그림 모델" : `${IM_NAMES[p.provider]} 그림 모델`;
      why.textContent = !p.ready ? p.why || "준비 전이에요" : p.svg ? "Claude는 그림 모델이 없어 사진 같은 그림 대신 SVG 도식으로 그려요." : p.provider === "local" ? "인터넷 없이 이 PC에서 그려요." : p.models.length > 1 ? `글을 쓰는 ${IM_NAMES[p.provider]} 모델과 따로, 그림을 그릴 모델을 골라요(최신부터).` : "";
      paintEst();
    }
    function setProv(id, how = null) {
      const p = st.list.find((x) => x.provider === id);
      if (!p) return;
      st.chosen = id;
      if (how) st.how = how;
      const last = id !== "local" && st.last?.provider === id ? st.last.model : null;
      st.model = last && p.models.includes(last) ? last : p.default && p.models.includes(p.default) ? p.default : p.models[0] || null;
      box.querySelectorAll(".im-chip").forEach((c) => c.setAttribute("aria-pressed", c.dataset.imageProvider === id));
      st.ready = !!p.ready && (!!st.model || p.provider === "local");
      paintModels(); ask();
      onChange(api.get());
    }
    const api = {
      get: () => { const p = cur(); return { provider: st.chosen, model: st.model, modelName: nameOf(p, st.model), est: estOf(), ready: st.ready, label: p ? IM_NAMES[p.provider] : null }; },
      refresh: () => { paintModels(); },
      st,
    };
    box.addEventListener("click", (e) => {
      const c = e.target.closest(".im-chip");
      if (c) {
        e.preventDefault();
        if (c.classList.contains("off")) {
          if (c.dataset.imageProvider === "local") {
            MG.closeSheet().then(() => MG.openAISetup("localimg"));
          } else MG.toast(c.title || "준비 전이에요.", "warn");
          return;
        }
        st.touched = true;
        setProv(c.dataset.imageProvider);
        return;
      }
      const pr = e.target.closest("[data-im-price]");
      if (pr) { e.preventDefault(); host.openExternal?.(pr.dataset.imPrice); return; }
      const su = e.target.closest("[data-im-setup]");
      if (su) { e.preventDefault(); const go = su.dataset.imSetup; (document.getElementById("sheet").open ? MG.closeSheet() : Promise.resolve()).then(() => MG.openAISetup(go)); }
    });
    box.addEventListener("change", (e) => {
      if (!e.target.matches(".im-model")) return;
      st.model = e.target.value; st.touched = true;
      const p = cur(); st.ready = !!p?.ready;
      ask(); paintEst(); onChange(api.get());
    });
    host.ai.imageModels().then((r) => {
      if (!box.isConnected) return; // 이미 닫았으면 그만
      if (!r?.ok) { box.innerHTML = `<p class="im-ask">${esc(r?.error || "그림 모델을 확인하지 못했어요.")}</p>`; return; }
      st.list = r.providers; st.last = r.last;
      const badge = (p) => {
        if (!p.ready) return p.why || "준비 전";
        if (p.provider === "apple") return "Mac 시스템 창";
        if (p.svg) return "SVG 도식";
        if (p.provider !== "local") return `그림 모델 ${p.models.length}개`;
        return p.models.length === 1 && p.models[0] === "svg" ? "글쓰는 AI가 SVG로" : "인터넷 없이 · 무료";
      };
      box.innerHTML = `<p class="im-ask"></p>
        <div class="im-prov">${st.list.map((p) => `<button type="button" class="im-chip${p.ready ? "" : " off"}" data-image-provider="${p.provider}" aria-pressed="false" title="${esc(p.why || "")}">${imTile(p.provider)}<span><strong>${esc(IM_NAMES[p.provider] || p.label)}</strong><small>${esc(badge(p))}</small></span></button>`).join("")}</div>
        ${r.planConnected ? '<p class="im-plan-note">ChatGPT 구독 이미지 생성은 ChatGPT에서 이용할 수 있어요. 문결의 ChatGPT 그림은 API 연결을 사용해요.</p>' : ""}
        <label class="field im-model-row" hidden><span>그림 모델</span><select class="input im-model"></select></label>
        <p class="im-why"></p>
        <div class="im-est" hidden></div>`;
      MG.addIcons(box);
      const ready = st.list.filter((p) => p.ready);
      const okId = (id) => id && ready.some((p) => p.provider === id);
      if (r.pick) {
        if (st.list.some(p => p.provider === r.pick)) setProv(r.pick, "team");
        else { ask(); onChange(api.get()); }
      }
      else if (okId(r.suggested)) setProv(r.suggested, "auto");
      else if (okId(r.last?.provider)) setProv(r.last.provider, "last");
      else if (ready.length === 1) setProv(ready[0].provider, "only");
      else { ask(); onChange(api.get()); }
    });
    return api;
  }

  async function imageDialog(preset = null) {
    if (!MG.ai.status) await MG.loadAIStatus();
    const picked = ui.lastRange && !ui.lastRange.collapsed ? ui.lastRange.toString().trim().slice(0, 300) : "";
    const start = preset || (picked ? `다음 글의 분위기를 담은 그림: ${picked}` : "");
    const style0 = guessStyle(start), aspect0 = guessAspect(start);
    let picker = null;
    MG.openSheet({
      wide: true,
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph ai">${icon("imageAI")}</div><h2>AI로 그림 만들기</h2><p class="lead">어느 AI의 어떤 그림 모델로 그릴지 고르고, 예상 요금과 시간을 확인한 뒤 만들어요.</p></div>
        <label class="field"><span>무엇을 그릴까요?</span><textarea class="textarea" name="q" rows="3" autofocus placeholder="예: 책상 위 노트북과 노트, 아침 햇살">${esc(start)}</textarea></label>
        <div class="field" data-im-options><span>느낌</span><div class="style-cards">${STYLES.map(([k, l]) => `<label class="sc"><input type="radio" name="style" value="${k}"${k === style0 ? " checked" : ""}><span class="sc-art sc-${k}"></span><small>${l}</small></label>`).join("")}</div></div>
        <div class="field" data-im-options><span>비율</span><div class="seg-mini grow" id="im-aspect">${ASPECTS.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === aspect0}">${l}</button>`).join("")}</div></div>
        <div class="field"><span>어느 AI로 그릴까요?</span><div id="im-pick"></div></div>
        <div class="im-local" id="im-local" hidden></div></div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary" disabled>${icon("sparkles")} 만들기</button></div>`,
      onOpen: (f) => {
        let aspect = aspect0;
        const ok = f.querySelector('button[type="submit"]');
        f._aspect = () => aspect;
        picker = mountPicker(f.querySelector("#im-pick"), {
          getAspect: () => aspect,
          onChange: (pk) => {
            const native = pk.provider === "apple";
            f.querySelectorAll("[data-im-options]").forEach(el => { el.hidden = native; });
            ok.disabled = !pk.ready;
            ok.innerHTML = `${icon("sparkles")} ${native ? "Image Playground 열기" : pk.label ? `${esc(pk.modelName || pk.label)}로 만들기` : "만들기"}`;
            MG.addIcons(ok);
            const box = f.querySelector("#im-local");
            box.hidden = pk.provider !== "local";
            if (pk.provider === "local" && pk.model && box.dataset.model !== pk.model) {
              box.dataset.model = pk.model; renderLocal(box, pk);
            }
          },
        });
        f.querySelector("#im-aspect").onclick = (e) => { const x = e.target.closest("[data-v]"); if (!x) return; aspect = x.dataset.v; x.parentElement.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === x)); picker.refresh(); };
      },
      onSubmit: async (d) => {
        const prompt = String(d.get("q")).trim();
        if (!prompt) throw new Error("무엇을 그릴지 적어 주세요.");
        const pk = picker?.get() || {};
        if (!pk.provider || !pk.ready) throw new Error("그릴 AI와 그림 모델을 골라 주세요.");
        const native = pk.provider === "apple";
        const aspect = native ? null : $("sheet-form")._aspect();
        const style = native ? null : String(d.get("style") || "illust");
        const turn = MG.doc.turn;
        await MG.closeSheet();
        drawImage({ prompt, style, aspect, provider: pk.provider, model: pk.model, modelName: pk.modelName, est: pk.est, turn });
        return true;
      },
    });
  }

  // AI 대화에서 그림을 부탁하면(“아이콘 만들어 줘”) 글 AI에게 보내지 않고, 그릴 AI·그림 모델·요금·시간을 묻는 카드를 띄운다
  const IMAGE_NOUN = /(그림|이미지|아이콘|일러스트|삽화|로고|사진|캐릭터|배경\s?화면|포스터|썸네일|픽토그램|image|icon|logo|illustration|picture|drawing|wallpaper)/i;
  const IMAGE_VERB = /(그려|그리|그릴|만들|만드|생성|제작|뽑아|디자인|넣어|draw|make|create|generate|design)/i;
  const looksLikeImageAsk = (text) => { const t = String(text || ""); return t.length < 600 && IMAGE_NOUN.test(t) && IMAGE_VERB.test(t) && !/(설명|묘사|프롬프트)(문|를|만)?\s*(써|적어|만들어)/.test(t); };
  function imageAsk(prompt, { prev = null, quiet = false } = {}) {
    MG.setInspector?.("ai");
    const home = $("ai-home"); if (home) home.innerHTML = "";
    const thread = $("ai-thread");
    const user = document.createElement("div");
    user.className = "msg msg-user";
    user.innerHTML = `<div class="bubble">${esc(prompt)}</div>`;
    const msg = document.createElement("div");
    msg.className = "msg msg-ai im-card-msg";
    let aspect = guessAspect(prompt);
    const style = guessStyle(prompt);
    msg.innerHTML = `<div class="who"><span class="tile sm">${icon("imageAI")}</span><b>AI 그림</b><span>함께 쓰기</span></div>
      <div class="body im-card">
        <p class="im-card-lead">그림은 글 AI가 아니라 그림 모델이 그려요. 이 내용으로 그릴까요?</p>
        <textarea class="textarea im-q" rows="3">${esc(prompt)}</textarea>
        ${prev ? `<button type="button" class="link-button im-prev">${icon("insertBelow")}앞 답의 설명으로 채우기</button>` : ""}
        <div class="seg-mini grow im-aspect">${ASPECTS.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === aspect}">${l}</button>`).join("")}</div>
        <div class="im-pick"></div>
        <div class="msg-actions"><button type="button" class="chip primary" data-im-go disabled>${icon("sparkles")}만들기</button><button type="button" class="chip" data-im-more>${icon("imageAI")}느낌까지 고르기</button><button type="button" class="chip" data-im-text>${icon("bubble")}글로만 답하기</button></div>
      </div>`;
    if (quiet) thread.append(msg); else thread.append(user, msg);
    MG.addIcons(msg);
    const go = msg.querySelector("[data-im-go]");
    let choosingImage = false;
    const picker = mountPicker(msg.querySelector(".im-pick"), {
      getAspect: () => aspect,
      onChange: (pk) => {
        const native = pk.provider === "apple";
        msg.querySelector(".im-aspect").hidden = native;
        go.disabled = choosingImage || !pk.ready;
        go.innerHTML = `${icon("sparkles")}${native ? "Image Playground 열기" : pk.label ? `${esc(pk.label)}로 만들기` : "만들기"}`;
        MG.addIcons(go);
      },
    });
    const scroll = () => { const sc = $("ai-scroll"); if (sc) sc.scrollTop = sc.scrollHeight; };
    scroll();
    msg.addEventListener("click", async (e) => {
      if (choosingImage) return;
      const a = e.target.closest(".im-aspect [data-v]");
      if (a) { aspect = a.dataset.v; a.parentElement.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === a)); picker.refresh(); return; }
      if (e.target.closest(".im-prev")) { msg.querySelector(".im-q").value = String(prev).slice(0, 1500); return; }
      const q = () => msg.querySelector(".im-q").value.trim();
      if (e.target.closest("[data-im-more]")) { imageDialog(q() || prompt); return; }
      if (e.target.closest("[data-im-text]")) { msg.remove(); user.remove(); MG.runAI({ action: "chat", prompt, noImage: true }).catch(MG.report); return; }
      if (e.target.closest("[data-im-go]")) {
        const pk = picker.get();
        const text = q();
        if (!text) { MG.toast("무엇을 그릴지 적어 주세요.", "warn"); return; }
        if (!pk.ready) { MG.toast("그릴 AI와 그림 모델을 골라 주세요.", "warn"); return; }
        if (pk.provider === "apple") {
          choosingImage = true;
          go.disabled = true;
          const card = msg.querySelector(".im-card");
          const lead = card.querySelector(".im-card-lead");
          lead.textContent = "Image Playground에서 그림을 고르고 있어요.";
          const result = await drawImage({ prompt: text, provider: pk.provider, model: pk.model, modelName: pk.modelName });
          if (result === "inserted") card.textContent = "Image Playground에서 고른 그림을 본문에 넣었어요.";
          else {
            choosingImage = false;
            go.disabled = !picker.get().ready;
            lead.textContent = result === "cancelled" ? "그림 만들기를 취소했어요." : "어떤 그림을 만들까요?";
          }
          return;
        }
        msg.querySelector(".im-card").innerHTML = `<p>${icon("sparkles")} <b>${esc(pk.label)} · ${esc(pk.modelName || "")}</b>로 그리고 있어요. 문서의 커서 자리 뒤에 들어가요${pk.est ? ` · 예상 ${esc(timeOf(pk.est))}${pk.est.free ? "" : ` · ${esc(costOf(pk.est, aspect))}`}` : ""}.</p>`;
        MG.addIcons(msg);
        drawImage({ prompt: text, style, aspect, provider: pk.provider, model: pk.model, modelName: pk.modelName, est: pk.est });
      }
    });
  }

  async function svgToPng(svg) {
    const vb = /viewBox="\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)/.exec(svg);
    let w = vb ? Number(vb[1]) : 1200, h = vb ? Number(vb[2]) : 800;
    const scale = Math.min(3, 1600 / Math.max(w, h));
    w = Math.round(w * scale); h = Math.round(h * scale);
    const fixed = svg.replace(/<svg\b([^>]*)>/i, (m, attrs) => `<svg${attrs.replace(/\s(width|height)="[^"]*"/g, "")} width="${w}" height="${h}">`);
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fixed)}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    return c.toDataURL("image/png");
  }
  async function toPng(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/png");
  }
  async function drawImage(args) {
    const { prompt, style, aspect, provider = null, model = null, modelName = null, est = null, turn = MG.doc.turn } = args;
    if (MG.doc.turn !== turn) return;
    if (MG.doc.settings?.readOnly) { MG.toast("읽기 전용 문서예요.", "warn"); return; }
    const native = provider === "apple";
    const ratio = native ? "1 / 1" : (ASPECTS.find((a) => a[0] === aspect) || ASPECTS[0])[2];
    const who = provider ? `${IM_NAMES[provider] || "AI"}${modelName ? ` · ${modelName}` : ""}` : "AI";
    const wait = document.createElement("div");
    wait.className = "mg-ai-imgwait";
    wait.contentEditable = "false";
    wait.style.aspectRatio = ratio;
    wait.innerHTML = `<div class="iw-mesh"></div><div class="iw-label">${icon("sparkles")}<span>${native ? "Image Playground에서 그림을 고르는 중" : `${esc(who)}가 그리는 중`}</span></div><div class="iw-time"></div><div class="iw-prompt">${esc(prompt.slice(0, 80))}</div>`;
    placeAfterCaret(wait);
    const canInsert = () => MG.doc.turn === turn && (!native || editor.contains(wait));
    // 지난 시간과 예상 시간을 보여 준다
    const t0 = Date.now();
    const tick = () => { const el = wait.querySelector(".iw-time"); if (el) el.textContent = `${Math.round((Date.now() - t0) / 1000)}초 지남${est ? ` · 예상 ${timeOf(est)}` : ""}`; };
    if (!native) tick();
    const timer = native ? null : setInterval(tick, 1000);
    let res;
    try {
      res = await host.ai.image({ prompt, style, aspect, engine: provider === "local" ? "local" : native ? "apple" : "cloud", provider, model });
    } catch {
      res = { ok: false, error: "그림 만들기를 완료하지 못했어요." };
    } finally {
      if (timer != null) clearInterval(timer);
    }
    if (!canInsert()) return;
    if (res?.cancelled) {
      wait.remove();
      MG.toast("그림 만들기를 취소했어요.");
      return "cancelled";
    }
    if (!res?.ok) {
      wait.classList.add("failed");
      wait.innerHTML = `<div class="iw-label">${icon("alert")}<span>${esc(res?.error || "그림을 받지 못했어요.")}</span></div><div class="iw-actions"><button type="button" class="chip primary" data-w="retry">${icon("refresh")}다시</button><button type="button" class="chip" data-w="other">${icon("imageAI")}다른 AI로</button><button type="button" class="chip" data-w="close">${icon("close")}닫기</button></div>`;
      wait.onclick = (e) => { const b = e.target.closest("[data-w]"); if (!b) return; wait.remove(); if (b.dataset.w === "retry") drawImage({ ...args, turn }); else if (b.dataset.w === "other") imageDialog(prompt); };
      return;
    }
    let src;
    try { src = res.kind === "svg" ? await svgToPng(res.svg) : `data:${res.mime || "image/png"};base64,${res.data}`; } catch { src = null; }
    // WebP 등은 한글 문서(HWPX)에 담기지 않아 저장하면 빠진다 → PNG로 바꿔 둔다
    if (src && !/^data:image\/(png|jpeg|gif)/.test(src)) { try { src = await toPng(src); } catch { /* 그대로 */ } }
    if (!src || !/^data:image\/(png|jpeg|webp|gif)/.test(src)) {
      wait.classList.add("failed");
      wait.innerHTML = `<div class="iw-label">${icon("alert")}<span>받은 그림을 읽지 못했어요.</span></div>`;
      setTimeout(() => wait.remove(), 2500);
      return;
    }
    wait.classList.add("done");
    await new Promise((r) => setTimeout(r, 380));
    if (!canInsert()) return;
    insertWithEffect(`<p><img src="${src}" alt="${esc(prompt.slice(0, 120))}"></p>`, { replace: wait });
    const label = IM_NAMES[res.provider] || IM_NAMES[provider] || "AI";
    MG.toast(native ? "Image Playground에서 고른 그림을 넣었어요." : `${label}가 그린 그림을 넣었어요 · ${Math.max(1, Math.round((res.ms || Date.now() - t0) / 1000))}초 걸렸어요.`);
    return "inserted";
  }

  // 초안·그림 상자는 저장·인쇄 대상이 아니다(docHTML이 뺀다). 고르는 중 사라지지 않게 클릭은 막는다
  editor.addEventListener("pointerdown", (e) => { if (e.target.closest(".mg-ai-draft .d-body, .mg-ai-imgwait")) e.preventDefault(); });

  window.MGAI = { quick, imageDialog, imageAsk, looksLikeImageAsk, insertWithEffect, insertMarkdown, markdownToHtml, hasTable, normalizeTableColors, handles: (id) => id in DOC_ACTIONS, DOC_ACTIONS };
})();
