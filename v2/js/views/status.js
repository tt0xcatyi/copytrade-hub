import { ICONS } from '../icons.js';
import { esc, num, fmtPct, completenessBadge, basisBadge } from '../format.js';

export function renderStatus(root, { hub, navigate }) {
  const traders = hub.traders || [];
  const okCount = traders.filter((t) => t.ok).length;
  const failCount = traders.length - okCount;
  const twrOk = traders.filter((t) => t.twrValid).length;
  const truncTrades = traders.filter((t) => t.tradesTruncated).length;
  const truncTransfers = traders.filter((t) => t.transfersTruncated).length;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">${ICONS.activity()} 資料新鮮度與管線健康狀態</h1>
        <p class="page-sub">最後彙整時間：${esc(hub.generatedAtText || '—')} (UTC+8) · 上次主排程抓取：${esc(hub.hubGeneratedAtText || '—')} (UTC+8)</p>
      </div>
    </div>

    <div class="kpi-grid cols-4">
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">最近排程成功率</span></div>
        <div class="kpi-val num ${failCount ? 'neg' : 'pos'}">${okCount} / ${traders.length}</div>
        <div class="kpi-sub">${failCount ? `${failCount} 位失敗並保留舊檔` : '全數抓取成功'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">TWR 驗證通過</span></div>
        <div class="kpi-val num">${twrOk} / ${traders.length}</div>
        <div class="kpi-sub">未通過或轉帳截斷者自動降級</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">平倉明細受截斷</span></div>
        <div class="kpi-val num">${truncTrades} 位</div>
        <div class="kpi-sub">起始早於幣安 ~120 天視窗</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">轉帳達 API 上限</span></div>
        <div class="kpi-val num">${truncTransfers} 位</div>
        <div class="kpi-sub">≥490 筆即標示可能截斷</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">各帶單員資料完整度明細</h2>
        <span class="panel-meta">快照採只增不刪分月歸檔（超過 2,000 筆自動移入 snapshots_archive）</span>
      </div>
      <div class="tbl-wrap">
        <table class="data-tbl">
          <thead>
            <tr>
              <th>帶單員</th>
              <th>交易所</th>
              <th>抓取狀態</th>
              <th>最後成功資料時間</th>
              <th class="r">日序列區間</th>
              <th class="r">明細涵蓋比</th>
              <th class="r">轉帳筆數</th>
              <th class="r">快照數</th>
              <th>TWR 閘門</th>
              <th>完整度</th>
            </tr>
          </thead>
          <tbody>
            ${traders.map((t) => {
              const cov = t.tradesCoverageRatio != null ? fmtPct(t.tradesCoverageRatio * 100, 0, { signed: false }) : '—';
              const trTxt = t.transfersCount != null
                ? `${num(t.transfersCount, 0)}${t.transfersTruncated ? ' <span class="badge lv-high">達上限</span>' : ''}`
                : basisBadge('na', 'Bitunix 無公開轉帳明細');
              const twrBadge = t.twrStatus === 'verified'
                ? '<span class="badge lv-low">已驗證</span>'
                : t.twrStatus === 'verified_with_wipeout'
                  ? '<span class="badge inferred">已驗證（曾歸零）</span>'
                  : t.twrStatus === 'truncated'
                    ? '<span class="badge inferred">轉帳截斷降級</span>'
                    : '<span class="badge lv-high">驗證未通過</span>';
              return `
                <tr>
                  <td><a href="?t=${encodeURIComponent(t.slug)}#disclosure" style="font-weight:600">${esc(t.name)}</a></td>
                  <td class="mono">${esc(t.exchange)}</td>
                  <td>${t.ok ? '<span class="badge lv-low">正常</span>' : `<span class="badge lv-high" title="${esc(t.error || '')}">失敗（用舊檔）</span>`}</td>
                  <td class="num">${esc(t.dataGeneratedAtText || '—')}</td>
                  <td class="r num">${esc(t.seriesStart || '—')} → ${esc(t.seriesEnd || '—')} (${t.seriesDays}d)</td>
                  <td class="r num">${cov}${t.tradesTruncated ? ' <span class="badge inferred">截斷</span>' : ''}</td>
                  <td class="r num">${trTxt}</td>
                  <td class="r num">${t.snapshotsCount ?? '—'}</td>
                  <td>${twrBadge}</td>
                  <td>${completenessBadge(t.completenessLevel, t.completenessLabel)}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelectorAll('a[href^="?"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      navigate(a.getAttribute('href'));
    });
  });
}
