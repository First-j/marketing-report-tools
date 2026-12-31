import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from audit import audit, parse_number

ROOT = Path(__file__).resolve().parents[1]


class ReportTests(unittest.TestCase):
    def test_weighted_metrics(self):
        r = audit("impressions,clicks,spend,conversions,revenue\n100,10,50,2,100\n900,30,90,3,200\n")
        self.assertEqual(r["kpis"]["CTR_pct"], "4.0000")
        self.assertEqual(r["kpis"]["CPC"], "3.5000")
        self.assertEqual(r["kpis"]["CPA"], "28.0000")
        self.assertEqual(r["kpis"]["CVR_pct"], "12.5000")
        self.assertEqual(r["kpis"]["ROAS"], "2.1429")

    def test_russian_decimal_and_whitespace(self):
        r = audit("дата;показы;клики;расход\n01.01.2026;1 000;25;1 234,50\n", decimal_mark=",")
        self.assertEqual(r["totals"]["spend"], "1234.50")
        self.assertEqual(r["kpis"]["CTR_pct"], "2.5000")
        self.assertFalse(r["issues"])

    def test_missing_not_zero(self):
        r = audit("impressions,clicks,spend\n100,0,0\n100,,20\n")
        self.assertIsNone(r["totals"]["clicks"])
        self.assertIsNone(r["kpis"]["CPC"])
        self.assertEqual(r["totals"]["spend"], "20")
        self.assertEqual(r["missing"]["clicks"], 1)

    def test_exact_duplicates_retained(self):
        r = audit("impressions,clicks\n10,2\n10,2\n")
        self.assertEqual(r["duplicate_rows"], 1)
        self.assertEqual(r["totals"]["clicks"], "4")

    def test_bad_rows(self):
        r = audit("date,impressions,clicks,spend\n2026-02-30,10,11,-1\n", delimiter=",")
        self.assertEqual({i["code"] for i in r["issues"]},
                         {"date", "invalid_metric", "clicks_gt_impressions"})
        self.assertIsNone(r["totals"]["spend"])

    def test_bad_width(self):
        r = audit("impressions,clicks\n10,2\n30\n", delimiter=",")
        self.assertEqual(r["malformed_rows"], 1)
        self.assertIsNone(r["totals"]["clicks"])

    def test_zero_denominator(self):
        r = audit("impressions,clicks,spend\n100,0,10\n")
        self.assertIsNone(r["kpis"]["CPC"])
        self.assertEqual(r["kpis"]["CTR_pct"], "0.0000")

    def test_ambiguous_and_grouping(self):
        with self.assertRaises(ValueError):
            audit("spend,cost\n10,20\n")
        with self.assertRaises(ValueError):
            parse_number("1 2", ".")
        with self.assertRaises(ValueError):
            parse_number("1,234", ".")

    def test_header_only(self):
        r = audit("impressions,clicks\n")
        self.assertIsNone(r["totals"]["clicks"])

    def test_cli_bom_and_strict(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder) / "demo.csv"
            p.write_text("impressions,clicks\n10,20\n", encoding="utf-8-sig")
            run = subprocess.run([sys.executable, str(ROOT / "audit.py"), str(p),
                                  "--format", "json", "--strict"], capture_output=True, text=True)
            self.assertEqual(run.returncode, 1)
            self.assertEqual(json.loads(run.stdout)["issues"][0]["code"], "clicks_gt_impressions")


if __name__ == "__main__":
    unittest.main()
