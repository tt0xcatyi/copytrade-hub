"""推算持倉 (inferred open positions) for lead portfolios that hide positions (positionShow=false).

Public, no-login Binance data used:
  * lead-portfolio/order-history  - every fill (symbol, side, positionSide, qty, avgPrice, time). The API only
    returns a rolling window (~60 days, or ~900 rows for very active traders), so every run MERGES the fills
    into data/<slug>/orders_archive.json (never deleted) and the replay window grows over time.
  * lead-portfolio/position-history - rows with status "Partially Closed" are positions that are still open
    (Binance only marks them "All Closed" when fully closed); "All Closed" rows give flat anchors.
  * fapi premiumIndex mark prices - to value the inferred positions.
Method: per (symbol, positionSide) replay fills with average-cost accounting from the last point where the
position is known to be flat (an All Closed time or the open time of a Partially Closed row) inside the window.
Validated against Eth孫滿倉's copy positions on 2026-12-02/03 (entries within ~0.1%).
"""
from datetime import datetime, timezone
import json
import os
import time
import urllib.request

MARK_URLS = ["https://www.binance.com/fapi/v1/premiumIndex", "https://fapi.binance.com/fapi/v1/premiumIndex"]
ORDER_URL = "https://www.binance.com/bapi/futures/v1/friendly/future/copy-trade/lead-portfolio/order-history"
SNAP_KEEP = 2000  # hot file cap; older snapshots are offloaded merge-only into snapshots_archive/<YYYY-MM>.json (never deleted)


def _archive_overflow_snapshots(data_dir, overflow):
    """Merge-only archival of snapshots exceeding SNAP_KEEP into data/<slug>/snapshots_archive/<YYYY-MM>.json."""
    if not overflow:
        return
    arch_dir = os.path.join(data_dir, "snapshots_archive")
    os.makedirs(arch_dir, exist_ok=True)
    by_month = {}
    for s in overflow:
        ts = s.get("t") or s.get("te") or 0
        ym = datetime.fromtimestamp(ts / 1000, timezone.utc).strftime("%Y-%m") if ts else "unknown"
        by_month.setdefault(ym, []).append(s)
    for ym, rows in by_month.items():
        path = os.path.join(arch_dir, f"{ym}.json")
        existing = {"note": "Merge-only monthly archive of historical position snapshots. Rows are never removed.", "snapshots": []}
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                existing = json.load(fh)
        by_t = {s.get("t"): s for s in existing.get("snapshots") or [] if s.get("t") is not None}
        for s in rows:
            t_key = s.get("t")
            if t_key is not None:
                by_t[t_key] = s
        existing["snapshots"] = sorted(by_t.values(), key=lambda x: x.get("t") or 0)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(existing, fh, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)


def append_snapshot(data_dir, note, snap_obj):
    """Append a snapshot without ever losing history; overflow moves merge-only into snapshots_archive/."""
    sp = os.path.join(data_dir, "positions_snapshots.json")
    snaps = {"note": note, "snapshots": []}
    if os.path.exists(sp):
        with open(sp, encoding="utf-8") as fh:
            snaps = json.load(fh)
    snaps.setdefault("snapshots", []).append(snap_obj)
    if len(snaps["snapshots"]) > SNAP_KEEP:
        overflow = snaps["snapshots"][:-SNAP_KEEP]
        _archive_overflow_snapshots(data_dir, overflow)
        snaps["snapshots"] = snaps["snapshots"][-SNAP_KEEP:]
    with open(sp + ".tmp", "w", encoding="utf-8") as fh:
        json.dump(snaps, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(sp + ".tmp", sp)
    return snaps


def _post(url, body, headers):
    last = None
    for a in range(3):
        try:
            req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=30) as r:
                p = json.loads(r.read().decode())
            if p.get("code") != "000000":
                raise RuntimeError(f"Binance {p.get('code')}: {p.get('message')}")
            return p.get("data") or {}
        except Exception as e:  # noqa
            last = e
            time.sleep((15 if "90801003" in str(e) else 2) * (a + 1))  # 90801003 = 幣安限流
    raise last


