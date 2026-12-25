"use strict";
const $app = document.getElementById("app");
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null && k !== false));
  return n;
};
const rid = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join("");
const TYPES = { choice: "選擇題", ranking: "排序題", wordcloud: "文字雲" };
const LETTERS = "ABCDEFGHIJ";

/* ---------- 儲存 ----------
   題目存在投影片裡（跟著 .pptx 走）；教室代碼與主持金鑰只存在這台電腦，
   所以把教材檔交給別人，對方也拿不到你的教室。 */
let office = null, view = "edit";
const local = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};
const settings = {
  get(k) { return office ? office.document.settings.get(k) : JSON.parse(local.get("mlive.set." + k) || "null"); },
  set(k, v) {
    if (!office) { local.set("mlive.set." + k, JSON.stringify(v)); return Promise.resolve(); }
    office.document.settings.set(k, v);
    return new Promise((ok, no) => office.document.settings.saveAsync((r) =>
      r.status === "succeeded" ? ok() : no(new Error(r.error?.message || "存檔失敗"))));
  },
};

/* ---------- 狀態與連線 ---------- */
let def = null;         // 投影片上的題目設定
let res = null;         // 最新結果 { run, live, q, tally }
let room = null;        // { code, key }
let msg = "", editing = false, stop = null, opening = null;

const isLive = () => !!res?.q && res.live === def?.qid;
const visible = () => document.visibilityState !== "hidden";
const say = (m) => { msg = m; paint(); };

const store = {
  get() { try { return JSON.parse(local.get("mlive.room") || "null") || settings.get("room"); } catch { return null; } },
  async set(v) { if (!local.set("mlive.room", JSON.stringify(v))) await settings.set("room", v); },
};
function ensureRoom() {
  opening ??= Live.open(store).then((r) => { room = r; msg = ""; }, (e) => { opening = null; throw e; });
  return opening;
}
async function connect() { // 監看目前這一題，題目換了就重新監看
  stop?.(); stop = null; res = null;
  try {
    await ensureRoom();
    paint();
    if (!def) return;
    stop?.();
    stop = Live.watch(def.qid, (r) => { res = r; paint(); }, () => say("讀不到結果，請重新開啟簡報"));
  } catch (e) {
    console.error(e);
    say(/金鑰|教室/.test(e.message) ? e.message : "連不上資料庫，請檢查網路");
    setTimeout(connect, 5000);
  }
}
async function act(a) {
  const slow = setTimeout(() => say("網路不穩，連上後會自動套用"), 6000);
  try { await ensureRoom(); await Live.act(a); msg = ""; }
  catch (e) { console.error(e); msg = /尚未開始/.test(e.message) ? e.message : "沒有套用成功，請再按一次"; }
  clearTimeout(slow);
  paint();
}
const goLive = (start) => act({ action: "live", question: def, open: def.auto !== false, reveal: !!def.instant, start: !!start });

/* ---------- 放映畫面 ---------- */
const BASE = new URL(".", location.href);
let qrFor = "", qrSVG = "";
function qr() {
  const u = `${BASE.href}?${room.code}`;
  if (qrFor !== u) {
    const q = qrcode(0, "M");
    q.addData(u); q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    qrSVG = `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="作答網址 QR code"><path fill="#2E2A2B" d="${d}"/></svg>`;
    qrFor = u;
  }
  return qrSVG;
}

let stage = null; // 重複使用同一組 DOM，長條才會平順延伸
function buildStage() {
  const s = {
    q: el("h1", { className: "q" }), body: el("div", { className: "body" }),
    qr: el("div", { className: "qr" }), url: el("p", { className: "url" }), room: el("p", { className: "room" }),
    count: el("div", { className: "count" }), dot: el("span", { className: "dot" }), st: el("span"),
    ctl: el("div", { className: "ctl" }),
  };
  s.root = el("div", { className: "stage" },
    el("div", { className: "main" }, s.q, s.body),
    el("div", { className: "side" }, s.qr, s.url, s.room, s.count, el("p", {}, s.dot, s.st)),
    s.ctl);
  return s;
}

