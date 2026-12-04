#!/usr/bin/env python3
"""One-time: seed data/<slug>/historical_archive.json from the legacy <slug>-stats repos.

Reads the legacy repo's latest committed archive AND data.json (via `git show origin/main:...`
in /workspace/<slug>-stats) and normalises everything into the hub archive format:
  positions["<portfolioId>:<positionId>"] = {raw Binance row..., portfolioId, source: current|history, firstArchived}
Merge-only: existing hub rows are kept; nothing is ever removed.
"""
import json, os, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cfg = json.load(open(os.path.join(ROOT, "traders.json"), encoding="utf-8"))
SRC_MAP = {"main_history": "history", "alt_btc_history": "history", "history": "history",
           "current": "current", "main_current": "current", "partial": "current"}


def show(repo, path):
    try:
        return json.loads(subprocess.check_output(["git", "-C", repo, "show", f"origin/main:{path}"], stderr=subprocess.DEVNULL))
    except Exception:
        return None


for t in cfg["traders"]:
    slug = t["slug"]
    repo = f"/workspace/{slug}-stats"
    if not os.path.isdir(repo):
        print(f"[seed] {slug}: no legacy repo, skip"); continue
    out = os.path.join(ROOT, "data", slug, "historical_archive.json")
    hub = json.load(open(out, encoding="utf-8")) if os.path.exists(out) else {
        "note": "Merge-only archive of closed lead-portfolio positions (current + history). Rows are never removed.",
        "accounts": {}, "positions": {}}
    now = int(time.time() * 1000)
    added = 0
    old = show(repo, "data/historical_archive.json") or {}
    for k, r in (old.get("positions") or {}).items():
        r = dict(r)
        r["source"] = SRC_MAP.get(r.get("source"), "history")
        r.setdefault("portfolioId", k.split(":")[0])
        key = f"{r['portfolioId']}:{r['positionId']}"
        if key not in hub["positions"]:
            hub["positions"][key] = r; added += 1
    for k, a in (old.get("accounts") or {}).items():
        hub["accounts"].setdefault(f"legacy:{k}", a)
    # current-portfolio trades the legacy fetcher showed but (older template) never archived
    dj = show(repo, "data.json") or {}
    rec = 0
    for tr in dj.get("trades") or []:
        if SRC_MAP.get(tr.get("src")) != "current":
            continue
        pid, pos = tr["key"].split(":", 1)
        key = f"{pid}:{pos}"
        if key in hub["positions"]:
            continue
        partial = bool(tr.get("partial"))
        hub["positions"][key] = {
            "positionId": pos, "symbol": tr["symbol"], "side": tr.get("side"), "opened": tr["opened"],
            "closed": None if partial else tr["closed"], "updateTime": tr["closed"],
            "avgCost": str(tr.get("avgCost")), "avgClosePrice": str(tr.get("avgClose")),
            "maxOpenInterest": str(tr.get("maxQty")), "leverage": tr.get("leverage"),
            "closingPnl": str(tr.get("pnl")), "roi": str((tr.get("roi") or 0) / 100),
            "portfolioId": pid, "source": "current", "firstArchived": now,
            "seededFrom": f"{slug}-stats/data.json"}
        rec += 1
    os.makedirs(os.path.dirname(out), exist_ok=True)
    hub["positions"] = dict(sorted(hub["positions"].items(), key=lambda kv: kv[1].get("closed") or kv[1].get("updateTime") or 0))
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(hub, fh, ensure_ascii=False, indent=1); fh.write("\n")
    print(f"[seed] {slug}: archive rows +{added}, recovered current trades +{rec}, total {len(hub['positions'])}")
