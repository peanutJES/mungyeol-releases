// 모델 목록은 계정에서 받아 온다. 아래 표는 모델을 추가하거나 선택하지 않는 오프라인 평가 자료.
// 비교 조건이 다른 점수를 합산하지 않는다. 추천 순서는 용도별 편집 판단이다.
(() => {
  "use strict";
  const arena = "https://arena.ai/leaderboard/chat/text/";
  const sources = {
    ko: ["Arena 한국어", arena + "korean"],
    story: ["Arena 창작", arena + "creative-writing"],
    edit: ["Arena 지시 따르기", arena + "instruction-following"],
    long: ["Arena 긴 입력", arena + "longer-query"],
    haiku: ["Anthropic 업무 평가", "https://www.anthropic.com/claude-haiku-5-5"],
    gpt: ["OpenAI 모델 안내", "https://developers.openai.com/api/docs/models/all"],
    g55: ["OpenAI 업무 평가", "https://openai.com/index/introducing-gpt-5-5/"],
    g54: ["OpenAI 장문 평가", "https://openai.com/index/introducing-gpt-5-4-mini-and-nano/"],
    gem35: ["Google 업무 평가", "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-5/"],
    astra: ["OpenAI 전문 업무 평가", "https://openai.com/index/introducing-gpt-6-3-astra/"],
    aa: ["Artificial Analysis", "https://artificialanalysis.ai/models/comparisons/gpt-6-2-sol-vs-gpt-6-1-terra"],
    grok: ["Grok 업무 평가", "https://x.ai/news/grok-4-7"],
    gemma: ["Google 모델 카드", "https://huggingface.co/google/gemma-4-12B-it"],
    q36: ["Qwen 3.6 모델 카드", "https://huggingface.co/Qwen/Qwen3.6-35B-A3B"],
    q38: ["Qwen 3.8 모델 카드", "https://huggingface.co/Qwen/Qwen3.8-27B"],
  };
  const profiles = new Map();
  function add(id, name, tip, evidence, ...refs) {
    const provider = id.startsWith("claude-") ? "anthropic" : id.startsWith("gpt-") ? "openai"
      : id.startsWith("gemini-") ? "gemini" : id.startsWith("grok-") ? "xai" : "local";
    profiles.set(id, { id, name, tip, evidence, refs, provider });
  }
  // Arena Text, 2026-11-22. 순위는 해당 설정 한 가지의 관측값이다.
  add("claude-opus-5-5", "Claude Opus 5.5", "한국어 원고의 말투를 살려 문장을 다듬을 때", "Arena 한국어 1위 · 창작 3위 · 지시 4위 (High)", "ko", "story", "edit");
  add("claude-fable-5-2", "Claude Fable 5.2", "소설의 첫 장면이나 에세이의 도입을 여러 방향으로 써 볼 때", "Arena 창작 1위 · 긴 입력 8위 (Max)", "story", "long");
  add("claude-fable-5-1", "Claude Fable 5.1", "한글 초안의 어휘와 문장 호흡을 손볼 때", "Arena 한국어 4위 · 창작 9위 (Max)", "ko", "story");
  add("claude-fable-5", "Claude Fable 5", "긴 한국어 원고에서 문단 사이의 연결을 점검할 때", "Arena 한국어 2위 · 긴 입력 3위 (High)", "ko", "long");
  add("claude-opus-5", "Claude Opus 5", "한국어 초안의 어색한 표현을 고칠 때", "Arena 한국어 5위 · 지시 13위 (High)", "ko", "edit");
  add("claude-opus-4-8", "Claude Opus 4.8", "긴 원고의 구성을 검토할 때", "Arena 긴 입력 15위 (High)", "long");
  add("claude-opus-4-7", "Claude Opus 4.7", "분량이나 어투 조건에 맞춰 고칠 때", "Arena 지시 8위 · 창작 11위 (High)", "edit", "story");
  add("claude-opus-4-6", "Claude Opus 4.6", "긴 글을 정해진 형식에 맞춰 편집할 때", "Arena 지시 5위 · 긴 입력 5위 (High)", "edit", "long");
  const office = "업무 과제 GDPval-AA v2.1 · ";
  add("claude-sonnet-5-5", "Claude Sonnet 5.5", "회의 자료를 보고서 초안으로 정리할 때", office + "1,840점", "haiku");
  add("claude-haiku-5-5", "Claude Haiku 5.5", "여러 건의 짧은 메일을 요약하거나 분류할 때", office + "1,620점", "haiku");
  add("claude-haiku-4-5", "Claude Haiku 4.5", "짧은 글의 핵심 정보만 뽑을 때", office + "735점", "haiku");
  add("gemini-4-argon", "Gemini 4 Argon", "인용과 수치는 유지하고 지정한 문체로 긴 글을 고칠 때", "Arena 지시 1위 · 긴 입력 1위 · 창작 2위 · 한국어 3위 (High)", "edit", "long", "story", "ko");
  add("gemini-4-carbon", "Gemini 4 Carbon", "여러 조건이 걸린 긴 문서에서 논리의 빈틈을 짚을 때", "Arena 지시 2위 · 긴 입력 2위 · 창작 4위 (High)", "edit", "long", "story");
  add("gemini-4-neon", "Gemini 4 Neon", "원고를 지정한 목차와 분량에 맞춰 다시 쓸 때", "Arena 지시 3위 · 긴 입력 4위 · 창작 5위 (xHigh)", "edit", "long", "story");
  add("gemini-4-hydrogen", "Gemini 4 Hydrogen", "같은 내용을 여러 어조로 바꿔 볼 때", "Arena 창작 8위 · 지시 12위 (xHigh)", "story", "edit");
  add("gemini-3.8-flash", "Gemini 3.8 Flash", "긴 글을 짧게 줄이거나 제목 후보를 뽑을 때", "Arena 긴 입력 10위 · 창작 10위 · 한국어 15위 (High)", "long", "story", "ko");
  add("gemini-3.7-flash", "Gemini 3.7 Flash", "한국어 문장을 더 간결하게 다시 쓸 때", "Arena 한국어 8위 · 창작 13위 (High)", "ko", "story");
  add("gemini-2.5-pro", "Gemini 2.5 Pro", "한국어 질문에 답하거나 문단을 풀어 쓸 때", "Arena 한국어 70위", "ko");
  add("gemini-2.5-flash", "Gemini 2.5 Flash", "짧은 글을 요약할 때", "Arena 한국어 115위", "ko");
  add("gpt-6.3-astra", "GPT-6.3 Astra", "보고서의 근거와 결론이 맞물리는지 검토할 때", "전문 업무 Vals Index v2.3 · 71.7%", "astra");
  add("gpt-6.2-astra", "GPT-6.2 Astra", "복잡한 보고서의 구조와 논리를 편집할 때", "OpenAI 권장 용도 · 문서 편집과 추론", "gpt");
  add("gpt-6.2-sol", "GPT-6.2 Sol", "여러 자료를 종합해 업무 문서 초안을 쓸 때", "AA 종합 지수 v5.0.2 · 57점 (Max)", "aa", "gpt");
  add("gpt-6.1-terra", "GPT-6.1 Terra", "딱딱한 문장을 자연스럽게 고치거나 간결하게 요약할 때", "AA 종합 지수 v5.0.2 · 51점 (Max) · OpenAI 글쓰기 권장", "aa", "gpt");
  add("gpt-6.1-sol", "GPT-6.1 Sol", "한국어 보고서의 초안을 잡을 때", "Arena 한국어 13위 (Max)", "ko");
  add("gpt-6-astra", "GPT-6 Astra", "여러 단계를 거치는 업무 문서를 검토할 때", "업무 과제 GDPval · 1,542 Elo (Max)", "grok");
  add("gpt-6-luna", "GPT-6 Luna", "문서에서 날짜나 할 일을 반복해서 추릴 때", office + "1,437점", "haiku", "gpt");
  add("gpt-5.6-sol", "GPT-5.6 Sol", "한국어 업무 문서를 작성할 때", "Arena 한국어 14위 (xHigh)", "ko");
  add("gpt-5.5", "GPT-5.5", "여러 업무 자료를 모아 초안을 쓸 때", "GDPval 승리·동률 비율 84.9%", "g55");
  add("gpt-5.5-pro", "GPT-5.5 Pro", "복잡한 보고서의 근거를 다시 검토할 때", "GDPval 승리·동률 비율 82.3%", "g55");
  add("gpt-5.4", "GPT-5.4", "긴 문서에서 여러 단서를 찾아 정리할 때", "MRCR v2 정보 검색 64K–128K · 86.0% (xHigh)", "g54");
  add("gpt-5.4-pro", "GPT-5.4 Pro", "업무 문서의 논리와 구성 점검에", "GDPval 승리·동률 비율 82.0%", "g55");
  add("gpt-5.4-mini", "GPT-5.4 mini", "범위를 좁혀 필요한 정보를 추릴 때", "MRCR v2 정보 검색 64K–128K · 47.7% (xHigh)", "g54");
  add("gpt-5.4-nano", "GPT-5.4 nano", "짧은 단락에서 항목을 추릴 때", "MRCR v2 정보 검색 64K–128K · 44.2% (xHigh)", "g54");
  add("gpt-5-mini", "GPT-5 mini", "문단 하나에서 이름과 날짜를 뽑을 때", "MRCR v2 정보 검색 64K–128K · 35.1% (High)", "g54");
  add("gemini-3.5-flash", "Gemini 3.5 Flash", "업무 메모를 빠르게 정리할 때", "업무 과제 GDPval-AA · 1,656 Elo", "gem35");
  add("gpt-5.2", "GPT-5.2", "한국어 문답을 정리할 때", "Arena 한국어 110위 (High)", "ko");
  add("gpt-5.1", "GPT-5.1", "한국어 초안을 검토할 때", "Arena 한국어 88위 (High)", "ko");
  add("gpt-5", "GPT-5", "한국어 문답과 글의 구성을 점검할 때", "Arena 한국어 96위 (High)", "ko");
  add("grok-4.7", "Grok 4.7", "업무 문서에서 빠진 조건이나 모순을 재검토할 때", "업무 과제 GDPval · 1,695 Elo (xHigh)", "grok");
  add("grok-4.6", "Grok 4.6", "회의 자료와 보고서의 요점을 정리할 때", "업무 과제 GDPval · 1,605 Elo (High)", "grok");
  add("grok-4.1", "Grok 4.1", "한국어 초안의 표현을 바꿔 볼 때", "Arena 한국어 40위", "ko");
  add("gemma4-e2b", "Gemma 4 E2B", "메모리가 적은 PC에서 짧은 낱말을 풀이할 때", "다국어 지식 MMMLU · 67.4%", "gemma");
  add("gemma4-e4b", "Gemma 4 E4B", "인터넷 없이 한 문단을 요약할 때", "다국어 지식 MMMLU · 76.6%", "gemma");
  add("gemma4-12b", "Gemma 4 12B", "내 컴퓨터에서 긴 단락의 뜻을 풀어 쓸 때", "다국어 지식 MMMLU · 83.4%", "gemma");
  add("qwen36-35b-a3b", "Qwen 3.6 35B-A3B", "내 컴퓨터에서 전문 용어가 섞인 자료를 설명할 때", "지식·추론 MMLU-Pro · 85.2점", "q36");
  add("qwen38-27b", "Qwen 3.8 27B", "가지고 있는 모델로 편집 조건을 세밀하게 지정할 때", "지시 따르기 IFBench · 79.5점", "q38");
  add("qwen36-27b", "Qwen 3.6 27B", "가지고 있는 모델로 글의 형식을 정리할 때", "지시 따르기 IFBench · 69.1점", "q38");

  const tasks = [
    ["한국어 다듬기", "말투를 살려 고치려면 한국어 응답 선호도를 먼저 살펴보세요.", ["claude-opus-5-5", "gemini-4-argon", "gpt-6.1-terra", "gemini-3.7-flash", "gpt-6.1-sol"]],
    ["창작·초안", "같은 장면을 다른 시점으로 써 보거나 에세이의 첫 문장을 비교해 보세요.", ["claude-fable-5-2", "gemini-4-argon", "claude-opus-5-5", "gemini-4-carbon", "gpt-6.2-sol"]],
    ["조건에 맞춰 교정", "숫자와 고유명사는 그대로 두고 어미만 바꾸는 등 지시가 세밀할 때 참고하세요.", ["gemini-4-argon", "gemini-4-carbon", "gemini-4-neon", "claude-opus-5-5", "claude-opus-4-6"]],
    ["긴 글 검토", "문단마다 주장이 일관적인지 확인해 보세요. 긴 입력 평가는 문결의 글자 수 제한과 별개예요.", ["gemini-4-argon", "gemini-4-carbon", "claude-fable-5", "claude-opus-4-6", "gpt-6.3-astra"]],
    ["보고서·업무", "자료와 결론 사이의 빈틈을 찾거나 회의 자료를 보고서로 만들 때 참고하세요.", ["gpt-6.3-astra", "claude-sonnet-5-5", "grok-4.7", "gpt-6.2-sol", "grok-4.6"]],
    ["요약·반복 작업", "요약할 분량과 꼭 남길 내용을 함께 알려 주세요.", ["gemini-3.8-flash", "gpt-6.1-terra", "claude-haiku-5-5", "gpt-6-luna", "grok-4.6"]],
    ["내 컴퓨터", "설치된 모델과 메모리를 확인하세요. 공개 원본과 기기용 압축 모델의 결과는 다를 수 있어요.", ["qwen38-27b", "gemma4-12b", "gemma4-e4b", "gemma4-e2b", "qwen36-35b-a3b", "qwen36-27b"]],
  ];
  const lookup = (provider, model) => {
    let key = String(model || "").toLowerCase();
    if (provider === "local") {
      key = key.split("/").pop().replace(/\.gguf$/, "").replace(/[. _:-]+/g, "");
      for (const [id, p] of profiles) {
        if (p.provider !== "local") continue;
        const plain = id.replaceAll("-", "");
        if (key.startsWith(plain) && /^(?:it)?(?:qat)?(?:ud)?(?:i?q\d[a-z0-9]*|f16|bf16)?$/.test(key.slice(plain.length))) return p;
      }
      return null;
    }
    key = key.replace(/^models\//, "").replace(/-20\d\d-?\d\d-?\d\d$/, "");
    const p = profiles.get(key);
    return p && p.provider === (provider === "chatgpt-plan" ? "openai" : provider) ? p : null;
  };
  const noData = "이 버전의 공개 평가를 확인하지 못했어요.";
  const esc = s => window.MG.esc(s);
  function line(provider, model) {
    const p = lookup(provider, model);
    return p ? `${p.tip} · ${p.evidence}` : provider === "apple" ? "Mac 안에서 처리 · 문결은 한 번에 8,500자까지 보내요."
      : provider === "gemini-nano" ? "휴대폰 안에서 처리 · 한 번에 3,000자까지" : noData;
  }
  const sourceLinks = p => p.refs.map(r => `<button type="button" class="link-button" data-guide-source="${r}">${sources[r][0]} ↗</button>`).join(" ");
  const note = "2026.12.12 확인 · Arena는 11월 22일의 사용자 선호 순위예요. 한국어와 창작은 별도 평가예요. 괄호는 평가 당시 추론 설정이며 문결에서 달라질 수 있어요. 점수는 같은 시험과 버전에서만 비교하세요.";
  function references(provider, ids) {
    return sourceLinks({ refs: [...new Set(ids.flatMap(id => lookup(provider, id)?.refs || []))] });
  }
  function home(current) {
    const p = current && lookup(current.id, current.model);
    return `<div class="guide-home">${p ? `<span>${esc(p.name)} · ${esc(p.tip)}</span>` : ""}<button type="button" data-action="ai-guide" class="link-button">작업별 모델 추천과 평가 보기 ›</button></div>`;
  }
  function open(state) {
    window.MG.openSheet({
      cls: "model-guide", wide: true,
      html: `<div class="sheet-body"><h2>어떤 글을 쓰시나요?</h2>
        <label class="guide-task">작업<select class="select" data-guide-task>${tasks.map(([n], i) => `<option value="${i}">${n}</option>`).join("")}</select></label>
        <div data-guide-list aria-live="polite"></div>
        <p class="guide-note">${note} 추천은 문결이 평가 자료와 제공사 설명을 참고해 골랐어요. 계정과 기기에 따라 지원 모델이 달라요.</p>
        </div><div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>닫기</button></div>`,
      onOpen(form) {
        const menu = form.querySelector("[data-guide-task]");
        const list = form.querySelector("[data-guide-list]");
        function draw() {
          const [, intro, ids] = tasks[menu.selectedIndex];
          list.innerHTML = `<p class="guide-intro">${intro}</p>` + ids.map(id => {
            const p = profiles.get(id);
            const provider = state?.providers?.find(x => x.id === p.provider || (p.provider === "openai" && x.id === "chatgpt-plan" && x.ready));
            const current = lookup(state?.current?.id, state?.current?.model) === p;
            return `<div class="guide-entry"><div><strong>${p.name}</strong>${current ? " · 기본 모델" : ""}
              <div>${p.tip}</div><small>${p.evidence}</small>
              <div class="guide-sources">${sourceLinks(p)}</div></div>
              ${provider ? `<button type="button" class="link-button" data-guide-provider="${esc(provider.id)}">${esc(provider.label)} 설정 ›</button>` : ""}</div>`;
          }).join("");
        }
        menu.onchange = draw;
        list.onclick = e => {
          const button = e.target.closest("[data-guide-provider]");
          if (button) window.MG.openAISetup(button.dataset.guideProvider);
        };
        draw();
      }
    });
  }
  function details(provider, model) {
    const p = lookup(provider, model);
    return `<div class="guide-detail">${esc(line(provider, model))}${p ? `<div class="guide-sources">${sourceLinks(p)}</div>` : ""}</div>`;
  }
  function bindPicker(select, provider) {
    const box = select.closest("label").nextElementSibling;
    if (!box?.matches("[data-guide-hint]")) return;
    const draw = () => { box.innerHTML = details(provider, select.value); };
    select.onchange = draw;
    draw();
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-guide-source]");
    if (!b || !b.closest("#sheet") || !Object.hasOwn(sources, b.dataset.guideSource)) return;
    window.MG.host.openExternal(sources[b.dataset.guideSource][1]);
  });
  window.MGModelGuide = { home, open, lookup, line, details, bindPicker, references, note };
})();
