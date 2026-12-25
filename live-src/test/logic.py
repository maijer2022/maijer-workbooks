# 用正式的講師端與學員端程式檢查統計與場次規則
import json
from playwright.sync_api import sync_playwright
B = "http://localhost:8899/maijer-workbooks/live"
with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    H = br.new_context().new_page(); H.goto(B + "/results.html")
    S = br.new_context().new_page(); S.goto(B + "/index.html")
    room = H.evaluate("(async()=>{let v=null; window.store={get:()=>v,set:async x=>{v=x}}; return Live.open(store)})()")
    code, key = room["code"], room["key"]
    act = lambda a: H.evaluate("a=>Live.act(a)", a)
    def res(qid): return H.evaluate("""qid=>new Promise((ok)=>{let off; let t; off=Live.watch(qid,(r)=>{clearTimeout(t); t=setTimeout(()=>{off(); ok(r)},250)})})""", qid)
    def live(): return S.evaluate("c=>new Promise(ok=>{const off=Live.watch(c,v=>{setTimeout(()=>off()); ok(v)})})", code)
    def vote(q, i, a): return S.evaluate("([c,q,p,a])=>Live.vote(c,q,p,a).then(()=>'ok',e=>e.message)", [code, q, f"t{i:019d}", a])
    O = [{"id": x, "t": x.upper()} for x in "abc"]
    C = {"qid": "choice0001", "type": "choice", "title": "選", "options": O, "max": 1}
    R = {"qid": "rank000001", "type": "ranking", "title": "排", "options": O, "max": 3}
    W = {"qid": "words00001", "type": "wordcloud", "title": "詞", "options": [], "max": 3}
    assert live() == {"run": 1}
    act({"action": "live", "question": C, "open": True}); q = live()["live"]; assert "reveal" not in q
    for i in range(10): assert vote(q, i, ["b" if i < 6 else "c"]) == "ok"
    assert vote(q, 0, ["a"]) == "ok"                       # 改答案
    t = res(C["qid"])["tally"]; assert [t["n"]] + [x["n"] for x in t["items"]] == [10, 1, 5, 4], t
    assert vote(q, 1, ["a", "b"]) != "ok" and vote(q, 1, ["zz"]) != "ok"
    # 繞過學員端直接塞不存在的選項：資料庫收下，但不列入統計
    act({"action": "set", "qid": C["qid"], "open": False}); assert "停止" in vote(q, 1, ["a"])
    act({"action": "live", "question": R, "open": True}); r = live()["live"]
    for i in range(4): assert vote(r, i, ["b", "a", "c"] if i < 3 else ["c", "b", "a"]) == "ok"
    assert [x["avg"] for x in res(R["qid"])["tally"]["items"]] == [2.25, 1.25, 2.5]
    assert "停止" in vote(q, 1, ["a"])                     # 舊題
    act({"action": "live", "question": W, "open": True, "reveal": True}); w = live()["live"]
    vote(w, 1, ["清楚", "ＡＩ", "x"]); vote(w, 2, [" 清楚 ", "ai", "清楚", "第四個"]); vote(w, 3, ["AI", "<img src=x>", "字" * 30]); assert vote(w, 4, ["😀" * 20]) == "ok"; assert vote(w, 5, [" "]) != "ok"
    by = {x["w"]: x["n"] for x in res(W["qid"])["tally"]["words"]}
    assert by["清楚"] == 2 and by["AI"] == 3 and by["<img src=x>"] == 1 and by["字" * 20] == 1 and "第四個" not in by, by
    act({"action": "live", "question": C, "open": True}); assert live()["live"]["open"] is False and res(C["qid"])["tally"]["n"] == 10   # 翻回前面：保留停止狀態與票數
    act({"action": "set", "qid": C["qid"], "reset": True, "open": True}); assert res(C["qid"])["tally"]["n"] == 0
    assert vote(live()["live"], 1, ["a"]) == "ok" and res(C["qid"])["tally"]["n"] == 1
    act({"action": "newrun"}); assert live() == {"run": 2}
    act({"action": "live", "question": R, "open": True}); assert res(R["qid"])["tally"]["n"] == 0
    x = H.evaluate("([c,k])=>Live.exportAll(c,k)", [code, key]); assert [(q["run"], q["type"], q["tally"]["n"]) for q in x["questions"]] == [(1, "choice", 1), (1, "ranking", 4), (1, "wordcloud", 4), (2, "ranking", 0)], x
    # 另一台電腦：金鑰對可進，金鑰錯被擋
    Z = br.new_context().new_page(); Z.goto(B + "/results.html")
    assert "金鑰" in Z.evaluate("c=>Live.exportAll(c,'x'.repeat(32)).then(()=>'進去了',e=>e.message)", code)
    assert Z.evaluate("([c,k])=>Live.exportAll(c,k).then(x=>x.questions.length)", [code, key]) == 4
    # 超過 8 小時自動開新場次
    H.evaluate("()=>{const n=Date.now; Date.now=()=>n()+9*3600e3}"); act({"action": "live", "question": C, "open": True}); assert live()["run"] == 3
    # 斷線送出，恢復後自動補送
    c2 = br.new_context(); P = c2.new_page(); P.goto(f"{B}/?{code}"); P.click("text=B"); c2.set_offline(True); P.evaluate("()=>0")
    P.click("text=送出"); P.wait_for_timeout(500); c2.set_offline(False); P.wait_for_selector("text=已收到你的答案", timeout=60000); assert res(C["qid"])["tally"]["n"] == 1
    br.close()
print("統計與場次測試全部通過")
