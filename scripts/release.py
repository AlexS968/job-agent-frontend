"""One conditional frontend release pointer, immutable assets, no frontend lock."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, ProxyHandler, build_opener

NAMES = ('index.html', 'app.js', 'style.css')
ICON = 'favicon.svg'
ICON_LIMIT = 4096
ICON_PATH = '/?asset=favicon&v='
ICON_LINK = f'<link rel="icon" type="image/svg+xml" sizes="any" href="./{ICON}">'.encode()
ICON_CSP = "default-src 'none'; sandbox"
MAX_ASSET_BYTES = 2_000_000
PREFIX = 'release/'
REPOSITORY = 'AlexS968/job-agent-frontend'
BACKEND = 'AlexS968/job-agent'
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
       "img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")


class ReleaseError(RuntimeError):
    pass


def require(condition, code):
    if not condition:
        raise ReleaseError(code)


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':')).encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def hex_id(value, size=64):
    return isinstance(value, str) and re.fullmatch('[a-f0-9]{'+str(size)+'}', value) is not None


def pointer(value):
    require(isinstance(value, dict) and set(value) == {'version', 'hashes'} and
            hex_id(value['version']) and isinstance(value['hashes'], dict) and
            set(value['hashes']) in (set(NAMES), {*NAMES, ICON}) and all(hex_id(v) for v in value['hashes'].values()),
            'INVALID_POINTER')
    return value


def bounded(path):
    with path.open('rb') as f:
        data = f.read(MAX_ASSET_BYTES + 1)
    require(0 < len(data) <= MAX_ASSET_BYTES, 'ASSET_SIZE_INVALID')
    return data


def confined_path(directory, relative):
    relative = Path(relative)
    require(not relative.is_absolute() and '..' not in relative.parts, 'WORKFLOW_PATH_INVALID')
    path = directory / relative
    require(not directory.is_symlink() and path.resolve() == directory.resolve() / relative
            and not path.is_symlink(), 'WORKFLOW_PATH_INVALID')
    return path


def icon_link(version):
    return ICON_LINK.replace(('./' + ICON).encode(), (ICON_PATH.replace('&', '&amp;') + version).encode())


def declares_icon(html, link):
    if b'favicon' not in html and b'rel="icon"' not in html:
        return False
    require(html.count(link) == html.count(b'rel="icon"') == 1, 'INVALID_ICON_DECLARATION')
    return True


def build_assets(dist, script, css):
    html = bounded(confined_path(dist, 'index.html'))
    bundle = {'index.html':html, 'app.js':bounded(confined_path(dist, script)),
              'style.css':bounded(confined_path(dist, css))}
    expected = {'index.html', '.vite/manifest.json', script, css}
    if declares_icon(html, ICON_LINK):
        expected.add(ICON)
        bundle[ICON] = bounded(confined_path(dist, ICON))
        require(len(bundle[ICON]) <= ICON_LIMIT, 'ASSET_SIZE_INVALID')
    require({p.relative_to(dist).as_posix() for p in dist.rglob('*') if not p.is_dir() or p.is_symlink()}
            == expected, 'ARTIFACT_INVENTORY_INVALID')
    return bundle


def prepare(dist, output, revision):
    require(hex_id(revision,40), 'INVALID_REVISION')
    manifest = json.loads(bounded(confined_path(dist, '.vite/manifest.json')))
    require(set(manifest) == {'index.html'}, 'ARTIFACT_MANIFEST_INVALID')
    entry = manifest['index.html']
    script, css = entry['file'], entry['css']
    require(isinstance(css,list) and len(css)==1 and
            re.fullmatch(r'assets/[A-Za-z0-9_-]+[.]js',script) and
            re.fullmatch(r'assets/[A-Za-z0-9_-]+[.]css',css[0]), 'ARTIFACT_MANIFEST_INVALID')
    bundle = build_assets(dist, script, css[0])
    version = digest(encoded({'revision':revision,'assets':{name:digest(raw) for name,raw in bundle.items()}}))
    html = bundle['index.html'].replace(ICON_LINK, icon_link(version))
    for name,file in (('app.js',script),('style.css',css[0])):
        original=('./'+file).encode()
        require(html.count(original)==1,'ARTIFACT_HTML_INVALID')
        html=html.replace(original,('/'+name+'?v='+version).encode())
    require(html.count(b'</head>') == 1, 'ARTIFACT_HTML_INVALID')
    marker = ('<meta name="job-agent-frontend-revision" content="' + revision + '">').encode()
    bundle['index.html'] = html.replace(b'</head>', marker + b'</head>')
    release={'revision':revision, 'pointer':{'version':version,'hashes':{name:digest(raw) for name,raw in bundle.items()}}}
    output.mkdir()
    for name,raw in bundle.items():
        (output/name).write_bytes(raw)
    (output/'release.json').write_bytes(encoded(release))
    return release


def load_release(directory, revision=None):
    value=json.loads(bounded(confined_path(directory, 'release.json')))
    require(isinstance(value,dict) and set(value)=={'revision','pointer'},'RELEASE_INVALID')
    require(hex_id(value['revision'],40) and (revision is None or value['revision']==revision),'RELEASE_REVISION_CHANGED')
    target=pointer(value['pointer'])
    require({p.name for p in directory.iterdir()} == {*target['hashes'], 'release.json'},
            'RELEASE_INVENTORY_INVALID')
    assets={name:bounded(confined_path(directory, name)) for name in target['hashes']}
    require(declares_icon(assets['index.html'], icon_link(target['version'])) == (ICON in assets),
            'RELEASE_INVENTORY_INVALID')
    require({name:digest(raw) for name,raw in assets.items()}==target['hashes'],'ASSET_HASH_CHANGED')
    return value,assets


class Store:
    def __init__(self,bucket):
        require(isinstance(bucket, str) and re.fullmatch(r'[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]', bucket)
                and '..' not in bucket, 'BUCKET_INVALID')
        self.bucket=bucket

    @staticmethod
    def asset_key(key):
        return isinstance(key, str) and re.fullmatch(
            r'frontend/versions/[a-f0-9]{64}/(?:index[.]html|app[.]js|style[.]css|favicon[.]svg)', key) is not None

    def get(self,key):
        require(key in ('last.json', 'active.json', 'frontend/pointer.json') or self.asset_key(key),
                'RELEASE_KEY_INVALID')
        full=PREFIX+key
        with tempfile.TemporaryDirectory() as name:
            path=Path(name)/'object'
            # Keep request data out of argv, including keys derived from restore input.
            (Path(name) / 'bucket.txt').write_text(self.bucket, encoding='ascii')
            (Path(name) / 'key.txt').write_text(full, encoding='ascii')
            result = subprocess.run(
                ['aws', 's3api', 'get-object', '--bucket', 'file://bucket.txt', '--key', 'file://key.txt',
                 '--region=us-east-1', '--output=json', '--no-cli-pager', 'object'],
                cwd=name, capture_output=True, timeout=30)
            if result.returncode:
                # A scoped exact-key listing proves absence, never an arbitrary 403.
                listed = subprocess.run(
                    ['aws', 's3api', 'list-objects-v2', '--bucket', 'file://bucket.txt',
                     '--prefix', 'file://key.txt', '--max-keys=1', '--no-paginate',
                     '--region=us-east-1', '--output=json', '--no-cli-pager'],
                    cwd=name, capture_output=True, timeout=30)
                require(listed.returncode==0,'RELEASE_READ_UNCONFIRMED')
                metadata=json.loads(listed.stdout)
                if metadata.get('KeyCount')==0 and metadata.get('IsTruncated') is False:
                    return None,None
                raise ReleaseError('RELEASE_READ_UNCONFIRMED')
            meta=json.loads(result.stdout)
            require(path.stat().st_size <= MAX_ASSET_BYTES,'RELEASE_OBJECT_TOO_LARGE')
            return path.read_bytes(),meta['ETag']

    def json(self,key):
        raw,tag=self.get(key)
        return (json.loads(raw) if raw is not None else None),tag

    def put(self,key,raw,*,create=False,etag=None):
        require(type(create) is bool and create != (etag is not None), 'CONDITIONAL_WRITE_REQUIRED')
        require(self.asset_key(key) if create else key == 'frontend/pointer.json', 'RELEASE_KEY_INVALID')
        if create:
            condition='--if-none-match=*'
        else:
            require(isinstance(etag, str) and re.fullmatch(r'"[a-f0-9]{32}(?:-[1-9][0-9]*)?"', etag),
                    'ETAG_INVALID')
            condition='--if-match='+etag
        with tempfile.TemporaryDirectory() as name:
            path=Path(name)/'object';path.write_bytes(raw)
            try:
                subprocess.run(['aws', 's3api', 'put-object', '--bucket='+self.bucket,
                                '--region=us-east-1', '--key='+PREFIX+key, '--body='+str(path),
                                condition, '--output=json', '--no-cli-pager'], capture_output=True, timeout=30)
            except (OSError,subprocess.TimeoutExpired):
                pass
        observed,tag=self.get(key)
        require(observed==raw and tag,'CONDITIONAL_WRITE_UNCONFIRMED')
        return tag


def backend(store):
    value,_=store.json('last.json')
    require(isinstance(value,dict) and hex_id(value.get('revision'),40),'BACKEND_IDENTITY_UNAVAILABLE')
    require(not value.get('recovery_required'), 'BACKEND_RECOVERY_REQUIRED')
    return value['revision']


def context(store,wait=1800):
    deadline=time.monotonic()+wait
    while store.json('active.json')!=(None,None):
        require(time.monotonic()<deadline,'BACKEND_RELEASE_BUSY')
        time.sleep(5)
    revision=backend(store);current,tag=store.json('frontend/pointer.json')
    require(tag,'POINTER_UNAVAILABLE')
    return {'backend':revision,'pointer':pointer(current),'etag':tag}


def verify_report(report,tested_revision,target):
    checks={'owner-read-boundary','vacancies-normal-excluded','skills-inventory','protected-write-idempotent-retry',
            'vacancy-decision-replay','skills-override-replay','source-report','market-analysis','session-lifecycle'}
    require(isinstance(report,dict) and report.get('revision')==tested_revision and
            report.get('version')==target['version'] and report.get('hashes')==target['hashes'] and
            report.get('checks')==dict.fromkeys(checks,'pass') and report.get('passed') is True,
            'COMPATIBILITY_REPORT_INVALID')


def verify_assets(store,target):
    for name,sha in target['hashes'].items():
        raw,_=store.get('frontend/versions/'+target['version']+'/'+name)
        require(raw is not None and digest(raw)==sha,'IMMUTABLE_ASSET_INVALID')


def publish(store,target,assets,frozen,report,smoke):
    verify_report(report,frozen['backend'],target)
    observed=store.json('frontend/pointer.json')
    previous=(frozen['pointer'],frozen['etag'])
    require(observed==previous or observed[0]==target,'POINTER_CHANGED')
    if observed == previous and target == frozen['pointer']:
        verify_assets(store, target)
        smoke(target)
        return previous[1]
    if observed==previous:
        require(store.json('active.json')==(None,None) and backend(store)==frozen['backend'],'BACKEND_CHANGED')
        for name,raw in assets.items():
            key='frontend/versions/'+target['version']+'/'+name
            current,_=store.get(key)
            if current is None:store.put(key,raw,create=True)
            else:require(current==raw,'IMMUTABLE_ASSET_CHANGED')
        verify_assets(store,target)
        tag=store.put('frontend/pointer.json',encoded(target),etag=frozen['etag'])
    else:
        # A retry of the same job has the original pointer in its immutable context.
        tag=observed[1]
        verify_assets(store,target)
    try:
        # Lock first in the backend, pointer first here: at least one observes the overlap.
        require(store.json('active.json')==(None,None) and backend(store)==frozen['backend'],'BACKEND_CHANGED')
        smoke(target)
        require(store.json('frontend/pointer.json')==(target,tag),'POINTER_CHANGED')
    except Exception:
        if store.json('frontend/pointer.json')==(target,tag):
            verify_assets(store,frozen['pointer'])
            store.put('frontend/pointer.json',encoded(frozen['pointer']),etag=tag)
            require(store.json('frontend/pointer.json')[0]==frozen['pointer'],'RESTORATION_UNCONFIRMED')
            smoke(frozen['pointer'])
        raise
    return tag


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None


def verify_public_icon(opener, origin, target):
    url = origin + ICON_PATH + target['version']
    with opener.open(Request(url, method='GET'), timeout=15) as result:
        headers = result.headers
        raw = result.read(ICON_LIMIT + 1)
        require(result.status == 200 and 0 < len(raw) <= ICON_LIMIT and digest(raw) == target['hashes'][ICON]
                and headers.get('Content-Type') == 'image/svg+xml'
                and headers.get('Content-Security-Policy') == ICON_CSP
                and headers.get('X-Content-Type-Options') == 'nosniff'
                and headers.get('X-Frontend-Version') == target['version']
                and headers.get('Cache-Control') == 'public, max-age=31536000, immutable',
                'PUBLIC_ICON_INVALID')


def public_smoke(origin,target):
    require(re.fullmatch('https://[a-zA-Z0-9][a-zA-Z0-9.-]*',origin or ''),'SITE_ORIGIN_REQUIRED')
    opener=build_opener(ProxyHandler({}),NoRedirect())
    if ICON in target['hashes']:
        verify_public_icon(opener, origin, target)
    for name,path in (('index.html','/'),('app.js','/app.js'),('style.css','/style.css')):
        with opener.open(Request(origin+path+('' if path=='/' else '?v='+target['version'])),timeout=15) as result:
            raw=result.read(MAX_ASSET_BYTES+1)
            require(result.status == 200 and result.headers.get('X-Frontend-Version') == target['version']
                    and digest(raw) == target['hashes'][name]
                    and result.headers.get('Content-Security-Policy') == CSP
                    and result.headers.get('Cache-Control') == ('no-store' if path == '/' else
                        'public, max-age=31536000, immutable'), 'PUBLIC_ASSET_INVALID')
    with opener.open(Request(origin+'/config'),timeout=15) as result:
        require(result.status==200 and type(json.loads(result.read(4097)).get('feedbackEnabled')) is bool,
                'CONFIG_UNAVAILABLE')
    for route in ('/vacancies','/vacancies?view=skills&action=inventory','/source-report','/market-analysis'):
        try:
            with opener.open(Request(origin+route),timeout=15):raise ReleaseError('ANONYMOUS_API_EXPOSED')
        except HTTPError as error:
            try:require(error.code in (401,403),'API_BOUNDARY_UNVERIFIED')
            finally:error.close()


def github(path,token=None):
    require(path.startswith(('/repos/'+REPOSITORY+'/', '/repos/'+BACKEND+'/')),'GITHUB_PATH_INVALID')
    headers={'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'job-agent-delivery'}
    if token:headers['Authorization']='Bearer '+token
    opener=build_opener(ProxyHandler({}),NoRedirect())
    for attempt in range(3):
        try:
            with opener.open(Request('https://api.github.com'+path,headers=headers),timeout=15) as response:
                raw=response.read(2_000_001)
                require(len(raw)<=2_000_000,'GITHUB_RESPONSE_LIMIT')
                return json.loads(raw)
        except HTTPError as error:
            limited = error.code == 403 and error.headers is not None and (
                error.headers.get('Retry-After') is not None or error.headers.get('X-RateLimit-Remaining') == '0')
            retry=limited or error.code in (408,429,500,502,503,504)
            error.close()
            require(retry and attempt<2,'GITHUB_HTTP_'+str(error.code))
        except (URLError,TimeoutError):
            require(attempt<2,'GITHUB_TRANSPORT_UNAVAILABLE')
        time.sleep(2**(attempt+1))


def deployed_backend(token=None):
    # The backend publishes its verified deployment marker before releasing its lock.
    # This unprivileged PR check uses only public GitHub metadata.
    prefix='/repos/'+BACKEND+'/deployments'
    for deployment in github(prefix+'?environment=production&task=job-agent-release&per_page=20', token):
        statuses=github(prefix+'/'+str(deployment['id'])+'/statuses?per_page=20', token)
        if any(s['state']=='success' for s in statuses):
            require(hex_id(deployment['sha'],40),'BACKEND_MARKER_INVALID')
            return deployment['sha']
    raise ReleaseError('BACKEND_DEPLOYMENT_MARKER_MISSING')


def sonar_green(revision, token, timeout=180):
    require(hex_id(revision, 40) and token, 'SONAR_CHECK_INPUT_INVALID')
    deadline = time.monotonic() + timeout
    while True:
        checks = github('/repos/' + REPOSITORY + '/commits/' + revision +
                        '/check-runs?per_page=100&filter=latest', token)
        runs = checks.get('check_runs')
        require(isinstance(runs, list) and checks.get('total_count') == len(runs), 'CHECKS_INCOMPLETE')
        sonar = [check for check in runs if check.get('name') == 'SonarCloud Code Analysis']
        require(len(sonar) <= 1, 'SONAR_CHECK_AMBIGUOUS')
        if sonar:
            check = sonar[0]
            require(check.get('head_sha') == revision and check.get('app', {}).get('id') == 12526,
                    'SONAR_CHECK_UNTRUSTED')
            if check.get('status') == 'completed':
                require(check.get('conclusion') == 'success', 'SONAR_CHECK_FAILED')
                return
        require(time.monotonic() < deadline, 'SONAR_CHECK_TIMEOUT')
        time.sleep(5)


def restore_candidate(store, version, directory):
    require(hex_id(version), 'INVALID_VERSION')
    assets = {}
    for name in NAMES:
        raw, _ = store.get('frontend/versions/' + version + '/' + name)
        require(raw is not None, 'IMMUTABLE_ASSET_INVALID')
        assets[name] = raw
    if declares_icon(assets['index.html'], icon_link(version)):
        raw, _ = store.get('frontend/versions/' + version + '/' + ICON)
        require(raw is not None and 0 < len(raw) <= ICON_LIMIT, 'IMMUTABLE_ASSET_INVALID')
        assets[ICON] = raw
    target = {'version': version, 'hashes': {name: digest(raw) for name, raw in assets.items()}}
    require(('/app.js?v=' + version).encode() in assets['index.html'] and
            ('/style.css?v=' + version).encode() in assets['index.html'], 'IMMUTABLE_HTML_INVALID')
    directory.mkdir()
    for name, raw in assets.items():
        (directory / name).write_bytes(raw)
    (directory / 'release.json').write_bytes(encoded({'revision': os.environ['GITHUB_SHA'], 'pointer': target}))


def trusted_main():
    require(os.environ.get('GITHUB_EVENT_NAME') in ('push', 'workflow_dispatch') and
            os.environ.get('GITHUB_REPOSITORY')==REPOSITORY and
            os.environ.get('GITHUB_REPOSITORY_ID')=='1496282955' and
            os.environ.get('GITHUB_REF')=='refs/heads/main' and
            os.environ.get('GITHUB_WORKFLOW_REF')==REPOSITORY+'/.github/workflows/ci.yml@refs/heads/main',
            'UNTRUSTED_FRONTEND_WORKFLOW')
    revision=os.environ.get('GITHUB_SHA')
    require(hex_id(revision,40),'INVALID_REVISION')
    return revision==github('/repos/'+REPOSITORY+'/branches/main',os.environ.get('GH_TOKEN'))['commit']['sha']


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    actions=parser.add_subparsers(dest='action', required=True)
    prepare_args=actions.add_parser('prepare')
    prepare_args.add_argument('--dist', choices=('dist',), required=True)
    prepare_args.add_argument('--output', choices=('.frontend-release',), required=True)
    actions.add_parser('backend')
    actions.add_parser('sonar')
    context_args=actions.add_parser('context')
    context_args.add_argument('--output', choices=('context.json',), required=True)
    context_args.add_argument('--restore-version')
    context_args.add_argument('--release', choices=('.frontend-release',))
    deploy_args=actions.add_parser('deploy')
    deploy_args.add_argument('--release', choices=('.frontend-release',), required=True)
    deploy_args.add_argument('--context', choices=('context.json',), required=True)
    deploy_args.add_argument('--report', choices=('compatibility.json',), required=True)
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    require(Path.cwd().resolve() == root, 'WORKFLOW_PATH_INVALID')
    if args.action=='prepare':
        prepare(confined_path(root, 'dist'), confined_path(root, '.frontend-release'), os.environ['GITHUB_SHA'])
    elif args.action=='backend':
        print(deployed_backend(os.environ.get('GH_TOKEN')))
    elif args.action=='sonar':
        sonar_green(os.environ['GITHUB_SHA'], os.environ.get('GH_TOKEN'))
    elif args.action=='context':
        require((args.restore_version is None and args.release is None) or
                (hex_id(args.restore_version) and args.release is not None), 'INVALID_RESTORE_ARGUMENTS')
        require(trusted_main(),'OBSOLETE_MAIN')
        context_file=confined_path(root, 'context.json')
        restore_directory = confined_path(root, '.frontend-release') if args.restore_version else None
        store = Store(os.environ['RELEASE_BUCKET'])
        frozen = encoded(context(store))
        with context_file.open('xb') as output:
            output.write(frozen)
        if args.restore_version:
            restore_candidate(store, args.restore_version, restore_directory)
    else:
        if not trusted_main():
            print('Superseded main revision; publication skipped')
            return
        value,assets=load_release(confined_path(root, '.frontend-release'),os.environ['GITHUB_SHA'])
        frozen=json.loads(bounded(confined_path(root, 'context.json')))
        report=json.loads(bounded(confined_path(root, 'compatibility.json')))
        publish(Store(os.environ['RELEASE_BUCKET']),value['pointer'],assets,frozen,report,
                lambda target:public_smoke(os.environ['FRONTEND_SITE_ORIGIN'],target))


if __name__=='__main__':
    try: main()
    except Exception as error:
        print(str(error) if isinstance(error,ReleaseError) else 'FRONTEND_RELEASE_FAILED')
        raise SystemExit(1) from None
