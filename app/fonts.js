"use strict";
(() => {
  const MG = window.MG;
  if (!MG) return;
  const bridge = MG.host.fonts;
  const generic = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "emoji", "math", "fangsong", "inherit", "initial", "unset", "revert", "revert-layer"]);
  const key = (name) => String(name || "").trim().replace(/^['"]|['"]$/g, "").toLowerCase();
  const cssName = (name) => `"${String(name).replace(/["\\]/g, "")}"`;
  const families = (value) => (String(value || "").match(/"[^"]*"|'[^']*'|[^,]+/g) || []).map(name => name.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
  const system = new Map();
  const imported = new Map();
  const loaded = new Set();
  const loadedFaces = new Set();
  const faceWeights = new Map();
  const localFaces = new Map(), inspectedFamilies = new Set();
  const failures = new Set();
  let registryTask = null;
  let systemKnown = false;
  let warnedTurn = -1;

  function setSystemFamilies(names, known = true) {
    for (const name of names || []) if (typeof name === "string" && name.trim()) system.set(key(name), name.trim());
    systemKnown ||= known;
  }
  const weightNames = ["Thin", "ExtraLight", "Light", "Regular", "Medium", "SemiBold", "Bold", "ExtraBold", "Black"];
  function styleWeight(style) {
    const normalized = String(style || "").toLowerCase().replace(/[\s_-]/g, "").replace(/italic|oblique/g, "");
    const index = weightNames.findIndex(name => name.toLowerCase() === normalized);
    if (index >= 0) return (index + 1) * 100;
    return ({hairline:100, ultralight:200, normal:400, book:400, roman:400, demibold:600,
      ultrabold:800, heavy:900, 라이트:300, 보통:400, 미디엄:500, 볼드:700, 굵게:700, "":400})[normalized];
  }
  function koPubCut(name) {
    const compact = String(name || "").replace(/[\s"'-]/g, "");
    const hit = /^kopub(world)?(batang|dotum|바탕체?|돋움체?)(light|medium|bold|라이트|미디움|미디엄|볼드)?$/i.exec(compact);
    if (!hit) return null;
    const base = "KoPub" + (hit[1] ? "World" : "") + (/^(dotum|돋움)/i.test(hit[2]) ? "돋움체" : "바탕체");
    const weight = ({light:300, medium:500, bold:700, 라이트:300, 미디움:500, 미디엄:500, 볼드:700})[hit[3]?.toLowerCase()];
    return { base, weight };
  }
  function registerWeight(name, weight, family = name) {
    if (!name || !Number.isInteger(weight) || weight < 1 || weight > 1000) return;
    let entries = faceWeights.get(key(name));
    if (!entries) { entries = new Map(); faceWeights.set(key(name), entries); }
    entries.set(weight, { weight, label: weightNames[weight / 100 - 1] || String(weight), family });
  }
  function recordFace(face) {
    const names = [face.family, ...(face.aliases || [])].filter(Boolean);
    if (!names.length) return;
    const cut = [...names, face.fullName, face.postscriptName].map(koPubCut).find(entry => entry?.weight);
    if (cut) {
      registerWeight(cut.base, cut.weight, cut.base + " " + weightNames[cut.weight / 100 - 1]);
      return;
    }
    const raw = String(face.weight || "").trim();
    const bounds = /^(\d+)\s+(\d+)$/.exec(raw);
    if (bounds) {
      const low = Number(bounds[1]), high = Number(bounds[2]);
      for (const weight of [low, ...weightNames.map((_, i) => (i + 1) * 100).filter(n => n > low && n < high), high])
        for (const name of names) registerWeight(name, weight, face.family);
      return;
    }
    const weight = raw ? Number(raw) : styleWeight(face.style);
    for (const name of names) registerWeight(name, weight, face.family);
  }
  function setSystemFaces(faces) {
    for (const face of faces || []) {
      recordFace(face);
      if (typeof face.blob === "function" && face.family) {
        const id = key(face.family);
        if (!localFaces.has(id)) localFaces.set(id, new Map());
        localFaces.get(id).set(face.postscriptName || face.fullName, face);
      }
      if (/^(Pretendard ?Variable|프리텐다드 ?Variable)$/i.test(face.family)) {
        recordFace({family:face.family, aliases:["Pretendard", "프리텐다드"], weight:"100 900"});
      }
    }
  }
  async function inspectLocalWeight(face) {
    const blob = await face.blob();
    const read = async (start, length) => new DataView(await blob.slice(start, start + length).arrayBuffer());
    const header = await read(0, 12);
    if (header.byteLength < 12 || ![0x00010000,0x4f54544f,0x74727565].includes(header.getUint32(0))) return;
    const count = header.getUint16(4);
    if (!count || count > 4096 || 12 + count * 16 > blob.size) return;
    const directory = await read(12, count * 16);
    for (let at = 0; at < directory.byteLength; at += 16) {
      const tag = directory.getUint32(at), offset = directory.getUint32(at + 8), size = directory.getUint32(at + 12);
      if (offset + size > blob.size) continue;
      if (tag === 0x4f532f32 && size >= 6) {
        const weight = (await read(offset + 4, 2)).getUint16(0);
        registerWeight(face.family, weight);
      } else if (tag === 0x66766172 && size >= 16) {
        const fvar = await read(offset, 16), start = fvar.getUint16(4), axes = fvar.getUint16(8), stride = fvar.getUint16(10);
        if (start < 16 || stride < 20 || axes > 256 || start + axes * stride > size) continue;
        for (let i = 0; i < axes; i++) {
          const axis = await read(offset + start + i * stride, 16);
          if (axis.getUint32(0) !== 0x77676874) continue;
          const min = Math.ceil(axis.getInt32(4) / 65536), max = Math.floor(axis.getInt32(12) / 65536);
          if (min >= 1 && max <= 1000 && min < max) recordFace({family:face.family, weight:min+" "+max});
        }
      }
    }
  }
  async function detectLocalWeights() {
    // Local Font Access can be denied in desktop browsers. Check the advertised
    // local source itself before offering the separately named Korean cuts.
    if (window.MGBundledFonts || typeof FontFace === "undefined") return;
    const tasks = [];
    for (const group of ["KoPub", "KoPubWorld"]) for (const script of ["바탕체", "돋움체"]) {
      for (const label of ["Light", "Medium", "Bold"]) {
        const name = group + script + " " + label;
        tasks.push(document.fonts.load("16px " + cssName(name), "한").then(faces => {
          if (faces.some(face => key(face.family) === key(name) && face.status === "loaded")) recordFace({ family:name });
        }));
      }
    }
    const detectPretendard = async () => {
      try {
        const variable = new FontFace("Pretendard", 'local("Pretendard Variable"), local("PretendardVariable-Regular")', {weight:"100 900"});
        await variable.load();
        document.fonts.add(variable);
        recordFace({family:"Pretendard", aliases:["Pretendard Variable", "프리텐다드"], weight:"100 900"});
      } catch {
        await Promise.allSettled(weightNames.map(async (label, i) => {
          const weight = (i + 1) * 100;
          const face = new FontFace("Pretendard", 'local("Pretendard ' + label + '"), local("Pretendard-' + label + '")', {weight:String(weight)});
          await face.load();
          document.fonts.add(face);
          recordFace({family:"Pretendard", aliases:["프리텐다드"], weight});
        }));
      }
    };
    await Promise.allSettled([...tasks, detectPretendard()]);
    document.dispatchEvent(new CustomEvent("mg:font-weights"));
  }
  function weightsFor(family) {
    const name = families(family)[0] || "";
    const cut = koPubCut(name);
    // 2.6.30: 'KoPubWorld바탕체 Light'처럼 굵기가 이름에 붙은 글꼴은 그 자체로 한 글꼴이라 굵기 줄을 따로 보이지 않는다
    if (cut?.weight) return [];
    const lookup = cut?.base || name;
    const native = localFaces.get(key(lookup));
    if (!cut && native && !inspectedFamilies.has(key(lookup))) {
      inspectedFamilies.add(key(lookup));
      Promise.allSettled([...native.values()].map(inspectLocalWeight)).then(() =>
        document.dispatchEvent(new CustomEvent("mg:font-weights")));
    }
    const found = faceWeights.get(key(lookup));
    if (found?.size) return [...found.values()].sort((a,b) => a.weight - b.weight);
    // The preferred desktop family can resolve to the World faces if the original edition is absent.
    if (/^KoPub (바탕|돋움)$/.test(name)) return weightsFor(lookup.replace("KoPub", "KoPubWorld"));
    return [];
  }
  function validSource(font) {
    if (/^data:(?:font\/(?:ttf|otf)|application\/(?:font-sfnt|x-font-ttf|x-font-opentype|octet-stream));base64,[a-z\d+/=]+$/i.test(font.dataUrl || "")) return font.dataUrl;
    try {
      const url = new URL(font.url);
      if (url.origin === location.origin && url.protocol === "https:" && /^\/fonts\/[a-f\d]{64}\.(?:ttf|otf)$/i.test(url.pathname)) return url.href;
    } catch { /* Invalid source descriptor. */ }
    return null;
  }
  async function applyCatalog(result) {
    if (!result) return;
    setSystemFamilies(result.systemFamilies, result.systemFontsKnown === true || result.systemAvailabilityKnown === true);
    setSystemFaces(result.systemFaces);
    const tasks = [];
    for (const font of result.fonts || []) {
      if (!font?.id || !font.family) continue;
      const source = validSource(font);
      if (!source) continue;
      imported.set(font.id, font);
      const bytes = source.startsWith("data:") ? Uint8Array.from(atob(source.slice(source.indexOf(",") + 1)), char => char.charCodeAt(0)).buffer : null;
      for (const family of [...new Set([font.family, ...(font.aliases || [])])].slice(0, 16)) {
        const faceKey = `${font.id}:${key(family)}`;
        if (typeof family !== "string" || loadedFaces.has(faceKey)) continue;
        const face = new FontFace(family, bytes || `url("${source}")`, { weight: String(font.weight || "400"), style: font.style || "normal", stretch: font.stretch || "100%" });
        tasks.push(face.load().then(() => {
          document.fonts.add(face);
          loadedFaces.add(faceKey);
          loaded.add(key(family));
        }).catch(() => {}));
      }
    }
    await Promise.allSettled(tasks);
    const usable = [];
    for (const font of result.fonts || []) {
      const loadedFont = [font.family, ...(font.aliases || [])].some(family => loadedFaces.has(`${font.id}:${key(family)}`));
      if (loadedFont) { usable.push(font.id); failures.delete(font.id); recordFace(font); }
      else failures.add(font.id);
    }
    MG.refreshFontChoices?.();
    MG.refreshDocument();
    window.MGHwpFit?.fit();
    window.MGNotes?.layout();
    return usable;
  }
  // ---------------------------------------------------------------- 맥: 한글·윈도우 글꼴을 비슷한 맥 글꼴로 그리기
  // 한글(한컴)·윈도우에서 만든 문서는 맑은 고딕·함초롬바탕·바탕·굴림을 쓰는데 맥에는 없다(예전에는 열 때마다 ‘글꼴이 없어요’ 창, 기본값 Arial).
  // 문서 속 글꼴 이름은 그대로 두고 화면·인쇄에서만 맥 글꼴로 그린다. 저장한 HWPX를 한글에서 열면 원래 글꼴로 보인다(한글 for Mac과 같은 방식).
  const isMac = MG.host.platform === "mac";
  const MAC_SANS = ["Malgun Gothic", "맑은 고딕", "Malgun Gothic Semilight", "맑은 고딕 Semilight", "Gulim", "굴림", "GulimChe", "굴림체", "Dotum", "돋움", "DotumChe", "돋움체",
    "New Gulim", "새굴림", "HCR Dotum", "함초롬돋움", "한컴돋움", "Hancom Gothic", "한컴 고딕", "HYGothic-Medium", "HY중고딕", "휴먼고딕"];
  const MAC_HEAVY = ["HYGothic-Extra", "HY견고딕", "HYHeadLine-Medium", "HY헤드라인M", "HYGraphic-Medium", "HY그래픽M"];
  const MAC_SERIF = ["HCR Batang", "함초롬바탕", "Batang", "바탕", "BatangChe", "바탕체", "Gungsuh", "궁서", "GungsuhChe", "궁서체",
    "HYSinMyeongJo-Medium", "HY신명조", "신명조", "HYMyeongJo-Extra", "HY견명조", "한컴바탕", "Hancom Batang", "휴먼명조"];
  const SANS_CUTS = [["100 349", "AppleSDGothicNeo-Light"], ["350 549", "AppleSDGothicNeo-Regular"], ["550 749", "AppleSDGothicNeo-Bold"], ["750 1000", "AppleSDGothicNeo-ExtraBold"]];
  const HEAVY_CUTS = [["100 1000", "AppleSDGothicNeo-ExtraBold"]];
  const aliasOf = new Map();
  const canLoad = (src) => new FontFace("mg-probe-" + Math.random().toString(36).slice(2), src).load().then(() => true, () => false);
  async function macAliases() {
    // Mac 한글의 앱 전용 서체는 OS 글꼴 목록에 나타나지 않는다. 사용할 때만 읽는다.
    let hancom;
    try { hancom = await bridge?.hancom?.(); } catch {}
    for (const [family, ko] of [["Batang", "함초롬바탕"], ["Dotum", "함초롬돋움"]]) {
      const files = hancom?.[family];
      if (!files) continue;
      for (const name of [ko, "HCR " + family]) {
        for (const [i, weight] of ["100 549", "550 1000"].entries()) {
          const ps = "HCR" + family + (i ? "-Bold" : "");
          const source = 'local("' + ps + '"), url("' + files[i] + '") format("truetype")';
          document.fonts.add(new FontFace(name, source, {weight, display:"swap"}));
          registerWeight(name, i ? 700 : 400);
        }
        loaded.add(key(name));
      }
    }
    // 바탕 계열은 KoPubWorld 바탕체 → 나눔명조 → 애플명조 순으로 이 맥에 있는 것을 쓴다(애플명조는 굵기가 하나라 굵게는 브라우저가 만든다)
    const serifSets = [
      ["KoPubWorld 바탕체", [["100 349", "KoPubWorldBatangLight"], ["350 549", "KoPubWorldBatangMedium"], ["550 1000", "KoPubWorldBatangBold"]]],
      ["나눔명조", [["100 549", "NanumMyeongjo"], ["550 749", "NanumMyeongjoBold"], ["750 1000", "NanumMyeongjoExtraBold"]]],
      ["애플명조", [["400", "AppleMyungjo"]]],
    ];
    let serif = null;
    for (const set of serifSets) if (await canLoad(`local("${set[1][0][1]}")`)) { serif = set; break; }
    const sansOk = await canLoad('local("AppleSDGothicNeo-Regular")');
    const groups = [[MAC_SANS, sansOk && ["Apple SD 산돌고딕 Neo", SANS_CUTS]], [MAC_HEAVY, sansOk && ["Apple SD 산돌고딕 Neo", HEAVY_CUTS]], [MAC_SERIF, serif]];
    for (const [names, target] of groups) {
      if (!target) continue;
      for (const name of names) {
        if (available(name)) continue; // 이 맥에 진짜 글꼴이 있으면(한컴오피스 for Mac 등) 그대로 쓴다
        for (const [weight, ps] of target[1]) document.fonts.add(new FontFace(name, `local("${ps}")`, { weight, style: "normal" }));
        loaded.add(key(name));
        aliasOf.set(key(name), target[0]);
      }
    }
  }
  const macReady = isMac ? macAliases().catch(() => {}) : Promise.resolve();
  let aliasNoteTurn = -1;
  function noteAliases(turn) {
    if (!aliasOf.size || aliasNoteTurn === turn || MG.doc.sample) return;
    const names = new Map();
    const first = families(MG.doc.settings.font)[0];
    if (first) names.set(key(first), first);
    collect(MG.editor, names);
    const used = [...names.values()].filter((n) => aliasOf.has(key(n)));
    if (!used.length) return;
    aliasNoteTurn = turn;
    const shown = [...new Set(used.map((n) => KO_LABEL[n] || n))].slice(0, 3).join("·");
    const targets = [...new Set(used.map((n) => aliasOf.get(key(n))))].join("·");
    MG.toast(`${shown} 글꼴은 이 맥에 없어 ${targets}로 보여 줘요. 저장하면 원래 글꼴 이름이 그대로 남아요.`);
  }
  const KO_LABEL = { "Malgun Gothic": "맑은 고딕", "HCR Batang": "함초롬바탕", "HCR Dotum": "함초롬돋움", Batang: "바탕", Gulim: "굴림", Dotum: "돋움", Gungsuh: "궁서", BatangChe: "바탕체", GulimChe: "굴림체", DotumChe: "돋움체" };
  // 빠진 글꼴을 바꿀 때 고를 기본값: 이름이 명조·바탕 계열이면 바탕 글꼴, 아니면 고딕
  function bestReplacement(missing, options) {
    const serifish = missing.some((n) => /명조|바탕|궁서|Myeong|Myungjo|Batang|Gungsuh|Serif|Times|Garamond|Georgia|Cambria/i.test(n));
    const prefs = serifish
      ? ["KoPub 바탕", "KoPubWorld바탕체", "KoPubWorldBatang", "HCR Batang", "함초롬바탕", "Noto Serif KR", "NanumMyeongjo", "나눔명조", "AppleMyungjo", "Batang", "바탕", "serif"]
      : ["Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Apple SD 산돌고딕 Neo", "KoPub 돋움", "Pretendard", "Noto Sans KR", "NanumGothic", "나눔고딕", "sans-serif"];
    const have = new Map(options.map((o) => [key(o), o]));
    for (const p of prefs) if (have.has(key(p))) return have.get(key(p));
    return options.find((o) => o === (serifish ? "serif" : "sans-serif")) || options[0];
  }
  function catalog() {
    if (!registryTask) registryTask = Promise.resolve().then(() => bridge?.list?.()).then(applyCatalog).catch(() => {});
    return registryTask;
  }
  async function prepareDocument() {
    await Promise.race([Promise.all([catalog(), macReady]), new Promise(resolve => setTimeout(resolve, 2500))]);
  }
  function available(name) {
    if (generic.has(key(name)) || window.MGBundledFonts?.has(name) || loaded.has(key(name)) || system.has(key(name))) return true;
    // A denied/pending OS font query must not label an installed face as missing.
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return !systemKnown;
    return ["monospace", "serif", "sans-serif"].some(base => {
      context.font = `32px ${base}`;
      const fallback = context.measureText("가나다라마바사 ABC xyz 0123456789").width;
      context.font = `32px ${cssName(name)}, ${base}`;
      return Math.abs(context.measureText("가나다라마바사 ABC xyz 0123456789").width - fallback) > 0.01;
    });
  }
  function collect(root, names) {
    for (const element of root.querySelectorAll("[style]")) {
      const first = families(element.style.fontFamily)[0];
      if (first) names.set(key(first), first);
    }
    for (const marker of root.querySelectorAll("[data-note-html]")) {
      collect(new DOMParser().parseFromString(marker.getAttribute("data-note-html"), "text/html").body, names);
    }
  }
  function settingsHTML(settings, visit) {
    for (const [name, value] of Object.entries(settings || {})) {
      if (name === "noteStyles" && value && typeof value === "object") {
        for (const kind of ["footnote", "endnote"]) {
          if (typeof value[kind] === "string" && value[kind].includes("<")) value[kind] = visit(value[kind]);
        }
      } else if (typeof value === "string" && /html$/i.test(name) && value.includes("<")) settings[name] = visit(value);
      else if (value && typeof value === "object") settingsHTML(value, visit);
    }
  }
  function missingFamilies() {
    const names = new Map();
    const first = families(MG.doc.settings.font)[0];
    if (first) names.set(key(first), first);
    collect(MG.editor, names);
    settingsHTML(MG.doc.settings, html => { collect(new DOMParser().parseFromString(html, "text/html").body, names); return html; });
    return [...names.values()].filter(name => !available(name));
  }
  function choices() {
    const names = new Map(system);
    for (const font of imported.values()) if (loaded.has(key(font.family))) names.set(key(font.family), font.family);
    for (const option of document.getElementById("font-family")?.options || []) {
      const family = families(option.value)[0];
      if (family && available(family)) names.set(key(family), family);
    }
    for (const name of ["sans-serif", "serif", "monospace"]) names.set(name, name);
    return [...names.values()].sort((a, b) => a.localeCompare(b, "ko"));
  }
  function replaceMissing(missing, replacement) {
    const absent = new Set(missing.map(key));
    const replacedChar = raw => {
      const data = window.MGHwpChar.read(raw);
      if (data) data.f = data.f.map(n => absent.has(key(n)) ? replacement : n);
      return data;
    };
    const replace = value => [...new Set(families(value).map(name => absent.has(key(name)) ? replacement : name))].map(name => generic.has(key(name)) ? name : cssName(name)).join(", ");
    const update = root => {
      for (const element of root.querySelectorAll("[style],[data-hwp-char]")) {
        if (families(element.style.fontFamily).some(name => absent.has(key(name)))) element.style.fontFamily = replace(element.style.fontFamily);
        if (absent.has(key(element.dataset.fontFace))) delete element.dataset.fontFace;
        if (element.dataset.hwpChar) {
          const data = replacedChar(element.dataset.hwpChar);
          if (data) element.dataset.hwpChar = JSON.stringify(data);
        }
      }
      for (const marker of root.querySelectorAll("[data-note-html]")) marker.setAttribute("data-note-html", updateHTML(marker.getAttribute("data-note-html")));
    };
    const updateHTML = html => {
      const body = new DOMParser().parseFromString(html, "text/html").body;
      update(body);
      return MG.sanitize(body.innerHTML);
    };
    MG.record();
    update(MG.editor);
    if (MG.doc.settings.hwpDefaultChar) MG.doc.settings.hwpDefaultChar = replacedChar(MG.doc.settings.hwpDefaultChar);
    if (families(MG.doc.settings.font).some(name => absent.has(key(name)))) MG.doc.settings.font = replace(MG.doc.settings.font);
    settingsHTML(MG.doc.settings, updateHTML);
    MG.renderPage();
    MG.commit();
    window.MGNotes?.layout();
  }
  function promptMissing(turn = MG.doc.turn) {
    if (turn !== MG.doc.turn || warnedTurn === turn || MG.doc.sample) return;
    const missing = missingFamilies();
    if (!missing.length) return;
    const sheet = document.getElementById("sheet");
    if (sheet.open) { sheet.addEventListener("close", () => promptMissing(turn), { once: true }); return; }
    warnedTurn = turn;
    const options = choices();
    const suggested = bestReplacement(missing, options);
    MG.openSheet({
      cls: "font-sheet", wide: true,
      html: `<div class="sheet-body"><div class="sheet-head"><h2>문서에 사용한 글꼴이 없어요</h2></div><p>원래 글꼴을 추가하거나, 이 기기에 있는 글꼴로 바꿔 열 수 있어요.</p><ul class="font-missing-list">${missing.map(name => `<li>${MG.esc(name)}</li>`).join("")}</ul><label class="field"><span>대신 사용할 글꼴</span><select class="select" name="replacement" data-font-replacement>${options.map(name => `<option value="${MG.esc(name)}"${name === suggested ? " selected" : ""}>${MG.esc(name)}</option>`).join("")}</select></label></div><div class="sheet-foot"><button type="button" class="btn left" data-font-add>글꼴 파일 추가…</button><button type="button" class="btn" data-sheet-cancel>그대로 열기</button><button type="submit" class="btn primary">바꿔 열기</button></div>`,
      onOpen: form => { form.querySelector("[data-font-add]").onclick = async () => {
        await importFonts();
        await MG.closeSheet();
        warnedTurn = -1;
        promptMissing(turn);
      }; },
      onSubmit: data => {
        if (turn !== MG.doc.turn) return;
        const replacement = data.get("replacement");
        if (replacement && available(replacement)) replaceMissing(missing, replacement);
      },
    });
  }
  // 'KoPub바탕체 Light'·'KoPub Batang Bold'처럼 굵기가 이름에 붙은 글꼴을 가족 이름과 굵기로 나눈다(옛 문서·검색어 풀이용)
  function canonicalKoPub(name) {
    const cut = koPubCut(name);
    if (!cut) return null;
    const world = /^KoPubWorld/.test(cut.base);
    const dotum = /돋움/.test(cut.base);
    return { family: world ? cut.base : dotum ? "KoPub 돋움" : "KoPub 바탕", weight: cut.weight || null };
  }
  // 2.6.30: KoPub은 굵기마다 따로 깔리는 글꼴이라(한글에서도 KoPubWorld바탕체 Light·Medium·Bold가 각각 보인다)
  // 목록에도 굵기마다 한 글꼴로 넣는다. 이 기기에 깔린 판(KoPubWorld·KoPub)을 굵기마다 따로 확인한다.
  const KOPUB_SCRIPTS = [["바탕", "Batang"], ["돋움", "Dotum"]], KOPUB_CUTS = ["Light", "Medium", "Bold"];
  let koPubCuts = [];
  const koPubReady = (async () => {
    if (typeof FontFace === "undefined") return;
    const wanted = [];
    for (const edition of ["KoPubWorld", "KoPub"]) for (const [ko, en] of KOPUB_SCRIPTS) for (const cut of KOPUB_CUTS)
      wanted.push({name: `${edition}${ko}체 ${cut}`, src: `local("${edition}${en}${cut}"), local("${edition}${en} ${cut}"), local("${edition}${ko}체 ${cut}")`});
    const found = await Promise.all(wanted.map(({src}) => new FontFace("mg-kopub-probe", src).load().then(() => true, () => false)));
    // 안드로이드·웹은 앱에 실어 둔 KoPub을 쓴다(기기에 깔린 글꼴을 찾는 local()로는 안 보인다)
    const bundled = window.MGBundledFonts;
    koPubCuts = wanted.filter((entry, i) => found[i] || bundled?.has(entry.name)).map(({name}) => name);
    if (koPubCuts.length) MG.refreshFontChoices?.();
  })().catch(() => {});
  // 묶음 이름(KoPub 바탕, KoPubWorld바탕체 등)과 굵기 → 굵기별 글꼴 이름
  const GROUPED_KOPUB = /^KoPub(World)?\s*(바탕|돋움|Batang|Dotum)체?$/i;
  function koPubCutFamily(name, weight) {
    const hit = GROUPED_KOPUB.exec(String(name || "").trim());
    if (!hit) return null;
    const dotum = /돋움|dotum/i.test(hit[2]);
    const script = dotum ? "돋움체" : "바탕체";
    // 2.6.31: 보통 굵기(400)는 Light로 본다(문결 기본 글꼴은 KoPub 바탕 Light). Medium은 500처럼 굵기를 따로 준 글자만
    const cut = weight < 450 ? "Light" : weight < 550 ? "Medium" : "Bold";
    let edition = hit[1] ? "KoPubWorld" : "KoPub";
    // 옛 문결의 묶음 이름은 기기를 옮겨도 같은 판으로 푼다. 없는 판은 CSS에서만 대체한다.
    if (/^KoPub (바탕|돋움)$/.test(String(name).trim())) edition = "KoPubWorld";
    return `${edition}${script} ${cut}`;
  }
  const numericWeight = (value) => /^\d+$/.test(String(value || "").trim()) ? Number(value) : value === "bold" ? 700 : value === "normal" ? 400 : null;
  // 2.6.28·2.6.29가 'KoPub 바탕 + 굵기 300'처럼 묶어 둔 글자를 굵기별 글꼴(KoPubWorld바탕체 Light)로 되돌린다.
  // 묶어 두면 굵기 값이 빠질 때(붙여 넣기·굵게 끄기) Light 글자가 Medium으로 바뀌었다.
  function splitKoPub(root, baseWeight = null) {
    let n = 0;
    const live = root.isConnected;
    const quote = (f) => generic.has(key(f)) ? f : cssName(f);
    // 부모의 글꼴을 바꾸기 전에 그 글꼴을 물려받은 자식의 굵기를 먼저 읽는다.
    const edits = [];
    for (const el of root.querySelectorAll("[style]")) {
      if (el.dataset.hwpChar) continue;
      const list = families(el.style.fontFamily);
      const own = numericWeight(el.style.fontWeight);
      let first = list[0];
      if (!first) {
        // 굵기만 주고 글꼴은 문서 기본(묶음 이름)을 물려받은 글자
        if (own == null || !live) continue;
        first = families(getComputedStyle(el).fontFamily)[0];
        if (!GROUPED_KOPUB.test(first || "")) continue;
      } else if (!GROUPED_KOPUB.test(first)) continue;
      // <b> 또는 bold는 별도 진하게 속성이다. 옛 문결에서 숫자로 지정한 굵기만 판을 정한다.
      const cut = el.style.fontWeight === "bold" ? null : own;
      const name = koPubCutFamily(first, cut ?? baseWeight ?? 400);
      if (!name) continue;
      edits.push({el, name, list, own:cut});
    }
    for (const {el, name, list, own} of edits) {
      el.style.fontFamily = [name, ...list.slice(1)].map(quote).join(", ");
      // 굵기 값이 굵기별 글꼴을 고른 것이라, 한글로 저장할 때 '진하게'를 덧붙이지 않게 그 글꼴 이름을 적어 둔다
      if (own != null) el.dataset.fontFace = name; else if (el.dataset.fontFace) delete el.dataset.fontFace;
      n++;
    }
    for (const marker of root.querySelectorAll("[data-note-html]")) {
      const body = new DOMParser().parseFromString(marker.getAttribute("data-note-html"), "text/html").body;
      if (splitKoPub(body, baseWeight)) { marker.setAttribute("data-note-html", MG.sanitize(body.innerHTML)); n++; }
    }
    return n;
  }
  // 2.6.33: 붙여 넣은 글의 KoPub을 굵기별 이름으로 나누고, 붙일 자리 글꼴과 판(KoPubWorld·KoPub)을 맞춘다.
  // KoPub바탕체 Light와 KoPubWorld바탕체 Light는 따로 깔리는 다른 글꼴이라 같은 글씨인데 굵기가 달라 보였다(2026-12-11).
  // 'KoPub 바탕'처럼 묶음 이름으로 들어온 글은 한글로 저장할 때 KoPub바탕체(World 아님)로 적혔다.
  function matchKoPub(root, destFamily = "") {
    const dest = koPubCut(families(destFamily)[0]);
    const edition = dest ? (/^KoPubWorld/.test(dest.base) ? "KoPubWorld" : "KoPub") : null;
    const quote = (f) => generic.has(key(f)) ? f : cssName(f);
    const has = (name) => koPubCuts.includes(name) || available(name);
    let n = 0;
    for (const el of root.querySelectorAll("[style]")) {
      if (el.dataset.hwpChar) continue;
      const list = families(el.style.fontFamily);
      const first = list[0];
      if (!first) continue;
      const own = numericWeight(el.style.fontWeight);
      let name = null;
      if (GROUPED_KOPUB.test(first)) name = koPubCutFamily(first, own ?? 400);
      else {
        const cut = koPubCut(first);
        if (cut?.weight) name = `${cut.base} ${cut.weight < 450 ? "Light" : cut.weight < 550 ? "Medium" : "Bold"}`;
      }
      if (!name) continue;
      if (edition && !name.startsWith(edition + (/돋움/.test(name) ? "돋움" : "바탕"))) {
        const swapped = name.replace(/^KoPub(World)?/, edition);
        if (has(swapped)) name = swapped;
      }
      if (name === first) continue;
      el.style.fontFamily = [name, ...list.slice(1)].map(quote).join(", ");
      if (own != null) el.dataset.fontFace = name;
      n++;
    }
    return n;
  }
  async function documentLoaded() {
    const turn = MG.doc.turn;
    // 첫 실행 취소 기록을 남기기 전에 옛 문서의 묶음 이름을 동기적으로 정리한다.
    try {
      // 본문 글자를 먼저 나눈다(문서 기본 글꼴이 아직 묶음 이름일 때 물려받은 굵기를 읽어야 한다)
      const baseWeight = numericWeight(MG.doc.settings.fontWeight);
      const split = splitKoPub(MG.editor, baseWeight);
      const first = families(MG.doc.settings.font)[0];
      const name = first && !MG.doc.settings.hwpDefaultChar && koPubCutFamily(first, baseWeight ?? 400);
      if (name) MG.doc.settings.font = cssName(name);
      if (name || split) { MG.renderPage(); window.MGHwpFit?.fit(); }
    } catch {}
    const initialFont = MG.doc.settings?.font;
    await Promise.all([catalog(), macReady, koPubReady]);
    if (turn === MG.doc.turn && MG.doc.settings?.newDocFont && initialFont === MG.doc.settings.font && !available(koPubCutFamily(families(initialFont)[0], 400) || families(initialFont)[0] || "")) {
      // 새 문서 기본(KoPub 바탕)이 없는 기기: 윈도우 바탕 → 맥 명조 → 기본 명조 순으로 있는 것을 쓴다
      const pick = ["Batang", "바탕", "함초롬바탕", "AppleMyungjo", "Noto Serif KR", "NanumMyeongjo"].find(name => !aliasOf.has(key(name)) && available(name));
      MG.doc.settings.font = pick ? cssName(pick) : "serif";
      MG.renderPage();
    }
    if (turn === MG.doc.turn) noteAliases(turn);
    promptMissing(turn);
    // 2.6.31: 커서가 아직 문서에 없으면 글꼴 칸에 문서 기본 글꼴(굵기별 이름)을 보인다(열 때 잡아 둔 묶음 이름이나 목록 첫 글꼴이 남아 있었다)
    const sel = getSelection();
    if (turn === MG.doc.turn && !(sel?.rangeCount && MG.editor.contains(sel.anchorNode))) MG.reflectFontFamily?.(getComputedStyle(MG.editor).fontFamily);
    window.MGFontPicker?.refresh(); // 연 문서의 글꼴로 서식 줄 글꼴 칸을 맞춘다(예전에는 커서를 옮기기 전까지 빈칸·엉뚱한 이름)
  }
  async function importFonts() {
    if (!bridge?.import) { MG.toast("이 환경에서는 글꼴 파일을 추가할 수 없어요.", "warn"); return false; }
    try {
      const previous = new Set(imported.keys());
      const result = await bridge.import();
      if (result?.cancelled || result?.canceled) return false;
      if (result?.ok === false) throw Error(result.error || "글꼴 파일을 추가하지 못했어요.");
      const usable = new Set(await applyCatalog(result));
      const added = (result.fonts || []).filter(font => !previous.has(font.id));
      const checked = added.length ? added : result.fonts || [];
      const failed = checked.filter(font => !usable.has(font.id));
      if (failed.length) {
        MG.toast(failed.length === checked.length ? "파일은 보관했지만 글꼴을 불러오지 못했어요. 다른 TTF·OTF 파일을 선택해 주세요." : "일부 글꼴을 불러오지 못했어요. 글꼴 관리에서 확인해 주세요.", "warn");
        return failed.length < checked.length;
      }
      if (!checked.length) { MG.toast("추가할 수 있는 글꼴이 없어요.", "warn"); return false; }
      MG.toast("글꼴을 추가했어요. 다른 문서에서도 사용할 수 있어요.");
      return true;
    } catch (error) { MG.toast(error.message || "글꼴 파일을 추가하지 못했어요.", "warn"); return false; }
  }
  async function manage() {
    await prepareDocument();
    const bundled = window.MGBundledFonts;
    const bundleSection = bundled ? `<section class="font-bundle"><h3>기본 제공 글꼴</h3><p>KoPub·KoPubWorld 바탕체와 돋움체(각 Light, Medium, Bold), Pretendard</p>${bundled.licenses.map((v,i)=>`<details data-font-license="${i}"><summary>${MG.esc(v.label)}</summary><pre aria-live="polite"></pre></details>`).join("")}</section>` : "";
    MG.openSheet({
      cls: "font-sheet", wide: true,
      html: `<div class="sheet-body"><div class="sheet-head"><h2>글꼴 관리</h2></div>${bundleSection}<p>TTF·OTF 파일을 추가하면 문결의 글꼴 목록에서 사용할 수 있어요. 추가한 글꼴은 이 브라우저의 문결에 보관돼요.</p><div class="font-imported-list" data-font-list></div><p class="font-system-count" data-font-status></p></div><div class="sheet-foot"><button type="button" class="btn left" data-font-import>글꼴 파일 추가…</button><button type="submit" class="btn primary">닫기</button></div>`,
      onOpen: form => {
        for (const entry of form.querySelectorAll("[data-font-license]")) entry.addEventListener("toggle", async () => {
          if (!entry.open || entry.dataset.loaded) return;
          const pre = entry.querySelector("pre");
          try { pre.textContent = await bundled.licenseText(Number(entry.dataset.fontLicense)); entry.dataset.loaded = "1"; }
          catch (err) { pre.textContent = err.message; }
        });
        const draw = () => {
          form.querySelector("[data-font-list]").innerHTML = imported.size ? [...imported.values()].map(font => `<div class="font-imported-row"><span style="font-family:${MG.esc(cssName(font.family))}">${MG.esc(font.family)}</span><small>${failures.has(font.id) ? "불러오지 못함" : "추가한 글꼴"}</small></div>`).join("") : '<p class="font-empty">추가한 글꼴이 없어요.</p>';
          form.querySelector("[data-font-status]").textContent = system.size ? `기기 글꼴 ${system.size.toLocaleString("ko-KR")}개도 글꼴 목록에서 사용할 수 있어요.` : "기기 글꼴은 기본 글꼴 목록에서 선택할 수 있어요.";
        };
        draw();
        form.querySelector("[data-font-import]").onclick = async () => { await importFonts(); draw(); };
      },
      onSubmit: () => {},
    });
  }
  document.addEventListener("mg:ready", () => {
    const tools = window.MGRibbon?.TABS.tools?.tools;
    if (tools && !tools.some(tool => tool.id === "font-manager")) { tools.push({ id: "font-manager", label: "글꼴 관리", icon: "textSize", run: manage }); window.MGRibbon.render(); }
    catalog();
    detectLocalWeights();
  });
  bridge?.onChanged?.(() => { registryTask = null; catalog(); });
  setSystemFaces(window.MGBundledFonts?.faces);
  window.MGFonts = { canonicalKoPub, splitKoPub, matchKoPub, koPubCutFamily, koPubCuts: () => [...koPubCuts], koPubReady, aliases: () => Object.fromEntries(aliasOf), macReady: () => macReady, prepareDocument, documentLoaded, setSystemFamilies, setSystemFaces, weightsFor, manage, importFonts, missingFamilies, replaceMissing, available, families: () => [...imported.values()].filter(font => loaded.has(key(font.family))).map(font => font.family) };
})();
