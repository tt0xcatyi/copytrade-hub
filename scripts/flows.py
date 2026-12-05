#!/usr/bin/env python3
"""疑似注資／出金偵測 + 公開轉帳紀錄 (runs in the 2-hour workflow after fetch_all.py).

Two independent layers, both from public, no-login Binance data:

1. 官方轉帳紀錄 (ground truth): lead-portfolio/transfer-history returns the lead account's deposits/withdrawals
   (LEAD_INVEST / LEAD_DEPOSIT = 注資, LEAD_WITHDRAW = 出金, LEAD_FEE_DEPOSIT = BNB 手續費補充). Merge-only archive
   data/<slug>/transfers.json (the API caps the history at ~500 rows).
2. 殘差偵測 (cross-check / fallback), from our own snapshots (data/<slug>/positions_snapshots.json, every 2 h):
       residual = dEquity - realized PnL(fills in interval) - dUnrealized(sized positions) - known transfers
   marginBalance was verified to INCLUDE unrealized PnL (same sign as the inferred uPnL moves in 8/9 sized intervals;
   see data/<slug>/flows.json -> validation), but it is a lagged cache (unchanged for many minutes), so every
   interval gets a noise allowance. A residual is flagged only if |residual| > threshold (see THRESHOLD below).
Outputs: data/<slug>/flows.json (per trader) and data/flows.json (hub summary). Works for any trader in traders.json.
Never fabricates: with <2 snapshots the residual layer says 資料累積中; transfers still show if the API returns any.
"""
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import fetch_all as F  # noqa: E402

TZ = timezone(timedelta(hours=8))
URL = f"{F.BASE}/friendly/future/copy-trade/lead-portfolio/transfer-history"
STABLE = {"USDT", "USDC", "BUSD", "FDUSD", "USD"}
KIND = {"LEAD_INVEST": ("deposit", "注資（初始投入）"), "LEAD_DEPOSIT": ("deposit", "注資"),
        "LEAD_WITHDRAW": ("withdraw", "出金"), "LEAD_FEE_DEPOSIT": ("fee", "手續費補充")}
# ---- THRESHOLD (documented in README / UI) ----
FLOOR_U = 100.0        # never flag below 100U
PCT_EQ = 0.01          # ...or below 1% of the previous equity
LAG_MIN = 15           # equity cache lag assumed when matching official transfers to an interval
K_LAG = 0.010          # noise: equity is a lagged cache -> allow 1.0% of the sized notional (threshold = 2x noise)
FEE_RATE = 0.0005      # fees not in public fills: 0.05% of traded notional
FUND_RATE = 0.0001     # funding ~0.01% per 8h of notional
RECENT_DAYS = 7
MAX_ROWS = 60


def jload(p, default=None):
    try:
        with open(p, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:  # noqa
        return default


def jsave(p, obj):
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, p)


def tkey(r):
    return f'{r.get("acct")}|{r.get("time")}|{r.get("transType")}|{r.get("coin")}|{r.get("amount")}'


def fetch_transfers(ids, arch):
    """Incremental: stops at the first page that is already fully archived. Returns (#new, error)."""
    new, err = 0, None
    for acct in ids:
        page = 1
        while page <= 8:
            try:
                d = F.request(URL, {"portfolioId": str(acct), "pageNumber": page, "pageSize": 100}) or {}
            except Exception as e:  # noqa
                err = f"{type(e).__name__}: {e}"
                break
            lst = d.get("list") or []
            fresh = 0
            for r in lst:
                r = {**r, "acct": str(acct)}
                k = tkey(r)
                if k not in arch["rows"]:
                    arch["rows"][k] = {x: r.get(x) for x in ("time", "coin", "amount", "transType", "acct", "from", "to")}
                    fresh += 1
            new += fresh
            if len(lst) < 100 or fresh == 0:
                break
            page += 1
            time.sleep(0.5)
    return new, err


def signed(r):
    kind = KIND.get(r["transType"], ("other", r["transType"]))[0]
    if r.get("coin") not in STABLE:
        return 0.0
    a = float(r.get("amount") or 0)
    return a if kind == "deposit" else -a if kind == "withdraw" else 0.0


