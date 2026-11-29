# GLV Dashboard Handoff

This repo is the `agenthic-lab` Vercel project that serves the GLV dashboard surfaces on `lab.agenthic.com`.

## Production

- Vercel team: `tucmedia`
- Vercel project: `agenthic-lab`
- GitHub repo: `https://github.com/tuctuctuc7/glv`
- Production domain: `https://lab.agenthic.com`
- Lab index: `https://lab.agenthic.com/`
- Business KPI dashboard: `https://lab.agenthic.com/glv/`
- Retired Business KPI overlap URL: `/glv-2/` permanently redirects to `/glv/`
- Meta Ads dashboard: `https://lab.agenthic.com/glv-meta-ads/`
- Media Buyer OS: `https://lab.agenthic.com/glv-mb-os/`
- Elmich audit dashboard: `https://lab.agenthic.com/elm-meta-ads/`
- KURSA Meta Ads ingress: `https://lab.agenthic.com/krs-meta-ads/`

Release from a clean, reviewed checkout linked to `agenthic-lab` under the verified `tucmedia` scope. Prefer the Git-linked production deployment after merging the reviewed PR. Do not deploy unrelated changes from the dirty canonical checkout.

MAD release completion requires the reviewed fixes to be committed and merged into `main`, then the canonical production deployment's Git SHA and deployed assets verified. A manual CLI deployment with uncommitted files is temporary, not a durable release: the daily data-refresh commit rebuilds the entire site from `main` and overwrites such changes. Preserve LP → Checkout in both chart option lists and zero minimums on every numeric chart axis. `verify:glv-release` enforces these contracts for every build, including data-only releases; `npm run qa:mad-charts` exercises the browser controls and axes.

For an explicitly authorized CLI deployment from that clean checkout:

```bash
npx --no-install vercel --prod --yes --scope tucmedia
```

Verify the project, production alias and source SHA before triggering the existing refresh. Do not infer scope from historical AGENTHIC branding.

Global WL creator hierarchy and refresh verification: [docs/global-wl-creators.md](docs/global-wl-creators.md).

## Repository Map

```text
public/
  index.html                 Agenthic Lab index
  glv/                       canonical Executive Pulse business KPI dashboard
  glv-meta-ads/              password-gated Meta Ads dashboard
  glv-mb-os/                 password-gated Media Buyer OS cockpit
  elm-meta-ads/              password-gated Elmich audit dashboard
  krs-meta-ads/              final frozen KRS dashboard shell
api/
  glv-meta-ads/              Meta Ads, decision, auth, and summary APIs
  glv-mb-os/                 browser-safe proxy for Media Buyer OS
  elm-meta-ads/              Elmich route-specific password auth
  krs-meta-ads/              immutable KRS snapshot reader and retired cron response
middleware.js                Vercel auth middleware for gated surfaces
export_glv_dashboard.py      exports private Google Sheet to public JSON
deploy_glv_dashboard.sh      clean-main export, data-only push, wait for Git deployment
vercel.json                  static output, headers, and daily Vercel cron
```

Static assets are served from `public/`. Serverless functions live in `api/`. Private service-account files, tokens, and Slack details stay outside the repo.

The discontinued KRS Meta Ads dashboard keeps its final UI and upstream login boundary. Its data API reads one immutable Redis snapshot anchored to the final completed Prague day; relative presets, date labels, and custom-date limits remain anchored to that cutoff. There is no KRS refresh cron or live Meta fallback. No KRS credentials or client data are committed to this repository.

## Business KPI Dashboard

Route: `/glv/`

The approved Executive Pulse interface is the sole static business KPI frontend. Home preserves the existing cross-market pulse; Phases adds an independent CZSK year-to-date view with one monthly line per BAU, Promo, and Influ phase plus an expandable phase audit table. Both views consume one daily exported snapshot:

```text
public/glv/glv_dashboard.json
```

V1 is removed, without an archive; `public/glv-2/` no longer ships. Middleware permanently redirects `/glv-2`, `/glv-2/`, and every suffix to `/glv` before auth, preserving queries. Browsers inherit fragments through the redirect, so saved filters and section anchors survive. Old route-local JSON, scripts, icons, and fonts continue resolving for already-open V2 tabs.

The complete promoted runtime includes local Inter fonts/license, approved branding, and immutable `public/glv/glv_2025_monthly.json`. History retains its versioned/no-store fetch, same-context retry, and automatic Month/Month selection when the user chooses **All available data**. KPI cards remain working-source-only, as disclosed in the UI; history is not silently added to scorecards. All canonical HTML dependencies are slash-safe; JavaScript and CSS use the release version `nc-rc-metrics-20260920` to avoid mixing cached assets. Canonical responses use `Cache-Control: no-store`.

The JSON is generated locally from a read-only Google Sheet:

- Sheet ID: `1KjiRfumk3w8tNZFpfI8RO9X5RTcqoq5LcKfyCzcpplQ`
- Tab: `Daily`
- Public phase-calendar Sheet ID: `18oXDGQaE2p8E_G3PGHJwaYsl0CFM0eE9pVd-ju19edY`
- Phase-calendar tab: `Sheet1` (`gid=0`)
- Export script: `export_glv_dashboard.py`
- Python env: `/home/tom/.config/fb-sync/.venv/bin/python`
- Env file used by exporter: `/home/tom/.config/fb-sync/.env`

Export command:

```bash
/home/tom/.config/fb-sync/.venv/bin/python /home/tom/.openclaw/workspace/dashboard/glv/export_glv_dashboard.py
```

The exporter includes only absolute metrics, so ratios are always recalculated after filtering and aggregation:

- spend
- revenue
- purchases
- unique visitors
- new customers
- returning customers
- new customer revenue

For the Phases view it also exports `Revenue INFLU ($)` as `influ_revenue` and the normalized source calendar as `phases`. The exporter reads both sources before an atomic replacement, rejects malformed dates, reversed intervals, Promo/Influ overlaps, stale schedule coverage, and invalid Influ revenue, and keeps the last valid JSON untouched on failure. It never publishes the source calendar itself as a browser asset.

January 2026 has a narrow exporter fallback explicitly supplied by Tom, not inferred from revenue or attributed to Sheet1: **Promo January 6–14 inclusive; Influ January 15–19 inclusive; BAU January 1–5 and 20–31**. When Sheet1 lacks January, `supplement_phase_calendar` adds only these two intervals, with `source: "Tom's supplied January 2026 schedule"` and `source_row: null`. Existing spreadsheet intervals, labels, and row provenance are untouched. If Sheet1 later supplies the identical January intervals, its entries are retained without adding duplicates; conflicting, partial, duplicate, or empty January schedules fail closed before atomic publication. The supplement applies only to reporting year 2026 and reuses schedule validation. It changes classification only—not Daily metrics, revenue, forecasts, or the read-only shared sheet. The tracked snapshot was updated offline from its frozen JSON, changing only `phases` and preserving its extraction timestamp.

Phase rules:

