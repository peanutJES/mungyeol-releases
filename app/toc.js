"use strict";
(() => {
  const MG = window.MG;
  if (!MG) return;
  const { editor, doc, esc } = MG;
  const ROOT = ".doc-style-toc[data-toc]";
  const DEFAULTS = { outline: true, styles: true, numbered: false, depth: 3, dots: true, pageNumbers: true, links: true, title: "차례" };
  let running = false;

  function optionsOf(raw) {
    let value = raw;
    try { if (typeof value === "string") value = JSON.parse(value); } catch { value = null; }
    value = value && typeof value === "object" ? value : {};
    const result = { ...DEFAULTS };
    for (const key of ["outline", "styles", "numbered", "dots", "pageNumbers", "links"]) if (typeof value[key] === "boolean") result[key] = value[key];
    result.depth = Math.max(1, Math.min(10, Number.parseInt(value.depth, 10) || DEFAULTS.depth));
    if (typeof value.title === "string") result.title = value.title.trim().slice(0, 160);
    return result;
  }

  function headingText(block) {
    const copy = block.cloneNode(true);
    copy.querySelectorAll(".inline-note,.mg-temp").forEach(node => node.remove());
    return copy.textContent.replace(/[\s\u200b]+/g, " ").trim();
  }

  function numberedLevel(text) {
    if (/^(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]+|[IVXLCDM]+)[.．\s]/.test(text) || /^제\s*\d+\s*[장편부]\s/.test(text)) return 1;
    if (/^\d+(?:\.\d+)+[.．\s]/.test(text)) return Math.min(10, text.match(/^\d+(?:\.\d+)+/)[0].split(".").length);
    if (/^\d+[.．]\s*\S/.test(text)) return 1;
    if (/^\d+\)\s*\S/.test(text)) return 2;
    if (/^(?:\(\d+\)|[가-하][.)]|[①-⑳])\s*\S/.test(text)) return 3;
    return 0;
  }

  function isBoldHeading(block, text) {
    if (text.length > 160 || block.querySelector("br,table,img,.mg-chart,.mg-shape")) return false;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let total = 0, bold = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest(".inline-note,.mg-temp")) continue;
      const length = node.data.replace(/\s/g, "").length;
      total += length;
      if (Number.parseInt(getComputedStyle(node.parentElement).fontWeight, 10) >= 600) bold += length;
    }
    return total > 0 && bold / total >= 0.85;
  }

  function collect(rawOptions) {
    const options = optionsOf(rawOptions), result = [];
    for (const block of editor.querySelectorAll("p,h1,h2,h3,h4,h5,h6")) {
      if (block.closest("table,.doc-style-toc,.mg-endnotes,.mg-temp,.fn-text") || block.matches(".doc-style-toc-title,.doc-subtitle")) continue;
      const text = headingText(block);
      if (!text) continue;
      const outline = Number(block.dataset.tocOutline), named = Number(block.dataset.tocStyle);
      const tagLevel = /^H[1-6]$/.test(block.tagName) ? Math.max(1, Number(block.tagName[1]) - 1) : 0;
      const styleId = block.dataset.style?.match(/^h([1-9]|10)$/);
      let level = 0, source = "";
      if (outline >= 1 && outline <= 10) {
        if (options.outline) { level = outline; source = "outline"; }
      } else if (options.styles && (named >= 1 && named <= 10 || tagLevel || styleId)) {
        level = named || Number(styleId?.[1]) || tagLevel; source = "style";
      }
      if (!level && options.numbered) {
        const candidate = numberedLevel(text);
        if (candidate && isBoldHeading(block, text)) { level = candidate; source = "numbered"; }
      }
      if (level && level <= options.depth) result.push({ block, text, level, source });
    }
    return result;
  }

  function pageOf(block) {
    const range = document.createRange(); range.selectNodeContents(block);
    const rect = [...range.getClientRects()].find(item => item.width > 0 && item.height > 0) || block.getBoundingClientRect();
    return MG.pageAtPoint(rect.left + 1, rect.top + 1);
  }

  function pageLabel(page) {
    const number = page + (Number(doc.settings.numberStart) || 1) - 1;
    return MG.numberText(number, doc.settings.numberShape || "DIGIT");
  }

  function existing() {
    const range = MG.activeRange() || MG.ui.lastRange;
    const element = range && (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement);
    return element?.closest(ROOT) || editor.querySelector(ROOT) || editor.querySelector(".doc-style-toc-title");
  }

  function makeBlock(entries, options) {
    const wrapper = document.createElement("div");
    wrapper.className = "doc-style-toc"; wrapper.dataset.toc = JSON.stringify(options); wrapper.contentEditable = "false";
    if (options.title) {
      const title = document.createElement("h2"); title.className = "doc-style-toc-title"; title.textContent = options.title; wrapper.append(title);
    }
    for (const entry of entries) {
      if (!/^bookmark-[\w-]+$/.test(entry.block.id) || editor.querySelectorAll(`#${CSS.escape(entry.block.id)}`).length > 1) entry.block.id = `bookmark-mgtoc-${crypto.randomUUID()}`;
      const row = document.createElement("p"); row.className = `doc-style-toc-${entry.level}`;
      row.dataset.tocEntry = entry.block.id;
      row.style.cssText = `margin-left:${(entry.level - 1) * 12}pt;margin-top:0pt;margin-bottom:2pt;text-indent:0pt;line-height:1.6`;
      const text = document.createElement("span"); text.className = "doc-style-toc-text"; text.textContent = entry.text;
      const dots = document.createElement("span"); dots.className = options.dots && options.pageNumbers ? "doc-style-toc-dots" : "doc-style-toc-gap"; dots.textContent = "\t";
      const number = document.createElement("span"); number.className = "doc-style-toc-page"; number.textContent = pageLabel(pageOf(entry.block));
      const target = options.links ? document.createElement("a") : row;
      if (options.links) { target.href = `#${entry.block.id}`; target.className = "doc-style-toc-link"; row.append(target); }
      target.append(text);
      if (options.pageNumbers) target.append(dots, number);
      wrapper.append(row);
    }
    return wrapper;
  }

  const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  async function build(rawOptions, { old = null, position = "cursor", range = null } = {}) {
    if (doc.settings.readOnly) { MG.toast("읽기 전용 문서예요.", "warn"); return null; }
    if (running) return null;
    const options = optionsOf(rawOptions), entries = collect(options);
    if (!entries.length) throw Error("수집할 제목이 없어요. 개요·제목 스타일·번호 붙은 굵은 제목과 수집 수준을 확인해 주세요.");
    running = true;
    const turn = doc.turn, before = MG.docHTML();
    MG.record();
    clearTimeout(MG.history.timer);
    try {
      const wrapper = makeBlock(entries, options);
      if (old?.isConnected && editor.contains(old)) {
        if (!old.matches(ROOT)) {
          let sibling = old.nextElementSibling;
          while (sibling && /^doc-style-toc-[123]$/.test(sibling.className)) { const next = sibling.nextElementSibling; sibling.remove(); sibling = next; }
        }
        old.replaceWith(wrapper);
      } else {
        let anchor = position === "start" ? editor.firstChild : null;
        if (position === "cursor" && range && editor.contains(range.startContainer)) {
          anchor = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
          if (anchor === editor) anchor = editor.childNodes[range.startOffset] || null;
          else while (anchor?.parentNode !== editor) anchor = anchor.parentNode;
        }
        editor.insertBefore(wrapper, anchor);
        if (!wrapper.nextSibling) { const paragraph = document.createElement("p"); paragraph.append(document.createElement("br")); wrapper.after(paragraph); }
      }
      let previous = "", converged = false;
      for (let pass = 0; pass < 8; pass++) {
        MG.refreshDocument(); await frames();
        window.MGNotes?.layout(); await frames();
        if (doc.turn !== turn) throw Error("문서가 바뀌어 차례 만들기를 중단했어요.");
        const labels = entries.map(entry => pageLabel(pageOf(entry.block))), signature = labels.join("|");
        wrapper.querySelectorAll(".doc-style-toc-page").forEach((node, index) => { if (node.textContent !== labels[index]) node.textContent = labels[index]; });
        if (signature === previous) { converged = true; break; }
        previous = signature;
      }
      if (!converged) throw Error("쪽 배치가 아직 안정되지 않았어요. 글꼴과 개체가 표시된 뒤 차례를 다시 만들어 주세요.");
      if (!document.getElementById("sheet").open) editor.focus({ preventScroll: true });
      const caret = document.createRange(); caret.setStartAfter(wrapper); caret.collapse(true); MG.selectRange(caret);
      MG.commit(); MG.toast(`${entries.length}개 제목으로 차례를 ${old ? "새로 고쳤어요" : "만들었어요"}.`);
      return wrapper;
    } catch (error) {
      if (doc.turn === turn) { editor.innerHTML = before; MG.refreshDocument(); }
      throw error;
    } finally { running = false; }
  }

  function formOptions(data) {
    return Object.fromEntries(Object.keys(DEFAULTS).map(key => [key, key === "title" || key === "depth" ? data.get(key) : data.has(key)]));
  }

  function openDialog() {
    if (doc.settings.readOnly) { MG.toast("읽기 전용 문서예요.", "warn"); return; }
    MG.rememberRange();
    const current = MG.activeRange() || MG.ui.lastRange, range = current?.cloneRange(), old = existing();
    const numbered = collect({ ...DEFAULTS, outline: false, styles: false, numbered: true });
    const options = optionsOf(old?.dataset.toc || { ...DEFAULTS, numbered: !collect(DEFAULTS).length && numbered.length > 0 });
    const checked = key => options[key] ? " checked" : "";
    MG.openSheet({ wide: true, cls: "toc-sheet", html: `
      <div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${MG.icon("toc")}</div><h2>차례 만들기</h2></div>
      <label class="field"><span>차례 제목</span><input class="input" name="title" maxlength="160" value="${esc(options.title)}"></label>
      <fieldset class="toc-sources"><legend>제목 수집 방법</legend>
        <label><input type="checkbox" name="outline"${checked("outline")}>개요 수준이 지정된 문단</label>
        <label><input type="checkbox" name="styles"${checked("styles")}>제목·소제목 스타일</label>
        <label><input type="checkbox" name="numbered"${checked("numbered")}>번호가 붙은 짧은 굵은 제목</label>
      </fieldset>
      <div class="toc-options"><label class="field"><span>수집 수준</span><select class="select" name="depth">${Array.from({length:10}, (_, i) => `<option value="${i + 1}"${i + 1 === options.depth ? " selected" : ""}>${i + 1}수준까지</option>`).join("")}</select></label>
      <label class="field"><span>넣을 위치</span><select class="select" name="position"><option value="cursor">현재 문단 앞</option><option value="start">문서 처음</option><option value="end">문서 끝</option></select></label></div>
      ${old ? '<label class="toc-check"><input type="checkbox" name="replace" checked>기존 차례를 이 설정으로 갱신</label>' : ""}
      <div class="toc-display"><label><input type="checkbox" name="pageNumbers"${checked("pageNumbers")}>쪽 번호</label><label><input type="checkbox" name="dots"${checked("dots")}>점선</label><label><input type="checkbox" name="links"${checked("links")}>문서 안 제목으로 이동</label></div>
      <p class="toc-help">본문을 고친 뒤 ‘차례 새로 고침’으로 제목과 쪽 번호를 갱신할 수 있어요.</p>
      <div class="toc-preview" data-toc-preview aria-live="polite"></div></div>
      <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${old ? "적용" : "만들기"}</button></div>`,
      onOpen(form) {
        const preview = () => {
          const options = formOptions(new FormData(form)), entries = collect(options), list = form.querySelector("[data-toc-preview]");
          list.innerHTML = `<strong>${entries.length}개 제목</strong>${entries.slice(0, 40).map(entry => `<div style="padding-left:${(entry.level - 1) * 12}px"><small>${entry.level}수준</small>${esc(entry.text)}</div>`).join("")}${entries.length > 40 ? '<p>나머지 제목도 함께 수집해요.</p>' : ""}${entries.length ? "" : '<p>수집 방법이나 수준을 바꿔 주세요.</p>'}`;
          form.querySelector('[type="submit"]').disabled = entries.length === 0;
          if (old) form.elements.position.disabled = form.elements.replace.checked;
        };
        form.addEventListener("change", preview); preview();
      },
      onSubmit: async data => {
        const result = await build(formOptions(data), { old: data.has("replace") ? old : null, position: data.get("position"), range });
        if (result) {
          await MG.closeSheet(); editor.focus({ preventScroll: true });
          const caret = document.createRange(); caret.setStartAfter(result); caret.collapse(true); MG.selectRange(caret);
        }
        return true;
      },
    });
  }

  async function refresh() {
    const old = existing();
    if (!old) { MG.toast("먼저 차례를 만들어 주세요.", "warn"); return null; }
    return build(optionsOf(old.dataset.toc), { old });
  }

  function hydrate() { editor.querySelectorAll(ROOT).forEach(element => { element.contentEditable = "false"; }); }
  new MutationObserver(records => { if (records.some(record => record.addedNodes.length)) hydrate(); }).observe(editor, { childList: true, subtree: true });
  document.addEventListener("mg:ready", hydrate);
  editor.addEventListener("click", event => {
    const link = event.target.closest(".doc-style-toc a[href^='#bookmark-']");
    if (!link) return;
    event.preventDefault(); event.stopPropagation();
    const target = editor.querySelector(`#${CSS.escape(link.getAttribute("href").slice(1))}`);
    if (!target) { MG.toast("제목이 바뀌었어요. 차례를 새로 고쳐 주세요.", "warn"); return; }
    editor.focus({ preventScroll: true });
    const range = document.createRange(); range.selectNodeContents(target); range.collapse(true); MG.selectRange(range);
    target.scrollIntoView({ block: "start", behavior: "smooth" });
  }, true);
  window.MGToc = { open: openDialog, refresh, build, collect, pageOf, optionsOf, hydrate };
})();
