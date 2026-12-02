# MAD post-refresh QA collector

`scripts/mad-post-refresh-qa.py` is a standalone, standard-library Python 3
collector for the canonical MAD backend. **Default execution is read-only.**
It does not install schedules, deploy code, change account/ad settings, or test
browser rendering. Its receipt always states `browser: not_verified`.

## Invocation and scheduler integration

```sh
python3 scripts/mad-post-refresh-qa.py
python3 scripts/mad-post-refresh-qa.py --repair
```

The parent operator installs the reviewed collector at
`/home/tom/.local/lib/glv-mad-qa/mad-post-refresh-qa.py`. A scheduler wrapper may
import it and call `module.main(['--repair'])`: `main(argv=None)` prints a compact
sanitized JSON summary and returns an exit status, without raising SystemExit
when imported. The wrapper can deliberately preserve that summary while allowing
its recovery/escalation agent to run after an unhealthy result.

Authorized registration: **`15 0,9 * * *` in UTC**, twice daily at 00:15 and 09:15,
after the primary morning and late passes. Registration and activation belong to
the parent release task, not this script. Preserve existing refresh schedules.
Do not run full consumer audits after every continuation retry: each audit
renders all required publications and incurs backend cache transfer.

Exit statuses:

- `0`: canonical and strict Promo checks healthy for the applicable closed days.
- `1`: audited but needs attention (including exhausted/no-progress recovery).
- `2`: blocked: auth, transport, schema, lock, deadline or private-receipt failure.

A nonblocking local lock prevents overlapping collector runs from independently
spending their repair budgets. It does not replace the server's owner leases or
coordinate unrelated manual refresh clients. A concurrent invocation prints
`already_running` without overwriting the active run's receipt.

## Exact audited surface

Each audit round performs six authenticated GETs, without `include_payload`:

1. `https://lab.agenthic.com/api/glv-meta-ads-v2/cron?mode=audit`
2. The same endpoint with `mode=audit&preset=promo_history&type=promo_formats&currency=CZK`.
3. The corresponding `promo_formats` / `USD` scope.
4. The corresponding `promo_concepts` / `CZK` scope.
5. The corresponding `promo_concepts` / `USD` scope.
6. `https://lab.agenthic.com/api/glv-meta-ads/cron?read_only=1` (independent V1).

V1 must return the exact 20-entry inventory from `readOnlyAudit`: six presets
times aggregate/daily/ads, plus both Promo types. `ok: true` means readable,
**not healthy**. Every entry must be readable, explicitly non-stale, complete,
and have actual **and requested** ranges equal to the independently computed
Prague closed-day range. Promo spans March 1, 2026 through Prague yesterday.
Source metadata requires a nonempty preset-bundle generation (Promo has none
in the actual reader), a SHA-256 digest, and an aware
source timestamp no older than 25 hours (at most 60 seconds in the future).
WL explicitly depends on `last_month` / `ads` covering the exact last full
calendar month: on December 2, November 1–30 is required; October 1–31 cannot
be relabeled November even if readability or coverage flags say success.
Missing/duplicate/foreign inventory is a blocked schema failure. Unavailable
entries in a complete inventory are actionable V1 failures. Receipts expose
separate V1/V2 status and fixed V1 check codes, never source payloads or hashes.

The ordinary audit must return exactly these six distinct presets:
`last_7d`, `last_14d`, `last_30d`, `last_90d`, `this_month`, `last_month`, plus Promo.
Every preset requires the exact TUC/TGLV account list, direct-observation
completeness, verification, and independently checked account ranges and
complete-through dates. Empty/missing/duplicate/foreign account lists and
malformed preset inventories fail closed; no repair is inferred from a broken
schema. Explicit valid missing-account coverage records remain actionable.
A top-level success flag cannot hide stale Last 30 days.

Strict Promo checks additionally require source matching, native-total matching,
historical baseline conservation, native cache version/cutover, complete
metadata, and the full March 1, 2026-to-TUC-target history range. Promo is TUC/CZSK
only; no TGLV Promo history is invented. The collector records booleans as fixed
check codes, not campaign names, rows, totals, raw response errors or payloads.

## Account-local dates and recovery

The injected/current aware UTC clock is converted independently using
`Europe/Prague` and `America/Los_Angeles` (including their DST rules). Each target
is that account's last completed local day. Preset ranges mirror the canonical
owner's `rangeFor` policy, including month rollover; historical Last month is
not extended to yesterday.

