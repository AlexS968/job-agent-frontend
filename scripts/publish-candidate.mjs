import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkArtifact } from './check-artifact.mjs';

const digest = (data) => createHash('sha256').update(data).digest('hex');

export function provenance(env) {
  assert.equal(env.GITHUB_REPOSITORY, 'AlexS968/job-agent-frontend');
  assert.equal(env.GITHUB_REPOSITORY_ID, '1496282955');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_WORKFLOW_REF,
    'AlexS968/job-agent-frontend/.github/workflows/ci.yml@refs/heads/main');
  assert(/^[a-f0-9]{40}$/.test(env.GITHUB_SHA), 'Invalid revision');
  for (const key of ['GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT']) {
    assert(/^[1-9][0-9]*$/.test(env[key]), 'Invalid run identity');
  }
  return {
    repository: env.GITHUB_REPOSITORY, repositoryId: env.GITHUB_REPOSITORY_ID,
    workflow: '.github/workflows/ci.yml', revision: env.GITHUB_SHA,
    runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT,
  };
}

export async function publishCandidate(dist, output, identity) {
  const names = await checkArtifact(dist);
  const files = await Promise.all(names.map(async (name) => {
    const data = await readFile(path.join(dist, name));
    return { path: name, sha256: digest(data), size: data.length };
  }));
  const checksums = files.map((file) => `${file.sha256}  ${file.path}\n`).join('');
  const candidate = {
    schema: 1, ...identity, applicationStage: 'foundation',
    staticContract: 'job-agent-static-v1', files,
    bundleSha256: digest(checksums),
  };
  // Refuse to mix a previous or partial candidate with the current output.
  await mkdir(output);
  await Promise.all(files.map(async (file) => {
    const destination = path.join(output, 'dist', file.path);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(dist, file.path), destination);
  }));
  const metadata = JSON.stringify(candidate, null, 2) + '\n';
  await writeFile(path.join(output, 'candidate.json'), metadata);
  await writeFile(path.join(output, 'candidate.sha256'), digest(metadata) + '\n');
  return candidate;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'Arguments are not supported');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const candidate = await publishCandidate(path.join(root, 'dist'),
    path.join(root, '.frontend-candidate'), provenance(process.env));
  console.log(`Candidate ${candidate.revision} / ${candidate.bundleSha256}`);
}