function button(text, fn, cls = "") {
  const b = el("button", { type: "button", textContent: text, className: cls });
  b.onclick = () => { b.blur(); fn(b); };
  return b;
}
function twice(text, sure, fn) { // Office 內不能用 confirm()，改成按兩次
  return button(text, (b) => {
    if (b.dataset.sure) return fn();
    b.dataset.sure = 1; b.textContent = sure; b.classList.add("sure");
    holdCtl = Date.now() + 4000;
    setTimeout(() => { holdCtl = 0; ctlSig = ""; paint(); }, 4000);
  });
}
let ctlSig = "", holdCtl = 0;
function controls(s) {
  if (Date.now() < holdCtl) return;
  const live = isLive(), q = res?.q;
  const hidden = q?.hidden?.length || 0;
  const sig = JSON.stringify([live, q?.open, q?.reveal, !!q, hidden, view, msg, !!res?.tally?.n]);
  if (sig === ctlSig) return;
  ctlSig = sig;
  const set = (o) => { holdCtl = 0; ctlSig = ""; act({ action: "set", qid: def.qid, ...o }); };
  s.ctl.replaceChildren(...[
    !live ? button(view === "read" ? "讓手機切到這一題" : "開放作答", () => goLive(view !== "read"), "main")
      : q.open ? button("停止作答", () => set({ open: false }), "main") : button(res.tally?.n ? "重新開放" : "開放作答", () => set({ open: true }), "main"),
    q && button(q.reveal ? "隱藏結果" : "顯示結果", () => set({ reveal: !q.reveal }), "main"),
    hidden > 0 && button(`復原隱藏的 ${hidden} 個詞`, () => set({ hidden: [] })),
    q && !!res.tally?.n && twice("清空這一題", "再按一次，清空這一題的作答", () => set({ reset: true })),
    twice("開新場次", "再按一次，所有題目重新計算", () => { holdCtl = 0; ctlSig = ""; act({ action: "newrun" }).then(() => view === "read" && goLive(false)); }),
    view !== "read" && button("編輯題目", () => { editing = true; edit(def); }),
    view !== "read" && button("匯出結果", exportPage),
    el("span", { className: "msg", textContent: msg }),
  ].filter(Boolean));
}

function exportPage() {
  const u = `${BASE.href}results.html#code=${room.code}&key=${room.key}`;
  try { if (office?.ui?.openBrowserWindow) return office.ui.openBrowserWindow(u); } catch { /* 舊版 Office */ }
  window.open(u, "_blank");
}

function rows(s) {
  const q = res?.q, t = res?.tally, show = !!q?.reveal;
  const rank = def.type === "ranking";
  let items = def.options.map((o, i) => ({ ...o, no: LETTERS[i], ...(t?.items?.find((x) => x.id === o.id) || {}) }));
  let max = 0;
  if (show) {
    if (rank) {
      if (t?.n) items = items.sort((a, b) => a.avg - b.avg);
      items.forEach((x) => { x.score = t?.n ? (items.length - x.avg) / (items.length - 1) : 0; });
    } else items.forEach((x) => { x.score = t?.n ? x.n / t.n : 0; });
    max = Math.max(...items.map((x) => x.score));
  }
  let box = s.body.querySelector(".rows");
  const key = `${show}|${items.map((i) => i.id).join()}|${def.qid}`;
  if (!box || box.dataset.key !== key) {
    box = el("div", { className: "rows" + (show ? " res" : "") + (items.length > 6 ? " tight" : "") });
    box.dataset.key = key;
    box.append(...items.map((x) => el("div", { className: "row" },
      el("span", { className: "no" }), el("span", { className: "t", textContent: x.t }),
      show && el("span", { className: "v" }), show && el("div", { className: "b" }, el("i")))));
    s.body.replaceChildren(box);
  }
  [...box.children].forEach((r, i) => {
    const x = items[i];
    r.querySelector(".no").textContent = show && rank ? (t?.n ? i + 1 : "") : x.no;
    if (!show) return;
    r.classList.toggle("lead", max > 0 && x.score === max);
    const v = r.querySelector(".v");
    if (!t?.n) v.textContent = "";
    else if (rank) v.replaceChildren(x.avg.toFixed(1), el("small", { textContent: "平均名次" }));
    else v.replaceChildren(`${Math.round(x.score * 100)}%`, el("small", { textContent: `${x.n} 人` }));
    requestAnimationFrame(() => { r.querySelector("i").style.width = `${x.score * 100}%`; });
  });
}

