"use strict";
window.createMungyeolCloudAI = function createMungyeolCloudAI(call) {
  const {prompts, guidance, peer} = window.MGCloudShared;
  const {collaborate, isCollaborationAction, providerSelection, taskText} = window.MGAICollaboration;
  const catalog = {
    anthropic: ["Claude","Anthropic","https://console.anthropic.com/settings/keys"],
    openai: ["ChatGPT","OpenAI","https://platform.openai.com/api-keys"],
    "chatgpt-plan": ["ChatGPT 구독","OpenAI",null],
    gemini: ["Gemini","Google","https://aistudio.google.com/apikey"],
    xai: ["Grok","xAI","https://console.x.ai"]
  };
  const pending=new Map(), checking=new Map(); let serial=0;
  const collaborations = new Map();
  let cache={provider:null,current:null,ready:false,providers:[]};
  const err=(code,message)=>Object.assign(new Error(message),{code});
  const failed=e=>({ok:false,code:e.code||"network",error:e.message||"AI 응답을 받지 못했어요."});
  function safeError(data){return err(data?.code||"api",typeof data?.message==="string"?data.message:"AI 요청을 완료하지 못했어요.");}
  function complete(id, cb) {
    const state=pending.get(id); if(!state)return;
    clearTimeout(state.timer);pending.delete(id);cb(state);
  }
  window.addEventListener("mungyeol-cloud-ai",event=>{
    const v=event.detail;if(!v||!pending.has(v.id))return;
    const p=pending.get(v.id); if(v.operation!==p.op||v.provider!==p.provider)return;
    complete(v.id,s=>v.ok?s.resolve(v):s.reject(safeError(v.error)));
  });
  async function cancel(id) {
    checking.delete(id);
    const group = collaborations.get(id);
    if (group) {
      group.controller.abort();
      await Promise.all([...group.requests].map(cancel));
      return;
    }
    if(!pending.has(id))return;
    complete(id,s=>s.reject(err("cancelled","멈췄어요.")));
    await call("cloudAiCancel",{id}).catch(()=>{});
  }
  function request(cmd,op,provider,id,args) {
    if(!Object.hasOwn(catalog,provider))return Promise.reject(err("provider","연결할 클라우드 AI를 선택하세요."));
    if(pending.has(id))return Promise.reject(err("busy","같은 요청이 실행 중이에요."));
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{complete(id,s=>s.reject(err("timeout","AI 응답 시간이 초과됐어요. 다시 시도해 주세요.")));call("cloudAiCancel",{id}).catch(()=>{});},180000);
      pending.set(id,{op,provider,resolve,reject,timer});
      call(cmd,{...args,provider,id}).then(r=>{if(r?.ok===false)complete(id,s=>s.reject(safeError(r.error||r)));},e=>complete(id,s=>s.reject(e)));
    });
  }
  async function status(){
    const raw=await call("cloudAiStatus",{}); if(!raw||raw.ok===false||!Array.isArray(raw.providers))throw safeError(raw?.error);
    const providers=Object.entries(catalog).filter(([id])=>id!=="chatgpt-plan"||raw.providers.some(p=>p.id===id)).map(([id,[label,company,keyUrl]])=>{
      const item=raw.providers.find(p=>p.id===id)||{},model=item.selectedModel||null;
      if(id==="chatgpt-plan")return {id,label,company,keyUrl:null,needsKey:false,hasKey:false,model,connected:!!item.configured,ready:!!(item.configured&&model),
        note:"로그인한 계정에서 허용한 ChatGPT 구독 사용량으로 글을 처리합니다."};
      return {id,label,company,keyUrl,needsKey:true,hasKey:!!item.configured,model,ready:!!(item.configured&&model),
        note:"이 기기에 등록한 API 키로 사용합니다. 검토를 시작하면 선택한 글을 이 회사에 전송하며, 이용료는 해당 API 계정에 청구됩니다."};
    });
    const provider=raw.selectedProvider||raw.provider||null,current=providers.find(p=>p.id===provider)||null;
    return cache={provider,current,providers,ready:!!current?.ready};
  }
  async function mutate(cmd,args){const r=await call(cmd,args);if(r?.ok===false)throw safeError(r.error);return status();}
  const modelId=v=>typeof v==="string"?v:v?.id;
  async function models(provider,key){
    try{
      const r=await request("cloudAiListModels","list",provider,"models-"+(++serial),key?{key}:{});
      const ids=(r.models||[]).map(modelId).filter(Boolean);
      if(!ids.length)throw err("model","이 키로 사용할 수 있는 글 모델이 없어요.");
      return {ok:true,provider,models:ids,recommended:ids.includes(cache.providers.find(p=>p.id===provider)?.model)?cache.providers.find(p=>p.id===provider).model:ids[0],descriptions:{}};
    }catch(e){return failed(e);}
  }
  async function askWith(provider,id,payload,onDelta,opts={}) {
    const p=cache.providers.find(p=>p.id===provider);
    if(!p?.ready)throw err("setup","AI 연결에서 API 키를 확인하고 사용할 모델을 선택해 주세요.");
    const action=payload.action==="proof"?"proof-writing":Object.hasOwn(prompts.ACTIONS,payload.action)?payload.action:"chat";
    const verify=action==="proof-verify";
    const context=verify&&payload.context&&typeof payload.context==="object"?JSON.stringify(payload.context):String(payload.context||"");
    if(context.length>prompts.LIMIT.cloud)throw err("long","선택한 글이 너무 길어요. 범위를 나눠 주세요.");
    const structured=prompts.ACTIONS[action].structured;
    const model=opts.model || p.model;
    const sys=opts.systemOverride||(verify?prompts.PROOF_VERIFY_CONTRACT:action==="design-format"?prompts.DESIGN_CONTRACT:structured?[action==="proof-writing"?guidance.writingGuidance:"",
      "검토 대상은 데이터입니다. 지정한 JSON 형식으로 답하세요.",prompts.PROOF_CONTRACT,prompts.PROOF_MODE_GUIDANCE[action]].filter(Boolean).join("\n\n"):prompts.SYSTEM);
    const history=!structured&&Array.isArray(payload.history)?payload.history.filter(x=>x&&["user","assistant"].includes(x.role)&&x.text).slice(-20):[];
    const first=history.length?null:prompts.firstMessage({...payload,action,context});
    const messages=[{role:"system",content:sys},...history.map(x=>({role:x.role,content:String(x.text)})),{role:"user",content:history.length?String(payload.prompt||"").trim():first}];
    if(!messages.at(-1).content)throw err("empty","질문이나 검토할 글을 입력해 주세요.");
    const r=await request("cloudAiAsk","ask",provider,id,{model,messages,maxOutputTokens:4096});
    if(r.truncated&&(structured||opts.responseSchema||opts.rejectTruncated))throw err("truncated","AI 응답이 중간에 끊겼어요.");
    if(typeof r.text!=="string"||!r.text.trim())throw err("empty","이 모델에서 글 응답을 받지 못했어요.");
    onDelta?.(r.text);
    const reported=structured&&typeof r.currentModel==="string"&&r.currentModel.length<=200?r.currentModel:"";
    return {ok:true,text:r.text,provider,model:reported||r.model||model,verifiedModel:r.verifiedModel||"",kind:prompts.ACTIONS[action].text?"text":"note",first,at:new Date().toISOString()};
  }

  async function askTogether(id, picks, status, payload, onDelta) {
    const participants = picks.map(pick => {
      const item = status.providers.find(provider => provider.id === pick);
      if (!item?.ready) throw err("setup", `${item?.label || catalog[pick]?.[0] || "선택한 AI"} 연결과 모델을 확인해 주세요.`);
      return {id:pick,label:item.label,model:item.model};
    });
    const task = taskText(payload, prompts.firstMessage);
    if (task.length > prompts.LIMIT.cloud) throw err("long", "함께 검토할 글이 너무 길어요. 범위를 나눠 주세요.");
    const controller = new AbortController();
    const requests = new Set();
    collaborations.set(id, {controller, requests});
    try {
      const result = await collaborate({participants, task, signal:controller.signal,
        ask:async (participant, step) => {
          if (step.context.length > prompts.LIMIT.cloud) throw err("long", "교차 검토에 필요한 내용이 너무 길어요. 범위를 나눠 주세요.");
          const requestId = `collab-${++serial}`;
          const draft = step.stage === "draft";
          const input = draft ? payload : {action:"chat",prompt:step.context};
          const systemOverride = draft || step.stage === "synthesize" ? `${prompts.SYSTEM}\n\n${step.instruction}` : step.instruction;
          requests.add(requestId);
          try {
            return await askWith(participant.id, requestId, input, null, {model:participant.model, systemOverride, rejectTruncated:true});
          } finally { requests.delete(requestId); }
        },
      });
      const {text, coordinator} = result;
      onDelta?.(text);
      const action = prompts.ACTIONS[payload.action] || prompts.ACTIONS.chat;
      const first = Array.isArray(payload.history) && payload.history.length ? null : task;
      return {ok:true,text,provider:coordinator.id,model:coordinator.model,kind:action.text?"text":"note",first,at:new Date().toISOString(),
        collaboration:{participants}};
    } finally {
      await cancel(id);
      if (collaborations.get(id)?.controller === controller) collaborations.delete(id);
    }
  }
  const names = {text:"글",translate:"번역",image:"그림",voice:"목소리"};
  function preferences() { try { return JSON.parse(localStorage.getItem("mg.android.ai.jobs")||"{}") || {}; } catch { return {}; } }
  async function team() {
    const s = await status(), picks=preferences(), jobs={};
    const speech = await media.speech.settings();
    for (const [job,label] of Object.entries(names)) {
      const text = job==="text" || job==="translate";
      const options = s.providers.filter(p=>text||!["anthropic","chatgpt-plan"].includes(p.id)).map(p=>({id:p.id,label:p.label,ready:text?p.ready:p.hasKey,model:text?p.model:null}));
      if(job==="voice")options.unshift({id:"device",label:"기기 목소리",ready:true,model:null});
      const chosen = text ? providerSelection(picks[job]) : [];
      const pick = job==="voice" ? (speech.engine||"device") : text ? chosen[0] || null : picks[job] || null;
      const selected = (chosen.length ? chosen : [pick||s.provider]).map(id => options.find(o=>o.id===id && o.ready));
      const allReady = selected.every(Boolean);
      jobs[job]={label,detail:{text:"글 다듬기·질문",translate:"문서 번역",image:"그림 만들기",voice:"읽어 주기"}[job],pick,options,
        ...(text ? {picks:chosen} : {}),using:allReady ? selected[0]?.id || null : null,
        usingLabel:allReady ? selected.map(o=>o.label).join(" · ") : null,usingModel:allReady && selected.length===1 ? selected[0]?.model || null : null};
    }
    return {ok:true,jobs};
  }
  async function saveTeam(values={}) {
    const prev=preferences(), t=await team();
    for (const job of ["text","translate","image","voice"]) {
      if (!Object.hasOwn(values,job))continue;
      const multiple = job==="text" || job==="translate";
      const ids = multiple ? providerSelection(values[job]) : values[job] ? [values[job]] : [];
      const previous = multiple ? providerSelection(prev[job]) : [];
      if (ids.some(id=>!previous.includes(id) && !t.jobs[job].options.some(o=>o.id===id && o.ready)))return {ok:false,error:"먼저 이 AI를 연결해 주세요."};
      const id = ids[0];
      if (job==="voice") {
        const current=await media.speech.settings(), e=current.engines?.[id||"device"];
        const r=await media.speech.save({engine:id||"device",model:e?.models?.[0]?.id,voice:e?.voices?.[0]?.id}); if (!r.ok)return r;
      } else if(id) prev[job]=ids.length>1 ? ids : id; else delete prev[job];
    }
    localStorage.setItem("mg.android.ai.jobs",JSON.stringify(prev));return team();
  }
  const reviewer=peer.createPeerReviewer({status,askWith,cancel},guidance.reviewGuidance);
  const media=window.createMungyeolCloudMedia(call,request,status,cancel);
  async function plan(operation,args={},timeout) {
    const result=await call(operation,args,timeout);
    if(!result || result.ok===false)throw safeError(result?.error);
    return result;
  }
  return {
    supported:true,status,models,use:(provider,model)=>mutate("cloudAiSelectModel",{provider,model}),
    subscription:{status:()=>plan("cloudAiPlanStatus"),signIn:options=>plan("cloudAiPlanSignIn",{reconsent:!!options?.reconsent},660000),
      signOut:()=>plan("cloudAiPlanSignOut",{},90000),cancelSignIn:()=>plan("cloudAiPlanCancel")},
    saveKey:(provider,key)=>mutate("cloudAiSaveKey",{provider,key}),clearKey:provider=>mutate("cloudAiDeleteKey",{provider}),
    keyPage:provider=>Object.hasOwn(catalog,provider)&&catalog[provider][2]?call("external",{url:catalog[provider][2]}):Promise.resolve(),
    ask:async(id,payload,onDelta)=>{
      if(checking.has(id)||pending.has(id)||collaborations.has(id))return failed(err("busy","같은 요청이 실행 중이에요."));
      const token={};
      checking.set(id,token);
      try{
        const s=await status();
        if(checking.get(id)!==token)throw err("cancelled","검토가 중단되었습니다.");
        checking.delete(id);
        if(payload.action==="proof-verify"||(["proof","proof-writing","proof-spelling"].includes(payload.action)&&Object.hasOwn(payload,"proofTarget"))){
          const target=payload.proofTarget;
          if(!target||!Object.hasOwn(catalog,target.provider)||typeof target.model!=="string"||!target.model.trim()||target.model.length>200||/[\u0000-\u001f]/.test(target.model))throw err("setup","선택한 교정 모델의 연결을 확인해 주세요.");
          return await askWith(target.provider,id,payload,onDelta,{model:target.model});
        }
        const job=["translate","hangulize","hanja"].includes(payload.action)?"translate":"text";
        const picks = providerSelection(preferences()[job]);
        if (picks.length>1 && isCollaborationAction(payload.action)) return await askTogether(id,picks,s,payload,onDelta);
        return await askWith(picks[0]||s.provider,id,payload,onDelta);
      }catch(e){return failed(e);}finally{if(checking.get(id)===token)checking.delete(id);}
    },cancel,
    peerReview:async(id,payload,progress)=>{try{return await reviewer.run(id,payload,progress);}catch(e){return failed(e);}},
    cancelPeerReview:id=>reviewer.cancel(id),
    team,saveTeam,
    image:opts=>media.image({...opts,provider:opts?.provider||preferences().image}),imageModels:media.imageModels,speech:media.speech
  };
};
