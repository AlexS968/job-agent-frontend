import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPendingWrites } from '../../src/api/pending.ts';
import { Storage, owner, decision, assessment, override, revision } from './fixtures.mjs';

test('legacy scalar decision and multi-reason bytes survive reload and validate receipts', () => {
  const storage = new Storage(), pending = createPendingWrites(storage, () => owner);
  const scalar = {...decision, decision: 'INTERESTED', reason: null}; delete scalar.reasons;
  let lease = pending.reserveDecision(scalar); assert.deepEqual(JSON.parse(lease.serialized), scalar);
  pending.confirm(lease, {...scalar, reviewed: true, feedbackId: 1});
  lease = pending.reserveDecision(decision); const raw = lease.serialized;
  const reload = createPendingWrites(storage, () => owner); assert.equal(reload.decision('alex-de', 7).serialized, raw);
  assert.throws(() => reload.confirm(lease, {...decision, reviewed: false})); assert.equal(reload.decision('alex-de', 7).serialized, raw);
  reload.confirm(lease, {...decision, reviewed: true, feedbackId: 2}); assert.equal(reload.decision('alex-de', 7), null);
});
test('D7 assessment blocks override, then override is available on Skills with original profile/context', () => {
  const storage = new Storage(), pending = createPendingWrites(storage, () => owner);
  const assessmentLease = pending.reserveSkills(assessment);
  assert.throws(() => pending.reserveSkills(override), /retained/);
  assert.equal(pending.skills().serialized, assessmentLease.serialized);
  pending.discardLocal(assessmentLease);
  const overrideLease = pending.reserveSkills(override), reload = createPendingWrites(storage, () => owner);
  assert.equal(reload.skills().request.profile, 'alex-at'); assert.equal(reload.skills().request.payload.sourceRevision, 'original');
  assert.equal(reload.skills().serialized, overrideLease.serialized);
  reload.confirm(overrideLease, {saved: true, request: override, revision}); assert.equal(reload.skills(), null);
});
test('old Skills format, canonical serialization and noncanonical retained bytes remain exact', () => {
  const storage = new Storage(), pending = createPendingWrites(storage, () => owner);
  const legacy = {...assessment, action: 'skills_inventory', payload: {dictionaryVersion: 'dict-v1', evidence: '', from: [], languageLevel: null, level: 'GOOD', qualificationConfirmed: null, version: null, years: 4}};
  const lease = pending.reserveSkills(legacy); pending.confirm(lease, {saved: true, revision, requestId: legacy.requestId, skillId: legacy.skillId, payload: legacy.payload});
  const key = 'job-agent-skills-pending-v1:' + encodeURIComponent(owner), raw = JSON.stringify(assessment, null, 2);
  storage.setItem(key, raw); assert.equal(pending.skills().serialized, raw); assert.equal(storage.getItem(key), raw);
});
test('corrupt storage blocks replacement; foreign owner cannot see or clear a request', () => {
  const storage = new Storage(); let activeOwner = owner;
  const pending = createPendingWrites(storage, () => activeOwner), lease = pending.reserveSkills(assessment);
  activeOwner = 'another-owner'; assert.equal(pending.skills(), null); assert.throws(() => pending.discardLocal(lease));
  activeOwner = owner; storage.setItem(lease.key, '{broken'); assert.throws(() => pending.reserveSkills(assessment));
  assert.equal(storage.getItem(lease.key), '{broken');
});
test('invalid decision context, duplicate reasons, limits and changed records fail closed', () => {
  const storage = new Storage(), pending = createPendingWrites(storage, () => owner);
  assert.throws(() => pending.reserveDecision({...decision, reasons: ['OTHER', 'OTHER']}));
  assert.throws(() => pending.reserveDecision({...decision, context: {version: 'review-v1', hash: 'bad'}}));
  for (let id = 1; id <= 20; id++) pending.reserveDecision({...decision, vacancyId: id});
  assert.throws(() => pending.reserveDecision({...decision, vacancyId: 21}), /capacity/);
  const lease = pending.decision('alex-de', 7); storage.setItem(lease.key, JSON.stringify({...decision, requestId: '22345678-1234-4234-8234-123456789012'}));
  assert.throws(() => pending.confirm(lease, {...decision, reviewed: true, feedbackId: 1}), /changed/);
});
test('released Skills evidence/remap limits, sorting key and deep freeze remain intact', () => {
  const storage = new Storage(), pending = createPendingWrites(storage, () => owner);
  const legacy = {...assessment, action: 'skills_inventory', payload: {dictionaryVersion: 'dict-v1', evidence: 'x'.repeat(513), from: [], languageLevel: null, level: 'GOOD', qualificationConfirmed: null, version: null, years: 4}};
  assert.throws(() => pending.reserveSkills(legacy));
  const lease = pending.reserveDecision(decision); assert.ok(Object.isFrozen(lease.request.context)); assert.ok(Object.isFrozen(lease.request.reasons));
  storage.setItem('job-agent-vacancy-sort', 'NEWEST'); assert.equal(pending.readSort(), 'NEWEST');
});

test('fabricated lease with different request fields cannot confirm or submit retained bytes', () => {
  const pending = createPendingWrites(new Storage(), () => owner), lease = pending.reserveDecision(decision);
  const altered = {...lease, request: {...decision, decision: 'INTERESTED', reason: null}};
  assert.throws(() => pending.assertCurrent(altered), /identity/);
  assert.equal(pending.decision('alex-de', 7).serialized, lease.serialized);
});

test('U1 discovery validates the raw key suffix before any record lookup', async (t) => {
  for (const suffix of ['-5', '007', '', '0', '9007199254740992']) await t.test('suffix ' + JSON.stringify(suffix), () => {
    const storage = new Storage(), prefix = 'job-agent-pending-decision-v1:' + encodeURIComponent(owner) + ':alex-de:';
    storage.setItem(prefix + suffix, JSON.stringify({...decision, vacancyId: Number(suffix)}));
    storage.setItem(prefix + '7', JSON.stringify(decision));
    const before = [...storage.data], reads = [];
    const get = storage.getItem.bind(storage); storage.getItem = key => {reads.push(key); return get(key);};
    const pending = createPendingWrites(storage, () => owner);
    assert.throws(() => pending.listDecisions('alex-de'), /identity needs review; no request was discarded/);
    assert.deepEqual(reads, []); assert.deepEqual([...storage.data], before);
  });
});
test('U1 canonical positive vacancy key still discovers the exact lease', () => {
  const storage = new Storage(), pending = createPendingWrites(storage, () => owner);
  const retained = pending.reserveDecision(decision), found = pending.listDecisions('alex-de');
  assert.equal(found.length, 1); assert.equal(found[0].serialized, retained.serialized);
  assert.equal(found[0].request.vacancyId, 7);
});