- Scope is CZSK only, from January 1 through the latest loaded Daily date in the reporting year; Home filters do not alter it.
- Promo and Influ use exact inclusive calendar intervals. Every remaining working date is BAU.
- Promo subtypes retain the broad Promo bucket. Named Influ campaigns qualify only when the normalized full label is exactly `influ kristyna` (case/diacritics insensitive, whitespace normalized; no arbitrary substring matches). Other named Influ campaigns are retained with dates/labels/source rows in `phase_campaigns`, not `phases`: standalone dates remain BAU; overlap with Kristyna remains Influ; overlap with Promo remains Promo. The exporter applies this filter on every refresh and the browser defensively applies the same rule to older snapshots. Same-phase overlaps count represented dates once; qualifying Influ/Promo conflicts still fail closed. Only exact bare `influ` intervals 2026-01-15–2026-01-19, 2026-02-19–2026-02-22, and 2026-03-12–2026-03-16 are grandfathered from baseline `9de71e1`; new generic intervals are logged in `phase_campaigns` and remain BAU unless covered by Promo/Kristyna. This is historical compatibility, not inferred attribution to Kristyna. Undefined/future malformed interval warning behavior and calendar-coverage validation are unchanged.
- Influ code revenue comes directly from `Revenue INFLU ($)`; no-code revenue is total revenue minus code revenue. Split children show Revenue, Avg daily revenue and monthly revenue Share only.
- Phases-only Avg daily revenue (USD) is revenue divided by distinct represented CZSK phase dates in the month, including zero-revenue days and excluding missing/future dates. Duplicate source dates still fail validation; aggregation counts distinct dates. Cross-month parents use summed revenue divided by all eligible dates, not a mean of monthly averages. Day rows divide by one; absent inputs or days produce null. Code/no-code averages use the same parent Influ-day denominator, including zero-code days, and reconcile to the parent. Both Revenue and Avg daily revenue support split chart curves; unsupported metrics retain Influ total. Revenue remains the default; the new column and option follow Revenue without changing Home.
- Share is always a month-local denominator: row revenue divided by total CZSK revenue for that same month.

Phases UI refinement (`nc-rc-metrics-20260920` asset version): high-level Phases multiselect defaults to all, and the default-off Influ split controls chart and table together. Revenue replaces Influ with Code and No code lines; unsupported chart metrics retain the total with disclosure. Table-local Months defaults to all. Phase-first split drilldown is Phase → Code/No code → Month → Days. Monthly Share denominators remain full CZSK months before phase filtering; cross-month code groups use full selected-month CZSK revenue. The table has a 520px internal scroller with pinned headers, compact desktop rows, and 44px mobile disclosures. Only the bottom-left chart legend is shown.

`BLENDED` rows are excluded. The dashboard `All` filter is calculated from `CZSK`, `US`, and `ROW` rows.

Promo comparison sits below Phase detail with independent Months and Metric controls. It compares daily CZSK Promo values on Day 1…N, concatenating represented Promo dates within each month. Defaults select the latest two months with actual Promo data, including late-arriving data when no prior selection existed; explicit None/All/custom choices persist across rerenders. Shorter months have null tails, not manufactured zeros. Calendar-month colors are stable across selections with light/dark palettes. Tooltips and accessible data include actual dates. NC ROAS and RC revenue are available alongside the other daily metrics. Maintained browser QA covers empty-to-populated recovery, explicit None, outside-click closure and open mobile menus. Clicking a month in the single bottom-left legend highlights it without hiding any dataset; repeat to reset or click another month to switch. Other lines and points retain 20% opacity; the focused line is slightly thicker and drawn on top. Focus follows the month key across metric/theme/source rerenders and clears if that month is removed or None is selected. Keyboard users can Tab to the focus-revealed “Highlight month” select; screen readers receive the same native control. Mobile chart height accommodates all month legend entries. `qa/promo-focus-checks.cjs` exercises real canvas clicks/touch, keyboard, persistence/removal, unchanged data/axis bounds/visibility, and 1440/390/320 layouts in both themes.

### Cost per Visitor and comparison cohorts (`cpv-cohorts-20261102`)

Cost per Visitor (CPV) = summed Spend / summed Visitors on matching rows with both inputs available. Nonpositive summed Visitors or missing/invalid inputs are unavailable; zero Spend with positive Visitors is valid $0.00. Partial periods use only matching available rows, never an average of daily ratios. CPV is available in both Home chart axes, Audit summary/detail, Market comparison/total, working-source CSV, Phases chart/table and daily Promo Comparison. Code/no-code descendants remain unavailable because they have no spend/visitor attribution; executive cards and source data are unchanged. CPV follows Visitors in Audit and precedes Number of days in Phases. CPV chart axes preserve decimals (including sub-cent ticks), without changing other metrics' formatting.

By promo **top Performance by phase chart and detail-table parents** merge June Private/Public into **June**, and August Private/Public into **August**. **Menopause** and **VB2** remain separate even though both begin in October. The top chart shows one orange Promo line, with aggregate values from represented member-event dates only, ratios of sums and distinct-day averages; no BAU/Influ allocation is inferred. Unrepresented cohorts are omitted. The detail table and its filter use June/August parents, expanding to Private/Public stages and then days; ordinary promos expand directly to days. Parent and stage disclosure IDs are independent, original event identities are preserved, and old stage selections reconcile to their parent. The lower daily Promo Comparison retains separate Private/Public events; daily ordinals start at each individual event with missing-date gaps and no future padding. The detail table hides unrepresented events without removing them from the calendar, and retains represented zero-revenue days. By month keeps its existing monthly grouping and independent selections/focus when switching modes.

Regression coverage: `tests/glv-cpv.test.cjs`, `tests/glv-promo-cohorts.test.cjs`, `node qa/cpv-axes.cjs` (also included in `qa:browser`; asserts actual rendered Chart.js ticks for both Home axes, Phases and both comparison modes), and `node qa/promo-events.cjs`. Run `npm run qa:section-info` separately; it is not included in browser smoke.

Derived metrics are calculated after date and region aggregation:

- NC ROAS = NC revenue / existing Spend (ad spend, the same denominator scope as ROAS). Sum matching available NC/spend rows first; nonpositive summed spend is unavailable.
- RC revenue = revenue minus NC revenue, summed only over rows with both inputs. Explicit zero and negative residuals are preserved; negative residuals flag source discrepancies, not a clamped estimate.
- Partial inputs report an available subset, analogous to Home availability-aware metrics. Historical 2025 NC is unknown: historical-only new metrics remain unavailable and mixed periods never subtract current NC from all-history revenue.
- Included surfaces: both Home chart selectors, chart series/tooltips/accessible data, Audit summary and detail, market comparison and total, working-source CSV columns, Phases metric dropdown/chart/accessible data and all supported hierarchy aggregates/day rows. Home Audit order is dimension/date, Spend, Revenue, ROAS, CAC, NC ROAS, NC rate, NC revenue, RC revenue, CVR, Purchases, Cost per purchase, AOV, Visitors. The short Home headers retain full definitions in section information and header titles. Phases days stays last and Avg daily revenue stays zero-decimal.
- Excluded deliberately: the existing eight executive cards remain unchanged; no ninth/tenth card. CSV remains working-source raw market-day scope (no historical rows), with derived columns appended. Code/no-code descendants have neither NC nor cost attribution, so both metrics remain null; the split chart retains disclosed Influ total. Named-influencer and Meta dashboards are outside this business-dashboard scope and unchanged; no invented allocations. Source JSON, exporter, existing formulas and auth/routes are unchanged.
- ROAS = revenue / spend
- Cost per purchase = spend / purchases
- CAC = total spend / total new customers, calculated after filtering and aggregation. Nonpositive or unavailable new customers (or unavailable spend) produce an empty CAC cell and a chart gap, never an invented zero. Zero-spend rows with positive new customers legitimately yield $0.00. CAC is available in the Audit Trail and both chart selectors, in USD.
- AOV = revenue / purchases
- CVR = purchases / unique visitors
- New customer rate = new customers / (new customers + returning customers)

Currency for the business KPI dashboard JSON is USD.

### Section information

The seven Home/Phases section titles have independent information buttons (`section-info.js` / `section-info.css`, version `section-info-20260920`). Existing live explanatory nodes move into fixed, scrollable popovers; filter/grain/split updates retain their original node IDs. Historical fetch errors and Promo empty states remain inline. Hover/focus opens, click/tap pins or toggles, and Escape restores trigger focus. Collapsible titles keep separate sibling buttons. Run `npm run qa:section-info` for all seven sections at 1440/390/320 in both themes; evidence is saved under `/tmp/glv-section-info-evidence`.

