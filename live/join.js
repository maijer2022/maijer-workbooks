"use strict";
const $main = document.getElementById("main");
const $room = document.getElementById("room");
const mem = {};
const ls = {
  get(k) { try { return localStorage.getItem(k) ?? mem[k] ?? null; } catch { return mem[k] ?? null; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch { /* 無痕模式 */ } },
};
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
};

let pid = ls.get("mlive.pid");
if (!/^[a-z0-9]{20}$/.test(pid || "")) {
  pid = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => (b % 36).toString(36)).join("");
  ls.set("mlive.pid", pid);
}

const code = (location.search.match(/^\?(\d{4,5})(?:&|$)/) || [])[1];
let data = null, shown = "", editing = false, busy = false;

const voteKey = (q) => `mlive.a.${code}.${q.key}`;
const myAnswer = (q) => { try { return JSON.parse(ls.get(voteKey(q))); } catch { return null; } };

function askCode(message) {
  $room.textContent = "";
  const input = el("input", { className: "code", inputMode: "numeric", maxLength: 5, autocomplete: "off" });
  input.setAttribute("aria-label", "教室代碼");
  const err = el("p", { className: "err", textContent: message || "" });
  const go = el("button", { className: "go", textContent: "進入教室" });
  const form = el("form", {},
    el("h1", { textContent: "輸入教室代碼" }),
    el("p", { className: "hint", textContent: "代碼在大螢幕的 QR code 下方。" }),
    input, err, el("div", { className: "bar" }, go));
  form.onsubmit = (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (/^\d{4,5}$/.test(v)) location.search = "?" + v;
    else err.textContent = "代碼是 4 位數字。";
  };
  $main.replaceChildren(form);
}

function note(title, hint, ...rest) {
  $main.replaceChildren(...[el("h1", { textContent: title }), hint && el("p", { className: "hint", textContent: hint }), ...rest].filter(Boolean));
}

function form(q) {
  const start = myAnswer(q) || [];
  let pick = q.type === "wordcloud" ? [] : start.filter((id) => q.options.some((o) => o.id === id));
  const err = el("p", { className: "err" });
  const go = el("button", { className: "go", type: "submit", textContent: "送出" });
  const f = el("form");
  let read, hint, body;

  if (q.type === "wordcloud") {
    hint = q.max > 1 ? `最多填 ${q.max} 個詞，每個 20 字以內。` : "填一個詞，20 字以內。";
    const inputs = Array.from({ length: q.max }, (_, i) => {
      const n = el("input", { className: "word", maxLength: 20, value: start[i] || "", autocomplete: "off", enterKeyHint: i < q.max - 1 ? "next" : "send",
        placeholder: q.max > 1 ? `第 ${i + 1} 個詞` : "在這裡輸入" });
      n.setAttribute("aria-label", `第 ${i + 1} 個詞`);
      n.oninput = () => { go.disabled = !read().length; };
      return n;
    });
    read = () => inputs.map((n) => n.value.trim()).filter(Boolean);
    body = el("div", {}, ...inputs);
    go.disabled = !read().length;
  } else {
    const rank = q.type === "ranking";
    hint = rank ? "依照你心中的順序，從第 1 名開始逐一點選。再點一次可以取消。"
      : q.max > 1 ? `最多選 ${q.max} 項。` : "選一項。";
    const btns = q.options.map((o) => {
      const b = el("button", { type: "button", className: "opt" }, el("span", { className: "mark" }), el("span", { textContent: o.t }));
      b.onclick = () => {
        err.textContent = "";
        const at = pick.indexOf(o.id);
        if (rank) {
          if (at >= 0) pick.splice(at, 1);
          else pick.push(o.id);
          const left = q.options.filter((x) => !pick.includes(x.id));
          if (at < 0 && left.length === 1) pick.push(left[0].id); // 剩一項就是最後一名
        } else if (at >= 0) pick.splice(at, 1);
        else if (q.max === 1) pick = [o.id];
        else if (pick.length < q.max) pick.push(o.id);
        else err.textContent = `最多選 ${q.max} 項，請先取消一項。`;
        paint();
      };
      return b;
    });
    const paint = () => {
      btns.forEach((b, i) => {
        const at = pick.indexOf(q.options[i].id);
        b.classList.toggle("on", at >= 0);
        b.setAttribute("aria-pressed", at >= 0);
        b.firstChild.textContent = at < 0 ? "" : rank ? at + 1 : "✓";
      });
      go.disabled = rank ? pick.length !== q.options.length : !pick.length;
      if (rank) go.textContent = go.disabled ? `已排 ${pick.length}／${q.options.length}` : "送出";
    };
    read = () => pick;
    body = el("ul", { className: "opts" + (!rank && q.max > 1 ? " many" : "") }, ...btns.map((b) => el("li", {}, b)));
    paint();
  }

  f.append(el("h1", { textContent: q.title }), el("p", { className: "hint", textContent: hint }), body, err, el("div", { className: "bar" }, go));
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || go.disabled) return;
    busy = true; go.disabled = true; go.textContent = "送出中";
    // 斷線時 Firebase 會留著這筆，連上後自動補送
    const slow = setTimeout(() => { err.textContent = "網路不穩，連上後會自動送出，請先不要關閉這一頁。"; }, 6000);
    try {
      const a = await Live.vote(code, q, pid, read());
      ls.set(voteKey(q), JSON.stringify(a));
      editing = false; shown = "";
    } catch (x) {
      go.disabled = false; go.textContent = "送出";
      err.textContent = x.message;
    } finally {
      clearTimeout(slow); busy = false;
      if (go.disabled || data.live?.key !== q.key || !data.live.open) render();
    }
  };
  $main.replaceChildren(f);
}

