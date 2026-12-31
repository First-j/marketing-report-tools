#!/usr/bin/env python3
"""Local CSV advertising-report audit. No network or third-party dependencies."""
import argparse
import csv
from collections import Counter
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import io
import json
from pathlib import Path
import re
import sys

ALIASES = {
    "date": ("date", "day", "дата", "день"),
    "campaign": ("campaign", "campaign name", "название кампании", "кампания", "рекламная кампания"),
    "impressions": ("impressions", "views", "показы"),
    "clicks": ("clicks", "клики", "переходы"),
    "spend": ("spend", "cost", "ad spend", "расход", "расходы", "затраты"),
    "conversions": ("conversions", "целевые действия", "конверсии"),
    "revenue": ("revenue", "conversion value", "выручка", "доход", "ценность конверсий"),
}
METRICS = ("impressions", "clicks", "spend", "conversions", "revenue")
COUNTS = {"impressions", "clicks"}
MISSING = {"", "-", "—", "n/a", "na", "null"}
DELIMITERS = {"comma": ",", "semicolon": ";", "tab": "\t", "pipe": "|"}


def normalize_header(s):
    return re.sub(r"\s+", " ", s.strip().lower().replace("_", " ").replace("ё", "е"))


def map_columns(headers):
    mapped = {}
    for key, names in ALIASES.items():
        hits = [i for i, h in enumerate(headers) if normalize_header(h) in names]
        if len(hits) > 1:
            raise ValueError(f"Ambiguous columns for {key}: specify one canonical header")
        if hits:
            mapped[key] = hits[0]
    if not set(mapped).intersection(METRICS):
        raise ValueError("No recognized metrics; use canonical English headers")
    return mapped


def parse_number(value, decimal_mark):
    value = value.strip()
    if value.lower() in MISSING:
        return None
    # Space grouping is supported, but malformed grouping is not silently removed.
    # Dot and comma grouping require explicit conversion outside the tool.
    mark = re.escape(decimal_mark)
    pattern = rf"[+-]?(?:\d+|\d{{1,3}}(?:[ \u00a0\u202f]\d{{3}})+)(?:{mark}\d+)?"
    if not re.fullmatch(pattern, value):
        raise ValueError("Invalid number or decimal/grouping separator")
    value = re.sub("[ \u00a0\u202f]", "", value).replace(decimal_mark, ".")
    try:
        number = Decimal(value)
    except InvalidOperation as exc:
        raise ValueError("Invalid number") from exc
    if not number.is_finite() or number < 0:
        raise ValueError("Expected a nonnegative finite number")
    return number


def valid_date(value):
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            date.fromisoformat(value)
        elif re.fullmatch(r"\d{2}\.\d{2}\.\d{4}", value):
            datetime.strptime(value, "%d.%m.%Y")
        else:
            return False
        return True
    except ValueError:
        return False


def ratio(numerator, denominator, scale=1):
    if numerator is None or denominator is None or denominator == 0:
        return None
    return str((numerator * scale / denominator).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))


