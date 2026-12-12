// 한글 글자 모양은 한 덩이에 일곱 언어의 글꼴과 수치를 함께 둔다.
// 편집기의 각 span은 현재 글자가 쓰는 모양(s)만 CSS로 표시한다.
(function (root, create) {
  const api = create();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MGHwpChar = api;
})(globalThis, () => {
  "use strict";
  const scripts = ["h", "l", "c", "j", "o", "s", "u"];
  const axes = { r: ["ratio", 100, 50, 200], p: ["spacing", 0, -50, 50], q: ["rel", 100, 10, 250], y: ["offset", 0, -100, 100] };
  const validKeys = new Set(["s","f","z","b","u","k",...Object.keys(axes)]);
  const nameOK = s => typeof s === "string" && s.length > 0 && s.length <= 128 && s === s.trim() &&
    !/[\u0000-\u001f\u007f<>{};"'\\]|\b(?:url|var|expression)\s*\(/i.test(s);
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const seven = (a, valid) => Array.isArray(a) && a.length === 7 && scripts.every((_, i) => valid(a[i]));
  function read(raw) {
    if (typeof raw === "string") {
      if (!raw || raw.length > 2048) return null;
      try { raw = JSON.parse(raw); } catch { return null; }
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(k => !validKeys.has(k))) return null;
    if (!scripts.includes(raw.s) || !seven(raw.f, nameOK) || !integer(raw.z, 100, 409600) || typeof raw.b !== "boolean") return null;
    const shape = { s: raw.s, f: raw.f.slice(), z: raw.z, b: raw.b };
    for (const [key, [, , min, max]] of Object.entries(axes)) {
      if (!Object.hasOwn(raw, key)) continue;
      if (!seven(raw[key], n => integer(n,min,max))) return null;
      shape[key] = raw[key].slice();
    }
    for (const key of ["u","k"]) if (Object.hasOwn(raw, key)) {
      if (typeof raw[key] !== "string" || !/^#[a-f0-9]{6}$/i.test(raw[key])) return null;
      shape[key] = raw[key];
    }
    return shape;
  }
  const same = list => list.every(v => v === list[0]);
  function fromShape(c, script) {
    if (!c?.face) return null;
    const f = scripts.map(s => c.face[s] || c.face.h || c.face.l);
    const data = { s: script, f, z: c.size, b: !!c.bold };
    let mixed = !same(f);
    for (const [key, [prop, base, min, max]] of Object.entries(axes)) {
      const v = scripts.map(s => c[prop]?.[s] ?? base);
      if (!v.every(n => integer(n,min,max)) || v.every(n => n === base)) continue;
      if (!same(v)) mixed = true;
      data[key] = v;
    }
    if (c.underline && c.strike && c.underlineColor && c.strikeColor && c.underlineColor !== c.strikeColor) {
      data.u = c.underlineColor; data.k = c.strikeColor;
    }
    // 언어별 차이가 없고 화면 이름을 그대로 저장할 수 있는 대다수 글에는 별도 정보를 붙이지 않는다.
    if (!mixed) {
      if (!data.q && !data.y && !data.k && !/^(?:KoPub(?:World)?\s*(?:바탕체?|돋움체?|Batang|Dotum)|Pretendard (?:Regular|Bold|Variable)|HCR\s*(?:Batang|Dotum)|Malgun\s*Gothic|Batang(?:Che)?|Gulim(?:Che)?|Dotum|Nanum(?:Gothic|Myeongjo)|산돌고딕\s*Neo)$/i.test(f[0])) return null;
      data.s = "h";
    }
    return read(data);
  }
  function scriptOf(char, previous) {
    if (/^[\s\p{M}\u200c\u200d\u2060]$/u.test(char)) return previous || "h";
    if (/\p{Script=Hangul}/u.test(char)) return "h";
    if (/[\x21-\x7e\p{Script=Latin}]/u.test(char)) return "l";
    if (/\p{Script=Han}/u.test(char)) return "c";
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(char)) return "j";
    if (/[\p{S}\p{P}]/u.test(char)) return "s";
    if (/\p{Co}/u.test(char)) return "u";
    return "o";
  }
  function fontWeight(name) {
    const cut = /[ -](thin|extra[ -]?light|light|regular|medium|semi[ -]?bold|bold|extra[ -]?bold|black)$/i.exec(name);
    return cut ? 100 * (1 + ["thin","extralight","light","regular","medium","semibold","bold","extrabold","black"].indexOf(cut[1].replace(/[ -]/g,"").toLowerCase())) : 400;
  }

  // 새로 쓴 글자가 앞 글자와 언어가 달라진 경우에만 분리한다. 직접 지정한 글꼴은 그대로 둔다.
  function formatText(node) {
    const parent = node?.nodeType === 3 && node.parentElement;
    if (!parent || !node.length || parent.closest('.locked,[contenteditable="false"],.inline-note,.mg-temp,[data-hwp-caption] span')) return false;
    const host = parent.closest("[data-hwp-char]");
    if (!host) return false;
    const m = read(host.dataset.hwpChar);
    if (!m || same(m.f) && [m.q,m.p,m.r].every(a => !a || same(a))) return false;
    let keepSize = false, keepWeight = false, keepWidth = false, keepSpacing = false;
    for (let el = parent; el && el !== host; el = el.parentElement) {
      if (el.style.fontFamily || el.hasAttribute("face")) return false;
      keepSize ||= !!(el.style.fontSize || el.hasAttribute("size"));
      keepWeight ||= !!el.style.fontWeight || /^(B|STRONG)$/.test(el.tagName);
      keepWidth ||= !!el.style.fontStretch;
      keepSpacing ||= !!el.style.letterSpacing;
    }
    const current = scripts.indexOf(m.s);
    const shown = host.style.fontFamily.split(",")[0].replace(/^["']|["']$/g,"").trim();
    const grouped = /^KoPub(?:World)?\s*(바탕체?|돋움체?|Batang|Dotum)$/i.exec(m.f[current]);
    const ko = grouped && /^KoPub(?:World)?(바탕체|돋움체) (Light|Medium|Bold)$/i.exec(shown);
    const alias = ko && /돋움|Dotum/i.test(grouped[1]) === /돋움/.test(ko[1]) || shown === "Pretendard" && /^Pretendard /.test(m.f[current]);
    if (!shown || shown !== m.f[current] && !alias) return false;
    // 글자 크기만 고친 안쪽 span은 상위 모양에서 크기를 물려받는다.
    if (host.tagName === "SPAN") {
      const css = host.style.fontSize;
      const pt = parseFloat(css) * (css.endsWith("px") ? 0.75 : 1);
      keepSize ||= !css || Math.abs(pt - m.z * (m.q?.[current] || 100) / 10000) > 0.01;
      keepWeight ||= !host.style.fontWeight;
    }
    const parts = [];
    let prev = m.s, at = 0;
    for (const ch of node.data) {
      const s = scriptOf(ch,prev);
      if (!parts.length || s !== prev) parts.push({s,from:at});
      at += ch.length;
      prev = s;
    }
    if (parts.every(part => part.s === m.s)) return false;
    const selection = node.ownerDocument.getSelection();
    const caret = selection?.isCollapsed && selection.anchorNode === node ? selection.anchorOffset : null;
    const replaceHost = host === parent && host.tagName === "SPAN" && host.childNodes.length === 1 && !host.id;
    const content = node.ownerDocument.createDocumentFragment();
    let point;
    for (const [index,part] of parts.entries()) {
      const text = node.ownerDocument.createTextNode(node.data.slice(part.from,parts[index+1]?.from));
      if (caret != null && !point && caret <= part.from + text.length) point = [text,caret-part.from];
      if (part.s === m.s && !replaceHost) { content.append(text); continue; }
      const span = replaceHost ? host.cloneNode(false) : node.ownerDocument.createElement("span");
      if (part.s !== m.s) {
        const i = scripts.indexOf(part.s);
        const size = m.z * (m.q?.[i] || 100) / 10000;
        span.dataset.hwpChar = JSON.stringify({...m,s:part.s});
        span.removeAttribute("data-font-face");
        span.style.fontFamily = JSON.stringify(m.f[i]);
        if (!keepWeight) span.style.fontWeight = m.b ? "bold" : String(fontWeight(m.f[i]));
        if (!keepSize) span.style.fontSize = size + "pt";
        if (m.r && !keepWidth) {
          span.style.fontStretch = m.r[i] + "%";
          span.classList.toggle("hwp-cond",m.r[i] !== 100);
        }
        if (m.p && !keepSpacing) span.style.letterSpacing = m.p[i] * size / 100 + "pt";
      }
      span.append(text); content.append(span);
    }
    const word = parent.closest(".hwp-word");
    if (word && parts.some(part => part.s !== "l")) word.classList.remove("hwp-word");
    (replaceHost ? host : node).replaceWith(content);
    if (point) { selection.collapse(...point); window.MG?.rememberRange(); }
    return true;
  }
  return {scripts, read, fromShape, scriptOf, formatText};
});
