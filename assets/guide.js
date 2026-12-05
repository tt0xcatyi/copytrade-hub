(function () {
  'use strict';
  const G = window.GUIDE_DATA, V = window.GUIDE_VERDICTS || { traders: {}, levels: {} };
  const main = document.getElementById('main');
  if (!G) { main.innerHTML = '<div class="card">資料載入失敗，請稍後再試。</div>'; return; }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (v, dp = 0) => v == null ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const sm = (v, dp = 0) => v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), dp) + 'U';
  const cls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : '';
  const dd = ms => { const d = new Date(ms + 8 * 3600e3); return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`; };
  const days = v => v == null ? '—' : (v >= 1 ? num(v, 1) + ' 天' : num(v * 24, 0) + ' 小時');
  const side = s => s === 'Long' ? '多' : '空';
  const T = G.traders, order = G.order || Object.keys(T);
  const verdict = slug => V.traders[slug] || null;
  const LV = { high: 'lv-high', mid: 'lv-mid', low: 'lv-low', na: 'lv-na' };
  const badge = slug => { const v = verdict(slug); return v ? `<span class="vd ${LV[v.level] || 'lv-na'}">${esc(v.verdict.split('（')[0])}</span>` : '<span class="vd lv-na">尚未人工判定</span>'; };

  const posTable = (rows, cols) => `<div class="tbl-wrap"><table class="gt"><thead><tr>${cols.map(c => `<th class="${c[2] || ''}">${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td class="${c[2] || ''}">${c[1](r)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted">無</td></tr>`}</tbody></table></div>`;
  const COL_LOSS = [['幣種', r => `<b>${esc(r.symbol)}</b>`], ['方向', r => `<span class="tag ${r.side === 'Long' ? 'long' : 'short'}">${side(r.side)}</span>`], ['槓桿', r => (r.lev || '—') + 'x'], ['開倉', r => dd(r.opened)], ['平倉', r => dd(r.closed)], ['持有', r => days(r.holdDays), 'r'], ['盈虧', r => `<span class="${cls(r.pnl)}">${sm(r.pnl)}</span>`, 'r']];
  const COL_OPEN = [['幣種', r => `<b>${esc(r.symbol)}</b>`], ['方向', r => `<span class="tag ${r.side === 'Long' ? 'long' : 'short'}">${side(r.side)}</span>`], ['槓桿', r => (r.lev || '—') + 'x'], ['已持有', r => days(r.ageDays), 'r'], ['開倉均價', r => num(r.entry, r.entry >= 100 ? 2 : 4), 'r'], ['標記價', r => r.mark ? num(r.mark, r.mark >= 100 ? 2 : 4) : '—', 'r'], ['推算浮盈虧', r => r.upnl == null ? '<span class="muted">數量未知</span>' : `<span class="${cls(r.upnl)}">${sm(r.upnl)}</span>`, 'r'], ['ROE', r => r.roe == null ? '—' : `<span class="${cls(r.roe)}">${num(r.roe, 1)}%</span>`, 'r'], ['信心', r => esc(r.conf || '—')]];
  const COL_PART = [['幣種', r => `<b>${esc(r.symbol)}</b>`], ['方向', r => `<span class="tag ${r.side === 'Long' ? 'long' : 'short'}">${side(r.side)}</span>`], ['槓桿', r => (r.lev || '—') + 'x'], ['開倉', r => dd(r.opened)], ['已持有', r => days(r.ageDays), 'r'], ['開倉均價', r => num(r.avgCost, r.avgCost >= 100 ? 2 : 4), 'r'], ['已減倉均價', r => num(r.avgClose, r.avgClose >= 100 ? 2 : 4), 'r'], ['最大持倉量', r => num(r.maxQty, 3), 'r'], ['已實現', r => `<span class="${cls(r.realized)}">${sm(r.realized)}</span>`, 'r']];

  function stats(o) {
    const c = o.closed, L = c.long, S = c.short, op = o.open, r = o.risk, w = o.winRates, lv = o.leverage;
    const chip = (k, v) => `<div class="gchip"><div class="l">${k}</div><div class="v">${v}</div></div>`;
    return `<div class="gchips">
      ${chip('已平倉（不含部分平倉）', `${c.n} 筆`)}
      ${chip('平均／中位持有', `${days(c.all.mean)} ／ ${days(c.all.median)}`)}
      ${chip('多單持有 平均／中位', `${L.n} 筆 · ${days(L.mean)} ／ ${days(L.median)}`)}
      ${chip('空單持有 平均／中位', `${S.n} 筆 · ${days(S.mean)} ／ ${days(S.median)}`)}
      ${chip('多單淨盈虧', `<span class="${cls(L.net)}">${sm(L.net)}</span>`)}
      ${chip('空單淨盈虧', `<span class="${cls(S.net)}">${sm(S.net)}</span>`)}
      ${chip('「部分平倉」仍持倉', `${o.partial.n} 筆${o.partial.over30d ? ` · ≥30 天 ${o.partial.over30d} 筆` : ''}`)}
      ${chip(op.source === 'real' ? '目前持倉浮動盈虧（公開）' : '目前持倉浮動盈虧（推算）', op.n ? (op.sized ? `<span class="${cls(op.upnl)}">${sm(op.upnl)}</span>${op.unsizedN ? `<span class="muted">（另 ${op.unsizedN} 筆數量未知）</span>` : ''}` : '數量未知') : (op.state === 'flat_proven' ? '推算無持倉' : '未偵測到持倉'))}
      ${chip('槓桿 範圍／中位數', `${lv.min ?? '—'}–${lv.max ?? '—'}x ／ ${lv.median ?? '—'}x`)}
      ${o.flows && o.flows.d120 ? chip('近 120 天 注資／出金（公開轉帳紀錄）', `+${num(o.flows.d120.dep, 0)}U（${o.flows.d120.depN} 次）／−${num(o.flows.d120.wd, 0)}U（${o.flows.d120.wdN} 次）`) : ''}
      ${chip('已關閉專案', `${o.projects.closeLeadCount ?? '—'} 次`)}
      ${chip('勝率：現存紀錄 vs 官方 180D', `${num(w.survivor, 1)}% vs ${w.official180 == null ? '—' : num(w.official180, 1) + '%'}`)}
      ${chip('官方 MDD 30D／90D／180D', `${num(r.mdd30, 1)}% ／ ${num(r.mdd90, 1)}% ／ ${num(r.mdd180, 1)}%`)}
      ${chip('帳戶權益 vs 推算持倉名目', `$${num(r.equity)}${op.notional ? ` ／ $${num(op.notional)}（${op.effLev ?? '—'}x）` : ''}`)}
    </div>`;
  }
  function details(o) {
    const op = o.open, parts = [];
    if (o.biggestLosses.length) parts.push(`<details><summary>最大虧損單與持有時間</summary>${posTable(o.biggestLosses, COL_LOSS)}</details>`);
    parts.push(`<details><summary>持有最久的已平倉單</summary>${posTable(o.longestHolds, COL_LOSS)}</details>`);
    if (op.positions.length) parts.push(`<details><summary>目前持倉（${op.source === 'real' ? '公開' : '推算'}）${op.floatLossN ? ` · 浮虧 ${op.floatLossN} 個` : ''}</summary>${posTable(op.positions, COL_OPEN)}</details>`);
    if (o.partial.rows.length) parts.push(`<details><summary>「部分平倉」＝仍持倉的倉位（${o.partial.n} 筆，依開倉時間）</summary>${posTable(o.partial.rows, COL_PART)}</details>`);
    const fl = o.fills;
    if (fl) parts.push(`<div class="note">成交紀錄（自 ${dd(fl.from)} 起，忽略 &lt;1U 的雜訊）：平倉成交 ${fl.n} 筆，獲利 ${fl.profit} 筆（${num(fl.profitShare, 1)}%）、虧損 ${fl.loss} 筆；加碼 ${fl.adds} 次，其中 ${fl.addsAgainst} 次在比現有均價更差（&gt;0.5%）的價位加碼。</div>`);
    return parts.join('');
  }
  const flagsHtml = o => o.flags.length ? `<ul class="gflags">${o.flags.map(f => `<li class="fl-${f.lv}">${f.lv === 2 ? '🔴' : f.lv === 1 ? '🟠' : '🟢'} ${esc(f.t)}</li>`).join('')}</ul>` : '<div class="note">沒有觸發任何自動訊號。</div>';
  // Bitunix 帶單員：未登入沒有持倉／成交／平倉明細，只能用每日累計盈虧推算；缺的項目明講，不顯示成 0
  function bitunixCard(slug, o) {
    const v = verdict(slug), b = o.behavior || {}, u = b.underwater, w = b.wipeout, m = b.mddEquity || {}, P = o.perf || {};
    const chip = (k, val) => `<div class="gchip"><div class="l">${k}</div><div class="v">${val}</div></div>`;
    const na = '<span class="muted">Bitunix 未提供</span>';
    return `<div class="card gcard" id="t-${esc(slug)}">
      <div class="gh"><div><div class="gn">${esc(o.name)} <span class="xbadge bitunix">Bitunix</span></div><div class="gs">${badge(slug)} <a href="?t=${esc(slug)}">查看完整績效頁 →</a></div></div></div>
      <div class="gverdict">${v ? `<b>判定：${esc(v.verdict)}</b><br>${esc(v.note)}` : '<b>尚未人工判定</b>：下方是依公開資料自動計算的訊號，供參考。'}</div>
      <div class="note" style="margin:8px 0">Bitunix 未登入看不到持倉、平倉明細、成交、槓桿與持有時間，所以「虧損單抱多久／攤平次數／多空對沖／槓桿」四項<b>無法檢查</b>；以下為每日累計盈虧推算的線索（日終值）。</div>
      <div class="gchips">
        ${chip('已平倉持有時間（虧損單 vs 獲利單）', na)}${chip('加碼／攤平次數', na)}${chip('對沖結構（多空同時）', na)}${chip('槓桿', na)}
        ${w ? chip('權益歸零（推算）', `<span class="neg">${esc(w.date)}</span>・累計 ${num(w.pl, 2)}U`) : ''}
        ${u ? chip('累計盈虧在水面下（最長一段）', `${u.days} 天・${esc(u.from.slice(5))}→${esc(u.to.slice(5))}・最深 ${num(u.worstPl, 2)}U（約淨入金 ${num(Math.abs(u.worstPctOfBase || 0), 0)}%）`) : ''}
        ${b.bestDay ? chip('單日最大獲利', `+${num(b.bestDay.pnl, 2)}U（${esc(b.bestDay.date.slice(5))}・佔累計盈虧 ${b.bestDayShareOfTotal == null ? '—' : num(b.bestDayShareOfTotal, 0)}%）`) : ''}
        ${chip('權益回撤（推算）ALL／30D／7D', ['ALL', '30D', '7D'].map(k => m[k] ? num(m[k].mddPct, 1) + '%' : '—').join(' ／ '))}
        ${chip('官方 MDD', P['7D'] ? num(P['7D'].mdd, 2) + '%（各期間皆同）' : '—')}
        ${chip('官方勝率（全部）', P.ALL ? `${num(P.ALL.winRate, 1)}%（${P.ALL.winOrders}勝/${P.ALL.lossOrders}負）` : '—')}
        ${chip('帳戶權益', '$' + num(o.equity, 2))}
        ${chip('目前未實現盈虧', `<span class="${cls(o.unPnl)}">${o.unPnl > 0 ? '+' : ''}${num(o.unPnl, 2)}U</span><span class="muted">（持倉內容看不到）</span>`)}
        ${o.flows && o.flows.d120 ? chip('近 120 天 注資／出金（推算自累計淨入金）', `+${num(o.flows.d120.dep, 2)}U（${o.flows.d120.depN} 次）／−${num(o.flows.d120.wd, 2)}U（${o.flows.d120.wdN} 次）`) : ''}
      </div>
      <div class="gsec">依據（自動計算）</div>${flagsHtml(o)}
    </div>`;
  }
  function traderCard(slug) {
    const o = T[slug]; if (!o || !o.ok) return `<div class="card" id="t-${esc(slug)}"><b>${esc(slug)}</b>：資料不足</div>`;
    if (o.exchange === 'bitunix') return bitunixCard(slug, o);
    const v = verdict(slug);
    return `<div class="card gcard" id="t-${esc(slug)}">
      <div class="gh"><div><div class="gn">${esc(o.name)}</div><div class="gs">${badge(slug)} <a href="?t=${esc(slug)}">查看完整績效頁 →</a></div></div></div>
      <div class="gverdict">${v ? `<b>判定：${esc(v.verdict)}</b><br>${esc(v.note)}` : '<b>尚未人工判定</b>：下方是依公開資料自動計算的訊號，供參考。'}</div>
      ${stats(o)}<div class="gsec">依據（自動計算）</div>${flagsHtml(o)}${details(o)}
    </div>`;
  }

  // ---------- B: Sky 案例 ----------
  function skyCase() {
    const o = T.sky; if (!o || !o.ok) return '';
    const c = o.closed, L = c.long, S = c.short, b = o.biggestLossVs, fil = o.longestHolds.find(x => x.side === 'Long') || o.longestHolds[0];
    const fl = o.open.positions.filter(p => p.side === 'Long' && p.upnl != null && p.upnl < 0 && p.ageDays >= 14);
    const shortsP = o.partial.rows.filter(p => p.side === 'Short');
    const btcS = o.open.positions.find(p => p.symbol === 'BTC' && p.side === 'Short'), btcP = shortsP.find(p => p.symbol === 'BTC');
    const btcL = o.open.positions.find(p => p.symbol === 'BTC' && p.side === 'Long'), btcLP = o.partial.rows.find(p => p.symbol === 'BTC' && p.side === 'Long');
    const hs = o.hedge;
    return `<div class="card gcard" id="sky">
      <div class="gh"><div><div class="gn">案例：${esc(o.name)}</div><div class="gs">${badge('sky')} <a href="?t=sky">查看完整績效頁 →</a> · 資料時間 ${esc(o.generatedAtText)}（UTC+8）</div></div></div>
      <div class="gverdict"><b>判定：${esc((verdict('sky') || {}).verdict || '')}</b><br>${esc((verdict('sky') || {}).note || '')}</div>
      <ol class="gcase">
        <li><b>持倉很久，但「多單」和「空單」是兩種故事。</b> 近約 4 個月視窗內完全平倉 ${c.n} 筆，平均持有 ${days(c.all.mean)}、中位數只有 ${days(c.all.median)}（平均被少數超長持有拉高）。
          多單 ${L.n} 筆：平均 ${days(L.mean)}、中位 ${days(L.median)}，淨盈虧 <span class="${cls(L.net)}">${sm(L.net)}</span>（獲利單 ${L.wins} 筆合計 ${sm(L.sumWins)}、虧損單 ${L.losses} 筆合計 ${sm(L.sumLosses)}）。
          空單 ${S.n} 筆：平均 ${days(S.mean)}、中位 ${days(S.median)}，${S.wins === S.n ? '全數獲利' : `${S.wins} 勝 ${S.losses} 負`}，淨盈虧 <span class="${cls(S.net)}">${sm(S.net)}</span>。${L.net < 0 && S.net > 0 ? '整體獲利幾乎全靠空單，多單合計是虧的。' : ''}</li>
        ${b ? `<li><b>一筆抱了很久才認賠的虧損多單。</b> ${esc(b.symbol)} ${b.lev}x 多單 ${dd(b.opened)}→${dd(b.closed)}，持有 ${days(b.holdDays)}，認賠 <span class="neg">${sm(b.pnl)}</span>；這筆虧損比同方向其他 ${b.sameSideN} 筆多單的獲利合計（${sm(b.sameSideOtherWins)}）還大，其他多單合計淨 ${sm(b.sameSideOtherNet)}。${fil && fil.pnl > 0 ? `相反地，持有最久的 ${esc(fil.symbol)} ${fil.lev}x 多單抱了 ${days(fil.holdDays)}，只賺 ${sm(fil.pnl)}（報酬 ${num(fil.retPct, 1)}%）——佔用資金三個月換來很少。` : ''}</li>` : ''}
        <li><b>目前仍留在場上的浮虧多單（推算）。</b> ${fl.length ? `開倉 ≥14 天且浮虧的多單：${fl.map(p => `${esc(p.symbol)} ${num(p.qty, p.qty >= 100 ? 0 : 3)} 顆 @ ${num(p.entry, p.entry >= 100 ? 0 : 3)}（已持有 ${days(p.ageDays)}，推算 <span class="neg">${sm(p.upnl)}</span>）`).join('；')}。` : '目前沒有。'}${btcLP ? ` 其中 BTC 多單最大持倉量 ${num(btcLP.maxQty, 3)}，幣安顯示僅減倉過一小部分（均價 ${num(btcLP.avgClose, 0)}），其餘仍在場上。` : ''} 這些是用成交紀錄重播＋公開標記價推算，非官方即時持倉。</li>
        <li><b>空單對沖與獲利了結在緩衝。</b> 較早開的空單多為「部分平倉」＝仍持倉（共 ${shortsP.length} 筆空單列、最久已 ${days(Math.max(0, ...shortsP.map(p => p.ageDays)))}），${btcP ? `例如 BTC 空單開倉均價 ${num(btcP.avgCost, 0)}，已實現 <span class="pos">${sm(btcP.realized)}</span>${btcS && btcS.roe != null ? `，剩餘部位依標記價推算約 ROE ${num(btcS.roe, 0)}%（數量未知，推算）` : ''}` : ''}。目前同幣種同時有多單與空單的有：${hs.symbols.length ? esc(hs.symbols.join('、')) : '無'}。空單的獲利可以抵掉多單的浮虧，面板上看起來就很平穩。</li>
        <li><b>槓桿低、回撤小，但不代表沒有浮虧。</b> 槓桿範圍 ${o.leverage.min}–${o.leverage.max}x（中位數 ${o.leverage.median}x），官方 30D 最大回撤只有 ${num(o.risk.mdd30, 1)}%；推算持倉名目約為權益的 ${o.open.effLev ?? '—'}x（僅計算數量已知的部位）。低槓桿讓這些浮虧不會被強平，是「慢性套牢」而不是「爆倉風險」。</li>
        ${o.fills ? `<li><b>平倉成交幾乎都在獲利時。</b> 成交紀錄中 ${o.fills.n} 筆有意義的平倉成交（≥1U）全部是${o.fills.loss === 0 ? '獲利' : `獲利 ${o.fills.profit} 筆、虧損 ${o.fills.loss} 筆`}，虧損的倉位沒有被砍，而是留著；這正是扛單的典型痕跡。</li>` : ''}
        ${o.flows && o.flows.d120 ? `<li><b>帶單本金的進出（公開轉帳紀錄）。</b> 近 120 天注資 ${o.flows.d120.depN} 次、合計 ${num(o.flows.d120.dep, 0)}U；出金 ${o.flows.d120.wdN} 次、合計 ${num(o.flows.d120.wd, 0)}U（淨 ${sm(o.flows.d120.net, 0)}）。${(o.flows.recent || [])[0] ? `最近一筆是 ${dd(o.flows.recent[0].t)} ${o.flows.recent[0].kind === 'withdraw' ? '出金' : '注資'} ${num(o.flows.recent[0].amount, 0)}U。` : ''}注資是否用於補保證金或攤平，公開資料無法確認，但反覆注資同時帳上有長期浮虧，是扛單的旁證。</li>` : ''}
        <li><b>跟單者要注意：</b>① 你的跟單帳戶一樣會持有這些多單浮虧，而且不會自動補保證金；② 跟單比例／規模不同時，空單對沖不一定能按同樣比例複製，你可能只吃到多單的浮虧；③ 剩餘空單的數量公開資料推不出來（信心「中」），無法確認對沖到底還剩多少；④ 官方 180D 勝率只有 ${num(o.winRates.official180, 1)}%，現存紀錄勝率 ${num(o.winRates.survivor, 1)}% 是被幣安 120 天保留期美化的。</li>
      </ol>
      <div class="gsec">依據（自動計算）</div>${stats(o)}${flagsHtml(o)}${details(o)}
    </div>`;
  }

  const METHOD = [
    ['長期「部分平倉」', '幣安的倉位歷史裡，狀態是 Partially Closed 的倉位代表「只減倉、尚未完全平掉」。開倉很久（例如 ≥30 天）還掛著，表示有一截倉位一直被留在場上。'],
    ['推算浮動盈虧', '隱藏倉位時，用公開成交紀錄重播出剩餘數量與開倉均價，再用合約標記價算浮盈虧；浮虧的倉位開了多久、佔權益多少，比單看勝率更重要。'],
    ['只在獲利時減倉', '看平倉成交的已實現盈虧：如果幾乎每一筆減倉都是賺的，同時還有浮虧倉位沒處理，就是「賺的先跑、虧的留著」。'],
    ['大虧單的持有時間', '單筆最大虧損是不是抱了很久才認賠？它比同方向所有獲利單的總和還大嗎？這代表平常小賺、偶爾一次大賠把成果吐回去。'],
    ['同幣種多空同時持有', '同一個幣同時有多單與空單（對沖結構），一邊的獲利可以掩蓋另一邊的浮虧，面板看起來平穩，實際是兩邊都被扛著。'],
    ['槓桿高低', '低槓桿（1–3x）＝慢性套牢，資金被長期卡住；高槓桿（≥20x）＝扛單會很快接近強平，一次就可能歸零。'],
    ['關閉專案再重開', 'closeLeadCount 是已關閉專案次數。專案被關掉重開，績效與勝率會從零開始，舊的虧損不再顯示在新專案上。'],
    ['官方勝率 vs 現存勝率', '幣安只保留約 120 天的平倉明細；官方 180D／365D 勝率若明顯低於我們抓到的現存勝率，代表較早的虧損單已經看不到了。'],
    ['回撤 vs 權益', '官方 MDD 很深但現存全勝，代表過程中承受了很深的浮虧才抱到獲利；帶單帳戶權益歸零或被大量提走也是警訊。'],
    ['持倉名目 vs 權益', '推算持倉名目價值是權益的幾倍（有效槓桿），再看浮虧佔權益的比例，可以估算還能扛多久。']
  ];
  const A = `<div class="card"><div class="gp">「扛單」＝持有浮虧的倉位不砍、等價格回來。它不一定是壞事，但會讓勝率與績效被美化，並把風險延到未來。以下 10 個檢查都只用交易所公開資料，本站每 2 小時自動重算。<b>Bitunix 帶單員</b>未登入看不到持倉與成交，大部分檢查無法進行，會在他的卡片上逐項標明「未提供」，只做每日累計盈虧推算。</div>
    <div class="gm">${METHOD.map((m, i) => `<div class="gmi"><div class="gmn">${i + 1}</div><div><b>${esc(m[0])}</b><div class="gmt">${esc(m[1])}</div></div></div>`).join('')}</div></div>`;

  const others = order.filter(s => s !== 'sky');
  const toc = `<div class="gtoc"><a href="#a">A 辨識方法</a><a href="#sky">B Sky 案例</a><a href="#c">C 逐一檢查</a><a href="#d">D 風險提醒與限制</a></div>
    <div class="gchipsrow">${order.map(s => `<a href="#${s === 'sky' ? 'sky' : 't-' + esc(s)}" class="gtl">${esc((T[s] || {}).name || s)} ${badge(s)}</a>`).join('')}</div>`;

  const D = `<div class="card"><ul class="gl">
    <li><b>只有已平倉與「部分平倉」的紀錄有保留期：</b>幣安約只保留 120 天的平倉明細；較早的虧損單看不到，勝率與盈虧會被美化。</li>
    <li><b>成交紀錄視窗約 60 天（或最近約 2,000 筆）：</b>本站每次更新都累積保存，視窗會越來越長；視窗前就已開倉且之後沒動過的倉位看不到。</li>
    <li><b>標「推算」的都不是官方即時持倉：</b>數量、均價由成交紀錄重播而來，浮盈虧用公開標記價計算；信心「中」的倉位只知道「仍持倉」與開倉均價，數量未知。</li>
    <li><b>自動訊號只是線索，不是定罪：</b>低槓桿長期持有可能是策略而非扛單；請對照各項依據自行判斷。判定文字來自 guide/verdicts.json，以資料日當天為準。</li>
    <li><b>給跟單者：</b>不要只看勝率與 ROI；先看虧損單有沒有被砍、浮虧倉位放了多久；用你能全損的小額、設自己的停損（跟單帳戶不會被帶單員補保證金）；帶單員的對沖結構你不一定能同比例複製；留意專案被關閉重開。</li>
  </ul>
  <div class="gfoot">評價日期：${esc(V.date || '—')}（依當日公開資料撰寫，指標每 2 小時重算，最後計算 ${esc(G.generatedAtText)} UTC+8）· 僅為個人觀點與資料整理，不構成投資建議。</div></div>`;

  main.innerHTML = `<div class="page-title">🧭 避坑指南：如何辨識帶單員扛單</div>
    <div class="page-sub">只用交易所公開資料（幣安為主，另含 Bitunix），教你看出帶單員有沒有「虧損單不砍、長期扛著」，並用同一套標準檢查本站每一位帶單員。每位只評自己，不比較。</div>
    ${toc}
    <div class="section-title" id="a">A　怎麼從公開資料辨識扛單</div>${A}
    <div class="section-title" id="b">B　案例：Sky株式会社</div>${skyCase()}
    <div class="section-title" id="c">C　逐一檢查（${others.length} 位）</div>${others.map(traderCard).join('')}
    <div class="section-title" id="d">D　風險提醒與資料限制</div>${D}`;
  const h = decodeURIComponent((location.hash || '').slice(1));
  if (h) setTimeout(() => { const el = document.getElementById(h); if (el) el.scrollIntoView(); }, 50);
})();
