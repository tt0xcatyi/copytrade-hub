import { ICONS } from '../icons.js';
import {
  esc, num, signedClass, fmtPct, fmtUsd, fmtCompactUsd, fmtHold,
  fmtDateTime8, fmtDate8, basisBadge, verdictBadge, completenessBadge,
  infoTip, parseReviewMarkdown,
} from '../format.js';
import {
  destroyCharts, renderEquityChart, renderUnderwaterChart,
  renderBarChart, renderRollingChart,
} from '../charts.js?v=20261209';

const TABS = [
  { id: 'overview', label: '概覽', icon: 'overview' },
  { id: 'risk', label: '風險', icon: 'activity' },
  { id: 'trades', label: '交易', icon: 'list' },
  { id: 'positions', label: '持倉', icon: 'layers' },
  { id: 'flows', label: '資金進出', icon: 'flow' },
  { id: 'kangdan', label: '扛單檢查', icon: 'shield' },
  { id: 'copiers', label: '跟單者', icon: 'users' },
  { id: 'replay', label: '歷史回放', icon: 'replay' },
  { id: 'review', label: '評價', icon: 'file' },
  { id: 'disclosure', label: '資料說明', icon: 'info' },
];

function parseTabHash(rawHash) {
  const h = decodeURIComponent((rawHash || '').replace(/^#/, ''));
  if (!h || h === 'overview') return { tab: 'overview', month: null };
  if (h === 'sim' || h === 'replay') return { tab: 'replay', month: null };
  if (/^m-\d{4}-\d{2}$/.test(h)) return { tab: 'trades', month: h.slice(2) };
  if (TABS.some((t) => t.id === h)) return { tab: h, month: null };
  return { tab: 'overview', month: null };
}

function sliceSeries(series, rangeKey) {
  if (!series || !series.length) return [];
  const map = { '7D': 7, '30D': 30, '90D': 90, '180D': 180, '365D': 365, ALL: null };
  const lim = map[rangeKey];
  return lim && series.length > lim ? series.slice(-lim) : series;
}

export function renderTrader(root, bundle, { navigate }) {
  const { metrics, raw, flows, guideRow, verdict, reviewMd } = bundle;
  const p = metrics.profile;
  const q = metrics.quality;
  const off = metrics.official;
  const tw = metrics.twrMetrics;
  const dd = metrics.dailyDist;
  const tm = metrics.tradeMetrics;
  const pos = metrics.positionRisk;
  const cop = metrics.copierMetrics;
  const avail = metrics.availability;

  const initial = parseTabHash(location.hash);
  let activeTab = initial.tab;
  let focusMonth = initial.month;
  let rangeKey = 'ALL';
  let curveMode = tw.available ? 'twr' : 'cumPnL';
  let tradeScope = 'closed'; // closed (default) | withPartial
  let tradeFilter = '';

  const extUrl = p.exchange === 'bitunix'
    ? `https://www.bitunix.com/zh-tw/copy-trading/profile/${p.pid}`
    : `https://www.binance.com/zh-TC/copy-trading/lead-details/${p.pid}`;

  // Update header external exchange link
  const extBtn = document.getElementById('extExchangeBtn');
  if (extBtn) {
    extBtn.href = extUrl;
    extBtn.innerHTML = `${p.exchange === 'bitunix' ? 'Bitunix 帶單頁' : '幣安帶單頁'} ${ICONS.external()}`;
    extBtn.style.display = 'inline-flex';
  }

  function renderHeaderAndTabs() {
    const verLv = verdict ? verdict.level : null;
    return `
      <div class="page-head">
        <div style="display:flex;align-items:center;gap:12px;min-width:0">
          ${p.avatarUrl ? `<img class="trader-avatar-lg" src="${esc(p.avatarUrl)}" alt="" referrerpolicy="no-referrer">` : `<span class="trader-avatar-lg"></span>`}
          <div style="min-width:0">
            <h1 class="page-title">
              <span>${esc(p.name)}</span>
              ${p.exchange === 'bitunix' ? '<span class="badge ex-bitunix">Bitunix</span>' : '<span class="badge official">Binance</span>'}
              ${p.group === 'top20' ? '<span class="badge">推薦榜樣本</span>' : ''}
              ${verdictBadge(verLv)}
              ${completenessBadge(q.completenessLevel, `資料${q.completenessLabel}`)}
            </h1>
            <p class="page-sub">
              帶單 ${p.activeDays ?? '—'} 天 · 本金 ${fmtCompactUsd(p.marginBalance, { signed: false })} · 分潤 ${p.profitSharingRate != null ? `${num(p.profitSharingRate, 0)}%` : '—'} · 跟單 ${p.currentCopyCount ?? '—'}/${p.maxCopyCount ?? '—'} · 最後資料 ${esc(p.dataGeneratedAtText || '—')} (UTC+8)
            </p>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${p.copierPnlFlag ? `<span class="badge lv-high">${ICONS.alert()} 跟單者累計盈虧轉負</span>` : ''}
          ${!p.ok ? `<span class="badge lv-high">${ICONS.alert()} 本次抓取失敗（顯示上次資料）</span>` : ''}
        </div>
      </div>

      <div class="tab-bar" role="tablist" id="traderTabs">
        ${TABS.map((t) => `
          <button class="tab-btn ${activeTab === t.id ? 'active' : ''}" data-tab="${t.id}" role="tab" aria-selected="${activeTab === t.id}" type="button">
            ${ICONS[t.icon]()}<span>${t.label}</span>
          </button>`).join('')}
      </div>
      <div id="tabContent"></div>
    `;
  }

  // ---------------- TAB 1: OVERVIEW ----------------
  function drawOverview(container) {
    const off90 = off.ranges['90D'] || {};
    const off30 = off.ranges['30D'] || {};
    const offAllOr365 = off.ranges['365D'] || off.ranges['ALL'] || {};
    const offAllLabel = p.exchange === 'bitunix' ? '全部' : '365D';

    const twr90 = tw.available ? tw.twr['90D'] : null;
    const sh = tw.sharpe;
    const so = tw.sortino;
    const ca = tw.calmar;

    const subSeries = sliceSeries(metrics.series, rangeKey);
    const rangeStart = subSeries[0]?.d || '—';
    const rangeEnd = subSeries[subSeries.length - 1]?.d || '—';
    const periodPnlSum = subSeries.reduce((acc, s) => acc + (s.dPnL || 0), 0);
    const periodFlowCount = subSeries.filter((s) => Math.abs(s.flow || 0) > 0.01).length;

    container.innerHTML = `
      ${!tw.available ? `
        <div class="callout warn">
          <span class="callout-icon">${ICONS.alert()}</span>
          <div><strong>TWR 重建降級說明</strong>：${esc(q.twrReason)}。下方僅呈現交易所官方數值與可驗證之明細統計，不輸出自算風險比率。</div>
        </div>` : ''}
      ${tw.wipedOut ? `
        <div class="callout err">
          <span class="callout-icon">${ICONS.alert()}</span>
          <div><strong>權益歸零紀錄</strong>：日頻序列顯示帳戶曾於 <strong>${esc(tw.wipeoutDate)}</strong> 權益歸零（單日虧光累計淨入金後補金重啟），連續資金淨值指數於該日歸零（MaxDD 100%）。</div>
        </div>` : ''}

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">帶單天數</span>${basisBadge('official')}</div>
          <div class="kpi-val num">${p.activeDays ?? '—'} 天</div>
          <div class="kpi-sub">起始：${fmtDate8(p.startTime)} · 重開 ${p.closeLeadCount ?? '無資料'} 次</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">官方 90D ROI ${infoTip(off.roiNote)}</span>${basisBadge('official')}</div>
          <div class="kpi-val num ${signedClass(off90.roi)}">${fmtPct(off90.roi, 1, { arrow: true })}</div>
          <div class="kpi-sub">30D ${fmtPct(off30.roi, 1)} · ${offAllLabel} ${fmtPct(offAllOr365.roi, 1)}（固定分母）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">TWR 90D ${infoTip('日頻 Modified Dietz 時間加權報酬')}</span>${tw.available ? basisBadge('inferred') : basisBadge('na', q.twrReason)}</div>
          <div class="kpi-val num ${twr90?.value != null ? signedClass(twr90.value) : 'muted'}">${twr90?.value != null ? fmtPct(twr90.value, 1, { arrow: true }) : '無法重建'}</div>
          <div class="kpi-sub">${twr90?.days ? `${twr90.days} 天 (${twr90.start} → ${twr90.end})` : '見資料說明'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">MaxDD (自算 / 官方90D)</span>${tw.available ? basisBadge('inferred') : basisBadge('official')}</div>
          <div class="kpi-val num neg">${tw.available && tw.maxDD?.value != null ? `${num(tw.maxDD.value, 1)}%` : (off90.mdd != null ? `${num(off90.mdd, 1)}%` : '—')}</div>
          <div class="kpi-sub">官方 90D: ${off90.mdd != null ? `${num(off90.mdd, 1)}%` : '—'} · 日頻不含盤中回撤</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Sharpe / Sortino / Calmar</span>${sh?.value != null ? basisBadge('inferred') : basisBadge(tw.available ? 'sample' : 'na', sh?.reason || '')}</div>
          <div class="kpi-val num">${sh?.value != null ? num(sh.value, 2) : (tw.available ? '樣本不足' : '無資料')}</div>
          <div class="kpi-sub">Sortino ${so?.value != null ? num(so.value, 2) : '—'} · Calmar ${ca?.value != null ? `${num(ca.value, 2)}${ca.annualized ? '' : '(未年化)'}` : '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">跟單者累計盈虧</span>${basisBadge('official')}</div>
          <div class="kpi-val num ${signedClass(p.copierPnl)}">${fmtCompactUsd(p.copierPnl, { arrow: true })}</div>
          <div class="kpi-sub">跟單 AUM ${fmtCompactUsd(p.copyAum, { signed: false })} · 無個別報酬</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">${ICONS.chart()} 資金曲線與出入金事件標記</h2>
            <div class="panel-meta">區間：${esc(rangeStart)} → ${esc(rangeEnd)}（${subSeries.length} 日，區間盈虧 ${fmtUsd(periodPnlSum, 0)}，出入金事件 ${periodFlowCount} 日；三角形＝注資、菱形＝出金）</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <div class="seg-group" id="curveModeSeg">
              <button class="seg-btn ${curveMode === 'cumPnL' ? 'active' : ''}" data-mode="cumPnL" type="button">官方累計盈虧 (USD)</button>
              <button class="seg-btn ${curveMode === 'twr' ? 'active' : ''}" data-mode="twr" ${tw.available ? '' : 'disabled title="TWR 驗證未通過，無法繪製淨值指數"'} type="button">推算淨值指數 (TWR%)</button>
            </div>
            <div class="seg-group" id="rangeSeg">
              ${['7D', '30D', '90D', '180D', '365D', 'ALL'].map((r) => `
                <button class="seg-btn ${rangeKey === r ? 'active' : ''}" data-range="${r}" type="button">${r === 'ALL' ? '全部' : r}</button>`).join('')}
            </div>
          </div>
        </div>
        <div class="chart-box"><canvas id="eqChart"></canvas></div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">水下回撤圖 (Underwater Drawdown)</h2>
            ${tw.available ? basisBadge('inferred', '依日頻 TWR 淨值指數計算，看不到日內回撤') : basisBadge('na', q.twrReason)}
          </div>
          ${tw.available
            ? `<div class="chart-box sm"><canvas id="uwChart"></canvas></div>`
            : `<div class="empty-box">TWR 重建未通過驗證（${esc(q.twrReason)}），不繪製失真的水下回撤圖。</div>`}
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">交易所官方績效摘要</h2>
            ${basisBadge('official', off.roiNote)}
          </div>
          <div class="tbl-wrap">
            <table class="data-tbl">
              <thead>
                <tr>
                  <th>區間</th>
                  <th class="r">官方 ROI</th>
                  <th class="r">官方 PnL</th>
                  <th class="r">官方 MDD</th>
                  <th class="r">官方勝率</th>
                  <th class="r">跟單者 PnL</th>
                </tr>
              </thead>
              <tbody>
                ${Object.entries(off.ranges).map(([r, row]) => `
                  <tr>
                    <td style="font-weight:600">${esc(r)}</td>
                    <td class="r num ${signedClass(row.roi)}">${fmtPct(row.roi, 1, { arrow: true })}</td>
                    <td class="r num ${signedClass(row.pnl)}">${fmtCompactUsd(row.pnl, { arrow: true })}</td>
                    <td class="r num neg">${row.mdd != null ? `${num(row.mdd, 1)}%` : '—'}</td>
                    <td class="r num">${row.winRate != null ? `${num(row.winRate, 1)}%` : '—'}</td>
                    <td class="r num ${signedClass(row.copierPnl)}">${fmtCompactUsd(row.copierPnl, { arrow: true })}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
          <div style="margin-top:8px;font-size:11.5px;color:var(--text-muted)">
            官方 Sharpe：<strong>${off.sharpRatio != null ? num(off.sharpRatio, 2) : '官方無資料'}</strong>（${esc(off.sharpRatioNote)}）。${esc(off.roiNote)}。
          </div>
        </div>
      </div>
    `;

    renderEquityChart(container.querySelector('#eqChart'), subSeries, { mode: curveMode, rebase: rangeKey !== 'ALL' });
    if (tw.available) renderUnderwaterChart(container.querySelector('#uwChart'), subSeries);

    container.querySelectorAll('#curveModeSeg [data-mode]').forEach((b) => {
      b.addEventListener('click', () => { curveMode = b.dataset.mode; renderCurrentTab(); });
    });
    container.querySelectorAll('#rangeSeg [data-range]').forEach((b) => {
      b.addEventListener('click', () => { rangeKey = b.dataset.range; renderCurrentTab(); });
    });
  }

  // ---------------- TAB 2: RISK ----------------
  function drawRisk(container) {
    const scopeData = tm.available ? tm[tradeScope] : null;
    const lev = scopeData?.leverageDist;
    const tail = scopeData?.tailRisk;
    const symConc = scopeData?.symbolConcentration;
    const events = tw.drawdownEvents || [];
    const rolling = tw.rolling30D || [];

    container.innerHTML = `
      <div class="kpi-grid cols-5">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">年化波動率</span>${tw.annualizedVol?.value != null ? basisBadge('inferred') : basisBadge('na', tw.annualizedVol?.reason || '')}</div>
          <div class="kpi-val num">${tw.annualizedVol?.value != null ? `${num(tw.annualizedVol.value, 1)}%` : '—'}</div>
          <div class="kpi-sub">${tw.annualizedVol?.n ? `n=${tw.annualizedVol.n} 天 · √365` : esc(tw.annualizedVol?.reason || '—')}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">目前回撤 / 水下天數</span>${tw.available ? basisBadge('inferred') : basisBadge('na')}</div>
          <div class="kpi-val num ${tw.currentDD?.value > 0 ? 'neg' : ''}">${tw.currentDD?.value != null ? `-${num(tw.currentDD.value, 1)}%` : '—'}</div>
          <div class="kpi-sub">${tw.currentDD?.underwaterDays != null ? `水下 ${tw.currentDD.underwaterDays} 天` : 'TWR 未通過驗證'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">目前有效槓桿</span>${basisBadge(pos.effLevBasis || 'na')}</div>
          <div class="kpi-val num">${pos.effLev != null ? `${num(pos.effLev, 2)}x` : '無資料'}</div>
          <div class="kpi-sub">名目 ${fmtCompactUsd(pos.totalNotional, { signed: false })} ÷ 權益</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">已平倉集中度 HHI</span>${symConc ? basisBadge('computed') : basisBadge('na')}</div>
          <div class="kpi-val num">${symConc ? num(symConc.hhi, 3) : '無資料'}</div>
          <div class="kpi-sub">越接近 1 代表越單一標的</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">最大單筆虧損</span>${tail ? basisBadge('computed') : basisBadge('na')}</div>
          <div class="kpi-val num neg">${tail ? fmtCompactUsd(tail.maxLoss, { arrow: true }) : '無資料'}</div>
          <div class="kpi-sub">${tail?.maxLossPctOfEquity != null ? `約占當時權益 ${num(tail.maxLossPctOfEquity, 1)}%〔推算〕` : (tail ? `最大連虧 ${tail.maxConsecLosses} 筆` : '無平倉明細')}</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">前 5 大回撤事件表（日頻 TWR 淨值指數）</h2>
          ${tw.available ? basisBadge('inferred') : basisBadge('na', q.twrReason)}
        </div>
        ${tw.available && events.length ? `
          <div class="tbl-wrap">
            <table class="data-tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>峰值日</th>
                  <th>谷底日</th>
                  <th>恢復日</th>
                  <th class="r">回撤深度</th>
                  <th class="r">回撤天數 (峰→谷)</th>
                  <th class="r">恢復天數 (谷→復)</th>
                  <th>狀態</th>
                </tr>
              </thead>
              <tbody>
                ${events.map((e, i) => `
                  <tr>
                    <td class="num">${i + 1}</td>
                    <td class="num">${esc(e.peakDate)}</td>
                    <td class="num">${esc(e.troughDate)}</td>
                    <td class="num">${e.recoveryDate ? esc(e.recoveryDate) : '—'}</td>
                    <td class="r num neg" style="font-weight:600">▼ -${num(e.depthPct, 2)}%</td>
                    <td class="r num">${e.ddDays} 天</td>
                    <td class="r num">${e.recoveryDays != null ? `${e.recoveryDays} 天` : '—'}</td>
                    <td>${e.recovered ? '<span class="badge lv-low">已恢復</span>' : '<span class="badge lv-high">未恢復</span>'}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : `<div class="empty-box">${tw.available ? '期間尚無明顯日頻回撤事件。' : esc(q.twrReason)}</div>`}
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">滾動 30D TWR 與滾動最大回撤</h2>
            ${rolling.length ? basisBadge('inferred') : basisBadge(tw.available ? 'sample' : 'na')}
          </div>
          ${rolling.length
            ? `<div class="chart-box sm"><canvas id="rollChart"></canvas></div>`
            : `<div class="empty-box">${tw.available ? `樣本不足（需 ≥60 天，目前 ${q.seriesDays} 天）` : 'TWR 未通過驗證'}</div>`}
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">單日盈虧分布（日頻）</h2>
            ${dd.available ? basisBadge('computed') : basisBadge('na')}
          </div>
          ${dd.available ? `
            <div class="tbl-wrap">
              <table class="data-tbl">
                <tbody>
                  <tr><td>最佳單日</td><td class="r num pos" style="font-weight:600">${fmtUsd(dd.bestDay.pnl, 2, { arrow: true })} <span class="muted">(${esc(dd.bestDay.d)})</span></td></tr>
                  <tr><td>最差單日</td><td class="r num neg" style="font-weight:600">${fmtUsd(dd.worstDay.pnl, 2, { arrow: true })} <span class="muted">(${esc(dd.worstDay.d)})</span></td></tr>
                  <tr><td>最佳單日占總盈虧比</td><td class="r num">${dd.bestDayShareOfTotal != null ? `${num(dd.bestDayShareOfTotal, 1)}%` : '—'}</td></tr>
                  <tr><td>正盈虧日 / 負盈虧日 / 平盤日</td><td class="r num"><span class="pos">${dd.posDays}</span> / <span class="neg">${dd.negDays}</span> / ${dd.flatDays}（正負比 ${dd.posNegRatio ?? '—'}）</td></tr>
                  ${tail ? `
                    <tr><td>虧損單中位數 / 最差 5% 均虧</td><td class="r num neg">${fmtUsd(tail.lossMedian, 0)} / ${fmtUsd(tail.worst5PctAvg, 0)}</td></tr>
                    <tr><td>最大連續虧損筆數</td><td class="r num">${tail.maxConsecLosses} 筆（共 ${tail.lossCount} 筆虧損單）</td></tr>
                  ` : ''}
                </tbody>
              </table>
            </div>` : '<div class="empty-box">無日頻盈虧序列</div>'}
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">歷史槓桿分布（保證金加權）</h2>
            ${lev ? basisBadge('computed', `P25 ${lev.p25}x / 中位 ${lev.median}x / P75 ${lev.p75}x`) : basisBadge('na', '無歷史槓桿明細')}
          </div>
          ${lev && lev.n ? `
            <div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px">
              範圍 <strong>${lev.min}–${lev.max}x</strong> · 保證金加權中位數 <strong>${lev.median}x</strong>（P25 ${lev.p25}x / P75 ${lev.p75}x）· ≥20x 筆數占比 <strong>${num(lev.ge20Share, 1)}%</strong>
            </div>
            <div class="chart-box xs"><canvas id="levChart"></canvas></div>`
            : `<div class="empty-box">無資料：${esc(tm.reason || '無平倉槓桿明細')}</div>`}
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">幣種盈虧集中度（Top 8）</h2>
            ${symConc ? basisBadge('computed') : basisBadge('na')}
          </div>
          ${symConc && symConc.topSymbols.length ? `
            <div class="chart-box xs"><canvas id="symConcChart"></canvas></div>`
            : `<div class="empty-box">無資料：${esc(tm.reason || '無逐筆平倉明細')}</div>`}
        </div>
      </div>
    `;

    if (rolling.length) renderRollingChart(container.querySelector('#rollChart'), rolling);
    if (lev && lev.n) {
      renderBarChart(
        container.querySelector('#levChart'),
        lev.bins.map((b) => b.label),
        lev.bins.map((b) => b.share),
        { horizontal: true, suffix: '%', colorBySign: false }
      );
    }
    if (symConc && symConc.topSymbols.length) {
      const top = symConc.topSymbols.slice(0, 8);
      renderBarChart(
        container.querySelector('#symConcChart'),
        top.map((s) => s.symbol.replace('USDT', '')),
        top.map((s) => s.pnl),
        { horizontal: true, unitPrefix: '$', colorBySign: true }
      );
    }
  }

  // ---------------- TAB 3: TRADES & MONTHLY ----------------
  function drawTrades(container) {
    if (!tm.available) {
      const months = tm.monthly || [];
      container.innerHTML = `
        <div class="callout info">
          <span class="callout-icon">${ICONS.info()}</span>
          <div><strong>無逐筆平倉明細</strong>：${esc(tm.reason)}。下方呈現依官方日頻序列整理之月度盈虧（金額為主）與推算月 TWR。${esc(tm.monthlyBoundaryNote || '')}</div>
        </div>
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">月度盈虧與月 TWR（UTC+0 日序列彙整）</h2>
            ${basisBadge('inferred')}
          </div>
          <div class="chart-box sm" style="margin-bottom:14px"><canvas id="moChart"></canvas></div>
          <div class="tbl-wrap">
            <table class="data-tbl">
              <thead><tr><th>月份</th><th class="r">交易日數</th><th class="r">正 / 負日</th><th class="r">月盈虧 (USD)</th><th class="r">月 TWR 〔推算〕</th></tr></thead>
              <tbody>
                ${months.slice().reverse().map((m) => `
                  <tr class="${focusMonth === m.month ? 'hl-row' : ''}">
                    <td class="num" style="font-weight:600">${esc(m.month)}</td>
                    <td class="r num">${m.days}</td>
                    <td class="r num"><span class="pos">${m.posDays}</span> / <span class="neg">${m.negDays}</span></td>
                    <td class="r num ${signedClass(m.pnl)}">${fmtUsd(m.pnl, 2, { arrow: true })}</td>
                    <td class="r num ${m.twrPct != null ? signedClass(m.twrPct) : 'muted'}">${m.twrPct != null ? fmtPct(m.twrPct, 1, { arrow: true }) : '—'}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
      if (months.length) {
        renderBarChart(container.querySelector('#moChart'), months.map((m) => m.month), months.map((m) => m.pnl), { unitPrefix: '$' });
      }
      return;
    }

    const sc = tm[tradeScope] || tm.closed;
    const pc = sc.profitConcentration || {};
    const months = sc.monthly || [];
    const allRawTrades = (raw && raw.trades) || [];
    const scopedTrades = tradeScope === 'closed'
      ? allRawTrades.filter((t) => !t.partial)
      : allRawTrades;
    const filteredTrades = scopedTrades.filter((t) => {
      if (focusMonth && t.month !== focusMonth) return false;
      if (tradeFilter && !t.symbol.toLowerCase().includes(tradeFilter.toLowerCase())) return false;
      return true;
    });

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px">
        <div class="seg-group" id="scopeSeg">
          <button class="seg-btn ${tradeScope === 'closed' ? 'active' : ''}" data-scope="closed" type="button">已完全平倉（預設 · ${tm.closed?.count ?? 0} 筆）</button>
          <button class="seg-btn ${tradeScope === 'withPartial' ? 'active' : ''}" data-scope="withPartial" type="button">含部分平倉（標註 · ${tm.withPartial?.count ?? 0} 筆）</button>
        </div>
        <div class="panel-meta">
          涵蓋區間：${fmtDate8(sc.firstOpen)} → ${fmtDate8(sc.lastClose)}
          ${q.tradesTruncated ? ` · <span class="badge inferred">早期明細截斷（涵蓋比 ${fmtPct((q.tradesCoverageRatio || 0) * 100, 0, { signed: false })}）</span>` : ''}
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">勝率 (Wilson 95% CI)</span>${sc.sampleWarning ? basisBadge('sample', '樣本 <30 筆') : basisBadge('computed')}</div>
          <div class="kpi-val num">${num(sc.winRate, 1)}%</div>
          <div class="kpi-sub">${sc.wins} 勝 ${sc.losses} 負 · 95% CI [${sc.wilson95 ? `${sc.wilson95[0]}%–${sc.wilson95[1]}%` : '—'}]</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">累計已實現盈虧</span>${basisBadge('computed')}</div>
          <div class="kpi-val num ${signedClass(sc.totalPnl)}">${fmtCompactUsd(sc.totalPnl, { arrow: true })}</div>
          <div class="kpi-sub">每筆期望值 ${fmtUsd(sc.expectancyPnl, 1)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">盈虧比 R:R / PF</span>${basisBadge('computed')}</div>
          <div class="kpi-val num">${sc.rr != null ? num(sc.rr, 2) : '—'} / ${sc.profitFactorInfinite ? '∞' : (sc.profitFactor != null ? num(sc.profitFactor, 2) : '—')}</div>
          <div class="kpi-sub">均贏 ${fmtCompactUsd(sc.avgWin)} · 均虧 ${fmtCompactUsd(sc.avgLoss)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">獲利集中度 (最大單)</span>${basisBadge('computed')}</div>
          <div class="kpi-val num">${pc.maxWinPctOfTotal != null ? `${num(pc.maxWinPctOfTotal, 1)}%` : '—'}</div>
          <div class="kpi-sub">扣除最大單後 ${fmtCompactUsd(pc.pnlExMaxWin)} · 前 3 大 ${pc.top3PctOfTotal != null ? `${num(pc.top3PctOfTotal, 1)}%` : '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">持倉時間 (中位 / 平均)</span>${basisBadge('computed')}</div>
          <div class="kpi-val num" style="font-size:15px">${fmtHold(sc.medianHoldMin)} / ${fmtHold(sc.avgHoldMin)}</div>
          <div class="kpi-sub">多 ${sc.sides?.Long?.count ?? 0} 筆 · 空 ${sc.sides?.Short?.count ?? 0} 筆</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">多空盈虧拆解</span>${basisBadge('computed')}</div>
          <div class="kpi-val num" style="font-size:13.5px">
            <span class="${signedClass(sc.sides?.Long?.pnl)}">多 ${fmtCompactUsd(sc.sides?.Long?.pnl)}</span>
          </div>
          <div class="kpi-sub">空 ${fmtCompactUsd(sc.sides?.Short?.pnl)}（勝率 ${sc.sides?.Short?.winRate != null ? `${num(sc.sides.Short.winRate, 0)}%` : '—'}）</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">月度報告（UTC+8 統一月界 · 金額與推算 TWR）</h2>
            <div class="panel-meta">${esc(tm.monthlyBoundaryNote || '')}</div>
          </div>
          ${focusMonth ? `<button class="seg-btn" id="clearMonthBtn" type="button">清除月份篩選 (${esc(focusMonth)})</button>` : ''}
        </div>
        <div class="chart-box xs" style="margin-bottom:14px"><canvas id="moChart"></canvas></div>
        <div class="tbl-wrap">
          <table class="data-tbl">
            <thead>
              <tr>
                <th>月份 (UTC+8)</th>
                <th class="r">筆數</th>
                <th class="r">勝 / 負</th>
                <th class="r">勝率</th>
                <th class="r">月已實現盈虧 (USD)</th>
                <th class="r">月 TWR 〔推算〕</th>
              </tr>
            </thead>
            <tbody>
              ${months.slice().reverse().map((m) => `
                <tr class="${focusMonth === m.month ? 'hl-row' : ''}" data-month-row="${esc(m.month)}" style="cursor:pointer" title="點擊篩選該月逐筆明細">
                  <td class="num" style="font-weight:600">${esc(m.month)}</td>
                  <td class="r num">${m.count}</td>
                  <td class="r num"><span class="pos">${m.wins}</span> / <span class="neg">${m.losses}</span></td>
                  <td class="r num">${num(m.winRate, 1)}%</td>
                  <td class="r num ${signedClass(m.pnl)}" style="font-weight:600">${fmtUsd(m.pnl, 2, { arrow: true })}</td>
                  <td class="r num ${m.twrPct != null ? signedClass(m.twrPct) : 'muted'}">${m.twrPct != null ? `${fmtPct(m.twrPct, 1, { arrow: true })} ${basisBadge('inferred')}` : basisBadge('na', 'TWR 降級或該月無序列')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">逐筆平倉明細（顯示前 120 筆，符合條件共 ${filteredTrades.length} 筆）</h2>
          <input type="search" id="tradeSymFilter" class="sidebar-search" style="width:200px;padding-left:10px" placeholder="篩選幣種（如 ETH）…" value="${esc(tradeFilter)}">
        </div>
        <div class="tbl-wrap">
          <table class="data-tbl">
            <thead>
              <tr>
                <th>平倉時間 (UTC+8)</th>
                <th>幣種</th>
                <th>方向</th>
                <th class="r">槓桿</th>
                <th class="r">持倉時間</th>
                <th class="r">均價 → 平倉</th>
                <th class="r">已實現盈虧 (USD)</th>
                <th>來源</th>
              </tr>
            </thead>
            <tbody>
              ${filteredTrades.slice(0, 120).map((t) => `
                <tr>
                  <td class="num">${fmtDateTime8(t.closed)}</td>
                  <td class="mono" style="font-weight:600">${esc(t.symbol.replace('USDT', ''))}</td>
                  <td><span class="badge ${t.side === 'Long' ? 'lv-low' : 'lv-high'}">${t.side === 'Long' ? '多' : '空'}</span></td>
                  <td class="r num">${t.leverage ? `${t.leverage}x` : '—'}</td>
                  <td class="r num">${t.partial ? '<span class="badge inferred">仍持倉</span>' : fmtHold(t.holdMin)}</td>
                  <td class="r num muted">${num(t.avgCost, 4)} → ${num(t.avgClose, 4)}</td>
                  <td class="r num ${signedClass(t.pnl)}" style="font-weight:600">${fmtUsd(t.pnl, 2, { arrow: true })}</td>
                  <td><span class="badge ${t.partial ? 'inferred' : 'computed'}">${t.partial ? '部分平倉' : t.src === 'current' ? '已完全平倉' : '歷史專案'}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    if (months.length) {
      renderBarChart(container.querySelector('#moChart'), months.map((m) => m.month), months.map((m) => m.pnl), { unitPrefix: '$' });
    }
    container.querySelectorAll('#scopeSeg [data-scope]').forEach((b) => {
      b.addEventListener('click', () => { tradeScope = b.dataset.scope; renderCurrentTab(); });
    });
    container.querySelectorAll('[data-month-row]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const ym = tr.dataset.monthRow;
        focusMonth = focusMonth === ym ? null : ym;
        renderCurrentTab();
      });
    });
    const clr = container.querySelector('#clearMonthBtn');
    if (clr) clr.addEventListener('click', () => { focusMonth = null; renderCurrentTab(); });
    const inp = container.querySelector('#tradeSymFilter');
    if (inp) {
      inp.addEventListener('input', () => {
        tradeFilter = inp.value;
        renderCurrentTab();
        const nextInp = container.querySelector('#tradeSymFilter');
        if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length); }
      });
    }
  }

  // ---------------- TAB 4: POSITIONS ----------------
  function drawPositions(container) {
    const isHidden = pos.visibility === 'hidden';
    const positions = pos.positions || [];

    container.innerHTML = `
      ${isHidden ? `
        <div class="callout warn">
          <span class="callout-icon">${ICONS.lock()}</span>
          <div>
            <strong>持倉已隱藏（僅跟單可見）</strong>：${esc(pos.message)}。
            ${p.exchange === 'bitunix' && Math.abs(pos.unPnl || 0) > 1e-6 ? `帳戶目前未實現盈虧為 <strong class="${signedClass(pos.unPnl)}">${fmtUsd(pos.unPnl, 2)}</strong>（≠0），代表實際有未平倉部位，絕不當成空倉。` : ''}
          </div>
        </div>` : `
        <div class="callout info">
          <span class="callout-icon">${ICONS.unlock()}</span>
          <div><strong>公開即時持倉</strong>：${esc(pos.message)}。</div>
        </div>`}

      <div class="kpi-grid cols-4">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">持倉部位數</span>${basisBadge(pos.source === 'real' ? 'official' : pos.source === 'inferred' ? 'inferred' : 'na')}</div>
          <div class="kpi-val num">${pos.source === 'unavailable' ? '無資料' : `${positions.length} 筆`}</div>
          <div class="kpi-sub">狀態：${esc(pos.state)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">總持倉名目</span>${basisBadge(pos.effLevBasis || 'na')}</div>
          <div class="kpi-val num">${pos.totalNotional != null ? fmtCompactUsd(pos.totalNotional, { signed: false }) : '無資料'}</div>
          <div class="kpi-sub">集中度 HHI：${pos.hhi != null ? num(pos.hhi, 3) : '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">有效槓桿 (名目÷權益)</span>${basisBadge(pos.effLevBasis || 'na')}</div>
          <div class="kpi-val num">${pos.effLev != null ? `${num(pos.effLev, 2)}x` : '無資料'}</div>
          <div class="kpi-sub">${esc(pos.exposureHistoryNote)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">估算未實現盈虧</span>${basisBadge(pos.source === 'real' ? 'official' : pos.source === 'inferred' ? 'inferred' : 'na')}</div>
          <div class="kpi-val num ${signedClass(pos.totalUpnl ?? pos.unPnl)}">${(pos.totalUpnl ?? pos.unPnl) != null ? fmtUsd(pos.totalUpnl ?? pos.unPnl, 2, { arrow: true }) : '無資料'}</div>
          <div class="kpi-sub">含標記價推算誤差</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${pos.source === 'real' ? '目前公開持倉明細' : '推算持倉明細（成交紀錄平均成本法重播）'}</h2>
          ${basisBadge(pos.source === 'real' ? 'official' : pos.source === 'inferred' ? 'inferred' : 'na')}
        </div>
        ${positions.length ? `
          <div class="tbl-wrap">
            <table class="data-tbl">
              <thead>
                <tr>
                  <th>幣種</th>
                  <th>方向</th>
                  <th class="r">槓桿</th>
                  <th class="r">數量</th>
                  <th class="r">開倉均價 / 標記價</th>
                  <th class="r">名目價值 (占比)</th>
                  <th class="r">未實現盈虧</th>
                  <th>信心 / 依據</th>
                </tr>
              </thead>
              <tbody>
                ${positions.map((r) => `
                  <tr>
                    <td class="mono" style="font-weight:600">${esc(r.symbol.replace('USDT', ''))}</td>
                    <td><span class="badge ${r.side === 'Long' ? 'lv-low' : 'lv-high'}">${r.side === 'Long' ? '多' : '空'}</span></td>
                    <td class="r num" title="${esc(r.levBasis || '')}">${r.leverage ? `${r.leverage}x` : '—'}</td>
                    <td class="r num">${r.qty != null ? `${num(r.qty, 4)}${r.qtyIsLowerBound ? ' (下限)' : ''}` : '<span class="badge na">數量未知</span>'}</td>
                    <td class="r num muted">${r.entry ? num(r.entry, 4) : '—'} / ${r.mark ? num(r.mark, 4) : '—'}</td>
                    <td class="r num">${r.notional != null ? `${fmtCompactUsd(r.notional, { signed: false })} (${r.notionalShare != null ? `${num(r.notionalShare, 0)}%` : '—'})` : '—'}</td>
                    <td class="r num ${signedClass(r.upnl)}">${r.upnl != null ? fmtUsd(r.upnl, 2, { arrow: true }) : '—'}</td>
                    <td><span class="badge ${r.confidence === '公開' || r.confidence === '高' ? 'lv-low' : 'inferred'}" title="${esc(r.basis || '')}">${esc(r.confidence || '—')}</span></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : `
          <div class="empty-box">
            ${p.exchange === 'bitunix'
              ? '無資料：Bitunix 未登入不公開持倉明細（不代表空倉）。'
              : pos.state === 'real_flat'
                ? '公開持倉目前為空手（0 筆部位）。'
                : pos.state === 'flat_proven'
                  ? '帳戶權益為 0 且無未平倉跡象（推算無持倉）。'
                  : '持倉已隱藏，且目前成交紀錄重播未偵測到持倉（不代表確認空手；開倉早於成交視窗且未動過的舊倉無法偵測）。'}
          </div>`}
      </div>

      ${(pos.coinPref30D || []).length ? `
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">官方 30D 資產交易量偏好（交叉對照）</h2>
            ${basisBadge('official')}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${pos.coinPref30D.map((c) => `<span class="badge official">${esc(c.asset)} · ${num(c.volume, 1)}%</span>`).join('')}
          </div>
        </div>` : ''}
    `;
  }

  // ---------------- TAB 5: FLOWS ----------------
  function drawFlows(container) {
    if (!flows) {
      container.innerHTML = `<div class="empty-box">目前尚無此帶單員的資金進出資料（data/${esc(p.slug)}/flows.json）。</div>`;
      return;
    }
    const tr = flows.transfers || {};
    const tot = tr.totals || {};
    const res = flows.residual || {};
    const evs = tr.events || [];
    const flgs = res.flags || [];

    container.innerHTML = `
      <div class="kpi-grid cols-4">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">近 7 天淨流入</span>${basisBadge(p.exchange === 'bitunix' ? 'inferred' : 'official')}</div>
          <div class="kpi-val num ${signedClass(tot.d7?.net)}">${tot.d7 ? fmtCompactUsd(tot.d7.net, { arrow: true }) : '—'}</div>
          <div class="kpi-sub">${tot.d7 ? `注資 ${fmtCompactUsd(tot.d7.dep, { signed: false })} · 出金 ${fmtCompactUsd(tot.d7.wd, { signed: false })}` : 'Bitunix 見 120D 彙總'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">近 30 天淨流入</span>${basisBadge(p.exchange === 'bitunix' ? 'inferred' : 'official')}</div>
          <div class="kpi-val num ${signedClass(tot.d30?.net)}">${tot.d30 ? fmtCompactUsd(tot.d30.net, { arrow: true }) : '—'}</div>
          <div class="kpi-sub">${tot.d30 ? `注資 ${tot.d30.depN} 次 · 出金 ${tot.d30.wdN} 次` : '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">近 120 天淨流入</span>${basisBadge(p.exchange === 'bitunix' ? 'inferred' : 'official')}</div>
          <div class="kpi-val num ${signedClass(tot.d120?.net)}">${tot.d120 ? fmtCompactUsd(tot.d120.net, { arrow: true }) : '—'}</div>
          <div class="kpi-sub">${tot.d120 ? `注資 ${tot.d120.depN} 次 · 出金 ${tot.d120.wdN} 次` : '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">殘差偵測旗標</span>${basisBadge('inferred')}</div>
          <div class="kpi-val num">${flgs.length} 筆</div>
          <div class="kpi-sub">已檢查 ${res.intervals ?? 0} 區間（排除延遲雜訊 ${res.suppressed ?? 0} 筆）</div>
        </div>
      </div>

      ${tr.note ? `<div class="callout info"><span class="callout-icon">${ICONS.info()}</span><div>${esc(tr.note)}</div></div>` : ''}
      ${q.transfersTruncated ? `<div class="callout warn"><span class="callout-icon">${ICONS.alert()}</span><div>此帶單員歸檔轉帳數達 <strong>${q.transfersCount}</strong> 筆（逼近幣安公開 API 500 筆上限），早期轉帳可能不完整。</div></div>` : ''}

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">轉帳紀錄事件（最近 ${evs.length} 筆）</h2>
          ${basisBadge(p.exchange === 'bitunix' ? 'inferred' : 'official')}
        </div>
        ${evs.length ? `
          <div class="tbl-wrap">
            <table class="data-tbl">
              <thead>
                <tr>
                  <th>時間 (UTC+8)</th>
                  <th>類型</th>
                  <th class="r">金額</th>
                  <th class="r">占轉帳前權益</th>
                  <th>備註 / 補保證金風險</th>
                </tr>
              </thead>
              <tbody>
                ${evs.map((e) => `
                  <tr>
                    <td class="num">${e.day ? esc(e.day) : fmtDateTime8(e.t || e.time)}</td>
                    <td><span class="badge ${e.kind === 'deposit' ? 'lv-low' : e.kind === 'withdraw' ? 'lv-mid' : 'computed'}">${esc(e.label || e.type)}</span></td>
                    <td class="r num ${e.kind === 'deposit' ? 'pos' : e.kind === 'withdraw' ? 'neg' : ''}" style="font-weight:600">${e.kind === 'withdraw' ? '-' : e.kind === 'deposit' ? '+' : ''}${num(e.amount, 2)} ${esc(e.coin || 'U')}</td>
                    <td class="r num">${e.pct != null ? `${num(e.pct, 1)}%` : '—'}</td>
                    <td class="wrap">${e.topUpRisk ? '<span class="badge lv-high">可能補保證金</span> ' : ''}${esc(e.note || e.source || '')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : '<div class="empty-box">尚無轉帳事件紀錄。</div>'}
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">殘差偵測交叉檢查（快照區間）</h2>
          ${basisBadge('inferred', 'residual = Δequity - realizedPnL - ΔuPnL - transfers')}
        </div>
        ${flgs.length ? `
          <div class="flag-list">
            ${flgs.map((f) => `
              <div class="flag-item ${f.topUpRisk ? 'lv2' : 'lv1'}">
                <span class="badge ${f.status === '待確認' ? 'inferred' : 'lv-high'}">${esc(f.status || '疑似')} · 信心${esc(f.conf || '—')}</span>
                <div>
                  <strong>${esc(f.label || '殘差異常')} ${fmtUsd(f.residual ?? f.resid, 0, { arrow: true })}</strong>
                  ${f.topUpRisk ? ' <span class="badge lv-high">疑似補保證金</span>' : ''}
                  <div class="muted" style="font-size:12px">${esc(f.ctx || '')} ${f.confWhy ? `（${esc(f.confWhy)}）` : ''}</div>
                </div>
              </div>`).join('')}
          </div>` : `<div class="empty-box">${res.state === 'accumulating' ? '快照不足 2 筆，資料累積中。' : '目前快照區間未偵測到超過門檻的異常殘差。'}</div>`}
      </div>
    `;
  }

  // ---------------- TAB 6: KANGDAN ----------------
  function drawKangdan(container) {
    const fl = (guideRow && guideRow.flags) || [];
    container.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${ICONS.shield()} 扛單檢查判定與自動偵測訊號</h2>
          <a href="?page=guide#t-${encodeURIComponent(p.slug)}" style="font-size:12px">在避坑指南檢視全部定義 →</a>
        </div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">
          ${verdictBadge(verdict?.level)}
          <strong>${esc(verdict?.verdict || '尚未人工判定')}</strong>
        </div>
        ${verdict?.note ? `<p style="margin:0 0 12px;color:var(--text-secondary)">${esc(verdict.note)}</p>` : ''}
        ${verdict?.overrideReason ? `<div class="callout info"><span class="callout-icon">${ICONS.info()}</span><div><strong>覆核說明</strong>：${esc(verdict.overrideReason)}</div></div>` : ''}
        <div class="flag-list">
          ${fl.length ? fl.map((x) => `
            <div class="flag-item lv${x.lv}">
              <span class="badge ${x.lv === 2 ? 'lv-high' : x.lv === 1 ? 'lv-mid' : 'official'}">${x.lv === 2 ? '明顯' : x.lv === 1 ? '留意' : '資訊'}</span>
              <span>${esc(x.t)}</span>
            </div>`).join('') : '<div class="empty-box">目前未觸發自動扛單警示訊號。</div>'}
        </div>
      </div>
    `;
  }

  // ---------------- TAB 7: COPIERS ----------------
  function drawCopiers(container) {
    container.innerHTML = `
      <div class="callout info">
        <span class="callout-icon">${ICONS.info()}</span>
        <div><strong>無跟單者個別報酬資料</strong>：${esc(cop.note)}</div>
      </div>

      <div class="kpi-grid cols-4">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">跟單者累計盈虧</span>${basisBadge('official')}</div>
          <div class="kpi-val num ${signedClass(cop.copierPnl)}">${fmtCompactUsd(cop.copierPnl, { arrow: true })}</div>
          <div class="kpi-sub">是否已扣分潤未公開</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">跟單資金 (Copy AUM)</span>${basisBadge('official')}</div>
          <div class="kpi-val num">${fmtCompactUsd(cop.copyAum, { signed: false })}</div>
          <div class="kpi-sub">總 AUM ${fmtCompactUsd(cop.aumAmount, { signed: false })}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">跟單人數 (現 / 上限)</span>${basisBadge('official')}</div>
          <div class="kpi-val num">${cop.currentCopyCount ?? '—'} / ${cop.maxCopyCount ?? '—'}</div>
          <div class="kpi-sub">歷史累計 ${cop.totalCopyCount ?? '—'} 人</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">分潤比例</span>${basisBadge('official')}</div>
          <div class="kpi-val num">${cop.profitSharingRate != null ? `${num(cop.profitSharingRate, 0)}%` : '—'}</div>
          <div class="kpi-sub">實際分潤依交易所結算規則</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">各區間跟單者盈虧與規模放大倍數</h2>
          ${basisBadge('official')}
        </div>
        <div class="tbl-wrap">
          <table class="data-tbl">
            <thead>
              <tr>
                <th>區間</th>
                <th class="r">跟單者盈虧 (USD)</th>
                <th class="r">帶單員盈虧 (USD)</th>
                <th class="r">規模放大倍數 (非報酬率) ${infoTip('跟單者盈虧 ÷ 帶單員盈虧，僅反映資金規模倍數，不可當作跟單者平均報酬率')}</th>
              </tr>
            </thead>
            <tbody>
              ${Object.entries(cop.byRange || {}).map(([r, row]) => `
                <tr>
                  <td style="font-weight:600">${esc(r)}</td>
                  <td class="r num ${signedClass(row.copierPnl)}">${fmtCompactUsd(row.copierPnl, { arrow: true })}</td>
                  <td class="r num ${signedClass(row.leadPnl)}">${fmtCompactUsd(row.leadPnl, { arrow: true })}</td>
                  <td class="r num">${row.scaleMultiplier != null ? `${num(row.scaleMultiplier, 2)}x` : '—'}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ---------------- TAB 8: HISTORICAL REPLAY (#replay / #sim) ----------------
  function drawReplay(container) {
    if (!tw.available) {
      container.innerHTML = `
        <div class="callout warn">
          <span class="callout-icon">${ICONS.alert()}</span>
          <div>
            <strong>歷史回放已停用（TWR 未通過驗證）</strong>：${esc(q.twrReason)}。<br>
            本站已移除會因固定分母失真的「官方 ROI × 本金試算」及無實證依據之「建議止損參考」；唯有通過驗證之日頻 TWR 序列才開放歷史回放。
          </div>
        </div>`;
      return;
    }

    const validSeries = metrics.series.filter((s) => s.r != null);
    let capital = 1000;
    let mult = 1.0;
    let slipBps = 5;
    let sharePct = p.profitSharingRate != null ? Number(p.profitSharingRate) : 10;
    let holdDays = Math.min(30, Math.max(7, validSeries.length - 1));

    container.innerHTML = `
      <div class="callout info">
        <span class="callout-icon">${ICONS.info()}</span>
        <div>
          <strong>歷史回放，非未來報酬預測</strong>：以驗證通過之日頻 TWR 序列 <code>r_d</code> 對固定本金做滑動視窗回放，呈現「在歷史上任一天進場、持有 N 天」的報酬分布（P10 / P50 / P90 / 最差）。
          <strong>限制</strong>：日頻資料不含盤中強平、實際滑點、跟單延遲與逐週分潤細節（此處採簡化高水位扣分潤）。本頁不提供任何部位或止損建議。
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${ICONS.replay()} 回放參數設定</h2>
          <div style="display:flex;gap:8px;align-items:center">
            ${basisBadge('inferred', `基於 ${validSeries.length} 日 TWR 序列`)}
            <a href="?page=backtest&t=${encodeURIComponent(p.slug)}" style="font-size:12px">前往完整跟單回測（自訂日期／多帶單員組合）→</a>
          </div>
        </div>
        <div class="form-grid" id="replayForm">
          <div class="field">
            <label for="rpCap">起始本金 (USD)</label>
            <input id="rpCap" type="number" min="10" step="100" value="${capital}">
          </div>
          <div class="field">
            <label for="rpMult">倉位倍率 (0.25x–2.0x)</label>
            <input id="rpMult" type="number" min="0.25" max="2" step="0.25" value="${mult}">
          </div>
          <div class="field">
            <label for="rpSlip">每日滑點／費率拖累 (bps)</label>
            <input id="rpSlip" type="number" min="0" max="100" step="1" value="${slipBps}">
          </div>
          <div class="field">
            <label for="rpShare">分潤比例 (%)</label>
            <input id="rpShare" type="number" min="0" max="50" step="1" value="${sharePct}">
          </div>
          <div class="field">
            <label for="rpHold">持有天數 N</label>
            <select id="rpHold">
              ${[14, 30, 60, 90].map((d) => `<option value="${d}" ${holdDays === d ? 'selected' : ''} ${validSeries.length < d ? 'disabled' : ''}>持有 ${d} 天${validSeries.length < d ? ' (樣本不足)' : ''}</option>`).join('')}
            </select>
          </div>
        </div>
        <div id="replayOut"></div>
      </div>
    `;

    function runReplay() {
      const outEl = container.querySelector('#replayOut');
      const cap = Math.max(10, Number(container.querySelector('#rpCap').value) || 1000);
      const m = Math.min(2, Math.max(0.25, Number(container.querySelector('#rpMult').value) || 1));
      const slip = Math.max(0, Number(container.querySelector('#rpSlip').value) || 0) / 10000;
      const share = Math.min(50, Math.max(0, Number(container.querySelector('#rpShare').value) || 0)) / 100;
      const N = Number(container.querySelector('#rpHold').value) || 30;

      if (validSeries.length < N) {
        outEl.innerHTML = `<div class="empty-box">有效日頻序列僅 ${validSeries.length} 天，不足以執行 ${N} 天滾動回放。</div>`;
        return;
      }

      const simWindow = (slice) => {
        let eq = cap;
        let hwm = cap;
        let peak = cap;
        let mdd = 0;
        let liquidated = false;
        for (const s of slice) {
          const adjR = s.r * m - (Math.abs(s.r) > 1e-6 ? slip : 0);
          eq = eq * (1 + adjR);
          if (eq <= 0) { eq = 0; liquidated = true; mdd = 1; break; }
          if (eq > hwm) {
            const fee = (eq - hwm) * share;
            eq -= fee;
            hwm = eq;
          }
          if (eq > peak) peak = eq;
          if (peak > 0) mdd = Math.max(mdd, (peak - eq) / peak);
        }
        return { endEq: eq, retPct: ((eq - cap) / cap) * 100, mddPct: mdd * 100, liquidated };
      };

      const windows = [];
      for (let i = 0; i <= validSeries.length - N; i++) {
        const res = simWindow(validSeries.slice(i, i + N));
        windows.push({ start: validSeries[i].d, end: validSeries[i + N - 1].d, ...res });
      }
      const sortedRet = windows.map((w) => w.retPct).sort((a, b) => a - b);
      const pctAt = (qVal) => sortedRet[Math.min(sortedRet.length - 1, Math.floor(sortedRet.length * qVal))];
      const p10 = pctAt(0.10);
      const p50 = pctAt(0.50);
      const p90 = pctAt(0.90);
      const worst = sortedRet[0];
      const best = sortedRet[sortedRet.length - 1];
      const posRate = (windows.filter((w) => w.retPct > 0).length / windows.length) * 100;
      const liqCount = windows.filter((w) => w.liquidated).length;

      outEl.innerHTML = `
        <div class="kpi-grid cols-5" style="margin-top:10px">
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">P10（較差 10%）</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num ${signedClass(p10)}">${fmtPct(p10, 1, { arrow: true })}</div>
            <div class="kpi-sub">期末約 ${fmtUsd(cap * (1 + p10 / 100), 0, { signed: false })}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">P50（中位數）</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num ${signedClass(p50)}">${fmtPct(p50, 1, { arrow: true })}</div>
            <div class="kpi-sub">期末約 ${fmtUsd(cap * (1 + p50 / 100), 0, { signed: false })}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">P90（較佳 10%）</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num ${signedClass(p90)}">${fmtPct(p90, 1, { arrow: true })}</div>
            <div class="kpi-sub">期末約 ${fmtUsd(cap * (1 + p90 / 100), 0, { signed: false })}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">最差 / 最佳起點</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num neg">${fmtPct(worst, 1)}</div>
            <div class="kpi-sub">最佳 ${fmtPct(best, 1)}${liqCount ? ` · 歸零 ${liqCount} 次` : ''}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">正報酬視窗比</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num">${num(posRate, 1)}%</div>
            <div class="kpi-sub">共 ${windows.length} 個 ${N} 日視窗</div>
          </div>
        </div>
        <div class="chart-box sm"><canvas id="replayChart"></canvas></div>
      `;
      destroyCharts();
      renderBarChart(
        outEl.querySelector('#replayChart'),
        windows.map((w) => w.start),
        windows.map((w) => Number(w.retPct.toFixed(2))),
        { suffix: '%', colorBySign: true }
      );
    }

    container.querySelectorAll('#replayForm input, #replayForm select').forEach((el) => {
      el.addEventListener('input', runReplay);
      el.addEventListener('change', runReplay);
    });
    runReplay();
  }

  // ---------------- TAB 9: REVIEW ----------------
  function drawReview(container) {
    const parsed = parseReviewMarkdown(reviewMd, metrics.reviewVars || {});
    if (!parsed) {
      container.innerHTML = `<div class="empty-box">尚無此帶單員的定性評價檔案（reviews/${esc(p.slug)}.md）。</div>`;
      return;
    }
    const reviewDate = parsed.meta.date || '';
    let staleWarn = '';
    if (reviewDate && p.dataGeneratedAt) {
      const diffDays = Math.floor((p.dataGeneratedAt - Date.parse(`${reviewDate}T00:00:00Z`)) / 86_400_000);
      if (diffDays > 14) {
        staleWarn = `<span class="badge inferred">評價可能過期（距最新資料 ${diffDays} 天）</span>`;
      }
    }

    container.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${ICONS.file()} 帶單員定性觀察與風險說明（只評本人，不跨人比較）</h2>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="badge computed">評價日期：${esc(reviewDate || '—')}</span>
            <span class="badge official">數字已即時插值同步</span>
            ${staleWarn}
          </div>
        </div>
        ${parsed.meta.summary ? `<div class="review-summary">${esc(parsed.meta.summary)}</div>` : ''}
        <div class="review-body">${parsed.html}</div>
      </div>
    `;
  }

  // ---------------- TAB 10: DATA DISCLOSURE ----------------
  function drawDisclosure(container) {
    const diag = q.diagnostics || {};
    const covPct = q.tradesCoverageRatio != null ? Math.round(q.tradesCoverageRatio * 100) : null;

    container.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${ICONS.info()} 此帶單員之資料涵蓋與驗證診斷</h2>
          ${completenessBadge(q.completenessLevel, q.completenessLabel)}
        </div>
        <div class="tbl-wrap">
          <table class="data-tbl">
            <tbody>
              <tr><td>日頻序列區間與筆數</td><td class="r num">${esc(q.seriesStart || '—')} → ${esc(q.seriesEnd || '—')}（${q.seriesDays} 天）</td></tr>
              <tr><td>TWR 驗證狀態</td><td class="r wrap">${esc(q.twrStatus)} — ${esc(q.twrReason)}</td></tr>
              ${diag.minEquity != null ? `<tr><td>反推路徑最低權益</td><td class="r num ${diag.minEquity <= 0 ? 'neg' : ''}">${fmtUsd(diag.minEquity, 2, { signed: false })}</td></tr>` : ''}
              ${diag.startErrorPct != null ? `<tr><td>反推期初誤差 vs 首筆投入</td><td class="r num">${num(diag.startErrorPct, 2)}%（門檻 ≤ 10%）</td></tr>` : ''}
              <tr>
                <td>平倉明細涵蓋比</td>
                <td class="r">
                  ${covPct != null ? `<div style="display:inline-flex;align-items:center;gap:8px"><div class="bar-track" style="width:110px"><div class="bar-fill ${covPct < 70 ? 'warn' : ''}" style="width:${covPct}%"></div></div><span class="num">${covPct}%</span></div>` : '無平倉明細'}
                </td>
              </tr>
              <tr><td>歸檔轉帳數 / 截斷旗標</td><td class="r num">${q.transfersCount != null ? `${q.transfersCount} 筆（${q.transfersTruncated ? '達上限，可能截斷' : '未達上限'}）` : '無資料（Bitunix）'}</td></tr>
              <tr><td>歸檔成交數 / 2h 快照數</td><td class="r num">${q.ordersArchivedCount ?? '—'} 筆成交 · ${q.snapshotsCount ?? '—'} 份快照</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">無資料與不可觀測項目清單（誠實揭露）</h2>
          ${basisBadge('na')}
        </div>
        <div class="tbl-wrap">
          <table class="data-tbl">
            <thead><tr><th>項目</th><th>缺漏／不可觀測原因</th></tr></thead>
            <tbody>
              ${(avail.unavailable || []).map((u) => `
                <tr>
                  <td style="font-weight:600">${esc(u.item)}</td>
                  <td class="wrap">${esc(u.reason)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderCurrentTab() {
    destroyCharts();
    const container = root.querySelector('#tabContent');
    if (!container) return;
    root.querySelectorAll('#traderTabs [data-tab]').forEach((b) => {
      const on = b.dataset.tab === activeTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    if (activeTab === 'overview') drawOverview(container);
    else if (activeTab === 'risk') drawRisk(container);
    else if (activeTab === 'trades') drawTrades(container);
    else if (activeTab === 'positions') drawPositions(container);
    else if (activeTab === 'flows') drawFlows(container);
    else if (activeTab === 'kangdan') drawKangdan(container);
    else if (activeTab === 'copiers') drawCopiers(container);
    else if (activeTab === 'replay') drawReplay(container);
    else if (activeTab === 'review') drawReview(container);
    else if (activeTab === 'disclosure') drawDisclosure(container);

    container.querySelectorAll('a[href^="?"]').forEach((a) => {
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(a.getAttribute('href'));
      });
    });
  }

  root.innerHTML = renderHeaderAndTabs();
  root.querySelectorAll('#traderTabs [data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      if (activeTab !== 'trades') focusMonth = null;
      history.replaceState(null, '', `?t=${encodeURIComponent(p.slug)}#${activeTab}`);
      renderCurrentTab();
    });
  });

  renderCurrentTab();
}
