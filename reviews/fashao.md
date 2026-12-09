---
date: 2026-12-08
summary: 持倉公開的高槓桿波段帳號（帶單 {{profile.activeDays}}），帳面報酬亮眼但勝率偏低且獲利高度集中，跟單者累計盈虧為 {{profile.copierPnl}}。
---
## 特徵與觀察
- 持倉狀態為「{{profile.positionVisibility}}」，公開介面可直接檢視即時部位與未實現盈虧，資訊透明度較高。
- 帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、90D ROI {{perf.90D.roi}}；自算 90D TWR〔推算〕 {{twr.90D}}。
- 偏重做空波段操作，帶單本金 {{profile.marginBalance}}，已關閉專案次數為 {{profile.closeLeadCount}}。

## 風險
- 歸檔已完全平倉 {{trades.closedCount}} 筆、勝率 {{trades.closedWinRate}}，獲利高度集中在少數大單，單筆虧損幅度亦相當顯著。
- 槓桿倍數高（中位數 {{trades.levMedian}}、最高 {{trades.levMax}}），官方 90D MDD {{perf.90D.mdd}}、自算日頻 MaxDD〔推算〕 {{twr.maxDD}}；歷史舊單曾出現明顯虧損。
- 跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}），反映波段高槓桿策略在進場時點落差下，跟單結果與帳面表現容易分歧。

## 扛單檢查
- 虧損單持有時間普遍短於獲利單且會認賠，無久放部分平倉倉位；主要風險源自高槓桿與單筆波動規模。

## 適用情境與風險說明
- 此策略為高槓桿、低頻波段、勝率中等但單筆波動大的型態，分潤 {{profile.profitSharingRate}}、目前跟單人數 {{profile.copyCount}}。
- 雖具備即時持倉透明優勢，但運行天數尚短且跟單者整體盈虧落後帳面，評估時須留意進場時機風險；本頁僅為公開資料整理，不構成投資建議。
