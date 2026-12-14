import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { provenance, publishCandidate } from '../scripts/publish-candidate.mjs';

const env = {
  GITHUB_REPOSITORY: 'AlexS968/job-agent-frontend', GITHUB_REPOSITORY_ID: '1496282955',
  GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'push',
  GITHUB_WORKFLOW_REF: 'AlexS968/job-agent-frontend/.github/workflows/ci.yml@refs/heads/main',
  GITHUB_SHA: 'a'.repeat(40), GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1',
};
test('candidate publication rejects PR, fork and wrong workflow provenance', () => {
  for (const change of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REF: 'refs/pull/1/merge' },
    { GITHUB_REPOSITORY_ID: '123' }, { GITHUB_WORKFLOW_REF: 'other' }, { GITHUB_RUN_ID: '0' }]) {
    assert.throws(() => provenance({ ...env, ...change }));
  }
  assert.equal(provenance(env).revision, env.GITHUB_SHA);
});
test('publication hashes and copies the exact validated bundle; refuses partial-output reuse', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'frontend-candidate-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dist = path.join(root, 'dist');
  await mkdir(path.join(dist, '.vite'), { recursive: true });
  await mkdir(path.join(dist, 'assets'));
  await writeFile(path.join(dist, 'assets/a.js'), 'export {};');
  await writeFile(path.join(dist, 'assets/a.css'), 'body {}');
  await writeFile(path.join(dist, 'index.html'), '<div id="root"></div><script type="module" src="./assets/a.js"></script><link rel="stylesheet" href="./assets/a.css">');
  await writeFile(path.join(dist, '.vite/manifest.json'), JSON.stringify({
    'index.html': { file: 'assets/a.js', isEntry: true, css: ['assets/a.css'] },
  }));
  const output = path.join(root, 'candidate');
  const candidate = await publishCandidate(dist, output, provenance(env));
  assert.equal(candidate.files.length, 4);
  assert.equal(candidate.applicationStage, 'foundation');
  for (const file of candidate.files) {
    assert.deepEqual(await readFile(path.join(dist, file.path)), await readFile(path.join(output, 'dist', file.path)));
  }
  const metadata = await readFile(path.join(output, 'candidate.json'));
  assert.equal((await readFile(path.join(output, 'candidate.sha256'), 'utf8')).trim(),
    createHash('sha256').update(metadata).digest('hex'));
  await assert.rejects(publishCandidate(dist, output, provenance(env)), { code: 'EEXIST' });
});