Before LA closes TUC's target date, TGLV's expected one-day lag is normal if its
own required closed-day coverage is complete. It is not a reason to refresh.
Older gaps remain failures. Closed-day partial coverage is not certified as
complete.

`--repair` opts into **at most TWO normal owner calls per invocation**, never
force, full-history, `include_today`, direct cache writes, or alternate owners:

- Missing/stale TUC coverage (even in the afternoon), or a strict Promo failure:
  `?mode=morning`.
- TGLV-only missing coverage: `?mode=late` **only after LA has closed TUC's target
  day**. Before that point, leave it for escalation/the next appropriate pass.
- Ambiguous observation/verification-only failures: no guessed owner; escalate.
- V1 failures: the independent normal `/api/glv-meta-ads/cron` owner, with no
  query flags. V1 takes priority when both versions fail; the remaining budget
  may go to V2 after verified V1 progress. Healthy V1 never selects that owner.
  The two-call cap is shared across both versions, not two calls per version.

Every owner attempt is followed by another complete six-request audit, even
when the owner returns a timeout or 503. Success is determined from readback,
not the owner response. Before a second attempt, failed checks must shrink or
validated complete-through dates advance, with no new failures or date
regressions. New generation IDs or timestamps alone are not progress. Stop on
no progress, a changed target day, auth/redirect failure, or the two-call cap.
A morning repair may be followed by late if only TGLV remains incomplete.
The maximum normal execution is three audit rounds plus two owners: 20 GETs.
No automatic retries exist below this policy.

## Authentication, transport and receipts

Authentication imports `/home/tom/.local/bin/glv-meta-ads-refresh-today.py` under
a non-main module name, then calls its existing `load_env(ENV_FILE)` and reads
`GLV_META_CRON_SECRET`. **It never executes the helper's `main()`** or its
current-day refresh URL. No credential value is printed or persisted.

Only the exact canonical allowlisted URLs are permitted. HTTP redirects are
prohibited, including same-origin redirects; bearer credentials cannot follow
a redirect. Requests use GET, a maximum 300-second timeout, a 1 MiB response
limit, and no payload requests. The Linux CLI has a 30-minute wall-clock alarm
and refuses further requests once its monotonic deadline expires. Error bodies
are discarded except the bounded structured 503 audit response; arbitrary
exception strings, stack traces and source error fields never enter output.

Durable private state is stored under `/home/tom/.local/state/glv-mad-qa`:

- Directory `0700`; lock and receipt files `0600`.
- One immutable `receipt-<UTC timestamp>-<random ID>.json` per completed run.
- Atomic `latest.json` replacement, with file and directory fsync.
- Maximum 32 KiB per receipt; only locally constructed fixed fields, check codes,
  dates, owner modes/outcomes and status. No raw API responses or credentials.
- State-directory symlinks and lock-file symlinks are rejected. Latest replacement
  never follows an existing symlink. Existing state must belong to the user.
- Receipt history is retained; no automatic deletion policy is imposed. The
  operator may archive old sanitized receipts privately.

An inability to persist the receipt is a blocked result, never a successful QA.
A local setup/lock failure may prevent creating a receipt and is still reported
as one fixed safe code on stdout.

## Offline acceptance

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p test_mad_post_refresh_qa.py -v
python3 scripts/mad-post-refresh-qa.py --help
git diff --check
```

Tests inject synthetic requests, clocks, auth helpers and receipt sinks. File
permission/symlink/lock checks use temporary directories, not operator state.
The suite blocks socket connections. Coverage includes stale Last30 despite a
success flag, expected LA lag, afternoon TUC repair selection, month/DST policy,
strict Promo checks, malformed inventories, auth failure, no-progress stopping,
two-pass recovery, hard two-call limit, sanitized failures, no-redirect/size
limits, auth-helper main isolation, private receipts and concurrent CLI locking.
V1 fixtures additionally reproduce October ads requested as November, source
metadata/staleness failures, independent-owner recovery, and shared repair caps.

These tests establish collector behavior only. Deployment, installed wrapper
readback, scheduler activation, live refresh recovery and authenticated browser
acceptance remain separate parent-owned release gates. No live repair is part
of this collector's implementation tests.
