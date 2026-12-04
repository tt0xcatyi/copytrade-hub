# 跟單帶單員績效總站（Copytrade Hub）

一個網站整合所有幣安跟單帶單員的績效統計，可直接切換每一位帶單員。

- 網站：https://tt0xcatyi.github.io/copytrade-hub/
- 首頁 = 全部帶單員總覽（卡片 + 可排序對照表：ROI、MDD、勝率、盈虧、跟單人數、分潤…）
- 單一帶單員：`?t=<slug>`，例如 `https://tt0xcatyi.github.io/copytrade-hub/?t=btcstar`（也接受 `#btcstar`，會自動轉成 `?t=`）。
  頁內路由沿用原模板：`#overview`、`#sim`（跟單試算）、`#m-2026-11`（月報）。可直接加書籤。
- 切換：桌機左側欄「帶單員」清單；手機頂部下拉選單（☰ 也有清單）。

## 新增帶單員（只要加一筆設定）

1. 從幣安帶單頁網址取得 `leadPortfolioId`（`.../copy-trading/lead-details/<ID>`；QR 連結 `dplk…` 會轉址到這個頁面）。
2. 編輯 `traders.json`，在 `traders` 陣列加一筆：

```json
{"slug": "newguy", "pid": "1234567890123456789", "name": "顯示名稱", "privateIds": ["私域專案ID（沒有就留空陣列）"]}
```

   - `slug`：唯一、小寫英數與 `-`，會成為網址 `?t=newguy` 與資料夾 `data/newguy/`。
   - `privateIds`：關聯私域專案（只顯示摘要）。
   - 選填 `extraHistory`: `[{"pid": "...", "label": "小號 XXX・歷史專案"}]`，把關聯帳號的 `history: true` 平倉紀錄一起併入（例：Eth孫滿倉）。
   - 陣列順序 = 側欄與總覽顯示順序。
3. Commit + push，到 Actions → **Update data** → *Run workflow*（或等下一次每 2 小時排程）。完成後網站自動出現這位帶單員，不必改任何前端程式。
   本機也可：`python3 scripts/fetch_all.py newguy`（只抓指定 slug）。

## 評價（每位帶單員頁面的「📝 評價」區塊）

- 檔案：`reviews/<slug>.md`（檔名 = traders.json 的 slug）。沒有檔案就不顯示該區塊，不影響其他功能。
- 格式（繁體中文）：

```markdown
---
date: 2026-12-05
summary: 一句話總評
---
## 優點
- ...
## 風險
- ...
## 適合誰／跟單建議
- ...
```

- 規則：只評這位帶單員自己，不和其他帶單員比較、不排名、不提其他帳號。頁面會自動加上「評價日期」與「不構成投資建議」。
- 新增帶單員時，順手加一個 `reviews/<slug>.md` 即可，無需改程式；數據變化大時更新內容與 `date`。

## 資料與自動更新

- `scripts/fetch_all.py`：依 `traders.json` 逐一抓幣安公開 Copy Trading API（僅 Python 標準庫、無需金鑰），輸出：
  - `data/<slug>/data.json`、`data/<slug>/data.js`（`window.TRADER_DATA`）
  - `data/<slug>/historical_archive.json`：**只增不刪**的永久歸檔（目前專案 + `history: true` 歷史專案），幣安約 120 天後清掉的明細不會消失。
  - `data/hub.json` / `data/hub.js`：總覽用摘要。
- 某位帶單員抓取失敗時保留其上一次的資料、總覽標示「本次更新失敗」，其他人照常更新；只有全部失敗才讓 workflow 失敗。
- `.github/workflows/update-data.yml` 每 2 小時執行，資料有變才 commit。
- `scripts/seed_archives.py`：一次性工具，把舊的 `<slug>-stats` 站歸檔匯入（已執行過；merge-only，重跑也不會刪資料）。

## 模板功能（每位帶單員都有）

側欄月報酬率 pill（已實現盈虧 ÷ 開倉保證金）＋年度總和 pill；月報頁含「報酬率 %」欄、無「最大持倉量」欄；
`positionShow=false` 顯示「🔒 持倉已隱藏（僅跟單可見）」不當成空倉；含 `history: true` 歷史專案與 closeLeadCount 說明；
跟單試算的分潤比例自動帶入該帶單員實際分潤；關聯私域專案摘要。

舊的單一帶單員網站（`*-stats`）仍保留運作。

> 僅為歷史績效統計，不構成投資建議。
