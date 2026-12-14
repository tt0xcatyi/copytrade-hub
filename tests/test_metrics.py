"""Unit, synthetic gate, and live invariant tests for Copytrade Hub v2 (stdlib unittest only)."""
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import infer_positions  # noqa: E402
import metrics  # noqa: E402


class TestMetricMathAndGates(unittest.TestCase):
    def test_wilson_95_bounds(self):
        lo, hi = metrics.wilson_95(90, 100)
        self.assertGreater(lo, 82.0)
        self.assertLess(lo, 85.0)
        self.assertGreater(hi, 94.0)
        self.assertLess(hi, 96.0)
        self.assertIsNone(metrics.wilson_95(0, 0))

    def test_drawdown_episodes(self):
        series = [
            {"d": "2026-01-01", "idx": 1.0},
            {"d": "2026-01-02", "idx": 1.2},
            {"d": "2026-01-03", "idx": 0.9},   # -25% from 1.2
            {"d": "2026-01-05", "idx": 1.25},  # recovered in 2 days
            {"d": "2026-01-06", "idx": 1.0},   # -20% active drawdown
        ]
        max_dd, cur_dd, eps = metrics.compute_drawdowns(series)
        self.assertAlmostEqual(max_dd["value"], 25.0, places=2)
        self.assertEqual(max_dd["peakDate"], "2026-01-02")
        self.assertEqual(max_dd["troughDate"], "2026-01-03")
        self.assertEqual(max_dd["recoveryDate"], "2026-01-05")
        self.assertEqual(max_dd["ddDays"], 1)
        self.assertEqual(max_dd["recoveryDays"], 2)
        self.assertTrue(max_dd["recovered"])
        self.assertAlmostEqual(cur_dd["value"], 20.0, places=2)
        self.assertEqual(len(eps), 2)

    def test_snapshot_overflow_archives_never_deletes(self):
        with tempfile.TemporaryDirectory() as tmp:
            orig_keep = infer_positions.SNAP_KEEP
            try:
                infer_positions.SNAP_KEEP = 3
                base_ts = 1_760_000_000_000  # 2025-10
                for i in range(5):
                    infer_positions.append_snapshot(
                        tmp, "test", {"t": base_ts + i * 7_200_000, "state": "open", "marginBalance": 1000 + i, "pos": []}
                    )
                with open(os.path.join(tmp, "positions_snapshots.json"), encoding="utf-8") as fh:
                    hot = json.load(fh)
                self.assertEqual(len(hot["snapshots"]), 3)
                total = metrics.count_all_snapshots(tmp, "binance")
                self.assertEqual(total, 5)
            finally:
                infer_positions.SNAP_KEEP = orig_keep

    def test_synthetic_binance_twr_verified_and_sample_gate(self):
        """Verified 20-day synthetic trader passes TWR gate but triggers <30d Sharpe sample gate."""
        with tempfile.TemporaryDirectory() as tmp:
            start_ms = metrics.day_to_ms_utc("2026-10-01")
            pts = [[start_ms + i * metrics.DAY_MS, round(i * 10.0, 2)] for i in range(20)]
            data = {
                "generatedAt": start_ms + 19 * metrics.DAY_MS + 3600_000,
                "lead": {
                    "detail": {"startTime": start_ms, "marginBalance": "1190.0"},
                    "charts": {"PNL_365D": pts},
                },
            }
            transfers = {
                "rows": {
                    "k1": {
                        "acct": "999",
                        "time": start_ms + 60_000,
                        "transType": "LEAD_INVEST",
                        "coin": "USDT",
                        "amount": "1000.0",
                    }
                }
            }
            with open(os.path.join(tmp, "transfers.json"), "w", encoding="utf-8") as fh:
                json.dump(transfers, fh)
            series, info = metrics.build_binance_series({"pid": "999"}, data, tmp)
            self.assertEqual(info["twrStatus"], "verified")
            self.assertTrue(info["twrValid"])
            tw = metrics.compute_twr_metrics(series, info)
            self.assertTrue(tw["available"])
            self.assertAlmostEqual(tw["twr"]["ALL"]["value"], 19.0, delta=0.5)
            # Sample gate (<30 days) blocks Sharpe
            self.assertIsNone(tw["sharpe"]["value"])
            self.assertEqual(tw["sharpe"]["basis"], "na")
            self.assertIn("樣本不足", tw["sharpe"]["reason"])

    def test_synthetic_profit_funded_withdrawal_safeguard(self):
        """Withdrawing more than start-of-day equity after intraday profit must use e_prev as denominator."""
        with tempfile.TemporaryDirectory() as tmp:
            d0 = metrics.day_to_ms_utc("2026-10-01")
            d1 = metrics.day_to_ms_utc("2026-10-02")
            pts = [[d0, 0.0], [d1, 2000.0]]  # Day 1 earns +2000 on 1000 equity (+200%)
            # Then withdraws -1500 midday; ending equity = 1000 + 2000 - 1500 = 1500
            data = {
                "generatedAt": d1 + 18 * 3600_000,
                "lead": {
                    "detail": {"startTime": d0, "marginBalance": "1500.0"},
                    "charts": {"PNL_365D": pts},
                },
            }
            transfers = {
                "rows": {
                    "k1": {"acct": "999", "time": d0 + 60_000, "transType": "LEAD_INVEST", "coin": "USDT", "amount": "1000.0"},
                    "k2": {"acct": "999", "time": d1 + 12 * 3600_000, "transType": "LEAD_WITHDRAW", "coin": "USDT", "amount": "1500.0"},
                }
            }
            with open(os.path.join(tmp, "transfers.json"), "w", encoding="utf-8") as fh:
                json.dump(transfers, fh)
            series, info = metrics.build_binance_series({"pid": "999"}, data, tmp)
            self.assertEqual(info["twrStatus"], "verified")
            self.assertEqual(info["diagnostics"]["intradayFlowAdjustedDays"], 1)
            self.assertAlmostEqual(series[1]["r"], 2.0, places=4)


