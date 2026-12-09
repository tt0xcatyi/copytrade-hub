// Theme-aware Chart.js wrappers with automatic cleanup
const activeCharts = new Set();

export function destroyCharts() {
  for (const ch of activeCharts) {
    try { ch.destroy(); } catch {}
  }
  activeCharts.clear();
}

function palette() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => cs.getPropertyValue(v).trim() || fb;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  return {
    brand: g('--brand', '#1d4ed8'),
    brandFill: dark ? 'rgba(96, 165, 250, 0.14)' : 'rgba(29, 78, 216, 0.08)',
    pos: g('--pos', '#15803d'),
    neg: g('--neg', '#b91c1c'),
    negFill: dark ? 'rgba(248, 113, 113, 0.18)' : 'rgba(185, 28, 28, 0.12)',
    warn: g('--warn', '#b45309'),
    grid: dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.07)',
    tick: g('--text-muted', '#64748b'),
    text: g('--text', '#0f172a'),
    surface: g('--surface', '#ffffff'),
    border: g('--border', '#d9e0ea'),
  };
}

function register(canvas, cfg) {
  if (!canvas || typeof window.Chart === 'undefined') return null;
  const ch = new window.Chart(canvas.getContext('2d'), cfg);
  activeCharts.add(ch);
  return ch;
}

export function renderEquityChart(canvas, series, { mode = 'cumPnL', rebase = false } = {}) {
  const p = palette();
  const labels = series.map((s) => s.d);
  let baseIdx = 1.0;
  if (mode === 'twr' && rebase) {
    const firstValid = series.find((s) => s.idx != null && s.idx > 0);
    if (firstValid) {
      // Base on index immediately prior to window's first day so day 1's own return is visible
      baseIdx = firstValid.r != null && 1 + firstValid.r > 1e-6 ? firstValid.idx / (1 + firstValid.r) : firstValid.idx;
    }
  }
  const vals = series.map((s) =>
    mode === 'twr'
      ? (s.idx != null && baseIdx > 0 ? ((s.idx / baseIdx) - 1) * 100 : null)
      : s.cumPnL
  );

  // Mark days with net external deposit / withdrawal events
  const depPts = series.map((s, i) => (s.flow > 0.01 ? vals[i] : null));
  const wdPts = series.map((s, i) => (s.flow < -0.01 ? vals[i] : null));

  const datasets = [
    {
      label: mode === 'twr' ? (rebase ? '區間推算 TWR (%)' : '累計推算 TWR (%)') : '官方累計盈虧 (USD)',
      data: vals,
      borderColor: p.brand,
      backgroundColor: p.brandFill,
      fill: true,
      borderWidth: 1.8,
      pointRadius: series.length <= 14 ? 3 : 0,
      pointHoverRadius: 4,
      tension: 0.12,
    },
  ];

  if (depPts.some((v) => v != null)) {
    datasets.push({
      label: '注資事件',
      data: depPts,
      borderColor: p.pos,
      backgroundColor: p.pos,
      showLine: false,
      pointRadius: 4,
      pointStyle: 'triangle',
    });
  }
  if (wdPts.some((v) => v != null)) {
    datasets.push({
      label: '出金事件',
      data: wdPts,
      borderColor: p.warn,
      backgroundColor: p.warn,
      showLine: false,
      pointRadius: 4,
      pointStyle: 'rectRot',
    });
  }

  return register(canvas, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          align: 'end',
          labels: { color: p.tick, boxWidth: 10, font: { size: 11 } },
        },
        tooltip: {
          backgroundColor: p.surface,
          titleColor: p.text,
          bodyColor: p.text,
          borderColor: p.border,
          borderWidth: 1,
          callbacks: {
            afterBody(items) {
              const idx = items[0]?.dataIndex;
              if (idx == null) return '';
              const s = series[idx];
              const lines = [];
              if (s.dPnL != null) lines.push(`當日盈虧: ${s.dPnL >= 0 ? '+' : ''}${s.dPnL.toLocaleString('en-US', { maximumFractionDigits: 2 })} U`);
              if (s.flow) lines.push(`當日淨轉帳: ${s.flow > 0 ? '+' : ''}${s.flow.toLocaleString('en-US', { maximumFractionDigits: 2 })} U`);
              if (s.equity != null) lines.push(`日末推算權益: ${s.equity.toLocaleString('en-US', { maximumFractionDigits: 1 })} U`);
              return lines;
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: p.tick, maxTicksLimit: 8, font: { size: 11 } } },
        y: {
          grid: { color: p.grid },
          ticks: {
            color: p.tick,
            font: { size: 11 },
            callback: (v) => (mode === 'twr' ? `${v}%` : `$${Number(v).toLocaleString('en-US')}`),
          },
        },
      },
    },
  });
}

