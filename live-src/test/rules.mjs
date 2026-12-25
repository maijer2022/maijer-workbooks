// 權限攻防：用 targaryen 直接驗 database.rules.json
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const t = createRequire(import.meta.url)("targaryen");
const rules = JSON.parse(readFileSync(new URL("../database.rules.json", import.meta.url)));
const K = "k".repeat(32), now = 1766650000000, pid = "abcdefghij0123456789";
const live = (open) => ({ key: "1_q00001_1", qid: "q00001", type: "choice", title: "t", options: [{ id: "a", t: "A" }], max: 1, open });
const base = (open = true) => t.database(rules, { secrets: { 1234: K }, hosts: { 1234: { host: K } }, rooms: { 1234: { pub: { run: 1, live: live(open) }, lastAt: 1 } }, q: { 1234: { 1: { q00001: { reveal: false } } } }, votes: { 1234: { "1_q00001_1": { zzzzzzzzzzzzzzzzzzzz: { a: ["a"], at: 1 } } } } }, now);
const H = { uid: "host" }, X = { uid: "evil" };
const read = (u, p) => base().as(u).read(p).allowed;
const write = (u, p, v, open) => base(open).as(u).write(p, v, undefined, now).allowed;
const yes = (v, m) => assert.equal(v, true, m), no = (v, m) => assert.equal(v, false, m);
// 讀取
yes(read(null, "rooms/1234/pub"), "學員讀目前題目"); no(read(null, "rooms/1234"), "學員讀整個教室"); no(read(null, "rooms"), "列出所有教室"); no(read(null, ""), "讀全部");
for (const u of [null, X, H]) { no(read(u, "secrets/1234"), "讀金鑰"); no(read(u, "hosts/1234"), "讀主持名單"); }
no(read(null, "votes/1234/1_q00001_1"), "學員讀別人答案"); no(read(null, `votes/1234/1_q00001_1/${pid}`)); no(read(X, "votes/1234")); no(read(X, "q/1234/1/q00001"), "偷看是否公布");
yes(read(H, "votes/1234/1_q00001_1")); yes(read(H, "votes/1234")); yes(read(H, "q/1234")); yes(read(H, "rooms/1234"));
// 建立與搶占教室
yes(write(X, "secrets/5678", K)); no(write(null, "secrets/5678", K), "未登入建立"); no(write(X, "secrets/1234", K), "覆蓋別人的金鑰"); no(write(H, "secrets/1234", null), "刪除金鑰"); no(write(X, "secrets/5678", "short")); no(write(X, "secrets/abcd", K));
yes(write(X, "hosts/1234/evil", K), "金鑰正確可登入第二台"); no(write(X, "hosts/1234/evil", "wrong".repeat(7)), "錯誤金鑰"); no(write(X, "hosts/1234/host", K), "冒用他人裝置"); no(write(X, "hosts/9999/evil", null)); no(write(X, "hosts/9999/evil", "x"), "不存在的教室");
no(write(X, "rooms/1234/pub/live/open", false), "外人控制題目"); no(write(null, "rooms/1234/pub", null)); no(write(X, "q/1234/1/q00001/reveal", true)); yes(write(H, "rooms/1234/pub", { run: 2 }));
// 作答
const V = `votes/1234/1_q00001_1/${pid}`, ok = { a: ["a"], at: now };
yes(write(null, V, ok)); no(write(null, V, ok, false), "停止後作答"); no(write(null, `votes/1234/1_other1_1/${pid}`, ok), "非目前題目"); no(write(null, "votes/1234/1_q00001_1/short", ok));
no(write(null, V, null), "刪除"); no(write(null, "votes/1234/1_q00001_1", null), "清空全班"); no(write(null, V, { a: ["a"], at: 1 }), "假造時間"); no(write(null, V, { a: ["a"], at: now, x: 1 }), "多餘欄位"); no(write(null, V, { a: ["x".repeat(61)], at: now }), "過長"); no(write(null, V, { a: { 10: "a" }, at: now })); no(write(null, V, { a: [{ b: 1 }], at: now })); no(write(null, V, { at: now })); no(write(null, V, "x"));
no(write(null, V, { a: "整串文字", at: now }), "a 不是清單");
console.log("權限測試全部通過");
