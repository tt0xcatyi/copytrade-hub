---
date: 2026-12-08
summary: 連續帶單 {{profile.activeDays}} 且從未關閉專案的低槓桿長跑型帳號（槓桿中位數 {{trades.levMedian}}），回撤相對溫和，但存在多單長抱浮虧與空單對沖結構。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，已關閉專案次數為 {{profile.closeLeadCount}}，屬長期持續運行的低槓桿風格（中位數 {{trades.levMedian}}、最高 {{trades.levMax}}）。
- 官方 365D ROI {{perf.365D.roi}}、30D MDD {{perf.30D.mdd}}、90D MDD {{perf.90D.mdd}}；跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。
- 帶單本金 {{profile.marginBalance}}，標的涵蓋主流幣與美股概念合約。

## 風險
- 盈虧結構高度偏重空單與部分平倉的已實現獲利；僅統計已完全平倉（{{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}，累計 {{trades.closedPnl}}）時，收益規模明顯較含部分平倉口徑保守。
- 轉帳紀錄已達幣安 API 約 500 筆上限，早期出入金可能截斷，因此自算 TWR 依驗證規則降級不輸出。
- 幣安公開平倉明細約保留 120 天，早期明細已截斷；目前持倉狀態為「{{profile.positionVisibility}}」。

## 扛單檢查
- 屬低槓桿＋對沖緩衝的明顯扛單型態：多筆部分平倉倉位長期留場，多單虧損倉位長期持有不砍，靠低槓桿與空單獲利緩衝。

## 適用情境與風險說明
- 此策略為低槓桿、長週期且含多空對沖結構的穩步型態，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 評估時須注意長期套牢倉位的資金效率與未實現浮虧累積；本頁僅為公開資料整理，不構成投資建議。
