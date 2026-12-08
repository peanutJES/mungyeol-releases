(() => {
  "use strict";

  const host = window.mungyeol;
  const bridge = host?.updates;
  const android = host?.platform === "android" || Boolean(window.MungyeolAndroid);
  const mac = host?.platform === "mac";
  const inApp = android || mac;
  const system = android ? "Android" : "macOS";
  const hour = 60 * 60 * 1000;
  const active = new Set(["checking", "downloading", "canceling", "verifying", "permission", "installing"]);
  const showProgress = new Set(["downloading", "canceling"]);
  const signatureMessage = "설치된 문결과 새 설치 파일의 서명이 달라 업데이트할 수 없어요. 설치된 앱과 같은 서명으로 배포된 파일이 필요해요.";
  const failureMessage = {
    dirty: "문서를 저장한 뒤 다시 시도해 주세요.",
    integrity: "설치 파일의 무결성 확인에 실패했어요. 다시 받아 주세요.",
    size: "설치 파일의 크기가 올바르지 않아요. 다시 받아 주세요.",
    package: "설치 파일이 이 기기의 문결과 일치하지 않아요.",
    version: "설치 파일의 버전이 올바르지 않아요.",
    storage: "설치 파일을 저장하지 못했어요. 기기의 남은 공간을 확인해 주세요.",
    missing: "내려받은 설치 파일이 없어요. 다시 받아 주세요.",
    permission: `${system}에서 문결의 앱 설치를 허용하면 계속할 수 있어요.`,
    installer: `${system} 설치를 완료하지 못했어요. 다시 시도해 주세요.`,
    network: "설치 파일을 내려받지 못했어요. 인터넷 연결을 확인해 주세요.",
    unpublished: "이 판의 macOS 설치 파일이 아직 올라오지 않았어요. 잠시 뒤에 다시 확인해 주세요.",
    "install-location": "현재 문결을 교체할 수 없어요. 문결이 응용 프로그램 폴더 안에 있고 그 폴더에 쓸 수 있는지 확인해 주세요.",
  };

  let ui;
  let state = {};
  let action;
  let actionPending = false;
  let savePromptOpen = false;
  let dismissedVersion;
  let pending;
  let lastCheckAt;
  let manualRequested = false;
  let revision = 0;

  function notify(message, kind) {
    window.MG?.toast(message, kind);
  }

  function hideBanner() {
    ui?.panel.remove();
    ui = undefined;
  }

  function updateVersion(result) {
    return typeof result?.latest === "string" ? result.latest.trim() : "";
  }

  function makeBanner() {
    const workspace = document.getElementById("workspace");
    if (!workspace) return;
    const panel = document.createElement("section");
    panel.className = "mg-update-banner";
    panel.setAttribute("aria-label", "문결 업데이트");

    const message = document.createElement("p");
    message.setAttribute("role", "status");
    message.setAttribute("aria-atomic", "true");
    const title = document.createElement("strong");
    const label = document.createElement("span");
    message.append(title, label);

    const meter = document.createElement("progress");
    meter.className = "mg-update-progress";
    meter.setAttribute("aria-label", "업데이트 다운로드 진행률");
    meter.hidden = true;

    const actions = document.createElement("div");
    actions.className = "mg-update-actions";
    const primary = document.createElement("button");
    primary.type = "button";
    primary.className = "mg-update-open";
    primary.addEventListener("click", () => action?.());
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "mg-update-dismiss";
    dismiss.textContent = "나중에";
    dismiss.setAttribute("aria-label", "업데이트 알림 닫기");
    dismiss.addEventListener("click", () => {
      dismissedVersion = panel.dataset.version;
      hideBanner();
    });
    actions.append(primary, dismiss);
    panel.append(message, actions, meter);
    workspace.before(panel);
    return { panel, title, label, primary, dismiss, meter };
  }

  function setText(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function render(version, title, message, label, run, { locked = false, progress } = {}) {
    ui ??= makeBanner();
    if (!ui) return;
    action = run;
    ui.panel.dataset.version = version;
    ui.panel.dataset.status = inApp ? state.status : "available";
    setText(ui.title, title);
    setText(ui.label, message);
    setText(ui.primary, label ?? "");
    ui.primary.hidden = !label;
    ui.primary.disabled = actionPending;
    ui.dismiss.hidden = locked;
    ui.meter.hidden = !progress;
    if (progress?.total > 0) {
      ui.meter.max = progress.total;
      ui.meter.value = progress.received;
    } else if (progress) {
      ui.meter.removeAttribute("value");
    }
  }

  function mb(value) {
    return `${(value / 1048576).toFixed(1)} MB`;
  }

  function renderInApp() {
    const version = updateVersion(state);
    if (!version || version === dismissedVersion) return;
    const start = () => inAppAction("start", version);
    const install = () => inAppAction("install", version);
    const cancel = () => inAppAction("cancel", version);
    const title = `문결 ${version}`;
    const status = state.status;
    if (status === "available") {
      const size = state.total > 0 ? ` (${mb(state.total)})` : "";
      const file = state.packageInstaller ? "macOS 설치 프로그램" : "설치 파일";
      render(version, "문결 새 버전", `${version} ${file}을 앱에서 받을 수 있어요${size}.`, "다운로드", start);
    } else if (showProgress.has(status)) {
      const progress = { received: Math.max(0, state.received || 0), total: state.total };
      const percent = progress.total > 0 ? ` ${Math.min(100, Math.floor(progress.received / progress.total * 100))}%` : "";
      const downloading = status === "downloading";
      render(version, title, downloading ? `설치 파일을 받는 중${percent}` : "다운로드 중단 중", downloading ? "중단" : null, cancel, { locked: true, progress });
    } else if (active.has(status)) {
      const label = {
        checking: "설치 파일 확인 중",
        verifying: "설치 파일과 서명 확인 중",
        permission: `${system} 설정에서 문결의 앱 설치 허용을 확인해 주세요.`,
        installing: mac ? "문결을 다시 켜고 설치하는 중이에요." : "Android 설치 화면에서 업데이트를 확인해 주세요.",
      };
      render(version, title, label[status], null, null, { locked: true });
    } else if (status === "downloaded") {
      const replace = mac && !state.packageInstaller;
      const message = replace ? "설치 파일을 확인했어요. 문결을 다시 켜면 새 버전이 열려요."
        : `설치 파일을 확인했어요. ${system} 설치 화면으로 이동할 수 있어요.`;
      render(version, title, message, replace ? "다시 켜서 업데이트" : "설치", install);
    } else if (status === "blocked" && state.reason !== "dirty") {
      const message = state.reason === "signature" ? signatureMessage : failureMessage[state.reason];
      render(version, title, message || "이 설치판에서는 업데이트를 적용할 수 없어요.", null, null);
    } else if (status === "error" || status === "cancelled" || status === "blocked") {
      const reason = state.reason;
      const message = (reason && failureMessage[reason]) ||
        (status === "cancelled" ? "다운로드를 중단했어요. 다시 받을 수 있어요." : "업데이트를 진행하지 못했어요. 다시 시도해 주세요.");
      render(version, title, message, state.ready ? "설치 다시 시도" : "다시 받기", state.ready ? install : start);
    }
  }

  function onState(next) {
    if (!next || typeof next.status !== "string") return;
    revision++;
    if (updateVersion(next)) dismissedVersion = undefined;
    if (next.status === "current") {
      hideBanner();
      state = {};
    } else if (next.status === "unconfigured") {
      hideBanner();
      state = {};
      notify("업데이트 배포 정보를 찾지 못했어요.", "warn");
    } else {
      const progress = next.status === "canceling" ? { received: state.received, total: state.total } : {};
      state = { ...state, ...next, ...progress };
      renderInApp();
    }
  }

  async function inAppAction(kind, version) {
    if (actionPending || savePromptOpen || updateVersion(state) !== version) return;
    const mg = window.MG;
    // 받기는 문서와 상관없어 바로 시작하고, 바꿔 설치할 때만 저장할지 묻는다
    if (kind === "install" && mg?.doc?.dirty) {
      savePromptOpen = true;
      mg.simpleSheet({
        glyph: "save",
        title: "업데이트 전에 문서를 저장할까요?",
        lead: "문서를 저장하면 업데이트를 계속할 수 있어요.",
        ok: "저장하고 계속",
        onSubmit: async () => {
          if (!(await mg.saveDoc()) || mg.doc.dirty) return;
          await mg.closeSheet();
          savePromptOpen = false;
          await inAppAction(kind, version);
          return true;
        },
      });
      // close fires for keyboard, backdrop, and Cancel as well as save.
      document.getElementById("sheet")?.addEventListener("close", () => { savePromptOpen = false; }, { once: true });
      return;
    }
    const original = revision;
    actionPending = true;
    renderInApp();
    try {
      const result = kind === "cancel" ? await bridge.cancel() : await bridge[kind](version);
      if (!result?.started && original === revision && kind !== "cancel") {
        notify("업데이트를 시작하지 못했어요. 다시 시도해 주세요.", "warn");
      }
    } catch {
      if (original === revision) notify("업데이트 요청을 처리하지 못했어요. 다시 시도해 주세요.", "warn");
    } finally {
      actionPending = false;
      renderInApp();
    }
  }

  async function openDesktop() {
    actionPending = true;
    if (ui) ui.primary.disabled = true;
    try {
      const result = await bridge.checkNow();
      if (result === false || result?.ok === false) throw new Error();
    } catch {
      notify("업데이트를 확인하지 못했어요. 앱에서 다시 시도해 주세요.", "warn");
    } finally {
      actionPending = false;
      if (ui) ui.primary.disabled = false;
    }
  }

  function report(result, manual) {
    const version = updateVersion(result);
    const status = result?.status;
    if (status === "available" && version && !inApp) {
      if (manual || version !== dismissedVersion) {
        render(version, "문결 새 버전", `${version} 버전을 사용할 수 있어요.`, "업데이트 확인", openDesktop);
      }
      return;
    }
    if (inApp && version && ["available", "downloaded", "blocked"].includes(status)) {
      if (manual) dismissedVersion = undefined;
      if (!manual && ui && updateVersion(state) === version && ["error", "cancelled", "blocked"].includes(state.status)
          && status === "available") return;
      state = result;
      renderInApp();
      // Folane처럼: 맥은 새 판을 찾으면 바로 뒤에서 받아 두고, 다 받으면 ‘다시 켜서 업데이트’를 띄운다
      if (mac && status === "available" && version !== dismissedVersion) setTimeout(() => inAppAction("start", version), 0);
      return;
    }
    if (status === "current" || status === "unconfigured") {
      state = {};
      hideBanner();
    }
    if (!manual) return;
    if (status === "current") {
      const current = typeof result.current === "string" ? ` (${result.current})` : "";
      notify(`최신 버전을 사용 중이에요${current}.`);
    } else if (status === "unconfigured") {
      notify("업데이트 배포 정보를 찾지 못했어요.", "warn");
    } else {
      notify("새 버전을 확인하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.", "warn");
    }
  }

  const supported = Boolean(bridge?.check && (inApp
    ? bridge.start && bridge.cancel && bridge.install
    : bridge.checkNow));

  function check(manual = false) {
    if (!inApp && manual && bridge?.checkNow) return bridge.checkNow();
    if (!supported) {
      if (inApp && manual) notify("이 설치판에서 앱 안 업데이트를 시작하지 못했어요.", "warn");
      return Promise.resolve();
    }
    if (inApp && (actionPending || active.has(state.status))) return Promise.resolve();
    manualRequested ||= Boolean(manual);
    if (pending) return pending;
    lastCheckAt = Date.now();
    const original = revision;
    pending = Promise.resolve()
      .then(() => inApp ? bridge.check(manualRequested) : bridge.check())
      .catch(() => ({ status: "unavailable" }))
      .then((result) => {
        if (!inApp || original === revision) report(result, manualRequested);
        return result;
      })
      .finally(() => {
        pending = undefined;
        manualRequested = false;
      });
    return pending;
  }

  window.MGUpdate = { check };
  if (android) window.addEventListener("mg:update-state", ({ detail }) => onState(detail));
  if (mac) bridge?.onState?.(onState);
  if (!supported) return;
  Promise.resolve()
    .then(() => host.info?.())
    .then((info) => {
      if (info?.shot) return;
      setTimeout(() => {
        if (lastCheckAt === undefined) check();
      }, 2500);
      setInterval(() => check(), 6 * hour);
      window.addEventListener("focus", () => {
        if (lastCheckAt !== undefined && Date.now() - lastCheckAt >= hour) check();
      });
    })
    .catch(() => {});
})();