### Phases scope-local controls

Phases uses an unboxed compact utility strip for the fixed By month / By promo switch, shared phase filter and Influ split (the latter two affect the primary chart and detail table, not the independent comparison). The primary chart metric sits beside its chart title; hierarchy, Months and promo event filters sit in the table header; comparison Months/Promos and Metric sit in the comparison header. Inapplicable controls are natively disabled and retain selections; the top chart and its metric remain available in promo mode with Promo aggregate cohorts. The global strip never changes geometry across modes. Comparison filters remain independently scoped. June and August 2026 event stages display Private then Public without changing dates, event IDs, metrics or source data. Compact event legend names fit narrow screens; full ranges remain in tooltips and accessible data.

Run `node qa/phase-controls.cjs` for fixed document/viewport toggle bounds, disabled state, selection restoration and label consumers at 1440/1024/768/390/320 in both themes, with toolbar height budgets, header containment and open-menu transitions. `--baseline` records pre-correction dimensions; `GLV_CONTROLS_BASE_URL` runs the same checks live. Evidence: `/tmp/glv-phase-controls-evidence`. `node qa/promo-events.cjs` additionally covers event metrics, selection, focus and legend containment (use `GLV_QA_WIDTH=320` for a focused probe).

By promo display naming maps the verified `2026-11-25` launch with source label `promo bf` to **BFCM**, independent of its mutable end date. Browser event/cohort consumers and exporter display labels agree; date-based IDs, source provenance, financial values and By month November labels are unchanged. This is presentation-only: no source refresh or snapshot rewrite. Release regression `node qa/bfcm-label.cjs` covers top chart, table/filter, lower comparison, tooltips/accessibility and exact month-mode restoration at desktop/mobile in both themes.

### Mobile control layout QA

`node qa/mobile-controls.cjs` (also included in `npm run qa:browser`) verifies Home/Phases header alignment, 44px mobile logo/tab/theme targets, section-local table controls and paired comparison controls at 320/390px, keyboard/touch menus and selection, and the sticky header in both themes. It also checks that the Phase table scroll viewport reaches both card inner edges at 320/390/1440px; the existing compact-table matrix protects pinned rows/columns, column order, and intrinsic dimension width. Evidence defaults to `/tmp/glv-mobile-controls-evidence`. CSS assets use `mobile-controls-20261012`; desktop control geometry is unchanged.

### Build, test, and run locally

Home Audit uses auto-layout, content-minimum columns and 10px metric-side padding, without reducing fonts or truncating values. Tables fill their available scrollport on wide windows and overflow only at their intrinsic minimum; the Home/Phases dimension columns remain compact (`table-fill-20261015` CSS). Fixed pixel minimums are removed from Phases and Market comparison. `qa/home-compact.cjs` and `qa/phase-compact.cjs`, included in full browser QA, record geometry, screenshots, sticky axes and internal scroll at 2560/1920/1440/1024/768/390/320 in both themes, retaining metric-value assertions. `qa/table-fill.cjs` also resizes a live page wide → mobile → wide and compares all three table widths against the larger of the scrollport and measured content minimum. Run Home QA with `--baseline` before density edits to retain comparison evidence.

Phase detail uses explicit two-line headers (`phase-headers-20261015` CSS): Avg daily / revenue, Cost per / purchase, Number of / days, plus NC ROAS, NC Rate, NC Revenue and RC Revenue to remove remaining header-driven width. Full text, metric order, fonts, padding and sticky axes remain unchanged. At 1920/2560px every hierarchy/split/expansion fits the 1447px scrollport. At 1440px the scrollport is 1367px: collapsed phase-first fits, while month-first and expanded rows retain a genuine 1398–1426px content minimum (up to 60px internal overflow), rather than clipping values or shrinking typography/padding. Mobile keeps internal scrolling. The Phase browser matrix asserts exact two-line geometry, no clipped header/value text, full-width fill or genuine intrinsic overflow, pinned axes and unchanged values.

```bash
npm ci
npm run export:glv
PYTHONDONTWRITEBYTECODE=1 /home/tom/.config/fb-sync/.venv/bin/python -m unittest tests/test_glv_phases_export.py -v
npm test
node qa/bfcm-label.cjs
npm run verify:glv-release
GLV_QA_EVIDENCE_DIR=/tmp/glv-bi-qa-screenshots npm run qa:browser
python3 -m http.server 4173 --directory public
```

Then open `http://127.0.0.1:4173/glv/`. The export command requires the existing local read-only Google service-account configuration; tests do not.

## Elmich Audit Dashboard

Route: `/elm-meta-ads/`

The Elmich audit dashboard has a dedicated password gate and does not reuse GLV authentication state. The login flow uses `ELM_AUDIT_PASSWORD`, issues a signed seven-day `elm_audit_session` cookie through `ELM_AUDIT_SESSION_SECRET`, and rate-limits attempts through the existing Redis service with an `elm:auth:ratelimit:*` key namespace. Passwords, signing secrets, session values, and raw client addresses must never be committed or logged.

## WL creator report (Meta Ads)

The **WL** tab is independent of legacy CZSK/US and Promo filters. Its command strip is Campaign, Market, Date, Creator; Date defaults to **LAST FULL MONTH**, resolved in Europe/Prague (including month/year rollover), with an inclusive custom range. All three report sections share the same filtered ad rows: creator overview, performance by market, then creative tables in Kristyna / ActionKate / befit_over40 order. Creator overview follows ActionKate / Kristyna / befit_over40 / Total. Reported spend is subtly highlighted.

- Eligibility is verified positive ad-level sponsor metadata (`facebook_branded_content.sponsor_page_id` or `instagram_branded_content.sponsor_id`), never campaign/ad-set WL tokens or PACs. Ordinary US campaigns are included when their ads qualify. Missing sponsor metadata is unverified/excluded, not confirmed disabled; lookup failures are separately disclosed. Current metadata is not a historical enablement timeline. All ads remain in general metrics. Naming/metadata discrepancies are visible in WL. After eligibility, a supported explicit creator_PAC_variant ad-name prefix wins; legacy ads retain campaign-first then ad-set fallback during the naming rollout. Mixed ad sets resolve separately per ad. See docs/global-wl-creators.md for the creator-ad cache migration. Creator labels are exact, case/diacritic-insensitive tokens, not inferred from PACs. Explicit CZ/CZSK and US markers determine market; the documented standalone befit launch is CZSK. Missing/ambiguous creator or market attribution stays in totals with a visible warning. Unresolved creator rows retain source campaign identity rather than an invented creator.
- Only **ActionKate PAC 462** spend is removed from reported spend. All purchases and Meta-attributed revenue remain; actual spend, standard ROAS and creative rows are unchanged. PAC 4620 is not PAC 462. Creative rows combine the same PAC + version (or source asset label) only within creator and market, sorted by actual spend descending. Ratios use sums, not mean ROAS; missing inputs/nonpositive denominators show unavailable.
- Source: `fb-data?type=ads&wl=1&date_preset=last_month`, or `time_range` for custom dates. The existing `glv:ads:last_month` Redis cache is reused. The existing `/api/glv-meta-ads/cron` at **00:00 UTC daily** already fetches every ad page for six presets, including last month; its ad producer now also requests/preserves `campaign_name` and writes `wl_version`, exact `range`, and `generated_at`. No extra cron, history pull, public data file or static report metrics were added. The separate Promo concept/history pipeline is untouched.
- WL bypasses legacy browser campaign-name whitelists and `spend > 0` creative filtering, keeping zero-spend attributed outcomes and US WL campaigns. Backend pagination follows all pages; page size is not a report limit. Normalized missing spend stays null. Missing Meta action entries still mean zero, as in the existing producer.
- WL accepts only complete, exact-range, versioned cache payloads at most 25 hours old. Old-schema, stale, mismatched-month or missing cache falls through to a live Meta pull; custom dates use the existing live range path, **not** a scheduled custom-range cache. Browser reload rereads the latest published cache (not a forced Meta refresh), shows source refresh time, and never reuses results under a different range. Failure clears results with Retry; generation guards and cancellation prevent stale request races.
- Activation after review requires the normal approved deployment, then the next existing daily cron (or a separately authorized invocation) to repopulate versioned ads caches. Until then, live fallback supports WL. Verify production account currency CZK and account reporting timezone Europe/Prague; this change does not alter account settings. The historical Notion report is a specification, not a production snapshot or fixed reconciliation target because Meta attribution may change.

