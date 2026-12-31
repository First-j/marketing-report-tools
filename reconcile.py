#!/usr/bin/env python3
"""Reconcile two daily campaign CSVs locally. No network or third-party dependencies."""
import argparse
import csv
import io
import json
from pathlib import Path
import re
import sys

from audit import (ALIASES as AUDIT_ALIASES, DELIMITERS, MAX_BYTES, MAX_CELLS, MAX_COLS,
                   MAX_ISSUES, MAX_ROWS, WS, check_fields, normalize_header, parse_number, valid_date)

METRICS = ("spend", "leads", "orders", "conversions", "revenue")
ALIASES = {
    "date": AUDIT_ALIASES["date"],
    "campaign": AUDIT_ALIASES["campaign"] + ("campaign id", "id кампании"),
    "spend": AUDIT_ALIASES["spend"],
    "leads": ("leads", "лиды"),
    "orders": ("orders", "заказы"),
    "conversions": AUDIT_ALIASES["conversions"],
    "revenue": ("revenue", "выручка"),
}
UNIT = 1_000_000
UNSAFE_KEY = re.compile(r"[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]")
SUMMARY = {"итого", "всего", "total", "grand total"}


def decimal_string(v):
    if v is None:
        return None
    sign = "-" if v < 0 else ""
    whole, frac = divmod(abs(v), UNIT)
    f = f"{frac:06d}".rstrip("0")
    return f"{sign}{whole}" + ("." + f if f else "")


def iso(value):
    value = value.strip(WS)
    if not valid_date(value):
        return None
    if "." in value:
        d, m, y = value.split(".")
        return f"{y}-{m}-{d}"
    return value


def campaign_ok(c):
    return c is not None and bool(c.strip(WS)) and len(c.encode("utf-16-le")) <= 512 and not UNSAFE_KEY.search(c)


