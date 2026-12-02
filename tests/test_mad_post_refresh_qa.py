"""Offline fixtures only: never load operator credentials or contact production."""
import importlib.util
from pathlib import Path
import unittest
from datetime import datetime, timezone
from unittest.mock import patch


_NETWORK_GUARD = None


def setUpModule():
    global _NETWORK_GUARD
    _NETWORK_GUARD = patch('socket.create_connection', side_effect=AssertionError('Network forbidden in QA tests'))
    _NETWORK_GUARD.start()


def tearDownModule():
    if _NETWORK_GUARD is not None:
        _NETWORK_GUARD.stop()

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/mad-post-refresh-qa.py'


def load():
    assert SCRIPT.exists(), 'QA collector is not implemented'
    spec = importlib.util.spec_from_file_location('mad_post_refresh_qa', SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


NOW = datetime(2026, 12, 2, 14, tzinfo=timezone.utc)


def fixture(qa, now=NOW):
    targets = qa.targets(now)
    presets = []
    for preset in qa.PRESETS:
        window = qa.preset_range(preset, targets['TUC'])
        presets.append({'preset': preset, 'verified': True, 'observation_complete': True,
                        'account_coverage': [
                            {'account_id': ident, 'range': window.copy(),
                             'complete_through': min(window['until'], targets[name]),
                             'missing': False, 'partial': targets[name] < window['until']}
                            for name, ident in qa.ACCOUNTS.items()]})
    main = {'ok': True, 'read_only': True, 'verified': True, 'through': targets['TUC'],
            'presets': presets, 'promo': {'verified': True}}
    promo = {'ok': True, 'read_only': True, 'verified': True, 'through': targets['TUC'],
             'range': {'since': '2026-03-01', 'until': targets['TUC']},
             'source_matched': True, 'totals_matched': True,
             'historical': {'baseline_verified': True},
             'native_cache': {'version': 1, 'cutover': '2026-11-25', 'metadata_complete': True}}
    return main, {key: promo.copy() for key in qa.PROMO_SCOPES}


def v1_fixture(qa, now=NOW):
    through = qa.targets(now)['TUC']
    scopes = [(p, t) for p in qa.PRESETS for t in ('aggregate', 'daily', 'ads')]
    scopes += [('promo_history', t) for t in ('promo_formats', 'promo_concepts')]
    return {'ok': True, 'read_only': True, 'version': 'v1', 'datasets': [
        {'preset': p, 'type': t, 'status': 'readable',
         'range': qa.preset_range(p, through) if p != 'promo_history' else {'since': '2026-03-01', 'until': through},
         'requested_range': qa.preset_range(p, through) if p != 'promo_history' else {'since': '2026-03-01', 'until': through},
         'generated_at': now.isoformat(), 'generation_id': 'fixture-generation',
         'sha256': 'a' * 64, 'stale': False, 'coverage_complete': True}
        for p, t in scopes]}


class V1Tests(unittest.TestCase):
    def test_promo_has_no_bundle_generation_in_actual_reader(self):
        qa = load()
        data = v1_fixture(qa)
        for d in data['datasets']:
            if d['preset'] == 'promo_history':
                d['generation_id'] = None
        self.assertEqual(qa.assess_v1(data, NOW)['status'], 'healthy')

    def test_screenshot_regression_october_ads_requested_as_november(self):
        qa = load()
        data = v1_fixture(qa)
        ads = next(d for d in data['datasets'] if d['preset'] == 'last_month' and d['type'] == 'ads')
        ads['range'] = {'since': '2026-10-01', 'until': '2026-10-31'}
        result = qa.assess_v1(data, NOW)
        self.assertIn('v1:last_month:ads:range', result['failed_checks'])
        self.assertEqual(result['repair_mode'], 'v1')

    def test_all_twenty_sources_and_metadata_fail_closed(self):
        qa = load()
        self.assertEqual(qa.assess_v1(v1_fixture(qa), NOW)['status'], 'healthy')
        for field, value in [('stale', True), ('coverage_complete', False), ('status', 'unavailable'),
                             ('generated_at', '2026-10-31T12:00:00Z'), ('generation_id', None),
                             ('sha256', None), ('requested_range', {})]:
            data = v1_fixture(qa)
            data['datasets'][0][field] = value
            self.assertEqual(qa.assess_v1(data, NOW)['status'], 'needs_attention', field)
        data = v1_fixture(qa)
        data['datasets'].pop()
        with self.assertRaises(qa.AuditFailure):
            qa.assess_v1(data, NOW)


class CoverageTests(unittest.TestCase):
    def test_promo_explicit_failure_overrides_success_fields(self):
        qa = load()
        main, promos = fixture(qa)
        promos['promo_concepts:USD']['ok'] = False
        self.assertEqual(qa.assess(main, promos, NOW)['status'], 'needs_attention')

    def test_coverage_flags_validate_types_during_expected_lag(self):
        qa = load()
        early = datetime(2026, 12, 2, 7, tzinfo=timezone.utc)
        for field, invalid in [('missing', None), ('missing', []),
                               ('partial', None), ('partial', 'unknown')]:
            with self.subTest(field=field, invalid=invalid):
                main, promos = fixture(qa, early)
                main['presets'][0]['account_coverage'][1][field] = invalid
                with self.assertRaises(qa.AuditFailure):
                    qa.assess(main, promos, early)
        main, promos = fixture(qa, early)
        del main['presets'][0]['account_coverage'][1]['partial']
        with self.assertRaises(qa.AuditFailure):
            qa.assess(main, promos, early)

    def test_present_account_may_omit_missing_as_actual_reader_does(self):
        qa = load()
        main, promos = fixture(qa)
        for p in main['presets']:
            for c in p['account_coverage']:
                del c['missing']
        self.assertEqual(qa.assess(main, promos, NOW)['status'], 'healthy')

    def test_stale_last30_is_detected_even_when_server_says_verified(self):
        qa = load()
        main, promos = fixture(qa)
        main['presets'][2]['account_coverage'][0]['complete_through'] = '2026-11-29'
        result = qa.assess(main, promos, NOW)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('last_30d:TUC:coverage', result['failed_checks'])
        self.assertEqual(result['repair_mode'], 'morning')
    def test_expected_lag_is_normal_and_late_waits_for_la_close(self):
        qa = load()
        early = datetime(2026, 12, 2, 7, tzinfo=timezone.utc)
        main, promos = fixture(qa, early)
        result = qa.assess(main, promos, early)
        self.assertEqual(result['status'], 'healthy')
        self.assertTrue(result['expected_tglv_lag'])
        main['presets'][2]['account_coverage'][1]['complete_through'] = '2026-11-29'
        self.assertIsNone(qa.assess(main, promos, early)['repair_mode'])
        self.assertEqual(qa.assess(main, promos, NOW)['repair_mode'], 'late')

    def test_promo_requires_strict_conservation_and_metadata(self):
        qa = load()
        main, promos = fixture(qa)
        promos['promo_concepts:USD']['source_matched'] = False
        result = qa.assess(main, promos, NOW)
        self.assertEqual(result['repair_mode'], 'morning')
        self.assertIn('promo_concepts:USD:source', result['failed_checks'])

    def test_missing_observations_and_top_level_failure_are_not_healthy(self):
        qa = load()
        main, promos = fixture(qa)
        main['presets'][0]['observation_complete'] = False
        main['verified'] = False
        result = qa.assess(main, promos, NOW)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('last_7d:observations', result['failed_checks'])

    def test_partial_closed_day_and_contradictory_success_are_not_healthy(self):
        qa = load()
        main, promos = fixture(qa)
        main['presets'][2]['account_coverage'][0]['partial'] = True
        self.assertEqual(qa.assess(main, promos, NOW)['status'], 'needs_attention')
        main, promos = fixture(qa)
        main['ok'] = False
        self.assertEqual(qa.assess(main, promos, NOW)['status'], 'needs_attention')

    def test_explicit_missing_tuc_chooses_morning_in_afternoon(self):
        qa = load()
        main, promos = fixture(qa)
        main['presets'][2]['account_coverage'][0].update(
            {'missing': True, 'range': None, 'complete_through': None, 'partial': True})
        self.assertEqual(qa.assess(main, promos, NOW)['repair_mode'], 'morning')

    def test_month_rollover_and_dst_targets(self):
        qa = load()
        now = datetime(2026, 3, 31, 22, 30, tzinfo=timezone.utc)
        self.assertEqual(qa.targets(now), {'TUC': '2026-03-31', 'TGLV': '2026-03-30'})
        self.assertEqual(qa.preset_range('this_month', '2026-03-31'),
                         {'since': '2026-03-01', 'until': '2026-03-31'})
        self.assertEqual(qa.preset_range('last_month', '2026-03-31'),
                         {'since': '2026-03-01', 'until': '2026-03-31'})


class RunnerTests(unittest.TestCase):
    def run_fixture(self, qa, states, repair=False, owner_status=200):
        import copy
        calls, receipts = [], []
        index = 0
        def request(url, secret):
            nonlocal index
            self.assertEqual(secret, 'fake-secret')
            calls.append(url)
            if url == qa.V1_BASE_URL or 'mode=morning' in url or 'mode=late' in url:
                index = min(index + 1, len(states) - 1)
                return owner_status, {'verified': owner_status == 200, 'error': 'DO-NOT-LOG'}
            main, promos = states[index][:2]
            if url == qa.V1_AUDIT_URL:
                return 200, copy.deepcopy(states[index][2] if len(states[index]) == 3 else v1_fixture(qa))
            if 'preset=promo_history' in url:
                from urllib.parse import urlsplit, parse_qs
                query = parse_qs(urlsplit(url).query)
                return 200, copy.deepcopy(promos[query['type'][0] + ':' + query['currency'][0]])
            return 200, copy.deepcopy(main)
        self.assertTrue(callable(getattr(qa, 'run', None)), 'run is not implemented')
        result = qa.run(repair=repair, request=request, clock=lambda: NOW,
                        auth=lambda: 'fake-secret', write_receipt=receipts.append)
        self.assertEqual(receipts, [result])
        self.assertNotIn('DO-NOT-LOG', str(result))
        self.assertNotIn('fake-secret', str(result))
        return result, calls

    def test_default_read_only_audits_exact_canonical_and_four_promo_scopes(self):
        qa = load()
        result, calls = self.run_fixture(qa, [fixture(qa)])
        self.assertEqual(result['status'], 'healthy')
        self.assertEqual(len(calls), 6)
        self.assertEqual(calls[0], 'https://lab.agenthic.com/api/glv-meta-ads-v2/cron?mode=audit')
        self.assertTrue(all(('mode=audit' in url or url == qa.V1_AUDIT_URL) and 'include_payload' not in url for url in calls))
        self.assertEqual(result['browser'], 'not_verified')

    def test_no_progress_stops_after_one_owner_and_reaudit(self):
        qa = load()
        main, promos = fixture(qa)
        main['presets'][2]['account_coverage'][0]['complete_through'] = '2026-11-29'
        result, calls = self.run_fixture(qa, [(main, promos)], repair=True, owner_status=503)
        self.assertEqual(result['stop_reason'], 'no_progress')
        self.assertEqual(result['repair_calls'], 1)
        self.assertEqual(len(calls), 13)

    def test_recovery_switches_morning_to_late_and_caps_two_calls(self):
        qa = load()
        first = fixture(qa)
        first[0]['presets'][2]['account_coverage'][0]['complete_through'] = '2026-11-29'
        first[0]['presets'][2]['account_coverage'][1]['complete_through'] = '2026-11-29'
        second = fixture(qa)
        second[0]['presets'][2]['account_coverage'][1]['complete_through'] = '2026-11-29'
        result, calls = self.run_fixture(qa, [first, second, fixture(qa)], repair=True)
        self.assertEqual(result['status'], 'healthy')
        self.assertEqual(result['repair_calls'], 2)
        self.assertEqual([url.split('mode=')[1] for url in calls if 'mode=' in url and 'mode=audit' not in url],
                         ['morning', 'late'])
        self.assertEqual(len(calls), 20)

    def test_two_call_limit_even_when_coverage_keeps_advancing(self):
        qa = load()
        states = []
        for day in ('2026-11-27', '2026-11-28', '2026-11-29', '2026-12-01'):
            state = fixture(qa)
            state[0]['presets'][2]['account_coverage'][0]['complete_through'] = day
            states.append(state)
        result, calls = self.run_fixture(qa, states, repair=True)
        self.assertEqual(result['repair_calls'], 2)
        self.assertEqual(result['stop_reason'], 'repair_limit')
        self.assertEqual(result['status'], 'needs_attention')
        self.assertEqual(len(calls), 20)

    def test_v1_recovery_uses_only_independent_owner(self):
        qa = load()
        bad = v1_fixture(qa)
        bad['datasets'][17]['range'] = {'since': '2026-10-01', 'until': '2026-10-31'}
        result, calls = self.run_fixture(qa, [(*fixture(qa), bad), fixture(qa)], repair=True)
        self.assertEqual(result['status'], 'healthy')
        self.assertEqual(result['repair_calls'], 1)
        self.assertIn(qa.V1_BASE_URL, calls)
        self.assertFalse(any('mode=morning' in u or 'mode=late' in u for u in calls))

    def test_v1_no_progress_and_shared_repair_budget(self):
        qa = load()
        bad = v1_fixture(qa)
        bad['datasets'][17]['stale'] = True
        v2 = fixture(qa)
        v2[0]['presets'][2]['account_coverage'][0]['complete_through'] = '2026-11-29'
        result, calls = self.run_fixture(qa, [(*fixture(qa), bad)], repair=True)
        self.assertEqual(result['stop_reason'], 'no_progress')
        self.assertEqual(result['repair_calls'], 1)
        result, calls = self.run_fixture(qa, [(*v2, bad), v2, fixture(qa)], repair=True)
        self.assertEqual(result['status'], 'healthy')
        self.assertEqual(result['repair_calls'], 2)
        self.assertEqual([r['mode'] for r in result['owner_results']], ['v1', 'morning'])

    def test_auth_failure_stops_without_logging_raw_error(self):
        qa = load()
        calls, receipts = [], []
        def request(url, secret):
            calls.append(url)
            return 401, {'error': 'SECRET-RAW-ERROR'}
        self.assertTrue(callable(getattr(qa, 'run', None)), 'run is not implemented')
        result = qa.run(repair=True, request=request, clock=lambda: NOW,
                        auth=lambda: 'fake-secret', write_receipt=receipts.append)
        self.assertEqual(result['stop_reason'], 'auth_failed')
        self.assertEqual(result['status'], 'blocked')
        self.assertEqual(result['repair_calls'], 0)
        self.assertEqual(len(calls), 1)
        self.assertNotIn('SECRET', str(result))


class SafetyTests(unittest.TestCase):
    def test_exact_six_presets_and_account_schema_fail_closed(self):
        qa = load()
        for mutation in ('extra', 'duplicate', 'missing', 'empty_accounts', 'null_accounts', 'foreign'):
            with self.subTest(mutation=mutation):
                main, promos = fixture(qa)
                if mutation == 'extra':
                    main['presets'].append({'preset': 'unexpected'})
                elif mutation == 'duplicate':
                    main['presets'].append(main['presets'][0])
                elif mutation == 'missing':
                    main['presets'].pop()
                elif mutation == 'empty_accounts':
                    main['presets'][0]['account_coverage'] = []
                elif mutation == 'null_accounts':
                    main['presets'][0]['account_coverage'] = None
                else:
                    main['presets'][0]['account_coverage'][0]['account_id'] = 'foreign'
                with self.assertRaises(qa.AuditFailure):
                    qa.assess(main, promos, NOW)

    def test_auth_uses_existing_loader_without_running_main(self):
        import os
        import tempfile
        qa = load()
        self.assertTrue(callable(getattr(qa, 'load_auth', None)))
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as temp:
            helper = Path(temp) / 'helper.py'
            helper.write_text("ENV_FILE = 'fake-env'\ndef load_env(path):\n"
                              "    assert path == ENV_FILE\n"
                              "    return {'GLV_META_CRON_SECRET': 'test-token'}\n"
                              "def main():\n    raise RuntimeError('main must not run')\n"
                              "if __name__ == '__main__':\n    main()\n")
            self.assertEqual(qa.load_auth(helper), 'test-token')

    def test_redirects_are_prohibited_and_response_size_is_bounded(self):
        import io
        qa = load()
        self.assertTrue(callable(getattr(qa, 'http_request', None)))
        self.assertTrue(hasattr(qa, 'NoRedirect'))
        with self.assertRaises(qa.AuditFailure):
            qa.NoRedirect().redirect_request(None, None, 302, 'raw-secret', {}, 'https://evil.test')
        class Response(io.BytesIO):
            status = 200
        class Opener:
            def open(self, req, timeout):
                self.req = req
                self.timeout = timeout
                return Response(b'x' * (qa.MAX_RESPONSE_BYTES + 1))
        opener = Opener()
        with self.assertRaises(qa.AuditFailure):
            qa.http_request(qa.AUDIT_URL, 'fake', opener=opener)
        self.assertLessEqual(opener.timeout, 300)
        with self.assertRaises(qa.AuditFailure):
            qa.http_request('https://evil.test/', 'fake', opener=opener)

    def test_private_atomic_receipts_and_symlink_rejection(self):
        import json
        import os
        import stat
        import tempfile
        qa = load()
        self.assertTrue(callable(getattr(qa, 'save_receipt', None)))
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as temp:
            directory = Path(temp) / 'state'
            receipt = {'status': 'healthy', 'schema': 1}
            qa.save_receipt(receipt, directory)
            self.assertEqual(json.loads((directory / 'latest.json').read_text()), receipt)
            self.assertEqual(stat.S_IMODE(directory.stat().st_mode), 0o700)
            for path in directory.iterdir():
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(len(list(directory.glob('receipt-*.json'))), 1)
            link = Path(temp) / 'linked'
            link.symlink_to(directory, target_is_directory=True)
            with self.assertRaises(Exception):
                qa.save_receipt(receipt, link)

    def test_lock_symlink_is_rejected_and_latest_symlink_is_not_followed(self):
        import os
        import tempfile
        qa = load()
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as temp:
            directory = Path(temp) / 'state'
            qa.save_receipt({'status': 'healthy'}, directory)
            outside = Path(temp) / 'outside'
            outside.write_text('unchanged')
            (directory / 'latest.json').unlink()
            (directory / 'latest.json').symlink_to(outside)
            qa.save_receipt({'status': 'needs_attention'}, directory)
            self.assertEqual(outside.read_text(), 'unchanged')
            self.assertFalse((directory / 'latest.json').is_symlink())
            (directory / 'collector.lock').symlink_to(outside)
            with self.assertRaises(OSError):
                with qa.locked_state(directory):
                    self.fail('symlink lock accepted')

    def test_exceptions_are_sanitized_and_receipt_failure_is_not_success(self):
        qa = load()
        receipts = []
        def bad_request(*args):
            raise RuntimeError('Bearer SECRET\n/path/to/private')
        result = qa.run(request=bad_request, clock=lambda: NOW,
                        auth=lambda: 'fake', write_receipt=receipts.append)
        self.assertEqual(result['stop_reason'], 'request_failed')
        self.assertNotIn('SECRET', str(result))
        def bad_writer(*args):
            raise OSError('private path')
        result = qa.run(request=bad_request, clock=lambda: NOW,
                        auth=lambda: 'fake', write_receipt=bad_writer)
        self.assertEqual(result['stop_reason'], 'receipt_failed')
        self.assertEqual(result['status'], 'blocked')


class CLITests(unittest.TestCase):
    def test_cli_defaults_read_only_and_reports_exit_status(self):
        import contextlib
        import io
        import os
        import tempfile
        qa = load()
        self.assertTrue(callable(getattr(qa, 'main', None)))
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as temp:
            for argv, status, expected in (([], 'healthy', 0), (['--repair'], 'needs_attention', 1),
                                            ([], 'blocked', 2)):
                seen = []
                def runner(**kwargs):
                    seen.append(kwargs['repair'])
                    return {'status': status, 'stop_reason': 'test', 'repair_calls': 0,
                            'audits': [], 'browser': 'not_verified'}
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    code = qa.main(argv, runner=runner, directory=Path(temp) / 'state')
                self.assertEqual(code, expected)
                self.assertEqual(seen, [argv == ['--repair']])
                self.assertLess(len(output.getvalue()), 8192)

    def test_imported_main_runs_real_collector_and_persists_sanitized_receipt(self):
        import contextlib
        import io
        import json
        import os
        import tempfile
        qa = load()
        main, promos = fixture(qa)
        calls = []
        def request(url, secret):
            calls.append(url)
            if url == qa.V1_AUDIT_URL:
                return 200, v1_fixture(qa)
            return 200, next(iter(promos.values())) if 'preset=promo_history' in url else main
        def runner(**kwargs):
            return qa.run(repair=kwargs['repair'], request=request, clock=lambda: NOW,
                          auth=lambda: 'fake', write_receipt=kwargs['write_receipt'])
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as temp:
            directory = Path(temp) / 'state'
            with contextlib.redirect_stdout(io.StringIO()) as output:
                code = qa.main([], runner=runner, directory=directory)
            receipt = json.loads((directory / 'latest.json').read_text())
            self.assertEqual(code, 0)
            self.assertEqual(len(calls), 6)
            self.assertEqual(receipt['status'], 'healthy')
            self.assertEqual(json.loads(output.getvalue())['browser'], 'not_verified')
            self.assertNotIn('fake', (directory / 'latest.json').read_text())

    def test_concurrent_cli_does_not_run_or_overwrite_active_receipt(self):
        import contextlib
        import io
        import os
        import tempfile
        qa = load()
        self.assertTrue(callable(getattr(qa, 'locked_state', None)))
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as temp:
            directory = Path(temp) / 'state'
            with qa.locked_state(directory):
                with contextlib.redirect_stdout(io.StringIO()) as output:
                    code = qa.main([], runner=lambda **kw: self.fail('must not run'), directory=directory)
                self.assertEqual(code, 2)
                self.assertIn('already_running', output.getvalue())
                self.assertFalse((directory / 'latest.json').exists())


if __name__ == '__main__':
    unittest.main()
