---
date: 2026-12-08
summary: 持倉公開的高槓桿短線帳號（帶單 {{profile.activeDays}}），已完全平倉勝率 {{trades.closedWinRate}}、跟單者累計 {{profile.copierPnl}}，但樣本天數仍短且全面使用高槓桿。
---
## 特徵與觀察
- 持倉狀態為「{{profile.positionVisibility}}」，外部可直接檢視即時部位。
- 現專案帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、30D MDD {{perf.30D.mdd}}；自算 90D TWR〔推算〕 {{twr.90D}}（未滿 90 天按實際天數計算）。
- 歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}；跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。

## 風險
- 全面高槓桿運作：槓桿中位數 {{trades.levMedian}}、最高 {{trades.levMax}}，逆行時保證金緩衝極薄。
- 運行時間僅 {{profile.activeDays}}，尚未達 30 天風險指標門檻（自算 Sharpe 顯示樣本不足），績效高度依賴近期單一市場區間。
- 歷史已關閉專案 {{profile.closeLeadCount}} 次，且歷史曾見同幣種多空並存操作。

## 扛單檢查
- 目前未見久放部分平倉或長期扛浮虧紀錄，扛單層級暫判為未見明顯扛單；但因現專案樣本天數過短，仍須長期追蹤觀察。

## 適用情境與風險說明
- 此帳號屬高槓桿、短週期、高頻操作的初期樣本，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 樣本低於 30 天時，所有年化報酬與勝率統計均具高度不確定性；本頁僅為公開資料整理，不構成投資建議。
