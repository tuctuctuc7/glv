# MAD notice disclosure

Scope: `/glv-meta-ads/` and `/glv-meta-ads-v2/`, all seven tabs. Shared presentation only; independent readers, refresh owners, metrics, eligibility, selection and version-specific date/currency contracts are unchanged. No other dashboard route is modified.

## Severity audit

| Notice | Presentation | Reason |
|---|---|---|
| Successful source timestamp, scope, methodology, totals/classification counts | First-heading info | Provenance, not an error |
| WL verified-positive counts and missing positive sponsor metadata | Info | Expected exclusion; not proof of disabled partnership |
| WL naming/metadata discrepancies; parent conflicts with valid ad-name attribution | Info, exact entities retained | Eligibility/attribution still valid |
| Account-prefix mismatch with verified account retention | Info | Verified ownership wins; no data omitted |
| Signed Ghost/reconciliation explanations and carryover | Info (existing adjacent Ghost info retained) | Authoritative totals and real children remain intact |
| Full-ad-name concept fallback/unmapped labels | Info | Explicit full-name grouping retains facts |
| Valid empty/None selection | Normal empty table; optional info | Not a failed source |
| Cached daily-derived totals with unavailable nonadditive period reach | Info | Supported additive view, honest null reach |
| Expected TGLV day-close lag | Info only with validated, recent, same-range account coverage and exactly one unclosed LA day | TUC complete; historical gaps/omitted accounts are not exempt |
| Failed partnership metadata lookup | Visible red alert | Eligibility coverage may be incomplete |
| Unresolved creator/market or missing creator child facts | Visible red alert, exact affected names | Breakdown cannot be trusted; no invented attribution |
| Unknown Promo format classification | Visible red alert and existing review details | Format breakdown incomplete |
| Missing selected campaign IDs | Visible red alert | Selection's expected population unavailable |
| Failed fetch/schema, stale last-good recovery, missing/older coverage, mixed source generations | Visible red alert | Required observations incomplete/unreliable |
| Unknown reader warnings | Visible red by default | Never demoted by generic text matching |

`notice-policy.js` accepts only exact audited methodology messages; expected day-close demotion additionally requires validated account facts. `notice-ui.js` preserves original ID-bearing source nodes and their existing update lifecycle, creating sanitized identity-free disclosure copies. Original info nodes alone are hidden; critical nodes remain inline. WL separates verification summary from unresolved/failed lookup alerts.

Every tab uses its existing first heading's info button; WL dynamically attaches beside Creator overview. Recreated WL headings dispose old dialogs/observers. Popovers support hover, focus, click/tap pinning, ArrowDown to focus/scroll the dialog, Escape with focus restoration, and outside dismissal. Height is constrained to the chosen side of the trigger to prevent overlap; long content scrolls. Buttons remain siblings of disclosure controls.

## Verification

- `NODE_PATH=<installed dependencies> node --test --test-concurrency=1 tests/*.test.cjs`
- `npm run verify:glv-release`
- `NODE_PATH=<installed dependencies> node qa/mad-notices.cjs`
- `MAD_NOTICE_ENGINE=webkit MAD_NOTICE_TOUCH=1 MAD_NOTICE_EVIDENCE=<private output> NODE_PATH=<installed dependencies> node qa/mad-notices.cjs`

The focused browser harness uses synthetic API replay: both versions, every tab, light/dark, 1440/390/320 widths, healthy/nonblocking notices, failed sources, failed metadata lookups, None and repeated WL rerenders, recovery, keyboard, hover and real touch-emulated tap. It checks fact equality and zero orphan dialogs. Screenshots live outside Git. Linux WebKit is not physical iPhone Safari. Authenticated production browser evidence must be reported separately from local replay and Git deployment identity.
