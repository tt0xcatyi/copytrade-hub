---
date: 2026-12-08
summary: 高槓桿重倉與逆勢攤平風格帳號，曾於 2026-12-05 因 ETH 20x 多單認賠導致本金歸零並造成跟單者巨額虧損（目前累計 {{profile.copierPnl}}），後續再注資重啟。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，歸檔已完全平倉（含歷史關聯帳號）共 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}。
- 標的集中於主流合約（ETH、BTC 與部分熱門標的），交易活躍度高。
- 歷史歸檔與成交紀錄較完整，目前帶單本金為 {{profile.marginBalance}}。

## 風險
- 2026-12-05 曾因一筆 ETH 20x 多單大額認賠導致帶單本金歸零，官方 30D MDD {{perf.30D.mdd}}、自算日頻 MaxDD〔推算〕 {{twr.maxDD}}，造成跟單者累計盈虧達 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。
- 主號已關閉專案次數為 {{profile.closeLeadCount}} 次，且關聯歷史帳號亦有多次關閉紀錄與舊單虧損。
- 高槓桿（中位數 {{trades.levMedian}}、最高 {{trades.levMax}}）搭配逆勢加碼攤平，單一趨勢行情即可擊穿帳戶；目前持倉狀態為「{{profile.positionVisibility}}」。

## 扛單檢查
- 屬高槓桿逆勢攤平的明顯扛單型態：多數平倉雖收在獲利，但遇單邊行情不回頭時會出現毀滅性回撤，歷史已實際發生過一次單筆歸零事件。

## 適用情境與風險說明
- 此帳號屬於極高尾部風險的高勝率攤平結構，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 任何高勝率但無嚴格停損的逆勢加碼策略，都存在單次極端事件抹除所有累計獲利的結構性風險；本頁僅為公開資料整理，不構成投資建議。
