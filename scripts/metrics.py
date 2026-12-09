#!/usr/bin/env python3
"""Normalized financial metrics & data quality engine (Copytrade Hub v2).

Reads local data/<slug>/* files only (never touches the network). Standard library only.
Runs in the 2-hour pipeline AFTER scripts/flows.py and BEFORE scripts/kangdan.py.

Outputs:
  - data/<slug>/metrics.json   Unified schema for both Binance and Bitunix traders
  - data/metrics_hub.json      Normalized overview, freshness, status, and top20 disclosure

Principles:
  - Never fabricates missing data: unavailable metrics emit {value: None, basis: "na", reason: ...}.
  - Daily TWR reconstruction passes a strict verification gate before emitting Sharpe/Sortino/Calmar/MaxDD.
  - Default trade scope is fully closed trades ("closed"); partial closes are separated ("withPartial").
  - Removes margin-weighted retPct as a return rate; monthly reports use PnL (USD) + monthly TWR [inferred].
  - Unifies monthly boundary to UTC+8 (Bitunix UTC+0 source boundary is explicitly annotated).
"""
from datetime import datetime, timedelta, timezone
import glob
import json
import math
import os
import statistics
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ8 = timezone(timedelta(hours=8))
UTC = timezone.utc
DAY_MS = 86_400_000
STABLE = {"USDT", "USDC", "BUSD", "FDUSD", "USD"}
TRANSFERS_TRUNCATION_CAP = 490  # Binance transfer-history API caps at ~500 rows
START_EQUITY_ERR_MAX = 0.10     # 10% max mismatch vs initial LEAD_INVEST
MIN_RISK_DAYS = 30              # Sharpe / Sortino / Vol sample gate
MIN_SORTINO_DOWN_DAYS = 5
MIN_CALMAR_ANNUAL_DAYS = 90
MIN_ROLLING_DAYS = 60

HOLD_BINS = [
    ("<1h", 60),
    ("1-4h", 240),
    ("4-12h", 720),
    ("12-24h", 1440),
    ("1-3天", 4320),
    (">3天", float("inf")),
]

LEV_BINS = [
    ("1-3x", 1, 3),
    ("4-5x", 4, 5),
    ("6-10x", 6, 10),
    ("11-19x", 11, 19),
    ("20-49x", 20, 49),
    ("≥50x", 50, 10000),
]


def fnum(x, default=0.0):
    try:
        if x is None or x == "":
            return default
        v = float(x)
        return default if (math.isnan(v) or math.isinf(v)) else v
    except (TypeError, ValueError):
        return default


