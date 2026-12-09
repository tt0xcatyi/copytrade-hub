# 跟單帶單員績效總站（Copytrade Hub）

一個網站整合所有幣安跟單帶單員的績效統計，可直接切換每一位帶單員。

- 網站：https://tt0xcatyi.github.io/copytrade-hub/
- **v2 機構研究報告新版（平行預覽）**：`v2/` 或 `/?ui=2`（完整保留舊版於根目錄，驗收確認後即可切換主入口）。
  - 路由完整相容：`?t=<slug>`、`#overview`、`#risk`、`#trades`、`#positions`、`#flows`、`#kangdan`、`#copiers`、`#replay`（相容舊 `#sim`）、`#review`、`#disclosure`、`#m-YYYY-MM`、`?page=guide`、`?page=method`、`?page=status`。
  - 採用原生 ES Modules（無 bundler）＋本地化 Chart.js `4.4.1`（`v2/vendor/chart.umd.min.js`）＋淺色／深色主題切換，直接讀取正規化 `data/metrics_hub.json` 與 `data/<slug>/metrics.json`。
  - 新增 `scripts/metrics.py`（日頻 Modified Dietz TWR 重建與驗證閘門、Sharpe/Sortino/Calmar、水下回撤事件、滾動 30D、獲利與持倉集中度 HHI、尾端風險、Wilson 95% 勝率區間、歷史回放），並以 `tests/test_metrics.py` 與 `scripts/ci_guard.py` 把關歸檔只增不刪與評價規範。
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

## Bitunix 帶單員（`exchange: "bitunix"`）

總站也支援 Bitunix 合約跟單帶單員（例：`?t=autan`）。在 `traders.json` 加一筆即可：

```json
{"slug": "autan", "pid": "919703000", "name": "Autan", "exchange": "bitunix", "privateIds": []}
```

- `pid` ＝ Bitunix profile 網址最後一段（`https://www.bitunix.com/zh-tw/copy-trading/profile/<uid>`）。
- 抓取：`scripts/bitunix.py`（免登入公開 API `api.bitunix.com/copy/api/public/v1/...`，與網頁自己呼叫的相同；由 `fetch_all.py` 自動分流）。
- Bitunix 未登入**只公開**：基本資料、權益／AUM、跟單者盈虧、累計淨入金、7D／30D／90D／全部的 ROI／盈虧／MDD／勝率、每日累計 ROI／盈虧序列、交易偏好。
  **不公開（需登入，本站不登入也不繞過）**：持倉、歷史倉位、成交、轉帳明細、跟單者名單。頁面會逐項標明「未提供」，持倉看不到不會顯示成空倉。
- 月報／側欄百分比＝推算（月盈虧 ÷（月初權益＋當月新增淨入金），盈虧由每日累計盈虧推得，月份以 UTC+0 計）。
- 資金進出：官方只有「累計淨入金」，入金／出金事件由其變化與每日 ROI 分母推算，並每 2 小時存快照做差額偵測（`data/<slug>/snapshots.json`，只增不刪；每日序列另存 `daily_archive.json`，只增不刪）。
- 避坑指南：沒有持倉與成交就無法檢查槓桿、持有時間、攤平與對沖，卡片逐項標「未提供」，判定通常是「資料不足」，並列出每日累計盈虧推算的線索（歸零、水下天數、單日集中度）。
- 前端：`assets/bitunix.js`（Bitunix 專用頁面），其餘版型與幣安共用。

## 評價（每位帶單員頁面的「📝 評價」區塊）

- 檔案：`reviews/<slug>.md`（檔名 = traders.json 的 slug）。沒有檔案就不顯示該區塊，不影響其他功能。
- 格式（繁體中文）：

```markdown
---
date: 2026-12-08
summary: 一句話總評（可用 {{profile.activeDays}} 等佔位符動態插值）
---
## 特徵與觀察
- ...
## 風險
- ...
## 扛單檢查
- ...
## 適用情境與風險說明
- ...
```

