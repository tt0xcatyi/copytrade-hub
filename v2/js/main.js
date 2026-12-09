import { ICONS } from './icons.js?v=20261209';
import { esc } from './format.js?v=20261209';
import { loadMetricsHub, loadGlobalFlows, loadGuideBundle, loadTraderBundle } from './data.js?v=20261209';
import { destroyCharts } from './charts.js?v=20261209';
import { renderOverview } from './views/overview.js?v=20261209';
import { renderTrader } from './views/trader.js?v=20261209';
import { renderGuide } from './views/guide.js?v=20261209';
import { renderMethod } from './views/method.js?v=20261209';
import { renderStatus } from './views/status.js?v=20261209';
import { renderBacktest } from './views/backtest.js?v=20261209';

let hubData = null;
let searchQuery = '';

function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function syncThemeIcon() {
  const btn = document.getElementById('themeToggle');
  if (!btn) return;
  const dark = getTheme() === 'dark';
  btn.innerHTML = dark ? ICONS.sun() : ICONS.moon();
  btn.title = dark ? '切換為淺色機構報告風格' : '切換為深色研究模式';
}

function initShellIcons() {
  const set = (id, svg) => { const el = document.getElementById(id); if (el) el.innerHTML = svg; };
  set('brandIcon', ICONS.brand());
  set('menuBtn', ICONS.menu());
  set('searchIcon', ICONS.search());
  syncThemeIcon();
}

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('backdrop')?.classList.remove('show');
}

function parseRoute() {
  const qs = new URLSearchParams(location.search);
  const page = qs.get('page');
  let slug = qs.get('t');
  const rawHash = decodeURIComponent((location.hash || '').slice(1));
  if (!slug && !page && rawHash && hubData && hubData.traders.some((t) => t.slug === rawHash)) {
    slug = rawHash;
    history.replaceState(null, '', `?t=${encodeURIComponent(slug)}`);
  }
  return { page, slug };
}

