/* Bitunix 帶單員頁面（exchange: "bitunix"）：沿用總站版型，但資料只有 Bitunix 未登入公開的欄位。
   沒有的資料（持倉／平倉明細／成交／轉帳明細／槓桿）一律明講「未提供」，不顯示成 0 或空倉。 */
(function () {
  'use strict';
  const D = window.TRADER_DATA;
  const main = document.getElementById('main');
  if (!D) { main.innerHTML = '<div class="card">資料載入失敗，請稍後再試。</div>'; return; }
  const TZ_MS = 8 * 3600 * 1000, pad = n => String(n).padStart(2, '0');
  const d8 = ms => new Date(ms + TZ_MS);
  const fmtDT = ms => { const d = d8(ms); return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const fmtD = ms => { const d = d8(ms); return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`; };
  const fmtMD = ms => { const d = new Date(ms); return `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`; };
  const num = (v, dp = 2) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const money = (v, dp = 2) => (v < 0 ? '-$' : '$') + num(Math.abs(v), dp);
  const sMoney = (v, dp = 2) => (v > 0 ? '+' : '') + money(v, dp);
  const pct = (v, dp = 2) => v == null ? '—' : (v > 0 ? '+' : '') + num(v, dp) + '%';
  const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const kpi = (label, val, foot = '', c = '') => `<div class="card"><div class="kpi-label">${label}</div><div class="kpi-val ${c}">${val}</div>${foot ? `<div class="kpi-foot">${foot}</div>` : ''}</div>`;
  const GREEN = '#0e9f6e', RED = '#e02424', BLUE = '#1a56db';
  const de = D.lead.detail, pf = D.lead.performance, B = D.behavior || {}, DAILY = D.daily || [], MON = D.monthly || [];
  const SRC = '<span class="xbadge bitunix">Bitunix</span> 資料來源：Bitunix 公開帶單頁面，每 2 小時更新';

  Chart.defaults.font.family = "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC','Microsoft JhengHei',sans-serif";
  Chart.defaults.animation = false; Chart.defaults.font.size = 11; Chart.defaults.color = '#6b7280'; Chart.defaults.maintainAspectRatio = false;
  let charts = [];
  const mk = (id, cfg) => { const el = document.getElementById(id); if (!el) return null; const c = new Chart(el, cfg); charts.push(c); return c; };
  const killCharts = () => { charts.forEach(c => c.destroy()); charts = []; };
  const barCfg = (labels, data) => ({ type: 'bar', data: { labels, datasets: [{ data, backgroundColor: data.map(v => v >= 0 ? 'rgba(14,159,110,.8)' : 'rgba(224,36,36,.8)'), borderRadius: 3, maxBarThickness: 22 }] },
    options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => sMoney(c.raw) } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }, y: { grid: { color: '#f1f2f4' } } } } });
  const lineCfg = (labels, data, color, label) => ({ type: 'line', data: { labels, datasets: [{ label, data, borderColor: color, backgroundColor: color + '14', fill: true, tension: .2, pointRadius: 0, borderWidth: 2 }] },
    options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${label}：${money(c.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });

  // ---------- header / sidebar ----------
  document.getElementById('updatedPill').innerHTML = `<span class="dot"></span><span class="lbl">最後更新：</span>${esc(D.generatedAtText)} (UTC+8)`;
  if (DAILY.length) document.getElementById('rangeBadge').textContent = `${DAILY[0].date.toString().replace(/(\d{4})(\d\d)(\d\d)/, '$1.$2.$3')} — ${DAILY[DAILY.length - 1].date.toString().replace(/(\d{4})(\d\d)(\d\d)/, '$1.$2.$3')}`;
  const r1 = v => Math.round(v * 10) / 10;
  const pctPill = (v, title) => `<span class="nb ${cls(v)}" title="${esc(title)}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
  const RET_BASIS = '報酬率（推算）＝ 當月盈虧 ÷（月初權益 + 當月新增淨入金）；盈虧為每日累計盈虧（含未實現）月底差額，月份以 UTC+0 計';
  (function buildMonthNav() {
    const years = {};
    MON.forEach(m => (years[m.month.slice(0, 4)] = years[m.month.slice(0, 4)] || []).push(m));
    document.getElementById('monthNav').innerHTML = Object.keys(years).sort().reverse().map(y => {
      const ms = years[y], tot = r1(ms.reduce((a, m) => a + r1(m.retPct), 0)), totPnl = ms.reduce((a, m) => a + m.pnl, 0);
      return `<div class="sidebar-group"><div class="sidebar-group-row"><span class="sidebar-group-label">${y} 月份報告</span>` +
        pctPill(tot, `${y} 總和 = 各月百分比相加（${ms.map(m => `${+m.month.slice(5)}月 ${r1(m.retPct) > 0 ? '+' : ''}${r1(m.retPct).toFixed(1)}%`).join(' + ')}）\n合計盈虧 ${sMoney(totPnl)}\n${RET_BASIS}`) + `</div>` +
        ms.slice().reverse().map(m => `<div class="nav-item" data-route="m-${m.month}"><span class="nav-item-label">${+m.month.slice(5)} 月</span>${pctPill(r1(m.retPct), `${m.month.replace('-', '/')} 盈虧 ${sMoney(m.pnl)} ÷ （月初權益 ${money(m.startEquity)} + 入金 ${money(m.deposits)}）\n${RET_BASIS}`)}</div>`).join('') + `</div>`;
    }).join('');
  })();
  const sidebar = document.getElementById('sidebar'), backdrop = document.getElementById('backdrop');
  const closeMenu = () => { sidebar.classList.remove('open'); backdrop.classList.remove('show'); };
  document.getElementById('menuBtn').onclick = () => { sidebar.classList.toggle('open'); backdrop.classList.toggle('show'); };
  backdrop.onclick = closeMenu;
  sidebar.addEventListener('click', e => { const it = e.target.closest('.nav-item'); if (it) { location.hash = it.dataset.route; closeMenu(); } });

  // ---------- 共用區塊 ----------
  function guideBadge() {
    const g = window.TRADER_GUIDE; if (!g || !g.verdict) return '';
    const L = { high: 'lv-high', mid: 'lv-mid', low: 'lv-low' }[g.level] || 'lv-na';
    return `<a class="guide-badge ${L}" href="?page=guide#t-${esc(D.slug)}">🧭 扛單檢查：<b>${esc(g.verdict.verdict.split('（')[0])}</b><span>看依據與避坑指南 →</span></a>`;
  }
  function reviewHtml() {
    const md = window.TRADER_REVIEW; if (!md) return '';
    let meta = {}, body = md;
    const fm = md.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
    if (fm) { fm[1].split('\n').forEach(l => { const i = l.indexOf(':'); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }); body = md.slice(fm[0].length); }
    const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    const ICON = { '優點': '✅', '風險': '⚠️', '扛單檢查': '🧭', '適合誰／跟單建議': '🎯' };
    const secs = []; let cur = null;
    body.split('\n').forEach(l => { const h = l.match(/^##\s+(.+)/); if (h) { cur = { t: h[1].trim(), items: [] }; secs.push(cur); } else if (/^\s*[-*]\s+/.test(l) && cur) cur.items.push(l.replace(/^\s*[-*]\s+/, '')); else if (l.trim() && cur) cur.items.push(l.trim()); });
    return `<div class="section-title">📝 評價</div>
      <div class="card review">
        ${meta.summary ? `<div class="rv-sum"><span class="rv-k">總評</span>${inl(meta.summary)}</div>` : ''}
        <div class="rv-grid">${secs.map(s => `<div class="rv-sec rv-${s.t === '優點' ? 'pro' : s.t === '風險' ? 'risk' : s.t === '扛單檢查' ? 'kd' : 'fit'}"><div class="rv-h">${ICON[s.t] || '•'} ${esc(s.t)}</div><ul>${s.items.map(i => `<li>${inl(i)}</li>`).join('')}</ul></div>`).join('')}</div>
        <div class="rv-foot">評價日期：${esc(meta.date || '—')}（依當日公開資料撰寫，數據之後會變動）· 僅為個人觀點，不構成投資建議。</div>
      </div>`;
  }
  function assetPrefHtml() {
    const CP = D.lead.coinPref || {};
    const bars = arr => !arr || !arr.length ? '<div class="note">Bitunix 未提供此區間資料</div>' : `<div class="ap-bars">${arr.map(x => `<div class="ap-row"><span class="ap-s">${esc(x.asset)}</span><span class="ap-b"><i style="width:${Math.max(1, Math.min(100, +x.volume || 0))}%"></i></span><span class="ap-v">${num(x.volume, 1)}%</span></div>`).join('')}</div>`;
    const L = { '7D': '7D', '30D': '30D', '90D': '90D', 'ALL': '全部' };
    return `<div class="section-title">資產偏好</div>
      <div class="card"><div class="card-h"><span class="card-t">幣種占比（Bitunix 官方「交易偏好」）</span></div>
        <div class="ap-cols">${['7D', '30D', '90D', 'ALL'].filter(r => CP[r]).map(r => `<div><div class="ap-h">${L[r]}</div>${bars(CP[r].data)}</div>`).join('')}</div>
        <div class="note">Bitunix 帶單頁「交易偏好」；只有占比，沒有各幣種盈虧、方向（多／空）與槓桿。</div></div>`;
  }
  function flowsHtml() {
    const F = window.TRADER_FLOWS; if (!F) return '';
    const T = F.transfers || {}, R = F.residual || {}, X = F.crossCheck || {}, tot = (T.totals || {}).d120 || {};
    const evs = (T.events || []).slice(0, 15);
    const lab = e => e.kind === 'deposit' ? `<span class="tag long">${esc(e.label)}</span>` : `<span class="tag short">${esc(e.label)}</span>`;
    const recent = evs.filter(e => e.time >= F.generatedAt - 7 * 86400000);
    const head = recent.length || (R.flags || []).length ? `<div class="flow-alert">⚠ 近 7 天有資金進出／異常：${recent.map(e => `${fmtDT(e.time)} ${esc(e.label)} ${num(e.amount, 2)}U`).join('、') || '（僅差額偵測）'}</div>` : '';
    const ctx = e => [e.pct != null ? `約佔事件前權益 ${num(e.pct, 1)}%` : (e.kind === 'deposit' && !e.eqBefore ? '帳戶權益由 0 起算' : ''), e.topUpRisk ? `<b class="neg">⚠ ${esc(e.note)}</b>` : ''].filter(Boolean).join('；') || '—';
    return `<div class="section-title">資金進出（注資／出金）</div>
      <div class="card">${head}
        <div class="tbl-wrap"><table class="cmp"><tbody>
          <tr><td>近 120 天</td><td>${tot.depN || 0} 次 +${num(tot.dep, 2)}U／${tot.wdN || 0} 次 −${num(tot.wd, 2)}U／淨 ${sMoney(tot.net || 0, 2)}</td></tr>
          <tr><td>目前累計淨入金（官方欄位）</td><td>${num(X.netTransfer, 2)}U ${X.ok ? '· 與每日 ROI 分母推算一致 ✓' : `· ⚠ 與每日 ROI 分母推算相差 ${num(X.diff, 2)}U`}</td></tr>
        </tbody></table></div>
        <div class="note" style="margin:6px 0 10px">來源：<b>Bitunix 的轉帳明細（劃轉歷史）未登入不公開</b>，所以這裡的入金／出金不是逐筆官方紀錄，而是由公開的「累計淨入金」與「每日 ROI 分母（累計盈虧 ÷ 累計 ROI）」推算；金額可信、日期只到日（UTC+0）。「注資」＝淨轉入帶單帳戶，「出金」＝淨轉出。</div>
        ${evs.length ? `<div class="tbl-wrap"><table><thead><tr><th>時間</th><th>類型</th><th class="r">金額</th><th>背景</th><th>信心</th></tr></thead><tbody>${evs.map(e => `<tr><td>${e.timeBasis === 'day' ? esc(e.day) + '（UTC+0 日）' : fmtDT(e.time) + ' (UTC+8)'}</td><td>${lab(e)}</td><td class="r"><b>${num(e.amount, 2)} USDT</b></td><td style="white-space:normal;min-width:240px;font-size:12px;line-height:1.6">${ctx(e)}</td><td title="${esc(e.confNote)}">${esc(e.conf)}</td></tr>`).join('')}</tbody></table></div>` : '<span class="empty-badge">公開資料中沒有注資／出金</span>'}
        <div class="section-sub" style="margin:14px 0 6px;font-weight:700;font-size:13px">疑似注資／出金（差額偵測）</div>
        ${(R.flags || []).length ? `<div class="tbl-wrap"><table><thead><tr><th>區間 (UTC+8)</th><th class="r">差額</th><th class="r">權益Δ</th><th class="r">已實現Δ</th><th class="r">未實現Δ</th><th class="r">淨入金Δ</th><th>信心</th><th>狀態</th></tr></thead><tbody>${R.flags.slice().reverse().map(f => `<tr><td>${fmtDT(f.fromT)} → ${fmtDT(f.t)}</td><td class="r"><b class="${f.resid > 0 ? 'pos' : 'neg'}">${sMoney(f.resid, 2)}</b></td><td class="r">${sMoney(f.dEq, 2)}</td><td class="r">${sMoney(f.dPnl, 2)}</td><td class="r">${sMoney(f.dUn, 2)}</td><td class="r">${sMoney(f.dNet, 2)}</td><td>${esc(f.conf)}</td><td>${esc(f.status)}</td></tr>`).join('')}</tbody></table></div>`
          : `<span class="empty-badge">目前沒有未解釋的差額</span>`}
        <div class="note">差額偵測：從本站開始存快照起（${F.snapshots || 0} 份，每 2 小時 1 份）已檢查 ${R.intervals || 0} 個區間，未解釋的差額 ${(R.flags || []).length} 筆。</div>
        <details class="flow-how"><summary>偵測方法與限制</summary><div class="note" style="line-height:1.85">
          <b>① 公式：</b>每 2 小時存一份快照（帶單保證金餘額＝權益、已實現累計盈虧、未實現盈虧、累計淨入金）；相鄰兩份計算<br>
          <code>差額 ＝ 權益變動 − 已實現盈虧變動 − 未實現盈虧變動 − 淨入金變動</code>。<br>
          <b>② 門檻：</b>|差額| 同時 ≥ ${num((F.params || {}).floorU, 0)}U 與前一份權益的 ${num(((F.params || {}).pctEq || 0) * 100, 0)}%（Bitunix 帶單帳戶普遍很小，門檻隨權益縮放）才標示，信心標「低」、狀態「待確認」（下一份快照沒有反向回補才算成立，排除權益延遲）。<br>
          <b>③ 老倉位可信度低的處理：</b>Bitunix 沒有公開持倉與成交，本站不推算任何持倉，因此不會出現「數量不明的老倉位造成誤判」；代價是這個偵測不能分辨「差額來自浮盈虧漏算」或「資金進出」，所以一律只給「低」信心。<br>
          <b>④ 兩個來源核對：</b>官方累計淨入金（detail 的 netTransfer）與每日序列的 ROI 分母（累計盈虧÷累計 ROI）應該相等，不相等代表資料異常。<br>
          <b>⑤ 限制：</b>Bitunix 的權益欄位本身＝淨入金＋已實現＋未實現，差額在算式上幾乎恆為 0，所以真正的偵測訊號是「累計淨入金」的變化；入金與出金同一區間互相抵銷時看不到（只看淨額）；精度 2 小時（歷史事件只到日）；帳外資金看不到；只有官方轉帳明細才是確定事實，而它需要登入，本站不登入。
        </div></details>
      </div>`;
  }
  function behaviorHtml() {
    const u = B.underwater, w = B.wipeout, m = (B.mddEquity || {});
    const chip = (k, v) => `<div class="gchip"><div class="l">${k}</div><div class="v">${v}</div></div>`;
    return `<div class="section-title">🧭 扛單檢查（只能用每日累計盈虧推算）</div>
      <div class="card">
        <div class="warn" style="margin:0 0 12px">Bitunix 未登入看不到<b>持倉、平倉明細、成交、槓桿、持有時間、加碼次數、對沖結構</b>，因此「虧損單抱多久／攤平幾次／多空對沖」<b>無法檢查</b>。下面只有從公開「每日累計盈虧（含未實現）」與累計淨入金<b>推算（日終值，看不到日內）</b>的行為線索，請當成線索、不是定罪。</div>
        <div class="gchips">
          ${w ? chip('權益歸零（推算）', `<span class="neg">${esc(w.date)}</span>・累計 ${sMoney(w.pl)}`) : ''}
          ${u ? chip('累計盈虧在水面下（最長一段）', `${u.days} 天・${esc(u.from.slice(5))}→${esc(u.to.slice(5))}`) : ''}
          ${u ? chip('水下最深', `<span class="neg">${sMoney(u.worstPl)}</span>（約淨入金 ${num(Math.abs(u.worstPctOfBase || 0), 0)}%）`) : ''}
          ${chip('累計盈虧為負的天數（合計）', `${B.underwaterDaysTotal || 0} / ${B.days || 0} 天`)}
          ${chip('累計盈虧完全沒變動的天數', `${B.flatDays || 0} 天（推算：當天沒有持倉變動）`)}
          ${B.bestDay ? chip('單日最大獲利', `<span class="pos">${sMoney(B.bestDay.pnl)}</span>（${esc(B.bestDay.date.slice(5))}・約前日權益 ${num(B.bestDay.pctOfPrevEquity, 0)}%）`) : ''}
          ${B.worstDay ? chip('單日最大虧損', `<span class="neg">${sMoney(B.worstDay.pnl)}</span>（${esc(B.worstDay.date.slice(5))}・約前日權益 ${num(B.worstDay.pctOfPrevEquity, 0)}%）`) : ''}
          ${chip('最賺一天佔累計盈虧', B.bestDayShareOfTotal == null ? '—' : num(B.bestDayShareOfTotal, 0) + '%')}
          ${chip('賺錢日／虧錢日', `${B.updays || 0} ／ ${B.downdays || 0}（平均 ${sMoney(B.avgUp || 0)} ／ ${sMoney(B.avgDown || 0)}）`)}
          ${chip('權益最大回撤（推算）ALL／90D／30D／7D', ['ALL', '90D', '30D', '7D'].map(k => m[k] ? num(m[k].mddPct, 1) + '%' : '—').join(' ／ '))}
          ${chip('官方 MDD（Bitunix）', `${num(pf['7D'].mdd, 2)}%（7D／30D／90D／全部 皆同）`)}
        </div>
        <div class="gsec">依據（自動計算）</div>
        <ul class="gflags">${(D.flags || []).map(f => `<li class="fl-${f.lv}">${f.lv === 2 ? '🔴' : f.lv === 1 ? '🟠' : '🟢'} ${esc(f.t)}</li>`).join('')}</ul>
        <div class="note">官方 MDD 在 7D／30D／90D／全部四個期間都是 ${num(pf['7D'].mdd, 2)}%，且與本站推算的「近 7 天權益回撤」（${m['7D'] ? num(m['7D'].mddPct, 2) : '—'}%）吻合，卻與推算的 30D（${m['30D'] ? num(m['30D'].mddPct, 1) : '—'}%）、全部（${m['ALL'] ? num(m['ALL'].mddPct, 0) : '—'}%，含 9 月歸零）差很多，表示官方 MDD 應該只涵蓋最近一小段，<b>不能拿來當作 30 天／全期間最大回撤</b>。</div>
      </div>`;
  }
  function availabilityHtml() {
    const A = D.availability || {};
    return `<div class="section-title">資料可得性（Bitunix 未登入公開 vs 不公開）</div>
      <div class="card"><div class="grid g2">
        <div><div class="card-t" style="margin-bottom:6px">✅ 有提供</div><ul class="gl">${(A.provided || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div><div class="card-t" style="margin-bottom:6px">🔒 未提供（登入後才有，本站不登入）</div><ul class="gl">${(A.notProvided || []).map(x => `<li><b>${esc(x.k)}</b>：${esc(x.why)}</li>`).join('')}</ul></div></div>
        <div class="note">本站不會把「未提供」的資料顯示成 0、空倉或無虧損；上表是每次更新時對 Bitunix 公開端點實測的結果。</div></div>`;
  }

  // ---------- overview ----------
  function overview() {
    const RN = [['7D', '7D'], ['30D', '30D'], ['90D', '90D'], ['ALL', '全部']];
    const copyAum = +de.copyAum, copyRoi = copyAum > 0 ? +de.copierPnl / copyAum * 100 : 0;
    const base = de.netTransfer;
    main.innerHTML = `
      <div class="page-title">總覽 <span class="xbadge bitunix">Bitunix</span></div>
      <div class="page-sub">${esc(de.nickname)}${de.briefInfo ? `「${esc(de.briefInfo)}」` : ''} · 帶單 ${de.tradeDays} 天（${esc((DAILY[0] ? DAILY[0].date : '').toString().replace(/(\d{4})(\d\d)(\d\d)/, '$1/$2/$3'))} 起，日界線 UTC+0）</div>
      <div class="src-note">${SRC}</div>
      <div class="notice">ℹ️ <b>資料口徑說明：</b>這位是 Bitunix 帶單員。Bitunix 未登入只公開「績效統計與每日累計序列」，<b>不公開持倉、平倉明細、成交與轉帳明細</b>（見下方「資料可得性」）。因此本頁沒有平倉勝率／盈虧比／持有時間／槓桿等逐筆統計，也不能把「看不到持倉」當成空倉：帳戶目前未實現盈虧 ${sMoney(de.unPnl)} ≠ 0，代表其實有持倉。</div>
      ${guideBadge()}
      <div class="grid kpis">
        ${RN.map(([k, l]) => kpi(`${l} ROI`, pct(pf[k].roi), `盈虧 ${sMoney(pf[k].pnl)} · 勝率 ${num(pf[k].winRate, 1)}%（${pf[k].winOrders}勝/${pf[k].lossOrders}負）`, cls(pf[k].roi))).join('')}
        ${kpi('帶單保證金餘額（權益）', money(+de.marginBalance), `累計淨入金 ${money(base)} · 已實現 ${sMoney(de.realizedPnl)} · 未實現 ${sMoney(de.unPnl)}`)}
        ${kpi('今日盈虧', sMoney(de.todayPnl), 'Bitunix 欄位（UTC+0 當日）', cls(de.todayPnl))}
        ${kpi('跟單者累計盈虧', sMoney(+de.copierPnl), `跟單資金（AUM−權益）約 ${money(copyAum, 0)} → 約 ${num(copyRoi, 1)}%`, cls(+de.copierPnl))}
        ${kpi('跟單人數／AUM', `${de.currentCopyCount}/${de.maxCopyCount}`, `累計跟單 ${de.totalCopyCount} 人 · AUM ${money(+de.aumAmount, 0)}`)}
        ${kpi('收益分潤', num(de.profitSharingRate, 0) + '%', `最低跟單 ${money(de.minInvest, 0)}`)}
        ${kpi('官方 MDD', num(pf['7D'].mdd, 2) + '%', '各期間皆同，疑似只涵蓋近 7 天（詳見扛單檢查）', 'neg')}
      </div>
      <div class="warn" style="margin-top:14px">⚠️ <b>ROI 分母很小：</b>Bitunix 的 ROI＝累計盈虧 ÷ 累計淨入金。這位帶單帳戶累計淨入金只有 ${money(base)}（目前權益 ${money(+de.marginBalance, 0)}），所以 90D／全部 ROI ${pct(pf['90D'].roi, 0)} 看起來很大，但實際金額僅 ${sMoney(pf['ALL'].pnl, 0)}；跟單者 ${de.currentCopyCount} 人合計賺 ${sMoney(+de.copierPnl, 0)}。</div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">累計盈虧（含未實現，自帶單起）</span></div><div class="chart-box"><canvas id="cCum"></canvas></div><div class="note">Bitunix 每日累計盈虧，日界線 UTC+0。</div></div>
        <div class="card"><div class="card-h"><span class="card-t">權益曲線（推算 = 累計淨入金 + 累計盈虧）</span></div><div class="chart-box"><canvas id="cEq"></canvas></div><div class="note">日終值推算；看不到日內波動。</div></div>
      </div>
      <div class="card" style="margin-top:14px"><div class="card-h"><span class="card-t">每日盈虧（USDT，近 60 天）</span></div><div class="chart-box"><canvas id="cDay"></canvas></div></div>
      ${behaviorHtml()}
      ${flowsHtml()}
      ${assetPrefHtml()}
      ${availabilityHtml()}
      ${reviewHtml()}
      <div class="note" style="margin:16px 0">歷史績效不代表未來報酬；以上為公開資料整理與推算（標「推算」者非 Bitunix 直接提供），不構成投資建議。</div>`;
    const ts = DAILY.map(r => Date.UTC(+String(r.date).slice(0, 4), +String(r.date).slice(4, 6) - 1, +String(r.date).slice(6, 8)));
    mk('cCum', lineCfg(ts.map(fmtMD), DAILY.map(r => r.pl), BLUE, '累計盈虧'));
    mk('cEq', lineCfg(ts.map(fmtMD), DAILY.map(r => r.equity), GREEN, '權益（推算）'));
    const last = DAILY.slice(-60), lts = ts.slice(-60);
    mk('cDay', barCfg(lts.map(fmtMD), last.map(r => +r.dpl.toFixed(2))));
  }

  // ---------- simulator ----------
  const simState = { capital: 1000, share: +(de.profitSharingRate || 10), mult: 1, slip: 5, range: '30D' };
  const RNGN = { '7D': 7, '30D': 30, '90D': 90, 'ALL': 9999 };
  function twr(n) { // 最近 n 天的每日報酬（當日盈虧 ÷ 前一日權益，權益≈0 時當日報酬計 0）
    const rows = DAILY.slice(-(n + 1)), out = [];
    for (let i = 1; i < rows.length; i++) { const e0 = rows[i - 1].equity; out.push({ t: rows[i].date, r: e0 && e0 > 0.5 ? rows[i].dpl / e0 : 0 }); }
    return out;
  }
  function simulator() {
    const copyAum = +de.copyAum, copyRoi = copyAum > 0 ? +de.copierPnl / copyAum * 100 : 0;
    main.innerHTML = `
      <div class="page-title">跟單試算 <span class="xbadge bitunix">Bitunix</span></div>
      <div class="page-sub">以 Bitunix 公開的每日累計盈虧換算成<b>每日報酬率（當日盈虧 ÷ 前一日權益，推算）</b>複利，已扣收益分潤與滑點折扣。歷史績效不代表未來報酬。<b>注意：</b>帶單帳戶只有 ${money(+de.marginBalance, 0)}，跟單者實際累計盈虧僅約為跟單資金的 ${num(copyRoi, 1)}%；用 ${money(1000, 0)} 去等比例跟這麼小的帳戶，最小下單量、滑點與成交價差都會讓結果遠不如試算，請把試算當成理論上限。</div>
      <div class="card"><div class="grid form">
        <div><label>投入本金 (USDT)</label><input type="number" id="iCap" min="0" step="100" value="${simState.capital}"></div>
        <div><label>收益分潤比例 (%)（Bitunix 實際 ${num(de.profitSharingRate, 0)}%）</label><input type="number" id="iShare" min="0" max="100" step="1" value="${simState.share}"></div>
        <div><label>跟單倍率 (x)</label><input type="number" id="iMult" min="0" step="0.1" value="${simState.mult}"></div>
        <div><label>滑點折扣估算 (%)</label><input type="number" id="iSlip" min="0" max="100" step="1" value="${simState.slip}"></div>
      </div></div>
      <div class="section-title">預估淨收益</div>
      <div class="grid kpis" id="simCards"></div>
      <div class="warn" id="simWarn"></div>
      <div class="section-title">模擬資金曲線</div>
      <div class="card"><div class="card-h"><span class="card-t" id="simTitle"></span><span class="seg" id="segSim"><button data-v="7D">7D</button><button data-v="30D">30D</button><button data-v="90D">90D</button><button data-v="ALL">全部</button></span></div>
        <div class="chart-box"><canvas id="cSim"></canvas></div>
        <div class="note">曲線以每日報酬複利 × 本金 × 跟單倍率換算，獲利部分再扣滑點折扣與分潤（簡化估算，實際分潤依 Bitunix 結算週期計算）。「全部」包含 9/18 權益歸零那一天的 −100%（之後從 0 起算會被略過），僅供參考。</div></div>`;
    const sim = mk('cSim', { type: 'line', data: { labels: [], datasets: [
      { label: '模擬淨值 (USDT)', data: [], borderColor: BLUE, backgroundColor: 'rgba(26,86,219,.08)', fill: true, tension: .25, pointRadius: 0, borderWidth: 2 },
      { label: '投入本金', data: [], borderColor: '#9ca3af', borderDash: [5, 5], pointRadius: 0, borderWidth: 1 }] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}：${money(c.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });
    const netGain = g => g > 0 ? g * (1 - simState.slip / 100) * (1 - simState.share / 100) : Math.max(-simState.capital, g * (1 + simState.slip / 100)); // 虧損最多賠光本金
    const path = (n, base) => { let v = base; return twr(n).map(x => { v *= 1 + x.r; return { t: x.t, v }; }); };
    const calc = () => {
      simState.capital = Math.max(0, +document.getElementById('iCap').value || 0);
      simState.share = Math.min(100, Math.max(0, +document.getElementById('iShare').value || 0));
      simState.mult = Math.max(0, +document.getElementById('iMult').value || 0);
      simState.slip = Math.min(100, Math.max(0, +document.getElementById('iSlip').value || 0));
      const base = simState.capital * simState.mult;
      let cards = '';
      [['7D', '7D'], ['30D', '30D'], ['90D', '90D'], ['ALL', '全部']].forEach(([k, l]) => {
        const p = path(RNGN[k], base), end = p.length ? p[p.length - 1].v : base, n = netGain(end - base);
        cards += kpi(`近 ${l} 績效換算淨收益`, sMoney(n), `每日報酬複利 ${pct(base ? (end / base - 1) * 100 : 0, 0)} → 淨報酬 ${pct(simState.capital ? n / simState.capital * 100 : 0, 0)}`, cls(n));
      });
      const m = (B.mddEquity || {}), mdd = Math.max((m['30D'] || {}).mddPct || 0, (m['7D'] || {}).mddPct || 0), ddAmt = base * mdd / 100;
      cards += kpi('近 30 天最大回撤金額（推算）', '-' + money(ddAmt), `權益回撤 ${num(mdd)}% × 本金 × ${simState.mult}x（全期間含 9 月歸零 ${num((m.ALL || {}).mddPct || 0, 0)}%）`, 'neg');
      cards += kpi('建議總止損參考', money(ddAmt * 1.25, 0) + ' ~ ' + money(ddAmt * 1.5, 0), '約為近 30 天推算回撤的 1.25～1.5 倍；全期間曾歸零，若不設止損可能全損');
      document.getElementById('simCards').innerHTML = cards;
      document.getElementById('simWarn').innerHTML = `⚠️ ${esc(de.nickname)}曾在 ${esc((B.wipeout || {}).date || '—')} 權益推算歸零（−100%）；近 30 天推算最大回撤 ${num(mdd)}%：以 ${money(simState.capital, 0)} × ${simState.mult}x 計算，中途可能浮虧約 <b>${money(ddAmt, 0)}</b>。官方 MDD ${num(pf['7D'].mdd, 2)}% 不涵蓋這些，請勿單看。`;
      const p = path(RNGN[simState.range], base), cap = simState.capital;
      sim.data.labels = p.map(x => fmtMD(Date.UTC(+String(x.t).slice(0, 4), +String(x.t).slice(4, 6) - 1, +String(x.t).slice(6, 8))));
      sim.data.datasets[0].data = p.map(x => +Math.max(0, cap + netGain(x.v - base)).toFixed(2));
      sim.data.datasets[1].data = p.map(() => cap);
      sim.update();
      document.getElementById('simTitle').textContent = `模擬淨值曲線（${simState.range === 'ALL' ? '全部' : simState.range} · 本金 ${money(cap, 0)}）`;
      document.querySelectorAll('#segSim button').forEach(b => b.classList.toggle('on', b.dataset.v === simState.range));
    };
    main.querySelectorAll('input,select').forEach(el => el.addEventListener('input', calc));
    document.getElementById('segSim').onclick = e => { const b = e.target.closest('button'); if (b) { simState.range = b.dataset.v; calc(); } };
    calc();
  }

  // ---------- monthly ----------
  function monthly(key) {
    const M = MON.find(m => m.month === key);
    if (!M) { main.innerHTML = `<div class="page-title">${key.slice(0, 4)} 年 ${+key.slice(5)} 月 報告</div><div class="card" style="margin-top:14px">本月沒有資料。</div>`; return; }
    const row = (k, v, c = '') => `<div class="st-row"><span>${k}</span><b class="${c}">${v}</b></div>`;
    const rp = r1(M.retPct), cum = [];
    let acc = 0; M.daily.forEach(([d, v]) => { acc += v; cum.push(+acc.toFixed(2)); });
    main.innerHTML = `
      <div class="page-title">${key.slice(0, 4)} 年 ${+key.slice(5)} 月 報告 <span class="xbadge bitunix">Bitunix</span></div>
      <div class="page-sub">月份以 UTC+0 日界線歸屬 · 盈虧＝每日累計盈虧（含未實現）月底差額 · 報酬率 % ＝ 盈虧 ÷（月初權益 ${money(M.startEquity)} + 當月新增淨入金 ${money(M.deposits)}），<b>推算</b></div>
      <div class="notice">ℹ️ Bitunix 未登入不提供平倉明細，因此本月報告沒有勝率、盈虧比、持有時間、多空與幣種明細；下面是「每日」層級的統計（賺錢日／虧錢日）。</div>
      <div class="grid kpis7">
        <div class="card kpi-primary"><div class="kpi-label">淨利潤（報酬率・推算）</div><div class="kpi-val">${pct(rp, 1)}</div><div class="kpi-usd">${sMoney(M.pnl)}</div><div class="kpi-foot">基數 ${money(M.margin)}</div></div>
        ${kpi('賺錢日／虧錢日', `<span class="pos">${M.winDays}</span> / <span class="neg">${M.lossDays}</span>`, `共 ${M.count} 天`)}
        ${kpi('單日最佳', sMoney(M.bestDay[1]), esc(M.bestDay[0]), 'pos')}
        ${kpi('單日最差', sMoney(M.worstDay[1]), esc(M.worstDay[0]), 'neg')}
        ${kpi('月初權益（推算）', money(M.startEquity), '前月底 淨入金＋累計盈虧')}
        ${kpi('當月淨入金', sMoney(M.deposits), M.deposits ? '入金（推算自每日 ROI 分母）' : '當月沒有資金進出')}
      </div>
      <div class="grid mid2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">每日盈虧</span></div><div class="chart-box"><canvas id="cMDay"></canvas></div></div>
        <div class="card"><div class="card-h"><span class="card-t">本月累計盈虧</span></div><div class="chart-box"><canvas id="cMCum"></canvas></div>
          ${row('月盈虧', sMoney(M.pnl), cls(M.pnl))}${row('報酬率（推算）', pct(rp, 1), cls(rp))}${row('賺錢日平均', M.winDays ? sMoney(M.daily.filter(x => x[1] > 0.005).reduce((a, x) => a + x[1], 0) / M.winDays) : '—', 'pos')}${row('虧錢日平均', M.lossDays ? sMoney(M.daily.filter(x => x[1] < -0.005).reduce((a, x) => a + x[1], 0) / M.lossDays) : '—', M.lossDays ? 'neg' : '')}</div>
      </div>
      <div class="note" style="margin:14px 0">不構成投資建議。</div>`;
    mk('cMDay', barCfg(M.daily.map(x => x[0].slice(5)), M.daily.map(x => +x[1].toFixed(2))));
    mk('cMCum', lineCfg(M.daily.map(x => x[0].slice(5)), cum, BLUE, '本月累計'));
  }

  function route(keepScroll) {
    const r = (location.hash || '#overview').slice(1);
    killCharts();
    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.route === r || (r === '' && n.dataset.route === 'overview')));
    if (r === 'sim') simulator();
    else if (r.startsWith('m-')) monthly(r.slice(2));
    else { overview(); document.querySelector('.nav-item[data-route="overview"]').classList.add('active'); }
    if (keepScroll !== true) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => route());
  route();
})();
