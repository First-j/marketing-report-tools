# Marketing Report Tools

A local, dependency-free browser dashboard and Python CLI for auditing CSV advertising exports before preparing client reports. It checks the numbers rather than silently repairing them. It never uploads your data.

## Open the dashboard · Открыть в браузере

**[Download the project ZIP](https://github.com/First-j/marketing-report-tools/archive/refs/heads/main.zip)**, extract it, then open `index.html` in a current desktop browser. Keep the HTML, CSS and both JavaScript files together. No Python, account or server is needed. Opening the HTML source on github.com is **not** the dashboard.

Скачайте ZIP по ссылке выше, распакуйте и откройте `index.html`. Нажмите **«Попробовать на примере»** или выберите свой CSV в UTF-8. Для десятичных запятых выберите **«Запятая: 123,45»**. Можно проверить суммы, CTR, CPC, CPA, CVR, ROAS, посмотреть построчные замечания и скачать JSON. Диаграмма расходов показывает до 8 крупнейших кампаний. Отдельные полосы в таблице полей показывают полноту данных, а не качество кампании. Файл читается в памяти браузера; нет загрузки на сервер, аналитики, cookies или сохранения в браузерном хранилище. Закройте вкладку, когда закончите.

Data is read locally; the synthetic demo is embedded for offline use. Share the dashboard, **not** client exports. The downloadable report contains aggregate business results and should still be treated as private.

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

The legacy header `views` is interpreted as impressions **with a warning**. Do not use video views as an impressions denominator. Monetary fields share one currency; the tool does not convert currencies or label amounts as RUB. CVR is conversions/clicks, ROAS is a multiplier, not a percent.

Remove summary/subtotal/grand-total rows before auditing to avoid double counting. Only combine detail rows sharing currency, attribution rules, conversion definitions and non-overlapping reporting scope. The CLI cannot determine those assumptions from arbitrary exports. It does not reconcile reported percentages, remove duplicates, or prove attribution correctness. The tool reads inputs in memory; very large files may need preprocessing. The .gitignore excludes common local export formats (except the synthetic demo), but always inspect every commit before publishing.

Exit codes: 0 audit completed (even with warnings); 1 issues detected with `--strict`; 2 invalid input or unreadable file. Redirect output to local files as needed. Reports contain header labels, aggregate numbers and line references; do not publish real reports or client exports.

## Русский

Локальный инструмент для проверки выгрузок рекламы перед подготовкой отчётов: контролирует пустые и ошибочные числа, даты, дубли строк, несогласованные показатели и рассчитывает CTR, CPC, CPA, CVR, ROAS по суммам. Данные не передаются в интернет. Запуск: `python audit.py examples/demo.csv`. Для CSV с точкой с запятой и десятичной запятой используйте `--delimiter semicolon --decimal comma`. Дубли не удаляются: сначала проверьте детализацию и период. Пример содержит вымышленные данные.


## Guardrails and checks / Границы проверки

- Both entry points accept at most 4 MiB, 25,000 nonblank data records, 128 columns, and 300,000 data cells. Fields are limited to 131,072 UTF-16 units. Numbers have at most 15 integral digits and 6 decimal places. The browser uses fixed-point BigInt; Python uses Decimal. Ratios use round-half-up to four decimal places. Only the first 250 issues are listed; `issue_count` counts all.
- A record containing empty fields is not a blank physical line. Header-only input produces an issue. Ambiguous columns are rejected; the separator is selected from the header, not malformed data. A campaign named exactly Total / Grand Total / Итого / Всего is flagged and totals withheld until the input is clarified. Other summary labels or overlapping rows may go undetected. The tool does not identify fraud, inspect attribution or infer whether missing revenue is zero.
- Для сводного отчёта используйте строки одного уровня детализации, валюты и модели атрибуции, без итоговой строки и промежуточных subtotal. Для очень больших файлов нужны отдельный инструмент или разбиение на независимые периоды; усреднять CTR разных частей нельзя. JSON скачивается без исходных строк и названий кампаний. Результат проверки не является подтверждением данных рекламной площадки.
- Run `python -m unittest discover -s tests -v`. If Node.js is available, the suite also compares full JSON results across both implementations on shared fixtures.

Released under the [MIT License](LICENSE).


## Marketing Reconciliation · Сверка двух отчётов

Open `index.html` and follow **Сверка двух отчётов**, or open `reconcile.html` directly. Import two daily campaign exports, set the delimiter and decimal mark independently, review the observed date ranges, and confirm comparable scope and metric definitions. Use the synthetic demo to explore the UI with no client data. Filter the comparison by match status, discrepancies or campaign/date; the table is paginated (100 keys per page), and the JSON includes all keys and up to 250 detailed issues per source.

Required columns: `date`, `campaign` (a shared unique campaign ID is preferable) and at least one of `spend`, `leads`, `orders`, `conversions`, `revenue`. Key equality means date converted to YYYY-MM-DD from YYYY-MM-DD or DD.MM.YYYY, and exact, case-sensitive campaign string including spaces. No fuzzy matching. If identifiers are renamed, normalize upstream using a confirmed mapping. Aggregate segmented exports upstream only when additive and nonoverlapping. Each file accepts up to 4 MiB, 25,000 nonblank records, 128 columns, 300,000 data cells and the same numeric limits as the auditor. Campaign keys accept at most 256 UTF-16 units and no control / bidi override characters.

No comparable delta until the user confirms the same period, timezone, date basis, attribution, granularity, and each metric's definition and units. Check currencies, VAT, commissions, lead deduplication, order/payment status, cancellations and refunds. **Generic conversions are never treated as leads or orders; conversion value is not treated as revenue.** Costs and revenues must use the same basis. Lead and order counts must be whole nonnegative numbers; fractional attributed conversions remain supported. Refunds/negative adjustments must be handled separately upstream.

A and B show valid amounts from a single row only. Repeated keys (including exact duplicates) are ambiguous; the side's numbers are withheld, never aggregated. Unmatched keys are not assumed to be zeros. Summary rows with exact names Total / Grand Total / Итого / Всего, invalid keys and wrong-width records are excluded with diagnostics; other aggregate labels may go undetected. A wrong-width row with a recognizable potential key marks that key ambiguous (its position may have shifted); the source tracks its uncertain count. No value is inferred. A malformed CSV/ambiguous headers stops computation. Δ is B − A, exact decimal string when both unique rows and confirmed metric values are present. It does not establish causality, fraud or lost sales. A full total for a metric is withheld unless all keys match uniquely, all values are valid, no records are excluded, and that field and scope were confirmed. If any record is excluded, all row and total deltas remain unavailable until the source is corrected: an excluded record could invalidate a seemingly unique key. Header-only and unmatched exports are not treated as zero activity.

### CLI

```sh
python reconcile.py examples/ads-demo.csv examples/crm-demo.csv --b-decimal comma --scope-confirmed --compare spend --compare leads --compare orders --compare revenue
python -m unittest discover -s tests -v
```
`--scope-confirmed` and each repeated `--compare` constitute your assertions; the app cannot infer them from numbers. JSON output includes campaign keys, dates, metric values and diagnostic lines (no full raw input rows); treat it as sensitive. Strict exit 1 on issues, missing/unconfirmed comparisons or nonzero row discrepancies (even cancelling ones); 2 on invalid input. If the metric does not exist in both files, strict mode intentionally signals incomplete reconciliation.

### Как пользоваться сверкой

1. Подготовьте две таблицы одной детализации: по одной строке на дату и кампанию. В столбце «Кампания» используйте одинаковое имя или единый идентификатор. Не смешивайте целевые действия, лиды, оплаченные и созданные заказы.
2. Откройте `reconcile.html`, загрузите файлы A и B. Разделители и десятичные знаки задаются отдельно. Подтвердите сопоставимость только после проверки периода, часового пояса, атрибуции и определения каждого показателя. Демо использует вымышленные CSV с намеренными разрывами и повтором ключа.
3. Фильтруйте таблицу: только A/B, неоднозначные ключи, пары с числовой разницей, не все дельты доступны. При отсутствии строки или значения отображается прочерк, а не ноль. При исключённых строках скрыты все дельты, потому что такая строка может относиться к любому ключу; полные итоги скрыты до полной сверки. Δ = B − A; это арифметическое расхождение, а не установленная ошибка.
4. Скачайте JSON для внутреннего анализа. Он содержит названия кампаний, даты и показатели, поэтому не публикуйте реальные отчёты. Исходники не меняются, данные не отправляются на сервер.