Tests: `npm test`, `node qa/wl-report.cjs`, and `npm run qa:meta-ads`. WL browser QA uses explicitly synthetic fixtures, both themes at 1440/390/320, real filter/date/retry clicks, zero-spend outcomes, exact report columns, independent date scope, stale requests, source-text escaping, untruncated creative rows and sticky/internal scrolling. Evidence defaults to `/tmp/glv-wl-report-qa`; never commit client responses or secrets. No deployment is implied by local test success.

## Meta Ads Dashboard

Route: `/glv-meta-ads/`

The approved GLV Meta Ads Pulse interface is the canonical dashboard at this route. The former overlap URL `/glv-meta-ads-2/` is retired and permanently redirects to `/glv-meta-ads/`; its duplicate public directory no longer ships.

This is password-gated by Vercel middleware using the `glv_meta_beta` cookie. Login lives at:

```text
public/glv-meta-ads/login.html
api/glv-meta-ads/auth.js
```

Meta Ads data comes from the Meta Graph API through Vercel serverless functions. The ad account is hardcoded in the API files:

```text
act_359758259164738
```

Main APIs:

```text
/api/glv-meta-ads/fb-data
/api/glv-meta-ads/cron
/api/glv-meta-ads/decision-input
/api/glv-meta-ads/decision-report
/api/glv-meta-ads/creative-previews
/api/glv-meta-ads/us-offer-glitch-analysis
/api/glv-meta-ads/post-cron-summary
```

The dashboard fetches `/api/glv-meta-ads/fb-data` with:

- `type=aggregate`
- `type=daily`
- `type=ads`

Standard cached presets:

- `last_7d`
- `last_14d`
- `last_30d`
- `last_90d`
- `this_month`
- `last_month`

Cron prewarms the standard presets into Upstash/Vercel KV. Custom ranges and cache misses can hit Meta live. Standard V1/V2 history is now durable and published as coherent bundles: refresh failure retains prior actual coverage with an explicit stale warning, rather than expiring it or relabeling its totals. See [MAD history continuity](docs/mad-history-continuity.md) for publication keys, migration, seven-day daily replacement, response contract, and release checks. This supersedes the older exact-range-only stale-cache behavior described in historical WL handoff notes above.

### Browser extract-first interaction

Both MAD entrypoints retain validated campaign windows in **memory only** (`browser-extract.js`): up to four whole windows and a 64 MiB serialized UTF-16 budget (not a total heap limit). Default cold selection remains Last 30 days. Contained global date/preset changes project immutable daily facts locally: **zero data requests**, including optional Promo/FX/creative calls, and no full loading overlay. Exact loaded periods restore their direct observations and unique reach; derived periods carry null unique reach/frequency. Nested signed/fractional creator residuals retain ad identity. No windows are stitched across generations. Account/currency URL navigation remains an isolated new document; extracts never convert money or share across those scopes.

Outside coverage is fetched once through existing handlers and retained as a separate coherent window; bounded eviction or an oversized window can require a later refetch. Manual Refresh keeps the current view while requesting a replacement and replaces retained windows only after a validated campaign result. Age/rollover disclosure still comes from the existing freshness validators. This is not another server exact-range cache.

Campaign rendering no longer waits for ad detail. Optional ads attach only to the still-current selection and matching campaign generation. V2's authenticated ads response additionally exposes validated, already converted `daily_rows` from that same native snapshot for local creative slicing (no new endpoint/auth/FX request). This optional daily attachment is omitted above 2 MiB to protect response size; exact-period creative rows remain available, but local sliced creatives then show unavailable. V1 period-only creatives are explicitly unavailable on a derived range. Independent WL dates and Promo history remain independent products, not fabricated from campaign facts. All existing panels still render from current arrays; this change does not introduce lazy panel rendering.

Offline tests: `node --test tests/mad-browser-extract.test.cjs tests/mad-extract-native-ads.test.cjs tests/mad-zoom-ui.test.cjs`, `node qa/mad-browser-extract.cjs`, `MAD_SCALE=100 node qa/mad-browser-extract.cjs`, `HOLD_ADS=1 node qa/mad-browser-extract.cjs`, and existing `node qa/mad-custom-range.cjs`. The scaled fixture has 100 campaigns/account × 30 initial days, real handlers, immutable publications, blocked upstream, 1440/390 viewports, painted chart assertions, six-minute cache expiry, exact→zoom→outside→reuse checks and explicit None preservation. `.extract-browser/results.json` records request counts and filter-to-two-animation-frame timing; first control-click elapsed also includes Playwright interaction overhead. These are synthetic local measurements, not authenticated production observations.

### Cached custom-range zoom

Narrowing a scheduled range reads validated cached daily campaign facts in both MAD versions; it does not require a new Meta period observation or FX request. Exact-range cached period observations retain their original totals/reach. Otherwise the response declares `cached-daily-v1`, preserves original extraction timestamps/provenance and uses daily-derived additive totals, with unknown period unique reach/frequency null through browser parsing and formatting. Missing days remain absent, not zero-filled. Scheduled publication, account ownership and refresh contracts are unchanged.

V2's read-only adapter validates original native bundles before projection, uses their stored daily FX, and assigns one deterministic source generation/coverage across aggregate/daily/ads requests. It can recover TUC from a wider scheduled publication even when an exact custom cache contains only TGLV. Native daily ad facts support narrowed creatives. V1 period-only ad totals cannot be sliced: the creative request reports unavailable while campaign charts/tables remain usable. An exact cached V1 creative period still works.

Offline verification: `node --test tests/mad-custom-range.test.cjs tests/mad-cached-zoom.test.cjs tests/mad-zoom-ui.test.cjs` and `node qa/mad-custom-range.cjs`. The real-handler browser fixture blocks all Meta/FX after seeding scheduled publications and a TGLV-only partial custom cache; it checks Last30 → November 19–24, cold initialization and reload. Its `qa_custom` bootstrap exists only in the local test server, not the product. Evidence is under `.custom-range-browser/`.

The `CZSK Triage` tab provides seven independent daily chart presets for funnel diagnosis. Each chart has its own primary metric, secondary metric, and day/week/month grain controls. A single metric registry assigns one stable, unique color to every selectable metric across the chart controls. The aggregate and daily Meta insight producers include campaign-level `reach`; Triage labels impressions divided by summed campaign reach as `Frequency proxy`. Reach is non-additive, so this proxy is not Meta's deduplicated frequency for the selected period.

Meta Ads currency is CZK. Always label it as CZK in reports, Slack summaries, and paid-media decision logic.

