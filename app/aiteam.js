// AI 함께 쓰기(사용자 요청 2026-11-29 “클로드는 없는 이미지 모델을 ChatGPT는 할 수 있는 거고”):
// 일(글·번역·그림·목소리)마다 맡을 AI를 고른다. AI 연결 창의 ‘AI 함께 쓰기’ 쪽, AI 창 첫 화면의 한 줄 표시,
// 그리고 내 컴퓨터 AI 쪽의 ‘그림 모델’(받기·이미 있음·쓰기)을 맡는다.
(() => {
  "use strict";
  const MG = window.MG;
  const { host, esc, icon, brand } = MG;
  const JOB_ICON = { text: "writeAI", translate: "globe", image: "imageAI", voice: "speaker" };
  const multiJob = (job) => job === "text" || job === "translate";
  const selections = (job, config) => multiJob(job) && Array.isArray(config.picks) ? config.picks
    : multiJob(job) && Array.isArray(config.pick) ? config.pick : config.pick ? [config.pick] : [];
  let team = null;
  let teamSave = Promise.resolve();
  let imgState = null; // 그림 모델 점검 결과
  let imgBusy = null;  // { id, phase, done, total, label }

  async function loadTeam() {
    const r = await host.ai.team().catch(() => null);
    if (r?.ok) team = r;
    paintChips();
    return team;
  }
  // 그림 한 장 예상 요금·시간을 글로(aiinsert.js도 쓴다). est는 ai.js imageEstimate의 결과
  const won = (usd, rate = 1400) => {
    const k = usd * rate;
    return k < 1 ? "1원 미만" : `약 ${Math.round(k).toLocaleString("ko-KR")}원`;
  };
  function costText(est, aspect = "wide") {
    if (!est) return "";
    if (est.free) return "무료";
    const usd = est.usd?.[aspect] ?? est.usd?.wide;
    if (usd == null) return "요금표 확인";
    return `${won(usd, est.usdKrw)}(${usd < 0.1 ? usd.toFixed(3) : usd.toFixed(2)}달러)`;
  }
  function timeText(est) {
    if (!est?.sec) return "";
    const [lo, hi] = est.sec;
    const f = (n) => (n >= 90 ? `${Math.round(n / 60)}분` : `${n}초`);
    return lo === hi ? f(lo) : hi < 90 ? `${lo}~${hi}초` : `${f(lo)}~${f(hi)}`;
  }
  window.MGImageCost = { costText, timeText };
  const tileOf = (id) => (id === "device" ? `<span class="tile">${icon("speaker")}</span>` : id === "localimg" ? `<span class="tile">${icon("imageAI")}</span>` : `<span class="tile">${brand(id)}</span>`); // Apple Intelligence는 Apple 로고(brand)

  // ---------------------------------------------------------------- AI 연결 창의 ‘AI 함께 쓰기’ 쪽
  function html(side) {
    return `<div class="ai-setup">
      <div class="ai-setup-side"><h2>AI 연결</h2>${side}</div>
      <div class="ai-setup-main">
        <button type="button" class="sheet-x" data-sheet-cancel title="닫기 (Esc)" aria-label="닫기">${icon("close")}</button>
        <div class="ai-setup-body">
          <div class="ai-setup-title"><span class="tile lg team-tile">${icon("sparkles")}</span><div><h3>AI 함께 쓰기</h3><small>일마다 잘하는 AI에게 맡겨요</small></div></div>
          <p class="ai-setup-note">일마다 사용할 AI를 고르세요. 글과 번역에 여러 AI를 고르면 각자 초안을 만들고 서로 검토한 뒤 결과를 합쳐요.</p>
          <div id="team-local" class="team-local"></div>
          <div id="team-body" class="team-body"><div class="team-loading"><span class="spinner"></span> 연결된 AI를 확인하는 중…</div></div>
        </div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>닫기</button></div>
      </div></div>`;
  }
  function rows() {
    if (!team) return "";
    return Object.entries(team.jobs).map(([job, j]) => {
      const opts = [];
      const picked = selections(job, j);
      if (job !== "voice") opts.push(`<button type="button" class="team-opt${picked.length ? "" : " on"}" data-team-job="${job}" data-team-id="" aria-pressed="${!picked.length}"><span class="tile auto">${icon("wand")}</span><span>자동</span></button>`);
      for (const o of j.options) {
        const localPane = o.id === "local" ? (job === "image" ? "localimg" : "local") : null;
        const appleImage = o.id === "apple" && job === "image";
        const sub = appleImage ? (o.ready ? "Image Playground" : "이 Mac에서 사용 불가")
          : !o.ready ? (o.id === "local" ? (job === "image" ? "그림 모델 받기" : "모델 고르기") : o.why || "연결 필요")
          : job === "image" && o.est ? `${costText(o.est)} · ${timeText(o.est)}` : o.model || "";
        const tip = o.ready ? (o.model ? `${o.label} · ${appleImage ? "Image Playground" : o.model}` : o.label) : o.why || (localPane ? (job === "image" ? "내 컴퓨터 이미지용 AI에서 그림 모델을 받아 주세요" : "내 컴퓨터 글쓰는 AI에서 모델을 골라 주세요") : "AI 연결 설정을 확인해 주세요");
        const on = picked.includes(o.id);
        const canRemove = multiJob(job) && on;
        opts.push(`<button type="button" class="team-opt${on ? " on" : ""}${o.ready ? "" : " off"}" data-team-job="${job}" data-team-id="${o.id}" aria-pressed="${on}"${o.ready || localPane || canRemove ? "" : ' aria-disabled="true"'}${localPane && !o.ready && !canRemove ? ` data-team-goto="${localPane}"` : ""} title="${esc(tip)}">${tileOf(o.id === "local" && job === "image" ? "localimg" : o.id)}<span class="to-text"><span>${esc(o.label)}</span>${sub ? `<small>${esc(sub)}</small>` : ""}</span></button>`);
      }
      const usingModel = job === "image" && j.using === "apple" ? "Image Playground" : j.usingModel;
      return `<section class="team-row" data-job="${job}">
        <div class="team-head"><span class="team-ic">${icon(JOB_ICON[job])}</span><div><strong>${esc(j.label)}</strong><small>${esc(j.detail)}</small></div>
          <span class="team-using">${j.using ? `지금: <b>${esc(j.usingLabel)}</b>${usingModel ? `<small>${esc(usingModel)}</small>` : ""}` : `<span class="warn-text">맡을 AI가 없어요</span>`}</span></div>
        <div class="team-opts" role="group" aria-label="${esc(j.label)} 담당 AI">${opts.join("")}</div>
        ${j.note ? `<p class="team-note">${icon("info")}${esc(j.note)}</p>` : ""}
        ${job === "image" ? `<p class="team-note">${icon("info")}그림을 만들 때마다 어느 AI의 어떤 그림 모델로 그릴지, 요금과 걸릴 시간을 보여 드리고 물어봐요. 요금은 2026-11-29 기준 어림값이에요.</p>` : ""}
      </section>`;
    }).join("");
  }
  async function fillTeam(form) {
    const body = form.querySelector("#team-body");
    if (!body) return;
    await loadTeam(); // 키·모델이 바뀌었을 수 있으니 열 때마다 새로 묻는다
    if (!form.contains(body)) return;
    body.innerHTML = rows();
    MG.addIcons(body);
    paintLocal(form);
  }
  // 내 컴퓨터 AI 요약: 글쓰는 AI와 이미지용 AI가 각각 어떤 모델인지(사용자 요청 “함께 쓰기에서도 로컬 어떤 AI를 쓸지 확인”)
  function paintLocal(form = document) {
    const box = form.querySelector?.("#team-local");
    if (!box || !team) return;
    const t = team.jobs.text.options.find((o) => o.id === "local");
    const i = team.jobs.image.options.find((o) => o.id === "local");
    const imgName = i?.ready && i.model && !/^그림 모델 없음/.test(i.model) ? i.model : null;
    box.innerHTML = `<div class="tl-row"><span class="tile">${brand("local")}</span><span class="tl-text"><small>내 컴퓨터 글쓰는 AI</small><b>${esc(t?.ready && t.model ? t.model : "아직 없어요")}</b></span><button type="button" class="link-button" data-team-goto="local">${t?.ready ? "바꾸기" : "고르기"}</button></div>
      <div class="tl-row"><span class="tile">${icon("imageAI")}</span><span class="tl-text"><small>내 컴퓨터 이미지용 AI</small><b>${esc(imgName || (i?.ready ? "그림 모델 없음 · 글쓰는 AI가 SVG로 그려요" : "아직 없어요"))}</b></span><button type="button" class="link-button" data-team-goto="localimg">${imgName ? "바꾸기" : "받기"}</button></div>`;
    MG.addIcons(box);
  }
  async function pick(job, id) {
    const config = team?.jobs[job];
    if (!config) return;
    let next = id || null;
    if (next && multiJob(job)) {
      const picked = selections(job, config);
      const toggled = picked.includes(id) ? picked.filter(value => value !== id) : [...picked, id];
      next = toggled.length ? toggled : null;
    }
    const r = await host.ai.saveTeam({ [job]: next }).catch(() => null);
    if (!r?.ok) { MG.toast(r?.error || "저장하지 못했어요.", "warn"); return; }
    team = r;
    const body = document.querySelector("#team-body");
    if (body) {
      const focused = body.contains(document.activeElement) ? document.activeElement.dataset : null;
      body.innerHTML = rows();
      MG.addIcons(body);
      body.querySelector(`[data-job="${job}"]`)?.classList.add("flash");
      if (focused) [...body.querySelectorAll("[data-team-job]")].find(button => button.dataset.teamJob === focused.teamJob && button.dataset.teamId === focused.teamId)?.focus({ preventScroll: true });
      paintLocal(document.getElementById("sheet-form"));
    }
    paintChips();
    const j = team.jobs[job];
    MG.toast(j.using ? `${j.label}은(는) 이제 ${j.usingLabel}에게 맡겨요.` : `${j.label}을(를) 맡을 AI가 아직 없어요.`);
  }

  // ---------------------------------------------------------------- AI 창 첫 화면의 한 줄
  function chip() { return `<button type="button" class="team-chip" data-team-open>${team ? chipText() : ""}</button>`; }
  function chipText() {
    const j = team.jobs;
    const part = (k, l) => `<span>${l} <b>${esc(j[k]?.usingLabel || "없음")}</b></span>`;
    return `${icon("sparkles")}<span class="tc-title">함께 쓰기</span>${part("text", "글")}${part("image", "그림")}${part("voice", "목소리")}`;
  }
  function paintChips() {
    if (!team) return;
    document.querySelectorAll(".team-chip").forEach((c) => { c.innerHTML = chipText(); MG.addIcons(c); });
  }

  // ---------------------------------------------------------------- 내 컴퓨터 AI 쪽의 ‘그림 모델’
  const FIT = { gpu: ["넉넉해요", "gpu"], mixed: ["빠듯해요", "mixed"], cpu: ["CPU로 느려요", "mixed"], big: ["버거워요", "big"] };
  const gb = (n) => (n >= 1 ? `${n.toFixed(n >= 10 ? 0 : 1)}GB` : `${Math.round(n * 1000)}MB`);
  function progress() {
    if (!imgBusy) return "";
    const pct = imgBusy.total ? Math.min(100, Math.round((imgBusy.done / imgBusy.total) * 100)) : 0;
    const what = imgBusy.phase === "unpack" ? "실행기 푸는 중" : imgBusy.phase === "verify" ? "파일 확인 중" : `${esc(imgBusy.label || "받는 중")}`;
    return `<div class="dl"><div class="dl-top"><span>${what}</span><span>${imgBusy.total ? `${pct}% · ${gb(imgBusy.done / 1e9)} / ${gb(imgBusy.total / 1e9)}` : ""}</span><button type="button" class="link-button" data-limg-cancel>멈추기</button></div><div class="dl-bar"><i style="width:${pct}%"></i></div></div>`;
  }
  function imgBlock() {
    if (!imgState) return `<div class="field"><span>그림 모델</span><div class="team-loading"><span class="spinner"></span> 이 PC의 그림 모델을 찾는 중…</div></div>`;
    const s = imgState;
    const cur = s.current;
    const others = s.others.map((o) => {
      const id = `file:${o.file}`;
      return `<div class="row local-row"><span class="row-icon">${icon("photo")}</span><span class="row-title"><strong>${esc(o.name)}</strong><span class="row-sub">${esc(o.from)} · ${gb(o.sizeGB)} · 단독 체크포인트(SD 1.5·SDXL)</span></span>${cur === id ? `<span class="using-tag">${icon("check")}쓰는 중</span>` : `<button type="button" class="pill blue" data-limg-use="${esc(id)}">쓰기</button>`}</div>`;
    }).join("");
    const cat = s.catalog.map((c) => {
      const [fitLabel, fitCls] = FIT[c.fit] || FIT.big;
      const right = c.have
        ? (cur === c.id ? `<span class="using-tag">${icon("check")}쓰는 중</span>` : `<button type="button" class="pill" data-limg-use="${c.id}" title="${esc(c.from || "")}에 이미 있어요">이미 있음 · 쓰기</button>`)
        : imgBusy?.id === c.id ? "" : `<button type="button" class="pill blue" data-limg-dl="${c.id}"${imgBusy ? " disabled" : ""}>${icon("download")}받기 ${gb(c.needGB)}${c.partly ? " (나머지)" : ""}</button>`;
      const parts = c.parts.length > 1 ? `<span class="row-sub parts">${c.parts.map((p) => `<span class="${p.have ? "ok" : ""}">${p.have ? icon("check") : ""}${esc(p.role === "diffusion" ? "본 모델" : p.role === "vae" ? "VAE" : p.role === "clip_l" ? "CLIP-L" : p.role === "t5xxl" ? "T5" : "모델")} ${gb(p.sizeGB)}</span>`).join("")}</span>` : "";
      return `<div class="row local-row"><span class="row-icon">${icon("imageAI")}</span><span class="row-title"><strong>${esc(c.name)}${c.recommend ? ' <span class="rec">추천</span>' : ""} <span class="pill-fit ${fitCls}">${fitLabel}</span></strong><span class="row-sub">${esc(c.note)}</span><span class="row-sub">${esc(c.license)} · 모두 ${gb(c.totalGB)}${c.have && c.from ? ` · ${esc(c.from)}에 있음` : ""}</span>${parts}${imgBusy?.id === c.id ? progress() : ""}</span>${right}</div>`;
    }).join("");
    const m = s.machine;
    const mach = m ? `<div class="machine">${icon("chip")}<span><strong>${esc(m.gpu || "그래픽 카드 없음")}</strong>${m.vramGB ? (m.unified ? ` · GPU가 쓸 수 있는 메모리 ${m.vramGB}GB` : ` · 그래픽 메모리 ${m.vramGB}GB`) : ""}${m.ramGB ? ` · 메모리 ${m.ramGB}GB` : ""}</span></div>` : "";
    return `${mach}${MG.modelStorageRow("image", s.directory, imgBusy)}<div class="field"><span>그림 모델 · 인터넷 없이 그리기</span>
      <div class="img-engine">${icon("chip")}<span>그림 실행기 stable-diffusion.cpp ${esc(s.engine.version.replace(/^master-\d+-/, ""))} · ${s.engine.ready ? "준비됨" : `받지 않음(${s.engine.sizeMB}MB, 모델을 받을 때 함께 받아요)`}</span><button type="button" class="link-button" data-limg-rescan>다시 찾기</button></div>
      ${others ? `<div class="group">${others}</div>` : ""}
      <div class="group">${cat}</div>
      <p class="hint left">같은 파일이 문결·ComfyUI·Forge·WebUI 폴더에 있으면 받지 않고 그 자리에서 써요. FLUX 모델끼리는 VAE·CLIP-L·T5를 함께 써서 한 번만 받아요. 받은 그림 모델은 인터넷 없이 돌아가고 요금이 없어요.</p></div>`;
  }
  async function scanImages() {
    const r = await host.limg.scan().catch(() => null);
    imgState = r?.ok ? r : { engine: { ready: false, version: "", sizeMB: 0 }, catalog: [], others: [], current: null };
    paintImg();
  }
  function paintImg() {
    const box = document.querySelector("#img-models");
    if (!box) return;
    box.innerHTML = imgBlock();
    MG.addIcons(box);
  }
  host.limg?.onProgress((p) => {
    imgBusy = { ...(imgBusy || {}), ...p };
    // 진행률이 바뀔 때마다 그림 모델 목록 전체를 다시 그리면 깜박이고 단추가 흔들린다(2026-12-02 “리프레시”) → 진행 줄만 고친다
    const dl = document.querySelector("#img-models .dl");
    if (dl) { const t = document.createElement("template"); t.innerHTML = progress(); const n = t.content.firstElementChild; if (n) { dl.innerHTML = n.innerHTML; MG.addIcons(dl); return; } }
    paintImg();
  });
  async function download(id) {
    imgBusy = { id, phase: "engine", done: 0, total: 0, label: "그림 실행기" };
    paintImg();
    const r = await host.limg.download(id);
    imgBusy = null;
    if (!r?.ok) { if (r?.code !== "cancelled") MG.toast(r?.error || "받지 못했어요.", "warn"); await scanImages(); return; }
    MG.toast(`${r.name}을(를) 받았어요. 이제 내 컴퓨터 이미지용 AI가 인터넷 없이 그려요.`);
    await scanImages();
    loadTeam();
  }

  // AI 연결 창은 그릴 때마다 통째로 다시 그리므로, 자리(#img-models·#team-body)가 새로 생기면 채운다
  const sheetForm = document.getElementById("sheet-form");
  new MutationObserver(() => {
    const img = sheetForm.querySelector("#img-models");
    if (img && !img.childElementCount) { if (imgState) paintImg(); else { img.innerHTML = imgBlock(); scanImages(); } }
    const tb = sheetForm.querySelector("#team-body");
    if (tb && tb.querySelector(".team-loading")) fillTeam(sheetForm);
  }).observe(sheetForm, { childList: true, subtree: true });

  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-team-goto]");
    if (go) { e.preventDefault(); const side = document.querySelector(`#sheet-form .prov[data-prov="${go.dataset.teamGoto}"]`); if (side) side.click(); else MG.openAISetup(go.dataset.teamGoto); return; }
    const t = e.target.closest("[data-team-job]");
    if (t) {
      e.preventDefault();
      if (t.classList.contains("off") && !(multiJob(t.dataset.teamJob) && t.getAttribute("aria-pressed") === "true")) MG.toast(t.title, "warn");
      else teamSave = teamSave.then(() => pick(t.dataset.teamJob, t.dataset.teamId)).catch(MG.report);
      return;
    }
    if (e.target.closest("[data-team-open]")) { e.preventDefault(); MG.openAISetup("team"); return; }
    if (e.target.closest("[data-team-get-img]")) { e.preventDefault(); MG.closeSheet().then(() => MG.openAISetup("localimg")); return; }
    const u = e.target.closest("[data-limg-use]");
    if (u) { e.preventDefault(); host.limg.use(u.dataset.limgUse).then((r) => { if (r?.ok) { imgState.current = r.current; paintImg(); loadTeam(); MG.toast("이 그림 모델로 그려요."); } }); return; }
    const d = e.target.closest("[data-limg-dl]");
    if (d) { e.preventDefault(); download(d.dataset.limgDl); return; }
    if (e.target.closest("[data-limg-cancel]")) { e.preventDefault(); host.limg.cancel(); return; }
    if (e.target.closest("[data-limg-rescan]")) { e.preventDefault(); imgState = null; paintImg(); scanImages(); }
  });
  document.addEventListener("mg:ready", () => loadTeam());

  window.MGTeam = { html, chip, loadTeam, scanImages, costText, timeText, get team() { return team; } };
})();
