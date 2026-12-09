---
date: 2026-12-08
summary: Bitunix 小額帶單帳戶（帶單 {{profile.activeDays}}、本金 {{profile.marginBalance}}），日頻序列顯示曾於 2026-09-18 權益歸零後補金，且未登入不公開持倉與成交明細。
---
## 特徵與觀察
- Bitunix 平台公開帶單，帶單 {{profile.activeDays}}，官方 30D ROI {{perf.30D.roi}}、90D ROI {{perf.90D.roi}}、全部期間官方勝率 {{perf.ALL.winRate}}。
- 跟單者累計盈虧 {{profile.copierPnl}}（跟單資金 {{profile.copyAum}}），分潤 {{profile.profitSharingRate}}，目前跟單人數 {{profile.copyCount}}。
- 交易標的偏好集中在 BTC 與 SOL 等高流動性主流幣。

## 風險
- 帳戶起始淨入金規模極小，使官方 ROI 百分比放大幅度遠高於實際美元金額（目前權益 {{profile.marginBalance}}）。
- 依 Bitunix 官方每日序列推算，2026-09-18 帳戶權益曾完全歸零（單日虧光初始淨入金），隔日補入資金後重新交易，且隨後近兩個月累計盈虧處於水面下；因此連續資金 TWR 指數自歸零日起為 {{twr.ALL}}、日頻 MaxDD〔推算〕 {{twr.maxDD}}。
- 獲利高度集中於少數交易日；Bitunix 未登入不公開持倉、平倉明細、成交與轉帳紀錄，且僅提供 UTC+0 日頻序列，缺乏 180D／365D 統計。

## 扛單檢查
- 因 Bitunix 未登入無法取得持倉、成交與槓桿資料，扛單檢查結論為「資料不足」；但公開日頻序列已顯示權益歸零、長期水下與單日獲利高度集中等高風險線索。

## 適用情境與風險說明
- 此帳號屬於極小本金、高波動且資訊揭露受限的公開樣本；目前持倉狀態為「{{profile.positionVisibility}}」（未實現盈虧不為零時仍代表持有部位）。
- 由於缺乏逐筆成交與槓桿數據，外部觀察者無法完整評估其風控紀律；本頁僅為公開資料整理，不構成投資建議。
