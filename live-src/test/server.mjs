// 本機測試：靜態檔放在 /maijer-workbooks/live/（與 GitHub Pages 相同路徑）+ 模擬 Realtime Database（套用正式規則）+ Auth 模擬器
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

// firebase-server 需要舊版 SDK，裝在另一個資料夾：npm i firebase-server@1 firebase@7，並把它 dist/index.js 的 write(path, newData, now) 改成 write(path, newData, undefined, now)
const FirebaseServer = createRequire((process.env.FBS || "/tmp/fbs") + "/x.js")("firebase-server");
const here = new URL("..", import.meta.url).pathname;
const db = new FirebaseServer(9000, "127.0.0.1", null);
db.setRules(JSON.parse(await readFile(join(here, "database.rules.json"), "utf8")));
const dir = mkdtempSync(join(tmpdir(), "fb-"));
writeFileSync(join(dir, "firebase.json"), JSON.stringify({ emulators: { auth: { port: 9099, host: "127.0.0.1" }, hub: { port: 4400 }, ui: { enabled: false } } }));
const a = spawn(join(here, "node_modules/.bin/firebase"), ["emulators:start", "--only", "auth", "--project", "demo-live"], { cwd: dir, stdio: "inherit" });
process.on("exit", () => a.kill()); process.on("SIGTERM", () => process.exit());
const CFG = 'window.LIVE_CONFIG={apiKey:"demo",projectId:"demo-live",databaseURL:"https://demo-live-default-rtdb.firebaseio.com",emulator:{db:9000,auth:9099}};';
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2" };
const P = "/maijer-workbooks/live/";
createServer(async (q, s) => {
  const path = new URL(q.url, "http://x").pathname;
  if (!path.startsWith(P)) { s.writeHead(404); return s.end("404"); }
  const f = path.slice(P.length) || "index.html";
  if (f === "config.js") { s.writeHead(200, { "content-type": "text/javascript" }); return s.end(CFG); }
  try { const b = await readFile(join(here, "../live", normalize(f))); s.writeHead(200, { "content-type": types[extname(f)] || "application/octet-stream" }); s.end(b); }
  catch { s.writeHead(404); s.end("404"); }
}).listen(8899, () => console.log("ready"));
