#!/usr/bin/env python3
"""Bounded canonical MAD consumer audit; repairs require explicit --repair."""
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import importlib.util
import json
import os
from pathlib import Path
import urllib.error
import urllib.request
import uuid
import argparse
from contextlib import contextmanager
import fcntl
import signal
import stat
import time

PRESETS = ('last_7d', 'last_14d', 'last_30d', 'last_90d', 'this_month', 'last_month')
ACCOUNTS = {'TUC': '359758259164738', 'TGLV': '1021777267558882'}
PROMO_SCOPES = tuple(f'{kind}:{currency}' for kind in ('promo_formats', 'promo_concepts')
                    for currency in ('CZK', 'USD'))


def targets(now):
    if now.tzinfo is None:
        raise ValueError('aware_clock_required')
    return {name: (now.astimezone(ZoneInfo(zone)).date() - timedelta(days=1)).isoformat()
            for name, zone in (('TUC', 'Europe/Prague'), ('TGLV', 'America/Los_Angeles'))}


def preset_range(preset, through):
    end = date.fromisoformat(through)
    month = (end + timedelta(days=1)).replace(day=1)
    if preset == 'last_month':
        end = month - timedelta(days=1)
        start = end.replace(day=1)
    elif preset == 'this_month':
        start = end.replace(day=1)
    else:
        start = end - timedelta(days={'last_7d': 6, 'last_14d': 13,
                                     'last_30d': 29, 'last_90d': 89}[preset])
    return {'since': start.isoformat(), 'until': end.isoformat()}


def valid_day(value):
    try:
        return isinstance(value, str) and date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def assess(main, promos, now):
    entries = main.get('presets')
    if (not isinstance(entries, list) or len(entries) != len(PRESETS)
            or any(not isinstance(p, dict) for p in entries)
            or sorted(p.get('preset', '') for p in entries) != sorted(PRESETS)
            or not isinstance(main.get('promo'), dict)
            or set(promos) != set(PROMO_SCOPES)):
        raise AuditFailure('invalid_response')
    for entry in entries:
        accounts = entry.get('account_coverage')
        if (not isinstance(accounts, list) or len(accounts) != len(ACCOUNTS)
                or any(not isinstance(c, dict) for c in accounts)
                or sorted(c.get('account_id', '') for c in accounts) != sorted(ACCOUNTS.values())):
            raise AuditFailure('invalid_response')
        # The native reader omits `missing` for present accounts. When supplied
        # it must be boolean; partial is always explicit, including LA lag.
        if any(type(c.get('partial')) is not bool or
               ('missing' in c and type(c['missing']) is not bool) for c in accounts):
            raise AuditFailure('invalid_response')
    expected = targets(now)
    failures = []
    coverage_days = {}
    missing_accounts = set()
    if (main.get('ok') is not True or main.get('verified') is not True
            or main.get('through') != expected['TUC']):
        failures.append('canonical:verification')
    if main.get('promo', {}).get('verified') is not True:
        failures.append('canonical:promo')
    for preset in PRESETS:
        window = preset_range(preset, expected['TUC'])
        entries = [p for p in main.get('presets', []) if p.get('preset') == preset]
        entry = entries[0] if len(entries) == 1 else {}
        if entry.get('observation_complete') is not True:
            failures.append(f'{preset}:observations')
        if entry.get('verified') is not True:
            failures.append(f'{preset}:verification')
        for name, ident in ACCOUNTS.items():
            matches = [c for c in entry.get('account_coverage', []) if c.get('account_id') == ident]
            c = matches[0] if len(matches) == 1 else {}
            through = c.get('complete_through')
            through = through if isinstance(through, str) else ''
            required = min(window['until'], expected[name])
            key = f'{preset}:{name}:coverage'
            coverage_days[key] = min(through, required) if valid_day(through) else None
            if (c.get('missing') or c.get('range') != window or not valid_day(through)
                    or through < required or through > window['until']
                    or (required == window['until'] and c.get('partial') is not False)):
                failures.append(key)
                missing_accounts.add(name)
    promo_failed = False
    for key in PROMO_SCOPES:
        p = promos.get(key, {})
        native = p.get('native_cache') or {}
        checks = {
            'verification': p.get('ok') is True and p.get('verified') is True,
            'coverage': p.get('through') == expected['TUC'] and
                        p.get('range') == {'since': '2026-03-01', 'until': expected['TUC']},
            'source': p.get('source_matched') is True,
            'totals': p.get('totals_matched') is True,
            'historical': (p.get('historical') or {}).get('baseline_verified') is True,
            'metadata': native.get('metadata_complete') is True and native.get('version') == 1
                        and native.get('cutover') == '2026-11-25',
        }
        for check, passed in checks.items():
            if not passed:
                failures.append(f'{key}:{check}')
                promo_failed = True
    mode = 'morning' if 'TUC' in missing_accounts or promo_failed or 'canonical:promo' in failures else (
        'late' if missing_accounts and expected['TGLV'] >= expected['TUC'] else None)
    return {'status': 'needs_attention' if failures else 'healthy',
            'targets': expected, 'expected_tglv_lag': expected['TGLV'] < expected['TUC'],
            'failed_checks': failures, 'coverage_days': coverage_days, 'repair_mode': mode}


