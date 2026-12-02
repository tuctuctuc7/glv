# Creative Eval — multi-account MAD

## Scope

V2 `/glv-meta-ads-v2/` gains an independent **Creative Eval** tab. This does not replace BFCM's separate frozen report and does not change V1, Promo Creative, WL, shared campaign filters, or scheduled refresh ownership.

Top filters: market CZSK / US, account multiselect TUC / TGLV (All and explicit None), inclusive From / To, Total / Day / Week / Month grain, and CZSK-only BAU / WL / Promo groups. The tab's account selection is independent of the other tabs' global account selection. Currency follows the existing USD / CZK display switch. TGLV is US-only by verified account identity. Campaign names do not determine account ownership.

## Data and metric contract

A dedicated authenticated, cache-only reader consumes the validated existing V2 last-90-day native ads publication. It converts observed daily monetary facts with the retained daily FX basis and emits bounded metadata dictionaries plus daily fact tuples. It never invokes Meta, FX transport, refresh, or storage writes on a reader request. An oversized response fails visibly rather than silently dropping daily rows. Original extraction timestamps, generation, actual ranges and partial/missing account coverage must survive the projection.

The existing normal ads reader may omit its optional daily attachment over 2 MiB; this tab must not interpret that absence as zero delivery or allocate period totals to invented days. Date/group/account/market/grain changes within the loaded extract are local and issue no new API, FX or Promo calls. Only controls, never private extracts, may persist in session storage.

Columns: Spend, Purchases, ROAS, CTR (all clicks), CPM, Cost / LPV, CVR. Ratios use aggregate inputs: revenue / spend; all clicks / impressions × 100; spend / impressions × 1000; spend / landing-page views; purchases / landing-page views × 100. Zero denominators are unavailable. All-clicks missing from a legacy snapshot must remain unavailable, never be replaced with link clicks or zero. The V2 producer must preserve all-clicks separately when fresh source facts include it. That implementation alone does not prove historical all-click backfill.

Daily-derived creative totals are labelled as such; they are not disguised as separately observed exact-period Meta totals. Combined attributed purchases are not deduplicated store orders. Missing dates remain disclosed, not manufactured as observed zero days.

## Identity

Parse CC/PAC from explicit ad names first; use an unambiguous ad-set code only when the ad has none. A conflict must remain visible, not be overridden. Concepts contain actual variants; never infer missing variant 1 from absence. Preserve explicit US CW in both concept display and identity, rather than deriving sprint week from the reporting date. Account + immutable ad ID + observation date defines source uniqueness. Grouping must conserve all selected facts, including zero-spend outcomes.

Legacy AC and explicitly named AI families remain distinct, not fabricated CC/PAC numbers. Exact BFCM Last Day creative retains the approved `AI Cartoon: Last Day` label. Source ad names and IDs remain inspectable for traceability.

### Approved descriptive labels and display order

Tom approved using available descriptive names for the six verified TGLV exceptions, without inventing CC/PAC codes: Engagement Ad; CW43 Healing; CW43 Timeline; CW43 Esthetician talking head with variants 01/02/03. Display order is always explicit CW first when available, then CC/PAC or descriptive concept, then variant number and/or name. Examples: `CW44 CC03 05`, `CW43 Healing`, `CW43 Esthetician talking head 01`. Concept parents retain CW; variant children retain their actual variant. Preserve source names in provenance and do not rename external Meta objects.

The separate multi-code source `PAC248 | 258 |262 Test8Ads | Video` remains visible as a conflict; descriptive approval does not authorize guessing a single PAC for it. Unknown future names must remain inspectable, not silently dropped or marked mapped by a universal fallback.

## Release gates

This document describes the candidate, not a completed production release. Required gates: pure model tests and complete naming audit; actual cache-reader tests including corrupt/partial coverage, response budgets and zero upstream calls/writes; browser tests at desktop and mobile in both themes, None persistence, scope/currency transitions and local-only interactions; full repository tests and release verifier; independent exact-candidate review; authorized Git publication and canonical deployment verification; protected source readback and honest historical all-click availability/backfill status.

Tom has authorized normal Git publication and deployment within the original BFCM + Creative Eval brief; no additional deployment confirmation is required. This integrated candidate is not deployed. The coordinating release owner must verify private BFCM storage readiness and actual Creative Eval production capacity before push, merge or deployment. No new cron or live refresh is authorized by this release preparation.