- 規則：只評這位帶單員自己，不和其他帶單員比較、不排名、不提其他帳號，且不得包含部位大小、槓桿上限或止損建議。動態數據以 `{{...}}` 由 `metrics.json -> reviewVars` 即時插值，由 `scripts/ci_guard.py` 自動驗證。頁面會自動加上「評價日期」與「不構成投資建議」。
- 新增帶單員時，順手加一個 `reviews/<slug>.md` 即可，無需改程式；數據變化大時更新內容與 `date`。

## 推算持倉（帶單員隱藏倉位時）

帶單員開啟隱藏倉位（`positionShow=false`）時，幣安不提供即時持倉，但以下公開資料（免登入）可以推算：

- `lead-portfolio/order-history`：每一筆成交（幣種、方向、數量、成交價、時間）。幣安只回傳近期視窗（約 60 天，或活躍帳號約 2,000 筆），所以每次更新都把成交合併存進 `data/<slug>/orders_archive.json`（只增不刪），重播視窗會越來越長。
- `lead-portfolio/position-history`：狀態「Partially Closed（部分平倉）」的倉位代表**仍持倉**；「All Closed」提供確定空倉的時間點。
- 合約公開行情 `premiumIndex` 標記價格：估算名目價值與未實現盈虧。

做法：每個「幣種＋方向」從最近一個確定空倉的時點，重播之後的所有成交（平均成本法）得到剩餘數量與開倉均價。
信心：**高**＝從確定空倉點重播，數量與均價可精確重建；**中高**＝確定有持倉，數量為下限；**中**＝幣安標示部分平倉而確定仍持倉，但開倉早於成交紀錄視窗，數量無法推算。
每次推算都寫入 `data/<slug>/positions_snapshots.json`（2 小時一筆），網頁會顯示與上次相比的新增／消失部位。
驗證：Eth孫滿倉 2026/12/02–12/03 跟單者實際看到的持倉（ETH 多、SKHYNIX 多、SOXL 多）與推算的幣種、方向一致，開倉均價誤差約 0.1%。
限制：開倉早於視窗且之後完全沒有加減倉的舊倉看不到；槓桿未知時用同幣種最近一次的槓桿（標 *）；帶單員權益為 0 才會判定「無持倉」，否則只說「未偵測到持倉」。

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


## 避坑指南（扛單辨識）

- 頁面：`?page=guide`（可直接連到 `?page=guide#sky` 或 `?page=guide#t-<slug>`），首頁橫幅與側欄都有入口；各帶單員頁面頂端有「🧭 扛單檢查」徽章連回對應段落。
- 指標由 `scripts/kangdan.py` 於每 2 小時流程中計算（只讀本地 `data/<slug>/data.json` 與 `orders_archive.json`，不呼叫網路）→ `data/guide.json` / `data/guide.js`。所有數字來自實際資料；標「推算」的來自成交紀錄重播。
- 人工判定文字放在 `guide/verdicts.json`：`traders.<slug> = {level: high|mid|low|na, verdict, note}`，並更新頂層 `date`。**新增帶單員時請同步新增一筆判定**（與 `reviews/<slug>.md`）；沒有判定時頁面會顯示「尚未人工判定」並仍列出自動訊號。
- Sky 案例（B 段）的文字由資料即時組成，其餘判定語意請在 verdicts 中維護。僅為資料整理，不構成投資建議。

## 資金進出：官方轉帳紀錄 + 疑似注資／出金偵測

每位帶單員頁面都有「資金進出（注資／出金）」區塊，首頁卡片在近 7 天有進出時會出現徽章。全部由 `scripts/flows.py` 在每 2 小時流程中計算（`fetch_all.py` 之後），輸出 `data/<slug>/flows.json`、`data/flows.json`；新增帶單員（`traders.json`）後自動生效，不需額外設定。

