import { ICONS } from '../icons.js';
import {
  esc, num, signedClass, fmtPct, fmtCompactUsd,
  basisBadge, verdictBadge, completenessBadge, infoTip,
} from '../format.js';

let persistedScope = 'all';

export function renderOverview(root, { hub, flows, navigate }) {
  const traders = hub.traders || [];
  const ours = traders.filter((t) => t.group !== 'top20');
  const topSample = traders.filter((t) => t.group === 'top20');
  const failed = traders.filter((t) => !t.ok);
  const disc = hub.top20Disclosure || {};
  const filterInfo = disc.filter || {};

  let scope = persistedScope; // all | tracked | top20
  let sortKey = 'order';
  let sortDir = 1; // default = tracking order in traders.json (neutral, non-ranked)

  const posVisLabel = (t) => {
    if (t.exchange === 'bitunix') return `<span class="badge na">${ICONS.lock()} 隱藏（Bitunix）</span>`;
    if (t.positionShow) return `<span class="badge lv-low">${ICONS.unlock()} 公開持倉</span>`;
    if (t.positionState === 'open') return `<span class="badge inferred">${ICONS.lock()} 隱藏 · 推算 ${t.inferredCount} 筆</span>`;
    if (t.positionState === 'flat_proven') return `<span class="badge computed">${ICONS.lock()} 隱藏 · 推算無倉</span>`;
    return `<span class="badge na">${ICONS.lock()} 隱藏 · 未偵測</span>`;
  };

  const COLS = [
    {
      key: 'order',
      label: '帶單員',
      align: '',
      get: (t) => t.order,
      render: (t) => `
        <a href="?t=${encodeURIComponent(t.slug)}" class="trader-cell" style="display:inline-flex;align-items:center;gap:8px;font-weight:600;color:var(--text)">
          ${t.avatarUrl ? `<img class="nav-avatar" src="${esc(t.avatarUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="nav-avatar"></span>`}
          <span>${esc(t.name)}</span>
          ${t.exchange === 'bitunix' ? '<span class="badge ex-bitunix">Bitunix</span>' : ''}
          ${t.group === 'top20' ? '<span class="badge">推薦榜樣本</span>' : ''}
          ${t.copierPnlFlag ? `<span class="badge lv-high" title="入選推薦榜樣本後跟單者累計盈虧轉為負值，依原則保留不刪除">跟單者轉負</span>` : ''}
          ${!t.ok ? '<span class="badge lv-high">抓取失敗</span>' : ''}
        </a>`,
    },
    {
      key: 'activeDays',
      label: '帶單天數',
      align: 'r',
      get: (t) => t.activeDays,
      render: (t) => `<span class="num">${t.activeDays != null ? `${t.activeDays} 天` : '—'}</span>`,
    },
    {
      key: 'tradesClosedCount',
      label: '已平倉樣本',
      align: 'r',
      get: (t) => (t.exchange === 'bitunix' ? t.tradesTotalCount : t.tradesClosedCount),
      render: (t) => {
        if (t.exchange === 'bitunix') {
          return `<span class="num">${t.tradesTotalCount ?? '—'} 筆</span> ${basisBadge('official', 'Bitunix 官方全部期間盈虧筆數，無逐筆明細')}`;
        }
        const n = t.tradesClosedCount;
        const warn = n != null && n < 30 ? ' <span class="badge sample">樣本短</span>' : '';
        const trunc = t.tradesTruncated ? ' <span class="badge inferred" title="幣安平倉明細約保留 120 天，早期已截斷">截斷</span>' : '';
        return `<span class="num">${n ?? '—'} 筆</span>${warn}${trunc}`;
      },
    },
    {
      key: 'twr90D',
      label: 'TWR (90D)',
      align: 'r',
      tip: '日頻時間加權報酬（Modified Dietz 重建）。僅在通過權益正值與期初誤差驗證閘門時輸出；未通過或轉帳達上限則降級不顯示。',
      get: (t) => t.twr90D,
      render: (t) => {
        if (!t.twrValid || t.twr90D == null) {
          return basisBadge('na', t.twrStatus === 'truncated' ? '轉帳紀錄達 API 上限，降級不輸出' : '反推權益驗證未通過，無法可靠重建');
        }
        const pNote = t.twr90Partial ? ` <span class="muted">(${t.twr90Days}D)</span>` : '';
        return `<span class="num ${signedClass(t.twr90D)}" style="font-weight:600">${fmtPct(t.twr90D, 1, { arrow: true })}</span>${pNote} ${basisBadge('inferred')}`;
      },
    },
    {
      key: 'maxDDComputed',
      label: '最大回撤 (自算 / 官方90D)',
      align: 'r',
      tip: '左：日頻 TWR 淨值曲線自算 MaxDD〔推算〕（看不到日內波動）；右：交易所官方 90D MDD。',
      get: (t) => (t.maxDDComputed != null ? t.maxDDComputed : t.maxDDOfficial90),
      render: (t) => {
        const comp = t.maxDDComputed != null
          ? `<span class="num neg">${num(t.maxDDComputed, 1)}%</span> ${basisBadge('inferred')}`
          : basisBadge('na', 'TWR 未通過驗證');
        const off = t.maxDDOfficial90 != null
          ? `<span class="num muted">${num(t.maxDDOfficial90, 1)}%</span> ${basisBadge('official')}`
          : '<span class="muted">—</span>';
        return `${comp} <span class="muted">/</span> ${off}`;
      },
    },
    {
      key: 'sharpeComputed',
      label: 'Sharpe (自算)',
      align: 'r',
      tip: '日頻 TWR 年化 Sharpe（無風險利率 0，年化因子 √365）。需通過 TWR 驗證且有效樣本 ≥ 30 天。',
      get: (t) => t.sharpeComputed,
      render: (t) => {
        if (t.sharpeComputed != null) {
          return `<span class="num">${num(t.sharpeComputed, 2)}</span> ${basisBadge('inferred')}`;
        }
        if (!t.twrValid) return basisBadge('na', 'TWR 無法可靠重建');
        return basisBadge('sample', t.sharpeReason || '樣本不足（需 ≥30 天）');
      },
    },
    {
      key: 'verdictLevel',
      label: '扛單判定',
      align: '',
      get: (t) => ({ high: 3, mid: 2, low: 1, na: 0 }[t.verdictLevel] ?? -1),
      render: (t) => {
        const fl = t.flagCount ? ` <span class="muted num">(${t.flagCount} 訊號)</span>` : '';
        return `${verdictBadge(t.verdictLevel)}${fl}`;
      },
    },
    {
      key: 'positionShow',
      label: '持倉可見性',
      align: '',
      get: (t) => (t.positionShow ? 2 : t.positionState === 'open' ? 1 : 0),
      render: (t) => posVisLabel(t),
    },
    {
      key: 'completenessLevel',
      label: '資料完整度',
      align: '',
      get: (t) => ({ high: 3, partial: 2, limited: 1, degraded: 0 }[t.completenessLevel] ?? 0),
      render: (t) => completenessBadge(t.completenessLevel, t.completenessLabel),
    },
  ];

  const removedSlugs = filterInfo.removedSlugs || [];
  const removedPnl = filterInfo.removedCopierPnl || {};
  const removedManual = (filterInfo.removedByRequest && filterInfo.removedByRequest.removed) || {};

  const renderTop20Disclosure = () => `
    <div class="callout warn">
      <span class="callout-icon">${ICONS.alert()}</span>
      <div>
        <strong>推薦榜樣本揭露與倖存者偏差說明</strong>：本群組於 ${esc(disc.capturedAt || '—')} 擷取自幣安「推薦」分頁（依 30 天盈虧排序，屬事後贏家樣本），且後續剔除 12 位跟單者累計盈虧為負者與 2 位帶單極短者，<strong>不代表整體推薦榜表現</strong>，頁面亦不顯示抓榜名次。
      </div>
    </div>
    <details class="disclosure">
      <summary>
        <span>檢視被篩選剔除的 ${removedSlugs.length + Object.keys(removedManual).length} 位原始推薦榜帶單員（透明揭露）</span>
        <span class="muted">點擊展開</span>
      </summary>
      <div class="disclosure-body">
        <p class="muted" style="margin:0 0 10px">${esc(filterInfo.rule || '')}（資料時間：${esc(filterInfo.dataAsOf || '—')}）</p>
        <div class="tbl-wrap">
          <table class="data-tbl">
            <thead>
              <tr>
                <th>原始代碼 / 名稱</th>
                <th>剔除原因</th>
                <th class="r">篩選時跟單者累計盈虧</th>
              </tr>
            </thead>
            <tbody>
              ${removedSlugs.map((sl) => `
                <tr>
                  <td class="mono">${esc(sl)}</td>
                  <td>copierPnl &lt; 0 篩選剔除</td>
                  <td class="r num neg">${fmtCompactUsd(removedPnl[sl], { arrow: true })}</td>
                </tr>`).join('')}
              ${Object.entries(removedManual).map(([sl, info]) => `
                <tr>
                  <td>${esc(info.name || sl)} <span class="mono muted">(${esc(sl)})</span></td>
                  <td>帶單過短（${info.days} 天）手動移除</td>
                  <td class="r num ${signedClass(info.copierPnl)}">${fmtCompactUsd(info.copierPnl, { arrow: true })}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  `;

  function draw() {
    const filtered = traders.filter((t) => {
      if (scope === 'tracked') return t.group !== 'top20';
      if (scope === 'top20') return t.group === 'top20';
      return true;
    });

    const colObj = COLS.find((c) => c.key === sortKey) || COLS[0];
    const sorted = filtered.slice().sort((a, b) => {
      const x = colObj.get(a);
      const y = colObj.get(b);
      if (x == null && y == null) return a.order - b.order;
      if (x == null) return 1;
      if (y == null) return -1;
      if (typeof x === 'string') return x.localeCompare(y) * sortDir;
      return (x - y) * sortDir;
    });

    const verifiedCount = traders.filter((t) => t.twrValid).length;
    const binanceOk = traders.filter((t) => t.exchange !== 'bitunix' && t.ok).length;
    const binanceTot = traders.filter((t) => t.exchange !== 'bitunix').length;
    const bitunixOk = traders.filter((t) => t.exchange === 'bitunix' && t.ok).length;
    const bitunixTot = traders.filter((t) => t.exchange === 'bitunix').length;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">全部帶單員中性事實總覽</h1>
          <p class="page-sub">
            共 ${traders.length} 位帶單員（我們追蹤 ${ours.length} 位 · 推薦榜樣本 ${topSample.length} 位）· 預設依追蹤順序呈現，不設綜合評分、不排名。點擊任一帶單員進入完整研究報告。
          </p>
        </div>
        <div class="seg-group" role="tablist" aria-label="帶單員範圍切換">
          <button class="seg-btn ${scope === 'all' ? 'active' : ''}" data-scope="all" type="button">全部 (${traders.length})</button>
          <button class="seg-btn ${scope === 'tracked' ? 'active' : ''}" data-scope="tracked" type="button">我們追蹤 (${ours.length})</button>
          <button class="seg-btn ${scope === 'top20' ? 'active' : ''}" data-scope="top20" type="button">推薦榜樣本 (${topSample.length})</button>
        </div>
      </div>

      <div class="kpi-grid cols-4">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">資料最後更新 (UTC+8)</span>${basisBadge('official')}</div>
          <div class="kpi-val num" style="font-size:15px">${esc(hub.hubGeneratedAtText || hub.generatedAtText || '—')}</div>
          <div class="kpi-sub">每 2 小時自動抓取公開介面</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">交易所抓取狀態</span><a href="?page=status" style="font-size:11px">詳情 →</a></div>
          <div class="kpi-val num" style="font-size:15px">Binance ${binanceOk}/${binanceTot} · Bitunix ${bitunixOk}/${bitunixTot}</div>
          <div class="kpi-sub">${failed.length ? `本次 ${failed.length} 位沿用上次成功檔案` : '全數正常更新'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">TWR 驗證通過數</span>${basisBadge('inferred')}</div>
          <div class="kpi-val num" style="font-size:15px">${verifiedCount} / ${traders.length} 位</div>
          <div class="kpi-sub">未通過或轉帳截斷者誠實降級，不補假值</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">研究工具與口徑說明</span></div>
          <div class="kpi-val" style="font-size:13.5px;white-space:normal">
            <a href="?page=guide">避坑指南</a> · <a href="?page=method">方法論</a> · <a href="?page=status">資料狀態</a>
          </div>
          <div class="kpi-sub">公開資料整理 · 不構成投資建議</div>
        </div>
      </div>

      ${failed.length ? `
        <div class="callout err">
          <span class="callout-icon">${ICONS.alert()}</span>
          <div>本次排程抓取失敗：<strong>${failed.map((t) => esc(t.name)).join('、')}</strong>（頁面沿用上次成功快照；詳見<a href="?page=status">資料狀態</a>）。</div>
        </div>` : ''}

      ${scope === 'top20' ? renderTop20Disclosure() : ''}

      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${ICONS.list()} 中性事實對照表</h2>
          <span class="panel-meta">預設按追蹤順序；點擊欄位標題可自行排序（各人分母、帶單天數與樣本完整度不同，請勿直接當成排名）</span>
        </div>
        <div class="tbl-wrap">
          <table class="data-tbl" id="overviewTbl">
            <thead>
              <tr>
                ${COLS.map((c) => `
                  <th class="sortable ${c.align}" data-sort="${c.key}">
                    ${esc(c.label)}${c.tip ? ` ${infoTip(c.tip)}` : ''}${sortKey === c.key ? (sortDir > 0 ? ' ↑' : ' ↓') : ''}
                  </th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${sorted.map((t) => `
                <tr>
                  ${COLS.map((c) => `<td class="${c.align}">${c.render(t)}</td>`).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div style="margin-top:10px;font-size:11.5px;color:var(--text-muted)">
          口徑圖例：${basisBadge('official')} 交易所官方數值 · ${basisBadge('computed')} 依公開明細自算 · ${basisBadge('inferred')} 依公開序列/成交推算 · ${basisBadge('na')} 無資料或驗證降級 · ${basisBadge('sample')} 未達最低樣本門檻。
          ${flows && flows.traders ? `近 7 天資金進出異動詳見各帶單員「資金進出」分頁。` : ''}
        </div>
      </div>

      ${scope !== 'top20' && topSample.length ? `
        <details class="disclosure">
          <summary>
            <span>關於「推薦榜樣本」的篩選規則與被剔除名單揭露（${removedSlugs.length + Object.keys(removedManual).length} 位未納入）</span>
            <span class="muted">點擊展開</span>
          </summary>
          <div class="disclosure-body">${renderTop20Disclosure()}</div>
        </details>` : ''}
    `;

    root.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        scope = btn.dataset.scope;
        persistedScope = scope;
        draw();
      });
    });

    root.querySelectorAll('th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const k = th.dataset.sort;
        if (sortKey === k) sortDir = -sortDir;
        else { sortKey = k; sortDir = k === 'order' ? 1 : -1; }
        draw();
      });
    });

    root.querySelectorAll('a[href^="?"]').forEach((a) => {
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(a.getAttribute('href'));
      });
    });
  }

  draw();
}
