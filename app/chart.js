// 차트(그래프): 한글의 차트처럼 표 자료로 세로·가로 막대, 꺾은선, 영역, 원형, 도넛, 분산형을 그린다.
// 문서에는 <figure class="mg-chart" data-chart='자료 JSON'>과 그 자료로 그린 SVG가 들어간다.
// 열 때는 SVG를 믿지 않고 자료(data-chart)만 검사해 다시 그린다. 그릴 때 막대는 자라고 선은 그어진다.
"use strict";
(() => {
  const MG = window.MG;
  const { $, esc, icon, editor, ui, host } = MG;
  const R = () => window.MGRibbon;

  // ---------------------------------------------------------------- 자료
  const TYPES = [
    { key: "column", type: "column", stacked: false, label: "세로 막대" },
    { key: "column-stacked", type: "column", stacked: true, label: "세로 누적 막대" },
    { key: "bar", type: "bar", stacked: false, label: "가로 막대" },
    { key: "bar-stacked", type: "bar", stacked: true, label: "가로 누적 막대" },
    { key: "line", type: "line", stacked: false, label: "꺾은선" },
    { key: "area", type: "area", stacked: false, label: "영역" },
    { key: "pie", type: "pie", stacked: false, label: "원형" },
    { key: "donut", type: "donut", stacked: false, label: "도넛" },
    { key: "scatter", type: "scatter", stacked: false, label: "분산형" },
  ];
  const TYPE_IDS = ["column", "bar", "line", "area", "pie", "donut", "scatter"];
  const keyOf = (d) => (d.stacked && (d.type === "column" || d.type === "bar") ? `${d.type}-stacked` : d.type);
  const labelOf = (d) => (TYPES.find((t) => t.key === keyOf(d)) || TYPES[0]).label + (d.stacked && d.type === "area" ? "(누적)" : "");
  const canStack = (t) => t === "column" || t === "bar" || t === "area";
  const isPie = (t) => t === "pie" || t === "donut";
  // 애플 시스템 색
  const PALETTES = {
    apple: { label: "기본", colors: ["#0071e3", "#34c759", "#ff9500", "#af52de", "#ff3b30", "#5ac8fa", "#ffcc00", "#ff2d55", "#5856d6", "#a2845e"] },
    cool: { label: "시원하게", colors: ["#0a84ff", "#5ac8fa", "#30b0c7", "#5856d6", "#34c759", "#64d2ff", "#007aff", "#00c7be"] },
    warm: { label: "따뜻하게", colors: ["#ff9500", "#ff3b30", "#ffcc00", "#ff2d55", "#a2845e", "#ff6482", "#f2a33a", "#c9502e"] },
    pastel: { label: "부드럽게", colors: ["#7fb6f5", "#8fd6a3", "#ffc47a", "#c9a6ee", "#ff9f97", "#9fdcf2", "#f7dc6f", "#f5a3c0"] },
    mono: { label: "무채색", colors: ["#1d1d1f", "#636366", "#8e8e93", "#aeaeb2", "#c7c7cc", "#48484a", "#d1d1d6", "#3a3a3c"] },
  };
  const LEGENDS = [["bottom", "아래"], ["top", "위"], ["right", "오른쪽"], ["none", "없음"]];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const str = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, n);
  const familyName = value => typeof value === "string" ? str(value, 128).trim() : "";
  const numOf = (s) => {
    if (typeof s === "number") return Number.isFinite(s) ? s : NaN;
    const t = String(s ?? "").trim().replace(/[,\s원%개명건점회개월년]/g, "").replace(/^−/, "-");
    return t === "" ? NaN : Number(t);
  };

  // 받은 자료(문서에 저장된 것, AI가 준 것, 붙여 넣은 것)를 검사해 문결이 쓰는 꼴로만 남긴다
  function clean(input) {
    let d = input;
    if (typeof d === "string") { try { d = JSON.parse(d); } catch { return null; } }
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    const categories = (Array.isArray(d.categories) ? d.categories : []).slice(0, 60).map((c) => str(c, 40));
    if (!categories.length) return null;
    const series = (Array.isArray(d.series) ? d.series : []).slice(0, 12).filter((s) => s && typeof s === "object").map((s, i) => ({
      name: str(s.name, 40) || `계열 ${i + 1}`,
      values: categories.map((_, k) => { const v = numOf(Array.isArray(s.values) ? s.values[k] : null); return Number.isFinite(v) && Math.abs(v) < 1e15 ? v : null; }),
      color: /^#[0-9a-f]{6}$/i.test(s.color || "") ? s.color.toLowerCase() : null,
    }));
    if (!series.length) return null;
    const type = TYPE_IDS.includes(d.type) ? d.type : "column";
    return {
      v: 1, type, stacked: !!d.stacked && canStack(type),
      title: str(d.title, 120), categories, series,
      ...(familyName(d.fontFamily) ? {fontFamily:familyName(d.fontFamily)} : {}),
      legend: LEGENDS.some(([k]) => k === d.legend) ? d.legend : "bottom",
      xTitle: str(d.xTitle, 60), yTitle: str(d.yTitle, 60),
      palette: PALETTES[d.palette] ? d.palette : "apple",
      labels: !!d.labels,
      width: clamp(Math.round((Number(d.width) || 100) * 100) / 100, 20, 100),
      ratio: clamp(Number(d.ratio) || 0.6, 0.35, 1.2),
      align: ["left", "center", "right"].includes(d.align) ? d.align : "center",
      wrap: !!d.wrap && d.align !== "center" && ["left", "right"].includes(d.align),
      rot: (((Math.round(Number(d.rot) || 0)) % 360) + 360) % 360, flipH: !!d.flipH, flipV: !!d.flipV,
    };
  }
  const SAMPLE = () => ({ title: "", categories: ["1분기", "2분기", "3분기", "4분기"], series: [{ name: "2025년", values: [120, 180, 150, 210] }, { name: "2026년", values: [140, 165, 190, 240] }] });

  // ---------------------------------------------------------------- 그리기(SVG 글로)
  const INK = "#1d1d1f", SUB = "#6e6e73", GRID = "#e8e8ed", AXIS = "#c7c7cc";
  const FONT = "'MG Sans','MG Sans Win','Apple SD Gothic Neo','AppleSDGothicNeoM00','Malgun Gothic',sans-serif";
  const chartFont = family => family ? `"${family.replace(/["\\]/g, "\\$&")}",${FONT}` : FONT;
  const r1 = (v) => Math.round(v * 10) / 10;
  // 글자 폭 어림(한글은 글자 크기만큼, 숫자·로마자는 그 절반 남짓)
  function tw(s, fs) {
    let w = 0;
    for (const ch of String(s)) w += /[ᄀ-ᇿ㄰-㆏가-힯㐀-鿿　-〿＀-￯]/.test(ch) ? fs * 0.96 : /[A-Z0-9#%@MW]/.test(ch) ? fs * 0.62 : /[\s.,:;'|!il()[\]]/.test(ch) ? fs * 0.3 : fs * 0.54;
    return w;
  }
  function clip(s, max, fs) {
    s = String(s);
    if (tw(s, fs) <= max + 0.5) return s;
    let out = "";
    for (const ch of s) { if (tw(out + ch + "…", fs) > max) break; out += ch; }
    return out + "…";
  }
  function txt(x, y, s, { fs = 11, fill = SUB, anchor = "middle", weight = 0, cls = "", rot = 0 } = {}) {
    return `<text x="${r1(x)}" y="${r1(y)}" font-size="${fs}" fill="${fill}" text-anchor="${anchor}"${weight ? ` font-weight="${weight}"` : ""}${cls ? ` class="${cls}"` : ""}${rot ? ` transform="rotate(${rot} ${r1(x)} ${r1(y)})"` : ""}>${esc(s)}</text>`;
  }
  // 알맞은 눈금
  function niceNum(x, round) {
    const e = Math.floor(Math.log10(x)), f = x / 10 ** e;
    const n = round ? (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) : (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10);
    return n * 10 ** e;
  }
  function niceScale(lo, hi, count) {
    if (lo === hi) { if (lo === 0) hi = 1; else if (lo > 0) lo = 0; else hi = 0; }
    const step = niceNum((hi - lo) / Math.max(1, count - 1), true);
    const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
    const ticks = [];
    for (let v = a; v <= b + step / 2; v += step) ticks.push(Math.round(v / step) * step);
    return { lo: a, hi: b === a ? a + step : b, ticks };
  }
  const unitFor = (m) => (m >= 1e8 ? { div: 1e8, s: "억" } : m >= 1e5 ? { div: 1e4, s: "만" } : null);
  function fmtNum(v, unit) {
    if (v == null || !Number.isFinite(v)) return "";
    if (Math.abs(v) < 1e-9) return "0";
    const n = unit ? v / unit.div : v;
    const a = Math.abs(n);
    return n.toLocaleString("ko-KR", { maximumFractionDigits: a >= 100 ? 0 : a >= 10 ? 1 : 2 }) + (unit ? unit.s : "");
  }
  // 위(또는 오른쪽)만 둥근 막대
  function barPath(x, y, w, h, r, side) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    if (!r || !side) return `M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}z`;
    const X = r1(x), Y = r1(y), W = r1(w), H = r1(h), q = r1(r);
    if (side === "up") return `M${X} ${r1(y + h)}V${r1(y + r)}q0 ${-q} ${q} ${-q}h${r1(w - 2 * r)}q${q} 0 ${q} ${q}V${r1(y + h)}z`;
    if (side === "down") return `M${X} ${Y}V${r1(y + h - r)}q0 ${q} ${q} ${q}h${r1(w - 2 * r)}q${q} 0 ${q} ${-q}V${Y}z`;
    if (side === "right") return `M${X} ${Y}H${r1(x + w - r)}q${q} 0 ${q} ${q}V${r1(y + h - r)}q0 ${q} ${-q} ${q}H${X}z`;
    return `M${r1(x + w)} ${Y}H${r1(x + r)}q${-q} 0 ${-q} ${q}V${r1(y + h - r)}q0 ${q} ${q} ${q}H${r1(x + w)}z`;
  }
  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  // 칠한 색 위 글자: 흰 글자와 검은 글자 가운데 대비가 큰 쪽
  const onColor = (hex) => { const L = luminance(hex); return 1.05 / (L + 0.05) >= (L + 0.05) / 0.062 ? "#ffffff" : INK; };

  function legendSvg(entries, pos, box) {
    const fs = 12, sw = 10, gap = 6, itemGap = 18, rowH = 20;
    let { T, B, L, Rr } = box;
    const items = entries.map((e) => { const label = clip(e.name || " ", 140, fs); return { ...e, label, w: sw + gap + tw(label, fs) }; });
    const g = [];
    const item = (it, x, y) => g.push(`<rect x="${r1(x)}" y="${r1(y + 5)}" width="${sw}" height="${sw}" rx="3" fill="${it.color}"/>`, txt(x + sw + gap, y + 14, it.label, { fs, fill: "#3a3a3c", anchor: "start" }));
    if (pos === "right") {
      const colW = Math.min(150, Math.max(...items.map((i) => i.w)));
      const fit = Math.max(1, Math.floor((B - T) / rowH));
      const list = items.slice(0, fit);
      let y = Math.max(T, (T + B) / 2 - (list.length * rowH) / 2);
      const x = Rr - colW;
      for (const it of list) { item(it, x, y); y += rowH; }
      Rr = x - 18;
    } else {
      const rows = [];
      let row = [], rw = 0;
      for (const it of items) {
        const add = (row.length ? itemGap : 0) + it.w;
        if (row.length && rw + add > Rr - L) { rows.push({ row, rw }); row = []; rw = 0; }
        rw += (row.length ? itemGap : 0) + it.w;
        row.push(it);
      }
      if (row.length) rows.push({ row, rw });
      const shown = rows.slice(0, 3);
      const h = shown.length * rowH;
      let y = pos === "top" ? T : B - h;
      for (const { row: rr, rw: w } of shown) {
        let x = (L + Rr) / 2 - w / 2;
        for (const it of rr) { item(it, x, y); x += it.w + itemGap; }
        y += rowH;
      }
      if (pos === "top") T += h + 8; else B -= h + 6;
    }
    return { svg: `<g class="mgc-legend mgc-fade">${g.join("")}</g>`, box: { T, B, L, Rr } };
  }

  function pieSvg(d, box, { thumb, cColor }) {
    const { T, B, L, Rr } = box;
    const vals = d.categories.map((_, i) => Math.max(0, d.series[0]?.values[i] ?? 0));
    const total = vals.reduce((a, b) => a + b, 0);
    const cx = (L + Rr) / 2, cy = (T + B) / 2;
    const r = Math.max(8, Math.min(Rr - L, B - T) / 2 - (thumb ? 2 : 14));
    const inner = d.type === "donut" ? r * 0.6 : 0;
    const o = [];
    if (!total) {
      o.push(`<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="none" stroke="${GRID}" stroke-width="${r1(Math.max(6, r * 0.2))}"/>`);
      if (!thumb) o.push(txt(cx, cy + 4, "0보다 큰 수를 넣어 주세요", { fs: 12, fill: SUB }));
      return o.join("");
    }
    const pt = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    let a = -Math.PI / 2;
    const slices = [], labels = [];
    vals.forEach((v, i) => {
      if (v <= 0) return;
      const sweep = (v / total) * Math.PI * 2;
      const c = cColor(i);
      if (sweep >= Math.PI * 2 - 1e-6) {
        slices.push(inner ? `<path class="mgc-slice" fill-rule="evenodd" d="M${r1(cx - r)} ${r1(cy)}a${r1(r)} ${r1(r)} 0 1 0 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 0 ${r1(-2 * r)} 0zM${r1(cx - inner)} ${r1(cy)}a${r1(inner)} ${r1(inner)} 0 1 0 ${r1(2 * inner)} 0a${r1(inner)} ${r1(inner)} 0 1 0 ${r1(-2 * inner)} 0z" fill="${c}"/>` : `<circle class="mgc-slice" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="${c}"/>`);
      } else {
        const [x1, y1] = pt(r, a), [x2, y2] = pt(r, a + sweep);
        const big = sweep > Math.PI ? 1 : 0;
        let p = `M${r1(x1)} ${r1(y1)}A${r1(r)} ${r1(r)} 0 ${big} 1 ${r1(x2)} ${r1(y2)}`;
        if (inner) { const [x3, y3] = pt(inner, a + sweep), [x4, y4] = pt(inner, a); p += `L${r1(x3)} ${r1(y3)}A${r1(inner)} ${r1(inner)} 0 ${big} 0 ${r1(x4)} ${r1(y4)}z`; }
        else p += `L${r1(cx)} ${r1(cy)}z`;
        slices.push(`<path class="mgc-slice" d="${p}" fill="${c}" stroke="#ffffff" stroke-width="${thumb ? 1.2 : 2}" stroke-linejoin="round"/>`);
      }
      if (!thumb && sweep > 0.18) {
        const pct = Math.round((v / total) * 1000) / 10;
        const label = d.labels ? fmtNum(v, unitFor(v)) : `${pct}%`;
        const fs = r > 90 ? 12.5 : 11;
        const mid = a + sweep / 2, rad = inner ? (r + inner) / 2 : r * 0.64;
        // 조각 안에 들어가면 안에, 넘치면 바깥에 짙은 글자로
        const room = Math.min(inner ? (r - inner) * 1.7 : r * 0.9, 2 * rad * Math.sin(Math.min(sweep, Math.PI) / 2));
        if (tw(label, fs) + 4 <= room && sweep > 0.32) { const [lx, ly] = pt(rad, mid); labels.push(txt(lx, ly + 4, label, { fs, fill: onColor(c), weight: 650 })); }
        else { const [lx, ly] = pt(r + 8, mid); labels.push(txt(lx, ly + 4, label, { fs: 10.5, fill: "#3a3a3c", weight: 600, anchor: Math.cos(mid) > 0.15 ? "start" : Math.cos(mid) < -0.15 ? "end" : "middle" })); }
      }
      a += sweep;
    });
    o.push(`<g class="mgc-pie" style="transform-origin:${r1(cx)}px ${r1(cy)}px">${slices.join("")}</g>`);
    if (labels.length) o.push(`<g class="mgc-fade">${labels.join("")}</g>`);
    if (inner && !thumb) {
      const u = unitFor(total);
      o.push(`<g class="mgc-fade">${txt(cx, cy + 3, fmtNum(total, u), { fs: clamp(inner * 0.36, 12, 24), fill: INK, weight: 750 })}${txt(cx, cy + 3 + clamp(inner * 0.3, 11, 20), "합계", { fs: 11, fill: SUB })}</g>`);
    }
    return o.join("");
  }

  function cartesianSvg(d, box, { thumb, sColor, uid }) {
    let { T, B, L, Rr } = box;
    const type = d.type, horiz = type === "bar", stacked = d.stacked && canStack(type);
    const n = d.categories.length, ns = d.series.length;
    const vals = d.series.map((s) => s.values);
    const o = [], fills = [], lines = [], points = [], labels = [];
    const fsAx = 11;
    // 값 범위
    let lo = Infinity, hi = -Infinity;
    if (stacked) {
      for (let i = 0; i < n; i++) { let p = 0, q = 0; for (const v of vals) { const x = v[i]; if (x == null) continue; if (x >= 0) p += x; else q += x; } lo = Math.min(lo, q); hi = Math.max(hi, p); }
    } else for (const v of vals) for (const x of v) if (x != null) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    const zeroBased = (type !== "line" && type !== "scatter") || (lo >= 0 && lo <= hi * 0.5) || (hi <= 0 && hi >= lo * 0.5);
    if (zeroBased) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const span = horiz ? Rr - L : B - T;
    const sc = niceScale(lo, hi, thumb ? 4 : clamp(Math.round(span / (horiz ? 90 : 52)), 3, 7));
    const unit = unitFor(Math.max(Math.abs(sc.lo), Math.abs(sc.hi)));
    const F = (v) => fmtNum(v, unit);
    // 분산형: 항목이 모두 수면 가로축도 수로
    let xsc = null, xs = null;
    if (type === "scatter") {
      const nums = d.categories.map(numOf);
      if (nums.every(Number.isFinite) && n > 1) { xs = nums; const a = Math.min(...nums), b = Math.max(...nums); xsc = niceScale(a, b === a ? a + 1 : b, 6); }
    }
    const xUnit = xsc ? unitFor(Math.max(Math.abs(xsc.lo), Math.abs(xsc.hi))) : null;

    if (!horiz) {
      const yLabW = thumb ? 0 : Math.max(...sc.ticks.map((v) => tw(F(v), fsAx))) + 9;
      const yTitleW = d.yTitle && !thumb ? 22 : 0;
      const PL = L + yTitleW + yLabW, PR = Rr - (thumb ? 0 : 6);
      const band = (PR - PL) / Math.max(1, n);
      let xLabH = 0, rot = 0, every = 1, maxLab = 90;
      if (!thumb) {
        if (xsc) xLabH = 20;
        else {
          const ws = d.categories.map((c) => tw(c, fsAx));
          const maxW = Math.max(...ws);
          maxLab = Math.min(96, (B - T) * 0.32);
          if (maxW > band - 6) {
            // 이웃 글자와 겹치지 않을 만큼 기울이고, 그래도 좁으면 건너뛴다
            if (band >= 13) rot = Math.max(35, Math.min(90, (Math.asin(Math.min(1, 13 / band)) * 180) / Math.PI));
            else { rot = 90; every = Math.ceil(13 / band); }
            xLabH = Math.min(maxLab, maxW) * Math.sin((rot * Math.PI) / 180) + 18;
          } else xLabH = 20;
        }
      }
      const xTitleH = d.xTitle && !thumb ? 20 : 0;
      const PT = T + (thumb ? 2 : 8), PB = B - xLabH - xTitleH;
      const Y = (v) => PB - ((v - sc.lo) / (sc.hi - sc.lo)) * (PB - PT);
      const X = xsc ? (v) => PL + ((v - xsc.lo) / (xsc.hi - xsc.lo)) * (PR - PL) : (i) => PL + band * (i + 0.5);
      // 눈금과 격자
      for (const v of sc.ticks) {
        const y = Y(v);
        o.push(`<line x1="${r1(PL)}" x2="${r1(PR)}" y1="${r1(y)}" y2="${r1(y)}" stroke="${v === 0 && sc.lo < 0 ? AXIS : GRID}" stroke-width="1"/>`);
        if (!thumb) o.push(txt(PL - 8, y + 4, F(v), { fs: fsAx, fill: SUB, anchor: "end" }));
      }
      const y0 = Y(clamp(0, sc.lo, sc.hi));
      o.push(`<line x1="${r1(PL)}" x2="${r1(PR)}" y1="${r1(y0)}" y2="${r1(y0)}" stroke="${AXIS}" stroke-width="1.2"/>`);
      if (xsc) {
        for (const v of xsc.ticks) {
          const x = X(v);
          o.push(`<line x1="${r1(x)}" x2="${r1(x)}" y1="${r1(PT)}" y2="${r1(PB)}" stroke="${GRID}" stroke-width="1" stroke-dasharray="2 3"/>`);
          if (!thumb) o.push(txt(x, PB + 15, fmtNum(v, xUnit), { fs: fsAx }));
        }
      } else if (!thumb) {
        d.categories.forEach((c, i) => {
          if (i % every) return;
          const x = X(i);
          o.push(rot ? txt(x + 3, PB + 12, clip(c, maxLab, fsAx), { fs: fsAx, anchor: "end", rot: -Math.round(rot) }) : txt(x, PB + 15, clip(c, band - 2, fsAx), { fs: fsAx }));
        });
      }
      if (yTitleW) o.push(txt(L + 9, (PT + PB) / 2, clip(d.yTitle, PB - PT, 11.5), { fs: 11.5, fill: "#3a3a3c", weight: 600, rot: -90, cls: "mgc-fade" }));
      if (xTitleH) o.push(txt((PL + PR) / 2, B - 4, clip(d.xTitle, PR - PL, 11.5), { fs: 11.5, fill: "#3a3a3c", weight: 600, cls: "mgc-fade" }));

      if (type === "column") {
        const k = stacked ? 1 : ns;
        const groupW = band * (stacked ? 0.56 : 0.74);
        const gap = k > 1 ? Math.min(4, groupW * 0.06) : 0;
        const bw = Math.min(stacked ? 72 : 48, (groupW - gap * (k - 1)) / k);
        const gw = bw * k + gap * (k - 1);
        const rr = Math.min(5, bw / 3);
        for (let i = 0; i < n; i++) {
          const x0 = PL + band * i + (band - gw) / 2;
          if (stacked) {
            const segs = [];
            let p = 0, q = 0;
            for (let s = 0; s < ns; s++) { const v = vals[s][i]; if (!v) continue; if (v > 0) { segs.push({ s, a: p, b: p + v, pos: true, v }); p += v; } else { segs.push({ s, a: q, b: q + v, pos: false, v }); q += v; } }
            const lastPos = segs.filter((z) => z.pos).at(-1), lastNeg = segs.filter((z) => !z.pos).at(-1);
            for (const z of segs) {
              const ya = Y(z.a), yb = Y(z.b), top = Math.min(ya, yb), h = Math.abs(yb - ya);
              const side = z === lastPos ? "up" : z === lastNeg ? "down" : null;
              fills.push(`<path class="mgc-bar${z.pos ? "" : " neg"}" d="${barPath(x0, top, bw, h, side ? rr : 0, side)}" fill="${sColor(z.s)}" stroke="#ffffff" stroke-width="${thumb ? 0.6 : 1}"/>`);
              if (d.labels && !thumb && h > 15) labels.push(txt(x0 + bw / 2, top + h / 2 + 4, F(z.v), { fs: 10.5, fill: onColor(sColor(z.s)), weight: 600 }));
            }
            if (d.labels && !thumb && segs.length) labels.push(txt(x0 + bw / 2, Y(p) - 6, F(p), { fs: 10.5, fill: INK, weight: 650 }));
          } else {
            for (let s = 0; s < ns; s++) {
              const v = vals[s][i];
              if (v == null) continue;
              const x = x0 + s * (bw + gap), ya = Y(0), yb = Y(v), top = Math.min(ya, yb), h = Math.max(0.5, Math.abs(yb - ya));
              fills.push(`<path class="mgc-bar${v < 0 ? " neg" : ""}" d="${barPath(x, top, bw, h, rr, v < 0 ? "down" : "up")}" fill="${sColor(s)}"/>`);
              if (d.labels && !thumb) labels.push(txt(x + bw / 2, v < 0 ? yb + 13 : yb - 6, F(v), { fs: bw < 20 ? 9.5 : 10.5, fill: "#3a3a3c", weight: 600 }));
            }
          }
        }
      } else {
        // 꺾은선·영역·분산형
        const acc = new Array(n).fill(0);
        const order = type === "area" && !stacked ? [...d.series.keys()].reverse() : [...d.series.keys()];
        const showPts = !thumb && type !== "area" && n <= 40;
        for (const s of order) {
          const c = sColor(s);
          const pts = vals[s].map((v, i) => (v == null && !(stacked && type === "area") ? null : { i, x: xs ? X(xs[i]) : X(i), v: v ?? 0 }));
          if (type === "area") {
            const lower = acc.slice();
            const upper = pts.map((p, i) => (p ? (stacked ? acc[i] + p.v : p.v) : null));
            if (stacked) upper.forEach((u, i) => { if (u != null) acc[i] = u; });
            // 끊김 없는 구간마다 칠한다
            let seg = [];
            const flush = () => {
              if (seg.length) {
                const top = seg.map((i) => `${r1(X(i))} ${r1(Y(upper[i]))}`).join("L");
                const bot = seg.slice().reverse().map((i) => `${r1(X(i))} ${r1(Y(stacked ? lower[i] : clamp(0, sc.lo, sc.hi)))}`).join("L");
                fills.push(`<path class="mgc-area" d="M${top}L${bot}z" fill="${stacked ? c : `url(#${uid}g${s})`}"${stacked ? ' fill-opacity="0.82"' : ""}/>`);
                lines.push(`<path class="mgc-line" pathLength="1" d="M${top}" fill="none" stroke="${stacked ? "#ffffff" : c}" stroke-width="${stacked ? 1.2 : thumb ? 1.8 : 2.2}" stroke-linejoin="round" stroke-linecap="round"/>`);
              }
              seg = [];
            };
            upper.forEach((u, i) => { if (u == null) flush(); else seg.push(i); });
            flush();
            if (!stacked) o.unshift(`<defs><linearGradient id="${uid}g${s}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="0.38"/><stop offset="1" stop-color="${c}" stop-opacity="0.04"/></linearGradient></defs>`);
            if (d.labels && !thumb) upper.forEach((u, i) => { if (u != null && vals[s][i] != null) labels.push(txt(X(i), Y(u) - 7, F(vals[s][i]), { fs: 10, fill: "#3a3a3c", weight: 600 })); });
            continue;
          }
          if (type === "line") {
            let dd = "", pen = false;
            for (const p of pts) { if (!p) { pen = false; continue; } dd += `${pen ? "L" : "M"}${r1(p.x)} ${r1(Y(p.v))}`; pen = true; }
            if (dd) lines.push(`<path class="mgc-line" pathLength="1" d="${dd}" fill="none" stroke="${c}" stroke-width="${thumb ? 2 : 2.6}" stroke-linejoin="round" stroke-linecap="round"/>`);
          }
          for (const p of pts) {
            if (!p) continue;
            const y = Y(p.v);
            if (type === "scatter") points.push(`<circle class="mgc-pt" cx="${r1(p.x)}" cy="${r1(y)}" r="${thumb ? 4.5 : 5}" fill="${c}" fill-opacity="0.86" stroke="#ffffff" stroke-width="1.2"/>`);
            else if (showPts) points.push(`<circle class="mgc-pt" cx="${r1(p.x)}" cy="${r1(y)}" r="3.6" fill="#ffffff" stroke="${c}" stroke-width="2.2"/>`);
            if (d.labels && !thumb) labels.push(txt(p.x, y - 9, F(p.v), { fs: 10, fill: "#3a3a3c", weight: 600 }));
          }
        }
      }
    } else {
      // 가로 막대: 항목은 세로로, 값은 가로로
      const catLabW = thumb ? 0 : Math.min(118, Math.max(...d.categories.map((c) => tw(c, fsAx)))) + 12;
      const xTitleW = d.xTitle && !thumb ? 22 : 0;
      const valLabH = thumb ? 0 : 20, yTitleH = d.yTitle && !thumb ? 20 : 0;
      const PL = L + xTitleW + catLabW, PR = Rr - (thumb ? 0 : d.labels ? 40 : 14);
      const PT = T + (thumb ? 2 : 4), PB = B - valLabH - yTitleH;
      const band = (PB - PT) / Math.max(1, n);
      const X = (v) => PL + ((v - sc.lo) / (sc.hi - sc.lo)) * (PR - PL);
      for (const v of sc.ticks) {
        const x = X(v);
        o.push(`<line x1="${r1(x)}" x2="${r1(x)}" y1="${r1(PT)}" y2="${r1(PB)}" stroke="${GRID}" stroke-width="1"/>`);
        if (!thumb) o.push(txt(x, PB + 15, F(v), { fs: fsAx }));
      }
      const x0 = X(clamp(0, sc.lo, sc.hi));
      o.push(`<line x1="${r1(x0)}" x2="${r1(x0)}" y1="${r1(PT)}" y2="${r1(PB)}" stroke="${AXIS}" stroke-width="1.2"/>`);
      if (!thumb) d.categories.forEach((c, i) => { if (band >= 11 || i % Math.ceil(11 / band) === 0) o.push(txt(PL - 8, PT + band * (i + 0.5) + 4, clip(c, catLabW - 12, fsAx), { fs: fsAx, anchor: "end" })); });
      if (xTitleW) o.push(txt(L + 9, (PT + PB) / 2, clip(d.xTitle, PB - PT, 11.5), { fs: 11.5, fill: "#3a3a3c", weight: 600, rot: -90, cls: "mgc-fade" }));
      if (yTitleH) o.push(txt((PL + PR) / 2, B - 4, clip(d.yTitle, PR - PL, 11.5), { fs: 11.5, fill: "#3a3a3c", weight: 600, cls: "mgc-fade" }));
      const k = stacked ? 1 : ns;
      const groupH = band * (stacked ? 0.56 : 0.74);
      const gap = k > 1 ? Math.min(3, groupH * 0.06) : 0;
      const bh = Math.min(stacked ? 40 : 30, (groupH - gap * (k - 1)) / k);
      const gh = bh * k + gap * (k - 1);
      const rr = Math.min(5, bh / 3);
      for (let i = 0; i < n; i++) {
        const y0 = PT + band * i + (band - gh) / 2;
        if (stacked) {
          const segs = [];
          let p = 0, q = 0;
          for (let s = 0; s < ns; s++) { const v = vals[s][i]; if (!v) continue; if (v > 0) { segs.push({ s, a: p, b: p + v, pos: true, v }); p += v; } else { segs.push({ s, a: q, b: q + v, pos: false, v }); q += v; } }
          const lastPos = segs.filter((z) => z.pos).at(-1), lastNeg = segs.filter((z) => !z.pos).at(-1);
          for (const z of segs) {
            const xa = X(z.a), xb = X(z.b), left = Math.min(xa, xb), w = Math.abs(xb - xa);
            const side = z === lastPos ? "right" : z === lastNeg ? "left" : null;
            fills.push(`<path class="mgc-bar h${z.pos ? "" : " neg"}" d="${barPath(left, y0, w, bh, side ? rr : 0, side)}" fill="${sColor(z.s)}" stroke="#ffffff" stroke-width="${thumb ? 0.6 : 1}"/>`);
            if (d.labels && !thumb && w > 28) labels.push(txt(left + w / 2, y0 + bh / 2 + 4, F(z.v), { fs: 10.5, fill: onColor(sColor(z.s)), weight: 600 }));
          }
          if (d.labels && !thumb && segs.length) labels.push(txt(X(p) + 6, y0 + bh / 2 + 4, F(p), { fs: 10.5, fill: INK, weight: 650, anchor: "start" }));
        } else {
          for (let s = 0; s < ns; s++) {
            const v = vals[s][i];
            if (v == null) continue;
            const y = y0 + s * (bh + gap), xa = X(0), xb = X(v), left = Math.min(xa, xb), w = Math.max(0.5, Math.abs(xb - xa));
            fills.push(`<path class="mgc-bar h${v < 0 ? " neg" : ""}" d="${barPath(left, y, w, bh, rr, v < 0 ? "left" : "right")}" fill="${sColor(s)}"/>`);
            if (d.labels && !thumb) labels.push(txt(v < 0 ? xb - 6 : xb + 6, y + bh / 2 + 4, F(v), { fs: bh < 12 ? 9.5 : 10.5, fill: "#3a3a3c", weight: 600, anchor: v < 0 ? "end" : "start" }));
          }
        }
      }
    }
    return o.join("") + `<g class="mgc-plot">${fills.join("")}${lines.join("")}${points.join("")}</g>` + (labels.length ? `<g class="mgc-fade">${labels.join("")}</g>` : "");
  }

  let uidN = 0;
  // 글자가 문서에서 늘 비슷한 크기로 보이게, 차트 폭(글 폭의 %)에 맞춰 그림 폭을 잡는다(본문 폭 ≈ 560)
  function baseW(d) {
    const entries = isPie(d.type) ? d.categories.length : d.series.length;
    const legend = d.legend !== "none" && (isPie(d.type) || entries > 1);
    const rows = legend && d.legend !== "right" ? Math.min(3, entries) : 0;
    // 작은 차트에서는 좌표계에 축·제목·범례가 들어갈 공간을 남기고 전체 그림을 축소한다.
    const minHeight = 78 + (d.title ? 32 : 0) + (d.xTitle ? 20 : 0) + rows * 20;
    return Math.max(Math.round(5.6 * d.width), legend && d.legend === "right" ? 300 : 190, Math.ceil(minHeight / d.ratio));
  }
  function render(d, { w = baseW(d), thumb = false } = {}) {
    const H = Math.round(w * d.ratio);
    const pal = PALETTES[d.palette].colors;
    const sColor = (i) => d.series[i].color || pal[i % pal.length];
    const cColor = (i) => pal[i % pal.length];
    const uid = `mgc${Date.now().toString(36)}${(uidN++).toString(36)}`;
    const o = [];
    const pad = thumb ? 6 : 14;
    let box = { T: pad, B: H - pad, L: pad, Rr: w - pad };
    if (d.title && !thumb) { o.push(txt(w / 2, 28, clip(d.title, w - 40, 16), { fs: 16, fill: INK, weight: 700, cls: "mgc-fade" })); box.T = 46; }
    const pie = isPie(d.type);
    const entries = pie ? d.categories.map((c, i) => ({ name: c, color: cColor(i) })) : d.series.map((s, i) => ({ name: s.name, color: sColor(i) }));
    if (!thumb && d.legend !== "none" && (pie || d.series.length > 1)) { const lg = legendSvg(entries, d.legend, box); o.push(lg.svg); box = lg.box; }
    o.push(pie ? pieSvg(d, box, { thumb, cColor }) : cartesianSvg(d, box, { thumb, sColor, uid }));
    return `<svg class="mgc-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" font-family="${esc(chartFont(d.fontFamily))}" role="img" aria-label="${esc(d.title || labelOf(d) + " 차트")}" style="display:block;width:100%;height:auto">${o.join("")}</svg>`;
  }

  // ---------------------------------------------------------------- 문서 속 차트
  function figureStyle(d) {
    const m = d.align === "left" ? (d.wrap ? "float:left;margin:4pt 14pt 8pt 0" : "margin:10pt auto 10pt 0")
      : d.align === "right" ? (d.wrap ? "float:right;margin:4pt 0 8pt 14pt" : "margin:10pt 0 10pt auto") : "margin:10pt auto";
    const tf = [d.rot ? `rotate(${d.rot}deg)` : "", d.flipH ? "scaleX(-1)" : "", d.flipV ? "scaleY(-1)" : ""].filter(Boolean).join(" ");
    return `width:${d.width}%;${m}${tf ? `;transform:${tf}` : ""}`;
  }
  function figureHTML(d) {
    return `<figure class="mg-chart" contenteditable="false" data-chart="${esc(JSON.stringify(d))}" style="${figureStyle(d)}">${render(d)}</figure>`;
  }
  const fromData = (raw) => { const d = clean(raw); return d ? figureHTML(d) : null; };
  function savedObject(value) { try { return JSON.parse(value || "null"); } catch { return null; } }
  function nativeFigure(source, rawLayout) {
    if (source?.version !== 1 || source.data || !source.xml || !source.control) return null;
    const layout = savedObject(rawLayout) || source.originalLayout || {};
    const width = Math.max(1, Math.min(1000, Number(layout.width) || 100));
    const ratio = Math.max(.01, Math.min(100, Number(layout.ratio) || source.height/source.width || .6));
    const d = { width, ratio, rot:0, align:["left","right","center"].includes(layout.align) ? layout.align : "left", wrap:!!layout.wrap };
    if (familyName(layout.fontFamily)) d.fontFamily = familyName(layout.fontFamily);
    const hint = source.table ? "두 번 눌러 자료 편집" : "한글에서 차트 자료 편집";
    const reference = /<(?:\w+:)?default\b[^>]*>\s*<(?:\w+:)?pic\b[\s\S]*?\bbinaryItemIDRef="([^"]+)"/.exec(source.control)?.[1];
    const thumbnail = reference && source.dependencies?.find(d=>d.id===reference && /^image\/(?:png|jpeg|gif|bmp)$/.test(d.mediaType) && /^[A-Za-z0-9+/]+={0,2}$/.test(d.base64));
    const body = thumbnail ? '<img aria-hidden="true" alt="" src="data:'+thumbnail.mediaType+';base64,'+thumbnail.base64+'">' : '<span class="mg-native-caption"><strong>한글 차트</strong><span>'+hint+'</span></span>';
    return '<figure class="mg-chart mg-native-chart" contenteditable="false" aria-label="한글 차트. '+hint+'" data-hwp-chart-layout="'+esc(JSON.stringify(d))+'" style="'+figureStyle(d)+';aspect-ratio:1/'+ratio+'">'+body+'</figure>';
  }
  const isChart = (node) => !!(node && node.nodeType === 1 && node.matches("figure.mg-chart"));
  const dataOf = (fig) => (isChart(fig) ? clean(fig.getAttribute("data-chart")) : null);
  const layoutOf = fig => dataOf(fig) || (isChart(fig) ? savedObject(fig.dataset.hwpChartLayout) : null);
  const fontFamilyOf = fig => familyName(layoutOf(fig)?.fontFamily);
  function applyFontFamily(fig, family) {
    const d = layoutOf(fig);
    const fontFamily = familyName(family);
    if (!d || !fontFamily || d.fontFamily === fontFamily) return false;
    if (fig.classList.contains("mg-native-chart")) {
      fig.dataset.hwpChartLayout = JSON.stringify({...d, fontFamily});
      MG.toast("이 차트는 원본 미리보기를 표시합니다. 바꾼 글꼴은 저장한 파일을 한글에서 확인할 수 있어요.");
    } else {
      fig.dataset.chart = JSON.stringify({...d, fontFamily});
      fig.querySelector("svg").setAttribute("font-family", chartFont(fontFamily));
    }
    return true;
  }
  function resize(fig, original, width, height, availableWidth, lockRatio) {
    const percent = clamp(Math.round(width / availableWidth * 10000) / 100, 20, 100);
    const actualWidth = availableWidth * percent / 100;
    const ratio = lockRatio ? original.ratio : clamp(height / actualWidth, 0.35, 1.2);
    if (fig.classList.contains("mg-native-chart")) {
      const layout = { ...original, width:percent, ratio };
      fig.dataset.hwpChartLayout = JSON.stringify(layout);
      fig.style.cssText = figureStyle(layout) + ";aspect-ratio:1/" + ratio;
    } else paint(fig, { ...original, width: percent, ratio }, { anim: false });
  }
  function paint(fig, d, { anim = true } = {}) {
    fig.setAttribute("data-chart", JSON.stringify(d));
    fig.setAttribute("style", figureStyle(d));
    fig.contentEditable = "false";
    fig.innerHTML = render(d);
    if (anim) animate(fig);
  }
  function renderNode(fig) {
    const d = dataOf(fig);
    if (d) paint(fig, d, { anim: false });
    else if (fig.classList.contains("mg-native-chart") && fig.dataset.hwpChartSource) {
      const layout = layoutOf(fig);
      if (layout) fig.style.cssText = figureStyle(layout) + ";aspect-ratio:1/" + layout.ratio;
      return true;
    }
    return !!d;
  }
  // 자료를 바꾸고 되돌리기 단계 하나로 남긴다
  function change(fig, patch, { anim = true } = {}) {
    const d = layoutOf(fig);
    if (!d) return;
    MG.record();
    const updates = typeof patch === "function" ? patch(d) : patch;
    if (fig.classList.contains("mg-native-chart")) {
      fig.dataset.hwpChartLayout = JSON.stringify({ ...d, ...updates });
      renderNode(fig); MG.commit(); R()?.render(); requestAnimationFrame(() => OBJ()?.place?.()); return;
    }
    const next = clean({ ...d, ...updates });
    if (!next) return;
    if ("align" in updates || "wrap" in updates) { fig.dataset.asChar = "0"; delete fig.dataset.hwpPos; }
    paint(fig, next, { anim });
    MG.commit();
    R()?.render();
    requestAnimationFrame(() => OBJ()?.place?.());
  }

  // 효과: 막대는 바닥에서 솟고(스프링), 선은 왼쪽부터 그어지고, 점은 차례로 톡 나타난다
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function animate(root, { intro = false } = {}) {
    if (!root || reduced()) return;
    const svg = root.matches?.("svg") ? root : root.querySelector("svg");
    if (!svg) return;
    const vb = svg.viewBox.baseVal;
    const W = vb.width || 560, H = vb.height || 336;
    const spring = "cubic-bezier(0.34, 1.42, 0.64, 1)", ease = "cubic-bezier(0.22, 1, 0.36, 1)";
    const pos = (el, horiz) => { try { const b = el.getBBox(); return horiz ? (b.y + b.height / 2) / H : (b.x + b.width / 2) / W; } catch { return 0; } };
    svg.querySelectorAll(".mgc-bar").forEach((el) => {
      const h = el.classList.contains("h");
      el.animate([{ transform: h ? "scaleX(0)" : "scaleY(0)" }, { transform: h ? "scaleX(1)" : "scaleY(1)" }], { duration: 760, delay: 60 + pos(el, h) * 520, easing: spring, fill: "backwards" });
    });
    svg.querySelectorAll(".mgc-area").forEach((el, i) => el.animate([{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1)", opacity: 1 }], { duration: 820, delay: 80 + i * 90, easing: ease, fill: "backwards" }));
    svg.querySelectorAll(".mgc-line").forEach((el, i) => el.animate([{ strokeDasharray: "1px 1px", strokeDashoffset: "1px" }, { strokeDasharray: "1px 1px", strokeDashoffset: "0px" }], { duration: 1050, delay: 120 + i * 110, easing: "cubic-bezier(0.45, 0, 0.2, 1)", fill: "backwards" }));
    svg.querySelectorAll(".mgc-pt").forEach((el) => el.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 520, delay: 220 + pos(el, false) * 820, easing: spring, fill: "backwards" }));
    svg.querySelectorAll(".mgc-pie").forEach((el) => el.animate([{ transform: "rotate(-80deg) scale(0.55)", opacity: 0 }, { transform: "rotate(0deg) scale(1)", opacity: 1 }], { duration: 900, easing: spring, fill: "backwards" }));
    svg.querySelectorAll(".mgc-pie .mgc-slice").forEach((el, i) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, delay: 60 + i * 70, easing: "ease-out", fill: "backwards" }));
    svg.querySelectorAll(".mgc-fade").forEach((el) => el.animate([{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 480, delay: 420, easing: ease, fill: "backwards" }));
    if (intro && root.matches?.("figure")) root.animate([{ opacity: 0, transform: "translateY(10px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 460, easing: ease });
  }

  // ---------------------------------------------------------------- 고르기
  // 고르기·테두리·지울까요는 개체 공통(objects.js, MGObjects)이 맡는다. 없을 때만 여기서 고른 차트를 기억한다
  let sel = null;
  const OBJ = () => window.MGObjects;
  function selected() {
    if (OBJ()) { const o = OBJ().selected; return o && o.matches?.("figure.mg-chart") && editor.contains(o) ? o : null; }
    if (sel && editor.contains(sel)) return sel;
    sel = null;
    return null;
  }
  function select(fig) {
    if (OBJ()) { if (fig) OBJ().select(fig); else if (selected()) OBJ().clear(); }
    else { sel = fig || null; R()?.refreshContext(); }
  }
  const current = () => { const f = selected(); if (!f) MG.toast("차트를 먼저 눌러 고르세요.", "warn"); return f; };
  editor.addEventListener("pointerdown", (e) => {
    if (OBJ()) return;
    const f = e.target.closest?.("figure.mg-chart");
    if (f && editor.contains(f)) { if (sel !== f) select(f); }
    else if (sel) select(null);
  }, true);
  editor.addEventListener("dblclick", (e) => { const f = e.target.closest?.("figure.mg-chart"); if (f && editor.contains(f)) { e.preventDefault(); select(f); editData(f); } });
  document.addEventListener("keydown", (e) => {
    const f = selected();
    if (!f || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input,textarea,select,dialog")) return;
    if (e.key === "Enter") { e.preventDefault(); editData(f); return; }
    if (!OBJ() && (e.key.length === 1 || /^(Arrow|Home|End|Page|Tab)/.test(e.key))) select(null);
  });

  // 넣을 자리: 커서가 있는 문단(빈 문단이면 그 자리, 아니면 그 아래). 표 안이면 표 아래
  function placeFigure(fig, after = null) {
    const r = MG.activeRange() || ui.lastRange;
    let top = after;
    let empty = false;
    if (!top && r && editor.contains(r.startContainer)) {
      top = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      while (top && top.parentElement !== editor) top = top.parentElement;
      empty = !!top && top.tagName === "P" && !top.textContent.trim() && !top.querySelector("img,figure");
    }
    if (top && empty) top.before(fig);
    else if (top && editor.contains(top)) top.after(fig);
    else editor.append(fig);
    let next = fig.nextElementSibling;
    if (!next || next.tagName !== "P" || next.textContent.trim()) { next = document.createElement("p"); next.innerHTML = "<br>"; fig.after(next); }
    const c = document.createRange();
    c.selectNodeContents(next); c.collapse(true);
    MG.selectRange(c);
  }
  function insertChart(d, { after = null, replace = null } = {}) {
    MG.record();
    const fig = document.createElement("figure");
    fig.className = "mg-chart";
    paint(fig, d, { anim: false });
    if (replace && editor.contains(replace)) { replace.replaceWith(fig); let next = fig.nextElementSibling; if (!next || next.tagName !== "P") { next = document.createElement("p"); next.innerHTML = "<br>"; fig.after(next); } }
    else placeFigure(fig, after);
    MG.commit();
    fig.scrollIntoView({ block: "nearest", behavior: "smooth" });
    animate(fig, { intro: true });
    select(fig);
    return fig;
  }

  // ---------------------------------------------------------------- 표 ↔ 차트
  function caretTable() {
    const r = MG.activeRange() || ui.lastRange;
    const el = r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement);
    const t = el?.closest?.("table");
    return t && editor.contains(t) && !t.closest(".mg-ai-draft") ? t : null;
  }
  // 표의 첫 줄이 글이면 계열 이름, 첫 칸이 글이면 항목 이름으로 본다
  function matrixToData(m) {
    m = m.map((row) => row.map((c) => String(c ?? "").trim())).filter((row) => row.some((c) => c));
    if (!m.length) return null;
    const width = Math.max(...m.map((r) => r.length));
    m = m.map((r) => [...r, ...new Array(width - r.length).fill("")]);
    // 값 칸: 수(쉼표·소수·부호)에 흔한 단위가 붙은 것. ‘2025년’·‘3월’ 같은 것은 이름으로 본다
    const isValue = (c) => /^\s*[-+−]?(\d[\d,]*)?\.?\d+\s*(원|%|개|명|건|점|회|kg|g|m|km|시간|분|초|배|달러|\$)?\s*$/.test(c);
    const years = m[0].slice(1).filter((c) => c).every((c) => /^(19|20)\d{2}(년)?$/.test(c.trim()));
    const headRow = m.length > 1 && width > 1 && (m[0].slice(1).some((c) => c && !isValue(c)) || !m[0][0] || (years && !isValue(m[0][0])));
    const body = headRow ? m.slice(1) : m;
    const catCol = width > 1 && body.some((r) => r[0] && !isValue(r[0]));
    const first = catCol ? 1 : 0;
    const cols = [];
    for (let c = first; c < width; c++) if (body.some((r) => isValue(r[c]))) cols.push(c);
    if (!cols.length || !body.length) return null;
    return {
      categories: body.map((r, i) => (catCol ? r[0] : String(i + 1))).slice(0, 60),
      series: cols.slice(0, 12).map((c, k) => ({ name: headRow ? m[0][c] || `계열 ${k + 1}` : `계열 ${k + 1}`, values: body.slice(0, 60).map((r) => { const v = numOf(r[c]); return Number.isFinite(v) ? v : null; }) })),
    };
  }
  function tableData(t) {
    const rows = [...t.rows].map((tr) => [...tr.cells].map((c) => c.innerText.replace(/\s+/g, " ").trim()));
    return matrixToData(rows);
  }
  function fromTable() {
    const t = caretTable();
    if (!t) { MG.toast("숫자가 든 표 안에 커서를 두세요.", "warn"); return; }
    const got = tableData(t);
    if (!got) { MG.toast("이 표에서 숫자 칸을 찾지 못했어요.", "warn"); return; }
    const d = clean({ ...got, type: "column" });
    editor_({ d, title: "표를 차트로", ok: "차트 넣기", lead: "표의 숫자로 그렸어요. 고칠 곳이 있으면 고친 뒤 넣으세요.", onApply: (nd) => insertChart(nd, { after: t }) });
  }

  // ---------------------------------------------------------------- 종류 고르기
  const GLYPH = {
    column: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6.5" rx="1"/><rect x="10.5" y="6.5" width="3" height="11" rx="1"/><rect x="15.5" y="9" width="3" height="8.5" rx="1"/>',
    "column-stacked": '<path d="M4 20h16"/><rect x="5.5" y="9" width="3.5" height="8.5" rx="1"/><path d="M5.5 13.5h3.5"/><rect x="10.3" y="5.5" width="3.5" height="12" rx="1"/><path d="M10.3 11h3.5"/><rect x="15.1" y="8" width="3.5" height="9.5" rx="1"/><path d="M15.1 13h3.5"/>',
    bar: '<path d="M4 4v16"/><rect x="6.5" y="5.5" width="9" height="3" rx="1"/><rect x="6.5" y="10.5" width="13" height="3" rx="1"/><rect x="6.5" y="15.5" width="6.5" height="3" rx="1"/>',
    "bar-stacked": '<path d="M4 4v16"/><rect x="6.5" y="5.5" width="10" height="3.3" rx="1"/><path d="M11 5.5v3.3"/><rect x="6.5" y="10.4" width="13" height="3.3" rx="1"/><path d="M13 10.4v3.3"/><rect x="6.5" y="15.3" width="7.5" height="3.3" rx="1"/><path d="M10 15.3v3.3"/>',
    line: '<path d="M4 20h16"/><path d="m5 15.5 4.2-4.8 4 3 5.8-7.2"/>',
    area: '<path d="M4 20h16"/><path d="M5 17.5V15l4.2-4.3 4 2.8L19 7.5v10z" fill="currentColor" fill-opacity=".22" stroke="none"/><path d="m5 15 4.2-4.3 4 2.8L19 7.5"/>',
    pie: '<path d="M11 4.6a7.6 7.6 0 1 0 8.4 8.4H11z"/><path d="M13.5 2.8a7.6 7.6 0 0 1 7.7 7.7h-7.7z"/>',
    donut: '<circle cx="12" cy="12" r="7.6"/><circle cx="12" cy="12" r="3.4"/><path d="M12 4.4v4.2M19.6 12h-4.2"/>',
    scatter: '<path d="M4 4v16h16"/><circle cx="8.5" cy="15" r="1.2"/><circle cx="11.5" cy="11" r="1.2"/><circle cx="14.6" cy="13.4" r="1.2"/><circle cx="17.6" cy="7.6" r="1.2"/><circle cx="9.4" cy="9.2" r="1.2"/>',
  };
  const glyph = (k, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[k] || GLYPH.column}</svg>`;
  const withType = (d, key) => { const t = TYPES.find((x) => x.key === key) || TYPES[0]; return { ...d, type: t.type, stacked: t.stacked || (t.type === "area" && d.type === "area" && d.stacked) }; };

  function gallery() {
    const t = caretTable();
    const fromT = t ? tableData(t) : null;
    const base = clean({ ...(fromT || SAMPLE()), ratio: 0.62 });
    MG.openSheet({
      wide: true, cls: "mgc-gallery-sheet",
      html: `<div class="sheet-body mgc-body"><div class="mgc-top"><div class="sheet-glyph">${icon("chart")}</div><div><h2>차트 넣기</h2><p class="lead">종류를 고르면 자료를 넣는 창이 열려요. 엑셀이나 한글 표를 그대로 붙여 넣을 수도 있어요.</p></div></div>
        ${fromT ? `<label class="mgc-from"><input type="checkbox" id="mgc-from" checked><span class="mgc-from-ic">${icon("table")}</span><span><strong>커서가 있는 표의 숫자로 그리기</strong><small>${fromT.categories.length}개 항목 · ${fromT.series.length}개 계열</small></span></label>` : ""}
        <div class="mgc-gallery">${TYPES.map((x, i) => `<button type="button" class="mgc-card" data-type="${x.key}" style="--d:${i * 28}ms"><span class="mgc-thumb">${render(withType(base, x.key), { w: 240, thumb: true })}</span><span class="mgc-card-label">${glyph(x.key)}${x.label}</span></button>`).join("")}</div>
        <button type="button" class="mgc-ai-link" data-ai>${icon("sparkles")}<span><strong>AI로 자료 만들기</strong><small>본문이나 고른 글의 수치를 AI가 찾아 알맞은 차트로 그려요.</small></span>${icon("chevronRight")}</button></div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button></div>`,
      onOpen: (f) => {
        f.querySelectorAll(".mgc-thumb svg").forEach((s) => animate(s));
        f.querySelector("[data-ai]").onclick = () => { MG.closeSheet().then(() => ai()); };
        f.querySelector(".mgc-gallery").onclick = (e) => {
          const b = e.target.closest("[data-type]");
          if (!b) return;
          const useTable = fromT && f.querySelector("#mgc-from")?.checked;
          const d = clean(withType({ ...(useTable ? fromT : SAMPLE()) }, b.dataset.type));
          editor_({ d, title: "차트 자료", ok: "차트 넣기", onApply: (nd) => insertChart(nd, { after: useTable ? t : null }) });
        };
      },
    });
  }

  // ---------------------------------------------------------------- 자료 편집 창(표 + 바로 보기)
  let paintTimer = 0;
  function editor_({ d: init, title = "차트 자료", ok = "적용", lead = "칸을 눌러 고치거나, 엑셀·한글 표를 복사해 붙여 넣으세요. 오른쪽에 바로 보여요.", onApply }) {
    const d = JSON.parse(JSON.stringify(init));
    const colorOf = (k) => d.series[k].color || PALETTES[d.palette].colors[k % PALETTES[d.palette].colors.length];
    MG.openSheet({
      wide: true, cls: "mgc-sheet",
      html: `<div class="sheet-body mgc-body">
          <div class="mgc-top"><div class="sheet-glyph">${icon("chart")}</div><div><h2>${esc(title)}</h2><p class="lead">${lead}</p></div></div>
          <div class="mgc-ed">
            <section class="mgc-data">
              <div class="mgc-grid-wrap" id="mgc-grid"></div>
              <div class="mgc-grid-tools">
                <button type="button" class="chip" data-g="row">${icon("plus")}항목</button><button type="button" class="chip" data-g="col">${icon("plus")}계열</button>
                <button type="button" class="chip" data-g="swap">${icon("swap")}행·열 바꾸기</button><span class="grow"></span><span class="mgc-hint">Enter 아래 칸 · Tab 옆 칸</span>
              </div>
              <div class="mgc-opts">
                <label class="field"><span>차트 제목</span><input class="input" id="mgc-title" maxlength="120" placeholder="없어도 돼요" value="${esc(d.title)}"></label>
                <div class="mgc-two" id="mgc-axes"><label class="field"><span>항목 축 제목</span><input class="input" id="mgc-xt" maxlength="60" placeholder="예: 분기" value="${esc(d.xTitle)}"></label><label class="field"><span>값 축 제목</span><input class="input" id="mgc-yt" maxlength="60" placeholder="예: 매출(만 원)" value="${esc(d.yTitle)}"></label></div>
              </div>
            </section>
            <section class="mgc-side">
              <div class="mgc-types" id="mgc-types" role="radiogroup" aria-label="차트 종류">${TYPES.map((x) => `<button type="button" data-type="${x.key}" title="${x.label}" aria-label="${x.label}">${glyph(x.key)}</button>`).join("")}</div>
              <div class="mgc-preview" id="mgc-preview"></div>
              <p class="mgc-note" id="mgc-note" hidden></p>
              <div class="mgc-opts">
                <div class="field"><span>범례</span><div class="seg-mini grow" id="mgc-legend">${LEGENDS.map(([k, l]) => `<button type="button" data-v="${k}">${l}</button>`).join("")}</div></div>
                <div class="field"><span>색 조합</span><div class="mgc-pals" id="mgc-pals">${Object.entries(PALETTES).map(([k, p]) => `<button type="button" class="mgc-pal" data-pal="${k}" title="${p.label}"><span class="dots">${p.colors.slice(0, 5).map((c) => `<i style="background:${c}"></i>`).join("")}</span><small>${p.label}</small></button>`).join("")}</div></div>
                <div class="chips-row mgc-flags"><label class="tchip"><input type="checkbox" id="mgc-labels"${d.labels ? " checked" : ""}><span>값 표시</span></label><label class="tchip" id="mgc-stack-chip"><input type="checkbox" id="mgc-stacked"${d.stacked ? " checked" : ""}><span>누적</span></label></div>
              </div>
            </section>
          </div>
        </div>
        <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${esc(ok)}</button></div>`,
      onOpen: (f) => {
        const grid = f.querySelector("#mgc-grid"), prev = f.querySelector("#mgc-preview");
        const drawGrid = (focus = null) => {
          grid.innerHTML = `<table class="mgc-grid"><thead><tr><th class="corner"><input class="mgc-cell corner" data-r="-1" data-c="0" readonly placeholder="항목" title="여기에 표 전체를 붙여 넣을 수 있어요"></th>${d.series.map((s, k) => `<th><div class="mgc-h"><label class="mgc-dot" style="--c:${colorOf(k)}" title="계열 색"><input type="color" data-color="${k}" value="${colorOf(k)}"></label><input class="mgc-cell head" data-r="-1" data-c="${k + 1}" value="${esc(s.name)}" maxlength="40" aria-label="계열 이름"><button type="button" class="mgc-x" data-delcol="${k}" title="이 계열 지우기"${d.series.length < 2 ? " disabled" : ""}>${icon("close")}</button></div></th>`).join("")}<th class="mgc-rowx"><button type="button" class="mgc-plus" data-g="col" title="계열 더하기">${icon("plus")}</button></th></tr></thead>
            <tbody>${d.categories.map((c, i) => `<tr><th><input class="mgc-cell cat" data-r="${i}" data-c="0" value="${esc(c)}" maxlength="40" aria-label="항목 이름"></th>${d.series.map((s, k) => `<td><input class="mgc-cell num" data-r="${i}" data-c="${k + 1}" inputmode="decimal" value="${s.values[i] ?? ""}" aria-label="${esc(c)} ${esc(s.name)}"></td>`).join("")}<td class="mgc-rowx"><button type="button" class="mgc-x" data-delrow="${i}" title="이 항목 지우기"${d.categories.length < 2 ? " disabled" : ""}>${icon("close")}</button></td></tr>`).join("")}</tbody></table>`;
          if (focus) grid.querySelector(`[data-r="${focus[0]}"][data-c="${focus[1]}"]`)?.focus();
        };
        const pickers = () => {
          const key = keyOf(d);
          f.querySelectorAll("#mgc-types [data-type]").forEach((b) => b.setAttribute("aria-checked", b.dataset.type === key || (b.dataset.type === "area" && d.type === "area")));
          f.querySelectorAll("#mgc-legend [data-v]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === d.legend));
          f.querySelectorAll("#mgc-pals [data-pal]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.pal === d.palette));
          f.querySelector("#mgc-axes").hidden = isPie(d.type);
          f.querySelector("#mgc-stack-chip").hidden = !canStack(d.type);
          f.querySelector("#mgc-stacked").checked = d.stacked;
          const note = f.querySelector("#mgc-note");
          note.hidden = !(isPie(d.type) && d.series.length > 1);
          note.textContent = "원형·도넛은 첫 계열만 그려요.";
        };
        const show = (anim = false) => {
          const c = clean(d);
          prev.innerHTML = c ? render(c) : `<div class="mgc-empty">${icon("chart")}<span>항목과 숫자를 넣어 주세요</span></div>`;
          if (anim) animate(prev);
        };
        const later = () => { clearTimeout(paintTimer); paintTimer = setTimeout(() => show(false), 90); };
        drawGrid(); pickers(); show(true);
        f._mgcData = () => d;

        grid.addEventListener("input", (e) => {
          const el = e.target;
          if (el.dataset.color != null) { d.series[Number(el.dataset.color)].color = el.value.toLowerCase(); el.parentElement.style.setProperty("--c", el.value); later(); return; }
          const r = Number(el.dataset.r), c = Number(el.dataset.c);
          if (!Number.isFinite(r)) return;
          if (r < 0 && c > 0) d.series[c - 1].name = el.value;
          else if (c === 0 && r >= 0) d.categories[r] = el.value;
          else if (r >= 0) { const v = numOf(el.value); d.series[c - 1].values[r] = Number.isFinite(v) ? v : null; el.classList.toggle("bad", el.value.trim() !== "" && !Number.isFinite(v)); }
          later();
        });
        grid.addEventListener("keydown", (e) => {
          const el = e.target;
          if (!el.classList?.contains("mgc-cell")) return;
          const r = Number(el.dataset.r), c = Number(el.dataset.c);
          const go = (rr, cc) => { const t = grid.querySelector(`[data-r="${rr}"][data-c="${cc}"]`); if (t) { t.focus(); t.select?.(); return true; } return false; };
          if (e.key === "Enter" && !e.ctrlKey) {
            e.preventDefault();
            if (!go(r + 1, c) && r >= 0 && d.categories.length < 60) { addRow(); drawGrid([r + 1, c]); show(); }
          } else if (e.key === "ArrowDown") { if (go(r + 1, c)) e.preventDefault(); }
          else if (e.key === "ArrowUp") { if (go(r - 1, c)) e.preventDefault(); }
        });
        // 엑셀·한글 표 붙여 넣기: 고른 칸부터 채우고 모자라면 줄·계열을 늘린다(맨 위 왼쪽 칸이면 표 전체로)
        grid.addEventListener("paste", (e) => {
          const el = e.target;
          if (!el.classList?.contains("mgc-cell")) return;
          const text = e.clipboardData?.getData("text/plain") || "";
          if (!/[\t\n]/.test(text.trim())) return;
          e.preventDefault();
          const m = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t"));
          const r0 = Number(el.dataset.r), c0 = Number(el.dataset.c);
          if (r0 <= 0 && c0 === 0) {
            const got = matrixToData(m);
            if (!got) { MG.toast("붙여 넣은 표에서 숫자를 찾지 못했어요.", "warn"); return; }
            d.categories = got.categories; d.series = got.series.map((s) => ({ ...s, color: null }));
          } else {
            m.forEach((row, i) => row.forEach((cell, j) => {
              const r = r0 + i, c = c0 + j;
              if (c > 12) return;
              while (r >= 0 && r >= d.categories.length && d.categories.length < 60) addRow(false);
              while (c >= 1 && c > d.series.length && d.series.length < 12) addCol(false);
              if (r >= d.categories.length || c > d.series.length) return;
              if (r < 0 && c > 0) d.series[c - 1].name = cell.trim();
              else if (c === 0 && r >= 0) d.categories[r] = cell.trim();
              else if (r >= 0) { const v = numOf(cell); d.series[c - 1].values[r] = Number.isFinite(v) ? v : null; }
            }));
          }
          drawGrid([r0, c0]); show(true);
          MG.toast("붙여 넣었어요.");
        });
        const addRow = (draw = true) => { d.categories.push(`항목 ${d.categories.length + 1}`); d.series.forEach((s) => s.values.push(null)); if (draw) drawGrid([d.categories.length - 1, 0]); };
        const addCol = (draw = true) => { d.series.push({ name: `계열 ${d.series.length + 1}`, values: d.categories.map(() => null), color: null }); if (draw) drawGrid([-1, d.series.length]); };
        f.addEventListener("click", (e) => {
          const g = e.target.closest("[data-g]"), dr = e.target.closest("[data-delrow]"), dc = e.target.closest("[data-delcol]");
          if (g?.dataset.g === "row") { if (d.categories.length >= 60) return MG.toast("항목은 60개까지 넣을 수 있어요.", "warn"); addRow(); show(); }
          else if (g?.dataset.g === "col") { if (d.series.length >= 12) return MG.toast("계열은 12개까지 넣을 수 있어요.", "warn"); addCol(); show(); pickers(); }
          else if (g?.dataset.g === "swap") {
            const cats = d.series.map((s) => s.name), ser = d.categories.map((c, i) => ({ name: c, values: d.series.map((s) => s.values[i]), color: null }));
            if (ser.length > 12) return MG.toast("항목이 12개를 넘으면 바꿀 수 없어요.", "warn");
            d.categories = cats; d.series = ser; drawGrid(); show(true); pickers();
          } else if (dr) { d.categories.splice(Number(dr.dataset.delrow), 1); d.series.forEach((s) => s.values.splice(Number(dr.dataset.delrow), 1)); drawGrid(); show(); }
          else if (dc) { d.series.splice(Number(dc.dataset.delcol), 1); drawGrid(); show(); pickers(); }
          const tb = e.target.closest("#mgc-types [data-type]");
          if (tb) { Object.assign(d, withType(d, tb.dataset.type)); pickers(); show(true); }
          const lb = e.target.closest("#mgc-legend [data-v]");
          if (lb) { d.legend = lb.dataset.v; pickers(); show(); }
          const pb = e.target.closest("#mgc-pals [data-pal]");
          if (pb) { d.palette = pb.dataset.pal; d.series.forEach((s) => (s.color = null)); drawGrid(); pickers(); show(true); }
        });
        f.querySelector("#mgc-title").addEventListener("input", (e) => { d.title = e.target.value; later(); });
        f.querySelector("#mgc-xt").addEventListener("input", (e) => { d.xTitle = e.target.value; later(); });
        f.querySelector("#mgc-yt").addEventListener("input", (e) => { d.yTitle = e.target.value; later(); });
        f.querySelector("#mgc-labels").addEventListener("change", (e) => { d.labels = e.target.checked; show(); });
        f.querySelector("#mgc-stacked").addEventListener("change", (e) => { d.stacked = e.target.checked; show(true); });
        f.querySelectorAll(".mgc-opts input.input").forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); }));
        setTimeout(() => grid.querySelector(".mgc-cell.num")?.focus(), 60);
      },
      onSubmit: () => {
        const c = clean(d);
        if (!c) throw new Error("항목과 계열이 하나 이상 있어야 해요.");
        if (!c.series.some((s) => s.values.some((v) => v != null))) throw new Error("숫자를 하나 이상 넣어 주세요.");
        onApply(c);
      },
    });
  }
  function editData(fig) {
    const f = fig || current();
    if (f?.classList.contains("mg-native-chart")) {
      const source = savedObject(f.dataset.hwpChartSource);
      const table = savedObject(f.dataset.hwpChartTable) || source?.table;
      if (!table) { MG.toast("이 차트의 자료는 한글에서 편집할 수 있어요."); return; }
      const head = table.series.map((s,i)=>'<th><input class="mgc-cell head" aria-label="계열 이름" name="s'+i+'" value="'+esc(s.name)+'" required maxlength="40"></th>').join("");
      const rows = table.categories.map((cat,r)=>'<tr><th><input class="mgc-cell cat" aria-label="항목 이름" name="c'+r+'" value="'+esc(cat)+'" maxlength="40"></th>'+table.series.map((s,i)=>'<td><input class="mgc-cell num" type="number" step="any" aria-label="'+esc(cat+" "+s.name)+'" name="n'+i+'_'+r+'" value="'+esc(s.values[r] ?? "")+'"></td>').join("")+'</tr>').join("");
      MG.simpleSheet({glyph:"chart",title:"차트 자료",body:'<div class="mgc-grid-wrap"><table class="mgc-grid"><thead><tr><th>항목</th>'+head+'</tr></thead><tbody>'+rows+'</tbody></table></div>',ok:"적용",onSubmit: fields => {
        const categories=table.categories.map((_,r)=>String(fields.get("c"+r)));
        const series=table.series.map((s,i)=>({...s,name:String(fields.get("s"+i)),values:categories.map((_,r)=>{const value=fields.get("n"+i+"_"+r); return value === "" ? null : Number(value);})}));
        MG.record(); f.dataset.hwpChartTable=JSON.stringify({categories,series}); MG.commit(); select(f);
      }});
      return;
    }
    const d = dataOf(f);
    if (!d) return;
    editor_({ d, onApply: (nd) => { MG.record(); paint(f, nd); MG.commit(); select(f); R()?.render(); requestAnimationFrame(() => OBJ()?.place?.()); MG.toast("차트를 고쳤어요."); } });
  }
  function insert() { gallery(); }

  // ---------------------------------------------------------------- 차트 탭에서 쓰는 메뉴
  function typeMenu(anchor) {
    const f = current(); if (!f) return;
    const d = dataOf(f);
    MG.showMenu(anchor, [{ html: `<div class="pm-title">차트 종류</div><div class="mgc-typepop">${TYPES.map((x) => `<button type="button" class="mgc-tcard" data-type="${x.key}" aria-pressed="${keyOf(d) === x.key}"><span class="mgc-thumb">${render(withType({ ...d, ratio: 0.62 }, x.key), { w: 160, thumb: true })}</span><small>${x.label}</small></button>`).join("")}</div>` }], { className: "mgc-pop" });
    $("popover").querySelectorAll("[data-type]").forEach((b) => (b.onclick = () => { MG.hidePopover(); change(f, (cur) => withType(cur, b.dataset.type)); }));
  }
  function legendMenu(anchor) {
    const f = current(); if (!f) return;
    const d = dataOf(f);
    MG.showMenu(anchor, LEGENDS.map(([k, l]) => ({ label: k === "none" ? "범례 없음" : `${l}에 범례`, checked: d.legend === k, run: () => change(f, { legend: k }, { anim: false }) })), { title: "범례" });
  }
  function paletteMenu(anchor) {
    const f = current(); if (!f) return;
    const d = dataOf(f);
    MG.showMenu(anchor, [{ html: `<div class="pm-title">색 조합</div><div class="mgc-palpop">${Object.entries(PALETTES).map(([k, p]) => `<button type="button" class="mgc-pal" data-pal="${k}" aria-pressed="${d.palette === k}"><span class="dots">${p.colors.slice(0, 6).map((c) => `<i style="background:${c}"></i>`).join("")}</span><small>${p.label}</small></button>`).join("")}</div>` }], { className: "mgc-pop" });
    $("popover").querySelectorAll("[data-pal]").forEach((b) => (b.onclick = () => { MG.hidePopover(); change(f, (cur) => ({ palette: b.dataset.pal, series: cur.series.map((s) => ({ ...s, color: null })) })); }));
  }
  function sizeMenu(anchor) {
    const f = current(); if (!f) return;
    const d = layoutOf(f);
    MG.showMenu(anchor, [40, 50, 60, 70, 80, 100].map((w) => ({ label: w === 100 ? "글 폭에 꽉 차게 (100%)" : `글 폭의 ${w}%`, checked: d.width === w, run: () => change(f, { width: w }, { anim: false }) })), { title: "차트 크기" });
  }
  function ratioMenu(anchor) {
    const f = current(); if (!f) return;
    const d = layoutOf(f);
    MG.showMenu(anchor, [[0.45, "납작하게"], [0.6, "보통"], [0.75, "높게"], [1, "정사각"]].map(([v, l]) => ({ label: l, checked: Math.abs(d.ratio - v) < 0.01, run: () => change(f, { ratio: v }) })), { title: "차트 높이" });
  }
  function titleDialog() {
    const f = current(); if (!f) return;
    const d = dataOf(f);
    MG.simpleSheet({
      glyph: "textSize", title: "제목과 축 제목", lead: "비워 두면 그리지 않아요.",
      body: `<label class="field"><span>차트 제목</span><input class="input" name="t" maxlength="120" value="${esc(d.title)}" autofocus></label>${isPie(d.type) ? "" : `<div class="mgc-two"><label class="field"><span>항목 축</span><input class="input" name="x" maxlength="60" value="${esc(d.xTitle)}"></label><label class="field"><span>값 축</span><input class="input" name="y" maxlength="60" value="${esc(d.yTitle)}"></label></div>`}`,
      ok: "적용",
      onSubmit: (fd) => change(f, { title: String(fd.get("t") || "").trim(), ...(isPie(d.type) ? {} : { xTitle: String(fd.get("x") || "").trim(), yTitle: String(fd.get("y") || "").trim() }) }, { anim: false }),
    });
  }
  async function copyImage() {
    const f = current(); if (!f) return;
    try {
      const url = await toPng(f);
      const blob = await (await fetch(url)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      MG.toast("차트를 그림으로 복사했어요. 다른 프로그램에 붙여 넣을 수 있어요.");
    } catch { MG.toast("그림으로 복사하지 못했어요.", "warn"); }
  }
  function remove() {
    const f = current(); if (!f) return;
    if (OBJ()?.confirmRemove) return OBJ().confirmRemove([f]);
    MG.simpleSheet({
      glyph: "trash", title: "차트를 지울까요?", lead: "지운 뒤에도 Ctrl+Z로 되살릴 수 있어요.", ok: "지우기", danger: true,
      onSubmit: () => { MG.record(); f.remove(); select(null); MG.commit(); MG.toast("차트를 지웠어요."); },
    });
  }

  // SVG images have no access to the editor's imported or bundled web fonts.
  // Draw custom-font labels with the document canvas when making the HWPX preview.
  async function toPng(node, scale = 2) {
    const fig = node?.closest ? node.closest("figure.mg-chart") || node : node;
    const d = dataOf(fig);
    if (!d) return null;
    const w = baseW(d), h = Math.round(w * d.ratio);
    const svg = new DOMParser().parseFromString(render(d, { w }), "image/svg+xml").documentElement;
    svg.removeAttribute("style");
    const labels = d.fontFamily ? Array.from(svg.querySelectorAll("text")) : [];
    for (const label of labels) label.remove();
    if (!d.fontFamily) svg.setAttribute("font-family", "'AppleSDGothicNeoM00','Apple SD Gothic Neo','Malgun Gothic',sans-serif");
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = w * scale; c.height = h * scale;
    const g = c.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    if (labels.length) await document.fonts.ready;
    g.scale(scale, scale);
    for (const label of labels) {
      g.save();
      const transform = label.transform.baseVal.consolidate()?.matrix;
      if (transform) g.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
      g.font = `${label.getAttribute("font-weight") || "normal"} ${label.getAttribute("font-size")}px ${chartFont(d.fontFamily)}`;
      g.fillStyle = label.getAttribute("fill");
      const anchor = label.getAttribute("text-anchor");
      g.textAlign = anchor === "middle" ? "center" : anchor;
      g.fillText(label.textContent, Number(label.getAttribute("x")), Number(label.getAttribute("y")));
      g.restore();
    }
    return c.toDataURL("image/png");
  }

  // ---------------------------------------------------------------- AI로 자료 만들기
  const AI_ASK = "아래 글이나 요청을 차트로 그릴 차트 자료(JSON)를 만들어 주세요. JSON 객체 하나만 내요(설명이나 코드 블록 표시 없이): {\"type\":\"column\",\"stacked\":false,\"title\":\"제목\",\"categories\":[\"항목1\",\"항목2\"],\"series\":[{\"name\":\"계열 이름\",\"values\":[10,20]}],\"xTitle\":\"\",\"yTitle\":\"단위\"}. type은 column(항목 비교)·bar(이름이 긴 항목 비교)·line(시간에 따른 변화)·area·pie(비율)·donut·scatter 가운데 하나예요. 수치는 글에 나온 것을 그대로 쓰고, 글에 수치가 없을 때만 요청에 맞는 예시 수치를 쓰되 제목 끝에 ‘(예시)’를 붙여요. values의 개수는 categories의 개수와 같아야 하고, 수에는 단위나 쉼표를 붙이지 않아요.";
  function parseAI(text) {
    const s = String(text || "").replace(/```[a-z]*\n?/gi, "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return clean(JSON.parse(s.slice(a, b + 1))); } catch { return null; }
  }
  function askAI(preset) {
    return new Promise((resolve) => {
      const picked = ui.lastRange && !ui.lastRange.collapsed && editor.contains(ui.lastRange.startContainer);
      MG.openSheet({
        html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph ai">${icon("chart")}</div><h2>AI로 차트 만들기</h2><p class="lead">${picked ? "고른 글의 수치로 차트를 그려요." : caretTable() ? "커서가 있는 표와 본문을 바탕으로 그려요." : "문서 내용을 바탕으로 그려요. 고른 글이 있으면 그 글만 써요."} 그린 차트는 먼저 문서 안에서 보여 드려요.</p></div>
          <label class="field"><span>요청</span><textarea class="textarea" name="q" rows="3" autofocus placeholder="예: 본문에 나온 연도별 수치를 꺾은선으로">${esc(preset || "")}</textarea></label>
          <div class="chips-row">${["본문 수치를 막대 차트로", "연도별 변화를 꺾은선으로", "비율을 원형 차트로", "항목별 비교 차트"].map((c) => `<button type="button" class="chip" data-q="${esc(c)}">${esc(c)}</button>`).join("")}</div></div>
          <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">${icon("sparkles")} 만들기</button></div>`,
        onOpen: (f) => f.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => { f.elements.q.value = b.dataset.q; f.elements.q.focus(); })),
        onCancel: () => resolve(null),
        onSubmit: (fd) => { const q = String(fd.get("q")).trim(); if (!q) throw new Error("무엇을 그릴지 적어 주세요."); resolve(q); },
      });
    });
  }
  function aiContext() {
    const r = ui.lastRange && !ui.lastRange.collapsed && editor.contains(ui.lastRange.startContainer) ? ui.lastRange : null;
    if (r) return { text: r.toString().trim(), scope: "selection" };
    const t = caretTable();
    const c = editor.cloneNode(true);
    c.querySelectorAll(".mg-ai-draft, .mg-ai-imgwait, figure.mg-chart").forEach((n) => n.remove());
    const all = c.innerText || c.textContent || "";
    return { text: (t ? `[표]\n${[...t.rows].map((tr) => [...tr.cells].map((x) => x.innerText.trim()).join("\t")).join("\n")}\n\n[본문]\n` : "") + all.trim(), scope: "document" };
  }
  async function ai(preset = null) {
    if (!MG.ai.status?.ready) await MG.loadAIStatus();
    if (!MG.ai.status?.ready) { MG.openAISetup(); return; }
    MG.rememberRange();
    const ctx = aiContext();
    const q = preset || (await askAI());
    if (!q) return;
    const who = MG.ai.status?.current ? { id: MG.ai.status.current.id, label: MG.ai.status.current.label } : { id: "anthropic", label: "AI" };
    const box = document.createElement("div");
    box.className = "mg-ai-draft live mgc-ai";
    box.contentEditable = "false";
    box.innerHTML = `<div class="d-head"><span class="d-mark">${MG.brand(who.id)}</span><span class="d-title">차트 만들어 넣기</span><span class="d-state">${esc(who.label)}가 자료를 정리하는 중</span><span class="thinking"><i></i><i></i><i></i></span></div><div class="d-body"><div class="mgc-skel"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="mgc-ai-count"></div></div><div class="d-foot" hidden><button type="button" class="chip primary" data-d="accept">${icon("check")}넣기</button><button type="button" class="chip" data-d="edit">${icon("table")}자료 고치기</button><button type="button" class="chip" data-d="retry">${icon("refresh")}다시</button><button type="button" class="chip" data-d="discard">${icon("close")}버리기</button></div>`;
    const r = MG.activeRange() || ui.lastRange;
    let top = r && editor.contains(r.startContainer) ? (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement) : null;
    while (top && top.parentElement !== editor) top = top.parentElement;
    if (top) top.after(box); else editor.append(box);
    box.scrollIntoView({ block: "center", behavior: "smooth" });
    const body = box.querySelector(".d-body"), count = box.querySelector(".mgc-ai-count");
    let got = 0;
    const id = `c${Date.now().toString(36)}`;
    const res = await host.ai.ask(id, { action: "chat", prompt: `${AI_ASK}\n\n요청: ${q}`, context: ctx.text.slice(0, 12000), scope: ctx.scope, title: MG.doc.title, history: [] }, (piece) => { got += piece.length; count.textContent = `자료 ${got.toLocaleString("ko-KR")}자 받는 중`; });
    box.classList.remove("live");
    box.querySelector(".thinking")?.remove();
    const foot = box.querySelector(".d-foot");
    const d = res.ok ? parseAI(res.text) : null;
    if (!d) {
      box.classList.add("failed");
      box.querySelector(".d-state").textContent = res.code === "cancelled" ? "멈췄어요" : "만들지 못했어요";
      body.innerHTML = `<div class="msg-error">${icon("alert")}<div>${esc(res.ok ? "받은 답에서 차트 자료를 읽지 못했어요. 요청을 조금 더 구체적으로 적어 다시 해 보세요." : res.error)}</div></div>`;
      foot.hidden = false;
      foot.querySelector('[data-d="accept"]').hidden = true;
      foot.querySelector('[data-d="edit"]').hidden = true;
    } else {
      box.classList.add("ready");
      box.querySelector(".d-state").textContent = `${who.label} · ${labelOf(d)} 차트를 그렸어요`;
      body.innerHTML = `<div class="mgc-ai-prev" style="width:${Math.min(100, d.width)}%">${render(d)}</div>`;
      animate(body);
      foot.hidden = false;
    }
    let cur = d;
    foot.onclick = (e) => {
      const b = e.target.closest("[data-d]");
      if (!b) return;
      if (b.dataset.d === "discard") { box.classList.add("leaving"); setTimeout(() => box.remove(), 260); }
      else if (b.dataset.d === "retry") { box.remove(); ai(q); }
      else if (b.dataset.d === "edit") editor_({ d: cur, title: "AI가 만든 차트 자료", ok: "차트 넣기", onApply: (nd) => { cur = nd; insertChart(nd, { replace: box }); MG.toast("차트를 넣었어요. 되돌리려면 Ctrl+Z"); } });
      else { insertChart(cur, { replace: box }); MG.toast("차트를 넣었어요. 되돌리려면 Ctrl+Z"); }
    };
  }

  // ---------------------------------------------------------------- 혹시 그림 없이 들어온 차트는 자료로 그린다
  new MutationObserver((list) => {
    let drew = false;
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      const figs = n.matches("figure.mg-chart") ? [n] : [...n.querySelectorAll("figure.mg-chart")];
      for (const f of figs) if (!f.querySelector("svg")) { if (renderNode(f)) drew = true; else f.remove(); }
    }
    if (drew) MG.settle?.();
  }).observe(editor, { childList: true, subtree: true });

  // ---------------------------------------------------------------- 도구 줄에 붙이기
  document.addEventListener("mg:ready", () => {
    const TABS = R().TABS;
    const T = (id, label, ic, run, extra = {}) => ({ id, label, icon: ic, run, ...extra });
    const sd = () => dataOf(selected()) || null;
    TABS.chart = { label: "차트", ctx: true, tools: [
      T("caschar", "글자처럼 취급", "text", () => OBJ()?.toggleAsChar(selected()), { on: () => OBJ()?.isAsChar(selected()) }),
      T("ctype", "차트 종류", "chart", (a) => typeMenu(a), { more: true, glyph: () => (sd() ? keyOf(sd()) : "column") }),
      T("cdata", "자료 편집", "table", () => editData()), T("ctitle", "제목·축", "textSize", titleDialog), "|",
      T("clegend", "범례", "listBullet", (a) => legendMenu(a), { more: true }), T("cpal", "색 조합", "fill", (a) => paletteMenu(a), { more: true }),
      T("clabels", "값 표시", "count", () => { const f = current(); if (f) change(f, (d) => ({ labels: !d.labels }), { anim: false }); }, { on: () => !!sd()?.labels }),
      T("cstack", "누적", "columns", () => { const f = current(); if (!f) return; if (!canStack(dataOf(f).type)) { MG.toast("막대·영역 차트에서 쓸 수 있어요.", "warn"); return; } change(f, (d) => ({ stacked: !d.stacked })); }, { on: () => !!sd()?.stacked }), "|",
      T("csize", "크기", "imgSmall", (a) => sizeMenu(a), { more: true, labelFn: () => (sd() ? `크기 ${sd().width}%` : "크기") }), T("cratio", "높이", "portrait", (a) => ratioMenu(a), { more: true }),
      T("cleft", "왼쪽", "imgLeft", () => { const f = current(); if (f) change(f, { align: "left" }, { anim: false }); }, { on: () => sd()?.align === "left" }),
      T("ccenter", "가운데", "imgCenter", () => { const f = current(); if (f) change(f, { align: "center", wrap: false }, { anim: false }); }, { on: () => sd()?.align === "center" }),
      T("cright", "오른쪽", "imgRight", () => { const f = current(); if (f) change(f, { align: "right" }, { anim: false }); }, { on: () => sd()?.align === "right" }),
      T("cwrap", "글 감싸기", "text", () => { const f = current(); if (!f) return; const d = dataOf(f); if (d.align === "center") { MG.toast("왼쪽이나 오른쪽에 두면 글이 차트를 감싸요.", "warn"); return; } change(f, { wrap: !d.wrap, width: !d.wrap && d.width > 60 ? 50 : d.width }, { anim: false }); }, { on: () => !!sd()?.wrap }), "|",
      T("ccopy", "그림으로 복사", "copy", copyImage), T("cai", "AI로 다시", "sparkles", () => ai(), { ai: true }), T("cdel", "지우기", "trash", remove),
    ] };
    for (const tool of TABS.chart.tools) if (typeof tool === "object" && !["caschar","cdata","cdel","csize","cratio"].includes(tool.id)) {
      const invoke = tool.run;
      tool.run = (...args) => selected()?.classList.contains("mg-native-chart") ? MG.toast("이 차트의 서식은 한글에서 바꿀 수 있어요.") : invoke(...args);
    }
    const tbl = TABS.table.tools;
    tbl.splice(Math.max(0, tbl.findIndex((t) => t.id === "tableDel")), 0, T("tochart", "표를 차트로", "chart", fromTable), "|");
    const ins = TABS.insert.tools;
    const at = ins.findIndex((t) => t.id === "ai-table");
    ins.splice(at < 0 ? ins.length : at + 1, 0, T("ai-chart", "AI 차트", "chart", () => ai(), { ai: true }));
    for (const id of ["edit", "insert"]) { const c = TABS[id].tools.find((t) => t.id === "chart"); if (c) { c.run = insert; c.more = false; } }
    // AI 패널 빠른 작업에서 부를 수 있게
    if (window.MGAI) { const q = window.MGAI.quick; window.MGAI.quick = (a, p) => (a === "chart" ? ai(p) : q(a, p)); window.MGAI.DOC_ACTIONS.chart = "차트 만들어 넣기"; }
    R().render();
  });
  // 차트 탭의 몇 도구는 차트 모양 그림으로 보여 준다
  new MutationObserver(() => {
    if (R()?.tab !== "chart") return;
    const tools = R().TABS.chart.tools;
    $("ribbon").querySelectorAll("[data-tool]").forEach((b) => { const t = tools[Number(b.dataset.tool)]; if (!t?.glyph) return; const ic = b.querySelector(".rb-ic"), k = t.glyph(); if (ic && ic.dataset.g !== k) { ic.dataset.g = k; ic.innerHTML = glyph(k); } });
  }).observe($("ribbon"), { childList: true, subtree: true });

  window.MGChart = { isChart, render: renderNode, toPng, fromData, nativeFigure, clean, dataOf, layoutOf, fontFamilyOf, applyFontFamily, resize, selected, select, insert, insertChart, editData, fromTable, ai, svg: (d, o) => render(clean(d), o), animate, TYPES, PALETTES };
})();
