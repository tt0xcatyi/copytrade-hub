import { ICONS } from '../icons.js';
import { basisBadge } from '../format.js';

export function renderMethod(root) {
  const rows = [
    ['日頻時間加權報酬 (TWR)', '∏(1 + r_d) − 1；r_d = dPnL_d ÷ (E_{d-1} + Σ w_i·F_i)（Modified Dietz）', 'Binance: PNL_365D + transfers.json + marginBalance；Bitunix: daily[]', '日頻（UTC+0）；需通過權益正值與期初誤差 ≤10% 驗證閘門，且轉帳未達 API 500 筆上限', 'inferred'],
    ['年化波動率', 'std(r_d) × √365（加密市場全年無休）', '日頻 TWR 序列 r_d', '需 TWR 驗證通過且樣本 n ≥ 30 天', 'inferred'],
    ['Sharpe（自算）', 'mean(r_d) ÷ std(r_d) × √365（無風險利率 = 0）', '日頻 TWR 序列 r_d', '需 n ≥ 30 天；短樣本高報酬易高估，頁面標示天數與起訖', 'inferred'],
    ['Sortino（自算）', 'mean(r_d) ÷ √mean(min(r_d, 0)²) × √365', '日頻 TWR 序列 r_d', '需 n ≥ 30 天且下行交易日 ≥ 5 天', 'inferred'],
    ['Calmar（自算）', '年化 TWR ÷ MaxDD（n ≥ 90）；不足 90 天改為未年化期間 TWR ÷ MaxDD', '日頻 TWR 序列 r_d', 'n ≥ 90 才年化；30–89 天標明未年化；<30 天顯示樣本不足', 'inferred'],
    ['最大回撤 MaxDD（自算）', '在累計淨值指數 I_d = ∏(1 + r_d) 上計算 max((peak − I_d) ÷ peak)', '日頻 TWR 指數 I_d', '日頻限制：日內回撤看不到，通常 ≤ 真實與官方 MDD', 'inferred'],
    ['回撤事件表與水下天數', '取前 5 次最大回撤：峰值日、谷底日、恢復日、深度、回撤天數與恢復天數', '日頻 TWR 指數 I_d', '日頻；未回到前高者標示「未恢復」', 'inferred'],
    ['滾動 30D 報酬與回撤', '以 30 個交易日滑動視窗計算累計 TWR 與視窗內 MaxDD', '日頻 TWR 序列 r_d', '需有效日數 ≥ 60 天', 'inferred'],
    ['獲利集中度', '最大單筆盈虧 ÷ 總已實現盈虧、扣除最大單後淨盈虧、前 3 大單占比', 'trades[].pnl（預設已完全平倉）', '受幣安平倉明細約 120 天截斷限制，附涵蓋區間', 'computed'],
    ['持倉與幣種集中度 (HHI)', 'Σ(占比²)；已平倉依 |PnL| 占比、目前持倉依名目價值占比', 'trades[] / openPositions / inferred.positions', 'HHI 越接近 1 代表越高度集中於單一標的', 'computed'],
    ['歷史槓桿分布', '以開倉保證金加權之 P25 / 中位數 / P75 與 ≥20x 筆數占比', 'trades[].leverage、margin', '僅涵蓋有歸檔明細區間；Bitunix 無資料', 'computed'],
    ['有效槓桿與曝險', 'Σ持倉名目 ÷ marginBalance', '公開持倉或推算持倉 + detail.marginBalance', '單一時點；歷史曝險序列自 2 小時快照起累積', 'inferred'],
    ['尾端風險', '最大單筆虧損金額與占當時推算權益比、最大連虧筆數、虧損中位與最差 5%', 'trades[].pnl + 反推每日權益', '權益驗證未通過時僅顯示美元金額，不顯示 %', 'computed'],
    ['勝率、Wilson 95% 區間、盈虧比與期望值', '預設「已完全平倉」口徑；勝率附 Wilson 95% 信賴區間；盈虧比 = 均贏 ÷ |均虧|；PF = 總贏 ÷ |總虧|', 'trades[].pnl（部分平倉另列）', '樣本 < 30 筆標示樣本短警示', 'computed'],
    ['歷史回放（取代跟單試算）', '以真實日頻 r_d 套用倍率、每日滑點拖累與簡化高水位分潤，對任一起始日持有 N 天計算 P10/P50/P90 分佈', '日頻 r_d + detail.profitSharingRate', '僅通過 TWR 驗證開放；歷史回放非預測，日頻不含日內爆倉', 'inferred'],
    ['官方績效 (ROI / MDD / Sharpe)', '直接呈現交易所公開 API 回傳數值，保留原貌並標示口徑差異', 'lead.performance[7D..365D / ALL]', '幣安官方 ROI 分母為各區間固定值（非 TWR）；官方 Sharpe 五區間回傳同值且區間未公開', 'official'],
  ];

  const naItems = [
    ['強平距離與維持保證金', '交易所免登入公開介面不提供帳戶維持保證金率與強平價。'],
    ['日內回撤（Intraday DD）', '官方歷史序列為日頻（UTC+0），無法觀測盤中高槓桿浮虧與爆倉邊緣。'],
    ['逐筆手續費與資金費率明細', '公開 API 不揭露逐筆手續費與資金費結算；可能造成權益反推微小誤差（通常 < 5%）。'],
    ['跟單者名單與個別帳戶報酬', '公開介面僅提供合計 copierPnl（是否已扣分潤未公開），無法反推個別跟單者報酬率。'],
    ['快照啟用前之歷史槓桿／曝險序列', '本站每 2 小時自存快照採只增不刪分月歸檔，歷史曝險僅自建檔日起累積。'],
    ['Bitunix 持倉、平倉、成交、轉帳與 180D/365D', 'Bitunix 未登入不公開上述端點，本站不登入亦不嘗試繞過，統一以「無資料」誠實呈現。'],
  ];

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">${ICONS.book()} 方法論與指標口徑規範</h1>
        <p class="page-sub">本總站所有指標的數學定義、資料欄位、驗證閘門與不可觀測邊界。所有資料均來自免登入公開介面，不構成投資建議。</p>
      </div>
    </div>

    <div class="callout info">
      <span class="callout-icon">${ICONS.info()}</span>
      <div>
        <strong>為什麼 v2 移除「保證金加權報酬率 (retPct)」、「年度總和 pill」與「ROI × 本金試算」？</strong><br>
        1. 逐筆開倉保證金加總會隨換手頻率膨脹，並非真實資本報酬率，各月分母不同更不可相加。<br>
        2. 幣安官方 ROI 序列採「區間固定分母」（例如 365D 常以開戶首筆小額入金為分母），遇大額出入金會嚴重失真，不能直接乘以跟單本金推算收益。<br>
        3. 本站已改採日頻時間加權報酬（TWR）搭配嚴格驗證閘門，驗證未通過者誠實降級、不補假數字。
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">指標定義與可算性總表</h2>
      </div>
      <div class="tbl-wrap">
        <table class="data-tbl">
          <thead>
            <tr>
              <th>指標名稱</th>
              <th>定義與公式</th>
              <th>來源欄位</th>
              <th>頻率與樣本限制</th>
              <th>預設口徑</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(([name, formula, src, lim, basis]) => `
              <tr>
                <td style="font-weight:600">${name}</td>
                <td class="wrap">${formula}</td>
                <td class="wrap mono" style="font-size:11.5px">${src}</td>
                <td class="wrap">${lim}</td>
                <td>${basisBadge(basis)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">TWR 驗證閘門規則（誠實降級機制）</h2>
      </div>
      <ul style="margin:0;padding-left:20px;color:var(--text-secondary)">
        <li><strong>正向反推檢查</strong>：以目前權益 <code>marginBalance</code> 結合官方 <code>PNL_365D</code> 與主專案穩定幣轉帳紀錄向前回推每日權益 <code>E_{d-1} = E_d − dPnL_d − F_d</code>，全程每日日末權益必須 &gt; 0。若因單日大額出入金與日內盈虧順序衝突導致路徑出現負值（如 <code>aoying</code>、<code>liuyuan</code>），判定為「無法可靠重建」並停用自算風險比率。</li>
        <li><strong>期初權益核對</strong>：若帶單起始日落於 365 天視窗內，反推開戶前餘額對首筆 <code>LEAD_INVEST</code> 之誤差必須 ≤ 10%；超過則降級。</li>
        <li><strong>轉帳截斷偵測</strong>：幣安轉帳 API 約有 500 筆上限；若歸檔轉帳數達 ≥ 490 筆（如 <code>sky</code>），視為早期出入金可能截斷並降級。</li>
        <li><strong>單日獲利後大額出金保護</strong>：若某日淨出金超過當日初權益（或使正盈虧日之 Modified Dietz 分母低於期初權益 50%），該日分母下限採期初權益，避免分母趨零造成單日報酬失真。</li>
      </ul>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">明確「無資料」邊界清單（絕不以推估填補）</h2>
      </div>
      <div class="tbl-wrap">
        <table class="data-tbl">
          <thead>
            <tr><th>項目</th><th>無法取得之原因</th></tr>
          </thead>
          <tbody>
            ${naItems.map(([k, v]) => `<tr><td style="font-weight:600">${k}</td><td class="wrap">${v}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
