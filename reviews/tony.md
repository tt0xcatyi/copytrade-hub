---
date: 2026-12-08
summary: 現專案運行 {{profile.activeDays}}、短線做空為主的帳號，歷史已關閉專案達 {{profile.closeLeadCount}} 次且舊專案明細偏虧損，樣本偏短且集中度高。
---
## 特徵與觀察
- 現專案帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、30D MDD {{perf.30D.mdd}}；自算 90D TWR〔推算〕 {{twr.90D}}。
- 交易節奏偏快、持倉中位時間短，操作偏向做空；歸檔已完全平倉 {{trades.closedCount}} 筆（含歷史專案），勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}。
- 跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。

## 風險
- 歷史已關閉專案次數高達 {{profile.closeLeadCount}} 次，且可撈取之歷史專案舊單合計為虧損，呈現重開專案重置面板的風險型態。
- 獲利高度集中在單一標的空單，且現專案運行時間僅 {{profile.activeDays}}，樣本代表性仍有限。
- 帶單本金 {{profile.marginBalance}} 規模偏小，歷史槓桿跨度大（中位數 {{trades.levMedian}}、最高 {{trades.levMax}}）；目前持倉狀態為「{{profile.positionVisibility}}」。

## 扛單檢查
- 現專案平倉紀錄偏短線、未見長抱浮虧，但高頻率關閉專案（{{profile.closeLeadCount}} 次）與歷史舊單虧損顯示「扛不過即重開」之風險特徵。

## 適用情境與風險說明
- 此帳號屬短樣本、高重開頻率、標的集中的高風險輪廓，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 評估時應將歷史專案紀錄納入全貌，而非僅看現專案短期帳面數據；本頁僅為公開資料整理，不構成投資建議。
