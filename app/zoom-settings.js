(() => {
  "use strict";

  const presets = [100, 125, 150, 200, 300, 500];
  const pageModes = [["auto","자동"], ["single","한 쪽"], ["two","두 쪽"], ["facing","맞쪽"], ["multiple","여러 쪽"]];
  const radio = (name, value, label, current) =>
    `<label class="zoom-choice"><input type="radio" name="${name}" value="${value}"${current === value ? (name === "zoomKind" ? " checked autofocus" : " checked") : ""}><span>${label}</span></label>`;

  function open() {
    const { ui } = MG;
    const view = ui.pageView;
    const openingZoom = ui.zoom;
    const rowLimit = MG.pageViewRowLimit;
    const currentZoom = ui.zoomMode === "width" || ui.zoomMode === "page" ? ui.zoomMode
      : presets.includes(ui.zoom) ? String(ui.zoom) : "custom";
    let zoomChanged = false;
    MG.openSheet({
      cls: "zoom-settings",
      html: `<div class="sheet-body">
        <h2>확대/축소</h2>
        <fieldset><legend>배율</legend>
          <div class="zoom-presets">${presets.map(value => radio("zoomKind", String(value), value + "%", currentZoom)).join("")}</div>
          <div class="zoom-options">${radio("zoomKind","width","폭 맞춤",currentZoom)}${radio("zoomKind","page","쪽 맞춤",currentZoom)}</div>
          <div class="zoom-custom">${radio("zoomKind","custom","사용자 정의",currentZoom)}
            <label class="zoom-number"><input name="zoomPercent" type="number" min="10" max="500" step="1" value="${ui.zoom}" inputmode="numeric" aria-label="사용자 정의 배율"><span>%</span></label>
          </div>
        </fieldset>
        <fieldset><legend>쪽 모양</legend>
          <div class="zoom-modes">${pageModes.map(([value,label]) => radio("pageMode",value,label,view.mode)).join("")}</div>
          <div class="zoom-grid-size">
            <label>가로 <input name="columns" type="number" min="1" max="8" required value="${view.columns}" aria-label="가로 쪽 수" inputmode="numeric"> 쪽</label>
            <span aria-hidden="true">×</span>
            <label>세로 <input name="rows" type="number" min="1" max="${rowLimit}" required value="${view.rows}" aria-label="세로 쪽 수" inputmode="numeric"> 쪽</label>
          </div>
          ${rowLimit === 1 ? '<p class="zoom-row-limit" hidden>이 기기에서는 여러 쪽을 가로 한 줄로 표시합니다.</p>' : ""}
        </fieldset>
        <fieldset><legend>쪽 이동</legend>
          <div class="zoom-options">${radio("direction","vertical","세로 방향",view.direction)}${radio("direction","horizontal","가로 방향",view.direction)}</div>
          <label class="zoom-wheel"><input type="checkbox" name="wheelHorizontal"${view.wheelHorizontal ? " checked" : ""}>마우스 휠로 좌우 스크롤</label>
        </fieldset>
      </div>
      <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">설정</button></div>`,
      onOpen(form) {
        const fields = form.elements;
        const sync = () => {
          const custom = fields.zoomKind.value === "custom";
          fields.zoomPercent.required = custom;
          if (!custom && !fields.zoomPercent.validity.valid) fields.zoomPercent.value = ui.zoom;
          const grid = fields.pageMode.value === "multiple";
          fields.columns.disabled = !grid;
          fields.rows.disabled = !grid || rowLimit === 1;
          const hint = form.querySelector(".zoom-row-limit");
          if (hint) hint.hidden = !grid;
          fields.wheelHorizontal.disabled = fields.direction.value !== "horizontal";
        };
        sync();
        fields.zoomPercent.addEventListener("focus", () => {
          fields.zoomKind.value = "custom";
          zoomChanged = true;
          sync();
        });
        form.addEventListener("input", event => {
          if (event.target === fields.zoomPercent) fields.zoomKind.value = "custom";
          if (["zoomKind","zoomPercent"].includes(event.target.name)) zoomChanged = true;
          sync();
        });
      },
      async onSubmit(data) {
        const layout = {
          mode: data.get("pageMode"), direction: data.get("direction"),
          columns: Number(data.get("columns") || view.columns), rows: Number(data.get("rows") || view.rows),
          wheelHorizontal: data.get("direction") === "horizontal" && data.has("wheelHorizontal"),
        };
        const kind = data.get("zoomKind");
        await MG.closeSheet();
        MG.setPageView(layout);
        if (zoomChanged || ui.zoomMode !== "initial" || kind !== currentZoom
            || (kind === "custom" && Number(data.get("zoomPercent")) !== openingZoom)) {
          if (kind === "width" || kind === "page") MG.fitZoom(kind);
          else MG.setZoom(Number(kind === "custom" ? data.get("zoomPercent") : kind));
        }
        return true;
      },
    });
  }

  window.MGZoomSettings = { open };
})();
