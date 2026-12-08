---
date: 2026-12-08
summary: 運行 {{profile.activeDays}} 的偏做多超長抱帳號，現存平倉勝率 {{trades.closedWinRate}}、跟單者累計 {{profile.copierPnl}}，但仰賴長抱承受深幅回撤（365D MDD {{perf.365D.mdd}}）。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，歷史僅關閉專案 {{profile.closeLeadCount}} 次；官方 365D ROI {{perf.365D.roi}}，自算 90D TWR〔推算〕 {{twr.90D}}。
- 本站歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}。
- 跟單者累計盈虧 {{profile.copierPnl}}，相對跟單資金 {{profile.copyAum}} 具備顯著累計正收益。

## 風險
- 超長抱持倉：多筆主力多單持有週期達數週至數月，單一方向偏重明顯。
- 回撤偏深：官方 90D MDD {{perf.90D.mdd}}、365D MDD {{perf.365D.mdd}}，自算日頻 MaxDD〔推算〕 {{twr.maxDD}}。
- 帶單本金 {{profile.marginBalance}} 規模相對不大，簡介中關於延遲與管理規模之描述屬自述且無法以公開資料驗證；目前持倉狀態為「{{profile.positionVisibility}}」。

## 扛單檢查
- 現存明細勝率高但官方長期勝率較低，且伴隨近六成官方回撤與超長持倉週期，呈現典型長抱扛浮虧結構。

## 適用情境與風險說明
- 此策略偏向偏多長週期波段持倉，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 觀察重點在於能否承受持續數週以上、幅度達四至六成的淨值回撤；本頁僅為公開資料整理，不構成投資建議。
