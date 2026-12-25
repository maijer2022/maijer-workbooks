# 用模擬的 Office.js 跑一次：編輯三題 → 放映 → 手機作答 → 公布結果，並截圖
import json, sys, random
from playwright.sync_api import sync_playwright
OUT = sys.argv[1]; B = "http://localhost:8899/maijer-workbooks/live"
MOCK = """
window.Office = (() => { let h; const K='doc.'+(new URLSearchParams(location.search).get('i')||'');
 const s = JSON.parse(localStorage.getItem(K)||'{}'); let v = new URLSearchParams(location.search).get('v')||'edit';
 window.__setView = (x) => { v = x; h && h({activeView:x}); }; window.__nav = [];
 return { Index:{Next:'next',Previous:'prev'}, GoToType:{Index:'index'}, EventType:{ActiveViewChanged:'x'},
  onReady: async () => ({host:'PowerPoint'}),
  context: { ui:{openBrowserWindow:(u)=>{window.__opened=u}}, document: {
   settings: { get:(k)=>s[k]??null, set:(k,x)=>{s[k]=x}, saveAsync:(cb)=>{localStorage.setItem(K,JSON.stringify(s)); cb({status:'succeeded'})} },
   getActiveViewAsync:(cb)=>cb({status:'succeeded',value:v}), addHandlerAsync:(e,f)=>{h=f}, goToByIdAsync:(i)=>{window.__nav.push(i)} } } }; })();
"""
errors = []
with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pc = br.new_context(viewport={"width": 1280, "height": 720})
    pc.route("**/office.js", lambda r: r.fulfill(content_type="text/javascript", body=MOCK))
    def page(i, v="edit", size=None):
        p = pc.new_page()
        p.on("pageerror", lambda e: errors.append(str(e))); p.on("console", lambda m: m.type == "error" and errors.append(m.text + " " + str(m.location)))
        if size: p.set_viewport_size(size)
        p.goto(f"{B}/widget.html?i={i}&v={v}"); return p
    shot = lambda p, n: p.screenshot(path=f"{OUT}/{n}.png")
    # 三個元件同時載入，只能建立一個教室
    small = {"width": 860, "height": 484}
    ws = {k: page(k, size=small) for k in ("choice", "ranking", "wordcloud")}
    for p in ws.values(): p.wait_for_selector(".pick")
    ws["choice"].wait_for_timeout(1200)
    shot(ws["choice"], "01_pick")
    c = ws["choice"]; c.click("text=選擇題"); c.fill("#ti", "準備一份簡報時，你最花時間的是哪一段？")
    c.fill("input[aria-label='選項 A']", "蒐集資料"); c.fill("input[aria-label='選項 B']", "整理架構")
    c.fill("input[aria-label='選項 C']", "製作投影片"); c.press("input[aria-label='選項 C']", "Enter")
    c.fill("input[aria-label='選項 D']", "上台前演練"); shot(c, "02_edit"); c.click("text=完成"); c.wait_for_selector(".stage")
    r = ws["ranking"]; r.click("text=排序題"); r.fill("#ti", "主管聽你簡報時，最在意什麼？請依重要程度排序")
    r.evaluate("""() => { const n=document.querySelector("input[aria-label='選項 A']"); const d=new DataTransfer(); d.setData('text','結論是否清楚\\n數據是否可信\\n下一步與需要的決策\\n風險與備案\\n投影片是否美觀'); n.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true})); }""")
    assert r.locator(".op").count() == 5, r.locator(".op").count()
    r.click("text=完成")
    w = ws["wordcloud"]; w.click("text=文字雲"); w.fill("#ti", "用一個詞形容你最近一次的簡報"); w.click("text=完成")
    c.wait_for_timeout(800); shot(c, "03_edit_preview")
    codes = {p.inner_text(".room") for p in ws.values()}; assert len(codes) == 1, codes
    code = codes.pop(); print("教室", code)
    big = {"width": 1280, "height": 720}
    phone = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    ph = phone.new_page(); ph.on("pageerror", lambda e: errors.append("phone " + str(e)))
    ph.goto(f"{B}/?{code}"); ph.wait_for_selector("text=等待講師出題")
    def show(p): p.set_viewport_size(big); p.bring_to_front(); p.evaluate("__setView('read')")
    # 39 位同學：一個分頁用正式的學員端程式送出 39 份不同身分的答案
    klass = br.new_context().new_page(); klass.goto(f"{B}/?{code}"); klass.wait_for_selector("header")
    klass.evaluate("(c)=>{Live.watch(c,(v)=>{window.__live=v&&v.live})}", code)
    def votes(p, make, n=39):
        klass.wait_for_function("(t)=>window.__live && window.__live.open && window.__live.title===t", arg=p.inner_text(".q"))
        st = klass.evaluate("window.__live")
        out = klass.evaluate("""([c,q,all]) => Promise.all(all.map((a,i)=>Live.vote(c,q,('student'+String(i).padStart(4,'0')).padEnd(20,'0'),a).then(()=>1,(e)=>e.message)))""", [code, st, [make(st, i) for i in range(n)]])
        assert out == [1]*n, out
    random.seed(7)
    # 選擇題
    show(c); ph.wait_for_selector("text=最花時間", timeout=9000); shot(ph, "10_phone_choice")
    ph.click("text=整理架構"); shot(ph, "11_phone_picked"); ph.click("text=送出"); ph.wait_for_selector("text=已收到你的答案"); shot(ph, "12_phone_done")
    votes(c, lambda q, i: [q["options"][random.choices(range(4), [7, 16, 12, 4])[0]]["id"]])
    c.wait_for_function("document.querySelector('.count').textContent=='40'", timeout=9000); shot(c, "13_choice_hidden")
    c.click("text=顯示結果"); c.wait_for_timeout(1200); shot(c, "14_choice_result")
    c.keyboard.press("PageDown"); assert c.evaluate("__nav") == ["next"]
    c.click("text=停止作答"); ph.wait_for_selector("text=這一題已停止作答", timeout=9000)
    # 排序題：手機自動換題
    show(r); ph.wait_for_selector("text=最在意什麼", timeout=9000)
    ph.click("text=下一步與需要的決策"); ph.click("text=結論是否清楚"); shot(ph, "20_phone_rank")
    ph.click("text=數據是否可信"); ph.click("text=風險與備案"); assert ph.locator(".on").count() == 5
    ph.click("text=送出"); ph.wait_for_selector("text=已收到")
    def rk(q, i):
        o = [x["id"] for x in q["options"]]; return sorted(o, key=lambda k: [1, 2, 0, 3, 4][o.index(k)] + random.random() * 2.6)
    votes(r, rk); r.click("text=顯示結果"); r.wait_for_function("document.querySelector('.count').textContent=='40'", timeout=9000); r.wait_for_timeout(1000); shot(r, "21_rank_result")
    # 文字雲
    show(w); ph.wait_for_selector("text=形容你最近", timeout=9000); ph.fill("input >> nth=0", "資訊太多"); ph.fill("input >> nth=1", "緊張"); shot(ph, "30_phone_words"); ph.click("text=送出"); ph.wait_for_selector("text=已收到")
    bag = ["緊張"]*9+["資訊太多"]*8+["沒重點"]*7+["趕工"]*6+["順利"]*5+["超時"]*5+["卡關"]*4+["有共鳴"]*3+["清楚"]*3+["平淡"]*3+["被打斷","數字很多","AI 幫忙","老闆點頭","熬夜","Keep it simple","忘詞","終於結束","冗長","有進步","圖表難懂","一次過關","臨時改稿","照稿念"]
    votes(w, lambda q, i: list(dict.fromkeys(random.sample(bag, 3))))
    w.wait_for_function("document.querySelector('.count').textContent=='40'", timeout=9000); w.wait_for_timeout(2500); shot(w, "31_cloud")
    n0 = w.locator(".cloud button").count(); w.locator(".cloud button", has_text="照稿念").first.click(); w.wait_for_selector("text=復原隱藏的 1 個詞"); w.wait_for_timeout(800); assert w.locator(".cloud button").count() == n0 - 1
    # 清空需要按兩次
    w.click("text=清空這一題"); assert w.inner_text(".count") == "40"; w.click("text=再按一次"); w.wait_for_function("document.querySelector('.count').textContent=='0'", timeout=5000)
    ph.wait_for_selector("input", timeout=9000)
    # 深色底、多選、10 個長選項
    st = pc.new_page()
    st.set_viewport_size(big); st.goto(B + "/base.css")
    long = {"qid": "stress0001", "type": "choice", "title": "下面這些情況，哪些最常出現在你們部門的內部簡報裡？可以複選，請依照最近三個月的實際經驗回答，不需要考慮理想狀況", "options": [{"id": f"o{i}", "t": t} for i, t in enumerate(["開場講了五分鐘還沒有進入主題", "一頁塞了三張圖表而且沒有說明重點", "主管中途打斷並追問數據來源", "投影片與口頭說的內容不一致", "最後一頁只有謝謝聆聽，沒有下一步", "時間不夠，最後幾頁快速帶過", "同一份簡報給不同對象，內容完全沒改", "專有名詞太多，跨部門的人聽不懂", "照著投影片逐字念完", "以上都沒有"])], "max": 3, "auto": True, "instant": True, "theme": "dark"}
    st.evaluate("(q)=>localStorage.setItem('doc.stress', JSON.stringify({q}))", long); st.close()
    d = page("stress", "read", big); d.wait_for_function("document.querySelector('.dot.on')")
    votes(d, lambda q, i: random.sample([o["id"] for o in q["options"]], random.randint(1, 3)))
    d.wait_for_function("document.querySelector('.count').textContent=='39'", timeout=9000); d.wait_for_timeout(1000); shot(d, "40_dark_long")
    over = d.evaluate("(()=>{const b=document.querySelector('.rows');return [b.scrollHeight,b.clientHeight]})()"); assert over[0] <= over[1] + 1, over
    ph.wait_for_selector("text=最多選 3 項", timeout=9000); shot(ph, "41_phone_multi")
    sm = page("choice", "read", {"width": 640, "height": 360}); sm.wait_for_timeout(2500); shot(sm, "42_small")
    # 匯出、安裝、輸入代碼
    c.bring_to_front(); c.evaluate("__setView('edit')"); c.click("text=匯出結果"); u = c.evaluate("__opened")
    e = pc.new_page(); e.on("pageerror", lambda x: errors.append(str(x))); e.goto(u); e.wait_for_selector("article")
    e.screenshot(path=f"{OUT}/50_results.png", full_page=True)
    with e.expect_download() as dl: e.click("text=下載 CSV")
    dl.value.save_as(f"{OUT}/out.csv"); print(dl.value.suggested_filename)
    s = pc.new_page(); s.goto(B + "/setup.html"); s.screenshot(path=f"{OUT}/51_setup.png")
    try:
        with s.expect_download(timeout=4000) as dl: s.click("#go")
        dl.value.save_as(f"{OUT}/pack.zip"); print(dl.value.suggested_filename)
    except Exception as x: print("setup:", s.inner_text("#err"))
    ph.goto(B + "/"); ph.wait_for_selector(".code"); shot(ph, "52_phone_code"); ph.goto(B + "/?0000"); ph.wait_for_selector("text=找不到這個教室")
    br.close()
print("頁面錯誤:", errors or "無")
