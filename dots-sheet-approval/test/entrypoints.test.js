'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, proposalBody, DOT_TOKEN, S } = require('./helpers/fakes.js');
const { PUBLIC_ENTRYPOINTS } = require('../src/entrypoints.js');
const { ERR } = require('../src/engine.js');

const submitViaEntry = (w) => w.entry.submitProposal({ credential: DOT_TOKEN, proposal: proposalBody(w) });

test('client-callable surface is exactly the documented allowlist', () => {
  const w = makeWorld();
  assert.deepEqual(Object.keys(w.entry).sort(), [...PUBLIC_ENTRYPOINTS].sort());
  for (const forbidden of ['apply', 'applyLocked', 'decide', 'retryApply', 'expireDue', 'setStatus', 'putProposal']) {
    assert.equal(w.entry[forbidden], undefined, forbidden + ' must not be client-callable');
  }
});

test('reviewer entrypoints deny when the platform provides no verified identity', () => {
  const w = makeWorld();
  const sub = submitViaEntry(w).data;
  w.user = '';
  for (const r of [w.entry.reviewList(), w.entry.reviewGet(sub.proposalId), w.entry.reviewDecide(sub.proposalId, 'APPROVE', sub.payloadSeal), w.entry.reviewRetryApply(sub.proposalId)]) {
    assert.equal(r.ok, false); assert.equal(r.error.code, ERR.REVIEWER_IDENTITY_MISSING);
  }
  assert.equal(w.writes.length, 0);
});

test('direct invocation of approval with forged extra args/identity cannot change the decision', () => {
  const w = makeWorld();
  const sub = submitViaEntry(w).data;
  w.user = 'attacker@evil.example';
  // forged identity smuggled as extra arguments and as an object-typed decision
  const r1 = w.entry.reviewDecide(sub.proposalId, 'APPROVE', sub.payloadSeal, { reviewerEmail: 'reviewer@favor.example', verifiedEmail: 'reviewer@favor.example' });
  assert.equal(r1.error.code, ERR.REVIEWER_NOT_AUTHORIZED);
  const r2 = w.entry.reviewDecide(sub.proposalId, { verifiedEmail: 'reviewer@favor.example', source: 'active_user_session' }, sub.payloadSeal);
  assert.equal(r2.ok, false);
  assert.equal(w.writes.length, 0);
});

test('a bearer-credential holder cannot reach reviewer functions', () => {
  const w = makeWorld();
  const sub = submitViaEntry(w).data;
  w.user = '';
  const r = w.entry.reviewDecide(sub.proposalId, 'APPROVE', sub.payloadSeal);
  assert.equal(r.ok, false);
  assert.equal(w.writes.length, 0);
});

test('submitter channel returns machine-readable, redacted responses', () => {
  const w = makeWorld();
  const res = submitViaEntry(w);
  assert.equal(res.ok, true); assert.equal(res.data.status, 'PENDING');
  const st = w.entry.getProposalStatus({ credential: DOT_TOKEN, proposalId: res.data.proposalId });
  assert.equal(st.ok, true); assert.equal(st.data.reviewer, undefined);
  const bad = w.entry.getProposalStatus({ credential: 'nope-nope-nope-nope-nope-nope', proposalId: res.data.proposalId });
  assert.equal(bad.error.code, ERR.UNAUTHENTICATED);
});

test('unexpected internal exceptions leak nothing and change nothing', () => {
  const w = makeWorld();
  w.ports.registry.listSubmitters = () => { throw new Error('secret db password hunter2'); };
  const r = submitViaEntry(w);
  assert.equal(r.ok, false); assert.equal(r.error.code, ERR.INTERNAL_ERROR);
  assert.ok(!JSON.stringify(r).includes('hunter2'));
  assert.equal(w.proposals.size, 0);
});

test('verified-operator submission path: identity from platform; reviewer role of same human is denied', () => {
  const w = makeWorld();
  w.user = 'operator@favor.example';
  const r = w.entry.submitProposal({ proposal: proposalBody(w) });
  assert.equal(r.ok, true);
  const d = w.entry.reviewDecide(r.data.proposalId, 'APPROVE', r.data.payloadSeal);
  assert.equal(d.error.code, ERR.SELF_APPROVAL_DENIED);
  w.user = 'reviewer@favor.example';
  const ok = w.entry.reviewDecide(r.data.proposalId, 'APPROVE', r.data.payloadSeal);
  assert.equal(ok.ok, true); assert.equal(ok.data.status, 'APPLIED');
});

test('operator identity unavailable -> submission refused', () => {
  const w = makeWorld();
  w.user = '';
  assert.equal(w.entry.submitProposal({ proposal: proposalBody(w) }).error.code, ERR.UNAUTHENTICATED);
});

test('review view exposes live cells and flags baseline drift', () => {
  const w = makeWorld();
  const sub = submitViaEntry(w).data;
  w.user = 'reviewer@favor.example';
  let v = w.entry.reviewGet(sub.proposalId).data;
  assert.equal(v.baselineMatches, true); assert.deepEqual(v.current[0][0][0], S('Old title'));
  w.setCell('B2', S('edited'));
  v = w.entry.reviewGet(sub.proposalId).data;
  assert.equal(v.baselineMatches, false);
  assert.equal(w.entry.reviewList().data.length, 1);
});

test('internal errors are reported to an optional logger without changing the response', () => {
  const w = makeWorld(); const seen = [];
  const { createEntrypoints } = require('../src/entrypoints.js');
  w.ports.registry.listSubmitters = () => { throw new Error('boom'); };
  const entry = createEntrypoints(w.engine, { activeUserEmail: () => '', onInternalError: (e) => seen.push(e.message) });
  const r = entry.submitProposal({ credential: DOT_TOKEN, proposal: proposalBody(w) });
  assert.equal(r.error.code, ERR.INTERNAL_ERROR); assert.deepEqual(seen, ['boom']);
  const entry2 = createEntrypoints(w.engine, { activeUserEmail: () => '', onInternalError: () => { throw new Error('logger broke'); } });
  assert.equal(entry2.submitProposal({ credential: DOT_TOKEN, proposal: proposalBody(w) }).error.code, ERR.INTERNAL_ERROR);
});