function render() {
  const q = data.live;
  const mine = q && myAnswer(q);
  const stage = !q ? "wait" : !q.open ? "closed" : mine && !editing ? "done" : "form";
  const sig = stage === "wait" ? stage : JSON.stringify([stage, data.run, q]);
  if (sig === shown) return; // 沒變就不重畫，避免打斷正在輸入的人
  shown = sig;
  if (stage === "wait") return note("等待講師出題", "題目開始時，這個畫面會自動更新。");
  if (stage === "form") return form(q);
  const name = (id) => q.options.find((o) => o.id === id)?.t ?? "";
  const list = mine && el(q.type === "ranking" ? "ol" : "ul", { className: "mine" },
    ...mine.map((a, i) => el("li", { textContent: q.type === "wordcloud" ? a : (q.type === "ranking" ? `${i + 1}. ` : "") + name(a) })));
  if (stage === "closed") return note(q.title, mine ? "這一題已停止作答，請看大螢幕。" : "這一題目前沒有開放作答，請看大螢幕。", list);
  const again = el("button", { className: "plain", textContent: "修改答案" });
  again.onclick = () => { editing = true; shown = ""; render(); };
  note("已收到你的答案", "請看大螢幕。", list, again);
}

if (!code) askCode();
else {
  note("連線中", "請稍候。");
  let first = true;
  Live.watch(code, (v) => {
    if (!v) { if (first) askCode("找不到這個教室，請確認大螢幕上的代碼。"); return; }
    first = false;
    if (data?.live?.key !== v.live?.key) editing = false;
    data = { run: v.run, live: v.live || null };
    $room.textContent = "教室 " + code;
    if (!busy) render();
  }, () => note("連線失敗", "請重新整理這一頁。"));
  Live.onConnection((ok) => {
    if (!ok && !data) note("還連不上", "可能是網路不穩，或同時上線的人太多。畫面連上後會自動更新。");
    $room.textContent = data ? (ok ? "教室 " + code : "連線中斷，重新連線中") : "";
  });
}
