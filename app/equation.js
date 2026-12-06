// 수식(사용자 요청 2026-11-29 “수식 넣기 안 되는데? 수식편집기는 좀 더 편하게 쓸 수 있도록”).
// 한글 수식 편집기처럼 한글 수식 문법(HancomEQN: {a} over {b}, sqrt x, sum _{i=1} ^{n} …)으로 적고, 화면에는 MathML로 그린다.
// 문서에는 <span class="mg-eq" contenteditable="false" data-eq="스크립트">만 믿는다. 안의 MathML은 열 때·되돌릴 때마다 다시 그리고,
// 들어온 MathML은 sanitize(app.js)가 버린다. 한글 문서(HWPX)로 저장하면 hwpx-writer.js가 <hp:equation>에 같은 스크립트를 넣어
// 한글에서도 수식으로 고칠 수 있다. 리본 ‘수식’ 단추: 누르면 수식 편집기, 옆 화살표는 한글처럼 일반·분수/지수·도형·기타 공식 틀.
(() => {
  "use strict";
  const MG = window.MG;
  const { editor, esc, icon } = MG;

  // ---------------------------------------------------------------- 한글 수식 문법 → MathML
  const GREEK = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ",
    lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", omicron: "ο", pi: "π", varpi: "ϖ", rho: "ρ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "φ", varphi: "ϕ",
    chi: "χ", psi: "ψ", omega: "ω",
    ALPHA: "Α", BETA: "Β", GAMMA: "Γ", DELTA: "Δ", EPSILON: "Ε", ZETA: "Ζ", ETA: "Η", THETA: "Θ", IOTA: "Ι", KAPPA: "Κ", LAMBDA: "Λ", MU: "Μ", NU: "Ν",
    XI: "Ξ", OMICRON: "Ο", PI: "Π", RHO: "Ρ", SIGMA: "Σ", TAU: "Τ", UPSILON: "Υ", PHI: "Φ", CHI: "Χ", PSI: "Ψ", OMEGA: "Ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  };
  // 낱말로 쓰는 기호(연산·관계·화살표·논리·집합). mi(글자처럼)인지 mo(연산자)인지 나눈다
  const SYM_MO = {
    times: "×", div: "÷", "+-": "±", pm: "±", "-+": "∓", mp: "∓", cdot: "⋅", circ: "∘", bullet: "∙", ast: "∗", star: "⋆", oplus: "⊕", ominus: "⊖", otimes: "⊗", odot: "⊙",
    "<=": "≤", le: "≤", leq: "≤", ">=": "≥", ge: "≥", geq: "≥", "!=": "≠", ne: "≠", neq: "≠", "==": "≡", equiv: "≡", approx: "≈", sim: "∼", simeq: "≃", cong: "≅",
    propto: "∝", doteq: "≐", ll: "≪", gg: "≫", "<<": "≪", ">>": "≫", prec: "≺", succ: "≻",
    in: "∈", notin: "∉", owns: "∋", ni: "∋", subset: "⊂", supset: "⊃", subseteq: "⊆", supseteq: "⊇", sqsubset: "⊏", sqsupset: "⊐",
    cup: "∪", cap: "∩", union: "∪", inter: "∩", sqcup: "⊔", sqcap: "⊓", setminus: "∖", smallsetminus: "∖",
    wedge: "∧", vee: "∨", land: "∧", lor: "∨", neg: "¬", lnot: "¬", forall: "∀", exist: "∃", exists: "∃", therefore: "∴", because: "∵",
    "->": "→", rarrow: "→", to: "→", "<-": "←", larrow: "←", "<->": "↔", lrarrow: "↔", "=>": "⇒", RARROW: "⇒", "<=>": "⇔", LRARROW: "⇔", LARROW: "⇐",
    uparrow: "↑", downarrow: "↓", UPARROW: "⇑", DOWNARROW: "⇓", udarrow: "↕", nearrow: "↗", searrow: "↘", nwarrow: "↖", swarrow: "↙", mapsto: "↦",
    perp: "⊥", parallel: "∥", "//": "∥", vdash: "⊢", dashv: "⊣", models: "⊨", mid: "∣", nmid: "∤", divides: "∣",
    cdots: "⋯", ldots: "…", vdots: "⋮", ddots: "⋱", dots: "…",
  };
  const SYM_MI = {
    inf: "∞", infty: "∞", infinity: "∞", partial: "∂", nabla: "∇", emptyset: "∅", empty: "∅", angle: "∠", triangle: "△", deg: "°", degree: "°",
    prime: "′", hbar: "ℏ", aleph: "ℵ", ell: "ℓ", wp: "℘", Re: "ℜ", Im: "ℑ", square: "□", box: "□", diamond: "◇", BOX: "■", celsius: "℃", "dagger": "†",
    imath: "ı", jmath: "ȷ", top: "⊤", bot: "⊥", clubsuit: "♣", heartsuit: "♡", spadesuit: "♠", diamondsuit: "♢", sharp: "♯", flat: "♭", natural: "♮",
  };
  const FUNCS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "cosec", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "coth", "log", "ln", "lg", "exp",
    "det", "mod", "max", "min", "gcd", "lcm", "arg", "dim", "ker", "hom", "Pr"]);
  // 위아래에 붙는 큰 연산자(아래·위 첨자를 밑·위에 단다) / 옆에 붙는 것(적분)
  const BIG_UNDER = { sum: "∑", prod: "∏", coprod: "∐", bigcup: "⋃", bigcap: "⋂", bigsqcup: "⨆", bigoplus: "⨁", bigotimes: "⨂", bigodot: "⨀", biguplus: "⨄", bigvee: "⋁", bigwedge: "⋀", UNION: "⋃", INTER: "⋂", SUM: "∑", PROD: "∏" };
  const BIG_SIDE = { int: "∫", dint: "∬", tint: "∭", oint: "∮", odint: "∯", otint: "∰", INT: "∫", OINT: "∮" };
  const LIMITS = new Set(["lim", "Lim", "liminf", "limsup", "max", "min"]);
  const ACCENT = { bar: "‾", overline: "‾", vec: "→", hat: "ˆ", widehat: "ˆ", tilde: "˜", widetilde: "˜", dot: "˙", ddot: "¨", acute: "´", grave: "`", check: "ˇ", arch: "⌒", dyad: "↔", breve: "˘" };
  const UNDER = { under: "_", underline: "_" };
  const DELIM = { "(": "(", ")": ")", "[": "[", "]": "]", "{": "{", "}": "}", "|": "|", "||": "‖", lbrace: "{", rbrace: "}", langle: "⟨", rangle: "⟩", "<": "⟨", ">": "⟩",
    lceil: "⌈", rceil: "⌉", lfloor: "⌊", rfloor: "⌋", ".": "", "/": "/", "\\": "\\", vert: "|", VERT: "‖" };
  const OPS = ["<=>", "<->", "->", "<-", "=>", "<=", ">=", "!=", "==", "+-", "-+", "<<", ">>", "//", "||"];
  const MATRIX = { matrix: ["", ""], pmatrix: ["(", ")"], bmatrix: ["[", "]"], dmatrix: ["|", "|"], vmatrix: ["|", "|"], Bmatrix: ["{", "}"], cases: ["{", ""], pile: ["", ""], lpile: ["", ""], rpile: ["", ""], eqalign: ["", ""] };

  function tokenize(src) {
    const out = [];
    const s = String(src || "");
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '"') { const j = s.indexOf('"', i + 1); const end = j < 0 ? s.length : j; out.push({ t: "str", v: s.slice(i + 1, end) }); i = end + 1; continue; }
      if (c === "{" || c === "}") { out.push({ t: c }); i++; continue; }
      if (c === "^" || c === "_" || c === "#" || c === "&") { out.push({ t: c }); i++; continue; }
      if (c === "~") { out.push({ t: "space", v: "0.5em" }); i++; continue; }
      if (c === "`") { out.push({ t: "space", v: "0.17em" }); i++; continue; }
      if (c === "\\" && i + 1 < s.length) { out.push({ t: "op", v: s[i + 1] }); i += 2; continue; }
      const op = OPS.find((o) => s.startsWith(o, i));
      if (op) { out.push({ t: "op", v: op }); i += op.length; continue; }
      let m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
      if (m) { out.push({ t: "num", v: m[0] }); i += m[0].length; continue; }
      m = /^[A-Za-z]+/.exec(s.slice(i));
      if (m) { out.push({ t: "word", v: m[0] }); i += m[0].length; continue; }
      m = /^[ㄱ-ㆎ가-힣ᄀ-ᇿ]+/.exec(s.slice(i));
      if (m) { out.push({ t: "str", v: m[0] }); i += m[0].length; continue; }
      const cp = s.codePointAt(i);
      const ch = String.fromCodePoint(cp);
      out.push({ t: "op", v: ch });
      i += ch.length;
    }
    return out;
  }

  const X = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const mrow = (list) => (list.length === 1 ? list[0].m : `<mrow>${list.map((n) => n.m).join("")}</mrow>`);
  const node = (m, extra = {}) => ({ m, ...extra });
  const EMPTY = () => node("<mrow></mrow>");

  function toMathML(script) {
    const toks = tokenize(script);
    let p = 0;
    const peek = () => toks[p];
    const next = () => toks[p++];
    const isWord = (t, ...names) => t && t.t === "word" && names.includes(t.v);

    // 이름 하나를 MathML로(글꼴 상태 rm·it·bold를 따른다)
    function ident(text, font) {
      const style = font.bold ? ' style="font-weight:bold"' : "";
      if (font.rm) return `<mi mathvariant="normal"${style}>${X(text)}</mi>`;
      const one = [...text].map((ch) => `<mi${style}>${X(ch)}</mi>`).join("");
      return text.length > 1 ? `<mrow>${one}</mrow>` : one; // 낱말 하나는 한 덩어리(첨자가 낱말 전체에 붙는다)
    }
    function delim(t) {
      if (!t) return "";
      if (t.t === "{" ) return "{";
      if (t.t === "}") return "}";
      if (t.t === "op" || t.t === "word") return DELIM[t.v] ?? t.v;
      return "";
    }
    function fence(ch) { return ch ? `<mo fence="true" stretchy="true">${X(ch)}</mo>` : ""; }

    function parseSeq(stops, font = { rm: false, bold: false }) {
      const list = [];
      const f = { ...font };
      while (p < toks.length) {
        const t = peek();
        if (t.t === "}" && stops.has("}")) break;
        if (t.t === "#" && stops.has("#")) break;
        if (t.t === "&" && stops.has("&")) break;
        if (isWord(t, "RIGHT", "right") && stops.has("RIGHT")) break;
        if (t.t === "}") { next(); continue; } // 짝 없는 닫는 괄호는 건너뛴다
        if (t.t === "&" || t.t === "#") { next(); continue; }
        if (isWord(t, "rm", "RM")) { next(); f.rm = true; continue; }
        if (isWord(t, "it", "IT")) { next(); f.rm = false; f.bold = false; continue; }
        if (isWord(t, "bold", "BOLD")) { next(); f.bold = true; continue; }
        if (isWord(t, "over", "OVER", "atop", "ATOP")) {
          next();
          const top = list.pop() || EMPTY();
          const bottom = parseTerm(f) || EMPTY();
          list.push(node(`<mfrac${/atop/i.test(t.v) ? ' linethickness="0"' : ""}>${top.m}${bottom.m}</mfrac>`));
          continue;
        }
        const n = parseTerm(f);
        if (n) list.push(n);
      }
      return list;
    }
    function parseTerm(font) {
      let base = parseAtom(font);
      if (!base) {
        const t = peek();
        if (t && (t.t === "^" || t.t === "_")) base = EMPTY(); else return null;
      }
      let sub = null, sup = null;
      for (;;) {
        const t = peek();
        if (!t) break;
        if ((t.t === "_" || isWord(t, "sub", "SUB")) && !sub) { next(); sub = parseAtom(font) || EMPTY(); continue; }
        if ((t.t === "^" || isWord(t, "sup", "SUP")) && !sup) { next(); sup = parseAtom(font) || EMPTY(); continue; }
        break;
      }
      const tail = base.after || "";
      if (!sub && !sup) return node(base.m + tail);
      if (base.under) {
        if (sub && sup) return node(`<munderover>${base.m}${sub.m}${sup.m}</munderover>${tail}`);
        return node(sub ? `<munder>${base.m}${sub.m}</munder>${tail}` : `<mover>${base.m}${sup.m}</mover>${tail}`);
      }
      if (sub && sup) return node(`<msubsup>${base.m}${sub.m}${sup.m}</msubsup>${tail}`);
      return node(sub ? `<msub>${base.m}${sub.m}</msub>${tail}` : `<msup>${base.m}${sup.m}</msup>${tail}`);
    }
    function parseGroupArg(font) { // 인자 하나: {…} 묶음이거나 낱말·숫자 하나
      const a = parseAtom(font);
      return a || EMPTY();
    }
    function parseMatrix(kind, font) {
      if (peek()?.t !== "{") return node(`<mi>${X(kind)}</mi>`);
      next();
      const rows = [];
      let row = [];
      for (;;) {
        const cell = parseSeq(new Set(["}", "#", "&"]), font);
        row.push(cell);
        const t = next();
        if (!t || t.t === "}") break;
        if (t.t === "#") { rows.push(row); row = []; }
      }
      rows.push(row);
      const align = kind === "lpile" || kind === "cases" ? "left" : kind === "rpile" ? "right" : kind === "eqalign" ? "right left" : "center";
      const table = `<mtable columnalign="${align}" rowspacing="0.3em" columnspacing="${kind === "cases" ? "1em" : "0.8em"}">${rows.map((r) => `<mtr>${r.map((c) => `<mtd>${mrow(c.length ? c : [EMPTY()])}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
      const [l, r] = MATRIX[kind];
      return node(l || r ? `<mrow>${fence(l)}${table}${fence(r)}</mrow>` : table);
    }
    function parseAtom(font) {
      const t = peek();
      if (!t) return null;
      if (t.t === "{") {
        next();
        const inner = parseSeq(new Set(["}"]), font);
        if (peek()?.t === "}") next();
        return node(inner.length ? mrow(inner) : "<mrow></mrow>");
      }
      if (t.t === "^" || t.t === "_" || t.t === "}" || t.t === "#" || t.t === "&") return null;
      next();
      if (t.t === "num") return node(`<mn>${X(t.v)}</mn>`);
      if (t.t === "str") return node(`<mtext>${X(t.v)}</mtext>`);
      if (t.t === "space") return node(`<mspace width="${t.v}"></mspace>`);
      if (t.t === "op") {
        const map = { "-": "−", "*": "∗", "'": "′", "||": "‖" };
        // 그냥 쓴 괄호는 한글처럼 늘어나지 않는다(늘어나는 괄호는 LEFT … RIGHT)
        if (/^((|)|[|]|||||)$/.test(t.v)) return node(`<mo stretchy="false" lspace="0" rspace="0">${X(map[t.v] || t.v)}</mo>`);
        return node(`<mo>${X(SYM_MO[t.v] || map[t.v] || t.v)}</mo>`);
      }
      // 낱말
      const w = t.v;
      if (w === "sqrt" || w === "SQRT") { const a = parseGroupArg(font); return node(`<msqrt>${a.m}</msqrt>`); }
      if (w === "root" || w === "ROOT") {
        const idx = parseGroupArg(font);
        if (isWord(peek(), "of", "OF")) next();
        const a = parseGroupArg(font);
        return node(`<mroot>${a.m}${idx.m}</mroot>`);
      }
      // 윗줄·밑줄은 글꼴의 늘어나는 줄 모양이 없어 테두리로 긋는다. 화살표(vec)는 늘어나고, 나머지 점·모자는 가운데에 한 번
      if (w === "bar" || w === "overline") { const a = parseGroupArg(font); return node(`<mrow style="border-top:0.065em solid currentColor;padding-top:0.06em">${a.m}</mrow>`); }
      if (UNDER[w]) { const a = parseGroupArg(font); return node(`<mrow style="border-bottom:0.065em solid currentColor;padding-bottom:0.04em">${a.m}</mrow>`); }
      if (ACCENT[w]) { const a = parseGroupArg(font); const arrow = w === "vec" || w === "dyad"; return node(`<mover accent="true">${a.m}<mo${arrow ? ' stretchy="true"' : ""}>${X(ACCENT[w])}</mo></mover>`); }
      if (w === "LEFT" || w === "left") {
        const open = delim(next());
        const inner = parseSeq(new Set(["RIGHT"]), font);
        let close = "";
        if (isWord(peek(), "RIGHT", "right")) { next(); close = delim(next()); }
        return node(`<mrow>${fence(open)}${mrow(inner.length ? inner : [EMPTY()])}${fence(close)}</mrow>`);
      }
      if (MATRIX[w]) return parseMatrix(w, font);
      if (BIG_UNDER[w]) return node(`<mo largeop="true" movablelimits="false">${BIG_UNDER[w]}</mo>`, { under: true });
      if (BIG_SIDE[w]) return node(`<mo largeop="true">${BIG_SIDE[w]}</mo>`);
      if (LIMITS.has(w)) return node(`<mi mathvariant="normal">${X(w.toLowerCase())}</mi>`, { under: true, after: '<mspace width="0.17em"></mspace>' });
      if (FUNCS.has(w)) return node(`<mi mathvariant="normal">${X(w)}</mi>`, { after: '<mspace width="0.17em"></mspace>' });
      if (GREEK[w]) return node(font.rm ? `<mi mathvariant="normal">${GREEK[w]}</mi>` : `<mi>${GREEK[w]}</mi>`);
      if (SYM_MO[w]) return node(`<mo>${X(SYM_MO[w])}</mo>`);
      if (SYM_MI[w]) return node(`<mi mathvariant="normal">${X(SYM_MI[w])}</mi>`);
      if (w === "of" || w === "OF") return null;
      return node(ident(w, font));
    }

    // 맨 바깥: #는 줄바꿈(여러 줄 수식)
    const lines = [];
    for (;;) {
      const seq = parseSeq(new Set(["#"]));
      lines.push(seq);
      if (peek()?.t === "#") { next(); continue; }
      if (p < toks.length) { next(); continue; }
      break;
    }
    const body = lines.length > 1
      ? `<mtable columnalign="left" rowspacing="0.25em">${lines.map((l) => `<mtr><mtd>${mrow(l.length ? l : [EMPTY()])}</mtd></mtr>`).join("")}</mtable>`
      : mrow(lines[0].length ? lines[0] : [EMPTY()]);
    return `<math displaystyle="true">${body}</math>`;
  }

  // ---------------------------------------------------------------- 문서 안 수식 그리기
  function render(el) {
    const script = el.getAttribute("data-eq") || "";
    el._eq = script;
    try { el.innerHTML = script.trim() ? toMathML(script) : '<math><mi mathvariant="normal">□</mi></math>'; }
    catch { el.textContent = "수식"; }
    el.setAttribute("contenteditable", "false");
    el.title = "수식 · 두 번 누르거나 선택 후 Enter로 편집";
  }
  const needs = (el) => el._eq !== (el.getAttribute("data-eq") || "");
  const fill = (root) => root.querySelectorAll?.(".mg-eq").forEach((el) => { if (needs(el)) render(el); });
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "attributes") { if (m.target.classList?.contains("mg-eq") && needs(m.target)) render(m.target); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.classList.contains("mg-eq")) { if (needs(n)) render(n); } else fill(n); }
    }
  }).observe(editor, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-eq"] });
  document.addEventListener("mg:ready", () => fill(editor));
  fill(editor);

  // 문서에 넣을 껍데기(sanitize가 쓰는 것과 같은 모양)
  function shell(script, { size = "", color = "" } = {}) {
    const st = [];
    if (/^\d{1,3}(\.\d+)?pt$/.test(size)) st.push(`font-size:${size}`);
    if (/^#[0-9a-f]{6}$/i.test(color) && !/^#000000$/i.test(color)) st.push(`color:${color}`);
    return `<span class="mg-eq" contenteditable="false" data-eq="${esc(String(script || ""))}"${st.length ? ` style="${st.join(";")}"` : ""}></span>`;
  }

  // ---------------------------------------------------------------- 넣기·고치기
  let saved = null; // 편집기를 열기 전 커서
  function remember() {
    const r = MG.activeRange() || MG.ui.lastRange;
    saved = r && editor.contains(r.startContainer) ? r.cloneRange() : null;
  }
  function placeCaretAfter(el) {
    // 문단 끝에 놓인 고칠 수 없는 칸 뒤에는 커서가 잘 서지 않아, 뒤에 글이 없으면 띄어쓰기 하나를 둔다
    if (!el.nextSibling || (el.nextSibling.nodeType === 1 && el.nextSibling.tagName === "BR" && !el.nextSibling.nextSibling)) el.after(document.createTextNode(" "));
    const r = document.createRange();
    const n = el.nextSibling;
    if (n && n.nodeType === 3) { r.setStart(n, n.data.startsWith(" ") ? 1 : 0); } else r.setStartAfter(el);
    r.collapse(true);
    MG.selectRange(r);
  }
  function insert(script, opts = {}) {
    if (MG.doc.settings?.readOnly) { MG.toast("읽기 전용 문서예요.", "warn"); return null; }
    editor.focus({ preventScroll: true });
    let r = saved && editor.contains(saved.startContainer) ? saved : null;
    if (!r) { MG.restoreRange(); r = MG.activeRange(); }
    if (!r) { r = document.createRange(); r.selectNodeContents(editor.lastElementChild || editor); r.collapse(false); }
    MG.record();
    const t = document.createElement("template");
    t.innerHTML = shell(script, opts);
    const el = t.content.firstElementChild;
    if (!r.collapsed) r.deleteContents();
    // 빈 문단의 <br> 앞에 넣는다
    const box = r.startContainer.nodeType === 1 ? r.startContainer : null;
    if (box && box === editor) { const p = document.createElement("p"); p.append(el); r.insertNode(p); } else r.insertNode(el);
    render(el);
    placeCaretAfter(el);
    saved = null;
    MG.commit();
    return el;
  }
  function update(el, script, opts = {}) {
    MG.record();
    el.setAttribute("data-eq", script);
    if (/^\d{1,3}(\.\d+)?pt$/.test(opts.size || "")) el.style.fontSize = opts.size; else el.style.removeProperty("font-size");
    if (/^#[0-9a-f]{6}$/i.test(opts.color || "") && !/^#000000$/i.test(opts.color)) el.style.color = opts.color; else el.style.removeProperty("color");
    if (!el.getAttribute("style")) el.removeAttribute("style");
    render(el);
    MG.commit();
  }

  // ---------------------------------------------------------------- 틀(리본 아래 화살표·편집기 단추가 같이 쓴다)
  // [보일 이름, 넣을 스크립트, 커서 자리(|)가 있는 스크립트]
  const T = (label, script, snippet = null) => ({ label, script, snippet: snippet || script });
  const GALLERY = {
    general: { label: "일반", key: "A", items: [
      T("분수", "{a} over {b}", "{|} over {}"), T("근호", "sqrt {x}", "sqrt {|}"), T("거듭제곱근", "root {n} of {x}", "root {|} of {}"),
      T("위 첨자", "x^{2}", "^{|}"), T("아래 첨자", "x_{i}", "_{|}"), T("합", "sum _{i=1} ^{n} {a_{i}}", "sum _{|} ^{} "), T("적분", "int _{a} ^{b} {f(x)dx}", "int _{|} ^{} "),
      T("극한", "lim _{x -> 0} {f(x)}", "lim _{|} "), T("소괄호", "LEFT ( {a+b} RIGHT )", "LEFT ( | RIGHT )"), T("절댓값", "LEFT | {x} RIGHT |", "LEFT | | RIGHT |"),
      T("곱", "prod _{k=1} ^{n} {k}", "prod _{|} ^{} "), T("위에 막대", "bar {x}", "bar {|}"),
    ] },
    script: { label: "분수/지수", key: "B", items: [
      T("분수", "{a} over {b}", "{|} over {}"), T("번분수", "{1} over {1 + {1} over {x}}"), T("거듭제곱", "x^{n}", "^{|}"), T("아래·위 첨자", "x_{i} ^{2}", "_{|} ^{}"),
      T("지수 법칙", "a^{m} times a^{n} = a^{m+n}"), T("지수 함수", "e^{x}"), T("미분", "{dy} over {dx}"), T("편미분", "{partial f} over {partial x}"),
      T("로그", "log _{a} x"), T("자연로그", "ln x"), T("나눗셈", "a div b"), T("비율", "a : b = c : d"),
    ] },
    shape: { label: "도형", key: "C", items: [
      T("행렬", "matrix{a & b # c & d}", "matrix{| & # & }"), T("괄호 행렬", "pmatrix{a & b # c & d}", "pmatrix{| & # & }"), T("행렬식", "dmatrix{a & b # c & d}", "dmatrix{| & # & }"),
      T("경우 나누기", "cases{x & x >= 0 # -x & x < 0}", "cases{| & # & }"), T("대괄호", "LEFT [ {a} RIGHT ]", "LEFT [ | RIGHT ]"), T("중괄호", "LEFT lbrace {a} RIGHT rbrace", "LEFT lbrace | RIGHT rbrace"),
      T("선분", "bar {AB}", "bar {|}"), T("벡터", "vec {AB}", "vec {|}"), T("삼각형", "triangle ABC"), T("각", "angle ABC"), T("수직", "AB perp CD"), T("평행", "AB // CD"),
      T("닮음", "triangle ABC sim triangle DEF"), T("합동", "triangle ABC cong triangle DEF"),
    ] },
    formula: { label: "기타 공식", key: "D", items: [
      T("근의 공식", "x = {-b +- sqrt {b^{2} - 4ac}} over {2a}"), T("이차방정식", "ax^{2} + bx + c = 0"), T("피타고라스 정리", "a^{2} + b^{2} = c^{2}"),
      T("원의 넓이", "S = pi r^{2}"), T("구의 부피", "V = {4} over {3} pi r^{3}"), T("등차수열의 합", "S_{n} = {n(2a + (n-1)d)} over {2}"),
      T("등비수열의 합", "S_{n} = {a(r^{n} - 1)} over {r - 1}"), T("미분의 정의", "f prime (x) = lim _{h -> 0} {f(x+h) - f(x)} over {h}"),
      T("정적분", "int _{a} ^{b} {f(x)dx} = F(b) - F(a)"), T("삼각함수", "sin ^{2} theta + cos ^{2} theta = 1"), T("이항정리", "(a+b)^{n} = sum _{k=0} ^{n} {{} _{n} C _{k} a^{n-k} b^{k}}"),
      T("평균", "bar {x} = {1} over {n} sum _{i=1} ^{n} {x_{i}}"), T("확률의 덧셈", "P(A cup B) = P(A) + P(B) - P(A cap B)"), T("오일러 등식", "e^{i pi} + 1 = 0"),
    ] },
  };
  // 편집기 위 단추(자주 쓰는 틀·기호)
  const PALETTE = [
    { label: "구조", items: [T("분수", "{a} over {b}", "{|} over {}"), T("근호", "sqrt {x}", "sqrt {|}"), T("거듭제곱근", "root {n} of {x}", "root {|} of {}"), T("위 첨자", "x^{2}", "^{|}"), T("아래 첨자", "x_{i}", "_{|}"),
      T("합", "sum _{i} ^{n}", "sum _{|} ^{} "), T("곱", "prod _{i} ^{n}", "prod _{|} ^{} "), T("적분", "int _{a} ^{b}", "int _{|} ^{} "), T("선적분", "oint", "oint "), T("극한", "lim _{x -> 0}", "lim _{|} "),
      T("괄호", "LEFT ( x RIGHT )", "LEFT ( | RIGHT )"), T("대괄호", "LEFT [ x RIGHT ]", "LEFT [ | RIGHT ]"), T("중괄호", "LEFT lbrace x RIGHT rbrace", "LEFT lbrace | RIGHT rbrace"), T("절댓값", "LEFT | x RIGHT |", "LEFT | | RIGHT |"),
      T("행렬", "pmatrix{a & b # c & d}", "pmatrix{| & # & }"), T("경우", "cases{a & b # c & d}", "cases{| & # & }"), T("막대", "bar {x}", "bar {|}"), T("벡터", "vec {x}", "vec {|}"), T("모자", "hat {x}", "hat {|}"), T("점", "dot {x}", "dot {|}")] },
    { label: "그리스 문자", items: ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "lambda", "mu", "nu", "xi", "pi", "rho", "sigma", "tau", "phi", "chi", "psi", "omega", "GAMMA", "DELTA", "THETA", "LAMBDA", "SIGMA", "PHI", "PSI", "OMEGA"].map((w) => T(w, w, `${w} `)) },
    { label: "연산·관계", items: [["+-", "±"], ["times", "×"], ["div", "÷"], ["cdot", "⋅"], ["<=", "≤"], [">=", "≥"], ["!=", "≠"], ["approx", "≈"], ["==", "≡"], ["sim", "∼"], ["cong", "≅"], ["propto", "∝"], ["inf", "∞"], ["partial", "∂"], ["nabla", "∇"],
      ["in", "∈"], ["notin", "∉"], ["subset", "⊂"], ["supset", "⊃"], ["subseteq", "⊆"], ["cup", "∪"], ["cap", "∩"], ["emptyset", "∅"], ["forall", "∀"], ["exist", "∃"], ["therefore", "∴"], ["because", "∵"], ["angle", "∠"], ["perp", "⊥"], ["deg", "°"], ["cdots", "⋯"]].map(([w]) => T(w, w, ` ${w} `)) },
    { label: "화살표", items: [["->", "→"], ["<-", "←"], ["<->", "↔"], ["=>", "⇒"], ["LARROW", "⇐"], ["<=>", "⇔"], ["uparrow", "↑"], ["downarrow", "↓"], ["nearrow", "↗"], ["searrow", "↘"], ["mapsto", "↦"]].map(([w]) => T(w, w, ` ${w} `)) },
    { label: "함수", items: ["sin", "cos", "tan", "log", "ln", "exp", "lim", "max", "min", "det", "mod"].map((w) => T(w, `${w} x`, `${w} `)) },
  ];
  // 자동 완성 목록: [명령, 설명, 넣을 글(| 자리에 커서)]
  const COMMANDS = [
    ["over", "분수(앞 ÷ 뒤)", "over "], ["atop", "줄 없는 분수", "atop "], ["sqrt", "근호", "sqrt {|}"], ["root", "거듭제곱근", "root {|} of {}"], ["sum", "합", "sum _{|} ^{} "], ["prod", "곱", "prod _{|} ^{} "],
    ["int", "적분", "int _{|} ^{} "], ["dint", "이중 적분", "dint "], ["tint", "삼중 적분", "tint "], ["oint", "선적분", "oint "], ["lim", "극한", "lim _{|} "], ["matrix", "행렬", "matrix{| & # & }"],
    ["pmatrix", "괄호 행렬", "pmatrix{| & # & }"], ["bmatrix", "대괄호 행렬", "bmatrix{| & # & }"], ["dmatrix", "행렬식", "dmatrix{| & # & }"], ["cases", "경우 나누기", "cases{| & # & }"], ["pile", "세로 쌓기", "pile{| # }"],
    ["LEFT", "늘어나는 괄호", "LEFT ( | RIGHT )"], ["RIGHT", "닫는 괄호", "RIGHT )"], ["lbrace", "여는 중괄호", "lbrace "], ["rbrace", "닫는 중괄호", "rbrace "], ["bar", "윗줄", "bar {|}"], ["vec", "벡터", "vec {|}"],
    ["hat", "모자", "hat {|}"], ["tilde", "물결", "tilde {|}"], ["dot", "점", "dot {|}"], ["ddot", "두 점", "ddot {|}"], ["under", "밑줄", "under {|}"], ["rm", "똑바른 글자", "rm "], ["it", "기울인 글자", "it "], ["bold", "굵은 글자", "bold "],
    ["times", "곱하기 ×", "times "], ["div", "나누기 ÷", "div "], ["cdot", "가운뎃점 ⋅", "cdot "], ["approx", "근삿값 ≈", "approx "], ["equiv", "합동 ≡", "equiv "], ["propto", "비례 ∝", "propto "],
    ["inf", "무한대 ∞", "inf "], ["partial", "편미분 ∂", "partial "], ["nabla", "나블라 ∇", "nabla "], ["prime", "프라임 ′", "prime "], ["therefore", "그러므로 ∴", "therefore "], ["because", "왜냐하면 ∵", "because "],
    ["angle", "각 ∠", "angle "], ["triangle", "삼각형 △", "triangle "], ["perp", "수직 ⊥", "perp "], ["parallel", "평행 ∥", "parallel "], ["deg", "도 °", "deg "], ["cdots", "가운데 줄임표 ⋯", "cdots "], ["ldots", "아래 줄임표 …", "ldots "],
    ["in", "원소 ∈", "in "], ["notin", "원소 아님 ∉", "notin "], ["subset", "부분집합 ⊂", "subset "], ["subseteq", "부분집합 ⊆", "subseteq "], ["supset", "포함 ⊃", "supset "], ["cup", "합집합 ∪", "cup "], ["cap", "교집합 ∩", "cap "],
    ["emptyset", "공집합 ∅", "emptyset "], ["forall", "모든 ∀", "forall "], ["exist", "존재 ∃", "exist "], ["rarrow", "화살표 →", "rarrow "], ["larrow", "화살표 ←", "larrow "], ["lrarrow", "화살표 ↔", "lrarrow "],
    ["sin", "사인", "sin "], ["cos", "코사인", "cos "], ["tan", "탄젠트", "tan "], ["log", "로그", "log "], ["ln", "자연로그", "ln "], ["exp", "지수 함수", "exp "], ["max", "최댓값", "max "], ["min", "최솟값", "min "],
    ...Object.keys(GREEK).filter((g) => !/^[A-Z][a-z]/.test(g)).map((g) => [g, `그리스 문자 ${GREEK[g]}`, `${g} `]),
  ];

  function preview(script, cls = "") { return `<span class="eq-pv ${cls}">${toMathML(script)}</span>`; }
  // 칸보다 넓은 미리 보기는 줄여서 다 보이게 한다
  function fit(root) {
    requestAnimationFrame(() => root.querySelectorAll(".eq-pv").forEach((pv) => {
      pv.style.zoom = "";
      const m = pv.firstElementChild;
      if (!m) return;
      const room = pv.clientWidth, need = m.getBoundingClientRect().width;
      if (need > room && room > 0) pv.style.zoom = String(Math.max(0.45, (room - 2) / need));
    }));
  }

  // ---------------------------------------------------------------- 리본 ‘수식’ 아래 화살표: 한글처럼 갈래별 틀
  let menuEl = null;
  function closeMenu() { if (!menuEl) return; menuEl.remove(); menuEl = null; document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", menuKey, true); }
  function outside(e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }
  function menuKey(e) {
    if (!menuEl) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
    const k = e.key.toUpperCase();
    const cat = Object.entries(GALLERY).find(([, g]) => g.key === k);
    if (cat) { e.preventDefault(); e.stopPropagation(); showCat(cat[0]); return; }
    if (k === "E") { e.preventDefault(); e.stopPropagation(); closeMenu(); openEditor(); }
  }
  function showCat(id) {
    if (!menuEl) return;
    menuEl.querySelectorAll("[data-eqcat]").forEach((b) => b.setAttribute("aria-selected", b.dataset.eqcat === id));
    const g = GALLERY[id];
    const panel = menuEl.querySelector(".eqm-panel");
    panel.innerHTML = `<div class="eqm-title">${esc(g.label)}</div><div class="eqm-grid">${g.items.map((it, i) => `<button type="button" class="eqm-item" data-eqi="${id}:${i}" title="${esc(it.label)} — ${esc(it.script)}">${preview(it.script)}<small>${esc(it.label)}</small></button>`).join("")}</div>`;
    fit(panel);
  }
  function menu(anchor) {
    remember();
    closeMenu();
    MG.hidePopover();
    menuEl = document.createElement("div");
    menuEl.className = "eq-menu";
    menuEl.innerHTML = `<div class="eqm-side">${Object.entries(GALLERY).map(([id, g]) => `<button type="button" class="eqm-cat" data-eqcat="${id}" aria-selected="false"><span>${esc(g.label)}(${g.key})</span>${icon("chevronRight")}</button>`).join("")}
      <div class="eqm-sep"></div><button type="button" class="eqm-cat eqm-open" data-eqopen>${icon("equation")}<span>수식 편집기(E)…</span><span class="pm-key">Ctrl+N,M</span></button></div><div class="eqm-panel"></div>`;
    document.body.append(menuEl);
    showCat("general");
    const rect = anchor.getBoundingClientRect();
    const x = Math.min(Math.max(8, rect.left), window.innerWidth - menuEl.offsetWidth - 8);
    let y = rect.bottom + 6;
    if (y + menuEl.offsetHeight > window.innerHeight - 8) y = Math.max(8, rect.top - menuEl.offsetHeight - 6);
    menuEl.style.left = `${x}px`; menuEl.style.top = `${y}px`;
    menuEl.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.target.closest("button")) e.preventDefault(); });
    menuEl.addEventListener("pointerover", (e) => { const c = e.target.closest("[data-eqcat]"); if (e.pointerType === "mouse" && c) showCat(c.dataset.eqcat); });
    menuEl.addEventListener("click", (e) => {
      if (e.target.closest("[data-eqopen]")) { closeMenu(); openEditor(); return; }
      const c = e.target.closest("[data-eqcat]");
      if (c) { showCat(c.dataset.eqcat); return; }
      const it = e.target.closest("[data-eqi]");
      if (!it) return;
      const [cat, i] = it.dataset.eqi.split(":");
      const pick = GALLERY[cat].items[Number(i)];
      closeMenu();
      insert(pick.script);
      MG.toast("수식을 넣었어요. 두 번 누르면 고칠 수 있어요.");
    });
    setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", menuKey, true); }, 0);
  }

  // ---------------------------------------------------------------- 수식 편집기
  const SIZES = ["", "8", "9", "10", "11", "12", "14", "16", "20", "24", "32"];
  const autoOn = () => localStorage.getItem("mg.eqAuto") !== "0";
  function openEditor(target = null) {
    if (MG.doc.settings?.readOnly) { MG.toast("읽기 전용 문서예요.", "warn"); return; }
    if (!target) remember();
    const el = target && editor.contains(target) ? target : null;
    const start = el ? el.getAttribute("data-eq") || "" : "";
    const curSize = el?.style.fontSize?.replace(/pt$/, "") || "";
    const curColor = el?.style.color ? rgbHex(el.style.color) : "#000000";
    const sizes = /^\d{1,3}(\.\d+)?$/.test(curSize) && !SIZES.includes(curSize)
      ? [...SIZES, curSize].sort((a, b) => Number(a) - Number(b)) : SIZES;
    MG.openSheet({
      wide: true, cls: "eq-sheet",
      html: `<div class="sheet-body eq-body">
        <div class="eq-head"><span class="eq-glyph">${icon("equation")}</span><div><h2>수식 편집기</h2><p class="lead">아래 칸에 한글 수식 문법으로 적거나, 단추를 눌러 틀을 넣으세요. 고친 모양은 바로 보여요.</p></div></div>
        <div class="eq-tabs" role="tablist">${PALETTE.map((g, i) => `<button type="button" role="tab" data-eqtab="${i}" aria-selected="${i === 0}">${esc(g.label)}</button>`).join("")}</div>
        <div class="eq-palette" id="eq-palette"></div>
        <div class="eq-workspace">
          <div class="eq-script-wrap">
            <label class="eq-label" for="eq-script">수식 원문</label>
            <textarea class="textarea eq-script" id="eq-script" name="eq" rows="7" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="예: x = {-b +- sqrt {b^2 - 4ac}} over {2a}" autofocus></textarea>
            <div class="eq-suggest" id="eq-suggest" hidden role="listbox"></div>
          </div>
          <div class="eq-preview-wrap">
            <span class="eq-label" id="eq-preview-label">미리 보기</span>
            <div class="eq-preview" tabindex="0" role="region" aria-labelledby="eq-preview-label"><div class="eq-preview-math" id="eq-preview"></div></div>
          </div>
        </div>
        <div class="eq-opts">
          <label class="eq-auto"><input type="checkbox" id="eq-auto"${autoOn() ? " checked" : ""}> 명령어 자동 완성</label>
          <label class="eq-opt">글자 크기 <select class="input" name="size">${sizes.map((s) => `<option value="${s}"${s === curSize ? " selected" : ""}>${s ? `${s}pt` : "문단과 같게"}</option>`).join("")}</select></label>
          <label class="eq-opt">글자 색 <input class="input color" type="color" name="color" value="${curColor}"></label>
          <span class="eq-help">한 칸 띄우기 <code>~</code> · 줄 바꾸기 <code>#</code> · 묶기 <code>{ }</code> · 넣기 <kbd>Ctrl</kbd>+<kbd>Enter</kbd></span>
        </div>
      </div>
      <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${el ? "고치기" : "넣기"}</button></div>`,
      onOpen: (f) => wireEditor(f, start),
      onSubmit: (data) => {
        const script = String(data.get("eq") || "");
        if (!script.trim()) throw new Error("수식을 적어 주세요.");
        const opts = { size: data.get("size") ? `${data.get("size")}pt` : "", color: String(data.get("color") || "") };
        if (el) {
          if (!editor.contains(el)) throw new Error("문서에서 원래 수식을 찾을 수 없어요.");
          update(el, script, opts);
          MG.toast("수식을 고쳤어요.");
        }
        else { setTimeout(() => insert(script, opts), 0); }
      },
    });
  }
  function rgbHex(c) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
    if (!m) return /^#[0-9a-f]{6}$/i.test(c) ? c : "#000000";
    return "#" + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join("");
  }
  function wireEditor(f, start) {
    const ta = f.querySelector("#eq-script");
    const pv = f.querySelector("#eq-preview");
    const pal = f.querySelector("#eq-palette");
    const sug = f.querySelector("#eq-suggest");
    ta.value = start;
    let tab = 0, picks = [], at = 0, drawFrame = 0;
    const draw = () => {
      drawFrame = 0;
      try { pv.innerHTML = ta.value.trim() ? toMathML(ta.value) : '<span class="eq-empty">여기에 수식이 보여요</span>'; }
      catch { pv.textContent = "이 수식의 미리 보기를 표시할 수 없어요."; }
      const size = f.elements.size.value;
      pv.style.fontSize = size ? `${Math.max(14, Number(size) * 2)}px` : "";
      pv.style.color = f.elements.color.value !== "#000000" ? f.elements.color.value : "";
    };
    const scheduleDraw = () => { if (!drawFrame) drawFrame = requestAnimationFrame(draw); };
    const paintPal = () => {
      pal.innerHTML = PALETTE[tab].items.map((it, i) => `<button type="button" class="eq-key" data-eqk="${i}" title="${esc(it.label)} — ${esc(it.snippet.replace("|", "").trim())}">${preview(it.script)}</button>`).join("");
      f.querySelectorAll("[data-eqtab]").forEach((b) => b.setAttribute("aria-selected", Number(b.dataset.eqtab) === tab));
      fit(pal);
    };
    // 커서 자리에 넣는다. 고른 글이 있으면 첫 자리(|)에 그 글을 넣는다
    const put = (snippet, replaceWord = 0) => {
      const s = ta.selectionStart - replaceWord, e = ta.selectionEnd;
      const picked = replaceWord ? "" : ta.value.slice(s, e);
      let text = snippet, caret = text.indexOf("|");
      if (caret < 0) caret = text.length;
      text = text.replace("|", picked);
      const before = ta.value.slice(0, s);
      const pad = before && !/[\s{(^_]$/.test(before) && /^[A-Za-z]/.test(text) && !replaceWord ? " " : "";
      ta.setRangeText(pad + text, s, e, "end");
      const pos = s + pad.length + (picked ? caret + picked.length : caret);
      ta.setSelectionRange(pos, pos);
      ta.focus();
      hideSug();
      scheduleDraw();
    };
    const hideSug = () => { sug.hidden = true; picks = []; };
    const showSug = () => {
      if (!f.querySelector("#eq-auto").checked) { hideSug(); return; }
      const before = ta.value.slice(0, ta.selectionStart);
      const m = /[A-Za-z]+$/.exec(before);
      if (!m || ta.selectionStart !== ta.selectionEnd) { hideSug(); return; }
      const w = m[0];
      const lw = w.toLowerCase();
      picks = COMMANDS.filter(([c]) => c.toLowerCase().startsWith(lw) && c !== w).slice(0, 8);
      if (!picks.length) { hideSug(); return; }
      at = 0;
      sug.innerHTML = picks.map(([c, d, s], i) => `<button type="button" class="eq-sug" role="option" data-sug="${i}" aria-selected="${i === 0}"><code>${esc(c)}</code><span class="eq-sug-pv">${preview(s.replace("|", "").replace(/\{\}/g, "{□}").trim() || c, "sm")}</span><small>${esc(d)}</small></button>`).join("");
      sug.hidden = false;
    };
    const accept = (i) => {
      const before = ta.value.slice(0, ta.selectionStart);
      const m = /[A-Za-z]+$/.exec(before);
      const [, , snippet] = picks[i];
      put(snippet, m ? m[0].length : 0);
    };
    ta.addEventListener("input", (e) => { scheduleDraw(); if (!e.isComposing) showSug(); });
    ta.addEventListener("click", hideSug);
    ta.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); hideSug(); f.requestSubmit(); return; }
      if (sug.hidden || !picks.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        at = (at + (e.key === "ArrowDown" ? 1 : -1) + picks.length) % picks.length;
        sug.querySelectorAll("[data-sug]").forEach((b, i) => b.setAttribute("aria-selected", i === at));
        sug.querySelector(`[data-sug="${at}"]`)?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Tab" || e.key === "Enter") { e.preventDefault(); accept(at); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hideSug(); }
    });
    sug.addEventListener("pointerdown", (e) => e.preventDefault());
    sug.addEventListener("click", (e) => { const b = e.target.closest("[data-sug]"); if (b) accept(Number(b.dataset.sug)); });
    pal.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
    pal.addEventListener("click", (e) => { const b = e.target.closest("[data-eqk]"); if (b) put(PALETTE[tab].items[Number(b.dataset.eqk)].snippet); });
    f.querySelector(".eq-tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-eqtab]"); if (!b) return; tab = Number(b.dataset.eqtab); paintPal(); ta.focus(); });
    f.querySelector("#eq-auto").addEventListener("change", (e) => { localStorage.setItem("mg.eqAuto", e.target.checked ? "1" : "0"); if (!e.target.checked) hideSug(); ta.focus(); });
    f.elements.size.addEventListener("change", scheduleDraw);
    f.elements.color.addEventListener("input", scheduleDraw);
    // 고치는 수식은 끝에 커서를 둔다
    setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 30);
    paintPal();
    draw();
  }

  // 문서 안 수식: 한 번 누르면 통째로 고르고(지우기·복사), 두 번 누르면 편집기
  function selectEquation(el) {
    const r = document.createRange();
    r.selectNode(el);
    MG.selectRange(r);
  }
  function equationHit(e) {
    // 개체 선택 모드는 포인터를 작업 영역에 캡처하므로 실제 클릭 위치를 확인한다.
    const hit = e.target === MG.canvas && window.MGObjects?.objectMode
      ? document.elementFromPoint(e.clientX, e.clientY) : e.target;
    const el = hit?.closest?.(".mg-eq");
    return el && editor.contains(el) ? el : null;
  }
  function editEquation(el, e) {
    if (!el || MG.doc.settings?.readOnly || document.getElementById("sheet")?.open) return;
    e.preventDefault();
    e.stopPropagation();
    if (window.MGObjects?.objectMode) window.MGObjects.toggleObjectMode();
    selectEquation(el);
    openEditor(el);
    return true;
  }
  editor.addEventListener("click", (e) => {
    const el = equationHit(e);
    if (el) selectEquation(el);
  });
  let lastTap = null;
  let handledTap = null;
  function cancelTapClick(e) {
    // 두 번째 탭이 열어 놓은 편집창에 합성 클릭이 다시 전달되지 않게 한다.
    if (!e.isTrusted || !handledTap) return false;
    if (e.timeStamp - handledTap.time > 450 || Math.hypot(e.clientX - handledTap.x, e.clientY - handledTap.y) > 18) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  }
  document.addEventListener("click", cancelTapClick, true);
  document.addEventListener("dblclick", (e) => {
    if (!cancelTapClick(e)) editEquation(equationHit(e), e);
  }, true);
  document.addEventListener("pointerdown", () => { handledTap = null; }, true);
  document.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch" || !e.isPrimary) return;
    const el = equationHit(e);
    const isDoubleTap = el && lastTap?.el === el && e.timeStamp - lastTap.time <= 420
      && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) <= 18;
    lastTap = el && !isDoubleTap ? { el, time: e.timeStamp, x: e.clientX, y: e.clientY } : null;
    if (isDoubleTap && editEquation(el, e)) handledTap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
  }, true);
  document.addEventListener("pointercancel", (e) => { if (e.pointerType === "touch") lastTap = null; }, true);
  editor.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const r = MG.activeRange();
    if (!r || r.startContainer !== r.endContainer || r.endOffset !== r.startOffset + 1) return;
    const el = r.startContainer.childNodes[r.startOffset];
    if (el?.classList?.contains("mg-eq")) editEquation(el, e);
  });

  // Ctrl+N 다음 M(수식 편집기)을 비롯한 Ctrl+N 연속 글쇠는 shortcuts.js가 한곳에서 맡는다(2026-12-02)

  window.MGEq = { toMathML, render, shell, insert, update, openEditor, menu, GALLERY };
})();
