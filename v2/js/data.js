// Unified JSON-only data loader for Copytrade Hub v2 (zero dependency on legacy *.js JSONP files)
const cache = new Map();
let versionTag = '';

async function fetchJson(relPath) {
  const url = `${relPath}${versionTag ? `?v=${encodeURIComponent(versionTag)}` : ''}`;
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${relPath}`);
    return r.json();
  });
  cache.set(url, p);
  return p;
}

async function fetchJsonOptional(relPath) {
  try {
    return await fetchJson(relPath);
  } catch {
    return null;
  }
}

async function fetchTextOptional(relPath) {
  const url = `${relPath}${versionTag ? `?v=${encodeURIComponent(versionTag)}` : ''}`;
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url)
    .then((r) => (r.ok ? r.text() : null))
    .catch(() => null);
  cache.set(url, p);
  return p;
}

export async function loadMetricsHub() {
  // Initial fetch without version tag, then pin versionTag from generatedAt
  const hub = await fetchJson('../data/metrics_hub.json');
  if (hub && hub.generatedAt) versionTag = String(hub.generatedAt);
  return hub;
}

export async function loadGlobalFlows() {
  return fetchJsonOptional('../data/flows.json');
}

export async function loadGuideBundle() {
  const [guide, verdicts] = await Promise.all([
    fetchJsonOptional('../data/guide.json'),
    fetchJsonOptional('../guide/verdicts.json'),
  ]);
  return { guide, verdicts };
}

export async function loadTraderMetricsOnly(slug) {
  return fetchJson(`../data/${encodeURIComponent(slug)}/metrics.json`);
}

export async function loadTraderBundle(slug) {
  const s = encodeURIComponent(slug);
  const [metrics, raw, flows, guide, verdicts, reviewMd] = await Promise.all([
    fetchJson(`../data/${s}/metrics.json`),
    fetchJsonOptional(`../data/${s}/data.json`),
    fetchJsonOptional(`../data/${s}/flows.json`),
    fetchJsonOptional('../data/guide.json'),
    fetchJsonOptional('../guide/verdicts.json'),
    fetchTextOptional(`../reviews/${s}.md`),
  ]);
  return {
    metrics,
    raw,
    flows,
    guideRow: (guide && guide.traders && guide.traders[slug]) || null,
    verdict: (verdicts && verdicts.traders && verdicts.traders[slug]) || null,
    verdictsDate: verdicts ? verdicts.date : null,
    reviewMd,
  };
}
