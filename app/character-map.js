(function (root) {
  "use strict";

  const columns = 16;
  const pageSize = columns * 8;
  const storageKey = "character-map-v1";
  const recentLimit = 16;
  const favoriteLimit = 192;
  const controlCharacter = /[\p{Cc}\p{Cs}]/u;
  const unassignedCharacter = /\p{Cn}/u;
  const memory = { recent: [], favorites: [] };
  const segmenter = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ko", { granularity: "grapheme" })
    : null;
  let instanceCount = 0;

  const tabs = [
    { id: "user", name: "사용자 문자표", categories: [
      { name: "기호 1", ks: [0xa1, 0xa1] },
      { name: "기호 2", ks: [0xa2, 0xa2], columnsEnd: 0xe5, trailing: "€®" },
      { name: "영어/숫자", ks: [0xa3, 0xa3], columnsEnd: 0xfd },
      { name: "한글자모", ks: [0xa4, 0xa4] },
      { name: "그리스어", ranges: [[0x2170, 0x217b], [0x2160, 0x216b], [0x0391, 0x03a9], [0x03b1, 0x03c1], [0x03c3, 0x03c9]] },
      { name: "선문자", ks: [0xa6, 0xa6] },
      { name: "단위기호", ks: [0xa7, 0xa7] },
      { name: "원문자", ranges: [[0x2460, 0x2473], [0x24b6, 0x24e9], [0x3260, 0x327f]] },
      { name: "괄호문자", ranges: [[0x2474, 0x2487], [0x249c, 0x24b5], [0x3200, 0x321e]] },
      { name: "히라가나", ks: [0xaa, 0xaa] },
      { name: "가타카나", ks: [0xab, 0xab] },
      { name: "러시아어", ks: [0xac, 0xac] },
      { name: "특수외국어", characters: "ÆÐªĦĲĿŁØŒºÞŦŊæđðħıĳĸŀłøœßþŧŋŉ" },
      { name: "분수/첨자", ranges: [[0x00bc, 0x00be], [0x2150, 0x215f], [0x2070, 0x209f]] },
      { name: "발음기호(서유럽)", ranges: [[0x0250, 0x02af], [0x02b0, 0x02ff]] },
      { name: "서유럽어 추가", ranges: [[0x00c0, 0x024f]] },
      { name: "발음기호(중국)", ranges: [[0x3105, 0x312f], [0x31a0, 0x31bf]] },
      { name: "문장 부호", ranges: [[0x2000, 0x2027], [0x2030, 0x205e], [0x3000, 0x303f]], characters: "〈〉《》「」『』“”‘’…·※―—–" },
      { name: "수학·단위", ranges: [[0x2190, 0x22ff], [0x3380, 0x33df]], characters: "±×÷≤≥≠≈∞√∑∏∫℃℉㎜㎝㎡㎏" },
      { name: "원문자·번호", ranges: [[0x2150, 0x2188], [0x2460, 0x24ff], [0x3200, 0x3247]] },
      { name: "화살표", ranges: [[0x2190, 0x21ff], [0x27f0, 0x27ff], [0x2900, 0x297f]], characters: "←↑→↓↔↕⇒⇔↵↗↘↙↖" },
      { name: "통화·경제", ranges: [[0x20a0, 0x20c0]], characters: "₩$€¥£¢¤‰‱％" },
      { name: "학술·편집 기호", characters: "†‡§¶※©®™℠℗ℓ℔ℵ№℅⁂⁎⁑⁕⁖•‣∙·〃○◎□■◆◇▲△▼▽" },
      { name: "이모지", characters: "😀😃🙂😊😉😍🤔😮😥👍👏🙌🙏❤️💡⭐🔥🎉✅❌⚠️📚✏️📌🔍💬📝📄📎💻🌏🌿" },
      { name: "내 문자", favorites: true },
    ] },
    { id: "unicode", name: "유니코드 문자표", categories: [
      { name: "기본 라틴 문자", ranges: [[0x20, 0x7e]] },
      { name: "라틴 문자 확장", ranges: [[0x00a0, 0x024f], [0x1e00, 0x1eff]] },
      { name: "그리스 문자", ranges: [[0x0370, 0x03ff], [0x1f00, 0x1fff]] },
      { name: "키릴 문자", ranges: [[0x0400, 0x052f]] },
      { name: "히브리·아랍 문자", ranges: [[0x0590, 0x06ff]] },
      { name: "한글 자모", ranges: [[0x1100, 0x11ff], [0x3131, 0x318e]] },
      { name: "한글 음절", ranges: [[0xac00, 0xd7a3]] },
      { name: "일본어 가나", ranges: [[0x3041, 0x30ff]] },
      { name: "한자", ranges: [[0x3400, 0x4dbf], [0x4e00, 0x9fff]] },
      { name: "수학 연산자·화살표", ranges: [[0x2190, 0x22ff]] },
      { name: "기호·문장 부호", ranges: [[0x2000, 0x206f], [0x2300, 0x23ff], [0x2500, 0x27bf]] },
      { name: "이모지", ranges: [[0x1f300, 0x1f64f], [0x1f900, 0x1f9ff]] },
    ] },
    { id: "hangul", name: "한글 문자표", hint: "유니코드 한글 문자와 자모를 표시합니다.", categories: [
      { name: "현대 한글 자모", ranges: [[0x1100, 0x1112], [0x1161, 0x1175], [0x11a8, 0x11c2]] },
      { name: "한글 호환 자모", ranges: [[0x3131, 0x318e]] },
      { name: "옛한글·확장 자모", ranges: [[0x1113, 0x115e], [0x1176, 0x11a7], [0x11c3, 0x11ff], [0xa960, 0xa97c], [0xd7b0, 0xd7fb]], characters: "〮〯" },
      { name: "한글 음절", ranges: [[0xac00, 0xd7a3]] },
      { name: "한글 원문자", ranges: [[0x3200, 0x321e], [0x3260, 0x327f]] },
    ] },
    { id: "ks", name: "완성형(KS) 문자표", categories: [
      { name: "기호·문장 부호", ks: [0xa1, 0xa2] },
      { name: "영문·한글 자모", ks: [0xa3, 0xa4] },
      { name: "그리스 문자·표 그리기", ks: [0xa5, 0xa6] },
      { name: "단위·원문자·분수", ks: [0xa7, 0xa9] },
      { name: "일본어·키릴 문자", ks: [0xaa, 0xac] },
      { name: "한글 음절", ks: [0xb0, 0xc8] },
      { name: "한자", ks: [0xca, 0xfd] },
    ] },
  ];

  function graphemes(text) {
    if (!segmenter) return Array.from(text);
    return Array.from(segmenter.segment(text),
      function (part) { return part.segment; });
  }

  function hex(number, minimum = 4) {
    return number.toString(16).toUpperCase().padStart(minimum, "0");
  }

  function unicodeCodes(text) {
    return Array.from(text, function (character) { return hex(character.codePointAt(0)); });
  }

  function validText(text) {
    return typeof text === "string" && text.length > 0 && text.length <= 128 && !controlCharacter.test(text);
  }

  function parseCodes(text) {
    if (text.length > 96) return "";
    const values = text.trim().split(/[\s,]+/);
    if (values.some(function (value) { return !/^(?:U\+|0x)?[0-9a-f]{1,6}$/i.test(value); })) {
      return "";
    }
    const codePoints = values.map(function (value) {
      return Number.parseInt(value.replace(/^(?:U\+|0x)/i, ""), 16);
    });
    if (codePoints.some(function (codePoint) { return codePoint > 0x10ffff; })) return "";
    const characters = String.fromCodePoint(...codePoints);
    return validText(characters) ? characters : "";
  }

  function glyph(text) {
    const mark = text && /^(\p{M}|\p{Grapheme_Extend})/u.test(text);
    if (text === "\u3000") return text;
    if (text === "\u00ad") return "‐";
    if (/^\p{Zs}$/u.test(text)) return "␣";
    return mark ? "◌" + text : text;
  }

  function remember(values, text, limit) {
    return [text, ...values.filter(function (value) { return value !== text; })].slice(0, limit);
  }

  function loadStorage() {
    try {
      const value = JSON.parse(root.localStorage.getItem(storageKey));
      if (!value) return;
      if (Array.isArray(value.recent)) {
        memory.recent = Array.from(new Set(value.recent.filter(validText))).slice(0, recentLimit);
      }
      if (Array.isArray(value.favorites)) {
        memory.favorites = Array.from(new Set(value.favorites.filter(validText))).slice(0, favoriteLimit);
      }
    } catch (_) {
      // The desktop shell may use a temporary origin or have storage disabled.
    }
  }

  function saveStorage() {
    try {
      root.localStorage.setItem(storageKey, JSON.stringify(memory));
    } catch (_) {
      // The open application can still maintain its recent and saved lists.
    }
  }

  let decoder;
  try {
    decoder = new TextDecoder("euc-kr", { fatal: true });
  } catch (_) {
    // Keep the Unicode lists available when a KS decoder is unavailable.
  }

  const cache = new WeakMap();
  function entriesFor(category) {
    if (category.favorites) return memory.favorites.map(function (text) { return { text }; });
    if (cache.has(category)) return cache.get(category);
    const entries = [];
    if (category.ks && decoder) {
      const [first, last] = category.ks;
      const bytes = new Uint8Array(2);
      for (let row = first; row <= last; row++) {
        bytes[0] = row;
        for (let column = 0xa1; column <= (category.columnsEnd || 0xfe); column++) {
          bytes[1] = column;
          try {
            const text = decoder.decode(bytes);
            if (validText(text)) entries.push({ text, ks: hex(row * 256 + column) });
          } catch (_) {
            // Unassigned positions do not display an insertion tile.
          }
        }
      }
      for (const text of category.trailing || "") entries.push({ text });
    } else if (!category.ks) {
      const unique = new Set(graphemes(category.characters || ""));
      for (const [first, last] of category.ranges || []) {
        for (let codePoint = first; codePoint <= last; codePoint++) {
          const text = String.fromCodePoint(codePoint);
          if (validText(text) && !unassignedCharacter.test(text)) unique.add(text);
        }
      }
      for (const text of unique) entries.push({ text });
    }
    cache.set(category, entries);
    return entries;
  }

  function mount(container, onInsert, initialText) {
    const document = container.ownerDocument;
    loadStorage();
    container.innerHTML = '<section class="character-map">' +
      '<nav class="character-tabs" role="tablist" aria-label="문자표 종류"></nav>' +
      '<div class="character-body" role="tabpanel">' +
        '<nav class="character-categories" aria-label="문자 영역"></nav>' +
        '<div class="character-content">' +
          '<div class="character-grid" role="grid" aria-label="문자 선택"></div>' +
          '<div class="character-pagination"><button type="button" data-char-step="-1" aria-label="이전 문자 페이지">‹</button>' +
          '<span aria-live="polite"></span><button type="button" data-char-step="1" aria-label="다음 문자 페이지">›</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="character-details">' +
        '<div class="character-readout"><span class="character-glyph" aria-hidden="true"></span>' +
        '<output class="character-code" aria-label="선택한 문자 코드"></output></div>' +
        '<label>문자 직접 입력<input class="character-input" type="text" maxlength="128" spellcheck="false"></label>' +
        '<label>유니코드 입력<input class="character-code-input" type="text" placeholder="U+203B" maxlength="96" spellcheck="false"></label>' +
        '<button class="character-favorite" type="button"></button>' +
      '</div>' +
      '<div class="character-recent"><span>최근 사용 문자</span><div class="character-recent-list"></div></div>' +
      '<p class="character-help"></p></section>';

    const tablist = container.querySelector(".character-tabs");
    const panel = container.querySelector(".character-body");
    const panelId = "character-panel-" + (++instanceCount);
    panel.id = panelId;
    const categories = container.querySelector(".character-categories");
    const grid = container.querySelector(".character-grid");
    const pagination = container.querySelector(".character-pagination");
    const help = container.querySelector(".character-help");
    const selectedGlyph = container.querySelector(".character-glyph");
    const selectedCode = container.querySelector(".character-code");
    const directInput = container.querySelector(".character-input");
    const hexInput = container.querySelector(".character-code-input");
    const favorite = container.querySelector(".character-favorite");
    const recentList = container.querySelector(".character-recent-list");

    let tabIndex = 0;
    let categoryIndex = 0;
    let pageIndex = 0;
    let selected = null;
    let visibleEntries = [];
    const tabButtons = [];

    function button(className, text) {
      const element = document.createElement("button");
      element.type = "button";
      element.className = className;
      element.textContent = text;
      return element;
    }

    function getText() {
      return selected ? selected.text : "";
    }

    function refreshSelection(clearError = true) {
      const text = getText();
      const codes = unicodeCodes(text);
      const abbreviated = codes.slice(0, 5).map(function (code) { return "U+" + code; }).join(" ");
      const selectionCode = abbreviated + (codes.length > 5 ? " …" : "");
      const glyphs = graphemes(text);
      selectedGlyph.textContent = text ? glyph(glyphs.slice(0, 4).join("")) : "–";
      selectedCode.textContent = text ? (selected.ks ? "KS " + selected.ks + " · " : "") + selectionCode : "문자를 선택하세요";
      if (clearError) hexInput.setCustomValidity("");
      favorite.disabled = !text;
      const saved = memory.favorites.includes(text);
      favorite.textContent = saved ? "내 문자에서 제거" : "내 문자에 추가";
      favorite.setAttribute("aria-pressed", String(saved));
      const matchIndex = visibleEntries.findIndex(function (entry) {
        return entry.text === text && (!selected?.ks || entry.ks === selected.ks);
      });
      grid.querySelectorAll(".character-cell").forEach(function (tile, index) {
        tile.setAttribute("aria-selected", String(index === matchIndex));
        tile.tabIndex = index === Math.max(matchIndex, 0) ? 0 : -1;
      });
    }

    function select(entry, refreshInputs = true) {
      selected = entry;
      if (refreshInputs) {
        directInput.setCustomValidity("");
        directInput.value = entry ? entry.text : "";
        hexInput.value = entry ? unicodeCodes(entry.text).map(function (code) { return "U+" + code; }).join(" ").slice(0, 96) : "";
      }
      refreshSelection();
    }

    function renderRecent() {
      recentList.replaceChildren();
      if (!memory.recent.length) {
        const empty = document.createElement("span");
        empty.textContent = "최근 사용한 문자가 없습니다.";
        recentList.append(empty);
      }
      for (const text of memory.recent) {
        const tile = button("character-recent-cell", glyph(text));
        tile.title = unicodeCodes(text).map(function (code) { return "U+" + code; }).join(" ");
        tile.addEventListener("click", function () { select({ text }); });
        tile.addEventListener("dblclick", function () {
          select({ text });
          insert();
        });
        tile.addEventListener("keydown", function (event) {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          select({ text });
          insert();
        });
        recentList.append(tile);
      }
    }

    function commit() {
      const text = getText();
      if (!validText(text)) return "";
      memory.recent = remember(memory.recent, text, recentLimit);
      saveStorage();
      renderRecent();
      return text;
    }

    function insert() {
      if (typeof onInsert === "function") {
        const text = commit();
        if (text) onInsert(text);
      }
    }

    function renderGrid(focusIndex) {
      const tab = tabs[tabIndex];
      const category = tab.categories[categoryIndex];
      const entries = entriesFor(category);
      const pageCount = Math.ceil(entries.length / pageSize);
      pageIndex = Math.max(0, Math.min(pageIndex, pageCount - 1));
      visibleEntries = entries.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
      grid.replaceChildren();
      for (let offset = 0; offset < visibleEntries.length; offset += columns) {
        const row = document.createElement("div");
        row.className = "character-grid-row";
        row.setAttribute("role", "row");
        for (const entry of visibleEntries.slice(offset, offset + columns)) {
          const tile = button("character-cell", glyph(entry.text));
          const codes = unicodeCodes(entry.text).map(function (code) { return "U+" + code; }).join(" ");
          tile.title = (entry.ks ? "KS " + entry.ks + " · " : "") + codes;
          tile.setAttribute("aria-label", glyph(entry.text) + " " + tile.title);
          tile.setAttribute("role", "gridcell");
          tile.addEventListener("click", function () { select(entry); });
          tile.addEventListener("dblclick", function () {
            select(entry);
            insert();
          });
          row.append(tile);
        }
        grid.append(row);
      }
      if (!visibleEntries.length) {
        const empty = document.createElement("p");
        empty.className = "character-empty";
        empty.textContent = category.favorites
          ? "다른 영역이나 직접 입력에서 문자를 선택한 뒤 내 문자에 추가할 수 있습니다."
          : "이 환경에서는 완성형 문자표를 표시할 수 없습니다.";
        grid.append(empty);
      }
      pagination.querySelector("[data-char-step='-1']").disabled = pageIndex === 0;
      pagination.querySelector("[data-char-step='1']").disabled = pageIndex + 1 >= pageCount;
      pagination.querySelector("span").textContent = pageCount ? (pageIndex + 1) + " / " + pageCount : "0 / 0";
      help.textContent = (tab.hint ? tab.hint + " " : "") + "문자를 두 번 클릭하거나 Enter를 눌러 넣습니다.";
      refreshSelection();
      if (Number.isInteger(focusIndex)) focusTile(focusIndex);
    }

    function focusTile(index) {
      const tiles = Array.from(grid.querySelectorAll(".character-cell"));
      if (!tiles.length) return;
      const clampedIndex = Math.max(0, Math.min(index, tiles.length - 1));
      for (const tile of tiles) tile.tabIndex = -1;
      tiles[clampedIndex].tabIndex = 0;
      tiles[clampedIndex].focus();
    }

    function chooseCategory(index, focus) {
      categoryIndex = index;
      pageIndex = 0;
      categories.querySelectorAll("button").forEach(function (element, buttonIndex) {
        element.setAttribute("aria-pressed", String(buttonIndex === index));
        if (focus && buttonIndex === index) element.focus();
      });
      renderGrid();
    }

    function chooseTab(index, focus) {
      tabIndex = index;
      panel.setAttribute("aria-labelledby", tabButtons[index].id);
      tabButtons.forEach(function (element, buttonIndex) {
        element.setAttribute("aria-selected", String(buttonIndex === index));
        element.tabIndex = buttonIndex === index ? 0 : -1;
      });
      categories.replaceChildren();
      tabs[tabIndex].categories.forEach(function (category, index) {
        const element = button("character-category", category.name);
        element.addEventListener("click", function () { chooseCategory(index); });
        categories.append(element);
      });
      chooseCategory(0);
      if (focus) tabButtons[index].focus();
    }

    tabs.forEach(function (tab, index) {
      const element = button("character-tab", tab.name);
      element.setAttribute("role", "tab");
      element.id = panelId + "-" + tab.id;
      element.setAttribute("aria-controls", panelId);
      element.addEventListener("click", function () { chooseTab(index); });
      tablist.append(element);
      tabButtons.push(element);
    });

    tablist.addEventListener("keydown", function (event) {
      const directions = { ArrowLeft: -1, ArrowRight: 1 };
      if (!(event.key in directions) && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
        : (tabIndex + directions[event.key] + tabs.length) % tabs.length;
      chooseTab(next, true);
    });

    categories.addEventListener("keydown", function (event) {
      const direction = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (!direction) return;
      event.preventDefault();
      const count = tabs[tabIndex].categories.length;
      chooseCategory((categoryIndex + direction + count) % count, true);
    });

    pagination.addEventListener("click", function (event) {
      const target = event.target.closest("button[data-char-step]");
      if (!target) return;
      pageIndex += Number(target.dataset.charStep);
      renderGrid();
    });

    grid.addEventListener("keydown", function (event) {
      const tiles = Array.from(grid.querySelectorAll(".character-cell"));
      const index = tiles.indexOf(event.target);
      if (index < 0) return;
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        select(visibleEntries[index]);
        insert();
        return;
      }
      const movement = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
      if (event.key in movement) {
        event.preventDefault();
        focusTile(index + movement[event.key]);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        const rowStart = Math.floor(index / columns) * columns;
        focusTile(event.key === "Home" ? rowStart : rowStart + columns - 1);
      } else if (event.key === "PageUp" || event.key === "PageDown") {
        event.preventDefault();
        pageIndex += event.key === "PageUp" ? -1 : 1;
        renderGrid(index);
      }
    });

    directInput.addEventListener("input", function () {
      select(validText(directInput.value) ? { text: directInput.value } : null, false);
      hexInput.value = unicodeCodes(getText()).map(function (code) { return "U+" + code; }).join(" ").slice(0, 96);
      directInput.setCustomValidity(directInput.value && !getText() ? "삽입할 수 없는 문자가 포함되어 있습니다." : "");
    });

    hexInput.addEventListener("input", function () {
      const text = parseCodes(hexInput.value);
      selected = text ? { text } : null;
      directInput.value = text;
      directInput.setCustomValidity("");
      refreshSelection(false);
      hexInput.setCustomValidity(hexInput.value.trim() && !text ? "유효한 유니코드 값으로 입력해 주세요." : "");
    });

    favorite.addEventListener("click", function () {
      const text = getText();
      if (!text) return;
      memory.favorites = memory.favorites.includes(text)
        ? memory.favorites.filter(function (entry) { return entry !== text; })
        : remember(memory.favorites, text, favoriteLimit);
      saveStorage();
      renderGrid();
    });

    chooseTab(0);
    const initial = typeof initialText === "string" ? graphemes(initialText)[0] : "";
    const first = validText(initial) ? { text: initial }
      : memory.recent.length ? { text: memory.recent[0] } : visibleEntries[0];
    if (first) select(first);
    renderRecent();

    return {
      getText,
      commit,
      focus: function () {
        const tile = grid.querySelector('.character-cell[aria-selected="true"]');
        if (tile) tile.focus();
        else directInput.focus();
      },
    };
  }

  root.CharacterMap = Object.freeze({ mount });
})(globalThis);