CZSK campaign groups preserve case-sensitive `_Promo` precedence over `_WL`, otherwise BAU. The supplied `WL_befit_over40` launch name (including underscore suffixes and case-insensitive creator spelling) is also accepted without the usual `GLV_<number>_` / `TUC_<number>_` prefix; its leading `WL_` remains case-sensitive. This narrow exception does not admit unrelated unprefixed campaigns. The default-off **Break down WL influencers** toggle splits WL into **Kristyna**, **ActionKate**, and **befit_over40** across Promo KPIs, charts, accessible data, and both nested-table orientations. Every WL campaign must identify exactly one of these creators (case-insensitive substrings). Missing or ambiguous creator names in the selected KPI/daily scope produce a visible naming-validation warning listing affected campaigns. Until corrected or excluded by filters, all surfaces show complete combined WL totals rather than an incomplete creator split; the toggle stays ON and retries automatically after filters or data change. There is no Other group. OFF retains the canonical total WL. US grouping is unchanged. Both live and cron producers retain the raw campaign name, so this presentation change needs no cache schema, refresh, or schedule change. Validate with `npm test`, `npm run qa:meta-ads` (eight widths, both themes and WL info popovers), and `node qa/meta-cache-performance.cjs`; fixtures are synthetic, not live launch data.

### Promo Creative spend cohorts and Ghost visibility (`promo-spend-cohorts-20261110`)

Both Meta dashboard versions share the same logical Promo grouping. Aggregate
signed creative facts plus campaign/day residuals to authoritative **daily campaign
spend**, in native CZK equivalent. The first observed positive-spend day is the
campaign start. In the same account and market, a new eligible Promo campaign
joins an existing campaign's promo only when that campaign has positive spend on
that exact start day. Otherwise it starts a separate promo, even in the same
calendar month or official window. Same-day starts are processed by stable
account/campaign identity. If several older promos are spending, choose the
oldest cohort (stable identity breaks ties); do not retroactively merge them.
Missing days, impressions, revenue, names/numbers and official calendar end dates
do not establish spending. This is observed history, not a claim about delivery
before the loaded history begins.

All later facts for a campaign, including signed adjustments, resumed delivery
and outcome-only carryover, remain in its original cohort. There is no invented
seven-day expiry or November override. A reused campaign ID remains one campaign;
new promos require a new campaign start/identity. Campaigns with no observed
positive spend are explicitly Unassigned rather than inventing a Private stage;
their facts remain intact. Official windows only supply
first-spend **naming metadata**, not membership boundaries. Private/Public labels
no longer partition one campaign by reporting date. Read-only historical evidence
has June starting in Public and August starting in Public, with no private-stage
spend. July/September FOMO starts overlap their original campaigns, and VB2's
Winners starts while the original VB2 spends. The 12 observed campaigns form nine
logical promos, including one VB2 through its actual extension. This does not
change the separate Business KPI phase calendar or its stage presentation.

Ghost visibility is presentation-only, applied **after aggregation/cancellation**:
show if both revenue and purchases are nonzero (either sign), **or absolute spend
is strictly greater than 10 CZK**. Exactly ±10 CZK without paired outcomes,
purchase-only adjustments and revenue-only +0.06 CZK are hidden. A 1e-8 tolerance
removes floating-point noise. V2 retains separately summed signed native-CZK
amounts, so changing display USD/CZK does not change visibility; daily FX and its
provenance are untouched. Format tables, chart data/legends and concept rows use
the same predicate at their respective aggregation grain. Raw residuals, totals,
share denominators and source asset inventory are never filtered or rounded;
visible breakdowns may therefore differ slightly from totals. The independent
WL creator visibility policy is unchanged. Both HTML entrypoints cache-bust all
changed Promo modules.

Local verification (no Meta/cache writes):

```bash
node --test tests/promo-final-contract.test.cjs tests/promo-vb2-continuation.test.cjs tests/promo-ghost.test.cjs tests/meta-format-events.test.cjs
npm test
node qa/promo-ghost.cjs
PROMO_PRIVATE_FIXTURE=/private/path/producer.json node qa/promo-vb2-continuation.cjs
```

The browser matrix covers V1 CZK and V2 USD/CZK, both themes and 1440/390/320px,
thresholds, paired signed outcomes, aggregate cancellation, filters, future
separate promos and unchanged raw facts. Browser clocks match fixture dates;
production freshness validation is not relaxed. Optional real-fixture playback
uses synthetic FX 25, not a live fixing. For a scoped October/November producer
capture, V2's QA-only history envelope explicitly flags incomplete earlier
coverage and displays the partial-replay warning; it is not proof of a fresh
full-history production cache. Private source data, screenshots and results stay
outside the repository. No publication, deployment or refresh is performed by
these commands.

### Promo Creative classification revision 2

The independent CZSK Promo Creative history keeps the native dynamic by-promo
Banner / Video chart and table (spend cohorts defined above). Current direct-object CZSK `_Promo` campaign
eligibility still gates ingestion; explicit current ad-set Banner/Video labels
win, and conflicting ad-set labels remain Unknown. Tom's June fallback is scoped
to original campaign `120247470134450687`: complete `CC10`–`CC15` and `PAC433`
identifiers are Banner; `PAC432`, `PAC434`, `PAC435` are Video. PAC separators
may be spaces or underscores. Numeric substrings, `CC100`, `PAC4330`, and reuse
in other campaigns do not inherit this rule. Reporting dates do not change
original identity, including later zero-delivery purchase rows.

Activation contract: schema remains 1; classification revision is now 2. The
existing `glv:promo_formats:history:v1` Redis key stores reconciled source facts,
not authoritative format labels. On every read, the server accepts only known
revision 1/2 facts after full schema, metric, duplicate, campaign-scope, range,
validation; it recomputes all returned labels
from the stored direct-object names using the current classifier. It preserves
all metrics, IDs, dates, attribution and `generated_at`, without writing Redis
or claiming a new Meta extraction. Unsupported future revisions and invalid or
malformed facts miss. Compatible older facts remain available with explicit stale
status, original extraction time, and actual coverage (never invented later days).
History page reads are cache-only with a five-second Redis budget: a miss returns
503, not a multi-minute Meta request. The scheduled writer emits
revision 2 without changing the cron schedule. Future schema/rule changes must
explicitly review this revision allowlist, not blindly accept arbitrary versions.

The browser accepts only revision 2, and the shared validator asset is
cache-busted. Session caching is in-memory only; rejected API revisions are not
cached. **Release activation requires the backend and frontend together, then a
page reload for already-open tabs.** A fresh compatible server cache displays
June immediately—no overnight refresh or Redis mutation is needed. After release,
the parent must verify the authenticated history endpoint returns revision 2,
the native June chart/table resolves correctly, and extraction freshness is
unchanged on a cache hit. If the source cache is stale/incomplete, use the existing
scheduled writer or separately approved refresh and verify its result; do not
relabel stale data as fresh. Browser refresh does not invoke a Meta extraction.

Read-only private evidence can be collected with
`node qa/promo-format-live.cjs 2026-06-01 2026-06-30`; do not commit its output.
Run `PROMO_FORMAT_LIVE_FIXTURE=/private/path/revision-2.json node qa/promo-format.cjs`
for native chart/table QA at eight widths and both themes, in addition to the
synthetic suite, `node qa/meta-cache-performance.cjs`, `npm test`, and
`npm run verify:glv-release`.

The history producer queries ad insights in disjoint calendar-month windows,
then reconciles all performance/funnel inputs against the full-range campaign/day
source before publishing. Current direct-object names still gate scope; archived
and carryover-only outcomes remain included. All pages and chunks share the same
240-second deadline; a failed chunk leaves the prior cache intact. Errors identify
request class and numeric HTTP/Meta codes without exposing tokens or raw URLs.

### Approved 036 → 037 Winners inheritance

Campaign `120250692949130687` (`TUC_037_CZSK_CBO_Sales_Promo_Winners`)
contains unchanged duplicates from `120250608228580687` (036). Its mixed-format
adsets omit Banner/Video labels. The classifier shares an exact-name fallback
between those two campaign IDs only: `PAC480 V3 no-CTA`,
`2026-10-21_V_AI UGC_01 no-CTA`, and `PAC475 V3` are Video; the
`2026-10-21_B_Velvet-Beauty-Round02_` names ending in
`CC01_03_1080x1080`, `CC01_04_1080x1080`, or `CC04_03_1080x1080` are Banner.
These are the approved duplicate names, not a general `_B`, `_V`, PAC, or CC
inference. Current adset labels still win; conflicts and genuinely unmapped
names stay Unknown. Campaign eligibility and all older rules are unchanged.

