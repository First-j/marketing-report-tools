# Marketing Report Tools

A local, dependency-free Python CLI for auditing CSV advertising exports before preparing client reports. It checks the numbers rather than silently repairing them. It never uploads your data.

## Quick start (Python 3.10+)

```sh
python audit.py examples/demo.csv
python audit.py examples/demo.csv --format json
python -m unittest discover -s tests -v
```

For UTF-8 Russian exports with semicolon delimiters and decimal commas:

```sh
python audit.py report.csv --delimiter semicolon --decimal comma --strict
```

## Input and checks

- UTF-8 (including BOM); comma, semicolon, tab or pipe. Override detection with `--delimiter` when needed.
- English or Russian headers, case-insensitive; canonical columns: `date`, `campaign`, `impressions`, `clicks`, `spend`, `conversions`, `revenue`. At least one recognized metric is required. Extra columns are ignored for metrics but used in exact duplicate detection.
- Numbers use a dot or an explicitly selected comma decimal separator. Spaces, nonbreaking spaces and narrow nonbreaking spaces are accepted as correctly grouped thousands separators. Dot/comma thousands grouping and currency symbols are rejected; normalize upstream.
- Missing values are not zeroes; decimals are not rounded before aggregating. Counts for impressions and clicks must be nonnegative integers; conversion counts may be fractional for attribution. Negative values are flagged (e.g. net refunds need separate handling).
- Exact duplicate rows are flagged and retained. A repeated date/campaign alone does not prove duplication because reports may include segments.
- Dates must be YYYY-MM-DD or DD.MM.YYYY. Invalid dates, malformed rows, inconsistent clicks/impressions and potentially suspicious conversions/clicks or spend with zero clicks are flagged.

## Metric policy

Totals are withheld if any numeric cell of that metric is missing/invalid or any row has the wrong width. KPIs use ratios of complete totals, not averages of row ratios. Undefined values are `N/A` or JSON `null`. The JSON outputs decimal amounts as strings to preserve decimal precision.

| KPI | Formula |
|---|---|
| CTR_pct | clicks / impressions × 100 |
| CPC | spend / clicks |
| CPA | spend / conversions |
| CVR_pct | conversions / clicks × 100 |
| ROAS | revenue / spend (multiple, not percent) |

Remove summary/subtotal/grand-total rows before auditing to avoid double counting. Only combine detail rows sharing currency, attribution rules, conversion definitions and non-overlapping reporting scope. The CLI cannot determine those assumptions from arbitrary exports. It does not reconcile reported percentages, remove duplicates, or prove attribution correctness. The tool reads inputs in memory; very large files may need preprocessing. The .gitignore excludes common local export formats (except the synthetic demo), but always inspect every commit before publishing.

Exit codes: 0 audit completed (even with warnings); 1 issues detected with `--strict`; 2 invalid input or unreadable file. Redirect output to local files as needed. Reports contain header labels, aggregate numbers and line references; do not publish real reports or client exports.

## Русский

Локальный инструмент для проверки выгрузок рекламы перед подготовкой отчётов: контролирует пустые и ошибочные числа, даты, дубли строк, несогласованные показатели и рассчитывает CTR, CPC, CPA, CVR, ROAS по суммам. Данные не передаются в интернет. Запуск: `python audit.py examples/demo.csv`. Для CSV с точкой с запятой и десятичной запятой используйте `--delimiter semicolon --decimal comma`. Дубли не удаляются: сначала проверьте детализацию и период. Пример содержит вымышленные данные.

MIT License.
