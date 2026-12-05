#!/usr/bin/env python3
"""Copytrade Hub: fetch public Binance Copy Trading data for EVERY trader in traders.json.

For each trader writes data/<slug>/data.json, data/<slug>/data.js (window.TRADER_DATA) and keeps a
merge-only data/<slug>/historical_archive.json (rows are never removed). A trader whose fetch fails
keeps its previous files untouched; the run only exits non-zero when ALL traders fail.
Finally writes data/hub.json / data/hub.js (window.HUB_DATA) with a summary row per trader.
Standard library only.  Usage: python3 scripts/fetch_all.py [slug ...]
"""
import json
import os
import sys
import time
import traceback
import urllib.request
import urllib.error
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_positions  # noqa: E402
import bitunix  # noqa: E402  (exchange: "bitunix" 帶單員走 scripts/bitunix.py)

DATASETS = {  # dataset key -> included sources (alt* = extra accounts' history, added per trader)
    "all": ["current", "partial", "history"],
    "current": ["current", "partial"],
    "closed": ["current"],
}
BASE = "https://www.binance.com/bapi/futures/v1"
TZ = timezone(timedelta(hours=8))  # Asia/Taipei
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RANGES = ("7D", "30D", "90D", "180D", "365D")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "application/json",
    "Content-Type": "application/json",
    "clienttype": "web",
    "lang": "zh-TW",
}


class FetchError(Exception):
    pass


def request(url, body=None, retries=4):
    data = json.dumps(body).encode() if body is not None else None
    last = None
    for attempt in range(retries):
        try:
            time.sleep(0.15)  # 29+ 位帶單員：輕微節流避免限流
            req = urllib.request.Request(url, data=data, headers=HEADERS, method="POST" if data else "GET")
            with urllib.request.urlopen(req, timeout=30) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            if payload.get("code") != "000000" or not payload.get("success", True):
                raise FetchError(f"Binance error {payload.get('code')}: {payload.get('message')} ({url})")
            return payload.get("data")
        except urllib.error.HTTPError as e:
            last = FetchError(f"HTTP {e.code} for {url}")
            if e.code in (403, 451):
                break  # geo-block / forbidden: retrying will not help
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, FetchError) as e:
            last = e if isinstance(e, FetchError) else FetchError(f"{type(e).__name__}: {e} ({url})")
            if "90801003" in str(e):  # 幣安限流（請求次數過多）：退避久一點再試
                time.sleep(15 * (attempt + 1))
                continue
        time.sleep(2 * (attempt + 1))
    raise last


