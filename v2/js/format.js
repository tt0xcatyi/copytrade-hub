import { ICONS } from './icons.js';

export const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const num = (v, dp = 2) => {
  if (v == null || v === '' || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
};

export const signedClass = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');

// Colorblind-safe signed formatting with ▲ / ▼
export const fmtPct = (v, dp = 1, { signed = true, arrow = false } = {}) => {
  if (v == null || v === '' || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  const ar = arrow ? (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '') : '';
  const sg = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : (n < 0 ? '-' : '');
  return `${ar}${sg}${num(Math.abs(n), dp)}%`;
};

export const fmtUsd = (v, dp = 0, { signed = true, arrow = false } = {}) => {
  if (v == null || v === '' || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  const ar = arrow ? (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '') : '';
  const sg = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : (n < 0 ? '-' : '');
  return `${ar}${sg}$${num(Math.abs(n), dp)}`;
};

export const fmtCompactUsd = (v, { signed = true, arrow = false } = {}) => {
  if (v == null || v === '' || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  const a = Math.abs(n);
  const ar = arrow ? (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '') : '';
  const sg = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : (n < 0 ? '-' : '');
  if (a >= 1_000_000) return `${ar}${sg}$${num(a / 1_000_000, 2)}M`;
  if (a >= 10_000) return `${ar}${sg}$${num(a / 1_000, 1)}K`;
  return `${ar}${sg}$${num(a, a < 100 ? 2 : 0)}`;
};

export const fmtHold = (min) => {
  if (min == null || Number.isNaN(Number(min))) return '—';
  const m = Number(min);
  if (m < 1) return '<1 分';
  if (m < 60) return `${Math.round(m)} 分`;
  if (m < 1440) return `${num(m / 60, 1)} 小時`;
  return `${num(m / 1440, 1)} 天`;
};

export const fmtDateTime8 = (ms) => {
  if (!ms) return '—';
  const d = new Date(Number(ms) + 8 * 3600_000);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};

export const fmtDate8 = (ms) => {
  if (!ms) return '—';
  const d = new Date(Number(ms) + 8 * 3600_000);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export const basisBadge = (basis, title = '') => {
  const map = {
    official: ['官方', 'official'],
    computed: ['自算', 'computed'],
    inferred: ['推算', 'inferred'],
    na: ['無資料', 'na'],
    sample: ['樣本不足', 'sample'],
  };
  const [label, cls] = map[basis] || [basis || '—', 'computed'];
  return `<span class="badge ${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</span>`;
};

export const verdictBadge = (level) => {
  const map = {
    high: ['明顯扛單', 'lv-high'],
    mid: ['有扛單跡象', 'lv-mid'],
    low: ['未見明顯扛單', 'lv-low'],
    na: ['資料不足', 'lv-na'],
  };
  const [label, cls] = map[level] || ['尚未判定', 'lv-na'];
  return `<span class="badge ${cls}">${label}</span>`;
};

export const completenessBadge = (level, label) => {
  const cls = level === 'high' ? 'lv-low' : level === 'partial' ? 'inferred' : 'na';
  return `<span class="badge ${cls}">${esc(label || '—')}</span>`;
};

export const infoTip = (text) =>
  `<span class="tip" title="${esc(text)}">${ICONS.info()}</span>`;

export function parseReviewMarkdown(mdText, vars = {}) {
  if (!mdText) return null;
  let body = mdText;
  const meta = {};
  const fm = mdText.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fm) {
    body = fm[2];
    for (const line of fm[1].split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  const interpolate = (str) =>
    String(str || '').replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (_, k) =>
      Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : `{{${k}}}`
    );

  meta.summary = interpolate(meta.summary || '');
  const interpolatedBody = interpolate(body);

  // Convert simple markdown headings, bullet lists, bold text safely
  const lines = interpolatedBody.split(/\r?\n/);
  let html = '';
  let inUl = false;
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inUl) { html += '</ul>'; inUl = false; }
      continue;
    }
    if (line.startsWith('## ')) {
      if (inUl) { html += '</ul>'; inUl = false; }
      html += `<h3>${inline(line.slice(3))}</h3>`;
    } else if (line.startsWith('- ')) {
      if (!inUl) { html += '<ul>'; inUl = true; }
      html += `<li>${inline(line.slice(2))}</li>`;
    } else {
      if (inUl) { html += '</ul>'; inUl = false; }
      html += `<p>${inline(line)}</p>`;
    }
  }
  if (inUl) html += '</ul>';
  return { meta, html };
}
