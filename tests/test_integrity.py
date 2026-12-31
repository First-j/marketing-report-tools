"""Regression and cross-runtime checks. Node is optional for CLI-only use."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from audit import audit, markdown

ROOT = Path(__file__).resolve().parents[1]
CASES = [
    ("impressions,clicks\n100,5\n,\n", None, "."),
    ("impressions,clicks\n100,5\n10\n", None, "."),
    ("impressions,clicks\n", None, "."),
    ("spend\n10,50\n", None, ","),
    ("\ufeffдата;название_кампании;показы;клики;расход\n29.02.2024;\"Пример; А\";1 000;3;1 234,50\n", None, ","),
    ('campaign,clicks,spend\r\n"A\r\n""B""",2,0.000001\r\n"== note",0,2.0\r\n', None, "."),
    ("campaign,impressions,clicks\nDemo,100,2\nИтого,100,2\n", None, "."),
    ("impressions|clicks|spend|conversions|revenue\n1|1|999999999999999.999999|0.000001|1\n", None, "."),
    ("spend,clicks\n9999999999999999,1\n3.0000001,1\n", None, "."),
    ("date,spend\n0000-02-29,0\n1900-02-29,1\n2000-02-29,2\n", None, "."),
    ("clicks,spend\n" + "1,2\n" * 253, None, "."),
    ("impressions,clicks,spend,conversions,revenue\n3,2,1.23445,2,2\n", None, "."),
    ("spend\n0.000001\n", None, "."),
    ("clicks\tspend\n2\t3.1\n", None, "."),
    ("spend\n\"\"\n\n", None, "."),
    ("spend\n\ufeff10\n", None, "."),
    ("spend\n\u008510\u0085\n", None, "."),
    ("spend\n\u001c10\n", None, "."),
    ("views,clicks\n25,3\n", None, "."),
    ("campaign,spend\nA,-1\nB,N/A\nC,0\n", ",", "."),
    ("campaign,spend\n\"a, 'b'\",3.00\n\"a, 'b'\",3.00\n", None, "."),
]


class IntegrityTests(unittest.TestCase):
    def test_record_of_missing_values_is_data(self):
        report = audit(CASES[0][0])
        self.assertEqual(report["rows"], 2)
        self.assertIsNone(report["kpis"]["CTR_pct"])
        self.assertEqual(report["missing"], {"clicks": 1, "impressions": 1})

    def test_incomplete_and_summary_are_not_totals(self):
        self.assertEqual(audit(CASES[1][0])["malformed_rows"], 1)
        self.assertEqual(audit(CASES[2][0])["issues"][0]["code"], "empty_report")
        self.assertIsNone(audit(CASES[6][0])["totals"]["clicks"])

    def test_large_values_half_up_and_bounds(self):
        self.assertEqual(audit(CASES[7][0])["kpis"]["CPA"], "999999999999999999999.0000")
        self.assertEqual(audit(CASES[8][0])["invalid"]["spend"], 2)
        self.assertEqual(audit("clicks,spend\n1,1.23445\n")["kpis"]["CPC"], "1.2345")

    def test_issue_cap_preserves_count(self):
        r = audit(CASES[10][0])
        self.assertEqual(len(r["issues"]), 250)
        self.assertEqual(r["issue_count"], 252)
        self.assertIn("not displayed: 2", markdown(r))

    def test_no_data_strict(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "empty.csv"
            p.write_text("spend\n", encoding="utf-8")
            result = subprocess.run([sys.executable, ROOT/"audit.py", p, "--strict"], capture_output=True)
            self.assertEqual(result.returncode, 1)

    def test_file_limits(self):
        with self.assertRaises(ValueError): audit("clicks\n"+"1\n"*25001)
        with self.assertRaises(ValueError): audit("clicks\0\n1")
        with self.assertRaises(ValueError): audit("x"*(4*1024*1024+1))

    @unittest.skipUnless(shutil.which("node"), "Install Node.js to run browser/CLI parity tests")
    def test_browser_matches_python(self):
        expected = [audit(*case) for case in CASES]
        runner = "const {audit}=require('./audit-core.js');const fs=require('fs');console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,'utf8')).map(args=>audit(...args))));"
        actual = subprocess.run(["node", "-e", runner], input=json.dumps(CASES), cwd=ROOT, text=True, capture_output=True, check=True)
        self.assertEqual(json.loads(actual.stdout), expected)


if __name__ == "__main__":
    unittest.main()
