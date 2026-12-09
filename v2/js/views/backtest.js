import { ICONS } from '../icons.js';
import { esc, num, signedClass, fmtPct, fmtUsd, fmtCompactUsd, basisBadge } from '../format.js';
import { loadTraderMetricsOnly } from '../data.js?v=20261209';
import { destroyCharts, renderBacktestEquityChart, renderUnderwaterChart } from '../charts.js?v=20261209';

function simulateSingle(series, { capital, mult, compound, sharePct, settleMode, slipBps, stopDdPct }) {
  const slip = Math.max(0, slipBps) / 10000;
  const shareRate = settleMode === 'none' ? 0 : Math.min(50, Math.max(0, sharePct)) / 100;
  const stopFrac = stopDdPct > 0 ? Math.min(99, stopDdPct) / 100 : 0;

  let netEq = capital;
  let grossEq = capital;
  let hwm = capital;
  let peakNet = capital;
  let maxDD = 0;
  let maxDdPeakDate = series[0]?.d || null;
  let maxDdTroughDate = series[0]?.d || null;
  let curPeakDate = series[0]?.d || null;
  let totalFees = 0;
  let totalSlipCost = 0;
  let stopped = false;
  let stopIdx = -1;
  let stopDate = null;
  let liquidated = false;

  const dailyRows = [];
  const netCurve = [];
  const grossCurve = [];
  const ddSeries = [];

  for (let i = 0; i < series.length; i++) {
    const s = series[i];
    const r = s.r ?? 0;
    const prevNet = netEq;

    // Gross curve (before fee/slippage, same compound/fixed mode)
    const grossBase = compound ? grossEq : capital;
    grossEq = Math.max(0, grossEq + grossBase * (r * mult));

    let dayFee = 0;
    let daySlip = 0;
    let dayPnl = 0;

    if (!stopped && !liquidated) {
      const base = compound ? netEq : Math.min(capital, netEq);
      const rawPnl = base * (r * mult);
      daySlip = Math.abs(r) > 1e-6 ? base * slip : 0;
      totalSlipCost += daySlip;
      netEq = netEq + rawPnl - daySlip;

      if (netEq <= 0) {
        netEq = 0;
        liquidated = true;
      } else if (shareRate > 0) {
        const isSettleDay =
          settleMode === 'daily' ||
          (settleMode === 'weekly' && ((i + 1) % 7 === 0 || i === series.length - 1));
        if (isSettleDay && netEq > hwm) {
          dayFee = (netEq - hwm) * shareRate;
          netEq -= dayFee;
          hwm = netEq;
          totalFees += dayFee;
        }
      }
      dayPnl = netEq - prevNet;
    }

    if (netEq > peakNet) {
      peakNet = netEq;
      curPeakDate = s.d;
    }
    const ddFrac = peakNet > 0 ? (peakNet - netEq) / peakNet : 0;
    if (ddFrac > maxDD) {
      maxDD = ddFrac;
      maxDdPeakDate = curPeakDate;
      maxDdTroughDate = s.d;
    }
    if (!stopped && stopFrac > 0 && ddFrac >= stopFrac) {
      stopped = true;
      stopIdx = i;
      stopDate = s.d;
    }

    const dailyRet = prevNet > 0 ? (netEq - prevNet) / prevNet : 0;
    netCurve.push(Number(netEq.toFixed(2)));
    grossCurve.push(Number(grossEq.toFixed(2)));
    ddSeries.push({ d: s.d, dd: Number((-ddFrac * 100).toFixed(2)) });
    dailyRows.push({
      d: s.d,
      traderR: r * 100,
      dayPnl,
      dayFee,
      netEq,
      ddPct: -ddFrac * 100,
      dailyRet,
      stoppedHere: stopIdx === i,
    });
  }

  // Monthly breakdown
  const byMonth = new Map();
  let prevMonthEnd = capital;
  for (const row of dailyRows) {
    const ym = row.d.slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, { month: ym, startEq: prevMonthEnd, pnl: 0, fees: 0, endEq: row.netEq, days: 0 });
    const m = byMonth.get(ym);
    m.pnl += row.dayPnl;
    m.fees += row.dayFee;
    m.endEq = row.netEq;
    m.days += 1;
    prevMonthEnd = row.netEq;
  }
  const monthly = Array.from(byMonth.values()).map((m) => ({
    ...m,
    retPct: m.startEq > 0 ? ((m.endEq - m.startEq) / m.startEq) * 100 : 0,
  }));

  // Risk stats (n >= 30 gate)
  const n = dailyRows.length;
  const rets = dailyRows.map((x) => x.dailyRet);
  let annVol = null;
  let sharpe = null;
  if (n >= 30) {
    const mean = rets.reduce((a, b) => a + b, 0) / n;
    const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
    const sd = Math.sqrt(variance);
    annVol = sd * Math.sqrt(365) * 100;
    sharpe = sd > 1e-12 ? (mean / sd) * Math.sqrt(365) : null;
  }

  const posDays = dailyRows.filter((x) => x.dayPnl > 0.005).length;
  const negDays = dailyRows.filter((x) => x.dayPnl < -0.005).length;
  const bestDay = dailyRows.reduce((best, r) => (best == null || r.dayPnl > best.dayPnl ? r : best), null);
  const worstDay = dailyRows.reduce((worst, r) => (worst == null || r.dayPnl < worst.dayPnl ? r : worst), null);

  return {
    days: series.map((s) => s.d),
    netCurve,
    grossCurve,
    ddSeries,
    dailyRows,
    monthly,
    endEq: netEq,
    grossEndEq: grossEq,
    netPnl: netEq - capital,
    netRetPct: capital > 0 ? ((netEq - capital) / capital) * 100 : 0,
    grossRetPct: capital > 0 ? ((grossEq - capital) / capital) * 100 : 0,
    maxDdPct: maxDD * 100,
    maxDdPeakDate,
    maxDdTroughDate,
    totalFees,
    totalSlipCost,
    posDays,
    negDays,
    bestDay,
    worstDay,
    annVol,
    sharpe,
    stopped,
    stopIdx,
    stopDate,
    liquidated,
  };
}