/* 文字雲：由大到小沿螺旋線找空位，放不下就整體縮小再排 */
const ctx = document.createElement("canvas").getContext("2d");
function layout(words, W, H, base) {
  const max = words[0].n, family = getComputedStyle(document.body).fontFamily;
  for (let k = 1.5; k > 0.12; k *= 0.9) {
    const put = [];
    const ok = words.every((w) => {
      const size = base * k * (max === 1 ? 1.5 : 0.85 + 2.65 * Math.pow((w.n - 1) / (max - 1), 0.75));
      ctx.font = `700 ${size}px ${family}`;
      const bw = ctx.measureText(w.w).width + size * 0.34, bh = size * 1.22;
      if (bw > W || bh > H) return false;
      for (let a = 0; a < 260; a += 0.16) {
        const r = a * Math.min(W, H) / 330;
        const x = W / 2 + r * Math.cos(a) * (W / H) * 0.92, y = H / 2 + r * Math.sin(a);
        if (x - bw / 2 < 0 || x + bw / 2 > W || y - bh / 2 < 0 || y + bh / 2 > H) continue;
        if (put.every((p) => Math.abs(p.x - x) * 2 >= p.bw + bw || Math.abs(p.y - y) * 2 >= p.bh + bh)) {
          put.push({ ...w, x, y, bw, bh, size });
          return true;
        }
      }
      return false;
    });
    if (ok) return put;
  }
  return null;
}
function cloud(s, force) {
  const q = res?.q, all = (res?.tally?.words || []).filter((w) => !w.hidden);
  if (!q?.reveal || !all.length) {
    const text = !q?.reveal && res?.tally?.n ? `已收到 ${res.tally.words.length} 個不同的詞` : "請用手機掃右側 QR code，輸入你的答案";
    if (s.body.firstChild?.className !== "wait") s.body.replaceChildren(el("p", { className: "wait" }));
    s.body.firstChild.textContent = text;
    return;
  }
  let box = s.body.querySelector(".cloud");
  if (!box) { box = el("div", { className: "cloud" }); s.body.replaceChildren(box); }
  const W = box.clientWidth, H = box.clientHeight;
  if (!W || !H) return;
  const sig = JSON.stringify([W, H, all.map((w) => [w.k, w.n])]);
  if (!force && box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  const u = Math.min(innerWidth / 100, innerHeight * 0.0178);
  let put = null;
  for (let n = Math.min(all.length, 70); n > 0 && !put; n = Math.floor(n * 0.8)) put = layout(all.slice(0, n), W, H, 2.6 * u);
  if (!put) return;
  const old = new Map([...box.children].map((b) => [b.dataset.k, b]));
  const top = put[0].n, second = put.find((w) => w.n < top)?.n;
  put.forEach((w) => {
    const b = old.get(w.k) || el("button", { type: "button", title: "點一下可以隱藏這個詞" });
    old.delete(w.k);
    b.dataset.k = w.k;
    b.textContent = w.w;
    b.className = top > 1 && w.n === top ? "a" : top > 1 && w.n === second ? "b" : "";
    Object.assign(b.style, { left: w.x + "px", top: w.y + "px", fontSize: w.size + "px" });
    b.onclick = () => { b.blur(); act({ action: "set", qid: def.qid, hidden: [...(res.q.hidden || []), w.k] }); };
    if (!b.isConnected) box.append(b);
  });
  old.forEach((b) => b.remove());
}

function fit(s) { // 選項少就放大、選項多就縮小，直到剛好放得下
  s.root.style.setProperty("--qk", 1);
  s.root.style.setProperty("--k", 1);
  const h = s.root.clientHeight;
  for (let k = 1; s.q.offsetHeight > h * 0.27 && k > 0.5; k -= 0.06) s.root.style.setProperty("--qk", k);
  const box = s.body.querySelector(".rows");
  for (let k = 1.24; box && k > 0.36; k -= 0.04) {
    s.root.style.setProperty("--k", k);
    if (box.scrollHeight <= box.clientHeight + 1) break;
  }
}

let fitSig = "";
function paint(force) {
  if (editing) return;
  if (!def) return picker();
  document.body.classList.toggle("dark", def.theme === "dark");
  if (!stage || !stage.root.isConnected) { stage = buildStage(); $app.replaceChildren(stage.root); ctlSig = fitSig = ""; }
  const s = stage, q = res?.q;
  s.q.textContent = def.title;
  if (room) {
    if (s.qr.dataset.c !== room.code) { s.qr.innerHTML = qr(); s.qr.dataset.c = room.code; }
    s.url.textContent = (BASE.host + BASE.pathname).replace(/\/$/, "");
    s.room.textContent = room.code;
  }
  s.count.textContent = res?.tally?.n ?? 0;
  const open = isLive() && q.open;
  s.dot.classList.toggle("on", open);
  s.st.textContent = open ? "人已作答" : isLive() ? "人已作答，已停止" : q ? "人已作答" : "人作答，尚未開始";
  controls(s);
  if (def.type !== "wordcloud") rows(s);
  const sig = [innerWidth, innerHeight, def.qid, !!q?.reveal, s.ctl.offsetHeight].join();
  if (force || sig !== fitSig) { fitSig = sig; fit(s); }
  if (def.type === "wordcloud") cloud(s, force);
}

/* ---------- 編輯畫面 ---------- */
const ICON = {
  choice: '<path fill="#B9B5B6" d="M0 6h38v9H0zM0 33h24v9H0z"/><path fill="#00A29A" d="M0 19.5h64v9H0z"/>',
  ranking: '<path fill="#00A29A" d="M0 33h64v9H0z" transform="translate(0 -27)"/><path fill="#B9B5B6" d="M0 19.5h46v9H0zM0 33h28v9H0z"/>',
  wordcloud: '<path fill="#00A29A" d="M10 17h44v13H10z"/><path fill="#B9B5B6" d="M0 34h26v7H0zM30 34h20v7H30zM22 6h30v7H22zM2 6h14v7H2z"/>',
};
const ABOUT = { choice: "單選或複選，看人數與比例", ranking: "全班排出順序，看平均名次", wordcloud: "自由填詞，越多人填字越大" };
function picker() {
  document.body.classList.remove("dark");
  const three = el("div", { className: "three" }, ...Object.keys(TYPES).map((t) => {
    const b = el("button", { type: "button" });
    b.innerHTML = `<svg viewBox="0 0 64 48" aria-hidden="true">${ICON[t]}</svg>`;
    b.append(el("b", { textContent: TYPES[t] }), el("small", { textContent: ABOUT[t] }));
    b.onclick = () => { editing = true; edit({ type: t, title: "", options: [], max: t === "wordcloud" ? 3 : 1, auto: true, instant: t === "wordcloud", theme: "light" }); };
    return b;
  }));
  $app.replaceChildren(el("div", { className: "pick" }, el("h2", { textContent: "這一頁要問什麼？" }), three));
  stage = null;
}

function edit(from) {
  document.body.classList.remove("dark");
  const d = structuredClone(from);
  while (d.options.length < 3 && !from.qid) d.options.push({ id: rid(3), t: "" });
  const box = el("div", { className: "edit" });
  const err = el("span", { className: "err" });
  const check = (label, k) => {
    const c = el("input", { type: "checkbox", checked: !!d[k] });
    c.onchange = () => { d[k] = c.checked; };
    return el("label", { className: "chk" }, c, label);
  };
  const draw = (focus) => {
    const seg = el("div", { className: "seg" }, ...Object.entries(TYPES).map(([t, name]) => {
      const b = el("button", { type: "button", textContent: name });
      b.setAttribute("aria-pressed", d.type === t);
      b.onclick = () => {
        if (d.type === t) return;
        d.type = t; d.max = t === "wordcloud" ? 3 : 1; d.instant = t === "wordcloud";
        while (t !== "wordcloud" && d.options.length < 2) d.options.push({ id: rid(3), t: "" });
        draw();
      };
      return b;
    }));
    const title = el("textarea", { id: "ti", value: d.title, maxLength: 120, rows: 2, placeholder: d.type === "wordcloud" ? "例如：用一個詞形容你最近的簡報" : "例如：準備簡報時，你最花時間的是哪一段？" });
    title.oninput = () => { d.title = title.value; };
    const parts = [el("h2", { textContent: from.qid ? "編輯題目" : "新增題目" }), seg, el("label", { htmlFor: "ti", textContent: "題目" }), title];

    if (d.type !== "wordcloud") {
      parts.push(el("div", { className: "lab", textContent: "選項" }));
      const inputs = [];
      d.options.forEach((o, i) => {
        const n = el("input", { type: "text", value: o.t, maxLength: 60 });
        n.setAttribute("aria-label", `選項 ${LETTERS[i]}`);
        n.oninput = () => { o.t = n.value; };
        n.onpaste = (e) => { // 從 Word 或 Excel 一次貼多行，自動拆成多個選項
          const lines = (e.clipboardData?.getData("text") || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          if (lines.length < 2) return;
          e.preventDefault();
          o.t = lines[0].slice(0, 60);
          d.options.splice(i + 1, 0, ...lines.slice(1).map((t) => ({ id: rid(3), t: t.slice(0, 60) })));
          d.options = d.options.filter((x, j) => x.t.trim() || j <= i).slice(0, 10);
          draw();
        };
        n.onkeydown = (e) => {
          if (e.key !== "Enter" || e.isComposing) return;
          e.preventDefault();
          if (i < d.options.length - 1) inputs[i + 1].focus(); else if (d.options.length < 10) add.click();
        };
        inputs.push(n);
        const up = el("button", { type: "button", textContent: "上移", disabled: i === 0 });
        up.onclick = () => { d.options.splice(i - 1, 0, d.options.splice(i, 1)[0]); draw(); };
        const del = el("button", { type: "button", textContent: "刪除", disabled: d.options.length <= 2 });
        del.onclick = () => { d.options.splice(i, 1); d.max = Math.min(d.max, d.options.length); draw(); };
        parts.push(el("div", { className: "op" }, el("span", { textContent: LETTERS[i] }), n, up, del));
      });
      const add = el("button", { type: "button", className: "link", textContent: "新增選項", hidden: d.options.length >= 10 });
      add.onclick = () => { d.options.push({ id: rid(3), t: "" }); draw(d.options.length - 1); };
      parts.push(add, el("p", { className: "tip", textContent: "最多 10 個。可以一次貼上多行文字，會自動分成多個選項。" }));
      if (focus != null) setTimeout(() => inputs[focus]?.focus());
    }

    const cols = el("div", { className: "cols" });
    if (d.type !== "ranking") {
      const top = d.type === "wordcloud" ? 5 : d.options.length;
      const sel = el("select", { id: "mx" }, ...Array.from({ length: top }, (_, i) => el("option", { value: i + 1, textContent: d.type === "wordcloud" ? `${i + 1} 個詞` : i ? `最多 ${i + 1} 項` : "單選" })));
      sel.value = d.max;
      sel.onchange = () => { d.max = +sel.value; };
      cols.append(el("div", {}, el("label", { htmlFor: "mx", textContent: "每人可填" }), sel));
    }
    const th = el("select", { id: "th" }, el("option", { value: "light", textContent: "白底" }), el("option", { value: "dark", textContent: "深灰底" }));
    th.value = d.theme;
    th.onchange = () => { d.theme = th.value; };
    cols.append(el("div", {}, el("label", { htmlFor: "th", textContent: "底色" }), th));
    parts.push(cols, el("div", { className: "lab", textContent: "放映時" }),
      check("進到這一頁就自動開放作答", "auto"),
      check("作答時同步顯示結果（取消勾選，就等你按「顯示結果」才公布）", "instant"));

    const save = el("button", { type: "button", className: "save", textContent: "完成" });
    save.onclick = async () => {
      const opts = d.type === "wordcloud" ? [] : d.options.map((o) => ({ id: o.id, t: o.t.trim() })).filter((o) => o.t);
      const t = d.title.replace(/\s+/g, " ").trim();
      if (!t) { err.textContent = "請先輸入題目。"; return title.focus(); }
      if (d.type !== "wordcloud" && opts.length < 2) { err.textContent = "至少要有兩個選項。"; return; }
      if (new Set(opts.map((o) => o.t)).size !== opts.length) { err.textContent = "有重複的選項，請修改其中一個。"; return; }
      const next = { ...d, title: t, options: opts, max: d.type === "choice" ? Math.min(d.max, opts.length) : d.max };
      // 題目內容有改就換新的題目代碼。複製投影片再改題目時，兩頁的作答才不會混在一起。
      const body = (x) => JSON.stringify([x.type, x.title, x.options, x.max]);
      next.qid = from.qid && body(from) === body(next) ? from.qid : rid(10);
      save.disabled = true;
      try {
        await settings.set("q", next);
        def = next; editing = false; stage = null; res = null;
        paint(); connect();
      } catch (e) { save.disabled = false; err.textContent = "沒有存成功：" + e.message; }
    };
    const back = el("button", { type: "button", className: "link", textContent: "取消" });
    back.onclick = () => { editing = false; stage = null; paint(); };
    parts.push(el("div", { className: "end" }, save, back, err));
    box.replaceChildren(...parts);
  };
  draw();
  $app.replaceChildren(box);
  stage = null;
  if (!from.qid) box.querySelector("textarea").focus();
}

/* ---------- 啟動 ---------- */
let entered = false;
function enter() { // 放映中且真的看得到這一頁時，手機才切到這一題
  if (view !== "read" || !def || entered || !visible()) return;
  entered = true;
  editing = false;
  goLive(false);
}
function setView(v) {
  view = v === "read" ? "read" : "edit";
  if (view === "edit") entered = false;
  ctlSig = "";
  paint();
  enter();
}

addEventListener("resize", () => paint(true));
document.addEventListener("visibilitychange", () => {
  if (!visible()) { entered = false; return; }
  enter();
});
// 點過元件之後，鍵盤與簡報筆的翻頁會送到這裡，轉交給 PowerPoint
addEventListener("keydown", (e) => {
  if (view !== "read" || !office || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const onButton = e.target.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ");
  const to = onButton ? null : { PageDown: "Next", ArrowRight: "Next", ArrowDown: "Next", " ": "Next", Enter: "Next",
    PageUp: "Previous", ArrowLeft: "Previous", ArrowUp: "Previous", Backspace: "Previous" }[e.key];
  if (!to) return;
  e.preventDefault();
  office.document.goToByIdAsync(Office.Index[to], Office.GoToType.Index);
});

(async function boot() {
  try {
    const info = await Promise.race([window.Office?.onReady?.() ?? null, new Promise((r) => setTimeout(r, 6000, null))]);
    if (info?.host) office = Office.context;
  } catch { office = null; }
  def = settings.get("q");
  if (typeof def === "string") { try { def = JSON.parse(def); } catch { def = null; } }
  if (def && !def.qid) def = null;
  if (office) {
    office.document.getActiveViewAsync((r) => setView(r.status === "succeeded" ? r.value : "edit"));
    office.document.addHandlerAsync(Office.EventType.ActiveViewChanged, (e) => setView(e.activeView));
  } else setView(new URLSearchParams(location.search).has("show") ? "read" : "edit");
  paint();
  connect();
  Live.onConnection((ok) => say(ok ? "" : "網路中斷，重新連線中"));
})();
