"use strict";
window.MGAndroidCloudSetup = async function (focus) {
  const mg=window.MG,{host,esc}=mg;
  let st;
  try { st=await host.ai.status(); } catch { mg.toast("기기의 AI 연결 설정을 읽을 수 없어요.","warn"); return; }
  async function chooseJobs() {
    try {
      const t=await host.ai.team();
      const labels={text:"글·질문",translate:"번역",image:"그림",voice:"읽어 주기"};
      const initial = Object.fromEntries(["text", "translate"].map(job => {
        const {pick, picks} = t.jobs[job];
        return [job, Array.isArray(picks) ? picks : Array.isArray(pick) ? pick : pick ? [pick] : []];
      }));
      const selections = {...initial};
      const rows = Object.entries(t.jobs).map(([job, config]) => {
        const isMulti = Object.hasOwn(selections, job);
        const option = (o) => o.ready || (isMulti ? selections[job].includes(o.id) : o.id === config.pick);
        const available = config.options.filter(option);
        if (!isMulti) {
          return `<label class="field"><span>${labels[job]}</span><select class="select" name="${job}">${job === "voice" ? "" : '<option value="">기본 연결 따르기</option>'}${available.map(o => `<option value="${esc(o.id)}"${o.id === config.pick ? " selected" : ""}>${esc(o.label)}${o.ready ? "" : " · 연결 필요"}</option>`).join("")}</select></label>`;
        }
        const button = (id, title, pressed, ready) => `<button type="button" class="team-opt${pressed ? " on" : ""}" data-cloud-job="${job}" data-cloud-provider="${esc(id)}" data-cloud-ready="${ready}" aria-pressed="${pressed}">${esc(title)}</button>`;
        return `<div class="field"><span id="cloud-job-${job}">${labels[job]}</span><div class="team-opts cloud-job-options" role="group" aria-labelledby="cloud-job-${job}">${button("", "자동", !selections[job].length, true)}${available.map(o => button(o.id, o.label, selections[job].includes(o.id), o.ready)).join("")}</div></div>`;
      }).join("");
      mg.openSheet({
        cls:"mobile-cloud-setup",
        html:`<div class="sheet-body"><h2>기능별 AI 선택</h2><p>글과 번역에 여러 AI를 고르면 각자 초안을 만들고 서로 검토한 뒤 결과를 합쳐요.</p>${rows}</div><div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>닫기</button><button type="submit" class="btn primary">적용</button></div>`,
        onOpen(form) {
          for (const group of form.querySelectorAll(".cloud-job-options")) group.onclick = (event) => {
            const button = event.target.closest("[data-cloud-job]");
            if (!button || button.disabled) return;
            const {cloudJob:job, cloudProvider:provider} = button.dataset;
            const selected = selections[job];
            selections[job] = !provider ? [] : selected.includes(provider) ? selected.filter(id => id !== provider) : [...selected, provider];
            for (const item of group.querySelectorAll("button")) {
              const id = item.dataset.cloudProvider;
              const pressed = id ? selections[job].includes(id) : !selections[job].length;
              item.setAttribute("aria-pressed", pressed);
              item.classList.toggle("on", pressed);
              item.disabled = item.dataset.cloudReady === "false" && !pressed;
            }
          };
        },
        async onSubmit(data) {
          const next = {};
          for (const [job, selection] of Object.entries(selections)) {
            if (selection.length !== initial[job].length || selection.some((id, index) => id !== initial[job][index])) next[job] = selection.length ? selection : null;
          }
          for (const job of ["image", "voice"]) {
            const selected = data.get(job) || null;
            if (selected !== (t.jobs[job].pick || null)) next[job] = selected;
          }
          if (Object.keys(next).length) {
            const result = await host.ai.saveTeam(next);
            if (!result.ok) throw Error(result.error || "설정을 저장하지 못했습니다.");
            mg.toast("기능별 AI 설정을 저장했어요.");
          }
        },
      });
    } catch(e){mg.toast(e.message,"warn");}
  }
  if(focus==="team")return chooseJobs();
  let id=st.providers.some(p=>p.id===focus)?focus:st.provider||"anthropic";
  let serial=0, available=null, busy=false;
  const invalidate=()=>{serial++;available=null;busy=false;};
  // Gemini Nano: no key; the phone downloads the model once and then answers offline (2026-12-06).
  function drawDevice(){
    const provider=st.providers.find(p=>p.id==="gemini-nano");if(!provider)return;
    const choices=st.providers.map(p=>`<option value="${p.id}"${p.id===id?" selected":""}>${esc(p.label)}${p.ready?" · 연결됨":""}</option>`).join("");
    const describe=d=>{
      const pct=d.total>0?Math.min(100,Math.round(d.downloaded/d.total*100)):null;
      switch(d.state){
        case "available": return `준비됐어요${d.baseModel?` (${esc(d.baseModel)})`:""}. 글을 이 휴대폰 안에서만 처리해요.`;
        case "downloadable": return "처음 한 번 모델을 받아야 해요. 용량이 커서 Wi-Fi에서 받는 편이 좋아요.";
        case "downloading": return `모델을 받는 중이에요${pct!=null?` · ${pct}%`:""}. 다 받으면 바로 쓸 수 있어요.`;
        case "unknown": return "휴대폰의 AI 상태를 확인하는 중이에요.";
        default: return esc(d.error?.message||"이 휴대폰에서는 Gemini Nano를 쓸 수 없어요. AICore를 지원하는 휴대폰이 필요해요.");
      }
    };
    const percent=d=>d.total>0?Math.min(100,Math.round(d.downloaded/d.total*100)):0;
    const d=provider.device||{state:"unknown"};
    mg.openSheet({cls:"mobile-cloud-setup",html:`<div class="sheet-body"><h2>AI 연결</h2><p>문장 교정, 번역과 피어 리뷰에 쓸 AI를 선택하세요.</p>
      <button class="link-button" type="button" data-cloud-jobs>기능별 AI 선택</button>
      <label class="field"><span>AI 서비스</span><select class="select" name="service">${choices}</select></label>
      <p class="device-ai-state" role="status" data-device-state>${describe(d)}</p>
      <progress class="device-ai-progress" max="100" value="${percent(d)}" data-device-progress${d.state==="downloading"?"":" hidden"}></progress>
      <div class="actions"${d.state==="downloadable"?"":" hidden"}><button class="btn" type="button" data-device-download>모델 받기</button></div>
      <p class="hint">Gemini Nano는 휴대폰에 들어 있는 작은 AI예요. 한 번에 3,000자까지 다뤄요. 긴 글을 고치거나 여러 AI가 함께 검토할 때는 클라우드 AI가 더 잘 맞아요.</p></div>
      <div class="sheet-foot"><button class="btn" type="button" data-sheet-cancel>닫기</button><button class="btn primary" type="submit" ${d.state==="available"?"":"disabled"}>이 AI 사용</button></div>`,
      onCancel:invalidate,onOpen:form=>{
        const turn=serial;
        form.querySelector("[data-cloud-jobs]").onclick=chooseJobs;
        form.elements.service.onchange=()=>{id=form.elements.service.value;invalidate();draw();};
        const dialog=form.closest("dialog");
        let wasReady=d.state==="available";
        const show=async next=>{
          if(turn!==serial||!dialog?.open)return;
          form.querySelector("[data-device-state]").innerHTML=describe(next);
          const bar=form.querySelector("[data-device-progress]");bar.hidden=next.state!=="downloading";bar.value=percent(next);
          form.querySelector("[data-device-download]")?.closest(".actions")?.toggleAttribute("hidden",next.state!=="downloadable");
          form.querySelector('button[type="submit"]').disabled=next.state!=="available";
          if(next.state==="available"&&!wasReady){wasReady=true;try{st=await host.ai.status();await mg.loadAIStatus();}catch{}}
        };
        const listen=event=>{if(event.detail)show(event.detail);};
        window.addEventListener("mg:device-ai",listen);
        dialog?.addEventListener("close",()=>window.removeEventListener("mg:device-ai",listen),{once:true});
        form.querySelector("[data-device-download]")?.addEventListener("click",async e=>{
          if(busy)return;busy=true;e.currentTarget.disabled=true;e.currentTarget.textContent="받기 시작하는 중…";
          try{await show(await host.ai.device.download());}
          catch(error){if(turn===serial){mg.sheetError(error.message);const b=form.querySelector("[data-device-download]");if(b){b.disabled=false;b.textContent="다시 받기";}}}
          finally{if(turn===serial)busy=false;}
        });
        if(d.state==="unknown"||d.state==="downloading")host.ai.device.status(true).then(show).catch(()=>{});
      },onSubmit:async()=>{
        await host.ai.use("gemini-nano","gemini-nano");await mg.loadAIStatus();invalidate();mg.toast("Gemini Nano를 연결했어요.");
      }
    });
  }
  function draw(){
    if(id==="chatgpt-plan")return window.MGChatGPTPlan.open();
    if(id==="gemini-nano")return drawDevice();
    const provider=st.providers.find(p=>p.id===id);if(!provider)return;
    const choices=st.providers.map(p=>`<option value="${p.id}"${p.id===id?" selected":""}>${esc(p.label)}${p.ready?" · 연결됨":""}</option>`).join("");
    const menu=available?.models|| (provider.model?[provider.model]:[]);
    const model=available?.recommended||provider.model;
    mg.openSheet({cls:"mobile-cloud-setup",html:`<div class="sheet-body"><h2>클라우드 AI 연결</h2><p>문장 교정, 번역과 피어 리뷰에 쓸 AI를 선택하세요.</p>
      <button class="link-button" type="button" data-cloud-jobs>기능별 AI 선택</button>
      <label class="field"><span>AI 서비스</span><select class="select" name="service">${choices}</select></label>
      <label class="field"><span>${provider.hasKey?"등록한 키 바꾸기 (선택)":"API 키"}</span><input class="input" name="key" type="password" autocomplete="off" spellcheck="false" placeholder="${provider.hasKey?"이 브라우저에 보관 중":"이 서비스에서 발급받은 API 키"}"></label>
      <div class="actions"><button class="btn" type="button" data-cloud-load>모델 목록 확인</button><button class="link-button" type="button" data-cloud-key>키 발급 안내</button></div>
      ${menu.length?`<label class="field"><span>사용할 모델</span><select class="select" name="model">${menu.map(m=>`<option value="${esc(m)}"${m===model?" selected":""}>${esc(m)}</option>`).join("")}</select></label><div aria-live="polite" data-guide-hint></div>`:""}
      <p class="hint">키는 이 브라우저에만 보관하고 문결 서버로 보내지 않습니다. 사용자가 AI 기능을 실행할 때 선택한 원문을 해당 회사에 보냅니다. 요금은 API 계정에 청구됩니다.</p>
      ${provider.hasKey?'<button class="link-button" data-cloud-clear type="button">이 브라우저에서 키 삭제</button>':""}</div>
      <div class="sheet-foot"><button class="btn" type="button" data-sheet-cancel>닫기</button><button class="btn primary" type="submit" ${menu.length?"":"disabled"}>이 모델 사용</button></div>`,
      onCancel:invalidate,onOpen:form=>{
        form.querySelector("[data-cloud-jobs]").onclick=chooseJobs;
        form.elements.service.onchange=()=>{id=form.elements.service.value;invalidate();draw();};
        if(form.elements.model)window.MGModelGuide.bindPicker(form.elements.model,id);
        form.querySelector("[data-cloud-key]").onclick=()=>host.ai.keyPage(id);
        form.querySelector("[data-cloud-clear]")?.addEventListener("click",async()=>{const turn=++serial;try{const s=await host.ai.clearKey(id);if(turn!==serial)return;st=s;available=null;await mg.loadAIStatus();draw();}catch(e){mg.sheetError(e.message);}});
        form.querySelector("[data-cloud-load]").onclick=async e=>{
          if(busy)return;const turn=++serial,which=id;
          const key=form.elements.key.value.trim();
          if(!provider.hasKey&&!key){mg.sheetError("API 키를 입력해 주세요.");return;}
          busy=true;e.currentTarget.disabled=true;e.currentTarget.textContent="모델 확인 중…";
          try{const result=await host.ai.models(which,key);if(turn!==serial||!form.closest("dialog")?.open)return;if(!result.ok)throw Error(result.error);
            if(key){st=await host.ai.saveKey(which,key);if(turn!==serial)return;}available=result;form.elements.key.value="";draw();
          }catch(e){if(turn===serial){mg.sheetError(e.message);const b=form.querySelector("[data-cloud-load]");b.disabled=false;b.textContent="다시 확인";}}finally{if(turn===serial)busy=false;}
        };
      },onSubmit:async data=>{
        if(busy||!data.get("model"))throw Error("먼저 사용할 모델을 확인해 주세요.");
        if(String(data.get("key")||"").trim())throw Error("입력한 새 키로 먼저 모델 목록을 확인해 주세요.");
        await host.ai.use(id,String(data.get("model")));await mg.loadAIStatus();invalidate();mg.toast("클라우드 AI가 연결됐어요.");
      }
    });
  }
  draw();
};