export async function renderBacktest(root, { hub, initialSlug, navigate }) {
  const allTraders = hub.traders || [];
  const verifiedTraders = allTraders.filter((t) => t.twrValid);
  const blockedTraders = allTraders.filter((t) => !t.twrValid);

  if (!verifiedTraders.length) {
    root.innerHTML = `<div class="callout warn"><span class="callout-icon">${ICONS.alert()}</span><div>目前沒有通過 TWR 驗證的帶單員可供回測。</div></div>`;
    return;
  }

  // Pick initial verified trader
  const startTrader =
    verifiedTraders.find((t) => t.slug === initialSlug) ||
    verifiedTraders.find((t) => t.slug === 'btcstar') ||
    verifiedTraders[0];

  const state = {
    mode: 'single', // single | multi
    selected: [startTrader.slug],
    weights: { [startTrader.slug]: 100 },
    capital: 1000,
    mult: 1.0,
    compound: true,
    sharePct: startTrader.profitSharingRate != null ? Number(startTrader.profitSharingRate) : 10,
    useTraderShareInMulti: true,
    settleMode: 'weekly', // weekly | daily | none
    slipBps: 5,
    stopDdPct: 0,
    showGross: true,
    presetRange: '90D', // 7D | 30D | 90D | 180D | ALL | CUSTOM
    startDate: '',
    endDate: '',
  };

  const metricsCache = new Map();

  async function ensureMetrics(slugs) {
    await Promise.all(
      slugs.map(async (sl) => {
        if (!metricsCache.has(sl)) {
          metricsCache.set(sl, await loadTraderMetricsOnly(sl));
        }
      })
    );
  }

  function buildCombinedSeries() {
    const chosen = state.selected.filter((sl) => metricsCache.has(sl));
    if (!chosen.length) return { series: [], overlapStart: null, overlapEnd: null, notes: [] };

    if (chosen.length === 1) {
      const m = metricsCache.get(chosen[0]);
      const valid = (m.series || []).filter((s) => s.r != null);
      return {
        series: valid,
        overlapStart: valid[0]?.d || null,
        overlapEnd: valid[valid.length - 1]?.d || null,
        notes: m.twrMetrics?.wipedOut ? [`${m.profile.name} 曾於 ${m.twrMetrics.wipeoutDate} 權益歸零`] : [],
      };
    }

    // Multi-trader overlapping date intersection weighted by user allocation
    const maps = chosen.map((sl) => {
      const m = metricsCache.get(sl);
      const mp = new Map();
      for (const s of m.series || []) {
        if (s.r != null) mp.set(s.d, s.r);
      }
      return { slug: sl, m, mp };
    });
    const commonDays = Array.from(maps[0].mp.keys())
      .filter((d) => maps.every((x) => x.mp.has(d)))
      .sort();

    const rawW = chosen.map((sl) => Math.max(0, Number(state.weights[sl] ?? 100)));
    const sumW = rawW.reduce((a, b) => a + b, 0) || chosen.length;
    const normW = rawW.map((w) => (sumW > 0 ? w / sumW : 1 / chosen.length));

    const combined = commonDays.map((d) => {
      let r = 0;
      for (let i = 0; i < maps.length; i++) {
        r += normW[i] * maps[i].mp.get(d);
      }
      return { d, r };
    });

    const notes = maps
      .filter((x) => x.m.twrMetrics?.wipedOut)
      .map((x) => `${x.m.profile.name} 曾於 ${x.m.twrMetrics.wipeoutDate} 權益歸零`);

    return {
      series: combined,
      overlapStart: commonDays[0] || null,
      overlapEnd: commonDays[commonDays.length - 1] || null,
      notes,
    };
  }

  function applyDateFilter(fullSeries) {
    if (!fullSeries.length) return [];
    if (state.presetRange === 'CUSTOM') {
      const lo = state.startDate || fullSeries[0].d;
      const hi = state.endDate || fullSeries[fullSeries.length - 1].d;
      return fullSeries.filter((s) => s.d >= lo && s.d <= hi);
    }
    const map = { '7D': 7, '30D': 30, '90D': 90, '180D': 180, ALL: null };
    const lim = map[state.presetRange];
    const sliced = lim && fullSeries.length > lim ? fullSeries.slice(-lim) : fullSeries;
    state.startDate = sliced[0]?.d || '';
    state.endDate = sliced[sliced.length - 1]?.d || '';
    return sliced;
  }

  function computeEffectiveSharePct() {
    if (state.mode === 'single' || !state.useTraderShareInMulti) return state.sharePct;
    const chosen = state.selected.filter((sl) => metricsCache.has(sl));
    const rawW = chosen.map((sl) => Math.max(0, Number(state.weights[sl] ?? 100)));
    const sumW = rawW.reduce((a, b) => a + b, 0) || 1;
    let avg = 0;
    for (let i = 0; i < chosen.length; i++) {
      const r = metricsCache.get(chosen[i]).profile.profitSharingRate ?? 10;
      avg += (rawW[i] / sumW) * Number(r);
    }
    return Number(avg.toFixed(2));
  }

  async function renderAll() {
    destroyCharts();
    root.innerHTML = `<div class="loading-box">正在載入所選帶單員的日頻 TWR 序列…</div>`;
    await ensureMetrics(state.selected);
    drawUI();
  }

  function drawUI() {
    destroyCharts();
    const { series: fullSeries, overlapStart, overlapEnd, notes } = buildCombinedSeries();
    const sliced = applyDateFilter(fullSeries);
    const effShare = computeEffectiveSharePct();
    const sim = sliced.length
      ? simulateSingle(sliced, {
          capital: state.capital,
          mult: state.mult,
          compound: state.compound,
          sharePct: effShare,
          settleMode: state.settleMode,
          slipBps: state.slipBps,
          stopDdPct: state.stopDdPct,
        })
      : null;

    const selectedNames = state.selected
      .map((sl) => verifiedTraders.find((t) => t.slug === sl)?.name || sl)
      .join(' ＋ ');

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">${ICONS.replay()} 跟單資金回測實驗室 ${basisBadge('inferred', '以通過驗證之日頻 TWR 序列回放')}</h1>
          <p class="page-sub">自由設定本金、日期區間、倍率、分潤、滑點與資金模式，即時切換單一或多位帶單員觀察模擬帳戶的資金曲線變化。</p>
        </div>
        <div class="seg-group" id="btModeSeg">
          <button class="seg-btn ${state.mode === 'single' ? 'active' : ''}" data-btmode="single" type="button">單一帶單員回測</button>
          <button class="seg-btn ${state.mode === 'multi' ? 'active' : ''}" data-btmode="multi" type="button">多帶單員組合配置</button>
        </div>
      </div>

      <div class="callout info">
        <span class="callout-icon">${ICONS.info()}</span>
        <div>
          <strong>歷史條件回放，非未來報酬預測，不構成投資建議</strong>：僅開放已通過 TWR 驗證閘門之 <strong>${verifiedTraders.length}</strong> 位帶單員；未通過驗證或轉帳截斷者（${blockedTraders.length} 位）誠實停用不硬算。日頻資料不包含盤中強平、實際掛單滑點與跟單延遲。
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">1. 選擇跟單對象（${state.mode === 'single' ? '單選切換' : '多選並設定資金權重'}）</h2>
          <span class="panel-meta">可用區間：${esc(overlapStart || '—')} → ${esc(overlapEnd || '—')}（${fullSeries.length} 日）</span>
        </div>

        <div class="bt-picker" id="btPicker">
          ${verifiedTraders.map((t) => {
            const on = state.selected.includes(t.slug);
            return `
              <div class="bt-chip ${on ? 'active' : ''}" data-pick="${esc(t.slug)}">
                <span class="bt-chip-name">${esc(t.name)}${t.exchange === 'bitunix' ? ' <span class="badge ex-bitunix">BX</span>' : ''}</span>
                <span class="bt-chip-meta num">${t.seriesDays}天 · 分潤${t.profitSharingRate != null ? num(t.profitSharingRate, 0) : '—'}%</span>
                ${state.mode === 'multi' && on ? `
                  <input class="bt-weight-input" type="number" min="1" max="100" step="5" data-weight="${esc(t.slug)}" value="${state.weights[t.slug] ?? 100}" title="資金配比權重" aria-label="${esc(t.name)} 資金權重">` : ''}
              </div>`;
          }).join('')}
        </div>

        ${blockedTraders.length ? `
          <details class="disclosure" style="margin-top:10px;margin-bottom:0">
            <summary>
              <span>未開放回測之帶單員（${blockedTraders.length} 位 — TWR 驗證未通過或轉帳截斷）</span>
              <span class="muted">點擊檢視原因</span>
            </summary>
            <div class="disclosure-body" style="display:flex;flex-wrap:wrap;gap:8px">
              ${blockedTraders.map((t) => `
                <a class="badge na" href="?t=${encodeURIComponent(t.slug)}#disclosure" title="點擊查看資料說明">
                  ${esc(t.name)}（${t.twrStatus === 'truncated' ? '轉帳達 500 筆上限降級' : '日頻反推權益驗證未通過'}）
                </a>`).join('')}
            </div>
          </details>` : ''}
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">2. 填寫你的跟單參數與回測日期</h2>
          <div class="seg-group" id="btRangeSeg">
            ${['7D', '30D', '90D', '180D', 'ALL'].map((r) => `
              <button class="seg-btn ${state.presetRange === r ? 'active' : ''}" data-btrange="${r}" type="button">${r === 'ALL' ? '全部' : `近 ${r}`}</button>`).join('')}
          </div>
        </div>

        <div class="form-grid" id="btParams">
          <div class="field">
            <label for="btCap">起始本金 (USD)</label>
            <input id="btCap" type="number" min="10" step="100" value="${state.capital}">
          </div>
          <div class="field">
            <label for="btMult">跟單倍率 / 倉位縮放 (x)</label>
            <input id="btMult" type="number" min="0.1" max="3" step="0.1" value="${state.mult}">
          </div>
          <div class="field">
            <label for="btCompound">資金複利模式</label>
            <select id="btCompound">
              <option value="1" ${state.compound ? 'selected' : ''}>複利（定比跟單，盈虧滾入）</option>
              <option value="0" ${!state.compound ? 'selected' : ''}>不複利（固定原始本金）</option>
            </select>
          </div>
          <div class="field">
            <label for="btShare">分潤比例 (%)${state.mode === 'multi' && state.useTraderShareInMulti ? '（加權自動）' : ''}</label>
            <input id="btShare" type="number" min="0" max="50" step="1" value="${effShare}">
          </div>
          <div class="field">
            <label for="btSettle">分潤結算方式</label>
            <select id="btSettle">
              <option value="weekly" ${state.settleMode === 'weekly' ? 'selected' : ''}>每 7 日高水位結算</option>
              <option value="daily" ${state.settleMode === 'daily' ? 'selected' : ''}>每日高水位結算</option>
              <option value="none" ${state.settleMode === 'none' ? 'selected' : ''}>不扣分潤 (毛模擬)</option>
            </select>
          </div>
          <div class="field">
            <label for="btSlip">每日滑點／費率拖累 (bps)</label>
            <input id="btSlip" type="number" min="0" max="100" step="1" value="${state.slipBps}">
          </div>
          <div class="field">
            <label for="btStop">模擬回撤停止線 (% · 0=不設)</label>
            <input id="btStop" type="number" min="0" max="95" step="5" value="${state.stopDdPct}" title="純條件模擬，非止損建議">
          </div>
          <div class="field">
            <label for="btStart">回測起始日</label>
            <input id="btStart" type="date" value="${esc(state.startDate)}" min="${esc(overlapStart || '')}" max="${esc(overlapEnd || '')}">
          </div>
          <div class="field">
            <label for="btEnd">回測結束日</label>
            <input id="btEnd" type="date" value="${esc(state.endDate)}" min="${esc(overlapStart || '')}" max="${esc(overlapEnd || '')}">
          </div>
          <div class="field">
            <label for="btShowGross">圖表疊加毛權益線</label>
            <select id="btShowGross">
              <option value="1" ${state.showGross ? 'selected' : ''}>顯示（對照扣費前後差異）</option>
              <option value="0" ${!state.showGross ? 'selected' : ''}>僅顯示淨權益</option>
            </select>
          </div>
        </div>
      </div>

      ${notes.length ? `<div class="callout warn"><span class="callout-icon">${ICONS.alert()}</span><div>${notes.map(esc).join('；')}。若回測區間包含該日，複利模式將呈現對應歸零衝擊。</div></div>` : ''}

      ${!sim ? `<div class="empty-box">所選帶單員在此起訖日期內無重疊的有效日頻資料，請放寬日期或調整組合。</div>` : `
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">期末模擬資金</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num ${signedClass(sim.netPnl)}">${fmtUsd(sim.endEq, 2, { signed: false })}</div>
            <div class="kpi-sub">淨損益 <span class="${signedClass(sim.netPnl)}">${fmtUsd(sim.netPnl, 2, { arrow: true })}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">淨報酬率 (扣分潤滑點)</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num ${signedClass(sim.netRetPct)}">${fmtPct(sim.netRetPct, 1, { arrow: true })}</div>
            <div class="kpi-sub">未扣費毛報酬 ${fmtPct(sim.grossRetPct, 1)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">模擬最大回撤 MaxDD</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num neg">-${num(sim.maxDdPct, 1)}%</div>
            <div class="kpi-sub">${sim.stopped ? `於 ${sim.stopDate} 觸發自訂停損線` : (sim.liquidated ? '期間資金歸零' : `${sim.maxDdPeakDate || '—'} → ${sim.maxDdTroughDate || '—'}`)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">分潤與滑點估算成本</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num">${fmtUsd(sim.totalFees + sim.totalSlipCost, 2, { signed: false })}</div>
            <div class="kpi-sub">分潤 ${fmtUsd(sim.totalFees, 1, { signed: false })} · 滑點 ${fmtUsd(sim.totalSlipCost, 1, { signed: false })}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">正 / 負交易日</span>${basisBadge('inferred')}</div>
            <div class="kpi-val num"><span class="pos">${sim.posDays}</span> / <span class="neg">${sim.negDays}</span></div>
            <div class="kpi-sub">最佳 ${sim.bestDay ? fmtCompactUsd(sim.bestDay.dayPnl) : '—'} · 最差 ${sim.worstDay ? fmtCompactUsd(sim.worstDay.dayPnl) : '—'}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">模擬年化 Sharpe / 波動</span>${sim.sharpe != null ? basisBadge('inferred') : basisBadge('sample', '需 ≥30 天')}</div>
            <div class="kpi-val num">${sim.sharpe != null ? num(sim.sharpe, 2) : '樣本不足'}</div>
            <div class="kpi-sub">${sim.annVol != null ? `年化波動 ${num(sim.annVol, 1)}%（${sim.days.length}天）` : `目前區間 ${sim.days.length} 天（需 ≥30 天）`}</div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div>
              <h2 class="panel-title">${ICONS.chart()} 你的模擬帳戶資金變化曲線 — ${esc(selectedNames)}</h2>
              <div class="panel-meta">區間：${esc(sim.days[0])} → ${esc(sim.days[sim.days.length - 1])}（${sim.days.length} 日）· 本金 $${num(state.capital, 0)} · ${state.mult}x · ${state.compound ? '複利' : '固定本金'} · 分潤 ${effShare}%</div>
            </div>
          </div>
          <div class="chart-box"><canvas id="btEqChart"></canvas></div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">模擬帳戶水下回撤 (%)</h2>
            ${basisBadge('inferred')}
          </div>
          <div class="chart-box sm"><canvas id="btDdChart"></canvas></div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">逐月資金變化明細</h2>
            ${basisBadge('inferred')}
          </div>
          <div class="tbl-wrap">
            <table class="data-tbl">
              <thead>
                <tr>
                  <th>月份</th>
                  <th class="r">交易日數</th>
                  <th class="r">月初資金</th>
                  <th class="r">月淨損益 (USD)</th>
                  <th class="r">月報酬 (%)</th>
                  <th class="r">當月分潤</th>
                  <th class="r">月末資金 (USD)</th>
                </tr>
              </thead>
              <tbody>
                ${sim.monthly.slice().reverse().map((m) => `
                  <tr>
                    <td class="num" style="font-weight:600">${esc(m.month)}</td>
                    <td class="r num muted">${m.days} 天</td>
                    <td class="r num muted">${fmtUsd(m.startEq, 2, { signed: false })}</td>
                    <td class="r num ${signedClass(m.pnl)}" style="font-weight:600">${fmtUsd(m.pnl, 2, { arrow: true })}</td>
                    <td class="r num ${signedClass(m.retPct)}">${fmtPct(m.retPct, 1, { arrow: true })}</td>
                    <td class="r num muted">${fmtUsd(m.fees, 2, { signed: false })}</td>
                    <td class="r num" style="font-weight:600">${fmtUsd(m.endEq, 2, { signed: false })}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <details class="disclosure">
          <summary>
            <span>展開逐日資金變化表（共 ${sim.dailyRows.length} 日，由近到遠）</span>
            <span class="muted">點擊展開</span>
          </summary>
          <div class="disclosure-body">
            <div class="tbl-wrap" style="max-height:360px;overflow-y:auto">
              <table class="data-tbl">
                <thead>
                  <tr>
                    <th>日期 (UTC+0)</th>
                    <th class="r">帶單員日報酬</th>
                    <th class="r">你的日損益 (USD)</th>
                    <th class="r">當日分潤</th>
                    <th class="r">日末資金 (USD)</th>
                    <th class="r">當日回撤</th>
                  </tr>
                </thead>
                <tbody>
                  ${sim.dailyRows.slice().reverse().map((r) => `
                    <tr class="${r.stoppedHere ? 'hl-row' : ''}">
                      <td class="num">${esc(r.d)}${r.stoppedHere ? ' <span class="badge lv-high">觸發停損</span>' : ''}</td>
                      <td class="r num ${signedClass(r.traderR)}">${fmtPct(r.traderR, 2)}</td>
                      <td class="r num ${signedClass(r.dayPnl)}" style="font-weight:600">${fmtUsd(r.dayPnl, 2, { arrow: true })}</td>
                      <td class="r num muted">${r.dayFee > 0 ? fmtUsd(r.dayFee, 2, { signed: false }) : '—'}</td>
                      <td class="r num" style="font-weight:600">${fmtUsd(r.netEq, 2, { signed: false })}</td>
                      <td class="r num ${r.ddPct < -0.01 ? 'neg' : 'muted'}">${num(r.ddPct, 2)}%</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      `}
    `;

    if (sim) {
      renderBacktestEquityChart(
        root.querySelector('#btEqChart'),
        sim.days,
        sim.netCurve,
        sim.grossCurve,
        state.capital,
        { showGross: state.showGross, stopIdx: sim.stopIdx }
      );
      renderUnderwaterChart(root.querySelector('#btDdChart'), sim.ddSeries);
    }

    // Bind events
    root.querySelectorAll('#btModeSeg [data-btmode]').forEach((b) => {
      b.addEventListener('click', () => {
        const nextMode = b.dataset.btmode;
        if (nextMode === state.mode) return;
        state.mode = nextMode;
        if (nextMode === 'single' && state.selected.length > 1) {
          state.selected = [state.selected[0]];
          const t0 = verifiedTraders.find((x) => x.slug === state.selected[0]);
          if (t0?.profitSharingRate != null) state.sharePct = Number(t0.profitSharingRate);
        }
        renderAll();
      });
    });

    root.querySelectorAll('#btPicker [data-pick]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.matches('input')) return;
        const sl = el.dataset.pick;
        if (state.mode === 'single') {
          state.selected = [sl];
          state.weights = { [sl]: 100 };
          const tr = verifiedTraders.find((x) => x.slug === sl);
          if (tr?.profitSharingRate != null) state.sharePct = Number(tr.profitSharingRate);
        } else {
          if (state.selected.includes(sl)) {
            if (state.selected.length > 1) state.selected = state.selected.filter((x) => x !== sl);
          } else {
            state.selected.push(sl);
            if (state.weights[sl] == null) state.weights[sl] = 100;
          }
        }
        renderAll();
      });
    });

    root.querySelectorAll('#btPicker [data-weight]').forEach((inp) => {
      inp.addEventListener('change', () => {
        state.weights[inp.dataset.weight] = Math.max(1, Number(inp.value) || 100);
        drawUI();
      });
    });

    root.querySelectorAll('#btRangeSeg [data-btrange]').forEach((b) => {
      b.addEventListener('click', () => {
        state.presetRange = b.dataset.btrange;
        drawUI();
      });
    });

    const onParam = (id, fn) => {
      const el = root.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener('change', () => { fn(el.value); drawUI(); });
    };
    onParam('btCap', (v) => { state.capital = Math.max(10, Number(v) || 1000); });
    onParam('btMult', (v) => { state.mult = Math.min(3, Math.max(0.1, Number(v) || 1)); });
    onParam('btCompound', (v) => { state.compound = v === '1'; });
    onParam('btShare', (v) => {
      state.sharePct = Math.min(50, Math.max(0, Number(v) || 0));
      if (state.mode === 'multi') state.useTraderShareInMulti = false;
    });
    onParam('btSettle', (v) => { state.settleMode = v; });
    onParam('btSlip', (v) => { state.slipBps = Math.min(100, Math.max(0, Number(v) || 0)); });
    onParam('btStop', (v) => { state.stopDdPct = Math.min(95, Math.max(0, Number(v) || 0)); });
    onParam('btShowGross', (v) => { state.showGross = v === '1'; });
    onParam('btStart', (v) => { state.presetRange = 'CUSTOM'; state.startDate = v; });
    onParam('btEnd', (v) => { state.presetRange = 'CUSTOM'; state.endDate = v; });

    root.querySelectorAll('a[href^="?"]').forEach((a) => {
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(a.getAttribute('href'));
      });
    });
  }

  await renderAll();
}
