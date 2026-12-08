---
date: 2026-12-08
summary: 現專案帶單 {{profile.activeDays}} 的短樣本帳號，已完全平倉勝率 {{trades.closedWinRate}}、跟單者累計 {{profile.copierPnl}}，但成交紀錄顯示極高比例逆勢攤平且多單虧損抱單偏長。
---
## 特徵與觀察
- 現專案帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、30D MDD {{perf.30D.mdd}}；自算 90D TWR〔推算〕 {{twr.90D}}（未滿 90 天按實際天數計算）。
- 歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}；中位槓桿 {{trades.levMedian}}、最高 {{trades.levMax}}。
- 跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。

## 風險
- 運行時間僅 {{profile.activeDays}}，尚未滿 30 天風險指標門檻（自算 Sharpe 顯示樣本不足），短期高勝率統計代表性有限。
- 歷史已關閉專案次數為 {{profile.closeLeadCount}} 次；目前持倉狀態為「{{profile.positionVisibility}}」。

## 扛單檢查
- 多單虧損單平均持有時間遠長於獲利單，且成交紀錄中絕大部分加碼發生在比均價更差的價位（逆勢攤平），具明確扛單跡象。

## 適用情境與風險說明
- 此帳號屬於運行初期、中低槓桿但具明顯逆勢加碼特徵的短樣本，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 短期樣本不足以推斷跨多空週期的耐震能力；本頁僅為公開資料整理，不構成投資建議。