def fetch_orders(pid, headers, known=(), max_pages=40):
    """Newest first. Stops early once a whole page is already archived (incremental, avoids rate limits)."""
    rows, page, total = [], 1, None
    while page <= max_pages:
        d = _post(ORDER_URL, {"portfolioId": pid, "pageNumber": page, "pageSize": 50}, headers)
        lst = d.get("list") or []
        total = d.get("total", total)
        rows += lst
        if not lst or len(lst) < 50 or (total is not None and len(rows) >= total):
            break
        if known and all(okey(o) in known for o in lst):
            break
        page += 1
        time.sleep(1.0)
    return rows, total


_marks = None


def marks(headers):
    global _marks
    if _marks is not None:
        return _marks
    for u in MARK_URLS:
        try:
            req = urllib.request.Request(u, headers={"User-Agent": headers.get("User-Agent", "Mozilla/5.0")})
            with urllib.request.urlopen(req, timeout=30) as r:
                _marks = {x["symbol"]: float(x["markPrice"]) for x in json.loads(r.read().decode())}
                return _marks
        except Exception:
            continue
    _marks = {}
    return _marks


def refresh_marks(headers):
    """Drop the per-run cache and fetch fresh mark prices (used right after the lead detail so equity and marks share a timestamp)."""
    global _marks
    _marks = None
    return marks(headers)


def okey(o):
    return f"{o['symbol']}|{o['side']}|{o['positionSide']}|{o['orderUpdateTime']}|{o['executedQty']}|{o['avgPrice']}"