class TestLiveInvariantsAndHistoricalFacts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(os.path.join(ROOT, "traders.json"), encoding="utf-8") as fh:
            cls.cfg = json.load(fh)
        cls.by_slug = {t["slug"]: t for t in cls.cfg["traders"]}

    def _run_one(self, slug):
        t = self.by_slug[slug]
        m = metrics.build_trader_metrics(t, {"ok": True}, 1_796_800_000_000)
        self.assertIsNotNone(m)
        return m

    def test_all_live_traders_respect_gate_invariants(self):
        """Every live trader must obey TWR gate, <30d sample gate, and no-retPct invariants."""
        for t in self.cfg["traders"]:
            m = self._run_one(t["slug"])
            q = m["quality"]
            tw = m["twrMetrics"]
            if not q["twrValid"]:
                self.assertFalse(tw["available"], f"{t['slug']} leaked twrMetrics despite invalid gate")
                self.assertIsNone(tw["sharpe"]["value"])
                self.assertEqual(tw["sharpe"]["basis"], "na")
            elif q["seriesDays"] < metrics.MIN_RISK_DAYS:
                self.assertIsNone(tw["sharpe"]["value"], f"{t['slug']} leaked Sharpe with <30 days")
                self.assertEqual(tw["sharpe"]["basis"], "na")
            if m["tradeMetrics"]["available"]:
                self.assertEqual(m["tradeMetrics"]["defaultScope"], "closed")
                for mo in m["tradeMetrics"]["closed"]["monthly"]:
                    self.assertNotIn("retPct", mo)

    def test_aoying_historical_negative_path_degrades(self):
        """A negative reconstructed equity path must fail the TWR gate.

        Live aoying minEquity changes on every fetch, so this uses the fixed
        fixture tests/fixtures/negative_equity_path.json (expected minEquity -2100)
        instead of data/aoying.
        """
        path = os.path.join(ROOT, "tests", "fixtures", "negative_equity_path.json")
        with open(path, encoding="utf-8") as fh:
            fixture = json.load(fh)
        with tempfile.TemporaryDirectory() as tmp:
            with open(os.path.join(tmp, "transfers.json"), "w", encoding="utf-8") as fh:
                json.dump(fixture["transfers"], fh)
            series, info = metrics.build_binance_series(
                {"pid": fixture["pid"]}, fixture["data"], tmp
            )
        tw = metrics.compute_twr_metrics(series, info)
        self.assertEqual(info["twrStatus"], "failed")
        self.assertFalse(tw["available"])
        self.assertEqual(info["diagnostics"]["minEquity"], fixture["expectedMinEquity"])
        self.assertLess(info["diagnostics"]["minEquity"], 0)

    def test_sky_historical_transfers_truncation_degrades(self):
        """sky already has >=500 archived transfers and must stay flagged truncated and degraded."""
        m = self._run_one("sky")
        self.assertTrue(m["quality"]["transfersTruncated"])
        self.assertEqual(m["quality"]["twrStatus"], "truncated")
        self.assertFalse(m["twrMetrics"]["available"])

    def test_bitunix_autan_historical_wipeout_and_adapter(self):
        """Bitunix autan has an immutable 2026-09-18 wipeout in daily_archive and maps to unified schema."""
        m = self._run_one("autan")
        self.assertEqual(m["exchange"], "bitunix")
        self.assertEqual(m["quality"]["twrStatus"], "verified_with_wipeout")
        self.assertTrue(m["twrMetrics"]["wipedOut"])
        self.assertEqual(m["twrMetrics"]["wipeoutDate"], "2026-09-18")
        self.assertAlmostEqual(m["twrMetrics"]["maxDD"]["value"], 100.0, places=1)
        self.assertFalse(m["tradeMetrics"]["available"])
        self.assertEqual(m["positionRisk"]["visibility"], "hidden")


if __name__ == "__main__":
    unittest.main()
