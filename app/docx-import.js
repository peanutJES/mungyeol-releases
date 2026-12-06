// Desktop and Android use the same offline Word importer.
(function () {
  "use strict";

  let browserLoad;
  function loadMammoth() {
    if (typeof module === "object" && module.exports) return require("./vendor/mammoth-1.13.0.min.js");
    if (window.mammoth) return window.mammoth;
    if (!browserLoad) {
      browserLoad = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "vendor/mammoth-1.13.0.min.js";
        script.onload = () => resolve(window.mammoth);
        script.onerror = () => {
          browserLoad = undefined;
          script.remove();
          reject(new Error("Word 문서를 여는 구성 요소를 불러오지 못했습니다."));
        };
        document.head.appendChild(script);
      });
    }
    return browserLoad;
  }

  function convertWordImage(mammoth) {
    return mammoth.images.imgElement(async image => {
      const src = "data:" + image.contentType + ";base64," + await image.readAsBase64String();
      const cx = Number(image.mungyeolExtent?.cx);
      const cy = Number(image.mungyeolExtent?.cy);
      if (![cx, cy].every(n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647)) return { src };
      // Word stores the displayed extent in EMUs. CSS uses 96 pixels per inch.
      return { src, style: `width:${cx / 9525}px;aspect-ratio:${cx / 9525} / ${cy / 9525}` };
    });
  }

  function wordListPath(path, numbering) {
    const info = numbering?.mungyeolList;
    const root = path._elements?.[0];
    if (!info || !/^\d{1,10}$/.test(info.id) || !["ul", "ol"].includes(root?.tagName)) return path;
    const attributes = { "data-mg-word-list": info.id, ...root.attributes };
    if (root.tagName === "ol") {
      const start = Number(info.rootStart);
      if (Number.isInteger(start) && start > 1 && start <= 65535) attributes.start = String(start);
      const formats = {upperLetter:"A",lowerLetter:"a",upperRoman:"I",lowerRoman:"i"};
      if (Object.hasOwn(formats, info.rootFormat)) attributes.type = formats[info.rootFormat];
    }
    const tag = Object.assign(Object.create(root), { attributes });
    return Object.assign(Object.create(path), { _elements: [tag, ...path._elements.slice(1)] });
  }

  async function importDocx(bytes, readZip, maxExpanded = 128 * 1024 * 1024) {
    let entries;
    try { entries = readZip(bytes); } catch { /* Report a Word-specific format error below. */ }
    if (!entries?.has("[Content_Types].xml") || !entries.has("_rels/.rels")) {
      throw new Error("DOCX 형식을 확인할 수 없습니다. 암호가 걸린 파일은 Word에서 암호를 해제한 사본으로 열어 주세요.");
    }
    let total = 0;
    for (const entry of entries.values()) {
      total += entry.size;
      if (total > maxExpanded) throw new Error(`압축 해제 후 ${maxExpanded / 1024 / 1024}MB를 넘는 Word 문서는 열 수 없습니다.`);
    }
    const mammoth = await loadMammoth();
    const arrayBuffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    try {
      const result = await mammoth.convertToHtml({ arrayBuffer }, {
        convertImage: convertWordImage(mammoth),
        mungyeolListPath: wordListPath,
        externalFileAccess: false,
        includeEmbeddedStyleMap: false,
        ignoreEmptyParagraphs: false,
        styleMap: ["u => u", "p.Title => h1:fresh", ...[1, 2, 3, 4, 5, 6].map(level => `p.Heading${level} => h${level}:fresh`)],
      });
      return wordNotes(result.value.replace(/(<(?:ol|ul)) data-mg-word-list="\d+"/g, "$1").replace(/<p><\/p>/g, "<p><br></p>"));
    } catch {
      throw new Error("Word 문서의 본문을 읽지 못했습니다. Word에서 DOCX 형식으로 다시 저장한 뒤 열어 주세요.");
    }
  }

  // Word 각주·미주(mammoth: 본문의 <sup><a href="#footnote-1">[1]</a></sup>와 끝의 <ol><li id="footnote-1">…)를 문결 각주(<sup class="inline-note">)로 되돌린다
  function wordNotes(html) {
    const bodies = {};
    const plain = (s) => s.replace(/<a href="#(?:foot|end)note-ref-\d+">[\s\S]*?<\/a>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    html = html.replace(/<ol>((?:\s*<li id="(?:foot|end)note-\d+">[\s\S]*?<\/li>)+)\s*<\/ol>/g, (all, items) => {
      items.replace(/<li id="((?:foot|end)note)-(\d+)">([\s\S]*?)<\/li>/g, (m, kind, n, body) => { bodies[`${kind}-${n}`] = plain(body); return m; });
      return "";
    });
    const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return html.replace(/<sup><a href="#((?:foot|end)note)-(\d+)" id="(?:foot|end)note-ref-\d+">\[\d+\]<\/a><\/sup>/g, (m, kind, n) =>
      Object.hasOwn(bodies, `${kind}-${n}`) ? `<sup class="inline-note" data-note-kind="${kind}" data-note="${attr(bodies[`${kind}-${n}`])}">${n})</sup>` : m);
  }

  if (typeof module === "object" && module.exports) module.exports = { importDocx };
  else window.MGDocx = { importDocx };
})();
