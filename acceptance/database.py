"""Add isolation to the pinned fixture's one exact PostgreSQL launch."""
import json
import os
from pathlib import Path
import re
import subprocess

_original = subprocess.run


def isolated_run(command, *args, **kwargs):
    if not isinstance(command, list) or command[:2] != ['docker', 'run']:
        return _original(command, *args, **kwargs)
    if (command[:6] != ['docker', 'run', '--rm', '-d', '--pull=never', '--name']
            or len(command) != 10 or not command[6].startswith('job-agent-page-it-')
            or command[7:] != ['-e', 'POSTGRES_PASSWORD=synthetic-test-only', 'postgres:17.11-alpine']):
        raise RuntimeError('Unexpected fixture launch')
    image = os.environ['UI5_POSTGRES']
    if not re.fullmatch('sha256:[a-f0-9]{64}', image):
        raise RuntimeError('Missing database image pin')
    result = _original([*command[:2], '--network=none', '--cpus=1', '--memory=768m',
                        *command[2:-1], image], *args, **kwargs)
    container = result.stdout.decode().strip()
    if not re.fullmatch('[a-f0-9]{64}', container):
        raise RuntimeError('Unknown fixture container')
    try:
        info = json.loads(_original(['docker', 'inspect', container], check=True,
                                    capture_output=True, timeout=10).stdout)[0]
        config = info['HostConfig']
        if (info['Id'] != container or info['Image'] != image or not info['State']['Running']
                or config['NetworkMode'] != 'none' or config['Privileged'] or config['Binds']
                or config['PortBindings'] or list(info['NetworkSettings']['Networks']) != ['none']
                or any(m['Type'] != 'volume' or m['Destination'] != '/var/lib/postgresql/data'
                       for m in info['Mounts'])):
            raise RuntimeError('Unsafe fixture isolation')
        receipt = Path(os.environ['SKILLS_BROWSER_EVIDENCE'])/'database.json'
        with receipt.open('x') as stream:
            json.dump(dict(id=container, image=image, network=config['NetworkMode']), stream)
    except BaseException:
        _original(['docker', 'rm', '-fv', container], capture_output=True, check=True)
        raise
    return result