def assess_v1(payload, now):
    scopes = {(p, t) for p in PRESETS for t in ('aggregate', 'daily', 'ads')}
    scopes.update(('promo_history', t) for t in ('promo_formats', 'promo_concepts'))
    entries = payload.get('datasets')
    if (payload.get('read_only') is not True or payload.get('version') != 'v1'
            or not isinstance(entries, list) or len(entries) != len(scopes)
            or any(not isinstance(d, dict) for d in entries)
            or {(d.get('preset'), d.get('type')) for d in entries} != scopes):
        raise AuditFailure('invalid_response')
    expected = targets(now)
    failures, coverage = [], {}
    if payload.get('ok') is not True:
        failures.append('v1:readability')
    for d in entries:
        p, t = d['preset'], d['type']
        key = f'v1:{p}:{t}'
        window = (preset_range(p, expected['TUC']) if p != 'promo_history' else
                  {'since': '2026-03-01', 'until': expected['TUC']})
        try:
            stamp = datetime.fromisoformat(d.get('generated_at', '').replace('Z', '+00:00'))
            fresh = stamp.tzinfo is not None and -60 <= (now - stamp).total_seconds() <= 90000
        except (ValueError, TypeError, AttributeError):
            fresh = False
        digest = d.get('sha256')
        generation = d.get('generation_id')
        checks = {
            'status': d.get('status') == 'readable',
            'range': d.get('range') == window and d.get('requested_range') == window,
            'stale': d.get('stale') is False,
            'coverage': d.get('coverage_complete') is True,
            'source': fresh and (p == 'promo_history' or
                                (isinstance(generation, str) and bool(generation.strip())))
                      and isinstance(digest, str) and len(digest) == 64
                      and all(c in '0123456789abcdef' for c in digest),
        }
        failures.extend(f'{key}:{check}' for check, passed in checks.items() if not passed)
        actual = d.get('range')
        # Only correctly anchored, bounded source coverage can count as progress.
        coverage[key] = (actual['until'] if isinstance(actual, dict)
                         and actual.get('since') == window['since']
                         and valid_day(actual.get('until'))
                         and window['since'] <= actual['until'] <= window['until'] else None)
    return {'status': 'needs_attention' if failures else 'healthy', 'targets': expected,
            'failed_checks': failures, 'coverage_days': coverage,
            'repair_mode': 'v1' if failures else None}


V1_BASE_URL = 'https://lab.agenthic.com/api/glv-meta-ads/cron'
V1_AUDIT_URL = V1_BASE_URL + '?read_only=1'
BASE_URL = 'https://lab.agenthic.com/api/glv-meta-ads-v2/cron'
AUDIT_URL = BASE_URL + '?mode=audit'


class AuditFailure(Exception):
    """Only locally assigned reason codes may reach a receipt."""


def checked_response(request, url, secret):
    status, payload = request(url, secret)
    if status in (401, 403):
        raise AuditFailure('auth_failed')
    if 300 <= status < 400:
        raise AuditFailure('redirect_blocked')
    if status not in (200, 503):
        raise AuditFailure('http_failed')
    if not isinstance(payload, dict):
        raise AuditFailure('invalid_response')
    return payload


