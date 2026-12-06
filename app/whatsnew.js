// ‘새로 바뀐 점’(Folane whatsnew처럼): 새 판으로 처음 켜면 지난번에 본 판 뒤로 바뀐 점을 보여 준다. 도구 탭·문서 메뉴에서 다시 볼 수 있다.
(() => {
  "use strict";
  const MG = window.MG;
  const { esc, icon } = MG;
  const KEY = "mg.seenVersion";
  const newer = (a, b) => { const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); return false; };

  function show({ since = null, all = false } = {}) {
    const list = (window.MG_CHANGES || []).filter((v) => all || !since || newer(v.version, since));
    if (!list.length) return false;
    const cur = list[0];
    const older = list.slice(1);
    MG.openSheet({
      wide: true,
      cls: "whatsnew",
      html: `<div class="sheet-body">
        <div class="wn-head"><img class="wn-icon" src="assets/app-icon.png" alt=""><div><h2>문결 ${esc(cur.version)}에서 바뀐 점</h2><p class="lead">${esc(cur.date)}${since ? ` · ${esc(since)}에서 올라왔어요` : ""}</p></div></div>
        <div class="wn-grid">${cur.items.map((x, i) => `<article class="wn-card" style="--i:${i}"><span class="wn-glyph">${icon(x.icon || "sparkles")}</span><div><strong>${esc(x.title)}</strong><p>${esc(x.text)}</p></div></article>`).join("")}</div>
        ${older.length ? `<details class="wn-older"${all ? "" : ""}><summary>이전 판에서 바뀐 점</summary>${older.map((v) => `<section><h3>${esc(v.version)} <small>${esc(v.date)}</small></h3><ul>${v.items.map((x) => `<li><b>${esc(x.title)}</b> — ${esc(x.text)}</li>`).join("")}</ul></section>`).join("")}</details>` : ""}
      </div>
      <div class="sheet-foot"><button type="button" class="btn left link-button" data-wn="releases">업데이트 확인</button><button type="submit" class="btn primary">시작하기</button></div>`,
      onOpen: (f) => {
        f.querySelector("[data-wn=releases]").onclick = async () => {
          await MG.closeSheet();
          await window.MGUpdate?.check(true);
        };
      },
      onSubmit: () => {},
    });
    return true;
  }

  document.addEventListener("mg:ready", async () => {
    const info = await MG.host.info();
    const seen = localStorage.getItem(KEY);
    localStorage.setItem(KEY, info.version);
    if (info.shot || (info.windows || 1) > 1) return;
    // 처음 깐 사람에게는 띄우지 않고, 판이 올라갔을 때만 보여 준다
    if (seen && newer(info.version, seen)) setTimeout(() => { if (!document.getElementById("sheet").open) show({ since: seen }); }, 900);
  });
  document.addEventListener("mg:ready", () => {
    const R = window.MGRibbon;
    if (!R) return;
    const tools = R.TABS.tools?.tools;
    if (tools && !tools.some((t) => t.id === "whatsnew")) {
      const at = tools.findIndex((t) => t.id === "check-updates");
      const item = { id: "whatsnew", label: "새로 바뀐 점", icon: "sparkles", run: () => show({ all: true }) };
      if (at >= 0) tools.splice(at + 1, 0, item); else tools.push("|", item);
      R.render();
    }
  });
  window.MGWhatsNew = { show };
})();
