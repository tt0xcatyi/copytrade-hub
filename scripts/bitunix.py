#!/usr/bin/env python3
"""Copytrade Hub: Bitunix 跟單帶單員（exchange: "bitunix"）— 只讀、免登入的公開資料。

Bitunix 公開 API（網頁 profile 頁自己呼叫的）：https://api.bitunix.com/copy/api/public/v1/...
  POST trader/detail            帶單員基本資料、帶單保證金餘額、AUM、跟單者盈虧、淨入金、未實現盈虧…
  POST trader/statistic         statisticType 1/2/3/4 = 近 7 天 / 30 天 / 90 天 / 全部：roi、pl、mdd、勝率、每日累計 roi / pl、幣種占比
  GET  trader/position/pending|history, trader/order/deals/page, POST asset/transfer/history, trader/follow/list
       → 未登入時 pending 回 []、其餘回 null / 空；這些資料需要登入才看得到，本站不登入、也不嘗試繞過。
產出（與幣安帶單員同一套檔案命名）：
  data/<slug>/data.json / data.js (window.TRADER_DATA, exchange="bitunix")
  data/<slug>/daily_archive.json  只增不刪的每日累計盈虧／ROI 歸檔
  data/<slug>/snapshots.json      每次更新的權益／已實現／未實現／淨入金快照（供資金進出偵測）
  data/<slug>/flows.json          疑似注資／出金偵測（由 flows.py 呼叫 run_flows）
標「推算」的數字都是由上述公開欄位計算而來，不是 Bitunix 直接提供。僅標準函式庫。"""
import json
import os
import time
import urllib.request
import urllib.error
from datetime import datetime, timedelta, timezone

TZ = timezone(timedelta(hours=8))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "https://api.bitunix.com/copy/api/public/v1"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "application/json", "Content-Type": "application/json",
    "Origin": "https://www.bitunix.com", "Referer": "https://www.bitunix.com/",
}
PERIODS = {"7D": 1, "30D": 2, "90D": 3, "ALL": 4}
FLOOR_U = 2.0      # 殘差／差額門檻：至少 2U …
PCT_EQ = 0.02      # … 且至少權益的 2%（Bitunix 帶單帳戶都很小，門檻跟著權益縮放）
DUST = 0.005       # 淨入金變動小於此值視為無變動


class BitunixError(Exception):
    pass


