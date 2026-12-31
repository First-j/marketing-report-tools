#!/usr/bin/env python3
"""Local CSV advertising-report audit. No network or third-party dependencies."""
import argparse
import csv
from collections import Counter
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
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


MAX_BYTES = 4 * 1024 * 1024
MAX_ROWS = 25000
MAX_COLS = 128
MAX_ISSUES = 250
MAX_CELLS = 300000


WS = " \t\r\n\v\f\u00a0\u202f"

def check_fields(fields):
    if any(len(s) > 65536 and len(s.encode("utf-16-le")) > 262144 for s in fields):
        raise ValueError("CSV field exceeds limit")


def normalize_header(s):
    return re.sub("[" + re.escape(WS) + "]+", " ", s.strip(WS).lower().replace("_", " ").replace("ё", "е"))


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
    value = value.strip(WS)
    if len(value) > 40:
        raise ValueError("Numeric field too long")
    if value.lower() in MISSING:
        return None
    # Space grouping is supported, but malformed grouping is not silently removed.
    # Dot and comma grouping require explicit conversion outside the tool.
    mark = re.escape(decimal_mark)
    pattern = rf"[+-]?(?:[0-9]+|[0-9]{{1,3}}(?:[ \u00a0\u202f][0-9]{{3}})+)(?:{mark}[0-9]+)?"
    if not re.fullmatch(pattern, value):
        raise ValueError("Invalid number or decimal/grouping separator")
    value = re.sub("[ \u00a0\u202f]", "", value).replace(decimal_mark, ".")
    whole, _, fraction = value.lstrip("+-").partition(".")
    if len(whole) > 15 or len(fraction) > 6:
        raise ValueError("Limit is 15 integral digits and 6 decimal places")
    try:
        number = Decimal(value)
    except InvalidOperation as exc:
        raise ValueError("Invalid number") from exc
    if not number.is_finite() or number < 0:
        raise ValueError("Expected a nonnegative finite number")
    return number


def valid_date(value):
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            date.fromisoformat(value)
        elif re.fullmatch(r"[0-9]{2}\.[0-9]{2}\.[0-9]{4}", value):
            datetime.strptime(value, "%d.%m.%Y")
        else:
            return False
        return True
    except ValueError:
        return False


def ratio(numerator, denominator, scale=1):
    if numerator is None or denominator is None or denominator == 0:
        return None
    with localcontext() as ctx:
        ctx.prec = 64
        return format((numerator * scale / denominator).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP), "f")


def audit(text, delimiter=None, decimal_mark="."):
    if len(text) > MAX_BYTES or len(text.encode("utf-8")) > MAX_BYTES:
        raise ValueError("File exceeds 4 MiB")
    text = text.removeprefix("\ufeff")
    if not text.strip(WS):
        raise ValueError("CSV is empty")
    if "\x00" in text:
        raise ValueError("NUL byte in input; use UTF-8 CSV")
    if decimal_mark not in (".", ","):
        raise ValueError("Unknown decimal mark")
    if delimiter is None:
        # Interpret the header, not punctuation in campaign names/data cells.
        candidates = []
        for sep in DELIMITERS.values():
            try:
                first = next(csv.reader(io.StringIO(text, newline=""), delimiter=sep, strict=True))
            except (csv.Error, StopIteration):
                continue
            if len(first) > 1 and any(normalize_header(h) in names for h in first for names in ALIASES.values()):
                candidates.append(sep)
        if len(candidates) > 1:
            raise ValueError("Ambiguous separator; choose one explicitly")
        delimiter = next(iter(candidates), ";" if decimal_mark == "," else ",")
    if delimiter not in DELIMITERS.values():
        raise ValueError("Unsupported delimiter")
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    headers = next(reader, [])
    if not headers or any(not h.strip(WS) for h in headers):
        raise ValueError("Missing or blank header")
    if len(headers) > MAX_COLS:
        raise ValueError("Too many columns (limit 128)")
    check_fields(headers)
    mapping = map_columns(headers)
    totals = {m: Decimal(0) for m in METRICS if m in mapping}
    missing = Counter()
    invalid = Counter()
    seen = {}
    issues = []
    issue_count = cells = rows = 0
    malformed = 0
    summary_rows = 0
    duplicate_rows = 0
    def warn(code, line, field, detail):
        nonlocal issue_count
        issue_count += 1
        if len(issues) == MAX_ISSUES:
            return
        issues.append({"code": code, "line": line, "field": field, "detail": detail})
    if "impressions" in mapping and normalize_header(headers[mapping["impressions"]]) == "views":
        warn("views_alias", 1, "impressions", "Views interpreted as impressions; verify these are ad impressions, not video views")
    for raw in reader:
        check_fields(raw)
        line = reader.line_num
        if not raw:
            continue
        rows += 1
        cells += len(raw)
        if rows > MAX_ROWS or cells > MAX_CELLS or len(raw) > MAX_COLS:
            raise ValueError("Input exceeds 25,000 records, 300,000 cells or 128 columns")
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
            value = raw[mapping["date"]].strip(WS)
            if not valid_date(value):
                warn("date", line, "date", "Expected ISO YYYY-MM-DD or DD.MM.YYYY")
        if "campaign" in mapping and not raw[mapping["campaign"]].strip(WS):
            warn("missing_campaign", line, "campaign", "Campaign is blank")
        if "campaign" in mapping and raw[mapping["campaign"]].strip(WS).casefold() in {"итого", "всего", "total", "grand total"}:
            summary_rows += 1
            warn("possible_summary", line, "campaign", "Possible summary mixed with detail; totals withheld")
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
    if not rows:
        warn("empty_report", 1, None, "Header present but no data records")
    complete = {m: (v if rows and not malformed and not summary_rows and not missing[m] and not invalid[m] else None)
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
        "issues": issues, "issue_count": issue_count,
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
    omitted = result["issue_count"] - len(result["issues"])
    if omitted:
        lines.append(f"- Further issues not displayed: {omitted}")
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
        with args.csv_file.open("rb") as stream:
            payload = stream.read(MAX_BYTES + 1)
        if len(payload) > MAX_BYTES:
            raise ValueError("File exceeds 4 MiB")
        report = audit(payload.decode("utf-8-sig"),
                       DELIMITERS.get(args.delimiter), "." if args.decimal == "dot" else ",")
    except (OSError, UnicodeError, csv.Error, ValueError, InvalidOperation) as exc:
        print(f"Input error: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2) if args.format == "json" else markdown(report))
    return int(bool(args.strict and report["issues"]))


if __name__ == "__main__":
    raise SystemExit(main())