def parse(text, options, side):
    if len(text) > MAX_BYTES or len(text.encode("utf-8")) > MAX_BYTES:
        raise ValueError(f"{side}: File exceeds 4 MiB")
    text = text.removeprefix("\ufeff")
    if not text.strip(WS) or "\0" in text:
        raise ValueError(f"{side}: Empty CSV or NUL")
    sep = options.get("delimiter")
    mark = options.get("decimal_mark", ".")
    if mark not in (".", ","):
        raise ValueError(f"{side}: Unknown decimal mark")
    if sep is None:
        candidates = []
        for s in DELIMITERS.values():
            try:
                h = next(csv.reader(io.StringIO(text, newline=""), delimiter=s, strict=True))
            except (csv.Error, StopIteration):
                continue
            headers = {normalize_header(v) for v in h}
            if headers.intersection(ALIASES["date"]) and headers.intersection(ALIASES["campaign"]):
                candidates.append(s)
        if len(candidates) != 1:
            raise ValueError(f"{side}: Cannot detect unique separator; choose explicitly")
        sep = candidates[0]
    if sep not in DELIMITERS.values():
        raise ValueError(f"{side}: Unsupported delimiter")
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=sep, strict=True)
    hdr = next(reader, [])
    if not hdr or any(not h.strip(WS) for h in hdr):
        raise ValueError(f"{side}: Missing or blank header")
    if len(hdr) > MAX_COLS:
        raise ValueError(f"{side}: Too many columns")
    check_fields(hdr)
    mapping = {}
    for k, aliases in ALIASES.items():
        hits = [i for i, h in enumerate(hdr) if normalize_header(h) in aliases]
        if len(hits) > 1:
            raise ValueError(f"Ambiguous columns: {k}")
        if hits:
            mapping[k] = hits[0]
    metrics = [m for m in METRICS if m in mapping]
    if "date" not in mapping or "campaign" not in mapping or not metrics:
        raise ValueError(f"{side}: Need date, campaign and at least one recognized metric")
    columns = {k: hdr[i] for k, i in mapping.items()}
    keys, issues = {}, []
    rows = excluded_rows = duplicate_rows = issue_count = cells = 0
    first = last = None

    def warn(line, code, field):
        nonlocal issue_count
        issue_count += 1
        if len(issues) < MAX_ISSUES:
            issues.append({"line": line, "code": code, "field": field})

    for raw in reader:
        check_fields(raw)
        line = reader.line_num
        if not raw:
            continue
        rows += 1
        cells += len(raw)
        if rows > MAX_ROWS or cells > MAX_CELLS or len(raw) > MAX_COLS:
            raise ValueError(f"{side}: Input exceeds 25,000 records, 300,000 cells or 128 columns")
        if len(raw) != len(hdr):
            excluded_rows += 1
            warn(line, "row_width", None)
            # Partial positions can identify a possible key, never a value.
            date = iso(raw[mapping["date"]]) if mapping["date"] < len(raw) else None
            campaign = raw[mapping["campaign"]] if mapping["campaign"] < len(raw) else None
            if date and campaign_ok(campaign) and campaign.strip(WS).lower() not in SUMMARY:
                k = keys.setdefault((date,campaign), {"count":0,"suspect":0,"values":{}})
                k["suspect"] += 1
                warn(line, "possible_key", None)
            continue
        date = iso(raw[mapping["date"]])
        campaign = raw[mapping["campaign"]]
        valid_campaign = campaign_ok(campaign)
        if not date or not valid_campaign:
            excluded_rows += 1
            if not date:
                warn(line, "invalid_date", "date")
            if not valid_campaign:
                warn(line, "invalid_campaign", "campaign")
            continue
        if campaign.strip(WS).lower() in SUMMARY:
            excluded_rows += 1
            warn(line, "possible_summary", "campaign")
            continue
        first = date if first is None or date < first else first
        last = date if last is None or date > last else last
        key = (date, campaign)
        values = {}
        for m in metrics:
            try:
                n = parse_number(raw[mapping[m]], mark)
                if n is None:
                    values[m] = None
                    warn(line, "missing_metric", m)
                elif m in ("leads", "orders") and n != n.to_integral_value():
                    raise ValueError("Expected whole count")
                else:
                    values[m] = int(n * UNIT)
            except ValueError:
                values[m] = None
                warn(line, "invalid_metric", m)
        if key in keys:
            k = keys[key]
            if k["count"]:
                duplicate_rows += 1
                warn(line, "duplicate_key", None)
            else:
                k["values"] = values
            k["count"] += 1
        else:
            keys[key] = {"count": 1, "suspect": 0, "values": values}

    if not rows:
        warn(1, "empty_report", None)
    return keys, {"rows": rows, "excluded_rows": excluded_rows, "duplicate_rows": duplicate_rows,
                  "min_date": first, "max_date": last, "columns": columns,
                  "issues": issues, "issue_count": issue_count}


