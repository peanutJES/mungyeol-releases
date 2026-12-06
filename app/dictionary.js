(() => {
  "use strict";
  const mg = window.MG;
  const host = mg?.host.dictionary;
  if (!mg || !host) return;
  const SOURCE = "https://krdict.korean.go.kr/kor/openApi/openApiInfo";
  let revision = 0;
  let configured = false;
  let loading = false;
  const panel = document.createElement("aside");
  panel.className = "dictionary-panel";
  panel.id = "dictionary-panel";
  panel.setAttribute("aria-label", "한국어기초사전");
  panel.hidden = true;
  panel.innerHTML = `<header class="dictionary-head"><div><h2>한국어 사전</h2><small>국립국어원 한국어기초사전</small></div><button type="button" class="dictionary-icon" data-dictionary="close" aria-label="사전 닫기">${mg.icon("close")}</button></header><form class="dictionary-search"><input type="search" name="word" maxlength="80" aria-label="찾을 낱말" placeholder="찾을 낱말" autocomplete="off" spellcheck="false"><button type="submit" class="btn">찾기</button></form><p class="dictionary-status" role="status" aria-live="polite"></p><div class="dictionary-results"></div><footer class="dictionary-foot"><button type="button" class="link-button" data-dictionary="settings">인증키 설정</button><button type="button" class="link-button" data-dictionary="source">사전 출처·이용 안내</button></footer>`;
  document.body.append(panel);
  const form = panel.querySelector("form");
  const input = form.elements.word;
  const status = panel.querySelector(".dictionary-status");
  const results = panel.querySelector(".dictionary-results");

  function selectedWord() {
    const range = window.MGNotes?.selection()?.range || mg.activeRange() || mg.ui.lastRange;
    if (!range) return "";
    if (!range.collapsed) return range.toString().trim();
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return "";
    let start = range.startOffset;
    let end = start;
    while (start > 0 && /[\p{L}\p{N}]/u.test(node.textContent[start - 1])) start--;
    while (end < node.textContent.length && /[\p{L}\p{N}]/u.test(node.textContent[end])) end++;
    return node.textContent.slice(start, end);
  }

  function close() {
    revision++;
    loading = false;
    panel.hidden = true;
    if (panel.contains(document.activeElement)) document.activeElement.blur();
  }

  function resultMessage(text, error = false) {
    status.textContent = text;
    status.classList.toggle("error", error);
  }

  async function search() {
    if (loading) return;
    const word = input.value.trim();
    if (!word || Array.from(word).length > 80) { resultMessage("찾을 낱말을 1~80자로 입력해 주세요.", true); input.focus(); return; }
    if (!configured) { resultMessage("인증키 설정에서 한국어기초사전 인증키를 등록해 주세요.", true); return; }
    const turn = ++revision;
    loading = true;
    form.querySelector("button").disabled = true;
    results.replaceChildren();
    resultMessage("뜻을 찾고 있습니다.");
    try {
      const result = await host.search(word);
      if (turn !== revision || panel.hidden) return;
      if (!result?.ok) { resultMessage(result?.error || "사전 검색을 완료하지 못했습니다.", true); return; }
      const items = Array.isArray(result.items) ? result.items : [];
      resultMessage(items.length ? `${Number(result.total) || items.length}개 중 ${items.length}개를 표시합니다.` : `‘${word}’의 검색 결과가 없습니다. 기본형이나 다른 낱말로 찾아보세요.`);
      for (const item of items) {
        const article = document.createElement("article");
        const title = document.createElement("h3");
        title.textContent = item.word;
        if (item.homonym && item.homonym !== "0") {
          const number = document.createElement("sup"); number.textContent = item.homonym; title.append(number);
        }
        const pos = document.createElement("p"); pos.className = "dictionary-pos"; pos.textContent = item.pos || "품사 정보 없음";
        const senses = document.createElement("ol");
        for (const sense of item.senses || []) {
          const definition = document.createElement("li");
          const order = Number(sense.order);
          if (Number.isInteger(order) && order > 0) definition.value = order;
          definition.textContent = sense.definition;
          senses.append(definition);
        }
        const source = document.createElement("button");
        source.type = "button"; source.className = "link-button"; source.textContent = "사전 원문 보기";
        source.addEventListener("click", async () => {
          try { const opened = await host.openEntry(String(item.code)); if (opened?.ok === false) mg.toast(opened.error || "원문을 열지 못했습니다.", "warn"); }
          catch { mg.toast("원문을 열지 못했습니다.", "warn"); }
        });
        article.append(title, pos, senses, source); results.append(article);
      }
    } catch { if (turn === revision) resultMessage("사전에 연결하지 못했습니다. 다시 검색해 주세요.", true); }
    finally { if (turn === revision) { loading = false; form.querySelector("button").disabled = false; } }
  }

  async function open(word) {
    mg.rememberRange();
    window.MGMobile?.closeTools();
    const query = typeof word === "string" ? word.trim() : selectedWord();
    const turn = ++revision;
    panel.hidden = false;
    loading = false;
    form.querySelector("button").disabled = false;
    input.value = query;
    results.replaceChildren();
    resultMessage("검색할 낱말을 입력해 주세요.");
    try {
      const state = await host.status();
      if (turn !== revision || panel.hidden) return;
      configured = Boolean(state?.configured);
      if (!configured) resultMessage(state?.error || "인증키 설정에서 한국어기초사전 인증키를 등록해 주세요.");
      else if (query) await search();
    } catch { if (turn === revision) resultMessage("사전 설정을 읽지 못했습니다.", true); }
    if (!panel.hidden && !query) input.focus();
  }

  async function settings() {
    const turn = revision;
    let state;
    try { state = await host.status(); } catch { state = { configured: false }; }
    if (turn !== revision || panel.hidden) return;
    configured = Boolean(state.configured);
    let keyInput;
    const alive = () => keyInput?.isConnected && keyInput.closest("dialog")?.open;
    mg.openSheet({
      cls: "dictionary-settings",
      html: `<div class="sheet-body"><h2>한국어기초사전 연결</h2><p>국립국어원에서 발급받은 인증키로 낱말과 뜻을 찾습니다. 검색한 낱말과 인증키를 한국어기초사전으로 전송합니다.</p><label class="field"><span>${configured ? "새 인증키" : "인증키"}</span><input class="input" name="dictionary-key" type="password" maxlength="32" autocomplete="off" spellcheck="false" placeholder="32자리 인증키"></label><p class="hint">인증키는 이 브라우저에만 보관합니다.</p><div class="dictionary-key-actions">${typeof host.importKey === "function" ? '<button type="button" class="btn" data-key-import>.md 파일에서 가져오기</button>' : ""}${configured ? '<button type="button" class="btn" data-key-clear>이 기기에서 삭제</button>' : ""}<button type="button" class="link-button" data-key-help>인증키 발급 안내</button></div></div><div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>닫기</button><button type="submit" class="btn primary">저장</button></div>`,
      onOpen: (sheet) => {
        keyInput = sheet.elements["dictionary-key"];
        sheet.querySelector("[data-key-help]").onclick = () => mg.host.openExternal(SOURCE);
        sheet.querySelector("[data-key-import]")?.addEventListener("click", async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            const imported = await host.importKey();
            if (!alive()) return;
            if (imported?.cancelled) return;
            if (!imported?.ok) throw Error(imported?.error || "인증키를 가져오지 못했습니다.");
            configured = true; await mg.closeSheet(); resultMessage("인증키를 가져왔습니다. 낱말을 검색해 주세요.");
          } catch (error) { mg.sheetError(error.message); }
          finally { if (button.isConnected) button.disabled = false; }
        });
        sheet.querySelector("[data-key-clear]")?.addEventListener("click", async () => {
          try { const cleared = await host.clearKey(); if (!alive()) return; if (!cleared?.ok) throw Error(cleared?.error || "인증키를 삭제하지 못했습니다."); configured = false; await mg.closeSheet(); resultMessage("인증키를 삭제했습니다."); }
          catch (error) { mg.sheetError(error.message); }
        });
      },
      onSubmit: async (data) => {
        const value = String(data.get("dictionary-key") || "").trim();
        keyInput.value = "";
        const saved = await host.saveKey(value);
        if (!alive()) return true;
        if (!saved?.ok) throw Error(saved?.error || "인증키를 저장하지 못했습니다.");
        configured = true; resultMessage("인증키를 저장했습니다. 낱말을 검색해 주세요.");
      },
    });
  }

  form.addEventListener("submit", (event) => { event.preventDefault(); search(); });
  panel.querySelector('[data-dictionary="close"]').onclick = close;
  panel.querySelector('[data-dictionary="settings"]').onclick = settings;
  panel.querySelector('[data-dictionary="source"]').onclick = () => mg.host.openExternal(SOURCE);
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === "KeyD") { event.preventDefault(); open(); }
    else if (event.key === "Escape" && !panel.hidden && !document.querySelector("dialog[open]")) { close(); event.preventDefault(); }
  });
  document.addEventListener("mg:ready", () => {
    const ribbon = window.MGRibbon;
    const tools = ribbon?.TABS.tools?.tools;
    if (tools && !tools.some(tool => tool?.id === "dictionary")) {
      tools.push({ id: "dictionary", label: "한국어 사전", icon: "summary", run: () => open() });
      if (ribbon.tab === "tools") ribbon.render();
    }
  });
  window.MGDictionary = { open, close, selectedWord, get isOpen() { return !panel.hidden; } };
})();
