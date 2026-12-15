import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as validation from '../../src/api/released-write-validation.mjs';
import { createBrowserSession } from '../../src/session/released-session.mjs';
import { decision, assessment, override } from './fixtures.mjs';

const require = createRequire(import.meta.url);
const shared = require('../../infra/page/lambda/write-validation.js');
const legacy = () => ({...assessment, action: 'skills_inventory', payload: {
  dictionaryVersion: 'dict-v1', evidence: '', from: [], languageLevel: null,
  level: 'GOOD', qualificationConfirmed: null, version: null, years: 4,
}});

test('ESM adapters use the same authoritative functions as classic/CommonJS consumers', () => {
  for (const [name, implementation] of Object.entries(shared)) assert.equal(validation[name], implementation);
  assert.equal(createBrowserSession, require('../../infra/page/lambda/browser-session.js').createBrowserSession);
  const context = runInNewContext(readFileSync(new URL('../../infra/page/lambda/write-validation.js', import.meta.url), 'utf8') +
    '\n({validPendingDecision, validSkillRequest, skillCanonical})', {TextEncoder});
  assert.equal(context.validPendingDecision(decision, 'alex-de', 7), true);
  assert.equal(context.validSkillRequest(legacy()), true);
  assert.equal(context.skillCanonical(decision), validation.skillCanonical(decision));
});
test('canonical bytes retain UTF-16 ordering, nested objects, numeric keys and array order', () => {
  const value = {'é': 1, 'a': {z: 0, A: 1}, '😀': 2, 'Z': 3, 'é': 4, '10': 10, '2': 2, arr: [{b: 2, a: 1}, 'z', 'a']};
  const expected = '{"2":2,"10":10,"Z":3,"a":{"A":1,"z":0},"arr":[{"a":1,"b":2},"z","a"],"é":4,"é":1,"😀":2}';
  assert.equal(validation.skillCanonical(value), expected);
  assert.equal(validation.skillCanonical(JSON.parse(expected)), expected);
});
test('legacy remap UUIDs require canonical order, valid identities and no duplicates', () => {
  const data = legacy();
  const lower = '00000000-0000-0000-0000-000000000001';
  const upper = 'abcdefab-0000-0000-0000-000000000001';
  for (const [from, valid] of [[[lower, upper], true], [[upper, lower], false], [[lower, lower], false], [['INVALID'], false], [[], true]]) {
    assert.equal(validation.validSkillRequest({...data, payload: {...data.payload, from}}), valid);
  }
  assert.equal(validation.validSkillRequest({...data, requestId: 'ABCDEFAB-1234-4234-8234-123456789012'}), false);
});
test('exact key validation preserves decisions and rejects missing/unexpected keys regardless of insertion order', () => {
  const scalar = {...decision, decision: 'INTERESTED', reason: null}; delete scalar.reasons;
  for (const data of [decision, scalar]) {
    const reversed = Object.fromEntries(Object.entries(data).reverse());
    assert.equal(validation.validPendingDecision(reversed, 'alex-de', 7), true);
    for (const key of Object.keys(data)) {
      const missing = {...data}; delete missing[key];
      assert.ok(!validation.validPendingDecision(missing, 'alex-de', 7));
    }
    assert.ok(!validation.validPendingDecision({...data, extra: true}, 'alex-de', 7));
    assert.ok(!validation.validPendingDecision({...data, context: {...data.context, extra: true}}, 'alex-de', 7));
  }
});
test('all released Skills actions keep exact root keys and legacy nested key validation', () => {
  const classify = {...assessment, action: 'skills_v2_classify', payload: {classification: 'SOFT', dictionaryVersion: 'dict-v1'}};
  const activate = {...override, action: 'skills_v2_activate', profile: 'ALL', payload: {confirm: true}};
  for (const data of [assessment, override, classify, activate, legacy()]) {
    assert.equal(validation.validSkillRequest(Object.fromEntries(Object.entries(data).reverse())), true);
    assert.equal(validation.validSkillRequest({...data, extra: true}), false);
    for (const key of Object.keys(data)) {
      const missing = {...data}; delete missing[key];
      assert.equal(validation.validSkillRequest(missing), false);
    }
  }
  for (const data of [classify, legacy()]) {
    assert.equal(validation.validSkillRequest({...data, payload: {...data.payload, extra: true}}), false);
    for (const key of Object.keys(data.payload)) {
      const missing = {...data.payload}; delete missing[key];
      assert.equal(validation.validSkillRequest({...data, payload: missing}), false);
    }
  }
});


test('Vite development prebundles the shared CommonJS contracts as usable ESM', async () => {
  const {mkdtemp, rm} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {pathToFileURL} = await import('node:url');
  const {resolveConfig, optimizeDeps} = await import('vite');
  const cacheDir = await mkdtemp(join(tmpdir(), 'ui1-shared-prebundle-'));
  try {
    const config = await resolveConfig({cacheDir, logLevel: 'silent', optimizeDeps: {noDiscovery: true}}, 'serve');
    const metadata = await optimizeDeps(config, true);
    for (const [path, name] of [
      ['./infra/page/lambda/browser-session.js', 'createBrowserSession'],
      ['./infra/page/lambda/write-validation.js', 'validSkillRequest'],
    ]) {
      assert.ok(config.optimizeDeps.include.includes(path));
      const output = metadata.optimized[path];
      assert.ok(output, `Missing optimized helper: ${path}`);
      const module = await import(pathToFileURL(output.file).href);
      assert.equal(typeof module.default[name], 'function');
      if (name === 'validSkillRequest') assert.equal(module.default[name](legacy()), true);
    }
  } finally {
    await rm(cacheDir, {recursive: true, force: true});
  }
});
