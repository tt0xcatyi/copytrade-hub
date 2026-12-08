"""Unit and golden tests for Copytrade Hub v2 metrics & archive safety (stdlib unittest only)."""
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import infer_positions  # noqa: E402
import metrics  # noqa: E402


class TestMetricMath(unittest.TestCase):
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


class TestGoldenTraders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(os.path.join(ROOT, "traders.json"), encoding="utf-8") as fh:
            cls.cfg = json.load(fh)
        cls.by_slug = {t["slug"]: t for t in cls.cfg["traders"]}

    def _run_one(self, slug):
        t = self.by_slug[slug]
        m = metrics.build_trader_metrics(t, {"ok": True}, 1_796_700_000_000)
        self.assertIsNotNone(m)
        return m

    def test_aoying_twr_gate_degrades_honestly(self):
        """aoying has intraday negative reconstructed equity path and MUST degrade (never emit fake Sharpe/MaxDD)."""
        m = self._run_one("aoying")
        self.assertEqual(m["quality"]["twrStatus"], "failed")
        self.assertFalse(m["quality"]["twrValid"])
        self.assertFalse(m["twrMetrics"]["available"])
        self.assertIsNone(m["twrMetrics"]["sharpe"]["value"])
        self.assertEqual(m["twrMetrics"]["sharpe"]["basis"], "na")
        self.assertLess(m["quality"]["diagnostics"]["minEquity"], 0)

    def test_sky_transfers_truncation_degrades(self):
        """sky hits the ~500 row transfer API cap and MUST be flagged truncated and degraded."""
        m = self._run_one("sky")
        self.assertTrue(m["quality"]["transfersTruncated"])
        self.assertEqual(m["quality"]["twrStatus"], "truncated")
        self.assertFalse(m["twrMetrics"]["available"])

    def test_eth_sun_verified_twr_and_risk_metrics(self):
        """eth-sun passes the verification gate cleanly with 0% start error and valid Sharpe/MaxDD."""
        m = self._run_one("eth-sun")
        self.assertEqual(m["quality"]["twrStatus"], "verified")
        self.assertTrue(m["twrMetrics"]["available"])
        self.assertIsNotNone(m["twrMetrics"]["sharpe"]["value"])
        self.assertIsNotNone(m["twrMetrics"]["maxDD"]["value"])
        self.assertGreater(m["twrMetrics"]["maxDD"]["value"], 50.0)
        # Default scope is fully closed trades; no retPct in monthly rows
        self.assertEqual(m["tradeMetrics"]["defaultScope"], "closed")
        for mo in m["tradeMetrics"]["closed"]["monthly"]:
            self.assertNotIn("retPct", mo)

    def test_nanhaiziya_sample_gate_blocks_sharpe(self):
        """nanhaiziya has <30 days of series so Sharpe/Sortino/Calmar MUST be marked sample insufficient."""
        m = self._run_one("nanhaiziya")
        self.assertEqual(m["quality"]["twrStatus"], "verified")
        self.assertLess(m["quality"]["seriesDays"], 30)
        self.assertIsNone(m["twrMetrics"]["sharpe"]["value"])
        self.assertEqual(m["twrMetrics"]["sharpe"]["basis"], "na")
        self.assertIn("樣本不足", m["twrMetrics"]["sharpe"]["reason"])

    def test_bitunix_autan_adapter_and_wipeout(self):
        """Bitunix autan converts to the same unified schema, records 2026-09-18 wipeout, and flags hidden data."""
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
