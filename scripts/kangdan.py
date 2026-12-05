#!/usr/bin/env python3
"""扛單檢查：從各帶單員已抓好的公開資料（data/<slug>/data.json、orders_archive.json）計算指標，輸出 data/guide.json / data/guide.js。
只讀本機檔案、不連網；新帶單員加進 traders.json 後下一次執行就會自動產生指標。
判定文字（verdict）放在 guide/verdicts.json，沒有條目的帶單員顯示「尚未人工判定」與自動訊號。"""
import json
import os
import statistics
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = timezone(timedelta(hours=8))
DAY = 86400000


def load(p):
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


def f(x, d=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return d


def stats(vals):
    vals = [v for v in vals if v is not None]
    if not vals:
        return {"n": 0, "mean": None, "median": None}
    return {"n": len(vals), "mean": round(statistics.mean(vals), 2), "median": round(statistics.median(vals), 2)}


def side_block(ts):
    wins = [t for t in ts if t["pnl"] > 0]
    loss = [t for t in ts if t["pnl"] <= 0]
    h = stats([t["holdMin"] / 1440 for t in ts])
    return {**h, "net": round(sum(t["pnl"] for t in ts), 2), "wins": len(wins), "losses": len(loss),
            "sumWins": round(sum(t["pnl"] for t in wins), 2), "sumLosses": round(sum(t["pnl"] for t in loss), 2),
            "winHoldMean": stats([t["holdMin"] / 1440 for t in wins])["mean"],
            "lossHoldMean": stats([t["holdMin"] / 1440 for t in loss])["mean"]}


def trade_row(t):
    m = t.get("margin") or 0
    return {"symbol": t["symbol"].replace("USDT", ""), "side": t["side"], "lev": t.get("leverage"), "opened": t["opened"], "closed": t["closed"],
            "holdDays": round(t["holdMin"] / 1440, 1), "pnl": round(t["pnl"], 2), "retPct": round(t["pnl"] / m * 100, 2) if m else None}


def analyse(slug, name, now):
    dp = os.path.join(ROOT, "data", slug, "data.json")
    if not os.path.exists(dp):
        return {"slug": slug, "name": name, "ok": False}
    d = load(dp)
    de, pf = d["lead"]["detail"], d["lead"]["performance"]
    trades = d["trades"]
    closed = [t for t in trades if not t.get("partial")]
    partial = [t for t in trades if t.get("partial")]
    longs = [t for t in closed if t["side"] == "Long"]
    shorts = [t for t in closed if t["side"] == "Short"]
    out = {"slug": slug, "name": de.get("nickname") or name, "ok": True, "generatedAtText": d["generatedAtText"], "now": now}
    out["closed"] = {"n": len(closed), "first": min((t["opened"] for t in closed), default=None), "last": max((t["closed"] for t in closed), default=None),
                     "all": side_block(closed), "long": side_block(longs), "short": side_block(shorts)}
    losers = sorted([t for t in closed if t["pnl"] < 0], key=lambda t: t["pnl"])
    out["biggestLosses"] = [trade_row(t) for t in losers[:3]]
    out["longestHolds"] = [trade_row(t) for t in sorted(closed, key=lambda t: -t["holdMin"])[:3]]
    out["longHoldLosers"] = {"minDays": 14, "n": sum(1 for t in losers if t["holdMin"] >= 14 * 1440),
                             "sum": round(sum(t["pnl"] for t in losers if t["holdMin"] >= 14 * 1440), 2)}
    # 單筆最大虧損 vs 同方向其他單的獲利合計
    if losers:
        b = losers[0]
        same = [t for t in closed if t["side"] == b["side"] and t is not b]
        out["biggestLossVs"] = {**trade_row(b), "sameSideOtherWins": round(sum(t["pnl"] for t in same if t["pnl"] > 0), 2),
                                "sameSideOtherNet": round(sum(t["pnl"] for t in same), 2), "sameSideN": len(same)}
    # 部分平倉（仍持倉）
    prow = []
    for t in sorted(partial, key=lambda t: t["opened"]):
        prow.append({"symbol": t["symbol"].replace("USDT", ""), "side": t["side"], "lev": t.get("leverage"), "opened": t["opened"],
                     "ageDays": round((now - t["opened"]) / DAY, 1), "avgCost": t["avgCost"], "avgClose": t["avgClose"], "maxQty": t["maxQty"],
                     "realized": round(t["pnl"], 2)})
    out["partial"] = {"n": len(prow), "long": sum(1 for p in prow if p["side"] == "Long"), "short": sum(1 for p in prow if p["side"] == "Short"),
                      "over30d": sum(1 for p in prow if p["ageDays"] >= 30), "oldestDays": max((p["ageDays"] for p in prow), default=None), "rows": prow[:25]}
    # 持倉：公開（真實）或推算
    I = d.get("inferred")
    pos, source = [], None
    if d.get("openPositions"):
        source = "real"
        for p in d["openPositions"]:
            amt = f(p.get("positionAmount"))
            side = "Long" if (p.get("positionSide") == "LONG" or (p.get("positionSide") == "BOTH" and amt > 0)) else "Short"
            ent, mk = f(p.get("entryPrice")), f(p.get("markPrice"))
            pos.append({"symbol": p["symbol"].replace("USDT", ""), "side": side, "lev": p.get("leverage"), "qty": abs(amt), "entry": ent, "mark": mk,
                        "upnl": round(f(p.get("unrealizedProfit")), 2), "notional": round(abs(amt) * mk, 2), "ageDays": None, "conf": "公開"})
    elif I and I.get("positions"):
        source = "inferred"
        for p in I["positions"]:
            pos.append({"symbol": p["symbol"].replace("USDT", ""), "side": p["side"], "lev": p.get("leverage"), "qty": p.get("qty"), "entry": p.get("entry"),
                        "mark": p.get("mark"), "upnl": p.get("upnl"), "roe": p.get("roePct"), "notional": p.get("notional"),
                        "ageDays": round((now - p["opened"]) / DAY, 1) if p.get("opened") else None, "conf": p.get("confidence")})
    equity = f(de.get("marginBalance"))
    sized = [p for p in pos if p.get("upnl") is not None]
    fl = sorted([p for p in sized if p["upnl"] < 0], key=lambda p: p["upnl"])
    out["open"] = {"source": source, "state": (I or {}).get("state") if source != "real" else "real", "n": len(pos), "sized": len(sized),
                   "upnl": round(sum(p["upnl"] for p in sized), 2), "floatLossSum": round(sum(p["upnl"] for p in fl), 2),
                   "floatLossN": len(fl), "notional": round(sum(p.get("notional") or 0 for p in sized), 2), "equity": round(equity, 2),
                   "effLev": round(sum(p.get("notional") or 0 for p in sized) / equity, 2) if equity > 0 and sized else None,
                   "floatLossPctEquity": round(sum(p["upnl"] for p in fl) / equity * 100, 1) if equity > 0 and fl else None,
                   "floatLoss7d": sum(1 for p in fl if (p.get("ageDays") or 0) >= 7),
                   "floatLoss14d": sum(1 for p in fl if (p.get("ageDays") or 0) >= 14),
                   "oldestFloatLossDays": max((p["ageDays"] for p in fl if p.get("ageDays") is not None), default=None),
                   "unsizedN": len(pos) - len(sized), "positions": sorted(pos, key=lambda p: (p.get("upnl") if p.get("upnl") is not None else 1e18))[:30]}
    # 對沖：同幣種同時有多單與空單
    by = {}
    for p in pos:
        by.setdefault(p["symbol"], {})[p["side"]] = p
    hedged = [s for s, v in by.items() if "Long" in v and "Short" in v]
    out["hedge"] = {"symbols": hedged, "n": len(hedged),
                    "longNotional": round(sum(p.get("notional") or 0 for p in pos if p["side"] == "Long"), 2),
                    "shortNotional": round(sum(p.get("notional") or 0 for p in pos if p["side"] == "Short"), 2),
                    "openLongN": sum(1 for p in pos if p["side"] == "Long"), "openShortN": sum(1 for p in pos if p["side"] == "Short")}
    # 槓桿
    levs = [int(float(t["leverage"])) for t in trades if t.get("leverage")] + [int(float(p["lev"])) for p in pos if p.get("lev")]
    out["leverage"] = {"min": min(levs) if levs else None, "max": max(levs) if levs else None, "median": statistics.median(levs) if levs else None,
                       "le3Share": round(sum(1 for x in levs if x <= 3) / len(levs) * 100) if levs else None,
                       "ge20Share": round(sum(1 for x in levs if x >= 20) / len(levs) * 100) if levs else None}
    # 平倉成交（order-history 歸檔）：減倉是否只在獲利時
    op = os.path.join(ROOT, "data", slug, "orders_archive.json")
    if os.path.exists(op):
        arr = load(op)["orders"].values()
        cl = [o for o in arr if (o[1] == "BUY") != (o[2] == "LONG")]
        cl = [o for o in cl if abs(o[6]) >= 1]  # 忽略 <1U 的手續費級雜訊
        w = [o for o in cl if o[6] > 0]
        l = [o for o in cl if o[6] < 0]
        out["fills"] = {"from": min((o[3] for o in arr), default=None), "n": len(cl), "profit": len(w), "loss": len(l), "flat": 0,
                        "profitShare": round(len(w) / len(cl) * 100, 1) if cl else None, "sumProfit": round(sum(o[6] for o in w), 2),
                        "sumLoss": round(sum(o[6] for o in l), 2)}
        # 加碼攤平：同一倉位已持有時，再以「更差的價格」(>0.5%) 加碼的次數
        by_k = {}
        for o in sorted(arr, key=lambda o: o[3]):
            by_k.setdefault((o[0], o[2]), []).append(o)
        adds = against = 0
        for (sym_, ps), fl in by_k.items():
            qty = cost = 0.0
            for o in fl:
                opening = (o[1] == "BUY") == (ps == "LONG")
                if opening:
                    if qty > 1e-12:
                        adds += 1
                        avg = cost / qty
                        if (ps == "LONG" and o[5] < avg * 0.995) or (ps == "SHORT" and o[5] > avg * 1.005):
                            against += 1
                    else:
                        qty = cost = 0.0
                    qty += o[4]
                    cost += o[4] * o[5]
                elif qty > 1e-12:
                    avg = cost / qty
                    take = min(o[4], qty)
                    qty -= take
                    cost -= take * avg
        out["fills"]["adds"] = adds
        out["fills"]["addsAgainst"] = against
    # 重開專案 / 歷史單
    hist = [t for t in trades if t["src"] not in ("current", "partial")]
    out["projects"] = {"closeLeadCount": de.get("closeLeadCount"), "historyN": len(hist), "historyPnl": round(sum(t["pnl"] for t in hist), 2),
                       "historyWinRate": round(sum(1 for t in hist if t["pnl"] > 0) / len(hist) * 100, 1) if hist else None}
    S = d["datasets"]["all"]["summary"]
    out["winRates"] = {"survivor": S["winRate"], "official30": f(pf["30D"].get("winRate"), None), "official180": f(pf["180D"].get("winRate"), None),
                       "official365": f(pf["365D"].get("winRate"), None), "survivorN": S["count"]}
    out["risk"] = {"mdd30": f(pf["30D"].get("mdd")), "mdd90": f(pf["90D"].get("mdd")), "mdd180": f(pf["180D"].get("mdd")), "mdd365": f(pf["365D"].get("mdd")),
                   "roi7": f(pf["7D"].get("roi")), "roi30": f(pf["30D"].get("roi")), "equity": round(equity, 2), "copierPnl": round(f(de.get("copierPnl")), 0),
                   "copyAum": round(f(de.get("copyAum")), 0), "positionShow": d.get("positionShow")}
    fp = os.path.join(ROOT, "data", slug, "flows.json")
    if os.path.exists(fp):  # 公開轉帳紀錄（scripts/flows.py）
        try:
            fj = json.load(open(fp, encoding="utf-8"))
            tt = (fj.get("transfers") or {}).get("totals") or {}
            out["flows"] = {"d30": tt.get("d30"), "d120": tt.get("d120"), "archived": (fj.get("transfers") or {}).get("archived"),
                            "recent": [{"t": e["t"], "kind": e["kind"], "amount": e["amount"], "coin": e.get("coin")} for e in ((fj.get("transfers") or {}).get("events") or []) if e["kind"] in ("deposit", "withdraw")][:5]}
        except Exception:  # noqa
            pass
    out["flags"] = flags(out)
    return out


def flags(o):
    """自動訊號（level: 2=明顯、1=留意）；文字全由數字組成。"""
    F = []
    c, op, pa = o["closed"], o["open"], o["partial"]
    if pa["over30d"]:
        F.append({"k": "partial", "lv": 2 if pa["over30d"] >= 3 else 1, "t": f"有 {pa['over30d']} 筆「部分平倉」倉位已持有超過 30 天（最久 {pa['oldestDays']} 天），代表只了結一部分、其餘仍留在場上"})
    if op["floatLoss14d"]:
        F.append({"k": "floatold", "lv": 2, "t": f"推算有 {op['floatLoss14d']} 個持倉浮虧且已開倉 ≥14 天（推算）；浮虧部位合計約 {op['floatLossSum']:,.0f}U" + (f"，約佔帳戶權益 {abs(op['floatLossPctEquity'])}%" if op.get("floatLossPctEquity") else "")})
    elif op["floatLoss7d"]:
        F.append({"k": "floatold", "lv": 1, "t": f"推算有 {op['floatLoss7d']} 個持倉浮虧且已開倉 ≥7 天（推算）；浮虧合計約 {op['floatLossSum']:,.0f}U"})
    elif op["floatLossN"]:
        F.append({"k": "floatnew", "lv": 1, "t": f"目前有 {op['floatLossN']} 個持倉浮虧（{'推算' if op['source'] == 'inferred' else '公開持倉'}），合計約 {op['floatLossSum']:,.0f}U，開倉未滿 7 天或開倉時間未知"})
    if c["long"]["lossHoldMean"] and c["long"]["winHoldMean"] and c["long"]["losses"] >= 2 and c["long"]["lossHoldMean"] >= 2 * c["long"]["winHoldMean"]:
        F.append({"k": "lossholdlong", "lv": 1, "t": f"多單虧損單平均持有 {c['long']['lossHoldMean']} 天，是獲利單（{c['long']['winHoldMean']} 天）的 2 倍以上"})
    if c["short"]["lossHoldMean"] and c["short"]["winHoldMean"] and c["short"]["losses"] >= 2 and c["short"]["lossHoldMean"] >= 2 * c["short"]["winHoldMean"]:
        F.append({"k": "lossholdshort", "lv": 1, "t": f"空單虧損單平均持有 {c['short']['lossHoldMean']} 天，是獲利單（{c['short']['winHoldMean']} 天）的 2 倍以上"})
    v = o.get("biggestLossVs")
    if v and v["holdDays"] >= 7 and v["sameSideOtherWins"] and abs(v["pnl"]) >= v["sameSideOtherWins"]:
        F.append({"k": "bigloss", "lv": 2, "t": f"單筆最大虧損 {v['symbol']} {v['lev']}x {'多' if v['side'] == 'Long' else '空'} 抱了 {v['holdDays']} 天才認賠 {v['pnl']:,.0f}U，比同方向其他單的獲利合計（{v['sameSideOtherWins']:,.0f}U）還大"})
    elif v and v["holdDays"] >= 7 and v["sameSideOtherWins"] and abs(v["pnl"]) >= 0.5 * v["sameSideOtherWins"]:
        F.append({"k": "bigloss", "lv": 1, "t": f"單筆最大虧損 {v['symbol']} {v['lev']}x {'多' if v['side'] == 'Long' else '空'} 抱了 {v['holdDays']} 天才認賠 {v['pnl']:,.0f}U，相當於同方向其他單獲利合計（{v['sameSideOtherWins']:,.0f}U）的 {abs(v['pnl']) / v['sameSideOtherWins'] * 100:.0f}%"})
    h = o["hedge"]
    if h["n"]:
        F.append({"k": "hedge", "lv": 1, "t": f"目前同幣種同時有多單與空單：{'、'.join(h['symbols'])}（對沖結構可能掩蓋單邊浮虧）"})
    lv = o["leverage"]
    if lv["max"] and lv["max"] >= 20:
        F.append({"k": "lev", "lv": 1, "t": f"槓桿最高 {lv['max']}x（≥20x 的單佔 {lv['ge20Share']}%）：被扛的單一旦逆行會很快接近強平"})
    if lv["median"] is not None and lv["median"] <= 3 and lv["max"]:
        F.append({"k": "lowlev", "lv": 0, "t": f"槓桿偏低（中位數 {lv['median']}x）：浮虧是慢性累積、較不易被強平，但資金會被長期套住"})
    fl = o.get("fills")
    if fl and fl["n"] >= 10 and fl["profitShare"] is not None and fl["profitShare"] >= 90 and op["floatLossN"]:
        F.append({"k": "profitonly", "lv": 1, "t": f"平倉成交 {fl['n']} 筆中 {fl['profitShare']}% 為獲利平倉（僅虧 {fl['loss']} 筆），同時仍有浮虧部位未處理"})
    if fl and fl.get("adds", 0) >= 20 and fl["addsAgainst"] / fl["adds"] >= 0.5:
        F.append({"k": "avgdown", "lv": 1, "t": f"成交紀錄中 {fl['adds']} 次加碼，有 {fl['addsAgainst']} 次（{fl['addsAgainst'] / fl['adds'] * 100:.0f}%）是在比現有均價更差（>0.5%）的價位加碼＝攤平／逆勢加碼"})
    p = o["projects"]
    if (p["closeLeadCount"] or 0) >= 3:
        F.append({"k": "reopen", "lv": 2 if (p["closeLeadCount"] or 0) >= 8 else 1, "t": f"已關閉專案 {p['closeLeadCount']} 次（關閉重開會讓新專案面板重新從零開始，掩蓋舊虧損）" + (f"；撈到的 {p['historyN']} 筆歷史單合計 {p['historyPnl']:,.0f}U、勝率 {p['historyWinRate']}%" if p["historyN"] else "")})
    elif p["historyN"] and p["historyPnl"] < 0:
        F.append({"k": "history", "lv": 1, "t": f"歷史專案單 {p['historyN']} 筆合計 {p['historyPnl']:,.0f}U"})
    w = o["winRates"]
    ref = w["official180"] if w["official180"] is not None else w["official365"]
    if ref is not None and w["survivor"] - ref >= 10:
        F.append({"k": "winrate", "lv": 1, "t": f"現存紀錄勝率 {w['survivor']}%，但官方 180D 勝率只有 {ref:.1f}%：較早的虧損單已被幣安清掉（保留約 120 天）"})
    r = o["risk"]
    if r["mdd90"] >= 40 or r["mdd180"] >= 50:
        F.append({"k": "mdd", "lv": 1, "t": f"官方最大回撤 90D {r['mdd90']:.1f}% / 180D {r['mdd180']:.1f}%"})
    if op["effLev"] and op["effLev"] >= 2:
        F.append({"k": "effLev", "lv": 1, "t": f"推算持倉名目約為權益的 {op['effLev']}x"})
    if r["equity"] == 0 and (op["state"] in ("flat_proven",)):
        F.append({"k": "zeroeq", "lv": 2, "t": "帶單帳戶權益為 0（已被打光或提光），推算目前無持倉"})
    fl_ = o.get("flows") or {}
    d120 = fl_.get("d120") or {}
    if d120.get("depN", 0) >= 3 and (o.get("open") or {}).get("floatLossSum", 0) < 0:
        F.append({"k": "topups", "lv": 1, "t": f"公開轉帳紀錄：近 120 天注資 {d120['depN']} 次、合計 {d120['dep']:,.0f}U（出金 {d120['wdN']} 次、{d120['wd']:,.0f}U），且目前帳上有浮虧持倉；反覆注資可能是補保證金／攤平，需對照浮虧自行判斷"})
    d30 = fl_.get("d30") or {}
    eq_ = (o.get("risk") or {}).get("equity") or 0
    if d30.get("wd", 0) > 0 and eq_ > 0 and d30["wd"] >= 0.25 * (eq_ + d30["wd"]):
        F.append({"k": "withdraw", "lv": 1, "t": f"公開轉帳紀錄：近 30 天出金 {d30['wdN']} 次、合計 {d30['wd']:,.0f}U，約佔目前權益加出金額的 {d30['wd'] / (eq_ + d30['wd']) * 100:.0f}%（帶單本金被提走）"})
    return F


def main():
    cfg = load(os.path.join(ROOT, "traders.json"))
    now = int(datetime.now(TZ).timestamp() * 1000)
    rows = {}
    for t in cfg["traders"]:
        try:
            if t.get("exchange") == "bitunix":  # Bitunix：沒有持倉／成交，只有每日累計盈虧推算的指標
                import bitunix
                rows[t["slug"]] = bitunix.guide_row(t, now)
                continue
            rows[t["slug"]] = analyse(t["slug"], t.get("name"), now)
        except Exception as e:  # noqa
            print(f"[kangdan] {t['slug']} failed: {type(e).__name__}: {e}", file=sys.stderr)
            rows[t["slug"]] = {"slug": t["slug"], "name": t.get("name"), "ok": False, "error": str(e)}
    nowd = datetime.now(TZ)
    g = {"generatedAt": now, "generatedAtText": nowd.strftime("%Y/%m/%d %H:%M"), "order": [t["slug"] for t in cfg["traders"]], "traders": rows}
    js = json.dumps(g, ensure_ascii=False, separators=(",", ":"))
    for name, content in (("guide.json", js), ("guide.js", f"window.GUIDE_DATA = {js};\n")):
        p = os.path.join(ROOT, "data", name)
        with open(p + ".tmp", "w", encoding="utf-8") as fh:
            fh.write(content)
        os.replace(p + ".tmp", p)
    print(f"[kangdan] wrote data/guide.json for {sum(1 for r in rows.values() if r.get('ok'))}/{len(rows)} traders")


if __name__ == "__main__":
    main()