1. **官方轉帳紀錄（事實）**：幣安公開 `lead-portfolio/transfer-history`（免登入）回傳帶單帳戶 ⇄ 現貨的轉帳：`LEAD_INVEST`／`LEAD_DEPOSIT`＝注資、`LEAD_WITHDRAW`＝出金、`LEAD_FEE_DEPOSIT`＝BNB 手續費補充（不計入 U 合計）。API 只保留約 500 筆，本站合併保存於 `data/<slug>/transfers.json`（只增不刪）。
2. **殘差偵測（線索／交叉檢查）**：`fetch_all.py` 每次為每位帶單員存一份快照到 `data/<slug>/positions_snapshots.json`（權益 `marginBalance`、持倉、標記價、最大持倉量、`lastTradeTime`；隱藏持倉者為推算持倉，公開持倉者為真實持倉；兩者的成交紀錄都存 `orders_archive.json`）。
   `殘差 = 權益變動 − 區間已實現盈虧（成交紀錄 totalPnl）− 推算浮盈虧變動（已知數量的持倉）− 區間內的官方轉帳`
   - 已驗證 `marginBalance` **包含未實現盈虧**，但是是會延遲（數分鐘不更新）的快取，所以每個區間要有雜訊容許量。
   - **門檻**：`|殘差| > max(100U, 前一份權益×1%, 2×雜訊)`；雜訊＝手續費 0.05%×成交額 ＋ 資金費 0.01%/8h×持倉名目 ＋ 1.0%×已知持倉名目（涵蓋權益快取延遲）。參數在 `scripts/flows.py` 開頭。
   - **信心**：高＝所有持倉皆高信心、成交紀錄已同步、殘差 ≥2×門檻；中＝略高於門檻或含「中高」（數量為下限）持倉，或有數量未知持倉但殘差大於其漏損上限（最大持倉量×標記價變動）；低＝有數量未知持倉且無法估漏損上限，或成交紀錄可能未同步（`lastTradeTime` 晚於已存成交）。漏損上限能蓋過殘差就排除不報。
   - **權益延遲**：最新區間標「待確認」；下一區間若出現反向且 ≥50% 的殘差視為延遲回補並排除。官方轉帳以 15 分鐘延遲對進區間後先扣除。
   - 殘差為正＝疑似注資，為負＝疑似出金；正殘差且區間末推算浮虧 ≥10% 權益加註「⚠ 可能補保證金」。
   - 快照少於 2 份顯示「資料累積中」；從本站開始存快照之後才偵測、精度 2 小時、帳外跨倉保證金看不到、公開 API 沒有手續費／資金費明細。

## 幣安推薦榜精選（group: "top20"；跟單者盈虧為正）

- 來源：幣安合約跟單網頁預設「推薦」分頁，`POST bapi/futures/v1/friendly/future/copy-trade/home-page/query-list`，
  body `{"portfolioType":"RECOMMENDED","useAiRecommended":true,"timeRange":"30D","dataType":"PNL","order":"DESC","pageSize":20}`（= 網頁預設排序：30 天盈虧由高到低）。
- 2026-12-05 08:41 (UTC+8) 抓取，榜上共 154 位；已在追蹤名單的（第 1 鎏渊、2 熬鹰资本、3 Btc星辰、7 Sky株式会社、16 爽翻天、23 Tony梭哈小号）略過，往下遞補到第 26 名，原先加入 20 位新帶單員。
- **篩選（2026-12-05 11:40 UTC+8）**：只保留跟單者累計盈虧（`copierPnl`，全部期間）為正或為 0 的推薦榜帶單員；為負者已剔除，不再自動補位。篩選以當日 09:18–09:29 的公開資料為準。「我們追蹤的帶單員」不套用此規則。
- **再刪除（2026-12-05 14:47 UTC+8，Tim 要求）**：從精選再刪「one more a」（帶單僅 2 天、跟單者累計約 +116U）與「1001u致富」（帶單僅數天、跟單者累計盈虧為 0）。不再自動補位。
- 之後若現有精選帶單員的跟單者盈虧轉為負，2 小時更新會在日誌與卡片上標示（`copierPnlFlag`），**不會自動刪除**。
- traders.json 每筆加 `group: "top20"`、`rank`（榜上名次）、`listCapturedAt`（抓榜時間）；側欄／首頁分成「我們追蹤的帶單員」與「幣安推薦榜精選（跟單者盈虧為正）」。名次不會自動更新。
- 每位帶單員頁面有「資產偏好」：幣安官方 `lead-portfolio/performance/coin`（7D/30D/90D 交易量占比）＋本站平倉紀錄最常交易幣種。
- 評價 `reviews/<slug>.md` 含 `## 扛單檢查`，判定同步寫進 `guide/verdicts.json`。
