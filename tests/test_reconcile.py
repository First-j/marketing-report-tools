import json
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

from reconcile import reconcile

ROOT = Path(__file__).resolve().parents[1]
FULL = {"scope_confirmed": True, "compare": ["spend","leads","orders","conversions","revenue"]}
H = "date,campaign,spend,leads,orders,conversions,revenue\n"
A = H + "2026-01-01,X,0,3,2,4.5,120\n"
B = H + "01.01.2026,X,1.000001,2,3,7,130.50\n"
CASES = [
    (A,B,FULL),
    (A,B,{}),
    (A,B,{"scope_confirmed":True,"compare":["leads"]}),
    (A,H+"2026-01-01,x,1,2,3,4,5\n",FULL),
    (A,H+"2026-01-01,X ,1,2,3,4,5\n",FULL),
    (A+A.splitlines()[1]+"\n",B,FULL),
    (A,H+"2026-01-02,X,1,2,3,4,5\n",FULL),
    (A,B+"2026-01-02,X,1,2\n",FULL),
    (A,B+"2026-02-30,Y,1,2,3,4,5\n",FULL),
    (A,B+"2026-01-01,Итого,1,2,3,4,5\n",FULL),
    (A,H+"2026-01-01,X,-1,1.2,5,6,\n",FULL),
    (A,"date,campaign,conversion value,orders\n2026-01-01,X,40,2\n",FULL),
    (H,B,FULL),
    (H,H,FULL),
    ('\ufeffдата;кампания;лиды;выручка\n01.03.2026;"А; Б";3;1 234,50\n',
     'date\tcampaign\tleads\trevenue\n2026-03-01\tА; Б\t2\t1000\n',
     dict(FULL,a={"decimal_mark":","})),
    (A,H+"2026-01-01,,1,2,3,4,5\n",FULL),
    ("date,campaign,spend\n2026-01-01,🚀,999999999999999.999999\n",
     "date,campaign,spend\n2026-01-01,🚀,0.000001\n",FULL),
    ('date,campaign,spend\n2026-01-01,"Line\nbreak",100\n', B,FULL),
    ("date,campaign,spend\n2026-01-01,<svg/onload=alert(1)>,100\n",
     "date,campaign,spend\n2026-01-01,<svg/onload=alert(1)>,200\n",FULL),
    ("date,campaign,spend\n2026-01-01,=1+1,\u00851\n",
     "date,campaign,spend\n2026-01-01,=1+1,1\n",FULL),
    ("date,campaign,spend\n2026-01-01,X,1\n","date,campaign,spend\n2026-01-01,X,1\n",{"scope_confirmed":True,"compare":["spend","leads"]}),
]


