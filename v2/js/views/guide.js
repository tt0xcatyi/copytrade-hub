import { ICONS } from '../icons.js';
import { esc, num, fmtUsd, fmtPct, verdictBadge, basisBadge } from '../format.js';

export function renderGuide(root, { guide, verdicts, hub, navigate }) {
  const order = (guide && guide.order) || (hub.traders || []).map((t) => t.slug);
  const gMap = (guide && guide.traders) || {};
  const vMap = (verdicts && verdicts.traders) || {};
  const hMap = Object.fromEntries((hub.traders || []).map((t) => [t.slug, t]));

  const sky = gMap.sky;

  const criteriaRows = [
    ['部分平倉久放 (partial)', '存在「部分平倉」狀態且已持有 ≥30 天（≥3 筆升級為明顯 lv=2）', '只實現獲利部分、虧損或剩餘部位長期留場'],
    ['長抱浮虧 (floatold)', '公開或推算持倉處於浮虧且已開倉 ≥14 天（lv=2）或 ≥7 天（lv=1）', '逆勢持倉長期不止損'],
    ['虧損持有倍數 (losshold)', '同方向虧損單平均持有時間 ≥ 獲利單 2 倍（且虧損 ≥2 筆）', '呈現「小賺快跑、虧損硬扛」不對稱結構'],
    ['單筆大虧 (bigloss)', '最大單筆虧損持有 ≥7 天，且虧損額 ≥ 同方向其他單獲利合計（lv=2）或一半（lv=1）', '一次認賠即可吞噬大量前期獲利'],
    ['多空對沖 (hedge)', '同幣種同時持有 Long 與 Short 倉位', '對沖結構可能暫時掩蓋單邊浮虧'],
    ['逆勢攤平 (avgdown)', '成交紀錄加碼 ≥20 次，且 ≥50% 在比現有均價更差 >0.5% 的價位加碼', '典型越跌越買／越漲越空之攤平風險'],
    ['頻繁重開專案 (reopen)', '歷史已關閉專案次數 ≥8 次（lv=2）或 ≥3 次（lv=1）', '關專案重開會重置面板數據，掩蓋舊專案虧損'],
    ['勝率視窗落差 (winrate)', '現存歸檔勝率比官方 180D/365D 勝率高 ≥10 個百分點', '早期虧損明細可能已超出幣安 ~120 天視窗而被清掉'],
    ['高槓桿 / 有效曝險 (lev / effLev)', '歷史最高槓桿 ≥20x，或目前推算持倉名目 ≥ 權益 2 倍', '高倍槓桿在逆行時極快逼近強平'],
    ['補保證金 / 大額出金 (topups / withdraw)', '近 120 天注資 ≥3 次且目前有浮虧；或近 30 天出金 ≥ (權益+出金) 25%', '可能透過外部注資扛單，或提走本金改變風險基數'],
  ];

  const skyBlock = sky && sky.ok ? `
    <div class="panel" id="sky">
      <div class="panel-head">
        <h2 class="panel-title">${ICONS.alert()} 實例剖析：Sky株式会社（低槓桿對沖緩衝型扛單）</h2>
        <a href="?t=sky#kangdan">前往完整報告 →</a>
      </div>
      <p style="margin:0 0 10px;color:var(--text-secondary)">
        帳面勝率高、回撤低不代表沒有扛單。從公開資料即時計算，Sky 目前歸檔平倉 <strong>${sky.closed?.n ?? '—'}</strong> 筆，
        仍有 <strong>${sky.partial?.n ?? 0}</strong> 筆「部分平倉」倉位留在場上（其中 <strong>${sky.partial?.over30d ?? 0}</strong> 筆已持有超過 30 天，最久 <strong>${sky.partial?.oldestDays ?? '—'}</strong> 天）；
        槓桿中位數僅 <strong>${sky.leverage?.median ?? '—'}x</strong>，並同時存在 <strong>${sky.hedge?.n ?? 0}</strong> 個幣種多空對沖。
        ${sky.biggestLossVs ? `歷史單筆最大虧損（${esc(sky.biggestLossVs.symbol)} ${sky.biggestLossVs.lev}x）抱了 <strong>${sky.biggestLossVs.holdDays}</strong> 天才認賠 <strong>${fmtUsd(sky.biggestLossVs.pnl, 0)}</strong>，大於同方向其他單的獲利合計（${fmtUsd(sky.biggestLossVs.sameSideOtherWins, 0)}）。` : ''}
      </p>
      <div class="flag-list">
        ${(sky.flags || []).map((fl) => `
          <div class="flag-item lv${fl.lv}">
            <span class="badge ${fl.lv === 2 ? 'lv-high' : fl.lv === 1 ? 'lv-mid' : 'official'}">${fl.lv === 2 ? '明顯' : fl.lv === 1 ? '留意' : '資訊'}</span>
            <span>${esc(fl.t)}</span>
          </div>`).join('')}
      </div>
    </div>
  ` : '';

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">${ICONS.shield()} 避坑指南：如何以公開資料辨識扛單</h1>
        <p class="page-sub">
          僅依交易所免登入公開資料自動偵測訊號，並搭配人工覆核判定（最後覆核：${esc((verdicts && verdicts.date) || '—')}）。每筆只評帶單員本人，不做跨人排名，不構成投資建議。
        </p>
      </div>
    </div>

    <div class="callout info">
      <span class="callout-icon">${ICONS.info()}</span>
      <div>
        <strong>資料不足與不可觀測邊界</strong>：幣安未公開 120 天前的平倉明細，且隱藏持倉者需由成交紀錄推算；<strong>Bitunix</strong> 未登入不提供持倉、平倉明細、成交與槓桿，因此扛單判定標示為「資料不足」，僅列出日頻盈虧推算的歸零、水下與單日集中度線索。
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">自動訊號與判定依據表</h2>
        <span class="panel-meta">對應 scripts/kangdan.py 即時計算邏輯</span>
      </div>
      <div class="tbl-wrap">
        <table class="data-tbl">
          <thead>
            <tr>
              <th>訊號項目</th>
              <th>觸發門檻</th>
              <th>風控判讀意涵</th>
            </tr>
          </thead>
          <tbody>
            ${criteriaRows.map(([k, cond, why]) => `
              <tr>
                <td style="font-weight:600">${k}</td>
                <td class="wrap">${cond}</td>
                <td class="wrap">${why}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    ${skyBlock}

    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">全部帶單員逐一扛單檢查（${order.length} 位）</h2>
        <span class="panel-meta">資料時間：${esc((guide && guide.generatedAtText) || '—')} (UTC+8)</span>
      </div>
      <div class="tbl-wrap" style="margin-bottom:14px">
        <table class="data-tbl">
          <thead>
            <tr>
              <th>帶單員</th>
              <th>人工判定</th>
              <th class="r">明顯 / 留意訊號</th>
              <th class="r">已關閉專案</th>
              <th class="r">部分平倉 (&ge;30d)</th>
              <th class="r">官方 90D MDD</th>
              <th>跳轉</th>
            </tr>
          </thead>
          <tbody>
            ${order.map((sl) => {
              const g = gMap[sl] || {};
              const v = vMap[sl] || {};
              const h = hMap[sl] || {};
              const fl = g.flags || [];
              const lv2 = fl.filter((x) => x.lv === 2).length;
              const lv1 = fl.filter((x) => x.lv === 1).length;
              const mdd90 = g.exchange === 'bitunix' ? g.perf?.['90D']?.mdd : g.risk?.mdd90;
              return `
                <tr>
                  <td style="font-weight:600"><a href="?t=${encodeURIComponent(sl)}#kangdan">${esc(g.name || h.name || sl)}</a>${g.limited ? ' <span class="badge na">資料受限</span>' : ''}</td>
                  <td>${verdictBadge(v.level)}</td>
                  <td class="r num">${lv2 ? `<span class="neg" style="font-weight:600">${lv2}</span>` : '0'} / ${lv1}</td>
                  <td class="r num">${g.projects ? (g.projects.closeLeadCount ?? '—') : '—'}</td>
                  <td class="r num">${g.partial ? `${g.partial.n} (${g.partial.over30d})` : '—'}</td>
                  <td class="r num">${mdd90 != null ? fmtPct(mdd90, 1, { signed: false }) : '—'}</td>
                  <td><a href="#t-${encodeURIComponent(sl)}">檢視明細 ↓</a></td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>

    ${order.map((sl) => {
      const g = gMap[sl] || {};
      const v = vMap[sl] || {};
      const h = hMap[sl] || {};
      const fl = g.flags || [];
      return `
        <div class="panel" id="t-${esc(sl)}">
          <div class="panel-head">
            <h3 class="panel-title">
              <span>${esc(g.name || h.name || sl)}</span>
              ${verdictBadge(v.level)}
              ${g.limited ? basisBadge('na', 'Bitunix 未登入缺少持倉與成交明細') : ''}
            </h3>
            <a href="?t=${encodeURIComponent(sl)}#kangdan" style="font-size:12px">開啟完整報告 →</a>
          </div>
          ${v.verdict ? `<div style="font-weight:600;margin-bottom:6px">${esc(v.verdict)}</div>` : `<div class="muted" style="margin-bottom:6px">尚未人工判定，以下為自動偵測訊號：</div>`}
          ${v.note ? `<p style="margin:0 0 10px;color:var(--text-secondary)">${esc(v.note)}</p>` : ''}
          ${v.overrideReason ? `<div class="callout info" style="margin-bottom:10px"><span class="callout-icon">${ICONS.info()}</span><div><strong>人工覆核說明</strong>：${esc(v.overrideReason)}</div></div>` : ''}
          ${fl.length ? `
            <div class="flag-list">
              ${fl.map((x) => `
                <div class="flag-item lv${x.lv}">
                  <span class="badge ${x.lv === 2 ? 'lv-high' : x.lv === 1 ? 'lv-mid' : 'official'}">${x.lv === 2 ? '明顯' : x.lv === 1 ? '留意' : '資訊'}</span>
                  <span>${esc(x.t)}</span>
                </div>`).join('')}
            </div>` : `<div class="muted">目前未觸發自動警示訊號。</div>`}
        </div>`;
    }).join('')}
  `;

  root.querySelectorAll('a[href^="?"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      navigate(a.getAttribute('href'));
    });
  });

  // Respect #sky or #t-<slug> anchor scroll
  if (location.hash) {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
