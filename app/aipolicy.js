// AI 학습·보관 규정: 각 회사가 API로 보낸 글을 학습에 쓰는지, 얼마나 보관하는지를 출처와 함께 보여 준다(Folane처럼 근거 표시).
// 확인한 날: 2026-11-29. 규정은 바뀔 수 있으니 출처를 눌러 지금 글을 보게 한다.
(() => {
  "use strict";
  const MG = window.MG;
  const { esc, icon } = MG;
  const CHECKED = "2026-11-29";

  const DATA = {
    anthropic: {
      verdict: "safe", badge: "학습에 안 씀",
      lines: [
        "API(상업 약관)로 보낸 글과 답은 모델 학습에 쓰지 않아요. 사용자가 따로 동의(피드백 보내기·참여 프로그램)한 경우만 예외예요.",
        "API 입력·출력은 Anthropic 서버에서 30일 안에 지워요(법적 의무·약관 위반 조사 등은 예외).",
        "Claude 앱(Free·Pro·Max)의 개인 약관과는 달라요 — 문결은 API로만 보내요.",
      ],
      sources: [
        ["Claude 데이터 사용(상업 약관)", "https://docs.claude.com/en/docs/claude-code/data-usage"],
        ["API 데이터 보관 기간", "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data"],
        ["개인 약관 변경 안내(API 제외)", "https://www.anthropic.com/news/updates-to-our-consumer-terms"],
      ],
    },
    openai: {
      verdict: "safe", badge: "학습에 안 씀",
      lines: [
        "2023년 3월 1일부터 API로 보낸 글은 모델 학습·개선에 쓰지 않아요(직접 동의한 경우만 예외).",
        "오남용 감시 기록은 기본으로 최대 30일 보관해요(법이 요구하면 더 길게).",
        "ChatGPT 앱(Plus 등) 설정과는 따로예요 — 문결은 API로만 보내요.",
      ],
      sources: [["OpenAI API ‘Your data’", "https://developers.openai.com/api/docs/guides/your-data"]],
    },
    gemini: {
      verdict: "warn", badge: "무료 키는 학습에 쓰일 수 있음",
      lines: [
        "무료(결제 안 한) 키: 보낸 글과 답을 Google이 제품·기계 학습 개선에 쓰고, 사람 검토자가 읽을 수도 있어요. 개인 정보·민감한 글은 보내지 마세요.",
        "유료(결제 켠) 키: 보낸 글과 답을 제품 개선에 쓰지 않고, 금지 행위 감지·법적 공개를 위해 잠깐만 기록해요.",
        "무료·유료는 키가 속한 Google Cloud 프로젝트의 결제 여부로 정해져요.",
      ],
      sources: [["Gemini API 추가 서비스 약관", "https://ai.google.dev/gemini-api/terms"]],
    },
    xai: {
      verdict: "safe", badge: "학습에 안 씀",
      lines: [
        "API로 보낸 글과 답은 모델 학습에 쓰지 않아요. 무료 크레딧을 받고 학습을 허락하는 프로그램에 들어간 경우만 예외예요.",
        "오남용 확인을 위해 요청·응답을 암호화해 30일 보관한 뒤 자동으로 지워요(데이터 보관 0 설정 가능).",
      ],
      sources: [["xAI API 보안 FAQ", "https://docs.x.ai/docs/faq/security"], ["xAI 기업 FAQ", "https://x.ai/legal/faq-enterprise"]],
    },
    ...(MG.host.platform === "mac" ? {apple:{verdict:"local",badge:"이 Mac에서 처리",lines:["문결은 Apple의 기기 내 시스템 언어 모델에 글을 전달합니다. Apple Intelligence로 선택한 요청이 실패해도 클라우드 회사에 원문을 대신 보내지 않습니다."],sources:[["Apple Foundation Models","https://developer.apple.com/documentation/foundationmodels"]]}} : {}),
    local: {
      verdict: "local", badge: "이 PC 밖으로 안 나감",
      lines: [
        "글이 이 컴퓨터 밖으로 나가지 않아요. 어느 회사도 보관하거나 학습에 쓰지 않아요.",
        "인터넷 없이도 써요. 인터넷은 모델이나 실행기를 처음 받을 때 한 번만 필요해요.",
        "요금이 없어요. 대신 컴퓨터 사양(그래픽 메모리)에 따라 빠르기가 달라요.",
      ],
      sources: [],
    },
  };

  const badge = (id) => { const d = DATA[id]; return d ? `<span class="pol-badge ${d.verdict}">${icon(d.verdict === "warn" ? "alert" : d.verdict === "local" ? "lock" : "shield")}${esc(d.badge)}</span>` : ""; };
  function block(id) {
    const d = DATA[id];
    if (!d) return "";
    return `<section class="pol-card ${d.verdict}">
      <div class="pol-head"><strong>보낸 글의 학습·보관</strong>${badge(id)}</div>
      <ul>${d.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      ${d.sources.length ? `<div class="pol-src"><span>출처</span>${d.sources.map(([t, u]) => `<button type="button" class="pol-link" data-policy-url="${esc(u)}" title="${esc(u)}">${icon("external")}${esc(t)}</button>`).join("")}</div>` : ""}
      <p class="pol-date">${CHECKED} 확인 · 규정은 바뀔 수 있어요${d.sources.length ? " — 출처를 눌러 지금 글을 보세요" : ""}.</p>
    </section>`;
  }
  // AI 창 첫 화면에 한 줄로
  function line(id) {
    const d = DATA[id];
    if (!d) return "";
    const short = { safe: "보낸 글은 학습에 쓰지 않아요", warn: "무료 키면 보낸 글이 학습에 쓰일 수 있어요", local: "글이 이 PC 밖으로 나가지 않아요 · 인터넷 없이도 돼요" }[d.verdict];
    return `<button type="button" class="pol-line ${d.verdict}" data-policy-open="${id}">${icon(d.verdict === "warn" ? "alert" : d.verdict === "local" ? "lock" : "shield")}<span>${esc(short)}</span><span class="pol-more">규정·출처</span></button>`;
  }
  // 다섯 곳을 한눈에
  function sheet(focus) {
    const names = { apple: "Apple Intelligence", anthropic: "Claude", openai: "ChatGPT", gemini: "Gemini", xai: "Grok", local: "내 컴퓨터 AI" };
    MG.openSheet({
      wide: true,
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("shield")}</div><h2>AI 학습·보관 규정</h2><p class="lead">문결은 고른 AI 회사의 API로만 글을 보내요. 회사마다 보낸 글을 학습에 쓰는지, 얼마나 보관하는지가 달라요.</p></div>
        <div class="pol-all">${Object.keys(DATA).map((id) => `<div class="pol-row${id === focus ? " focus" : ""}"><div class="pol-who"><span class="tile">${MG.brand(id)}</span><strong>${names[id]}</strong></div>${block(id)}</div>`).join("")}</div></div>
        <div class="sheet-foot"><button type="submit" class="btn primary">확인</button></div>`,
      onOpen: (f) => setTimeout(() => f.querySelector(".pol-row.focus")?.scrollIntoView({ block: "center" }), 60),
    });
  }
  document.addEventListener("click", (e) => {
    const l = e.target.closest("[data-policy-url]");
    if (l) { e.preventDefault(); MG.host.openExternal(l.dataset.policyUrl); return; }
    const o = e.target.closest("[data-policy-open]");
    if (o) { e.preventDefault(); sheet(o.dataset.policyOpen); }
  });

  window.MGPolicy = { DATA, block, line, sheet, badge, CHECKED };
})();
