// 題目檢查與統計，講師端與學員端共用
const cut = (s, n) => [...s].slice(0, n).join("");
const WORD_MAX = 20;
export const cleanWord = (s) =>
  typeof s === "string" ? cut(s.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim(), WORD_MAX) : "";
export const list = (x) => (x == null ? [] : Array.isArray(x) ? x.filter((v) => v != null) : Object.values(x)); // Firebase 會把陣列存成物件

export function parseAnswer(q, raw) {
  raw = list(raw);
  if (q.type === "wordcloud") {
    const seen = new Set();
    const words = raw.slice(0, q.max).map(cleanWord).filter((w) => {
      const k = w.toLowerCase();
      return w && w.length <= 60 && !seen.has(k) && seen.add(k);
    });
    return words.length ? words : null;
  }
  const ids = new Set(list(q.options).map((o) => o.id));
  if (!raw.every((x) => ids.has(x)) || new Set(raw).size !== raw.length) return null;
  if (q.type === "ranking") return raw.length === ids.size ? raw : null;
  return raw.length >= 1 && raw.length <= q.max ? raw : null;
}

// 資料庫規則只擋格式，答案內容在這裡再驗一次，不合題目的不列入統計
export const readVotes = (q, votes) =>
  Object.values(votes || {}).map((v) => ({ at: v.at, a: parseAnswer(q, v.a) })).filter((v) => v.a);

export function tally(q, votes) {
  const n = votes.length;
  if (q.type === "wordcloud") {
    const m = new Map();
    for (const v of votes) for (const w of v.a) {
      const k = w.toLowerCase();
      const e = m.get(k) ?? { w: new Map(), n: 0, first: v.at };
      e.n++;
      e.w.set(w, (e.w.get(w) ?? 0) + 1);
      if (v.at < e.first) e.first = v.at;
      m.set(k, e);
    }
    const hidden = new Set(list(q.hidden));
    const words = [...m].map(([k, e]) => ({ k, w: [...e.w].sort((a, b) => b[1] - a[1])[0][0], n: e.n, first: e.first, hidden: hidden.has(k) }))
      .sort((a, b) => b.n - a.n || a.first - b.first || (a.k < b.k ? -1 : 1));
    return { n, words };
  }
  const items = list(q.options).map((o) => {
    if (q.type === "choice") return { id: o.id, n: votes.filter((v) => v.a.includes(o.id)).length };
    const pos = votes.map((v) => v.a.indexOf(o.id));
    return { id: o.id, avg: n ? pos.reduce((s, i) => s + i + 1, 0) / n : null, top: pos.filter((i) => i === 0).length };
  });
  return { n, items };
}