def jload(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def write_atomic(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def utc_day(ms):
    return datetime.fromtimestamp(ms / 1000, UTC).strftime("%Y-%m-%d")


def tz8_day(ms):
    return datetime.fromtimestamp(ms / 1000, TZ8).strftime("%Y-%m-%d")


def tz8_month(ms):
    return datetime.fromtimestamp(ms / 1000, TZ8).strftime("%Y-%m")


def day_to_ms_utc(dstr):
    y, m, d = (int(p) for p in dstr.split("-"))
    return int(datetime(y, m, d, tzinfo=UTC).timestamp() * 1000)


def day_diff(d1, d2):
    return (day_to_ms_utc(d2) - day_to_ms_utc(d1)) // DAY_MS


def count_all_snapshots(data_dir, exchange):
    """Count snapshots across both hot file and merge-only monthly snapshots_archive/."""
    if exchange == "bitunix":
        snaps = (jload(os.path.join(data_dir, "snapshots.json"), {}) or {}).get("snapshots") or []
        return len(snaps)
    hot = (jload(os.path.join(data_dir, "positions_snapshots.json"), {}) or {}).get("snapshots") or []
    ts_set = {s.get("t") for s in hot if s.get("t") is not None}
    for p in glob.glob(os.path.join(data_dir, "snapshots_archive", "*.json")):
        arch = (jload(p, {}) or {}).get("snapshots") or []
        for s in arch:
            if s.get("t") is not None:
                ts_set.add(s.get("t"))
    return max(len(ts_set), len(hot))


def wilson_95(wins, n):
    """Wilson score 95% confidence interval (in %) for win rate."""
    if n <= 0:
        return None
    z = 1.959963984540054
    p = wins / n
    denom = 1.0 + z * z / n
    center = (p + z * z / (2 * n)) / denom
    margin = z * math.sqrt((p * (1.0 - p) + z * z / (4 * n)) / n) / denom
    return [round(max(0.0, center - margin) * 100, 1), round(min(1.0, center + margin) * 100, 1)]


def weighted_percentile(pairs, q):
    """pairs = [(value, weight), ...], q in [0, 1]."""
    clean = sorted((v, w) for v, w in pairs if v is not None and w > 0)
    if not clean:
        return None
    total_w = sum(w for _, w in clean)
    target = total_w * q
    acc = 0.0
    for v, w in clean:
        acc += w
        if acc >= target:
            return round(v, 2)
    return round(clean[-1][0], 2)


def na_metric(reason):
    return {"value": None, "basis": "na", "reason": reason}


# ---------------- Daily Series & TWR Reconstruction ----------------

def build_binance_series(t_cfg, data, data_dir):
    det = data["lead"]["detail"]
    pid = str(t_cfg["pid"])
    pts = (data["lead"].get("charts") or {}).get("PNL_365D") or []
    eq_now = fnum(det.get("marginBalance"))
    start_ms = det.get("startTime")
    start_day = utc_day(start_ms) if start_ms else None
    gen_ms = data.get("generatedAt") or 0

    tr_arch = jload(os.path.join(data_dir, "transfers.json"), {}) or {}
    tr_all = list((tr_arch.get("rows") or {}).values())
    tr_count = len(tr_all)
    tr_truncated = tr_count >= TRANSFERS_TRUNCATION_CAP

    # Deduplicate PNL_365D by UTC day (keeping the latest timestamp point per UTC day)
    by_day = {}
    for ts, val in sorted(pts, key=lambda x: x[0]):
        by_day[utc_day(ts)] = (int(ts), fnum(val))
    all_days = sorted(by_day.keys())

    if not all_days:
        return [], {
            "twrStatus": "failed",
            "twrValid": False,
            "twrReason": "缺少官方 PNL 日序列，無法重建 TWR",
            "transfersCount": tr_count,
            "transfersTruncated": tr_truncated,
            "diagnostics": {},
        }

    first_chart_day = all_days[0]
    last_chart_ts = by_day[all_days[-1]][0]
    cutoff_ms = max(last_chart_ts, gen_ms)
    window_truncated_365 = bool(start_day and start_day < first_chart_day)

    if start_day and not window_truncated_365:
        active_days = [d for d in all_days if d >= start_day]
    else:
        active_days = list(all_days)
        # If start_day is missing, trim leading all-zero padding
        if not start_day:
            nz = next((i for i, d in enumerate(active_days) if abs(by_day[d][1]) > 1e-9), 0)
            active_days = active_days[nz:]

    if not active_days:
        return [], {
            "twrStatus": "failed",
            "twrValid": False,
            "twrReason": "帶單起始日後尚無有效日序列點",
            "transfersCount": tr_count,
            "transfersTruncated": tr_truncated,
            "diagnostics": {},
        }

    first_active_ms = day_to_ms_utc(active_days[0])

    # Filter transfers to main portfolio, stablecoins, within [first_active_ms, cutoff_ms]
    flows_by_day = {}
    wflows_by_day = {}  # Modified Dietz weighted flow sum: sum(f_i * w_i)
    invest_rows = []
    for r in tr_all:
        if str(r.get("acct")) != pid or r.get("coin") not in STABLE:
            continue
        ts = int(r.get("time") or 0)
        tt = r.get("transType")
        amt = fnum(r.get("amount"))
        if tt == "LEAD_INVEST":
            invest_rows.append((ts, utc_day(ts), amt))
        if ts < first_active_ms or ts > cutoff_ms:
            continue
        day = utc_day(ts)
        if tt in ("LEAD_INVEST", "LEAD_DEPOSIT"):
            signed = amt
        elif tt == "LEAD_WITHDRAW":
            signed = -amt
        else:
            continue  # LEAD_FEE_DEPOSIT / LEAD_PORTFOLIO_CLOSE etc.
        ms_in_day = ts - day_to_ms_utc(day)
        w = max(0.0, min(1.0, (DAY_MS - ms_in_day) / DAY_MS))
        flows_by_day[day] = flows_by_day.get(day, 0.0) + signed
        wflows_by_day[day] = wflows_by_day.get(day, 0.0) + signed * w

    invest_rows.sort()
    first_inv_day = invest_rows[0][1] if invest_rows else None
    first_inv_sum = sum(a for _, d, a in invest_rows if d == first_inv_day) if first_inv_day else None

    # Build dPnL and backward-reconstruct E_end
    n = len(active_days)
    raw_rows = []
    prev_pnl = 0.0
    for d in active_days:
        cum_pnl = by_day[d][1]
        dpnl = cum_pnl - prev_pnl
        prev_pnl = cum_pnl
        raw_rows.append({
            "d": d,
            "dPnL": round(dpnl, 4),
            "cumPnL": round(cum_pnl, 4),
            "flow": round(flows_by_day.get(d, 0.0), 4),
            "_wflow": wflows_by_day.get(d, 0.0),
        })

    eq_edges = [0.0] * (n + 1)
    eq_edges[n] = eq_now
    for i in range(n - 1, -1, -1):
        eq_edges[i] = eq_edges[i + 1] - raw_rows[i]["dPnL"] - raw_rows[i]["flow"]

    pre_start_eq = eq_edges[0]
    min_eq_end = min(eq_edges[1:]) if n else 0.0

    # Verification gate checks
    fail_reasons = []
    start_err_pct = None

    if eq_now <= 0:
        fail_reasons.append("目前帶單權益為 0（帳戶歸零或已提空），無法向前回推路徑")
    if min_eq_end <= 0:
        fail_reasons.append(
            f"反推每日權益路徑出現負值（最低 {min_eq_end:,.1f}U），通常因單日大額出入金與日內盈虧順序無法在日頻資料區分"
        )
    if not window_truncated_365:
        if first_inv_sum and first_inv_sum > 0:
            start_err_pct = abs(pre_start_eq) / first_inv_sum
            if start_err_pct > START_EQUITY_ERR_MAX:
                fail_reasons.append(
                    f"反推期初權益偏差 {start_err_pct * 100:.1f}%（超過 10% 驗證門檻；反推啟動前餘額 {pre_start_eq:+,.1f}U vs 首筆投入 {first_inv_sum:,.1f}U）"
                )
        elif abs(pre_start_eq) > max(100.0, eq_now * 0.1):
            fail_reasons.append("缺少首筆 LEAD_INVEST 轉帳紀錄以核對期初權益")
    else:
        if pre_start_eq <= 0:
            fail_reasons.append(
                f"365D 視窗起點反推權益非正值（{pre_start_eq:,.1f}U），無法可靠重建"
            )

    # Compute candidate daily returns r_d using Modified Dietz
    bad_denom_days = 0
    intraday_adj_days = 0
    cand_r = []
    for i, row in enumerate(raw_rows):
        e_prev = eq_edges[i]
        fl = row["flow"]
        wfl = row["_wflow"]
        if i == 0 and not window_truncated_365:
            # On start day, capital starts when LEAD_INVEST arrives; treat initial capital as e_prev + fl
            denom = e_prev + fl
        else:
            denom = e_prev + wfl
            # Profit-funded withdrawal safeguard (GIPS large-flow rule): if a withdrawal exceeds e_prev
            # or shrinks the denominator below 50% of e_prev on a positive-PnL day, profit had to be
            # earned on e_prev prior to withdrawal; use e_prev to prevent artificial return blow-up.
            if fl < 0 and e_prev > 0 and (abs(fl) >= e_prev or (row["dPnL"] > 0 and denom < 0.5 * e_prev)):
                denom = e_prev
                intraday_adj_days += 1
            elif denom <= 0 and e_prev > 0 and eq_edges[i + 1] > 0:
                denom = e_prev + 0.5 * fl
                intraday_adj_days += 1
        if denom <= 0:
            bad_denom_days += 1
            cand_r.append(None)
        else:
            r = row["dPnL"] / denom
            if r <= -0.9999:
                bad_denom_days += 1
                cand_r.append(None)
            else:
                cand_r.append(r)

    if bad_denom_days > 0:
        fail_reasons.append(f"有 {bad_denom_days} 個交易日 Modified Dietz 分母 ≤ 0 或單日報酬 ≤ -100%")

    if fail_reasons:
        twr_status = "failed"
        twr_valid = False
        twr_reason = "無法可靠重建：" + "；".join(fail_reasons)
    elif tr_truncated:
        twr_status = "truncated"
        twr_valid = False
        twr_reason = f"轉帳紀錄已達幣安 API 上限（{tr_count} 筆 ≥ {TRANSFERS_TRUNCATION_CAP}），早期出入金可能截斷，依規則降級不輸出自算 TWR 指標"
    else:
        twr_status = "verified"
        twr_valid = True
        if window_truncated_365:
            twr_reason = "推算（已驗證，涵蓋近 365 日視窗；帶單起始日早於 365 日）"
        else:
            twr_reason = (
                f"推算（已驗證；反推期初誤差 {start_err_pct * 100:.1f}% ≤ 10%，路徑全程權益為正）"
                if start_err_pct is not None
                else "推算（已驗證；路徑全程權益為正）"
            )

    series = []
    idx = 1.0
    peak = 1.0
    for i, row in enumerate(raw_rows):
        eq_end = round(eq_edges[i + 1], 4)
        if twr_valid and cand_r[i] is not None:
            r_val = cand_r[i]
            idx = idx * (1.0 + r_val)
            if idx > peak:
                peak = idx
            dd = (peak - idx) / peak if peak > 0 else 0.0
            series.append({
                "d": row["d"],
                "dPnL": row["dPnL"],
                "cumPnL": row["cumPnL"],
                "flow": row["flow"],
                "equity": eq_end,
                "r": round(r_val, 6),
                "idx": round(idx, 6),
                "dd": round(-dd * 100, 4),
            })
        else:
            series.append({
                "d": row["d"],
                "dPnL": row["dPnL"],
                "cumPnL": row["cumPnL"],
                "flow": row["flow"],
                "equity": eq_end if not fail_reasons else None,
                "r": None,
                "idx": None,
                "dd": None,
            })

    diag = {
        "minEquity": round(min_eq_end, 2),
        "preStartEquity": round(pre_start_eq, 2),
        "firstInvest": round(first_inv_sum, 2) if first_inv_sum is not None else None,
        "startErrorPct": round(start_err_pct * 100, 2) if start_err_pct is not None else None,
        "windowTruncated365": window_truncated_365,
        "badDenomDays": bad_denom_days,
        "intradayFlowAdjustedDays": intraday_adj_days,
    }
    return series, {
        "twrStatus": twr_status,
        "twrValid": twr_valid,
        "twrReason": twr_reason,
        "transfersCount": tr_count,
        "transfersTruncated": tr_truncated,
        "diagnostics": diag,
    }


def build_bitunix_series(data):
    rows = data.get("daily") or []
    if not rows:
        return [], {
            "twrStatus": "failed",
            "twrValid": False,
            "twrReason": "Bitunix 無每日序列資料",
            "transfersCount": None,
            "transfersTruncated": None,
            "diagnostics": {},
        }

    series = []
    idx = 1.0
    peak = 1.0
    prev_eq = 0.0
    prev_base = 0.0
    wiped_out = False
    wipeout_date = None

    for i, row in enumerate(rows):
        d_int = int(row["date"])
        d_str = f"{d_int // 10000}-{d_int // 100 % 100:02d}-{d_int % 100:02d}"
        dpl = fnum(row.get("dpl"))
        pl = fnum(row.get("pl"))
        base = row.get("base")
        eq = row.get("equity")
        base_v = fnum(base, prev_base) if base is not None else prev_base
        flow = base_v - prev_base if i > 0 else base_v

        if i == 0:
            denom = base_v if base_v > 0 else (fnum(eq) - dpl)
        else:
            denom = prev_eq + 0.5 * flow

        if denom > 1e-6:
            r_val = max(-1.0, dpl / denom)
        else:
            r_val = 0.0

        if eq is not None and fnum(eq) <= 0.05 and base_v > 0:
            r_val = -1.0
            wiped_out = True
            if wipeout_date is None:
                wipeout_date = d_str

        idx = max(0.0, idx * (1.0 + r_val))
        if idx > peak:
            peak = idx
        dd = (peak - idx) / peak if peak > 0 else 0.0

        series.append({
            "d": d_str,
            "dPnL": round(dpl, 4),
            "cumPnL": round(pl, 4),
            "flow": round(flow, 4),
            "equity": round(fnum(eq), 4) if eq is not None else None,
            "r": round(r_val, 6),
            "idx": round(idx, 6),
            "dd": round(-dd * 100, 4),
        })
        prev_eq = fnum(eq, prev_eq) if eq is not None else prev_eq
        prev_base = base_v

    twr_status = "verified_with_wipeout" if wiped_out else "verified"
    twr_reason = (
        f"推算（Bitunix 官方每日累計盈虧與淨入金重建，日界線 UTC+0；曾於 {wipeout_date} 權益歸零，連續資金指數歸零）"
        if wiped_out
        else "推算（Bitunix 官方每日累計盈虧與淨入金重建，日界線 UTC+0，日內波動看不到）"
    )
    return series, {
        "twrStatus": twr_status,
        "twrValid": True,
        "twrReason": twr_reason,
        "wipedOut": wiped_out,
        "wipeoutDate": wipeout_date,
        "transfersCount": None,
        "transfersTruncated": None,
        "diagnostics": {
            "minEquity": round(min((s["equity"] for s in series if s["equity"] is not None), default=0.0), 2),
            "wipeoutDate": wipeout_date,
            "dayBoundary": "UTC+0",
        },
    }


# ---------------- Risk & TWR Metrics ----------------

def compute_drawdowns(series):
    """Compute MaxDD, current DD, underwater days, and top 5 drawdown episodes on daily TWR index."""
    valid = [s for s in series if s.get("idx") is not None]
    if not valid:
        return None, None, []

    episodes = []
    peak_idx = valid[0]["idx"]
    peak_date = valid[0]["d"]
    in_dd = False
    trough_idx = peak_idx
    trough_date = peak_date

    for s in valid:
        v = s["idx"]
        d = s["d"]
        if v >= peak_idx and peak_idx > 0:
            if in_dd and trough_idx < peak_idx:
                depth = (peak_idx - trough_idx) / peak_idx * 100
                episodes.append({
                    "peakDate": peak_date,
                    "troughDate": trough_date,
                    "recoveryDate": d,
                    "depthPct": round(depth, 2),
                    "ddDays": day_diff(peak_date, trough_date),
                    "recoveryDays": day_diff(trough_date, d),
                    "recovered": True,
                })
                in_dd = False
            peak_idx = v
            peak_date = d
            trough_idx = v
            trough_date = d
        else:
            if v < peak_idx:
                in_dd = True
                if v < trough_idx:
                    trough_idx = v
                    trough_date = d

    current_dd = {"value": 0.0, "peakDate": peak_date, "underwaterDays": 0, "basis": "inferred"}
    if in_dd and peak_idx > 0:
        depth = (peak_idx - trough_idx) / peak_idx * 100
        episodes.append({
            "peakDate": peak_date,
            "troughDate": trough_date,
            "recoveryDate": None,
            "depthPct": round(depth, 2),
            "ddDays": day_diff(peak_date, trough_date),
            "recoveryDays": None,
            "recovered": False,
        })
        last_s = valid[-1]
        cur_depth = (peak_idx - last_s["idx"]) / peak_idx * 100
        current_dd = {
            "value": round(cur_depth, 2),
            "peakDate": peak_date,
            "underwaterDays": day_diff(peak_date, last_s["d"]),
            "basis": "inferred",
        }

    episodes.sort(key=lambda e: -e["depthPct"])
    top5 = episodes[:5]
    if top5:
        m = top5[0]
        max_dd = {
            "value": m["depthPct"],
            "peakDate": m["peakDate"],
            "troughDate": m["troughDate"],
            "recoveryDate": m["recoveryDate"],
            "ddDays": m["ddDays"],
            "recoveryDays": m["recoveryDays"],
            "recovered": m["recovered"],
            "basis": "inferred",
        }
    else:
        max_dd = {"value": 0.0, "peakDate": None, "troughDate": None, "recoveryDate": None, "ddDays": 0, "recoveryDays": 0, "recovered": True, "basis": "inferred"}

    return max_dd, current_dd, top5


def compute_twr_metrics(series, twr_info):
    if not twr_info.get("twrValid"):
        reason = twr_info.get("twrReason") or "TWR 無法可靠重建"
        return {
            "available": False,
            "reason": reason,
            "twr": {k: na_metric(reason) for k in ("7D", "30D", "90D", "180D", "365D", "ALL")},
            "annualizedVol": na_metric(reason),
            "sharpe": na_metric(reason),
            "sortino": na_metric(reason),
            "calmar": na_metric(reason),
            "maxDD": na_metric(reason),
            "currentDD": na_metric(reason),
            "drawdownEvents": [],
            "rolling30D": [],
        }

    valid = [s for s in series if s.get("r") is not None]
    n = len(valid)
    rs = [s["r"] for s in valid]

    def range_twr(days_limit):
        if not valid:
            return na_metric("無日序列資料")
        sub = valid if days_limit is None else valid[-days_limit:]
        if days_limit is not None and len(valid) < min(days_limit, 7):
            return na_metric(f"樣本不足（僅 {len(valid)} 天）")
        prod = 1.0
        for s in sub:
            prod *= (1.0 + s["r"])
            if prod <= 0:
                prod = 0.0
                break
        return {
            "value": round((prod - 1.0) * 100, 2),
            "days": len(sub),
            "start": sub[0]["d"],
            "end": sub[-1]["d"],
            "partialWindow": bool(days_limit is not None and len(valid) < days_limit),
            "basis": "inferred",
        }

    twr_ranges = {
        "7D": range_twr(7),
        "30D": range_twr(30),
        "90D": range_twr(90),
        "180D": range_twr(180),
        "365D": range_twr(365),
        "ALL": range_twr(None),
    }

    max_dd, current_dd, dd_events = compute_drawdowns(valid)

    if n < MIN_RISK_DAYS:
        short_reason = f"樣本不足（目前 {n} 天，需 ≥{MIN_RISK_DAYS} 天）"
        ann_vol = na_metric(short_reason)
        sharpe = na_metric(short_reason)
        sortino = na_metric(short_reason)
        calmar = na_metric(short_reason)
    else:
        mean_r = statistics.mean(rs)
        std_r = statistics.stdev(rs) if n > 1 else 0.0
        ann_vol_val = std_r * math.sqrt(365) * 100
        ann_vol = {"value": round(ann_vol_val, 2), "n": n, "start": valid[0]["d"], "end": valid[-1]["d"], "basis": "inferred"}

        if std_r > 1e-12:
            sh = (mean_r / std_r) * math.sqrt(365)
            note = "短樣本高報酬易高估年化 Sharpe" if n < 90 else None
            sharpe = {"value": round(sh, 2), "n": n, "start": valid[0]["d"], "end": valid[-1]["d"], "note": note, "basis": "inferred"}
        else:
            sharpe = na_metric("日報酬標準差為 0")

        down_days = [r for r in rs if r < 0]
        if len(down_days) < MIN_SORTINO_DOWN_DAYS:
            sortino = na_metric(f"下行交易日不足（{len(down_days)} 天，需 ≥{MIN_SORTINO_DOWN_DAYS} 天）")
        else:
            dd_target0 = math.sqrt(sum(min(r, 0.0) ** 2 for r in rs) / n)
            if dd_target0 > 1e-12:
                sortino = {
                    "value": round((mean_r / dd_target0) * math.sqrt(365), 2),
                    "n": n,
                    "downDays": len(down_days),
                    "basis": "inferred",
                }
            else:
                sortino = na_metric("下行標準差為 0")

        mdd_val = max_dd["value"] if max_dd and max_dd.get("value") is not None else 0.0
        total_twr = twr_ranges["ALL"]["value"] / 100.0 if twr_ranges["ALL"]["value"] is not None else None
        if mdd_val <= 0 or total_twr is None:
            calmar = na_metric("期間無回撤或無 TWR")
        elif n >= MIN_CALMAR_ANNUAL_DAYS:
            if 1.0 + total_twr <= 0:
                ann_twr = -1.0
            else:
                ann_twr = (1.0 + total_twr) ** (365.0 / n) - 1.0
            calmar = {
                "value": round((ann_twr * 100.0) / mdd_val, 2),
                "annualized": True,
                "n": n,
                "basis": "inferred",
            }
        else:
            calmar = {
                "value": round((total_twr * 100.0) / mdd_val, 2),
                "annualized": False,
                "n": n,
                "note": f"樣本 {n} 天 < {MIN_CALMAR_ANNUAL_DAYS} 天，顯示未年化（期間 TWR ÷ MaxDD）",
                "basis": "inferred",
            }

    # Rolling 30D TWR & MaxDD when n >= 60
    rolling = []
    if n >= MIN_ROLLING_DAYS:
        for i in range(29, n):
            win = valid[i - 29 : i + 1]
            p = 1.0
            pk = 1.0
            w_mdd = 0.0
            for s in win:
                p = max(0.0, p * (1.0 + s["r"]))
                if p > pk:
                    pk = p
                if pk > 0:
                    w_mdd = max(w_mdd, (pk - p) / pk)
            rolling.append({
                "d": valid[i]["d"],
                "twr30Pct": round((p - 1.0) * 100, 2),
                "maxDD30Pct": round(w_mdd * 100, 2),
            })

    return {
        "available": True,
        "reason": twr_info.get("twrReason"),
        "wipedOut": bool(twr_info.get("wipedOut")),
        "wipeoutDate": twr_info.get("wipeoutDate"),
        "twr": twr_ranges,
        "annualizedVol": ann_vol,
        "sharpe": sharpe,
        "sortino": sortino,
        "calmar": calmar,
        "maxDD": max_dd,
        "currentDD": current_dd,
        "drawdownEvents": dd_events,
        "rolling30D": rolling,
    }


def compute_daily_dist(series):
    if not series:
        return {"available": False, "basis": "na", "reason": "無日頻盈虧序列"}
    best = max(series, key=lambda s: s["dPnL"])
    worst = min(series, key=lambda s: s["dPnL"])
    total = sum(s["dPnL"] for s in series)
    pos = sum(1 for s in series if s["dPnL"] > 1e-4)
    neg = sum(1 for s in series if s["dPnL"] < -1e-4)
    flat = len(series) - pos - neg
    return {
        "available": True,
        "basis": "computed",
        "days": len(series),
        "bestDay": {"d": best["d"], "pnl": round(best["dPnL"], 2)},
        "worstDay": {"d": worst["d"], "pnl": round(worst["dPnL"], 2)},
        "totalPnL": round(total, 2),
        "bestDayShareOfTotal": round(best["dPnL"] / total * 100, 1) if total > 0 else None,
        "posDays": pos,
        "negDays": neg,
        "flatDays": flat,
        "posNegRatio": round(pos / neg, 2) if neg > 0 else None,
    }


# ---------------- Trade-level Metrics (Binance) ----------------

def monthly_twr_map(series, twr_valid):
    """Map YYYY-MM -> compounded TWR % from daily series (returns {} if TWR invalid)."""
    if not twr_valid:
        return {}
    by_m = {}
    for s in series:
        if s.get("r") is None:
            continue
        ym = s["d"][:7]
        by_m.setdefault(ym, []).append(s["r"])
    out = {}
    for ym, rs in by_m.items():
        p = 1.0
        for r in rs:
            p = max(0.0, p * (1.0 + r))
        out[ym] = round((p - 1.0) * 100, 2)
    return out


def compute_trade_scope(trades, series, twr_valid):
    n = len(trades)
    if n == 0:
        return {"count": 0, "empty": True}

    wins = [t for t in trades if t["pnl"] > 0]
    losses = [t for t in trades if t["pnl"] < 0]
    breakeven = n - len(wins) - len(losses)
    total_pnl = sum(t["pnl"] for t in trades)
    sum_win = sum(t["pnl"] for t in wins)
    sum_loss = sum(t["pnl"] for t in losses)  # <= 0
    avg_win = sum_win / len(wins) if wins else None
    avg_loss = sum_loss / len(losses) if losses else None
    rr = abs(avg_win / avg_loss) if (avg_win is not None and avg_loss is not None and avg_loss < 0) else None
    pf = abs(sum_win / sum_loss) if sum_loss < 0 else (None if sum_win <= 0 else float("inf"))
    avg_margin = statistics.mean(t["margin"] for t in trades if t.get("margin", 0) > 0) if any(t.get("margin", 0) > 0 for t in trades) else None
    expectancy_pnl = total_pnl / n
    expectancy_margin_pct = (expectancy_pnl / avg_margin * 100) if avg_margin else None

    holds = [t["holdMin"] for t in trades if not t.get("partial")]
    hold_dist = []
    lo = 0.0
    for label, hi in HOLD_BINS:
        sel = [t for t in trades if not t.get("partial") and lo <= t["holdMin"] < hi]
        hold_dist.append({"label": label, "count": len(sel), "pnl": round(sum(t["pnl"] for t in sel), 2)})
        lo = hi

    # Profit concentration
    by_win = sorted(trades, key=lambda t: -t["pnl"])
    max_win = by_win[0]["pnl"]
    top3 = by_win[:3]
    top3_sum = sum(t["pnl"] for t in top3)
    profit_conc = {
        "maxWin": round(max_win, 2),
        "maxWinSymbol": by_win[0]["symbol"],
        "maxWinPctOfTotal": round(max_win / total_pnl * 100, 1) if total_pnl > 0 and max_win > 0 else None,
        "pnlExMaxWin": round(total_pnl - max_win, 2),
        "top3Sum": round(top3_sum, 2),
        "top3PctOfTotal": round(top3_sum / total_pnl * 100, 1) if total_pnl > 0 and top3_sum > 0 else None,
        "top3Trades": [
            {"symbol": t["symbol"], "side": t["side"], "pnl": round(t["pnl"], 2), "leverage": t.get("leverage"), "day": t.get("day")}
            for t in top3
        ],
    }

    # Symbol concentration + HHI (by |pnl| and margin)
    sym_map = {}
    for t in trades:
        sym_map.setdefault(t["symbol"], []).append(t)
    total_abs_pnl = sum(abs(t["pnl"]) for t in trades)
    total_margin = sum(t.get("margin", 0) for t in trades)
    sym_rows = []
    hhi_pnl = 0.0
    for s, rows in sym_map.items():
        spnl = sum(r["pnl"] for r in rows)
        sabs = sum(abs(r["pnl"]) for r in rows)
        smar = sum(r.get("margin", 0) for r in rows)
        swin = sum(1 for r in rows if r["pnl"] > 0)
        sh_pnl = (sabs / total_abs_pnl) if total_abs_pnl > 0 else 0.0
        hhi_pnl += sh_pnl * sh_pnl
        sym_rows.append({
            "symbol": s,
            "count": len(rows),
            "wins": swin,
            "winRate": round(swin / len(rows) * 100, 1),
            "pnl": round(spnl, 2),
            "absPnlShare": round(sh_pnl * 100, 1),
            "marginShare": round(smar / total_margin * 100, 1) if total_margin > 0 else None,
        })
    sym_rows.sort(key=lambda r: -abs(r["pnl"]))

    # Sides
    sides = {}
    for sd in ("Long", "Short"):
        st = [t for t in trades if t.get("side") == sd]
        sw = [t for t in st if t["pnl"] > 0]
        sh = [t["holdMin"] for t in st if not t.get("partial")]
        sides[sd] = {
            "count": len(st),
            "wins": len(sw),
            "losses": len(st) - len(sw),
            "winRate": round(len(sw) / len(st) * 100, 1) if st else None,
            "pnl": round(sum(t["pnl"] for t in st), 2),
            "avgHoldMin": round(statistics.mean(sh), 1) if sh else None,
        }

    # Leverage distribution (margin-weighted)
    lev_pairs = []
    lev_raw = []
    for t in trades:
        lv = fnum(t.get("leverage"), None)
        if lv and lv > 0:
            lev_raw.append(lv)
            lev_pairs.append((lv, max(fnum(t.get("margin"), 1.0), 1.0)))
    lev_bins = []
    for label, lo_l, hi_l in LEV_BINS:
        cnt = sum(1 for x in lev_raw if lo_l <= x <= hi_l)
        lev_bins.append({"label": label, "count": cnt, "share": round(cnt / len(lev_raw) * 100, 1) if lev_raw else 0.0})
    lev_dist = {
        "n": len(lev_raw),
        "min": int(min(lev_raw)) if lev_raw else None,
        "max": int(max(lev_raw)) if lev_raw else None,
        "p25": weighted_percentile(lev_pairs, 0.25),
        "median": weighted_percentile(lev_pairs, 0.50),
        "p75": weighted_percentile(lev_pairs, 0.75),
        "weightedAvg": round(sum(v * w for v, w in lev_pairs) / sum(w for _, w in lev_pairs), 2) if lev_pairs else None,
        "ge20Share": round(sum(1 for x in lev_raw if x >= 20) / len(lev_raw) * 100, 1) if lev_raw else None,
        "bins": lev_bins,
    }

    # Tail risk
    chron = sorted(trades, key=lambda t: t["closed"])
    max_consec_loss = cur_consec = 0
    for t in chron:
        if t["pnl"] < 0:
            cur_consec += 1
            max_consec_loss = max(max_consec_loss, cur_consec)
        else:
            cur_consec = 0
    eq_by_day = {s["d"]: s["equity"] for s in series if s.get("equity") is not None} if twr_valid else {}
    worst_trade = min(trades, key=lambda t: t["pnl"])
    max_loss = worst_trade["pnl"] if worst_trade["pnl"] < 0 else 0.0
    max_loss_pct_eq = None
    if max_loss < 0 and twr_valid:
        cday = utc_day(worst_trade["closed"])
        eq_at = eq_by_day.get(cday)
        if eq_at and eq_at > 0:
            # Equity before that loss approx eq_at - max_loss
            eq_before = eq_at - max_loss
            if eq_before > 0:
                max_loss_pct_eq = round(abs(max_loss) / eq_before * 100, 2)
    loss_vals = sorted(t["pnl"] for t in losses)  # most negative first
    worst5_n = max(1, math.ceil(len(loss_vals) * 0.05)) if loss_vals else 0
    tail_risk = {
        "maxLoss": round(max_loss, 2),
        "maxLossSymbol": worst_trade["symbol"] if max_loss < 0 else None,
        "maxLossDay": worst_trade.get("day") if max_loss < 0 else None,
        "maxLossPctOfEquity": max_loss_pct_eq,
        "maxLossPctBasis": "inferred" if max_loss_pct_eq is not None else "na",
        "maxConsecLosses": max_consec_loss,
        "lossCount": len(loss_vals),
        "lossMedian": round(statistics.median(loss_vals), 2) if loss_vals else None,
        "worst5PctAvg": round(statistics.mean(loss_vals[:worst5_n]), 2) if loss_vals else None,
    }

    # Monthly (UTC+8 unified, NO retPct; uses PnL USD + monthly TWR [inferred] if valid)
    mtwr = monthly_twr_map(series, twr_valid)
    by_m = {}
    for t in trades:
        ym = tz8_month(t["closed"])
        by_m.setdefault(ym, []).append(t)
    monthly = []
    for ym in sorted(by_m.keys()):
        rows = by_m[ym]
        mw = sum(1 for r in rows if r["pnl"] > 0)
        mpnl = sum(r["pnl"] for r in rows)
        days = {}
        syms = {}
        for r in rows:
            d8 = tz8_day(r["closed"])
            days[d8] = round(days.get(d8, 0.0) + r["pnl"], 2)
            syms[r["symbol"]] = round(syms.get(r["symbol"], 0.0) + r["pnl"], 2)
        monthly.append({
            "month": ym,
            "count": len(rows),
            "wins": mw,
            "losses": len(rows) - mw,
            "winRate": round(mw / len(rows) * 100, 1),
            "pnl": round(mpnl, 2),
            "twrPct": mtwr.get(ym) if twr_valid else None,
            "twrBasis": "inferred" if (twr_valid and ym in mtwr) else "na",
            "daily": sorted(days.items()),
            "symbols": sorted(syms.items(), key=lambda x: -abs(x[1]))[:12],
        })

    return {
        "count": n,
        "wins": len(wins),
        "losses": len(losses),
        "breakeven": breakeven,
        "winRate": round(len(wins) / n * 100, 2),
        "wilson95": wilson_95(len(wins), n),
        "sampleWarning": n < 30,
        "totalPnl": round(total_pnl, 2),
        "avgPnl": round(expectancy_pnl, 2),
        "avgWin": round(avg_win, 2) if avg_win is not None else None,
        "avgLoss": round(avg_loss, 2) if avg_loss is not None else None,
        "rr": round(rr, 2) if rr is not None else None,
        "profitFactor": None if pf is None else (999.0 if math.isinf(pf) else round(pf, 2)),
        "profitFactorInfinite": bool(pf is not None and math.isinf(pf)),
        "expectancyPnl": round(expectancy_pnl, 2),
        "expectancyMarginPct": round(expectancy_margin_pct, 2) if expectancy_margin_pct is not None else None,
        "avgHoldMin": round(statistics.mean(holds), 1) if holds else None,
        "medianHoldMin": round(statistics.median(holds), 1) if holds else None,
        "holdDist": hold_dist,
        "firstOpen": min(t["opened"] for t in trades),
        "lastClose": max(t["closed"] for t in trades),
        "profitConcentration": profit_conc,
        "symbolConcentration": {"hhi": round(hhi_pnl, 4), "topSymbols": sym_rows[:15]},
        "sides": sides,
        "leverageDist": lev_dist,
        "tailRisk": tail_risk,
        "monthly": monthly,
    }


def compute_bitunix_monthly(series, twr_valid):
    """Build monthly report from Bitunix daily series (UTC+0 source, noted clearly)."""
    mtwr = monthly_twr_map(series, twr_valid)
    by_m = {}
    for s in series:
        ym = s["d"][:7]
        by_m.setdefault(ym, []).append(s)
    out = []
    for ym in sorted(by_m.keys()):
        rows = by_m[ym]
        pnl = sum(r["dPnL"] for r in rows)
        pos = sum(1 for r in rows if r["dPnL"] > 0.005)
        neg = sum(1 for r in rows if r["dPnL"] < -0.005)
        out.append({
            "month": ym,
            "days": len(rows),
            "posDays": pos,
            "negDays": neg,
            "pnl": round(pnl, 2),
            "twrPct": mtwr.get(ym) if twr_valid else None,
            "twrBasis": "inferred" if (twr_valid and ym in mtwr) else "na",
            "daily": [[r["d"], round(r["dPnL"], 2)] for r in rows],
        })
    return out


# ---------------- Position Risk & Copier Metrics ----------------

def compute_position_risk(data, exchange, snap_count):
    det = data["lead"]["detail"]
    eq = fnum(det.get("marginBalance"))
    coin_pref = (data["lead"].get("coinPref") or {}).get("30D") or {}

    if exchange == "bitunix":
        un_pnl = fnum(det.get("unPnl"))
        return {
            "visibility": "hidden",
            "source": "unavailable",
            "state": "bitunix_hidden_with_upnl" if abs(un_pnl) > 1e-6 else "bitunix_hidden",
            "message": "持倉已隱藏（Bitunix 未登入不公開即時持倉，不可當成空倉）",
            "unPnl": round(un_pnl, 2),
            "effLev": None,
            "totalNotional": None,
            "hhi": None,
            "positions": [],
            "coinPref30D": coin_pref.get("data") or [],
            "snapshotsCount": snap_count,
            "exposureHistoryNote": f"Bitunix 未公開即時持倉；權益快照累計 {snap_count} 筆",
        }

    pos_show = bool(data.get("positionShow"))
    positions = []
    if pos_show:
        source = "real"
        opens = data.get("openPositions") or []
        state = "real" if opens else "real_flat"
        for p in opens:
            amt = fnum(p.get("positionAmount"))
            ps = p.get("positionSide")
            side = "Long" if (ps == "LONG" or (ps == "BOTH" and amt > 0)) else "Short"
            mk = fnum(p.get("markPrice"))
            ent = fnum(p.get("entryPrice"))
            notional = abs(fnum(p.get("notionalValue"))) or abs(amt * mk)
            positions.append({
                "symbol": p["symbol"],
                "side": side,
                "qty": abs(amt),
                "entry": ent,
                "mark": mk,
                "leverage": p.get("leverage"),
                "levBasis": "官方公開",
                "notional": round(notional, 2),
                "upnl": round(fnum(p.get("unrealizedProfit")), 2),
                "confidence": "公開",
                "basis": "幣安公開即時持倉",
            })
        msg = f"公開持倉（目前 {len(positions)} 筆）" if positions else "公開持倉（目前無未平倉部位）"
    else:
        source = "inferred"
        inf = data.get("inferred") or {}
        state = inf.get("state") or "unknown"
        for p in inf.get("positions") or []:
            positions.append({
                "symbol": p["symbol"],
                "side": p["side"],
                "qty": p.get("qty"),
                "qtyIsLowerBound": bool(p.get("qtyIsLowerBound")),
                "entry": p.get("entry"),
                "mark": p.get("mark"),
                "leverage": p.get("leverage"),
                "levBasis": p.get("levBasis"),
                "notional": p.get("notional"),
                "upnl": p.get("upnl"),
                "roePct": p.get("roePct"),
                "opened": p.get("opened"),
                "confidence": p.get("confidence"),
                "basis": p.get("basis"),
            })
        msg = "持倉已隱藏（僅跟單可見）；下方為依公開成交紀錄重播之推算部位"

    sized = [p for p in positions if p.get("notional") is not None and p["notional"] > 0]
    total_notional = sum(p["notional"] for p in sized)
    total_upnl = sum(p["upnl"] for p in positions if p.get("upnl") is not None)
    hhi = 0.0
    if total_notional > 0:
        for p in sized:
            sh = p["notional"] / total_notional
            p["notionalShare"] = round(sh * 100, 1)
            hhi += sh * sh

    eff_lev = round(total_notional / eq, 2) if (eq > 0 and sized) else None
    return {
        "visibility": "public" if pos_show else "hidden",
        "source": source,
        "state": state,
        "message": msg,
        "effLev": eff_lev,
        "effLevBasis": "computed" if (pos_show and eff_lev is not None) else ("inferred" if eff_lev is not None else "na"),
        "totalNotional": round(total_notional, 2) if sized else None,
        "totalUpnl": round(total_upnl, 2) if any(p.get("upnl") is not None for p in positions) else None,
        "hhi": round(hhi, 4) if total_notional > 0 else None,
        "positions": positions,
        "coinPref30D": coin_pref.get("data") or [],
        "snapshotsCount": snap_count,
        "exposureHistoryNote": f"快照累積中（目前 {snap_count} 筆，每 2 小時記錄）；快照建立前的歷史槓桿與曝險序列無資料",
    }


def compute_copier_metrics(data, exchange):
    det = data["lead"]["detail"]
    pf = data["lead"]["performance"]
    ranges = ("7D", "30D", "90D", "ALL") if exchange == "bitunix" else ("7D", "30D", "90D", "180D", "365D")
    by_range = {}
    for r in ranges:
        pr = pf.get(r) or {}
        cp = fnum(pr.get("copierPnl"), None)
        lp = fnum(pr.get("pnl"), None)
        mult = round(cp / lp, 2) if (cp is not None and lp is not None and abs(lp) > 1e-6) else None
        by_range[r] = {
            "copierPnl": round(cp, 2) if cp is not None else None,
            "leadPnl": round(lp, 2) if lp is not None else None,
            "scaleMultiplier": mult,
        }
    return {
        "copierPnl": round(fnum(det.get("copierPnl")), 2),
        "copyAum": round(fnum(det.get("copyAum")), 2),
        "aumAmount": round(fnum(det.get("aumAmount")), 2),
        "currentCopyCount": det.get("currentCopyCount"),
        "maxCopyCount": det.get("maxCopyCount"),
        "totalCopyCount": det.get("totalCopyCount"),
        "profitSharingRate": fnum(det.get("profitSharingRate"), None),
        "byRange": by_range,
        "individualReturnAvailable": False,
        "note": "交易所公開 API 不提供跟單者名單與個別報酬；copierPnl 是否已扣分潤未公開；規模放大倍數（跟單者盈虧 ÷ 帶單員盈虧）僅反映資金倍數，不可當成跟單者報酬率。",
    }


def build_availability(exchange, pos_show, twr_info, snap_count):
    unavailable = [
        {"item": "強平距離與維持保證金", "reason": "交易所公開 API 不提供帳戶保證金率與強平價"},
        {"item": "日內回撤（Intraday DD）", "reason": "僅有日頻盈虧序列，日內高槓桿波動與盤中回撤看不到"},
        {"item": "手續費與資金費明細", "reason": "公開 API 未揭露逐筆手續費與資金費率結算"},
        {"item": "跟單者個別報酬與名單", "reason": "未登入公開介面僅提供跟單者合計盈虧（copierPnl），無個別帳戶分佈"},
        {"item": "快照前歷史槓桿與曝險序列", "reason": f"本站每 2 小時自存快照累積中（目前 {snap_count} 筆），快照啟用前無歷史曝險序列"},
    ]
    if exchange == "bitunix":
        unavailable.extend([
            {"item": "即時持倉／平倉明細／成交紀錄", "reason": "Bitunix 未登入不公開（本站不登入、不繞過）"},
            {"item": "官方轉帳明細", "reason": "Bitunix 未登入不公開；改由累計淨入金與 ROI 分母推算"},
            {"item": "槓桿、持倉時間、攤平、對沖檢查", "reason": "缺少持倉與成交明細，無法計算"},
            {"item": "180D／365D 官方績效", "reason": "Bitunix 公開統計僅提供 7D／30D／90D／全部"},
        ])
    else:
        unavailable.append({"item": "幣安官方 Sharpe 計算區間", "reason": "幣安 7D–365D 五個區間回傳相同數值，官方未公開實際計算視窗與無風險利率"})
        if not pos_show:
            unavailable.append({"item": "即時真實持倉", "reason": "帶單員設定隱藏持倉（positionShow=false）；僅可由成交紀錄重播推算"})
    if not twr_info.get("twrValid"):
        unavailable.append({"item": "自算 TWR／Sharpe／Sortino／Calmar／日頻回撤事件", "reason": twr_info.get("twrReason")})
    return {
        "exchange": exchange,
        "hasTrades": exchange != "bitunix",
        "hasTransfers": exchange != "bitunix",
        "hasRealPositions": bool(pos_show and exchange != "bitunix"),
        "hasInferredPositions": bool((not pos_show) and exchange != "bitunix"),
        "hasTwr": bool(twr_info.get("twrValid")),
        "unavailable": unavailable,
    }


def build_official_block(data, exchange):
    pf = data["lead"]["performance"]
    ranges = ("7D", "30D", "90D", "ALL") if exchange == "bitunix" else ("7D", "30D", "90D", "180D", "365D")
    out = {}
    sharpes = []
    for r in ranges:
        p = pf.get(r) or {}
        sr = fnum(p.get("sharpRatio"), None) if exchange != "bitunix" else None
        if sr is not None:
            sharpes.append(round(sr, 4))
        out[r] = {
            "roi": fnum(p.get("roi"), None),
            "pnl": fnum(p.get("pnl"), None),
            "mdd": fnum(p.get("mdd"), None),
            "winRate": fnum(p.get("winRate"), None),
            "winOrders": p.get("winOrders"),
            "totalOrder": p.get("totalOrder"),
            "copierPnl": fnum(p.get("copierPnl"), None),
            "sharpRatio": sr,
            "basis": "official",
        }
    same_sr = len(sharpes) >= 2 and len(set(sharpes)) == 1
    return {
        "ranges": out,
        "sharpRatio": sharpes[0] if sharpes else None,
        "sharpRatioSameAcrossRanges": same_sr,
        "sharpRatioNote": "幣安官方 7D–365D 回傳同一數值，實際區間未公開" if same_sr else ("官方無資料" if not sharpes else "官方數值"),
        "roiNote": "官方 ROI 分母為各區間固定基準，受大額出入金影響，非時間加權報酬（TWR）",
    }


def fmt_money_cn(v):
    if v is None:
        return "無資料"
    sign = "+" if v > 0 else "-" if v < 0 else ""
    av = abs(v)
    if av >= 10_000:
        return f"{sign}{av / 10_000:.1f} 萬U"
    return f"{sign}{av:,.0f}U"


def fmt_pct_cn(v, dp=1, signed=True):
    if v is None:
        return "無資料"
    sign = "+" if (signed and v > 0) else ""
    return f"{sign}{v:,.{dp}f}%"


def build_review_vars(metrics):
    """Flat placeholder map for {{key}} dynamic interpolation in reviews/<slug>.md."""
    p = metrics["profile"]
    off = metrics["official"]["ranges"]
    tw = metrics["twrMetrics"]
    tm_closed = (metrics["tradeMetrics"].get("closed") or {}) if metrics["tradeMetrics"].get("available") else {}
    tm_all = (metrics["tradeMetrics"].get("withPartial") or {}) if metrics["tradeMetrics"].get("available") else {}
    pos = metrics["positionRisk"]
    cop = metrics["copierMetrics"]
    v = {
        "profile.name": p["name"],
        "profile.activeDays": f"{p['activeDays']} 天" if p.get("activeDays") is not None else "無資料",
        "profile.closeLeadCount": str(p["closeLeadCount"]) if p.get("closeLeadCount") is not None else "無資料",
        "profile.marginBalance": fmt_money_cn(p.get("marginBalance")),
        "profile.aumAmount": fmt_money_cn(p.get("aumAmount")),
        "profile.copyAum": fmt_money_cn(p.get("copyAum")),
        "profile.copierPnl": fmt_money_cn(p.get("copierPnl")),
        "profile.profitSharingRate": f"{p['profitSharingRate']:.0f}%" if p.get("profitSharingRate") is not None else "無資料",
        "profile.copyCount": f"{p.get('currentCopyCount') or 0}/{p.get('maxCopyCount') or '—'}",
        "profile.positionVisibility": "公開持倉" if p.get("positionShow") else "持倉已隱藏",
        "copier.copierPnl": fmt_money_cn(cop.get("copierPnl")),
        "copier.copyAum": fmt_money_cn(cop.get("copyAum")),
        "twr.status": metrics["quality"]["twrStatus"],
        "twr.90D": fmt_pct_cn(tw["twr"]["90D"].get("value")) if tw.get("available") else "無法可靠重建",
        "twr.30D": fmt_pct_cn(tw["twr"]["30D"].get("value")) if tw.get("available") else "無法可靠重建",
        "twr.ALL": fmt_pct_cn(tw["twr"]["ALL"].get("value")) if tw.get("available") else "無法可靠重建",
        "twr.sharpe": f"{tw['sharpe']['value']:.2f}" if tw.get("sharpe", {}).get("value") is not None else (tw.get("sharpe", {}).get("reason") or "無資料"),
        "twr.maxDD": fmt_pct_cn(tw["maxDD"].get("value"), signed=False) if tw.get("maxDD", {}).get("value") is not None else "無法可靠重建",
        "trades.closedCount": str(tm_closed.get("count", "無資料")),
        "trades.closedWinRate": fmt_pct_cn(tm_closed.get("winRate"), signed=False) if tm_closed.get("winRate") is not None else "無資料",
        "trades.closedPnl": fmt_money_cn(tm_closed.get("totalPnl")) if tm_closed.get("totalPnl") is not None else "無資料",
        "trades.allCount": str(tm_all.get("count", "無資料")),
        "trades.levMedian": f"{tm_closed['leverageDist']['median']:.0f}x" if tm_closed.get("leverageDist", {}).get("median") else "無資料",
        "trades.levMax": f"{tm_closed['leverageDist']['max']}x" if tm_closed.get("leverageDist", {}).get("max") else "無資料",
        "position.effLev": f"{pos['effLev']:.2f}x" if pos.get("effLev") is not None else "無資料",
    }
    for r, row in off.items():
        v[f"perf.{r}.roi"] = fmt_pct_cn(row.get("roi"))
        v[f"perf.{r}.pnl"] = fmt_money_cn(row.get("pnl"))
        v[f"perf.{r}.mdd"] = fmt_pct_cn(row.get("mdd"), signed=False)
        v[f"perf.{r}.winRate"] = fmt_pct_cn(row.get("winRate"), signed=False)
    return v


def build_trader_metrics(t_cfg, hub_row, now_ms):
    slug = t_cfg["slug"]
    exchange = t_cfg.get("exchange") or "binance"
    data_dir = os.path.join(ROOT, "data", slug)
    data = jload(os.path.join(data_dir, "data.json"))
    if not data:
        return None

    det = data["lead"]["detail"]
    start_ms = det.get("startTime")
    active_days = max(1, (now_ms - int(start_ms)) // DAY_MS) if start_ms else (det.get("tradeDays") or None)
    snap_count = count_all_snapshots(data_dir, exchange)

    if exchange == "bitunix":
        series, twr_info = build_bitunix_series(data)
    else:
        series, twr_info = build_binance_series(t_cfg, data, data_dir)

    twr_metrics = compute_twr_metrics(series, twr_info)
    daily_dist = compute_daily_dist(series)
    official = build_official_block(data, exchange)
    pos_risk = compute_position_risk(data, exchange, snap_count)
    copier = compute_copier_metrics(data, exchange)

    # Trade metrics + coverage quality
    if exchange == "bitunix":
        trade_metrics = {
            "available": False,
            "reason": "Bitunix 未登入不公開平倉與成交明細",
            "defaultScope": "daily",
            "monthlyBoundaryNote": "Bitunix 每日序列以 UTC+0 結算；月報按 UTC+0 歸月並標示與 UTC+8 存在 8 小時日界誤差",
            "monthly": compute_bitunix_monthly(series, twr_info.get("twrValid")),
        }
        coverage_ratio = None
        trades_truncated = None
        trades_first_open = None
        trades_last_close = None
        closed_count = None
        partial_count = None
        total_trades_count = (data["lead"]["performance"].get("ALL") or {}).get("totalOrder")
        orders_archived = None
    else:
        all_trades = data.get("trades") or []
        closed_trades = [t for t in all_trades if not t.get("partial")]
        partial_trades = [t for t in all_trades if t.get("partial")]
        first_open = min((t["opened"] for t in all_trades), default=None)
        last_close = max((t["closed"] for t in all_trades), default=None)
        if start_ms and first_open and now_ms > int(start_ms):
            cov = (now_ms - first_open) / (now_ms - int(start_ms))
            coverage_ratio = round(max(0.0, min(1.0, cov)), 3)
            trades_truncated = bool(first_open > int(start_ms) + 7 * DAY_MS)
        else:
            coverage_ratio = None
            trades_truncated = False
        orders_arch = jload(os.path.join(data_dir, "orders_archive.json"), {}) or {}
        orders_archived = len(orders_arch.get("orders") or {})
        trade_metrics = {
            "available": True,
            "defaultScope": "closed",
            "monthlyBoundaryNote": "平倉月報統一以 UTC+8（Asia/Taipei）平倉時間歸月；月報酬率採日頻推算 TWR，已移除保證金加權報酬率（retPct）",
            "closed": compute_trade_scope(closed_trades, series, twr_info.get("twrValid")),
            "withPartial": compute_trade_scope(all_trades, series, twr_info.get("twrValid")),
        }
        trades_first_open = first_open
        trades_last_close = last_close
        closed_count = len(closed_trades)
        partial_count = len(partial_trades)
        total_trades_count = len(all_trades)

    # Completeness summary grade
    if exchange == "bitunix":
        completeness_label = "部分公開（僅日頻）"
        completeness_level = "limited"
    elif twr_info.get("twrValid") and not trades_truncated and not twr_info.get("transfersTruncated"):
        completeness_label = "完整"
        completeness_level = "high"
    elif twr_info.get("twrValid") or (coverage_ratio is not None and coverage_ratio >= 0.7):
        completeness_label = "部分截斷"
        completeness_level = "partial"
    else:
        completeness_label = "受限／降級"
        completeness_level = "degraded"

    quality = {
        "twrStatus": twr_info["twrStatus"],
        "twrValid": twr_info["twrValid"],
        "twrReason": twr_info["twrReason"],
        "seriesDays": len(series),
        "seriesStart": series[0]["d"] if series else None,
        "seriesEnd": series[-1]["d"] if series else None,
        "tradesCoverageRatio": coverage_ratio,
        "tradesTruncated": trades_truncated,
        "tradesFirstOpen": trades_first_open,
        "tradesLastClose": trades_last_close,
        "tradesClosedCount": closed_count,
        "tradesPartialCount": partial_count,
        "tradesTotalCount": total_trades_count,
        "transfersCount": twr_info.get("transfersCount"),
        "transfersTruncated": twr_info.get("transfersTruncated"),
        "snapshotsCount": snap_count,
        "ordersArchivedCount": orders_archived,
        "completenessLabel": completeness_label,
        "completenessLevel": completeness_level,
        "diagnostics": twr_info.get("diagnostics") or {},
    }

    profile = {
        "slug": slug,
        "pid": str(t_cfg["pid"]),
        "name": det.get("nickname") or t_cfg.get("name"),
        "avatarUrl": det.get("avatarUrl"),
        "exchange": exchange,
        "group": t_cfg.get("group"),
        "listCapturedAt": t_cfg.get("listCapturedAt"),
        "status": det.get("status"),
        "portfolioType": det.get("portfolioType"),
        "startTime": start_ms,
        "activeDays": active_days,
        "marginBalance": round(fnum(det.get("marginBalance")), 2),
        "aumAmount": round(fnum(det.get("aumAmount")), 2),
        "copyAum": round(fnum(det.get("copyAum")), 2),
        "copierPnl": round(fnum(det.get("copierPnl")), 2),
        "profitSharingRate": fnum(det.get("profitSharingRate"), None),
        "currentCopyCount": det.get("currentCopyCount"),
        "maxCopyCount": det.get("maxCopyCount"),
        "totalCopyCount": det.get("totalCopyCount"),
        "closeLeadCount": det.get("closeLeadCount"),
        "positionShow": bool(data.get("positionShow")),
        "copierPnlFlag": bool(t_cfg.get("group") == "top20" and fnum(det.get("copierPnl")) < 0),
        "ok": bool(hub_row.get("ok", True)) if hub_row else True,
        "error": (hub_row or {}).get("error"),
        "dataGeneratedAt": data.get("generatedAt"),
        "dataGeneratedAtText": data.get("generatedAtText"),
        "description": det.get("description") or det.get("briefInfo"),
        "privateLeadsCount": len(data.get("privateLeads") or []),
    }

    now_dt = datetime.fromtimestamp(now_ms / 1000, TZ8)
    metrics = {
        "schemaVersion": "2.0",
        "slug": slug,
        "exchange": exchange,
        "generatedAt": now_ms,
        "generatedAtText": now_dt.strftime("%Y/%m/%d %H:%M"),
        "timezone": "UTC+8",
        "profile": profile,
        "quality": quality,
        "official": official,
        "twrMetrics": twr_metrics,
        "dailyDist": daily_dist,
        "tradeMetrics": trade_metrics,
        "positionRisk": pos_risk,
        "copierMetrics": copier,
        "availability": build_availability(exchange, profile["positionShow"], twr_info, snap_count),
        "series": series,
    }
    metrics["reviewVars"] = build_review_vars(metrics)
    return metrics


def main():
    cfg = jload(os.path.join(ROOT, "traders.json"))
    hub = jload(os.path.join(ROOT, "data", "hub.json"), {}) or {}
    hub_by_slug = {r["slug"]: r for r in hub.get("traders") or []}
    verdicts = (jload(os.path.join(ROOT, "guide", "verdicts.json"), {}) or {}).get("traders") or {}
    guide = (jload(os.path.join(ROOT, "data", "guide.json"), {}) or {}).get("traders") or {}

    now_ms = int(datetime.now(TZ8).timestamp() * 1000)
    now_text = datetime.fromtimestamp(now_ms / 1000, TZ8).strftime("%Y/%m/%d %H:%M")

    only = set(sys.argv[1:])
    hub_rows = []
    ok_n = 0

    for idx, t in enumerate(cfg["traders"]):
        slug = t["slug"]
        if only and slug not in only:
            existing = jload(os.path.join(ROOT, "data", slug, "metrics.json"))
            if existing:
                m = existing
            else:
                continue
        else:
            m = build_trader_metrics(t, hub_by_slug.get(slug), now_ms)
            if not m:
                continue
            write_atomic(os.path.join(ROOT, "data", slug, "metrics.json"), m)
            ok_n += 1

        p = m["profile"]
        q = m["quality"]
        tw = m["twrMetrics"]
        off90 = m["official"]["ranges"].get("90D") or {}
        off30 = m["official"]["ranges"].get("30D") or {}
        vt = verdicts.get(slug) or {}
        gt = guide.get(slug) or {}
        flags_list = gt.get("flags") or []
        tm_c = (m["tradeMetrics"].get("closed") or {}) if m["tradeMetrics"].get("available") else {}

        hub_rows.append({
            "order": idx,
            "slug": slug,
            "pid": p["pid"],
            "name": p["name"],
            "avatarUrl": p["avatarUrl"],
            "exchange": p["exchange"],
            "group": p["group"],
            "listCapturedAt": p["listCapturedAt"],
            "activeDays": p["activeDays"],
            "ok": p["ok"],
            "error": p["error"],
            "dataGeneratedAt": p["dataGeneratedAt"],
            "dataGeneratedAtText": p["dataGeneratedAtText"],
            "copierPnl": p["copierPnl"],
            "copierPnlFlag": p["copierPnlFlag"],
            "copyAum": p["copyAum"],
            "marginBalance": p["marginBalance"],
            "profitSharingRate": p["profitSharingRate"],
            "currentCopyCount": p["currentCopyCount"],
            "maxCopyCount": p["maxCopyCount"],
            "closeLeadCount": p["closeLeadCount"],
            "positionShow": p["positionShow"],
            "positionState": m["positionRisk"]["state"],
            "inferredCount": len(m["positionRisk"]["positions"]) if not p["positionShow"] else 0,
            "effLev": m["positionRisk"]["effLev"],
            "tradesClosedCount": q["tradesClosedCount"],
            "tradesTotalCount": q["tradesTotalCount"],
            "closedWinRate": tm_c.get("winRate"),
            "closedPnl": tm_c.get("totalPnl"),
            "twrStatus": q["twrStatus"],
            "twrValid": q["twrValid"],
            "twr90D": tw["twr"]["90D"].get("value") if tw.get("available") else None,
            "twr90Days": tw["twr"]["90D"].get("days") if tw.get("available") else None,
            "twr90Partial": tw["twr"]["90D"].get("partialWindow") if tw.get("available") else None,
            "twr30D": tw["twr"]["30D"].get("value") if tw.get("available") else None,
            "maxDDComputed": tw["maxDD"].get("value") if tw.get("available") else None,
            "maxDDOfficial90": off90.get("mdd"),
            "roiOfficial30": off30.get("roi"),
            "roiOfficial90": off90.get("roi"),
            "sharpeComputed": tw["sharpe"].get("value") if tw.get("available") else None,
            "sharpeReason": tw["sharpe"].get("reason") if not (tw.get("sharpe") or {}).get("value") else None,
            "verdictLevel": vt.get("level"),
            "verdictText": vt.get("verdict"),
            "flagCount": len(flags_list),
            "highFlagCount": sum(1 for fl in flags_list if fl.get("lv") == 2),
            "completenessLevel": q["completenessLevel"],
            "completenessLabel": q["completenessLabel"],
            "tradesCoverageRatio": q["tradesCoverageRatio"],
            "tradesTruncated": q["tradesTruncated"],
            "transfersCount": q["transfersCount"],
            "transfersTruncated": q["transfersTruncated"],
            "snapshotsCount": q["snapshotsCount"],
            "seriesDays": q["seriesDays"],
            "seriesStart": q["seriesStart"],
            "seriesEnd": q["seriesEnd"],
        })

    hub_out = {
        "schemaVersion": "2.0",
        "generatedAt": now_ms,
        "generatedAtText": now_text,
        "hubGeneratedAt": hub.get("generatedAt"),
        "hubGeneratedAtText": hub.get("generatedAtText"),
        "timezone": "UTC+8",
        "top20Disclosure": cfg.get("top20List") or {},
        "traders": hub_rows,
    }
    write_atomic(os.path.join(ROOT, "data", "metrics_hub.json"), hub_out)
    print(f"[metrics] wrote metrics.json for {ok_n} traders and data/metrics_hub.json ({len(hub_rows)} rows)")


if __name__ == "__main__":
    main()
