# Creative Eval cache-native API

`GET /api/glv-meta-ads-v2/creative-eval?currency=CZK`

- Existing `glv_meta_beta` cookie authentication only; no bearer bypass. Private/no-store. Other methods return 405.
- `currency`: `CZK` (default) or `USD`; `account`: `All` (default), `TUC`, `TGLV`.
- Optional `since` and `until` must be supplied together, inclusive ISO dates, at most 90 days, ending no later than the last completed Prague date. Unknown query keys fail with 400.
- Default reads the full retained validated `last_90d` publication. Its historical boundary is not silently advanced to today's rolling boundary. `requested_range` still identifies today's desired 90-day scope, so stale coverage stays visible. Explicit dates slice actual daily observations only.
- Uses `publication.readBundle` and `runtime.validateCombined`; only the current combined publication and its referenced pieces may be read. Previous-manifest recovery is deliberately disabled for this endpoint. No Graph/FX requests, custom-refresh fallback, cache writes, refresh job, or V1 reads.
- Reads `source.renderSnapshot(...).daily_rows` before the optional 2MiB browser attachment cap. Uses native daily facts, not allocated period observations. Daily historical CNB conversion remains in the existing V2 converter.

## Wire contract

`schema_version: "glv-creative-eval/v1"`

`fields: ["ad_index", "date", "spend", "revenue", "purchases", "impressions", "clicks", "lpv"]`

`ads`: dictionary array of `{account_id, account_label, ad_id, ad_name, adset_id, adset_name, campaign_id, campaign_name, market}`. IDs are original raw IDs, not the V2 account-prefixed display IDs. Dictionary entries may differ for an ad renamed during the retained observations; facts remain unique by account/ad/date.

`facts`: positional arrays matching `fields`; `ad_index` addresses `ads`. Metrics are numbers or null. Clicks means **all clicks**, never link clicks. Missing metrics are not zero-filled.

`range` and `actual_range`: first/last returned observed date (null if none). This is an envelope, not proof every day/account is covered. `requested_range`, `cached_range`, `account_coverage`, `coverage_complete`, `stale`, `warnings`, `metadata_coverage`, and `metric_coverage.clicks` disclose gaps. `complete:true` means the bounded response is untruncated, not complete account/date coverage.

`generation_id`, `generated_at`, and `source_extractions` retain publication/source identity and original extraction times. Every native generation and extraction timestamp (including nonselected accounts and other publication pieces), plus supplied publication/coverage generation timestamps, must be parseable and no later than the single injected request clock. Truthful old history is retained; no freshness rewriting or age cutoff is applied. `accounts` contains native currencies/timezones; `observation_provenance` identifies daily basis and exact observed date labels per selected account. Date labels are account-local, not rebucketed between Prague and Los Angeles.

At the reader boundary, account coverage must agree with each native bundle's range and, when supplied, its completion boundary and partial flag. Contradicted claims fail closed with 503, even if all publication pieces repeat the same claim. `coverage_complete` additionally requires native complete-through evidence and a native range containing the requested dates for every selected account; an observed date envelope or coverage metadata alone cannot certify completeness. Legacy bundles without native complete-through evidence remain readable but cannot claim complete coverage.

The complete serialized UTF-8 JSON must be <=3.5MiB. Larger output returns **413** with an explicit size-budget error; no partial success or truncation. Missing/corrupt publication returns **503**. Empty or partially retained selected accounts are represented truthfully without fabricated rows.

## All-clicks release/backfill gate

The V2-only ad Graph field list now requests `clicks`; its wrapper preserves this optional input without modifying V1 `normalizeAd`. V2 conversion preserves numeric clicks, and aggregation is null if any contributing observation lacks all-clicks.

This change does **not** backfill existing cache or completed checkpoints. Existing completed chunks and pending/resumed pages can still lack clicks. Same-range completed work is reused, and rollover/correction retains older history outside the recent correction window. Merely deploying or running the normal scheduler therefore does not prove full 90-day all-click coverage. A separately approved, scoped historical re-extraction/checkpoint migration and readback audit is required for timely complete historical coverage; none is implemented or run here. Until then CTR must be unavailable wherever its all-click inputs are incomplete. No deployed backfill is claimed.

## Production capacity gate

Production fit remains unresolved: the independent synthetic 2,000-ad probes exceeded the unchanged 3.5MiB cap at both 60,000 and 180,000 daily facts. Before release, measure the actual private retained bundle's complete serialized response, handler latency and memory without exporting raw fixtures. The current metadata dictionary and positional facts already avoid repeated per-row field names. Further date/metadata dictionary changes would change the v1 decoder contract; removing provenance or rounding operands is not lossless. No transport redesign, cap increase or truncation is included in this correctness fix.

## Tests

`node --test tests/creative-eval-backend.test.cjs tests/creative-eval-clicks.test.cjs`

Synthetic fixtures test authentication, exact dates, currency conversion, account coverage, original freshness, unique identities, missing/corrupt publications, no network fallback, the optional attachment cap, full response budget, all-click versus link-click normalization, nullable old caches, and checkpoint reuse without backfill.
