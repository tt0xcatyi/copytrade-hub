---
date: 2026-12-08
summary: 依靠少數大波段做空創造高額收益的高槓桿帳號（跟單者累計 {{profile.copierPnl}}），但單筆盈虧極端、回撤極深，且大額出入金導致日頻 TWR 無法可靠重建。
---
## 特徵與觀察
- 帶單 {{profile.activeDays}}，帶單本金 {{profile.marginBalance}}，跟單資金 {{profile.copyAum}}，跟單者累計盈虧 {{profile.copierPnl}}。
- 官方 30D ROI {{perf.30D.roi}}、365D ROI {{perf.365D.roi}}（注意：官方 365D 分母為早期小額初始本金，受出入金影響甚鉅，非時間加權報酬）。
- 倉位集中度高、操作頻率中等，歸檔已完全平倉 {{trades.closedCount}} 筆、勝率 {{trades.closedWinRate}}、累計已實現 {{trades.closedPnl}}，利潤高度來自做空波段。

## 風險
- 獲利高度集中於極少數大單，同時也存在極大額的單筆虧損，盈虧波動極為劇烈；槓桿中位數 {{trades.levMedian}}、最高 {{trades.levMax}}。
- 官方回撤極深：30D MDD {{perf.30D.mdd}}、180D MDD {{perf.180D.mdd}}；帶單員簡介亦自述屬超高槓桿風格。
- 因歷史單日存在大額出金與日內盈虧順序無法在日頻拆分，自算 TWR 驗證不通過並降級；歷史已關閉專案 {{profile.closeLeadCount}} 次；目前持倉狀態為「{{profile.positionVisibility}}」；常涉流動性較低標的，滑點風險較高。

## 扛單檢查
- 平倉單持有時間偏短、虧損單會執行認賠且無久放部分平倉；主要自動警示來自歷史關閉專案次數（{{profile.closeLeadCount}} 次）與單筆極端虧損幅度。

## 適用情境與風險說明
- 此策略屬極高波動、集中押注大波段的風格，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 需特別注意帶單帳戶與跟單帳戶在外部補保證金機制與滑點上的結構差異；本頁僅為公開資料整理，不構成投資建議。