Schema 1 / classification 2 and the single daily cron remain unchanged.
Compatible cached source facts reclassify on read after backend deployment;
reload already-open tabs. No Meta refresh, Redis write, or freshness reset is
needed. Regression: `node --test tests/glv-promo-winners.test.cjs`; also run
`npm test`, `npm run verify:glv-release`, and `node qa/promo-format.cjs`.

### Promo configured source assets (inventory revision 1)

The Assets column is independent of the approved ad-level performance classifier.
It unions account-scoped image hashes and source video IDs across ads/days within
months with positive spend or impressions. Carryover-only purchases remain in
performance totals but do not add media membership. Feed images/videos, story
media, multi-media sourcing lists and carousel children are supported; repeated placements, text variants,
video thumbnails and carousel previews do not add assets. Different top-level
video IDs are retained as unresolved aliases, not added as separate uploads.
`N known` means partial source inventory; `—` means unavailable or not applicable
for Unknown classification. This is **current configuration joined to historical
ad delivery, not historically delivered unique assets or asset-level performance**.
Unsupported catalog/generated/customization shapes and unresolved existing posts
remain partial/unavailable. No post-resolution permission was established.

Schema 1 and classification 2 remain unchanged; refreshed payloads add
`inventory_version: 2` and normalized per-row `asset_inventory.version: 2`. Optional metadata
lookups run after performance reconciliation, in batches of 50 unique ad IDs,
inside the same 240-second history budget and existing 270-second cron envelope.
Metadata failure retains performance and unknown inventory. Future inventory
revisions and old inventory revision 1 fail closed in the shared API/cache validator
and browser. Both format and concept API paths refetch obsolete inventories;
versionless legacy performance facts retain their original freshness and
show unavailable inventory; no invented ad-count fallback or cache retimestamping.

**Parent release activation (not performed by this implementation):**

1. Review/deploy the frozen tree with frontend and both serverless dependency
   bundles together. Reload open tabs. Do not publish private fixture JSON.
2. A compatible legacy cache hit does **not** fetch inventory. The UI's Refresh
   history button clears browser memory, not Redis; it is not an inventory backfill
   switch. Either verify the next successful existing daily cron writer at 00:00
   UTC, or obtain explicit approval for this targeted production-cache refresh.
3. For approved immediate activation, run the existing history writer only from
   the reviewed production revision, with production Meta token and writable Redis
   configuration securely loaded in the process environment (never print values):

   ```bash
   node -e 'const c=require("./api/glv-meta-ads/cron.js"); const token=process.env.GLV_META_FB_ACCESS_TOKEN||process.env.FB_ACCESS_TOKEN; if(!token) throw Error("Missing production Meta token"); c._test.refreshPromoFormatCache(token,false).then(s=>console.log(JSON.stringify(s))).catch(()=>{console.error("History refresh failed; inspect privately");process.exitCode=1;});'
   ```

   This makes real read-only Meta requests and writes only
   `glv:promo_formats:history:v1` without an expiry. Before fetching, it removes
   the legacy key expiry and verifies TTL -1, retaining last-good facts on failure.
   It does not run other
   presets, mutate Meta ads, change the cron schedule, or delete the old cache
   before successful validation. Do not execute against a guessed environment.
   The writer now GETs the exact key within the same bounded budget and requires
   byte-identical content before reporting `readback_verified:true`. Its safe
   summary includes inventory revision, freshness and monthly counts/status.
   Alternatively invoke the authenticated existing `/api/glv-meta-ads/cron` once
   after release (default completed-day cutoff; no `include_today=1`); its existing
   270-second budget and daily schedule are unchanged. Do not retry blindly after
   a timeout: check the cache before another expensive history pull.
4. Read back the authenticated production
   `/api/glv-meta-ads/fb-data?type=promo_formats&date_preset=promo_history`.
   Require `X-Cache: HIT`, schema 1, classification 2, inventory 2, `reconciled:true`,
   the requested full history range and fresh `generated_at`. Validate with
   `PromoFormat.validPayload` and inspect monthly completeness/reasons. Metadata
   permissions/timeouts can still produce unavailable inventory even when the
   cache write succeeds; do not declare activation successful on HTTP 200 alone.
5. Reload the native Promo Creative tab, verify Assets / `known` / dashes and
   unchanged performance aggregation, and verify the historical caveat. Compare
   metrics on identical dates; real refreshes can legitimately backfill attribution.
   Never overwrite real performance with the synthetic browser fixture.

Offline evidence replay (no Meta calls):

```bash
node qa/promo-assets-fixture.cjs /private/implementation-fixture.json /private/browser-assets-synthetic-metrics.json
PROMO_FORMAT_LIVE_FIXTURE=/private/browser-assets-synthetic-metrics.json PROMO_FORMAT_QA_DIR=/private/assets-browser node qa/promo-creative-tab.cjs
node qa/promo-creative-tab.cjs
node qa/meta-cache-performance.cjs
npm run qa:meta-ads
npm test
npm run verify:glv-release
```

The supplied private inventory covers 172 ads and 156 delivery-positive ad-month
memberships. All eight observed months are partial due to unresolved video aliases.
June has seven image hashes plus three source videos: **10 known**, not 13 proven
uploads. Browser replay uses real sanitized media references/memberships but
**synthetic performance and synthetic performance classification**, not observed
spend/revenue. Keep fixture files and screenshots outside public assets and Git.

### Promo Creative concept evaluation (funnel revision 1)

The new table below the existing Promo Creative charts is independent of their
month filters and of global date/tab filters. It requests
`/api/glv-meta-ads/fb-data?type=promo_concepts&date_preset=promo_history` from
March 2026 through the latest complete day. No existing chart changes.
Campaign selection defaults to the most recent positive spend/impression day;
zero-delivery purchase carryover cannot make an old campaign the default.
Explicit selections (including None) survive reload in the same browser tab.
Only campaign IDs enter sessionStorage; performance facts remain in memory.

The campaign picker reuses `tabFilterMarkup` and the dashboard's search,
checkbox, Select all/Clear, Escape and outside-click handlers/styles (44px
controls). The first table column displays only the concept label; campaign
identity and unmapped warnings remain in escaped title/accessible context,
without merging identical codes across campaigns. All selected rows render in
normal page flow, with no vertical cap or pagination. Shares are inline;
desktop headers wrap to fit, and narrower layouts scroll horizontally.
`qa/concept-compact-checks.cjs`, called by the concept QA matrix, compares native
computed styles and exercises 19/50-row expansion, keyboard search/selection,
and campaign identity in both themes. Normal-viewport last-row hit tests cover
both row counts at every width/theme, with fixed navigation unchanged. Existing
76px mobile body padding keeps the final row above the bottom navigation; no
extra production spacing is needed. Synthetic before/after evidence lives
outside the repository under `/tmp/glv-concept-before` and `/tmp/glv-concept-after`.
Use `*-bottom-viewport.png` for reachability and `1440-*-19.png` for complete
19-row desktop shares; these captures do not hide app chrome. Older mobile
section-only captures are not viewport/reachability evidence.

