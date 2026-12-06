(()=> {
  "use strict";
  const MG = window.MG;
  const { editor, canvas } = MG;
  const { segments, bounds, BARRIER } = window.MGTextRanges;
  const locked = ".locked,[data-locked='true'],.inline-chart,del.trk-del";
  const terms = {
    bold: /굵|볼드|진하게|두껍|강조|bold/i, italic: /이탤릭|기울|italic/i,
    underline: /밑줄|언더라인|underline/i, strike: /취소선|가운데줄|strikethrough/i,
    color: /색|컬러|color|빨갛|파랗|붉|푸른/i, highlight: /형광|하이라이트|바탕색|배경색|highlight/i,
    sizePt: /크기|포인트|(?:글자|글씨|제목|폰트|글꼴).{0,8}(?:키워|줄여|크게|작게)|\d\s*pt|font.?size/i,
    fontFamily: /글꼴|폰트|서체|바탕체|고딕|명조|돋움|font family/i,
    align: /정렬|가운데로|중앙에|align/i,
  };
  function isRequest(prompt) {
    const text = prompt.trim();
    if (!text || /어떻게\s*(하|쓰|넣|바꾸|바꿔|적용|설정|해)|하는\s*방법|방법.{0,8}(?:알|설명)|설명해|알려\s*주|알려\s*줘|추천만|제안만|하지\s*마|하지\s*말|how (do|can|to)|explain/i.test(text)) return false;
    if (/(?:표|그림|차트|이미지).{0,10}(?:만들|생성|그려|삽입)/.test(text)) return false;
    const design = /디자인|꾸며|꾸미|서식|스타일링|typography|format/i.test(text) || Object.values(terms).some(regex => regex.test(text));
    return design && /해\s*(?:줘|주|줄|볼|봐)|해주세요|해\s*라|하세|바꿔|바꾸|적용|꾸며|입혀|넣어|맞춰|키워|줄여|표시해|정리해|강조해|부탁|(?:굵게|정렬)\s*[.!]?$|(?:^|\s)(?:make|apply|format|bold|underline|italicize|highlight|style|set|change)\b/i.test(text);
  }

  function unitsFor(selection) {
    const units = [];
    // Paragraphs with mixed inline and nested blocks also occur in pasted HTML.
    const blocks = new Set(MG.textBlocks());
    for (const el of editor.querySelectorAll("div")) {
      if (!el.querySelector("div,p,h1,h2,h3,h4,h5,h6,li,blockquote,th,td") && !el.closest("p,li,th,td")) blocks.add(el);
    }
    if (!blocks.size && editor.textContent.trim()) blocks.add(editor);
    for (const block of blocks) {
      if (block.closest(`${BARRIER},${locked}`) || selection && !selection.intersectsNode(block)) continue;
      segments(block, locked).forEach((segment, index) => {
        const limits = bounds(segment.runs, selection);
        if (!limits) return;
        for (let start = limits[0]; start < limits[1];) {
          let end = Math.min(start + 2400, limits[1]);
          if (end < limits[1] && /[\uDC00-\uDFFF]/.test(segment.text[end])) end--;
          const text = segment.text.slice(start, end);
          if (text.trim()) units.push({id:"B" + (units.length + 1), block, index, start, text, original:segment.text});
          start = end;
        }
      });
    }
    return units;
  }
  function batchUnits(units) {
    const groups = [];
    let rows = [], length = 0;
    for (const item of units) {
      const row = {id:item.id, tag:item.block.tagName.toLowerCase(), text:item.text};
      const size = JSON.stringify(row).length + 1;
      if (rows.length && length + size > 6000) { groups.push(rows); rows = []; length = 0; }
      rows.push(row); length += size;
    }
    if (rows.length) groups.push(rows);
    return groups;
  }
  function checkedStyle(input, prompt) {
    if (!input || typeof input !== "object") return {};
    const style = {};
    const specific = Object.entries(terms).filter(([,re]) => re.test(prompt)).map(([key]) => key);
    for (const [key, value] of Object.entries(input)) {
      if (!Object.hasOwn(terms, key) || specific.length && !specific.includes(key)) continue;
      if (["bold","italic"].includes(key) && typeof value === "boolean") style[key] = value;
      else if (["underline","strike"].includes(key) && value === true) style[key] = true;
      else if (["color","highlight"].includes(key) && /^#[0-9a-f]{6}$/i.test(value)) style[key] = value;
      else if (key === "sizePt" && Number.isFinite(value) && value >= 5 && value <= 200) style[key] = value;
      else if (key === "fontFamily" && typeof value === "string" && /^[\p{L}\p{M}\p{N} ()_-]{1,80}$/u.test(value)) style[key] = value;
      else if (key === "align" && ["left","center","right","justify"].includes(value)) style[key] = value;
    }
    return style;
  }
  function resolveTarget(edit) {
    const {unit,start,end} = edit;
    if (!editor.contains(unit.block) || unit.block.closest(`${BARRIER},${locked}`)) return null;
    const segment = segments(unit.block, locked)[unit.index];
    if (!segment || segment.text !== unit.original) return null;
    const range = MG.rangeFor(segment.runs, start, end);
    return range ? {range, segment} : null;
  }
  function apply(edit, target) {
    const {unit, start, end, style} = edit;
    const {segment} = target;
    let changed = false;
    if (style.align && unit.block !== editor && start === 0 && end === segment.text.length && unit.block.textContent === segment.text && getComputedStyle(unit.block).textAlign !== style.align) {
      unit.block.style.textAlign = style.align;
      changed = true;
    }
    for (const part of segment.runs) {
      const left = Math.max(start, part.start) - part.start, right = Math.min(end, part.end) - part.start;
      if (left >= right) continue;
      const span = document.createElement("span");
      const css = getComputedStyle(part.node.parentElement);
      if (typeof style.bold === "boolean" && (Number(css.fontWeight) >= 600) !== style.bold) span.style.fontWeight = style.bold ? "bold" : "normal";
      if (typeof style.italic === "boolean" && (css.fontStyle === "italic") !== style.italic) span.style.fontStyle = style.italic ? "italic" : "normal";
      const lines = [style.underline && "underline", style.strike && "line-through"].filter(Boolean);
      if (lines.length && !lines.every(line => css.textDecorationLine.includes(line))) span.style.textDecoration = lines.join(" ");
      if (style.sizePt && Math.abs(parseFloat(css.fontSize) * .75 - style.sizePt) > .02) span.style.fontSize = style.sizePt + "pt";
      if (style.fontFamily && css.fontFamily.split(",")[0].replace(/["']/g,"").trim() !== style.fontFamily) span.style.fontFamily = '"' + style.fontFamily + '"';
      if (style.color) { span.style.color = style.color; if (span.style.color === css.color) span.style.removeProperty("color"); }
      if (style.highlight) { span.style.backgroundColor = style.highlight; if (span.style.backgroundColor === css.backgroundColor) span.style.removeProperty("background-color"); }
      if (!span.style.length) continue;
      let text = part.node;
      if (right < text.length) text.splitText(right);
      if (left) text = text.splitText(left);
      text.replaceWith(span);
      span.append(text);
      changed = true;
    }
    return changed;
  }
  function placeCursor(cursor, range) {
    const measure = () => {
      const raw = [...range.getClientRects()].find(r => r.width && r.height);
      return raw && MG.documentRect(range.startContainer, raw);
    };
    let rect = measure();
    if (!rect) return;
    const view = canvas.getBoundingClientRect();
    const bottom = document.documentElement.classList.contains("android-compact") || document.body.classList.contains("android-compact")
      ? Math.min(view.bottom, document.querySelector("#inspector").getBoundingClientRect().top) : view.bottom;
    if (rect.top < view.top + 16 || rect.bottom > bottom - 16 || rect.left < view.left || rect.left > view.right - 20) {
      canvas.scrollBy({top:rect.top - view.top - Math.max(35,(bottom-view.top)*.38),left:rect.left < view.left || rect.left > view.right - 20 ? rect.left-view.left-35 : 0,behavior:"instant"});
      rect = measure() || rect;
    }
    cursor.style.transform = `translate(${Math.round(rect.left + 2)}px, ${Math.round(rect.bottom - 2)}px)`;
    cursor.hidden = false;
  }
  async function run({id, prompt, selection, scope, status, signal}) {
    const turn = MG.doc.turn;
    const units = unitsFor(selection), groups = batchUnits(units);
    if (!units.length) return "서식을 바꿀 수 있는 본문이 없습니다.";
    const edits = [];
    const verify = () => {
      if (signal.aborted) throw new Error("서식 적용을 멈췄습니다.");
      if (turn !== MG.doc.turn || MG.doc.settings.readOnly) throw new Error("문서가 바뀌어 서식 적용을 멈췄습니다.");
    };
    for (const [i,group] of groups.entries()) {
      verify();
      status(`서식을 적용할 구절을 찾고 있습니다${groups.length > 1 ? ` (${i+1}/${groups.length})` : ""}.`);
      const result = await MG.host.ai.ask(id,{action:"design-format",prompt,context:JSON.stringify(group),scope,title:MG.doc.title,history:[]},()=>{});
      verify();
      if (!result.ok) throw new Error(result.error || "서식 요청을 처리하지 못했습니다.");
      const data = JSON.parse(result.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,""));
      if (!Array.isArray(data?.edits)) throw new Error("AI가 적용할 서식을 올바른 형식으로 보내지 않았습니다.");
      for (const item of data.edits) {
        if (!group.some(row => row.id === item?.id) || typeof item.quote !== "string" || !item.quote.trim()) continue;
        const unit = units.find(row => row.id === item.id);
        const at = unit.text.indexOf(item.quote);
        const style = checkedStyle(item.style, prompt);
        if (at < 0 || at !== unit.text.lastIndexOf(item.quote) || !Object.keys(style).length) continue;
        const start = unit.start + at, end = start + item.quote.length;
        if (!edits.some(e => e.unit === unit && e.start === start && e.end === end && JSON.stringify(e.style) === JSON.stringify(style))) edits.push({unit,start,end,style});
      }
    }
    if (!edits.length) return "요청한 서식을 적용할 구절을 찾지 못했습니다.";
    if (edits.some(edit => !resolveTarget(edit))) throw new Error("분석 중에 원문이 바뀌었습니다. 다시 요청해 주세요.");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pause = ms => new Promise(resolve => setTimeout(resolve, reduced ? 0 : ms));
    const cursor = document.createElement("div");
    cursor.className = "mg-format-cursor"; cursor.setAttribute("aria-hidden","true"); cursor.hidden = true;
    cursor.innerHTML = '<svg viewBox="0 0 24 28" aria-hidden="true"><path d="M2 2.2v20.1l5.7-5 4.4 8 3.5-1.9-4.5-7.9h7.7z"/></svg><span>AI</span>';
    document.body.append(cursor);
    MG.workspace.classList.add("is-formatting");
    if (document.activeElement === MG.$("prompt")) document.activeElement.blur();
    let showing = null;
    const followViewport = document.documentElement.classList.contains("mg-android")
      ? new ResizeObserver(() => { if (showing) placeCursor(cursor, showing); }) : null;
    followViewport?.observe(canvas);
    followViewport?.observe(document.querySelector("#inspector"));
    let applied = 0, interrupted = false;
    const interrupt = () => { interrupted = true; };
    const beforeInput = () => {
      interrupt();
      if (applied && turn === MG.doc.turn) MG.record();
    };
    const stopEarly = () => signal.aborted || interrupted || turn !== MG.doc.turn || MG.doc.settings.readOnly;
    MG.record();
    editor.addEventListener("beforeinput",beforeInput,true);
    document.addEventListener("mg:history",interrupt);
    try {
      for (const [i,edit] of edits.entries()) {
        if (stopEarly()) break;
        const target = resolveTarget(edit);
        if (!target) { interrupted = true; break; }
        status(`본문에 서식 적용 중 · ${i+1}/${edits.length}`);
        showing = target.range;
        placeCursor(cursor, showing);
        if (CSS.highlights) CSS.highlights.set("mg-format-target", new Highlight(showing));
        await pause(Math.max(45,Math.min(300,2600/edits.length)));
        showing = null;
        if (stopEarly()) break;
        const current = resolveTarget(edit);
        if (!current) { interrupted = true; break; }
        if (apply(edit,current)) {
          applied++;
          MG.changed(false);
        }
      }
      await pause(120);
    } finally {
      followViewport?.disconnect();
      editor.removeEventListener("beforeinput",beforeInput,true);
      document.removeEventListener("mg:history",interrupt);
      CSS.highlights?.delete("mg-format-target");
      cursor.remove();
      MG.workspace.classList.remove("is-formatting");
      if (applied && turn === MG.doc.turn && !interrupted) MG.commit();
    }
    if (stopEarly()) return applied ? `서식 적용을 멈췄습니다. ${applied}곳에 적용했습니다.` : "서식 적용을 멈췄습니다.";
    return applied ? `본문 ${applied}곳에 서식을 적용했습니다. ${MG.shortcutLabel("Ctrl+Z")}로 한 번에 되돌릴 수 있습니다.` : "대상 구절에 요청한 서식이 이미 적용되어 있습니다.";
  }
  window.MGDesign = {isRequest,run};
})();
