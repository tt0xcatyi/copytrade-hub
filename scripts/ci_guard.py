#!/usr/bin/env python3
"""CI Guard for Copytrade Hub v2 (standard library only).

Checks:
  1. Archive monotonicity: every archive file's key/row count must be >= tests/archive_baseline.json
     (for Binance position snapshots, counts hot positions_snapshots.json + snapshots_archive/*.json).
  2. Normalized metrics schema: data/metrics_hub.json & data/<slug>/metrics.json exist and have required keys.
  3. Reviews policy (Tim's rules):
     - No forbidden advisory/ranking words (建議, 最佳, 第一名, 必跟, 推薦)
     - No mention of any OTHER trader's slug or nickname
     - Every {{placeholder}} resolves cleanly against data/<slug>/metrics.json -> reviewVars
  4. Verdicts consistency:
     - Every level in {high, mid, low, na}
     - Any trader with lv==2 auto-flag in data/guide.json and level=="low" must declare overrideReason
  5. Disclaimer presence in v2 frontend entry (when v2/index.html exists).
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FORBIDDEN_WORDS = ["建議", "最佳", "第一名", "必跟", "推薦"]
PLACEHOLDER_RE = re.compile(r"\{\{([a-zA-Z0-9_.-]+)\}\}")


def jload(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def count_binance_snapshots(data_dir):
    hot_p = os.path.join(data_dir, "positions_snapshots.json")
    hot = (jload(hot_p) if os.path.exists(hot_p) else {}).get("snapshots") or []
    ts_set = {s.get("t") for s in hot if s.get("t") is not None}
    for p in glob.glob(os.path.join(data_dir, "snapshots_archive", "*.json")):
        arch = jload(p).get("snapshots") or []
        for s in arch:
            if s.get("t") is not None:
                ts_set.add(s.get("t"))
    return max(len(ts_set), len(hot))


def check_archives(errors):
    bp = os.path.join(ROOT, "tests", "archive_baseline.json")
    if not os.path.exists(bp):
        errors.append("Missing tests/archive_baseline.json")
        return
    base = jload(bp)
    key_map = {
        "historical_archive.json": "positions",
        "orders_archive.json": "orders",
        "transfers.json": "rows",
        "daily_archive.json": "days",
        "snapshots.json": "snapshots",
    }
    for slug, files in (base.get("traders") or {}).items():
        d = os.path.join(ROOT, "data", slug)
        for fn, min_cnt in files.items():
            if fn == "positions_snapshots.json":
                cur_cnt = count_binance_snapshots(d)
            else:
                p = os.path.join(d, fn)
                if not os.path.exists(p):
                    errors.append(f"[archive] {slug}/{fn} missing (baseline={min_cnt})")
                    continue
                cur_cnt = len(jload(p).get(key_map[fn]) or {})
            if cur_cnt < min_cnt:
                errors.append(f"[archive] {slug}/{fn} shrank: {cur_cnt} < baseline {min_cnt}")


def check_metrics_schema(cfg, errors):
    hp = os.path.join(ROOT, "data", "metrics_hub.json")
    if not os.path.exists(hp):
        errors.append("Missing data/metrics_hub.json")
        return {}
    hub = jload(hp)
    for k in ("schemaVersion", "generatedAt", "top20Disclosure", "traders"):
        if k not in hub:
            errors.append(f"[schema] data/metrics_hub.json missing key '{k}'")
    metrics_by_slug = {}
    req_keys = ("schemaVersion", "slug", "exchange", "profile", "quality", "official",
                "twrMetrics", "dailyDist", "tradeMetrics", "positionRisk", "copierMetrics",
                "availability", "series", "reviewVars")
    for t in cfg["traders"]:
        slug = t["slug"]
        mp = os.path.join(ROOT, "data", slug, "metrics.json")
        if not os.path.exists(mp):
            errors.append(f"[schema] Missing data/{slug}/metrics.json")
            continue
        m = jload(mp)
        metrics_by_slug[slug] = m
        for k in req_keys:
            if k not in m:
                errors.append(f"[schema] data/{slug}/metrics.json missing key '{k}'")
    return metrics_by_slug


def check_reviews(cfg, metrics_by_slug, errors):
    all_traders = [(t["slug"], t.get("name") or "") for t in cfg["traders"]]
    for t in cfg["traders"]:
        slug = t["slug"]
        rp = os.path.join(ROOT, "reviews", f"{slug}.md")
        if not os.path.exists(rp):
            continue
        txt = open(rp, encoding="utf-8").read()
        txt_check = txt.replace("不構成投資建議", "")
        for w in FORBIDDEN_WORDS:
            if w in txt_check:
                errors.append(f"[review] reviews/{slug}.md contains forbidden word '{w}'")
        # Check cross-trader mentions
        txt_lower = txt.lower()
        for other_slug, other_name in all_traders:
            if other_slug == slug:
                continue
            if re.search(rf"(?<![a-z0-9-]){re.escape(other_slug.lower())}(?![a-z0-9-])", txt_lower):
                errors.append(f"[review] reviews/{slug}.md mentions another trader slug '{other_slug}'")
            if other_name and len(other_name) >= 2 and other_name.lower() in txt_lower:
                errors.append(f"[review] reviews/{slug}.md mentions another trader name '{other_name}'")
        # Check placeholder resolution
        rv = (metrics_by_slug.get(slug) or {}).get("reviewVars") or {}
        for key in PLACEHOLDER_RE.findall(txt):
            if key not in rv:
                errors.append(f"[review] reviews/{slug}.md unresolved placeholder '{{{{{key}}}}}'")


def check_verdicts(errors):
    vp = os.path.join(ROOT, "guide", "verdicts.json")
    gp = os.path.join(ROOT, "data", "guide.json")
    if not os.path.exists(vp):
        errors.append("Missing guide/verdicts.json")
        return
    verdicts = jload(vp)
    guide = jload(gp).get("traders") if os.path.exists(gp) else {}
    valid_levels = {"high", "mid", "low", "na"}
    for slug, vt in (verdicts.get("traders") or {}).items():
        lv = vt.get("level")
        if lv not in valid_levels:
            errors.append(f"[verdicts] {slug} invalid level '{lv}'")
            continue
        fl = (guide.get(slug) or {}).get("flags") or []
        has_lv2 = any(x.get("lv") == 2 for x in fl)
        if has_lv2 and lv == "low" and not vt.get("overrideReason"):
            errors.append(f"[verdicts] {slug} has lv=2 auto-flag but level='low' without overrideReason")


def check_v2_disclaimer(errors):
    v2_html = os.path.join(ROOT, "v2", "index.html")
    if os.path.exists(v2_html):
        txt = open(v2_html, encoding="utf-8").read()
        if "不構成投資建議" not in txt:
            errors.append("[v2] v2/index.html missing disclaimer '不構成投資建議'")


def main():
    errors = []
    cfg = jload(os.path.join(ROOT, "traders.json"))
    check_archives(errors)
    metrics_by_slug = check_metrics_schema(cfg, errors)
    check_reviews(cfg, metrics_by_slug, errors)
    check_verdicts(errors)
    check_v2_disclaimer(errors)
    if errors:
        print("CI GUARD FAILED:", file=sys.stderr)
        for e in errors:
            print("  -", e, file=sys.stderr)
        sys.exit(1)
    print(f"[ci_guard] ALL CHECKS PASSED ({len(metrics_by_slug)} traders verified)")


if __name__ == "__main__":
    main()
