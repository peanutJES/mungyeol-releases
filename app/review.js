// 검토·도구 탭에 더하는 한글 고급 기능: 변경 내용 추적, 메일 머지, 한자 변환(F9).
"use strict";
(() => {
  const MG = window.MG;
  const { $, esc, icon, editor, ui, doc, host } = MG;
  const R = () => window.MGRibbon;
  const prefs = () => R().prefs;

  // ================================================================ 변경 내용 추적
  const trk = { on: false, final: false };
  const ZW = "​";
  const nowStamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const author = () => prefs().author || "나";
  const changeEls = () => [...editor.querySelectorAll("ins.trk-ins, del.trk-del")];
  function makeMark(tag) {
    const el = document.createElement(tag);
    el.className = tag === "ins" ? "trk-ins" : "trk-del";
    el.dataset.author = author();
    el.dataset.time = nowStamp();
    return el;
  }
  const insideMine = (node) => { const el = (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.("ins.trk-ins"); return el && editor.contains(el) && el.dataset.author === author() ? el : null; };
  const insideDel = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.("del.trk-del");

  // 고른 범위의 글자: 내가 막 넣은 글(추적 중 삽입)은 정말 지우고, 원래 글은 지운 표시(del)로 감싼다
  function markDeleted(range) {
    const root = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentNode;
    const nodes = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (range.intersectsNode(n) && editor.contains(n)) nodes.push(n);
    let first = null, last = null;
    for (const n of nodes) {
      const s = n === range.startContainer ? range.startOffset : 0;
      const e = n === range.endContainer ? range.endOffset : n.data.length;
      if (s >= e) continue;
      let t = n;
      if (e < t.data.length) t.splitText(e);
      if (s > 0) t = t.splitText(s);
      if (insideMine(t)) { const ins = insideMine(t); t.remove(); if (!ins.textContent.replace(/​/g, "")) ins.remove(); continue; }
      if (insideDel(t)) { first ||= insideDel(t); last = insideDel(t); continue; }
      const del = makeMark("del");
      t.parentNode.insertBefore(del, t);
      del.append(t);
      // 바로 옆의 같은 사람 지운 표시와 합친다
      const prev = del.previousSibling;
      if (prev && prev.nodeType === 1 && prev.matches("del.trk-del") && prev.dataset.author === del.dataset.author) { prev.append(...del.childNodes); del.remove(); first ||= prev; last = prev; }
      else { first ||= del; last = del; }
    }
    return { first, last };
  }
  function caretAt(node, offset) { const r = document.createRange(); r.setStart(node, offset); r.collapse(true); MG.selectRange(r); return r; }
  function ensureInsertPoint() {
    let r = MG.activeRange();
    if (!r) return;
    if (!r.collapsed) {
      const { last } = markDeleted(r);
      if (last) { const x = document.createRange(); x.setStartAfter(last); x.collapse(true); MG.selectRange(x); r = x; }
    }
    if (insideMine(r.startContainer)) return;
    // 지운 표시 안에서 쓰면 그 바깥 뒤로
    const del = insideDel(r.startContainer);
    if (del) { const x = document.createRange(); x.setStartAfter(del); x.collapse(true); MG.selectRange(x); r = x; }
    const ins = makeMark("ins");
    ins.textContent = ZW;
    r.insertNode(ins);
    caretAt(ins.firstChild, 1);
  }
  editor.addEventListener("keydown", (e) => {
    if (!trk.on || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.key.length === 1 || e.key === "Process") ensureInsertPoint();
  }, true);
  editor.addEventListener("beforeinput", (e) => {
    if (!trk.on || e.isComposing) return;
    const t = e.inputType;
    if (!/^delete(Content|Word|Soft|Hard)?(Backward|Forward)?$|^deleteByCut$|^deleteContent$/.test(t)) return;
    const sel = window.getSelection();
    let r = MG.activeRange();
    if (!r) return;
    if (r.collapsed) {
      const back = /Backward/.test(t);
      sel.modify("extend", back ? "backward" : "forward", /Word/.test(t) ? "word" : "character");
      r = MG.activeRange();
      if (!r || !r.toString().replace(/​/g, "")) { sel.collapseToEnd(); return; } // 문단 합치기 등은 그대로 둔다
    }
    e.preventDefault();
    const back = /Backward/.test(t);
    const startNode = r.startContainer, startOff = r.startOffset;
    const { first, last } = markDeleted(r);
    const x = document.createRange();
    if (back && first) x.setStartBefore(first);
    else if (last) x.setStartAfter(last);
    else { try { x.setStart(startNode, startOff); } catch { x.selectNodeContents(editor); } }
    x.collapse(true);
    MG.selectRange(x);
    MG.commit();
  });
  editor.addEventListener("mouseover", (e) => { const m = e.target.closest("ins.trk-ins, del.trk-del"); if (m && !m.title) m.title = `${m.dataset.author || ""} · ${m.dataset.time || ""} · ${m.tagName === "INS" ? "넣음" : "지움"}`; });

  function setTracking(on) {
    trk.on = on;
    document.body.classList.toggle("trk-on", on);
    MG.toast(on ? `변경 내용 추적을 켰어요. 고친 곳이 ‘${author()}’ 이름으로 표시돼요.` : "변경 내용 추적을 껐어요. 이미 표시된 변경은 남아 있어요.");
    R().render();
  }
  function startTracking() {
    if (trk.on) { setTracking(false); return; }
    if (prefs().author) { setTracking(true); return; }
    MG.simpleSheet({
      glyph: "rename", title: "변경 내용 추적", lead: "고친 곳에 붙일 이름을 정해요. 여럿이 돌려 보는 문서라면 서로 다른 이름을 쓰세요.",
      body: `<label class="field"><span>이름</span><input class="input" name="n" maxlength="20" value="나" autofocus></label>`, ok: "추적 시작",
      onSubmit: (d) => { prefs().author = String(d.get("n")).trim().slice(0, 20) || "나"; localStorage.setItem("mg.prefs", JSON.stringify(prefs())); setTracking(true); },
    });
  }
  function resolve(el, accept) {
    const isIns = el.tagName === "INS";
    if (accept === isIns) { el.querySelectorAll?.("*"); const t = document.createTextNode(""); el.replaceWith(...[...el.childNodes].map((n) => { if (n.nodeType === 3) n.data = n.data.replace(/​/g, ""); return n; })); void t; }
    else el.remove();
  }
  function resolveSome(accept, all) {
    const r = MG.activeRange() || ui.lastRange;
    let targets = changeEls();
    if (!all) {
      targets = targets.filter((el) => r && (r.collapsed ? el.contains(r.startContainer) || el === r.startContainer || (r.startContainer.nodeType === 1 && r.startContainer.childNodes[r.startOffset - 1] === el) : r.intersectsNode(el)));
      if (!targets.length) { const nx = nextChange(1, true); if (nx) targets = [nx]; }
    }
    if (!targets.length) { MG.toast("처리할 변경 내용이 없어요.", "warn"); return; }
    targets.forEach((el) => resolve(el, accept));
    editor.normalize();
    MG.commit();
    MG.toast(`${targets.length}곳을 ${accept ? "적용" : "되돌림"}했어요.`);
    R().render();
  }
  function nextChange(dir, peek = false) {
    const list = changeEls();
    if (!list.length) { if (!peek) MG.toast("변경 내용이 없어요.", "warn"); return null; }
    const r = MG.activeRange() || ui.lastRange;
    let pick = null;
    if (r) {
      const after = list.filter((el) => { const c = r.comparePoint(el, 0); return dir > 0 ? c > 0 : c < 0; });
      pick = dir > 0 ? after[0] : after.at(-1);
    }
    pick ||= dir > 0 ? list[0] : list.at(-1);
    if (peek) return pick;
    const x = document.createRange(); x.selectNodeContents(pick); MG.selectRange(x, true);
    R().flash(pick);
    return pick;
  }

  // ================================================================ 메일 머지
  let mmData = null; // { name, headers, rows }
  function fieldSpan(name) { return `<span class="mm-field" contenteditable="false" data-field="${esc(name)}">«${esc(name)}»</span>&#8203;`; }
  function insertField(anchor) {
    const cols = mmData?.headers || [];
    const items = cols.map((c) => ({ label: c, run: () => MG.insertHTML(fieldSpan(c)) }));
    MG.showMenu(anchor || document.body, [...items, ...(items.length ? ["-"] : []), { label: "이름을 직접 적어 넣기…", icon: "rename", run: askField }, { label: mmData ? "다른 자료 불러오기…" : "자료(CSV·엑셀) 불러오기…", icon: "folder", run: () => loadData().then(() => mmData && insertField(anchor)) }], { title: mmData ? `‘${mmData.name}’의 칸` : "메일 머지 필드" });
  }
  function askField() {
    MG.simpleSheet({
      glyph: "textBox", title: "필드 넣기", lead: "자료의 머리글(첫 줄)과 같은 이름을 적어요.",
      body: '<label class="field"><span>필드 이름</span><input class="input" name="f" maxlength="40" autofocus placeholder="예: 이름"></label>', ok: "넣기",
      onSubmit: (d) => { const f = String(d.get("f")).trim(); if (!f) throw new Error("이름을 적어 주세요."); MG.insertHTML(fieldSpan(f)); },
    });
  }
  async function loadData() {
    const r = await host.mm?.pick();
    if (!r || r.cancelled) return null;
    if (!r.ok) { MG.toast(r.error || "자료를 읽지 못했어요.", "warn"); return null; }
    mmData = { name: r.name, headers: r.headers, rows: r.rows };
    MG.toast(`‘${r.name}’에서 ${r.rows.length}명(줄)을 불러왔어요.`);
    return mmData;
  }
  async function mergeDialog() {
    if (!mmData && !(await loadData())) return;
    const used = [...new Set([...editor.querySelectorAll(".mm-field")].map((f) => f.dataset.field))];
    const missing = used.filter((f) => !mmData.headers.includes(f));
    const preview = mmData.rows.slice(0, 5);
    MG.openSheet({
      wide: true,
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("mailMerge")}</div><h2>메일 머지</h2><p class="lead">‘${esc(mmData.name)}’ · ${mmData.rows.length}줄 · 문서의 필드 ${used.length}개${used.length ? `(${used.map(esc).join(", ")})` : ""}</p></div>
        ${!used.length ? '<div class="msg-error">' + icon("alert") + '<div>문서에 필드가 없어요. 도구 탭의 ‘필드 넣기’로 «이름» 같은 칸을 먼저 넣어 주세요.</div></div>' : ""}
        ${missing.length ? '<div class="msg-error">' + icon("alert") + `<div>자료에 없는 필드: ${missing.map(esc).join(", ")} — 빈칸으로 들어가요.</div></div>` : ""}
        <div class="mm-table"><table><thead><tr><th>#</th>${mmData.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${preview.map((row, i) => `<tr><td>${i + 1}</td>${mmData.headers.map((_, j) => `<td>${esc(row[j] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table>${mmData.rows.length > 5 ? `<p class="hint">… 외 ${mmData.rows.length - 5}줄</p>` : ""}</div>
        <div class="field"><span>만들기</span><div class="seg-mini grow" id="mm-out"><button type="button" data-v="doc" aria-pressed="true">새 문서로 합치기</button><button type="button" data-v="pdf" aria-pressed="false">PDF 하나로 저장</button></div></div></div>
        <div class="sheet-foot"><button type="button" class="btn left" data-mm="reload">다른 자료</button><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary"${used.length ? "" : " disabled"}>${icon("mailMerge")} 합치기</button></div>`,
      onOpen: (f) => {
        let out = "doc";
        f.querySelector("#mm-out").onclick = (e) => { const x = e.target.closest("[data-v]"); if (!x) return; out = x.dataset.v; x.parentElement.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === x)); };
        f._out = () => out;
        f.querySelector('[data-mm="reload"]').onclick = () => MG.closeSheet().then(() => loadData()).then((d) => d && mergeDialog());
      },
      onSubmit: async () => {
        const out = $("sheet-form")._out();
        const base = MG.docHTML();
        const parts = mmData.rows.map((row) => {
          const holder = document.createElement("div");
          holder.innerHTML = base;
          holder.querySelectorAll(".mm-field").forEach((f) => { const j = mmData.headers.indexOf(f.dataset.field); f.replaceWith(document.createTextNode(j >= 0 ? String(row[j] ?? "") : "")); });
          return holder.innerHTML;
        });
        // 필드 뒤에 붙여 둔 보이지 않는 칸 문자(커서 자리용)는 합친 문서에서 뺀다
        const merged = parts.join('<hr class="manual-break">').replace(/​/g, "");
        const title = `${doc.title} — 메일 머지`;
        const settings = JSON.parse(JSON.stringify(doc.settings));
        if (out === "doc") {
          await MG.closeSheet();
          if (doc.dirty && !(await MG.saveDoc().catch(() => false))) { /* 저장 안 해도 새 문서는 연다 */ }
          MG.loadDocument({ title, html: merged, settings });
          MG.commit();
          MG.toast(`${parts.length}쪽짜리 메일 머지 문서를 만들었어요.`);
        } else {
          const keep = { html: editor.innerHTML, title: doc.title, dirty: doc.dirty };
          editor.innerHTML = merged;
          const t0 = doc.title; doc.title = title;
          try { await MG.exportDoc("pdf"); } finally { editor.innerHTML = keep.html; doc.title = t0; MG.refreshDocument(); }
        }
      },
    });
  }

  // ================================================================ 한자 변환(F9)
  const cache = new Map();
  function wordAtCaret() {
    let r = MG.activeRange() || ui.lastRange;
    if (!r) return null;
    if (!r.collapsed && r.toString().trim()) return r;
    MG.selectRange(r);
    const sel = window.getSelection();
    sel.modify("move", "backward", "word");
    sel.modify("extend", "forward", "word");
    r = MG.activeRange();
    // 낱말 뒤 조사·빈칸은 뺀다
    if (r) { const t = r.toString(); const m = t.match(/^[\s]*([가-힣一-鿿]+)/); if (m && m[1].length < t.length) { const start = r.startOffset + t.indexOf(m[1]); if (r.startContainer.nodeType === 3) { const x = document.createRange(); x.setStart(r.startContainer, start); x.setEnd(r.startContainer, Math.min(r.startContainer.length, start + m[1].length)); MG.selectRange(x); r = x; } } }
    return r && r.toString().trim() ? r : null;
  }
  async function hanja(anchor) {
    const r = wordAtCaret();
    if (!r) { MG.toast("바꿀 낱말에 커서를 두거나 골라 주세요.", "warn"); return; }
    const word = r.toString().trim();
    const isHanja = /[一-鿿]/.test(word);
    if (!/^[가-힣一-鿿\s]+$/.test(word) || word.length > 20) { MG.toast("한글이나 한자 낱말을 골라 주세요(20자까지).", "warn"); return; }
    if (!MG.ai.status?.ready) await MG.loadAIStatus();
    if (!MG.ai.status?.ready) { MG.toast("한자 변환은 AI 연결이 필요해요. 키보드의 ‘한자’ 키로도 바꿀 수 있어요.", "warn"); MG.openAISetup(); return; }
    const rect = r.getBoundingClientRect();
    const at = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
    MG.showMenu(document.body, [{ html: `<div class="pm-title">한자 ${isHanja ? "→ 한글" : "변환"} · ${esc(word)}</div><div class="hj-wait"><span class="thinking"><i></i><i></i><i></i></span> 후보를 찾는 중</div>` }], { at, className: "hanja-pop" });
    const keep = r.cloneRange();
    let list = cache.get(word);
    if (!list) {
      const res = await host.ai.ask(`hj${Date.now()}`, { action: isHanja ? "hangulize" : "hanja", prompt: word, context: "", scope: "none", title: doc.title, history: [] }, () => {});
      if (!res.ok) { MG.hidePopover(); MG.toast(res.error || "후보를 받지 못했어요.", "warn"); return; }
      try { const m = res.text.match(/\[[\s\S]*\]/); list = JSON.parse(m ? m[0] : "[]").filter((x) => x && (x.hanja || x.hangul)).slice(0, 8); } catch { list = []; }
      cache.set(word, list);
    }
    if (!list.length) { MG.hidePopover(); MG.toast(isHanja ? "읽는 법을 찾지 못했어요." : "한자로 쓰는 말이 아니에요(고유어일 수 있어요).", "warn"); return; }
    const apply = (text) => { MG.selectRange(keep); MG.exec("insertText", text); MG.hidePopover(); };
    if (isHanja) {
      const h = list[0].hangul || "";
      MG.showMenu(document.body, [{ html: `<div class="pm-title">${esc(word)} 읽기</div>` }, { label: `${h}  (한글로)`, run: () => apply(h) }, { label: `${h}(${word})`, run: () => apply(`${h}(${word})`) }], { at, className: "hanja-pop" });
      return;
    }
    // 글자 수가 다른 후보는 버리고, 글자별 훈음(chars)이 없으면 옛 형식(meaning 안의 "기록할 기, …")에서 나눠 쓴다
    const chars = (x) => {
      if (Array.isArray(x.chars) && x.chars.length) return x.chars.map((c) => ({ c: String(c.c || ""), hun: String(c.hun || ""), eum: String(c.eum || "") }));
      const parts = String(x.meaning || "").split("—")[0].split(/[,，·]/).map((t) => t.trim()).filter(Boolean);
      return Array.from(String(x.hanja)).map((c, k) => { const m = /^(.*\S)\s+(\S)$/.exec(parts[k] || ""); return { c, hun: m ? m[1] : "", eum: m ? m[2] : "" }; });
    };
    const sense = (x) => (Array.isArray(x.chars) ? String(x.meaning || "") : String(x.meaning || "").split("—").slice(1).join("—").trim() || String(x.meaning || ""));
    list = list.filter((x) => Array.from(String(x.hanja || "")).length === Array.from(word).length);
    if (!list.length) { MG.hidePopover(); MG.toast(`‘${word}’에 맞는 한자어 후보가 없어요.`, "warn"); return; }
    const sample = (x, f) => (f === "kh" ? `${word}(${x.hanja})` : f === "hk" ? `${x.hanja}(${word})` : x.hanja);
    const html = `<div class="pm-title">한자 변환 · ${esc(word)}</div><div class="hj-list">${list.map((x, i) => `<button type="button" class="hj-item" data-hj="${i}"><span class="hj-n">${i + 1}</span><span class="hj-ch">${esc(x.hanja)}</span><span class="hj-body"><span class="hj-chars">${chars(x).map((c) => `<span class="hj-c"><b>${esc(c.c)}</b>${esc([c.hun, c.eum].filter(Boolean).join(" "))}</span>`).join("")}</span><span class="hj-m">${esc(sense(x))}</span></span></button>`).join("")}</div>
      <div class="hj-fmt-title">넣는 모양</div>
      <div class="hj-fmt seg-mini grow" id="hj-fmt"><button type="button" data-f="h" aria-pressed="true"><b class="hj-ex"></b><small>한자만</small></button><button type="button" data-f="kh" aria-pressed="false"><b class="hj-ex"></b><small>한글 뒤에 한자</small></button><button type="button" data-f="hk" aria-pressed="false"><b class="hj-ex"></b><small>한자 뒤에 한글</small></button></div>
      <div class="hj-note">AI가 사전을 바탕으로 낸 후보예요. 뜻을 확인하고 고르세요 · ↑↓·Enter·숫자 키</div>`;
    MG.showMenu(document.body, [{ html }], { at, className: "hanja-pop" });
    const pop = $("popover");
    let fmt = "h";
    pop.querySelector("#hj-fmt").onclick = (e) => { const x = e.target.closest("[data-f]"); if (!x) return; fmt = x.dataset.f; x.parentElement.querySelectorAll("button").forEach((y) => y.setAttribute("aria-pressed", y === x)); };
    const pick = (i) => { const x = list[i]; if (!x) return; apply(fmt === "kh" ? `${word}(${x.hanja})` : fmt === "hk" ? `${x.hanja}(${word})` : x.hanja); };
    // 지금 가리킨 후보로 '넣는 모양' 예시를 바꾼다
    let cur = 0;
    const mark = (i) => {
      cur = Math.max(0, Math.min(list.length - 1, i));
      pop.querySelectorAll("[data-hj]").forEach((b) => b.classList.toggle("on", Number(b.dataset.hj) === cur));
      pop.querySelectorAll("#hj-fmt [data-f]").forEach((b) => { b.querySelector(".hj-ex").textContent = sample(list[cur], b.dataset.f); });
    };
    mark(0);
    pop.querySelectorAll("[data-hj]").forEach((b) => { b.onclick = () => pick(Number(b.dataset.hj)); b.onmouseenter = () => mark(Number(b.dataset.hj)); });
    const onKey = (e) => {
      if (pop.hidden) { document.removeEventListener("keydown", onKey, true); return; }
      const n = Number(e.key);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); mark(cur + (e.key === "ArrowDown" ? 1 : -1)); return; }
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); pick(cur); document.removeEventListener("keydown", onKey, true); return; }
      if (n >= 1 && n <= list.length) { e.preventDefault(); e.stopPropagation(); pick(n - 1); document.removeEventListener("keydown", onKey, true); }
    };
    document.addEventListener("keydown", onKey, true);
    void anchor;
  }
  document.addEventListener("keydown", (e) => { if (e.key === "F9" && !e.ctrlKey && !e.altKey && editor.contains(document.activeElement || editor)) { e.preventDefault(); MG.rememberRange(); hanja(); } });

  // ================================================================ 탭에 붙이기
  document.addEventListener("mg:ready", () => {
    const TABS = R().TABS;
    const T = (id, label, ic, run, extra = {}) => ({ id, label, icon: ic, run, ...extra });
    TABS.review.tools.push("|",
      T("track", "변경 내용 추적", "trackChanges", startTracking, { on: () => trk.on }),
      T("trkfinal", "최종본 보기", "eye", () => { trk.final = !trk.final; document.body.classList.toggle("trk-final", trk.final); R().render(); }, { on: () => trk.final }),
      T("trkprev", "이전 변경", "chevronUp", () => nextChange(-1)), T("trknext", "다음 변경", "chevronDown", () => nextChange(1)),
      T("trkok", "적용", "check", () => resolveSome(true, false)), T("trkno", "되돌림", "close", () => resolveSome(false, false)),
      T("trkall", "모두 적용", "checkAll", () => resolveSome(true, true), { more: true, menu: (a) => MG.showMenu(a, [{ label: "변경 내용 모두 적용", icon: "checkAll", run: () => resolveSome(true, true) }, { label: "변경 내용 모두 되돌림", icon: "close", run: () => resolveSome(false, true) }], { title: `변경 ${changeEls().length}곳` }) }),
    );
    TABS.tools.tools.splice(TABS.tools.tools.length - 2, 0,
      T("mmfield", "필드 넣기", "textBox", (a) => insertField(a), { more: true }), T("mm", "메일 머지", "mailMerge", mergeDialog), T("hanja", "한자 변환", "hanja", hanja), "|");
    const ins = TABS.insert.tools;
    ins.splice(ins.findIndex((t) => t.id === "symbol") + 1, 0, T("hanja", "한자", "hanja", hanja));
    const edit = TABS.edit.tools;
    edit.splice(edit.findIndex((t) => t.id === "convert") + 1, 0, T("hanja", "한자 변환", "hanja", hanja));
    R().render();
  });

  window.MGReview = { trk, startTracking, setTracking, resolveSome, nextChange, hanja, mergeDialog, insertField, loadData, setData: (d) => { mmData = d; }, markDeleted, ensureInsertPoint };
})();
