---
date: 2026-12-08
summary: 運行 {{profile.activeDays}}、從未關閉專案的長線大資金帳號，現存平倉勝率極高且跟單者累計 {{profile.copierPnl}}，但長抱結構伴隨約五成水準的深幅回撤。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，已關閉專案次數為 {{profile.closeLeadCount}}（未曾關專案重開）；官方 365D ROI {{perf.365D.roi}}，自算 90D TWR〔推算〕 {{twr.90D}}。
- 帶單本金 {{profile.marginBalance}}，跟單資金 {{profile.copyAum}}，跟單者累計盈虧 {{profile.copierPnl}}。
- 本站歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}，標的偏向大波段持倉。

## 風險
- 回撤偏深：官方 90D MDD {{perf.90D.mdd}}、365D MDD {{perf.365D.mdd}}，自算日頻 MaxDD〔推算〕 {{twr.maxDD}}。
- 持倉週期以週計，屬於承受深幅浮虧等待趨勢兌現的長抱風格，且交易筆數偏少、獲利集中在少數大波段。
- 幣安公開平倉明細約保留 120 天，更早期的交易紀錄已被官方截斷；目前持倉狀態為「{{profile.positionVisibility}}」。

## 扛單檢查
- 現存已平倉紀錄幾乎全數獲利，但官方深幅回撤與長期官方勝率差距顯示過程存在顯著浮虧承壓，屬長抱型扛單風險。

## 適用情境與風險說明
- 此策略偏向低頻長週期趨勢持倉，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 評估時須注意長抱浮虧期間對資金曲線與心態的考驗，以及進場時點落後原倉位造成的浮虧承接風險；本頁僅為公開資料整理，不構成投資建議。