export function renderUnderwaterChart(canvas, series) {
  const p = palette();
  const labels = series.map((s) => s.d);
  const vals = series.map((s) => s.dd);
  return register(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: '水下回撤 (%)',
          data: vals,
          borderColor: p.neg,
          backgroundColor: p.negFill,
          fill: 'origin',
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0.1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: p.surface,
          titleColor: p.text,
          bodyColor: p.text,
          borderColor: p.border,
          borderWidth: 1,
          callbacks: {
            label: (ctx) => `回撤: ${Number(ctx.parsed.y).toFixed(2)}%`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: p.tick, maxTicksLimit: 8, font: { size: 11 } } },
        y: {
          max: 0,
          grid: { color: p.grid },
          ticks: { color: p.tick, font: { size: 11 }, callback: (v) => `${v}%` },
        },
      },
    },
  });
}

export function renderBarChart(canvas, labels, values, { horizontal = false, suffix = '', unitPrefix = '', colorBySign = true } = {}) {
  const p = palette();
  const colors = values.map((v) => (colorBySign ? (v >= 0 ? p.pos : p.neg) : p.brand));
  return register(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors,
          borderRadius: 2,
          maxBarThickness: 28,
        },
      ],
    },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: p.surface,
          titleColor: p.text,
          bodyColor: p.text,
          borderColor: p.border,
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const v = horizontal ? ctx.parsed.x : ctx.parsed.y;
              return `${unitPrefix}${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}${suffix}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: horizontal ? p.grid : 'transparent' },
          ticks: {
            color: p.tick,
            font: { size: 11 },
            callback: horizontal ? (v) => `${unitPrefix}${v}${suffix}` : undefined,
          },
        },
        y: {
          grid: { color: horizontal ? 'transparent' : p.grid },
          ticks: {
            color: p.tick,
            font: { size: 11 },
            callback: !horizontal ? (v) => `${unitPrefix}${v}${suffix}` : undefined,
          },
        },
      },
    },
  });
}

export function renderRollingChart(canvas, rolling) {
  const p = palette();
  return register(canvas, {
    type: 'line',
    data: {
      labels: rolling.map((r) => r.d),
      datasets: [
        {
          label: '滾動 30D TWR (%)',
          data: rolling.map((r) => r.twr30Pct),
          borderColor: p.brand,
          borderWidth: 1.6,
          pointRadius: 0,
          tension: 0.15,
        },
        {
          label: '滾動 30D MaxDD (%)',
          data: rolling.map((r) => -r.maxDD30Pct),
          borderColor: p.neg,
          borderWidth: 1.4,
          borderDash: [4, 3],
          pointRadius: 0,
          tension: 0.15,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { color: p.tick, boxWidth: 12, font: { size: 11 } } },
        tooltip: { backgroundColor: p.surface, titleColor: p.text, bodyColor: p.text, borderColor: p.border, borderWidth: 1 },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: p.tick, maxTicksLimit: 8, font: { size: 11 } } },
        y: { grid: { color: p.grid }, ticks: { color: p.tick, font: { size: 11 }, callback: (v) => `${v}%` } },
      },
    },
  });
}

export function renderBacktestEquityChart(canvas, labels, netSeries, grossSeries, initialCapital, { showGross = true, stopIdx = -1 } = {}) {
  const p = palette();
  const datasets = [
    {
      label: '你的模擬帳戶淨權益 (扣分潤與滑點, USD)',
      data: netSeries,
      borderColor: p.brand,
      backgroundColor: p.brandFill,
      fill: true,
      borderWidth: 2,
      pointRadius: labels.length <= 14 ? 3 : 0,
      pointHoverRadius: 4,
      tension: 0.12,
    },
    {
      label: '起始本金基準線',
      data: labels.map(() => initialCapital),
      borderColor: p.tick,
      borderWidth: 1,
      borderDash: [4, 4],
      pointRadius: 0,
      fill: false,
    },
  ];
  if (showGross && grossSeries && grossSeries.length === labels.length) {
    datasets.push({
      label: '未扣分潤／滑點毛權益 (USD)',
      data: grossSeries,
      borderColor: p.pos,
      borderWidth: 1.3,
      borderDash: [3, 3],
      pointRadius: 0,
      fill: false,
      tension: 0.12,
    });
  }
  if (stopIdx >= 0 && stopIdx < labels.length) {
    const stopPts = labels.map((_, i) => (i === stopIdx ? netSeries[i] : null));
    datasets.push({
      label: '觸發自訂回撤停損線',
      data: stopPts,
      borderColor: p.neg,
      backgroundColor: p.neg,
      showLine: false,
      pointRadius: 6,
      pointStyle: 'crossRot',
      borderWidth: 2,
    });
  }
  return register(canvas, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { color: p.tick, boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          backgroundColor: p.surface,
          titleColor: p.text,
          bodyColor: p.text,
          borderColor: p.border,
          borderWidth: 1,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: $${Number(ctx.parsed.y).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: p.tick, maxTicksLimit: 9, font: { size: 11 } } },
        y: {
          grid: { color: p.grid },
          ticks: { color: p.tick, font: { size: 11 }, callback: (v) => `$${Number(v).toLocaleString('en-US')}` },
        },
      },
    },
  });
}
