// 문결 웹판(PWA)의 다리. Electron·Android가 맡던 일을 브라우저 안에서 한다.
// 파일: 크롬·엣지는 File System Access로 연 파일에 그대로 저장하고, 그 밖의 브라우저는 고르기 창으로 열고 내려받기로 저장한다.
// 자동 저장: IndexedDB에 사본을 두고, 탭마다 잠금(navigator.locks)을 잡아 열린 탭의 사본은 되살리기 목록에서 뺀다.
// AI: web-ai.js가 각 회사 API를 브라우저에서 바로 부른다(키는 이 브라우저에만 둔다).
(() => {
  "use strict";
  if (window.mungyeol) return;
  document.documentElement.classList.add("mg-web");

  // 터치로 도구 단추를 눌러도 고른 글에 포커스를 남긴다. WebKit의 click은 취소하지 않는다.
  document.addEventListener("mousedown", event => {
    const button = event.target.closest("button[data-action],button[data-ai-action],.seg button,button[data-margin],button[data-columns],button[data-margin-step],button.swatch");
    if (button && !button.closest("dialog,.ai-page .composer-wrap")) event.preventDefault();
  });

  const VERSION = "2.6.40";
  const MAX_BYTES = 16 * 1024 * 1024;
  const UNPACK_LIMIT = 24 * 1024 * 1024;
  const OPENABLE = ["hwpx", "hwp", "docx", "txt", "md", "mgy", "fwp", "html", "htm"];
  const SAVE_FORMATS = {
    hwpx: { name: "한글 문서(HWPX)", mime: "application/hwp+zip" },
    docx: { name: "Word 문서(DOCX)", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
    txt: { name: "텍스트(TXT)", mime: "text/plain" },
  };
  const EXPORTS = {
    txt: { name: "텍스트", mime: "text/plain" },
    html: { name: "웹 문서", mime: "text/html" },
    hwpx: { name: "한글 문서", mime: "application/hwp+zip" },
  };
  const fsa = window.isSecureContext && typeof window.showOpenFilePicker === "function" && typeof window.showSaveFilePicker === "function";
  const isWindows = /win/i.test(navigator.userAgentData?.platform || navigator.platform || "");
  const params = new URLSearchParams(location.search);
  const noop = () => {};
  const cancel = () => Promise.resolve({ cancelled: true });
  const handlers = new Map();
  const docs = new Map(); // 표(토큰) → { name, file?, handle? }
  let dirty = false;

  // ---------------------------------------------------------------- 작은 도구
  const extOf = (name) => (/\.([^./\\]+)$/.exec(String(name || "")) || [])[1]?.toLowerCase() || "";
  const nameOf = (token) => String(token || "").split("/").pop();
  const titleOf = (name) => String(name || "").replace(/\.[^.]+$/, "") || "제목 없는 문서";
  const saveFormatOf = (token) => (SAVE_FORMATS[extOf(token)] ? extOf(token) : null);
  const safeName = (t) => String(t || "제목 없는 문서").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "제목 없는 문서";
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toast = (text, kind) => window.MG?.toast?.(text, kind);
  function register(entry) {
    // 표 끝은 파일 이름(화면이 확장자로 형식을 가린다). 앞은 짧은 무작위 글자
    const token = `${crypto.randomUUID().slice(0, 8)}/${entry.name}`;
    docs.set(token, entry);
    return token;
  }
  function bytesToBase64(bytes) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 24000) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24000))));
    return chunks.join("");
  }
  function base64ToBytes(value) {
    const decoded = atob(value);
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    return bytes;
  }
  const utf8 = (text) => new TextEncoder().encode(text);
  function concat(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  async function streamBytes(stream, limit) {
    const reader = stream.getReader();
    const pieces = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (limit && size > limit) { await reader.cancel().catch(noop); throw new Error("한글 문서의 압축 해제 크기가 너무 커요."); }
      pieces.push(value);
    }
    return concat(pieces);
  }

  // ---------------------------------------------------------------- 글자 읽기(데스크톱 docs.js와 같은 규칙)
  function decodeText(buf) {
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return new TextDecoder("utf-8").decode(buf.subarray(3));
    if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf.subarray(2));
    if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf.subarray(2));
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("euc-kr").decode(buf); }
  }
  function textToHtml(text, markdown = false, plainText = false) {
    const out = [];
    let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of String(text).replace(/\r\n?/g, "\n").split("\n")) {
      if (plainText) {
        out.push(raw.length ? `<p style="white-space:pre-wrap">${esc(raw)}</p>` : "<p><br></p>");
        continue;
      }
      const line = raw.replace(/\t/g, "    ");
      if (markdown) {
        const h = /^(#{1,3})\s+(.*)$/.exec(line);
        if (h) { close(); out.push(`<h${h[1].length}>${esc(h[2])}</h${h[1].length}>`); continue; }
        const li = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(line);
        if (li) {
          const kind = li[1] ? "ol" : "ul";
          if (list !== kind) { close(); out.push(`<${kind}>`); list = kind; }
          out.push(`<li>${esc(li[2])}</li>`);
          continue;
        }
        if (/^>\s?/.test(line)) { close(); out.push(`<blockquote>${esc(line.replace(/^>\s?/, ""))}</blockquote>`); continue; }
      }
      close();
      out.push(line.trim() ? `<p>${esc(line)}</p>` : "<p><br></p>");
    }
    close();
    return out.join("");
  }

  // ---------------------------------------------------------------- 한글 문서 압축 풀기
  // HWPX(zip)는 브라우저의 DecompressionStream으로 푼다. 한컴 HWP 이진 문서는 압축 뒤에 채움 바이트가 붙어 있어
  // 브라우저가 거부하므로 pako(끝의 군더더기를 무시한다)로 푼다.
  async function hangulDoc(bytes, format) {
    let budget = UNPACK_LIMIT;
    const take = (out) => {
      budget -= out.length;
      if (budget < 0) throw new Error("한글 문서의 압축 해제 크기가 너무 커요.");
      return out;
    };
    const inflate = async (raw) => {
      const input = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      if (format !== "hwp" && typeof DecompressionStream === "function") {
        try { return take(await streamBytes(new Blob([input]).stream().pipeThrough(new DecompressionStream("deflate-raw")), budget)); }
        catch (error) { if (!window.pako || /너무 커요/.test(error?.message || "")) throw error; }
      }
      if (!window.pako) throw new Error("이 브라우저에서는 한글 문서의 압축을 풀 수 없어요.");
      return take(window.pako.inflateRaw(input));
    };
    return window.MGHwpx.hangulToDoc(bytes, format, {
      hangul: window.FolaneHangul, inflate, base64: bytesToBase64, randomUUID: () => crypto.randomUUID(),
    });
  }

  // ---------------------------------------------------------------- 열기
  async function readDocument(token) {
    const entry = docs.get(token);
    if (!entry) throw new Error("문서를 다시 골라 주세요.");
    const file = entry.file || await entry.handle.getFile();
    const name = entry.name;
    const ext = extOf(name);
    if (!OPENABLE.includes(ext)) throw new Error("문결 문서·한글 문서·Word 문서·텍스트를 열 수 있어요.");
    if (file.size > MAX_BYTES) throw new Error("문서가 너무 커서 웹 버전에서는 열 수 없어요(16MB까지).");
    const buf = new Uint8Array(await file.arrayBuffer());
    const base = { path: token, title: titleOf(name), format: ext, editable: ext === "mgy" || ext === "hwpx" };
    if (ext === "docx") return { ...base, html: await window.MGDocx.importDocx(buf, window.FolaneHangul.readZip, UNPACK_LIMIT) };
    if (ext === "hwpx" || ext === "hwp") {
      try { return { ...base, ...await hangulDoc(buf, ext) }; }
      catch (error) { throw new Error(`한글 문서를 읽지 못했어요. ${error?.message || ""}`.trim()); }
    }
    if (ext === "mgy" || ext === "fwp") {
      const text = decodeText(buf);
      let json = null;
      try { json = JSON.parse(text); } catch { json = null; }
      if (json && typeof json === "object") {
        if (json.encrypted && typeof json.encrypted.data === "string") return { ...base, title: json.title || base.title, html: "", encrypted: json.encrypted, settings: json.settings || null };
        if (typeof json.html === "string") return { ...base, title: json.title || base.title, html: json.html, settings: json.settings || null };
        if (typeof json.text === "string") return { ...base, title: json.title || base.title, html: textToHtml(json.text), settings: json.settings || null };
      }
      if (/<\/?(p|div|h\d|br)\b/i.test(text)) return { ...base, html: text };
      return { ...base, html: textToHtml(text) };
    }
    if (ext === "html" || ext === "htm") {
      const text = decodeText(buf);
      const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(text);
      return { ...base, html: body ? body[1] : text };
    }
    return { ...base, html: textToHtml(decodeText(buf), ext === "md", ext === "txt") };
  }

  const OPEN_TYPES = [{ description: "문결이 여는 문서", accept: { "application/octet-stream": OPENABLE.map((e) => `.${e}`) } }];
  function pickWithInput() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = OPENABLE.map((e) => `.${e}`).join(",");
      input.style.display = "none";
      let settled = false;
      const done = (file) => { if (settled) return; settled = true; input.remove(); resolve(file || null); };
      input.addEventListener("change", () => done(input.files?.[0]));
      input.addEventListener("cancel", () => done(null));
      document.body.append(input);
      input.click();
    });
  }
  async function pickToken() {
    if (fsa) {
      let handle;
      try { [handle] = await window.showOpenFilePicker({ id: "mungyeol-open", types: OPEN_TYPES, multiple: false }); }
      catch (error) { if (error?.name === "AbortError") return null; throw error; }
      if (!handle) return null;
      return register({ name: handle.name, handle });
    }
    const file = await pickWithInput();
    return file ? register({ name: file.name, file }) : null;
  }
  async function open(token) {
    const chosen = token || await pickToken();
    if (!chosen) return { cancelled: true };
    return readDocument(chosen);
  }

  // ---------------------------------------------------------------- 저장
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  async function deflateRaw(raw) {
    if (typeof CompressionStream !== "function") return null;
    try { return await streamBytes(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))); }
    catch { return null; }
  }
  // 데스크톱 hwpx-writer.js의 makeZip과 같은 짜임: 첫 항목(mimetype)은 압축하지 않는다
  async function makeZip(entries, when = new Date()) {
    const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
    const date = (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
    const parts = [], central = [];
    let offset = 0;
    for (const e of entries) {
      const name = utf8(e.name);
      const raw = typeof e.data === "string" ? utf8(e.data) : e.data;
      const crc = crc32(raw);
      const packed = e.store ? null : await deflateRaw(raw);
      const body = packed || raw;
      const method = packed ? 8 : 0;
      const flag = /[^\x20-\x7e]/.test(e.name) ? 0x0800 : 0;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, flag, true); lh.setUint16(8, method, true);
      lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, body.length, true); lh.setUint32(22, raw.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, flag, true); ch.setUint16(10, method, true);
      ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, body.length, true); ch.setUint32(24, raw.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      parts.push(new Uint8Array(lh.buffer), name, body);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + body.length;
    }
    const cd = concat(central);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cd.length, true); end.setUint32(16, offset, true);
    return concat([...parts, cd, new Uint8Array(end.buffer)]);
  }
  function previewPng(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
    return base64ToBytes(canvas.toDataURL("image/png").split(",")[1]);
  }
  function hwpxBytes(html, settings, title) {
    return makeZip(window.MGHwpx.hwpxEntries(html || "", settings || {}, { title }, base64ToBytes, previewPng));
  }
  const textBytes = (text, forceWindows = false) => {
    const win = forceWindows || isWindows;
    return utf8((win ? "\ufeff" : "") + String(text ?? "").replace(/\r?\n/g, win ? "\r\n" : "\n"));
  };

  async function canWrite(handle) {
    if (!handle?.createWritable) return false;
    try {
      const opts = { mode: "readwrite" };
      if (await handle.queryPermission?.(opts) === "granted") return true;
      return await handle.requestPermission?.(opts) === "granted";
    } catch { return false; }
  }
  async function writeHandle(handle, bytes) {
    const writable = await handle.createWritable();
    try { await writable.write(bytes); await writable.close(); }
    catch (error) { await writable.abort?.().catch(noop); throw error; }
  }
  function download(name, bytes, mime) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime || "application/octet-stream" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // 저장 창(크롬·엣지). 고른 이름의 확장자로 형식을 정한다.
  async function pickSave(base, order, kinds) {
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        id: "mungyeol-save",
        suggestedName: `${base}.${order[0]}`,
        excludeAcceptAllOption: true,
        types: order.map((k) => ({ description: kinds[k].name, accept: { [kinds[k].mime]: [`.${k}`] } })),
      });
    } catch (error) {
      if (error?.name === "AbortError") return null;
      throw error;
    }
    const chosen = order.includes(extOf(handle.name)) ? extOf(handle.name) : order[0];
    return { handle, format: chosen, name: handle.name };
  }
  // 내려받기로 저장하는 브라우저에서 ‘다른 이름으로 저장’할 때 형식을 묻는다
  function askFormat(order) {
    if (order.length < 2 || !window.MG?.openSheet) return Promise.resolve(order[0]);
    return new Promise((resolve) => {
      window.MG.openSheet({
        html: `<div class="sheet-body"><div class="sheet-head"><h2>어떤 형식으로 내려받을까요?</h2><p class="lead">이 브라우저에서는 문서를 내려받기 폴더에 저장해요.</p></div>
          <div class="as-list">${order.map((k, i) => `<label class="as-item"><input type="radio" name="format" value="${k}"${i ? "" : " checked"}><span class="as-text"><strong>${esc(SAVE_FORMATS[k].name)}</strong></span></label>`).join("")}</div></div>
          <div class="sheet-foot"><button type="button" class="btn" data-sheet-cancel>취소</button><button type="submit" class="btn primary">내려받기</button></div>`,
        onCancel: () => resolve(null),
        onSubmit: async (data) => { resolve(String(data.get("format") || order[0])); },
      });
    });
  }

  async function save(payload) {
    const current = payload.path || (["docx", "txt"].includes(saveFormatOf(payload.sourcePath)) ? payload.sourcePath : null);
    const keep = !payload.saveAs && current && saveFormatOf(current) ? current : null;
    const offered = Object.keys(SAVE_FORMATS).filter((k) => k !== "docx" || payload.docx?.length);
    const prefer = offered.includes(saveFormatOf(current)) ? saveFormatOf(current) : "hwpx";
    const order = [prefer, ...offered.filter((k) => k !== prefer)];
    const base = safeName(payload.title);
    const bytesFor = (fmt) => {
      if (fmt === "docx") return payload.docx;
      if (fmt === "txt") return textBytes(payload.text);
      return hwpxBytes(payload.hwpxHtml || payload.html, payload.settings, payload.title);
    };
    // 연 파일 그대로 저장(크롬·엣지, 쓸 권한을 받은 경우)
    const entry = keep ? docs.get(keep) : null;
    if (entry?.handle && await canWrite(entry.handle)) {
      const format = saveFormatOf(keep);
      await writeHandle(entry.handle, await bytesFor(format));
      return { path: keep, title: titleOf(entry.name), name: entry.name, format };
    }
    if (fsa) {
      const r = await pickSave(base, order, SAVE_FORMATS);
      if (!r) return { cancelled: true };
      await writeHandle(r.handle, await bytesFor(r.format));
      const token = register({ name: r.name, handle: r.handle });
      return { path: token, title: titleOf(r.name), name: r.name, format: r.format };
    }
    // 내려받기: 연 파일이면 그 이름으로, 아니면 형식을 골라
    const format = keep ? saveFormatOf(keep) : payload.saveAs ? await askFormat(order) : prefer;
    if (!format) return { cancelled: true };
    const name = keep ? nameOf(keep) : `${base}.${format}`;
    download(name, await bytesFor(format), SAVE_FORMATS[format].mime);
    const token = keep || register({ name });
    setTimeout(() => toast(`‘${name}’을 내려받기 폴더에 저장했어요.`), 1600);
    return { path: token, title: titleOf(name), name, format };
  }

  async function exportDocument({ kind, title, html, text, settings }) {
    if (kind === "pdf") {
      // 화면이 쪽 보기를 이미 짜 두었다 → 브라우저 인쇄 창에서 ‘PDF로 저장’을 고른다
      toast("인쇄 창에서 대상(프린터)을 ‘PDF로 저장’으로 바꿔 주세요.");
      await browserPrint();
      return { cancelled: true };
    }
    const k = EXPORTS[kind];
    if (!k) throw new Error("모르는 내보내기 형식이에요");
    const base = safeName(title);
    const bytes = kind === "hwpx" ? await hwpxBytes(html, settings, title)
      : kind === "txt" ? textBytes(text, true)
      : utf8(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title || "")}</title></head><body>${html || ""}</body></html>`);
    if (fsa) {
      const r = await pickSave(base, [kind], EXPORTS);
      if (!r) return { cancelled: true };
      await writeHandle(r.handle, bytes);
      return { path: register({ name: r.name, handle: r.handle }), name: r.name };
    }
    const name = `${base}.${kind}`;
    download(name, bytes, k.mime);
    return { path: register({ name }), name };
  }

  // ---------------------------------------------------------------- 인쇄
  // 인쇄 창이 닫히면(afterprint) 쪽 보기를 되돌린다. afterprint를 안 주는 브라우저도 있어, 인쇄 창 뒤 첫 입력·초점에서도 끝낸다
  function browserPrint() {
    return new Promise((resolve) => {
      let done = false;
      const events = ["focus", "pointerdown", "keydown"];
      const finish = () => {
        if (done) return;
        done = true;
        window.removeEventListener("afterprint", finish);
        for (const e of events) window.removeEventListener(e, finish, true);
        resolve();
      };
      window.addEventListener("afterprint", finish, { once: true });
      setTimeout(finish, 2 * 60 * 1000);
      try { window.print(); } catch { finish(); return; }
      setTimeout(() => { for (const e of events) window.addEventListener(e, finish, true); }, 300);
    });
  }
  async function printDocument() {
    if (window.MGPrint && !await window.MGPrint.androidCommentChoice()) return { cancelled: true };
    const restore = await (window.MGPrint?.beginDocumentPrint || window.MGNotes?.beginPrint)?.();
    try { await browserPrint(); return { ok: true }; }
    finally { restore?.(); }
  }

  // ---------------------------------------------------------------- 자동 저장(IndexedDB)
  let dbTask = null;
  function db() {
    if (!dbTask) dbTask = new Promise((resolve, reject) => {
      const req = indexedDB.open("mungyeol-web", 1);
      req.onupgradeneeded = () => {
        for (const name of ["autosave", "fonts"]) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbTask;
  }
  async function store(mode, work, name = "autosave") {
    const conn = await db();
    return new Promise((resolve, reject) => {
      const tx = conn.transaction(name, mode);
      const req = work(tx.objectStore(name));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  const lockName = (id) => `mungyeol-autosave:${id}`;
  const ownIds = new Set();
  function holdLock(id) {
    if (ownIds.has(id)) return;
    ownIds.add(id);
    // 이 탭이 열려 있는 동안 잠금을 쥔다. 탭이 닫히거나 멈추면 브라우저가 놓는다.
    navigator.locks?.request(lockName(id), () => new Promise(noop)).catch(noop);
  }
  const autosave = {
    async write(record) {
      const id = String(record?.id || "");
      if (!/^[\w-]{1,80}$/.test(id)) return { ok: false };
      if (String(record.html || "").length > 40 * 1024 * 1024) return { ok: false };
      holdLock(id);
      const entry = docs.get(record.path) || docs.get(record.sourcePath);
      const row = {
        app: "문결", kind: "autosave", id, title: record.title || "", path: record.path || null, sourcePath: record.sourcePath || null,
        chartCopyReason: record.chartCopyReason || null, html: record.html || "", settings: record.settings || null, savedAt: Date.now(),
        name: entry?.name || null, handle: entry?.handle || null,
      };
      try { await store("readwrite", (s) => s.put(row)); }
      catch { row.handle = null; await store("readwrite", (s) => s.put(row)); }
      return { ok: true };
    },
    async clear(id) { await store("readwrite", (s) => s.delete(String(id))).catch(noop); return { ok: true }; },
    async list() {
      const rows = await store("readonly", (s) => s.getAll()).catch(() => []);
      let held = null;
      try { held = new Set(((await navigator.locks?.query())?.held || []).map((l) => l.name)); } catch { held = null; }
      return (rows || [])
        .filter((r) => !ownIds.has(r.id) && !(held && held.has(lockName(r.id))))
        .map((r) => ({ id: r.id, title: r.title, path: r.path ? nameOf(r.path) : null, sourcePath: r.sourcePath ? nameOf(r.sourcePath) : null, savedAt: r.savedAt }))
        .sort((a, b) => b.savedAt - a.savedAt);
    },
    async take(id) {
      const row = await store("readonly", (s) => s.get(String(id))).catch(() => null);
      if (!row) return { ok: false };
      await autosave.clear(row.id);
      for (const token of [row.path, row.sourcePath]) {
        if (token && !docs.has(token) && (row.handle || row.name)) docs.set(token, { name: row.name || nameOf(token), handle: row.handle || null });
      }
      const { handle, name, ...rest } = row;
      return { ok: true, ...rest };
    },
    async openInWindow(id) {
      const url = new URL(location.href);
      url.search = "";
      url.searchParams.set("recover", String(id));
      window.open(url.href, "_blank", "noopener");
      return { ok: true };
    },
  };
  async function takePendingRecover() {
    const id = params.get("recover");
    if (!id) return null;
    const url = new URL(location.href);
    url.searchParams.delete("recover");
    history.replaceState(null, "", url.href);
    return id;
  }

  // ---------------------------------------------------------------- 여는 파일 넘겨받기(설치한 앱의 ‘연결 프로그램’)
  const pendingOpen = [];
  let ready = false;
  if ("launchQueue" in window) {
    window.launchQueue.setConsumer((launch) => {
      for (const handle of launch.files || []) {
        if (handle.kind !== "file" || !OPENABLE.includes(extOf(handle.name))) continue;
        const token = register({ name: handle.name, handle });
        if (ready && handlers.has("doc:open-path")) handlers.get("doc:open-path")(token);
        else pendingOpen.push(token);
      }
    });
  }
  async function takePendingOpen() {
    // 설치한 앱으로 파일을 열면 launchQueue가 시작 직후에 파일을 넘긴다 → 잠깐 기다려 받는다
    const installed = matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay)").matches;
    await new Promise((r) => setTimeout(r, installed && "launchQueue" in window ? 200 : 0));
    return pendingOpen.shift() || null;
  }
  document.addEventListener("mg:ready", () => {
    ready = true;
    const open = handlers.get("doc:open-path");
    if (open) for (const token of pendingOpen.splice(0)) open(token);
  }, { once: true });

  // ---------------------------------------------------------------- 글꼴 파일 추가(TTF·OTF를 이 브라우저의 IndexedDB에 둔다)
  // Android FontStore와 같은 규칙으로 이름표(name)·굵기(OS/2)·기울임을 읽는다. 한글 이름(맑은 고딕 등)도 별칭으로 둔다.
  const MAX_FONT = 30 * 1024 * 1024;
  function fontDescriptor(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (at) => dv.getUint16(at), u32 = (at) => dv.getUint32(at);
    if (bytes.length < 12 || !(u32(0) === 0x00010000 || u32(0) === 0x4f54544f)) throw new Error("TTF·OTF 글꼴 파일이 아니에요.");
    const tables = u16(4);
    if (tables < 1 || tables > 4096 || 12 + tables * 16 > bytes.length) throw new Error("글꼴 파일을 읽지 못했어요.");
    let offset = -1, length = 0, os2 = -1, os2Length = 0, head = -1, fvar = -1, fvarLength = 0;
    for (let i = 0; i < tables; i++) {
      const record = 12 + i * 16, tag = u32(record), start = u32(record + 8), size = u32(record + 12);
      if (start + size > bytes.length) continue;
      if (tag === 0x6e616d65 && size >= 6) { offset = start; length = size; }
      else if (tag === 0x4f532f32 && size >= 8) { os2 = start; os2Length = size; }
      else if (tag === 0x68656164 && size >= 46) head = start;
      else if (tag === 0x66766172 && size >= 16) { fvar = start; fvarLength = size; }
    }
    if (offset < 0) throw new Error("글꼴 이름을 찾지 못했어요.");
    const count = u16(offset + 2), strings = u16(offset + 4);
    if (6 + count * 12 > length || strings > length) throw new Error("글꼴 이름을 읽지 못했어요.");
    const aliases = new Set();
    let family = null, best = -1;
    for (let i = 0; i < count; i++) {
      const record = offset + 6 + i * 12;
      const platform = u16(record), language = u16(record + 4), nameId = u16(record + 6), size = u16(record + 8), start = u16(record + 10);
      if ((nameId !== 1 && nameId !== 16) || ![0, 1, 3].includes(platform) || !size || strings + start + size > length) continue;
      const raw = bytes.subarray(offset + strings + start, offset + strings + start + size);
      const value = new TextDecoder(platform === 1 ? "latin1" : "utf-16be").decode(raw).replace(/\p{Cc}/gu, "").trim();
      if (!value || value.length > 200) continue;
      aliases.add(value);
      const score = (nameId === 16 ? 100 : 0) + (platform === 1 ? 0 : 30) + (language === 0x0409 ? 10 : 0);
      if (score > best) { best = score; family = value; }
    }
    if (!family) throw new Error("글꼴 이름을 찾지 못했어요.");
    let weight = os2 < 0 ? 400 : u16(os2 + 4);
    if (weight < 1 || weight > 1000) weight = 400;
    const width = os2 < 0 ? 5 : u16(os2 + 6);
    const stretch = width >= 1 && width <= 9 ? [50, 62.5, 75, 87.5, 100, 112.5, 125, 150, 200][width - 1] : 100;
    const italic = (os2Length >= 64 && (u16(os2 + 62) & 1) !== 0) || (head >= 0 && (u16(head + 44) & 2) !== 0);
    let range = weight;
    if (fvar >= 0 && u16(fvar) === 1) {
      const start = u16(fvar + 4), axes = u16(fvar + 8), stride = u16(fvar + 10);
      if (start >= 16 && stride >= 20 && start + axes * stride <= fvarLength) {
        for (let i = 0; i < axes; i++) {
          const axis = fvar + start + i * stride;
          if (u32(axis) !== 0x77676874) continue;
          const min = Math.ceil(dv.getInt32(axis + 4) / 65536), max = Math.floor(dv.getInt32(axis + 12) / 65536);
          if (min >= 1 && min < max && max <= 1000) range = `${min} ${max}`;
        }
      }
    }
    return { family, name: family, aliases: [...aliases], weight: range, style: italic ? "italic" : "normal", stretch: `${stretch}%`, mime: u32(0) === 0x4f54544f ? "font/otf" : "font/ttf" };
  }
  // 한컴·윈도우 문서의 글꼴(맑은 고딕·함초롬바탕 등)이 이 기기에 없으면 함께 싣는 글꼴로 그린다(맥판의 맥 글꼴 바꿔 그리기와 같은 생각).
  // 문서 속 글꼴 이름은 그대로라 저장한 HWPX를 한글에서 열면 원래 글꼴로 보인다. 진짜 글꼴이 있으면(윈도우 등) 건드리지 않는다.
  const ALIAS_GROUPS = [
    ["sans", ["Malgun Gothic", "맑은 고딕"]], ["sans", ["Malgun Gothic Semilight", "맑은 고딕 Semilight"]],
    ["sans", ["Gulim", "굴림", "GulimChe", "굴림체"]], ["sans", ["New Gulim", "새굴림"]], ["sans", ["Dotum", "돋움", "DotumChe", "돋움체"]],
    ["sans", ["HCR Dotum", "함초롬돋움"]], ["sans", ["Hancom Gothic", "한컴 고딕", "한컴돋움"]], ["sans", ["HYGothic-Medium", "HY중고딕", "한양중고딕", "휴먼고딕"]],
    ["sans", ["HYGothic-Extra", "HY견고딕", "한양견고딕"]], ["sans", ["HYHeadLine-Medium", "HY헤드라인M", "한양헤드라인"]], ["sans", ["HYGraphic-Medium", "HY그래픽M", "한양그래픽"]],
    ["serif", ["HCR Batang", "함초롬바탕"]], ["serif", ["Batang", "바탕", "BatangChe", "바탕체"]], ["serif", ["Gungsuh", "궁서", "GungsuhChe", "궁서체"]],
    ["serif", ["HYSinMyeongJo-Medium", "HY신명조", "한양신명조", "신명조"]], ["serif", ["HYMyeongJo-Extra", "HY견명조", "한양견명조"]],
    ["serif", ["HYGungSo-Bold", "HY궁서B", "한양궁서"]], ["serif", ["Hancom Batang", "한컴바탕", "휴먼명조"]],
  ];
  const fontUrl = (file) => new URL(`bundled-fonts/${encodeURIComponent(file)}`, document.baseURI).href;
  const ALIAS_TARGETS = {
    sans: [["100 900", `url("${fontUrl("PretendardVariable.woff2")}") format("woff2")`]],
    serif: [["100 349", `url("${fontUrl("KoPubWorld Batang Light.ttf")}") format("truetype")`],
      ["350 549", `url("${fontUrl("KoPubWorld Batang Medium.ttf")}") format("truetype")`],
      ["550 1000", `url("${fontUrl("KoPubWorld Batang Bold.ttf")}") format("truetype")`]],
  };
  const fontKey = (name) => String(name).trim().replace(/^["']|["']$/g, "").toLowerCase();
  const aliased = new Set();
  // 설치 여부는 글자 너비로 잰다(앱의 추천 글꼴 점검과 같은 방법). FontFace local() 읽기는 어떤 맥 글꼴(나눔명조)에서 화면이 멈췄다.
  let measure = null;
  function installed(name) {
    if (!measure) measure = document.createElement("canvas").getContext("2d");
    const width = (font) => { measure.font = `32px ${font}`; return measure.measureText("가나다 문결 Aa 123").width; };
    const q = `"${name.replace(/["\\]/g, "")}"`;
    return width(`${q}, monospace`) !== width("monospace") || width(`${q}, serif`) !== width("serif");
  }
  const aliasTask = (async () => {
    const bundled = window.MGBundledFonts;
    if (!bundled || typeof FontFace === "undefined") return;
    ALIAS_GROUPS.forEach(([kind, names]) => {
      if (names.some(installed)) return;
      for (const name of names) {
        for (const [weight, src] of ALIAS_TARGETS[kind]) document.fonts.add(new FontFace(name, src, { weight, style: "normal", display: "swap" }));
        aliased.add(fontKey(name));
      }
    });
    const has = bundled.has;
    bundled.has = (name) => aliased.has(fontKey(name)) || has(name);
  })().catch(noop);
  async function fontList() {
    await aliasTask;
    const rows = await store("readonly", (s) => s.getAll(), "fonts").catch(() => []);
    return {
      fonts: (rows || []).map((r) => ({ ...r.meta, id: r.id, dataUrl: `data:${r.meta.mime};base64,${bytesToBase64(new Uint8Array(r.bytes))}` })),
      systemFamilies: [], systemFaces: [], systemAvailabilityKnown: false,
    };
  }
  function pickFontFiles() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = ".ttf,.otf,font/ttf,font/otf";
      input.style.display = "none";
      let settled = false;
      const done = (list) => { if (settled) return; settled = true; input.remove(); resolve(list); };
      input.addEventListener("change", () => done([...(input.files || [])]));
      input.addEventListener("cancel", () => done([]));
      document.body.append(input);
      input.click();
    });
  }
  async function fontImport() {
    const picked = await pickFontFiles();
    if (!picked.length) return { cancelled: true };
    let added = 0, lastError = null;
    for (const file of picked.slice(0, 20)) {
      try {
        if (!/\.(ttf|otf)$/i.test(file.name)) throw new Error("TTF·OTF 글꼴 파일을 골라 주세요.");
        if (file.size > MAX_FONT) throw new Error("글꼴 파일이 너무 커요(30MB까지).");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const meta = fontDescriptor(bytes);
        const id = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
        await store("readwrite", (s) => s.put({ id, meta, bytes: bytes.buffer }), "fonts");
        added++;
      } catch (error) { lastError = error; }
    }
    if (!added) return { ok: false, error: lastError?.message || "글꼴 파일을 추가하지 못했어요." };
    return { ok: true, ...await fontList() };
  }

  // ---------------------------------------------------------------- 한국어기초사전(국립국어원 API는 브라우저에서 바로 부를 수 있다)
  const DICT_KEY = "mungyeol.web.dict.key";
  const DICT_ERRORS = {
    key: "한국어기초사전 인증키를 먼저 등록해 주세요.",
    key_format: "인증키는 영문과 숫자로 된 32자리입니다.",
    key_invalid: "국립국어원에서 등록되지 않은 인증키라고 응답했습니다.",
    key_suspended: "국립국어원에서 이 키의 사용을 일시 중지했습니다.",
    limit: "오늘 사용할 수 있는 사전 조회 횟수를 모두 썼습니다.",
    query: "조회할 낱말을 1~80자 이내로 입력해 주세요.",
    storage: "브라우저 저장소에 접근하지 못했습니다.",
    timeout: "사전 응답이 늦습니다. 잠시 뒤 다시 시도해 주세요.",
    response: "사전 응답을 읽지 못했습니다.",
    busy: "진행 중인 조회가 끝난 뒤 다시 시도해 주세요.",
    entry: "사전 원문을 열지 못했습니다.",
  };
  const dictError = (code) => ({ ok: false, code, error: DICT_ERRORS[code] || "국립국어원 사전에 연결하지 못했습니다." });
  // 기본 인증키(무료 키, 사용자 허락): 누구나 키 없이 바로 찾게 한다. 웹은 요청 주소에 키가 보이므로 감싸기는 평문 노출만 막는다.
  const BUILTIN_DICT = ["85a242c4f58554d5b542e4","5fc5d235b312c513f52502","446fb59515f455c204d5"];
  const builtinDictKey = (() => { let v; return () => v ??= (() => { try {
    const m = "mungyeol·web";
    const k = BUILTIN_DICT.join("").split("").reverse().join("").match(/../g).map((h, i) => String.fromCharCode(parseInt(h, 16) ^ m.charCodeAt(i % m.length))).join("");
    return /^[0-9A-F]{32}$/i.test(k) ? k : null;
  } catch { return null; } })(); })();
  const userDictKey = () => { try { return localStorage.getItem(DICT_KEY); } catch { return null; } };
  const dictKey = () => userDictKey() || builtinDictKey();
  let dictBusy = false;
  function parseDictionary(xmlText) {
    const xml = new DOMParser().parseFromString(xmlText, "application/xml");
    if (xml.querySelector("parsererror")) return dictError("response");
    const root = xml.documentElement;
    const code = root.querySelector("error_code")?.textContent.trim();
    if (code) return dictError(code === "010" ? "limit" : code === "020" ? "key_invalid" : code === "021" ? "key_suspended" : "response");
    if (root.tagName !== "channel") return dictError("response");
    const totalEl = [...root.children].find((n) => n.tagName === "total");
    const total = Number.parseInt(totalEl?.textContent.trim() || "", 10);
    if (!Number.isFinite(total) || total < 0) return dictError("response");
    const text = (el, tag) => [...el.children].find((n) => n.tagName === tag)?.textContent.trim() || "";
    const items = [...root.children].filter((n) => n.tagName === "item").slice(0, 10).map((item) => ({
      code: text(item, "target_code"), word: text(item, "word"), pos: text(item, "pos"), homonym: text(item, "sup_no"),
      senses: [...item.children].filter((n) => n.tagName === "sense").slice(0, 64).map((s) => ({ order: text(s, "sense_order"), definition: text(s, "definition") })),
    })).filter((x) => /^[0-9]{1,12}$/.test(x.code) && x.word);
    if (total > 0 && !items.length) return dictError("response");
    return { ok: true, total, items };
  }
  const dictionary = Object.freeze({
    status: async () => ({ configured: !!dictKey(), builtin: !userDictKey() }),
    clearKey: async () => { try { localStorage.removeItem(DICT_KEY); } catch { return dictError("storage"); } return { ok: true, configured: !!builtinDictKey(), builtin: true }; },
    saveKey: async (key) => {
      const value = String(key || "").trim();
      if (!/^[0-9A-Fa-f]{32}$/.test(value)) return dictError("key_format");
      try { localStorage.setItem(DICT_KEY, value); } catch { return dictError("storage"); }
      return { ok: true, configured: true };
    },
    search: async (word) => {
      const key = dictKey();
      if (!key) return dictError("key");
      const q = String(word || "").trim();
      if (!q || [...q].length > 80 || /\p{Cc}/u.test(q)) return dictError("query");
      if (dictBusy) return dictError("busy");
      dictBusy = true;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const url = `https://krdict.korean.go.kr/api/search?part=word&sort=dict&num=10&translated=n&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`;
        const res = await fetch(url, { signal: controller.signal, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
        if (res.status === 429) return dictError("limit");
        if (!res.ok) return dictError("network");
        const body = await res.text();
        if (body.length > 2 * 1024 * 1024) return dictError("response");
        return parseDictionary(body);
      } catch (error) {
        return dictError(error?.name === "AbortError" ? "timeout" : "network");
      } finally { clearTimeout(timer); dictBusy = false; }
    },
    openEntry: async (code) => {
      if (!/^[0-9]{1,12}$/.test(String(code))) return dictError("entry");
      window.open(`https://krdict.korean.go.kr/dicSearch/SearchView?ParaWordNo=${code}`, "_blank", "noopener,noreferrer");
      return { ok: true };
    },
  });

  // ---------------------------------------------------------------- AI(web-ai.js)·그림·소리 자료
  const cloud = window.createMungyeolWebCloud ? window.createMungyeolWebCloud() : null;
  function openExternal(url) {
    let u;
    try { u = new URL(String(url)); } catch { return Promise.resolve({ ok: false, error: "주소가 올바르지 않아요." }); }
    if (!["https:", "http:", "mailto:"].includes(u.protocol)) return Promise.resolve({ ok: false, error: "열 수 없는 주소예요." });
    window.open(u.href, "_blank", "noopener,noreferrer");
    return Promise.resolve({ ok: true });
  }
  function call(operation, args = {}) {
    if (operation === "external") return openExternal(args?.url);
    if (!cloud) return Promise.resolve({ ok: false, error: "웹 버전에서는 이 AI 기능을 쓸 수 없어요." });
    return cloud.handle(operation, args || {});
  }
  // cloud-media.js는 그림·소리를 /cloud-media/<표>로 받아 간다 → 이 탭 안에서 바로 돌려준다
  if (cloud?.mediaResponse) {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
      const m = /^\/cloud-media\/([0-9a-f]{32})$/.exec(raw || "");
      if (m) {
        const res = cloud.mediaResponse(m[1]);
        return res ? Promise.resolve(res) : Promise.reject(new TypeError("그림·소리 자료가 만료됐어요."));
      }
      return nativeFetch(input, init);
    };
  }
  // 휴대폰 안 AI(Gemini Nano)는 Android에만 있어 웹에서는 목록에서 뺀다.
  const ai = window.createMungyeolCloudAI && cloud ? window.createMungyeolCloudAI(call, { device: false })
    : { supported: false, status: async () => ({ ready: false, providers: [] }), ask: () => Promise.resolve({ ok: false }), cancel: noop, team: () => Promise.resolve({ ok: false }) };

  // ---------------------------------------------------------------- 창
  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });
  const dark = matchMedia("(prefers-color-scheme: dark)");

  // 홈 화면 앱·오프라인: 게시한 주소(https)에서만 서비스 워커를 둔다(로컬 점검은 늘 새 파일로)
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(noop), { once: true });
  }

  // 일부 WebKit에서는 작은 배율에서 본문만 최소 글자 크기로 커진다.
  // 해당 브라우저에서만 문서를 원래 크기로 배치한 뒤 종이 전체를 축소한다.
  let enlargesText, paperSizeObserver;
  function syncPaperScale(paper, zoom) {
    if (enlargesText == null && zoom < 1) {
      const probe = document.createElement("span");
      probe.style.cssText = "position:fixed;visibility:hidden;font-size:12px;zoom:.4";
      probe.textContent = "가";
      document.body.append(probe);
      enlargesText = parseFloat(getComputedStyle(probe).fontSize) > 12.1;
      probe.remove();
    }
    if (!enlargesText) return;
    const wrap = paper.parentElement;
    const shrink = zoom < 1;
    wrap.classList.toggle("web-scale-page", shrink);
    if (!shrink) {
      paperSizeObserver?.disconnect();
      for (const key of ["--web-scale","--web-dx","--web-dy"]) paper.style.removeProperty(key);
      return;
    }
    paper.style.setProperty("--web-scale", String(zoom));
    const adjust = () => {
      if (!wrap.classList.contains("web-scale-page")) return;
      const delta = Number(paper.style.zoom) - 1;
      const w = paper.offsetWidth, h = paper.offsetHeight;
      paper.style.setProperty("--web-dx", w * delta + "px");
      paper.style.setProperty("--web-dy", h * delta + "px");
    };
    adjust();
    paperSizeObserver ??= new ResizeObserver(() => requestAnimationFrame(adjust));
    paperSizeObserver.observe(paper, {box:"border-box"});
  }

  window.mungyeol = Object.freeze({
    platform: "web",
    syncPaperScale,
    info: async () => ({ version: VERSION, dark: dark.matches, shot: params.has("shot"), openingExternal: false, windows: 1 }),
    fonts: Object.freeze({ list: fontList, import: fontImport }),
    dictionary,
    autosave: Object.freeze(autosave),
    takePendingRecover,
    takePendingOpen,
    fullscreen: async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch { /* 전체 화면을 막은 브라우저 */ }
    },
    setDirty: (value) => { dirty = !!value; },
    closeNow: () => { dirty = false; window.close(); },
    openExternal,
    openDocumentLink: (url) => /^https?:/i.test(String(url)) ? openExternal(url) : Promise.resolve({ ok: false, error: "웹 주소만 열 수 있어요." }),
    pathForFile: (file) => (file?.name && OPENABLE.includes(extOf(file.name)) ? register({ name: file.name, file }) : null),
    on: (event, handle) => { if (typeof handle === "function") handlers.set(event, handle); },
    doc: Object.freeze({
      open,
      save,
      export: exportDocument,
      print: printDocument,
    }),
    ai,
    speech: ai.speech,
    mm: { pick: cancel },
  });
})();
