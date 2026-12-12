"use strict";
(() => {
  const MG = window.MG;
  if (!MG) return;
  const blocks = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "LI"]);
  const allowed = new Set([...blocks, "SPAN", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "SUP", "SUB", "BR", "UL", "OL", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "COLGROUP", "COL", "A", "IMG", "MARK"]);
  const transient = ".mg-temp,.mg-ai-draft,.mg-ai-imgwait,.mg-endnotes,.obj-frame,.tbl-grip,.tbl-cell-dot";
  const memoMarker = 'sup.inline-note[data-note-kind="comment"]';
  const memoAnchor = '.doc-style-comment-anchor[data-comment-id]';
  const inlineImage = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i;
  function cloneMemo(marker) {
    const copy = document.createElement("sup");
    copy.className = "inline-note";
    for (const name of ["noteKind", "note", "commentId", "author", "time", "commentThread", "commentNative"]) {
      if (marker.dataset[name] !== undefined) copy.dataset[name] = marker.dataset[name];
    }
    return copy;
  }
  const primary = value => (String(value || "").match(/"[^"]*"|'[^']*'|[^,]+/)?.[0] || "Arial").trim().replace(/^['"]|['"]$/g, "");
  const point = value => `${Math.round(parseFloat(value) * 0.75 * 10000) / 10000}pt`;
  const escapeRTF = text => String(text).split("").map(char => {
    const n = char.charCodeAt(0);
    if (char === "\\" || char === "{" || char === "}") return `\\${char}`;
    if (char === "\n") return "\\line ";
    if (char === "\r") return "";
    if (char === "\t") return "\\tab ";
    if (n < 32) return "";
    return n < 128 ? char : `\\u${n > 32767 ? n - 65536 : n}?`;
  }).join("");
  function color(value) {
    if (!value || /^(transparent|none)$/i.test(value) || !CSS.supports("color", value)) return null;
    const context = document.createElement("canvas").getContext("2d");
    context.fillStyle = "#000000";
    context.fillStyle = value;
    const parsed = context.fillStyle;
    if (/^#[a-f\d]{6}$/i.test(parsed)) return parsed.toUpperCase();
    const rgba = /rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)/.exec(parsed);
    if (!rgba || Number(rgba[4] ?? 1) === 0) return null;
    return "#" + rgba.slice(1, 4).map(value => Math.round(Number(value)).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function authorBackground(element, boundary) {
    const cell = /^(TD|TH)$/.test(element.tagName);
    for (let node = element; node && node !== boundary; node = node.parentElement) {
      if (!cell && /^(TD|TH|TABLE)$/.test(node.tagName)) break;
      let value = node.style?.backgroundColor || node.getAttribute?.("bgcolor");
      if (/var\(|currentcolor|^(inherit|unset)$/i.test(value || "")) value = getComputedStyle(node).backgroundColor;
      if (color(value)) return value;
      if (node.tagName === "MARK") return "#FFFF00";
    }
    return null;
  }
  function authorProperty(element, property, boundary) {
    for (let node = element; node && node !== boundary; node = node.parentElement) {
      if (node.style?.[property]) return node.style[property];
    }
    return "";
  }
  function noteBody(marker) {
    const kind = marker.dataset.noteKind;
    const template = new DOMParser().parseFromString(MG.doc.settings.noteStyles?.[kind] || '<p style="font-size:9pt;line-height:1.3"><br></p>', "text/html").querySelector("p");
    const html = marker.getAttribute("data-note-html") || `<p>${MG.esc(marker.getAttribute("data-note") || "")}</p>`;
    const body = new DOMParser().parseFromString(MG.sanitize(html), "text/html").body;
    if (template) for (const paragraph of body.querySelectorAll("p")) {
      for (const property of template.style) if (!paragraph.style.getPropertyValue(property)) paragraph.style.setProperty(property, template.style.getPropertyValue(property));
    }
    return MG.sanitize(body.innerHTML);
  }
  function prepareClone(source, clone, boundary) {
    const sourceChildren = [...source.childNodes], cloneChildren = [...clone.childNodes];
    for (let i = 0; i < sourceChildren.length; i++) if (sourceChildren[i].nodeType === 1) prepareClone(sourceChildren[i], cloneChildren[i], boundary);
    if (source.nodeType !== 1) return;
    if (source.matches(memoMarker)) { clone.replaceWith(cloneMemo(source)); return; }
    if (source.matches(transient) || /^(SCRIPT|STYLE|IFRAME|OBJECT|BUTTON|INPUT|TEXTAREA|SELECT|SVG|CANVAS)$/.test(source.tagName)) { clone.remove(); return; }
    if (!allowed.has(source.tagName)) { clone.replaceWith(...clone.childNodes); return; }
    const note = source.matches("sup[data-note-kind='footnote'],sup[data-note-kind='endnote']");
    const computed = getComputedStyle(note ? source.parentElement : source);
    const original = source.style;
    for (const attribute of [...clone.attributes]) if (!["rowspan", "colspan", "href", "src", "alt"].includes(attribute.name)) clone.removeAttribute(attribute.name);
    if (source.dataset.fontFace) clone.dataset.fontFace = source.dataset.fontFace;
    if (source.dataset.hwpChar && window.MGHwpChar?.read(source.dataset.hwpChar)) clone.dataset.hwpChar = source.dataset.hwpChar;
    if (source.matches(memoAnchor)) {
      clone.classList.add("doc-style-comment-anchor");
      clone.dataset.commentId = source.dataset.commentId;
    }
    if (clone.tagName === "A" && !/^(https?:|mailto:|#)/i.test(clone.getAttribute("href") || "")) clone.removeAttribute("href");
    if (clone.tagName === "IMG" && !inlineImage.test(clone.getAttribute("src") || "")) clone.removeAttribute("src");
    const style = clone.style;
    style.fontFamily = computed.fontFamily;
    style.fontSize = point(computed.fontSize);
    style.fontWeight = computed.fontWeight;
    style.fontStyle = computed.fontStyle;
    style.color = computed.color;
    if (computed.textDecorationLine !== "none") style.textDecoration = computed.textDecorationLine;
    if (computed.textEmphasisStyle && computed.textEmphasisStyle !== "none") {
      style.textEmphasisStyle = computed.textEmphasisStyle;
      style.textEmphasisPosition = computed.textEmphasisPosition;
    }
    if (computed.whiteSpace === "pre-wrap" || computed.whiteSpace === "pre") style.whiteSpace = computed.whiteSpace;
    if (authorProperty(source, "letterSpacing", boundary) && computed.letterSpacing !== "normal") style.letterSpacing = point(computed.letterSpacing);
    const stretch = authorProperty(source, "fontStretch", boundary);
    if (stretch) style.fontStretch = stretch;
    const background = authorBackground(source, boundary);
    if (background) style.backgroundColor = background;
    if (blocks.has(source.tagName)) {
      if (/^[01]$/.test(source.dataset.hwpKeepNext)) clone.dataset.hwpKeepNext = source.dataset.hwpKeepNext;
      style.textAlign = computed.textAlign;
      for (const property of ["marginLeft", "marginRight", "marginTop", "marginBottom", "textIndent"]) style[property] = point(computed[property]);
      const ratio = parseFloat(computed.lineHeight) / parseFloat(computed.fontSize);
      style.lineHeight = original.lineHeight || (Number.isFinite(ratio) ? String(Math.round(ratio * 10000) / 10000) : "normal");
      if (source.dataset.hwpLine && window.MGSpacing) {
        const { mode, value } = window.MGSpacing.read(source);
        if (mode === "minimum" || mode === "between") window.MGSpacing.apply(clone, mode, value);
      }
      // Paragraph borders are author data only when they are explicitly set.
      for (const side of ["Top", "Right", "Bottom", "Left"]) if (original[`border${side}Style`] && original[`border${side}Style`] !== "none") style[`border${side}`] = original[`border${side}`];
    }
    if (/^(TABLE|COL|TD|TH)$/.test(source.tagName)) style.width = point(computed.width);
    if (source.tagName === "TABLE") { style.borderCollapse = "collapse"; style.tableLayout = "fixed"; }
    if (/^(TD|TH)$/.test(source.tagName)) {
      style.verticalAlign = computed.verticalAlign;
      for (const side of ["Top", "Right", "Bottom", "Left"]) {
        style[`padding${side}`] = point(computed[`padding${side}`]);
        style[`border${side}`] = computed[`border${side}Style`] === "none" || !color(computed[`border${side}Color`]) ? "none" : `${point(computed[`border${side}Width`])} ${computed[`border${side}Style`]} ${computed[`border${side}Color`]}`;
      }
    }
    if (source.tagName === "IMG") { style.width = point(computed.width); style.height = point(computed.height); }
    if (note) { clone.dataset.clipNoteKind = source.dataset.noteKind; clone.dataset.clipNoteHtml = noteBody(source); }
  }
  function pathTo(node, root) {
    const path = [];
    while (node !== root) { path.unshift([...node.parentNode.childNodes].indexOf(node)); node = node.parentNode; }
    return path;
  }
  function atPath(root, path) { for (const index of path) root = root.childNodes[index]; return root; }
  function selectionFragment(range, boundary) {
    let root = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    while (root !== boundary && !blocks.has(root.tagName) && !/^(TABLE|TD|TH)$/.test(root.tagName)) root = root.parentElement;
    const clone = root.cloneNode(true);
    const container = document.createElement("div"); container.append(clone);
    const common = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    const commonClone = atPath(clone, pathTo(common, root));
    const selected = document.createRange();
    selected.setStart(atPath(clone, pathTo(range.startContainer, root)), range.startOffset);
    selected.setEnd(atPath(clone, pathTo(range.endContainer, root)), range.endOffset);
    prepareClone(root, clone, boundary);
    let fragment = selected.cloneContents();
    for (let ancestor = commonClone; ancestor && ancestor !== clone && clone.contains(ancestor); ancestor = ancestor.parentElement) {
      const wrapper = ancestor.cloneNode(false); wrapper.append(fragment); fragment = wrapper;
    }
    const output = document.createElement("div");
    if (root !== boundary && (blocks.has(root.tagName) || /^(TABLE|TD|TH)$/.test(root.tagName))) {
      const cell = /^(TD|TH)$/.test(root.tagName);
      // 칸 안 여러 문단을 다시 p로 감싸면 HTML을 읽는 순간 빈 문단이 덧붙는다.
      if (cell && fragment.querySelector?.("p,div,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote")) {
        output.append(fragment);
        return output;
      }
      const wrapper = cell ? document.createElement("p") : clone.cloneNode(false);
      if (cell) {
        for (const property of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "color", "letterSpacing", "textDecoration", "fontStretch", "textAlign"]) wrapper.style[property] = clone.style[property];
        if (clone.dataset.fontFace) wrapper.dataset.fontFace = clone.dataset.fontFace;
        wrapper.style.margin = "0pt";
      }
      wrapper.append(fragment); output.append(wrapper);
    } else output.append(fragment);
    return output;
  }
  function collectMemos(container, boundary) {
    const anchors = [...container.querySelectorAll(memoAnchor)].filter(el => el.textContent.length);
    const included = [...container.querySelectorAll(memoMarker)];
    if (!anchors.length && !included.length) return [];
    const markers = new Map([...boundary.querySelectorAll(memoMarker)].map(marker => [marker.dataset.commentId, marker]));
    const missing = new Set(anchors.map(el => el.dataset.commentId));
    for (const marker of included) missing.delete(marker.dataset.commentId);
    for (const id of missing) {
      const original = markers.get(id);
      if (!original) continue;
      const marker = cloneMemo(original);
      anchors.findLast(el => el.dataset.commentId === id).after(marker);
      included.push(marker);
    }
    return included.map((marker, index) => {
      const span = anchors.filter(el => el.dataset.commentId === marker.dataset.commentId);
      let thread;
      try { thread = JSON.parse(marker.dataset.commentThread); } catch { /* Older point memos have no thread. */ }
      const replies = Array.isArray(thread?.replies) ? thread.replies.map(r => [r.author, r.text].filter(Boolean).join(": ")) : [];
      return { number:index + 1, marker, first:span[0], last:span.at(-1),
        author:marker.dataset.author || thread?.author || "", text:[marker.dataset.note || "", ...replies].join("\n\n") };
    });
  }
  function toRTF(container, memos) {
    const fonts = [], colors = [];
    const starts = new Map(memos.map(m => [m.first, m.number]));
    const ends = new Map(memos.map(m => [m.last, m.number]));
    const markers = new Map(memos.map(m => [m.marker, m]));
    const fontId = value => { const name = primary(value); let id = fonts.indexOf(name); if (id < 0) { id = fonts.length; fonts.push(name); } return id; };
    const colorId = value => { const name = color(value); if (!name) return 0; let id = colors.indexOf(name); if (id < 0) { id = colors.length; colors.push(name); } return id + 1; };
    const number = (value, scale = 20) => Math.round((parseFloat(value) || 0) * scale);
    function characters(element, inherited) {
      const s = element.style, size = parseFloat(s.fontSize) || inherited.size || 11;
      const state = {
        size,
        family: s.fontFamily || inherited.family || "Arial",
        bold: s.fontWeight ? parseInt(s.fontWeight, 10) >= 600 || /bold/.test(s.fontWeight) : /^(B|STRONG)$/.test(element.tagName) || inherited.bold,
        italic: s.fontStyle ? s.fontStyle === "italic" : /^(I|EM)$/.test(element.tagName) || inherited.italic,
        underline: s.textDecoration ? /underline/.test(s.textDecoration) : element.tagName === "U" || inherited.underline,
        strike: s.textDecoration ? /line-through/.test(s.textDecoration) : /^(S|STRIKE)$/.test(element.tagName) || inherited.strike,
        background: /^(TD|TH)$/.test(element.tagName) ? inherited.background : s.backgroundColor || inherited.background,
      };
      let properties = `\\f${fontId(state.family)}\\fs${Math.round(size * 2)}\\cf${colorId(s.color || inherited.color || "#000000")}`;
      properties += `\\b${Number(!!state.bold)}\\i${Number(!!state.italic)}\\ul${state.underline ? "" : "0"}\\strike${Number(!!state.strike)}`;
      properties += `\\highlight${colorId(state.background)}`;
      if (s.letterSpacing) properties += `\\expndtw${number(s.letterSpacing)}`;
      if (s.fontStretch?.endsWith("%")) properties += `\\charscalex${Math.round(parseFloat(s.fontStretch))}`;
      if (element.tagName === "SUP") properties += "\\super";
      else if (element.tagName === "SUB") properties += "\\sub";
      return { properties, state: { ...inherited, ...state, color: s.color || inherited.color } };
    }
    function paragraph(element, state, inCell) {
      const s = element.style;
      let properties = `\\pard${inCell ? "\\intbl" : ""}${({ center: "\\qc", right: "\\qr", justify: "\\qj" })[s.textAlign] || "\\ql"}`;
      if (element.dataset.hwpKeepNext === "1") properties += "\\keepn";
      properties += `\\li${number(s.marginLeft)}\\ri${number(s.marginRight)}\\fi${number(s.textIndent)}\\sb${number(s.marginTop)}\\sa${number(s.marginBottom)}`;
      properties += `\\cbpat${colorId(s.backgroundColor)}\\shading0`;
      for (const [side, control] of [["Top", "t"], ["Right", "r"], ["Bottom", "b"], ["Left", "l"]]) {
        if (s[`border${side}Style`] && s[`border${side}Style`] !== "none") properties += `\\brdr${control}\\brdrs\\brdrw${number(s[`border${side}Width`])}\\brdrcf${colorId(s[`border${side}Color`])}`;
      }
      if (s.lineHeight && s.lineHeight !== "normal" && window.MGSpacing) {
        const { mode, value } = window.MGSpacing.read(element);
        // RTF의 양수 sl은 최소값이다. 별도의 '여백만' 속성이 없어 현재 글자 크기를 더한다.
        const size = parseFloat(s.fontSize) || state.size || 10;
        if (mode === "percent") properties += `\\sl${number(value / 100, 240)}\\slmult1`;
        else properties += `\\sl${number(mode === 'fixed' ? -value : mode === 'between' ? value + size : value)}\\slmult0`;
      }
      const run = characters(element, state);
      return `{${properties}${run.properties} ${children(element, run.state, inCell)}\\par}`;
    }
    function table(element, state, nested) {
      if (nested) return escapeRTF(element.innerText || element.textContent);
      const rows = [...element.rows], grid = [], positions = new Map();
      rows.forEach((row, r) => {
        let c = 0;
        for (const cell of row.cells) {
          while (grid[r]?.[c]) c++;
          const rs = cell.rowSpan || rows.length - r, cs = cell.colSpan || 1;
          positions.set(cell, { r, c, rs, cs });
          for (let y = r; y < Math.min(rows.length, r + rs); y++) {
            for (let x = c; x < c + cs; x++) (grid[y] ||= [])[x] = cell;
          }
          c += cs;
        }
      });
      const count = Math.max(...grid.map(row => row.length));
      const widths = Array(count).fill(0);
      for (const [cell, pos] of positions) for (let c = pos.c; c < pos.c + pos.cs; c++) widths[c] = Math.max(widths[c], number(cell.style.width) / pos.cs);
      const total = number(element.style.width) || widths.reduce((a, b) => a + b, 0) || count * 1440;
      const sum = widths.reduce((a, b) => a + b, 0) || count;
      return rows.map((row, r) => {
        let edge = 0, definitions = "", content = "";
        for (let c = 0; c < count; c++) {
          const cell = grid[r]?.[c], pos = positions.get(cell);
          if (!cell) { edge += total / count; definitions += `\\cellx${Math.round(edge)}`; content += "\\pard\\intbl \\cell "; continue; }
          const s = cell.style;
          definitions += pos.cs > 1 ? c === pos.c ? "\\clmgf" : "\\clmrg" : "";
          definitions += pos.rs > 1 ? r === pos.r ? "\\clvmgf" : "\\clvmrg" : "";
          definitions += `\\clcbpat${colorId(s.backgroundColor)}`;
          for (const [side, control] of [["Top", "t"], ["Right", "r"], ["Bottom", "b"], ["Left", "l"]]) {
            if (s[`border${side}Style`] !== "none" && parseFloat(s[`border${side}Width`])) {
              const border = ({ dashed: "\\brdrdash", dotted: "\\brdrdot", double: "\\brdrdb" })[s[`border${side}Style`]] || "\\brdrs";
              definitions += `\\clbrdr${control}${border}\\brdrw${number(s[`border${side}Width`])}\\brdrcf${colorId(s[`border${side}Color`])}`;
            }
          }
          edge += total * (widths[c] || 1) / sum;
          definitions += `\\cellx${Math.round(edge)}`;
          content += r === pos.r && c === pos.c ? `\\pard\\intbl ${render(cell, state, true)}\\cell ` : "\\pard\\intbl \\cell ";
        }
        return `{\\trowd\\trgaph0 ${definitions} ${content}\\row}`;
      }).join("");
    }
    function children(element, state, inCell) { return [...element.childNodes].map(node => render(node, state, inCell)).join(""); }
    function render(node, state = {}, inCell = false) {
      if (node.nodeType === 3) return escapeRTF(node.textContent);
      if (node.nodeType !== 1) return "";
      const memo = markers.get(node);
      if (memo) {
        return `{\\*\\atnauthor ${escapeRTF(memo.author)}}\\chatn{\\*\\annotation{\\*\\atnref ${memo.number}}\\pard ${escapeRTF(memo.text)}\\par}`;
      }
      if (node.dataset.clipNoteKind) {
        const body = new DOMParser().parseFromString(node.dataset.clipNoteHtml, "text/html").body;
        const noteState = { family: state.family, size: 9, color: "#000000", bold: false, italic: false, underline: false, strike: false, background: "" };
        return `{\\super\\chftn}{\\footnote${node.dataset.clipNoteKind === "endnote" ? "\\ftnalt" : ""}\\pard\\plain {\\super\\chftn} ${children(body, noteState, false)}}`;
      }
      if (node.tagName === "BR") return "\\line ";
      if (node.tagName === "TABLE") return table(node, state, inCell);
      if (node.tagName === "IMG") {
        const data = /^data:image\/(png|jpeg);base64,([a-z\d+/=\s]+)$/i.exec(node.getAttribute("src") || "");
        if (!data) return escapeRTF(node.getAttribute("alt") || "");
        const bytes = atob(data[2].replace(/\s/g, ""));
        const hex = Array.from(bytes, char => char.charCodeAt(0).toString(16).padStart(2, "0")).join("");
        return `{\\pict\\${data[1].toLowerCase() === "png" ? "pngblip" : "jpegblip"}\\picwgoal${number(node.style.width)}\\pichgoal${number(node.style.height)} ${hex}}`;
      }
      if (blocks.has(node.tagName)) return paragraph(node, state, inCell);
      const run = characters(node, state);
      const begin = starts.get(node), end = ends.get(node);
      return (begin ? `{\\*\\atrfstart${begin}}` : "") + `{${run.properties} ${children(node, run.state, inCell)}}` + (end ? `{\\*\\atrfend${end}}` : "");
    }
    const body = [...container.childNodes].map(node => render(node)).join("");
    const fontTable = fonts.map((name, i) => `{\\f${i}\\fnil\\fcharset129 ${escapeRTF(name).replace(/;/g, "")};}`).join("");
    const colorTable = colors.map(value => `\\red${parseInt(value.slice(1, 3), 16)}\\green${parseInt(value.slice(3, 5), 16)}\\blue${parseInt(value.slice(5, 7), 16)};`).join("");
    return `{\\rtf1\\ansi\\ansicpg949\\deff0\\uc1{\\fonttbl${fontTable}}{\\colortbl;${colorTable}}\\deflang1042\\ftnbj ${body}}`;
  }
  function htmlWithNotes(container) {
    const clone = container.cloneNode(true);
    const notes = { footnote: document.createElement("div"), endnote: document.createElement("div") };
    let index = 0;
    for (const marker of clone.querySelectorAll("[data-clip-note-kind]")) {
      const kind = marker.dataset.clipNoteKind;
      const prefix = kind === "endnote" ? "edn" : "ftn";
      const id = `${prefix}${++index}`, reference = `_${prefix}ref${index}`;
      const note = document.createElement("div"); note.id = `_${id}`; note.setAttribute("style", `mso-element:${kind}`);
      note.innerHTML = marker.dataset.clipNoteHtml;
      const label = document.createElement("a"); label.href = `#${reference}`; label.name = `_${id}`; label.textContent = marker.textContent;
      note.prepend(label); notes[kind].append(note);
      const link = document.createElement("a"); link.href = `#_${id}`; link.name = reference; link.setAttribute("style", `mso-${kind}-id:${id}`);
      marker.removeAttribute("data-clip-note-kind"); marker.removeAttribute("data-clip-note-html"); marker.replaceWith(link); link.append(marker);
    }
    for (const [kind, list] of Object.entries(notes)) if (list.children.length) { list.setAttribute("style", `mso-element:${kind}-list`); clone.append(list); }
    const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT), textNodes = [];
    while (walker.nextNode()) if (walker.currentNode.textContent.trim()) textNodes.push(walker.currentNode);
    for (const text of textNodes) {
      const styleFor = property => {
        for (let parent = text.parentElement; parent && parent !== clone; parent = parent.parentElement) if (parent.style[property]) return parent.style[property];
        return "";
      };
      const family = primary(styleFor("fontFamily")), size = parseFloat(styleFor("fontSize")) || 11;
      const sizes = [8, 10, 12, 14, 18, 24, 36];
      const legacySize = sizes.reduce((best, value, index) => Math.abs(value - size) < Math.abs(sizes[best] - size) ? index : best, 0) + 1;
      const font = document.createElement("font");
      font.setAttribute("face", family); font.setAttribute("size", String(legacySize));
      font.style.fontFamily = `"${family.replace(/["\\]/g, "")}"`; font.style.fontSize = `${size}pt`;
      const foreground = styleFor("color");
      if (foreground) { font.setAttribute("color", color(foreground) || foreground); font.style.color = foreground; }
      text.replaceWith(font); font.append(text);
    }
    return clone.innerHTML;
  }
  function toPlainText(container) {
    const notes = [];
    function render(node) {
      if (node.nodeType === 3) return node.textContent;
      if (node.nodeType !== 1) return "";
      if (node.dataset.clipNoteKind) {
        const body = new DOMParser().parseFromString(node.dataset.clipNoteHtml, "text/html").body;
        notes.push(`${node.textContent} ${children(body).replace(/\n$/, "")}`);
        return node.textContent;
      }
      if (node.tagName === "BR") return "\n";
      if (node.tagName === "TABLE") return [...node.rows].map(row => [...row.cells].map(cell => children(cell).replace(/\n$/, "")).join("\t")).join("\n") + "\n";
      const text = children(node);
      return blocks.has(node.tagName) && !text.endsWith("\n") ? text + "\n" : text;
    }
    function children(node) { return [...node.childNodes].map(render).join(""); }
    const text = children(container).replace(/\n$/, "");
    return notes.length ? text + "\n\n" + notes.join("\n") : text;
  }
  // F5·드래그로 고른 칸은 DOM 선택이 아니라 마지막 칸에 접힌 커서와 별도 블록으로 관리된다.
  function activeCells(range = MG.activeRange()) {
    const b = window.MGObjects?.cellBlock();
    return b?.cells.length && range?.collapsed && b.focus.contains(range.startContainer) ? b : null;
  }
  function cellFragment({ cells, focus }) {
    const { positions } = window.MGTableResize.gridOf(focus.closest("table"));
    const selected = new Set(cells);
    let top = Infinity, left = Infinity, bottom = 0, right = 0, area = 0;
    for (const cell of selected) {
      const p = positions.get(cell);
      if (!p) return null;
      top = Math.min(top, p.r); left = Math.min(left, p.c);
      bottom = Math.max(bottom, p.r + p.rs); right = Math.max(right, p.c + p.cs);
      area += p.rs * p.cs;
    }
    // 흩어진 블록을 빈칸으로 메우면 나중에 붙이는 곳의 선택하지 않은 내용까지 지워진다.
    if (area !== (bottom - top) * (right - left)) return null;
    const output = document.createElement("div");
    const table = document.createElement("table");
    const body = table.createTBody();
    for (let r = top; r < bottom; r++) body.insertRow();
    for (const [cell, p] of positions) {
      if (!selected.has(cell)) continue;
      const clone = cell.cloneNode(true);
      prepareClone(cell, clone, MG.editor);
      if (cell.rowSpan !== p.rs) clone.rowSpan = p.rs;
      body.rows[p.r - top].append(clone);
    }
    output.append(table);
    return output;
  }
  function buildSelection(range = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0) : null) {
    const block = activeCells(range);
    if (block) {
      const table = cellFragment(block);
      return table && fragmentPayload(table, MG.editor);
    }
    if (!range || range.collapsed) return null;
    const note = window.MGNotes?.selection({ remembered: false });
    const boundary = MG.editor.contains(range.commonAncestorContainer) ? MG.editor : note?.host;
    if (!boundary || !boundary.contains(range.startContainer) || !boundary.contains(range.endContainer)) return null;
    return fragmentPayload(selectionFragment(range, boundary), boundary);
  }
  function fragmentPayload(fragment, boundary) {
    const memos = collectMemos(fragment, boundary);
    const rtf = toRTF(fragment, memos);
    let memoHtml;
    if (memos.length) {
      const native = fragment.cloneNode(true);
      for (const note of native.querySelectorAll("[data-clip-note-kind]")) {
        note.classList.add("inline-note");
        note.dataset.noteKind = note.dataset.clipNoteKind;
        note.dataset.noteHtml = note.dataset.clipNoteHtml;
      }
      memoHtml = native.innerHTML;
      for (const memo of memos) memo.marker.remove();
      for (const anchor of fragment.querySelectorAll(memoAnchor)) {
        anchor.removeAttribute("data-comment-id");
        anchor.classList.remove("doc-style-comment-anchor");
      }
    }
    const html = htmlWithNotes(fragment);
    return { text: toPlainText(fragment), html, rtf, ...(memoHtml ? { memoHtml } : {}) };
  }
  // 클립보드에 표시 값이나 미리 보기만 남는 칸은 원본을 지우지 않는다.
  function unsafeCut(cell) {
    if (cell.hasAttribute("data-formula") || cell.querySelector("[data-formula]")) return "계산식은 표시된 값만 복사돼요.";
    if (cell.querySelector("figure,.mg-eq,.mg-chart,.mg-shape,.inline-chart,.inline-shape,.inline-note,.mm-field,[data-page-field],[data-bookmark],.trk-ins,.trk-del")) return "이 칸에 있는 개체나 필드를 그대로 옮길 수 없어요.";
    if (cell.querySelector(".locked,table[data-as-char],table[data-hwp-pos]")) return "안쪽 개체의 보호나 배치 정보를 그대로 옮길 수 없어요.";
    for (const img of cell.querySelectorAll("img")) {
      if (!inlineImage.test(img.getAttribute("src") || "") || img.style.transform || img.style.float ||
          img.matches("[data-as-char],[data-hwp-pos],[data-mg-chart],.img-left,.img-center,.img-right")) return "그림의 원본이나 배치 정보를 그대로 옮길 수 없어요.";
    }
    return "";
  }
  let blockCopied = false;
  function writeSelection(event) {
    if (event.defaultPrevented || !event.clipboardData) return;
    const block = activeCells();
    const cut = event.type === "cut";
    if (cut && !block) return; // 글자만 고른 오려 두기는 브라우저의 편집 동작을 따른다.
    if (block) {
      if (!MG.editor.contains(event.target) && event.target !== document.body) return;
      event.preventDefault();
      if (cut && (MG.doc.settings.readOnly || block.cells.some(c => c.closest(".locked,[contenteditable=false]")))) {
        MG.toast("보호된 칸은 오려 둘 수 없어요.", "warn");
        return;
      }
      if (cut) {
        for (const cell of block.cells) {
          const reason = window.MGReview?.trk?.on ? "변경 내용을 추적하고 있어요." : unsafeCut(cell);
          if (reason) { MG.toast(reason + " 칸을 오려 두지 않았어요.", "warn"); return; }
        }
      }
    }
    let payload;
    try { payload = buildSelection(); } catch (error) { if (block) MG.report(error); return; }
    if (!payload) {
      if (block) MG.toast("복사할 칸을 빈틈없이 직사각형으로 골라 주세요.", "warn");
      return;
    }
    event.preventDefault();
    event.clipboardData.setData("text/plain", payload.text);
    event.clipboardData.setData("text/html", payload.html);
    try { event.clipboardData.setData("text/rtf", payload.rtf); } catch { /* Web hosts may only expose text and HTML. */ }
    if (block) blockCopied = true;
    if (cut) window.MGTableKeys.clearBlock(block);
    // Chromium commits clipboardData after this event. Write native RTF after that commit.
    setTimeout(async () => {
      try {
        const result = await MG.host.clipboard?.write?.(payload);
        if (result?.memoError) MG.toast("메모를 클립보드에 담지 못했습니다. 메모를 함께 전달하려면 HWPX로 저장해 주세요.", "warn");
      } catch {
        if (payload.memoHtml && MG.host.platform === "win") MG.toast("메모 복사에 실패했습니다. 다시 복사해 주세요.", "warn");
      }
    }, 0);
  }
  document.addEventListener("copy", writeSelection, true);
  document.addEventListener("cut", writeSelection, true);
  // Hancom reads Hwp Native as soon as the next application receives Paste.
  // Complete that atomic write before returning from the Windows copy command.
  function copyNativeMemo(range) {
    if (!MG.host.clipboard?.copyMemo || !range || range.collapsed || !MG.editor.contains(range.commonAncestorContainer)) return false;
    if (![...MG.editor.querySelectorAll(memoAnchor + "," + memoMarker)].some(node => range.intersectsNode(node))) return false;
    try {
      const payload = buildSelection(range);
      if (!payload?.memoHtml) return false;
      const result = MG.host.clipboard.copyMemo(payload);
      if (!result?.ok) return false;
      if (result.memoError) MG.toast("메모를 클립보드에 담지 못했습니다. 메모를 함께 전달하려면 HWPX로 저장해 주세요.", "warn");
      return true;
    } catch { return false; }
  }
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing ||
        event.code !== "KeyC" || !(event.target === MG.editor || MG.editor.contains(event.target))) return;
    if (copyNativeMemo(MG.activeRange())) event.preventDefault();
  }, true);
  function copySelection() {
    // Replacing a live selection with a Range reverses backward selections and
    // can move the active end by several pages. Keep the browser's selection.
    const live = window.MGNotes?.selection({ remembered: false })?.range || MG.activeRange();
    const range = live || MG.ui.lastRange;
    if (!range || (range.collapsed && !activeCells(range)) || !range.commonAncestorContainer.isConnected) return false;
    const viewport = MG.captureViewport();
    try {
      if (copyNativeMemo(range)) return true;
      if (!live) MG.restoreRange();
      // execCommand의 결과만으로는 취소한 copy 이벤트와 실제 복사를 구별할 수 없다.
      const block = activeCells(range);
      blockCopied = false;
      return document.execCommand("copy") && (!block || blockCopied);
    } finally {
      MG.restoreViewport(viewport);
    }
  }
  window.MGClipboard = { buildSelection, copySelection, activeCells, toPlainText };
})();
