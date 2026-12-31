# Marketing Report Tools

Five dependency-free browser tools for auditing, reconciling and analysing advertising performance, with Python CLIs for CSV audit and reconciliation. They work locally, report uncertainty instead of silently repairing numbers, and never upload your data.

## Open the dashboard · Открыть в браузере

**[Download the project ZIP](https://github.com/First-j/marketing-report-tools/archive/refs/heads/main.zip)**, extract it, then open `index.html` in a current desktop browser. Keep all files in the extracted directory together; select any tool using the navigation. No Python, account or server is needed. Opening the HTML source on github.com is **not** the dashboard.

Скачайте ZIP по ссылке выше, распакуйте и откройте `index.html`. Переключайтесь между инструментами через меню. В CSV-аудите нажмите **«Попробовать на примере»** или выберите свой CSV в UTF-8. Для десятичных запятых выберите **«Запятая: 123,45»**. Можно проверить суммы, CTR, CPC, CPA, CVR, ROAS, посмотреть построчные замечания и скачать JSON. Диаграмма расходов показывает до 8 крупнейших кампаний. Отдельные полосы в таблице полей показывают полноту данных, а не качество кампании. Файл читается в памяти браузера; нет загрузки на сервер, аналитики, cookies или сохранения в браузерном хранилище. Закройте вкладку, когда закончите.

Data is read locally; the synthetic demo is embedded for offline use. Share the dashboard, **not** client exports. The downloadable report contains aggregate business results and should still be treated as private.

## Five tools · Пять инструментов

| Tool | What it does |
|---|---|
| [CSV Audit / Аудит CSV](index.html) | Validate exports, check missing and duplicate records, calculate weighted KPIs. |
| [Marketing Reconciliation / Сверка рекламы и CRM](reconcile.html) | Match daily campaign keys; compare only explicitly confirmed, comparable metrics. |
| [Budget Pacing / Темп бюджета](budget.html) | Compare spend with a weighted calendar plan and allocate remaining daily caps when data is complete. |
| [Performance Drivers / Факторы результата](drivers.html) | Explain an observed difference through symmetric factor decomposition, not causal inference. |
| [Experiment Guardrails / A/B-проверка](experiments.html) | Plan sample size and evaluate independent binary outcomes with uncertainty and allocation checks. |

Данные не покидают браузер, а примеры синтетические. Никаких аккаунтов, серверов, расширений и сторонних библиотек для работы не требуется. Проверяйте принадлежность реальных отчётов и их определения до расчётов; инструменты не гарантируют правильность исходной статистики. 

## CSV audit · Аудит CSV

### Quick start (Python 3.10+)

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

- Both single-file audit entry points accept at most 4 MiB, 25,000 nonblank data records, 128 columns, and 300,000 data cells. Fields are limited to 131,072 UTF-16 units. Numbers have at most 15 integral digits and 6 decimal places. The browser uses fixed-point BigInt; Python uses Decimal. Ratios use round-half-up to four decimal places. Only the first 250 issues are listed; `issue_count` counts all.
- A record containing empty fields is not a blank physical line. Header-only input produces an issue. Ambiguous columns are rejected; the separator is selected from the header, not malformed data. A campaign named exactly Total / Grand Total / Итого / Всего is flagged and totals withheld until the input is clarified. Other summary labels or overlapping rows may go undetected. The tool does not identify fraud, inspect attribution or infer whether missing revenue is zero.
- Для сводного отчёта используйте строки одного уровня детализации, валюты и модели атрибуции, без итоговой строки и промежуточных subtotal. Для очень больших файлов нужны отдельный инструмент или разбиение на независимые периоды; усреднять CTR разных частей нельзя. JSON скачивается без исходных строк и названий кампаний. Результат проверки не является подтверждением данных рекламной площадки.
- Run `python -m unittest discover -s tests -v`. If Node.js is available, the suite also compares full JSON results across both implementations on shared fixtures.


## Marketing Reconciliation · Сверка двух отчётов

Open `index.html` and select **Сверка двух отчётов**, or open `reconcile.html` directly. Import two daily campaign exports, set the delimiter and decimal mark independently, review the observed date ranges, and confirm comparable scope and metric definitions. Use the synthetic demo to explore the UI with no client data. Filter the comparison by match status, discrepancies or campaign/date; the table is paginated (100 keys per page), and the JSON includes all keys and up to 250 detailed issues per source.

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


## Budget Pacing · Темп рекламного бюджета

This calendar checks actual spend against a weekday-weighted plan and suggests remaining daily caps without changing any advertising account. Use one budget scope and one accounting basis, complete days and explicit zeroes; incomplete data blocks exact remainder and scenarios, and the projection is a deterministic scenario, not a forecast.

[Открыть бюджетный календарь](budget.html) · [Синтетический CSV](examples/budget-demo.csv)

При открытии показан помеченный синтетический пример. Кнопка «Свои данные» очищает форму. При выборе нового CSV старый очищается сразу, а пересчёт блокируется до успешного чтения или ручного ввода.

Сравнивает расход с календарным планом одной кампании или непересекающегося набора кампаний с общим бюджетом. Взвешивает дни недели и распределяет остаток до копейки. Чтобы увидеть разницу между нулём и отсутствием информации, переключите пример на «Пропуск данных»: точный остаток, сценарии и лимиты исчезнут, известный расход останется.

- Введите бюджет в ₽, начало и конец периода (не более 366 дней), дату среза и семь весов от понедельника до воскресенья.
- Импортируйте дневные итоги `date,spend,status` в UTF-8; один день — одна строка, `final` или `partial`. Используйте включительные даты ГГГГ-ММ-ДД, денежные суммы до двух дробных знаков, одинаковую базу учёта. Нулевой факт записывайте явно.
- Сценарии масштабируют наблюдаемый средний расход по календарным дням с начала периода или за последние 7 закрытых дней. Это не вероятностный прогноз. Лимиты рассчитываются отдельно, с учётом весов. Корректировки с отрицательным знаком не поддерживаются.
- Демопример 1–14 февраля, срез по 7 февраля: факт 6 800 ₽ вместо 6 000 ₽; остаток 5 200 ₽; сценарий 13 600 ₽ против бюджета 12 000 ₽. Необходимо пересчитать лимиты, а не объявлять бюджет исчерпанным.
- Расчёт локален; загрузка, аккаунт и сбор данных не нужны. После изменения данных старый результат скрывается. Проверка: `node --test tests/test_budget.js`.


## Performance Drivers · Факторы результата

Compare equally long, completed and non-overlapping periods. Exact rational Shapley decomposition divides observed changes in conversions, spend and revenue among the factors of the chosen identities; the displayed contributions sum back to the total. It does not establish causal effects or significance. Missing or zero denominators and incompatible revenue/conversion definitions block the corresponding decomposition.

Откройте `drivers.html` и нажмите **«Пример на вымышленных данных»**. За две сопоставимые недели конверсии выросли со 120 до 150 при неизменных 3 000 кликов. Увеличение показов и снижение CTR дают разнонаправленные вклады; рост CVR добавляет конверсии. Разложение показывает числа для каждого фактора, а не подменяет их причинной интерпретацией.

Введите агрегаты по двум периодам равной длительности. Пустое поле означает «неизвестно», ноль — наблюдаемый нулевой результат. Нужны одна валюта, сопоставимые кампании, часовой пояс, модель и окно атрибуции, одинаковое определение конверсии, зрелые данные без наложений. Для выручки подтвердите, что она относится к этим конверсиям. Раздел о выручке не оценивает прибыль.

Для каждой допустимой факторизации алгоритм перебирает все перестановки факторов: переход по каждой замене — её предельный вклад. Итог Шепли — средний вклад фактора по всем 6 или 2 порядкам. Для конверсий используется произведение «показы × CTR × CVR», для расхода «клики × цена клика», для выручки «конверсии × выручка на конверсию». Коэффициенты рассчитываются из итоговых числителей и знаменателей, а не усредняются по кампаниям. Это точное объяснение арифметической разницы внутри выбранной модели, не оценка причинного эффекта, сезонности или значимости.

Ввод поддерживает до 15 цифр целой части и 6 знаков после точки или запятой. Показы и клики — целые; дробные конверсии допустимы для моделей с распределённой атрибуцией. Деление на ноль, пропуски или непроверенная связь выручки и конверсий блокируют соответствующее разложение, не отменяя наблюдаемую абсолютную разницу. Относительное изменение при нулевой базе не определяется. Оператор явно подтверждает сопоставимость; инструмент не проверяет первичный источник.

Точное ядро без зависимостей использует рациональные числа на BigInt. Контрольная сумма вкладов проверяется до округления; отображаемые вклады также замыкаются на итог благодаря распределению по наибольшим остаткам до миллионных долей. JSON-экспорт содержит точные дроби. Отправки на сервер и сохранения в браузере нет.

Проверка: `node --test tests/test_drivers.js`.


## A/B Experiment Guardrails · Проверка A/B-теста

For a preplanned two-group experiment, use counts of randomized, unique units with a single binary outcome. Compare rate differences using Wilson/Newcombe intervals, check for sample-ratio mismatch against the declared allocation, and interpret evidence relative to a predeclared practical effect threshold. Select the separate planner for approximate prospective sample size; blocked assumptions or sparse data must not be treated as proof of effect or equivalence.

Откройте [experiments.html](experiments.html) офлайн. Инструмент сравнивает **уникальных назначенных участников** с одним бинарным исходом в двух независимых группах, а не клики с заказами. Укажите плановую долю A и минимально полезную абсолютную разницу. Результат показывает разницу в процентных пунктах, относительное изменение, интервалы и проверку распределения участников (SRM). Два синтетических примера демонстрируют сравнение с практическим порогом и блокировку интерпретации при нарушении распределения.

- 95%-е интервалы долей по Уилсону; для разницы B − A используется гибридный интервал Ньюкомба, метод 10, без поправки на непрерывность ([первоисточник](https://pubmed.ncbi.nlm.nih.gov/9595617/)). Данные не дают вывода о причинности сами по себе. Ноль в интервале не означает эквивалентность.
- SRM: критерий χ² Пирсона по числу назначенных в каждую группу, 1 степень свободы, α = 0,001. Неизвестный план, ожидаемая численность менее 5, сигнал SRM, неподтверждённые предпосылки или менее 10 успехов/неуспехов в одной группе блокируют интерпретацию. Последний порог выбран консервативно. SRM не диагностирует причину. Не подходит для многократных просмотров, подбора сегментов, повторных пользователей, кластерной рандомизации или единиц с неизвестным исходом.
- Планировщик **до старта**: две независимые доли p и q, 50:50, двухстороннее α = 5 %, мощность 80 % или 90 %. Пусть m = (p + q)/2; число на группу = ceil(((z₀․₉₇₅ √(2m(1−m)) + zₚₒwₑᵣ √(p(1−p) + q(1−q))) / |q−p|)²). Нормальная аппроксимация, без поправки на потери. Например, для 10 % → 12 % при мощности 80 % нужно около 3 841 участника на группу. Это не ретроспективная «достигнутая мощность».
- Сеть, зависимости и сохранение данных не используются. Лимит на группу: 1 млрд. Запуск тестов: `node --test tests/test_experiments.js`.


## Developer checks · Проверки разработки

Python 3.10+ and Node.js (20+ recommended) are only needed for the command-line tools or development checks, not the offline browser interface. Run from the extracted project directory:

```sh
python -m unittest discover -s tests -v
node --test tests/test_budget.js tests/test_drivers.js tests/test_experiments.js
```

Optional real Chromium regression for budget source replacement and asynchronous file reads: install Playwright for development and its Chromium, or point `BUDGET_CHROMIUM` to an installed compatible browser; then run `python tests/browser_budget.py`. This is not needed to run the tools or the standard unit tests.

The suite navigation test checks local assets, page linking and network-blocking CSP on each page. For optional browser responsive testing with installed Playwright/Chromium, set `RESPONSIVE_CHROMIUM` to the browser binary (or use Playwright's installed Chromium) and run `python tests/browser_responsive.py`. It exercises 12 CSS viewports, including touch/mobile emulation, dynamic table scroll cues, keyboard focus, local error states and long filenames. This is Chromium emulation, not testing Safari, Firefox or physical devices. Financial/business input remains the user's responsibility; all committed example data is fictional.

Released under the [MIT License](LICENSE).
