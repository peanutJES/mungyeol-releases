// 한글식 오른쪽 클릭 메뉴와 '서식 맞춰 붙이기'(Ctrl+Shift+V)
// - 메뉴: 붙이기·문자표·인쇄·글자 모양·문단 모양·스타일·글머리표 및 문단 번호·하이퍼링크·새 메모·채우기▸·교정 부호 넣기▸·
//   개인 정보 보호▸·번역▸·변경 추적▸·단어 뜻 알아보기. 고른 글·표·그림/도형/차트·틀린 낱말·링크 위에서는 그 자리에 맞는 항목을 위에 더한다.
// - 하위 메뉴는 마우스를 올리거나 →로 연다. ↑↓ 옮기기, Enter 실행, Esc 닫기, 괄호 속 글자(P 등)로 바로 실행.
// - 서식 맞춰 붙이기: 클립보드의 글만 가져와 커서 자리의 글자·문단 모양을 그대로 따른다(줄 바꿈은 문단, 엑셀처럼 칸이 맞는 표는 기본 모양 표).
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, icon, esc } = MG;
  const R = () => window.MGRibbon;
  const tool = (tab, id) => R()?.TABS?.[tab]?.tools?.find((t) => t && t !== "|" && t.id === id) || null;

  // ---------------------------------------------------------------- 붙이기(원본 서식 / 서식 맞춤)와 붙이기 옵션
  // 모든 붙이기(Ctrl+V·Ctrl+Shift+V·도구 줄·오른쪽 클릭)는 여기로 모인다. 붙인 자리를 표지로 기억해 두었다가,
  // 끝에 뜨는 '붙이기 옵션' 단추로 원본 서식 유지 ↔ 서식 맞춤(글자만)을 바꿔 다시 붙인다(되돌리기 한 번에 한 단계).
  function gridOf(text) {
    const rows = text.split("\n");
    if (rows.length < 2 || !rows.every((r) => r.includes("\t"))) return null;
    const cells = rows.map((r) => r.split("\t"));
    const n = cells[0].length;
    return n >= 2 && cells.every((c) => c.length === n) ? cells : null;
  }
  const normalizeText = raw => String(raw || "").replace(/\r\n?/g, "\n").replace(/ /g, " ").replace(/[​﻿]/g, "");
  const cleanText = (raw) => {
    let text = normalizeText(raw);
    if (text.endsWith("\n") && text.indexOf("\n") === text.length - 1) text = text.slice(0, -1);
    return text;
  };
  // 서식 맞춤: 글만 넣어 커서 자리의 글자·문단 모양을 따른다. 줄 바꿈은 문단으로, 칸이 고른 탭 표(엑셀)는 기본 모양 표로
  function insertMatched(text) {
    const grid = gridOf(text.replace(/\n$/, ""));
    if (grid) {
      const row = (cells) => `<tr>${cells.map((c) => `<td>${esc(c.trim()) || "<br>"}</td>`).join("")}</tr>`;
      MG.insertHTML(`<table><tbody>${grid.map(row).join("")}</tbody></table><p><br></p>`);
      return;
    }
    text.split("\n").forEach((line, i) => {
      if (i) document.execCommand("insertParagraph");
      if (line) document.execCommand("insertText", false, line.replace(/\t/g, " "));
    });
  }
  // 2.6.33: 원본 서식 붙이기 전에 클립보드 HTML을 다듬는다(2026-12-11 “드래그한 부분에 안 붙고 줄이 나눠짐”·“쪽 밖으로 나감”)
  // - 윈도우 클립보드(CF_HTML)는 글 앞뒤에 <html>·<body> 줄 바꿈을 붙인다. 문결 문단은 빈칸·줄 바꿈을 그대로 보이므로
  //   그 줄 바꿈이 붙인 글 앞뒤로 줄을 나누고, 한글로 저장하면 빈 문단이 되었다 → 글 조각(StartFragment~EndFragment)만 쓴다
  // - 웹 글의 줄 바꿈·겹친 빈칸은 화면에서 한 칸이다. 그대로 넣으면 문결에서는 줄 바꿈으로 보였다 → 한 칸으로
  // - 코드 칸(pre)·줄 안 바꿈(nowrap) 글은 줄을 바꾸지 않아 쪽 밖으로 나갔다 → 줄을 바꾸는 문단으로
  // - 문단 하나를 글이 있는 문단 가운데에 붙이면 문단이 둘로 갈렸다 → 글자 모양만 지닌 채 그 자리에 넣는다
  const BLOCK = /^(P|DIV|H[1-6]|BLOCKQUOTE|LI|UL|OL|TABLE|THEAD|TBODY|TR|TD|TH|PRE|HR|FIGURE)$/;
  const CHAR_PROPS = ["font-family", "font-size", "font-style", "font-weight", "font-stretch", "font-kerning", "color", "letter-spacing", "word-spacing", "text-decoration", "text-decoration-line", "text-decoration-color", "text-emphasis-style", "text-emphasis-position", "--hwp-font-space"];
  function characterSpan(chain) {
    const span = document.createElement("span");
    for (const el of chain) {
      for (const prop of CHAR_PROPS) {
        const value = el.style.getPropertyValue(prop);
        if (value) span.style.setProperty(prop, value);
      }
      if (el.style.fontFamily) { delete span.dataset.fontFace; delete span.dataset.hwpChar; }
      if (el.dataset.fontFace) span.dataset.fontFace = el.dataset.fontFace;
      if (el.dataset.hwpChar) span.dataset.hwpChar = el.dataset.hwpChar;
    }
    return span;
  }
  const blank = (n) => n.nodeType === 3 && !/\S/.test(n.data);
  const contentful = (el) => /\S/.test(el.textContent) || !!el.querySelector?.("img,table,figure,hr,.mg-eq,.inline-shape,.inline-chart");
  function keepsSpaces(node, root) {
    for (let el = node.parentNode; el && el !== root; el = el.parentNode) {
      if (el.nodeType !== 1) continue;
      if (el.tagName === "PRE") return true;
      const ws = el.style?.whiteSpace || "";
      const collapse = el.style?.getPropertyValue("white-space-collapse") || "";
      if (/^(pre|pre-wrap|pre-line|break-spaces)$/.test(ws) || /^(preserve|preserve-breaks|break-spaces)$/.test(collapse)) return true;
      if (ws || collapse) return false;
    }
    return false;
  }
  function pasteTemplate(raw) {
    let html = String(raw || "");
    const s = html.indexOf("<!--StartFragment-->"), e = html.lastIndexOf("<!--EndFragment-->");
    if (s >= 0 && e > s) html = html.slice(s + 20, e);
    html = html.replace(/<br\b[^>]*Apple-interchange-newline[^>]*>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
    const tpl = document.createElement("template");
    tpl.innerHTML = MG.sanitize(html);
    return tpl;
  }
  function preparePaste(raw, { inline = false, destFamily = "", dest = null, safe = null } = {}) {
    const tpl = safe ? safe.cloneNode(true) : pasteTemplate(raw);
    const root = tpl.content;
    // 빈칸·줄 바꿈: 빈칸을 그대로 보이던 글(pre·pre-wrap)의 줄 바꿈은 줄 바꿈(<br>)으로, 나머지는 한 칸으로
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
    for (const t of texts) {
      if (keepsSpaces(t, root)) {
        const data = t.data.replace(/\r\n?/g, "\n");
        if (!data.includes("\n")) continue;
        const parts = data.split("\n");
        const frag = document.createDocumentFragment();
        parts.forEach((part, i) => { if (i) frag.append(document.createElement("br")); if (part) frag.append(part); });
        t.replaceWith(frag);
        continue;
      }
      if (!/[\t\n\r]| {2}/.test(t.data)) continue;
      const parent = t.parentNode;
      if (blank(t) && /[\n\r]/.test(t.data) && (parent === root || BLOCK.test(parent.nodeName) || !t.previousSibling || !t.nextSibling || BLOCK.test(t.previousSibling.nodeName) || BLOCK.test(t.nextSibling.nodeName) || t.previousSibling.nodeName === "BR")) { t.remove(); continue; }
      t.data = t.data.replace(/[\t\n\r ]+/g, " ");
    }
    // 코드 칸(pre)은 줄을 바꾸는 문단으로
    for (const pre of [...root.querySelectorAll("pre")]) {
      const p = document.createElement("p");
      p.style.whiteSpace = "pre-wrap";
      p.append(...pre.childNodes);
      while (p.lastChild?.nodeName === "BR" && p.childNodes.length > 1) p.lastChild.remove();
      pre.replaceWith(p);
    }
    // 줄 안 바꿈은 풀어 준다(탭처럼 빈칸만 든 조각은 그대로)
    for (const el of root.querySelectorAll("[style]")) {
      if (!/\S/.test(el.textContent)) continue;
      if (el.style.whiteSpace === "pre") el.style.whiteSpace = "pre-wrap";
      else if (el.style.whiteSpace === "nowrap") el.style.removeProperty("white-space");
      if (el.style.getPropertyValue("text-wrap-mode") === "nowrap") el.style.removeProperty("text-wrap-mode");
    }
    // 끝에 붙은 빈 문단·줄 바꿈은 뺀다(붙인 뒤 빈 줄이 생겼다)
    for (let last = root.lastChild; last && (blank(last) || (last.nodeType === 1 && last.tagName !== "TABLE" && BLOCK.test(last.tagName) && !contentful(last)) || last.nodeName === "BR"); last = root.lastChild) last.remove();
    const lastBlock = root.lastElementChild;
    if (lastBlock && BLOCK.test(lastBlock.tagName) && contentful(lastBlock) && !lastBlock.matches("table") && !lastBlock.querySelector("table")) {
      let tail = lastBlock;
      while (tail.lastElementChild && BLOCK.test(tail.lastElementChild.tagName)) tail = tail.lastElementChild;
      while (tail.lastChild && (blank(tail.lastChild) || tail.lastChild.nodeName === "BR")) tail.lastChild.remove();
    }
    // 문단 하나(겹겹 div 안의 문단도)를 글이 있는 문단 가운데에 붙일 때는 글자 모양만 지닌 채 그 자리에 넣는다
    if (inline) {
      const kids = [...root.childNodes].filter((n) => !blank(n));
      let only = kids.length === 1 && kids[0].nodeType === 1 && /^(P|DIV|H[1-6])$/.test(kids[0].tagName) ? kids[0] : null;
      const chain = [];
      while (only) {
        chain.push(only);
        const inner = [...only.childNodes].filter((n) => !blank(n));
        const blocks = inner.filter((n) => n.nodeType === 1 && BLOCK.test(n.tagName));
        if (!blocks.length) break;
        only = inner.length === 1 && /^(P|DIV|H[1-6])$/.test(blocks[0].tagName) ? blocks[0] : null;
      }
      if (only) {
        const span = characterSpan(chain);
        span.append(...only.childNodes);
        while (span.lastChild && (blank(span.lastChild) || span.lastChild.nodeName === "BR")) span.lastChild.remove();
        root.replaceChildren(...(span.hasAttributes() ? [span] : span.childNodes));
      }
      // 문단 맨 앞 빈칸 상자는 문단 가운데에서는 보통 빈칸으로
      for (const box of [...root.querySelectorAll("span.hwp-word")]) if (/^pre/.test(box.style.whiteSpace) && !/\S/.test(box.textContent)) box.replaceWith(box.textContent);
    }
    // KoPub은 붙일 자리 글꼴의 판(KoPubWorld·KoPub)과 굵기별 이름에 맞춘다(같은 글씨인데 굵기가 달라 보였다)
    window.MGFonts?.matchKoPub?.(root, destFamily);
    // Chromium은 insertHTML의 첫 조각이 span이면 바깥 글자 모양을 벗긴다.
    // 한 겹 더 감싸 복사한 글꼴과 굵기, 한글 글자 모양을 함께 남긴다.
    if (dest && root.firstChild?.matches?.("span") && root.firstChild.hasAttributes()) {
      const first = root.firstChild;
      const wrapper = document.createElement("span");
      first.replaceWith(wrapper);
      wrapper.append(first);
    }
    // 2.6.34: 문단째 들어가는 글에서 글꼴이 없는 문단은 붙일 자리의 글자 모양으로(편집기 기본 글꼴 → 저장하면 맑은 고딕으로 들어갔다).
    // 문단 가운데에 여러 문단을 붙여도 문단째 들어가므로 똑같이 맞춘다
    return dest && MG.adoptStyle ? MG.adoptStyle(tpl.innerHTML, dest) : tpl.innerHTML;
  }
  // 문단 맨 앞 빈칸 상자(.hwp-word, 줄 안 바꿈)에 글이 들어가면 그 글은 줄을 바꾸지 않고 쪽 밖으로 나갔다(2026-12-11 사용자 화면).
  // 상자에는 빈칸만 남기고 들어온 글은 상자 밖으로 옮긴다. 커서는 같은 글자 자리에 둔다
  function fixSpaceBoxes(scope) {
    if (!scope?.querySelectorAll) return 0;
    const sel = getSelection();
    const caret = sel.rangeCount && sel.isCollapsed ? { node: sel.anchorNode, offset: sel.anchorOffset } : null;
    let fixed = 0;
    for (const box of [...scope.querySelectorAll("span.hwp-word")]) {
      if (!/^pre/.test(box.style.whiteSpace) || !/\S/.test(box.textContent) || box.querySelector("img,table,figure,.mg-eq")) continue;
      const kids = [...box.childNodes];
      if (/^\s/.test(box.textContent) && kids[0]?.nodeType === 3) {
        const first = kids[0];
        const lead = /^\s+/.exec(first.data)[0];
        box.after(...kids);
        first.data = first.data.slice(lead.length);
        box.append(lead);
        if (caret?.node === first) caret.offset = Math.max(0, caret.offset - lead.length);
        else if (caret?.node === box) caret.node = null;
      } else if (/\s$/.test(box.textContent) && kids[kids.length - 1]?.nodeType === 3) {
        const last = kids[kids.length - 1];
        const trail = /\s+$/.exec(last.data)[0];
        box.before(...kids);
        last.data = last.data.slice(0, last.data.length - trail.length);
        box.append(trail);
        if (caret?.node === last) caret.offset = Math.min(caret.offset, last.data.length);
        else if (caret?.node === box) caret.node = null;
      } else {
        box.replaceWith(...kids);
        if (caret?.node === box) caret.node = null;
      }
      fixed++;
    }
    if (fixed && caret?.node?.isConnected && editor.contains(caret.node)) {
      const r = document.createRange();
      r.setStart(caret.node, Math.min(caret.offset, caret.node.nodeType === 3 ? caret.node.length : caret.node.childNodes.length));
      r.collapse(true);
      MG.selectRange(r);
    }
    return fixed;
  }
  // 2.6.41: 영문 낱말 상자(.hwp-word) 끝에 커서를 두고 치면 글이 상자 안으로 들어간다. 빈칸과 다른 낱말까지 들어가면
  // 상자가 커져 줄을 따로 바꿨다(이어지는 글이 같은 줄로 오지 않음). 그런 상자는 풀어 앞뒤 글과 똑같이 흐르게 한다
  function fixWordBoxes(scope, keep = []) {
    if (!scope?.querySelectorAll) return 0;
    const sel = getSelection();
    // 상자를 풀면 그 안을 가리키던 범위가 상자 앞으로 몰린다 → 커서와 붙인 범위의 자리를 적어 두었다 되돌린다
    const ranges = [...(sel.rangeCount ? [sel.getRangeAt(0)] : []), ...keep].filter(Boolean);
    const marks = ranges.map((r) => ({ r, s: [r.startContainer, r.startOffset], e: [r.endContainer, r.endOffset] }));
    let fixed = 0;
    for (const box of [...scope.querySelectorAll("span.hwp-word")]) {
      const text = box.textContent;
      if (/^pre/.test(box.style.whiteSpace) || !/\s/.test(text) || !/\S/.test(text) || box.querySelector("img,table,figure,.mg-eq")) continue;
      fixed++;
      // 글자 모양(색·굵기 따위)이 붙은 상자는 낱말 상자 표시만 떼고 그대로 둔다
      if (box.classList.length !== 1 || [...box.attributes].some((a) => a.name !== "class")) {
        box.classList.remove("hwp-word");
        if (!box.classList.length) box.removeAttribute("class");
        box.style.removeProperty("--hwp-wrap");
        continue;
      }
      const parent = box.parentNode, at = [...parent.childNodes].indexOf(box), grow = box.childNodes.length - 1;
      for (const m of marks) for (const k of ["s", "e"]) {
        if (m[k][0] === box) m[k] = [parent, at + m[k][1]];
        else if (m[k][0] === parent && m[k][1] > at) m[k] = [parent, m[k][1] + grow];
      }
      box.replaceWith(...box.childNodes);
    }
    if (fixed) {
      const live = (p) => p[0]?.isConnected && editor.contains(p[0]);
      const clamp = (p) => [p[0], Math.min(p[1], p[0].nodeType === 3 ? p[0].length : p[0].childNodes.length)];
      for (const m of marks) {
        if (!live(m.s) || !live(m.e)) continue;
        try { m.r.setStart(...clamp(m.s)); m.r.setEnd(...clamp(m.e)); } catch {}
      }
      if (sel.rangeCount && marks[0] && live(marks[0].s)) MG.selectRange(marks[0].r);
    }
    return fixed;
  }
  let composing = false;
  editor.addEventListener("compositionstart", () => { composing = true; });
  editor.addEventListener("compositionend", () => {
    composing = false;
    // 한글 조합 중에는 손대지 않는다(다음 글자 조합이 바로 이어질 수 있어 한 박자 뒤에)
    setTimeout(() => { if (composing) return; const block = MG.getBlock(getSelection().anchorNode); fixSpaceBoxes(block); fixWordBoxes(block); }, 0);
  });
  editor.addEventListener("input", (e) => {
    if (e.isComposing || composing) return;
    const block = MG.getBlock(getSelection().anchorNode);
    if (block?.querySelector("span.hwp-word[style]")) fixSpaceBoxes(block);
    if (block?.querySelector("span.hwp-word")) fixWordBoxes(block);
  });
  function insertRich(clip, opts) {
    if (clip.html) MG.insertHTML(preparePaste(clip.html, { ...opts, safe: clip.safe }));
    else if (clip.text) insertMatched(cleanText(clip.text));
  }
  // 붙일 자리 앞뒤에 표지를 두고 넣은 뒤, 그 사이를 붙인 범위로 돌려준다
  const MARK = "⁠";
  // 표지는 편집할 수 없는 조각이라 커서가 그 안으로 들어가 글이 표지와 함께 지워지는 일이 없다
  function marker() { const m = document.createElement("span"); m.className = "mg-temp mg-pmark"; m.contentEditable = "false"; m.textContent = MARK; return m; }
  function placeCaretAfter(node) { const r = document.createRange(); r.setStartAfter(node); r.collapse(true); MG.selectRange(r); }
  const cellAt = node => (node?.nodeType === 1 ? node : node?.parentElement)?.closest("td,th");
  // 스프레드시트에서 셀 안의 줄바꿈·탭은 큰따옴표로 감싸고 큰따옴표 자체는 두 번 적는다.
  function cellRows(text, selectedCount) {
    const rows = [[]];
    let value = "", quoted = false, closed = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') value += ch;
        else if (text[i + 1] === '"') { value += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (ch === "\t" || ch === "\n") {
        rows.at(-1).push(value);
        if (ch === "\n") rows.push([]);
        value = ""; closed = false;
      } else if (closed) return null;
      else if (ch === '"' && !value) quoted = true;
      else value += ch;
    }
    if (quoted) return null;
    rows.at(-1).push(value);
    // 한 열을 복사한 경우 마지막 개행은 빈 셀일 수 있다.
    if (text.endsWith("\n") && !(rows[0].length === 1 && rows.length === selectedCount)) rows.pop();
    return rows.every(row => row.length === rows[0].length) ? rows : null;
  }
  function setPlainCell(cell, value) {
    cell.innerHTML = esc(value).replace(/\n/g, "<br>") || "<br>";
  }
  function wrapCellText(content) {
    if (!content.matches("td,th") || !content.textContent) return;
    const props = CHAR_PROPS.map(prop => [prop, content.style.getPropertyValue(prop)]).filter(([, value]) => value);
    window.MGTableKeys.carryTextStyle(content, props);
  }
  // 붙이는 표는 먼저 전부 대조한다. 중간에 표 끝이나 다른 모양의 병합 칸을 만나도 일부만 바꾸지 않는다.
  function pasteCells(clip, mode) {
    const range = MG.activeRange() || MG.ui.lastRange;
    const start = cellAt(range?.startContainer);
    if (!start || !editor.contains(start)) return false;
    const block = window.MGClipboard?.activeCells(range);
    const end = cellAt(range.endContainer);
    const warn = message => { MG.toast(message, "warn"); return true; };
    if (MG.doc.settings.readOnly || start.closest(".locked,[contenteditable=false]")) return warn("보호된 칸에는 붙일 수 없어요.");
    if (start !== end) {
      return warn("여러 칸에 붙이려면 칸을 드래그하거나 F5로 골라 주세요.");
    }
    const text = normalizeText(clip.text);
    const rich = mode === "rich" && clip.html;
    const hasTable = clip.safe?.content.querySelector("table");
    if (!block && !hasTable && !text.includes("\t")) return false;
    // preparePaste에서 클립보드 HTML의 실행 코드와 외부 리소스를 거른 뒤에만 칸을 추출한다.
    const root = document.createElement("div");
    if (rich || hasTable) root.innerHTML = preparePaste(clip.html, { inline: true, destFamily: getComputedStyle(start).fontFamily, safe: clip.safe });
    let source = root.querySelector("table");
    if (source) {
      const rest = root.cloneNode(true);
      rest.querySelector("table").remove();
      if (contentful(rest)) return block ? warn("표와 본문을 따로 복사해 주세요.") : false;
      if (!rich) {
        // 서식 맞춤도 표의 행·열 정보는 유지한다. 줄바꿈만으로는 여러 문단과 여러 행을 구분할 수 없다.
        for (const row of source.rows) for (const cell of row.cells) {
          setPlainCell(cell, window.MGClipboard.toPlainText(cell));
          cell.removeAttribute("style");
          delete cell.dataset.fontFace;
          delete cell.dataset.hwpChar;
        }
      }
    } else if (text.includes("\t") || (block?.cells.length > 1 && text.includes("\n") && !rich)) {
      const rows = cellRows(text, block?.cells.length);
      if (!rows) return warn("표의 줄마다 칸 수나 따옴표가 맞지 않아 붙이지 않았어요.");
      if (rows[0].length > 1 || rows.length > 1) {
        source = document.createElement("table");
        for (const row of rows) {
          const tr = source.insertRow();
          for (const value of row) setPlainCell(tr.insertCell(), value);
        }
      }
    }
    if (!source && !block) return false; // 글자 선택·커서 자리는 아래의 일반 붙이기 경로로
    if (!range.collapsed && source) {
      if (source.rows.length !== 1 || source.rows[0].cells.length !== 1) return warn("글자만 선택했어요. 여러 칸을 붙이려면 셀 블록을 고르거나 커서를 한 칸에 놓아 주세요.");
      const from = source.rows[0].cells[0];
      if (!contentful(from)) return warn("선택한 글자에 붙일 내용이 없어요.");
      if (rich) wrapCellText(from);
      clip.html = rich ? from.innerHTML : "";
      clip.safe = null;
      clip.text = window.MGClipboard.toPlainText(from);
      return false; // 글자만 선택한 경우에는 칸 전체를 비우지 않는다.
    }
    if (window.MGReview?.trk?.on) return warn("변경 추적 중에는 칸 안에서 글자를 선택해 붙여 주세요.");
    const selected = block && new Set(block.cells);
    const writes = new Map();
    if (!source || (source.rows.length === 1 && source.rows[0].cells.length === 1)) {
      let content = source?.rows[0].cells[0] || root;
      if (!source && !contentful(content)) {
        if (!text) return warn("클립보드에 붙일 내용이 없어요.");
        content = document.createElement("div");
        setPlainCell(content, cleanText(text));
      }
      for (const c of selected || [start]) writes.set(c, content);
    } else {
      const target = window.MGTableResize.gridOf(start.closest("table"));
      const origin = target.positions.get(start);
      if (!origin) return warn("붙일 칸을 다시 골라 주세요.");
      let top = origin.r, left = origin.c;
      for (const c of selected || []) {
        const p = target.positions.get(c);
        if (!p) return warn("한 표 안에서 칸을 골라 주세요.");
        top = Math.min(top, p.r); left = Math.min(left, p.c);
      }
      const mismatch = () => warn("붙일 칸이 부족하거나 병합 모양이 달라요. 같은 크기와 모양의 범위를 골라 주세요.");
      if (!source.rows.length || source.rows.length > target.rows.length - top) return mismatch();
      let area = 0;
      for (const row of source.rows) for (const c of row.cells) {
        area += Math.min(c.rowSpan || source.rows.length, source.rows.length) * c.colSpan;
        if (area > target.count * target.rows.length) return mismatch();
      }
      const src = window.MGTableResize.gridOf(source);
      for (const [from, p] of src.positions) {
        const to = target.grid[top + p.r]?.[left + p.c];
        const q = target.positions.get(to);
        if (!q || q.r !== top + p.r || q.c !== left + p.c || p.rs !== q.rs || p.cs !== q.cs ||
            (selected?.size > 1 && !selected.has(to))) return mismatch();
        writes.set(to, from);
      }
      if (!writes.size || (selected?.size > 1 && selected.size !== writes.size)) return mismatch();
    }
    const cells = [...writes.keys()];
    const protectedCells = () => MG.doc.settings.readOnly || cells.some(c => c.closest(".locked,[contenteditable=false]") || c.querySelector(".locked"));
    if (protectedCells()) return warn("보호된 칸이나 개체에는 붙일 수 없어요.");
    const apply = () => {
      if (!cells.every(c => editor.contains(c)) || protectedCells()) return;
      for (const [cell, from] of writes) {
        window.MGTableKeys.emptyCell(cell, !rich || (!from.style.fontFamily && !from.querySelector('[style*="font-family"]')));
        if (!from.textContent && !from.querySelector("img,table,figure,hr,.mg-eq,br")) continue;
        // 칸의 너비·테두리·배경, 맞춰 붙일 때 첫 문단의 모양도 그대로 둔다.
        const shell = cell.firstElementChild;
        const dest = shell && shell.tagName !== "BR" && !from.querySelector("p,div,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,figure") ? shell : cell;
        const content = from.cloneNode(true);
        wrapCellText(content);
        dest.replaceChildren(...content.childNodes);
      }
      window.MGFormula?.recalcAll();
      if (block && block.cells.length === cells.length) {
        window.MGObjects.selectCells(cells, block.anchor, block.focus, null, block.part);
      } else if (block) window.MGObjects.selectCells(cells, cells[0], cells.at(-1));
      else {
        const r = document.createRange();
        r.selectNodeContents(start); r.collapse(false); MG.selectRange(r);
      }
    };
    const objects = cells.flatMap(cell => [...cell.querySelectorAll("img,table,.mg-chart,.mg-shape,.mg-eq,sup.inline-note")]);
    if (objects.length) window.MGObjects.confirmRemove(objects, { title: "고른 칸의 개체도 지우고 붙일까요?", run: apply });
    else { MG.record(); apply(); MG.commit(); }
    return true;
  }
  function doPaste(clip, mode, { replace = null } = {}) {
    if (MG.doc.settings.readOnly) { MG.toast("읽기 전용 문서예요.", "warn"); return null; }
    // 붙일 내용을 확인하기 전에는 선택한 글을 지우지 않는다.
    if (clip.html && !clip.safe && (mode === "rich" || /<table\b/i.test(clip.html))) {
      let safe;
      try { safe = pasteTemplate(clip.html); } catch { /* 읽을 수 없는 HTML은 일반 텍스트로 */ }
      clip = safe && contentful(safe.content) ? { ...clip, safe } : { ...clip, html: "" };
    }
    if (mode === "match" && !cleanText(clip.text)) { MG.toast("클립보드에 붙일 글이 없어요.", "warn"); return null; }
    if (mode === "rich" && !clip.html && !cleanText(clip.text)) { MG.toast("클립보드에 붙일 것이 없어요.", "warn"); return null; }
    if (!replace && pasteCells(clip, mode)) return null;
    if (window.MGNotes?.guardMutation(() => doPaste(clip, mode, { replace }), { range: replace || MG.activeRange() || MG.ui.lastRange })) return null;
    MG.record();
    if (replace) { MG.selectRange(replace); document.execCommand("delete"); }
    else {
      const r0 = MG.activeRange() || MG.restoreRange();
      if (!r0 || !editor.contains(r0.commonAncestorContainer)) { editor.focus(); }
      const selected = MG.activeRange();
      if (selected && !selected.collapsed) {
        // 같은 글 마디 안에서 빈칸 사이의 한 낱말을 바꿀 때 Chromium이 양옆 공백까지 NBSP로 바꾸지 않게 한다.
        if (cellAt(selected.startContainer) && selected.startContainer.nodeType === 3 &&
            selected.startContainer === selected.endContainer && !window.MGReview?.trk?.on) selected.deleteContents();
        else document.execCommand("delete");
      }
    }
    const r = MG.activeRange();
    if (!r) return null;
    const start = marker();
    r.insertNode(start);
    const tail = cellAt(start) ? start.nextSibling : null;
    const trailingText = tail?.nodeType === 3 && tail.data.startsWith(" ") ? tail.data : null;
    // 커서가 문단 맨 앞 빈칸 상자 안이면 표지를 상자 밖으로(붙인 글이 상자에 들어가 줄을 바꾸지 않았다)
    const box = start.parentElement?.closest("span.hwp-word");
    if (box && /^pre/.test(box.style.whiteSpace) && editor.contains(box)) {
      const before = document.createRange();
      before.setStart(box, 0);
      before.setEndBefore(start);
      if (before.toString().length) box.after(start); else box.before(start);
    }
    placeCaretAfter(start);
    const block = MG.getBlock(start);
    const inline = !!cellAt(start) || (!!block && /\S/.test(block.textContent.replace(new RegExp(MARK, "g"), "")));
    const destFamily = getComputedStyle(start.parentElement || editor).fontFamily;
    if (mode === "match") insertMatched(cleanText(clip.text)); else { insertRich(clip, { inline, destFamily, dest: start }); MG.settleAdopted?.(); }
    const end = marker();
    const r2 = MG.activeRange();
    if (r2) { r2.collapse(false); r2.insertNode(end); }
    // 표지 사이가 붙인 범위. 살아 있는 Range라 표지를 걷어도 자리를 따라간다(문서·되돌리기 기록에는 표지가 남지 않는다)
    const range = document.createRange();
    if (start.isConnected) range.setStartAfter(start); else range.setStart(editor, 0);
    if (end.isConnected) range.setEndBefore(end); else range.setEnd(editor, editor.childNodes.length);
    // 표지 옆의 기존 공백을 브라우저가 줄바꿈 금지 공백으로 바꾼 경우에만 복구한다.
    // 원본 서식이 남으면 끝 표지는 안쪽 span에, 원래 뒤따르던 공백은 그 바깥에 있다.
    if (trailingText && cellAt(end)) {
      const walker = document.createTreeWalker(cellAt(end), NodeFilter.SHOW_TEXT);
      walker.currentNode = end.lastChild || end;
      let following = walker.nextNode();
      while (following && !following.length) following = walker.nextNode();
      if (following?.data === "\u00a0" + trailingText.slice(1)) following.replaceData(0, 1, " ");
    }
    start.remove();
    end.remove();
    // 그래도 상자 안에 글이 들어갔으면 밖으로 옮긴다
    const touched = MG.getBlock(range.startContainer);
    if (touched?.querySelector("span.hwp-word[style]")) fixSpaceBoxes(touched);
    if (touched?.querySelector("span.hwp-word")) fixWordBoxes(touched, [range]);
    lastPaste = { clip, mode, range };
    const caret = range.cloneRange(); caret.collapse(false); MG.selectRange(caret);
    MG.rememberRange();
    MG.commit();
    showChip();
    return range;
  }
  let lastPaste = null;
  function pastedRange() {
    const r = lastPaste?.range;
    return r && r.startContainer.isConnected && r.endContainer.isConnected && editor.contains(r.commonAncestorContainer) ? r : null;
  }
  function dropAnchors() { lastPaste = null; }

  // ---------------- 붙이기 옵션 단추
  const chip = document.createElement("div");
  chip.className = "pm-chip";
  chip.hidden = true;
  chip.innerHTML = `<button type="button" class="pm-chip-btn" aria-haspopup="menu" aria-label="붙이기 옵션 (Ctrl)" title="붙이기 옵션 (Ctrl)">${icon("paste")}<span>(Ctrl)</span>${icon("chevronDown")}</button>
    <div class="pm-panel" role="menu" hidden><div class="pm-panel-title">붙이기 옵션</div><div class="pm-opts">
      <button type="button" class="pm-opt" data-mode="rich" role="menuitemradio" title="원본 서식 유지 — 복사한 곳의 글꼴·크기·색·표를 그대로">${icon("paste")}<small>원본 서식 유지</small></button>
      <button type="button" class="pm-opt" data-mode="match" role="menuitemradio" title="서식 맞춤(글자만 남기기) — 붙일 자리의 글자·문단 모양을 따름">${icon("pastePlain")}<small>서식 맞춤</small></button>
    </div></div>`;
  document.body.append(chip);
  const chipBtn = chip.querySelector(".pm-chip-btn"), panel = chip.querySelector(".pm-panel");
  let chipScroll = 0;
  function placeChip() {
    const r = pastedRange();
    if (!r) { hideChip(); return; }
    const rects = [...r.getClientRects()].filter((x) => x.width || x.height);
    const end = rects[rects.length - 1] || r.getBoundingClientRect();
    const c = MG.canvas.getBoundingClientRect();
    if (end.bottom < c.top || end.top > c.bottom) { chip.style.visibility = "hidden"; return; }
    chip.style.visibility = "";
    chip.style.left = `${Math.min(end.right + 4, window.innerWidth - chip.offsetWidth - 8)}px`;
    chip.style.top = `${Math.min(end.bottom + 2, window.innerHeight - 40)}px`;
  }
  function showChip() {
    chip.hidden = false;
    panel.hidden = true;
    chipScroll = MG.canvas.scrollTop;
    chip.classList.remove("in"); void chip.offsetWidth; chip.classList.add("in");
    requestAnimationFrame(placeChip);
  }
  function hideChip() {
    if (chip.hidden) return;
    chip.hidden = true;
    panel.hidden = true;
    dropAnchors();
  }
  function togglePanel(open = panel.hidden) {
    panel.hidden = !open;
    chip.querySelectorAll(".pm-opt").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === lastPaste?.mode)));
    if (open) (chip.querySelector(`.pm-opt[data-mode="${lastPaste?.mode === "rich" ? "match" : "rich"}"]`) || chip.querySelector(".pm-opt"))?.focus();
    requestAnimationFrame(placeChip);
  }
  function choose(mode) {
    const r = pastedRange();
    if (!r || !lastPaste) { hideChip(); return; }
    if (mode === lastPaste.mode) { panel.hidden = true; editor.focus(); const c = r.cloneRange(); c.collapse(false); MG.selectRange(c); return; }
    const clip = lastPaste.clip;
    // 지금 붙인 범위를 지우고 다른 방식으로 다시 붙인다(한 번의 되돌리기 단계)
    lastPaste = null;
    editor.focus();
    busyPaste = true;
    try { doPaste(clip, mode, { replace: r.cloneRange() }); } finally { busyPaste = false; }
    MG.toast(mode === "match" ? "서식을 맞춰 다시 붙였어요." : "원본 서식으로 다시 붙였어요.");
  }
  chip.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  chipBtn.addEventListener("click", () => togglePanel());
  chip.addEventListener("click", (e) => { const o = e.target.closest(".pm-opt"); if (o) choose(o.dataset.mode); });
  chip.addEventListener("keydown", (e) => {
    const opts = [...chip.querySelectorAll(".pm-opt")];
    const i = opts.indexOf(document.activeElement);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") { opts[(i + 1) % opts.length].focus(); e.preventDefault(); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { opts[(i - 1 + opts.length) % opts.length].focus(); e.preventDefault(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); panel.hidden = true; editor.focus(); const r = pastedRange(); if (r) { const c = r.cloneRange(); c.collapse(false); MG.selectRange(c); } }
  });
  // Ctrl만 눌렀다 떼면 옵션을 연다(한글·워드처럼). 다른 키를 치면 단추가 사라진다
  let ctrlAlone = false;
  document.addEventListener("keydown", (e) => {
    if (chip.hidden) return;
    if (e.key === "Control") { ctrlAlone = !e.repeat; return; }
    ctrlAlone = false;
    if (chip.contains(e.target)) return;
    if (["Shift", "Alt", "Meta", "CapsLock"].includes(e.key)) return;
    hideChip();
  }, true);
  document.addEventListener("keyup", (e) => { if (e.key === "Control" && ctrlAlone && !chip.hidden) { ctrlAlone = false; togglePanel(); } });
  document.addEventListener("pointerdown", (e) => { if (!chip.hidden && !chip.contains(e.target)) hideChip(); }, true);
  MG.canvas.addEventListener("scroll", () => { if (chip.hidden) return; if (Math.abs(MG.canvas.scrollTop - chipScroll) > 400) hideChip(); else placeChip(); }, { passive: true });
  window.addEventListener("resize", () => { if (!chip.hidden) placeChip(); });
  editor.addEventListener("input", () => { if (!chip.hidden && !busyPaste) hideChip(); });
  let busyPaste = false;

  // ---------------- 붙이기 이벤트
  let matchNext = false, matchStamp = 0;
  document.addEventListener("keydown", (e) => {
    // ⌘⇧V·Ctrl+Shift+V, 맥 표준 ⌥⇧⌘V(‘서식 맞춰 붙이기’)도 받는다. ⌥를 누르면 e.key가 다른 글자가 되므로 자판 자리(code)로 본다
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || (e.code !== "KeyV" && e.key.toLowerCase() !== "v")) return;
    if (!editor.contains(e.target) && e.target !== editor) return;
    // 맥(데스크톱 앱, 맥·아이패드 브라우저의 웹판)은 ⇧⌘V·⌥⇧⌘V에 붙이기 이벤트를 보내지 않는다.
    // 데스크톱 메뉴도 이 단축키를 가로채지 않는다(registerAccelerator: false) → 누른 그 자리에서 바로 읽어 붙인다
    // (웹은 사용자 동작이 살아 있을 때 읽어야 클립보드를 내준다)
    const host = window.mungyeol?.platform;
    if (e.metaKey && !e.ctrlKey && (host === "mac" || host === "web" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))) {
      e.preventDefault();
      pasteFromClipboard("match");
      return;
    }
    matchNext = true; // 윈도우·안드로이드는 브라우저가 곧 붙이기 이벤트를 보낸다 — 거기서 글만 받는다
    const stamp = ++matchStamp;
    setTimeout(() => { if (stamp === matchStamp) matchNext = false; }, 400);
  }, true);
  editor.addEventListener("paste", (e) => {
    if (e.defaultPrevented) return;
    const dt = e.clipboardData;
    if (!dt) return;
    const clip = { html: dt.getData("text/html") || "", text: dt.getData("text/plain") || "" };
    const mode = matchNext ? "match" : "rich";
    matchNext = false;
    // 그림만 있는 붙이기는 그림 넣기로(옵션 단추 없이)
    if (!clip.html && !clip.text) {
      const file = [...(dt.files || [])].find((f) => f.type.startsWith("image/"));
      if (file) { e.preventDefault(); e.stopImmediatePropagation(); MG.insertImage(file); }
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    hideChip();
    busyPaste = true;
    try { doPaste(clip, mode); } finally { busyPaste = false; }
  }, true);
  async function pasteFromClipboard(mode) {
    matchNext = false; matchStamp++;
    const range = MG.restoreRange();
    const turn = MG.doc.turn;
    const { startContainer, startOffset, endContainer, endOffset } = range;
    const cells = window.MGClipboard.activeCells(range)?.cells || [];
    const targets = cells.length ? cells : [MG.getBlock(startContainer)].filter(Boolean);
    const before = targets.map(c => c.textContent);
    // 클립보드 권한을 기다리는 동안 문서·선택·원문이 바뀌면 새 위치에 붙이지 않는다.
    const current = () => {
      const r = MG.activeRange() || MG.ui.lastRange;
      const active = window.MGClipboard.activeCells(r)?.cells || [];
      const ok = turn === MG.doc.turn && editor.contains(startContainer) && editor.contains(endContainer) &&
        r?.startContainer === startContainer && r.startOffset === startOffset &&
        r.endContainer === endContainer && r.endOffset === endOffset &&
        active.length === cells.length && active.every((c, i) => c === cells[i]) &&
        targets.every((c, i) => editor.contains(c) && c.textContent === before[i]);
      if (!ok) MG.toast("붙일 자리가 바뀌었어요. 원하는 곳에서 다시 붙여 주세요.", "warn");
      return ok;
    };
    hideChip();
    try {
      const clip = { html: "", text: "" };
      if (mode === "match") {
        // 데스크톱은 앱이 직접 읽는다(브라우저 클립보드 권한이 막혀 ‘Ctrl+V를 눌러 주세요’만 뜨던 일)
        const hostRead = window.mungyeol?.clipboard?.readText;
        clip.text = hostRead ? String(await hostRead() ?? "") : await navigator.clipboard.readText();
        if (cellAt(startContainer) && /[\n\t]/.test(clip.text) && navigator.clipboard.read) {
          try {
            const [item] = await navigator.clipboard.read();
            if (item?.types.includes("text/plain") && item.types.includes("text/html") &&
                normalizeText(await (await item.getType("text/plain")).text()) === normalizeText(clip.text)) {
              clip.html = await (await item.getType("text/html")).text();
            }
          } catch { /* 일반 글자만 허용한 환경 */ }
        }
      }
      else {
        for (const it of await navigator.clipboard.read()) {
          if (it.types.includes("text/html")) clip.html = await (await it.getType("text/html")).text();
          if (it.types.includes("text/plain")) clip.text = await (await it.getType("text/plain")).text();
          const img = it.types.find((t) => t.startsWith("image/"));
          if (img && !clip.html && !clip.text) { const blob = await it.getType(img); if (current()) MG.insertImage(new File([blob], "clipboard.png", { type: img })); return; }
        }
        if (!clip.text) clip.text = await navigator.clipboard.readText().catch(() => "");
      }
      if (!current()) return;
      MG.selectRange(range);
      busyPaste = true;
      try { doPaste(clip, mode); } finally { busyPaste = false; }
    } catch { MG.toast(`붙이기는 ${window.mungyeol?.platform === "mac" || /Mac/.test(navigator.platform || "") ? "⌘V" : "Ctrl+V"}를 눌러 주세요.`, "warn"); }
  }
  const pasteMatch = (text) => {
    if (text === undefined) return pasteFromClipboard("match");
    busyPaste = true; try { return doPaste({ html: "", text }, "match"); } finally { busyPaste = false; }
  };

  // ---------------------------------------------------------------- 메뉴 그리기
  const root = document.createElement("div");
  root.className = "cm-root";
  root.hidden = true;
  root.setAttribute("role", "presentation");
  document.body.append(root);
  let panels = []; // [{el, items, index}]
  let anchor = null;
  function anchorAt(x, y) {
    if (!anchor) { anchor = document.createElement("div"); anchor.className = "cm-anchor"; document.body.append(anchor); }
    Object.assign(anchor.style, { left: `${x}px`, top: `${y}px` });
    return anchor;
  }
  const mnemonic = (label, key) => (key ? `${esc(label)}<span class="cm-key">(<u>${esc(key)}</u>)</span>` : esc(label));
  function renderPanel(items, x, y, level, fromRect) {
    const el = document.createElement("div");
    el.className = "cm-panel";
    el.setAttribute("role", "menu");
    el.innerHTML = items.map((it, i) => {
      if (it === "-") return '<div class="cm-sep" role="separator"></div>';
      if (it.title) return `<div class="cm-title">${esc(it.title)}</div>`;
      const dis = it.disabled ? " disabled aria-disabled=\"true\"" : "";
      return `<button type="button" class="cm-item${it.strong ? " strong" : ""}${it.danger ? " danger" : ""}" role="menuitem" data-i="${i}"${dis}${it.sub ? ' aria-haspopup="menu"' : ""}>` +
        `<span class="cm-ic">${it.icon ? icon(it.icon) : ""}</span><span class="cm-label">${mnemonic(it.label, it.key)}</span>` +
        `${it.shortcut ? `<span class="cm-short">${esc(it.shortcut)}</span>` : ""}${it.sub ? `<span class="cm-sub">${icon("chevronRight")}</span>` : ""}${it.checked ? `<span class="cm-check">${icon("check")}</span>` : ""}</button>`;
    }).join("");
    root.append(el);
    const w = el.offsetWidth, h = el.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    let left = x, top = y;
    if (fromRect) {
      left = fromRect.right - 4;
      if (left + w > W - 8) left = Math.max(8, fromRect.left - w + 4);
      top = fromRect.top - 6;
    } else if (left + w > W - 8) left = Math.max(8, x - w);
    if (top + h > H - 8) top = Math.max(8, H - h - 8);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.transformOrigin = fromRect ? (left < fromRect.left ? "top right" : "top left") : `${x >= left + w - 2 ? "right" : "left"} top`;
    const p = { el, items, index: -1, level };
    el.addEventListener("pointermove", (e) => { const b = e.target.closest(".cm-item"); if (b && !b.disabled) hover(p, Number(b.dataset.i), true); });
    el.addEventListener("click", (e) => { const b = e.target.closest(".cm-item"); if (b && !b.disabled) activate(p, Number(b.dataset.i)); });
    el.addEventListener("pointerdown", (e) => e.preventDefault());
    panels.push(p);
    return p;
  }
  let subTimer = 0;
  function hover(p, i, fromMouse) {
    if (p.index === i && (!fromMouse || panels[panels.indexOf(p) + 1])) return;
    p.index = i;
    p.el.querySelectorAll(".cm-item").forEach((b) => b.classList.toggle("on", Number(b.dataset.i) === i));
    // 더 깊은 하위 메뉴는 닫는다
    const at = panels.indexOf(p);
    clearTimeout(subTimer);
    const it = p.items[i];
    const close = () => { while (panels.length > at + 1) panels.pop().el.remove(); };
    if (it?.sub && !it.disabled) {
      const open = () => { close(); const b = p.el.querySelector(`[data-i="${i}"]`); const sp = renderPanel(typeof it.sub === "function" ? it.sub() : it.sub, 0, 0, p.level + 1, b.getBoundingClientRect()); if (!fromMouse) focusFirst(sp); };
      if (fromMouse) subTimer = setTimeout(open, 120); else open();
    } else if (fromMouse) subTimer = setTimeout(close, 160);
    else close();
  }
  function focusFirst(p) { const i = p.items.findIndex((it) => it !== "-" && !it.title && !it.disabled); if (i >= 0) hover(p, i, false); }
  function activate(p, i) {
    const it = p.items[i];
    if (!it || it.disabled) return;
    if (it.sub) { hover(p, i, false); return; }
    const rect = p.el.querySelector(`[data-i="${i}"]`)?.getBoundingClientRect();
    const a = rect ? anchorAt(rect.left, rect.top) : anchorAt(lastXY[0], lastXY[1]);
    close();
    if (it.keep !== true) MG.restoreRange();
    Promise.resolve().then(() => it.run?.(a)).then(() => setTimeout(() => R()?.reflect?.(), 30)).catch(MG.report);
  }
  function close() {
    clearTimeout(subTimer);
    for (const p of panels) p.el.remove();
    panels = [];
    root.hidden = true;
  }
  let lastXY = [0, 0];
  function open(items, x, y) {
    close();
    MG.hidePopover?.();
    MG.hideSelbar?.();
    lastXY = [x, y];
    root.hidden = false;
    renderPanel(items, x, y, 0, null);
  }
  document.addEventListener("pointerdown", (e) => { if (!root.hidden && !root.contains(e.target)) close(); }, true);
  window.addEventListener("blur", close);
  window.addEventListener("resize", close);
  MG.canvas.addEventListener("scroll", close, { passive: true });
  document.addEventListener("keydown", (e) => {
    if (root.hidden) return;
    const p = panels[panels.length - 1];
    const step = (d) => {
      const n = p.items.length;
      let i = p.index;
      for (let k = 0; k < n; k++) { i = (i + d + n) % n; const it = p.items[i]; if (it !== "-" && !it.title && !it.disabled) break; }
      hover(p, i, false);
      if (panels[panels.length - 1] !== p) { panels.pop().el.remove(); }
    };
    if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowUp") step(-1);
    else if (e.key === "ArrowRight") { if (p.items[p.index]?.sub) hover(p, p.index, false); }
    else if (e.key === "ArrowLeft" || (e.key === "Escape" && panels.length > 1)) { if (panels.length > 1) { panels.pop().el.remove(); } else if (e.key === "Escape") close(); }
    else if (e.key === "Escape") close();
    else if (e.key === "Enter" || e.key === " ") { if (p.index >= 0) activate(p, p.index); }
    else if (e.key === "Tab") close();
    else if (/^[a-z0-9]$/i.test(e.key) && !e.ctrlKey && !e.altKey) {
      const i = p.items.findIndex((it) => it && it.key && it.key.toLowerCase() === e.key.toLowerCase() && !it.disabled);
      if (i >= 0) activate(p, i); else return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  // ---------------------------------------------------------------- 항목 만들기
  const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const author = () => R()?.prefs?.author || "나";
  const markHTML = (tag, text) => `<${tag} class="trk-${tag}" data-author="${esc(author())}" data-time="${stamp()}">${esc(text)}</${tag}>`;
  function selectionRange() { const r = MG.restoreRange(); return r && editor.contains(r.commonAncestorContainer) ? r : null; }
  function askText(title, lead, ok, cb, value = "") {
    MG.simpleSheet({ glyph: "proof", title, lead, ok, body: `<label class="field"><span>글자</span><input class="input" name="t" value="${esc(value)}" autofocus></label>`, onSubmit: (d) => { const t = String(d.get("t") || ""); if (!t) throw new Error("글자를 적어 주세요."); cb(t); } });
  }
  function proofMarks(hasSel) {
    const Rv = window.MGReview;
    return [
      { label: "지움표", key: "D", icon: "trash", disabled: !hasSel, run: () => { const r = selectionRange(); if (!r) return; MG.record(); Rv.markDeleted(r); MG.commit(); MG.toast("지울 곳을 표시했어요. 변경 추적에서 적용하면 지워져요."); } },
      { label: "넣음표…", key: "I", icon: "textAppend", run: () => askText("넣음표", "커서 자리에 넣을 글자를 표시해요.", "표시", (t) => { MG.restoreRange(); MG.record(); MG.insertHTML(markHTML("ins", t)); MG.commit(); }) },
      { label: "고침표…", key: "C", icon: "rename", disabled: !hasSel, run: () => { const r = selectionRange(); if (!r) return; const old = r.toString(); askText("고침표", `‘${old.slice(0, 30)}’을(를) 무엇으로 고칠지 표시해요.`, "표시", (t) => { const x = MG.restoreRange(); MG.record(); const { last } = Rv.markDeleted(x); if (last) { const y = document.createRange(); y.setStartAfter(last); y.collapse(true); MG.selectRange(y); } MG.insertHTML(markHTML("ins", t)); MG.commit(); }, old); } },
      { label: "띄움표", key: "S", icon: "spacingWide", run: () => { MG.restoreRange(); MG.record(); MG.insertHTML(markHTML("ins", " ")); MG.commit(); } },
      { label: "붙임표", key: "J", icon: "spacingNarrow", run: () => {
        let r = selectionRange(); if (!r) return;
        if (r.collapsed) { const c = r.startContainer, o = r.startOffset; if (c.nodeType === 3 && c.data[o] === " ") { r = document.createRange(); r.setStart(c, o); r.setEnd(c, o + 1); } else if (c.nodeType === 3 && c.data[o - 1] === " ") { r = document.createRange(); r.setStart(c, o - 1); r.setEnd(c, o); } else { MG.toast("붙일 띄어쓰기 바로 옆에 커서를 두세요.", "warn"); return; } }
        else if (!/^\s+$/.test(r.toString())) { MG.toast("붙일 띄어쓰기만 골라 주세요.", "warn"); return; }
        MG.record(); Rv.markDeleted(r); MG.commit();
      } },
      "-",
      { label: "메모 고침표", key: "M", icon: "noteAdd", run: () => MG.insertNote("comment") },
    ];
  }
  function fillItems() {
    const d = new Date();
    const date = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
    const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const page = Number((document.getElementById("sb-pages")?.textContent.match(/(\d+)/) || [])[1]) || 1;
    const ins = (t) => () => { MG.restoreRange(); MG.record(); MG.insertHTML(esc(t)); MG.commit(); };
    return [
      { label: `오늘 날짜 · ${date}`, key: "D", icon: "calendar", run: ins(date) },
      { label: `지금 시각 · ${time}`, key: "T", icon: "calendar", run: ins(time) },
      { label: "날짜·시간 모양 고르기…", key: "F", icon: "calendar", run: (a) => tool("insert", "date")?.run(a) },
      "-",
      { label: `문서 제목 · ${(MG.doc.title || "제목 없는 문서").slice(0, 18)}`, key: "N", icon: "doc", run: ins(MG.doc.title || "제목 없는 문서") },
      { label: `쪽 번호 · ${page}`, key: "P", icon: "pageNumber", run: ins(String(page)) },
      { label: `전체 쪽 수 · ${MG.ui.pages || 1}`, key: "A", icon: "pageNumber", run: ins(String(MG.ui.pages || 1)) },
      { label: `글쓴이 · ${author()}`, key: "W", icon: "rename", run: ins(author()) },
    ];
  }
  function privacyItems(hasSel) {
    return [
      { label: "개인 정보 찾기", key: "F", icon: "shield", run: () => MG.privacyCheck() },
      { label: "찾아서 감추기…", key: "P", icon: "mask", run: (a) => tool("security", "privacy")?.run(a) },
      { label: "고른 글자 감추기", key: "S", icon: "eyeOff", disabled: !hasSel, run: () => {
        const r = selectionRange(); if (!r || r.collapsed) return;
        const t = r.toString();
        MG.record(); MG.exec("insertText", t.replace(/[^\s]/g, "●")); MG.commit();
        MG.toast(`${t.replace(/\s/g, "").length}자를 ●로 감췄어요.`);
      } },
    ];
  }
  function translateItems(hasSel) {
    // 언어를 골라 옮긴다(사용자 요청 2026-11-29). 목록에 없으면 ‘다른 언어…’에서 고르거나 적는다
    const go = (lang) => () => { localStorage.setItem("mg.translateLang", lang); return MG.runAI({ action: "translate", lang }); };
    const last = localStorage.getItem("mg.translateLang");
    const base = [["영어", "E"], ["한국어", "K"], ["일본어", "J"], ["중국어(간체)", "C"], ["중국어(번체)", "T"], ["스페인어", "S"], ["프랑스어", "F"], ["독일어", "G"], ["베트남어", "V"]];
    const list = last && !base.some(([l]) => l === last) ? [[last, "L"], ...base] : base;
    return [
      ...list.map(([l, key]) => ({ label: `${l}로`, key, icon: "globe", run: go(l) })),
      "-",
      { label: "다른 언어…", key: "O", icon: "globe", run: () => MG.runAI({ action: "translate" }) },
    ];
  }
  function trackItems() {
    const Rv = window.MGReview;
    const marks = editor.querySelectorAll("ins.trk-ins, del.trk-del").length;
    return [
      { label: Rv?.trk?.on ? "변경 내용 추적 끄기" : "변경 내용 추적 켜기", key: "T", icon: "trackChanges", checked: !!Rv?.trk?.on, run: () => Rv.startTracking() },
      "-",
      { label: "적용", key: "A", icon: "check", disabled: !marks, run: () => Rv.resolveSome(true, false) },
      { label: "되돌림", key: "R", icon: "close", disabled: !marks, run: () => Rv.resolveSome(false, false) },
      { label: "이전 변경", key: "P", icon: "chevronUp", disabled: !marks, run: () => Rv.nextChange(-1) },
      { label: "다음 변경", key: "N", icon: "chevronDown", disabled: !marks, run: () => Rv.nextChange(1) },
      "-",
      { label: "모두 적용", icon: "checkAll", disabled: !marks, run: () => Rv.resolveSome(true, true) },
      { label: "모두 되돌림", icon: "close", disabled: !marks, run: () => Rv.resolveSome(false, true) },
    ];
  }
  function asCharItem(el) {
    return { label: "글자처럼 취급", icon: "text", checked: !!window.MGObjects?.isAsChar(el), run: () => window.MGObjects?.toggleAsChar(el) };
  }
  function tableItems(cell) {
    const op = (o) => () => { MG.record(); R().tableOp(o); };
    const t = (id) => (a) => tool("table", id)?.run(a);
    return [
      { label: "표 선택", icon: "table", sub: window.MGObjects?.tableSelectionItems(cell) },
      { label: "줄·칸 넣기", key: "I", icon: "rowBelow", sub: [
        { label: "위에 줄", icon: "rowAbove", run: op("rowAbove") }, { label: "아래에 줄", icon: "rowBelow", run: op("rowBelow") },
        { label: "왼쪽에 칸", icon: "colLeft", run: op("colLeft") }, { label: "오른쪽에 칸", icon: "colRight", run: op("colRight") },
      ] },
      { label: "줄·칸 지우기", key: "E", icon: "rowDel", sub: [{ label: "줄 지우기", icon: "rowDel", run: op("rowDel") }, { label: "칸 지우기", icon: "colDel", run: op("colDel") }] },
      { label: "셀 합치기", key: "J", icon: "merge", run: t("merge") },
      { label: "셀 나누기", key: "S", icon: "split", run: t("split") },
      { label: "셀 테두리…", icon: "tableStyle", run: t("cellborder") },
      { label: "표 속성", key: "Q", icon: "tableStyle", sub: [
        asCharItem(cell?.closest("table")),
        { label: "표 모양…", icon: "tableStyle", run: t("tstyle") },
        { label: "셀 배경…", icon: "fill", run: t("cellbg") },
        { label: "계산식…", icon: "calc", run: t("calc") },
        { label: "표를 차트로", icon: "chart", run: t("tochart") },
        "-",
        { label: "표 지우기", icon: "tableDel", danger: true, run: t("tableDel") },
      ] },
    ];
  }
  function objectItems(el) {
    const kind = el.tagName === "IMG" ? "image" : el.classList.contains("mg-chart") ? "chart" : "shape";
    const name = { image: "그림", chart: "차트", shape: "도형" }[kind];
    const rot = (o) => () => window.MGRotate?.rotate(el, o);
    const t = (tab, id) => (a) => tool(tab, id)?.run(a);
    const shapeUpd = (patch) => () => window.MGShape?.update(el, patch);
    const sizeSub = kind === "image" ? [["s25", "25%"], ["s50", "50%"], ["s75", "75%"], ["s100", "본문 폭"], ["sauto", "원래 크기"]].map(([id, l]) => ({ label: l, run: t("image", id) }))
      : kind === "chart" ? [{ label: "크기 고르기…", run: t("chart", "csize") }, { label: "높이 고르기…", run: t("chart", "cratio") }]
        : [{ label: "크기…", run: () => { const d = window.MGShape.dataOf(el); MG.simpleSheet({ glyph: "paperSize", title: "도형 크기", ok: "적용", body: `<div class="field-grid"><label class="field"><span>너비(px)</span><input class="input" name="w" type="number" min="16" max="1200" value="${d.w}"></label><label class="field"><span>높이(px)</span><input class="input" name="h" type="number" min="4" max="1600" value="${d.h}"></label></div>`, onSubmit: (f) => window.MGShape.update(el, { w: Number(f.get("w")) || d.w, h: Number(f.get("h")) || d.h }) }); } }];
    const placeSub = kind === "image" ? [asCharItem(el), ...[["il", "왼쪽(글 어울림)"], ["ic", "가운데"], ["ir", "오른쪽(글 어울림)"]].map(([id, l]) => ({ label: l, run: t("image", id) }))]
      : kind === "chart" ? [asCharItem(el), ...[["cleft", "왼쪽"], ["ccenter", "가운데"], ["cright", "오른쪽"], ["cwrap", "글 감싸기"]].map(([id, l]) => ({ label: l, run: t("chart", id) }))]
        : [["", "글자처럼 취급"], ["left", "왼쪽(글 어울림)"], ["center", "가운데"], ["right", "오른쪽(글 어울림)"]].map(([v, l]) => ({ label: l, run: shapeUpd({ align: v }) }));
    return [
      { title: name },
      { label: "회전", key: "R", icon: "rotateRight", sub: [
        { label: "오른쪽으로 90°", icon: "rotateRight", run: rot("right") }, { label: "왼쪽으로 90°", icon: "rotateLeft", run: rot("left") },
        "-", { label: "좌우 대칭", icon: "flipH", run: rot("flipH") }, { label: "상하 대칭", icon: "flipV", run: rot("flipV") },
        "-", { label: "회전·대칭 없애기", icon: "refresh", run: rot("reset") },
      ] },
      { label: "크기", key: "Z", icon: "paperSize", sub: sizeSub },
      { label: "배치", key: "W", icon: "imgCenter", sub: placeSub },
      ...(kind === "chart" ? [{ label: "자료 편집…", icon: "table", run: t("chart", "cdata") }] : []),
      ...(kind === "image" ? [{ label: "그림 바꾸기…", icon: "photo", run: t("image", "ireplace") }] : []),
      { label: `${name} 지우기`, icon: "trash", danger: true, run: () => window.MGObjects?.confirmRemove([el]) },
    ];
  }
  function linkItems(a) {
    return [
      { label: "링크 열기", key: "O", icon: "external", run: () => window.MGLinks.open(a) },
      { label: "링크 고치기…", key: "E", icon: "link", run: () => { const r = document.createRange(); r.selectNodeContents(a); MG.selectRange(r); MG.rememberRange(); MG.insertLink(); }, keep: true },
      { label: "링크 지우기", key: "U", icon: "close", run: () => { MG.record(); a.replaceWith(...a.childNodes); MG.commit(); } },
    ];
  }
  function spellItems(issue) {
    return [
      { title: `${issue.type === "spelling" ? "맞춤법" : issue.type === "style" ? "어색한 표현" : "띄어쓰기"} · ${issue.message}` },
      { label: issue.replacement, icon: "check", strong: true, run: () => MG.liveProof.apply(issue.target, issue.replacement), keep: true },
      { label: "이 문서에서 무시", icon: "eyeOff", run: () => MG.liveProof.dismiss(issue), keep: true },
    ];
  }

  // 맥 맞춤법 사전이 빨간 밑줄을 그은 낱말: 고칠 말·사전에 추가
  function osSpellItems(spell) {
    const fix = word => () => MG.liveProof.apply(spell.target, word);
    return [
      { title: `맞춤법(맥 사전) · ‘${spell.word}’` },
      ...(spell.suggestions.length ? spell.suggestions.map((w, i) => ({ label: w, icon: i ? undefined : "check", strong: !i, run: fix(w), keep: true })) : [{ title: "고칠 말 제안이 없어요" }]),
      { label: "사전에 추가(밑줄 지우기)", icon: "eyeOff", run: () => MG.host.spell?.addWord(spell.word) },
      { label: "한국어 사전에서 찾기", icon: "summary", run: () => window.MGDictionary?.open(spell.word) },
    ];
  }
  function build({ issue, link, table, obj, hasSel, spell }) {
    const items = [];
    if (spell?.word && !issue) items.push(...osSpellItems(spell), "-");
    if (issue) items.push(...spellItems(issue), "-");
    if (link) items.push(...linkItems(link), "-");
    if (obj) items.push(...objectItems(obj), "-");
    if (hasSel && !obj && !window.MGClipboard.activeCells()) items.push(
      { label: "문장 다듬기", icon: "wand", run: () => MG.polishSelection() }
    );
    if (hasSel) items.push(
      { label: "오려 두기", key: "X", icon: "cut", shortcut: "Ctrl+X", run: () => tool("edit", "cut").run() },
      { label: "복사하기", key: "O", icon: "copy", shortcut: "Ctrl+C", keep: true, run: () => tool("edit", "copy").run() }
    );
    items.push(
      { label: "붙이기", key: "P", icon: "paste", shortcut: "Ctrl+V", run: () => pasteFromClipboard("rich") },
      { label: "서식 맞춰 붙이기", key: "W", icon: "pastePlain", shortcut: "Ctrl+Shift+V", run: () => pasteFromClipboard("match") },
      { label: "문자표", key: "C", icon: "symbol", shortcut: "Ctrl+F10", run: () => MG.insertSymbol() },
      "-",
      { label: "인쇄", key: "R", icon: "print", shortcut: "Alt+P", run: () => MG.printDoc() },
      "-",
    );
    if (table) {
      items.push({ title: "표" });
      if (window.MGClipboard.activeCells()) items.push({ label: "고른 칸 내용 지우기", icon: "trash", shortcut: "Delete", run: () => window.MGTableKeys.clearBlock() });
      items.push(...tableItems(table), "-");
    }
    items.push(
      { label: "글자 모양", key: "L", icon: "charShape", shortcut: "Alt+L", run: (a) => tool("edit", "charshape")?.run(a) },
      { label: "문단 모양", key: "M", icon: "paraShape", shortcut: "Alt+T", run: (a) => tool("edit", "parashape")?.run(a) },
      { label: "스타일", key: "S", icon: "styles", shortcut: "F6", run: (a) => tool("edit", "styles")?.run(a) },
      { label: "글머리표 및 문단 번호", key: "N", icon: "listNumber", sub: [
        { label: "문단 번호…", icon: "listNumber", run: (a) => tool("format", "numbering")?.run(a) },
        { label: "글머리표…", icon: "listBullet", run: (a) => tool("format", "bullets")?.run(a) },
        "-",
        { label: "목록 없애기", icon: "close", run: () => { MG.restoreRange(); if (document.queryCommandState("insertUnorderedList")) MG.exec("insertUnorderedList"); else if (document.queryCommandState("insertOrderedList")) MG.exec("insertOrderedList"); } },
      ] },
      "-",
      { label: "하이퍼링크", key: "Y", icon: "link", shortcut: "Ctrl+K,H", run: () => MG.insertLink() },
      { label: "새 메모", key: "T", icon: "noteAdd", run: () => MG.insertNote("comment") },
      { label: "채우기", key: "I", icon: "textAppend", sub: fillItems },
      { label: "교정 부호 넣기", key: "V", icon: "proof", sub: () => proofMarks(hasSel) },
      { label: "개인 정보 보호", key: "A", icon: "shield", sub: () => privacyItems(hasSel) },
      "-",
      { label: "번역", key: "B", icon: "globe", sub: () => translateItems(hasSel) },
      "-",
      { label: "변경 추적", key: "K", icon: "trackChanges", sub: trackItems },
      "-",
      { label: "단어 뜻 알아보기", key: "D", icon: "summary", shortcut: "F12", disabled: !wordAt(), run: () => lookup() },
    );
    // 붙이기 줄에 같은 글자(V)가 둘이면 교정 부호 쪽 글자를 비운다
    const seen = new Set();
    for (const it of items) if (it && it.key) { if (seen.has(it.key)) it.key = null; else seen.add(it.key); }
    return items;
  }

  // ---------------------------------------------------------------- 단어 뜻 알아보기(F12)
  function wordAt() {
    const r = MG.activeRange() || MG.ui.lastRange;
    if (!r || !editor.contains(r.commonAncestorContainer)) return "";
    if (!r.collapsed) return r.toString().trim().slice(0, 40);
    const n = r.startContainer;
    if (n.nodeType !== 3) return "";
    const t = n.data, o = r.startOffset;
    let s = o, e = o;
    while (s > 0 && /[\p{L}\p{N}]/u.test(t[s - 1])) s--;
    while (e < t.length && /[\p{L}\p{N}]/u.test(t[e])) e++;
    return t.slice(s, e);
  }
  async function lookup() {
    if (window.MGDictionary) return window.MGDictionary.open();
    MG.toast("사전을 불러오지 못했습니다. 프로그램을 다시 열어 주세요.", "warn");
  }

  // ---------------------------------------------------------------- 열기
  function openAt(x, y, target, keepSelection = false, spell = null, keyboard = false) {
    MG.refreshProof?.();
    const sel = window.getSelection();
    let r = sel.rangeCount ? sel.getRangeAt(0) : null;
    const caret = keyboard ? r : document.caretRangeFromPoint(x, y);
    const block = window.MGClipboard.activeCells();
    if (block?.cells.includes(cellAt(target))) keepSelection = true;
    else if (block && !keepSelection && target) window.MGObjects.clearCells();
    const obj = target?.closest?.("img, .mg-shape, .mg-chart");
    if (obj && editor.contains(obj)) {
      if (obj.tagName === "IMG") R()?.selectImage?.(obj); else window.MGObjects?.select(obj);
    } else if (!keepSelection && caret && editor.contains(caret.startContainer) && (!r || r.collapsed || !r.isPointInRange(caret.startContainer, caret.startOffset))) {
      // 고른 곳 밖을 누르면 커서를 그 자리로 옮긴다(한글처럼)
      MG.selectRange(caret);
      r = caret;
    }
    MG.rememberRange();
    r = MG.activeRange() || r;
    const hasSel = !!window.MGClipboard.activeCells() || !!(r && !r.collapsed && r.toString().trim());
    const issue = !block && MG.liveProof.at(caret, keyboard ? null : x, keyboard ? null : y);
    const link = target?.closest?.("a[href]");
    const table = (r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement)?.closest?.("td,th")) || target?.closest?.("td,th");
    open(build({ issue, spell, link: link && editor.contains(link) ? link : null, table: table && editor.contains(table) ? table : null, obj: obj && editor.contains(obj) ? obj : null, hasSel }), x, y);
  }
  // 선택한 칸 위에서 보조 단추를 누르면 브라우저가 먼저 낱말로 선택을 바꾸지 않도록 한다.
  editor.addEventListener("mousedown", e => {
    if (e.button === 2 && window.MGClipboard.activeCells()?.cells.includes(cellAt(e.target))) e.preventDefault();
  }, true);
  editor.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented || e.target.closest?.("input, textarea")) return;
    const osSpell = !!(MG.host.spell && editor.spellcheck && e.clientX && !window.MGClipboard.activeCells() && !e.target.closest?.("img, .mg-shape, .mg-chart"));
    if (!osSpell) e.preventDefault();
    e.stopImmediatePropagation();
    const selection = window.getSelection();
    if (window.mungyeol?.platform === "android" && (e.pointerType === "touch" || e.sourceCapabilities?.firesTouchEvents) &&
        selection.rangeCount && !selection.isCollapsed && selection.toString().trim() &&
        !e.target.closest("img, .mg-shape, .mg-chart")) {
      MG.rememberRange();
      MG.placeSelbar();
      return;
    }
    // 메뉴 키·Shift+F10으로 연 때는 커서 자리에 띄우고 첫 항목을 고른다
    if (!e.clientX && !e.clientY) {
      const rr = MG.activeRange();
      const rect = rr && (rr.getClientRects()[0] || rr.getBoundingClientRect());
      openAt(rect ? rect.left : 200, rect ? rect.bottom + 4 : 200, rr?.startContainer?.parentElement, true, null, true);
      if (panels[0]) focusFirst(panels[0]);
      return;
    }
    // 맥 맞춤법 사전을 쓸 때는 기본 동작을 막지 않고, 메인이 알려 주는 틀린 낱말을 받아 메뉴를 연다
    if (osSpell) {
      const x = e.clientX, y = e.clientY;
      const word = MG.liveProof.nativeAt(document.caretRangeFromPoint(x, y), x, y);
      const wait = { x, y, target:e.target, word, turn:MG.doc.turn };
      pendingSpell = wait;
      setTimeout(() => { if (pendingSpell === wait) finishSpell(); }, 250);
      return;
    }
    openAt(e.clientX, e.clientY, e.target);
  }, true);
  let pendingSpell = null;
  async function finishSpell(p) {
    const wait = pendingSpell;
    if (!wait || wait.busy) return;
    wait.busy = true;
    const target = wait.word;
    let spell = null;
    if (target && MG.liveProof.valid(target) && MG.liveProof.hit(target.range, wait.x, wait.y)) {
      const word = target.original;
      const native = p?.word === word;
      const picks = native && p.suggestions?.length ? p.suggestions.map(String) : MG.liveProof.nativePicks(word);
      const suggestions = Array.isArray(picks) ? picks : await Promise.race([picks,new Promise(resolve => setTimeout(() => resolve([]), 180))]);
      if ((native || suggestions.length) && MG.liveProof.valid(target) && MG.liveProof.hit(target.range, wait.x, wait.y)) spell = { target, word, suggestions };
    }
    if (pendingSpell !== wait) return;
    pendingSpell = null;
    if (wait.turn !== MG.doc.turn || !editor.contains(wait.target)) return;
    openAt(wait.x, wait.y, wait.target, false, spell);
  }
  document.addEventListener("pointerdown", () => { pendingSpell = null; }, true);
  document.addEventListener("keydown", () => { pendingSpell = null; }, true);
  window.addEventListener("blur", () => { pendingSpell = null; });
  editor.addEventListener("input", () => { pendingSpell = null; });
  MG.host.spell?.onContext?.(finishSpell);

  // ---------------------------------------------------------------- 단축키(한글과 같게)
  document.addEventListener("keydown", (e) => {
    if (!root.hidden || document.getElementById("sheet")?.open) return;
    const inEd = editor.contains(e.target) || e.target === document.body;
    if (!inEd) return;
    let run = null;
    if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
      if (e.code === "KeyP") run = () => MG.printDoc();
      else if (e.code === "KeyL") run = (a) => tool("edit", "charshape")?.run(a);
      else if (e.code === "KeyT") run = (a) => tool("edit", "parashape")?.run(a);
    } else if (e.key === "F12" && !e.ctrlKey && !e.altKey && !e.shiftKey) run = () => lookup();
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    MG.rememberRange();
    const rr = MG.activeRange();
    const rect = rr ? (rr.getClientRects()[0] || rr.getBoundingClientRect()) : null;
    Promise.resolve().then(() => run(anchorAt(rect ? rect.left : 200, rect ? rect.bottom : 200))).catch(MG.report);
  }, true);

  // 편집 탭 붙이기 메뉴에 '서식 맞춰 붙이기'를 더한다
  document.addEventListener("mg:ready", () => {
    if (window.mungyeol?.platform === "android") {
      const group = document.querySelector("#selbar .selbar-actions");
      group.insertAdjacentHTML("afterbegin", `<button type="button" data-selection-copy title="복사하기" aria-label="복사하기">${icon("copy")}</button>`);
      group.insertAdjacentHTML("beforeend", `<button type="button" data-selection-more title="선택 메뉴 더 보기" aria-label="선택 메뉴 더 보기" aria-haspopup="menu">${icon("ellipsis")}</button>`);
      const copy = group.querySelector("[data-selection-copy]");
      const more = group.querySelector("[data-selection-more]");
      for (const button of [copy, more]) button.addEventListener("pointerdown", event => event.preventDefault());
      copy.addEventListener("click", () => window.MGClipboard.copySelection());
      more.addEventListener("click", () => {
        const range = MG.activeRange();
        if (!range) return;
        const bounds = more.getBoundingClientRect();
        const target = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
        openAt(bounds.left, bounds.bottom + 4, target, true);
      });
    }
    const t = tool("edit", "paste");
    if (!t) return;
    t.menu = (a) => MG.showMenu(a, [
      { label: "붙이기", icon: "paste", key: "Ctrl+V", run: () => pasteFromClipboard("rich") },
      { label: "서식 맞춰 붙이기", icon: "pastePlain", key: "Ctrl+Shift+V", run: () => pasteFromClipboard("match") },
    ]);
  });

  window.MGContext = { open: openAt, close, pasteMatch, pasteFromClipboard, lookup, preparePaste, fixSpaceBoxes, fixWordBoxes };
})();
