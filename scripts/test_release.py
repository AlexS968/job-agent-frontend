import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release


class MemoryStore:
    def __init__(self):
        self.objects = {}
        self.serial = 0
        self.on_pointer = None

    def get(self, key):
        return self.objects.get(key, (None, None))

    def json(self, key):
        raw, etag = self.get(key)
        return (json.loads(raw) if raw is not None else None), etag

    def put(self, key, raw, *, create=False, etag=None):
        old, old_tag = self.get(key)
        release.require((create and old is None) or (not create and etag == old_tag), 'CAS_CONFLICT')
        self.serial += 1
        tag = str(self.serial)
        self.objects[key] = (raw, tag)
        if key == 'frontend/pointer.json' and self.on_pointer:
            callback, self.on_pointer = self.on_pointer, None
            callback()
        return tag


def candidate(character):
    assets = {name: (name + character).encode() for name in release.NAMES}
    target = {'version': character * 64, 'hashes': {name: release.digest(raw) for name, raw in assets.items()}}
    return target, assets


def evidence(target, backend):
    checks = ('owner-read-boundary', 'vacancies-normal-excluded', 'skills-inventory',
              'protected-write-idempotent-retry', 'vacancy-decision-replay', 'skills-override-replay',
              'source-report', 'market-analysis', 'session-lifecycle')
    return dict(target, revision=backend, checks=dict.fromkeys(checks, 'pass'), passed=True)


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.store = MemoryStore()
        self.old, previous = candidate('a')
        self.new, self.assets = candidate('b')
        self.backend = 'c' * 40
        self.store.put('last.json', release.encoded({'revision': self.backend}), create=True)
        for name, raw in previous.items():
            self.store.put('frontend/versions/' + self.old['version'] + '/' + name, raw, create=True)
        self.store.put('frontend/pointer.json', release.encoded(self.old), create=True)
        self.context = release.context(self.store)
        self.report = evidence(self.new, self.backend)
        self.smoked = []

    def publish(self, smoke=None):
        return release.publish(self.store, self.new, self.assets, self.context, self.report,
                               smoke or self.smoked.append)

    def test_release_and_retry_keep_immutable_bytes(self):
        tag = self.publish()
        self.assertEqual(self.store.json('frontend/pointer.json'), (self.new, tag))
        self.assertEqual(tag, self.publish())
        self.assertEqual(self.smoked, [self.new, self.new])

    def test_smoke_failure_restores_only_previous_pointer(self):
        def smoke(target):
            self.smoked.append(target)
            if target == self.new:
                raise release.ReleaseError('SMOKE_FAILED')
        with self.assertRaisesRegex(release.ReleaseError, 'SMOKE_FAILED'):
            self.publish(smoke)
        self.assertEqual(self.store.json('frontend/pointer.json')[0], self.old)
        self.assertEqual(self.smoked, [self.new, self.old])

    def test_backend_lock_before_switch_rejects_without_write(self):
        self.store.put('active.json', release.encoded({'release': 'd' * 40}), create=True)
        with self.assertRaisesRegex(release.ReleaseError, 'BACKEND_CHANGED'):
            self.publish()
        self.assertEqual(self.store.json('frontend/pointer.json'), (self.old, self.context['etag']))
        self.assertEqual(self.store.json('active.json')[0], {'release': 'd' * 40})

    def test_backend_lock_after_switch_restores_pointer_keeps_lock(self):
        self.store.on_pointer = lambda: self.store.put('active.json', release.encoded({'release': 'd' * 40}), create=True)
        with self.assertRaisesRegex(release.ReleaseError, 'BACKEND_CHANGED'):
            self.publish()
        self.assertEqual(self.store.json('frontend/pointer.json')[0], self.old)
        self.assertEqual(self.store.json('active.json')[0], {'release': 'd' * 40})

    def test_changed_backend_and_report_rejected(self):
        self.report['checks']['skills-inventory'] = 'fail'
        with self.assertRaisesRegex(release.ReleaseError, 'COMPATIBILITY_REPORT_INVALID'):
            self.publish()
        self.report = evidence(self.new, self.backend)
        _, tag = self.store.get('last.json')
        self.store.put('last.json', release.encoded({'revision': 'd' * 40}), etag=tag)
        with self.assertRaisesRegex(release.ReleaseError, 'BACKEND_CHANGED'):
            self.publish()
        self.assertEqual(self.store.json('frontend/pointer.json')[0], self.old)

    def test_newer_pointer_never_overwritten_during_recovery(self):
        newer, _ = candidate('e')
        def smoke(_):
            _, tag = self.store.json('frontend/pointer.json')
            self.store.put('frontend/pointer.json', release.encoded(newer), etag=tag)
            raise release.ReleaseError('SMOKE_FAILED')
        with self.assertRaisesRegex(release.ReleaseError, 'SMOKE_FAILED'):
            self.publish(smoke)
        self.assertEqual(self.store.json('frontend/pointer.json')[0], newer)

    def test_restore_and_return_from_existing_immutable_assets(self):
        self.publish()
        frozen = release.context(self.store)
        old_assets = {name: self.store.get('frontend/versions/' + self.old['version'] + '/' + name)[0]
                      for name in release.NAMES}
        release.publish(self.store, self.old, old_assets, frozen, evidence(self.old, self.backend), self.smoked.append)
        self.assertEqual(self.store.json('frontend/pointer.json')[0], self.old)
        release.publish(self.store, self.new, self.assets, release.context(self.store), self.report, self.smoked.append)
        self.assertEqual(self.store.json('frontend/pointer.json')[0], self.new)

    def test_artifact_exact_hash_and_revision_marker(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            dist = root / 'dist'
            (dist / 'assets').mkdir(parents=True)
            (dist / '.vite').mkdir()
            (dist / '.vite/manifest.json').write_text(json.dumps({'index.html': {'file': 'assets/test.js', 'css': ['assets/test.css']}}))
            (dist / 'index.html').write_text('<head></head><script src="./assets/test.js"></script><link href="./assets/test.css">')
            (dist / 'assets/test.js').write_bytes(b'js')
            (dist / 'assets/test.css').write_bytes(b'css')
            prepared = release.prepare(dist, root / 'release', self.backend)
            value, assets = release.load_release(root / 'release', self.backend)
            self.assertEqual(value, prepared)
            self.assertIn(self.backend.encode(), assets['index.html'])
            self.assertIn(('/app.js?v=' + value['pointer']['version']).encode(), assets['index.html'])
            (root / 'release/app.js').write_bytes(b'changed')
            with self.assertRaisesRegex(release.ReleaseError, 'ASSET_HASH_CHANGED'):
                release.load_release(root / 'release', self.backend)

    def test_sonar_only_trusted_success(self):
        result = {'total_count': 1, 'check_runs': [{'name': 'SonarCloud Code Analysis', 'app': {'id': 12526},
                  'head_sha': self.backend, 'status': 'completed', 'conclusion': 'success'}]}
        with patch.object(release, 'github', return_value=result):
            release.sonar_green(self.backend, 'synthetic')
            result['check_runs'][0]['conclusion'] = 'failure'
            with self.assertRaisesRegex(release.ReleaseError, 'SONAR_CHECK_FAILED'):
                release.sonar_green(self.backend, 'synthetic')
            result['check_runs'][0]['app']['id'] = 1
            with self.assertRaisesRegex(release.ReleaseError, 'SONAR_CHECK_UNTRUSTED'):
                release.sonar_green(self.backend, 'synthetic')

    def test_production_identity_rejects_pull_request_and_wrong_ref(self):
        env = {'GITHUB_REPOSITORY': release.REPOSITORY, 'GITHUB_REPOSITORY_ID': '1496282955',
               'GITHUB_REF': 'refs/heads/main', 'GITHUB_WORKFLOW_REF': release.REPOSITORY + '/.github/workflows/ci.yml@refs/heads/main',
               'GITHUB_SHA': self.backend, 'GITHUB_EVENT_NAME': 'push'}
        with patch.dict(os.environ, env, clear=True), patch.object(release, 'github', return_value={'commit': {'sha': self.backend}}):
            self.assertTrue(release.trusted_main())
            for change in ({'GITHUB_EVENT_NAME': 'pull_request'}, {'GITHUB_REF': 'refs/pull/1/merge'},
                           {'GITHUB_REPOSITORY_ID': '1'}, {'GITHUB_WORKFLOW_REF': 'other'}):
                with patch.dict(os.environ, change), self.assertRaisesRegex(release.ReleaseError, 'UNTRUSTED_FRONTEND_WORKFLOW'):
                    release.trusted_main()

    def test_sonar_missing_ambiguous_and_incomplete_fail_closed(self):
        check = {'name': 'SonarCloud Code Analysis', 'app': {'id': 12526}, 'head_sha': self.backend,
                 'status': 'completed', 'conclusion': 'success'}
        for runs, count, reason in (([], 0, 'SONAR_CHECK_TIMEOUT'), ([check, check], 2, 'SONAR_CHECK_AMBIGUOUS'),
                                    ([check], 2, 'CHECKS_INCOMPLETE')):
            with self.subTest(reason=reason), patch.object(release, 'github', return_value={'total_count': count, 'check_runs': runs}):
                with self.assertRaisesRegex(release.ReleaseError, reason):
                    release.sonar_green(self.backend, 'synthetic', timeout=0)

    def test_wait_allows_backend_release_over_two_minutes_and_has_bound(self):
        baseline=self.store.json('last.json')[0]
        with patch.object(release.time,'monotonic',side_effect=[0,125,1799]),patch.object(release.time,'sleep') as sleep:
            original=self.store.json
            lock_reads=iter([({'release':'x'},'tag'),({'release':'x'},'tag'),(None,None)])
            with patch.object(self.store,'json',side_effect=lambda key:next(lock_reads) if key=='active.json' else original(key)):
                self.assertEqual(baseline['revision'],release.context(self.store)['backend'])
            self.assertEqual(2,sleep.call_count)
        with patch.object(release.time,'monotonic',side_effect=[0,1800]),patch.object(self.store,'json',return_value=({'release':'x'},'tag')):
            with self.assertRaisesRegex(release.ReleaseError,'BACKEND_RELEASE_BUSY'):release.context(self.store)

    def test_failed_backend_baseline_blocks_frontend_publication(self):
        _,tag=self.store.get('last.json')
        self.store.put('last.json',release.encoded({'revision':self.backend,'recovery_required':True}),etag=tag)
        with self.assertRaisesRegex(release.ReleaseError,'BACKEND_RECOVERY_REQUIRED'):release.context(self.store)

    def test_backend_marker_reads_receive_existing_token(self):
        with patch.object(release,'github',side_effect=[[{'id':1,'sha':self.backend}],[{'state':'success'}]]) as github:
            self.assertEqual(self.backend,release.deployed_backend('synthetic'))
        self.assertTrue(all(call.args[-1]=='synthetic' for call in github.call_args_list))

    def test_rate_limit_403_is_bounded_and_token_never_forwarded(self):
        from io import BytesIO
        from urllib.error import HTTPError
        from unittest.mock import Mock
        result=BytesIO(b'[]')
        error=HTTPError('https://api.github.com/repos/example',403,'limited',{'X-RateLimit-Remaining':'0'},None)
        opener=Mock();opener.open.side_effect=[error,result]
        with patch.object(release,'build_opener',return_value=opener),patch.object(release.time,'sleep'):
            self.assertEqual([],release.github('/repos/'+release.BACKEND+'/deployments','synthetic'))
        self.assertEqual(2,opener.open.call_count)
        for call in opener.open.call_args_list:
            request=call.args[0];self.assertTrue(request.full_url.startswith('https://api.github.com/repos/'))
            self.assertEqual('Bearer synthetic',request.get_header('Authorization'))
        self.assertIsNone(release.NoRedirect().redirect_request(None,None,None,None,None,'https://external.test'))

    def test_cli_conditional_write_and_exact_readback(self):
        from subprocess import CompletedProcess
        store=release.Store('private-bucket')
        previous='"'+'a'*32+'"'
        new='"'+'b'*32+'"'
        asset='frontend/versions/'+'a'*64+'/app.js'
        for key, condition, options in (
                ('frontend/pointer.json', '--if-match='+previous, {'etag': previous}),
                (asset, '--if-none-match=*', {'create': True})):
            with self.subTest(key=key):
                commands=[]
                def cli(args,**kwargs):
                    commands.append(args)
                    common=['--bucket=private-bucket', '--region=us-east-1', '--key=release/'+key]
                    if args[2]=='put-object':
                        self.assertEqual({'capture_output': True, 'timeout': 30}, kwargs)
                        body=Path(args[6].removeprefix('--body='))
                        self.assertEqual(b'changed', body.read_bytes())
                        self.assertEqual(['aws', 's3api', 'put-object', *common, '--body='+str(body),
                                          condition, '--output=json', '--no-cli-pager'], args)
                        return CompletedProcess(args,1,b'',b'not printed')
                    if args[2]=='get-object':
                        directory = Path(kwargs['cwd'])
                        self.assertEqual(['aws', 's3api', 'get-object', '--bucket', 'file://bucket.txt',
                                          '--key', 'file://key.txt', '--region=us-east-1',
                                          '--output=json', '--no-cli-pager', 'object'], args)
                        self.assertEqual('private-bucket', (directory / 'bucket.txt').read_text())
                        self.assertEqual('release/'+key, (directory / 'key.txt').read_text())
                        (directory / 'object').write_bytes(b'changed')
                        return CompletedProcess(args,0,json.dumps({'ETag':new}).encode(),b'')
                    raise AssertionError(args[2])
                with patch.object(release.subprocess,'run',side_effect=cli):
                    self.assertEqual(new,store.put(key,b'changed',**options))
                self.assertEqual(['put-object','get-object'],[command[2] for command in commands])

    def test_cli_exact_key_listing_proves_absence(self):
        from subprocess import CompletedProcess
        store=release.Store('private-bucket')
        missing=CompletedProcess([],1,b'',b'')
        def cli(args, *, cwd, capture_output, timeout):
            self.assertEqual('private-bucket', (Path(cwd) / 'bucket.txt').read_text())
            self.assertEqual('release/active.json', (Path(cwd) / 'key.txt').read_text())
            self.assertTrue(capture_output)
            self.assertEqual(30, timeout)
            if args[2] == 'get-object':
                return missing
            self.assertEqual(['aws', 's3api', 'list-objects-v2', '--bucket', 'file://bucket.txt',
                              '--prefix', 'file://key.txt', '--max-keys=1', '--no-paginate',
                              '--region=us-east-1', '--output=json', '--no-cli-pager'], args)
            return CompletedProcess(args, 0, b'{"KeyCount":0,"IsTruncated":false}', b'')

        with patch.object(release.subprocess, 'run', side_effect=cli) as run:
            self.assertEqual((None, None), store.get('active.json'))
            self.assertEqual(2, run.call_count)
            self.assertFalse(Path(run.call_args.kwargs['cwd']).exists())
        with patch.object(release.subprocess,'run',side_effect=[missing, missing]):
            with self.assertRaisesRegex(release.ReleaseError,'RELEASE_READ_UNCONFIRMED'):
                store.get('active.json')

    def test_cli_rejects_untrusted_arguments_before_process_execution(self):
        store=release.Store('private-bucket')
        tag='"'+'a'*32+'"'
        asset='frontend/versions/'+'a'*64+'/app.js'
        with patch.object(release.subprocess,'run') as run:
            for bucket in ('--debug','bad bucket','bucket/path','bucket..name'):
                with self.subTest(bucket=bucket), self.assertRaisesRegex(release.ReleaseError,'BUCKET_INVALID'):
                    release.Store(bucket)
            for key in ('--endpoint-url=evil','../active.json','frontend/versions/abc/app.js',
                        'frontend/versions/'+'a'*64+'/../app.js','frontend/versions/'+'a'*64+'/private.json'):
                with self.subTest(key=key), self.assertRaisesRegex(release.ReleaseError,'RELEASE_KEY_INVALID'):
                    store.get(key)
            for etag in ('--debug','*','"bad tag"',tag+' --endpoint-url=evil'):
                with self.subTest(etag=etag), self.assertRaisesRegex(release.ReleaseError,'ETAG_INVALID'):
                    store.put('frontend/pointer.json',b'x',etag=etag)
            for key, opts in (('active.json',{'etag':tag}),('last.json',{'create':True}),
                              ('frontend/pointer.json',{'create':True}),(asset,{'etag':tag})):
                with self.subTest(key=key,opts=opts), self.assertRaisesRegex(release.ReleaseError,'RELEASE_KEY_INVALID'):
                    store.put(key,b'x',**opts)
            run.assert_not_called()

    def test_workflow_arguments_accept_only_fixed_paths(self):
        from contextlib import redirect_stderr
        from io import StringIO
        import sys
        invocations=(('prepare','--dist','dist','--output','.frontend-release'),
                     ('context','--output','context.json'),
                     ('context','--output','context.json','--restore-version','a'*64,'--release','.frontend-release'),
                     ('deploy','--release','.frontend-release','--context','context.json','--report','compatibility.json'))
        for invocation in invocations:
            for flag in ('--dist','--output','--release','--context','--report'):
                if flag not in invocation:
                    continue
                for invalid in ('../outside','/tmp/outside'):
                    args=list(invocation)
                    args[args.index(flag)+1]=invalid
                    with self.subTest(args=args), patch.object(sys,'argv',['release.py',*args]), \
                            redirect_stderr(StringIO()), patch.object(release,'Store') as store, \
                            patch.object(release,'prepare') as prepare, self.assertRaises(SystemExit) as failure:
                        release.main()
                    self.assertEqual(2,failure.exception.code)
                    store.assert_not_called()
                    prepare.assert_not_called()

    def test_workflow_fixed_paths_and_symlink_escape(self):
        import sys
        with tempfile.TemporaryDirectory() as name:
            root=Path(name).resolve()
            (root/'scripts').mkdir()
            dist=root/'dist'
            (dist/'assets').mkdir(parents=True)
            (dist/'.vite').mkdir()
            (dist/'.vite/manifest.json').write_text(json.dumps({'index.html': {'file':'assets/test.js','css':['assets/test.css']}}))
            (dist/'index.html').write_text('<head></head><script src="./assets/test.js"></script><link href="./assets/test.css">')
            (dist/'assets/test.js').write_bytes(b'js')
            (dist/'assets/test.css').write_bytes(b'css')
            env={'GITHUB_SHA':self.backend,'RELEASE_BUCKET':'private-bucket','FRONTEND_SITE_ORIGIN':'https://example.test'}
            def invoke(*args):
                with patch.object(sys,'argv',['release.py',*args]):
                    release.main()
            with patch.object(release,'__file__',str(root/'scripts/release.py')), \
                    patch.object(Path,'cwd',return_value=root),patch.dict(os.environ,env), \
                    patch.object(release,'trusted_main',return_value=True),patch.object(release,'Store',return_value=self.store), \
                    patch.object(release,'public_smoke'):
                outside=root/'outside';outside.write_bytes(b'outside')
                (dist/'assets/test.js').unlink(); (dist/'assets/test.js').symlink_to(outside)
                with self.assertRaisesRegex(release.ReleaseError,'WORKFLOW_PATH_INVALID'):
                    invoke('prepare','--dist','dist','--output','.frontend-release')
                (dist/'assets/test.js').unlink(); (dist/'assets/test.js').write_bytes(b'js')
                invoke('prepare','--dist','dist','--output','.frontend-release')
                target=release.load_release(root/'.frontend-release')[0]['pointer']
                context_args=('context','--output','context.json')
                (root/'context.json').symlink_to(outside)
                with self.assertRaisesRegex(release.ReleaseError,'WORKFLOW_PATH_INVALID'):
                    invoke(*context_args)
                self.assertEqual(b'outside',outside.read_bytes())
                (root/'context.json').unlink();invoke(*context_args)
                deploy_args=('deploy','--release','.frontend-release','--context','context.json','--report','compatibility.json')
                report=root/'compatibility.json';report.symlink_to(outside)
                with self.assertRaisesRegex(release.ReleaseError,'WORKFLOW_PATH_INVALID'):
                    invoke(*deploy_args)
                self.assertEqual(self.old,self.store.json('frontend/pointer.json')[0])
                report.unlink();report.write_bytes(release.encoded(evidence(target,self.backend)))
                invoke(*deploy_args)
                self.assertEqual(target,self.store.json('frontend/pointer.json')[0])
                # The dispatch restoration uses the same fixed directory and fresh context.
                import shutil
                shutil.rmtree(root/'.frontend-release');(root/'context.json').unlink()
                invoke(*context_args,'--restore-version',target['version'],'--release','.frontend-release')
                self.assertEqual(target,release.load_release(root/'.frontend-release')[0]['pointer'])


class IconReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dist = self.root / 'dist'
        (self.dist / 'assets').mkdir(parents=True)
        (self.dist / '.vite').mkdir()
        entry = {'file': 'assets/test.js', 'css': ['assets/test.css']}
        (self.dist / '.vite/manifest.json').write_bytes(release.encoded({'index.html':entry}))
        (self.dist / entry['file']).write_bytes(b'js')
        (self.dist / entry['css'][0]).write_bytes(b'css')
        self.html = b'<head></head><script src="./assets/test.js"></script><link href="./assets/test.css">'
        (self.dist / 'index.html').write_bytes(self.html)
        self.store = MemoryStore()
        self.revision = 'a' * 40
        self.store.put('last.json', release.encoded({'revision': self.revision}), create=True)

    def prepare(self, name):
        folder = self.root / name
        release.prepare(self.dist, folder, self.revision)
        value, assets = release.load_release(folder, self.revision)
        return value['pointer'], assets

    def add_icon(self):
        (self.dist / 'index.html').write_bytes(self.html.replace(b'</head>', release.ICON_LINK+b'</head>'))
        (self.dist / release.ICON).write_bytes(b'<svg/>')

    def test_icon_bytes_change_version_and_tampering_fails(self):
        self.add_icon()
        first, assets = self.prepare('first')
        self.assertIn(release.icon_link(first['version']), assets['index.html'])
        self.assertEqual(first, self.prepare('repeat')[0])
        (self.dist / release.ICON).write_bytes(b'<svg width="40"/>')
        self.assertNotEqual(first['version'], self.prepare('different')[0]['version'])
        (self.root / 'first' / release.ICON).write_bytes(b'changed')
        with self.assertRaisesRegex(release.ReleaseError, 'ASSET_HASH_CHANGED'):
            release.load_release(self.root / 'first')

    def test_restore_both_formats_and_reject_missing_declared_icon(self):
        legacy, old = self.prepare('legacy')
        for name, raw in old.items():
            self.store.put('frontend/versions/'+legacy['version']+'/'+name, raw, create=True)
        self.store.put('frontend/pointer.json', release.encoded(legacy), create=True)
        self.add_icon()
        new, assets = self.prepare('new')
        key = 'frontend/versions/'+new['version']+'/'+release.ICON
        self.assertTrue(release.Store.asset_key(key))
        release.publish(self.store, new, assets, release.context(self.store), evidence(new, self.revision), lambda _: None)
        with patch.dict(os.environ, {'GITHUB_SHA':self.revision}):
            for target in (legacy, new):
                folder = self.root / target['version']
                release.restore_candidate(self.store, target['version'], folder)
                value, restored = release.load_release(folder)
                self.assertEqual(target, value['pointer'])
                release.publish(self.store, target, restored, release.context(self.store),
                                evidence(target, self.revision), lambda _: None)
                self.assertEqual(target, self.store.json('frontend/pointer.json')[0])
            del self.store.objects[key]
            with self.assertRaisesRegex(release.ReleaseError, 'IMMUTABLE_ASSET_INVALID'):
                release.restore_candidate(self.store, new['version'], self.root / 'broken')

    def test_extra_file_and_invalid_pointer_rejected(self):
        target, _ = self.prepare('old')
        target['hashes']['unexpected'] = 'a' * 64
        with self.assertRaisesRegex(release.ReleaseError, 'INVALID_POINTER'):
            release.pointer(target)
        (self.dist / 'unknown').touch()
        with self.assertRaisesRegex(release.ReleaseError, 'INVENTORY'):
            self.prepare('invalid')
