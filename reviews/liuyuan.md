---
date: 2026-12-08
summary: 大資金高槓桿超長線帳號（帶單本金 {{profile.marginBalance}}），擅長大波段做空，但官方 90D MDD 高達 {{perf.90D.mdd}} 且長期部分平倉留場，屬極高波動型態。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，帶單本金 {{profile.marginBalance}}，跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}）。
- 官方 30D ROI {{perf.30D.roi}}、90D ROI {{perf.90D.roi}}（注意：因大額出入金與日內順序無法在日頻拆解，自算 TWR 標示為無法可靠重建）。
- 獲利高度集中於少數做空大波段，已完全平倉 {{trades.closedCount}} 筆、累計已實現 {{trades.closedPnl}}。

## 風險
- 官方回撤極深：90D MDD {{perf.90D.mdd}}、180D MDD {{perf.180D.mdd}}；槓桿中位數 {{trades.levMedian}}、最高 {{trades.levMax}}。
- 歸檔平倉筆數少且獲利高度集中，多筆倉位長期以「部分平倉」狀態留場；歷史已關閉專案 {{profile.closeLeadCount}} 次。
- 目前持倉狀態為「{{profile.positionVisibility}}」，公開介面僅能依靠成交重播推算即時曝險。

## 扛單檢查
- 屬高槓桿長抱型明顯扛單結構：多筆倉位持倉時間以月計，歷史上存在抱單逾三個月才認賠的大額虧損多單。

## 適用情境與風險說明
- 此策略為極高槓桿、超長持有且極端波動的波段型態，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 在接近九成等級的歷史回撤結構下，帳戶存在高度集中與大幅回吐風險；本頁僅為公開資料整理，不構成投資建議。
