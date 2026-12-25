// 講師端：匿名登入 + 主持金鑰。金鑰只存在這台電腦，不寫進 .pptx。
//   secrets/{code}            主持金鑰，寫入後任何人都讀不到
//   hosts/{code}/{uid}        出示過正確金鑰的裝置
//   rooms/{code}/pub          學員看得到的部分：目前場次與題目
//   rooms/{code}/runs,lastAt  場次紀錄
//   q/{code}/{run}/{qid}      各場次出過的題目與狀態
//   votes/{code}/{key}/{pid}  作答，key = 場次_題目_第幾次清空；只有講師讀得到
import { initializeAuth, connectAuthEmulator, signInAnonymously, indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence } from "firebase/auth";
import { onValue, ref, set, update } from "firebase/database";
import { app, db, emulator, once, onConnection } from "./db.js";
import { list, readVotes, tally } from "./core.js";

const NEW_RUN_AFTER = 8 * 3600e3;
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence] });
if (emulator) connectAuthEmulator(auth, `http://127.0.0.1:${emulator.auth}`, { disableWarnings: true });

let room = null; // { code, key }
const denied = (e) => /permission/i.test(`${e?.code} ${e?.message}`);

async function signIn() {
  await auth.authStateReady();
  return auth.currentUser ?? (await signInAnonymously(auth)).user;
}
async function enter(code, key) {
  const user = await signIn();
  try { await set(ref(db, `hosts/${code}/${user.uid}`), key); }
  catch (e) { throw denied(e) ? new Error("主持金鑰不符") : e; }
  room = { code, key };
}
async function create() {
  await signIn();
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => (b % 36).toString(36)).join("");
  for (let i = 0; i < 24; i++) {
    const r = crypto.getRandomValues(new Uint32Array(1))[0];
    const code = String(i < 16 ? 1000 + (r % 9000) : 10000 + (r % 90000));
    try { await set(ref(db, `secrets/${code}`), key); }
    catch (e) { if (denied(e)) continue; throw e; } // 代碼已被使用，換一個
    return { code, key };
  }
  throw new Error("暫時無法建立教室，請再試一次");
}

/** 取得這台電腦的教室。store 提供 get/set，存 { code, key }。 */
async function open(store) {
  const make = async () => {
    let r = store.get();
    if (!r?.code || !r?.key) { r = await create(); await store.set(r); }
    await enter(r.code, r.key);
    if (!(await once(`rooms/${r.code}/pub`))) {
      const now = Date.now();
      await update(ref(db, `rooms/${r.code}`), { pub: { run: 1 }, runs: { 1: now }, lastAt: now });
    }
  };
  // 同一份簡報有好幾題同時載入時排隊，只有第一個真的建立教室
  await (navigator.locks ? navigator.locks.request("mlive.room", make) : make());
  return room;
}

/** 監看一題：場次、題目狀態、作答任何一項變動就回報 { run, live, q, tally } */
function watch(qid, cb, bad) {
  let offQ, offV, r, q, votes, run, key, ready = false, t = 0;
  const send = () => {
    if (!ready || t) return;
    t = setTimeout(() => { // 全班同時送出時合併重畫
      t = 0;
      cb({ run, live: r.live?.qid ?? null, q, tally: q && votes !== undefined ? tally(q, readVotes(q, votes)) : null });
    }, 80);
  };
  const offR = onValue(ref(db, `rooms/${room.code}/pub`), (s) => {
    r = s.val() || { run: 1 };
    if (r.run !== run) {
      run = r.run; ready = false; q = null;
      offQ?.();
      offQ = onValue(ref(db, `q/${room.code}/${run}/${qid}`), (s2) => {
        q = s2.val();
        if (q) { q.options = list(q.options); q.hidden = list(q.hidden); }
        ready = true;
        if (q?.key !== key) {
          key = q?.key; votes = undefined;
          offV?.(); offV = null;
          if (key) offV = onValue(ref(db, `votes/${room.code}/${key}`), (s3) => { votes = s3.val(); send(); }, bad);
        }
        send();
      }, bad);
    }
    send();
  }, bad);
  return () => { offR(); offQ?.(); offV?.(); clearTimeout(t); t = 1; };
}

const forPhone = (q) => ({ key: q.key, qid: q.qid, type: q.type, title: q.title, options: list(q.options), max: q.max, open: q.open });

async function act(a) {
  const { code } = room;
  const R = await once(`rooms/${code}`);
  const now = Date.now(), up = { [`rooms/${code}/lastAt`]: now };
  let run = R?.pub?.run ?? 1, live = R?.pub?.live ?? null, q = null;
  const nextRun = () => { run++; live = null; up[`rooms/${code}/runs/${run}`] = now; };

  if (a.action === "newrun") nextRun();
  else if (a.action === "live") {
    if (live && now - (R.lastAt || 0) > NEW_RUN_AFTER) nextRun();
    const { qid, type, title, options, max } = a.question;
    const def = { qid, type, title, options, max };
    const prev = await once(`q/${code}/${run}/${qid}`);
    q = prev ? { ...prev, ...def } : { ...def, ep: 1, key: `${run}_${qid}_1`, open: !!a.open, reveal: !!a.reveal, at: now };
    if (a.start) q.open = true;
    live = forPhone(q);
  } else {
    q = await once(`q/${code}/${run}/${a.qid}`);
    if (!q) throw new Error("這一題尚未開始");
    if (typeof a.open === "boolean") q.open = a.open;
    if (typeof a.reveal === "boolean") q.reveal = a.reveal;
    if (a.hidden) q.hidden = a.hidden.slice(0, 300);
    if (a.reset) { q.ep++; q.key = `${run}_${q.qid}_${q.ep}`; q.hidden = null; }
    if (live?.qid === q.qid) live = forPhone(q);
  }
  if (q) up[`q/${code}/${run}/${q.qid}`] = q;
  up[`rooms/${code}/pub`] = { run, live };
  await update(ref(db), up);
}

async function exportAll(code, key) {
  await enter(code, key);
  const [R, qs, votes] = await Promise.all([once(`rooms/${code}`), once(`q/${code}`), once(`votes/${code}`)]);
  const questions = [];
  for (const [run, group] of Object.entries(qs || {})) for (const q of list(group)) {
    q.options = list(q.options); q.hidden = list(q.hidden);
    const v = readVotes(q, votes?.[q.key]).sort((x, y) => x.at - y.at);
    questions.push({ ...q, run: Number(run), tally: tally(q, v), answers: v });
  }
  const runs = Object.entries(R?.runs || {}).map(([n, at]) => ({ n: Number(n), at }));
  return { code, runs, questions: questions.sort((a, b) => a.run - b.run || a.at - b.at) };
}
window.Live = { open, watch, act, exportAll, onConnection };