function renderSidebar() {
  const nav = document.getElementById('sidebarNav');
  if (!nav || !hubData) return;
  const { page, slug } = parseRoute();
  const q = searchQuery.trim().toLowerCase();
  const match = (t) => !q || t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q);
  const tracked = hubData.traders.filter((t) => t.group !== 'top20' && match(t));
  const topSample = hubData.traders.filter((t) => t.group === 'top20' && match(t));

  // Sidebar strictly omits ROI and rank badges (neutral navigation only)
  const item = (t) => `
    <a class="nav-link ${slug === t.slug ? 'active' : ''}" href="?t=${encodeURIComponent(t.slug)}" title="${esc(t.name)} (${esc(t.exchange)})">
      ${t.avatarUrl ? `<img class="nav-avatar" src="${esc(t.avatarUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="nav-avatar"></span>`}
      <span class="nav-name">${esc(t.name)}</span>
      ${t.exchange === 'bitunix' ? '<span class="badge ex-bitunix">BX</span>' : ''}
      <span class="nav-meta-dot ${t.ok ? 'ok' : 'err'}" title="${t.ok ? '資料正常' : '本次抓取失敗'}"></span>
    </a>`;

  nav.innerHTML = `
    <a class="nav-link ${!slug && !page ? 'active' : ''}" href="./"><span class="nav-icon">${ICONS.overview()}</span><span class="nav-name">總覽對照表</span></a>
    <a class="nav-link ${page === 'backtest' ? 'active' : ''}" href="?page=backtest"><span class="nav-icon">${ICONS.replay()}</span><span class="nav-name">跟單回測</span></a>
    <a class="nav-link ${page === 'guide' ? 'active' : ''}" href="?page=guide"><span class="nav-icon">${ICONS.shield()}</span><span class="nav-name">避坑指南</span></a>
    <a class="nav-link ${page === 'method' ? 'active' : ''}" href="?page=method"><span class="nav-icon">${ICONS.book()}</span><span class="nav-name">方法論與口徑</span></a>
    <a class="nav-link ${page === 'status' ? 'active' : ''}" href="?page=status"><span class="nav-icon">${ICONS.activity()}</span><span class="nav-name">資料狀態</span></a>
    <div class="nav-sep"></div>
    <div class="nav-section-label"><span>我們追蹤</span><span>${tracked.length}</span></div>
    ${tracked.length ? tracked.map(item).join('') : '<div class="muted" style="padding:4px 8px;font-size:12px">無符合結果</div>'}
    ${topSample.length ? `
      <div class="nav-section-label"><span>推薦榜樣本</span><span>${topSample.length}</span></div>
      ${topSample.map(item).join('')}` : ''}
  `;

  nav.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      closeMobileSidebar();
      navigate(a.getAttribute('href'));
    });
  });
}

function updateLegacyLink() {
  const link = document.getElementById('legacyLink');
  if (!link) return;
  const { page, slug } = parseRoute();
  if (slug) link.href = `../?t=${encodeURIComponent(slug)}`;
  else if (page === 'guide') link.href = '../?page=guide';
  else link.href = '../';
}

async function renderRoute() {
  destroyCharts();
  const main = document.getElementById('main');
  const extBtn = document.getElementById('extExchangeBtn');
  if (extBtn) extBtn.style.display = 'none';
  renderSidebar();
  updateLegacyLink();

  const { page, slug } = parseRoute();

  if (page === 'backtest') {
    document.title = '跟單回測實驗室 · 跟單帶單員統計總站';
    await renderBacktest(main, { hub: hubData, initialSlug: slug, navigate });
    return;
  }

  if (page === 'method') {
    document.title = '方法論與指標口徑 · 跟單帶單員統計總站';
    renderMethod(main);
    return;
  }

  if (page === 'status') {
    document.title = '資料狀態 · 跟單帶單員統計總站';
    renderStatus(main, { hub: hubData, navigate });
    return;
  }

  if (page === 'guide') {
    document.title = '避坑指南：扛單辨識 · 跟單帶單員統計總站';
    main.innerHTML = '<div class="loading-box">正在載入扛單指南資料…</div>';
    const { guide, verdicts } = await loadGuideBundle();
    renderGuide(main, { guide, verdicts, hub: hubData, navigate });
    return;
  }

  if (slug && hubData.traders.some((t) => t.slug === slug)) {
    const meta = hubData.traders.find((t) => t.slug === slug);
    document.title = `${meta.name} 研究報告 · 跟單帶單員統計總站`;
    main.innerHTML = `<div class="loading-box">正在載入 ${esc(meta.name)} 正規化研究資料…</div>`;
    try {
      const bundle = await loadTraderBundle(slug);
      renderTrader(main, bundle, { navigate });
    } catch (err) {
      main.innerHTML = `<div class="callout err"><span class="callout-icon">${ICONS.alert()}</span><div>無法載入 ${esc(slug)} 資料：${esc(err.message)}</div></div>`;
    }
    return;
  }

  document.title = '跟單帶單員統計總站 · 機構研究口徑';
  const flows = await loadGlobalFlows();
  renderOverview(main, { hub: hubData, flows, navigate });
}

function navigate(href) {
  const target = href === './' ? location.pathname : href;
  history.pushState(null, '', target);
  renderRoute();
  window.scrollTo({ top: 0 });
}

async function boot() {
  initShellIcons();

  document.getElementById('menuBtn')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.toggle('open');
    document.getElementById('backdrop')?.classList.toggle('show');
  });
  document.getElementById('backdrop')?.addEventListener('click', closeMobileSidebar);

  document.getElementById('brandLink')?.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    navigate('./');
  });
  document.getElementById('freshnessPill')?.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    navigate('?page=status');
  });

  document.getElementById('themeToggle')?.addEventListener('click', () => {
    const next = getTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('cth_v2_theme', next); } catch {}
    syncThemeIcon();
    renderRoute(); // re-render charts with updated theme tokens
  });

  document.getElementById('traderSearch')?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderSidebar();
  });

  window.addEventListener('popstate', renderRoute);

  try {
    hubData = await loadMetricsHub();
    const failN = (hubData.traders || []).filter((t) => !t.ok).length;
    const dot = document.getElementById('freshnessDot');
    const txt = document.getElementById('freshnessText');
    const fMeta = document.getElementById('footerMeta');
    if (dot) dot.className = `status-dot ${failN ? 'warn' : ''}`;
    if (txt) txt.textContent = `${hubData.hubGeneratedAtText || hubData.generatedAtText} (UTC+8)`;
    if (fMeta) fMeta.textContent = `最後更新：${hubData.hubGeneratedAtText || hubData.generatedAtText} (UTC+8) · Schema v${hubData.schemaVersion}`;
    await renderRoute();
  } catch (err) {
    const main = document.getElementById('main');
    if (main) {
      main.innerHTML = `<div class="callout err"><span class="callout-icon">${ICONS.alert()}</span><div>無法載入總覽資料（data/metrics_hub.json）：${esc(err.message)}。請確認已透過 HTTP 伺服器開啟網站（非 file://）。</div></div>`;
    }
  }
}

boot();
