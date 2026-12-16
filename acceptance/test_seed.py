import json
import unittest
from unittest.mock import Mock

from seed import ActivationSeed


class ActivationTest(unittest.TestCase):
    statement = 'INSERT INTO skill_public_requirements(a); INSERT INTO skill_match_calculations(b)'
    request = dict(action='skills_v2_activate', requestId='a', expectedRevision='old', payload=dict(confirm=True))

    def setUp(self):
        self.database = Mock()
        self.seed = ActivationSeed(self.database)
        self.handler = Mock()
        self.handle = self.seed.bind(self.handler)

    def send(self, replay=False, revision='new'):
        receipt = dict(request=self.request, revision=revision, saved=True, replayed=replay)
        self.handler.return_value = dict(statusCode=200 if replay else 201, body=json.dumps(receipt))
        result = self.handle(dict(rawPath='/feedback', body=json.dumps(self.request)), None)
        self.assertIs(result, self.handler.return_value)
        self.seed.sql(self.statement)

    def test_receipt_replayed_without_reseeding(self):
        self.send()
        self.send(True)
        self.assertEqual(self.handler.call_count, 2)
        self.database.sql.assert_called_once_with(self.statement)
        self.assertEqual(self.seed.runs, 1)
        with self.assertRaises(ValueError):
            self.send(True, 'wrong')

    def test_database_failure_propagates_and_cannot_turn_into_success(self):
        self.database.sql.side_effect = RuntimeError('fixture failure')
        with self.assertRaises(RuntimeError):
            self.send()
        self.assertEqual(self.seed.runs, 0)
        with self.assertRaises(ValueError):
            self.send(True)

    def test_unrelated_sql_is_never_skipped(self):
        self.send()
        self.database.sql.side_effect = RuntimeError('must propagate')
        with self.assertRaises(RuntimeError):
            self.seed.sql('SELECT 1')


class DatabaseIsolationTest(unittest.TestCase):
    def test_pinned_local_launch_and_forbidden_attachment(self):
        import os
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from database import isolated_run
        command = ['docker', 'run', '--rm', '-d', '--pull=never', '--name', 'job-agent-page-it-case',
                   '-e', 'POSTGRES_PASSWORD=synthetic-test-only', 'postgres:17.11-alpine']
        container = 'a' * 64
        image = 'sha256:' + 'b' * 64
        info = dict(Id=container, Image=image, State=dict(Running=True), Mounts=[],
                    HostConfig=dict(NetworkMode='none', Privileged=False, Binds=[], PortBindings={}),
                    NetworkSettings=dict(Networks=dict(none={})))
        with TemporaryDirectory() as folder, patch.dict(os.environ, UI5_POSTGRES=image,
                SKILLS_BROWSER_EVIDENCE=folder), patch('database._original') as run:
            with self.assertRaises(RuntimeError):
                isolated_run(command + ['unexpected'])
            run.assert_not_called()
            started = Mock(stdout=container.encode())
            run.side_effect = [started, Mock(stdout=json.dumps([info]))]
            isolated_run(command)
            args = run.call_args_list[0].args[0]
            self.assertIn('--network=none', args)
            self.assertIn('--pull=never', args)
            self.assertEqual(args[-1], image)
            receipt = Path(folder)/'database.json'
            self.assertEqual(json.loads(receipt.read_text())['id'], container)
            receipt.unlink()
            info['NetworkSettings']['Networks']['bridge'] = {}
            run.side_effect = [started, Mock(stdout=json.dumps([info])), Mock()]
            with self.assertRaisesRegex(RuntimeError, 'Unsafe fixture'):
                isolated_run(command)
            self.assertFalse(receipt.exists())
            self.assertEqual(run.call_args.args[0], ['docker', 'rm', '-fv', container])