def f(x, d=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return d


def jload(p, default=None):
    try:
        with open(p, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def write_atomic(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(content)
    os.replace(tmp, path)


def request(path, body=None, retries=4):
    url = f"{API}/{path}"
    data = json.dumps(body).encode() if body is not None else None
    last = None
    for attempt in range(retries):
        try:
            time.sleep(0.2)
            req = urllib.request.Request(url, data=data, headers=HEADERS, method="POST" if data else "GET")
            with urllib.request.urlopen(req, timeout=30) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            if payload.get("code") != 0:
                raise BitunixError(f"Bitunix error {payload.get('code')}: {payload.get('msg')} ({path})")
            return payload.get("data")
        except urllib.error.HTTPError as e:
            last = BitunixError(f"HTTP {e.code} for {path}")
            if e.code in (403, 451):
                break  # 被擋（WAF／地區限制）：重試沒用
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, BitunixError) as e:
            last = e if isinstance(e, BitunixError) else BitunixError(f"{type(e).__name__}: {e} ({path})")
        time.sleep(2 * (attempt + 1))
    raise last


def day_ms(d):  # 20261205 -> epoch ms of that UTC day 00:00（Bitunix 以 UTC+0 統計）
    d = int(d)
    return int(datetime(d // 10000, d // 100 % 100, d % 100, tzinfo=timezone.utc).timestamp() * 1000)


def day_str(d):
    d = int(d)
    return f"{d // 10000}-{d // 100 % 100:02d}-{d % 100:02d}"


def probe_hidden(uid, det):
    """逐一探測『需要登入』的資料是否在未登入時回傳；回傳內容只記狀態，不嘗試任何繞過。"""
    out = {}
    def tryit(key, fn):
        try:
            out[key] = fn()
        except BitunixError as e:
            out[key] = {"error": str(e)}
    def pend():
        d = request(f"trader/position/pending?traderUid={uid}")
        return {"rows": len(d or []), "data": (d or [])[:50]}
    def hist():
        d = request(f"trader/position/history?traderUid={uid}&page=1&pageSize=50")
        rows = d.get("records") if isinstance(d, dict) else d
        return {"rows": len(rows or []), "null": d is None, "data": (rows or [])[:50]}
    def deals():
        d = request(f"trader/order/deals/page?traderUid={uid}&page=1&pageSize=50")
        rows = d.get("records") if isinstance(d, dict) else d
        return {"rows": len(rows or []), "null": d is None, "data": (rows or [])[:50]}
    def trf():
        d = request("asset/transfer/history", {"traderUid": uid, "page": 1, "pageSize": 50}) or {}
        return {"rows": len(d.get("records") or []), "total": d.get("total"), "data": (d.get("records") or [])[:50]}
    def fol():
        d = request("trader/follow/list", {"traderUid": uid, "page": 1, "pageSize": 50}) or {}
        return {"rows": len(d.get("records") or []), "total": d.get("total")}
    tryit("pending", pend); tryit("history", hist); tryit("deals", deals); tryit("transfers", trf); tryit("followers", fol)
    return out


def daily_rows(st4):
    """全部期間的每日累計 roi / pl（含未實現）→ 每日列。base = pl/roi = 當日累計淨入金（roi 的分母，推算）。"""
    roi = {int(x["date"]): f(x["amount"]) for x in st4.get("dailyWinRate") or []}
    pl = {int(x["date"]): f(x["amount"]) for x in st4.get("dailyPl") or []}
    rows, prev_pl, last_base = [], 0.0, None
    for d in sorted(pl):
        r = roi.get(d)
        base = pl[d] / r if r and abs(r) > 1e-9 else last_base
        if base is not None:
            last_base = base
        eq = None if base is None else base + pl[d]
        rows.append({"date": d, "pl": round(pl[d], 4), "dpl": round(pl[d] - prev_pl, 4), "roi": r, "base": None if base is None else round(base, 4),
                     "equity": None if eq is None else round(eq, 4)})
        prev_pl = pl[d]
    return rows


def merge_daily_archive(path, rows):
    arch = jload(path, {"note": "Merge-only archive of Bitunix public daily cumulative pnl/roi (statisticType=4). Rows are never removed.", "days": {}})
    now = int(time.time() * 1000)
    added = 0
    for r in rows:
        k = str(r["date"])
        if k not in arch["days"]:
            added += 1
            arch["days"][k] = {**r, "firstArchived": now}
        else:
            arch["days"][k] = {**r, "firstArchived": arch["days"][k].get("firstArchived", now)}
    arch["days"] = dict(sorted(arch["days"].items()))
    write_atomic(path, json.dumps(arch, ensure_ascii=False, indent=1) + "\n")
    return arch, added


def monthly_report(rows):
    """月報（UTC+0 月份）：月盈虧 = 月底累計盈虧 − 上月底累計盈虧（含未實現）；
    報酬率（推算，Modified Dietz 簡化）= 月盈虧 ÷（月初權益 + 當月新增淨入金）。"""
    months = {}
    for r in rows:
        months.setdefault(str(r["date"])[:6], []).append(r)
    out, prev_pl, prev_base, prev_eq = [], 0.0, 0.0, 0.0
    for m in sorted(months):
        rs = months[m]
        last = rs[-1]
        base_end = last["base"] if last["base"] is not None else prev_base
        pnl = last["pl"] - prev_pl
        dep = base_end - prev_base
        denom = prev_eq + dep
        ret = pnl / denom * 100 if denom > 0 else 0.0
        wins = sum(1 for r in rs if r["dpl"] > 0.005)
        losses = sum(1 for r in rs if r["dpl"] < -0.005)
        out.append({"month": f"{m[:4]}-{m[4:]}", "pnl": round(pnl, 4), "retPct": round(ret, 4), "startEquity": round(prev_eq, 4), "deposits": round(dep, 2) if abs(dep) > 0.005 else 0.0,
                    "margin": round(denom, 4), "count": len(rs), "winDays": wins, "lossDays": losses,
                    "daily": [[day_str(r["date"]), round(r["dpl"], 4)] for r in rs],
                    "bestDay": max(((day_str(r["date"]), r["dpl"]) for r in rs), key=lambda x: x[1]),
                    "worstDay": min(((day_str(r["date"]), r["dpl"]) for r in rs), key=lambda x: x[1])})
        prev_pl, prev_base, prev_eq = last["pl"], base_end, (last["equity"] if last["equity"] is not None else prev_eq)
    return out


def equity_mdd(rows, n=None):
    """權益（累計淨入金 + 累計盈虧）日終曲線的最大回撤（推算）；以當日終值計算，看不到日內波動。"""
    rs = [r for r in rows if r["equity"] is not None]
    if n:
        rs = rs[-n:]
    peak, pk, best = 0.0, None, {"mddPct": 0.0, "peakDate": None, "troughDate": None}
    for r in rs:
        if r["equity"] > peak:
            peak, pk = r["equity"], r["date"]
        if peak > 0:
            dd = (peak - r["equity"]) / peak * 100
            if dd > best["mddPct"]:
                best = {"mddPct": round(dd, 2), "peakDate": day_str(pk), "troughDate": day_str(r["date"])}
    return best


def behavior(rows, det_now):
    """扛單／風險指標：只用公開的每日累計盈虧與權益推算。持倉、成交、槓桿、持有時間 Bitunix 未登入不提供。"""
    out = {"basis": "每日累計盈虧（含未實現）與累計淨入金推算；日界線 UTC+0；日內波動看不到"}
    if not rows:
        return out
    out["firstDate"], out["lastDate"], out["days"] = day_str(rows[0]["date"]), day_str(rows[-1]["date"]), len(rows)
    # 權益歸零
    wipe = next((r for r in rows if r["equity"] is not None and r["equity"] <= 0.05 and r["base"]), None)
    if wipe:
        out["wipeout"] = {"date": day_str(wipe["date"]), "pl": wipe["pl"], "base": wipe["base"], "roiPct": round(f(wipe["roi"]) * 100, 2)}
    # 水下（累計盈虧 < 0）
    best = cur = None
    streaks = []
    for r in rows:
        if r["pl"] < -0.005:
            cur = cur or [r, r]
            cur[1] = r
        elif cur:
            streaks.append(cur); cur = None
    if cur:
        streaks.append(cur)
    if streaks:
        s = max(streaks, key=lambda x: (day_ms(x[1]["date"]) - day_ms(x[0]["date"])))
        seg = [r for r in rows if s[0]["date"] <= r["date"] <= s[1]["date"]]
        worst = min(seg, key=lambda r: r["pl"])
        out["underwater"] = {"from": day_str(s[0]["date"]), "to": day_str(s[1]["date"]),
                             "days": (day_ms(s[1]["date"]) - day_ms(s[0]["date"])) // 86400000 + 1,
                             "worstDate": day_str(worst["date"]), "worstPl": worst["pl"], "worstBase": worst["base"],
                             "worstPctOfBase": round(worst["pl"] / worst["base"] * 100, 1) if worst["base"] else None,
                             "worstEquity": worst["equity"], "recoveredOn": None}
        nxt = next((r for r in rows if r["date"] > s[1]["date"]), None)
        if nxt:
            out["underwater"]["recoveredOn"] = day_str(nxt["date"])
        out["underwaterDaysTotal"] = sum(1 for r in rows if r["pl"] < -0.005)
    # 閒置（累計盈虧完全沒變）
    out["flatDays"] = sum(1 for r in rows[1:] if abs(r["dpl"]) < 0.005)
    # 單日最大賺／賠
    g = max(rows, key=lambda r: r["dpl"]); l = min(rows, key=lambda r: r["dpl"])
    def pe(r):
        i = rows.index(r)
        e0 = rows[i - 1]["equity"] if i and rows[i - 1]["equity"] else None
        return round(r["dpl"] / e0 * 100, 1) if e0 and e0 > 0 else None
    out["bestDay"] = {"date": day_str(g["date"]), "pnl": g["dpl"], "pctOfPrevEquity": pe(g)}
    out["worstDay"] = {"date": day_str(l["date"]), "pnl": l["dpl"], "pctOfPrevEquity": pe(l)}
    total = rows[-1]["pl"]
    out["bestDayShareOfTotal"] = round(g["dpl"] / total * 100, 1) if total > 0 else None
    out["cumPl"] = rows[-1]["pl"]
    # 近 7 天
    out["last7Pl"] = round(rows[-1]["pl"] - rows[-8]["pl"], 4) if len(rows) > 7 else None
    out["mddEquity"] = {"ALL": equity_mdd(rows), "90D": equity_mdd(rows, 91), "30D": equity_mdd(rows, 31), "7D": equity_mdd(rows, 8)}
    ups = [r for r in rows[1:] if r["dpl"] > 0.005]; dns = [r for r in rows[1:] if r["dpl"] < -0.005]
    out["updays"], out["downdays"] = len(ups), len(dns)
    out["avgUp"] = round(sum(r["dpl"] for r in ups) / len(ups), 4) if ups else None
    out["avgDown"] = round(sum(r["dpl"] for r in dns) / len(dns), 4) if dns else None
    return out


def build_flags(b, det):
    fl = []
    w = b.get("wipeout")
    if w:
        fl.append({"lv": 2, "t": f"{w['date']}（UTC+0）帶單帳戶權益推算歸零：累計盈虧 {w['pl']:+.2f}U ＝ 當時淨入金 {w['base']:.0f}U 全部虧光（ROI {w['roiPct']:.0f}%），隔天才再入金補上。"})
    u = b.get("underwater")
    if u:
        fl.append({"lv": 1, "t": f"累計盈虧（含未實現）長期在水面下：{u['from']} → {u['to']} 連續 {u['days']} 天，最深 {u['worstPl']:+.2f}U（{u['worstDate']}，約為當時淨入金 {abs(u['worstPctOfBase'] or 0):.0f}%）；之後才轉正。這段是『已實現虧損』還是『浮虧抱著』，Bitunix 未登入看不到持倉與成交，無法區分。"})
    if b.get("bestDayShareOfTotal") and b["bestDayShareOfTotal"] >= 40:
        fl.append({"lv": 1, "t": f"獲利高度集中：單日 {b['bestDay']['date']} 賺 {b['bestDay']['pnl']:+.2f}U（約為前一日權益的 {b['bestDay']['pctOfPrevEquity']}%），佔全部累計盈虧約 {b['bestDayShareOfTotal']:.0f}%。"})
    pend_hidden = f(det.get("unPnl")) != 0
    if pend_hidden:
        fl.append({"lv": 1, "t": f"目前持倉看不到：公開持倉 API 回空陣列，但帳戶未實現盈虧為 {f(det.get('unPnl')):+.2f}U（≠0），代表其實有持倉；持倉、槓桿、持有時間、加碼次數、對沖結構皆無法檢查。"})
    return fl


def run_trader(t):
    slug, uid = t["slug"], int(t["pid"])
    d = request("trader/detail", {"uid": uid, "myself": True})
    if not d:
        raise BitunixError("empty detail")
    st = {}
    for k, v in PERIODS.items():
        st[k] = request("trader/statistic", {"statisticType": v, "uid": uid}) or {}
    if not st["ALL"].get("dailyPl"):
        raise BitunixError("statistic ALL returned no daily series")
    probe = probe_hidden(uid, d)
    now = datetime.now(TZ)
    now_ms = int(now.timestamp() * 1000)
    dd = os.path.join(ROOT, "data", slug)
    rows = daily_rows(st["ALL"])
    arch, added = merge_daily_archive(os.path.join(dd, "daily_archive.json"), rows)
    arch_rows = [{**v} for v in arch["days"].values()]
    for r in arch_rows:
        r.pop("firstArchived", None)
    arch_rows.sort(key=lambda r: r["date"])
    # 帶單以來：以歸檔（只增不刪）為準，Bitunix 日後若縮短視窗也不會丟資料
    monthly = monthly_report(arch_rows)
    beh = behavior(arch_rows, d)
    flags = build_flags(beh, d)
    sec, aum = f(d.get("secAmount")), f(d.get("aum"))
    detail = {
        "nickname": d.get("nickname"), "briefInfo": d.get("briefInfo"), "avatarUrl": d.get("header"), "status": "ACTIVE", "portfolioType": "PUBLIC",
        "currentCopyCount": d.get("currentFollow"), "maxCopyCount": d.get("maxFollow"), "totalCopyCount": d.get("totalFollow"),
        "marginBalance": str(sec), "aumAmount": str(aum), "copyAum": str(round(aum - sec, 8)), "copierPnl": str(f(d.get("followerPl"))),
        "profitSharingRate": str(round(f(d.get("shareRatio")) * 100, 4)), "tradeDays": d.get("tradeDays"),
        "startTime": day_ms(arch_rows[0]["date"]) if arch_rows else None,
        "unPnl": f(d.get("unPnl")), "todayPnl": f(d.get("todayPnl")), "realizedPnl": f(d.get("pnl")), "netTransfer": f(d.get("netTransfer")),
        "minInvest": f(d.get("minInvest")), "showPosition": d.get("showPosition"), "privateMode": d.get("privateMode"),
        "closeLeadCount": None, "positionShow": False,
    }
    perf = {}
    for k, s in st.items():
        perf[k] = {"roi": round(f(s.get("roi")) * 100, 4), "pnl": round(f(s.get("pl")), 4), "mdd": round(f(s.get("mdd")) * 100, 4),
                   "winRate": round(f(s.get("winRate")) * 100, 2), "winOrders": s.get("winCount"), "lossOrders": s.get("lossCount"),
                   "totalOrder": (s.get("winCount") or 0) + (s.get("lossCount") or 0), "copierPnl": round(f(s.get("followerPnl")), 4)}
    charts = {}
    for k, s in st.items():
        charts[f"ROI_{k}"] = [[day_ms(x["date"]), round(f(x["amount"]) * 100, 4)] for x in s.get("dailyWinRate") or []]
        charts[f"PNL_{k}"] = [[day_ms(x["date"]), round(f(x["amount"]), 4)] for x in s.get("dailyPl") or []]
    coin = {}
    for k in ("7D", "30D", "90D", "ALL"):
        lst = st[k].get("symbolList") or []
        coin[k] = {"data": [{"asset": x["symbol"], "volume": round(f(x["proportion"]) * 100, 2)} for x in lst]}
    avail = {
        "provided": ["暱稱／簡介", "交易天數", "跟單人數（目前／上限／累計）", "分潤比例", "帶單保證金餘額（權益）", "AUM", "跟單者累計盈虧", "累計淨入金（淨轉入）",
                     "已實現累計盈虧、未實現盈虧、今日盈虧", "7D／30D／90D／全部：ROI、盈虧、MDD（官方口徑）、勝率與盈利／虧損筆數、跟單者盈虧", "每日累計 ROI／盈虧序列（UTC+0）", "交易偏好（各幣種占比）"],
        "notProvided": [
            {"k": "目前持倉", "why": f"未登入回空陣列（pending rows={probe.get('pending', {}).get('rows')}），但帳戶未實現盈虧 {f(d.get('unPnl')):+.2f}U ≠ 0，不能當成空倉"},
            {"k": "歷史倉位（平倉明細）", "why": "未登入回 null（登入後才有）"},
            {"k": "成交紀錄", "why": "未登入回 null"},
            {"k": "劃轉歷史（入金／出金明細）", "why": f"未登入回空（total={probe.get('transfers', {}).get('total')}）；改用公開『累計淨入金』與每日 ROI 分母推算資金進出"},
            {"k": "跟單者名單", "why": f"未登入回空（total={probe.get('followers', {}).get('total')}），但頁面顯示目前跟單 {d.get('currentFollow')} 人"},
            {"k": "槓桿、持有時間、加碼次數、對沖結構", "why": "沒有持倉／成交就無法計算"},
            {"k": "180D／365D 績效", "why": "Bitunix 只提供 7D／30D／90D／全部"},
            {"k": "已關閉專案次數", "why": "Bitunix 沒有此欄位"},
        ],
    }
    data = {
        "slug": slug, "exchange": "bitunix", "generatedAt": now_ms, "generatedAtText": now.strftime("%Y/%m/%d %H:%M"), "timezone": "UTC+8",
        "lead": {"id": str(uid), "detail": detail, "performance": perf, "charts": charts, "coinPref": coin},
        "meta": {k: t.get(k) for k in ("group", "rank", "listCapturedAt")},
        "positionShow": False, "openPositions": [], "privateLeads": [], "privateLead": None,
        "daily": arch_rows, "monthly": monthly, "behavior": beh, "flags": flags, "availability": avail,
        "probe": {k: {x: y for x, y in v.items() if x != "data"} for k, v in probe.items()},
        "probeData": {k: v.get("data") for k, v in probe.items() if isinstance(v, dict) and v.get("data")},
        "archiveCounts": {"days": len(arch_rows), "addedThisRun": added},
        "dayBoundary": "UTC+0（Bitunix 官方統計口徑）",
    }
    snapshot(slug, detail, now_ms, probe)
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    write_atomic(os.path.join(dd, "data.json"), js)
    write_atomic(os.path.join(dd, "data.js"), f"window.TRADER_DATA = {js};\n")
    print(f"[{slug}] OK (bitunix) days={len(arch_rows)} equity={sec:.2f} cumPnl={beh.get('cumPl')} unPnl={detail['unPnl']} netTransfer={detail['netTransfer']}")
    return data


def snapshot(slug, de, now_ms, probe):
    p = os.path.join(ROOT, "data", slug, "snapshots.json")
    S = jload(p, {"note": "Merge-only snapshots (every update). eq=帶單保證金餘額, pnl=已實現累計盈虧, un=未實現盈虧, nt=累計淨入金.", "snapshots": []})
    S["snapshots"].append({"t": now_ms, "eq": round(f(de["marginBalance"]), 6), "pnl": round(de["realizedPnl"], 6), "un": round(de["unPnl"], 6),
                           "nt": round(de["netTransfer"], 6), "aum": round(f(de["aumAmount"]), 4), "followerPnl": round(f(de["copierPnl"]), 4),
                           "copiers": de.get("currentCopyCount"), "posRows": (probe.get("pending") or {}).get("rows")})
    write_atomic(p, json.dumps(S, ensure_ascii=False, separators=(",", ":")) + "\n")


def summarize(t, data, err=None):
    row = {"slug": t["slug"], "pid": str(t["pid"]), "name": t.get("name"), "exchange": "bitunix", "legacySite": t.get("legacySite"), "ok": err is None, "error": err,
           "group": t.get("group"), "rank": t.get("rank"), "listCapturedAt": t.get("listCapturedAt")}
    if not data:
        return row
    de, pf = data["lead"]["detail"], data["lead"]["performance"]
    al = pf["ALL"]
    row.update({
        "name": de.get("nickname") or t.get("name"), "avatarUrl": de.get("avatarUrl"), "status": de.get("status"), "portfolioType": de.get("portfolioType"),
        "profitSharingRate": de.get("profitSharingRate"), "currentCopyCount": de.get("currentCopyCount"), "maxCopyCount": de.get("maxCopyCount"),
        "aumAmount": de.get("aumAmount"), "marginBalance": de.get("marginBalance"), "copierPnl": de.get("copierPnl"), "copierPnlFlag": False,
        "closeLeadCount": None, "positionShow": False, "startTime": de.get("startTime"), "inferredState": None, "inferredCount": 0,
        "unPnl": de.get("unPnl"), "netTransfer": de.get("netTransfer"),
        "perf": {k: {x: (pf.get(k) or {}).get(x) for x in ("roi", "pnl", "mdd", "winRate")} for k in ("7D", "30D", "90D")},
        "coinTop": [[x["asset"], x["volume"]] for x in (data["lead"]["coinPref"].get("30D") or {}).get("data", [])[:3]],
        # 勝率／筆數／盈虧：Bitunix 官方「全部」期間的盈利／虧損筆數與累計盈虧（含未實現），非本站歸檔的平倉明細
        "trades": al.get("totalOrder"), "winRate": al.get("winRate"), "pnl": al.get("pnl"), "retPct": None,
        "firstOpen": de.get("startTime"), "lastClose": None, "privates": [],
        "generatedAt": data["generatedAt"], "generatedAtText": data["generatedAtText"],
    })
    return row


# ---------------- 疑似注資／出金偵測（flows.py 呼叫）----------------
def run_flows(t, now_ms):
    slug = t["slug"]
    dd = os.path.join(ROOT, "data", slug)
    data = jload(os.path.join(dd, "data.json"))
    if not data or data.get("exchange") != "bitunix":
        return None
    rows = data["daily"]
    snaps = (jload(os.path.join(dd, "snapshots.json"), {}) or {}).get("snapshots") or []
    eq_now = f(data["lead"]["detail"]["marginBalance"])
    ev = []
    for i, r in enumerate(rows):
        prev = rows[i - 1] if i else None
        b0 = prev["base"] if prev and prev["base"] is not None else 0.0
        if r["base"] is None:
            continue
        dlt = r["base"] - b0
        if abs(dlt) < DUST * 2:
            continue
        eb = (prev["equity"] if prev and prev["equity"] is not None else 0.0)
        pct = round(abs(dlt) / eb * 100, 1) if eb > 0.05 else None
        kind = "deposit" if dlt > 0 else "withdraw"
        e = {"kind": kind, "label": "注資（淨轉入）" if dlt > 0 else "出金（淨轉出）", "time": day_ms(r["date"]), "day": day_str(r["date"]), "timeBasis": "day",
             "amount": round(abs(dlt), 2), "eqBefore": round(eb, 2), "pct": pct, "source": "每日 ROI 分母推算（pl÷roi）", "conf": "高",
             "confNote": "金額由兩個公開欄位相除得到，與目前累計淨入金對得上；日期只到『日』（UTC+0），不是轉帳時間。"}
        if kind == "deposit" and prev and prev["base"] and eb <= 0.2 * prev["base"]:
            e["topUpRisk"] = True
            e["note"] = f"注資前一天權益推算只剩 {eb:.2f}U（淨入金 {prev['base']:.0f}U 的 {eb / prev['base'] * 100:.0f}%）：歸零／近歸零後補錢。"
        if not prev:
            e["label"] = "首次入金（帶單起始本金）"
        ev.append(e)
    # 快照差額（2 小時一次）：Δ累計淨入金；並與每日序列兩個來源互相核對
    res = {"intervals": 0, "flags": [], "suppressed": 0}
    for a, b in zip(snaps, snaps[1:]):
        res["intervals"] += 1
        d_nt = b["nt"] - a["nt"]
        d_resid = (b["eq"] - a["eq"]) - (b["pnl"] - a["pnl"]) - (b["un"] - a["un"]) - d_nt
        thr = max(FLOOR_U, PCT_EQ * max(a["eq"], 1))
        if abs(d_nt) >= DUST:
            if not any(abs(x["time"] - b["t"]) <= 2 * 86400_000 and x["kind"] == ("deposit" if d_nt > 0 else "withdraw") and abs(x["amount"] - abs(d_nt)) < 0.05 for x in ev):
                ev.append({"kind": "deposit" if d_nt > 0 else "withdraw", "label": "注資（淨轉入）" if d_nt > 0 else "出金（淨轉出）", "time": b["t"], "timeBasis": "snapshot",
                           "amount": round(abs(d_nt), 2), "eqBefore": round(a["eq"], 2), "pct": round(abs(d_nt) / a["eq"] * 100, 1) if a["eq"] > 0.05 else None,
                           "source": "官方累計淨入金（netTransfer）兩次快照差", "conf": "高",
                           "confNote": "累計淨入金是 Bitunix 公開欄位；時間為兩次快照之間（最多差 2 小時）。轉帳明細本身未公開。"})
        if abs(d_resid) >= thr:
            res["flags"].append({"t": b["t"], "fromT": a["t"], "resid": round(d_resid, 2), "dEq": round(b["eq"] - a["eq"], 2), "dPnl": round(b["pnl"] - a["pnl"], 2),
                                 "dUn": round(b["un"] - a["un"], 2), "dNet": round(d_nt, 2), "conf": "低", "status": "待確認"})
    # 第二來源核對：累計淨入金 vs 每日序列分母
    base_last = rows[-1]["base"] if rows else None
    nt = data["lead"]["detail"]["netTransfer"]
    cross = {"netTransfer": round(nt, 4), "dailyBase": base_last, "diff": None if base_last is None else round(nt - base_last, 4)}
    cross["ok"] = cross["diff"] is not None and abs(cross["diff"]) < 0.05
    ev.sort(key=lambda e: -e["time"])
    lo7 = now_ms - 7 * 86400_000
    rec = [e for e in ev if e["time"] >= lo7]
    d120 = now_ms - 120 * 86400_000
    w120 = [e for e in ev if e["time"] >= d120]
    dep = sum(e["amount"] for e in w120 if e["kind"] == "deposit"); wd = sum(e["amount"] for e in w120 if e["kind"] == "withdraw")
    tot = {"depN": sum(1 for e in w120 if e["kind"] == "deposit"), "dep": round(dep, 2), "wdN": sum(1 for e in w120 if e["kind"] == "withdraw"), "wd": round(wd, 2), "net": round(dep - wd, 2)}
    out = {"slug": slug, "exchange": "bitunix", "generatedAt": now_ms, "generatedAtText": datetime.fromtimestamp(now_ms / 1000, TZ).strftime("%Y/%m/%d %H:%M"),
           "equity": eq_now, "transfers": {"events": ev, "totals": {"d120": tot}, "official": False,
                                          "note": "Bitunix 的轉帳明細（劃轉歷史）未登入不公開；這裡的入金／出金事件由公開『累計淨入金』與 ROI 分母推算。"},
           "residual": res, "crossCheck": cross, "snapshots": len(snaps),
           "params": {"floorU": FLOOR_U, "pctEq": PCT_EQ, "dust": DUST}}
    write_atomic(os.path.join(dd, "flows.json"), json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    last = rec[0] if rec else None
    rf = [x for x in res["flags"] if x["t"] >= lo7]
    return {"recent": len(rec), "recentFlags": len(rf), "state": "bitunix", "snapshots": len(snaps), "transfersArchived": len(ev),
            "net7": round(sum(e["amount"] * (1 if e["kind"] == "deposit" else -1) for e in rec), 2),
            "dep7": round(sum(e["amount"] for e in rec if e["kind"] == "deposit"), 2),
            "wd7": round(sum(e["amount"] for e in rec if e["kind"] == "withdraw"), 2),
            "topUp": any(e.get("topUpRisk") for e in rec),
            "last": {"t": last["time"], "kind": last["kind"], "amount": last["amount"]} if last else None, "d120": tot}


def guide_row(t, now):
    dd = os.path.join(ROOT, "data", t["slug"])
    d = jload(os.path.join(dd, "data.json"))
    if not d:
        return {"slug": t["slug"], "name": t.get("name"), "ok": False}
    de, pf, b = d["lead"]["detail"], d["lead"]["performance"], d.get("behavior") or {}
    fl = jload(os.path.join(dd, "flows.json"), {}) or {}
    return {"slug": t["slug"], "name": de.get("nickname") or t.get("name"), "ok": True, "exchange": "bitunix", "limited": True,
            "generatedAtText": d["generatedAtText"], "now": now, "flags": d.get("flags") or [], "behavior": b, "availability": d.get("availability"),
            "equity": f(de["marginBalance"]), "unPnl": de["unPnl"], "netTransfer": de["netTransfer"], "perf": pf,
            "flows": {"d120": ((fl.get("transfers") or {}).get("totals") or {}).get("d120")},
            "positionsHidden": True}


if __name__ == "__main__":
    import sys
    cfg = json.load(open(os.path.join(ROOT, "traders.json"), encoding="utf-8"))
    for t in cfg["traders"]:
        if t.get("exchange") == "bitunix" and (len(sys.argv) < 2 or t["slug"] in sys.argv[1:]):
            run_trader(t)