Concepts use exact, case-normalized CC/PAC tokens (space/underscore separators),
grouped within campaign identity across ad sets. Different campaigns never merge.
Missing/conflicting tokens retain full ad names with a warning and stay in totals.
The ten sortable columns are Spend, Purchases, ROAS, Revenue, CTR, LP Views,
Cost / LP, LP → Checkout, Checkout → Purchase and CVR. First click is descending,
second ascending; unavailable ratios sort last. Spend/purchase shares use all
selected eligible concepts, including unmapped and carryover outcomes. Ratios
use summed inputs: CTR = link clicks / impressions; CVR = purchases / LP views.
The section info lists every formula, attribution and CZK currency.

Source rows add `link_clicks`, `landing_page_views`, `checkouts` and
`funnel_version:1`. Actions use `link_click`, `landing_page_view`,
`initiate_checkout`, and `omni_purchase` (purchase value from `action_values`).
Aliases are not added together. Meta omission of an action in a successful
source row means zero; missing legacy funnel fields are **not** manufactured
zeros. The concept validator rejects legacy, null, malformed and future funnel
versions. Every funnel metric reconciles ad totals to campaign/day totals before
success. Schema 1, classification 2, inventory 1, configured-asset counts and the
single existing daily cron/300-second platform limit remain unchanged.

**Activation / readback (not executed by this implementation):**

1. Release backend dependencies and cache-busted frontend together, then reload
   open tabs. Do not publish private evidence or synthetic fixtures.
2. Both resources share `glv:promo_formats:history:v1` server facts and one browser
   history request/memory entry, with generation guards and local refresh controls.
   Legacy cache remains usable for format/inventory views; concepts require funnel
   1 and return unavailable when it is absent, without a live fallback. Refresh
   retains last-good visible facts on failure and never writes or deletes Redis.
3. Prefer the next successful existing daily cron to populate funnel 1. Immediate
   server-cache activation needs separate approval: use the existing targeted
   `refreshPromoFormatCache` procedure above from the reviewed production revision.
   Do not create another cron, increase the platform limit or retimestamp old data.
4. Read back both authenticated history URLs. For concepts require `X-Cache:HIT`,
   `PromoFormat.validConceptPayload(payload)`, schema 1, classification 2, funnel 1,
   inventory 2, `reconciled:true`, complete requested range and fresh extraction.
   Verify format/inventory totals and statuses on identical source facts; attribution
   backfill can legitimately change metrics after a real extraction.
5. Verify native ten-column values/sorts, most-recent-delivery default, multiselect
   and explicit None persistence, independent filters, info formulas, both themes
   and narrow-screen scrolling. A successful write/HTTP 200 alone is not activation.

Local gates: `npm test`, `node qa/promo-concepts.cjs`,
`node qa/promo-creative-tab.cjs`, `npm run qa:meta-ads`,
`node qa/meta-cache-performance.cjs`, `npm run verify:glv-release` and
`git diff --check`. Browser fixtures are explicitly synthetic and are not evidence
of observed performance. Read-only source validation must verify account identity,
use a bounded date range, inspect action aliases, reconcile real concept inputs,
and keep its facts and screenshots under a private directory outside this repo.

### Ghost artifact browser validation (local synthetic fixtures)

Run these browser suites sequentially on the QA host; do not launch parallel
Chromium matrices. No live Meta requests, cache writes, deployment or activation
are implied by these checks.

```bash
GLV_META_QA_WIDTHS=1440 GLV_META_QA_EVIDENCE_DIR=/tmp/ghost-meta-desktop node qa/meta-ads-smoke.cjs
PERF_REPORT=/tmp/ghost-cache-report.json node qa/meta-cache-performance.cjs
GLV_META_QA_EVIDENCE_DIR=/tmp/ghost-meta-full npm run qa:meta-ads
node qa/promo-creative-tab.cjs
node qa/promo-concepts.cjs
node qa/promo-ghost.cjs
node qa/wl-report.cjs
```

The ghost candidate passed each command locally. Meta Ads, Creative and Concepts
cover 1440/1001/1000/800/721/720/390/320px; Creative and Concepts exercise both
themes (Creative: 416 section-information cases). Ghost and WL cover
1440/390/320px in both themes. Cache assertions verify exact request domains:
`aggregate`, `daily`, `ads`, `fx`, and one shared `promo_formats` history request
on visibility rollover and expiry, rather than counting separate concept history.
The earlier `About Promo Period Split` focus timeout did not reproduce in either
the desktop probe or full matrix; its exact accessible-name assertion remains.

Evidence remains outside Git: `/tmp/ghost-meta-desktop`, `/tmp/ghost-meta-full`,
`/tmp/glv-promo-creative-browser`, `/tmp/glv-promo-concepts-qa`,
`/tmp/glv-ghost-browser`, and `/tmp/glv-wl-report-qa`. Section-only ghost captures
include fixed page chrome, so they are chart/table evidence, not unobscured
full-page reachability evidence. Browser validation does not independently prove
server lookback or production daily freshness; those require backend tests and
post-release readback separately.

## Media Buyer OS

Route: `/glv-mb-os/`

This is the standalone decision interface. It is separate from the Meta Ads dashboard and uses the same beta password/login.

Files:

```text
public/glv-mb-os/index.html
api/glv-mb-os/decision-report.js
api/glv-meta-ads/decision-input.js
api/glv-meta-ads/decision-report.js
```

`/api/glv-mb-os/decision-report` is a browser-safe proxy. It checks the beta auth cookie, then calls the protected server-side `/api/glv-meta-ads/decision-report` with `GLV_META_DECISION_SECRET || GLV_META_SUMMARY_SECRET`.

Decision logic uses Meta data in CZK. The business dashboard is still useful for broad brand context in USD, but paid-media actions should be grounded in Meta API data unless Tom says otherwise.

Current durable GLV/Gelavis decision rules:

- CZSK is a performance market focused on revenue growth and efficiency.
- ROAS below `1.0x`: scale down or stop.
- ROAS `1.0x-1.7x`: keep/optimize.
- ROAS above `1.7x`: scale, unless other signals say not to.
- High ROAS without increased spend is a scaling failure.
- Check 2-day spend and ROAS tendency before making budget calls.
- Below `1.2x` ROAS is an alarm.
- Standard daily increase: `20%`.
- Bullish increase: up to `50%`.
- Standard downscale starts at `25%`.
- Protective downscale: up to `50%`.
- Ad sets below `CZK 300` spend should generally be stopped instead of reduced.
- Low ROAS with strong LPV/checkout signals should be flagged for judgement, not blindly killed.
- US is PMF discovery, not mature performance yet. Goal is consistent checkouts and purchases, then breakeven ASAP. Once US reaches repeatable `1.0x` ROAS, treat it as a performance market.

## Environment Variables

Do not store or print secret values in repo docs, memory, logs, or chat.

Used by Vercel production:

```text
GLV_META_FB_ACCESS_TOKEN or FB_ACCESS_TOKEN
CRON_SECRET or GLV_META_CRON_SECRET
KV_REST_API_URL or UPSTASH_REDIS_REST_URL
KV_REST_API_TOKEN or UPSTASH_REDIS_REST_TOKEN
KV_REST_API_READ_ONLY_TOKEN
GLV_META_BETA_PASSWORD
GLV_META_BETA_AUTH_TOKEN
GLV_META_SUMMARY_SECRET
GLV_META_DECISION_SECRET
GLV_META_BASE_URL
```

Used by local service-account and Slack scripts:

```text
/home/tom/.config/fb-sync/.env
GOOGLE_CREDENTIALS_PATH
SLACK_CHANNEL_ID
GLV_META_SUMMARY_SECRET
TZ
```

The old `glv-meta-ads` Vercel project was migrated into `agenthic-lab`; do not reintroduce proxy rewrites back to `glv-meta-ads.vercel.app`.

## Automation

There are three relevant schedules.

### Business KPI Refresh

Local systemd user timer:

```text
~/.config/systemd/user/glv-dashboard-daily-refresh.timer
~/.config/systemd/user/glv-dashboard-daily-refresh.service
~/.local/bin/glv-dashboard-daily-refresh.sh
```

