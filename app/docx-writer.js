// 문결 본문(HTML) → Word 문서(.docx). 화면(렌더러)에서 DOMParser로 읽어 만들고, 컴퓨터판·안드로이드판이 같이 쓴다(2026-12-06 사용자:
// “hwpx 말고 docx나 txt 파일은 저장 권한이 없다고 뜨더라… 저장되어서 문결 자체로도 열리게”).
// 담는 것: 문단·제목·정렬·줄 간격·들여쓰기, 글자 굵게·기울임·밑줄·취소선·위/아래 첨자·색·형광펜·글꼴·크기,
// 목록(번호·글머리), 표(칸 합치기·배경), 그림(PNG·JPEG·GIF), 하이퍼링크, 각주·미주(각주로), 쪽 나누기, 쪽 크기·여백.
// 압축하지 않는 ZIP(stored)으로 묶는다 — Word·한글·문결(mammoth) 모두 그대로 연다.
(function (root) {
  "use strict";
  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const MM = 56.6929; // mm → twips
  const esc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|HR|FIGURE|SECTION|ARTICLE|HEADER|FOOTER|ASIDE|NAV|DL|DT|DD|ADDRESS|CENTER)$/;

  // ---------------------------------------------------------------- 색·크기
  function hex(color) {
    if (!color) return null;
    const c = String(color).trim().toLowerCase();
    if (!c || c === "transparent" || c === "inherit" || c === "initial") return null;
    let m = /^#([0-9a-f]{3})$/.exec(c);
    if (m) return m[1].split("").map((x) => x + x).join("").toUpperCase();
    m = /^#([0-9a-f]{6})/.exec(c);
    if (m) return m[1].toUpperCase();
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(c);
    if (m) {
      if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
      return [m[1], m[2], m[3]].map((v) => Math.max(0, Math.min(255, Math.round(+v))).toString(16).padStart(2, "0")).join("").toUpperCase();
    }
    const named = { black: "000000", white: "FFFFFF", red: "FF0000", blue: "0000FF", green: "008000", yellow: "FFFF00", gray: "808080", grey: "808080" };
    return named[c] || null;
  }
  // 글자 크기 → 반 포인트(sz)
  function halfPoints(size) {
    const m = /^([\d.]+)\s*(pt|px|em|rem)?$/.exec(String(size || "").trim());
    if (!m) return null;
    const v = parseFloat(m[1]);
    const pt = m[2] === "px" ? v * 0.75 : m[2] === "em" || m[2] === "rem" ? v * 11 : v;
    return pt > 0 && pt < 400 ? Math.round(pt * 2) : null;
  }
  const px = (v) => { const m = /^([\d.]+)\s*(px)?$/.exec(String(v || "").trim()); return m ? parseFloat(m[1]) : null; };
  const firstFamily = (f) => { const m = String(f || "").match(/"[^"]*"|'[^']*'|[^,]+/); return m ? m[0].trim().replace(/^['"]|['"]$/g, "") : null; };
  const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|inherit|initial)$/i;

  // ---------------------------------------------------------------- 그림
  function b64ToBytes(b64) {
    if (typeof atob === "function") { const s = atob(b64); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  function imageSize(bytes, ext) {
    try {
      if (ext === "png" && bytes[0] === 0x89) return { w: (bytes[16] << 24 | bytes[17] << 16 | bytes[18] << 8 | bytes[19]) >>> 0, h: (bytes[20] << 24 | bytes[21] << 16 | bytes[22] << 8 | bytes[23]) >>> 0 };
      if (ext === "gif") return { w: bytes[6] | bytes[7] << 8, h: bytes[8] | bytes[9] << 8 };
      if (ext === "jpeg") {
        let i = 2;
        while (i < bytes.length) {
          if (bytes[i] !== 0xFF) { i++; continue; }
          const marker = bytes[i + 1];
          if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) return { h: bytes[i + 5] << 8 | bytes[i + 6], w: bytes[i + 7] << 8 | bytes[i + 8] };
          i += 2 + (bytes[i + 2] << 8 | bytes[i + 3]);
        }
      }
    } catch { /* 크기를 못 읽으면 아래 기본값 */ }
    return null;
  }

  // ---------------------------------------------------------------- 변환
  function convert(html, opts = {}) {
    const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html || ""}</body></html>`, "text/html");
    const page = opts.page || { w: 210, h: 297 };
    const m = Object.assign({ top: 20, bottom: 15, left: 30, right: 30, header: 15, footer: 15 }, opts.margins || {});
    const contentPx = Math.max(100, (page.w - m.left - m.right) * 96 / 25.4);
    const rels = []; // { id, type, target, external }
    const media = []; // { name, bytes }
    const notes = []; // footnote xml
    const nums = []; // { abstract, start }
    let relSeq = 10, imgSeq = 0, picSeq = 1;
    const rel = (type, target, external) => { const id = "rId" + (++relSeq); rels.push({ id, type, target, external }); return id; };

    // ---- 글자(런)
    function runProps(f) {
      const p = [];
      if (f.style) p.push(`<w:rStyle w:val="${f.style}"/>`);
      if (f.font) p.push(`<w:rFonts w:ascii="${esc(f.font)}" w:hAnsi="${esc(f.font)}" w:eastAsia="${esc(f.font)}" w:cs="${esc(f.font)}"/>`);
      if (f.b) p.push("<w:b/><w:bCs/>");
      if (f.i) p.push("<w:i/><w:iCs/>");
      if (f.strike) p.push("<w:strike/>");
      if (f.color) p.push(`<w:color w:val="${f.color}"/>`);
      if (f.sz) p.push(`<w:sz w:val="${f.sz}"/><w:szCs w:val="${f.sz}"/>`);
      if (f.u) p.push(`<w:u w:val="single"${f.uColor ? ` w:color="${f.uColor}"` : ""}/>`);
      if (f.fill) p.push(`<w:shd w:val="clear" w:color="auto" w:fill="${f.fill}"/>`);
      if (f.va) p.push(`<w:vertAlign w:val="${f.va}"/>`);
      return p.length ? `<w:rPr>${p.join("")}</w:rPr>` : "";
    }
    function textRun(text, f) {
      if (!text) return "";
      const parts = String(text).replace(/\r/g, "").split(/(\t|\n)/);
      let body = "";
      for (const part of parts) {
        if (part === "\t") body += "<w:tab/>";
        else if (part === "\n") body += "<w:br/>";
        else if (part) body += `<w:t xml:space="preserve">${esc(part)}</w:t>`;
      }
      return body ? `<w:r>${runProps(f)}${body}</w:r>` : "";
    }
    function fmtOf(el, base) {
      const f = { ...base };
      const tag = el.tagName;
      const st = el.style || {};
      if (tag === "B" || tag === "STRONG") f.b = true;
      if (tag === "I" || tag === "EM") f.i = true;
      if (tag === "U" || tag === "INS") f.u = true;
      if (tag === "S" || tag === "STRIKE" || tag === "DEL") f.strike = true;
      if (tag === "SUP") f.va = "superscript";
      if (tag === "SUB") f.va = "subscript";
      if (tag === "MARK") f.fill = hex(st.backgroundColor) || "FFFF00";
      if (tag === "CODE" || tag === "KBD" || tag === "SAMP") f.font = "Consolas";
      const fw = st.fontWeight;
      if (fw === "bold" || fw === "bolder" || +fw >= 600) f.b = true;
      else if (fw === "normal" || (+fw && +fw < 600)) f.b = false;
      if (st.fontStyle === "italic" || st.fontStyle === "oblique") f.i = true;
      else if (st.fontStyle === "normal") f.i = false;
      const deco = `${st.textDecoration || ""} ${st.textDecorationLine || ""}`;
      // 밑줄 색(Word는 취소선 색을 따로 두지 않아 글자 색을 따른다)
      if (/underline/.test(deco)) { f.u = true; f.uColor = hex(st.textDecorationColor) || null; }
      if (/line-through/.test(deco)) f.strike = true;
      // none은 그 덩이가 스스로 준 줄만 없앤다(바깥 덩이의 줄은 화면에도 남는다)
      if (/\bnone\b/.test(deco) && !/underline|line-through/.test(deco)) { f.u = !!base.u; f.strike = !!base.strike; f.uColor = base.uColor || null; }
      const color = hex(st.color); if (color) f.color = color;
      const fill = hex(st.backgroundColor); if (fill && tag !== "MARK") f.fill = fill;
      const fam = firstFamily(st.fontFamily); if (fam && !GENERIC.test(fam)) f.font = fam;
      const sz = halfPoints(st.fontSize); if (sz) f.sz = sz;
      if (st.verticalAlign === "super") f.va = "superscript";
      if (st.verticalAlign === "sub") f.va = "subscript";
      return f;
    }
    function imageRun(img) {
      const src = img.getAttribute("src") || "";
      const d = /^data:image\/(png|jpe?g|gif);base64,([\s\S]+)$/i.exec(src);
      if (!d) { const alt = img.getAttribute("alt"); return alt ? textRun(`[${alt}]`, {}) : ""; }
      const ext = d[1].toLowerCase() === "jpg" ? "jpeg" : d[1].toLowerCase();
      const bytes = b64ToBytes(d[2].replace(/\s+/g, ""));
      const name = `image${++imgSeq}.${ext}`;
      media.push({ name: "word/media/" + name, bytes });
      const id = rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", "media/" + name);
      const natural = imageSize(bytes, ext) || { w: 400, h: 300 };
      let w = px(img.getAttribute("width")) || px(img.style?.width) || natural.w;
      let h = px(img.getAttribute("height")) || px(img.style?.height) || (natural.w ? w * natural.h / natural.w : natural.h);
      if (w > contentPx) { h = h * contentPx / w; w = contentPx; }
      const cx = Math.max(1, Math.round(w * 9525)), cy = Math.max(1, Math.round(h * 9525));
      const n = picSeq++;
      const alt = esc(img.getAttribute("alt") || "");
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="그림 ${n}" descr="${alt}"/>` +
        `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }
    function noteRun(el) {
      const kind = el.getAttribute("data-note-kind");
      if (kind !== "footnote" && kind !== "endnote") return ""; // 메모(comment)는 담지 않는다
      let text = el.getAttribute("data-note") || "";
      const html = el.getAttribute("data-note-html");
      if (html) { const t = new DOMParser().parseFromString(html, "text/html").body.textContent; if (t && t.trim()) text = t; }
      const id = notes.length + 1;
      notes.push(`<w:footnote w:id="${id}"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>${textRun(" " + text.trim(), {})}</w:p></w:footnote>`);
      return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`;
    }
    // 문단 끝의 <br>은 편집기가 빈 문단을 잡아 두려고 넣은 자리표라 줄바꿈으로 옮기지 않는다
    const lastInBlock = (c) => { for (let n = c.nextSibling; n; n = n.nextSibling) if (n.nodeType === 1 || (n.nodeType === 3 && n.data.replace(/[\s\u200B]/g, ""))) return false; return true; };
    // 안쪽 글자들 → 런 문자열(root: 문단 자체를 걷는 중)
    function inline(node, f, root = false) {
      let out = "";
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { out += textRun(c.data.replace(/\u200B/g, ""), f); continue; }
        if (c.nodeType !== 1) continue;
        const tag = c.tagName;
        if (tag === "BR") { if (!(root && lastInBlock(c))) out += "<w:r><w:br/></w:r>"; continue; }
        if (tag === "IMG") { out += imageRun(c); continue; }
        if (tag === "SUP" && c.classList.contains("inline-note")) { out += noteRun(c); continue; }
        if (tag === "SCRIPT" || tag === "STYLE" || c.getAttribute("aria-hidden") === "true" && c.classList.contains("ps-ignore")) continue;
        if (tag === "A" && c.getAttribute("href") && /^(https?|mailto):/i.test(c.getAttribute("href"))) {
          const id = rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", c.getAttribute("href"), true);
          const body = inline(c, { ...fmtOf(c, f), style: "Hyperlink" });
          out += body ? `<w:hyperlink r:id="${id}" w:history="1">${body}</w:hyperlink>` : "";
          continue;
        }
        if (BLOCK.test(tag)) { out += inline(c, fmtOf(c, f)); continue; } // 문단 안에 끼어든 블록은 글자로 이어 붙인다
        out += inline(c, fmtOf(c, f));
      }
      return out;
    }

    // ---- 문단
    function paraProps(el, extra = "") {
      const st = el?.style || {};
      const p = [];
      if (extra) p.push(extra);
      const align = { left: "left", start: "left", center: "center", right: "right", end: "right", justify: "both" }[st.textAlign];
      if (align) p.push(`<w:jc w:val="${align}"/>`);
      const lh = /^([\d.]+)(%)?$/.exec(String(st.lineHeight || "").trim());
      if (lh) { const factor = lh[2] ? parseFloat(lh[1]) / 100 : parseFloat(lh[1]); if (factor > 0.5 && factor < 5) p.push(`<w:spacing w:line="${Math.round(240 * factor)}" w:lineRule="auto"/>`); }
      const ind = [];
      const left = px(st.marginLeft) ?? px(st.paddingLeft);
      if (left) ind.push(`w:left="${Math.round(left * 15)}"`);
      const first = /^(-?[\d.]+)\s*(px|pt|em)?$/.exec(String(st.textIndent || "").trim());
      if (first) { const v = parseFloat(first[1]) * (first[2] === "pt" ? 20 : first[2] === "em" ? 220 : 15); if (v > 0) ind.push(`w:firstLine="${Math.round(v)}"`); else if (v < 0) ind.push(`w:hanging="${Math.round(-v)}"`); }
      if (ind.length) p.push(`<w:ind ${ind.join(" ")}/>`);
      return p.length ? `<w:pPr>${p.join("")}</w:pPr>` : "";
    }
    const para = (props, runs) => `<w:p>${props}${runs}</w:p>`;

    // ---- 목록
    function list(el, depth, out) {
      const ordered = el.tagName === "OL";
      nums.push({ abstract: ordered ? 1 : 0, start: Math.max(1, parseInt(el.getAttribute("start"), 10) || 1) });
      const numId = nums.length;
      for (const li of el.children) {
        if (li.tagName !== "LI") { blocks(li, out, depth); continue; }
        const own = document_fragmentWithout(li, ["UL", "OL"]);
        out.push(para(paraProps(li, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${Math.min(8, depth)}"/><w:numId w:val="${numId}"/></w:numPr>`), inline(own, fmtOf(li, {}), true)));
        for (const sub of li.children) if (sub.tagName === "UL" || sub.tagName === "OL") list(sub, depth + 1, out);
      }
    }
    function document_fragmentWithout(el, tags) {
      const copy = el.cloneNode(true);
      for (const t of tags) copy.querySelectorAll(t).forEach((x) => x.remove());
      return copy;
    }

    // ---- 표
    function table(el, out) {
      const rows = [...el.querySelectorAll(":scope > tr, :scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr")];
      if (!rows.length) return;
      const span = (td, a) => Math.max(1, Math.min(50, parseInt(td.getAttribute(a), 10) || 1));
      let cols = 0;
      const pending = []; // 열마다 남은 세로 합치기
      const grid = rows.map(() => []);
      rows.forEach((tr, r) => {
        let c = 0;
        const cells = [...tr.children].filter((x) => x.tagName === "TD" || x.tagName === "TH");
        const place = () => { while (pending[c]?.left > 0) { grid[r].push({ cont: true, span: pending[c].span, fill: pending[c].fill }); pending[c].left--; c += pending[c].span; } };
        for (const td of cells) {
          place();
          const cs = span(td, "colspan"), rs = span(td, "rowspan");
          const fill = hex(td.style?.backgroundColor);
          grid[r].push({ td, span: cs, restart: rs > 1, fill });
          if (rs > 1) pending[c] = { left: rs - 1, span: cs, fill };
          c += cs;
        }
        place();
        cols = Math.max(cols, c);
      });
      const twips = Math.round(contentPx * 15 / Math.max(1, cols));
      let xml = `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${twips * cols}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
        `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`).join("")}</w:tblBorders></w:tblPr>` +
        `<w:tblGrid>${'<w:gridCol w:w="' + twips + '"/>'.repeat(cols)}</w:tblGrid>`;
      grid.forEach((cells) => {
        xml += "<w:tr>";
        for (const cell of cells) {
          const pr = `<w:tcPr><w:tcW w:w="${twips * cell.span}" w:type="dxa"/>${cell.span > 1 ? `<w:gridSpan w:val="${cell.span}"/>` : ""}${cell.cont ? "<w:vMerge/>" : cell.restart ? '<w:vMerge w:val="restart"/>' : ""}${cell.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill}"/>` : ""}</w:tcPr>`;
          const inner = [];
          if (cell.td) blocks(cell.td, inner, 0, cell.td.tagName === "TH" ? { b: true } : {});
          xml += `<w:tc>${pr}${inner.length ? inner.join("") : "<w:p/>"}</w:tc>`;
        }
        xml += "</w:tr>";
      });
      out.push(xml + "</w:tbl>", "<w:p/>"); // Word는 표 바로 뒤에 문단이 있어야 편하다
    }

    // ---- 블록 걷기: 바로 아래 글자는 한 문단으로 모은다
    function blocks(node, out, depth = 0, base = {}) {
      let loose = [];
      const flush = () => {
        if (!loose.length) return;
        const holder = node.ownerDocument.createElement("span");
        loose.forEach((x) => holder.appendChild(x.cloneNode(true)));
        const runs = inline(holder, fmtOf(node.nodeType === 1 ? node : holder, base), true);
        if (runs || loose.some((x) => x.nodeType === 1)) out.push(para(paraProps(node.nodeType === 1 && node.tagName !== "BODY" && node.tagName !== "TD" && node.tagName !== "TH" ? node : null), runs));
        loose = [];
      };
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { if (c.data.replace(/[\s\u200B]+/g, "") || loose.length) loose.push(c); continue; }
        if (c.nodeType !== 1) continue;
        const tag = c.tagName;
        if (!BLOCK.test(tag)) { loose.push(c); continue; }
        flush();
        if (tag === "HR") {
          out.push(c.classList.contains("manual-break") || c.classList.contains("page-break") ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
            : c.classList.contains("column-break") ? '<w:p><w:r><w:br w:type="column"/></w:r></w:p>'
            : '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>');
        } else if (tag === "UL" || tag === "OL") list(c, depth, out);
        else if (tag === "TABLE") table(c, out);
        else if (/^H[1-6]$/.test(tag)) out.push(para(paraProps(c, `<w:pStyle w:val="Heading${tag[1]}"/>`), inline(c, fmtOf(c, base), true)));
        else if (tag === "PRE") c.textContent.replace(/\n$/, "").split("\n").forEach((line) => out.push(para("", textRun(line, { ...base, font: "Consolas" }))));
        else if (tag === "BLOCKQUOTE") { const inner = []; blocks(c, inner, depth, fmtOf(c, base)); inner.forEach((x) => out.push(x.replace(/^<w:p>(<w:pPr>)?/, (m0, pr) => pr ? '<w:p><w:pPr><w:ind w:left="567"/>' : '<w:p><w:pPr><w:ind w:left="567"/></w:pPr>'))); }
        else if ([...c.children].some((x) => BLOCK.test(x.tagName))) blocks(c, out, depth, fmtOf(c, base)); // 블록을 품은 div 등
        else out.push(para(paraProps(c), inline(c, fmtOf(c, base), true)));
      }
      flush();
    }

    const body = [];
    blocks(doc.body, body, 0, {});
    if (!body.length) body.push("<w:p/>");
    const pgW = Math.round(page.w * MM), pgH = Math.round(page.h * MM);
    const sect = `<w:sectPr><w:footnotePr><w:numFmt w:val="decimal"/></w:footnotePr><w:pgSz w:w="${pgW}" w:h="${pgH}"${page.w > page.h ? ' w:orient="landscape"' : ""}/>` +
      `<w:pgMar w:top="${Math.round((m.top + m.header) * MM)}" w:right="${Math.round(m.right * MM)}" w:bottom="${Math.round((m.bottom + m.footer) * MM)}" w:left="${Math.round(m.left * MM)}" w:header="${Math.round(m.top * MM)}" w:footer="${Math.round(m.bottom * MM)}" w:gutter="0"/></w:sectPr>`;
    return { body: body.join(""), sect, rels, media, notes, nums };
  }

  // ---------------------------------------------------------------- 부품
  function stylesXml(font, size) {
    const f = esc(font || "맑은 고딕");
    const heading = (n, sz) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
    return XML + `<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      heading(1, Math.round(size * 1.8)) + heading(2, Math.round(size * 1.5)) + heading(3, Math.round(size * 1.25)) + heading(4, size + 2) + heading(5, size) + heading(6, size) +
      '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>' +
      '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      "</w:styles>";
  }
  function numberingXml(nums) {
    const lvls = (ordered) => Array.from({ length: 9 }, (_, i) => {
      const fmt = ordered ? ["decimal", "lowerLetter", "lowerRoman"][i % 3] : "bullet";
      const text = ordered ? `%${i + 1}.` : ["•", "◦", "▪"][i % 3];
      return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`;
    }).join("");
    return XML + `<w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(true)}</w:abstractNum>` +
      nums.map((n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${n.abstract}"/>${n.abstract ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : ""}</w:num>`).join("") + "</w:numbering>";
  }
  function footnotesXml(notes) {
    return XML + `<w:footnotes ${W_NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.join("")}</w:footnotes>`;
  }

  // ---------------------------------------------------------------- ZIP(stored)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  const utf8 = (s) => new TextEncoder().encode(s);
  function zip(files) {
    const chunks = [], central = [];
    let offset = 0;
    const u16 = (v) => [v & 0xFF, (v >>> 8) & 0xFF], u32 = (v) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];
    const stamp = [0x00, 0x00, 0x21, 0x5C]; // 2026-01-01 00:00 (DOS 시간·날짜)
    for (const f of files) {
      const name = utf8(f.name), data = typeof f.data === "string" ? utf8(f.data) : f.data, crc = crc32(data);
      const head = new Uint8Array([0x50, 0x4B, 0x03, 0x04, ...u16(20), ...u16(0x0800), ...u16(0), ...stamp, ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
      chunks.push(head, name, data);
      central.push(new Uint8Array([0x50, 0x4B, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...stamp, ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
      offset += head.length + name.length + data.length;
    }
    const centralSize = central.reduce((a, c) => a + c.length, 0);
    const end = new Uint8Array([0x50, 0x4B, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(centralSize), ...u32(offset), ...u16(0)]);
    const all = [...chunks, ...central, end];
    const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
    let at = 0; for (const c of all) { out.set(c, at); at += c.length; }
    return out;
  }

  /** html → .docx 바이트. opts: { title, page:{w,h}(mm), margins:{top,bottom,left,right,header,footer}(mm), font, baseSize(pt) } */
  function htmlToDocx(html, opts = {}) {
    const c = convert(html, opts);
    const font = firstFamily(opts.font) || "맑은 고딕";
    const size = Math.round((Number(opts.baseSize) || 10) * 2);
    const docXml = XML + `<w:document ${W_NS}><w:body>${c.body}${c.sect}</w:body></w:document>`;
    const relsXml = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>' +
      '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      c.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`).join("") + "</Relationships>";
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const files = [
      { name: "[Content_Types].xml", data: XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>' },
      { name: "_rels/.rels", data: XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
      { name: "docProps/core.xml", data: XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(opts.title || "")}</dc:title><dc:creator>문결</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>` },
      { name: "word/document.xml", data: docXml },
      { name: "word/_rels/document.xml.rels", data: relsXml },
      { name: "word/styles.xml", data: stylesXml(font, size) },
      { name: "word/numbering.xml", data: numberingXml(c.nums) },
      { name: "word/footnotes.xml", data: footnotesXml(c.notes) },
      { name: "word/settings.xml", data: XML + `<w:settings ${W_NS}><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>` },
      ...c.media.map((x) => ({ name: x.name, data: x.bytes })),
    ];
    return zip(files);
  }

  const api = { htmlToDocx, crc32 };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MGDocxWriter = api; // docx-import.js의 MGDocx(불러오기)와 이름을 나눈다
})(typeof window !== "undefined" ? window : null);
