# 邁傑互動

PowerPoint（Windows）課堂互動增益集：選擇題、排序題、文字雲。學員掃碼用手機作答，投影片即時顯示結果。

## 組成

| 位置 | 內容 |
|---|---|
| `../live/` | 上線的網頁 |
| `../live/widget.*` | 投影片上的元件（Office.js 內容增益集） |
| `../live/index.html`、`join.js` | 學員手機頁，網址是 `live/?四位數代碼` |
| `../live/results.html` | 各場次結果與 CSV 下載 |
| `../live/setup.html` | 安裝頁，依目前網址即時產生安裝包 |
| `../live/config.js` | Firebase 網頁設定（可公開） |
| `src/` | 資料層原始碼，`npm run build` 後輸出到 `../live/vendor/live/` |
| `database.rules.json` | Realtime Database 安全規則，要貼到 Firebase 後台才生效 |
| `tools/make_sample.py` | 產生範例簡報 |
| `test/` | 權限、統計、瀏覽器流程測試 |

## 後台設定

Firebase 專案 course-ec2a1（Spark 免費方案）：Realtime Database 貼上 `database.rules.json`，Authentication 啟用匿名登入。只有講師電腦會登入，學員不用。

免費方案同時連線上限 100 個。手機螢幕關閉或切到別的程式後，會自動讓出名額。

網址改變時（例如啟用 learn.mjpcg.com）要重新下載安裝包安裝一次，做好的題目不受影響，教室代碼會換新。

## 運作規則

- 題目存在 .pptx 裡。教室代碼與主持金鑰存在講師電腦，不會跟著教材檔外流。
- 一台電腦一個教室代碼，所有教材共用。換電腦會自動建立新的代碼。
- 距離上次操作超過 8 小時，再次放映時自動開新場次。同一天連上兩班，請按「開新場次」。
- 複製投影片後修改題目，會自動視為新的一題；沒有修改則兩頁共用同一份結果。
- 作答匿名，每支手機一份答案，可以修改，以最後一次為準。

## 測試

```
npm install && npm install --no-save firebase-tools targaryen
node test/rules.mjs            # 權限
node test/server.mjs           # 模擬環境，另開視窗（需求見檔案開頭）
python3 test/logic.py          # 統計、場次、斷線
python3 test/browser.py 截圖資料夾
```