def merge_orders(path, live):
    arch = {"note": "Merge-only archive of public order-history fills. Rows are never removed.", "orders": {}}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            arch = json.load(fh)
    added = 0
    for o in live:
        k = okey(o)
        if k not in arch["orders"]:
            arch["orders"][k] = [o["symbol"], o["side"], o["positionSide"], o["orderUpdateTime"], float(o["executedQty"]),
                                 float(o["avgPrice"]), round(float(o.get("totalPnl") or 0), 6), o.get("type")]
            added += 1
    arch["orders"] = dict(sorted(arch["orders"].items(), key=lambda kv: kv[1][3]))
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(arch, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
    return arch, added


def replay(fills):
    """fills sorted by time. Returns qty, avg entry, first open time of current lot, deficit flag."""
    qty = cost = 0.0
    first = None
    deficit = False
    for f in fills:
        q, px = f["q"], f["px"]
        if f["open"]:
            if qty <= 1e-12:
                qty, cost, first = 0.0, 0.0, f["t"]
            qty += q
            cost += q * px
        else:
            if qty > 1e-12:
                avg = cost / qty
                take = min(q, qty)
                qty -= take
                cost -= take * avg
                if q - take > 1e-9 * max(1.0, q):
                    deficit = True
            else:
                deficit = True
    if qty <= 1e-9 * 1:
        return 0.0, None, None, deficit
    return qty, cost / qty, first, deficit


def infer(slug, pid, data_dir, headers, pos_rows, detail, now_ms, eq_ms=None):
    """Returns the `inferred` dict for data.json (and appends a snapshot)."""
    os.makedirs(data_dir, exist_ok=True)  # 新帶單員第一次執行時資料夾還不存在
    apath = os.path.join(data_dir, "orders_archive.json")
    known = set()
    if os.path.exists(apath):
        with open(apath, encoding="utf-8") as fh:
            known = set(json.load(fh).get("orders", {}).keys())
    stale = None
    try:
        live, total = fetch_orders(pid, headers, known)
    except Exception as e:  # 抓不到最新成交時，用已保存的成交紀錄推算並標示
        if not known:
            raise
        live, total, stale = [], None, f"{type(e).__name__}: {e}"
        print(f"[{slug}] order-history fetch failed, using archive: {stale}")
    arch, added = merge_orders(apath, live)
    fills = [{"sym": v[0], "ps": v[2], "t": v[3], "q": v[4], "px": v[5], "open": (v[1] == "BUY") == (v[2] == "LONG")}
             for v in arch["orders"].values()]
    W = min((f["t"] for f in fills), default=now_ms)
    M = marks(headers)
    by_key = {}
    for f in fills:
        by_key.setdefault((f["sym"], f["ps"]), []).append(f)
    last_lev = {}
    closes = {}
    partial = {}
    for r in sorted(pos_rows, key=lambda r: int(r.get("updateTime") or r.get("opened") or 0)):
        k = (r["symbol"], "LONG" if r.get("side") == "Long" else "SHORT")
        last_lev[r["symbol"]] = r.get("leverage")
        if r.get("status") == "All Closed" and r.get("closed"):
            closes[k] = max(closes.get(k, 0), int(r["closed"]))
        elif r.get("status") != "All Closed":
            partial[k] = r
    out = []
    for k in set(by_key) | set(partial):
        sym, ps = k
        fl = sorted(by_key.get(k, []), key=lambda f: f["t"])
        pr = partial.get(k)
        anchor = None
        if pr and int(pr["opened"]) >= W:
            anchor = int(pr["opened"]) - 1
        elif not pr and closes.get(k, 0) >= W:
            anchor = closes[k]
        seg = [f for f in fl if anchor is None or f["t"] > anchor]
        qty, avg, first, deficit = replay(seg)
        lev = (pr or {}).get("leverage") or last_lev.get(sym)
        row = {"symbol": sym, "side": "Long" if ps == "LONG" else "Short", "leverage": lev,
               "levBasis": "position-history" if pr else ("同幣種最近一次槓桿（推測）" if lev else None)}
        if pr and anchor is None:
            # 開倉早於成交紀錄視窗：確定仍持倉，但剩餘數量無法精確重建
            row.update({"confidence": "中", "qty": None, "entry": float(pr["avgCost"]), "opened": int(pr["opened"]),
                        "basis": f"幣安倉位歷史狀態為「部分平倉」（{pr.get('status')}），代表仍持倉；開倉早於可取得的成交紀錄，剩餘數量無法精確推算",
                        "closedVolume": float(pr.get("closedVolume") or 0), "maxOpenInterest": float(pr.get("maxOpenInterest") or 0)})
        elif qty > 0 and not deficit:
            exact = anchor is not None
            row.update({"confidence": "高" if exact else "中高", "qty": round(qty, 8), "entry": avg, "opened": first,
                        "qtyIsLowerBound": not exact,
                        "basis": ("成交紀錄從確定空倉的時點重播（" + ("部分平倉單的開倉時間" if pr else "上一筆完全平倉") + "之後所有成交）") if exact
                        else "視窗內的開倉成交扣掉平倉成交後仍有餘量；視窗前若另有未動過的舊倉，數量可能更大"})
        else:
            continue
        mp = M.get(sym)
        row["mark"] = mp
        if mp and row["entry"]:
            sgn = 1 if ps == "LONG" else -1
            chg = (mp - row["entry"]) / row["entry"] * sgn * 100
            row["chgPct"] = round(chg, 3)
            try:
                row["roePct"] = round(chg * float(lev), 2) if lev else None
            except (TypeError, ValueError):
                row["roePct"] = None
            if row.get("qty"):
                row["notional"] = round(row["qty"] * mp, 2)
                row["upnl"] = round((mp - row["entry"]) * row["qty"] * sgn, 2)
                try:
                    row["margin"] = round(row["notional"] / float(lev), 2) if lev else None
                except (TypeError, ValueError):
                    row["margin"] = None
        out.append(row)
    out.sort(key=lambda r: -(r.get("notional") or 0))
    mb = float(detail.get("marginBalance") or 0)
    sized = [r for r in out if r.get("notional")]
    summary = {
        "count": len(out), "sizedCount": len(sized),
        "notional": round(sum(r["notional"] for r in sized), 2),
        "upnl": round(sum(r.get("upnl") or 0 for r in sized), 2),
        "margin": round(sum(r.get("margin") or 0 for r in sized), 2),
        "marginBalance": mb,
        "effLev": round(sum(r["notional"] for r in sized) / mb, 2) if mb > 0 and sized else None,
    }
    if out:
        state = "open"
    elif mb <= 0:
        state = "flat_proven"   # 權益為 0 且無任何未平倉跡象
    elif fills:
        state = "none_detected"
    else:
        state = "unknown"
    inferred = {"generatedAt": now_ms, "windowStart": W, "ordersArchived": len(arch["orders"]), "ordersAddedThisRun": added,
                "apiOrderTotal": total, "ordersStale": stale, "state": state, "positions": out, "summary": summary,
                "lastTradeTime": detail.get("lastTradeTime")}
    # snapshot archive (merge-only; overflow offloaded to snapshots_archive/<YYYY-MM>.json, never deleted)
    snaps = append_snapshot(
        data_dir,
        "2-hourly snapshots of inferred positions (推算持倉).",
        {"t": now_ms, "te": eq_ms or now_ms, "state": state, "marginBalance": mb, "ltt": detail.get("lastTradeTime"),
         "stale": bool(stale),
         "mk": {r["symbol"]: r["mark"] for r in out if r.get("mark")},
         "ub": {f'{r["symbol"]}|{r["side"]}': r.get("maxOpenInterest") for r in out if not r.get("qty") and r.get("maxOpenInterest")},
         "pos": [[r["symbol"], r["side"], r.get("qty"), round(r["entry"], 8) if r.get("entry") else None, r["confidence"], r.get("upnl")] for r in out]},
    )
    # changes vs previous snapshot
    if len(snaps["snapshots"]) >= 2:
        prev = {(p[0], p[1]) for p in snaps["snapshots"][-2]["pos"]}
        cur = {(p[0], p[1]) for p in snaps["snapshots"][-1]["pos"]}
        inferred["changes"] = {"since": snaps["snapshots"][-2]["t"], "opened": sorted(cur - prev), "closed": sorted(prev - cur)}
    print(f"[{slug}] inferred state={state} positions={len(out)} orders_arch={len(arch['orders'])} (+{added}) window_from={W}")
    return inferred


def snapshot_real(slug, pid, data_dir, headers, detail, opens, now_ms, eq_ms=None):
    """Snapshot for traders whose positions ARE public (positionShow=true): real positions + equity, plus the fill archive
    (needed for realized PnL when reconciling equity changes in scripts/flows.py). Never raises into the main flow."""
    apath = os.path.join(data_dir, "orders_archive.json")
    known = set()
    if os.path.exists(apath):
        with open(apath, encoding="utf-8") as fh:
            known = set(json.load(fh).get("orders", {}).keys())
    stale = None
    try:
        live, _ = fetch_orders(pid, headers, known)
    except Exception as e:  # noqa
        live, stale = [], f"{type(e).__name__}: {e}"
    merge_orders(apath, live)
    M = marks(headers)
    pos = []
    mk = {}
    for p in opens or []:
        try:
            q = abs(float(p.get("positionAmount") or 0))
            ps = p.get("positionSide")
            side = "Long" if (ps == "LONG" or (ps == "BOTH" and float(p.get("positionAmount")) > 0)) else "Short"
            pos.append([p["symbol"], side, q, float(p.get("entryPrice") or 0), "高", round(float(p.get("unrealizedProfit") or 0), 2)])
            if M.get(p["symbol"]):
                mk[p["symbol"]] = M[p["symbol"]]
        except (TypeError, ValueError, KeyError):
            continue
    mb = float(detail.get("marginBalance") or 0)
    append_snapshot(
        data_dir,
        "2-hourly snapshots (equity + open positions).",
        {"t": now_ms, "te": eq_ms or now_ms, "state": "real" if pos else "real_flat", "marginBalance": mb,
         "ltt": detail.get("lastTradeTime"), "stale": bool(stale), "mk": mk, "ub": {}, "pos": pos},
    )
    print(f"[{slug}] snapshot(real) equity={mb:.0f} positions={len(pos)} orders_stale={bool(stale)}")
