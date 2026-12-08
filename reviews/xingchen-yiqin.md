---
date: 2026-12-08
summary: 運行 {{profile.activeDays}}、從未關閉專案的高勝率帳號（平倉勝率 {{trades.closedWinRate}}、跟單者累計 {{profile.copierPnl}}），但空單虧損持有偏長且存在高比例逆勢攤平。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，歷史已關閉專案次數為 {{profile.closeLeadCount}}，運行時間超過一年。
- 官方 30D ROI {{perf.30D.roi}}、90D ROI {{perf.90D.roi}}、90D MDD {{perf.90D.mdd}}；自算 90D TWR〔推算〕 {{twr.90D}}、日頻 MaxDD〔推算〕 {{twr.maxDD}}。
- 歸檔已完全平倉 {{trades.closedCount}} 筆，勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}；跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。

## 風險
- 雖中位槓桿為 {{trades.levMedian}}，但歷史最高槓桿曾達 {{trades.levMax}}，偶發單筆虧損占累計已實現獲利比重偏高。
- 交易量對單一主流幣（ETH）集中度高，且早期平倉明細超出幣安約 120 天保留期而存在截斷。
- 目前持倉狀態為「{{profile.positionVisibility}}」，公開介面僅能以成交重播推算即時部位。

## 扛單檢查
- 空單虧損單平均持有時間遠長於獲利單，且成交紀錄中過半數加碼位於比均價更差之價位（逆勢攤平），具明確扛單跡象。

## 適用情境與風險說明
- 此帳號屬長期運行、高勝率但伴隨逆勢攤平與偶發高槓桿波動的風格，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 評估時須平衡長期未重開的紀錄優勢與高勝率背後的尾部單筆虧損風險；本頁僅為公開資料整理，不構成投資建議。