def analyse(slug, snaps, fills, transfers, equity_now, now_ms):
    """Residual detector. Returns dict."""
    out = {"state": "accumulating", "snapshots": len(snaps), "intervals": 0, "flags": [], "suppressed": 0,
           "matchedTransfers": 0, "checked": []}
    if len(snaps) < 2:
        return out
    out["state"] = "ok"
    snaps = sorted(snaps, key=lambda s: s.get("te") or s["t"])
    fills = sorted(fills, key=lambda x: x[3])
    last_fill = fills[-1][3] if fills else 0
    tr = [(int(r["time"]), signed(r)) for r in transfers if signed(r) != 0]
    ivs = []
    for a, b in zip(snaps, snaps[1:]):
        t0, t1 = a.get("te") or a["t"], b.get("te") or b["t"]
        if t1 - t0 < 60_000:
            continue  # snapshots minutes apart (manual runs): too short, equity cache would dominate
        eq0, eq1 = float(a.get("marginBalance") or 0), float(b.get("marginBalance") or 0)
        sized = lambda s: [p for p in s["pos"] if p[5] is not None]
        up0, up1 = sum(p[5] for p in sized(a)), sum(p[5] for p in sized(b))
        fl = [f for f in fills if t0 < f[3] <= t1]
        realized = sum(f[6] for f in fl)
        traded = sum(f[4] * f[5] for f in fl)
        lagms = LAG_MIN * 60_000
        explained = sum(v for (t, v) in tr if t0 - lagms < t <= t1 - lagms)
        unsized = [p for p in b["pos"] if p[5] is None]
        unsized_any = bool(unsized) or any(p[5] is None for p in a["pos"])
        lowerb = [p for p in a["pos"] + b["pos"] if p[4] == "中高"]
        # leakage bound of unsized positions: max qty x |mark move| (needs marks in both snapshots)
        leak, leak_known = 0.0, True
        for s_ in (b,):
            for p in s_["pos"]:
                if p[5] is not None:
                    continue
                ub = (s_.get("ub") or {}).get(f"{p[0]}|{p[1]}") or (a.get("ub") or {}).get(f"{p[0]}|{p[1]}")
                m0, m1 = (a.get("mk") or {}).get(p[0]), (s_.get("mk") or {}).get(p[0])
                if ub and m0 and m1:
                    leak += ub * abs(m1 - m0)
                else:
                    leak_known = False
        if not unsized_any:
            leak, leak_known = 0.0, True
        notional = max(sum(abs(p[2] or 0) * ((b.get("mk") or {}).get(p[0]) or p[3] or 0) for p in sized(b)),
                       sum(abs(p[2] or 0) * ((a.get("mk") or {}).get(p[0]) or p[3] or 0) for p in sized(a)))
        dt_h = (t1 - t0) / 3.6e6
        noise = FEE_RATE * traded + FUND_RATE * notional * dt_h / 8 + K_LAG * notional
        resid = (eq1 - eq0) - realized - (up1 - up0) - explained
        thr = max(FLOOR_U, PCT_EQ * max(eq0, 0), 2 * noise)
        fills_lag = (not fills) or bool(b.get("ltt") and int(b["ltt"]) > max(last_fill, 0) + 10 * 60_000 and int(b["ltt"]) > t0)
        iv = {"t0": t0, "t1": t1, "dEq": round(eq1 - eq0, 2), "realized": round(realized, 2), "dUpnl": round(up1 - up0, 2),
              "transfers": round(explained, 2), "residual": round(resid, 2), "thr": round(thr, 2), "noise": round(noise, 2),
              "leak": round(leak, 2) if leak_known else None, "unsized": len(unsized), "unsizedAny": unsized_any, "lowerBound": len(lowerb),
              "fillsLag": fills_lag, "eq0": eq0, "eq1": eq1, "up1": round(up1, 2), "stale": bool(b.get("stale"))}
        ivs.append(iv)
    out["intervals"] = len(ivs)
    for i, iv in enumerate(ivs):
        if abs(iv["transfers"]) > 0:
            out["matchedTransfers"] += 1
        r = iv["residual"]
        if abs(r) <= iv["thr"]:
            continue
        if iv["leak"] is not None and abs(r) - iv["leak"] <= iv["thr"]:
            out["suppressed"] += 1  # explained by the largest possible move of unsized positions
            continue
        nxt = ivs[i + 1] if i + 1 < len(ivs) else None
        status = "待確認" if nxt is None else "疑似"
        if nxt is not None and nxt["residual"] * r < 0 and abs(nxt["residual"]) >= 0.5 * abs(r):
            out["suppressed"] += 1  # reversal next interval = equity-cache lag, not a transfer
            continue
        if iv["unsizedAny"] and iv["leak"] is None:
            conf, why = "低", "有數量未知（信心「中」）的持倉，且缺少標記價無法估算其漏損上限"
        elif iv["fillsLag"] or iv["stale"]:
            conf, why = "低", "成交紀錄可能尚未同步（最後成交時間晚於已存成交），已實現盈虧可能漏算"
        elif iv["lowerBound"]:
            conf, why = "中", "持倉含「中高」信心（數量為下限）"
        elif iv["unsizedAny"]:
            conf, why = "中", "有數量未知的持倉，但殘差大於其漏損上限"
        elif abs(r) >= 2 * iv["thr"]:
            conf, why = "高", "所有持倉皆為高信心且殘差遠大於門檻"
        else:
            conf, why = "中", "殘差略高於門檻"
        fl_pct = round(-iv["up1"] / iv["eq1"] * 100, 1) if iv["up1"] < 0 and iv["eq1"] > 0 else 0.0
        out["flags"].append({"t0": iv["t0"], "t1": iv["t1"], "kind": "deposit" if r > 0 else "withdraw",
                             "label": "疑似注資" if r > 0 else "疑似出金", "residual": r,
                             "pctEq": round(abs(r) / iv["eq0"] * 100, 1) if iv["eq0"] > 0 else None,
                             "conf": conf, "confWhy": why, "status": status, "thr": iv["thr"], "noise": iv["noise"], "leak": iv["leak"],
                             "floatLossPct": fl_pct,
                             "topUpRisk": bool(r > 0 and fl_pct >= 10),
                             "ctx": f"區間權益 {iv['eq0']:,.0f} → {iv['eq1']:,.0f}U；已實現 {iv['realized']:+,.0f}U；推算浮盈虧變動 {iv['dUpnl']:+,.0f}U"
                                    + (f"；官方轉帳已扣除 {iv['transfers']:+,.0f}U" if iv["transfers"] else "")})
    out["checked"] = ivs[-12:]
    # empirical: does marginBalance move with unrealized PnL?  (intervals w/o unsized positions, no transfers, |dUp| > 0.2% eq)
    ev = [(iv["dEq"] - iv["realized"] - iv["transfers"], iv["dUpnl"]) for iv in ivs
          if not iv["unsizedAny"] and iv["transfers"] == 0 and iv["eq0"] > 0 and abs(iv["dUpnl"]) > 0.002 * iv["eq0"]]
    out["validation"] = {"n": len(ev), "sameSign": sum(1 for a, b in ev if a * b > 0)}
    return out


