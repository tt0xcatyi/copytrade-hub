---
date: 2026-12-08
summary: 高頻做空、高勝率（{{trades.closedWinRate}}）且高槓桿（中位數 {{trades.levMedian}}）帳號，成交紀錄呈現極高比例逆勢攤平，且已有多次關閉專案紀錄。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、90D MDD {{perf.90D.mdd}}，跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。
- 歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}，操作方向高度集中於做空。
- 目前專案帳面回撤數值偏低，交易樣本筆數多。

## 風險
- 槓桿普遍偏高（中位數 {{trades.levMedian}}、最高 {{trades.levMax}}），高比例交易處於 20x 水準，一旦遭遇空頭軋空風險極高。
- 歷史已關閉專案次數為 {{profile.closeLeadCount}} 次，且近期資料快照與轉帳記錄出現專案異動，導致日頻 TWR 驗證不通過並降級（不輸出自算風險比率）。
- 目前持倉狀態為「{{profile.positionVisibility}}」，外部無法直接驗證即時部位。

## 扛單檢查
- 成交紀錄中絕大多數加碼發生於比原均價更差的價位（典型逆勢攤平），加上空單虧損持有時間偏長與多次重開紀錄，呈現明確扛單跡象。

## 適用情境與風險說明
- 此帳號屬高頻高勝率、高槓桿逆勢加碼型態，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 評估時須注意高槓桿攤平在單邊強趨勢行情下的極端尾部風險與專案關閉延續性；本頁僅為公開資料整理，不構成投資建議。
