(() => {
  "use strict";
  const MG = window.MG;
  const normalize = value => String(value).normalize("NFKC").toLowerCase()
    .replaceAll("코펍", "kopub").replaceAll("프리텐다드", "pretendard");
  const unquote = value => String(value).replace(/^['"]|['"]$/g, "");
  const familyKey = value => normalize(unquote(value));
  const categories = new Map([["all","모든 글꼴"],["current","현재 글꼴"],["recent","최근 사용"],["recommended","추천"],["local","설치된 글꼴"]]);
  const panel = document.createElement("div");
  const nativePopover = typeof panel.showPopover === "function";
  if (nativePopover) panel.setAttribute("popover", "manual");
  else panel.hidden = true;
  panel.dataset.fontDropdown = "";
  panel.className = "font-dropdown";
  panel.innerHTML = `<div class="font-picker-categories" aria-label="글꼴 분류"></div>
    <div class="font-picker-results" id="font-picker-results" role="listbox" aria-label="글꼴 목록"></div>
    <div class="font-picker-weights" aria-label="글꼴 굵기"></div>`;
  document.body.append(panel);
  const groups = panel.firstElementChild;
  const results = panel.querySelector(".font-picker-results");
  const weights = panel.querySelector(".font-picker-weights");
  let session = null;

  function catalog(select) {
    const entries = new Map();
    const options = [...select.options];
    // 2.6.30: KoPub은 묶음 이름(KoPub 바탕) 대신 굵기마다 한 글꼴(KoPubWorld바탕체 Light·Medium·Bold)로 보인다
    if (window.MGFonts?.weightsFor("Pretendard").length) options.push(new Option("Pretendard", '"Pretendard"'));
    const grouped = /^KoPub(World)?\s*(바탕|돋움|Batang|Dotum)체?$/i;
    for (const option of options) {
      if (!option.value) continue;
      if (grouped.test(unquote(option.value)) && option.value !== select.value) continue;
      const id = familyKey(option.value);
      const group = option.parentElement?.label || "";
      const flags = [group === "최근 쓴 글꼴" ? "recent" : group === "추천" ? "recommended" : "local"];
      if (option.value === select.value) flags.push("current");
      if (entries.has(id)) { for (const flag of flags) entries.get(id).groups.add(flag); continue; }
      const family = unquote(option.value);
      const variants = window.MGFonts?.weightsFor(family) || [];
      const label = option.textContent.trim();
      entries.set(id, { id, value:option.value, label, variants, groups:new Set(flags),
        search:normalize([family, label, ...variants.map(variant => `${variant.label} ${variant.family}`)].join(" ")) });
    }
    return [...entries.values()];
  }

  function place() {
    if (!session) return;
    const rect = session.host.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop || 0;
    const left = viewport?.offsetLeft || 0;
    const viewportWidth = Math.min(viewport?.width ?? innerWidth, document.documentElement.clientWidth);
    const bottom = top + (viewport?.height ?? innerHeight);
    if (!rect.width || !rect.height || rect.bottom < top || rect.top > bottom) { close(); return; }
    const width = Math.min(465, Math.max(0, viewportWidth - 16));
    const below = bottom - rect.bottom - 12;
    const above = rect.top - top - 12;
    const flip = below < 230 && above > below;
    panel.style.width = `${width}px`;
    panel.style.maxHeight = `${Math.max(0, Math.min(420, flip ? above : below))}px`;
    panel.style.left = `${Math.max(left + 8, Math.min(rect.left, left + viewportWidth - width - 8))}px`;
    panel.style.top = flip ? "auto" : `${rect.bottom + 4}px`;
    panel.style.bottom = flip ? `${innerHeight - rect.top + 4}px` : "auto";
  }

  function close() {
    if (!session) return;
    const {query} = session;
    session = null;
    if (nativePopover) panel.hidePopover();
    else { panel.hidden = true; delete panel.dataset.open; }
    query.setAttribute("aria-expanded", "false");
    query.removeAttribute("aria-activedescendant");
    refresh();
  }

  function apply(entry, variant = null) {
    if (!session || !entry) return;
    const turn = session.turn;
    close();
    if (turn === MG.doc.turn) MG.applyFontChoice(entry.value, variant);
  }

  function select(index, scroll = false) {
    if (!session) return;
    const rows = [...results.querySelectorAll("[role=option]")];
    session.index = index;
    for (const [i, row] of rows.entries()) row.setAttribute("aria-selected", String(i === index));
    if (rows[index]) {
      session.query.setAttribute("aria-activedescendant", rows[index].id);
      if (scroll) rows[index].scrollIntoView({block:"nearest"});
    } else session.query.removeAttribute("aria-activedescendant");
    const entry = session.visible[index];
    weights.replaceChildren();
    weights.hidden = !entry?.variants.length;
    if (weights.hidden) return;
    const heading = document.createElement("span");
    heading.className = "font-picker-weight-heading";
    heading.textContent = "굵기";
    weights.append(heading);
    for (const variant of [null, ...entry.variants]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pill";
      button.textContent = variant?.label || "굵기 유지";
      if (variant) button.setAttribute("aria-pressed", String(entry.id === session.current.id && variant.weight === session.current.weight));
      if (variant) { button.style.fontFamily = `"${variant.family.replace(/["\\]/g, "")}"`; button.style.fontWeight = variant.weight; }
      button.onclick = () => apply(entry, variant);
      weights.append(button);
    }
  }

  function render() {
    if (!session) return;
    const {query, group, filtered, source} = session;
    const terms = filtered ? normalize(query.value.trim()).split(/\s+/).filter(Boolean) : [];
    session.visible = catalog(source).filter(entry => (group === "all" || entry.groups.has(group)) && terms.every(term => entry.search.includes(term)));
    for (const button of groups.children) button.setAttribute("aria-pressed", String(button.dataset.group === group));
    results.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (const [i, entry] of session.visible.entries()) {
      const row = document.createElement("button");
      row.id = `font-match-${i}`;
      row.className = "font-picker-row";
      row.type = "button";
      row.setAttribute("role", "option");
      row.tabIndex = -1;
      row.style.fontFamily = entry.value;
      row.textContent = entry.label;
      row.onclick = () => {
        const variant = preferredWeight(entry);
        if (variant || !entry.variants.length) apply(entry, variant);
        else select(i);
      };
      row.onmousemove = (e) => { if ((e.movementX || e.movementY) && session && session.index !== i) select(i); }; // 목록이 커서 밑에 열릴 때 생기는 가짜 이벤트로는 강조를 옮기지 않는다
      row.ondblclick = () => apply(entry, preferredWeight(entry));
      fragment.append(row);
    }
    if (!session.visible.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "이 조건에 맞는 글꼴이 없습니다.";
      fragment.append(empty);
    }
    results.append(fragment);
    const current = session.visible.findIndex(entry => entry.id === familyKey(source.value));
    select(current >= 0 ? current : session.visible.length ? 0 : -1, !filtered);
  }

  function preferredWeight(entry) {
    if (!session?.filtered) return null;
    const text = normalize(session.query.value).replace(/\s+/g, "");
    const named = [...entry.variants].sort((left, right) => right.label.length - left.label.length);
    return named.find(variant => text.endsWith(normalize(variant.label).replace(/\s+/g, ""))) || null;
  }

  for (const [id, label] of categories) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.group = id;
    button.textContent = label;
    button.onclick = () => { session.group = id; render(); };
    groups.append(button);
  }
  panel.addEventListener("pointerdown", event => { if (event.target.closest("button")) event.preventDefault(); });

  function open(host) {
    if (session?.host === host) return;
    close();
    MG.rememberRange();
    const source = document.getElementById(host.dataset.fontPicker);
    const query = host.querySelector("input");
    if (!source || !query) return;
    const range = window.MGNotes?.selection()?.range || MG.activeRange() || MG.ui.lastRange;
    const at = range?.startContainer;
    const element = at?.nodeType === Node.ELEMENT_NODE ? at : at?.parentElement;
    const current = {id:familyKey(source.value), weight:MG.pendingFont?.(range)?.weight ?? (element ? Number(getComputedStyle(element).fontWeight) : null)};
    session = {host,source,query,current,group:"all",visible:[],index:-1,filtered:false,turn:MG.doc.turn};
    query.setAttribute("aria-expanded", "true");
    if (nativePopover) panel.showPopover();
    else { panel.hidden = false; panel.dataset.open = ""; }
    place();
    render();
  }

  function bind(host) {
    if (host.firstElementChild) return;
    host.innerHTML = `<input class="font-picker-query" type="text" role="combobox" aria-label="글꼴 이름 검색" aria-autocomplete="list" aria-expanded="false" aria-controls="font-picker-results" autocomplete="off" spellcheck="false" placeholder="글꼴">
      <button type="button" aria-label="글꼴 목록" aria-haspopup="listbox"></button>`;
    const query = host.querySelector("input");
    const toggle = host.querySelector("button");
    query.addEventListener("focus", () => { open(host); query.select(); });
    query.addEventListener("click", () => open(host));
    query.addEventListener("input", event => {
      if (event.isComposing) return;
      open(host);
      if (!session) return;
      session.filtered = true;
      session.group = "all";
      render();
    });
    query.addEventListener("compositionend", () => query.dispatchEvent(new Event("input")));
    query.addEventListener("keydown", event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (!["ArrowUp","ArrowDown","Enter","Escape"].includes(event.key)) return;
      if (!session && ["Enter","Escape"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Escape") { event.stopPropagation(); close(); return; }
      open(host);
      if (!session) return;
      const { index, visible } = session;
      if (event.key === "Enter") { apply(visible[index], visible[index] && preferredWeight(visible[index])); return; }
      const next = index + (event.key === "ArrowDown" ? 1 : -1);
      if (visible.length) select(Math.max(0, Math.min(visible.length - 1, next)), true);
    });
    toggle.onpointerdown = event => event.preventDefault();
    toggle.onclick = () => {
      if (session?.host === host) { close(); return; }
      open(host);
      if (MG.host.platform !== "android") query.focus({preventScroll:true});
    };
  }

  function refresh() {
    for (const host of document.querySelectorAll("[data-font-picker]")) {
      bind(host);
      if (session?.host === host) continue;
      const option = document.getElementById(host.dataset.fontPicker)?.selectedOptions[0];
      const name = option?.textContent || "";
      const alias = window.MGFonts?.aliases?.()[familyKey(option?.value || "")];
      host.querySelector("input").value = name;
      host.title = alias ? name + " · 이 Mac에서는 " + alias + "로 표시" : name;
    }
  }

  document.addEventListener("pointerdown", event => {
    if (event.target.closest("[data-font-picker]")) MG.rememberRange();
    if (!event.target.closest("[data-font-picker],[data-font-dropdown]")) close();
  }, true);
  document.addEventListener("focusin", event => {
    if (!event.target.closest("[data-font-picker],[data-font-dropdown]")) close();
  });
  panel.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !session) return;
    event.preventDefault();
    event.stopPropagation();
    const {query} = session;
    query.focus({preventScroll:true});
    close();
  });
  window.addEventListener("resize", place);
  window.visualViewport?.addEventListener("resize", place);
  window.visualViewport?.addEventListener("scroll", place);
  document.addEventListener("scroll", event => { if (!panel.contains(event.target)) place(); }, true);
  document.addEventListener("mg:font-weights", render);
  document.addEventListener("mg:ready", refresh, {once:true});
  window.MGFontPicker = {refresh};
})();
