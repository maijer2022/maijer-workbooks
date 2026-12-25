// 學員端：不登入，只能讀目前題目、寫自己的答案
import { onValue, ref, serverTimestamp, set } from "firebase/database";
import { db, onConnection } from "./db.js";
import { list, parseAnswer } from "./core.js";

const watch = (code, cb, bad) => onValue(ref(db, `rooms/${code}/pub`), (s) => {
  const v = s.val();
  if (v?.live) v.live.options = list(v.live.options);
  cb(v);
}, bad);

async function vote(code, q, pid, raw) {
  const a = parseAnswer(q, raw);
  if (!a) throw new Error("答案不完整，請再檢查一次。");
  try {
    await set(ref(db, `votes/${code}/${q.key}/${pid}`), { a, at: serverTimestamp() });
  } catch (e) {
    throw new Error(/permission/i.test(e.code + e.message) ? "這一題已停止作答，或講師已經換題。" : "送出失敗，請再試一次。");
  }
  return a;
}
window.Live = { watch, vote, onConnection };
