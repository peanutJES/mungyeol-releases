(() => {
  "use strict";
  const provider = "chatgpt-plan";
  let currentSheet;
  const waitingForBrowser = "브라우저에서 로그인과 플랜 사용 동의를 마쳐 주세요.";
  const signInStages = {
    starting: "ChatGPT 로그인 화면을 준비하고 있습니다.",
    browser: waitingForBrowser,
    finishing: "브라우저 응답을 받았습니다. ChatGPT 연결을 확인하고 있습니다.",
  };

  function resume() {
    if (currentSheet?.isOpen()) currentSheet.refresh();
    else open();
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && currentSheet?.isOpen() && currentSheet.isPending()) currentSheet.refresh();
  });

  async function open() {
    const {host, openSheet, openAISetup, loadAIStatus, toast} = window.MG;
    const api = host.ai.subscription;
    if (!api) { toast("이 설치판에서는 ChatGPT 구독 연결을 사용할 수 없습니다.", "warn"); return; }
    let active = true, loggingIn = false, turn = 0;
    let retryTimer, loginAttempt = 0;
    let root, model, message, submit;
    const button = action => root.querySelector(`[data-plan="${action}"]`);
    const live = epoch => active && turn === epoch && root.isConnected && root.closest("dialog")?.open;
    function leave() {
      active = false;
      clearTimeout(retryTimer);
      if (loggingIn) Promise.resolve(api.cancelSignIn()).catch(() => {});
    }
    function pollStatus(epoch) {
      if (document.hidden) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (live(epoch) && !document.hidden) refresh().catch(fail);
      }, 1200);
    }
    async function refresh(notice = "") {
      const epoch = ++turn;
      clearTimeout(retryTimer);
      submit.disabled = true;
      const state = await api.status();
      if (!live(epoch)) return;
      if (state.ok === false) throw Error(state.error);
      if (typeof state.pendingSignIn === "boolean") loggingIn = state.pendingSignIn;
      button("login").hidden = !state.available || state.sharing || loggingIn;
      button("login").textContent = state.signedIn ? "ChatGPT 사용 권한 연결" : "Continue with ChatGPT";
      button("logout").hidden = !state.signedIn || loggingIn;
      button("cancel").hidden = !loggingIn;
      button("retry-models").hidden = true;
      model.closest("label").hidden = true;
      root.querySelector("[data-guide-hint]").replaceChildren();
      const selectedModel = model.value;
      model.replaceChildren();
      message.textContent = loggingIn ? signInStages[state.signInStage] || waitingForBrowser : notice || state.lastSignInError?.message || (!state.available ? state.reason : state.signedIn
        ? [state.email || state.name, state.sharing ? "구독 연결됨" : "플랜 사용 동의 필요"].filter(Boolean).join(" · ")
        : "ChatGPT 계정으로 로그인해 주세요.");
      if (state.pendingSignIn) pollStatus(epoch);
      if (!state.sharing || loggingIn) return;
      const [catalog, status] = await Promise.all([
        host.ai.models(provider).catch(error => ({ok:false, error:error.message})),
        host.ai.status().catch(() => null),
      ]);
      if (!live(epoch)) return;
      if (!catalog.ok || !catalog.models?.length) {
        const detail = typeof catalog.error === "string" ? catalog.error : "";
        message.textContent += " · 모델 목록을 가져오지 못했습니다." + (detail ? " " + detail : "");
        button("retry-models").hidden = false;
        return;
      }
      const current = status?.providers?.find(p => p.id === provider)?.model;
      for (const id of catalog.models) model.add(new Option(catalog.descriptions?.[id] || id, id));
      model.value = [selectedModel, current, catalog.recommended].find(id => catalog.models.includes(id)) || catalog.models[0];
      model.closest("label").hidden = false;
      window.MGModelGuide.bindPicker(model, provider);
      submit.disabled = !model.value;
    }
    const fail = error => { if (active && root?.isConnected) message.textContent = error.message || "구독 연결을 확인하지 못했습니다."; };
    openSheet({
      html: `<div class="sheet-body" data-plan-setup><h2>ChatGPT 구독 연결</h2>
        <p>문결에서 교정이나 논리 검토를 실행하면 선택한 원문과 지시를 OpenAI에 보냅니다. 사용량은 동의한 ChatGPT 플랜에 반영됩니다. 로그인 정보는 이 기기에 저장됩니다.</p>
        <p role="status" aria-live="polite" data-plan-status>연결 상태를 확인하고 있습니다.</p>
        <div class="actions"><button type="button" class="btn" data-plan="login" hidden>Continue with ChatGPT</button><button type="button" class="btn" data-plan="cancel" hidden>로그인 취소</button><button type="button" class="btn" data-plan="logout" hidden>연결 해제</button></div>
        <label class="field" hidden><span>사용할 모델</span><select name="model" class="select"></select></label><div aria-live="polite" data-guide-hint></div>
        <button type="button" class="btn" data-plan="retry-models" hidden>모델 목록 다시 불러오기</button>
        <div class="actions"><button type="button" class="link-button" data-plan="usage">ChatGPT 사용량</button><button type="button" class="link-button" data-plan="back">다른 AI 연결</button></div></div>
        <div class="sheet-foot"><button class="btn" type="button" data-sheet-cancel>닫기</button><button class="btn primary" type="submit" disabled>이 모델 사용</button></div>`,
      onOpen(form) {
        root = form.querySelector("[data-plan-setup]"); model = form.elements.model;
        submit = form.querySelector('[type="submit"]'); message = root.querySelector("[data-plan-status]");
        currentSheet = {
          isOpen: () => live(turn),
          isPending: () => loggingIn,
          refresh: () => refresh().catch(fail),
        };
        button("back").onclick = () => { leave(); openAISetup("openai"); };
        button("usage").onclick = () => host.openExternal("https://chatgpt.com/settings/usage");
        button("cancel").onclick = () => Promise.resolve(api.cancelSignIn()).catch(fail);
        button("retry-models").onclick = () => refresh().catch(fail);
        button("login").onclick = async () => {
          const attempt = ++loginAttempt;
          loggingIn = true; button("login").hidden = true; button("cancel").hidden = false;
          message.textContent = host.platform === "android" ? signInStages.starting : waitingForBrowser;
          try {
            const request = api.signIn({reconsent:!button("logout").hidden});
            if (host.platform === "android") pollStatus(turn);
            const result = await request;
            if (attempt !== loginAttempt) return;
            loggingIn = false;
            if (!active || !root.isConnected) return;
            await loadAIStatus();
            await refresh(result.ok === false ? result.error : "");
          } catch (err) {
            if (attempt !== loginAttempt) return;
            loggingIn = false;
            if (active && root.isConnected) await refresh(err.message).catch(fail);
          }
        };
        button("logout").onclick = async () => {
          button("logout").disabled = true;
          try {
            const result = await api.signOut();
            if (result.ok === false) throw Error(result.error);
            await loadAIStatus();
            await refresh(result.revocationConfirmed === false ? "이 기기에서 연결을 해제했습니다. ChatGPT 설정에서 앱 접근 권한도 확인해 주세요." : "연결을 해제했습니다.");
          } catch (err) { fail(err); } finally { if (root.isConnected) button("logout").disabled = false; }
        };
        refresh().catch(fail);
      },
      onCancel: leave,
      async onSubmit(data) {
        const selected = data.get("model");
        if (!selected || loggingIn || model.closest("label").hidden) throw Error("사용할 모델을 선택해 주세요.");
        const response = await host.ai.use(provider, selected);
        if (response?.ok === false) throw Error(response.error);
        await loadAIStatus(); active = false; toast("ChatGPT 구독 모델을 선택했습니다.");
      },
    });
  }
  window.MGChatGPTPlan = {open, resume};
})();
