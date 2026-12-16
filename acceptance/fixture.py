"""Run one pinned backend fixture on a private loopback port with A9-style auth."""
import http.server
import json
from types import SimpleNamespace
from seed import ActivationSeed
from database import isolated_run
import subprocess
import re
import os
from pathlib import Path
import runpy
import sys
import time
from urllib.parse import urlsplit

import boto3
import jwt

root = Path.cwd()
sys.path[:0] = [str(root), str(root/'infra/page'), str(root/'infra/page/session')]
import session_handler as sessions
from infra.page.test_skills_exclusion_sql import CPP, JAVA, ISSUER, SkillsExclusionSqlTest

case, origin = sys.argv[1], os.environ['UI5_ORIGIN']
assert urlsplit(origin).hostname == '127.0.0.1' and os.environ['JOB_AGENT_TEST_NO_PULL'] == '1'
token = os.environ.pop('UI5_COOKIE')
key = 'session:' + sessions.digest(token)


class LocalStore:
    def __init__(self):
        expires = int(time.time()) + 1800
        self.item = dict(pk=key, status='ACTIVE', issuer=ISSUER, subject='c1-owner', owner=True,
                         expires=expires, accessExpires=expires, csrf='local-csrf')

    def get(self, name):
        return self.item if name == key else None

    def commit(self, *changes):
        for old, new in changes:
            assert old == self.item
            self.item = new


session = sessions.Sessions(LocalStore(), None, origin)


def support_decisions(handler):
    # The canonical fixture's SELECT wrapper cannot wrap INSERT. Use only the
    # handler's exact DECIDE-gated statements and the fixture's isolated psql.
    context = handler.dispatch.__globals__
    page, transport, db = (context[k] for k in ('page', 'Transport', 'DB'))
    execute = transport.execute_statement

    def dispatch(self, **request):
        sql = request['sql']
        if sql not in (page.INSERT_FEEDBACK_ACCOUNT_SET_SQL, page.INSERT_FEEDBACK_ACCOUNT_SQL):
            return execute(self, **request)
        assert request['secretArn'] == 'writer'
        params = {}
        for param in request['parameters']:
            value = param['value']
            if value.get('isNull'):
                literal = 'NULL'
            elif 'longValue' in value:
                literal = str(int(value['longValue']))
            else:
                # Hex bytes cannot introduce syntax or psql commands.
                literal = "convert_from(decode('" + value['stringValue'].encode().hex() + "','hex'),'UTF8')"
            params[param['name']] = literal
        bound = re.sub(r'(?<!:):([a-z_]+)\b', lambda match: params[match[1]], sql)
        result = db.sql("BEGIN; SET LOCAL ROLE job_agent_feedback_writer; " +
                        bound + ";\n\\echo :ROW_COUNT\nCOMMIT;")
        return {'numberOfRecordsUpdated': int(result[0])}

    transport.execute_statement = dispatch
    seed = ActivationSeed(db)
    # Only the fixture namespace sees this adapter. Forward every handler call,
    # including the replay, and leave the underlying backend module unchanged.
    context['DB'] = seed
    context['page'] = SimpleNamespace(handler=seed.bind(page.handler), boto3=page.boto3)
    return seed


def gateway(address, handler):
    if case == 'inventory':
        seed = support_decisions(handler)
    # The canonical handlers construct synthetic owner events. Authorize the same
    # owner and origin first, before any dispatch to their real SQL transport.
    class Guarded(handler):
        def dispatch(self):
            path = urlsplit(self.path).path
            event = dict(rawPath=path, headers=dict(self.headers), cookies=self.headers.get_all('Cookie', []),
                         requestContext={'http': {'method': self.command}})
            if path in ('/session', '/logout'):
                result = session.handle(event)
                return self.send(result['statusCode'], result['body'], 'application/json')
            if path not in ('/', '/config','/app.js','/browser-session.js','/style.css','/read-recovery.js'):
                auth = session.handle(dict(event, type='REQUEST'))
                if not auth['isAuthorized'] or auth['context']['sub'] != 'c1-owner':
                    return self.send(403, '{}', 'application/json')
            if case == 'inventory' and path in ('/__counts', '/__filters'):
                if self.headers.get('X-Scenario-Key') != 'local-skills-only':
                    return self.send(403, '{}', 'application/json')
                if path == '/__filters':
                    seed.sql((Path(__file__).parent/'filters.sql').read_text())
                    return self.send(200, '{}', 'application/json')
                rows = seed.sql("""
SELECT json_build_object(
 'events',(SELECT count(*) FROM skill_match_events),
 'decisions',(SELECT count(*) FROM review_feedback),
 'sources',(SELECT json_agg(source_id ORDER BY source_id) FROM skill_match_calculations),
 'activation',(SELECT count(*) FROM skill_match_events WHERE request->>'action'='skills_v2_activate'));
""")
                return self.send(200, json.dumps(dict(json.loads(rows[0]), seeds=seed.runs)), 'application/json')
            return super().dispatch()

    server = Server(('127.0.0.1', 0), Guarded)
    print('UI5_PORT',server.server_port,flush=True)
    return server


# Keep the fixture SQL, grants and handler implementations in the backend.
# Only adapt the local HTTP bind point and select its published test vectors.
Server = http.server.HTTPServer
http.server.ThreadingHTTPServer = gateway
http.server.HTTPServer = gateway
subprocess.run = isolated_run
tests = root/'infra/page/tests'
sys.argv = [case]
if case == 'inventory':
    runpy.run_path(str(tests/'skills_v2_browser_server.py'), run_name='__main__')
else:
    sys.path.insert(0,str(tests))
    import skills_exclusion_browser_server as selector
    class Vector(SkillsExclusionSqlTest):
        def fixture(self, cpp=0):
            return super().fixture(cpp=None if case == 'unknown' else 0)

        def calculation(self):
            if case == 'preferred':
                return super().calculation(importance='PREFERRED', eligibility=None)
            if case == 'alternative':
                return super().calculation(eligibility='MET', alternatives=[
                    dict(id=JAVA,name='Java',target=3,floor=2),dict(id=CPP,name='C++',target=3,floor=2)])
            return super().calculation(eligibility='UNKNOWN' if case == 'unknown' else 'BLOCKER')

    selector.DB = Vector
    selector.main()