def reconcile(left, right, options=None):
    opts = options or {}
    scope_confirmed = opts.get("scope_confirmed") is True
    requested = opts.get("compare", [])
    if not isinstance(requested, list) or any(m not in METRICS for m in requested):
        raise ValueError("Unknown metric confirmation")
    compare = [m for m in METRICS if m in requested]
    a, info_a = parse(left, opts.get("a", {}), "A")
    b, info_b = parse(right, opts.get("b", {}), "B")
    metrics = [m for m in METRICS if m in info_a["columns"] or m in info_b["columns"] or m in compare]
    both = {m: m in info_a["columns"] and m in info_b["columns"] for m in metrics}
    comparable = [m for m in metrics if scope_confirmed and both[m] and m in compare]
    statuses = dict(matched=0, left_only=0, right_only=0, ambiguous=0)
    sums = {m: [0, 0] for m in metrics}
    pairs = dict.fromkeys(metrics, 0)
    rows = []
    for date, campaign in dict.fromkeys([*a, *b]):
        x, y = a.get((date,campaign)), b.get((date,campaign))
        ac = x["count"] if x else 0
        bc = y["count"] if y else 0
        au = x["suspect"] if x else 0
        bu = y["suspect"] if y else 0
        status = "ambiguous" if ac > 1 or bc > 1 or au or bu else "matched" if ac and bc else "left_only" if ac else "right_only"
        statuses[status] += 1
        values = {}
        for m in metrics:
            u = x["values"].get(m) if ac == 1 and not au else None
            v = y["values"].get(m) if bc == 1 and not bu else None
            d = None
            if status == "matched" and not (info_a["excluded_rows"] or info_b["excluded_rows"]) and m in comparable and u is not None and v is not None:
                d = v - u
                pairs[m] += 1
                sums[m][0] += u
                sums[m][1] += v
            values[m] = {"a": decimal_string(u), "b": decimal_string(v), "delta": decimal_string(d)}
        rows.append({"date": date, "campaign": campaign, "status": status, "a_count": ac, "b_count": bc, "a_uncertain": au, "b_uncertain": bu, "values": values})
    totals = {}
    for m in metrics:
        reason = None
        if not both[m]:
            reason = "missing_column"
        elif not scope_confirmed or m not in compare:
            reason = "unconfirmed_definition"
        elif info_a["excluded_rows"] or info_b["excluded_rows"]:
            reason = "excluded_rows"
        elif not rows:
            reason = "empty"
        elif statuses["matched"] != len(rows):
            reason = "unmatched_or_ambiguous"
        elif pairs[m] != len(rows):
            reason = "incomplete_values"
        u, v = sums[m]
        totals[m] = {"a": None if reason else decimal_string(u), "b": None if reason else decimal_string(v),
                     "delta": None if reason else decimal_string(v-u), "compared_keys": pairs[m], "reason": reason}
    return {"scope_confirmed": scope_confirmed, "confirmed_metrics": compare,
            "sources": {"a": info_a, "b": info_b}, "statuses": statuses, "metrics": metrics,
            "comparable_metrics": comparable, "totals": totals, "rows": rows}


def read_csv(path):
    with path.open("rb") as f:
        content = f.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise ValueError("File exceeds 4 MiB")
    return content.decode("utf-8-sig")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    for side, desc in (("a", "Advertising export"), ("b", "CRM or call-tracking export")):
        p.add_argument(side, type=Path, help=desc)
        p.add_argument(f"--{side}-delimiter", choices=DELIMITERS)
        p.add_argument(f"--{side}-decimal", choices=("dot", "comma"), default="dot")
    p.add_argument("--scope-confirmed", action="store_true", help="Confirm same period, timezone, date basis, attribution and campaign IDs")
    p.add_argument("--compare", action="append", choices=METRICS, default=[], help="Repeat for every field with the same definition, units and currency")
    p.add_argument("--strict", action="store_true", help="Exit 1 on incomplete, discrepant or unconfirmed comparable fields")
    args = p.parse_args(argv)
    options = {"scope_confirmed": args.scope_confirmed, "compare": args.compare}
    for side in ("a", "b"):
        options[side] = {"delimiter": DELIMITERS.get(getattr(args, side+"_delimiter")),
                         "decimal_mark": "," if getattr(args, side+"_decimal")=="comma" else "."}
    try:
        r = reconcile(read_csv(args.a), read_csv(args.b), options)
    except (OSError, UnicodeError, csv.Error, ValueError) as exc:
        print(f"Input error: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(r, ensure_ascii=False, indent=2))
    bad = any(s["issue_count"] for s in r["sources"].values()) or any(t["reason"] or t["delta"] != "0" for t in r["totals"].values())
    # Opposing discrepancies can cancel in the grand total.
    bad = bad or any(v["delta"] not in (None,"0") for row in r["rows"] for v in row["values"].values())
    return int(args.strict and bad)


if __name__ == "__main__":
    raise SystemExit(main())
