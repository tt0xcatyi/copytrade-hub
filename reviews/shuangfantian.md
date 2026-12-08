---
date: 2026-12-08
summary: 高頻高勝率的短線合約帳號（帶單 {{profile.activeDays}}），已完全平倉勝率 {{trades.closedWinRate}}；簡介主張不設停損且有多次關閉專案紀錄，屬抱單型風險。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、90D ROI {{perf.90D.roi}}（分母為區間固定基準）；自算 90D TWR〔推算〕 {{twr.90D}}。
- 本站歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}，交易頻率高且樣本數較充足。
- 跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}），目前帶單本金 {{profile.marginBalance}}。

## 風險
- 帶單員簡介主張不設止損、虧損勿中途退出；高勝率結構伴隨單邊行情扛單風險。
- 官方 90D MDD {{perf.90D.mdd}}、自算日頻 MaxDD〔推算〕 {{twr.maxDD}}；歷史槓桿中位數 {{trades.levMedian}}、最高 {{trades.levMax}}。
- 歷史已關閉專案次數為 {{profile.closeLeadCount}} 次；即時持倉狀態為「{{profile.positionVisibility}}」，公開介面僅能以成交紀錄推算。

## 扛單檢查
- 歸檔平倉持有時間偏短，較少見長期留場的部分平倉倉位；主要訊號來自簡介之不止損原則與偏高的專案重開次數（{{profile.closeLeadCount}} 次）。

## 適用情境與風險說明
- 此策略呈現高勝率但尾部回撤幅度大的特性，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 觀察與評估此類風格時，需留意單邊趨勢下的保證金承受度與重開專案造成的歷史斷層；本頁僅為公開資料整理，不構成投資建議。