def f(x, default=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return default


def detail(pid):
    d = request(f"{BASE}/friendly/future/copy-trade/lead-portfolio/detail?portfolioId={pid}")
    if not d:
        raise FetchError(f"empty detail for {pid}")
    keep = ["leadPortfolioId", "nickname", "avatarUrl", "status", "portfolioType", "favoriteCount",
            "currentCopyCount", "maxCopyCount", "totalCopyCount", "marginBalance", "aumAmount", "copyAum",
            "copierPnl", "profitSharingRate", "startTime", "sharpRatio", "lockPeriod", "badgeName",
            "lastTradeTime", "positionShow", "fixedRadioMinCopyUsd", "closeLeadCount", "description", "descTranslate",
            "mockCopyCount", "rebateFee", "publicLeadPortfolioId", "privateLeadPortfolioId", "aiSummary"]
    out = {k: d.get(k) for k in keep}
    out["tags"] = [t.get("tagLangKeyMessage") or t.get("tagName") for t in (d.get("tagItemVos") or [])]
    return out


def performance(pid):
    res = {}
    for tr in ("7D", "30D", "90D", "180D", "365D"):
        res[tr] = request(f"{BASE}/public/future/copy-trade/lead-portfolio/performance?portfolioId={pid}&timeRange={tr}") or {}
    return res


def charts(pid):
    res = {}
    for tr in ("7D", "30D", "90D", "180D", "365D"):
        for dt in ("ROI", "PNL"):
            pts = request(f"{BASE}/public/future/copy-trade/lead-portfolio/chart-data?dataType={dt}&portfolioId={pid}&timeRange={tr}") or []
            res[f"{dt}_{tr}"] = [[p["dateTime"], round(f(p["value"]), 4)] for p in pts]
    return res


def position_history(pid, history=False):
    seen, trades, page = set(), [], 1
    total = None
    while page <= 100:
        body = {"pageNumber": page, "pageSize": 20, "portfolioId": pid}
        if history:
            body["history"] = True
        d = request(f"{BASE}/friendly/future/copy-trade/lead-portfolio/position-history", body) or {}
        lst = d.get("list") or []
        total = d.get("total", total)
        for t in lst:
            key = (t.get("positionId"), t.get("opened"), t.get("closed"), t.get("symbol"), t.get("side"))
            if key in seen:
                continue
            seen.add(key)
            trades.append(t)
        if not lst or len(lst) < 20 or (total is not None and len(trades) >= total):
            break
        page += 1
        time.sleep(0.4)
    return trades, total


def open_positions(pid):
    d = request(f"{BASE}/friendly/future/copy-trade/lead-data/positions?portfolioId={pid}") or []
    out = []
    for p in d:
        if f(p.get("positionAmount")) != 0:
            out.append({k: p.get(k) for k in ("symbol", "positionSide", "positionAmount", "entryPrice",
                                                "markPrice", "unrealizedProfit", "leverage", "isolated", "notionalValue")})
    return out


def ts8(ms):
    return datetime.fromtimestamp(ms / 1000, TZ)


def bucket(trades):
    n = len(trades)
    wins = sum(1 for t in trades if t["pnl"] > 0)
    pnl = sum(t["pnl"] for t in trades)
    margin = sum(t["margin"] for t in trades)
    hold = [t["holdMin"] for t in trades if not t.get("partial")]  # 部分平倉（仍持倉中）不計入平均持倉時間
    nh = len(hold)
    return {
        "count": n,
        "wins": wins,
        "losses": n - wins,
        "winRate": round(wins / n * 100, 2) if n else 0,
        "pnl": round(pnl, 4),
        "margin": round(margin, 4),
        # 保證金加權報酬率 = Σ已實現盈虧 / Σ開倉保證金(均價×最大持倉量÷槓桿)
        "retPct": round(pnl / margin * 100, 4) if margin else 0,
        "avgPnl": round(pnl / n, 4) if n else 0,
        "maxWin": round(max((t["pnl"] for t in trades), default=0), 4),
        "maxLoss": round(min((t["pnl"] for t in trades), default=0), 4),
        "avgHoldMin": round(sum(hold) / nh, 1) if nh else 0,
        "medianHoldMin": round(sorted(hold)[nh // 2], 1) if nh else 0,
    }


HOLD_BINS = [("<1h", 60), ("1-4h", 240), ("4-12h", 720), ("12-24h", 1440), ("1-3天", 4320), (">3天", float("inf"))]




def load_archive(ARCHIVE_PATH):
    if os.path.exists(ARCHIVE_PATH):
        with open(ARCHIVE_PATH, encoding="utf-8") as fh:
            return json.load(fh)
    return {"note": "Append-only archive of closed historical lead-portfolio positions. Rows are never removed.",
            "accounts": {}, "positions": {}}


def merge_archive(archive, pid, src, nickname, close_count, rows):
    """Merge-only: add new rows / refresh existing ones, never delete."""
    now = int(time.time() * 1000)
    acc = archive["accounts"].setdefault(f"{pid}:{src}", {})
    acc.update({"nickname": nickname, "source": src, "closeLeadCount": close_count, "lastFetched": now,
                "lastApiCount": len(rows)})
    added = 0
    for r in rows:
        key = f"{pid}:{r['positionId']}"
        if key not in archive["positions"]:
            added += 1
            archive["positions"][key] = {**r, "portfolioId": pid, "source": src, "firstArchived": now}
        else:
            first = archive["positions"][key].get("firstArchived", now)
            archive["positions"][key] = {**r, "portfolioId": pid, "source": src, "firstArchived": first}
    return added


def save_archive(archive, ARCHIVE_PATH):
    os.makedirs(os.path.dirname(ARCHIVE_PATH), exist_ok=True)
    archive["positions"] = dict(sorted(archive["positions"].items(), key=lambda kv: kv[1].get("closed") or kv[1].get("updateTime") or 0))
    tmp = ARCHIVE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(archive, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    os.replace(tmp, ARCHIVE_PATH)


def build(trades_raw):
    trades = []
    for t in trades_raw:
        o = int(t["opened"])
        partial = t.get("closed") in (None, "")
        # 部分平倉（仍持倉中）：closed 為空，以最後一次平倉更新時間歸月，盈虧為「目前已實現部分」
        c = int(t["updateTime"]) if partial else int(t["closed"])
        trades.append({
            "partial": partial,
            "key": t["_key"],
            "src": t["_src"],
            "symbol": t["symbol"],
            "side": t.get("side"),
            "opened": o,
            "closed": c,
            "holdMin": round((c - o) / 60000, 1),
            "avgCost": f(t.get("avgCost")),
            "avgClose": f(t.get("avgClosePrice")),
            "maxQty": f(t.get("maxOpenInterest")),
            "margin": round(f(t.get("avgCost")) * f(t.get("maxOpenInterest")) / (f(t.get("leverage"), 1) or 1), 4),
            "pnl": round(f(t.get("closingPnl")), 4),
            "leverage": t.get("leverage"),
            "roi": round(f(t.get("roi")) * 100, 2),
            "month": ts8(c).strftime("%Y-%m"),
            "day": ts8(c).strftime("%Y-%m-%d"),
        })
    trades.sort(key=lambda x: x["closed"], reverse=True)

    months = {}
    for t in trades:
        months.setdefault(t["month"], []).append(t)
    monthly = []
    for m in sorted(months):
        ts = months[m]
        days, syms = {}, {}
        for t in ts:
            days[t["day"]] = round(days.get(t["day"], 0) + t["pnl"], 4)
            syms[t["symbol"]] = round(syms.get(t["symbol"], 0) + t["pnl"], 4)
        monthly.append({"month": m, **bucket(ts), "daily": sorted(days.items()), "symbols": sorted(syms.items(), key=lambda x: -x[1])})

    sym = {}
    for t in trades:
        sym.setdefault(t["symbol"], []).append(t)
    symbols = sorted(({"symbol": s, **bucket(v)} for s, v in sym.items()), key=lambda x: -x["pnl"])

    sides = {s: bucket([t for t in trades if t["side"] == s]) for s in ("Long", "Short")}

    hold_dist = []
    lo = 0
    for label, hi in HOLD_BINS:
        sel = [t for t in trades if not t["partial"] and lo <= t["holdMin"] < hi]
        hold_dist.append({"label": label, "count": len(sel), "pnl": round(sum(t["pnl"] for t in sel), 4)})
        lo = hi

    summary = bucket(trades)
    summary["maxLossTrade"] = min(trades, key=lambda x: x["pnl"])["key"] if trades else None
    summary["firstOpen"] = min(t["opened"] for t in trades)
    summary["lastClose"] = max(t["closed"] for t in trades)
    return trades, monthly, symbols, sides, hold_dist, summary


def write_atomic(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(content)
    os.replace(tmp, path)


def run_trader(t):
    slug, PID = t["slug"], str(t["pid"])
    extra = [(str(x["pid"]), f"alt{i + 1}", x.get("label") or f"關聯帳號 {x['pid']}・歷史專案") for i, x in enumerate(t.get("extraHistory") or [])]
    source_labels = {"current": "已完全平倉", "partial": "部分平倉", "history": "歷史專案"}
    for _, tag, label in extra:
        source_labels[tag] = label
    datasets_def = {k: list(v) for k, v in DATASETS.items()}
    datasets_def["all"] += [tag for _, tag, _ in extra]

    det = detail(PID)
    eq_ms = int(time.time() * 1000)  # 權益（marginBalance）的取得時間；標記價緊接著取，兩者時間對齊
    try:
        infer_positions.refresh_marks(HEADERS)
    except Exception:  # noqa
        pass
    perf = performance(PID)
    chart = charts(PID)
    coin_pref = {}
    for tr in ("7D", "30D", "90D"):
        try:  # 資產偏好（幣安官方：各幣種交易量占比 %）；失敗不影響主流程
            cp = request(f"{BASE}/public/future/copy-trade/lead-portfolio/performance/coin?portfolioId={PID}&timeRange={tr}") or {}
            coin_pref[tr] = {"updateTime": cp.get("updateTime"), "data": [{"asset": x.get("asset"), "volume": f(x.get("volume"))} for x in (cp.get("data") or [])]}
        except FetchError as e:
            print(f"[{slug}] coin preference {tr} skipped: {e}", file=sys.stderr)
    raw, total = position_history(PID)
    if not raw:
        raise FetchError("position-history returned no closed positions")
    opens = open_positions(PID) if det.get("positionShow") else []
    hist_rows, hist_total = position_history(PID, history=True)
    extra_rows = []
    for xpid, tag, label in extra:
        try:
            xd = detail(xpid)
            rows, _ = position_history(xpid, history=True)
            extra_rows.append((xpid, tag, xd, rows))
        except FetchError as e:
            print(f"[{slug}] extra account {xpid} skipped: {e}", file=sys.stderr)

    apath = os.path.join(ROOT, "data", slug, "historical_archive.json")
    archive = load_archive(apath)
    added = merge_archive(archive, PID, "history", det.get("nickname"), det.get("closeLeadCount"), hist_rows)
    added_c = merge_archive(archive, PID, "current", det.get("nickname"), det.get("closeLeadCount"), raw)
    print(f"[{slug}] history api={len(hist_rows)} new={added}; current api={len(raw)} new={added_c}")
    for xpid, tag, xd, rows in extra_rows:
        n = merge_archive(archive, xpid, "history", xd.get("nickname"), xd.get("closeLeadCount"), rows)
        print(f"[{slug}] extra {xpid} history api={len(rows)} new={n}")

    privates = []
    for ppid in t.get("privateIds") or []:
        try:  # 關聯私域專案：僅取摘要（失敗不影響主流程）
            pd = detail(str(ppid))
            pp = {tr: request(f"{BASE}/public/future/copy-trade/lead-portfolio/performance?portfolioId={ppid}&timeRange={tr}") or {} for tr in RANGES}
            privates.append({"id": str(ppid), "detail": pd, "performance": pp})
        except FetchError as e:
            print(f"[{slug}] private portfolio {ppid} skipped: {e}", file=sys.stderr)

    tag_of = {xpid: tag for xpid, tag, _ in extra}

    def src_of(r):
        if r.get("source") == "history":
            return "history" if str(r.get("portfolioId")) == PID else tag_of.get(str(r.get("portfolioId")), "history")
        return "partial" if r.get("closed") in (None, "") else "current"

    hist_vals = [r for r in archive["positions"].values() if r.get("source") == "history" and r.get("closed")]
    accounts = {
        "current": {"portfolioId": PID, "nickname": det.get("nickname"), "closeLeadCount": det.get("closeLeadCount"), "apiCount": len(raw)},
        "history": {"portfolioId": PID, "nickname": det.get("nickname"), "closeLeadCount": det.get("closeLeadCount"), "apiCount": len(hist_rows),
                    "firstClose": min((r["closed"] for r in hist_vals), default=None),
                    "lastClose": max((r["closed"] for r in hist_vals), default=None)},
    }
    for xpid, tag, xd, rows in extra_rows:
        accounts[tag] = {"portfolioId": xpid, "nickname": xd.get("nickname"), "closeLeadCount": xd.get("closeLeadCount"), "apiCount": len(rows)}

    merged = {}
    for r in archive["positions"].values():
        k = f"{r['portfolioId']}:{r['positionId']}"
        merged[k] = {**r, "_key": k, "_src": src_of(r)}
    for r in raw:  # live current-portfolio rows win over any archived copy
        k = f"{PID}:{r['positionId']}"
        merged[k] = {**r, "_key": k, "_src": "partial" if r.get("closed") in (None, "") else "current"}

    archive_counts = {}
    for r in merged.values():
        archive_counts[r["_src"]] = archive_counts.get(r["_src"], 0) + 1
    archive_counts["history"] = archive_counts.get("history", 0) + sum(v for k, v in archive_counts.items() if k.startswith("alt"))

    all_trades, datasets = None, {}
    for name, srcs in datasets_def.items():
        sel = [r for r in merged.values() if r["_src"] in srcs]
        if not sel:
            continue
        trades, monthly, symbols, sides, hold_dist, summary = build(sel)
        if name == "all":
            all_trades = trades
        datasets[name] = {"sources": srcs, "summary": summary, "monthly": monthly, "symbols": symbols, "sides": sides, "holdDist": hold_dist}
    if "current" in datasets:
        datasets["current"]["summary"]["apiTotal"] = total
    datasets["all"]["summary"]["apiTotal"] = total

    now = datetime.now(TZ)
    data = {
        "slug": slug,
        "generatedAt": int(now.timestamp() * 1000),
        "generatedAtText": now.strftime("%Y/%m/%d %H:%M"),
        "timezone": "UTC+8",
        "lead": {"id": PID, "detail": det, "performance": perf, "charts": chart, "coinPref": coin_pref},
        "meta": {k: t.get(k) for k in ("group", "rank", "listCapturedAt")},
        "privateLead": privates[0] if privates else None,
        "privateLeads": privates,
        "positionShow": det.get("positionShow"),  # False = 帶單員隱藏即時持倉（公開 API 讀不到），不可當成空倉
        "openPositions": opens,
        "sourceLabels": source_labels,
        "accounts": accounts,
        "archiveCounts": archive_counts,
        "defaultDataset": "all",
        "datasets": datasets,
        "trades": all_trades,
    }
    if not det.get("positionShow"):
        try:  # 推算持倉：失敗不影響主流程
            data["inferred"] = infer_positions.infer(slug, PID, os.path.join(ROOT, "data", slug), HEADERS, raw, det, data["generatedAt"], eq_ms=eq_ms)
        except Exception as e:  # noqa
            print(f"[{slug}] inferred positions skipped: {type(e).__name__}: {e}", file=sys.stderr)
            data["inferred"] = {"state": "error", "error": f"{type(e).__name__}: {e}", "positions": []}
    else:
        try:  # 公開持倉的帶單員也留權益＋持倉快照（供疑似注資／出金偵測）；失敗不影響主流程
            infer_positions.snapshot_real(slug, PID, os.path.join(ROOT, "data", slug), HEADERS, det, opens, data["generatedAt"], eq_ms=eq_ms)
        except Exception as e:  # noqa
            print(f"[{slug}] snapshot skipped: {type(e).__name__}: {e}", file=sys.stderr)
    save_archive(archive, apath)
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    write_atomic(os.path.join(ROOT, "data", slug, "data.json"), js)
    write_atomic(os.path.join(ROOT, "data", slug, "data.js"), f"window.TRADER_DATA = {js};\n")
    sm = datasets["all"]["summary"]
    print(f"[{slug}] OK trades={sm['count']} win={sm['winRate']}% pnl={sm['pnl']:.2f} open={len(opens)}")
    return data


def summarize(t, data, err=None):
    if t.get("exchange") == "bitunix":
        return bitunix.summarize(t, data, err)
    row = {"slug": t["slug"], "pid": str(t["pid"]), "name": t.get("name"), "legacySite": t.get("legacySite"), "ok": err is None, "error": err,
           "group": t.get("group"), "rank": t.get("rank"), "listCapturedAt": t.get("listCapturedAt")}
    if not data:
        return row
    de, pf = data["lead"]["detail"], data["lead"]["performance"]
    sm = data["datasets"]["all"]["summary"]
    row.update({
        "name": de.get("nickname") or t.get("name"), "avatarUrl": de.get("avatarUrl"), "status": de.get("status"),
        "portfolioType": de.get("portfolioType"), "profitSharingRate": de.get("profitSharingRate"),
        "currentCopyCount": de.get("currentCopyCount"), "maxCopyCount": de.get("maxCopyCount"),
        "aumAmount": de.get("aumAmount"), "marginBalance": de.get("marginBalance"), "copierPnl": de.get("copierPnl"),
        "copierPnlFlag": t.get("group") == "top20" and f(de.get("copierPnl")) < 0,
        "closeLeadCount": de.get("closeLeadCount"), "positionShow": data.get("positionShow"), "startTime": de.get("startTime"),
        "inferredState": (data.get("inferred") or {}).get("state"), "inferredCount": len((data.get("inferred") or {}).get("positions") or []),
        "perf": {k: {x: (pf.get(k) or {}).get(x) for x in ("roi", "pnl", "mdd", "winRate", "sharpRatio")} for k in RANGES},
        "coinTop": [[x["asset"], x["volume"]] for x in (((data["lead"].get("coinPref") or {}).get("30D") or {}).get("data") or [])[:3]],
        "trades": sm["count"], "winRate": sm["winRate"], "pnl": sm["pnl"], "retPct": sm["retPct"],
        "firstOpen": sm["firstOpen"], "lastClose": sm["lastClose"],
        "privates": [{"id": p["id"], "share": p["detail"].get("profitSharingRate"), "type": p["detail"].get("portfolioType")} for p in data.get("privateLeads") or []],
        "generatedAt": data["generatedAt"], "generatedAtText": data["generatedAtText"],
    })
    return row


def main():
    cfg = json.load(open(os.path.join(ROOT, "traders.json"), encoding="utf-8"))
    only = set(sys.argv[1:])
    prev = {}
    hp = os.path.join(ROOT, "data", "hub.json")
    if os.path.exists(hp):
        prev = {r["slug"]: r for r in json.load(open(hp, encoding="utf-8")).get("traders", [])}
    rows, ok, failed = [], 0, []
    for t in cfg["traders"]:
        slug = t["slug"]
        if only and slug not in only:
            rows.append(prev.get(slug) or summarize(t, None, "not fetched")); continue
        try:
            data = bitunix.run_trader(t) if t.get("exchange") == "bitunix" else run_trader(t)
            rows.append(summarize(t, data)); ok += 1
        except Exception as e:  # tolerate per-trader failure: keep previous files
            msg = f"{type(e).__name__}: {e}"
            print(f"[{slug}] FAILED: {msg}", file=sys.stderr)
            traceback.print_exc()
            failed.append(slug)
            old = None
            dp = os.path.join(ROOT, "data", slug, "data.json")
            if os.path.exists(dp):
                old = json.load(open(dp, encoding="utf-8"))
            rows.append(summarize(t, old, msg))
        time.sleep(1)
    now = datetime.now(TZ)
    hub = {"generatedAt": int(now.timestamp() * 1000), "generatedAtText": now.strftime("%Y/%m/%d %H:%M"), "timezone": "UTC+8", "traders": rows}
    js = json.dumps(hub, ensure_ascii=False, separators=(",", ":"))
    write_atomic(hp, js)
    write_atomic(os.path.join(ROOT, "data", "hub.js"), f"window.HUB_DATA = {js};\n")
    flagged = [r for r in rows if r.get("copierPnlFlag")]
    if flagged:
        print("[hub] FLAG top20 copierPnl turned negative (not auto-deleted): " +
              ", ".join(f"{r['slug']}={r.get('copierPnl')}" for r in flagged), file=sys.stderr)
    print(f"[hub] done ok={ok} failed={failed}")
    if ok == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
