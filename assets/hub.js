(function () {
  'use strict';
  const H = window.HUB_DATA || { traders: [] };
  const T = H.traders || [];
  const main = document.getElementById('main');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (v, dp = 2) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const pct = (v, dp = 2) => v == null || v === '' ? '—' : (v > 0 ? '+' : '') + num(v, dp) + '%';
  const sMoney = (v, dp = 0) => (v > 0 ? '+' : v < 0 ? '-' : '') + '$' + num(Math.abs(v || 0), dp);
  const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const av = t => t.avatarUrl ? `<img src="${esc(t.avatarUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="av"></span>';
  const P = (t, r, k) => ((t.perf || {})[r] || {})[k];
  const XB = (t, short) => t.exchange === 'bitunix' ? `<span class="xbadge bitunix sm" title="Bitunix 帶單員">${short ? 'BX' : 'Bitunix'}</span>` : '';
  const posTxt = t => t.exchange === 'bitunix' ? '🔒 未登入看不到持倉（Bitunix）' : t.positionShow !== false ? '持倉公開' : t.inferredState === 'open' ? `🧮 推算持倉 ${t.inferredCount} 筆` : t.inferredState === 'flat_proven' ? '🧮 推算無持倉' : t.inferredState === 'none_detected' ? '🧮 未偵測到持倉' : '🔒 隱藏・無法推算';

  // ---- which trader? ?t=slug (preferred) or #slug ----
  const qs = new URLSearchParams(location.search);
  let slug = qs.get('t');
  const h = decodeURIComponent((location.hash || '').slice(1));
  if (!slug && h && T.some(t => t.slug === h)) { slug = h; history.replaceState(null, '', `?t=${encodeURIComponent(h)}`); }
  const page = qs.get('page');
  const cur = T.find(t => t.slug === slug) || null;
  if (slug && !cur) slug = null;
  const href = s => s ? `?t=${encodeURIComponent(s)}` : './';
  const GUIDE_HREF = '?page=guide';

  // ---- trader switcher: sidebar list (desktop) + top dropdown (mobile) ----
  const OURS = T.filter(t => t.group !== 'top20'), TOP = T.filter(t => t.group === 'top20').sort((a, b) => (a.rank || 99) - (b.rank || 99));
  const capAt = (TOP[0] || {}).listCapturedAt || '';
  const navItem = t => { const r = P(t, '30D', 'roi'); return `<a class="trader-item ${cur && cur.slug === t.slug ? 'active' : ''}" href="${href(t.slug)}" title="${esc(t.name)} · 30D ROI ${pct(r)}">${t.group === 'top20' ? `<span class="rk">#${t.rank}</span>` : ''}${av(t)}<span class="tn">${esc(t.name)}</span>${XB(t, true)}${r == null ? '' : `<span class="nb ${cls(r)}">${r > 0 ? '+' : ''}${num(r, 0)}%</span>`}</a>`; };
  document.getElementById('traderNav').innerHTML =
    `<a class="trader-item guide-link ${page === 'guide' ? 'active' : ''}" href="${GUIDE_HREF}"><span class="av" style="display:inline-flex;align-items:center;justify-content:center;font-size:12px">🧭</span><span class="tn">避坑指南：辨識扛單</span><span class="nb neg">NEW</span></a>` +
    `<a class="trader-item ${cur || page === 'guide' ? '' : 'active'}" href="./"><span class="av" style="display:inline-flex;align-items:center;justify-content:center;font-size:12px">🏠</span><span class="tn">全部帶單員總覽</span></a>` +
    `<span class="sidebar-group-label">我們追蹤的帶單員（${OURS.length}）</span>` + OURS.map(navItem).join('') +
    (TOP.length ? `<span class="sidebar-group-label">幣安推薦榜精選（跟單者盈虧為正）（${TOP.length}）</span>` + TOP.map(navItem).join('') : '') +
    `<div class="sidebar-sep"></div>`;
  const sel = document.getElementById('tSel');
  const opt = t => `<option value="${esc(t.slug)}" ${cur && cur.slug === t.slug ? 'selected' : ''}>${t.group === 'top20' ? `#${t.rank} ` : ''}${esc(t.name)}（30D ${pct(P(t, '30D', 'roi'), 0)}）</option>`;
  sel.innerHTML = `<option value="">🏠 全部帶單員總覽</option><option value="__guide" ${page === 'guide' ? 'selected' : ''}>🧭 避坑指南：辨識扛單</option><optgroup label="我們追蹤的帶單員">${OURS.map(opt).join('')}</optgroup>` + (TOP.length ? `<optgroup label="幣安推薦榜精選（跟單者盈虧為正）">${TOP.map(opt).join('')}</optgroup>` : '');
  sel.onchange = () => { location.href = sel.value === '__guide' ? GUIDE_HREF : href(sel.value); };

  if (page === 'guide') {
    document.title = '避坑指南：如何辨識帶單員扛單 · 跟單總站';
    document.getElementById('hTitle').textContent = '避坑指南：如何辨識帶單員扛單';
    document.getElementById('hSub').textContent = '只用交易所公開資料 · 跟單總站';
    document.getElementById('rangeBadge').style.display = 'none';
    document.getElementById('updatedPill').innerHTML = `<span class="dot"></span><span class="lbl">資料：</span>${esc(H.generatedAtText || '—')} (UTC+8)`;
    const sb = document.getElementById('sidebar'), bd = document.getElementById('backdrop');
    document.getElementById('menuBtn').onclick = () => { sb.classList.toggle('open'); bd.classList.toggle('show'); };
    bd.onclick = () => { sb.classList.remove('open'); bd.classList.remove('show'); };
    main.innerHTML = '<div class="card">載入中…</div>';
    const ld = (src, cb) => { const sc = document.createElement('script'); sc.src = src; sc.onload = cb; sc.onerror = () => { main.innerHTML = `<div class="card">資料載入失敗（${esc(src)}）。</div>`; }; document.body.appendChild(sc); };
    fetch('guide/verdicts.json?v=' + (H.generatedAt || '')).then(r => r.ok ? r.json() : { traders: {} }).catch(() => ({ traders: {} })).then(v => { window.GUIDE_VERDICTS = v; ld('data/guide.js?v=' + (H.generatedAt || ''), () => ld('assets/guide.js?v=' + (H.generatedAt || ''), () => {})); });
    return;
  }

  if (cur) {
    document.title = `${cur.name} 交易績效報告 · 跟單總站`;
    document.getElementById('hTitle').textContent = `${cur.name} 交易績效報告`;
    document.getElementById('hSub').textContent = cur.exchange === 'bitunix' ? 'Bitunix 合約跟單 · 公開帶單 · 跟單總站' : `Binance Copy Trading · ${cur.portfolioType === 'SIGNAL' ? '訊號帶單' : cur.portfolioType === 'PRIVATE' ? '私域帶單' : '公開帶單'} · 跟單總站`;
    const bn = document.getElementById('bnBtn');
    if (cur.exchange === 'bitunix') { bn.href = `https://www.bitunix.com/zh-tw/copy-trading/profile/${cur.pid}`; bn.textContent = 'Bitunix 帶單頁 ↗'; } else { bn.href = `https://www.binance.com/zh-TC/copy-trading/lead-details/${cur.pid}`; }
    bn.style.display = '';
    document.getElementById('traderPages').style.display = '';
    main.innerHTML = '<div class="card">載入中…</div>';
    const load = (src, cb) => { const s = document.createElement('script'); s.src = src; s.onload = cb; s.onerror = () => { main.innerHTML = `<div class="card">資料載入失敗（${esc(src)}），請稍後再試。</div>`; }; document.body.appendChild(s); };
    const go = () => load(`data/${encodeURIComponent(cur.slug)}/data.js?v=${cur.generatedAt || H.generatedAt || ''}`, () => load((cur.exchange === 'bitunix' ? 'assets/bitunix.js?v=' : 'assets/app.js?v=') + (H.generatedAt || ''), () => {}));
    // 評價：reviews/<slug>.md（沒有檔案就不顯示）
    const guideP = Promise.all([fetch('guide/verdicts.json?v=' + (H.generatedAt || '')).then(r => r.ok ? r.json() : null).catch(() => null), fetch('data/guide.json?v=' + (H.generatedAt || '')).then(r => r.ok ? r.json() : null).catch(() => null)]).then(([v, g]) => { const vt = v && v.traders && v.traders[cur.slug], gt = g && g.traders && g.traders[cur.slug]; window.TRADER_GUIDE = { verdict: vt || null, level: vt ? vt.level : null, flags: gt && gt.flags ? gt.flags.length : 0 }; }); const flowsP = fetch(`data/${encodeURIComponent(cur.slug)}/flows.json?v=` + (H.generatedAt || '')).then(r => r.ok ? r.json() : null).catch(() => null).then(f => { window.TRADER_FLOWS = f; });
    fetch(`reviews/${encodeURIComponent(cur.slug)}.md?v=${H.generatedAt || ''}`).then(r => r.ok ? r.text() : null).catch(() => null).then(t => { window.TRADER_REVIEW = t; Promise.all([guideP, flowsP]).then(go); });
    return;
  }

  // ---- hub overview ----
  const sidebar = document.getElementById('sidebar'), backdrop = document.getElementById('backdrop');
  document.getElementById('menuBtn').onclick = () => { sidebar.classList.toggle('open'); backdrop.classList.toggle('show'); };
  backdrop.onclick = () => { sidebar.classList.remove('open'); backdrop.classList.remove('show'); };
  document.getElementById('updatedPill').innerHTML = `<span class="dot"></span><span class="lbl">最後更新：</span>${esc(H.generatedAtText || '—')} (UTC+8)`;
  document.getElementById('rangeBadge').textContent = `共 ${T.length} 位帶單員`;
  const failed = T.filter(t => !t.ok);
  const card = t => `<a class="card tcard" href="${href(t.slug)}">
      <div class="tcard-h">${av(t)}<div style="min-width:0"><div class="tcard-n">${esc(t.name)}${XB(t)}</div><div class="tcard-s">${t.portfolioType === 'SIGNAL' ? '訊號帶單' : '公開帶單'} · 分潤 ${num(t.profitSharingRate, 0)}% · 跟單 ${t.currentCopyCount ?? '—'}/${t.maxCopyCount ?? '—'}</div></div></div>
      <div class="tcard-g">
        <div><div class="l">30D ROI</div><div class="v ${cls(P(t, '30D', 'roi'))}">${pct(P(t, '30D', 'roi'), 1)}</div></div>
        <div><div class="l">90D ROI</div><div class="v ${cls(P(t, '90D', 'roi'))}">${pct(P(t, '90D', 'roi'), 1)}</div></div>
        <div><div class="l">90D MDD</div><div class="v neg">${P(t, '90D', 'mdd') == null ? '—' : num(P(t, '90D', 'mdd'), 1) + '%'}</div></div>
        <div><div class="l">${t.exchange === 'bitunix' ? '官方勝率' : '平倉勝率'}</div><div class="v">${t.winRate == null ? '—' : num(t.winRate, 1) + '%'}</div></div>
        <div><div class="l">${t.exchange === 'bitunix' ? '累計盈虧(官方)' : '平倉盈虧'}</div><div class="v ${cls(t.pnl)}">${t.pnl == null ? '—' : sMoney(t.pnl)}</div></div>
        <div><div class="l">${t.exchange === 'bitunix' ? '盈+虧筆數' : '平倉筆數'}</div><div class="v">${t.trades ?? '—'}</div></div>
      </div>
      <div class="tcard-f">${t.group === 'top20' ? `<span class="chip rkc">🏅 推薦榜 #${t.rank}</span>` : ''}${t.copierPnlFlag ? `<span class="chip err">⚠️ 跟單者盈虧已轉為負</span>` : ''}<span class="chip">${posTxt(t)}</span>${(t.coinTop || []).length ? `<span class="chip">偏好 ${t.coinTop.map(c => esc(c[0] === 'OTHER' ? '其他' : c[0]) + ' ' + num(c[1], 0) + '%').join('・')}</span>` : ''}${t.closeLeadCount ? `<span class="chip warn">已關閉專案 ${t.closeLeadCount} 次</span>` : ''}${(t.privates || []).length ? `<span class="chip">私域專案 ${t.privates.length}</span>` : ''}${t.ok ? '' : '<span class="chip err">本次更新失敗，顯示上次資料</span>'}</div>
    </a>`;
  const COLS = [
    ['帶單員', t => t.name, t => `<a href="${href(t.slug)}">${esc(t.name)}</a>${XB(t)}`],
    ['分組', t => t.group === 'top20' ? t.rank : 0, t => t.group === 'top20' ? `精選 #${t.rank}` : '追蹤'],
    ['30D ROI', t => P(t, '30D', 'roi'), t => `<span class="${cls(P(t, '30D', 'roi'))}">${pct(P(t, '30D', 'roi'))}</span>`],
    ['90D ROI', t => P(t, '90D', 'roi'), t => `<span class="${cls(P(t, '90D', 'roi'))}">${pct(P(t, '90D', 'roi'))}</span>`],
    ['180D ROI', t => P(t, '180D', 'roi'), t => `<span class="${cls(P(t, '180D', 'roi'))}">${pct(P(t, '180D', 'roi'))}</span>`],
    ['365D ROI', t => P(t, '365D', 'roi'), t => `<span class="${cls(P(t, '365D', 'roi'))}">${pct(P(t, '365D', 'roi'))}</span>`],
    ['30D MDD', t => P(t, '30D', 'mdd'), t => `<span class="neg">${P(t, '30D', 'mdd') == null ? '—' : num(P(t, '30D', 'mdd')) + '%'}</span>`],
    ['90D MDD', t => P(t, '90D', 'mdd'), t => `<span class="neg">${P(t, '90D', 'mdd') == null ? '—' : num(P(t, '90D', 'mdd')) + '%'}</span>`],
    ['平倉勝率', t => t.winRate, t => t.winRate == null ? '—' : num(t.winRate, 1) + '%'],
    ['平倉盈虧', t => t.pnl, t => `<span class="${cls(t.pnl)}">${t.pnl == null ? '—' : sMoney(t.pnl)}</span>`],
    ['筆數', t => t.trades, t => t.trades ?? '—'],
    ['跟單者盈虧', t => +t.copierPnl, t => `<span class="${cls(+t.copierPnl)}">${t.copierPnl == null ? '—' : sMoney(+t.copierPnl)}</span>`],
    ['跟單人數', t => t.currentCopyCount, t => `${t.currentCopyCount ?? '—'} / ${t.maxCopyCount ?? '—'}`],
    ['分潤', t => +t.profitSharingRate, t => num(t.profitSharingRate, 0) + '%'],
    ['AUM', t => +t.aumAmount, t => '$' + num(t.aumAmount, 0)],
    ['關閉專案', t => t.closeLeadCount, t => t.closeLeadCount ?? '—'],
    ['持倉', t => t.positionShow ? 1 : 0, t => posTxt(t)],
  ];
  let sortI = 2, sortDir = -1;
  function table() {
    const rows = T.slice().sort((a, b) => { const x = COLS[sortI][1](a), y = COLS[sortI][1](b); if (x == null) return 1; if (y == null) return -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sortDir; });
    document.getElementById('hubTbl').innerHTML = `<thead><tr>${COLS.map((c, i) => `<th class="sortable ${i ? 'r' : ''}" data-i="${i}">${c[0]}${i === sortI ? (sortDir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>${rows.map(t => `<tr>${COLS.map((c, i) => `<td class="${i ? 'r' : ''}">${c[2](t)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  }
  main.innerHTML = `
    <div class="page-title">全部帶單員總覽</div>
    <div class="page-sub">共 ${T.length} 位帶單員 · 資料來源：幣安與 Bitunix 公開帶單頁面（帶單員旁有交易所標示），每 2 小時更新 · ROI / MDD 為各交易所官方數據，勝率與盈虧為本站永久歸檔的平倉明細（含歷史專案）· 點任一位進入完整報告</div>
    ${failed.length ? `<div class="warn" style="margin:0 0 14px">⚠️ 本次更新失敗：${failed.map(t => esc(t.name)).join('、')}（顯示上次成功的資料）</div>` : ''}
    <a class="guide-banner" href="${GUIDE_HREF}"><span class="gb-i">🧭</span><span class="gb-t"><b>避坑指南：如何辨識帶單員「扛單」</b><br><span>虧損單不砍、長期扛著，會讓勝率與績效被美化。教你用公開資料看出來，並附 Sky 案例與全部帶單員的逐一檢查。</span></span><span class="gb-go">查看 →</span></a>
    <div class="section-title">我們追蹤的帶單員（${OURS.length}）</div>
    <div class="tcards">${OURS.map(card).join('')}</div>
    ${TOP.length ? `<div class="section-title">幣安推薦榜精選（跟單者盈虧為正）（${TOP.length}）</div>
    <div class="note" style="margin:-4px 0 12px">來源：幣安合約跟單網頁預設「推薦」分頁（portfolioType=RECOMMENDED，依 30 天盈虧由高到低），${esc(capAt)} (UTC+8) 抓取。2026-12-05 11:40（UTC+8）起只保留跟單者累計盈虧（copierPnl，全部期間）為正或為 0 的帶單員，篩選以當日 09:18–09:29 的公開資料為準；為負者已剔除，不再自動補位。同日稍後依 Tim 要求再刪除「one more a」（當時帶單僅 2 天、跟單者累計約 +116U）與「1001u致富」（當時帶單僅數天、跟單者累計盈虧為 0）。之後若現有精選帶單員的跟單者盈虧轉為負，會在卡片上標示，不會自動刪除。名次為抓取當下。</div>
    <div class="tcards">${TOP.map(card).join('')}</div>` : ''}
    <div class="section-title">績效對照表</div>
    <div class="card"><div class="tbl-wrap"><table class="hubcmp" id="hubTbl"></table></div>
    <div class="note">點欄位標題可排序。<b>Bitunix 帶單員</b>的「平倉勝率／平倉盈虧／筆數」為 Bitunix 官方「全部」期間的勝率、累計盈虧（含未實現）與盈＋虧筆數，不是本站歸檔的平倉明細（Bitunix 未登入不提供）；180D／365D／關閉專案次數 Bitunix 沒有，顯示「—」。平倉勝率／盈虧 = 本站歸檔的全部平倉紀錄（含 <code>history: true</code> 歷史專案、部分平倉的已實現部分）。歷史績效不代表未來報酬，不構成投資建議。</div></div>`;
  // 近 7 天有注資／出金（或殘差偵測旗標）的帶單員加徽章（資料：data/flows.json）
  fetch('data/flows.json?v=' + (H.generatedAt || '')).then(r => r.ok ? r.json() : null).catch(() => null).then(F => {
    if (!F || !F.traders) return;
    document.querySelectorAll('.tcard').forEach(a => {
      const sl = decodeURIComponent((a.getAttribute('href') || '').split('t=')[1] || ''), f = F.traders[sl];
      if (!f || !(f.recent || f.recentFlags)) return;
      const up = f.topUp || f.net7 < 0;
      const txt = f.last && f.recent ? `${f.last.kind === 'deposit' ? '💰 近7天注資' : '💸 近7天出金'}${f.dep7 && f.wd7 ? '／進出' : ''} ${Math.round(f.last.amount).toLocaleString('en-US')}U${f.topUp ? ' ⚠' : ''}` : '⚠ 疑似資金進出';
      const n = a.querySelector('.tcard-n'); if (n) n.insertAdjacentHTML('beforeend', `<span class="fbadge ${up ? 'up' : ''}" title="公開轉帳紀錄／殘差偵測；詳見該帶單員頁面「資金進出」">${txt}</span>`);
    });
  });
  table();
  document.getElementById('hubTbl').addEventListener('click', e => { const th = e.target.closest('th[data-i]'); if (!th) return; const i = +th.dataset.i; if (i === sortI) sortDir = -sortDir; else { sortI = i; sortDir = i === 0 ? 1 : -1; } table(); });
})();
