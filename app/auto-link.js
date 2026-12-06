// Promote only the URL immediately before a native paragraph/line break. Let
// the browser perform Enter so table cells, lists and Korean IME keep working.
(() => {
  "use strict";
  const MG = window.MG;
  if (!MG) return;
  const { editor } = MG, breaks = new Set(["insertParagraph", "insertLineBreak"]);
  const blockTags = "p,div,li,h1,h2,h3,h4,h5,h6,td,th,blockquote";
  const protectedText = "a,pre,code,[contenteditable=false],.locked,.inline-note,.mg-temp,del.trk-del";
  const barrier = "br,hr,img,table,figure,input,textarea,button,script,style,svg," + protectedText;
  const LIMIT = 8192;
  let pending = null, composing = false;

  // Accept https://, www. and ordinary bare web domains, without treating
  // filenames or email address suffixes as web links.
  const urlToken = /(?:^|[\s(<\[{"'“‘〈《]|\bURL[:：])((?:(?:https?:\/\/|www\.)[^\s<>"'“”‘’〈〉《》]+|(?:[\p{L}\p{N}-]+\.)+(?:com|org|net|edu|gov|mil|io|ai|kr|한국|co|jp|uk|de|fr|ca|au|info|museum|dev|app)(?=[/?#\s.,;:!?)\]}"'”’〉》]|$)(?:[/?#][^\s<>"'“”‘’〈〉《》]*)?))/giu;
  function webAddress(text) {
    const match = [...text.matchAll(urlToken)].at(-1);
    if (!match) return null;
    if (!/^[>"'”’〉》.,;:!?。)\]}]*$/u.test(text.slice(match.index + match[0].length))) return null;
    let label = match[1];
    // A closing parenthesis can be part of the address (e.g. Wikipedia).
    for (;;) {
      const tail = label.at(-1);
      if (/[.,;:!?。，、；：！？…]/u.test(tail)) { label = label.slice(0, -1); continue; }
      const open = { ")": "(", "]": "[", "}": "{" }[tail];
      if (open && label.split(tail).length > label.split(open).length) { label = label.slice(0, -1); continue; }
      break;
    }
    if (!label || label.includes("\\") || /[\u0000-\u001f\u007f]/.test(label)) return null;
    try {
      if (/^https?:\/{3}/i.test(label)) return null;
      const url = new URL(/^https?:\/\//i.test(label) ? label : "https://" + label);
      if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) return null;
      if (/^www\./i.test(label) && url.hostname.split(".").length < 3) return null;
      return { label, href: url.href, start: match.index + match[0].indexOf(match[1]) };
    } catch { return null; }
  }

  function wrap(span, href) {
    const link = document.createElement("a");
    link.setAttribute("href", href);
    link.style.color = "#0066cc";
    link.style.textDecorationLine = "underline";
    const address = span.extractContents();
    // Keep bold, italic and other run formatting. Give only the address the link color.
    for (const node of address.querySelectorAll("[style],font[color]")) {
      node.style.removeProperty("color");
      node.style.removeProperty("text-decoration-color");
      if (node.style.textDecorationLine === "none") node.style.removeProperty("text-decoration-line");
      if (node.tagName === "FONT") node.removeAttribute("color");
      if (!node.style.length) node.removeAttribute("style");
    }
    link.append(address);
    span.insertNode(link);
  }

  function recognizeExisting() {
    const ranges = window.MGTextRanges;
    if (!ranges) return;
    const blocks = MG.textBlocks();
    for (const div of editor.querySelectorAll("div")) {
      if (!div.querySelector(blockTags) && !div.closest("p,td,th,li")) blocks.push(div);
    }
    if (!blocks.length) blocks.push(editor);
    for (const block of blocks) {
      if (block.closest(protectedText) || !block.textContent.includes(".")) continue;
      const links = [];
      for (const {text,runs} of ranges.segments(block, protectedText)) {
        for (const token of text.matchAll(urlToken)) {
          const hit = webAddress(token[0]);
          if (!hit || hit.label.length > LIMIT) continue;
          const start = token.index + hit.start;
          const span = MG.rangeFor(runs,start,start + hit.label.length);
          if (span) links.push({span,href:hit.href});
        }
      }
      for (const {span,href} of links.reverse()) wrap(span,href);
    }
  }

  async function open(anchor) {
    const href = anchor.getAttribute("href");
    if (!href) return false;
    if (href.startsWith("#")) {
      const target = editor.querySelector("#" + CSS.escape(href.slice(1)));
      if (!target) { MG.toast("연결된 책갈피를 찾지 못했습니다.", "warn"); return false; }
      const range = document.createRange(); range.selectNodeContents(target); range.collapse(true);
      MG.selectRange(range);
      target.scrollIntoView({block:"center",behavior:"instant"});
      return true;
    }
    try {
      const result = await (MG.host.openDocumentLink || MG.host.openExternal)(href);
      if (result !== false) return true;
    } catch { /* The system may have no browser or mail handler. */ }
    MG.toast("이 링크를 열 수 없습니다. 주소와 연결 앱을 확인해 주세요.", "warn");
    return false;
  }
  function normalizeBookmarks(doc) {
    const mapped = new Map();
    for (const anchor of doc.body.querySelectorAll('a[href^="#"]')) {
      const fragment = anchor.getAttribute("href").slice(1);
      if (!fragment || /^bookmark-[\w-]+$/.test(fragment)) continue;
      let name;
      try { name = decodeURIComponent(fragment); } catch { continue; }
      if (name.length > 256 || /[\u0000-\u001f]/.test(name)) continue;
      let id = mapped.get(name);
      if (!id) {
        const target = doc.getElementById(name) || doc.getElementsByName(name)[0];
        if (!target || !doc.body.contains(target)) continue;
        id = "bookmark-word-" + Array.from(name, c => c.codePointAt(0).toString(16)).join("-");
        target.id = id; target.dataset.bookmark = name;
        mapped.set(name,id);
      }
      anchor.setAttribute("href","#" + id);
    }
  }
  let down = null;
  editor.addEventListener("pointerdown", event => {
    down = {anchor:event.target.closest("a[href]"), x:event.clientX, y:event.clientY};
  });
  editor.addEventListener("pointercancel", () => { down = null; });
  function activate(event, anchor) {
    event.preventDefault();
    if (event.button !== 0 || event.shiftKey || event.altKey || !window.getSelection()?.isCollapsed) return;
    if (event.detail > 0 && down && (down.anchor !== anchor || Math.hypot(event.clientX-down.x,event.clientY-down.y) > 6)) return;
    void open(anchor);
  }
  window.MGLinks = { recognizeExisting, normalizeBookmarks, open, activate };

  // Walk backwards through inline font runs, never across links, objects, or
  // a paragraph. Track text-node offsets so wrapping does not flatten styles.
  function proposal() {
    const r = MG.activeRange();
    if (!r?.collapsed || !editor.contains(r.startContainer)) return null;
    const node = r.startContainer;
    const el = node.nodeType === 3 ? node.parentElement : node;
    if (!el || el.closest(protectedText)) return null;
    const block = el.closest(blockTags) || editor;
    if (block !== editor && !editor.contains(block)) return null;
    const previous = n => {
      while (n && n !== block) { if (n.previousSibling) return n.previousSibling; n = n.parentNode; }
      return null;
    };
    const pieces = [];
    let cur = node.nodeType === 3 ? node : node.childNodes[r.startOffset - 1] || previous(node);
    let count = 0;
    const next = n => {
      while (n && n !== block) { if (n.nextSibling) return n.nextSibling; n = n.parentNode; }
      return null;
    };
    let following = node.nodeType === 3 && r.startOffset < node.length ? node : node.nodeType === 1 && node.childNodes[r.startOffset] || next(node);
    while (following) {
      if (following.nodeType === 1) {
        if (following.matches(barrier) || following.matches(blockTags)) break;
        if (following.firstChild) { following = following.firstChild; continue; }
      } else if (following.nodeType === 3 && following.length) {
        if (/\S/u.test(following.data.charAt(following === node ? r.startOffset : 0))) return null;
        break;
      }
      following = next(following);
    }
    while (cur && count < LIMIT) {
      if (cur.nodeType === 1) {
        if (cur.matches(barrier) || cur.matches(blockTags)) break;
        if (cur.lastChild) { cur = cur.lastChild; continue; }
      } else if (cur.nodeType === 3) {
        const end = cur === node ? r.startOffset : cur.length;
        const start = Math.max(0, end - (LIMIT - count)), chunk = cur.data.slice(start, end);
        if (chunk) { pieces.unshift({ node: cur, start, chunk }); count += chunk.length; }
        if (/\s/u.test(chunk) || start) break;
      }
      cur = previous(cur);
    }
    if (count >= LIMIT) return null;
    const hit = webAddress(pieces.map(x => x.chunk).join(""));
    if (!hit) return null;
    const span = document.createRange();
    let offset = 0;
    for (const p of pieces) {
      const end = offset + p.chunk.length;
      if (offset <= hit.start && hit.start < end) span.setStart(p.node, p.start + hit.start - offset);
      const stop = hit.start + hit.label.length;
      if (offset < stop && stop <= end) { span.setEnd(p.node, p.start + stop - offset); break; }
      offset = end;
    }
    return { ...hit, span, turn: MG.doc.turn };
  }

  editor.addEventListener("compositionstart", () => { composing = true; pending = null; });
  editor.addEventListener("compositionend", () => { composing = false; });
  editor.addEventListener("beforeinput", event => {
    pending = null;
    if (!breaks.has(event.inputType) || composing || event.isComposing || event.defaultPrevented || MG.doc.settings.readOnly) return;
    pending = proposal();
    if (pending) { MG.record(); pending.depth = MG.history.undo.length; } // typed address is the single Undo baseline
  });
  editor.addEventListener("input", event => {
    const hit = pending; pending = null;
    if (!hit || !breaks.has(event.inputType) || hit.turn !== MG.doc.turn) return;
    const { span } = hit;
    if (!editor.contains(span.commonAncestorContainer) || span.toString() !== hit.label) return;
    wrap(span,hit.href);
    // Enter의 낱말 단위 되돌리기(app.js)가 링크 전 줄바꿈을 이미 한 단계로 적었으면, 그 단계를 링크까지 포함한 단계로 바꾼다.
    // 그래야 되돌리기 한 번에 줄바꿈과 링크가 함께 풀려 주소를 입력하던 때로 돌아간다.
    if (MG.history.undo.length === hit.depth + 1) MG.history.cur = null;
    MG.record();
  });
})();