Schedule:

```text
02:10 Europe/Prague
00:10 UTC during Prague summer time
07:10 UTC+7
```

Flow:

1. The installed daily wrapper invokes `~/.local/bin/glv-dashboard-release-safe.sh` (reviewed source: `deploy_glv_dashboard.sh`).
2. Fetch `origin/main`, freeze a clean detached worktree, and export the private Google Sheet once to **only** `public/glv/glv_dashboard.json`.
3. Run `npm run verify:glv-release`. If data is unchanged, exit without a deployment.
4. Commit only that generated JSON as `refresh GLV dashboard data` and require a fast-forward `git push origin HEAD:main`. A rejected push is a hard stop.
5. Wait for the exact pushed commit's Vercel Git-integration status. Never use a direct deploy fallback or publish from the dirty long-lived checkout.

Keep this one shared Business KPI refresh timer; there is no separate V2 refresh to disable. The morning crawl is a read-only check, and the independent Meta Ads cache cron remains unchanged. At cutover release, update the installed safe runner's dataset allowlist to the single canonical JSON (or install the reviewed script), verify the wrapper/timer chain, and exercise the installed entrypoint after the new main revision is live. Repository edits alone do not update installed scripts.

Logs:

```bash
journalctl --user -u glv-dashboard-daily-refresh.service -n 100 --no-pager
cat ~/.local/state/glv-dashboard-daily-refresh.log
```

### Business KPI Morning Slack Check

Local systemd user timer:

```text
~/.config/systemd/user/glv-dashboard-morning-crawl.timer
~/.config/systemd/user/glv-dashboard-morning-crawl.service
~/.local/bin/glv-dashboard-morning-crawl.py
```

Schedule:

```text
00:30 UTC
07:30 UTC+7
```

Flow:

1. Fetch `https://lab.agenthic.com/glv/`.
2. Fetch `https://lab.agenthic.com/glv/glv_dashboard.json`.
3. Calculate yesterday's all-region revenue, spend, and ROAS from dashboard aggregation rules.
4. Send Slack status to `SLACK_CHANNEL_ID`.

Status labels:

```text
Pass ✅
Needs check ❌
```

Use `/home/linuxbrew/.linuxbrew/bin/openclaw` in this script. The older `/home/tom/.openclaw/bin/openclaw` wrapper can fail config validation.

### Meta Ads Cron And Slack Summary

The canonical dashboard still depends on the single shared Meta cache-refresh schedule below. There was no separate V2 cron to stop after the route cutover, so keeping this one schedule avoids stale dashboard data without retaining duplicate automation.

Vercel cron:

```text
/api/glv-meta-ads/cron
0 0 * * *
00:00 UTC
07:00 UTC+7
```

Local post-cron Slack timer:

```text
~/.config/systemd/user/glv-meta-ads-post-cron-slack.timer
~/.config/systemd/user/glv-meta-ads-post-cron-slack.service
~/.local/bin/glv-meta-ads-post-cron-slack.py
```

Schedule:

```text
00:15 UTC
07:15 UTC+7
```

Flow:

1. Vercel cron refreshes Meta Ads caches in Redis/KV.
2. Local script calls `https://lab.agenthic.com/api/glv-meta-ads/post-cron-summary` with `GLV_META_SUMMARY_SECRET`.
3. Endpoint reads Redis key `glv:daily:last_7d`.
4. It summarizes yesterday for CZSK and US.
5. Local script sends Slack status to `SLACK_CHANNEL_ID`.

Post-cron summary output uses CZK.

## Health Checks

Systemd timers:

```bash
systemctl --user list-timers --all 'glv*' --no-pager
systemctl --user status glv-dashboard-daily-refresh.timer
systemctl --user status glv-dashboard-morning-crawl.timer
systemctl --user status glv-meta-ads-post-cron-slack.timer
```

Recent service logs:

```bash
journalctl --user -u glv-dashboard-daily-refresh.service -n 100 --no-pager
journalctl --user -u glv-dashboard-morning-crawl.service -n 100 --no-pager
journalctl --user -u glv-meta-ads-post-cron-slack.service -n 100 --no-pager
```

Production smoke tests:

```bash
curl -I https://lab.agenthic.com/
curl -I https://lab.agenthic.com/glv/
curl -I https://lab.agenthic.com/glv/glv_dashboard.json
curl -I https://lab.agenthic.com/glv-meta-ads/
curl -I https://lab.agenthic.com/glv-mb-os/
```

Unauthenticated `/glv-meta-ads/` and `/glv-mb-os/` should redirect to login. Unauthenticated gated APIs should return `401`.

## Local Development

For static dashboard work:

```bash
cd /home/tom/.openclaw/workspace/dashboard/glv
python3 -m http.server 8081 --directory public
```

Open:

```text
http://localhost:8081/glv/
```

For serverless API behavior, use Vercel local tooling if needed:

```bash
cd /home/tom/.openclaw/workspace/dashboard/glv
PATH=/home/tom/.local/node/bin:$PATH vercel dev --scope agenthic
```

Local release gates: `npm ci`, `npm test`, `npm run qa:browser`, `npm run verify:glv-release`, and `git diff --check`. The basic static server does not run middleware; browser QA loads the actual middleware for redirects and covers canonical slashless/trailing-slash URLs, default → All available data, failed-history recovery, retired URLs with filters/fragments, old asset-fetch compatibility, and 390/320 px mobile. Repeat redirects and unrelated auth boundaries live after deployment; local QA is not live deployment evidence.

## Known History And Gotchas

- `dashboard/glv` is the source for `agenthic/agenthic-lab`.
- Root `/` is the Agenthic Lab index.
- `/glv/` is the approved Executive Pulse business KPI dashboard.
- `/glv-meta-ads/` is the Meta Ads dashboard.
- `/glv-mb-os/` is the Media Buyer OS.
- The old standalone `glv-meta-ads` app was migrated into this repo. Keep API routes namespaced under `/api/glv-meta-ads/*`.
- Earlier frontend breakage was caused by a fatal JS typo in the GLV Meta Ads dashboard, not by the Meta API token. If the page spins forever, check browser JS first.
- The Frankfurter CZK to USD exchange-rate fetch was made non-blocking with a timeout so it cannot prevent dashboard load.
- Vercel cannot access the private GLV Google Sheet unless service-account credentials are moved into Vercel env vars. Current design intentionally keeps the business KPI export local.
- Meta tokens have expired before. If cron/live Meta reads return Meta code `190`, rotate `GLV_META_FB_ACCESS_TOKEN` or `FB_ACCESS_TOKEN` in Vercel production, redeploy if needed, and rerun cron.
- Do not store or repeat Tom's GitHub token, Meta token, Vercel secrets, Slack channel secrets, or service-account contents.
- Browser screenshot verification has been blocked before because the host lacked managed Chromium dependencies. JS/runtime smoke tests with mock data were used as fallback.

## Related Reports And Docs

Useful workspace report artifacts:

```text
../../reports/glv-meta-ads-pmf-report-2026-06-23.md
../../reports/2026-06-30_analysis_glv_30d_creative_winners.md
../../reports/2026-07-02_analysis_glv_creative_evaluation_sop.md
../../reports/2026-07-02_analysis_glv_us_q2_sop_creative_evaluation.md
../../reports/gelavis_decision_engine_spec_v1.md
../../reports/gelavis_campaign_decision_report_2026-06-23.md
../../reports/gelavis_decision_engine_implementation_files.md
```

Durable Notion context exists for GELAVIS under the Jarvis project, including Client Onboarding Brief, Media Buyer Playbook, Decision API Config, Decision Engine Spec, and Decision Engine Implementation Files. Prefer updating those existing Documents database entries if Tom asks for Notion refinements.
