// 자동 저장(한글처럼): 고친 문서를 몇 분마다, 그리고 손을 멈춘 뒤 30초에 되살리기용 사본으로 따로 저장한다.
// 원본 파일은 건드리지 않는다. 저장하면 사본을 지우고, 문결이 갑자기 꺼진 뒤 다시 켜면 되살릴지 묻는다.
(() => {
  "use strict";
  const MG = window.MG;
  const { host, esc, icon } = MG;
  const bridge = host.autosave;
  if (!bridge) return;
  const id = (crypto.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, "");
  const IDLE_MS = 30 * 1000;
  let lastHTML = "";
  let idleTimer = 0, tick = 0, has = false;

  const minutes = () => { try { const p = JSON.parse(localStorage.getItem("mg.prefs") || "{}"); return p.autosave === undefined ? 5 : Number(p.autosave) || 0; } catch { return 5; } };
  async function write(reason) {
    if (!minutes() || !MG.doc.dirty || MG.doc.password) return;
    const html = MG.docHTML();
    if (html === lastHTML) return;
    lastHTML = html;
    const r = await bridge.write({ id, title: MG.doc.title, path: MG.doc.path || null, sourcePath: MG.doc.sourcePath || null, chartCopyReason: MG.doc.chartCopyReason || null, html, settings: MG.doc.settings, reason }).catch(() => null);
    if (r?.ok) has = true;
    // 원본에도 저장(설정에서 끌 수 있음): 한 번 저장했거나 연 .hwpx·.mgy 문서만, 저장 창 없이
    const toOriginal = original() && MG.doc.path && /\.(hwpx|mgy)$/i.test(MG.doc.path) && !MG.doc.settings.readOnly && !MG.doc.chartCopyReason && !document.getElementById("sheet")?.open;
    if (toOriginal) {
      MG.ui.quietSave = true;
      try { await MG.saveDoc(); flash(/\.hwpx$/i.test(MG.doc.path) ? "한글 문서(HWPX)로 자동 저장했어요" : "문결 문서로 자동 저장했어요"); }
      catch { if (r?.ok) flash("자동 저장 사본을 보관했어요(원본 저장은 실패)"); }
      finally { MG.ui.quietSave = false; }
    } else if (r?.ok) flash(MG.doc.path ? "자동 저장 사본을 보관했어요" : "자동 저장 사본을 보관했어요 · 한 번 저장하면 원본에도 자동 저장돼요");
  }
  const original = () => { try { return JSON.parse(localStorage.getItem("mg.prefs") || "{}").autosaveOriginal !== false; } catch { return true; } };
  async function clear() { if (!has) return; has = false; lastHTML = ""; await bridge.clear(id).catch(() => {}); }
  // 상태 막대에 잠깐 '자동 저장됨'
  function flash(label = "자동 저장") {
    const el = document.getElementById("sb-autosave") || (() => {
      const s = document.createElement("span");
      s.id = "sb-autosave"; s.className = "sb-autosave";
      document.querySelector(".sb-left")?.append(s);
      return s;
    })();
    const t = new Date();
    el.textContent = `✓ ${label} · ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    el.title = el.textContent;
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
  }
  function schedule() {
    clearInterval(tick);
    const m = minutes();
    if (m > 0) tick = setInterval(() => write("timer"), m * 60 * 1000);
  }
  // 고치면: 쉬는 30초 뒤 사본, 저장해서 깨끗해지면 사본 지우기
  MG.editor.addEventListener("input", () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => write("idle"), IDLE_MS); });
  setInterval(() => { if (!MG.doc.dirty && has) clear(); }, 4000);
  window.addEventListener("storage", (e) => { if (e.key === "mg.prefs") schedule(); });
  document.addEventListener("mg:prefs", schedule);
  host.on?.("app:discarded", () => clear());

  // ---------------------------------------------------------------- 되살리기
  async function recover(list) {
    const when = (t) => { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
    MG.openSheet({
      html: `<div class="sheet-body"><div class="sheet-head"><div class="sheet-glyph">${icon("refresh")}</div><h2>저장하지 않은 문서가 있어요</h2><p class="lead">문결이 저장하지 못하고 꺼졌을 때 자동 저장해 둔 사본이에요. 되살릴 문서를 고르세요.</p></div>
        <div class="as-list">${list.map((x, i) => `<label class="as-item"><input type="checkbox" name="r" value="${esc(x.id)}" checked><span class="as-text"><strong>${esc(x.title || "제목 없는 문서")}</strong><small>${esc(when(x.savedAt))} 자동 저장${x.path ? ` · ${esc(x.path)}` : x.sourcePath ? ` · ${esc(x.sourcePath)}에서 가져옴` : " · 저장한 적 없는 새 문서"}</small></span></label>`).join("")}</div></div>
        <div class="sheet-foot"><button type="button" class="btn danger left" data-as="drop">모두 버리기</button><button type="button" class="btn" data-sheet-cancel>나중에</button><button type="submit" class="btn primary">되살리기</button></div>`,
      onOpen: (f) => {
        f.querySelector("[data-as=drop]").onclick = async () => {
          for (const x of list) await bridge.clear(x.id).catch(() => {});
          MG.closeSheet(); MG.toast("자동 저장 사본을 지웠어요.");
        };
      },
      onSubmit: async (data) => {
        const ids = data.getAll("r").map(String);
        if (!ids.length) throw new Error("되살릴 문서를 고르세요.");
        let first = true;
        for (const rid of ids) {
          if (first && (MG.doc.sample || !MG.doc.dirty)) { await loadRecovered(rid); first = false; }
          else await bridge.openInWindow(rid);
        }
      },
    });
  }
  async function loadRecovered(rid) {
    const r = await bridge.take(rid);
    if (!r?.ok) { MG.toast("사본을 읽지 못했어요.", "warn"); return; }
    MG.loadDocument({ title: r.title || "되살린 문서", html: MG.sanitize(r.html || ""), settings: r.settings, path: r.path, sourcePath: r.sourcePath, chartCopyReason: r.chartCopyReason });
    MG.doc.dirty = true; host.setDirty(true); MG.changed?.();
    lastHTML = ""; has = false;
    MG.toast(`‘${r.title || "문서"}’를 되살렸어요. 확인한 뒤 저장해 주세요.`);
    write("recovered");
  }
  document.addEventListener("mg:ready", async () => {
    schedule();
    const info = await host.info();
    const pendingRecover = host.takePendingRecover ? await host.takePendingRecover() : info.pendingRecover;
    if (pendingRecover) { await loadRecovered(pendingRecover); return; }
    if (info.shot || (info.windows || 1) > 1) return;
    const list = await bridge.list().catch(() => []);
    if (list.length) setTimeout(() => recover(list), 600);
  });

  window.MGAutosave = { write, clear, id, recover: async () => { const l = await bridge.list(); if (l.length) recover(l); else MG.toast("되살릴 자동 저장 사본이 없어요."); } };
})();