def audit(text, delimiter=None, decimal_mark="."):
    if not text.strip():
        raise ValueError("CSV is empty")
    if delimiter is None:
        try:
            delimiter = csv.Sniffer().sniff(text[:8192], delimiters=",;\t|").delimiter
        except csv.Error:
            # A structurally valid one-column export is allowed.
            first = text.splitlines()[0]
            if any(c in first for c in ",;\t|"):
                raise ValueError("Cannot detect separator; set --delimiter explicitly")
            delimiter = ","
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    headers = next(reader, [])
    if not headers or any(not h.strip() for h in headers):
        raise ValueError("Missing or blank header")
    mapping = map_columns(headers)
    totals = {m: Decimal(0) for m in METRICS if m in mapping}
    missing = Counter()
    invalid = Counter()
    seen = {}
    issues = []
    rows = 0
    malformed = 0
    duplicate_rows = 0
    def warn(code, line, field, detail):
        issues.append({"code": code, "line": line, "field": field, "detail": detail})
    for raw in reader:
        line = reader.line_num
        if not raw or all(not cell.strip() for cell in raw):
            continue
        rows += 1
        if len(raw) != len(headers):
            malformed += 1
            warn("row_width", line, None, "Row length differs from header")
            continue
        fingerprint = tuple(raw)
        if fingerprint in seen:
            duplicate_rows += 1
            warn("duplicate_row", line, None, f"Exact repeat of row ending at line {seen[fingerprint]}; retained")
        else:
            seen[fingerprint] = line
        if "date" in mapping:
            value = raw[mapping["date"]].strip()
            if not valid_date(value):
                warn("date", line, "date", "Expected ISO YYYY-MM-DD or DD.MM.YYYY")
        if "campaign" in mapping and not raw[mapping["campaign"]].strip():
            warn("missing_campaign", line, "campaign", "Campaign is blank")
        values = {}
        for metric in totals:
            try:
                val = parse_number(raw[mapping[metric]], decimal_mark)
                if val is None:
                    missing[metric] += 1
                    warn("missing_metric", line, metric, "Missing value, not zero")
                elif metric in COUNTS and val != val.to_integral_value():
                    raise ValueError("Expected whole count")
                else:
                    totals[metric] += val
                values[metric] = val
            except ValueError as exc:
                invalid[metric] += 1
                values[metric] = None
                warn("invalid_metric", line, metric, str(exc))
        impressions, clicks, conversions = (values.get(m) for m in ("impressions", "clicks", "conversions"))
        if impressions is not None and clicks is not None and clicks > impressions:
            warn("clicks_gt_impressions", line, "clicks", "Review platform definitions and data consistency")
        if conversions is not None and clicks is not None and conversions > clicks:
            warn("conversions_gt_clicks", line, "conversions", "May be valid for multiple or view-through conversions; check attribution")
        if values.get("spend") and clicks == 0:
            warn("spend_without_clicks", line, "spend", "May be valid for impression-based campaigns")
    complete = {m: (v if rows and not malformed and not missing[m] and not invalid[m] else None)
                for m, v in totals.items()}
    get = complete.get
    kpis = {
        "CTR_pct": ratio(get("clicks"), get("impressions"), 100),
        "CPC": ratio(get("spend"), get("clicks")),
        "CPA": ratio(get("spend"), get("conversions")),
        "CVR_pct": ratio(get("conversions"), get("clicks"), 100),
        "ROAS": ratio(get("revenue"), get("spend")),
    }
    return {
        "rows": rows, "malformed_rows": malformed, "duplicate_rows": duplicate_rows,
        "columns": {key: headers[i] for key, i in mapping.items()},
        "totals": {m: str(v) if v is not None else None for m, v in complete.items()},
        "missing": dict(missing), "invalid": dict(invalid), "kpis": kpis,
        "issues": issues,
    }


def markdown(result):
    lines = ["# Marketing report audit", "",
             f"Rows: {result['rows']} · exact duplicate rows: {result['duplicate_rows']} · malformed rows: {result['malformed_rows']}",
             "", "## Totals", "", "| Metric | Value |", "|---|---:|"]
    for name, val in result["totals"].items():
        lines.append(f"| {name} | {val if val is not None else 'N/A'} |")
    lines += ["", "## KPIs", "", "| KPI | Value |", "|---|---:|"]
    for name, val in result["kpis"].items():
        lines.append(f"| {name} | {val if val is not None else 'N/A'} |")
    lines += ["", "## Issues", ""]
    for issue in result["issues"]:
        lines.append(f"- Line {issue['line']}: {issue['code']} ({issue['field'] or 'row'}) — {issue['detail']}")
    if not result["issues"]:
        lines.append("No issues detected.")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_file", type=Path)
    parser.add_argument("--delimiter", choices=DELIMITERS)
    parser.add_argument("--decimal", choices=("dot", "comma"), default="dot")
    parser.add_argument("--format", choices=("json", "markdown"), default="markdown")
    parser.add_argument("--strict", action="store_true", help="exit 1 if any issue is detected")
    args = parser.parse_args(argv)
    try:
        report = audit(args.csv_file.read_text(encoding="utf-8-sig"),
                       DELIMITERS.get(args.delimiter), "." if args.decimal == "dot" else ",")
    except (OSError, UnicodeError, csv.Error, ValueError, InvalidOperation) as exc:
        print(f"Input error: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2) if args.format == "json" else markdown(report))
    return int(bool(args.strict and report["issues"]))


if __name__ == "__main__":
    raise SystemExit(main())
