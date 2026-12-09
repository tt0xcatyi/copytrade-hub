---
date: 2026-12-08
summary: 帶單 {{profile.activeDays}} 且從未關閉專案的帳號，中位槓桿 {{trades.levMedian}}、跟單者累計 {{profile.copierPnl}}，但多單虧損持有時間明顯長於獲利單。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，歷史已關閉專案次數為 {{profile.closeLeadCount}}，未見重開洗白紀錄。
- 官方 30D ROI {{perf.30D.roi}}、90D ROI {{perf.90D.roi}}、90D MDD {{perf.90D.mdd}}；自算 90D TWR〔推算〕 {{twr.90D}}、自算 Sharpe〔推算〕 {{twr.sharpe}}。
- 歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}；跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。

## 風險
- 雖中位槓桿為 {{trades.levMedian}}，但仍有一定比例交易達到 {{trades.levMax}} 高槓桿，自算日頻 MaxDD〔推算〕達 {{twr.maxDD}}。
- 目前持倉狀態為「{{profile.positionVisibility}}」，公開介面僅能透過成交紀錄重播推算即時部位。
- 幣安平倉明細視窗有限，早期紀錄存在部分截斷。

## 扛單檢查
- 多單虧損單平均持有時間遠高於獲利單，歷史上曾出現高槓桿多單持有逾一個月後認賠之紀錄，具明確扛單跡象。

## 適用情境與風險說明
- 此策略交易頻率較高、未曾重開專案，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 觀察重點在於多單逆行時的抱單週期與 20x 級槓桿倉位的回撤擴張；本頁僅為公開資料整理，不構成投資建議。