def build_events(rows, snaps, equity_now, now_ms):
    snaps = sorted(snaps, key=lambda s: s.get("te") or s["t"])
    ev = []
    for r in sorted(rows, key=lambda r: -int(r["time"]))[:MAX_ROWS * 2]:
        kind, label = KIND.get(r["transType"], ("other", r["transType"]))
        usd = signed(r)
        amt = float(r.get("amount") or 0)
        e = {"t": int(r["time"]), "type": r["transType"], "kind": kind, "label": label, "coin": r.get("coin"), "amount": amt,
             "usd": amt if r.get("coin") in STABLE else None}
        if kind in ("deposit", "withdraw") and r.get("coin") in STABLE:
            after = next((s for s in snaps if e["t"] + LAG_MIN * 60_000 <= (s.get("te") or s["t"]) <= e["t"] + 3 * 3.6e6), None)
            if after is not None:
                eq_after = float(after.get("marginBalance") or 0)
                eq_before = eq_after - usd
                e["eqBefore"] = round(max(eq_before, 0), 2)
                e["pct"] = round(amt / eq_before * 100, 1) if eq_before > 1 else None
                e["pctBasis"] = "snap"
            elif equity_now and equity_now > 0:
                e["pct"] = round(amt / equity_now * 100, 1)
                e["pctBasis"] = "now"
            near = min(snaps, key=lambda s: abs((s.get("te") or s["t"]) - e["t"]), default=None) if snaps else None
            if near is not None and abs((near.get("te") or near["t"]) - e["t"]) <= 3 * 3.6e6:
                up = sum(p[5] for p in near["pos"] if p[5] is not None)
                eqn = float(near.get("marginBalance") or 0)
                e["floatLossPct"] = round(-up / eqn * 100, 1) if up < 0 and eqn > 0 else 0.0
                e["floatLossBasis"] = "推算（快照）" if near.get("state") != "real" else "公開持倉"
                e["topUpRisk"] = bool(kind == "deposit" and e["floatLossPct"] >= 10)
        ev.append(e)
    return ev[:MAX_ROWS]


def window_totals(rows, now_ms):
    res = {}
    for name, days in (("d7", 7), ("d30", 30), ("d120", 120)):
        lo = now_ms - days * 86400_000
        dep = [r for r in rows if r["transType"] in ("LEAD_DEPOSIT", "LEAD_INVEST") and r.get("coin") in STABLE and int(r["time"]) >= lo]
        wd = [r for r in rows if r["transType"] == "LEAD_WITHDRAW" and r.get("coin") in STABLE and int(r["time"]) >= lo]
        res[name] = {"depN": len(dep), "dep": round(sum(float(r["amount"]) for r in dep), 2), "wdN": len(wd),
                     "wd": round(sum(float(r["amount"]) for r in wd), 2)}
        res[name]["net"] = round(res[name]["dep"] - res[name]["wd"], 2)
    return res


