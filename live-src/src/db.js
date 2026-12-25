import { initializeApp } from "firebase/app";
import { getDatabase, connectDatabaseEmulator, forceWebSockets, onValue, ref, goOffline, goOnline } from "firebase/database";

const cfg = window.LIVE_CONFIG;
export const app = initializeApp(cfg);
if (cfg.emulator) forceWebSockets(); // 本機模擬器沒有長輪詢備援，正式環境保留
export const db = getDatabase(app);
if (cfg.emulator) connectDatabaseEmulator(db, "127.0.0.1", cfg.emulator.db);
export const emulator = cfg.emulator;

export const once = (path) => new Promise((ok, no) => onValue(ref(db, path), (s) => ok(s.val()), no, { onlyOnce: true }));

// 連線狀態：斷線超過 5 秒才通知，避免一閃而過的提示
export function onConnection(cb) {
  let t = 0, last;
  const say = (v) => { if (v !== last) cb((last = v)); };
  onValue(ref(db, ".info/connected"), (s) => {
    clearTimeout(t);
    if (s.val()) say(true); else t = setTimeout(() => { if (!paused) say(false); }, 5000);
  });
}
// 螢幕關著或投影片不在畫面上就斷線，把免費方案的 100 個連線名額讓給別人
let paused = false, pt = 0;
document.addEventListener("visibilitychange", () => {
  clearTimeout(pt);
  if (document.hidden) pt = setTimeout(() => { paused = true; goOffline(db); }, 5000);
  else if (paused) { paused = false; goOnline(db); }
});