def collect(request, secret, now):
    main = checked_response(request, AUDIT_URL, secret)
    if main.get('read_only') is not True or not isinstance(main.get('presets'), list):
        raise AuditFailure('invalid_response')
    promos = {}
    for scope in PROMO_SCOPES:
        kind, currency = scope.split(':')
        url = AUDIT_URL + f'&preset=promo_history&type={kind}&currency={currency}'
        promos[scope] = checked_response(request, url, secret)
        if promos[scope].get('read_only') is not True:
            raise AuditFailure('invalid_response')
    try:
        v2 = assess(main, promos, now)
        v1 = assess_v1(checked_response(request, V1_AUDIT_URL, secret), now)
        combined = dict(v2)
        combined['failed_checks'] = v2['failed_checks'] + v1['failed_checks']
        combined['coverage_days'] = {**v2['coverage_days'], **v1['coverage_days']}
        combined['versions'] = {'v1': v1['status'], 'v2': v2['status']}
        combined['status'] = 'needs_attention' if combined['failed_checks'] else 'healthy'
        combined['repair_mode'] = v1['repair_mode'] or v2['repair_mode']
        return combined
    except (TypeError, AttributeError, ValueError):
        raise AuditFailure('invalid_response') from None


def progressed(before, after):
    """New digests/timestamps alone are not progress. Never retry regressions."""
    if before['targets'] != after['targets']:
        return False
    old, new = set(before['failed_checks']), set(after['failed_checks'])
    if not new.issubset(old):
        return False
    prior, current = before['coverage_days'], after['coverage_days']
    if any(prior[k] and (current.get(k) or '') < prior[k] for k in prior):
        return False
    return new < old or any((current.get(k) or '') > (prior[k] or '') for k in prior)


def run(*, repair=False, request, clock, auth, write_receipt):
    receipt = {'schema': 1, 'started_at': clock().astimezone(timezone.utc).isoformat(),
               'repair_enabled': bool(repair), 'repair_calls': 0, 'audits': [],
               'owner_results': [], 'browser': 'not_verified', 'status': 'blocked'}
    try:
        try:
            secret = auth()
        except Exception:
            raise AuditFailure('auth_unavailable') from None
        if not isinstance(secret, str) or not secret.strip():
            raise AuditFailure('auth_unavailable')
        current = collect(request, secret, clock())
        receipt['audits'].append(current)
        stop = 'read_only'
        if repair:
            for _ in range(2):
                if current['status'] == 'healthy':
                    stop = 'healthy'
                    break
                mode = current['repair_mode']
                if mode is None:
                    stop = 'no_safe_owner'
                    break
                receipt['repair_calls'] += 1
                try:
                    owner_url = V1_BASE_URL if mode == 'v1' else BASE_URL + '?mode=' + mode
                    owner = checked_response(request, owner_url, secret)
                    outcome = 'verified' if owner.get('verified') is True else 'unverified'
                except AuditFailure as error:
                    outcome = safe_reason(error)
                except Exception:
                    outcome = 'request_failed'
                receipt['owner_results'].append({'mode': mode, 'outcome': outcome})
                # A timeout/503 can have published data. Always audit, never trust owner success.
                after = collect(request, secret, clock())
                receipt['audits'].append(after)
                made_progress = progressed(current, after)
                current = after
                if current['status'] == 'healthy':
                    stop = 'healthy'
                    break
                if outcome in ('auth_failed', 'redirect_blocked'):
                    stop = outcome
                    break
                if not made_progress:
                    stop = 'no_progress'
                    break
                stop = 'repair_limit'
        receipt['status'] = current['status']
        receipt['stop_reason'] = stop
    except AuditFailure as error:
        receipt['stop_reason'] = safe_reason(error)
    except Exception:
        receipt['stop_reason'] = 'request_failed'
    receipt['finished_at'] = clock().astimezone(timezone.utc).isoformat()
    try:
        write_receipt(receipt)
    except Exception:
        receipt['status'] = 'blocked'
        receipt['stop_reason'] = 'receipt_failed'
    return receipt


def safe_reason(error):
    code = str(error)
    return code if code in {'auth_failed', 'redirect_blocked', 'http_failed', 'invalid_response',
                           'auth_unavailable', 'response_too_large', 'deadline'} else 'request_failed'


AUTH_HELPER = Path('/home/tom/.local/bin/glv-meta-ads-refresh-today.py')
STATE_DIR = Path('/home/tom/.local/state/glv-mad-qa')
MAX_RESPONSE_BYTES = 1024 * 1024
MAX_RECEIPT_BYTES = 32768


def load_auth(path=AUTH_HELPER):
    # Import under a non-main name: never call this helper's current-day refresh.
    spec = importlib.util.spec_from_file_location('_mad_qa_auth_only', path)
    if spec is None or spec.loader is None:
        raise AuditFailure('auth_unavailable')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.load_env(module.ENV_FILE).get('GLV_META_CRON_SECRET', '')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise AuditFailure('redirect_blocked')