def run(t, now_ms):
    slug = t["slug"]
    d = os.path.join(ROOT, "data", slug)
    if not os.path.isdir(d):
        return None
    apath = os.path.join(d, "transfers.json")
    arch = jload(apath, {"note": "Merge-only archive of public transfer-history rows (API keeps ~500).", "rows": {}})
    ids = [str(t["pid"])] + [str(x) for x in (t.get("privateIds") or [])]
    new, err = fetch_transfers(ids, arch)
    arch["fetchedAt"] = now_ms
    if new or not os.path.exists(apath):
        jsave(apath, arch)
    rows = list(arch["rows"].values())
    data = jload(os.path.join(d, "data.json"), {}) or {}
    eq_now = float(((data.get("lead") or {}).get("detail") or {}).get("marginBalance") or 0)
    snaps = (jload(os.path.join(d, "positions_snapshots.json"), {}) or {}).get("snapshots") or []
    fills = list(((jload(os.path.join(d, "orders_archive.json"), {}) or {}).get("orders") or {}).values())
    res = analyse(slug, snaps, fills, rows, eq_now, now_ms)
    ev = build_events(rows, snaps, eq_now, now_ms)
    lo = now_ms - RECENT_DAYS * 86400_000
    out = {"slug": slug, "generatedAt": now_ms, "generatedAtText": datetime.fromtimestamp(now_ms / 1000, TZ).strftime("%Y/%m/%d %H:%M"),
           "equity": eq_now, "transfers": {"archived": len(rows), "newThisRun": new, "error": err, "first": min((int(r["time"]) for r in rows), default=None),
                                          "last": max((int(r["time"]) for r in rows), default=None), "totals": window_totals(rows, now_ms), "events": ev},
           "residual": res, "recentDays": RECENT_DAYS,
           "params": {"floorU": FLOOR_U, "pctEq": PCT_EQ, "lagMin": LAG_MIN, "kLag": K_LAG, "feeRate": FEE_RATE, "fundRate": FUND_RATE}}
    jsave(os.path.join(d, "flows.json"), out)
    rec_t = [e for e in ev if e["t"] >= lo and e["kind"] in ("deposit", "withdraw")]
    rec_f = [f for f in res["flags"] if f["t1"] >= lo]
    sm = {"recent": len(rec_t), "recentFlags": len(rec_f), "state": res["state"], "snapshots": res["snapshots"], "transfersArchived": len(rows),
          "net7": out["transfers"]["totals"]["d7"]["net"], "dep7": out["transfers"]["totals"]["d7"]["dep"], "wd7": out["transfers"]["totals"]["d7"]["wd"],
          "topUp": any(e.get("topUpRisk") for e in rec_t) or any(f["topUpRisk"] for f in rec_f),
          "last": next(({"t": e["t"], "kind": e["kind"], "amount": e["amount"]} for e in ev if e["kind"] in ("deposit", "withdraw")), None)}
    print(f"[{slug}] transfers={len(rows)} (+{new}) snapshots={len(snaps)} intervals={res['intervals']} flags={len(res['flags'])} suppressed={res['suppressed']} recent={len(rec_t)}")
    return sm


def main():
    tl = json.load(open(os.path.join(ROOT, "traders.json"), encoding="utf-8"))
    tl = tl["traders"] if isinstance(tl, dict) else tl
    now_ms = int(time.time() * 1000)
    summary = {}
    prev = jload(os.path.join(ROOT, "data", "flows.json"), {}) or {}
    for t in tl:
        try:
            if t.get("exchange") == "bitunix":  # Bitunix：官方只公開『累計淨入金』，走 bitunix.run_flows
                sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
                import bitunix
                r = bitunix.run_flows(t, now_ms)
            else:
                r = run(t, now_ms)
            if r:
                summary[t["slug"]] = r
        except Exception as e:  # noqa  one trader failing must not stop the rest
            print(f"[{t['slug']}] flows skipped: {type(e).__name__}: {e}", file=sys.stderr)
            if t["slug"] in (prev.get("traders") or {}):
                summary[t["slug"]] = prev["traders"][t["slug"]]
    out = {"generatedAt": now_ms, "generatedAtText": datetime.fromtimestamp(now_ms / 1000, TZ).strftime("%Y/%m/%d %H:%M"), "traders": summary}
    jsave(os.path.join(ROOT, "data", "flows.json"), out)
    print(f"[flows] wrote {len(summary)} traders")


if __name__ == "__main__":
    main()
