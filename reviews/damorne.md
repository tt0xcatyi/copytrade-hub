---
date: 2026-12-08
summary: 現專案帶單 {{profile.activeDays}}、低中位槓桿（{{trades.levMedian}}）但高重開專案次數（{{profile.closeLeadCount}} 次）的帳號，虧損單平均持有時間顯著長於獲利單。
---
## 特徵與觀察
- 現專案帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、90D MDD {{perf.90D.mdd}}；自算 90D TWR〔推算〕 {{twr.90D}}、日頻 MaxDD〔推算〕 {{twr.maxDD}}。
- 歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}。
- 跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}），目前帶單本金 {{profile.marginBalance}}。

## 風險
- 歷史已關閉專案次數高達 {{profile.closeLeadCount}} 次，新專案數據無法完整呈現過往歷史專案的虧損。
- 交易標的集中度極高（單一標的交易量占比偏重），且偶爾使用高達 {{trades.levMax}} 的槓桿。
- 目前持倉狀態為「{{profile.positionVisibility}}」，公開介面僅能以成交重播推算即時持倉。

## 扛單檢查
- 多空兩側虧損單的平均持有時間皆顯著長於獲利單，且歷史曾見同幣種多空同時建倉之對沖結構，具明確扛單跡象。

## 適用情境與風險說明
- 此策略帳面回撤偏低，但伴隨極高專案重開次數與「短止盈、長抱虧」之持有時間不對稱特徵，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 評估時須同時檢視歷史關閉紀錄與標的集中風險；本頁僅為公開資料整理，不構成投資建議。