def http_request(url, secret, *, opener=None, timeout=300):
    allowed = {AUDIT_URL, V1_AUDIT_URL, V1_BASE_URL,
               BASE_URL + '?mode=morning', BASE_URL + '?mode=late'}
    allowed.update(AUDIT_URL + f'&preset=promo_history&type={kind}&currency={currency}'
                   for kind, currency in (scope.split(':') for scope in PROMO_SCOPES))
    if url not in allowed:
        raise AuditFailure('invalid_response')
    req = urllib.request.Request(url, method='GET', headers={
        'Authorization': f'Bearer {secret}', 'Accept': 'application/json',
        'User-Agent': 'GLV-MAD-post-refresh-QA/1', 'Accept-Encoding': 'identity'})
    client = opener or urllib.request.build_opener(NoRedirect())
    try:
        response = client.open(req, timeout=max(1, min(300, timeout)))
    except urllib.error.HTTPError as error:
        # Never read error bodies except 503: audit uses it for structured failed checks.
        if error.code != 503:
            error.close()
            return error.code, {}
        response = error
    with response:
        body = response.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise AuditFailure('response_too_large')
        try:
            payload = json.loads(body)
        except (ValueError, UnicodeError):
            raise AuditFailure('invalid_response') from None
        return response.status, payload


def private_directory(directory):
    directory = Path(directory)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        if os.fstat(fd).st_uid != os.getuid():
            raise PermissionError('unsafe_state_owner')
        os.fchmod(fd, 0o700)
    except Exception:
        os.close(fd)
        raise
    return fd


def save_receipt(receipt, directory=STATE_DIR):
    """Only the locally built allowlisted receipt is persisted; no API bodies."""
    data = (json.dumps(receipt, sort_keys=True, separators=(',', ':')) + '\n').encode()
    if len(data) > MAX_RECEIPT_BYTES:
        raise ValueError('receipt_too_large')
    fd = private_directory(directory)
    name = 'receipt-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ-') + uuid.uuid4().hex + '.json'
    temporary = '.latest-' + uuid.uuid4().hex
    try:
        for target in (name, temporary):
            out = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=fd)
            with os.fdopen(out, 'wb') as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
        os.replace(temporary, 'latest.json', src_dir_fd=fd, dst_dir_fd=fd)
        os.fsync(fd)
    finally:
        try:
            os.unlink(temporary, dir_fd=fd)
        except FileNotFoundError:
            pass
        os.close(fd)


@contextmanager
def locked_state(directory=STATE_DIR):
    fd = private_directory(directory)
    lock = None
    try:
        lock = os.open('collector.lock', os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600, dir_fd=fd)
        if not stat.S_ISREG(os.fstat(lock).st_mode) or os.fstat(lock).st_uid != os.getuid():
            raise PermissionError('unsafe_lock')
        os.fchmod(lock, 0o600)
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        if lock is not None:
            os.close(lock)
        os.close(fd)


def main(argv=None, *, runner=run, directory=STATE_DIR):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repair', action='store_true',
                        help='Allow at most two normal account-owner calls with readback after each')
    args = parser.parse_args(argv)
    try:
        with locked_state(directory):
            deadline = time.monotonic() + 1800
            def request(url, secret):
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise AuditFailure('deadline')
                return http_request(url, secret, timeout=min(300, remaining))
            def alarm(signum, frame):
                raise AuditFailure('deadline')
            prior_handler = signal.signal(signal.SIGALRM, alarm)
            signal.setitimer(signal.ITIMER_REAL, 1800)
            try:
                result = runner(repair=args.repair, request=request,
                                clock=lambda: datetime.now(timezone.utc), auth=load_auth,
                                write_receipt=lambda r: save_receipt(r, directory))
            finally:
                signal.setitimer(signal.ITIMER_REAL, 0)
                signal.signal(signal.SIGALRM, prior_handler)
    except BlockingIOError:
        result = {'status': 'blocked', 'stop_reason': 'already_running', 'repair_calls': 0}
    except Exception:
        result = {'status': 'blocked', 'stop_reason': 'local_failure', 'repair_calls': 0}
    last = (result.get('audits') or [{}])[-1]
    summary = {key: result[key] for key in ('status', 'stop_reason', 'repair_calls')}
    summary.update({'browser': 'not_verified', 'failed_checks': last.get('failed_checks', []),
                    'targets': last.get('targets'), 'expected_tglv_lag': last.get('expected_tglv_lag')})
    print(json.dumps(summary, sort_keys=True, separators=(',', ':')))
    return {'healthy': 0, 'needs_attention': 1}.get(result['status'], 2)


if __name__ == '__main__':
    raise SystemExit(main())