class ReconciliationTests(unittest.TestCase):
    def test_delta_exact_and_no_auto_equivalence(self):
        r = reconcile(A,B,FULL)
        self.assertEqual(r["totals"]["spend"]["delta"],"1.000001")
        self.assertEqual(r["totals"]["leads"]["delta"],"-1")
        self.assertEqual(r["totals"]["orders"]["delta"],"1")
        self.assertEqual(r["totals"]["revenue"]["delta"],"10.5")
        self.assertEqual(r["rows"][0]["date"],"2026-01-01")
        r = reconcile(*CASES[11])
        self.assertIsNone(r["totals"]["revenue"]["delta"])
        self.assertEqual(r["totals"]["revenue"]["reason"],"missing_column")

    def test_missing_requested_metric_both_sources(self):
        r = reconcile(*CASES[-1])
        self.assertIn("leads", r["metrics"])
        self.assertEqual(r["totals"]["leads"]["reason"],"missing_column")
        self.assertIsNone(r["totals"]["leads"]["delta"])

    def test_confirmation(self):
        r = reconcile(A,B)
        self.assertEqual(r["rows"][0]["values"]["spend"],{"a":"0","b":"1.000001","delta":None})
        r = reconcile(A,B,{"scope_confirmed":True,"compare":["leads"]})
        self.assertEqual(r["totals"]["leads"]["delta"],"-1")
        self.assertIsNone(r["totals"]["spend"]["delta"])

    def test_duplicate_and_exact_keys(self):
        for case in CASES[3:5]+[CASES[6]]:
            r = reconcile(*case)
            self.assertEqual(r["statuses"]["matched"],0)
            self.assertEqual(r["totals"]["spend"]["reason"],"unmatched_or_ambiguous")
        r = reconcile(*CASES[5])
        self.assertEqual(r["statuses"]["ambiguous"],1)
        self.assertEqual(r["rows"][0]["values"]["spend"],{"a":None,"b":"1.000001","delta":None})
        self.assertEqual(r["sources"]["a"]["duplicate_rows"],1)

    def test_bad_records_do_not_disappear(self):
        for case in CASES[7:10]:
            r = reconcile(*case)
            self.assertEqual(r["sources"]["b"]["excluded_rows"],1)
            self.assertEqual(r["totals"]["spend"]["reason"],"excluded_rows")
            self.assertIsNone(r["rows"][0]["values"]["spend"]["delta"])

    def test_malformed_same_key_cannot_claim_delta(self):
        a = "date,campaign,spend\n2026-01-01,X,100\n2026-01-01,X\n"
        b = "date,campaign,spend\n2026-01-01,X,150\n"
        report = reconcile(a,b,FULL)
        self.assertEqual(report["sources"]["a"]["excluded_rows"],1)
        self.assertEqual(report["rows"][0]["status"],"ambiguous")
        self.assertEqual(report["rows"][0]["a_uncertain"],1)
        self.assertIsNone(report["rows"][0]["values"]["spend"]["a"])
        self.assertIsNone(report["rows"][0]["values"]["spend"]["delta"])
        self.assertIsNone(report["totals"]["spend"]["delta"])

    def test_metric_coverage(self):
        r = reconcile(*CASES[10])
        self.assertEqual(r["totals"]["spend"]["reason"],"incomplete_values")
        self.assertEqual(r["totals"]["leads"]["reason"],"incomplete_values")
        self.assertIsNone(r["totals"]["revenue"]["delta"])
        self.assertEqual(r["totals"]["orders"]["delta"],"3")

    def test_empty_and_ambiguous_headers(self):
        self.assertEqual(reconcile(H,H,FULL)["totals"]["spend"]["reason"],"empty")
        with self.assertRaises(ValueError):
            reconcile("date,campaign,campaign id,spend\n2026-01-01,X,1,10\n",B,FULL)
        with self.assertRaises(ValueError): reconcile("date,spend\n2026-01-01,1\n",B,FULL)

    def test_limits(self):
        with self.assertRaises(ValueError): reconcile("x"*(4*1024*1024+1),B,FULL)
        with self.assertRaises(ValueError): reconcile(H+("2026-01-01,X,0,3,2,4.5,120\n"*25001),B,FULL)

    def test_cli_synthetic_demo(self):
        p = subprocess.run([sys.executable,str(ROOT/"reconcile.py"),str(ROOT/"examples/ads-demo.csv"),
                            str(ROOT/"examples/crm-demo.csv"),"--b-decimal","comma","--scope-confirmed",
                            "--compare","leads","--strict"],capture_output=True,text=True)
        self.assertEqual(p.returncode,1)
        r=json.loads(p.stdout)
        self.assertEqual(r["statuses"],dict(matched=2,left_only=1,right_only=1,ambiguous=1))
        self.assertEqual(r["rows"][0]["values"]["leads"]["delta"],"-1")
        self.assertIsNone(r["totals"]["leads"]["delta"])

    @unittest.skipUnless(shutil.which("node"),"Node.js required for browser/CLI parity tests")
    def test_cross_engine(self):
        runner = "const {reconcile}=require('./reconcile-core.js');const fs=require('fs');console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,'utf8')).map(x=>reconcile(...x))));"
        p=subprocess.run(["node","-e",runner],cwd=ROOT,input=json.dumps(CASES),capture_output=True,text=True,check=True)
        self.assertEqual(json.loads(p.stdout),[reconcile(*case) for case in CASES])


if __name__=="__main__":
    unittest.main()
